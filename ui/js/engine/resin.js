// relic-forge 计算引擎 · 等价节省体力（契约 §5.7）
// S_slot(v) = Σ_{m ∈ profile.mains[slot]} P_main(m) · P(V_drop ≥ v | main=m)
// R(v) = resinPerRun / (fiveStarPerRun · targetSetProb · slotProb · S_slot(v))
// 掉落分布精确枚举（按与估值相关面板量聚合），严禁 Monte Carlo。

import {
  SUBSTATS, SUBSTAT_BY_KEY, SUBSTAT_PANEL, MAIN_DEFS, MAIN_DROP_WEIGHTS, SLOT_DEFS, SLOTS,
} from './constants.js';
import { statValueDist, dropBranches, createAccumulator, buildBranchedPMF } from './pmf.js';
import {
  compileBEvaluator, makeAScorer, substatPanelFactor, buildAdditivePMF,
} from './value.js';
import { mainstatValue, statTierValues } from './parse.js';

const globalCaches = new WeakMap(); // store -> Map(key -> curve)

function getGlobalCache(store) {
  let map = globalCaches.get(store);
  if (!map) {
    map = new Map();
    globalCaches.set(store, map);
  }
  return map;
}

/** 该槽位可接受的主词条（profile.mains ∩ 槽位合法主词条），去重；空则回退全量合法主词条。 */
export function acceptedMains(ctx, slot) {
  const def = SLOT_DEFS[slot];
  if (!def) throw new Error(`未知槽位：${slot}`);
  const declared = (ctx.profile.mains && ctx.profile.mains[slot]) || [];
  const out = [];
  for (const key of declared) {
    if (def.mains.includes(key) && !out.includes(key)) out.push(key);
  }
  if (out.length === 0) {
    if (!ctx._mainsWarned) ctx._mainsWarned = new Set();
    if (!ctx._mainsWarned.has(slot)) {
      ctx._mainsWarned.add(slot);
      ctx.warnings.push(`流派未配置 ${def.label} 主词条，回退为该部位全部合法主词条`);
    }
    return def.mains.slice();
  }
  return out;
}

function curveCacheKey(ctx, slot) {
  const p = ctx.profile;
  const r = ctx.rules;
  return JSON.stringify({
    v: 1,
    slot,
    mode: p.mode,
    archetype: p.archetype,
    scaling: p.scalingStat,
    element: ctx.element,
    dmgKey: ctx.dmgKey,
    emCurve: p.emCurve,
    supportWeights: p.supportWeights,
    weights: p.weights,
    buffs: p.buffs,
    thresholds: p.thresholds,
    erMin: p.erMin,
    mains: acceptedMains(ctx, slot),
    base: ctx.basePanels[slot],
    white: ctx.white,
    oldD: ctx.oldD,
    rules: {
      dropInitial4Prob: r.dropInitial4Prob,
      crCap: r.crCap,
      erMode: r.erMode,
      erPenalty: r.erPenalty,
      resinPerRun: r.resinPerRun,
      fiveStarPerRun: r.fiveStarPerRun,
      targetSetProb: r.targetSetProb,
      slotProb: r.slotProb,
      tailCapResin: r.tailCapResin,
    },
  });
}

/**
 * 无放回加权抽样 4 条副词条：按「与估值相关词条子集」聚合概率。
 * @returns {Array<{keys: string[], p: number}>}
 */
function groupedSubsetProbabilities(pool, relevantSet) {
  const n = pool.length;
  const weights = pool.map((x) => x.weight);
  const W = weights.reduce((a, b) => a + b, 0);
  const groups = new Map(); // 相关子集 key -> {keys, p}
  const combo = [];
  const perm = new Array(4);
  const used = new Array(4).fill(false);

  const permProb = () => {
    let prob = 1;
    let remain = W;
    for (let i = 0; i < 4; i++) {
      const idx = combo[perm[i]];
      const w = weights[idx];
      prob *= w / remain;
      remain -= w;
    }
    return prob;
  };
  const permute = (depth, pAcc, groupKeys) => {
    if (depth === 4) {
      const gk = groupKeys.slice().sort();
      let g = groups.get(gk.join('|'));
      if (!g) {
        g = { keys: gk, p: 0 };
        groups.set(gk.join('|'), g);
      }
      g.p += permProb();
      return;
    }
    for (let i = 0; i < 4; i++) {
      if (used[i]) continue;
      used[i] = true;
      perm[depth] = i;
      permute(depth + 1, 0, groupKeys);
      used[i] = false;
    }
  };

  const rec = (start) => {
    if (combo.length === 4) {
      const groupKeys = [];
      for (const idx of combo) {
        const key = pool[idx].key;
        if (relevantSet.has(key)) groupKeys.push(key);
      }
      permute(0, 0, groupKeys);
      return;
    }
    for (let i = start; i < n; i++) {
      combo.push(i);
      rec(i + 1);
      combo.pop();
    }
  };
  rec(0);
  return Array.from(groups.values());
}

/** 同时写入「全局」与「单主词条」两个累加器，避免重复枚举（迭代 2 §B3）。 */
function teeAccumulator(primary, local) {
  const tee = {
    add(...args) {
      local.add(...args);
      primary.add(...args);
    },
  };
  for (const key of ['pInvalid', 'pErBreak', 'pCrDown']) {
    Object.defineProperty(tee, key, {
      configurable: true,
      get() {
        return primary[key];
      },
      set(v) {
        primary[key] = v;
        local[key] = v;
      },
    });
  }
  return tee;
}

/** 构建掉落基准曲线（精确）。 */
function buildDropCurve(ctx, slot) {
  const rules = ctx.rules;
  const erMin = Number(ctx.profile.erMin) || 0;
  const mode = ctx.profile.mode === 'A' ? 'A' : 'B';
  // 迭代 2 §B4：掉落曲线 PMF 分箱（Mode A 0.05 / Mode B 0.001），S(v)/R(v) 公式不变
  const bin = mode === 'A' ? 0.05 : 0.0001; // 掉落尾概率对精度敏感：B 模式用 1e-4（契约建议 1e-3 会把 S(v) 偏大约 2%，见报告）
  const mains = acceptedMains(ctx, slot);
  const acc = createAccumulator({ oldV: 0, mode, bin });
  const perMainRaw = [];
  const p4 = rules.dropInitial4Prob;
  const n4 = 4; // 初始 3 条：N=4
  const n5 = 5; // 初始 4 条：N=5
  const modes = p4 > 0 ? [{ N: n5, p: p4 }] : [];
  if (p4 < 1) modes.push({ N: n4, p: 1 - p4 });

  for (const mainKey of mains) {
    const mainDef = MAIN_DEFS[mainKey];
    const mainWeight = MAIN_DROP_WEIGHTS[slot]?.[mainKey] ?? 1;
    if (!(mainWeight > 0)) continue;
    const localAcc = createAccumulator({ oldV: 0, mode, bin });
    const accTee = teeAccumulator(acc, localAcc);
    const mainValue = mainstatValue(ctx.staticData, 5, 20, mainDef.propId) ?? 0;
    const pool = SUBSTATS.filter((s) => s.propId !== mainDef.propId).map((s) => ({
      key: s.key, weight: s.weight, max: s.max, dim: SUBSTAT_PANEL[s.key].dim, propId: s.propId,
    }));

    if (mode === 'B') {
      const evaluator = compileBEvaluator(ctx, slot, mainKey, mainValue, pool.map((x) => x.key));
      const dims = evaluator.dims;
      const relevantKeys = pool.filter((x) => dims.includes(x.dim)).map((x) => x.key);
      const relevantSet = new Set(relevantKeys);
      const erInPool = pool.some((x) => x.key === 'er');
      const crInPool = pool.some((x) => x.key === 'cr');
      const needErSide = erMin > 0 && erInPool && !dims.includes('er');
      const needCrSide = crInPool && !dims.includes('cr');
      const oldCr = ctx.panel.cr + ctx.buffsPanel.cr;
      const groups = groupedSubsetProbabilities(pool, relevantSet);
      for (const group of groups) {
        if (!(group.p > 0)) continue;
        const stats = group.keys.map((key) => {
          const s = SUBSTAT_BY_KEY[key];
          return {
            key,
            dim: SUBSTAT_PANEL[key].dim,
            factor: substatPanelFactor(key, ctx.white),
            offset: 0,
            extraDraws: 1,
            max: s.max,
            tiers: statTierValues(ctx.staticData, key),
          };
        });
        const erSide = needErSide ? {
          index: group.keys.indexOf('er'),
          erBase: evaluator.p0.er,
          erMin,
          erMode: rules.erMode,
          erPenalty: rules.erPenalty,
        } : null;
        const crSide = needCrSide ? {
          index: group.keys.indexOf('cr'),
          p0Cr: evaluator.p0.cr,
          oldCr,
        } : null;
        for (const m of modes) {
          const branches = dropBranches(m.N, stats.length).map((b) => ({
            counts: b.counts,
            p: b.p * group.p * mainWeight * m.p,
          }));
          buildBranchedPMF({
            stats, branches, dims, evaluate: evaluator.evaluate, acc: accTee, state: evaluator.state, erSide, crSide,
          });
        }
      }
    } else {
      const scorer = makeAScorer(ctx, slot, mainKey, mainValue);
      const relevantKeys = pool
        .filter((x) => scorer.perUnit[x.key] > 0 || (x.key === 'er' && erMin > 0))
        .map((x) => x.key);
      const relevantSet = new Set(relevantKeys);
      const erInPool = pool.some((x) => x.key === 'er');
      const groups = groupedSubsetProbabilities(pool, relevantSet);
      for (const group of groups) {
        if (!(group.p > 0)) continue;
        const stats = group.keys.map((key) => ({
          key, max: SUBSTAT_BY_KEY[key].max, initial: 0, extraDraws: 1,
          tiers: statTierValues(ctx.staticData, key),
        }));
        const erIndex = group.keys.indexOf('er');
        const erBase = scorer.panelEr(0);
        for (const m of modes) {
          const branches = dropBranches(m.N, stats.length).map((b) => ({
            counts: b.counts,
            p: b.p * group.p * mainWeight * m.p,
          }));
          buildAdditiveForCurve({
            stats, branches, scorer, acc: accTee,
            erIndex, erBase, erMin, erMode: rules.erMode, erPenalty: rules.erPenalty,
          });
        }
      }
    }
    perMainRaw.push({ mainKey, mainWeight, acc: localAcc });
  }
  return finalizeCurve(ctx, acc, slot, perMainRaw);
}

/** A 模式掉落：调用通用加性枚举（无风险口径）。 */
function buildAdditiveForCurve({ stats, branches, scorer, acc, erIndex, erBase, erMin, erMode, erPenalty }) {
  return buildAdditivePMF({
    stats,
    branches,
    makeDist: (i, count) => statValueDist({
      count, extraDraws: stats[i].extraDraws, offset: stats[i].initial || 0, max: stats[i].max, factor: 1, tiers: stats[i].tiers,
    }),
    scoreOf: (key, v) => scorer.scoreSub(key, v),
    acc,
    erIndex,
    erBase,
    erMin,
    erMode,
    erPenalty,
    oldCrScore: 0,
    crIndex: -1,
  });
}

function finalizeCurve(ctx, acc, slot, perMainRaw = []) {
  const rules = ctx.rules;
  const arr = acc.toArray();
  const n = arr.length;
  // 用 Float64Array 紧凑保存，避免跨 ctx 的全局曲线缓存占住大量 [v,p] 数组（内存敏感）
  const vals = new Float64Array(n);
  const probs = new Float64Array(n);
  const suffix = new Float64Array(n + 1);
  let mass = 0;
  for (let i = 0; i < n; i++) {
    vals[i] = arr[i][0];
    probs[i] = arr[i][1];
    mass += arr[i][1];
  }
  for (let i = n - 1; i >= 0; i--) suffix[i] = suffix[i + 1] + probs[i];
  const denominator = rules.fiveStarPerRun * rules.targetSetProb * rules.slotProb;
  const cap = rules.tailCapResin;

  const tail = (v) => {
    if (n === 0) return 0;
    if (!Number.isFinite(v)) return 0;
    let lo = 0;
    let hi = n;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (vals[mid] >= v) hi = mid;
      else lo = mid + 1;
    }
    return Math.min(1, Math.max(0, suffix[lo]));
  };

  const at = (v) => {
    const S = tail(v);
    let R;
    let capped = false;
    if (!(S > 0) || !(denominator > 0)) {
      R = cap;
      capped = true;
    } else {
      R = rules.resinPerRun / (denominator * S);
      if (!(R > 0) || R > cap) {
        R = cap;
        capped = true;
      }
    }
    return { S, R, capped };
  };

  // 每个主词条分别保存尾概率（构建时顺带，无额外枚举）；S(v) = Σ weight·tail(v)
  const perMain = perMainRaw.map((entry) => {
    const localArr = entry.acc.toArray();
    const ln = localArr.length;
    const lv = new Float64Array(ln);
    const lprobs = new Float64Array(ln);
    const lsuffix = new Float64Array(ln + 1);
    for (let i = 0; i < ln; i++) {
      lv[i] = localArr[i][0];
      lprobs[i] = localArr[i][1];
    }
    for (let i = ln - 1; i >= 0; i--) lsuffix[i] = lsuffix[i + 1] + lprobs[i];
    const weight = entry.mainWeight;
    const localTail = (v) => {
      if (ln === 0 || !Number.isFinite(v)) return 0;
      let lo = 0;
      let hi = ln;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (lv[mid] >= v) hi = mid;
        else lo = mid + 1;
      }
      const p = weight > 0 ? lsuffix[lo] / weight : 0;
      return Math.min(1, Math.max(0, p));
    };
    return {
      mainKey: entry.mainKey,
      mainLabel: MAIN_DEFS[entry.mainKey]?.label || entry.mainKey,
      weight,
      tail: localTail,
    };
  });
  const curve = {
    slot,
    mode: ctx.profile.mode,
    mass,
    min: n ? vals[0] : 0,
    max: n ? vals[n - 1] : 0,
    size: n,
    bin: acc.bin,
    perMain,
    at,
    /** 兼容契约的可选 STable（按需生成，不常驻内存） */
    get STable() {
      const out = new Array(n);
      for (let i = 0; i < n; i++) out[i] = [vals[i], probs[i]];
      return out;
    },
  };
  return curve;
}

/**
 * 生成某槽位的树脂曲线（同一 ctx 内按参数缓存；跨 ctx 用 store 级缓存）。
 * @returns {{at:(v:number)=>{S:number,R:number,capped:boolean}, STable:Array, mode:string, mass:number}}
 */
export function makeResinCurve(ctx, slot) {
  if (!SLOTS.includes(slot)) throw new Error(`未知槽位：${slot}`);
  const key = `resin:${curveCacheKey(ctx, slot)}`;
  const inCtx = ctx.cache.get(key);
  if (inCtx) return inCtx;
  const global = getGlobalCache(ctx.staticData);
  const hit = global.get(key);
  if (hit) {
    ctx.cache.set(key, hit);
    return hit;
  }
  const curve = buildDropCurve(ctx, slot);
  ctx.cache.set(key, curve);
  if (global.size >= 48) {
    const first = global.keys().next().value;
    if (first !== undefined) global.delete(first);
  }
  global.set(key, curve);
  return curve;
}

/** 便于测试：清空 store 级曲线缓存。 */
export function clearResinCache(store) {
  globalCaches.delete(store);
}
