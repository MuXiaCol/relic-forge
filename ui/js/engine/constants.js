// relic-forge 计算引擎 · 静态常量
// 与 docs/contracts.md §5.9 对齐；数值来自规范 v2 §1.2 / §1.3。
// 纯 ESM，无副作用、无 DOM / Node 依赖（可在浏览器与 Node 下同时运行）。

/** 副词条定义（顺序固定，10 条）。max = 五星 1.0 档满值；weight = 无放回加权抽样权重。 */
export const SUBSTATS = [
  { key: 'hpFlat', propId: 2, label: '生命值', short: '小生命', max: 298.75, weight: 6, flat: true, pct: false, baseStatProp: 1 },
  { key: 'atkFlat', propId: 5, label: '攻击力', short: '小攻击', max: 19.45, weight: 6, flat: true, pct: false, baseStatProp: 4 },
  { key: 'defFlat', propId: 8, label: '防御力', short: '小防御', max: 23.15, weight: 6, flat: true, pct: false, baseStatProp: 7 },
  { key: 'hpPct', propId: 3, label: '生命值', short: '大生命', max: 0.0583, weight: 4, flat: false, pct: true },
  { key: 'atkPct', propId: 6, label: '攻击力', short: '大攻击', max: 0.0583, weight: 4, flat: false, pct: true },
  { key: 'defPct', propId: 9, label: '防御力', short: '大防御', max: 0.0729, weight: 4, flat: false, pct: true },
  { key: 'em', propId: 28, label: '元素精通', short: '精通', max: 23.31, weight: 4, flat: false, pct: false },
  { key: 'er', propId: 23, label: '元素充能效率', short: '充能', max: 0.0648, weight: 4, flat: false, pct: true },
  { key: 'cr', propId: 20, label: '暴击率', short: '暴击', max: 0.0389, weight: 3, flat: false, pct: true },
  { key: 'cd', propId: 22, label: '暴击伤害', short: '爆伤', max: 0.0777, weight: 3, flat: false, pct: true },
];

export const SUBSTAT_KEYS = SUBSTATS.map((s) => s.key);

export const SUBSTAT_BY_KEY = Object.fromEntries(SUBSTATS.map((s) => [s.key, s]));
export const SUBSTAT_BY_PROP_ID = Object.fromEntries(SUBSTATS.map((s) => [s.propId, s]));

/** 主词条定义。label 为中文名；flat 表示固定值（否则为百分比小数）。 */
export const MAIN_DEFS = {
  hpFlat: { propId: 2, label: '生命值', flat: true, pct: false, short: '生命' },
  hpPct: { propId: 3, label: '生命值', flat: false, pct: true, short: '生命%' },
  atkFlat: { propId: 5, label: '攻击力', flat: true, pct: false, short: '攻击' },
  atkPct: { propId: 6, label: '攻击力', flat: false, pct: true, short: '攻击%' },
  defFlat: { propId: 8, label: '防御力', flat: true, pct: false, short: '防御' },
  defPct: { propId: 9, label: '防御力', flat: false, pct: true, short: '防御%' },
  em: { propId: 28, label: '元素精通', flat: true, pct: false, short: '精通' },
  er: { propId: 23, label: '元素充能效率', flat: false, pct: true, short: '充能' },
  cr: { propId: 20, label: '暴击率', flat: false, pct: true, short: '暴击' },
  cd: { propId: 22, label: '暴击伤害', flat: false, pct: true, short: '爆伤' },
  heal: { propId: 26, label: '治疗加成', flat: false, pct: true, short: '治疗' },
  physicalDmg: { propId: 30, label: '物理伤害加成', flat: false, pct: true, short: '物伤' },
  pyroDmg: { propId: 40, label: '火元素伤害加成', flat: false, pct: true, short: '火伤' },
  electroDmg: { propId: 41, label: '雷元素伤害加成', flat: false, pct: true, short: '雷伤' },
  hydroDmg: { propId: 42, label: '水元素伤害加成', flat: false, pct: true, short: '水伤' },
  dendroDmg: { propId: 43, label: '草元素伤害加成', flat: false, pct: true, short: '草伤' },
  anemoDmg: { propId: 44, label: '风元素伤害加成', flat: false, pct: true, short: '风伤' },
  geoDmg: { propId: 45, label: '岩元素伤害加成', flat: false, pct: true, short: '岩伤' },
  cryoDmg: { propId: 46, label: '冰元素伤害加成', flat: false, pct: true, short: '冰伤' },
};

export const MAIN_KEYS = Object.keys(MAIN_DEFS);
export const MAIN_KEY_BY_PROP_ID = Object.fromEntries(Object.entries(MAIN_DEFS).map(([k, v]) => [v.propId, k]));

/** Enka `FIGHT_PROP_*` 字符串 → 规范化 key。 */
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

/** 槽位定义。dustCost/synthCost 为一次操作消耗的启圣之尘 / 祝圣之霜数量。 */
export const SLOTS = ['flower', 'plume', 'sands', 'goblet', 'circlet'];

export const SLOT_DEFS = {
  flower: {
    key: 'flower', label: '生之花', equipType: 'EQUIP_BRACER', dustCost: 1, synthCost: 1, synthLimit: 1,
    mains: ['hpFlat'],
  },
  plume: {
    key: 'plume', label: '死之羽', equipType: 'EQUIP_NECKLACE', dustCost: 1, synthCost: 1, synthLimit: 1,
    mains: ['atkFlat'],
  },
  sands: {
    key: 'sands', label: '时之沙', equipType: 'EQUIP_SHOES', dustCost: 2, synthCost: 2, synthLimit: 1,
    mains: ['hpPct', 'atkPct', 'defPct', 'er', 'em'],
  },
  goblet: {
    key: 'goblet', label: '空之杯', equipType: 'EQUIP_RING', dustCost: 2, synthCost: 4, synthLimit: 1,
    mains: ['hpPct', 'atkPct', 'defPct', 'em', 'pyroDmg', 'electroDmg', 'hydroDmg', 'dendroDmg', 'anemoDmg', 'geoDmg', 'cryoDmg', 'physicalDmg'],
  },
  circlet: {
    key: 'circlet', label: '理之冠', equipType: 'EQUIP_DRESS', dustCost: 2, synthCost: 3, synthLimit: 1,
    mains: ['hpPct', 'atkPct', 'defPct', 'em', 'cr', 'cd', 'heal'],
  },
};

export const SLOT_BY_EQUIP_TYPE = Object.fromEntries(Object.values(SLOT_DEFS).map((s) => [s.equipType, s.key]));

/** 主词条掉落权重（规范 §1.3）。花/羽固定主词条，权重记 1。 */
export const MAIN_DROP_WEIGHTS = {
  flower: { hpFlat: 1 },
  plume: { atkFlat: 1 },
  sands: { hpPct: 0.2668, atkPct: 0.2666, defPct: 0.2666, er: 0.1, em: 0.1 },
  goblet: {
    hpPct: 0.1925, atkPct: 0.1925, defPct: 0.19, em: 0.025,
    pyroDmg: 0.05, electroDmg: 0.05, hydroDmg: 0.05, dendroDmg: 0.05,
    anemoDmg: 0.05, geoDmg: 0.05, cryoDmg: 0.05, physicalDmg: 0.05,
  },
  circlet: { hpPct: 0.22, atkPct: 0.22, defPct: 0.22, cr: 0.1, cd: 0.1, heal: 0.1, em: 0.04 },
};

/** 圣遗物强化成长四档（满档比例）。 */
export const TIERS = [0.7, 0.8, 0.9, 1.0];

/** 元素定义：Enka 元素名 → 中文、伤害加成 propId、面板 dmg key。 */
export const ELEMENTS = {
  Ice: { label: '冰', propId: 46, dmgKey: 'cryo' },
  Wind: { label: '风', propId: 44, dmgKey: 'anemo' },
  Fire: { label: '火', propId: 40, dmgKey: 'pyro' },
  Water: { label: '水', propId: 42, dmgKey: 'hydro' },
  Electric: { label: '雷', propId: 41, dmgKey: 'electro' },
  Elec: { label: '雷', propId: 41, dmgKey: 'electro' }, // Enka 旧字段兼容
  Rock: { label: '岩', propId: 45, dmgKey: 'geo' },
  Grass: { label: '草', propId: 43, dmgKey: 'dendro' },
  None: { label: '无', propId: null, dmgKey: null },
  Physical: { label: '物理', propId: 30, dmgKey: null },
};

/** 面板 dmg 子键。 */
export const DMG_KEYS = ['pyro', 'electro', 'hydro', 'dendro', 'anemo', 'geo', 'cryo'];

/** 模板列表（规范 §2.2 五套模板；契约把攻击/生命/防御拆成 3 个 archetype key，共 6 个）。 */
export const ARCHETYPES = [
  { key: 'atkDamage', label: '攻击直伤' },
  { key: 'hpDamage', label: '生命直伤' },
  { key: 'defDamage', label: '防御直伤' },
  { key: 'emHybrid', label: '精通双暴' },
  { key: 'emTransform', label: '纯精通剧变' },
  { key: 'support', label: '纯功能辅助' },
];

export const ARCHETYPE_KEYS = ARCHETYPES.map((a) => a.key);

const zeroWeights = () => ({
  hpFlat: 0, hpPct: 0, atkFlat: 0, atkPct: 0, defFlat: 0, defPct: 0, em: 0, er: 0, cr: 0, cd: 0,
});
const zeroBuffs = () => ({
  hpFlat: 0, hpPct: 0, atkFlat: 0, atkPct: 0, defFlat: 0, defPct: 0, cr: 0, cd: 0, em: 0, er: 0, dmg: 0, heal: 0,
});
const zeroSupport = () => ({ hp: 0, atk: 0, def: 0, em: 0, er: 0, cr: 0, cd: 0, heal: 0, dmg: 0 });

/** 每个模板的默认 profile 片段。 */
export const ARCHETYPE_DEFAULTS = {
  atkDamage: {
    mode: 'B', scalingStat: 'atk',
    weights: { ...zeroWeights(), atkFlat: 0.6, atkPct: 1, em: 0.05, er: 0.2, cr: 1, cd: 1 },
    mains: { sands: ['atkPct'], goblet: ['atkPct'], circlet: ['cr', 'cd'] },
    buffs: zeroBuffs(), supportWeights: zeroSupport(), emCurve: { coef: 2.78, base: 1400 }, erMin: 0, thresholds: [],
  },
  hpDamage: {
    mode: 'B', scalingStat: 'hp',
    weights: { ...zeroWeights(), hpFlat: 0.6, hpPct: 1, atkFlat: 0, atkPct: 0.1, em: 0.05, er: 0.2, cr: 1, cd: 1 },
    mains: { sands: ['hpPct'], goblet: ['hpPct'], circlet: ['cr', 'cd'] },
    buffs: zeroBuffs(), supportWeights: zeroSupport(), emCurve: { coef: 2.78, base: 1400 }, erMin: 0, thresholds: [],
  },
  defDamage: {
    mode: 'B', scalingStat: 'def',
    weights: { ...zeroWeights(), defFlat: 0.6, defPct: 1, atkFlat: 0, atkPct: 0.1, em: 0.05, er: 0.2, cr: 1, cd: 1 },
    mains: { sands: ['defPct'], goblet: ['defPct'], circlet: ['cr', 'cd'] },
    buffs: zeroBuffs(), supportWeights: zeroSupport(), emCurve: { coef: 2.78, base: 1400 }, erMin: 0, thresholds: [],
  },
  emHybrid: {
    mode: 'B', scalingStat: 'atk',
    weights: { ...zeroWeights(), hpFlat: 0.2, hpPct: 0.2, atkFlat: 0.5, atkPct: 1, em: 0.8, er: 0.2, cr: 1, cd: 1 },
    mains: { sands: ['em', 'atkPct'], goblet: ['atkPct'], circlet: ['cr', 'cd'] },
    buffs: zeroBuffs(), supportWeights: zeroSupport(), emCurve: { coef: 2.78, base: 1400 }, erMin: 0, thresholds: [],
  },
  emTransform: {
    mode: 'B', scalingStat: 'em',
    weights: { ...zeroWeights(), hpFlat: 0.2, hpPct: 0.2, atkFlat: 0.2, atkPct: 0.2, defFlat: 0.2, defPct: 0.2, em: 1, er: 0.6, cr: 0, cd: 0 },
    mains: { sands: ['em'], goblet: ['em'], circlet: ['em'] },
    buffs: zeroBuffs(), supportWeights: zeroSupport(), emCurve: { coef: 16, base: 2000 }, erMin: 0, thresholds: [],
  },
  support: {
    mode: 'B', scalingStat: 'atk',
    weights: { ...zeroWeights(), hpFlat: 0.4, hpPct: 0.8, atkFlat: 0.4, atkPct: 0.8, defFlat: 0.4, defPct: 0.8, em: 0.3, er: 0.8, cr: 0, cd: 0 },
    mains: { sands: ['hpPct', 'er', 'atkPct'], goblet: ['hpPct', 'atkPct'], circlet: ['heal', 'hpPct'] },
    buffs: zeroBuffs(),
    supportWeights: { hp: 1, atk: 0.5, def: 0.5, em: 0, er: 1, cr: 0, cd: 0, heal: 1, dmg: 0 },
    emCurve: { coef: 2.78, base: 1400 }, erMin: 0, thresholds: [],
  },
};

/** 启圣之尘档位 → 保底次数 k。 */
export const DUST_TIERS = {
  normal: { key: 'normal', label: '常规重塑', k: 2 },
  advanced: { key: 'advanced', label: '高阶重塑', k: 3 },
  oracle: { key: 'oracle', label: '谕告重塑', k: 4 },
};

export const DUST_TIER_KEYS = Object.keys(DUST_TIERS);

/** 默认求解设置（契约 §5.3）。 */
export const DEFAULT_RULES = {
  dustTier: 'normal',
  initial4Prob: 0.2,
  dropInitial4Prob: 0.2,
  crCap: true,
  erMode: 'hard',
  erPenalty: 0.5,
  objective: 'resinPerCost',
  resinPerRun: 20,
  fiveStarPerRun: 1.065,
  targetSetProb: 0.5,
  slotProb: 0.2,
  tailCapResin: 300000,
  dropSecondariesLimit: null,
};

/** 面板维度中文名（阈值 / 报告用）。 */
export const STAT_LABELS = {
  hp: '生命值', atk: '攻击力', def: '防御力', em: '元素精通', er: '元素充能效率',
  cr: '暴击率', cd: '暴击伤害', dmg: '伤害加成', heal: '治疗加成',
};

/** 可配置阈值的目标面板量。 */
export const THRESHOLD_STATS = ['hp', 'atk', 'def', 'em'];

/** 副词条 key → 面板维度 / 面板换算来源。 */
export const SUBSTAT_PANEL = {
  hpFlat: { dim: 'hp', base: null },
  hpPct: { dim: 'hp', base: 1 },
  atkFlat: { dim: 'atk', base: null },
  atkPct: { dim: 'atk', base: 4 },
  defFlat: { dim: 'def', base: null },
  defPct: { dim: 'def', base: 7 },
  em: { dim: 'em', base: null },
  er: { dim: 'er', base: null },
  cr: { dim: 'cr', base: null },
  cd: { dim: 'cd', base: null },
};

/** 模板里能吃到阈值修正的 archetype（support 走逐项修正，单独实现）。 */
export const QUANT_TEMPLATES = ['atkDamage', 'hpDamage', 'defDamage', 'emHybrid', 'emTransform'];

/** 元素名归一化（含 Enka 别名 / 中文名 / 大小写）。 */
export function normalizeElement(name) {
  if (!name) return 'None';
  const raw = String(name).trim();
  if (ELEMENTS[raw]) return raw === 'Elec' ? 'Electric' : raw;
  const lower = raw.toLowerCase();
  const alias = {
    ice: 'Ice', cryo: 'Ice', 冰: 'Ice',
    wind: 'Wind', anemo: 'Wind', 风: 'Wind',
    fire: 'Fire', pyro: 'Fire', 火: 'Fire',
    water: 'Water', hydro: 'Water', 水: 'Water',
    electric: 'Electric', elec: 'Electric', electro: 'Electric', 雷: 'Electric',
    rock: 'Rock', geo: 'Rock', 岩: 'Rock',
    grass: 'Grass', dendro: 'Grass', 草: 'Grass',
    none: 'None', physical: 'Physical', 物理: 'Physical',
  };
  return alias[lower] || 'None';
}

/** 元素对应的面板 dmg key（None / Physical → null，用 physicalDmg 字段）。 */
export function elementDmgKey(element) {
  const e = ELEMENTS[normalizeElement(element)];
  return e ? e.dmgKey : null;
}

/**
 * 4 件套实战加成白名单（按 Enka `flat.setNameTextMapHash` 索引，迭代 2 §B2）。
 * 只填外置 buffs；2 件套已包含在 Enka 面板中，绝不重复计。
 */
export const SET_BONUS_WHITELIST = {
  '730759547': {
    setId: 15031,
    name: '逐影猎人',
    buffs: { cr: 0.36 },
    desc: '4件套：生命值提升/降低时暴击率 +12%/层（按满层 3 层共 +36% 计）',
  },
  '1605751859': {
    setId: 15041,
    name: '穹境示现之夜',
    buffs: { cr: 0.30 },
    desc: '4件套：暴击率 +30%',
  },
  '2725855635': {
    setId: 15038,
    name: '黑曜秘典',
    buffs: { cr: 0.40 },
    desc: '4件套：暴击率 +40%',
  },
  '1959650699': {
    setId: 14001,
    name: '冰风迷途的勇士',
    buffs: { cr: 0.20 },
    desc: '4件套：攻击冻结/冰附着敌人时暴击率 +20%',
  },
  '797656147': {
    setId: 15021,
    name: '华馆梦醒形骸记',
    buffs: { defPct: 0.24 },
    desc: '4件套：防御力 +24%（岩伤等其余效果不计）',
  },
  '1931332699': {
    setId: 15023,
    name: '辰砂往生录',
    buffs: { atkPct: 0.48 },
    desc: '4件套：攻击力 +48%',
  },
  '1048849443': {
    setId: 15048,
    name: '炉火融炼之心',
    buffs: { atkPct: 0.12 },
    desc: '4件套：攻击力 +12%',
  },
};

/** setNameId → 白名单 hash 反查（Enka 6.x 的 setNameTextMapHash 有更新，用 setId 兜底匹配）。 */
export const SET_BONUS_BY_SET_ID = Object.fromEntries(
  Object.entries(SET_BONUS_WHITELIST)
    .filter(([, v]) => v.setId != null)
    .map(([hash, v]) => [v.setId, hash])
);

/** 完整常量对象（`import { constants }` 用）。 */
export const constants = {
  SUBSTATS,
  SUBSTAT_KEYS,
  SUBSTAT_BY_KEY,
  SUBSTAT_BY_PROP_ID,
  MAIN_DEFS,
  MAIN_KEYS,
  MAIN_KEY_BY_PROP_ID,
  FIGHT_PROP_TO_KEY,
  SLOTS,
  SLOT_DEFS,
  SLOT_BY_EQUIP_TYPE,
  MAIN_DROP_WEIGHTS,
  TIERS,
  ELEMENTS,
  DMG_KEYS,
  ARCHETYPES,
  ARCHETYPE_DEFAULTS,
  DUST_TIERS,
  DEFAULT_RULES,
  STAT_LABELS,
  THRESHOLD_STATS,
  SUBSTAT_PANEL,
  SET_BONUS_WHITELIST,
  SET_BONUS_BY_SET_ID,
};
