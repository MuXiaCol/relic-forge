// relic-forge 计算引擎 · 指标（契约 §5.6）
// 把精确 PMF 汇总成 hist / stats / win / delta / risk / resin / scorePerCost。

// 累计器自带 toArray()

/** 从 PMF 计算分位点等统计量（概率按合法质量归一）。 */
export function pmfStats(pmf) {
  if (!pmf || pmf.length === 0) return { mean: 0, p50: 0, p90: 0, p95: 0, max: 0 };
  let mass = 0;
  let mean = 0;
  let max = -Infinity;
  for (const [v, p] of pmf) {
    mass += p;
    mean += v * p;
    if (v > max) max = v;
  }
  const norm = mass > 0 ? mass : 1;
  const quantile = (q) => {
    if (mass <= 0) return 0;
    const target = mass * q;
    let acc = 0;
    for (const [v, p] of pmf) {
      acc += p;
      if (acc >= target - 1e-15) return v;
    }
    return pmf[pmf.length - 1][0];
  };
  return {
    mean: mean / norm,
    p50: quantile(0.5),
    p90: quantile(0.9),
    p95: quantile(0.95),
    max,
  };
}

/**
 * 等宽直方图。
 * @param {Array<number>|Array<[number, number]>} valuesOrPmf 数值数组或 PMF
 * @param {number} bins 桶数（默认 40）
 * @returns {{min:number,max:number,bins:Array<{x0:number,x1:number,p:number}>}}
 */
export function histogram(valuesOrPmf, bins = 40) {
  const nBins = Math.max(1, Math.floor(bins) || 40);
  let pairs;
  if (!valuesOrPmf || valuesOrPmf.length === 0) {
    return { min: 0, max: 0, bins: [] };
  }
  if (Array.isArray(valuesOrPmf[0])) {
    pairs = valuesOrPmf;
  } else {
    pairs = valuesOrPmf.map((v) => [v, 1 / valuesOrPmf.length]);
  }
  let min = Infinity;
  let max = -Infinity;
  for (const [v] of pairs) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { min: 0, max: 0, bins: [] };
  if (max - min < 1e-12) {
    const p = pairs.reduce((a, [, q]) => a + q, 0);
    return { min, max, bins: [{ x0: min, x1: max, p }] };
  }
  const width = (max - min) / nBins;
  const out = new Array(nBins);
  for (let i = 0; i < nBins; i++) out[i] = { x0: min + i * width, x1: min + (i + 1) * width, p: 0 };
  for (const [v, p] of pairs) {
    let idx = Math.floor((v - min) / width);
    if (idx >= nBins) idx = nBins - 1;
    if (idx < 0) idx = 0;
    out[idx].p += p;
  }
  return { min, max, bins: out };
}

/**
 * 组装一次分析的完整返回（契约 §5.6 形状）。
 * @param {object} p
 * @param {string} p.kind 'dust' | 'synth'
 * @param {object} p.acc createAccumulator 结果
 * @param {number} p.oldV
 * @param {number} p.cost
 * @param {object} p.rules
 * @param {object|null} p.resinCurve makeResinCurve 产物
 * @param {object} p.meta 其余字段（slot/targets/main...）
 */
export function finalizeAnalysis({ kind, acc, oldV, cost, rules, resinCurve = null, ...meta }) {
  const pmf = acc.toArray();
  const stats = pmfStats(pmf);
  const hist = histogram(pmf, 40);
  const win = {
    pWin: acc.pWin,
    pTie: acc.pTie,
    pDown: acc.pDown,
    pInvalid: acc.pInvalid,
  };
  const delta = {
    ePositive: acc.ePositive,
    eNet: acc.eNet,
    ePct: oldV > 0 ? acc.ePositive / oldV : acc.ePositive,
  };
  const risk = {
    crDown: acc.pCrDown,
    erBreak: acc.pErBreak,
    dmgDown: acc.pDown,
  };
  let resin = { Rold: 0, Rnew: 0, saved: 0, savedPerCost: 0, capped: false, poolHint: null };
  if (resinCurve) {
    const atOld = resinCurve.at(oldV);
    const atNew = resinCurve.at(oldV + acc.ePositive);
    // R(v) = 期望刷出一件估值 ≥ v 的圣遗物所需树脂（随 v 单调不减，见规范 v2 §3.4）。
    // 等价节省体力 = 刷到「旧值 + 正收益期望落点」所需树脂 − 当前旧值所需树脂。
    const saved = atNew.R > atOld.R ? atNew.R - atOld.R : 0;
    resin = {
      Rold: atOld.R,
      Rnew: atNew.R,
      saved,
      savedPerCost: cost > 0 ? saved / cost : 0,
      capped: !!(atOld.capped || atNew.capped),
      poolHint: null,
    };
  }
  const scorePerCost = rules.objective === 'deltaPerCost'
    ? (cost > 0 ? acc.ePositive / cost : 0)
    : resin.savedPerCost;
  return {
    kind,
    ...meta,
    cost,
    legal: true,
    oldV,
    pmf,
    hist,
    stats,
    win,
    delta,
    risk,
    resin,
    scorePerCost,
    legalMass: acc.legalMass,
  };
}

/** 按 objective 取排序键（报告可用不同 objective 重排）。 */
export function sortKeyOf(analysis, objective) {
  if (objective === 'deltaPerCost') return analysis.delta.ePositive / (analysis.cost || 1);
  return analysis.resin.savedPerCost;
}
