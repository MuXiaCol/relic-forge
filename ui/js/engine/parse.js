// relic-forge 计算引擎 · Enka v1 响应解析（严格按 contracts §5.2）
// 关键点：
//  - 副词条必须用 reliquary.appendPropIdList + affixes.json 还原，展示值只做交叉校验；
//  - 长度 8 → 初始 3 条 / N=4，长度 9 → 初始 4 条 / N=5（+20 五星）；
//  - 主词条用 flat.reliquaryMainstat.mainPropId（FIGHT_PROP_* 字符串）+ mainstats["5:20"]；
//  - 失败不 throw：返回 { ok:false, warnings:[...] }。

import {
  SUBSTATS, SUBSTAT_BY_KEY, SUBSTAT_BY_PROP_ID, MAIN_DEFS, MAIN_KEY_BY_PROP_ID,
  FIGHT_PROP_TO_KEY, SLOT_BY_EQUIP_TYPE, SLOT_DEFS, SLOTS, TIERS,
  normalizeElement, DMG_KEYS,
} from './constants.js';

const PCT_PROP_IDS = new Set(
  Object.values(MAIN_DEFS).filter((d) => d.pct).map((d) => d.propId)
);

/** 构建静态数据索引（createEngine 时一次）。兼容契约形状 [propId, value] 与 Enka 原始对象。 */
export function buildStaticStore(staticData = {}) {
  const affix = new Map();
  const affixMax = new Map(); // rarity -> Map(propId -> maxValue)
  const tierGroups = new Map(); // rarity -> Map(propId -> [values])
  const rawAffixes = staticData.affixes || {};
  for (const [idStr, def] of Object.entries(rawAffixes)) {
    const id = Number(idStr);
    let propId;
    let value;
    if (Array.isArray(def)) {
      propId = Number(def[0]);
      value = Number(def[1]);
    } else if (def && typeof def === 'object') {
      propId = Number(def.PropType ?? def.propId ?? def.propType);
      value = Number(def.Value ?? def.value);
    } else {
      continue;
    }
    if (!Number.isFinite(id) || !Number.isFinite(propId) || !Number.isFinite(value)) continue;
    const rarity = Number(String(id)[0]) || 5;
    affix.set(id, { id, propId, value, rarity });
    if (!SUBSTAT_BY_PROP_ID[propId]) continue;
    let perRarity = affixMax.get(rarity);
    if (!perRarity) {
      perRarity = new Map();
      affixMax.set(rarity, perRarity);
    }
    if (!(perRarity.get(propId) >= value)) perRarity.set(propId, value);
    let tierMap = tierGroups.get(rarity);
    if (!tierMap) {
      tierMap = new Map();
      tierGroups.set(rarity, tierMap);
    }
    let arr = tierMap.get(propId);
    if (!arr) {
      arr = [];
      tierMap.set(propId, arr);
    }
    arr.push(value);
  }
  // 真实档位表：每 (rarity, propId) 4 个档位值（升序 = 0.7/0.8/0.9/1.0），用于精确强化分布
  const tierValues = new Map();
  for (const [rarity, tierMap] of tierGroups) {
    for (const [propId, arr] of tierMap) {
      const uniq = Array.from(new Set(arr)).sort((a, b) => a - b);
      tierValues.set(`${rarity}:${propId}`, uniq);
    }
  }
  return {
    affix,
    affixMax,
    tierValues,
    mainstats: staticData.mainstats || {},
    sets: staticData.sets || {},
    chars: staticData.chars || {},
    locZh: staticData.locZh || staticData.loc_zh || {},
    presets: staticData.presets || null,
    meta: staticData.meta || null,
  };
}

/**
 * 某副词条的真实四档值（绝对数值，升序）。缺数据时回退 0.7/0.8/0.9/1.0 × max（契约 §5.6）。
 * @param {object} store buildStaticStore 产物
 * @param {string|number} keyOrPropId 副词条 key 或 propId
 * @param {number} rarity 稀有度，默认 5
 */
export function statTierValues(store, keyOrPropId, rarity = 5) {
  const propId = typeof keyOrPropId === 'number'
    ? keyOrPropId
    : (SUBSTAT_BY_KEY[keyOrPropId]?.propId ?? MAIN_DEFS[keyOrPropId]?.propId);
  if (propId != null) {
    const hit = store.tierValues && store.tierValues.get(`${rarity}:${propId}`);
    if (hit && hit.length === 4) return hit;
    const stat = SUBSTAT_BY_PROP_ID[propId];
    if (stat) return TIERS.map((t) => t * stat.max);
  }
  return null;
}

/** 读主词条数值：优先 mainstats["rarity:level"]，兼容 Enka 原始 relic_levels（内层 21 = +20）。 */
export function mainstatValue(store, rarity, level, propId) {
  const table = store.mainstats || {};
  const candidates = [`${rarity}:${level}`];
  if (Number(level) === 20) candidates.push(`${rarity}:21`);
  else candidates.push(`${rarity}:${Number(level) + 1}`);
  for (const key of candidates) {
    const row = table[key];
    if (row && Number.isFinite(Number(row[propId]))) return Number(row[propId]);
  }
  return null;
}

/** 某稀有度某副词条的满档值（用于由 value 反查档位）。 */
export function affixMaxValue(store, rarity, propId) {
  const perRarity = store.affixMax.get(rarity);
  if (perRarity && perRarity.has(propId)) return perRarity.get(propId);
  const fallback = SUBSTAT_BY_PROP_ID[propId];
  if (fallback && rarity === 5) return fallback.max;
  return null;
}

/** value → 档位（0.7/0.8/0.9/1.0，取最近档）。 */
export function tierFromValue(store, value, propId, rarity = 5) {
  const max = affixMaxValue(store, rarity, propId);
  if (!max) return { tier: null, efficiency: null };
  const efficiency = value / max;
  let best = TIERS[0];
  let bestDiff = Infinity;
  for (const t of TIERS) {
    const diff = Math.abs(efficiency - t);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = t;
    }
  }
  return { tier: best, efficiency };
}

function decodeAffix(store, id) {
  const rec = store.affix.get(Number(id));
  if (rec) return rec;
  // 兜底：未知 affix id（数据版本落后）时，尝试从 id 数字段猜 propId 不靠谱，直接返回 null
  return null;
}

function locText(store, hash) {
  if (hash == null) return null;
  const text = store.locZh[String(hash)];
  return text != null ? String(text) : null;
}

function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * 解析单件圣遗物。
 * @param {object} reliquary raw.reliquary
 * @param {object} flat raw.flat
 * @param {object} opts { itemId, store }
 */
export function parsePiece(reliquary, flat, opts = {}) {
  const store = opts.store;
  const warnings = [];
  const rel = reliquary && typeof reliquary === 'object' ? reliquary : {};
  const fl = flat && typeof flat === 'object' ? flat : {};

  const slot = SLOT_BY_EQUIP_TYPE[fl.equipType] || null;
  if (!slot) warnings.push(`未知部位 equipType=${fl.equipType ?? 'null'}`);

  const rarity = num(fl.rankLevel, num(rel.rankLevel, 5));
  const rawLevel = num(rel.level, 1);
  const level = Math.max(0, Math.min(20, rawLevel - 1)); // Enka 1..21 → 0..20
  const setId = fl.setId != null ? Number(fl.setId) : null;
  const setName = setId != null ? store.sets[String(setId)] || locText(store, fl.setNameTextMapHash) || null : null;
  const itemId = opts.itemId != null ? Number(opts.itemId) : null;
  const icon = fl.icon || null;

  // ---- 主词条 ----
  const mainFlat = fl.reliquaryMainstat || {};
  const mainPropStr = mainFlat.mainPropId || null;
  const mainKey = mainPropStr ? FIGHT_PROP_TO_KEY[mainPropStr] || null : null;
  const mainDef = mainKey ? MAIN_DEFS[mainKey] : null;
  let mainValue = null;
  if (mainKey) {
    const fromTable = mainstatValue(store, rarity, level, mainDef.propId);
    if (fromTable != null) {
      mainValue = fromTable;
    } else {
      const display = mainFlat.statValue != null ? Number(mainFlat.statValue) : null;
      if (display != null) {
        mainValue = mainDef.pct ? display / 100 : display;
        warnings.push(`主词条数值回退到展示值（缺少 ${rarity}:${level} 主词条表）`);
      } else {
        warnings.push('主词条数值缺失');
      }
    }
  } else {
    warnings.push('主词条 mainPropId 缺失或无法识别');
  }
  // 展示值交叉校验
  if (mainKey && mainFlat.statValue != null && mainValue != null) {
    const shown = mainDef.pct ? Number(mainFlat.statValue) / 100 : Number(mainFlat.statValue);
    // 展示精度：百分比主词条 1 位小数（0.1%），固定值/精通类主词条按整数展示（±0.5）
    const tol = mainDef.pct ? 0.00051 : 0.51;
    if (Number.isFinite(shown) && Math.abs(shown - mainValue) > tol) {
      warnings.push(`主词条展示值与表值不一致（展示 ${mainFlat.statValue}，表值 ${mainValue}）`);
    }
  }

  // ---- 副词条：appendPropIdList 无损还原 ----
  const list = Array.isArray(rel.appendPropIdList) ? rel.appendPropIdList.map(Number) : [];
  const substats = [];
  const substatIndex = new Map(); // key -> substat 对象
  let initialEnd = 0;
  let initialCount = null;
  let upgradeCount = null;
  let upgradeRolls = 0;

  if (list.length === 0) {
    warnings.push('appendPropIdList 缺失，无法还原副词条');
  } else {
    const events = Math.floor(level / 4) + (level > 0 ? 0 : 0); // 每 4 级一次强化/解锁事件
    const eventsCount = Math.floor(rawLevel >= 1 ? level / 4 : 0);
    // initialCount = list.length - 事件数；+20 五星时事件数 = 5，故 8→3 / 9→4
    let guess = list.length - eventsCount;
    if (guess !== 3 && guess !== 4) {
      // 兜底：+20 五星严格按契约长度判定
      if (list.length === 8) guess = 3;
      else if (list.length === 9) guess = 4;
      else guess = list.length >= 9 ? 4 : 3;
    }
    initialCount = guess;
    if (guess === 3) {
      // 初始 3 条时，第 4 项是 +4 解锁的初始值（若已解锁）
      initialEnd = eventsCount >= 1 && list.length >= 4 ? 4 : 3;
      upgradeCount = list.length - initialEnd;
    } else {
      // 初始 4 条时，前 4 项全部是初始值
      initialEnd = 4;
      if (list.length > 4) upgradeCount = list.length - 4;
      else upgradeCount = 0;
    }
    if (initialEnd > list.length) initialEnd = list.length;
    if (upgradeCount == null) upgradeCount = Math.max(0, list.length - initialEnd);
    if (upgradeCount < 0) upgradeCount = 0;

    for (let i = 0; i < list.length; i++) {
      const rec = decodeAffix(store, list[i]);
      if (!rec) {
        warnings.push(`未知副词条 affix id ${list[i]}`);
        continue;
      }
      const stat = SUBSTAT_BY_PROP_ID[rec.propId];
      if (!stat) {
        warnings.push(`副词条 propId ${rec.propId} 不属于 10 种圣遗物副词条`);
        continue;
      }
      const isInitial = i < initialEnd;
      const { tier } = tierFromValue(store, rec.value, rec.propId, rec.rarity ?? rarity);
      let entry = substatIndex.get(stat.key);
      if (isInitial) {
        if (!entry) {
          entry = { key: stat.key, initial: rec.value, value: rec.value, rolls: [] };
          substats.push(entry);
          substatIndex.set(stat.key, entry);
        } else {
          // 初始段出现同类型两次：数据异常，按强化处理
          warnings.push(`初始副词条出现重复类型 ${stat.key}`);
          entry.value += rec.value;
          if (tier != null) entry.rolls.push(tier);
          upgradeRolls += 1;
        }
      } else {
        if (!entry) {
          warnings.push(`强化词条 ${stat.key} 没有对应初始词条`);
          entry = { key: stat.key, initial: 0, value: 0, rolls: [] };
          substats.push(entry);
          substatIndex.set(stat.key, entry);
        }
        entry.value += rec.value;
        if (tier != null) entry.rolls.push(tier);
        upgradeRolls += 1;
      }
    }
  }

  // 展示值交叉校验（仅校验，绝不用于反推次数）
  const displaySubs = Array.isArray(fl.reliquarySubstats) ? fl.reliquarySubstats : [];
  if (displaySubs.length) {
    const byProp = new Map();
    for (const d of displaySubs) {
      const key = FIGHT_PROP_TO_KEY[d.appendPropId];
      const stat = key ? SUBSTAT_BY_KEY[key] : null;
      if (!stat) continue;
      const shown = stat.pct ? Number(d.statValue) / 100 : Number(d.statValue);
      if (Number.isFinite(shown)) byProp.set(stat.propId, shown);
    }
    for (const sub of substats) {
      const stat = SUBSTAT_BY_KEY[sub.key];
      const shown = byProp.get(stat.propId);
      if (shown == null) {
        warnings.push(`展示副词条缺少 ${sub.key}（可能数据不完整）`);
        continue;
      }
      const tol = stat.pct ? 0.00051 : 0.51; // 展示精度：百分比 1 位小数 / 固定值取整
      if (Math.abs(shown - sub.value) > tol) {
        warnings.push(`副词条 ${stat.label} 还原值 ${sub.value} 与展示值 ${shown} 不一致`);
      }
    }
    for (const propId of byProp.keys()) {
      if (!substats.some((s) => SUBSTAT_BY_KEY[s.key].propId === propId)) {
        warnings.push(`展示副词条 propId ${propId} 未在 appendPropIdList 中出现`);
      }
    }
  }

  const usable =
    rarity === 5 &&
    level === 20 &&
    (list.length === 8 || list.length === 9) &&
    substats.length === 4 &&
    !!mainKey;
  if (!usable) {
    if (rarity !== 5) warnings.push('非五星圣遗物，不能用于重塑/霜合成');
    else if (level !== 20) warnings.push('未强化到 +20，不能用于重塑/霜合成');
    else if (list.length !== 8 && list.length !== 9) warnings.push('appendPropIdList 长度异常（应为 8 或 9）');
    else if (substats.length !== 4) warnings.push('副词条不是 4 条');
    else if (!mainKey) warnings.push('主词条无法识别');
  }

  return {
    slot,
    setId,
    setName,
    setNameHash: fl.setNameTextMapHash != null ? String(fl.setNameTextMapHash) : null,
    itemId,
    icon,
    rarity,
    level,
    mainKey,
    mainValue,
    substats,
    initialCount,
    upgradeCount,
    upgradeRolls,
    usable,
    warnings,
    raw: { reliquary: rel, flat: fl },
  };
}

/** 解析武器。 */
function parseWeapon(item, store) {
  if (!item) return null;
  const w = item.weapon || {};
  const flat = item.flat || {};
  const name = locText(store, flat.nameTextMapHash) || (item.itemId != null ? `武器#${item.itemId}` : null);
  let baseAtk = null;
  let subStat = null;
  const stats = Array.isArray(flat.weaponStats) ? flat.weaponStats : [];
  for (const s of stats) {
    const key = FIGHT_PROP_TO_KEY[s.appendPropId];
    const value = Number(s.statValue);
    if (s.appendPropId === 'FIGHT_PROP_BASE_ATTACK') {
      baseAtk = Number.isFinite(value) ? value : null;
      continue;
    }
    if (!key) continue;
    const def = MAIN_DEFS[key];
    if (!def) continue;
    const normalized = def.pct ? value / 100 : value;
    if (Number.isFinite(normalized)) subStat = { key, value: normalized };
  }
  const affix = w.affixMap && typeof w.affixMap === 'object' ? Object.values(w.affixMap) : [];
  const refinement = affix.length ? Math.max(1, Math.min(5, Number(affix[0]) + 1)) : null;
  return {
    name,
    rarity: flat.rankLevel != null ? Number(flat.rankLevel) : null,
    level: w.level != null ? Number(w.level) : null,
    refinement,
    baseAtk,
    subStat,
  };
}

function fightPropsOf(raw) {
  const out = {};
  const src = raw && raw.fightPropMap;
  if (src && typeof src === 'object') {
    for (const [k, v] of Object.entries(src)) {
      const n = Number(v);
      if (Number.isFinite(n)) out[k] = n;
    }
  }
  return out;
}

function parseAvatar(rawAvatar, store) {
  const warnings = [];
  const avatarId = Number(rawAvatar && rawAvatar.avatarId);
  const info = store.chars[String(avatarId)] || {};
  const name = info.name || `角色#${avatarId}`;
  const element = info.element || 'None';
  const weaponType = info.weapon || null;
  const rarity = info.rarity != null ? Number(info.rarity) : null;
  const propMap = rawAvatar && rawAvatar.propMap && typeof rawAvatar.propMap === 'object' ? rawAvatar.propMap : {};
  const levelProp = propMap['4001'];
  const level = Number(levelProp && (levelProp.val != null ? levelProp.val : levelProp.ival)) || null;
  const talentList = Array.isArray(rawAvatar && rawAvatar.talentIdList) ? rawAvatar.talentIdList : [];
  const constellation = Math.max(0, Math.min(6, talentList.length));
  const fetter = rawAvatar && rawAvatar.fetterInfo ? rawAvatar.fetterInfo : {};
  const friendship = Number(fetter.expLevel) || 0;

  const fightProps = fightPropsOf(rawAvatar);
  const fp = (id) => (Number.isFinite(fightProps[String(id)]) ? fightProps[String(id)] : null);
  const base = {
    hp: fp(1) ?? 0,
    atk: fp(4) ?? 0,
    def: fp(7) ?? 0,
  };
  if (!(base.hp > 0) || !(base.atk > 0) || !(base.def > 0)) {
    warnings.push('fightPropMap 缺少基础白值（1/4/7）');
  }
  const whiteHp = base.hp;
  const whiteAtk = base.atk;
  const whiteDef = base.def;
  const totalHp = fp(2000);
  const totalAtk = fp(2001);
  const totalDef = fp(2002);
  const dmg = {};
  for (const key of DMG_KEYS) dmg[key] = 0;
  const dmgPropIds = { pyro: 40, electro: 41, hydro: 42, dendro: 43, anemo: 44, geo: 45, cryo: 46 };
  for (const [key, id] of Object.entries(dmgPropIds)) dmg[key] = fp(id) ?? 0;
  const panel = {
    hp: totalHp != null ? totalHp : whiteHp + (fp(2) ?? 0) + (fp(3) ?? 0) * whiteHp,
    atk: totalAtk != null ? totalAtk : whiteAtk + (fp(5) ?? 0) + (fp(6) ?? 0) * whiteAtk,
    def: totalDef != null ? totalDef : whiteDef + (fp(8) ?? 0) + (fp(9) ?? 0) * whiteDef,
    cr: fp(20) ?? 0,
    cd: fp(22) ?? 0,
    er: fp(23) ?? 1,
    em: fp(28) ?? 0,
    heal: fp(26) ?? 0,
    physicalDmg: fp(30) ?? 0,
    dmg,
  };

  // 武器 / 圣遗物
  const equipList = Array.isArray(rawAvatar && rawAvatar.equipList) ? rawAvatar.equipList : [];
  let weapon = null;
  const artifacts = Object.fromEntries(SLOTS.map((s) => [s, null]));
  for (const item of equipList) {
    if (!item || typeof item !== 'object') continue;
    const itemType = item.flat && item.flat.itemType;
    if (itemType === 'ITEM_WEAPON') {
      weapon = parseWeapon(item, store);
      continue;
    }
    if (item.reliquary || itemType === 'ITEM_RELIQUARY') {
      const piece = parsePiece(item.reliquary, item.flat, { store, itemId: item.itemId });
      if (piece.slot) {
        if (artifacts[piece.slot]) warnings.push(`部位 ${piece.slot} 出现多件圣遗物，取后者`);
        artifacts[piece.slot] = piece;
        for (const w of piece.warnings) warnings.push(`${SLOT_DEFS[piece.slot].label}：${w}`);
      }
    }
  }

  return {
    avatarId,
    name,
    element,
    weaponType,
    rarity,
    level,
    constellation,
    friendship,
    icon: info.icon != null ? String(info.icon) : null,
    fightProps,
    base,
    panel,
    weapon,
    artifacts,
    warnings,
    raw: rawAvatar,
  };
}

/**
 * 解析 Enka v1 响应。
 * @param {object|string} rawEnkaJson Enka 原始 JSON（或 JSON 文本）
 * @param {object} store buildStaticStore 产物
 * @returns snapshot（失败时 ok:false + 中文 warnings，不 throw）
 */
export function parseSnapshot(rawEnkaJson, store) {
  const warnings = [];
  let raw = rawEnkaJson;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch (e) {
      return { ok: false, warnings: ['Enka 响应不是合法 JSON'], avatars: [], uid: null };
    }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, warnings: ['Enka 响应不是对象'], avatars: [], uid: null };
  }
  const info = raw.playerInfo && typeof raw.playerInfo === 'object' ? raw.playerInfo : {};
  const uid = raw.uid != null ? String(raw.uid) : null;
  const avatarList = Array.isArray(raw.avatarInfoList) ? raw.avatarInfoList : [];
  if (!avatarList.length) {
    warnings.push('响应中没有角色详情（展柜为空、未公开或接口只返回了摘要）');
  }
  const avatars = [];
  for (const rawAvatar of avatarList) {
    try {
      const av = parseAvatar(rawAvatar, store);
      for (const w of av.warnings) warnings.push(`${av.name}：${w}`);
      avatars.push(av);
    } catch (e) {
      warnings.push(`解析角色 ${rawAvatar && rawAvatar.avatarId} 失败：${e && e.message ? e.message : e}`);
    }
  }
  return {
    ok: warnings.length === 0 || avatars.length > 0,
    warnings,
    uid,
    nickname: info.nickname != null ? String(info.nickname) : null,
    level: info.level != null ? Number(info.level) : null,
    worldLevel: info.worldLevel != null ? Number(info.worldLevel) : null,
    region: raw.region != null ? String(raw.region) : null,
    ttl: raw.ttl != null ? Number(raw.ttl) : null,
    fetchedAt: raw.fetchedAt != null ? Number(raw.fetchedAt) : Date.now(),
    avatars,
  };
}
