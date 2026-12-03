// relic-forge 计算引擎 · 寻优与榜单（契约 §5.6 / §5.8）
// 启圣之尘：单件 4 条副词条的 6 个二组合全枚举；祝圣之霜：主词条 × 目标词条对；
// 跨角色榜单：每角色 5 槽最优 + 霜最优，按 scorePerCost 排序。

import {
  SUBSTATS, SUBSTAT_KEYS, SUBSTAT_BY_KEY, MAIN_DEFS, SLOT_DEFS, SLOTS,
  MAIN_DROP_WEIGHTS, DUST_TIERS,
} from './constants.js';
import {
  createAccumulator, dustBranches, statValueDist, buildBranchedPMF,
} from './pmf.js';
import {
  compileBEvaluator, makeAScorer, substatPanelFactor, buildAdditivePMF,
} from './value.js';
import { finalizeAnalysis, sortKeyOf } from './metrics.js';
import { makeResinCurve, acceptedMains } from './resin.js';
import { mainstatValue, statTierValues } from './parse.js';

const MODE = (ctx) => (ctx.profile.mode === 'A' ? 'A' : 'B');
const substatLabel = (key) => SUBSTAT_BY_KEY[key]?.label || key;
const mainLabelOf = (key) => (key ? MAIN_DEFS[key]?.label || key : '');

/**
 * 排序比较器：主键 scorePerCost；当两方案分数几乎持平（相对差 < 2%）时用胜率做稳定次级排序，
 * 避免树脂尾部放大导致低胜率的“彩票型”组合挤掉稳健组合。
 */
export function compareAnalysis(a, b, objective) {
  const ka = sortKeyOf(a, objective);
  const kb = sortKeyOf(b, objective);
  const scale = Math.max(Math.abs(ka), Math.abs(kb), 1e-12);
  if (Math.abs(ka - kb) / scale > 0.02) return kb - ka;
  return (b.win.pWin - a.win.pWin) || (kb - ka);
}

function labelList(keys) {
  return keys.map(substatLabel);
}

/** 组件统计：副词条 → 面板维度贡献参数。 */
function statSpec(ctx, key, initial, extraDraws) {
  const def = SUBSTAT_BY_KEY[key];
  return {
    key,
    dim: undefined,
    factor: substatPanelFactor(key, ctx.white),
    offset: initial || 0,
    extraDraws,
    max: def.max,
    tiers: statTierValues(ctx.staticData, key),
  };
}

function dimOf(key) {
  // 与 constants.SUBSTAT_PANEL 对齐（避免循环依赖直接内联）
  const map = {
    hpFlat: 'hp', hpPct: 'hp', atkFlat: 'atk', atkPct: 'atk',
    defFlat: 'def', defPct: 'def', em: 'em', er: 'er', cr: 'cr', cd: 'cd',
  };
  return map[key];
}

// ==================== 启圣之尘 ====================

/** 单组目标词条的重塑分析。 */
function analyzeDustOption(ctx, piece, idxA, idxB) {
  const slot = piece.slot;
  const mode = MODE(ctx);
  const k = ctx.rules.dustK;
  const N = piece.upgradeCount;
  const cost = SLOT_DEFS[slot].dustCost;
  const oldV = mode === 'B' ? 1 : (ctx.oldA[slot] || 0);
  const acc = createAccumulator({ oldV, mode });
  const targets = [piece.substats[idxA].key, piece.substats[idxB].key];
  const otherIdx = [0, 1, 2, 3].filter((i) => i !== idxA && i !== idxB);
  const order = [idxA, idxB, ...otherIdx];
  const variedKeys = order.map((i) => piece.substats[i].key);

  if (mode === 'B') {
    const evaluator = compileBEvaluator(ctx, slot, piece.mainKey, piece.mainValue, variedKeys);
    const stats = order.map((i) => {
      const sub = piece.substats[i];
      const spec = statSpec(ctx, sub.key, sub.initial, 0);
      spec.dim = dimOf(sub.key);
      return spec;
    });
    const erSide = evaluator.erSide
      ? { ...evaluator.erSide, index: variedKeys.indexOf('er') }
      : null;
    const crSide = evaluator.crSide
      ? { ...evaluator.crSide, index: variedKeys.indexOf('cr') }
      : null;
    buildBranchedPMF({
      stats,
      branches: dustBranches(N, k),
      dims: evaluator.dims,
      evaluate: evaluator.evaluate,
      acc,
      state: evaluator.state,
      erSide,
      crSide,
    });
  } else {
    const scorer = makeAScorer(ctx, slot, piece.mainKey, piece.mainValue);
    const stats = order.map((i) => {
      const sub = piece.substats[i];
      return { ...statSpec(ctx, sub.key, sub.initial, 0), initial: sub.initial, key: sub.key, tiers: statTierValues(ctx.staticData, sub.key) };
    });
    const erIndex = variedKeys.indexOf('er');
    const crIndex = variedKeys.indexOf('cr');
    const oldCrScore = scorer.crContribution(piece);
    buildAdditivePMF({
      stats,
      branches: dustBranches(N, k),
      makeDist: (i, count) => statValueDist({
        count,
        extraDraws: 0,
        offset: stats[i].initial,
        max: stats[i].max,
        factor: 1,
        tiers: stats[i].tiers,
      }),
      scoreOf: (key, v) => scorer.scoreSub(key, v),
      acc,
      erIndex,
      erBase: scorer.panelEr(0),
      erMin: ctx.erMin,
      erMode: ctx.rules.erMode,
      erPenalty: ctx.rules.erPenalty,
      oldCrScore,
      crIndex,
    });
  }

  const curve = makeResinCurve(ctx, slot);
  const analysis = finalizeAnalysis({
    kind: 'dust',
    mode,
    slot,
    targets,
    targetLabels: labelList(targets),
    k,
    mainKey: null,
    mainLabel: null,
    cost,
    acc,
    oldV,
    rules: ctx.rules,
    resinCurve: curve,
    warnings: [],
  });
  return analysis;
}

const DUST_PAIRS = [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]];

/**
 * 单件启圣之尘寻优：6 个二组合全枚举，返回最优分析 + combos。
 */
export function analyzeDustPiece(ctx, piece) {
  if (!piece || typeof piece !== 'object') {
    return { kind: 'dust', ok: false, warnings: ['圣遗物对象为空'], combos: [] };
  }
  if (!piece.usable) {
    const warnings = ['该圣遗物不可用于重塑（需 +20 五星且副词条可还原）'];
    for (const w of piece.warnings || []) warnings.push(w);
    return {
      kind: 'dust', ok: false, slot: piece.slot || null, piece,
      targets: [], targetLabels: [], combos: [], warnings,
    };
  }
  const combos = DUST_PAIRS.map(([a, b]) => analyzeDustOption(ctx, piece, a, b));
  combos.sort((x, y) => compareAnalysis(x, y, ctx.rules.objective));
  const best = combos[0];
  return {
    ...best,
    ok: true,
    piece,
    combos,
    bestTargets: best.targets.slice(),
    bestIndex: 0,
    warnings: best.warnings.slice(),
  };
}

/** 展示用视图（UI 可直接用，也可自行格式化）。 */
export function makePieceView(piece) {
  if (!piece) return null;
  const mainDef = piece.mainKey ? MAIN_DEFS[piece.mainKey] : null;
  const mainValueText = mainDef
    ? mainDef.pct
      ? `${(piece.mainValue * 100).toFixed(1)}%`
      : `${Math.round(piece.mainValue)}`
    : '-';
  return {
    setName: piece.setName || (piece.setId != null ? `套装#${piece.setId}` : '未知套装'),
    mainLabel: mainDef ? mainDef.label : '未知主词条',
    mainValueText,
    substatTexts: (piece.substats || []).map((s) => {
      const def = SUBSTAT_BY_KEY[s.key];
      if (!def) return s.key;
      const value = def.pct ? `${(s.value * 100).toFixed(1)}%` : `${Math.round(s.value * 10) / 10}`;
      return `${def.label} ${value}${def.pct ? '' : ''} ·${s.rolls.length}`;
    }),
    rarity: piece.rarity,
    level: piece.level,
  };
}

/**
 * 单槽启圣之尘分析（该槽当前装备的圣遗物）。
 */
export function analyzeDustSlot(ctx, slot) {
  if (!SLOTS.includes(slot)) throw new Error(`未知槽位：${slot}`);
  const piece = ctx.pieces[slot] || null;
  if (!piece) {
    return {
      slot, slotLabel: SLOT_DEFS[slot].label,
      pieces: [], best: null,
      warnings: [`${SLOT_DEFS[slot].label}没有装备圣遗物`],
    };
  }
  const analysis = analyzeDustPiece(ctx, piece);
  const view = makePieceView(piece);
  const entry = {
    piece,
    view,
    analysis,
    warnings: piece.warnings.slice(),
  };
  return {
    slot,
    slotLabel: SLOT_DEFS[slot].label,
    pieces: [entry],
    best: analysis.ok === false ? null : analysis,
    warnings: [],
  };
}

// ==================== 祝圣之霜 ====================

/** 目标词条对是否被剪枝（两条权重均为 0）。 */
function targetWeight(profile, key) {
  return Number(profile.weights && profile.weights[key]) || 0;
}

function synthPool(targets, mainPropId) {
  return SUBSTATS.filter(
    (s) => !targets.includes(s.key) && s.propId !== mainPropId
  );
}

function synthPairProb(pool) {
  const W = pool.reduce((a, b) => a + b.weight, 0);
  const out = [];
  for (let i = 0; i < pool.length; i++) {
    for (let j = i + 1; j < pool.length; j++) {
      const a = pool[i];
      const b = pool[j];
      const p = (a.weight / W) * (b.weight / (W - a.weight)) + (b.weight / W) * (a.weight / (W - b.weight));
      out.push({ a: a.key, b: b.key, p });
    }
  }
  return out;
}

function validateSynthArgs(ctx, slot, mainKey, targets) {
  if (!SLOTS.includes(slot)) throw new Error(`未知槽位：${slot}`);
  const mainDef = MAIN_DEFS[mainKey];
  if (!mainDef) throw new Error(`未知主词条：${mainKey}`);
  if (!SLOT_DEFS[slot].mains.includes(mainKey)) {
    throw new Error(`主词条「${mainDef.label}」不适用于${SLOT_DEFS[slot].label}`);
  }
  if (!Array.isArray(targets) || targets.length !== 2) throw new Error('祝圣之霜需要恰好 2 条目标副词条');
  for (const key of targets) {
    if (!SUBSTAT_BY_KEY[key]) throw new Error(`未知副词条：${key}`);
  }
  if (targets[0] === targets[1]) throw new Error('两条目标副词条不能相同');
  if (SUBSTAT_BY_KEY[targets[0]].propId === mainDef.propId) {
    throw new Error(`目标副词条不能与主词条同名：「${mainDef.label}」`);
  }
  if (SUBSTAT_BY_KEY[targets[1]].propId === mainDef.propId) {
    throw new Error(`目标副词条不能与主词条同名：「${mainDef.label}」`);
  }
}

function mainWeightOf(slot, mainKey, accepted) {
  const raw = MAIN_DROP_WEIGHTS[slot]?.[mainKey] ?? 1;
  const sum = accepted.reduce((a, k) => a + (MAIN_DROP_WEIGHTS[slot]?.[k] ?? 1), 0);
  return sum > 0 ? raw / sum : 0;
}

function internalSynthCombos(ctx, slot) {
  const accepted = acceptedMains(ctx, slot);
  const combos = [];
  let prunedCount = 0;
  for (const mainKey of accepted) {
    const mainPropId = MAIN_DEFS[mainKey].propId;
    const avail = SUBSTAT_KEYS.filter((k) => SUBSTAT_BY_KEY[k].propId !== mainPropId);
    const weight = mainWeightOf(slot, mainKey, accepted);
    for (let i = 0; i < avail.length; i++) {
      for (let j = i + 1; j < avail.length; j++) {
        const targets = [avail[i], avail[j]];
        if (targetWeight(ctx.profile, targets[0]) <= 0 && targetWeight(ctx.profile, targets[1]) <= 0) {
          prunedCount += 1;
          continue;
        }
        combos.push({ mainKey, targets, mainWeight: weight, legal: true });
      }
    }
  }
  return { combos, prunedCount };
}

/**
 * 单组（主词条 + 2 目标词条）的祝圣之霜精确分析。
 */
export function analyzeSynthCombo(ctx, slot, mainKey, targets) {
  validateSynthArgs(ctx, slot, mainKey, targets);
  const mode = MODE(ctx);
  const rules = ctx.rules;
  const k = 2; // 祝圣之霜固定 k=2 保底
  const cost = SLOT_DEFS[slot].synthCost;
  const oldV = mode === 'B' ? 1 : (ctx.oldA[slot] || 0);
  const acc = createAccumulator({ oldV, mode });
  const mainDef = MAIN_DEFS[mainKey];
  const mainValue = mainstatValue(ctx.staticData, 5, 20, mainDef.propId) ?? 0;
  const targetTuple = [targets[0], targets[1]];
  const pool = synthPool(targetTuple, mainDef.propId);
  const pairs = synthPairProb(pool);
  const p4 = rules.initial4Prob;
  const modes = [];
  if (p4 > 0) modes.push({ N: 5, p: p4 });
  if (p4 < 1) modes.push({ N: 4, p: 1 - p4 });

  let scorerA = null;
  if (mode === 'A') scorerA = makeAScorer(ctx, slot, mainKey, mainValue);

  for (const pair of pairs) {
    if (!(pair.p > 0)) continue;
    const keys = [targetTuple[0], targetTuple[1], pair.a, pair.b];
    const variedKeys = keys;
    if (mode === 'B') {
      const evaluator = compileBEvaluator(ctx, slot, mainKey, mainValue, variedKeys);
      const stats = keys.map((key) => {
        const spec = statSpec(ctx, key, 0, 1);
        spec.dim = dimOf(key);
        return spec;
      });
      const erSide = evaluator.erSide
        ? { ...evaluator.erSide, index: keys.indexOf('er') }
        : null;
      const crSide = evaluator.crSide
        ? { ...evaluator.crSide, index: keys.indexOf('cr') }
        : null;
      for (const m of modes) {
        const branches = dustBranches(m.N, k).map((b) => ({
          counts: b.counts,
          p: b.p * pair.p * m.p,
        }));
        buildBranchedPMF({
          stats, branches, dims: evaluator.dims, evaluate: evaluator.evaluate,
          acc, state: evaluator.state, erSide, crSide,
        });
      }
    } else {
      const stats = keys.map((key) => ({
        key, max: SUBSTAT_BY_KEY[key].max, initial: 0, extraDraws: 1,
        tiers: statTierValues(ctx.staticData, key),
      }));
      const erIndex = keys.indexOf('er');
      const crIndex = keys.indexOf('cr');
      const oldCrScore = ctx.oldACr[slot] || 0;
      for (const m of modes) {
        const branches = dustBranches(m.N, k).map((b) => ({
          counts: b.counts,
          p: b.p * pair.p * m.p,
        }));
        buildAdditivePMF({
          stats,
          branches,
          makeDist: (i, count) => statValueDist({
            count, extraDraws: 1, offset: 0, max: stats[i].max, factor: 1, tiers: stats[i].tiers,
          }),
          scoreOf: (key, v) => scorerA.scoreSub(key, v),
          acc,
          erIndex,
          erBase: scorerA.panelEr(0),
          erMin: ctx.profile.erMin,
          erMode: rules.erMode,
          erPenalty: rules.erPenalty,
          oldCrScore,
          crIndex,
        });
      }
    }
  }

  const curve = makeResinCurve(ctx, slot);
  return finalizeAnalysis({
    kind: 'synth',
    mode,
    slot,
    targets: targetTuple.slice(),
    targetLabels: labelList(targetTuple),
    k,
    mainKey,
    mainLabel: mainDef.label,
    cost,
    acc,
    oldV,
    rules,
    resinCurve: curve,
    warnings: [],
  });
}

/** 列出该槽位可行的（主词条 × 目标词条对）组合。 */
export function listSynthCombos(ctx, slot) {
  if (!SLOTS.includes(slot)) throw new Error(`未知槽位：${slot}`);
  const { combos } = internalSynthCombos(ctx, slot);
  return combos.map((c) => {
    const mainWeight = mainWeightOf(slot, c.mainKey, acceptedMains(ctx, slot));
    return { mainKey: c.mainKey, targets: c.targets.slice(), mainWeight, legal: true };
  });
}

/**
 * 单槽祝圣之霜寻优。onProgress({done,total,phase}) 每完成一组回调一次。
 */
export function analyzeSynthSlot(ctx, slot, options = {}) {
  if (!SLOTS.includes(slot)) throw new Error(`未知槽位：${slot}`);
  const { combos, prunedCount } = internalSynthCombos(ctx, slot);
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
  const accepted = acceptedMains(ctx, slot);
  const results = [];
  for (let i = 0; i < combos.length; i++) {
    const c = combos[i];
    const analysis = analyzeSynthCombo(ctx, slot, c.mainKey, c.targets);
    results.push({
      mainKey: c.mainKey,
      mainLabel: MAIN_DEFS[c.mainKey]?.label || c.mainKey,
      targets: c.targets.slice(),
      targetLabels: labelList(c.targets),
      analysis,
    });
    if (onProgress) onProgress({ done: i + 1, total: combos.length, phase: 'synth' });
  }
  results.sort((a, b) => compareAnalysis(a.analysis, b.analysis, ctx.rules.objective));
  return {
    slot,
    slotLabel: SLOT_DEFS[slot].label,
    combos: results,
    best: results.length ? results[0] : null,
    prunedCount,
    mainWeights: Object.fromEntries(accepted.map((m) => [m, mainWeightOf(slot, m, accepted)])),
    warnings: [],
  };
}

// ==================== 跨角色榜单 ====================

function topEntry(ctx, source, slot, analysis) {
  const piece = ctx.pieces[slot];
  const mainLabel = source === 'synth'
    ? analysis.mainLabel
    : piece && piece.mainKey
      ? mainLabelOf(piece.mainKey)
      : '';
  const subtitle = analysis.targetLabels && analysis.targetLabels.length
    ? analysis.targetLabels.join(' + ')
    : (ctx.profile.name || '');
  return {
    uid: ctx.snapshot ? ctx.snapshot.uid : null,
    avatarId: ctx.avatar.avatarId,
    avatarName: ctx.avatar.name,
    slot,
    slotLabel: SLOT_DEFS[slot].label,
    source,
    mainLabel,
    subtitle,
    analysis,
    mode: analysis.mode,
  };
}

/**
 * 跨角色全展柜榜单。
 * @param {object[]} ctxList createContext 列表
 * @param {{objective?:string, onProgress?:Function}} options
 * @returns {{dust:Array, synth:Array}}
 */
export function crossCharacterReport(ctxList, options = {}) {
  if (!Array.isArray(ctxList)) throw new Error('crossCharacterReport 需要 ctx 数组');
  const objective = options.objective || (ctxList[0] && ctxList[0].rules.objective) || 'resinPerCost';
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
  const dust = [];
  const synth = [];
  const total = ctxList.length * (SLOTS.length * 2);
  let done = 0;
  for (const ctx of ctxList) {
    for (const slot of SLOTS) {
      const slotView = analyzeDustSlot(ctx, slot);
      if (slotView.best) dust.push(topEntry(ctx, 'dust', slot, slotView.best));
      done += 1;
      if (onProgress) onProgress({ done, total, phase: 'dust' });
    }
    for (const slot of SLOTS) {
      // 跨角色榜单只需要每槽最优：逐个组合求解、只保留当前最优，避免 60+ 组 PMF 同时驻留
      const { combos } = internalSynthCombos(ctx, slot);
      let bestCombo = null;
      for (const c of combos) {
        const analysis = analyzeSynthCombo(ctx, slot, c.mainKey, c.targets);
        const entry = {
          mainKey: c.mainKey,
          mainLabel: MAIN_DEFS[c.mainKey]?.label || c.mainKey,
          targets: c.targets,
          targetLabels: labelList(c.targets),
          analysis,
        };
        if (!bestCombo || compareAnalysis(analysis, bestCombo.analysis, objective) <= 0) bestCombo = entry;
      }
      if (bestCombo) synth.push(topEntry(ctx, 'synth', slot, bestCombo.analysis));
      done += 1;
      if (onProgress) onProgress({ done, total, phase: 'synth' });
    }
  }
  dust.sort((a, b) => compareAnalysis(a.analysis, b.analysis, objective));
  synth.sort((a, b) => compareAnalysis(a.analysis, b.analysis, objective));
  return { dust, synth };
}
