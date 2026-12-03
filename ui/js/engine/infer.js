// relic-forge 计算引擎 · 流派反推 / 预设 / 归一化（规范 §2.3 三层兜底）
// 纯函数，不依赖 DOM；任何非法输入都返回可用默认 profile（normalizeProfile 不抛异常）。

import {
  SUBSTATS, SUBSTAT_KEYS, SUBSTAT_BY_KEY, SLOT_DEFS, SLOTS, MAIN_DEFS, ELEMENTS,
  ARCHETYPES, ARCHETYPE_KEYS, ARCHETYPE_DEFAULTS, THRESHOLD_STATS, normalizeElement,
} from './constants.js';

function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}
function clamp01(v) {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}
function zeros(keys) {
  const o = {};
  for (const k of keys) o[k] = 0;
  return o;
}
const WEIGHT_KEYS = SUBSTATS.map((s) => s.key);
const BUFF_KEYS = ['hpFlat', 'hpPct', 'atkFlat', 'atkPct', 'defFlat', 'defPct', 'cr', 'cd', 'em', 'er', 'dmg', 'heal'];
const SUPPORT_KEYS = ['hp', 'atk', 'def', 'em', 'er', 'cr', 'cd', 'heal', 'dmg'];

/** 元素对应的元素伤主词条 key。 */
function elementDmgMainKey(element) {
  const e = ELEMENTS[normalizeElement(element)];
  return e && e.dmgKey ? `${e.dmgKey}Dmg` : null;
}

/** 流派默认主词条 + 元素伤杯。 */
function defaultMains(archetype, element) {
  const defs = ARCHETYPE_DEFAULTS[archetype] || ARCHETYPE_DEFAULTS.atkDamage;
  const mains = {};
  for (const slot of SLOTS) {
    let list = (defs.mains[slot] || [SLOT_DEFS[slot].mains[0]]).filter((k) => SLOT_DEFS[slot].mains.includes(k));
    mains[slot] = list.length ? list.slice() : [SLOT_DEFS[slot].mains[0]];
  }
  if (['atkDamage', 'hpDamage', 'defDamage', 'emHybrid'].includes(archetype)) {
    const dmgKey = elementDmgMainKey(element);
    if (dmgKey && SLOT_DEFS.goblet.mains.includes(dmgKey) && !mains.goblet.includes(dmgKey)) {
      mains.goblet = [dmgKey, ...mains.goblet];
    }
  }
  return mains;
}

/**
 * 补默认值 / 校验 profile，供 UI 编辑使用。
 * 永不抛异常；raw 为 null 时返回与 avatar 匹配的完整默认 profile。
 */
export function normalizeProfile(avatar, raw) {
  const av = avatar && typeof avatar === 'object' ? avatar : {};
  const input = raw && typeof raw === 'object' ? raw : {};
  const archetype = ARCHETYPE_KEYS.includes(input.archetype) ? input.archetype : 'atkDamage';
  const defs = ARCHETYPE_DEFAULTS[archetype];
  const element = normalizeElement(input.element || av.element || 'None');

  const weights = zeros(WEIGHT_KEYS);
  for (const key of WEIGHT_KEYS) {
    const own = input.weights && Number.isFinite(Number(input.weights[key]));
    weights[key] = own ? clamp01(Number(input.weights[key])) : num(defs.weights[key]);
  }
  const buffs = zeros(BUFF_KEYS);
  for (const key of BUFF_KEYS) {
    const own = input.buffs && Number.isFinite(Number(input.buffs[key]));
    buffs[key] = own ? Number(input.buffs[key]) : 0;
  }
  const supportWeights = zeros(SUPPORT_KEYS);
  for (const key of SUPPORT_KEYS) {
    const own = input.supportWeights && Number.isFinite(Number(input.supportWeights[key]));
    supportWeights[key] = own ? clamp01(Number(input.supportWeights[key])) : num(defs.supportWeights?.[key]);
  }
  const emCurveIn = input.emCurve && typeof input.emCurve === 'object' ? input.emCurve : {};
  const emCurve = {
    coef: num(emCurveIn.coef, defs.emCurve?.coef ?? 2.78),
    base: Math.max(1e-6, num(emCurveIn.base, defs.emCurve?.base ?? 1400)),
  };

  const mains = {};
  for (const slot of SLOTS) {
    const legal = SLOT_DEFS[slot].mains;
    let list = Array.isArray(input.mains && input.mains[slot])
      ? input.mains[slot].filter((k) => legal.includes(k))
      : [];
    if (list.length === 0) list = defaultMains(archetype, element)[slot];
    if (slot === 'flower') list = ['hpFlat'];
    if (slot === 'plume') list = ['atkFlat'];
    mains[slot] = Array.from(new Set(list));
  }

  const thresholds = [];
  if (Array.isArray(input.thresholds)) {
    for (const t of input.thresholds) {
      if (!t || !THRESHOLD_STATS.includes(t.stat)) continue;
      const T = Number(t.T);
      if (!Number.isFinite(T) || T <= 0) continue;
      thresholds.push({
        stat: t.stat,
        T,
        wPre: Number.isFinite(Number(t.wPre)) ? Math.max(0, Number(t.wPre)) : 1,
        wPost: Number.isFinite(Number(t.wPost)) ? Math.max(0, Number(t.wPost)) : 0.5,
      });
      if (thresholds.length >= 3) break;
    }
  }

  const scalingStat = ['atk', 'hp', 'def', 'em'].includes(input.scalingStat)
    ? input.scalingStat
    : defs.scalingStat || 'atk';

  return {
    id: input.id != null ? String(input.id) : 'main',
    name: input.name != null ? String(input.name) : (ARCHETYPES.find((a) => a.key === archetype)?.label || '自定义流派'),
    archetype,
    mode: input.mode === 'A' ? 'A' : 'B',
    element,
    scalingStat,
    weights,
    mains,
    buffs,
    erMin: Math.max(0, num(input.erMin, num(defs.erMin))),
    thresholds,
    emCurve,
    supportWeights,
    /** 自动计入白名单 4 件套实战加成（迭代 2 §B2），默认开 */
    autoSetBonus: input.autoSetBonus !== false,
    notes: input.notes != null ? String(input.notes) : '',
  };
}

function substatSum(piece) {
  const map = new Map();
  for (const sub of (piece && piece.substats) || []) {
    map.set(sub.key, (map.get(sub.key) || 0) + num(sub.value));
  }
  return map;
}

/**
 * 第二层兜底：扫描武器副属性 + 沙/杯/头主词条 + 现有副词条，反推模板与初始权重。
 */
export function inferProfile(avatar) {
  const av = avatar && typeof avatar === 'object' ? avatar : {};
  const pieces = av.artifacts || {};
  const weaponSub = av.weapon && av.weapon.subStat ? av.weapon.subStat.key : null;
  const maintally = { hp: 0, atk: 0, def: 0, em: 0, cr: 0, cd: 0, er: 0, heal: 0, dmg: 0 };
  const observedMains = {};
  let crSub = 0;
  let cdSub = 0;
  let erSub = 0;
  let emSub = 0;
  for (const slot of SLOTS) {
    const piece = pieces[slot];
    if (piece && piece.mainKey) {
      observedMains[slot] = piece.mainKey;
      const key = piece.mainKey;
      if (key === 'hpPct' || key === 'hpFlat') maintally.hp += 1;
      else if (key === 'atkPct' || key === 'atkFlat') maintally.atk += 1;
      else if (key === 'defPct' || key === 'defFlat') maintally.def += 1;
      else if (key === 'em') maintally.em += 1;
      else if (key === 'cr') maintally.cr += 1;
      else if (key === 'cd') maintally.cd += 1;
      else if (key === 'er') maintally.er += 1;
      else if (key === 'heal') maintally.heal += 1;
      else if (MAIN_DEFS[key] && /Dmg$/.test(key)) maintally.dmg += 1;
    }
    const sum = substatSum(piece);
    crSub += sum.get('cr') || 0;
    cdSub += sum.get('cd') || 0;
    erSub += sum.get('er') || 0;
    emSub += sum.get('em') || 0;
  }
  // 武器副属性计入推断
  let critEvidence = maintally.cr + maintally.cd + (crSub > 0.05 ? 1 : 0) + (cdSub > 0.1 ? 1 : 0);
  if (weaponSub === 'cr' || weaponSub === 'cd') critEvidence += 1;
  if (weaponSub === 'hpPct') maintally.hp += 0.6;
  if (weaponSub === 'atkPct') maintally.atk += 0.6;
  if (weaponSub === 'defPct') maintally.def += 0.6;
  if (weaponSub === 'em') maintally.em += 0.9;
  if (weaponSub === 'er') maintally.er += 0.6;

  const emHeavy = maintally.em >= 2 || (maintally.em >= 1 && emSub >= 80);
  let archetype;
  if (emHeavy && critEvidence < 1) archetype = 'emTransform';
  else if (emHeavy) archetype = 'emHybrid';
  else if (critEvidence < 1 && maintally.dmg === 0) archetype = 'support';
  else if (maintally.hp > maintally.atk && maintally.hp >= maintally.def && maintally.hp >= maintally.em) archetype = 'hpDamage';
  else if (maintally.def > maintally.atk && maintally.def >= maintally.em) archetype = 'defDamage';
  else archetype = 'atkDamage';

  const scaling = archetype === 'hpDamage' ? 'hp' : archetype === 'defDamage' ? 'def' : emHeavy ? 'em' : 'atk';
  const element = normalizeElement(av.element || 'None');
  const defs = ARCHETYPE_DEFAULTS[archetype];

  // 主词条：先按模板默认池；已装备且主词条合法的部位只保留当前主词条（迭代 2 §B1）
  const mains = defaultMains(archetype, element);
  for (const slot of ['sands', 'goblet', 'circlet']) {
    const observed = observedMains[slot];
    if (observed && SLOT_DEFS[slot].mains.includes(observed)) {
      mains[slot] = [observed];
    }
    // 未装备 / 主词条不合法：保留 ARCHETYPE_DEFAULTS 默认池
  }

  const weights = { ...defs.weights };
  if (crSub + cdSub > 0.15) {
    weights.cr = Math.max(weights.cr, 1);
    weights.cd = Math.max(weights.cd, 1);
  }
  if (erSub > 0.2 || maintally.er > 0) weights.er = Math.max(weights.er, 0.6);
  if (emSub > 20 || maintally.em > 0) weights.em = Math.max(weights.em, emHeavy ? 1 : 0.3);

  const supportWeights = { ...defs.supportWeights };
  if (archetype === 'support') {
    if (maintally.hp > 0) supportWeights.hp = Math.max(supportWeights.hp, 1);
    if (maintally.atk > 0) supportWeights.atk = Math.max(supportWeights.atk, 1);
    if (maintally.def > 0) supportWeights.def = Math.max(supportWeights.def, 1);
    if (maintally.heal > 0) supportWeights.heal = 1;
    if (maintally.er > 0 || erSub > 0.2) supportWeights.er = 1;
  }

  const inferred = {
    id: 'inferred',
    name: `${av.name || '角色'}·反推`,
    archetype,
    mode: 'B',
    element,
    scalingStat: scaling,
    weights,
    mains,
    buffs: { ...defs.buffs },
    erMin: archetype === 'support' || archetype === 'emTransform' ? Math.max(1, defs.erMin) : defs.erMin,
    thresholds: [],
    emCurve: { ...defs.emCurve },
    supportWeights,
    autoSetBonus: true,
    notes: '根据当前武器与圣遗物主词条自动反推，建议按队伍实际调整',
  };
  return normalizeProfile(av, inferred);
}

/**
 * 预设库 + 反推兜底。
 * @returns {Array<{profile:object, source:'preset'|'inferred', confidence:number}>}
 */
export function listPresetProfiles(avatar, presets) {
  const av = avatar && typeof avatar === 'object' ? avatar : {};
  const id = av.avatarId != null ? String(av.avatarId) : null;
  const entry = id && presets && presets.characters ? presets.characters[id] : null;
  const out = [];
  if (entry && Array.isArray(entry.profiles)) {
    for (const p of entry.profiles) {
      if (!p || typeof p !== 'object') continue;
      out.push({
        profile: normalizeProfile(av, p),
        source: 'preset',
        confidence: 1,
      });
    }
  }
  if (out.length === 0) {
    out.push({ profile: inferProfile(av), source: 'inferred', confidence: 0.55 });
  }
  return out;
}

/**
 * 反推置信度（报告 / UI 展示用，0~1）。
 */
export function inferConfidence(avatar, profile) {
  if (!profile) return 0;
  if (profile.archetype === 'support') return 0.6;
  if (profile.archetype === 'emTransform') return 0.65;
  return 0.55;
}
