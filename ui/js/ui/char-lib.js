// ui/js/ui/char-lib.js — Enka 本地增量角色库（迭代 2 §C6）
// localStorage: relic-forge:charLib:v1:<uid>
//   { uid, updatedAt, playerInfo, avatars: { [avatarId]: rawAvatar } }
// 只由「UID 拉取成功」路径写入；示例 / 粘贴 / 导入文件不写库。
// 合并时新数据覆盖同 id，旧的其他角色保留；总量超过约 4MB 时丢弃最旧条目。

const KEY_PREFIX = 'relic-forge:charLib:v1:';
const MAX_BYTES = 4 * 1024 * 1024;

export function charLibKey(uid) {
  return `${KEY_PREFIX}${String(uid || '').trim()}`;
}

function emptyLib(uid) {
  return { uid: String(uid || ''), updatedAt: 0, playerInfo: null, avatars: {} };
}

function readStorage(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    // 容量不足：尽量丢最旧再试一次（保留当前 UID 的库）
    return false;
  }
}

/** 读取本地库（形状不合法时返回空库） */
export function loadCharLib(uid) {
  if (!uid) return emptyLib(uid);
  const raw = readStorage(charLibKey(uid));
  if (!raw) return emptyLib(uid);
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return emptyLib(uid);
    const avatars = parsed.avatars && typeof parsed.avatars === 'object' ? parsed.avatars : {};
    return {
      uid: String(parsed.uid || uid),
      updatedAt: Number(parsed.updatedAt) || 0,
      playerInfo: parsed.playerInfo || null,
      avatars,
    };
  } catch {
    return emptyLib(uid);
  }
}

function byteLength(str) {
  try {
    return new Blob([str]).size;
  } catch {
    return str.length * 2;
  }
}

/** 保存本地库；超过 4MB 时按插入顺序丢最旧的角色（返回实际保存的库） */
export function saveCharLib(uid, lib) {
  if (!uid || !lib) return loadCharLib(uid);
  const copy = {
    uid: String(uid),
    updatedAt: Number(lib.updatedAt) || Date.now(),
    playerInfo: lib.playerInfo || null,
    avatars: { ...(lib.avatars || {}) },
  };
  let serialized = JSON.stringify(copy);
  const keys = Object.keys(copy.avatars);
  while (byteLength(serialized) > MAX_BYTES && keys.length > 1) {
    const oldest = keys.shift();
    delete copy.avatars[oldest];
    serialized = JSON.stringify(copy);
  }
  if (!writeStorage(charLibKey(uid), serialized)) {
    // 写不进去（隐私模式 / 配额耗尽）：静默降级，不阻塞主流程
    return copy;
  }
  return copy;
}

/** 当前 UID 的本地库摘要 */
export function charLibStats(uid) {
  const lib = loadCharLib(uid);
  const count = Object.keys(lib.avatars || {}).length;
  let bytes = 0;
  const raw = readStorage(charLibKey(uid));
  if (raw) bytes = byteLength(raw);
  return { count, bytes, updatedAt: lib.updatedAt, uid: String(uid || '') };
}

/** 清空指定 UID 的本地库，返回是否清掉了内容 */
export function clearCharLib(uid) {
  if (!uid) return false;
  const stats = charLibStats(uid);
  try {
    window.localStorage.removeItem(charLibKey(uid));
  } catch {
    return false;
  }
  return stats.count > 0;
}

function avatarIdOf(rawAvatar) {
  if (!rawAvatar || typeof rawAvatar !== 'object') return null;
  const id = rawAvatar.avatarId ?? rawAvatar.avatar_id;
  if (id == null) return null;
  return String(id);
}

/**
 * 把一次 Enka 响应并入本地库，返回合并后的 raw（直接喂 parseSnapshot）。
 * @param {object} raw Enka v1 原始响应 { playerInfo, avatarInfoList, ... }
 * @param {string} uid
 * @returns {{ raw: object, showcaseCount: number, libCount: number, mergedCount: number, lib: object }}
 */
export function mergeEnkaWithLib(raw, uid) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const showcaseList = Array.isArray(source.avatarInfoList) ? source.avatarInfoList : [];
  const showcaseCount = showcaseList.length;
  const lib = loadCharLib(uid);

  for (const avatar of showcaseList) {
    const id = avatarIdOf(avatar);
    if (id) lib.avatars[id] = avatar;
  }
  lib.playerInfo = source.playerInfo || lib.playerInfo || null;
  lib.updatedAt = Date.now();
  const saved = saveCharLib(uid, lib);
  const mergedList = Object.values(saved.avatars || {});

  const mergedRaw = {
    ...source,
    playerInfo: saved.playerInfo || source.playerInfo || null,
    avatarInfoList: mergedList,
  };
  return {
    raw: mergedRaw,
    showcaseCount,
    libCount: mergedList.length,
    mergedCount: mergedList.length,
    lib: saved,
  };
}
