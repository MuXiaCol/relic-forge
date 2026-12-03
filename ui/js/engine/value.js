// relic-forge 计算引擎 · 估值（契约 §5.5）
// 双模式：
//   B = 面板稀释模板（5 类），V = D(候选) / D(当前面板)，旧件 V = 1；
//   A = 加权有效词条，V = Σ w_i·(value_i/max_i)（小词条按 baseWhite 动态折算、初值计入、阈值分段、暴击截断）。
// 本文件向精确分布枚举暴露「编译后的快速估值函数」，单次调用无内存分配。

import {
  SUBSTATS, SUBSTAT_BY_KEY, MAIN_DEFS, SUBSTAT_PANEL, THRESHOLD_STATS, DUST_TIERS,
  ELEMENTS, normalizeElement, elementDmgKey, STAT_LABELS, DEFAULT_RULES, ARCHETYPE_KEYS,
  MAIN_DROP_WEIGHTS, SLOTS, SLOT_DEFS, DMG_KEYS,
} from './constants.js';
import { convolveMany, convolveDist } from './pmf.js';

const ZERO_PANEL = () => ({ hp: 0, atk: 0, def: 0, cr: 0, cd: 0, er: 0, em: 0, heal: 0, dmg: 0 });

function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/** 规则补默认值 + 校验（非法抛中文 Error）。 */
export function resolveRules(rawRules) {
  const r = { ...DEFAULT_RULES, ...(rawRules || {}) };
  if (!DUST_TIERS[r.dustTier]) throw new Error(`未知的启圣之尘档位：${r.dustTier}（可选 normal/advanced/oracle）`);
  if (!ARCHETYPE_KEYS.includes(r.objective === undefined ? 'x' : 'x')) {
    /* noop，objective 单独校验 */
  }
  if (!['resinPerCost', 'deltaPerCost'].includes(r.objective)) {
    throw new Error(`未知的排序口径 objective：${r.objective}（可选 resinPerCost/deltaPerCost）`);
  }
  if (!['hard', 'soft'].includes(r.erMode)) throw new Error(`未知的充能底线模式 erMode：${r.erMode}（可选 hard/soft）`);
  const probs = ['initial4Prob', 'dropInitial4Prob'];
  for (const key of probs) {
    const v = Number(r[key]);
    if (!Number.isFinite(v) || v < 0 || v > 1) throw new Error(`${key} 必须是 0~1 之间的数`);
    r[key] = v;
  }
  for (const key of ['resinPerRun', 'fiveStarPerRun', 'targetSetProb', 'slotProb', 'tailCapResin']) {
    const v = Number(r[key]);
    if (!Number.isFinite(v) || v <= 0) throw new Error(`${key} 必须是正数`);
    r[key] = v;
  }
  const penalty = Number(r.erPenalty);
  if (!Number.isFinite(penalty) || penalty < 0 || penalty > 1) throw new Error('erPenalty 必须是 0~1 之间的数');
  r.erPenalty = penalty;
  r.crCap = r.crCap !== false;
  r.dustK = DUST_TIERS[r.dustTier].k;
  return r;
}

/** 单件圣遗物对面板的贡献（面板单位；HP/ATK/DEF 已按白值折算百分比）。 */
export function pieceContribution(piece, white, dmgPropId) {
  const c = ZERO_PANEL();
  if (!piece) return c;
  const addMain = (key, value) => {
    if (!Number.isFinite(value)) return;
    switch (key) {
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
      default: {
        const def = MAIN_DEFS[key];
        if (def && def.propId === dmgPropId) c.dmg += value;
      }
    }
  };
  addMain(piece.mainKey, piece.mainValue);
  for (const sub of piece.substats || []) {
    const stat = SUBSTAT_BY_KEY[sub.key];
    if (!stat) continue;
    const v = num(sub.value);
    switch (stat.key) {
      case 'hpFlat': c.hp += v; break;
      case 'hpPct': c.hp += v * white.hp; break;
      case 'atkFlat': c.atk += v; break;
      case 'atkPct': c.atk += v * white.atk; break;
      case 'defFlat': c.def += v; break;
      case 'defPct': c.def += v * white.def; break;
      default: c[stat.dim] += v;
    }
  }
  return c;
}

function addPanels(a, b) {
  return {
    hp: a.hp + b.hp, atk: a.atk + b.atk, def: a.def + b.def,
    cr: a.cr + b.cr, cd: a.cd + b.cd, er: a.er + b.er, em: a.em + b.em,
    heal: a.heal + b.heal, dmg: a.dmg + b.dmg,
  };
}

function subtractPanels(a, b) {
  return {
    hp: a.hp - b.hp, atk: a.atk - b.atk, def: a.def - b.def,
    cr: a.cr - b.cr, cd: a.cd - b.cd, er: a.er - b.er, em: a.em - b.em,
    heal: a.heal - b.heal, dmg: a.dmg - b.dmg,
  };
}

/** profile.buffs（外置拐）→ 面板增量。 */
export function buffsToPanel(buffs = {}, white) {
  return {
    hp: num(buffs.hpFlat) + num(buffs.hpPct) * white.hp,
    atk: num(buffs.atkFlat) + num(buffs.atkPct) * white.atk,
    def: num(buffs.defFlat) + num(buffs.defPct) * white.def,
    cr: num(buffs.cr),
    cd: num(buffs.cd),
    er: num(buffs.er),
    em: num(buffs.em),
    heal: num(buffs.heal),
    dmg: num(buffs.dmg),
  };
}

/** 模板使用的面板维度（不含风险维度）。 */
export function templateUsedDims(profile) {
  const arch = profile.archetype;
  switch (arch) {
    case 'atkDamage': return ['atk', 'cr', 'cd'];
    case 'hpDamage': return ['hp', 'cr', 'cd'];
    case 'defDamage': return ['def', 'cr', 'cd'];
    case 'emHybrid': {
      const s = profile.scalingStat || 'atk';
      const dims = ['cr', 'cd', 'em'];
      if (s === 'atk' || s === 'hp' || s === 'def') dims.push(s);
      return dims;
    }
    case 'emTransform': return ['em'];
    case 'support': {
      const sw = profile.supportWeights || {};
      const map = { hp: 'hp', atk: 'atk', def: 'def', em: 'em', er: 'er', cr: 'cr', cd: 'cd' };
      const dims = [];
      for (const [k, v] of Object.entries(sw)) {
        if (v && map[k]) dims.push(map[k]);
      }
      return dims;
    }
    default:
      return ['atk', 'cr', 'cd'];
  }
}

/** 副词条 key → 阈值对应面板量。 */
const SUBSTAT_TO_THRESHOLD_STAT = {
  hpFlat: 'hp', hpPct: 'hp', atkFlat: 'atk', atkPct: 'atk', defFlat: 'def', defPct: 'def', em: 'em',
};

function thresholdsOf(profile) {
  const list = Array.isArray(profile.thresholds) ? profile.thresholds : [];
  return list
    .filter((t) => t && THRESHOLD_STATS.includes(t.stat) && Number.isFinite(Number(t.T)))
    .slice(0, 3)
    .map((t) => ({
      stat: t.stat,
      T: Number(t.T),
      wPre: Number.isFinite(Number(t.wPre)) ? Number(t.wPre) : 1,
      wPost: Number.isFinite(Number(t.wPost)) ? Number(t.wPost) : 0,
    }));
}

/** 面板 D 计算器（模板 + 阈值修正）。返回 function(panel) -> D。 */
export function makeDCalculator(profile, rules) {
  const arch = profile.archetype;
  const thresholds = thresholdsOf(profile);
  const supportWeights = profile.supportWeights || {};
  const emCurve = profile.emCurve || { coef: 2.78, base: 1400 };
  const emCoef = num(emCurve.coef, 2.78);
  const emBase = num(emCurve.base, 1400);
  const crCap = rules.crCap !== false;

  const thresholdRatio = (stat, X) => {
    if (!(X > 0)) return 1;
    let ratio = 1;
    for (let i = 0; i < thresholds.length; i++) {
      const t = thresholds[i];
      if (t.stat !== stat) continue;
      const corr = t.wPre * Math.min(X, t.T) + t.wPost * Math.max(0, X - t.T);
      ratio *= corr / X;
    }
    return ratio;
  };

  const supportNormalized = {
    hp: (P) => P.hp / 10000,
    atk: (P) => P.atk / 1000,
    def: (P) => P.def / 1000,
    em: (P) => P.em / 100,
    er: (P) => P.er,
    cr: (P) => (crCap ? Math.min(1, P.cr) : P.cr),
    cd: (P) => P.cd,
    heal: (P) => P.heal,
    dmg: (P) => P.dmg,
  };
  const supportKeys = Object.keys(supportWeights).filter((k) => num(supportWeights[k]) > 0 && supportNormalized[k]);
  const supportScale = {
    hp: 10000, atk: 1000, def: 1000, em: 100, er: 1, cr: 1, cd: 1, heal: 1, dmg: 1,
  };

  let compute;
  if (arch === 'atkDamage' || arch === 'hpDamage' || arch === 'defDamage') {
    const scaleKey = arch === 'atkDamage' ? 'atk' : arch === 'hpDamage' ? 'hp' : 'def';
    compute = (P) => {
      const crEff = crCap ? Math.min(1, P.cr) : P.cr;
      return P[scaleKey] * (1 + P.dmg) * (1 + crEff * P.cd);
    };
  } else if (arch === 'emHybrid') {
    const scaling = profile.scalingStat || 'atk';
    compute = (P) => {
      const crEff = crCap ? Math.min(1, P.cr) : P.cr;
      const face = scaling === 'hp' ? P.hp : scaling === 'def' ? P.def : scaling === 'em' ? 1 : P.atk;
      const emFactor = 1 + (emCoef * P.em) / (emBase + P.em);
      return face * (1 + P.dmg) * (1 + crEff * P.cd) * emFactor;
    };
  } else if (arch === 'emTransform') {
    compute = (P) => 1 + (emCoef * P.em) / (emBase + P.em);
  } else if (arch === 'support') {
    compute = (P) => {
      let D = 0;
      for (let i = 0; i < supportKeys.length; i++) {
        const key = supportKeys[i];
        const X = supportNormalized[key](P);
        const ratio = supportScale[key] > 0 ? thresholdRatio(key === 'cr' ? 'cr' : key, X) : 1;
        D += num(supportWeights[key]) * X * ratio;
      }
      return D;
    };
  } else {
    compute = () => 0;
  }

  if (arch === 'support') {
    // support 已逐项修正，无需再整体乘阈值比例
    return (P) => compute(P);
  }
  return (P) => {
    let D = compute(P);
    for (let i = 0; i < thresholds.length; i++) {
      const t = thresholds[i];
      D *= thresholdRatio(t.stat, P[t.stat]);
    }
    return D;
  };
}

/**
 * 编译 B 模式候选估值器。
 * @param {object} ctx
 * @param {string} slot
 * @param {string} mainKey 候选主词条
 * @param {number} mainValue
 * @param {string[]} variedKeys 会随机变化的副词条 key（用于裁剪枚举维度）
 */
export function compileBEvaluator(ctx, slot, mainKey, mainValue, variedKeys = []) {
  const white = ctx.white;
  const base = ctx.basePanels[slot];
  const main = ctx.mainContribution(mainKey, mainValue);
  const p0 = {
    hp: base.hp + main.hp + ctx.buffsPanel.hp,
    atk: base.atk + main.atk + ctx.buffsPanel.atk,
    def: base.def + main.def + ctx.buffsPanel.def,
    cr: base.cr + main.cr + ctx.buffsPanel.cr,
    cd: base.cd + main.cd + ctx.buffsPanel.cd,
    er: base.er + main.er + ctx.buffsPanel.er,
    em: base.em + main.em + ctx.buffsPanel.em,
    heal: base.heal + main.heal + ctx.buffsPanel.heal,
    dmg: base.dmg + main.dmg + ctx.buffsPanel.dmg,
  };
  const dimsSet = new Set(templateUsedDims(ctx.profile));
  const varied = Array.from(new Set(variedKeys));
  const thresholds = thresholdsOf(ctx.profile);
  for (const key of varied) {
    const tstat = SUBSTAT_TO_THRESHOLD_STAT[key];
    if (tstat) {
      const dim = SUBSTAT_PANEL[key].dim;
      for (const t of thresholds) if (t.stat === tstat) dimsSet.add(dim);
      for (const t of thresholds) if (t.stat === tstat) dimsSet.add(dim);
    }
  }
  // 风险维度：暴击率倒退 / 充能破线
  if (varied.some((k) => k === 'cr') || dimsSet.has('cr')) dimsSet.add('cr');
  const needEr = varied.some((k) => k === 'er') && (ctx.rules.erMin > 0 || ctx.rules.erMode === 'soft');
  if (needEr) dimsSet.add('er');
  const dims = Array.from(dimsSet);
  const dCalc = ctx.dCalc;
  const oldD = ctx.oldD;
  const oldCr = ctx.panel.cr + ctx.buffsPanel.cr;
  const erMin = num(ctx.rules.erMin);
  const soft = ctx.rules.erMode === 'soft';
  const hard = ctx.rules.erMode === 'hard';
  const penalty = ctx.rules.erPenalty;
  const panel = ZERO_PANEL();
  const state = { V: 0, ok: true, crDown: false, erBreak: false };

  const evaluate = (delta) => {
    const cr = p0.cr + (delta.cr || 0);
    const er = p0.er + (delta.er || 0);
    panel.hp = p0.hp + (delta.hp || 0);
    panel.atk = p0.atk + (delta.atk || 0);
    panel.def = p0.def + (delta.def || 0);
    panel.cr = cr;
    panel.cd = p0.cd + (delta.cd || 0);
    panel.er = er;
    panel.em = p0.em + (delta.em || 0);
    panel.heal = p0.heal;
    panel.dmg = p0.dmg;
    const D = dCalc(panel);
    let V = oldD !== 0 ? D / oldD : 0;
    const breakEr = erMin > 0 && er < erMin - 1e-9;
    if (soft && breakEr) V *= penalty;
    state.V = V;
    state.ok = !(hard && breakEr);
    state.crDown = cr < oldCr - 1e-9;
    state.erBreak = breakEr;
  };
  return { dims, evaluate, state, p0 };
}

/**
 * A 模式 scorer：逐副词条换算成绝对词条分（含阈值分段 / 暴击截断 / 小词条动态折算）。
 */
export function makeAScorer(ctx, slot, mainKey, mainValue) {
  const profile = ctx.profile;
  const rules = ctx.rules;
  const white = ctx.white;
  const base = ctx.basePanels[slot];
  const main = ctx.mainContribution(mainKey, mainValue);
  const pre = {
    hp: base.hp + main.hp * 0 + ctx.buffsPanel.hp,
    atk: base.atk + ctx.buffsPanel.atk,
    def: base.def + ctx.buffsPanel.def,
    em: base.em + ctx.buffsPanel.em,
    er: base.er + main.er + ctx.buffsPanel.er,
    cr: base.cr + main.cr + ctx.buffsPanel.cr,
  };
  const weights = profile.weights || {};
  const perUnit = {};
  const flatFactors = {
    hpFlat: { pctKey: 'hpPct', maxFlat: 298.75, maxPct: 0.0583, whiteKey: 'hp' },
    atkFlat: { pctKey: 'atkPct', maxFlat: 19.45, maxPct: 0.0583, whiteKey: 'atk' },
    defFlat: { pctKey: 'defPct', maxFlat: 23.15, maxPct: 0.0729, whiteKey: 'def' },
  };
  for (const stat of SUBSTATS) {
    const w = num(weights[stat.key]);
    let per = 0;
    if (flatFactors[stat.key]) {
      const f = flatFactors[stat.key];
      const wp = num(weights[f.pctKey]);
      const wEff = w > 0 ? w : wp > 0 ? (wp * f.maxFlat) / (white[f.whiteKey] * f.maxPct) : 0;
      per = wEff / stat.max;
    } else {
      per = w / stat.max;
    }
    perUnit[stat.key] = per;
  }
  const thresholds = thresholdsOf(profile);
  // 每个面板量：阈值头寸（面板中不含本件的值）
  const headroom = {};
  for (const stat of THRESHOLD_STATS) {
    headroom[stat] = thresholds.filter((t) => t.stat === stat).map((t) => ({
      T: t.T, wPre: t.wPre, wPost: t.wPost,
    }));
  }
  const preStatValue = { hp: pre.hp, atk: pre.atk, def: pre.def, em: pre.em };
  const crRemaining = Math.max(0, 1 - pre.cr);
  const crCap = rules.crCap !== false;

  /** 单条副词条贡献分（source 单位）。 */
  function scoreSub(key, value) {
    const stat = SUBSTAT_BY_KEY[key];
    if (!stat) return 0;
    const per = perUnit[key];
    if (!per) return 0;
    const unitSize = stat.pct && (key === 'hpPct' || key === 'atkPct' || key === 'defPct')
      ? white[key === 'hpPct' ? 'hp' : key === 'atkPct' ? 'atk' : 'def']
      : 1;
    const panelUnits = stat.pct ? value * unitSize : value;
    if (key === 'cr') {
      const capped = crCap ? Math.min(panelUnits, crRemaining) : panelUnits;
      return per * capped;
    }
    const tstat = SUBSTAT_TO_THRESHOLD_STAT[key];
    if (tstat && headroom[tstat].length) {
      return (per / unitSize) * weightedContribution(tstat, panelUnits, preStatValue[tstat]);
    }
    return (per / unitSize) * panelUnits;
  }

  function weightedContribution(tstat, panelUnits, preVal) {
    if (panelUnits <= 0) return 0;
    // 阈值边界（面板单位）：headroom_i = T_i - preVal；按 T 升序切段，段内权重 = Π(达标?wPost:wPre)
    const list = headroom[tstat]
      .map((t) => ({ boundary: t.T - preVal, wPre: t.wPre, wPost: t.wPost }))
      .filter((t) => t.boundary > 0)
      .sort((a, b) => a.boundary - b.boundary);
    if (!list.length) return panelUnits;
    let total = 0;
    let prev = 0;
    for (let i = 0; i < list.length; i++) {
      const boundary = Math.min(list[i].boundary, panelUnits);
      if (boundary <= prev) {
        // 本段起点已过：更新权重后继续
      }
      let w = 1;
      for (let j = 0; j < list.length; j++) {
        const mid = (prev + boundary) / 2;
        w *= mid < list[j].boundary ? list[j].wPre : list[j].wPost;
      }
      if (boundary > prev) total += w * (boundary - prev);
      prev = boundary;
      if (prev >= panelUnits) return total;
    }
    // 剩余段：全部达标
    let w = 1;
    for (let j = 0; j < list.length; j++) w *= list[j].wPost;
    total += w * Math.max(0, panelUnits - prev);
    return total;
  }

  /** 单件圣遗物的 A 分（只算副词条，主词条不参与；契约 §5.5 字面口径）。 */
  function scorePiece(piece) {
    let s = 0;
    for (const sub of (piece && piece.substats) || []) s += scoreSub(sub.key, sub.value);
    return s;
  }

  /** 面板充能（用于充能底线判定）。 */
  function panelEr(erSubValue) {
    return pre.er + (Number.isFinite(erSubValue) ? erSubValue : 0);
  }

  return { scoreSub, scorePiece, perUnit, pre, headroom, crRemaining, panelEr, thresholds, crCap };
}

/**
 * 构建 ctx。
 * @param {object} store buildStaticStore 结果
 * @param {object} opts { snapshot, avatar, profile(已归一), rules }
 */
export function buildContext(store, { snapshot, avatar, profile, rules }) {
  if (!avatar || typeof avatar !== 'object' || !avatar.panel || !avatar.base) {
    throw new Error('createContext 需要已解析的角色对象（缺少 panel/base）');
  }
  const normalizedRules = resolveRules(rules);
  const white = { hp: num(avatar.base.hp), atk: num(avatar.base.atk), def: num(avatar.base.def) };
  const element = normalizeElement(avatar.element || profile.element);
  const dmgKey = element === 'None' || element === 'Physical' ? null : elementDmgKey(element);
  const dmgPropId = element === 'None' || element === 'Physical' ? ELEMENTS.Physical.propId : ELEMENTS[element].propId;
  const panelDmgValue = dmgKey ? num(avatar.panel.dmg && avatar.panel.dmg[dmgKey]) : num(avatar.panel.physicalDmg);

  const panel = {
    hp: num(avatar.panel.hp), atk: num(avatar.panel.atk), def: num(avatar.panel.def),
    cr: num(avatar.panel.cr), cd: num(avatar.panel.cd), er: num(avatar.panel.er), em: num(avatar.panel.em),
    heal: num(avatar.panel.heal), dmg: panelDmgValue,
  };
  const pieces = avatar.artifacts || {};
  const contributions = {};
  let sumAll = ZERO_PANEL();
  for (const slot of SLOTS) {
    const piece = pieces[slot] || null;
    const contrib = piece && piece.usable !== false
      ? pieceContribution(piece, white, dmgPropId)
      : piece
        ? pieceContribution(piece, white, dmgPropId)
        : ZERO_PANEL();
    contributions[slot] = contrib;
    sumAll = addPanels(sumAll, contrib);
  }
  const baseNoArtifacts = subtractPanels(panel, sumAll);
  const basePanels = {};
  for (const slot of SLOTS) {
    basePanels[slot] = subtractPanels(panel, contributions[slot]);
  }
  const buffsPanel = buffsToPanel(profile.buffs || {}, white);
  const panelWithBuffs = addPanels(panel, buffsPanel);

  const ctx = {
    snapshot: snapshot || null,
    avatar,
    profile,
    rules: normalizedRules,
    staticData: store,
    cache: new Map(),
    white,
    element,
    dmgKey,
    dmgPropId,
    panel,
    pieces,
    contributions,
    baseNoArtifacts,
    basePanels,
    buffsPanel,
    panelWithBuffs,
    dCalc: makeDCalculator(profile, normalizedRules),
    oldD: 0,
    oldA: {},
    panelDmg: panelDmgValue,
    warnings: [],
    /** 主词条 → 面板贡献（缓存） */
    mainContribution(mainKey, mainValue) {
      const key = `${mainKey}:${mainValue}`;
      let c = ctx._mainCache.get(key);
      if (c) return c;
      c = ZERO_PANEL();
      if (mainKey && Number.isFinite(Number(mainValue))) {
        const fake = { mainKey, mainValue: Number(mainValue), substats: [] };
        const one = pieceContribution(fake, white, dmgPropId);
        c = one;
      }
      ctx._mainCache.set(key, c);
      return c;
    },
    _mainCache: new Map(),
    erMin: num(normalizedRules.erMin),
    tmpPanel: ZERO_PANEL(),
  };
  ctx.oldD = ctx.dCalc(panelWithBuffs);
  if (!(ctx.oldD > 0)) {
    ctx.warnings.push('当前面板的输出指标为 0，请检查角色 / 武器数据');
  }
  // A 模式旧件分（每槽）
  for (const slot of SLOTS) {
    const piece = pieces[slot];
    if (!piece) continue;
    const scorer = makeAScorer(ctx, slot, piece.mainKey, piece.mainValue);
    ctx.oldA[slot] = scorer.scorePiece(piece);
  }
  return ctx;
}

/** 面板 + 外置拐（用于 D(当前面板) 的对外展示）。 */
export function currentPanelD(ctx) {
  return ctx.oldD;
}

/** 评估一件圣遗物（B 模式返回相对当前面板比值；A 模式返回绝对词条分）。 */
export function evaluatePiece(ctx, piece) {
  const warnings = [];
  if (!piece || typeof piece !== 'object') {
    return { V: 0, D: 0, ok: false, warnings: ['圣遗物对象为空'] };
  }
  if (!piece.usable) {
    warnings.push('该圣遗物不可用于重塑/霜合成（需 +20 五星且副词条可还原）');
    for (const w of piece.warnings || []) warnings.push(w);
    return { V: 0, D: 0, ok: false, warnings };
  }
  const slot = piece.slot;
  if (!slot || !ctx.basePanels[slot]) {
    return { V: 0, D: 0, ok: false, warnings: [`未知部位：${piece.slot}`] };
  }
  const mode = ctx.profile.mode === 'A' ? 'A' : 'B';
  if (mode === 'A') {
    const scorer = makeAScorer(ctx, slot, piece.mainKey, piece.mainValue);
    let score = scorer.scorePiece(piece);
    const erSub = piece.substats.find((s) => s.key === 'er');
    const er = scorer.panelEr(erSub ? erSub.value : 0);
    const breakEr = ctx.rules.erMin > 0 && er < ctx.rules.erMin - 1e-9;
    let ok = true;
    if (breakEr) {
      if (ctx.rules.erMode === 'hard') ok = false;
      else score *= ctx.rules.erPenalty;
    }
    return { V: score, D: score, ok, warnings };
  }
  const evaluator = compileBEvaluator(ctx, slot, piece.mainKey, piece.mainValue, (piece.substats || []).map((s) => s.key));
  const delta = {};
  for (const sub of piece.substats || []) {
    const dim = SUBSTAT_PANEL[sub.key] && SUBSTAT_PANEL[sub.key].dim;
    if (!dim) continue;
    delta[dim] = (delta[dim] || 0) + sub.value * substatPanelFactor(sub.key, ctx.white);
  }
  evaluator.evaluate(delta);
  return { V: evaluator.state.V, D: evaluator.state.V * ctx.oldD, ok: evaluator.state.ok, warnings };
}

/** 副词条 source 值 → 面板维度增量系数。 */
export function substatPanelFactor(key, white) {
  const def = SUBSTAT_PANEL[key];
  if (!def) return 0;
  return def.base ? white[def.base === 1 ? 'hp' : def.base === 4 ? 'atk' : 'def'] : 1;
}

// ============ A 模式精确分布（加性卷积） ============

/**
 * A 模式分支枚举：每个分支内 4 条副词条独立，分数相加 → 卷积。
 * 处理充能底线（hard 剔除 / soft 乘惩罚）与暴击词条贡献倒退风险。
 * @param {object} p
 * @param {object[]} p.stats    与 branch.counts 对齐的 {key, initial, extraDraws, max}
 * @param {object[]} p.branches 强化分配分支
 * @param {Function} p.makeDist (statIndex, count) -> {vals: 源值, probs}
 * @param {Function} p.scoreOf  (key, sourceValue) -> 贡献分
 * @param {object} p.acc        createAccumulator
 * @param {number} p.erIndex    充能副词条在 stats 中的下标（无则 -1）
 * @param {number} p.erBase     不含该副词条时的面板充能（含主词条/拐）
 * @param {number} p.erMin
 * @param {string} p.erMode
 * @param {number} p.erPenalty
 * @param {number} p.oldCrScore 旧件暴击词条贡献（A 模式风险口径）
 * @param {number} p.crIndex    暴击副词条下标（无则 -1）
 */
export function buildAdditivePMF({
  stats, branches, makeDist, scoreOf, acc,
  erIndex = -1, erBase = 0, erMin = 0, erMode = 'hard', erPenalty = 0.5,
  oldCrScore = 0, crIndex = -1,
}) {
  const erBreakAt = erMin > 0 ? erMin - 1e-9 : -Infinity;
  const crDownConst = crIndex >= 0 ? null : oldCrScore > 1e-9;
  for (let b = 0; b < branches.length; b++) {
    const branch = branches[b];
    const dists = [];
    let erDist = null;
    let crDist = null;
    for (let i = 0; i < stats.length; i++) {
      const d = makeDist(i, branch.counts[i]);
      const scored = { vals: new Array(d.vals.length), probs: d.probs };
      for (let k = 0; k < d.vals.length; k++) scored.vals[k] = scoreOf(stats[i].key, d.vals[k]);
      if (i === erIndex) erDist = { src: d.vals, scored };
      else if (i === crIndex) {
        crDist = scored;
        dists.push(scored);
      } else {
        dists.push(scored);
      }
    }
    // 暴击贡献倒退（与其它词条独立）
    let pCrDownBranch;
    if (crDist) {
      let p = 0;
      for (let k = 0; k < crDist.vals.length; k++) if (crDist.vals[k] < oldCrScore - 1e-9) p += crDist.probs[k];
      pCrDownBranch = p;
    } else {
      pCrDownBranch = crDownConst ? 1 : 0;
    }
    if (pCrDownBranch) acc.pCrDown += branch.p * pCrDownBranch;

    const base = convolveMany(dists);
    if (erDist) {
      const legal = { vals: [], probs: [] };
      const illegal = { vals: [], probs: [] };
      for (let k = 0; k < erDist.src.length; k++) {
        const breakEr = erBase + erDist.src[k] < erBreakAt;
        const target = breakEr ? illegal : legal;
        target.vals.push(erDist.scored.vals[k]);
        target.probs.push(erDist.probs[k]);
      }
      const addConv = (erPart, multiplier) => {
        if (!erPart.vals.length) return { p: 0 };
        const conv = convolveDist(base, { vals: erPart.vals, probs: erPart.probs });
        let sum = 0;
        for (let k = 0; k < conv.vals.length; k++) {
          const p = branch.p * conv.probs[k];
          sum += conv.probs[k];
          acc.add(conv.vals[k] * multiplier, p, true, false, false);
        }
        return { p: sum };
      };
      const legalSum = legal.probs.reduce((a, b2) => a + b2, 0);
      const illegalSum = illegal.probs.reduce((a, b2) => a + b2, 0);
      if (legal.vals.length) addConv(legal, 1);
      if (illegal.vals.length) {
        if (erMode === 'soft') addConv(illegal, erPenalty);
        else acc.pInvalid += branch.p * illegalSum;
        acc.pErBreak += branch.p * illegalSum;
      }
    } else {
      const breakEr = erMin > 0 && erBase < erBreakAt;
      if (breakEr) acc.pErBreak += branch.p;
      if (breakEr && erMode === 'hard') {
        acc.pInvalid += branch.p;
        continue;
      }
      const multiplier = breakEr ? erPenalty : 1;
      for (let k = 0; k < base.vals.length; k++) {
        acc.add(base.vals[k] * multiplier, branch.p * base.probs[k], true, false, breakEr);
      }
    }
  }
  return acc;
}
