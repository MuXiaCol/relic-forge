// 独立蒙特卡洛参考实现（verify 专用，绝不 import 引擎的 pmf / value / constants / optimize）
//
// 目的：完全按规范 v2 的原文（§1 规则 + §2 稀释模板 + §3.3 估值口径）再实现一遍
// 「重塑 / 祝圣之霜 / 掉落」的随机过程与面板估值，用固定种子大量采样，与引擎的精确 PMF 对拍。
// 两套实现互相独立：规范数值全部在本文件里按原文重新硬编码；随机过程直接从 appendPropIdList
// 原始数据独立还原，不经过 parse.js 的副词条解析结果。
//
// 允许的外部输入：demo 的 Enka 原始 JSON（avatar.raw / equipList 原文）与 ui/data/affixes.json
// （仅用于把 affixId 解码成 propId+value，数据本身另有 audit 测试对照规范表）。

// ======================================================================
// 一、规范常量（硬编码自 v2.md §1.2 / §1.3 / §1.5，不从引擎 import）
// ======================================================================

/** 副词条：propId、无放回抽样权重、四档绝对数值（v2.md §1.2 表，百分比已换成小数）。 */
export const SUBSTAT_SPEC = {
  hpFlat: { propId: 2, weight: 6, flat: true, tiers: [209.13, 239.0, 268.88, 298.75], max: 298.75 },
  atkFlat: { propId: 5, weight: 6, flat: true, tiers: [13.62, 15.56, 17.51, 19.45], max: 19.45 },
  defFlat: { propId: 8, weight: 6, flat: true, tiers: [16.2, 18.52, 20.83, 23.15], max: 23.15 },
  hpPct: { propId: 3, weight: 4, flat: false, tiers: [0.0408, 0.0466, 0.0525, 0.0583], max: 0.0583 },
  atkPct: { propId: 6, weight: 4, flat: false, tiers: [0.0408, 0.0466, 0.0525, 0.0583], max: 0.0583 },
  defPct: { propId: 9, weight: 4, flat: false, tiers: [0.051, 0.0583, 0.0656, 0.0729], max: 0.0729 },
  em: { propId: 28, weight: 4, flat: false, tiers: [16.32, 18.65, 20.98, 23.31], max: 23.31 },
  er: { propId: 23, weight: 4, flat: false, tiers: [0.0453, 0.0518, 0.0583, 0.0648], max: 0.0648 },
  cr: { propId: 20, weight: 3, flat: false, tiers: [0.0272, 0.0311, 0.035, 0.0389], max: 0.0389 },
  cd: { propId: 22, weight: 3, flat: false, tiers: [0.0544, 0.0622, 0.0699, 0.0777], max: 0.0777 },
};

export const SUBSTAT_KEYS = Object.keys(SUBSTAT_SPEC);
export const KEY_BY_PROP_ID = Object.fromEntries(Object.entries(SUBSTAT_SPEC).map(([k, v]) => [v.propId, k]));

/** 主词条：propId 与五星 +20 数值（游戏固定值，规范未列表，按游戏常识独立写死）。 */
export const MAIN_SPEC = {
  hpFlat: { propId: 2, value: 4780 },
  atkFlat: { propId: 5, value: 311 },
  defFlat: { propId: 8, value: 741 },
  hpPct: { propId: 3, value: 0.466 },
  atkPct: { propId: 6, value: 0.466 },
  defPct: { propId: 9, value: 0.583 },
  em: { propId: 28, value: 186.5 },
  er: { propId: 23, value: 0.518 },
  cr: { propId: 20, value: 0.311 },
  cd: { propId: 22, value: 0.622 },
  heal: { propId: 26, value: 0.359 },
  physicalDmg: { propId: 30, value: 0.583 },
  pyroDmg: { propId: 40, value: 0.466 },
  electroDmg: { propId: 41, value: 0.466 },
  hydroDmg: { propId: 42, value: 0.466 },
  dendroDmg: { propId: 43, value: 0.466 },
  anemoDmg: { propId: 44, value: 0.466 },
  geoDmg: { propId: 45, value: 0.466 },
  cryoDmg: { propId: 46, value: 0.466 },
};

export const MAIN_KEY_BY_PROP_ID = Object.fromEntries(
  Object.entries(MAIN_SPEC).map(([k, v]) => [v.propId, k])
);

/** Enka FIGHT_PROP_* → 规范化 key（主/副词条共用）。 */
export const FIGHT_PROP_TO_KEY = {
  FIGHT_PROP_HP: 'hpFlat',
  FIGHT_PROP_HP_PERCENT: 'hpPct',
  FIGHT_PROP_ATTACK: 'atkFlat',
  FIGHT_PROP_ATTACK_PERCENT: 'atkPct',
  FIGHT_PROP_DEFENSE: 'defFlat',
  FIGHT_PROP_DEFENSE_PERCENT: 'defPct',
  FIGHT_PROP_ELEMENT_MASTERY: 'em',
  FIGHT_PROP_CHARGE_EFFICIENCY: 'er',
  FIGHT_PROP_CRITICAL: 'cr',
  FIGHT_PROP_CRITICAL_HURT: 'cd',
  FIGHT_PROP_HEAL_ADD: 'heal',
  FIGHT_PROP_HEALED_ADD: 'heal',
  FIGHT_PROP_PHYSICAL_ADD_HURT: 'physicalDmg',
  FIGHT_PROP_FIRE_ADD_HURT: 'pyroDmg',
  FIGHT_PROP_ELEC_ADD_HURT: 'electroDmg',
  FIGHT_PROP_WATER_ADD_HURT: 'hydroDmg',
  FIGHT_PROP_GRASS_ADD_HURT: 'dendroDmg',
  FIGHT_PROP_WIND_ADD_HURT: 'anemoDmg',
  FIGHT_PROP_ROCK_ADD_HURT: 'geoDmg',
  FIGHT_PROP_ICE_ADD_HURT: 'cryoDmg',
};

/** 槽位 → Enka equipType、合法主词条、尘/霜消耗、主词条掉落权重（v2.md §1.3 / §1.5）。 */
export const SLOT_SPEC = {
  flower: {
    equipType: 'EQUIP_BRACER',
    mains: ['hpFlat'],
    dustCost: 1,
    synthCost: 1,
    dropWeights: { hpFlat: 1 },
  },
  plume: {
    equipType: 'EQUIP_NECKLACE',
    mains: ['atkFlat'],
    dustCost: 1,
    synthCost: 1,
    dropWeights: { atkFlat: 1 },
  },
  sands: {
    equipType: 'EQUIP_SHOES',
    mains: ['hpPct', 'atkPct', 'defPct', 'er', 'em'],
    dustCost: 2,
    synthCost: 2,
    dropWeights: { hpPct: 0.2668, atkPct: 0.2666, defPct: 0.2666, er: 0.1, em: 0.1 },
  },
  goblet: {
    equipType: 'EQUIP_RING',
    mains: ['hpPct', 'atkPct', 'defPct', 'em', 'pyroDmg', 'electroDmg', 'hydroDmg', 'dendroDmg', 'anemoDmg', 'geoDmg', 'cryoDmg', 'physicalDmg'],
    dustCost: 2,
    synthCost: 4,
    dropWeights: {
      hpPct: 0.1925, atkPct: 0.1925, defPct: 0.19, em: 0.025,
      pyroDmg: 0.05, electroDmg: 0.05, hydroDmg: 0.05, dendroDmg: 0.05,
      anemoDmg: 0.05, geoDmg: 0.05, cryoDmg: 0.05, physicalDmg: 0.05,
    },
  },
  circlet: {
    equipType: 'EQUIP_DRESS',
    mains: ['hpPct', 'atkPct', 'defPct', 'em', 'cr', 'cd', 'heal'],
    dustCost: 2,
    synthCost: 3,
    dropWeights: { hpPct: 0.22, atkPct: 0.22, defPct: 0.22, cr: 0.1, cd: 0.1, heal: 0.1, em: 0.04 },
  },
};

export const SLOTS = Object.keys(SLOT_SPEC);
export const SLOT_BY_EQUIP_TYPE = Object.fromEntries(Object.entries(SLOT_SPEC).map(([k, v]) => [v.equipType, k]));

/** Enka 元素名 → 伤害加成 propId（v2.md §4 避坑 2：40~46）。 */
export const ELEMENT_PROP = {
  Ice: 46, Cryo: 46, 冰: 46,
  Wind: 44, Anemo: 44, 风: 44,
  Fire: 40, Pyro: 40, 火: 40,
  Water: 42, Hydro: 42, 水: 42,
  Electric: 41, Elec: 41, Electro: 41, 雷: 41,
  Rock: 45, Geo: 45, 岩: 45,
  Grass: 43, Dendro: 43, 草: 43,
  Physical: 30, 物理: 30,
  None: null,
};

export const DMG_MAIN_KEYS = [
  'physicalDmg', 'pyroDmg', 'electroDmg', 'hydroDmg', 'dendroDmg', 'anemoDmg', 'geoDmg', 'cryoDmg',
];

/** 四档（满档比例）。 */
export const TIERS = [0.7, 0.8, 0.9, 1.0];

/** 面板维度（B 模式用）。 */
const PANEL_KEYS = ['hp', 'atk', 'def', 'cr', 'cd', 'er', 'em', 'heal', 'dmg'];

// ======================================================================
// 二、工具：组合数 / RNG / 无放回加权抽样 / 精确分布（独立按规范公式）
// ======================================================================

export function comb(n, k) {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i += 1) r = (r * (n - k + i)) / i;
  return r;
}

/** mulberry32：固定种子可复现。 */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 从 affixes.json 提取 5★ 四档精确数值（按 propId 分组升序）。
 * 契约 §5.6 已明确「档位值取 affixes.json 精确值，缺数据才回退 档位×max」。
 * @returns {Record<string, number[]>} key → [0.7档, 0.8档, 0.9档, 1.0档]
 */
export function buildTierTable(affixes) {
  const byProp = new Map();
  for (const [id, rec] of Object.entries(affixes || {})) {
    if (String(id)[0] !== '5' || !Array.isArray(rec)) continue;
    const propId = Number(rec[0]);
    const value = Number(rec[1]);
    if (!Number.isFinite(propId) || !Number.isFinite(value)) continue;
    if (!byProp.has(propId)) byProp.set(propId, []);
    byProp.get(propId).push(value);
  }
  const tiers = {};
  for (const [key, spec] of Object.entries(SUBSTAT_SPEC)) {
    const list = (byProp.get(spec.propId) || []).slice().sort((a, b) => a - b);
    tiers[key] = list.length === 4 ? list : spec.tiers.slice();
  }
  return tiers;
}

/**
 * 均匀抽一个档位，返回该词条该档的绝对数值。
 * @param {Record<string, number[]>} [tiers] buildTierTable 结果；缺省用规范表数值
 */
export function pickTierValue(key, rng, tiers) {
  const table = (tiers && tiers[key]) || SUBSTAT_SPEC[key].tiers;
  return table[Math.min(3, Math.floor(rng() * 4))];
}

/**
 * 从 pool 中无放回加权抽 n 个（顺序无关的联合分布与「逐个抽」等价）。
 * @returns {string[]}
 */
export function weightedSampleWithoutReplacement(pool, weights, n, rng) {
  const idx = pool.map((_, i) => i);
  const w = weights.slice();
  const out = [];
  for (let j = 0; j < n; j += 1) {
    let total = 0;
    for (let i = 0; i < idx.length; i += 1) total += w[i];
    let r = rng() * total;
    let chosen = idx.length - 1;
    for (let i = 0; i < idx.length; i += 1) {
      r -= w[i];
      if (r <= 0) { chosen = i; break; }
    }
    out.push(pool[idx[chosen]]);
    idx.splice(chosen, 1);
    w.splice(chosen, 1);
  }
  return out;
}

/**
 * 规范 §1.4 的下界堆叠二项分布（独立公式，用于检验引擎 clampedBinomialPMF）：
 *   P(H=k) = Σ_{j=0..k} C(N,j)/2^N ，P(H=h)=C(N,h)/2^N (k<h≤N)
 * @returns {number[]} 长度 N+1
 */
export function exactClampedBinomialPMF(N, k) {
  const out = new Array(N + 1).fill(0);
  const d = Math.pow(2, N);
  let tail = 0;
  for (let j = 0; j <= k; j += 1) tail += comb(N, j);
  out[k] = tail / d;
  for (let h = k + 1; h <= N; h += 1) out[h] = comb(N, h) / d;
  return out;
}

/**
 * 重塑/霜的强化分配联合分布：给定 N、k，
 * counts 顺序 [target1, target2, other1, other2]，
 * p = P(H=h)·C(h,h1)/2^h·C(N-h,m1)/2^(N-h)。
 */
export function exactDustBranchPMF(N, k) {
  const pH = exactClampedBinomialPMF(N, k);
  const out = [];
  for (let h = k; h <= N; h += 1) {
    if (!(pH[h] > 0)) continue;
    const m = N - h;
    for (let h1 = 0; h1 <= h; h1 += 1) {
      for (let m1 = 0; m1 <= m; m1 += 1) {
        const p = pH[h] * (comb(h, h1) / Math.pow(2, h)) * (comb(m, m1) / Math.pow(2, m));
        if (p > 0) out.push({ counts: [h1, h - h1, m1, m - m1], p });
      }
    }
  }
  return out;
}

/** 祝圣之霜「剩余 2 条无放回加权抽样」的精确边缘概率（用于对照 MC / 引擎）。 */
export function exactSynthPairProbs(mainKey, targets) {
  const mainPropId = MAIN_SPEC[mainKey].propId;
  const pool = SUBSTAT_KEYS.filter((k) => SUBSTAT_SPEC[k].propId !== mainPropId && !targets.includes(k));
  const W = pool.reduce((a, k) => a + SUBSTAT_SPEC[k].weight, 0);
  const out = [];
  for (let i = 0; i < pool.length; i += 1) {
    for (let j = i + 1; j < pool.length; j += 1) {
      const a = SUBSTAT_SPEC[pool[i]].weight;
      const b = SUBSTAT_SPEC[pool[j]].weight;
      const p = (a / W) * (b / (W - a)) + (b / W) * (a / (W - b));
      out.push({ a: pool[i], b: pool[j], p });
    }
  }
  return out;
}

// ======================================================================
// 三、独立解析：从 Enka 原始 appendPropIdList 还原「初始值 + 强化终值」
// ======================================================================

/**
 * 还原一件 +20 五星圣遗物（契约 §5.2 规则，但完全独立实现）：
 * - appendPropIdList.length 8 → 初始 3 条 / N=4；9 → 初始 4 条 / N=5；
 * - 前 4 项 = 4 条副词条的初始值（初始 3 条时第 4 项是 +4 解锁值）；
 * - 之后每项 = 一次强化，按 propId 归并。
 * 非 +20 五星或数据不完整返回 null。
 *
 * @param {object} rawItem Enka avatarInfoList[].equipList[i]
 * @param {object} affixes ui/data/affixes.json（affixId → [propId, value]）
 */
export function reconstructPiece(rawItem, affixes) {
  if (!rawItem || !rawItem.reliquary || !rawItem.flat) return null;
  const rel = rawItem.reliquary;
  const flat = rawItem.flat;
  const slot = SLOT_BY_EQUIP_TYPE[flat.equipType] || null;
  if (!slot) return null;
  const rarity = Number(flat.rankLevel ?? rel.rankLevel);
  const rawLevel = Number(rel.level);
  const level = Number.isFinite(rawLevel) ? rawLevel - 1 : NaN;
  if (rarity !== 5 || level !== 20) return null;
  const list = Array.isArray(rel.appendPropIdList) ? rel.appendPropIdList.map(Number) : [];
  if (list.length !== 8 && list.length !== 9) return null;
  const initialCount = list.length === 8 ? 3 : 4;
  const mainPropId = flat.reliquaryMainstat && flat.reliquaryMainstat.mainPropId;
  const mainKey = FIGHT_PROP_TO_KEY[mainPropId] || null;
  if (!mainKey || !MAIN_SPEC[mainKey]) return null;

  const decode = (id) => {
    const rec = affixes[String(id)];
    if (!Array.isArray(rec)) return null;
    const propId = Number(rec[0]);
    const value = Number(rec[1]);
    const key = KEY_BY_PROP_ID[propId];
    if (!key || !Number.isFinite(value)) return null;
    return { key, value };
  };

  // 前 4 项 = 初始值（4 条不同类型）
  const subs = [];
  const index = new Map();
  for (let i = 0; i < Math.min(4, list.length); i += 1) {
    const rec = decode(list[i]);
    if (!rec) return null;
    if (index.has(rec.key)) return null; // 数据异常
    const entry = { key: rec.key, initial: rec.value, value: rec.value, rolls: 0 };
    subs.push(entry);
    index.set(rec.key, entry);
  }
  // 之后 = 强化
  for (let i = 4; i < list.length; i += 1) {
    const rec = decode(list[i]);
    if (!rec) return null;
    const entry = index.get(rec.key);
    if (!entry) return null; // 强化词条没有对应初始词条
    entry.value += rec.value;
    entry.rolls += 1;
  }
  if (subs.length !== 4) return null;
  return {
    slot,
    rarity,
    level,
    mainKey,
    mainValue: MAIN_SPEC[mainKey].value,
    subs,
    initialCount,
    N: list.length - 4, // 初始 3 → 4，初始 4 → 5
    raw: rawItem,
  };
}

// ======================================================================
// 四、随机过程（严格按 v2.md §1.4 / §1.5）
// ======================================================================

/**
 * 保底强化过程（顺序依据原文：「剩余强化次数等于剩余保底次数时强制命中」）：
 * 每步先补足剩余保底；否则 50% 命中 2 条目标之一（各 50%），50% 落到另 2 条之一（各 50%）。
 * 该过程的 H 分布等价于规范 §1.4 的下界堆叠二项（本文件另有 exactClampedBinomialPMF 对照）。
 * @returns {number[]} counts，顺序与 keys/targets 对应（[t1,t2,o1,o2]）
 */
export function sampleDustCounts(N, k, rng) {
  const counts = [0, 0, 0, 0];
  let hits = 0;
  for (let i = 0; i < N; i += 1) {
    const remaining = N - i;
    const need = k - hits;
    if (remaining <= need) {
      counts[rng() < 0.5 ? 0 : 1] += 1;
      hits += 1;
    } else if (rng() < 0.5) {
      counts[rng() < 0.5 ? 0 : 1] += 1;
      hits += 1;
    } else {
      counts[rng() < 0.5 ? 2 : 3] += 1;
    }
  }
  return counts;
}

/**
 * 重塑采样：保留 4 条副词条与初始值（含初始 3 时的 +4 解锁值），重抽 N 次强化与档位。
 * @param {object} p
 * @param {{subs:Array<{key:string,initial:number}>, N:number}} p.piece
 * @param {string[]} p.targets 2 条目标副词条
 * @param {number} p.k 保底次数
 * @param {Function} p.rng
 * @param {Record<string, number[]>} [p.tiers] affixes 精确档位表
 * @returns {Record<string, number>} key → 终值
 */
export function sampleReset({ piece, targets, k, rng, tiers }) {
  const keys = piece.subs.map((s) => s.key);
  const others = keys.filter((x) => !targets.includes(x));
  if (others.length !== 2) throw new Error(`sampleReset: 目标以外的副词条不是 2 条（${keys.join(',')}）`);
  const counts = sampleDustCounts(piece.N, k, rng);
  const out = {};
  for (let i = 0; i < 4; i += 1) {
    const sub = piece.subs[i];
    let v = sub.initial;
    // 映射：前两个位置固定是 targets（由调用方保证 targets 与 keys 顺序一致）
    const c = i === 0 ? counts[0] : i === 1 ? counts[1] : i === 2 ? counts[2] : counts[3];
    for (let j = 0; j < c; j += 1) v += pickTierValue(sub.key, rng, tiers);
    out[sub.key] = v;
  }
  return out;
}

/**
 * 祝圣之霜采样：锁定 2 条目标副词条，另 2 条从剩余可选词条无放回加权抽样；
 * 初始条数按 initial4Prob（4 条 → N=5 / 3 条 → N=4）；4 条初始值档位独立均匀；
 * 强化享受 k=2 保底。
 */
export function sampleSynth({ mainKey, targets, initial4Prob, rng, tiers }) {
  const mainPropId = MAIN_SPEC[mainKey].propId;
  const pool = SUBSTAT_KEYS.filter(
    (k) => SUBSTAT_SPEC[k].propId !== mainPropId && !targets.includes(k)
  );
  const extra = weightedSampleWithoutReplacement(pool, pool.map((k) => SUBSTAT_SPEC[k].weight), 2, rng);
  const keys = [targets[0], targets[1], extra[0], extra[1]];
  const initial4 = rng() < initial4Prob;
  const N = initial4 ? 5 : 4;
  const counts = sampleDustCounts(N, 2, rng);
  const out = {};
  for (let i = 0; i < 4; i += 1) {
    const key = keys[i];
    let v = pickTierValue(key, rng, tiers); // 初始值（4 条各自独立均匀；初 3 的第 4 条 +4 解锁值同理）
    for (let j = 0; j < counts[i]; j += 1) v += pickTierValue(key, rng, tiers);
    out[key] = v;
  }
  return { subs: out, keys, N, initial4 };
}

/**
 * 掉落基准采样：主词条按槽位掉落权重；4 条副词条类型从 10 种无放回加权抽样
 * （初始 3 条时 +4 解锁的第 4 条同样来自剩余池加权抽样，与「一次性无放回抽 4 条」同分布）；
 * 初始档位均匀；N=4/5；每次强化在 4 条里均匀分配、档位均匀；无保底。
 */
export function sampleDrop({ mainKey, dropInitial4Prob, rng, tiers }) {
  const mainPropId = MAIN_SPEC[mainKey].propId;
  const pool = SUBSTAT_KEYS.filter((k) => SUBSTAT_SPEC[k].propId !== mainPropId);
  const keys = weightedSampleWithoutReplacement(pool, pool.map((k) => SUBSTAT_SPEC[k].weight), 4, rng);
  const initial4 = rng() < dropInitial4Prob;
  const N = initial4 ? 5 : 4;
  const values = keys.map((k) => pickTierValue(k, rng, tiers));
  const counts = [0, 0, 0, 0];
  for (let i = 0; i < N; i += 1) counts[Math.floor(rng() * 4)] += 1;
  for (let i = 0; i < 4; i += 1) {
    for (let j = 0; j < counts[i]; j += 1) values[i] += pickTierValue(keys[i], rng, tiers);
  }
  const subs = {};
  for (let i = 0; i < 4; i += 1) subs[keys[i]] = values[i];
  return { mainKey, subs, keys, N, initial4 };
}

/** 按槽位掉落权重抽一个主词条（只在该槽位合法主词条集合内）。 */
export function sampleDropMain(slot, rng) {
  const weights = SLOT_SPEC[slot].dropWeights;
  const keys = Object.keys(weights);
  let total = 0;
  for (const k of keys) total += weights[k];
  let r = rng() * total;
  for (const k of keys) {
    r -= weights[k];
    if (r <= 0) return k;
  }
  return keys[keys.length - 1];
}

// ======================================================================
// 五、面板与估值（独立按契约 §5.5；只读 Enka fightPropMap 原文）
// ======================================================================

function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function zeroPanel() {
  return { hp: 0, atk: 0, def: 0, cr: 0, cd: 0, er: 0, em: 0, heal: 0, dmg: 0 };
}

function addPanel(a, b) {
  const out = zeroPanel();
  for (const k of PANEL_KEYS) out[k] = a[k] + b[k];
  return out;
}

function subPanel(a, b) {
  const out = zeroPanel();
  for (const k of PANEL_KEYS) out[k] = a[k] - b[k];
  return out;
}

function normalizeElement(name) {
  if (!name) return 'None';
  const raw = String(name).trim();
  if (ELEMENT_PROP[raw] !== undefined) return raw;
  const map = {
    ice: 'Ice', cryo: 'Ice', 冰: 'Ice',
    wind: 'Wind', anemo: 'Wind', 风: 'Wind',
    fire: 'Fire', pyro: 'Fire', 火: 'Fire',
    water: 'Water', hydro: 'Water', 水: 'Water',
    electric: 'Electric', elec: 'Electric', electro: 'Electric', 雷: 'Electric',
    rock: 'Rock', geo: 'Rock', 岩: 'Rock',
    grass: 'Grass', dendro: 'Grass', 草: 'Grass',
    physical: 'Physical', 物理: 'Physical',
    none: 'None',
  };
  return map[raw.toLowerCase()] || 'None';
}

/** 从 Enka 原始 avatar JSON 读出面板（v2.md §4 避坑 2：1/4/7 白值，2000/2001/2002 + 20/22/23/28/26/40~46）。 */
export function panelFromRawAvatar(rawAvatar, element) {
  const fp = rawAvatar && rawAvatar.fightPropMap && typeof rawAvatar.fightPropMap === 'object' ? rawAvatar.fightPropMap : {};
  const get = (id) => (Number.isFinite(Number(fp[String(id)])) ? Number(fp[String(id)]) : null);
  const white = { hp: num(get(1)), atk: num(get(4)), def: num(get(7)) };
  let hp = get(2000);
  let atk = get(2001);
  let def = get(2002);
  // 总面板缺失时按「白值 + 固定值 + 百分比」兜底（Enka 总是有 2000 系，此处只防御异常输入）
  if (hp == null) hp = white.hp + num(get(2)) + num(get(3)) * white.hp;
  if (atk == null) atk = white.atk + num(get(5)) + num(get(6)) * white.atk;
  if (def == null) def = white.def + num(get(8)) + num(get(9)) * white.def;
  const normElement = normalizeElement(element);
  const elementPropId = ELEMENT_PROP[normElement] ?? null;
  const dmg = elementPropId != null ? num(get(elementPropId)) : num(get(30));
  const panel = {
    hp, atk, def,
    cr: num(get(20)),
    cd: num(get(22)),
    er: get(23) == null ? 1 : get(23), // Enka 对 100% 充能不返回 23 时应按 1 处理
    em: num(get(28)),
    heal: num(get(26)),
    dmg,
  };
  return { panel, white, element: normElement, elementPropId };
}

/** 外置 buffs → 面板增量（契约 §5.5 公式里的 buffs 项；% 对白值折算）。 */
export function buffsPanelOf(buffs, white) {
  const b = buffs || {};
  return {
    hp: num(b.hpFlat) + num(b.hpPct) * white.hp,
    atk: num(b.atkFlat) + num(b.atkPct) * white.atk,
    def: num(b.defFlat) + num(b.defPct) * white.def,
    cr: num(b.cr),
    cd: num(b.cd),
    er: num(b.er),
    em: num(b.em),
    heal: num(b.heal),
    dmg: num(b.dmg),
  };
}

/** 主词条 → 面板增量（只吃与角色元素匹配的伤害加成，其余元素伤/物伤忽略）。 */
export function mainContribution(mainKey, elementPropId, white) {
  const c = zeroPanel();
  if (!mainKey || !MAIN_SPEC[mainKey]) return c;
  const value = MAIN_SPEC[mainKey].value;
  switch (mainKey) {
    case 'hpFlat': c.hp += value; break;
    case 'hpPct': c.hp += value * white.hp; break;
    case 'atkFlat': c.atk += value; break;
    case 'atkPct': c.atk += value * white.atk; break;
    case 'defFlat': c.def += value; break;
    case 'defPct': c.def += value * white.def; break;
    case 'em': c.em += value; break;
    case 'er': c.er += value; break;
    case 'cr': c.cr += value; break;
    case 'cd': c.cd += value; break;
    case 'heal': c.heal += value; break;
    default:
      if (DMG_MAIN_KEYS.includes(mainKey) && MAIN_SPEC[mainKey].propId === elementPropId) c.dmg += value;
  }
  return c;
}

/** 副词条（key→value）→ 面板增量。 */
export function subsContribution(subs, white) {
  const c = zeroPanel();
  const entries = Array.isArray(subs) ? subs.map((s) => [s.key, s.value]) : Object.entries(subs || {});
  for (const [key, value] of entries) {
    if (!SUBSTAT_SPEC[key] || !Number.isFinite(value)) continue;
    switch (key) {
      case 'hpFlat': c.hp += value; break;
      case 'hpPct': c.hp += value * white.hp; break;
      case 'atkFlat': c.atk += value; break;
      case 'atkPct': c.atk += value * white.atk; break;
      case 'defFlat': c.def += value; break;
      case 'defPct': c.def += value * white.def; break;
      default: c[key] += value;
    }
  }
  return c;
}

/** 阈值比例：wPre*min(X,T)+wPost*max(0,X-T) 相对 X（X>0）。 */
function thresholdRatioOf(X, t) {
  if (!(X > 0)) return 1;
  const wPre = Number.isFinite(Number(t.wPre)) ? Number(t.wPre) : 1;
  const wPost = Number.isFinite(Number(t.wPost)) ? Number(t.wPost) : 0.5;
  return (wPre * Math.min(X, t.T) + wPost * Math.max(0, X - t.T)) / X;
}

/**
 * 面板 B 指标 D（契约 §5.5 模板；support 逐项归一化）。
 * @returns {{D:number, crEff:number}}
 */
function computeD(panel, profile, rules) {
  const crCap = rules.crCap !== false;
  const crEff = crCap ? Math.min(1, panel.cr) : panel.cr;
  const dmgFactor = 1 + panel.dmg;
  const emCoef = num(profile.emCurve && profile.emCurve.coef, profile.archetype === 'emTransform' ? 16 : 2.78);
  const emBase = Math.max(1e-6, num(profile.emCurve && profile.emCurve.base, profile.archetype === 'emTransform' ? 2000 : 1400));
  const emFactor = 1 + (emCoef * panel.em) / (emBase + panel.em);
  const archetype = profile.archetype || 'atkDamage';
  let D;
  switch (archetype) {
    case 'hpDamage':
      D = panel.hp * dmgFactor * (1 + crEff * panel.cd);
      break;
    case 'defDamage':
      D = panel.def * dmgFactor * (1 + crEff * panel.cd);
      break;
    case 'emHybrid': {
      const scale = profile.scalingStat || 'atk';
      const face = scale === 'hp' ? panel.hp : scale === 'def' ? panel.def : scale === 'em' ? 1 : panel.atk;
      D = face * dmgFactor * (1 + crEff * panel.cd) * emFactor;
      break;
    }
    case 'emTransform':
      D = dmgFactor * emFactor;
      break;
    case 'support': {
      const sw = profile.supportWeights || {};
      const norm = {
        hp: panel.hp / 10000,
        atk: panel.atk / 1000,
        def: panel.def / 1000,
        em: panel.em / 100,
        er: panel.er,
        cr: crEff,
        cd: panel.cd,
        heal: panel.heal,
        dmg: panel.dmg,
      };
      const raw = {
        hp: panel.hp, atk: panel.atk, def: panel.def, em: panel.em,
        er: panel.er, cr: crEff, cd: panel.cd, heal: panel.heal, dmg: panel.dmg,
      };
      D = 0;
      const thresholds = Array.isArray(profile.thresholds) ? profile.thresholds : [];
      for (const k of Object.keys(norm)) {
        const w = num(sw[k]);
        if (!w) continue;
        let ratio = 1;
        for (const t of thresholds) if (t.stat === k) ratio *= thresholdRatioOf(raw[k], t);
        D += w * norm[k] * ratio;
      }
      break;
    }
    case 'atkDamage':
    default:
      D = panel.atk * dmgFactor * (1 + crEff * panel.cd);
      break;
  }
  // 直伤模板：面板 HP/ATK/DEF/EM 阈值整体缩放（契约 §5.5「阈值修正」）
  if (archetype !== 'support' && Array.isArray(profile.thresholds)) {
    for (const t of profile.thresholds) {
      if (!t || !['hp', 'atk', 'def', 'em'].includes(t.stat)) continue;
      D *= thresholdRatioOf(panel[t.stat], t);
    }
  }
  return D;
}

/** 面板 B 指标（对外返回 {D, crEff}）。 */
export function panelD(panel, profile, rules) {
  const crEff = rules.crCap === false ? panel.cr : Math.min(1, panel.cr);
  return { D: computeD(panel, profile, rules), crEff };
}

// ======================================================================
// 六、A 模式（加权有效词条）参考实现
// ======================================================================

/** 小词条动态折算权重：w_flat = w_pct * maxFlat / (baseWhite * maxPct)。 */
function flatWeightOf(key, profile, white) {
  const w = num(profile.weights && profile.weights[key]);
  if (w > 0) return w;
  const pair = {
    hpFlat: ['hpPct', 'hp'], atkFlat: ['atkPct', 'atk'], defFlat: ['defPct', 'def'],
  }[key];
  if (!pair) return 0;
  const wp = num(profile.weights && profile.weights[pair[0]]);
  if (!(wp > 0)) return 0;
  const flatMax = SUBSTAT_SPEC[key].max;
  const pctMax = SUBSTAT_SPEC[pair[0]].max;
  const base = white[pair[1]];
  if (!(base > 0)) return 0;
  return (wp * flatMax) / (base * pctMax);
}

/**
 * 构造 A 模式打分上下文。
 * panelNoPiece = 当前面板去掉该槽位旧件（主词条+副词条）后的面板；
 * 外置 buffs 计入。阈值 headroom 用「面板中不含本件」的值（本件 = 新装入的候选件），
 * 由于新旧件主词条在重塑时相同，headroom = panelNoPiece + buffs。
 */
export function makeAScorer({ panel, white, profile, rules, oldPiece, newMainKey, elementPropId }) {
  const buffs = buffsPanelOf(profile.buffs, white);
  const oldContrib = oldPiece
    ? addPanel(mainContribution(oldPiece.mainKey, elementPropId, white), subsContribution(oldPiece.subs, white))
    : zeroPanel();
  const noPiece = subPanel(panel, oldContrib);
  const noPieceBuffed = addPanel(noPiece, buffs);
  const newMain = newMainKey ? mainContribution(newMainKey, elementPropId, white) : zeroPanel();
  const preCr = noPieceBuffed.cr + newMain.cr;
  const preEr = noPieceBuffed.er + newMain.er;
  const crCap = rules.crCap !== false;
  const crRemaining = Math.max(0, 1 - preCr);
  const thresholds = Array.isArray(profile.thresholds) ? profile.thresholds.filter((t) => t && ['hp', 'atk', 'def', 'em'].includes(t.stat)) : [];
  const preThreshold = { hp: noPieceBuffed.hp, atk: noPieceBuffed.atk, def: noPieceBuffed.def, em: noPieceBuffed.em };
  const thresholdOf = { hpFlat: 'hp', hpPct: 'hp', atkFlat: 'atk', atkPct: 'atk', defFlat: 'def', defPct: 'def', em: 'em' };

  const perUnit = {};
  for (const key of SUBSTAT_KEYS) {
    const w = flatWeightOf(key, profile, white);
    perUnit[key] = w / SUBSTAT_SPEC[key].max;
  }

  /** 单条副词条贡献分（绝对词条分）。 */
  function scoreSub(key, value) {
    const spec = SUBSTAT_SPEC[key];
    if (!spec || !Number.isFinite(value)) return 0;
    const per = perUnit[key];
    if (!per) return 0;
    if (key === 'cr') {
      const capped = crCap ? Math.min(value, crRemaining) : value;
      return per * capped;
    }
    const stat = thresholdOf[key];
    if (stat && thresholds.length) {
      const unit = spec.flat || key === 'em' ? 1 : white[stat];
      const panelUnits = value * unit;
      const tlist = thresholds
        .filter((t) => t.stat === stat)
        .map((t) => ({ b: Number(t.T) - preThreshold[stat], wPre: Number(t.wPre), wPost: Number(t.wPost) }))
        .sort((a, b) => a.b - b.b);
      if (tlist.length) {
        let total = 0;
        let prev = 0;
        for (let i = 0; i < tlist.length; i += 1) {
          const end = Math.min(tlist[i].b, panelUnits);
          if (end > prev) {
            const mid = (prev + end) / 2;
            let w = 1;
            for (const t of tlist) w *= mid < t.b ? t.wPre : t.wPost;
            total += w * (end - prev);
            prev = end;
          }
          if (prev >= panelUnits) break;
        }
        if (prev < panelUnits) {
          let w = 1;
          for (const t of tlist) w *= t.wPost;
          total += w * (panelUnits - prev);
        }
        return (per / unit) * total;
      }
    }
    return per * value;
  }

  function scoreAll(subs) {
    let s = 0;
    if (Array.isArray(subs)) for (const sub of subs) s += scoreSub(sub.key, sub.value);
    else for (const [k, v] of Object.entries(subs || {})) s += scoreSub(k, v);
    return s;
  }

  return {
    scoreSub,
    scoreAll,
    crRemaining,
    preCr,
    preEr,
    preThreshold,
    panelNoPiece: noPieceBuffed,
    // ER 底线判定用：候选面板 ER = preEr + (er 副词条值 || 0)
    candidateEr(erSubValue) {
      return preEr + (Number.isFinite(erSubValue) ? erSubValue : 0);
    },
  };
}

// ======================================================================
// 七、单件采样评估（重塑 / 祝圣之霜 / 掉落）
// ======================================================================

/**
 * B 模式候选评估器工厂：预计算「去掉旧件 + 候选主词条 + buffs」的基线面板，
 * 每次 evaluate 只叠加副词条面板贡献（避免每样本重建面板对象）。
 */
function makeBCandidateEvaluator({ panel, baseNoOld, buffs, white, profile, rules, Dold, mainKey, elementPropId }) {
  const mainC = mainContribution(mainKey, elementPropId, white);
  const p0 = addPanel(addPanel(baseNoOld, mainC), buffs);
  const erMin = num(profile.erMin, num(rules.erMin));
  const erMode = rules.erMode || 'hard';
  const erPenalty = Number.isFinite(rules.erPenalty) ? rules.erPenalty : 0.5;
  const oldCr = panel.cr + buffs.cr;
  const cand = zeroPanel();
  const out = { V: 0, ok: true, crDown: false, erBreak: false };

  function evaluate(subs, keys) {
    cand.hp = p0.hp;
    cand.atk = p0.atk;
    cand.def = p0.def;
    cand.cr = p0.cr;
    cand.cd = p0.cd;
    cand.er = p0.er;
    cand.em = p0.em;
    cand.heal = p0.heal;
    cand.dmg = p0.dmg;
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      if (!(key in subs)) continue;
      const v = subs[key];
      switch (key) {
        case 'hpFlat': cand.hp += v; break;
        case 'hpPct': cand.hp += v * white.hp; break;
        case 'atkFlat': cand.atk += v; break;
        case 'atkPct': cand.atk += v * white.atk; break;
        case 'defFlat': cand.def += v; break;
        case 'defPct': cand.def += v * white.def; break;
        case 'em': cand.em += v; break;
        case 'er': cand.er += v; break;
        case 'cr': cand.cr += v; break;
        case 'cd': cand.cd += v; break;
        default: break;
      }
    }
    const D = computeD(cand, profile, rules);
    out.V = Dold !== 0 ? D / Dold : 0;
    const breakEr = erMin > 0 && cand.er < erMin - 1e-9;
    out.ok = !(breakEr && erMode === 'hard');
    if (breakEr && erMode === 'soft') out.V *= erPenalty;
    out.crDown = cand.cr < oldCr - 1e-9;
    out.erBreak = breakEr;
    return out;
  }
  return { evaluate, p0 };
}

function accumulate(tally, V, ok, crDown, erBreak) {
  tally.samples += 1;
  if (crDown) tally.pCrDown += 1;
  if (erBreak) tally.pErBreak += 1;
  if (!ok) {
    tally.invalid += 1;
    return;
  }
  tally.valid += 1;
  tally.values[tally.valid - 1] = V;
  tally.sum += V;
  if (V > tally.oldV + 1e-9) {
    const d = V - tally.oldV;
    tally.wins += 1;
    tally.ePositive += d;
    tally.ePosSq += d * d;
  } else if (V < tally.oldV - 1e-9) {
    tally.down += 1;
  } else {
    tally.tie += 1;
  }
  tally.eNet += V - tally.oldV;
}

function newTally(oldV, samples) {
  return {
    oldV,
    samples: 0,
    valid: 0,
    invalid: 0,
    wins: 0,
    tie: 0,
    down: 0,
    sum: 0,
    ePositive: 0,
    ePosSq: 0,
    eNet: 0,
    pCrDown: 0,
    pErBreak: 0,
    values: new Float64Array(samples),
  };
}

function finalizeTally(t) {
  const n = t.samples || 1;
  const valid = t.valid;
  const cond = valid || 1;
  const arr = t.values.subarray(0, valid);
  arr.sort();
  const q = (p) => (valid ? arr[Math.min(valid - 1, Math.max(0, Math.ceil(p * valid) - 1))] : 0);
  return {
    samples: t.samples,
    valid,
    invalid: t.invalid,
    legalRate: valid / n,
    pInvalid: t.invalid / n,
    mean: t.sum / cond, // 与引擎 stats.mean 同口径：对合法结果条件归一
    meanAll: t.sum / n,
    pWin: t.wins / n, // 与引擎 win.pWin 同口径：非法不计入分子也不重归一
    pTie: t.tie / n,
    pDown: t.down / n,
    ePositive: t.ePositive / n,
    eNet: t.eNet / n,
    pCrDown: t.pCrDown / n,
    pErBreak: t.pErBreak / n,
    p50: q(0.5),
    p90: q(0.9),
    p95: q(0.95),
    max: valid ? arr[valid - 1] : 0,
    oldV: t.oldV,
    // 抽样标准误（用于「在 MC 噪声内一致」判定；ePositive 的方差用 E[d²] 估计）
    sePwin: Math.sqrt(Math.max(t.wins / n * (1 - t.wins / n), 0) / n),
    seEpositive: Math.sqrt(
      Math.max(t.ePosSq / n - (t.ePositive / n) ** 2, 0) / n
    ),
  };
}

/** 目标对照：确保 targets 与 keys 顺序对齐（sampleReset 假定前两位是目标）。 */
function alignTargets(piece, targets) {
  if (targets.length !== 2) throw new Error('targets 必须是 2 条');
  const keys = piece.subs.map((s) => s.key);
  for (const t of targets) if (!keys.includes(t)) throw new Error(`目标词条 ${t} 不在该件副词条中`);
  // sampleReset 用 piece.subs 顺序取 counts，需要重排 piece，使前两位 = targets
  const ordered = [];
  const used = new Set();
  for (const t of targets) {
    const sub = piece.subs.find((s) => s.key === t);
    ordered.push(sub);
    used.add(t);
  }
  for (const sub of piece.subs) if (!used.has(sub.key)) ordered.push(sub);
  return { ...piece, subs: ordered };
}

/**
 * 重塑（启圣之尘）MC 指标。
 * @param {object} p
 * @param {object} p.rawAvatar Enka 原始 avatar（含 fightPropMap / equipList）
 * @param {object} p.rawPiece  该槽位的 Enka 原始 equipList 项
 * @param {object} p.profile   引擎归一化后的 profile（mode A/B）
 * @param {object} p.rules
 * @param {string[]} p.targets 2 条目标副词条
 * @param {number} [p.samples=200000]
 * @param {number} [p.seed]
 */
export function mcResetMetrics({ rawAvatar, rawPiece, affixes, profile, rules, targets, samples = 200000, seed = 12345 }) {
  const piece = reconstructPiece(rawPiece, affixes);
  if (!piece) throw new Error('mcResetMetrics: 原始圣遗物无法还原（需 +20 五星）');
  const { panel, white, elementPropId } = panelFromRawAvatar(rawAvatar, profile.element);
  const oldPiece = { mainKey: piece.mainKey, subs: piece.subs };
  const buffs = buffsPanelOf(profile.buffs, white);
  const oldContrib = addPanel(mainContribution(piece.mainKey, elementPropId, white), subsContribution(piece.subs, white));
  const baseNoOld = subPanel(panel, oldContrib);
  const Dold = panelD(addPanel(panel, buffs), profile, rules).D;
  const erMin = num(profile.erMin, num(rules.erMin));
  const erMode = rules.erMode || 'hard';
  const erPenalty = Number.isFinite(rules.erPenalty) ? rules.erPenalty : 0.5;
  const tierTable = buildTierTable(affixes);
  const rng = mulberry32(seed);
  const aligned = alignTargets(piece, targets);
  const k = Number.isFinite(rules.dustK) ? rules.dustK : 2;
  const isA = profile.mode === 'A';

  let aScorer = null;
  let oldV = 1;
  if (isA) {
    aScorer = makeAScorer({ panel, white, profile, rules, oldPiece, newMainKey: piece.mainKey, elementPropId });
    oldV = aScorer.scoreAll(piece.subs.map((s) => ({ key: s.key, value: s.value })));
  }
  const tally = newTally(oldV, samples);
  const bEval = isA ? null : makeBCandidateEvaluator({
    panel, baseNoOld, buffs, white, profile, rules, Dold, mainKey: piece.mainKey, elementPropId,
  });
  const subKeys = aligned.subs.map((s) => s.key);
  // A 模式热路径：预取词条列表与旧件暴击贡献，避免每样本分配
  const aOldCrSub = piece.subs.find((s) => s.key === 'cr');
  const aOldCrScore = isA && aOldCrSub ? aScorer.scoreSub('cr', aOldCrSub.value) : 0;
  const scoreA = isA
    ? (subs) => {
        let s = 0;
        for (let j = 0; j < subKeys.length; j += 1) s += aScorer.scoreSub(subKeys[j], subs[subKeys[j]]);
        return s;
      }
    : null;

  for (let i = 0; i < samples; i += 1) {
    const subs = sampleReset({ piece: aligned, targets, k, rng, tiers: tierTable });
    if (isA) {
      const erSub = subs.er;
      const er = aScorer.preEr + (Number.isFinite(erSub) ? erSub : 0); // preEr 已含主词条与 buffs
      const breakEr = erMin > 0 && er < erMin - 1e-9;
      const ok = !(breakEr && erMode === 'hard');
      let V = scoreA(subs);
      if (breakEr && erMode === 'soft') V *= erPenalty;
      const crSub = subs.cr;
      const crScore = crSub != null ? aScorer.scoreSub('cr', crSub) : 0;
      accumulate(tally, V, ok, crScore < aOldCrScore - 1e-9, breakEr);
    } else {
      const r = bEval.evaluate(subs, subKeys);
      accumulate(tally, r.V, r.ok, r.crDown, r.erBreak);
    }
  }
  const res = finalizeTally(tally);
  res.k = k;
  res.N = piece.N;
  res.mode = profile.mode;
  return res;
}

/**
 * 祝圣之霜 MC 指标。
 * @param {object} p
 * @param {string} p.mainKey
 * @param {string[]} p.targets
 * @param {number} p.initial4Prob
 */
export function mcSynthMetrics({ rawAvatar, rawPiece, affixes, profile, rules, slot, mainKey, targets, samples = 200000, seed = 20261203 }) {
  const { panel, white, elementPropId } = panelFromRawAvatar(rawAvatar, profile.element);
  const oldPiece = reconstructPiece(rawPiece, affixes);
  const oldContrib = oldPiece
    ? addPanel(mainContribution(oldPiece.mainKey, elementPropId, white), subsContribution(oldPiece.subs, white))
    : zeroPanel();
  const baseNoOld = subPanel(panel, oldContrib);
  const buffs = buffsPanelOf(profile.buffs, white);
  const Dold = panelD(addPanel(panel, buffs), profile, rules).D;
  const erMin = num(profile.erMin, num(rules.erMin));
  const erMode = rules.erMode || 'hard';
  const erPenalty = Number.isFinite(rules.erPenalty) ? rules.erPenalty : 0.5;
  const initial4Prob = Number.isFinite(rules.initial4Prob) ? rules.initial4Prob : 0.2;
  const tierTable = buildTierTable(affixes);
  const rng = mulberry32(seed);
  const isA = profile.mode === 'A';

  let aScorer = null;
  let oldV = 1;
  if (isA) {
    aScorer = makeAScorer({
      panel, white, profile, rules,
      oldPiece: oldPiece ? { mainKey: oldPiece.mainKey, subs: oldPiece.subs } : null,
      newMainKey: mainKey,
      elementPropId,
    });
    oldV = oldPiece ? aScorer.scoreAll(oldPiece.subs.map((s) => ({ key: s.key, value: s.value }))) : 0;
  }
  const tally = newTally(oldV, samples);
  const bEval = isA ? null : makeBCandidateEvaluator({
    panel, baseNoOld, buffs, white, profile, rules, Dold, mainKey, elementPropId,
  });
  const aOldCrSub = oldPiece ? oldPiece.subs.find((s) => s.key === 'cr') : null;
  const aOldCrScore = isA && aOldCrSub ? aScorer.scoreSub('cr', aOldCrSub.value) : 0;
  const scoreA = isA
    ? (subs, keys) => {
        let s = 0;
        for (let j = 0; j < keys.length; j += 1) s += aScorer.scoreSub(keys[j], subs[keys[j]]);
        return s;
      }
    : null;

  for (let i = 0; i < samples; i += 1) {
    const synth = sampleSynth({ mainKey, targets, initial4Prob, rng, tiers: tierTable });
    if (isA) {
      const erSub = synth.subs.er;
      const er = aScorer.preEr + (Number.isFinite(erSub) ? erSub : 0);
      const breakEr = erMin > 0 && er < erMin - 1e-9;
      const ok = !(breakEr && erMode === 'hard');
      let V = scoreA(synth.subs, synth.keys);
      if (breakEr && erMode === 'soft') V *= erPenalty;
      const crSub = synth.subs.cr;
      const crScore = crSub != null ? aScorer.scoreSub('cr', crSub) : 0;
      accumulate(tally, V, ok, crScore < aOldCrScore - 1e-9, breakEr);
    } else {
      const r = bEval.evaluate(synth.subs, synth.keys);
      accumulate(tally, r.V, r.ok, r.crDown, r.erBreak);
    }
  }
  const res = finalizeTally(tally);
  res.mode = profile.mode;
  res.mainKey = mainKey;
  res.targets = targets.slice();
  res.initial4Prob = initial4Prob;
  return res;
}

/** profile.mains ∩ 槽位合法主词条（去重；空则回退全量），与契约 §5.7 的 M_slot 口径一致。 */
export function acceptedMainsOf(profile, slot) {
  const legal = SLOT_SPEC[slot].mains;
  const declared = (profile.mains && profile.mains[slot]) || [];
  const out = [];
  for (const key of declared) if (legal.includes(key) && MAIN_SPEC[key] && !out.includes(key)) out.push(key);
  return out.length ? out : legal.slice();
}

/**
 * 掉落基准 MC：采样「主词条 + 4 条副词条 + N 次强化」的随机圣遗物，
 * 用于独立估计 S_slot(v)=Σ_{m∈M} P_main(m)·P(V_drop≥v|main=m) 与 R(v)。
 * 返回 S/R 表供与引擎 makeResinCurve 对拍。
 */
export function mcDropMetrics({ rawAvatar, rawPiece, affixes, profile, rules, slot, vList = [1.0, 1.05, 1.1], samples = 200000, seed = 909090 }) {
  const { panel, white, elementPropId } = panelFromRawAvatar(rawAvatar, profile.element);
  const oldPiece = reconstructPiece(rawPiece, affixes);
  const oldContrib = oldPiece
    ? addPanel(mainContribution(oldPiece.mainKey, elementPropId, white), subsContribution(oldPiece.subs, white))
    : zeroPanel();
  const baseNoOld = subPanel(panel, oldContrib);
  const buffs = buffsPanelOf(profile.buffs, white);
  const Dold = panelD(addPanel(panel, buffs), profile, rules).D;
  const erMin = num(profile.erMin, num(rules.erMin));
  const erMode = rules.erMode || 'hard';
  const erPenalty = Number.isFinite(rules.erPenalty) ? rules.erPenalty : 0.5;
  const dropInitial4Prob = Number.isFinite(rules.dropInitial4Prob) ? rules.dropInitial4Prob : 0.2;
  const accepted = acceptedMainsOf(profile, slot);
  const acceptedSet = new Set(accepted);
  const legalMains = Object.keys(SLOT_SPEC[slot].dropWeights);
  const weightAll = legalMains.reduce((a, m) => a + SLOT_SPEC[slot].dropWeights[m], 0);
  const tierTable = buildTierTable(affixes);
  const rng = mulberry32(seed);
  const isA = profile.mode === 'A';
  const aScorers = new Map();
  const aScorerFor = (mainKey) => {
    let sc = aScorers.get(mainKey);
    if (!sc) {
      sc = makeAScorer({
        panel, white, profile, rules,
        oldPiece: oldPiece ? { mainKey: oldPiece.mainKey, subs: oldPiece.subs } : null,
        newMainKey: mainKey,
        elementPropId,
      });
      aScorers.set(mainKey, sc);
    }
    return sc;
  };
  const oldAScore = isA
    ? (oldPiece ? aScorerFor(accepted[0]).scoreAll(oldPiece.subs.map((s) => ({ key: s.key, value: s.value }))) : 0)
    : 1;
  const bEvals = new Map();
  const bEvalFor = (mainKey) => {
    let ev = bEvals.get(mainKey);
    if (!ev) {
      ev = makeBCandidateEvaluator({
        panel, baseNoOld, buffs, white, profile, rules, Dold, mainKey, elementPropId,
      });
      bEvals.set(mainKey, ev);
    }
    return ev;
  };

  const outV = new Float64Array(samples);
  const outAccepted = new Uint8Array(samples);
  const numerator = vList.map(() => 0);
  let nAccepted = 0;

  for (let i = 0; i < samples; i += 1) {
    const mainKey = sampleDropMain(slot, rng);
    const drop = sampleDrop({ mainKey, dropInitial4Prob, rng, tiers: tierTable });
    let V;
    let ok = true;
    if (isA) {
      const erSub = drop.subs.er;
      const sc = aScorerFor(mainKey);
      const er = sc.preEr + (Number.isFinite(erSub) ? erSub : 0);
      const breakEr = erMin > 0 && er < erMin - 1e-9;
      ok = !(breakEr && erMode === 'hard');
      V = sc.scoreAll(drop.subs);
      if (breakEr && erMode === 'soft') V *= erPenalty;
    } else {
      const r = bEvalFor(mainKey).evaluate(drop.subs, drop.keys);
      V = r.V;
      ok = r.ok;
    }
    if (!ok) {
      outV[i] = -Infinity;
      continue;
    }
    outV[i] = V;
    if (acceptedSet.has(mainKey)) {
      outAccepted[i] = 1;
      nAccepted += 1;
    }
  }

  for (let vi = 0; vi < vList.length; vi += 1) {
    const v = vi === 0 ? vList[0] : vList[vi];
    let hit = 0;
    let n = 0;
    for (let i = 0; i < samples; i += 1) {
      if (!outAccepted[i]) continue;
      n += 1;
      if (outV[i] >= v) hit += 1;
    }
    // S = Σ_{m∈M} P_main(m) P(V≥v|m) = W_all * E[ 1{main∈M} 1{V≥v} ]（主词条按掉落权重抽样）
    const S = n > 0 ? (hit / samples) * weightAll : 0;
    const denominator = rules.fiveStarPerRun * rules.targetSetProb * rules.slotProb;
    const cap = rules.tailCapResin;
    let R;
    let capped = false;
    if (!(S > 0)) {
      R = cap;
      capped = true;
    } else {
      R = rules.resinPerRun / (denominator * S);
      if (!(R > 0) || R > cap) {
        R = cap;
        capped = true;
      }
    }
    numerator[vi] = { v, S, R, capped, nAccepted, hit };
  }
  return { table: numerator, samples, weightAll, oldAScore, accepted, mode: profile.mode };
}

// ======================================================================
// 八、采样自检（不依赖引擎）：把随机过程与解析出来的解析期望对照
// ======================================================================

/** 重塑：在「A 模式线性权重」下，E[V_new] 有闭式解（用于检验采样器无偏）。 */
export function exactMeanResetLinear({ piece, targets, k, profile, white, tiers }) {
  const N = piece.N;
  const pH = exactClampedBinomialPMF(N, k);
  // E[H]=Σh·p；E[count_target] = E[H]/2；E[count_other] = (N-E[H])/2
  let EH = 0;
  for (let h = 0; h <= N; h += 1) EH += h * pH[h];
  const eCount = {};
  for (const key of piece.subs.map((s) => s.key)) {
    if (targets.includes(key)) eCount[key] = EH / 2;
    else eCount[key] = (N - EH) / 2;
  }
  let E = 0;
  for (const sub of piece.subs) {
    const w = flatWeightOf(sub.key, profile, white);
    const max = SUBSTAT_SPEC[sub.key].max;
    const table = (tiers && tiers[sub.key]) || SUBSTAT_SPEC[sub.key].tiers;
    const avgTier = table.reduce((a, b) => a + b, 0) / table.length;
    const meanValue = sub.initial + eCount[sub.key] * avgTier;
    E += (w / max) * meanValue;
  }
  return E;
}
