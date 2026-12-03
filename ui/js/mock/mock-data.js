// ui/js/mock/mock-data.js
// 内置演示数据：?mock=1 / 引擎或静态数据缺失时的兜底。
// 形状严格对齐 docs/contracts.md §5.2（snapshot/avatar/piece）、§5.4（profile）、
// §4（静态数据）、§5.9（constants），不依赖 ui/data 与 ui/js/engine。
//
// 注意：这是 UI 演示数据，不是真实游戏数据；数值只求「看起来合理、形状正确」。

const TIERS = [0.7, 0.8, 0.9, 1.0];

/** 副词条（10 条，顺序固定，与引擎 constants.SUBSTATS 一致） */
const SUBSTATS = [
  { key: 'hpFlat', propId: 2, label: '生命值', short: '小生命', max: 298.75, weight: 6, flat: true, pct: false, baseStatProp: 1 },
  { key: 'atkFlat', propId: 5, label: '攻击力', short: '小攻击', max: 19.45, weight: 6, flat: true, pct: false, baseStatProp: 4 },
  { key: 'defFlat', propId: 8, label: '防御力', short: '小防御', max: 23.15, weight: 6, flat: true, pct: false, baseStatProp: 7 },
  { key: 'hpPct', propId: 3, label: '生命值', short: '大生命', max: 0.0583, weight: 4, flat: false, pct: true },
  { key: 'atkPct', propId: 6, label: '攻击力', short: '大攻击', max: 0.0583, weight: 4, flat: false, pct: true },
  { key: 'defPct', propId: 9, label: '防御力', short: '大防御', max: 0.0729, weight: 4, flat: false, pct: true },
  { key: 'em', propId: 28, label: '元素精通', short: '精通', max: 23.31, weight: 4, flat: true, pct: false },
  { key: 'er', propId: 23, label: '元素充能效率', short: '充能', max: 0.0648, weight: 4, flat: false, pct: true },
  { key: 'cr', propId: 20, label: '暴击率', short: '暴击', max: 0.0389, weight: 3, flat: false, pct: true },
  { key: 'cd', propId: 22, label: '暴击伤害', short: '爆伤', max: 0.0777, weight: 3, flat: false, pct: true },
];

const SUBSTAT_KEYS = SUBSTATS.map((s) => s.key);
const SUBSTAT_BY_KEY = Object.fromEntries(SUBSTATS.map((s) => [s.key, s]));

/** 主词条定义（UI 只需要 label/pct/flat；propId 用于和副词条查重） */
const MAIN_DEFS = {
  hpFlat: { propId: 2, label: '生命值', flat: true },
  hpPct: { propId: 3, label: '生命值', pct: true },
  atkFlat: { propId: 5, label: '攻击力', flat: true },
  atkPct: { propId: 6, label: '攻击力', pct: true },
  defFlat: { propId: 8, label: '防御力', flat: true },
  defPct: { propId: 9, label: '防御力', pct: true },
  em: { propId: 28, label: '元素精通', flat: true },
  er: { propId: 23, label: '元素充能效率', pct: true },
  cr: { propId: 20, label: '暴击率', pct: true },
  cd: { propId: 22, label: '暴击伤害', pct: true },
  heal: { propId: 26, label: '治疗加成', pct: true },
  physicalDmg: { propId: 30, label: '物理伤害加成', pct: true },
  pyroDmg: { propId: 40, label: '火元素伤害加成', pct: true },
  electroDmg: { propId: 41, label: '雷元素伤害加成', pct: true },
  hydroDmg: { propId: 42, label: '水元素伤害加成', pct: true },
  dendroDmg: { propId: 43, label: '草元素伤害加成', pct: true },
  anemoDmg: { propId: 44, label: '风元素伤害加成', pct: true },
  geoDmg: { propId: 45, label: '岩元素伤害加成', pct: true },
  cryoDmg: { propId: 46, label: '冰元素伤害加成', pct: true },
};

const SLOTS = ['flower', 'plume', 'sands', 'goblet', 'circlet'];

const SLOT_DEFS = {
  flower: { label: '生之花', equipType: 'EQUIP_BRACER', dustCost: 1, synthCost: 1, synthLimit: 1, mains: ['hpFlat'] },
  plume: { label: '死之羽', equipType: 'EQUIP_NECKLACE', dustCost: 1, synthCost: 1, synthLimit: 1, mains: ['atkFlat'] },
  sands: {
    label: '时之沙',
    equipType: 'EQUIP_SHOES',
    dustCost: 2,
    synthCost: 2,
    synthLimit: 1,
    mains: ['hpPct', 'atkPct', 'defPct', 'er', 'em'],
  },
  goblet: {
    label: '空之杯',
    equipType: 'EQUIP_GOBLET',
    dustCost: 2,
    synthCost: 4,
    synthLimit: 1,
    mains: [
      'hpPct', 'atkPct', 'defPct', 'pyroDmg', 'electroDmg', 'hydroDmg', 'dendroDmg',
      'anemoDmg', 'geoDmg', 'cryoDmg', 'physicalDmg', 'em',
    ],
  },
  circlet: {
    label: '理之冠',
    equipType: 'EQUIP_HEAD',
    dustCost: 2,
    synthCost: 3,
    synthLimit: 1,
    mains: ['hpPct', 'atkPct', 'defPct', 'cr', 'cd', 'heal', 'em'],
  },
};

const MAIN_DROP_WEIGHTS = {
  sands: { hpPct: 0.2668, atkPct: 0.2666, defPct: 0.2666, er: 0.1, em: 0.1 },
  goblet: {
    hpPct: 0.1925, atkPct: 0.1925, defPct: 0.19,
    pyroDmg: 0.05, electroDmg: 0.05, hydroDmg: 0.05, dendroDmg: 0.05,
    anemoDmg: 0.05, geoDmg: 0.05, cryoDmg: 0.05, physicalDmg: 0.05, em: 0.025,
  },
  circlet: { hpPct: 0.22, atkPct: 0.22, defPct: 0.22, cr: 0.1, cd: 0.1, heal: 0.1, em: 0.04 },
};

const ELEMENTS = {
  Ice: { label: '冰', propId: 46, color: '#7FD3E8', mainKey: 'cryoDmg' },
  Fire: { label: '火', propId: 40, color: '#EF7938', mainKey: 'pyroDmg' },
  Water: { label: '水', propId: 42, color: '#3D9BE9', mainKey: 'hydroDmg' },
  Electric: { label: '雷', propId: 41, color: '#B08FC4', mainKey: 'electroDmg' },
  Wind: { label: '风', propId: 44, color: '#74C2A8', mainKey: 'anemoDmg' },
  Rock: { label: '岩', propId: 45, color: '#F0B23D', mainKey: 'geoDmg' },
  Grass: { label: '草', propId: 43, color: '#A5C83B', mainKey: 'dendroDmg' },
  None: { label: '无', propId: null, color: '#98A2B3', mainKey: 'physicalDmg' },
};

const ARCHETYPES = [
  { key: 'atkDamage', label: '攻击直伤' },
  { key: 'hpDamage', label: '生命直伤' },
  { key: 'defDamage', label: '防御直伤' },
  { key: 'emHybrid', label: '精通双暴混合' },
  { key: 'emTransform', label: '纯精通剧变' },
  { key: 'support', label: '纯功能辅助' },
];

const EMPTY_WEIGHTS = { hpFlat: 0, atkFlat: 0, defFlat: 0, hpPct: 0, atkPct: 0, defPct: 0, em: 0, er: 0, cr: 0, cd: 0 };
const EMPTY_BUFFS = { hpFlat: 0, hpPct: 0, atkFlat: 0, atkPct: 0, defFlat: 0, defPct: 0, cr: 0, cd: 0, em: 0, er: 0, dmg: 0, heal: 0 };
const EMPTY_SUPPORT = { hp: 0, atk: 0, def: 0, em: 0, er: 0, cr: 0, cd: 0, heal: 0, dmg: 0 };

function pickGobletMain(element) {
  const e = ELEMENTS[element] || ELEMENTS.None;
  return e.mainKey || 'physicalDmg';
}

const ARCHETYPE_DEFAULTS = {
  atkDamage: {
    weights: { atkPct: 1, atkFlat: 0, em: 0.1, er: 0.3, cr: 1, cd: 1 },
    scalingStat: 'atk',
    erMin: 1.2,
  },
  hpDamage: {
    weights: { hpPct: 1, hpFlat: 0, em: 0.2, er: 0.2, cr: 1, cd: 1 },
    scalingStat: 'hp',
    erMin: 0,
  },
  defDamage: {
    weights: { defPct: 1, defFlat: 0, em: 0.1, er: 0.3, cr: 1, cd: 1 },
    scalingStat: 'def',
    erMin: 1.0,
  },
  emHybrid: {
    weights: { em: 1, atkPct: 0.3, er: 0.3, cr: 0.8, cd: 0.8 },
    scalingStat: 'em',
    erMin: 1.0,
  },
  emTransform: {
    weights: { em: 1, er: 0.4 },
    scalingStat: 'em',
    erMin: 1.0,
  },
  support: {
    weights: { hpPct: 1, er: 0.6 },
    scalingStat: 'hp',
    erMin: 1.2,
    supportWeights: { hp: 1, er: 0.6 },
  },
};

function desertDefaults(len) {
  return Array.isArray(len) ? len : [];
}

/** 依据元素/模板生成默认 profile（infer/normalize 用） */
function archetypeProfile(avatar, archetypeKey, profileName, mode = 'B') {
  const key = ARCHETYPE_DEFAULTS[archetypeKey] ? archetypeKey : 'atkDamage';
  const def = ARCHETYPE_DEFAULTS[key];
  const element = avatar.element || 'None';
  const elementDef = ELEMENTS[element] || ELEMENTS.None;
  const mains = {
    sands: key === 'support' || key === 'hpDamage' ? ['hpPct'] : key === 'defDamage' ? ['defPct'] : key === 'emHybrid' || key === 'emTransform' ? ['em'] : ['atkPct'],
    goblet: [elementDef.mainKey || 'physicalDmg'],
    circlet: key === 'support' ? ['hpPct'] : key === 'emTransform' ? ['em'] : ['cr', 'cd'],
  };
  if (key === 'hpDamage') mains.goblet = [elementDef.mainKey, 'hpPct'];
  if (key === 'emHybrid') mains.goblet = [elementDef.mainKey, 'em'];
  if (key === 'emTransform') mains.circlet = ['em'];
  if (key === 'support') {
    mains.sands = ['hpPct'];
    mains.goblet = ['hpPct'];
    mains.circlet = ['hpPct'];
  }
  return {
    id: `${avatar.avatarId}-${key}`,
    name: profileName,
    archetype: key,
    mode,
    element,
    scalingStat: def.scalingStat,
    weights: { ...EMPTY_WEIGHTS, ...def.weights },
    mains,
    buffs: { ...EMPTY_BUFFS },
    erMin: def.erMin || 0,
    thresholds: [],
    emCurve: key === 'emTransform' ? { coef: 16, base: 2000 } : { coef: 2.78, base: 1400 },
    supportWeights: { ...EMPTY_SUPPORT, ...(def.supportWeights || {}) },
    notes: '',
  };
}

/* ------------------------------------------------------------------ */
/* 静态数据                                                            */
/* ------------------------------------------------------------------ */

const MAIN_VALUE_BY_KEY = {
  hpFlat: 4780,
  atkFlat: 311,
  hpPct: 0.466,
  atkPct: 0.466,
  defPct: 0.583,
  em: 186.5,
  er: 0.518,
  cr: 0.311,
  cd: 0.622,
  heal: 0.359,
  physicalDmg: 0.583,
  pyroDmg: 0.466,
  electroDmg: 0.466,
  hydroDmg: 0.466,
  dendroDmg: 0.466,
  anemoDmg: 0.466,
  geoDmg: 0.466,
  cryoDmg: 0.466,
};

const MOCK_SETS = {
  14001: '冰风迷途的勇士',
  14003: '千岩牢固',
  15001: '炽烈的炎之魔女',
  15008: '苍白之火',
  15030: '绝缘之旗印',
  15031: '追忆之注连',
  15041: '深林的记忆',
  15042: '饰金之梦',
};

/** 4 件套白名单 hash（迭代 2 §B2），mock 只收冰风用来演示 detected */
const MOCK_SET_HASHES = {
  14001: '1959650699',
};

export const MOCK_SET_BONUS_WHITELIST = {
  '1959650699': { name: '冰风迷途的勇士', buffs: { cr: 0.2 }, desc: '暴击率 +20%' },
};

const MOCK_CHARS = {
  10000002: { name: '神里绫华', element: 'Ice', weapon: 'WEAPON_SWORD_ONE_HAND', rarity: 5 },
  10000046: { name: '胡桃', element: 'Fire', weapon: 'WEAPON_POLE', rarity: 5 },
  10000030: { name: '钟离', element: 'Rock', weapon: 'WEAPON_POLE', rarity: 5 },
  10000073: { name: '纳西妲', element: 'Grass', weapon: 'WEAPON_CATALYST', rarity: 5 },
};

export const MOCK_META = {
  version: '2026-12-03',
  source: 'relic-forge 内置演示数据',
  gameVersionHint: '6.x',
  generatedAt: '2026-12-03T08:00:00.000Z',
};

export const MOCK_CONSTANTS = {
  SUBSTATS,
  SUBSTAT_KEYS,
  MAIN_DEFS,
  SLOTS,
  SLOT_DEFS,
  MAIN_DROP_WEIGHTS,
  TIERS,
  ELEMENTS,
  ARCHETYPES,
  ARCHETYPE_DEFAULTS,
  DEFAULT_RULES: {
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
  },
};

/** 生成 affixes.json 形状（mock 引擎不靠它解析，但 UI/调试可能读取） */
function buildAffixes() {
  const out = {};
  for (const s of SUBSTATS) {
    for (let t = 0; t < 4; t += 1) {
      const id = 500000 + s.propId * 1000 + t + 1;
      out[String(id)] = [s.propId, Number((s.max * TIERS[t]).toFixed(5))];
    }
  }
  return out;
}

function buildMainstats() {
  const inner = {};
  for (const [key, def] of Object.entries(MAIN_DEFS)) {
    inner[String(def.propId)] = MAIN_VALUE_BY_KEY[key] ?? 0;
  }
  inner['2'] = 4780;
  inner['5'] = 311;
  return { '5:20': inner, '4:16': { '2': 2523, '3': 0.28, '5': 166, '6': 0.28, '8': 395, '9': 0.35, '20': 0.187, '22': 0.373, '23': 0.31, '28': 100 } };
}

/** 返回契约 §4 的 staticData 集合 */
export function mockStaticData() {
  return {
    affixes: buildAffixes(),
    mainstats: buildMainstats(),
    sets: { ...MOCK_SETS },
    chars: { ...MOCK_CHARS },
    locZh: Object.fromEntries(
      Object.entries(MOCK_SETS).map(([id, name]) => [id, name]).concat(Object.entries(MOCK_CHARS).map(([id, c]) => [id, c.name]))
    ),
    presets: buildPresets(),
    meta: { ...MOCK_META },
    // 内部演示用的元信息（引擎会忽略）
    demo: { source: 'builtin', snapshot: mockSnapshot },
  };
}

function buildPresets() {
  const make = (avatarId, name, profiles) => ({ name, profiles });
  return {
    version: 1,
    characters: {
      10000002: make(10000002, '神里绫华', [
        {
          id: 'ayaka-main', name: '主 C · 冻结', archetype: 'atkDamage', mode: 'B', element: 'Ice', scalingStat: 'atk',
          weights: { hpFlat: 0, atkFlat: 0, defFlat: 0, hpPct: 0, atkPct: 1, defPct: 0, em: 0.2, er: 0.2, cr: 1, cd: 1 },
          mains: { sands: ['atkPct'], goblet: ['cryoDmg', 'atkPct'], circlet: ['cr', 'cd'] },
          buffs: { hpFlat: 0, hpPct: 0, atkFlat: 0, atkPct: 0, defFlat: 0, defPct: 0, cr: 0.2, cd: 0, em: 0, er: 0, dmg: 0, heal: 0 },
          erMin: 1.2, thresholds: [], emCurve: { coef: 2.78, base: 1400 },
          supportWeights: { hp: 0, atk: 0, def: 0, em: 0, er: 0, cr: 0, cd: 0, heal: 0, dmg: 0 },
          notes: '默认按冻结双冰环境计入 20% 暴击拐。',
        },
        {
          id: 'ayaka-burst', name: '速切副 C · 充能', archetype: 'atkDamage', mode: 'A', element: 'Ice', scalingStat: 'atk',
          weights: { hpFlat: 0, atkFlat: 0, defFlat: 0, hpPct: 0, atkPct: 0.9, defPct: 0, em: 0.1, er: 0.8, cr: 1, cd: 1 },
          mains: { sands: ['atkPct', 'er'], goblet: ['cryoDmg'], circlet: ['cr', 'cd'] },
          buffs: { hpFlat: 0, hpPct: 0, atkFlat: 0, atkPct: 0, defFlat: 0, defPct: 0, cr: 0, cd: 0, em: 0, er: 0, dmg: 0, heal: 0 },
          erMin: 1.6, thresholds: [], emCurve: { coef: 2.78, base: 1400 },
          supportWeights: { hp: 0, atk: 0, def: 0, em: 0, er: 0, cr: 0, cd: 0, heal: 0, dmg: 0 },
          notes: '速切玩法，充能权重更高。',
        },
      ]),
      10000046: make(10000046, '胡桃', [
        {
          id: 'hutao-vape', name: '蒸发主 C', archetype: 'hpDamage', mode: 'B', element: 'Fire', scalingStat: 'hp',
          weights: { hpFlat: 0, atkFlat: 0, defFlat: 0, hpPct: 1, atkPct: 0, defPct: 0, em: 0.4, er: 0.1, cr: 1, cd: 1 },
          mains: { sands: ['hpPct', 'em'], goblet: ['pyroDmg'], circlet: ['cr', 'cd'] },
          buffs: { hpFlat: 0, hpPct: 0, atkFlat: 0, atkPct: 0, defFlat: 0, defPct: 0, cr: 0, cd: 0, em: 0, er: 0, dmg: 0, heal: 0 },
          erMin: 0, thresholds: [{ stat: 'hp', T: 30000, wPre: 1, wPost: 0.7 }], emCurve: { coef: 2.78, base: 1400 },
          supportWeights: { hp: 0, atk: 0, def: 0, em: 0, er: 0, cr: 0, cd: 0, heal: 0, dmg: 0 },
          notes: '生命值 30000 为阈值线，超过后收益降权。',
        },
        {
          id: 'hutao-mono', name: '纯火直伤', archetype: 'hpDamage', mode: 'A', element: 'Fire', scalingStat: 'hp',
          weights: { hpFlat: 0, atkFlat: 0, defFlat: 0, hpPct: 1, atkPct: 0, defPct: 0, em: 0.1, er: 0.1, cr: 1, cd: 1 },
          mains: { sands: ['hpPct'], goblet: ['pyroDmg'], circlet: ['cd', 'cr'] },
          buffs: { hpFlat: 0, hpPct: 0, atkFlat: 0, atkPct: 0, defFlat: 0, defPct: 0, cr: 0.12, cd: 0, em: 0, er: 0, dmg: 0, heal: 0 },
          erMin: 0, thresholds: [], emCurve: { coef: 2.78, base: 1400 },
          supportWeights: { hp: 0, atk: 0, def: 0, em: 0, er: 0, cr: 0, cd: 0, heal: 0, dmg: 0 },
          notes: '',
        },
      ]),
      10000030: make(10000030, '钟离', [
        {
          id: 'zhongli-shield', name: '盾辅 · 生命优先', archetype: 'support', mode: 'B', element: 'Rock', scalingStat: 'hp',
          weights: { hpFlat: 0, atkFlat: 0, defFlat: 0, hpPct: 1, atkPct: 0, defPct: 0.2, em: 0, er: 0.4, cr: 0, cd: 0 },
          mains: { sands: ['hpPct'], goblet: ['hpPct'], circlet: ['hpPct'] },
          buffs: { hpFlat: 0, hpPct: 0, atkFlat: 0, atkPct: 0, defFlat: 0, defPct: 0, cr: 0, cd: 0, em: 0, er: 0, dmg: 0, heal: 0 },
          erMin: 1.2, thresholds: [], emCurve: { coef: 2.78, base: 1400 },
          supportWeights: { hp: 1, atk: 0, def: 0.2, em: 0, er: 0.6, cr: 0, cd: 0, heal: 0, dmg: 0 },
          notes: '以护盾厚度为第一目标，兼顾充能。',
        },
        {
          id: 'zhongli-burst', name: '天星副 C', archetype: 'support', mode: 'A', element: 'Rock', scalingStat: 'hp',
          weights: { hpFlat: 0, atkFlat: 0, defFlat: 0, hpPct: 1, atkPct: 0, defPct: 0, em: 0, er: 1, cr: 0.4, cd: 0.4 },
          mains: { sands: ['hpPct', 'er'], goblet: ['hpPct'], circlet: ['hpPct', 'cr'] },
          buffs: { hpFlat: 0, hpPct: 0, atkFlat: 0, atkPct: 0, defFlat: 0, defPct: 0, cr: 0, cd: 0, em: 0, er: 0, dmg: 0, heal: 0 },
          erMin: 1.5, thresholds: [], emCurve: { coef: 2.78, base: 1400 },
          supportWeights: { hp: 1, atk: 0, def: 0, em: 0, er: 0.8, cr: 0.2, cd: 0.2, heal: 0, dmg: 0 },
          notes: '',
        },
      ]),
      10000073: make(10000073, '纳西妲', [
        {
          id: 'nahida-quicken', name: '激化输出', archetype: 'emHybrid', mode: 'B', element: 'Grass', scalingStat: 'em',
          weights: { hpFlat: 0, atkFlat: 0.1, defFlat: 0, hpPct: 0, atkPct: 0.3, defPct: 0, em: 1, er: 0.2, cr: 0.8, cd: 0.8 },
          mains: { sands: ['em'], goblet: ['dendroDmg', 'em'], circlet: ['em', 'cr', 'cd'] },
          buffs: { hpFlat: 0, hpPct: 0, atkFlat: 0, atkPct: 0.2, defFlat: 0, defPct: 0, cr: 0, cd: 0, em: 120, er: 0, dmg: 0, heal: 0 },
          erMin: 1.0, thresholds: [], emCurve: { coef: 2.78, base: 1400 },
          supportWeights: { hp: 0, atk: 0, def: 0, em: 0, er: 0, cr: 0, cd: 0, heal: 0, dmg: 0 },
          notes: '默认按 120 精通外置拐（草套/队友）估算。',
        },
        {
          id: 'nahida-support', name: '精通辅助', archetype: 'support', mode: 'B', element: 'Grass', scalingStat: 'em',
          weights: { hpFlat: 0, atkFlat: 0, defFlat: 0, hpPct: 0, atkPct: 0, defPct: 0, em: 1, er: 0.5, cr: 0, cd: 0 },
          mains: { sands: ['em'], goblet: ['em'], circlet: ['em'] },
          buffs: { hpFlat: 0, hpPct: 0, atkFlat: 0, atkPct: 0, defFlat: 0, defPct: 0, cr: 0, cd: 0, em: 200, er: 0, dmg: 0, heal: 0 },
          erMin: 1.4, thresholds: [], emCurve: { coef: 16, base: 2000 },
          supportWeights: { hp: 0, atk: 0, def: 0, em: 1, er: 0.8, cr: 0, cd: 0, heal: 0, dmg: 0 },
          notes: '精通与充能优先。',
        },
      ]),
    },
  };
}

/* ------------------------------------------------------------------ */
/* 快照构造                                                            */
/* ------------------------------------------------------------------ */

function round(v, d = 5) {
  const p = 10 ** d;
  return Math.round(v * p) / p;
}

/** 造一条副词条：initialTier / rollTiers 为 0..3 档位下标 */
function sub(key, initialTier, rollTiers) {
  const def = SUBSTAT_BY_KEY[key];
  const initial = round(def.max * TIERS[initialTier], 5);
  const rolls = rollTiers.map((i) => TIERS[i]);
  const value = round(initial + rolls.reduce((sum, r) => sum + def.max * r, 0), 5);
  return { key, initial, value, rolls };
}

let itemIdSeq = 82500;
function piece(slot, setId, mainKey, subs, options = {}) {
  const def = MAIN_DEFS[mainKey];
  const initialCount = options.initialCount ?? 4;
  const upgradeCount = initialCount === 4 ? 5 : 4;
  itemIdSeq += 1;
  return {
    slot,
    setId,
    setName: MOCK_SETS[setId] || `套装 ${setId}`,
    setNameHash: MOCK_SET_HASHES[setId] || null,
    itemId: itemIdSeq,
    icon: `UI_RelicIcon_${setId}_${SLOTS.indexOf(slot) + 1}`,
    rarity: 5,
    level: 20,
    mainKey,
    mainValue: MAIN_VALUE_BY_KEY[mainKey],
    substats: subs,
    initialCount,
    upgradeCount,
    upgradeRolls: upgradeCount,
    usable: true,
    warnings: [],
    raw: {},
  };
}

function makeAvatar(config) {
  const element = config.element || 'None';
  const dmg = { pyro: 0, electro: 0, hydro: 0, dendro: 0, anemo: 0, geo: 0, cryo: 0 };
  const elemDef = ELEMENTS[element] || ELEMENTS.None;
  const key = element === 'Ice' ? 'cryo' : element === 'Fire' ? 'pyro' : element === 'Water' ? 'hydro'
    : element === 'Electric' ? 'electro' : element === 'Wind' ? 'anemo' : element === 'Rock' ? 'geo'
      : element === 'Grass' ? 'dendro' : null;
  if (key) dmg[key] = config.dmgBonus ?? 0.466;
  const fightProps = {
    1: config.base.hp,
    4: config.base.atk,
    7: config.base.def,
    20: config.panel.cr,
    22: config.panel.cd,
    23: config.panel.er,
    26: config.panel.heal || 0,
    28: config.panel.em,
    30: config.panel.physicalDmg || 0,
    40: dmg.pyro, 41: dmg.electro, 42: dmg.hydro, 43: dmg.dendro,
    44: dmg.anemo, 45: dmg.geo, 46: dmg.cryo,
    2000: config.panel.hp,
    2001: config.panel.atk,
    2002: config.panel.def,
  };
  const artifacts = {};
  for (const p of config.artifacts) artifacts[p.slot] = p;
  return {
    avatarId: config.avatarId,
    name: config.name,
    icon: config.icon || null,
    element,
    elementLabel: elemDef.label,
    weaponType: config.weaponType,
    rarity: 5,
    level: 90,
    constellation: config.constellation || 0,
    friendship: 10,
    fightProps,
    base: { ...config.base },
    panel: {
      hp: config.panel.hp,
      atk: config.panel.atk,
      def: config.panel.def,
      cr: config.panel.cr,
      cd: config.panel.cd,
      er: config.panel.er,
      em: config.panel.em,
      heal: config.panel.heal || 0,
      physicalDmg: config.panel.physicalDmg || 0,
      dmg,
    },
    weapon: config.weapon,
    artifacts,
    raw: {},
  };
}

function buildSnapshotAvatars() {
  const ayaka = makeAvatar({
    avatarId: 10000002,
    icon: 'UI_AvatarIcon_Ayaka',
    name: '神里绫华',
    element: 'Ice',
    weaponType: 'WEAPON_SWORD_ONE_HAND',
    constellation: 2,
    dmgBonus: 0.616,
    base: { hp: 13715, atk: 1016, def: 784 },
    panel: { hp: 20847, atk: 1987, def: 802, cr: 0.672, cd: 2.038, er: 1.236, em: 61 },
    weapon: { name: '雾切之回光', rarity: 5, level: 90, refinement: 1, baseAtk: 674, subStat: { key: 'cd', value: 0.441 } },
    artifacts: [
      piece('flower', 14001, 'hpFlat', [sub('cr', 0, [3, 2]), sub('cd', 0, [2]), sub('atkPct', 0, [1]), sub('em', 1, [0])]),
      piece('plume', 14001, 'atkFlat', [sub('cd', 1, [3, 2]), sub('cr', 0, [3]), sub('er', 0, [2]), sub('hpPct', 2, [1])]),
      piece('sands', 14001, 'atkPct', [sub('cd', 0, [3, 1]), sub('cr', 2, [3]), sub('hpFlat', 1, [2]), sub('er', 0, [0])]),
      piece('goblet', 14001, 'cryoDmg', [sub('cr', 1, [3, 2]), sub('cd', 0, [3]), sub('atkPct', 3, [2]), sub('em', 0, [1])]),
      piece('circlet', 15030, 'cr', [sub('cd', 1, [3, 2]), sub('atkPct', 1, [3]), sub('em', 2, [1]), sub('hpFlat', 0, [1])]),
    ],
  });

  const hutao = makeAvatar({
    avatarId: 10000046,
    icon: 'UI_AvatarIcon_Hutao',
    name: '胡桃',
    element: 'Fire',
    weaponType: 'WEAPON_POLE',
    constellation: 1,
    dmgBonus: 0.466,
    base: { hp: 15552, atk: 998, def: 876 },
    panel: { hp: 32145, atk: 1520, def: 900, cr: 0.583, cd: 2.241, er: 1.108, em: 80 },
    weapon: { name: '护摩之杖', rarity: 5, level: 90, refinement: 1, baseAtk: 608, subStat: { key: 'cd', value: 0.662 } },
    artifacts: [
      piece('flower', 15001, 'hpFlat', [sub('cd', 0, [3, 2]), sub('cr', 0, [3]), sub('hpPct', 2, [1]), sub('em', 1, [0])]),
      piece('plume', 15001, 'atkFlat', [sub('cr', 0, [3, 2]), sub('cd', 1, [3]), sub('em', 0, [2]), sub('hpFlat', 1, [0])]),
      piece('sands', 15001, 'hpPct', [sub('cr', 1, [3, 1]), sub('cd', 0, [3]), sub('em', 2, [2]), sub('er', 0, [1])]),
      piece('goblet', 15031, 'pyroDmg', [sub('cd', 2, [3, 2]), sub('cr', 0, [1]), sub('hpPct', 1, [3]), sub('em', 0, [0])]),
      piece('circlet', 15001, 'cd', [sub('cr', 0, [3, 2]), sub('hpPct', 1, [2]), sub('em', 2, [1]), sub('atkPct', 0, [0])]),
    ],
  });

  const zhongli = makeAvatar({
    avatarId: 10000030,
    icon: 'UI_AvatarIcon_Zhongli',
    name: '钟离',
    element: 'Rock',
    weaponType: 'WEAPON_POLE',
    constellation: 0,
    dmgBonus: 0.466,
    base: { hp: 14695, atk: 1005, def: 738 },
    panel: { hp: 34820, atk: 1310, def: 1020, cr: 0.205, cd: 0.512, er: 1.354, em: 40 },
    weapon: { name: '贯虹之槊', rarity: 5, level: 90, refinement: 1, baseAtk: 608, subStat: { key: 'atkPct', value: 0.496 } },
    artifacts: [
      piece('flower', 14003, 'hpFlat', [sub('hpPct', 2, [3, 2]), sub('er', 1, [3]), sub('defPct', 0, [2]), sub('atkPct', 0, [0])]),
      piece('plume', 14003, 'atkFlat', [sub('hpPct', 1, [3, 1]), sub('er', 0, [3]), sub('defPct', 2, [2]), sub('hpFlat', 2, [0])]),
      piece('sands', 14003, 'hpPct', [sub('hpFlat', 3, [3, 2]), sub('er', 1, [2]), sub('defPct', 0, [1]), sub('atkPct', 0, [0])]),
      piece('goblet', 14003, 'hpPct', [sub('hpFlat', 2, [3, 1]), sub('er', 0, [3]), sub('defPct', 1, [2]), sub('atkPct', 2, [0])]),
      piece('circlet', 15030, 'hpPct', [sub('er', 1, [3, 2]), sub('hpFlat', 2, [3]), sub('defPct', 0, [1]), sub('atkPct', 0, [0])]),
    ],
  });

  const nahida = makeAvatar({
    avatarId: 10000073,
    icon: 'UI_AvatarIcon_Nahida',
    name: '纳西妲',
    element: 'Grass',
    weaponType: 'WEAPON_CATALYST',
    constellation: 2,
    dmgBonus: 0.466,
    base: { hp: 10360, atk: 1010, def: 630 },
    panel: { hp: 16800, atk: 1180, def: 700, cr: 0.352, cd: 0.914, er: 1.12, em: 1046 },
    weapon: { name: '千夜浮梦', rarity: 5, level: 90, refinement: 1, baseAtk: 542, subStat: { key: 'em', value: 265 } },
    artifacts: [
      piece('flower', 15041, 'hpFlat', [sub('em', 2, [3, 2]), sub('cr', 0, [3]), sub('cd', 0, [2]), sub('er', 1, [1])]),
      piece('plume', 15041, 'atkFlat', [sub('em', 1, [3, 1]), sub('cd', 0, [3]), sub('cr', 1, [2]), sub('er', 0, [0])]),
      piece('sands', 15042, 'em', [sub('cr', 0, [3, 2]), sub('cd', 1, [3]), sub('atkPct', 2, [1]), sub('er', 0, [0])]),
      piece('goblet', 15041, 'dendroDmg', [sub('cd', 0, [3, 2]), sub('cr', 1, [3]), sub('em', 0, [1]), sub('er', 2, [0])]),
      piece('circlet', 15041, 'em', [sub('cr', 1, [3, 2]), sub('cd', 2, [3]), sub('atkPct', 0, [1]), sub('er', 0, [0])]),
    ],
  });

  return [ayaka, hutao, zhongli, nahida];
}

/** 返回契约 §5.2 的 snapshot（已解析形状，mock 引擎直接使用） */
export function mockSnapshot() {
  const now = Date.now();
  return {
    uid: '618285856',
    nickname: '旅行者·演示',
    level: 60,
    worldLevel: 8,
    region: 'CN',
    ttl: 300,
    fetchedAt: now - 120000,
    cached: true,
    source: 'demo',
    avatars: buildSnapshotAvatars(),
  };
}

/** 让 preset profile 带上 id（mock presets 里已经手写 id） */
export { SUBSTAT_KEYS as MOCK_SUBSTAT_KEYS, SUBSTATS as MOCK_SUBSTATS, ELEMENTS as MOCK_ELEMENTS };

export function mockStaticDefaultsForArchetype(archetype, element) {
  const def = ARCHETYPE_DEFAULTS[archetype] || ARCHETYPE_DEFAULTS.atkDamage;
  const elementDef = ELEMENTS[element] || ELEMENTS.None;
  return {
    ...def,
    mains: {
      sands: archetype === 'support' || archetype === 'hpDamage' ? ['hpPct'] : archetype === 'defDamage' ? ['defPct'] : ['atkPct'],
      goblet: archetype === 'support' ? ['hpPct'] : [elementDef.mainKey],
      circlet: archetype === 'support' ? ['hpPct'] : archetype === 'emTransform' ? ['em'] : ['cr', 'cd'],
    },
  };
}

export { archetypeProfile, desertDefaults };
