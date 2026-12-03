// relic-forge 计算引擎 · 精确分布（PMF / 卷积 / 状态枚举）
// 严禁蒙特卡洛：本文件只做精确枚举与离散卷积。
// 分布统一表示：{ vals: number[], probs: number[] }（概率和 = 1，同值已合并）。

/** 组合数。 */
export function comb(n, k) {
  if (k < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
}

/** 阶乘（小整数，精确）。 */
export function factorial(n) {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}

/** 二项分布 P(X=j) = C(n,j) p^j (1-p)^(n-j)，返回长度 n+1 的 Float64Array。 */
export function binomialPMF(n, p = 0.5) {
  const out = new Float64Array(n + 1);
  const q = 1 - p;
  const pn = Math.pow(p, n);
  for (let j = 0; j <= n; j++) out[j] = comb(n, j) * pn * Math.pow(q / p, q === 0 ? 0 : j) * 1;
  // 上面的写法在 p=0.5 时有精度风险，直接用递推更稳：
  if (p === 0.5) {
    const d = Math.pow(2, n);
    for (let j = 0; j <= n; j++) out[j] = comb(n, j) / d;
  } else {
    for (let j = 0; j <= n; j++) out[j] = comb(n, j) * Math.pow(p, j) * Math.pow(q, n - j);
  }
  return out;
}

const clampedCache = new Map();

/**
 * 下界堆叠二项分布（游戏「剩余强化次数等于剩余保底次数时强制命中」的精确分布）：
 *   P(H=k) = Σ_{j=0..k} C(N,j) / 2^N
 *   P(H=h) = C(N,h) / 2^N   (k < h ≤ N)
 * 注意：不是 P(H|H≥k) 条件重归一化！
 * @returns {Float64Array} 长度 N+1，索引 = 命中次数 h
 */
export function clampedBinomialPMF(N, k) {
  const key = `${N}:${k}`;
  const hit = clampedCache.get(key);
  if (hit) return hit;
  const out = new Float64Array(N + 1);
  const d = Math.pow(2, N);
  let tail = 0;
  for (let j = 0; j <= k; j++) tail += comb(N, j);
  out[k] = tail / d;
  for (let h = k + 1; h <= N; h++) out[h] = comb(N, h) / d;
  clampedCache.set(key, out);
  return out;
}

const tierSumCache = new Map();

/**
 * k 次四档（0.7/0.8/0.9/1.0 等概率）位置和分布。
 * 命中值 = (7k + m) / 10，m = Σ(档位序号 0..3)，概率 = (1+x+x²+x³)^k 的系数 / 4^k。
 * @returns {{vals: Float64Array, probs: Float64Array}}
 */
export function tierSumPMF(k) {
  const hit = tierSumCache.get(k);
  if (hit) return hit;
  let coeff = [1];
  for (let i = 0; i < k; i++) {
    const next = new Array(coeff.length + 3).fill(0);
    for (let j = 0; j < coeff.length; j++) {
      const c = coeff[j];
      next[j] += c;
      next[j + 1] += c;
      next[j + 2] += c;
      next[j + 3] += c;
    }
    coeff = next;
  }
  const n = 3 * k + 1;
  const total = Math.pow(4, k);
  const vals = new Float64Array(n);
  const probs = new Float64Array(n);
  for (let m = 0; m < n; m++) {
    vals[m] = (7 * k + m) / 10;
    probs[m] = coeff[m] / total;
  }
  const dist = { vals, probs };
  tierSumCache.set(k, dist);
  return dist;
}

/**
 * 单条副词条终值落在「面板贡献」上的分布。
 * 原始值 = offset + (档位和 × max)；面板贡献 = 原始值 × factor。
 * @param {object} p
 * @param {number} p.count       本条吃到的强化次数
 * @param {number} p.extraDraws  额外初始档位次数（重塑=0，霜/掉落=1）
 * @param {number} p.offset      固定偏移（重塑时=初始值，单位同 max）
 * @param {number} p.max         满档值（原始单位）
 * @param {number} p.factor      原始值 → 面板量的换算系数
 */
export function statValueDist({ count, extraDraws, offset, max, factor }) {
  const ts = tierSumPMF(count + extraDraws);
  const n = ts.vals.length;
  const vals = new Array(n);
  const probs = new Array(n);
  for (let i = 0; i < n; i++) {
    vals[i] = factor * (offset + ts.vals[i] * max);
    probs[i] = ts.probs[i];
  }
  return { vals, probs };
}

/** 两个离散分布求和（同值合并）。 */
export function convolveDist(a, b) {
  const map = new Map();
  for (let i = 0; i < a.vals.length; i++) {
    const va = a.vals[i];
    const pa = a.probs[i];
    if (pa === 0) continue;
    for (let j = 0; j < b.vals.length; j++) {
      const pb = b.probs[j];
      if (pb === 0) continue;
      const key = va + b.vals[j];
      map.set(key, (map.get(key) || 0) + pa * pb);
    }
  }
  const vals = new Array(map.size);
  const probs = new Array(map.size);
  let idx = 0;
  for (const [v, p] of map) {
    vals[idx] = v;
    probs[idx] = p;
    idx++;
  }
  return { vals, probs };
}

/** 多个分布求和。 */
export function convolveMany(dists) {
  if (dists.length === 0) return { vals: [0], probs: [1] };
  let acc = dists[0];
  for (let i = 1; i < dists.length; i++) acc = convolveDist(acc, dists[i]);
  return acc;
}

/** 按概率缩放分布（不重归一化）。 */
export function scaleDist(dist, p) {
  return { vals: dist.vals, probs: dist.probs.map((x) => x * p) };
}

/** 把分布累加进 Map<value, prob>。 */
export function addDistToMap(map, dist, weight = 1) {
  for (let i = 0; i < dist.vals.length; i++) {
    const v = dist.vals[i];
    map.set(v, (map.get(v) || 0) + dist.probs[i] * weight);
  }
}

const dustBranchCache = new Map();

/**
 * 重塑 / 祝圣之霜的「2 条指定目标」强化分配分支。
 * 分支 counts 顺序 = [target1, target2, other1, other2]，概率 = P(H=h)·P(h1|h)·P(m1|N-h)。
 */
export function dustBranches(N, k) {
  const key = `${N}:${k}`;
  const hit = dustBranchCache.get(key);
  if (hit) return hit;
  const out = [];
  const pH = clampedBinomialPMF(N, k);
  for (let h = k; h <= N; h++) {
    const ph = pH[h];
    if (ph <= 0) continue;
    const binH = Math.pow(2, h);
    const m = N - h;
    const binM = Math.pow(2, m);
    for (let h1 = 0; h1 <= h; h1++) {
      const p1 = (ph * comb(h, h1)) / binH;
      for (let m1 = 0; m1 <= m; m1++) {
        const p = (p1 * comb(m, m1)) / binM;
        if (p <= 0) continue;
        out.push({ counts: [h1, h - h1, m1, m - m1], p });
      }
    }
  }
  dustBranchCache.set(key, out);
  return out;
}

const dropBranchCache = new Map();

/**
 * 普通掉落：N 次强化在 4 条副词条上均匀分配；只保留 k 条「与估值相关的副词条」，
 * 其余 (4-k) 条聚合为一类（不影响估值）。
 * 分支 counts 长度 = k，概率来自多项分布（相关条权重 1/4，其余聚合权重 (4-k)/4）。
 */
export function dropBranches(N, kRelevant) {
  const key = `${N}:${kRelevant}`;
  const hit = dropBranchCache.get(key);
  if (hit) return hit;
  const k = kRelevant;
  const out = [];
  const counts = new Array(k).fill(0);
  const denom = Math.pow(4, N);
  const rec = (idx, remaining) => {
    if (idx === k) {
      // 剩余 remaining 次全部落在「其余」类别
      counts[idx - 1] = counts[idx - 1]; // no-op，保持可读
      let coef = factorial(N);
      let used = 0;
      for (let i = 0; i < k; i++) {
        coef /= factorial(counts[i]);
        used += counts[i];
      }
      coef /= factorial(remaining);
      const p = (coef * Math.pow(4 - k, remaining)) / denom;
      if (p > 0) out.push({ counts: counts.slice(), p });
      return;
    }
    for (let c = 0; c <= remaining; c++) {
      counts[idx] = c;
      rec(idx + 1, remaining - c);
    }
  };
  if (k === 0) {
    out.push({ counts: [], p: 1 });
  } else {
    rec(0, N);
  }
  dropBranchCache.set(key, out);
  return out;
}

/**
 * 通用离散累加器：把 (V, p, ok, crDown, erBreak) 累加为 PMF + 胜率/期望/风险。
 * pmf 的 key 用 6 位小数（Math.round(V*1e6)）。
 */
export function createAccumulator({ oldV = 1, mode = 'B' } = {}) {
  const pmf = new Map();
  const acc = {
    pmf,
    pInvalid: 0,
    pWin: 0,
    pTie: 0,
    pDown: 0,
    pCrDown: 0,
    pErBreak: 0,
    ePositive: 0,
    eNet: 0,
    legalMass: 0,
    oldV,
    mode,
    add(V, p, ok = true, crDown = false, erBreak = false) {
      if (crDown) acc.pCrDown += p;
      if (erBreak) acc.pErBreak += p;
      if (!ok) {
        acc.pInvalid += p;
        return;
      }
      acc.legalMass += p;
      const key = Math.round(V * 1e6);
      pmf.set(key, (pmf.get(key) || 0) + p);
      if (V > oldV + 1e-9) {
        acc.pWin += p;
        acc.ePositive += p * (V - oldV);
      } else if (V < oldV - 1e-9) {
        acc.pDown += p;
      } else {
        acc.pTie += p;
      }
      acc.eNet += p * (V - oldV);
    },
  };
  return acc;
}

/** 把 6 位取整 key 的 PMF 转成升序 [[v,p],...]。 */
export function pmfMapToArray(pmf, minProb = 0) {
  const arr = [];
  for (const [key, p] of pmf) {
    if (p <= minProb) continue;
    arr.push([key / 1e6, p]);
  }
  arr.sort((a, b) => a[0] - b[0]);
  return arr;
}

/**
 * 按维度分组精确枚举终态。
 * stats: [{ dim, factor, offset, extraDraws, max }]，长度与 branch.counts 一致；
 *        只有 dim ∈ dims 的条目参与枚举（其余被边缘化，概率自然归 1）。
 * dims: 估值函数依赖的面板维度名数组，如 ['atk','cr','cd']。
 * evaluate(delta): 由 value.js 编译出的快速估值函数，把结果写入共享 state 对象：
 *        state.V / state.ok / state.crDown / state.erBreak。
 * acc: createAccumulator 实例。
 */
export function buildBranchedPMF({ stats, branches, dims, evaluate, acc, state }) {
  const dimKeys = dims;
  const nDims = dimKeys.length;
  // 每条相关词条 → 维度下标
  const relevant = [];
  for (let i = 0; i < stats.length; i++) {
    const di = dimKeys.indexOf(stats[i].dim);
    if (di >= 0) relevant.push({ stat: stats[i], di, i });
  }
  const delta = {};
  for (const d of dimKeys) delta[d] = 0;
  const dimDists = new Array(nDims).fill(null);
  for (let bIdx = 0; bIdx < branches.length; bIdx++) {
    const branch = branches[bIdx];
    let any = false;
    for (let gi = 0; gi < nDims; gi++) dimDists[gi] = null;
    for (let r = 0; r < relevant.length; r++) {
      const { stat, di, i } = relevant[r];
      const dist = statValueDist({
        count: branch.counts[i],
        extraDraws: stat.extraDraws,
        offset: stat.offset || 0,
        max: stat.max,
        factor: stat.factor,
      });
      any = true;
      const cur = dimDists[di];
      dimDists[di] = cur ? convolveDist(cur, dist) : dist;
    }
    if (!any) {
      // 没有任何相关词条：该分支只对应一个终态
      evaluate(delta);
      acc.add(state.V, branch.p, state.ok, state.crDown, state.erBreak);
      continue;
    }
    // 递归枚举各维度取值
    const stack = new Array(nDims).fill(0);
    const rec = (gi, p) => {
      // 跳过没有分布的维度（恒为 0）
      while (gi < nDims && !dimDists[gi]) gi++;
      if (gi >= nDims) {
        evaluate(delta);
        acc.add(state.V, p, state.ok, state.crDown, state.erBreak);
        return;
      }
      const dist = dimDists[gi];
      const dimName = dimKeys[gi];
      const vals = dist.vals;
      const probs = dist.probs;
      for (let k = 0; k < vals.length; k++) {
        const pk = probs[k];
        if (pk === 0) continue;
        delta[dimName] = vals[k];
        rec(gi + 1, p * pk);
      }
      delta[dimName] = 0;
    };
    rec(0, branch.p);
  }
  return acc;
}
