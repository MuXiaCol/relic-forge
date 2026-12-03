// 独立蒙特卡洛参考实现（只用于校验引擎，不在产品里运行）
// 目的：完全按 v2 规范自己再实现一遍「重塑/祝圣之霜的随机过程 + 面板估值」，
// 用固定种子大量采样，与引擎的精确 PMF 指标对拍。两边实现互相独立，能抓出公式理解偏差。
//
// 用法（由 tests/verify 里的测试调用）：
//   const ref = createReference({ staticData });
//   const mc = ref.resetMetrics({ avatar, piece, profile, rules, targets, samples: 300000 });
//   compare with engine.analyzeDustPiece(...).combos[i]

export const TIERS = [0.7, 0.8, 0.9, 1.0];

const SUB_PROPS = {
  hpFlat: 2, atkFlat: 5, defFlat: 8, hpPct: 3, atkPct: 6, defPct: 9, em: 28, er: 23, cr: 20, cd: 22,
};
const SUB_MAX = {
  hpFlat: 298.75, atkFlat: 19.45, defFlat: 23.15, hpPct: 5.83, atkPct: 5.83,
  defPct: 7.29, em: 23.31, er: 6.48, cr: 3.89, cd: 7.77,
};
const FLAT_OF_PCT = { hpFlat: 'hpPct', atkFlat: 'atkPct', defFlat: 'defPct' };
const PCT_OF_FLAT = { hpPct: 'hpFlat', atkPct: 'atkFlat', defPct: 'defFlat' };

const MAIN_PROPS = {
  hpFlat: 2, hpPct: 3, atkFlat: 5, atkPct: 6, defFlat: 8, defPct: 9, em: 28, er: 23, cr: 20, cd: 22,
  heal: 26, physicalDmg: 30, pyroDmg: 40, electroDmg: 41, hydroDmg: 42, dendroDmg: 43,
  anemoDmg: 44, geoDmg: 45, cryoDmg: 46,
};
const DMG_KEYS = ['physicalDmg', 'pyroDmg', 'electroDmg', 'hydroDmg', 'dendroDmg', 'anemoDmg', 'geoDmg', 'cryoDmg'];
const ELEMENT_PROP = { Ice: 46, Wind: 44, Fire: 40, Water: 42, Electric: 41, Rock: 45, Grass: 43 };

// ------------------------------------------------------------------ RNG

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickTier(rng) {
  return TIERS[Math.min(3, Math.floor(rng() * 4))];
}

// ------------------------------------------------------------------ 随机过程

/** 锻造一条候选圣遗物（重塑）：保留初始值，只重排 N 次强化。返回 {key: finalValue} */
export function sampleReset({ piece, targets, k, rng, tierValue }) {
  const N = piece.upgradeCount;
  const keys = piece.substats.map((s) => s.key);
  const nonTargets = keys.filter((x) => !targets.includes(x));
  const counts = Object.fromEntries(keys.map((x) => [x, 0]));
  let hits = 0;
  for (let i = 0; i < N; i += 1) {
    const remaining = N - i;
    const need = k - hits;
    if (remaining <= need) {
      counts[targets[rng() < 0.5 ? 0 : 1]] += 1;
      hits += 1;
    } else if (rng() < 0.5) {
      counts[targets[rng() < 0.5 ? 0 : 1]] += 1;
      hits += 1;
    } else {
      counts[nonTargets[rng() < 0.5 ? 0 : 1]] += 1;
    }
  }
  const subs = {};
  for (const s of piece.substats) {
    let v = s.initial;
    for (let j = 0; j < counts[s.key]; j += 1) v += pickTier(rng) * tierValue(s.key);
    subs[s.key] = v;
  }
  return subs;
}

/** 按权重无放回抽样 n 个不同类型 */
function sampleTypes(pool, weights, n, rng) {
  const idx = pool.map((_, i) => i);
  const out = [];
  const w = [...weights];
  for (let j = 0; j < n; j += 1) {
    let total = 0;
    for (let i = 0; i < idx.length; i += 1) total += w[i];
    let r = rng() * total;
    let chosen = 0;
    for (let i = 0; i < idx.length; i += 1) {
      r -= w[i];
      if (r <= 0) { chosen = i; break; }
      chosen = i;
    }
    out.push(pool[chosen]);
    idx.splice(chosen, 1);
    w.splice(chosen, 1);
  }
  return out;
}

/** 祝圣之霜：锁定 targets，其余 2 条无放回加权抽样；返回 {mainKey, subs:{key:value}} */
export function sampleSynth({ mainKey, targets, initial4Prob, weightsByKey, tierValue, rng }) {
  const allowed = Object.keys(weightsByKey).filter((k) => k !== mainKey && !targets.includes(k));
  const extra = sampleTypes(allowed, allowed.map((k) => weightsByKey[k]), 2, rng);
  const keys = [...targets, ...extra];
  const initial4 = rng() < initial4Prob;
  const N = initial4 ? 5 : 4;
  const counts = Object.fromEntries(keys.map((x) => [x, 0]));
  let hits = 0;
  for (let i = 0; i < N; i += 1) {
    const remaining = N - i;
    const need = 2 - hits;
    if (remaining <= need) {
      counts[targets[rng() < 0.5 ? 0 : 1]] += 1;
      hits += 1;
    } else if (rng() < 0.5) {
      counts[targets[rng() < 0.5 ? 0 : 1]] += 1;
      hits += 1;
    } else {
      counts[extra[rng() < 0.5 ? 0 : 1]] += 1;
    }
  }
  const subs = {};
  for (const key of keys) {
    let v = pickTier(rng) * tierValue(key);
    for (let j = 0; j < counts[key]; j += 1) v += pickTier(rng) * tierValue(key);
    subs[key] = v;
  }
  return { mainKey, subs };
}

// ------------------------------------------------------------------ 面板估值（独立实现）

function investTierValues(staticData) {
  // 由 affixes 数据反推每种词条 4 个档位的绝对数值
  const out = {};
  for (const [id, arr] of Object.entries(staticData.affixes || {})) {
    if (String(id)[0] !== '5') continue;
    const [prop, value] = arr;
    const key = Object.keys(SUB_PROPS).find((x) => SUB_PROPS[x] === prop);
    if (!key) continue;
    (out[key] ||= []).push(value);
  }
  for (const key of Object.keys(out)) out[key] = out[key].sort((a, b) => a - b);
  return out;
}

function mainStatValue(staticData, key) {
  const prop = MAIN_PROPS[key];
  if (prop == null) return 0;
  const table = staticData.mainstats?.['5:20'] || {};
  for (const [p, v] of Object.entries(table)) if (Number(p) === prop) return v;
  return 0;
}

function fight(avatar, id) {
  const v = avatar.raw?.fightPropMap?.[String(id)];
  return Number.isFinite(v) ? v : 0;
}

function panelFromAvatar(avatar, profile) {
  const dmgProp = ELEMENT_PROP[profile.element] ?? null;
  return {
    hp: fight(avatar, 2000),
    atk: fight(avatar, 2001),
    def: fight(avatar, 2002),
    cr: fight(avatar, 20),
    cd: fight(avatar, 22),
    er: fight(avatar, 23),
    em: fight(avatar, 28),
    heal: fight(avatar, 26),
    dmg: dmgProp ? fight(avatar, dmgProp) : 0,
    baseHp: fight(avatar, 1),
    baseAtk: fight(avatar, 4),
    baseDef: fight(avatar, 7),
  };
}

function contribOf(key, value, out) {
  const map = { hpFlat: 'hpFlat', hpPct: 'hpPct', atkFlat: 'atkFlat', atkPct: 'atkPct', defFlat: 'defFlat', defPct: 'defPct', em: 'em', er: 'er', cr: 'cr', cd: 'cd', heal: 'heal' };
  if (map[key]) { out[map[key]] += value; return; }
  if (DMG_KEYS.includes(key)) out.dmg += value;
}

function pieceContrib(piece, staticData) {
  const out = { hpFlat: 0, hpPct: 0, atkFlat: 0, atkPct: 0, defFlat: 0, defPct: 0, em: 0, er: 0, cr: 0, cd: 0, dmg: 0, heal: 0 };
  if (!piece) return out;
  contribOf(piece.mainKey, piece.mainValue ?? mainStatValue(staticData, piece.mainKey), out);
  for (const s of piece.substats || []) contribOf(s.key, s.value, out);
  return out;
}

function withBuff(panel, buffs) {
  return {
    ...panel,
    hp: panel.hp + (buffs.hpFlat || 0) + (buffs.hpPct || 0) * panel.baseHp,
    atk: panel.atk + (buffs.atkFlat || 0) + (buffs.atkPct || 0) * panel.baseAtk,
    def: panel.def + (buffs.defFlat || 0) + (buffs.defPct || 0) * panel.baseDef,
    cr: panel.cr + (buffs.cr || 0),
    cd: panel.cd + (buffs.cd || 0),
    er: panel.er + (buffs.er || 0),
    em: panel.em + (buffs.em || 0),
    dmg: panel.dmg + (buffs.dmg || 0),
    heal: panel.heal + (buffs.heal || 0),
  };
}

function swapPanel(base, oldC, newC) {
  return {
    ...base,
    hp: base.hp - oldC.hpFlat - oldC.hpPct * base.baseHp + newC.hpFlat + newC.hpPct * base.baseHp,
    atk: base.atk - oldC.atkFlat - oldC.atkPct * base.baseAtk + newC.atkFlat + newC.atkPct * base.baseAtk,
    def: base.def - oldC.defFlat - oldC.defPct * base.baseDef + newC.defFlat + newC.defPct * base.baseDef,
    cr: base.cr - oldC.cr + newC.cr,
    cd: base.cd - oldC.cd + newC.cd,
    er: base.er - oldC.er + newC.er,
    em: base.em - oldC.em + newC.em,
    dmg: base.dmg - oldC.dmg + newC.dmg,
    heal: base.heal - oldC.heal + newC.heal,
  };
}

function thresholdFactor(value, th) {
  if (!th || value <= 0) return 1;
  const wPre = Number.isFinite(th.wPre) ? th.wPre : 1;
  const wPost = Number.isFinite(th.wPost) ? th.wPost : 1;
  const weighted = wPre * Math.min(value, th.T) + wPost * Math.max(0, value - th.T);
  return weighted / value;
}

/** 独立按契约 5.5 实现 D 指标 */
export function referenceD(panel, profile, rules) {
  const archetype = profile.archetype || 'atkDamage';
  const crEff = rules.crCap === false ? panel.cr : Math.min(1, panel.cr);
  const crit = 1 + crEff * panel.cd;
  let dmgFactor = 1 + panel.dmg;
  let ok = true;
  if ((profile.erMin || 0) > 0 && panel.er < profile.erMin) {
    if ((rules.erMode || 'hard') === 'hard') ok = false;
    else dmgFactor *= Number.isFinite(rules.erPenalty) ? rules.erPenalty : 0.5;
  }
  const scale = profile.scalingStat || 'atk';
  const scaleFace = { atk: panel.atk, hp: panel.hp, def: panel.def, em: 1 }[scale] ?? panel.atk;
  const amp = (coef, base) => 1 + ((coef ?? 2.78) * panel.em) / ((base ?? 1400) + panel.em);
  let D;
  switch (archetype) {
    case 'hpDamage': D = panel.hp * dmgFactor * crit; break;
    case 'defDamage': D = panel.def * dmgFactor * crit; break;
    case 'emHybrid': D = scaleFace * dmgFactor * crit * amp(profile.emCurve?.coef ?? 2.78, profile.emCurve?.base ?? 1400); break;
    case 'emTransform': D = dmgFactor * amp(profile.emCurve?.coef ?? 16, profile.emCurve?.base ?? 2000); break;
    case 'support': {
      const w = profile.supportWeights || {};
      const norm = { hp: panel.hp / 10000, atk: panel.atk / 1000, def: panel.def / 1000, em: panel.em / 100, er: panel.er, cr: crEff, cd: panel.cd, heal: panel.heal, dmg: panel.dmg };
      D = 0;
      for (const [k, weight] of Object.entries(w)) {
        if (!weight) continue;
        const raw = { hp: panel.hp, atk: panel.atk, def: panel.def, em: panel.em, er: panel.er, cr: crEff, cd: panel.cd, heal: panel.heal, dmg: panel.dmg }[k];
        const th = (profile.thresholds || []).find((t) => t.stat === k);
        D += weight * (norm[k] ?? 0) * thresholdFactor(raw, th);
      }
      break;
    }
    case 'atkDamage':
    default: D = panel.atk * dmgFactor * crit; break;
  }
  // 攻击/生命/防御/精通的面板阈值（直伤类模板）
  if (archetype !== 'support') {
    for (const th of profile.thresholds || []) {
      const raw = { hp: panel.hp, atk: panel.atk, def: panel.def, em: panel.em }[th.stat];
      if (raw == null) continue;
      D *= thresholdFactor(raw, th);
    }
  }
  return { D, ok };
}

export function createReference({ staticData }) {
  const tierValues = investTierValues(staticData);
  const tierValue = (key) => (tierValues[key] || [])[3] || SUB_MAX[key] || 0;

  function valueFor(avatar, profile, rules) {
    const panel = panelFromAvatar(avatar, profile);
    const oldPiece = avatar.artifacts?.['__slot__'] || null; // 由调用方传入时覆盖
    void oldPiece;
    const withBuffs = withBuff(panel, profile.buffs || {});
    const current = referenceD(withBuffs, profile, rules);
    return {
      tierValue,
      panel,
      currentD: current.D,
      ok: current.ok,
      /** 计算某候选（可带主词条变化）的 V */
      evaluateCandidate(slot, candidate) {
        const old = pieceContrib(avatar.artifacts?.[slot], staticData);
        const baseNoOld = swapPanel(panel, old, { hpFlat: 0, hpPct: 0, atkFlat: 0, atkPct: 0, defFlat: 0, defPct: 0, em: 0, er: 0, cr: 0, cd: 0, dmg: 0, heal: 0 });
        const newC = candidate.__contrib || pieceContribFromValues(candidate, staticData);
        const newPanel = swapPanel(baseNoOld, { hpFlat: 0, hpPct: 0, atkFlat: 0, atkPct: 0, defFlat: 0, defPct: 0, em: 0, er: 0, cr: 0, cd: 0, dmg: 0, heal: 0 }, newC);
        const buffed = withBuff(newPanel, profile.buffs || {});
        const { D, ok } = referenceD(buffed, profile, rules);
        return { V: current.D > 0 ? D / current.D : 0, D, ok };
      },
    };
  }

  function pieceContribFromValues(candidate, sd) {
    const out = { hpFlat: 0, hpPct: 0, atkFlat: 0, atkPct: 0, defFlat: 0, defPct: 0, em: 0, er: 0, cr: 0, cd: 0, dmg: 0, heal: 0 };
    contribOf(candidate.mainKey, candidate.mainValue ?? mainStatValue(sd, candidate.mainKey), out);
    for (const [key, value] of Object.entries(candidate.subs || {})) contribOf(key, value, out);
    return out;
  }

  /** 重塑采样校验：返回 {mean, pWin, ePositive, p50, p90, validRate} */
  function resetMetrics({ avatar, piece, profile, rules, targets, k, samples = 200000, seed = 12345 }) {
    const rng = mulberry32(seed);
    const ctxv = valueFor(avatar, profile, rules);
    const oldPiece = avatar.artifacts?.[piece.slot] || piece;
    const oldV = rules && rules.__modeA ? 0 : 1; // B 模式旧件 = 1
    const oldAnalysis = ctxv.evaluateCandidate(piece.slot, { ...piece, __contrib: pieceContrib(oldPiece, staticData) });
    const baseV = oldAnalysis.V; // 旧件相对自身的 V 应为 1（B 模式）
    void baseV;
    const values = [];
    let valid = 0;
    for (let i = 0; i < samples; i += 1) {
      const subs = sampleReset({ piece, targets, k, rng, tierValue });
      const cand = { mainKey: piece.mainKey, mainValue: piece.mainValue, subs };
      const r = ctxv.evaluateCandidate(piece.slot, cand);
      if (!r.ok) continue;
      valid += 1;
      values.push(r.V);
    }
    const mean = values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);
    let pWin = 0;
    let ePositive = 0;
    for (const v of values) if (v > oldV + 1e-9) { pWin += 1; ePositive += v - oldV; }
    pWin /= Math.max(1, values.length);
    ePositive /= Math.max(1, values.length);
    values.sort((a, b) => a - b);
    const q = (p) => values[Math.min(values.length - 1, Math.floor(p * values.length))] || 0;
    return { mean, pWin, ePositive, p50: q(0.5), p90: q(0.9), validRate: valid / samples, samples: values.length, oldV };
  }

  /** 祝圣之霜采样校验 */
  function synthMetrics({ avatar, slot, profile, rules, mainKey, targets, samples = 120000, seed = 777, initial4Prob = 0.2 }) {
    const rng = mulberry32(seed);
    const ctxv = valueFor(avatar, profile, rules);
    const weightsByKey = Object.fromEntries(Object.keys(SUB_PROPS).map((k) => [k, SUB_PROPS[k] ? undefined : undefined]));
    // 从规范表取权重
    const W = { hpFlat: 6, atkFlat: 6, defFlat: 6, hpPct: 4, atkPct: 4, defPct: 4, em: 4, er: 4, cr: 3, cd: 3 };
    Object.assign(weightsByKey, W);
    const oldV = rules && rules.__modeA ? 0 : 1;
    const values = [];
    for (let i = 0; i < samples; i += 1) {
      const cand = sampleSynth({ mainKey, targets, initial4Prob, weightsByKey, tierValue, rng });
      cand.mainValue = mainStatValue(staticData, mainKey);
      const r = ctxv.evaluateCandidate(slot, cand);
      if (!r.ok) continue;
      values.push(r.V);
    }
    const mean = values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);
    let pWin = 0;
    let ePositive = 0;
    for (const v of values) if (v > oldV + 1e-9) { pWin += 1; ePositive += v - oldV; }
    values.sort((a, b) => a - b);
    const q = (p) => values[Math.min(values.length - 1, Math.floor(p * values.length))] || 0;
    return { mean, pWin, ePositive: ePositive / Math.max(1, values.length), p50: q(0.5), p90: q(0.9), samples: values.length, oldV, initial4Prob };
  }

  return { tierValues, tierValue, resetMetrics, synthMetrics, referenceD, panelFromAvatar, pieceContrib, mainStatValue };
}
