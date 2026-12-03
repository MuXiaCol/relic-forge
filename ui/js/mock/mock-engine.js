// ui/js/mock/mock-engine.js
// 与真实引擎同形状的假引擎：?mock=1、引擎/静态数据尚未就绪时兜底。
// 返回形状严格对齐 docs/contracts.md §5.5 / §5.6 / §5.8 与 engine-dev 定稿：
// - analyzeDustPiece(ctx, piece) -> analysis（带 combos:[DustAnalysis×6]、bestIndex、piece）
// - analyzeDustSlot(ctx, slot) -> { slot, pieces:[{piece, view, analysis, warnings}], best }
// - 每条 analysis 带 mode / slot。
// 数值是确定性伪随机生成（无 Math.random），仅用于 UI 演示。

import { MOCK_CONSTANTS, mockSnapshot, MOCK_SET_BONUS_WHITELIST } from './mock-data.js';

const C = MOCK_CONSTANTS;
const SUBSTAT_BY_KEY = Object.fromEntries(C.SUBSTATS.map((s) => [s.key, s]));
const SUBSTAT_KEYS = C.SUBSTAT_KEYS;
const SLOTS = C.SLOTS;
const TIERS = C.TIERS;

/* ----------------------------- 基础工具 ----------------------------- */

function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round = (v, d = 5) => Math.round(v * 10 ** d) / 10 ** d;
const normalPdf = (x, mu, sigma) => Math.exp(-0.5 * ((x - mu) / sigma) ** 2);

function deepClone(obj) {
  if (obj == null || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(deepClone);
  const out = {};
  for (const [k, v] of Object.entries(obj)) out[k] = deepClone(v);
  return out;
}

const ELEMENT_DMG_KEYS = {
  Ice: 'cryo', Fire: 'pyro', Water: 'hydro', Electric: 'electro',
  Wind: 'anemo', Rock: 'geo', Grass: 'dendro', None: 'physical',
};

/* ----------------------------- 面板工具 ----------------------------- */

function applyStat(panel, key, sign, white) {
  const value = sign;
  switch (key) {
    case 'hpFlat': panel.hp += value; break;
    case 'hpPct': panel.hp += value * white.hp; break;
    case 'atkFlat': panel.atk += value; break;
    case 'atkPct': panel.atk += value * white.atk; break;
    case 'defFlat': panel.def += value; break;
    case 'defPct': panel.def += value * white.def; break;
    case 'em': panel.em += value; break;
    case 'er': panel.er += value; break;
    case 'cr': panel.cr += value; break;
    case 'cd': panel.cd += value; break;
    default: break;
  }
}

function whiteStats(avatar) {
  return {
    hp: avatar.fightProps?.['1'] ?? avatar.base?.hp ?? 10000,
    atk: avatar.fightProps?.['4'] ?? avatar.base?.atk ?? 800,
    def: avatar.fightProps?.['7'] ?? avatar.base?.def ?? 600,
  };
}

function addPieceToPanel(panel, piece, white, sign = 1) {
  if (!piece) return panel;
  const mainDef = C.MAIN_DEFS[piece.mainKey];
  if (mainDef) {
    if (mainDef.pct && (piece.mainKey === 'pyroDmg' || piece.mainKey === 'electroDmg' || piece.mainKey === 'hydroDmg'
      || piece.mainKey === 'dendroDmg' || piece.mainKey === 'anemoDmg' || piece.mainKey === 'geoDmg'
      || piece.mainKey === 'cryoDmg')) {
      const dmgKey = piece.mainKey.replace('Dmg', '');
      panel.dmg[dmgKey] = (panel.dmg[dmgKey] || 0) + sign * piece.mainValue;
    } else if (piece.mainKey === 'physicalDmg') {
      panel.physicalDmg = (panel.physicalDmg || 0) + sign * piece.mainValue;
    } else if (piece.mainKey === 'heal') {
      panel.heal = (panel.heal || 0) + sign * piece.mainValue;
    } else {
      applyStat(panel, piece.mainKey, sign * piece.mainValue, white);
    }
  }
  for (const sub of piece.substats || []) {
    if (sub && sub.key) applyStat(panel, sub.key, sign * (sub.value || 0), white);
  }
  return panel;
}

function panelWithoutPiece(avatar, piece) {
  const panel = {
    hp: avatar.panel.hp,
    atk: avatar.panel.atk,
    def: avatar.panel.def,
    cr: avatar.panel.cr,
    cd: avatar.panel.cd,
    er: avatar.panel.er,
    em: avatar.panel.em,
    heal: avatar.panel.heal || 0,
    physicalDmg: avatar.panel.physicalDmg || 0,
    dmg: { ...(avatar.panel.dmg || {}) },
  };
  return addPieceToPanel(panel, piece, whiteStats(avatar), -1);
}

function panelWithPiece(avatar, piece, buffs = {}) {
  const panel = panelWithoutPiece(avatar, piece);
  addPieceToPanel(panel, piece, whiteStats(avatar), 1);
  // 外置 buff（百分比按基础白值折算）
  const white = whiteStats(avatar);
  panel.atk += (buffs.atkFlat || 0) + (buffs.atkPct || 0) * white.atk;
  panel.hp += (buffs.hpFlat || 0) + (buffs.hpPct || 0) * white.hp;
  panel.def += (buffs.defFlat || 0) + (buffs.defPct || 0) * white.def;
  panel.cr += buffs.cr || 0;
  panel.cd += buffs.cd || 0;
  panel.em += buffs.em || 0;
  panel.er += buffs.er || 0;
  panel.heal += buffs.heal || 0;
  if (buffs.dmg) {
    for (const k of Object.keys(panel.dmg)) panel.dmg[k] += buffs.dmg;
  }
  return panel;
}

function damageTemplate(profile, panel, rules) {
  const crEff = rules.crCap === false ? panel.cr : Math.min(1, panel.cr);
  const crit = 1 + crEff * panel.cd;
  const element = ELEMENT_DMG_KEYS[profile.element] || 'physical';
  const dmgBonus = element === 'physical' ? (panel.physicalDmg || 0) : (panel.dmg?.[element] || 0);
  const em = Math.max(0, panel.em || 0);
  let D = 1;
  switch (profile.archetype) {
    case 'hpDamage':
      D = panel.hp * (1 + dmgBonus) * crit;
      break;
    case 'defDamage':
      D = panel.def * (1 + dmgBonus) * crit;
      break;
    case 'emHybrid': {
      const scaling = profile.scalingStat === 'hp' ? panel.hp
        : profile.scalingStat === 'def' ? panel.def
          : profile.scalingStat === 'em' ? 1 : panel.atk;
      const curve = profile.emCurve || { coef: 2.78, base: 1400 };
      D = scaling * (1 + dmgBonus) * crit * (1 + (curve.coef * em) / (curve.base + em));
      break;
    }
    case 'emTransform': {
      const curve = profile.emCurve || { coef: 16, base: 2000 };
      D = (1 + dmgBonus) * (1 + (curve.coef * em) / (curve.base + em));
      break;
    }
    case 'support': {
      const w = profile.supportWeights || {};
      D = (w.hp || 0) * (panel.hp / 10000)
        + (w.atk || 0) * (panel.atk / 1000)
        + (w.def || 0) * (panel.def / 1000)
        + (w.em || 0) * (em / 100)
        + (w.er || 0) * panel.er
        + (w.cr || 0) * crEff
        + (w.cd || 0) * panel.cd
        + (w.heal || 0) * panel.heal
        + (w.dmg || 0) * (1 + dmgBonus);
      break;
    }
    default:
      D = panel.atk * (1 + dmgBonus) * crit;
  }
  // 阈值分段修正
  const thresholds = Array.isArray(profile.thresholds) ? profile.thresholds : [];
  for (const t of thresholds.slice(0, 3)) {
    if (!t || !(t.T > 0)) continue;
    const keyMap = { hp: 'hp', atk: 'atk', def: 'def', em: 'em' };
    const statKey = keyMap[t.stat];
    if (!statKey) continue;
    const X = panel[statKey];
    if (!(X > 0)) continue;
    const wPre = Number.isFinite(t.wPre) ? t.wPre : 1;
    const wPost = Number.isFinite(t.wPost) ? t.wPost : 0.5;
    const scaled = wPre * Math.min(X, t.T) + wPost * Math.max(0, X - t.T);
    D *= scaled / X;
  }
  return Math.max(1e-9, D);
}

function scorePieceA(profile, piece) {
  const weights = profile.weights || {};
  let score = 0;
  for (const sub of piece?.substats || []) {
    const def = SUBSTAT_BY_KEY[sub.key];
    if (!def) continue;
    score += (weights[sub.key] || 0) * (sub.value / def.max);
  }
  return round(score, 4);
}

/* ----------------------------- 分析生成器 ----------------------------- */

function baseResinFor(key) {
  return 2200 + (hashString(key) % 5200);
}

function resinOf(relativeGain, base) {
  return Math.max(80, Math.round(base / (1 + 12 * Math.max(0, relativeGain))));
}

function quantile(entries, q) {
  if (!entries.length) return 0;
  const total = entries.reduce((s, e) => s + e[1], 0) || 1;
  const target = q * total;
  let acc = 0;
  for (const [v, p] of entries) {
    acc += p;
    if (acc >= target - 1e-12) return v;
  }
  return entries[entries.length - 1][0];
}

function buildDistribution({ seedStr, oldV, shift, spread, pInvalid }) {
  const rng = mulberry32(hashString(seedStr));
  const scale = Math.max(0.3, oldV);
  const step = Math.max(0.0008, scale * 0.0016);
  const lo = oldV - scale * 0.3;
  const hi = oldV + scale * 0.46;
  const mu = oldV + scale * (shift + (rng() - 0.5) * 0.02);
  const sigma = scale * Math.max(0.012, spread + rng() * 0.018);
  const tailMu = mu + sigma * 1.9;
  const raw = [];
  for (let x = lo; x <= hi + 1e-9; x += step) {
    const p = 0.74 * normalPdf(x, mu, sigma) + 0.26 * normalPdf(x, tailMu, sigma * 1.3);
    raw.push([round(x, 4), p]);
  }
  let sum = 0;
  for (const [, p] of raw) sum += p;
  const legalMass = 1 - pInvalid;
  const pmf = raw
    .map(([v, p]) => [v, (p / sum) * legalMass])
    .filter(([, p]) => p > 1e-7);
  pmf.sort((a, b) => a[0] - b[0]);
  return pmf;
}

function buildHist(pmf, binCount = 40) {
  if (!pmf.length) return { min: 0, max: 0, bins: [] };
  const min = pmf[0][0];
  const max = pmf[pmf.length - 1][0];
  const width = (max - min) / binCount || 1;
  const bins = Array.from({ length: binCount }, (_, i) => ({
    x0: round(min + i * width, 4),
    x1: round(min + (i + 1) * width, 4),
    p: 0,
  }));
  for (const [v, p] of pmf) {
    let idx = Math.floor((v - min) / width);
    if (idx < 0) idx = 0;
    if (idx >= binCount) idx = binCount - 1;
    bins[idx].p += p;
  }
  return { min: round(min, 4), max: round(max, 4), bins };
}

/** 迭代 2 §B3 的 poolHint 演示：主词条池 >1 时给出主词条碾压提示 */
function buildMockPoolHint(ctx, slot, kind, mainKey) {
  const mains = ctx?.profile?.mains?.[slot] || [];
  if (!Array.isArray(mains) || mains.length <= 1) return null;
  const piece = ctx?.avatar?.artifacts?.[slot];
  const currentKey = kind === 'synth' ? mainKey : (piece?.mainKey || mains[0]);
  const otherKey = mains.find((key) => key !== currentKey);
  if (!otherKey) return null;
  const labelOf = (key) => C.MAIN_DEFS[key]?.label || key;
  return {
    message: `当前模型认为换【${labelOf(otherKey)}】收益更高，已拉低省树脂；若需同主词条对比，请在左侧取消勾选其他主词条`,
    otherMainKey: otherKey,
    otherMainLabel: labelOf(otherKey),
    currentMainKey: currentKey,
    currentMainLabel: labelOf(currentKey),
    otherShare: 0.62,
    currentShare: 0.38,
  };
}

function describeSetBonus(avatar, profile) {
  const enabled = !(profile && profile.autoSetBonus === false);
  const detected = [];
  const buffs = {};
  if (!enabled || !avatar || typeof avatar !== 'object' || !avatar.artifacts) {
    return { enabled, detected, buffs };
  }
  const counts = new Map();
  for (const slot of SLOTS) {
    const piece = avatar.artifacts[slot];
    if (!piece || piece.setNameHash == null) continue;
    const hash = String(piece.setNameHash);
    counts.set(hash, (counts.get(hash) || 0) + 1);
  }
  for (const [hash, count] of counts) {
    if (count < 4) continue;
    const wl = MOCK_SET_BONUS_WHITELIST[hash];
    if (!wl) continue;
    detected.push({ setNameHash: hash, setName: wl.name, count, buffs: { ...wl.buffs }, desc: wl.desc });
    for (const [key, value] of Object.entries(wl.buffs)) buffs[key] = (buffs[key] || 0) + value;
  }
  return { enabled, detected, buffs };
}

function makeAnalysis(opts) {
  const {
    ctx, piece, slot, kind, targets, mainKey = null, mainLabel = null,
    oldV, shift, spread, cost, k, seedStr,
  } = opts;
  const profile = ctx.profile;
  const weights = profile.weights || {};
  const targetWeight = targets.reduce((sum, key) => sum + (Number(weights[key]) || 0), 0) / Math.max(1, targets.length);
  const rules = ctx.rules || C.DEFAULT_RULES;
  const pInvalid = profile.erMin > 0 && rules.erMode === 'hard'
    ? clamp(0.015 + ((hashString(`${seedStr}|inv`) % 100) / 100) * 0.05, 0, 0.3)
    : 0;
  const pmf = buildDistribution({
    seedStr,
    oldV,
    shift: shift + 0.05 * targetWeight,
    spread,
    pInvalid,
  });
  const legalMass = pmf.reduce((s, [, p]) => s + p, 0) || 1;
  const mean = pmf.reduce((s, [v, p]) => s + v * p, 0) / legalMass;
  const stats = {
    mean: round(mean, 5),
    p50: round(quantile(pmf, 0.5), 5),
    p90: round(quantile(pmf, 0.9), 5),
    p95: round(quantile(pmf, 0.95), 5),
    max: round(pmf[pmf.length - 1][0], 5),
  };
  const tol = 1e-9;
  let pWin = 0; let pTie = 0; let pDown = 0; let ePositive = 0; let eNet = 0;
  for (const [v, p] of pmf) {
    if (v > oldV + tol) { pWin += p; ePositive += p * (v - oldV); eNet += p * (v - oldV); } else if (Math.abs(v - oldV) <= tol) { pTie += p; } else { pDown += p; eNet += p * (v - oldV); }
  }
  const base = baseResinFor(`${ctx.avatar.avatarId}|${slot}|${kind}`);
  const relativeGain = ePositive / Math.max(1e-9, oldV);
  const Rold = resinOf(0, base);
  const Rnew = resinOf(relativeGain, base);
  const saved = Math.max(0, Rold - Rnew);
  const resin = {
    Rold,
    Rnew,
    saved,
    savedPerCost: round(saved / Math.max(1, cost), 2),
    capped: false,
    poolHint: buildMockPoolHint(ctx, slot, kind, mainKey),
  };
  const ePct = ePositive / Math.max(1e-9, oldV);
  const scorePerCost = rules.objective === 'deltaPerCost'
    ? round(eNet / Math.max(1, cost), 5)
    : round(resin.savedPerCost, 5);
  const crDown = profile.mode === 'A'
    ? round(clamp((weights.cr || 0) > 0 ? pDown * 0.55 : 0, 0, 0.95), 5)
    : round(clamp((weights.cr || 0) > 0 ? pDown * (0.62 + (hashString(seedStr) % 20) / 100) : 0, 0, 0.95), 5);
  return {
    kind,
    mode: profile.mode,
    slot,
    targets: [...targets],
    targetLabels: targets.map((key) => SUBSTAT_BY_KEY[key]?.label || key),
    k,
    mainKey,
    mainLabel,
    cost,
    legal: true,
    oldV: round(oldV, 5),
    pmf,
    hist: buildHist(pmf, 40),
    stats,
    win: {
      pWin: round(pWin, 6),
      pTie: round(pTie, 6),
      pDown: round(pDown, 6),
      pInvalid: round(pInvalid, 6),
    },
    delta: {
      ePositive: round(ePositive, 6),
      eNet: round(eNet, 6),
      ePct: round(ePct, 6),
    },
    risk: {
      crDown,
      erBreak: round(pInvalid, 6),
      dmgDown: round(pDown, 6),
    },
    resin,
    scorePerCost,
    warnings: [],
  };
}

function pairsOf(keys) {
  const out = [];
  for (let i = 0; i < keys.length; i += 1) {
    for (let j = i + 1; j < keys.length; j += 1) {
      out.push([keys[i], keys[j]]);
    }
  }
  return out;
}

function topTargetsFor(ctx, piece) {
  const weights = ctx.profile.weights || {};
  return (piece?.substats || [])
    .map((s) => s.key)
    .filter(Boolean)
    .sort((a, b) => (weights[b] || 0) - (weights[a] || 0))
    .slice(0, 2);
}

function dustOldV(ctx, piece) {
  return ctx.profile.mode === 'A' ? scorePieceA(ctx.profile, piece) : 1;
}

function dustAnalysisFor(ctx, piece, targets) {
  const slot = piece.slot;
  const k = ctx.rules.dustTier === 'oracle' ? 4 : ctx.rules.dustTier === 'advanced' ? 3 : 2;
  const seedStr = [
    ctx.avatar.avatarId, 'dust', slot, piece.setId, piece.mainKey,
    targets.join('+'), ctx.profile.mode, JSON.stringify(ctx.profile.weights),
  ].join('|');
  return makeAnalysis({
    ctx,
    piece,
    slot,
    kind: 'dust',
    targets,
    oldV: dustOldV(ctx, piece),
    shift: 0.008,
    spread: 0.036,
    cost: C.SLOT_DEFS[slot].dustCost,
    k,
    seedStr,
  });
}

function analyzeDustPiece(ctx, piece) {
  if (!piece) throw new Error('该部位没有已装备的圣遗物');
  const keys = (piece.substats || []).map((s) => s.key).filter(Boolean);
  const pairs = pairsOf(keys);
  const combos = pairs.map((targets) => dustAnalysisFor(ctx, piece, targets));
  if (!combos.length) throw new Error('该圣遗物没有可重塑的副词条');
  let bestIndex = 0;
  for (let i = 1; i < combos.length; i += 1) {
    if (combos[i].scorePerCost > combos[bestIndex].scorePerCost) bestIndex = i;
  }
  const best = combos[bestIndex];
  return { ...best, slot: piece.slot, piece: deepClone(piece), bestIndex, combos };
}

function analyzeDustSlot(ctx, slot) {
  const piece = ctx.avatar.artifacts?.[slot];
  if (!piece) return { slot, pieces: [], best: null };
  const analysis = analyzeDustPiece(ctx, piece);
  const view = evaluatePiece(ctx, piece);
  return {
    slot,
    pieces: [{ piece: deepClone(piece), view, analysis, warnings: piece.warnings || [] }],
    best: analysis,
  };
}

/* ----------------------------- 祝圣之霜 ----------------------------- */

function isSameStat(mainKey, substatKey) {
  const mainDef = C.MAIN_DEFS[mainKey];
  const subDef = SUBSTAT_BY_KEY[substatKey];
  if (!mainDef || !subDef) return false;
  return mainDef.propId === subDef.propId;
}

function listSynthCombos(ctx, slot) {
  const profile = ctx.profile;
  const slotMains = C.SLOT_DEFS[slot]?.mains || [];
  let mains = (profile.mains?.[slot] || []).filter((key) => slotMains.includes(key));
  if (!mains.length) mains = [slotMains[0]];
  const weights = profile.weights || {};
  const combos = [];
  for (const mainKey of mains) {
    for (const targets of pairsOf(SUBSTAT_KEYS)) {
      if (targets.some((key) => isSameStat(mainKey, key))) continue;
      const w1 = Number(weights[targets[0]]) || 0;
      const w2 = Number(weights[targets[1]]) || 0;
      if (w1 <= 0 && w2 <= 0) continue;
      combos.push({
        mainKey,
        targets,
        mainWeight: C.MAIN_DROP_WEIGHTS[slot]?.[mainKey] ?? 1,
        legal: true,
      });
    }
  }
  return combos;
}

function synthAnalysisFor(ctx, slot, mainKey, targets) {
  const mainDef = C.MAIN_DEFS[mainKey];
  const seedStr = [
    ctx.avatar.avatarId, 'synth', slot, mainKey, targets.join('+'),
    ctx.profile.mode, JSON.stringify(ctx.profile.weights),
  ].join('|');
  return makeAnalysis({
    ctx,
    piece: ctx.avatar.artifacts?.[slot] || null,
    slot,
    kind: 'synth',
    targets,
    mainKey,
    mainLabel: mainDef ? mainDef.label : mainKey,
    oldV: 1,
    shift: 0.022,
    spread: 0.032,
    cost: C.SLOT_DEFS[slot].synthCost,
    k: 2,
    seedStr,
  });
}

function analyzeSynthCombo(ctx, slot, mainKey, targets) {
  return synthAnalysisFor(ctx, slot, mainKey, targets);
}

function analyzeSynthSlot(ctx, slot, options = {}) {
  const combos = listSynthCombos(ctx, slot);
  const { onProgress } = options || {};
  const results = [];
  for (let i = 0; i < combos.length; i += 1) {
    const combo = combos[i];
    try {
      results.push({ ...combo, analysis: analyzeSynthCombo(ctx, slot, combo.mainKey, combo.targets) });
    } catch (err) {
      results.push({ ...combo, analysis: null, error: String(err?.message || err) });
    }
    if (onProgress) onProgress({ done: i + 1, total: combos.length, current: combo });
  }
  results.sort((a, b) => (b.analysis?.scorePerCost || 0) - (a.analysis?.scorePerCost || 0));
  return { slot, combos: results, best: results[0] || null, prunedCount: 0 };
}

/* ----------------------------- 跨角色榜单 ----------------------------- */

function mainLabelOf(key) {
  return C.MAIN_DEFS[key]?.label || key;
}

function crossCharacterReport(ctxList, options = {}) {
  const { objective, onProgress } = options || {};
  const dust = [];
  const synth = [];
  for (let ci = 0; ci < ctxList.length; ci += 1) {
    const ctx = ctxList[ci];
    const avatar = ctx.avatar;
    for (const slot of SLOTS) {
      const piece = avatar.artifacts?.[slot];
      if (piece) {
        const analysis = analyzeDustPiece(ctx, piece);
        dust.push({
          uid: ctx.snapshot?.uid || '',
          avatarId: avatar.avatarId,
          avatarName: avatar.name,
          slot,
          slotLabel: C.SLOT_DEFS[slot].label,
          source: 'dust',
          mainLabel: mainLabelOf(piece.mainKey),
          subtitle: piece.setName,
          mode: ctx.profile.mode,
          analysis,
        });
      }
      const combos = listSynthCombos(ctx, slot);
      if (combos.length) {
        // mock 榜单只取「第一个有效主词条 + 权重最高的两条副词条」估算，保证演示时足够快
        const mainKey = combos[0].mainKey;
        const weights = ctx.profile.weights || {};
        const targets = SUBSTAT_KEYS
          .filter((key) => !isSameStat(mainKey, key) && (weights[key] || 0) > 0)
          .sort((a, b) => (weights[b] || 0) - (weights[a] || 0))
          .slice(0, 2);
        if (targets.length === 2) {
          try {
            const analysis = analyzeSynthCombo(ctx, slot, mainKey, targets);
            synth.push({
              uid: ctx.snapshot?.uid || '',
              avatarId: avatar.avatarId,
              avatarName: avatar.name,
              slot,
              slotLabel: C.SLOT_DEFS[slot].label,
              source: 'synth',
              mainLabel: mainLabelOf(mainKey),
              subtitle: targets.map((k) => SUBSTAT_BY_KEY[k]?.label || k).join(' + '),
              mode: ctx.profile.mode,
              analysis,
            });
          } catch { /* 跳过非法组合 */ }
        }
      }
    }
    if (onProgress) onProgress({ done: ci + 1, total: ctxList.length, avatarName: avatar.name });
  }
  const sortFn = (a, b) => {
    const av = a.analysis || {};
    const bv = b.analysis || {};
    const key = objective || a.analysis?.mode || 'resinPerCost';
    if (key === 'deltaPerCost') {
      return (bv.delta?.eNet || 0) / Math.max(1, bv.cost) - (av.delta?.eNet || 0) / Math.max(1, av.cost);
    }
    return (bv.resin?.savedPerCost || 0) - (av.resin?.savedPerCost || 0);
  };
  dust.sort(sortFn);
  synth.sort(sortFn);
  return { dust, synth };
}

/* ----------------------------- profile 工具 ----------------------------- */

const ELEMENT_MAIN_KEY = {
  Ice: 'cryoDmg', Fire: 'pyroDmg', Water: 'hydroDmg', Electric: 'electroDmg',
  Wind: 'anemoDmg', Rock: 'geoDmg', Grass: 'dendroDmg', None: 'physicalDmg',
};

function defaultProfile(avatar) {
  return buildProfile(avatar, 'atkDamage', '自定义', 'B');
}

function buildProfile(avatar, archetypeKey, name, mode) {
  const key = C.ARCHETYPE_DEFAULTS[archetypeKey] ? archetypeKey : 'atkDamage';
  const def = C.ARCHETYPE_DEFAULTS[key];
  const gobletMain = ELEMENT_MAIN_KEY[avatar.element] || 'physicalDmg';
  const mains = {
    sands: key === 'support' || key === 'hpDamage' ? ['hpPct']
      : key === 'defDamage' ? ['defPct']
        : key === 'emHybrid' || key === 'emTransform' ? ['em'] : ['atkPct'],
    goblet: key === 'support' ? ['hpPct'] : key === 'hpDamage' ? [gobletMain, 'hpPct'] : [gobletMain],
    circlet: key === 'support' ? ['hpPct'] : key === 'emTransform' ? ['em'] : ['cr', 'cd'],
  };
  return {
    id: `${avatar.avatarId}-${key}`,
    name,
    archetype: key,
    mode,
    element: avatar.element,
    scalingStat: def.scalingStat,
    weights: {
      hpFlat: 0, atkFlat: 0, defFlat: 0, hpPct: 0, atkPct: 0, defPct: 0, em: 0, er: 0, cr: 0, cd: 0,
      ...def.weights,
    },
    mains,
    buffs: {
      hpFlat: 0, hpPct: 0, atkFlat: 0, atkPct: 0, defFlat: 0, defPct: 0, cr: 0, cd: 0, em: 0, er: 0, dmg: 0, heal: 0,
    },
    erMin: def.erMin || 0,
    thresholds: [],
    emCurve: key === 'emTransform' ? { coef: 16, base: 2000 } : { coef: 2.78, base: 1400 },
    supportWeights: {
      hp: 0, atk: 0, def: 0, em: 0, er: 0, cr: 0, cd: 0, heal: 0, dmg: 0,
      ...(def.supportWeights || {}),
    },
    notes: '',
    autoSetBonus: true,
  };
}

function normalizeProfile(avatar, raw) {
  const base = defaultProfile(avatar);
  const src = raw && typeof raw === 'object' ? raw : {};
  const profile = {
    ...base,
    ...src,
    id: src.id || base.id,
    name: src.name || base.name,
    archetype: C.ARCHETYPE_DEFAULTS[src.archetype] ? src.archetype : base.archetype,
    mode: src.mode === 'A' ? 'A' : 'B',
    element: src.element || avatar.element,
    weights: { ...base.weights, ...(src.weights || {}) },
    mains: {
      sands: Array.isArray(src.mains?.sands) ? [...src.mains.sands] : [...base.mains.sands],
      goblet: Array.isArray(src.mains?.goblet) ? [...src.mains.goblet] : [...base.mains.goblet],
      circlet: Array.isArray(src.mains?.circlet) ? [...src.mains.circlet] : [...base.mains.circlet],
    },
    buffs: { ...base.buffs, ...(src.buffs || {}) },
    supportWeights: { ...base.supportWeights, ...(src.supportWeights || {}) },
    erMin: Number.isFinite(src.erMin) ? src.erMin : base.erMin,
    thresholds: Array.isArray(src.thresholds) ? src.thresholds.slice(0, 3).map((t) => ({
      stat: t?.stat || 'atk',
      T: Number(t?.T) || 0,
      wPre: Number.isFinite(t?.wPre) ? t.wPre : 1,
      wPost: Number.isFinite(t?.wPost) ? t.wPost : 0.5,
    })) : [],
    emCurve: { ...base.emCurve, ...(src.emCurve || {}) },
    scalingStat: src.scalingStat || base.scalingStat,
  };
  // 保障主词条池合法
  for (const slot of ['sands', 'goblet', 'circlet']) {
    const allowed = C.SLOT_DEFS[slot].mains;
    profile.mains[slot] = profile.mains[slot].filter((key) => allowed.includes(key));
    if (!profile.mains[slot].length) profile.mains[slot] = [base.mains[slot][0]];
  }
  return profile;
}

function inferProfile(avatar) {
  const panel = avatar.panel || {};
  const weapon = avatar.weaponType || '';
  let archetype = 'atkDamage';
  if ((panel.em || 0) >= 500 && weapon === 'WEAPON_CATALYST') archetype = 'emHybrid';
  else if ((panel.em || 0) >= 500) archetype = 'emTransform';
  else if ((panel.def || 0) >= 1500) archetype = 'defDamage';
  else if ((panel.hp || 0) >= 28000) archetype = (panel.cr || 0) < 0.3 ? 'support' : 'hpDamage';
  const profile = buildProfile(avatar, archetype, '面板反推', 'B');
  profile.id = `${avatar.avatarId}-inferred`;
  profile.notes = '根据当前展柜面板反推的初始权重，可在本卡片中手动微调。';
  if (archetype === 'support') {
    profile.supportWeights = {
      hp: 0.8, atk: 0, def: 0.3, em: 0, er: 0.6, cr: 0, cd: 0, heal: 0, dmg: 0,
    };
  }
  if (archetype === 'emHybrid') {
    profile.weights = { ...profile.weights, em: 1, cr: 0.8, cd: 0.8, atkPct: 0.3, er: 0.2 };
  }
  return profile;
}

function listPresetProfiles(avatar) {
  const presets = engineState.staticData?.presets;
  const entry = presets?.characters?.[String(avatar.avatarId)];
  const profiles = Array.isArray(entry?.profiles) ? entry.profiles : [];
  if (profiles.length) {
    return profiles.map((raw, index) => ({
      profile: normalizeProfile(avatar, { ...raw, id: raw.id || `${avatar.avatarId}-preset-${index}` }),
      source: 'preset',
      confidence: index === 0 ? 0.94 : 0.86,
    }));
  }
  return [{ profile: inferProfile(avatar), source: 'inferred', confidence: 0.55 }];
}

/* ----------------------------- 引擎组装 ----------------------------- */

let engineState = { staticData: null };

function evaluatePiece(ctx, piece) {
  const profile = ctx.profile;
  const avatar = ctx.avatar;
  if (!piece) return { V: 1, D: 1, ok: false, warnings: ['该部位没有已装备的圣遗物'] };
  if (piece.rarity !== 5 || piece.level !== 20) {
    return { V: 1, D: 1, ok: false, warnings: ['仅支持 +20 五星圣遗物'] };
  }
  try {
    const buffs = profile.buffs || {};
    const nextPanel = panelWithPiece(avatar, piece, buffs);
    const D = damageTemplate(profile, nextPanel, ctx.rules || C.DEFAULT_RULES);
    const currentPanel = panelWithPiece(avatar, avatar.artifacts?.[piece.slot] || null, buffs);
    const D0 = damageTemplate(profile, currentPanel, ctx.rules || C.DEFAULT_RULES);
    return { V: round(D / Math.max(1e-9, D0), 5), D: round(D, 4), ok: true, warnings: [] };
  } catch (err) {
    return { V: 1, D: 1, ok: false, warnings: [String(err?.message || err)] };
  }
}

function createContext({ snapshot, avatar, profile, rules }) {
  return {
    snapshot,
    avatar,
    profile: normalizeProfile(avatar, profile),
    rules: { ...C.DEFAULT_RULES, ...(rules || {}) },
    staticData: engineState.staticData,
    cache: new Map(),
    base: panelWithoutPiece(avatar, avatar.artifacts?.['flower'] || null),
  };
}

function makeResinCurve(ctx, slot) {
  const base = baseResinFor(`${ctx.avatar.avatarId}|${slot}|drop`);
  return {
    at(v) {
      const rel = Math.max(0, v - 1);
      return { S: round(1 / (1 + 9 * rel), 6), R: resinOf(rel, base), capped: false };
    },
  };
}

function histogram(valuesOrPmf, bins = 40) {
  const list = Array.isArray(valuesOrPmf) ? valuesOrPmf : [];
  if (!list.length) return { min: 0, max: 0, bins: [] };
  const isPmf = Array.isArray(list[0]);
  const values = isPmf ? list.map((p) => p[0]) : list;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const width = (max - min) / bins || 1;
  const out = Array.from({ length: bins }, (_, i) => ({ x0: min + i * width, x1: min + (i + 1) * width, p: 0 }));
  if (isPmf) {
    for (const [v, p] of list) {
      let idx = Math.floor((v - min) / width);
      if (idx < 0) idx = 0;
      if (idx >= bins) idx = bins - 1;
      out[idx].p += p;
    }
  } else {
    for (const v of values) {
      let idx = Math.floor((v - min) / width);
      if (idx < 0) idx = 0;
      if (idx >= bins) idx = bins - 1;
      out[idx].p += 1 / values.length;
    }
  }
  return { min, max, bins: out };
}

export function createMockEngine(staticData) {
  engineState = { staticData: staticData || null };
  return {
    __kind: 'mock',
    staticData,
    constants: C,
    parseSnapshot(raw) {
      if (!raw || typeof raw !== 'object') throw new Error('快照数据为空或不是 JSON 对象');
      if (raw.__mockSnapshot) return mockSnapshot();
      if (Array.isArray(raw.avatars) && (raw.uid || raw.nickname)) return deepClone(raw);
      if (raw.playerInfo || raw.avatarInfoList) {
        throw new Error('当前为内置演示引擎，无法解析真实 Enka 响应；真实引擎就绪后会自动切换。');
      }
      throw new Error('无法识别的快照格式：缺少 avatars 数组或 Enka 响应字段');
    },
    mockSnapshot,
    listPresetProfiles,
    inferProfile,
    normalizeProfile,
    createContext,
    evaluatePiece,
    analyzeDustPiece,
    analyzeDustSlot,
    listSynthCombos,
    analyzeSynthCombo,
    analyzeSynthSlot,
    crossCharacterReport,
    makeResinCurve,
    histogram,
    describeSetBonus,
  };
}
