// tests/engine 公共工具：静态数据加载（优先 ui/data，回退 tests/fixtures）、demo 快照、
// 引擎实例、上下文构造、固定种子 RNG 与蒙特卡洛采样器。
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { createEngine } from '../../ui/js/engine/index.js';

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(here, '..', '..');
export const DATA_DIR = join(ROOT, 'ui', 'data');
export const FIXTURE_DIR = join(ROOT, 'tests', 'fixtures');

export function tryReadJson(path) {
  if (!existsSync(path)) return null;
  try {
    const text = readFileSync(path, 'utf8').replace(/^\uFEFF/, '');
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function validAffixes(a) {
  return a && typeof a === 'object' && Object.keys(a).length >= 170;
}
function validMainstats(m) {
  return m && typeof m === 'object' && m['5:20'] && Number.isFinite(Number(m['5:20']['20']));
}

let cached = null;

/**
 * 加载静态数据：优先 ui/data（data-dev 产物），缺失/不合法时回退 tests/fixtures/static-mini.json。
 * @returns {{ staticData: object, source: 'ui/data'|'fixture', engine: object }}
 */
export function loadStatic() {
  if (cached) return cached;
  const affixes = tryReadJson(join(DATA_DIR, 'affixes.json'));
  const mainstats = tryReadJson(join(DATA_DIR, 'mainstats.json'));
  if (validAffixes(affixes) && validMainstats(mainstats)) {
    const staticData = {
      affixes,
      mainstats,
      sets: tryReadJson(join(DATA_DIR, 'sets.json')) || {},
      chars: tryReadJson(join(DATA_DIR, 'chars.json')) || {},
      locZh: tryReadJson(join(DATA_DIR, 'loc-zh.json')) || {},
      presets: tryReadJson(join(DATA_DIR, 'presets.json')),
      meta: tryReadJson(join(DATA_DIR, 'meta.json')) || null,
    };
    cached = { staticData, source: 'ui/data', engine: createEngine(staticData) };
    return cached;
  }
  const mini = tryReadJson(join(FIXTURE_DIR, 'static-mini.json'));
  if (!mini) throw new Error('静态数据缺失：既没有可用的 ui/data，也没有 tests/fixtures/static-mini.json');
  cached = { staticData: mini, source: 'fixture', engine: createEngine(mini) };
  return cached;
}

/** 真实 Enka v1 响应（优先 ui/data/demo.json，回退 tests/fixtures/demo-snapshot.json）。 */
export function loadDemoRaw() {
  const uiDemo = tryReadJson(join(DATA_DIR, 'demo.json'));
  if (uiDemo && Array.isArray(uiDemo.avatarInfoList)) {
    return uiDemo.raw && uiDemo.avatarInfoList === undefined ? uiDemo.raw : uiDemo;
  }
  const fx = tryReadJson(join(FIXTURE_DIR, 'demo-snapshot.json'));
  if (!fx) throw new Error('缺少 demo 快照（ui/data/demo.json 或 tests/fixtures/demo-snapshot.json）');
  return fx;
}

/** 解析 demo 快照（缓存）。 */
let snapshotCache = null;
export function loadDemoSnapshot() {
  if (snapshotCache) return snapshotCache;
  const { engine } = loadStatic();
  const snapshot = engine.parseSnapshot(loadDemoRaw());
  if (!snapshot.ok) throw new Error(`demo 快照解析失败：${snapshot.warnings.join('；')}`);
  snapshotCache = snapshot;
  return snapshot;
}

/** 取 demo 中的角色（按名字或 avatarId）。 */
export function findAvatar(snapshot, nameOrId) {
  return snapshot.avatars.find((a) => a.name === nameOrId || String(a.avatarId) === String(nameOrId)) || null;
}

function deepMerge(base, patch) {
  if (!patch || typeof patch !== 'object') return base;
  const out = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && base && typeof base[k] === 'object' && !Array.isArray(base[k])) {
      out[k] = deepMerge(base[k], v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

/**
 * 为 demo 角色建 ctx。默认用第一个预设 profile，可覆盖 profile / rules。
 * @returns {{ ctx, avatar, profile }}
 */
export function makeContext(avatarName, { profile: profilePatch = null, rules = null, presetIndex = 0 } = {}) {
  const { engine } = loadStatic();
  const snapshot = loadDemoSnapshot();
  const avatar = findAvatar(snapshot, avatarName);
  if (!avatar) throw new Error(`demo 里没有角色：${avatarName}`);
  const presets = engine.listPresetProfiles(avatar);
  const baseProfile = presets[Math.min(presetIndex, presets.length - 1)].profile;
  const profile = engine.normalizeProfile(avatar, deepMerge(baseProfile, profilePatch));
  const ctx = engine.createContext({ snapshot, avatar, profile, rules });
  return { ctx, avatar, profile, snapshot, engine };
}

/** 构造合成圣遗物（测试用）。 */
export function makePiece({ slot = 'flower', mainKey = 'hpFlat', mainValue = 4780, subs = [], rarity = 5, level = 20, usable = true } = {}) {
  const { engine } = loadStatic();
  const SUB = engine.constants.SUBSTAT_BY_KEY;
  const substats = subs.map((s) => {
    if (typeof s === 'string') {
      return { key: s, initial: SUB[s].max, value: SUB[s].max, rolls: [1] };
    }
    const def = SUB[s.key];
    const value = s.value != null ? s.value : def.max * (s.tier != null ? s.tier : 1) * (s.rolls ? s.rolls.length + 1 : 1);
    return { key: s.key, initial: s.initial != null ? s.initial : value, value, rolls: s.rolls || [] };
  });
  return { slot, setId: 15008, setName: '测试套装', itemId: 0, icon: null, rarity, level, mainKey, mainValue, substats, initialCount: 4, upgradeCount: 5, upgradeRolls: 5, usable, warnings: [], raw: null };
}

// ---------- 固定种子 RNG / 蒙特卡洛采样器（测试对拍用，引擎运行时禁止 Monte Carlo） ----------

/** mulberry32：确定性 PRNG。 */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function comb(n, k) {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
}

/** 从「下界堆叠二项」分布采样 H（严禁用条件重归一化）。 */
export function sampleClampedH(rand, N, k) {
  const d = Math.pow(2, N);
  const dist = new Array(N + 1).fill(0);
  for (let h = 0; h <= N; h++) {
    if (h === k) {
      let s = 0;
      for (let j = 0; j <= k; j++) s += comb(N, j);
      dist[h] = s / d;
    } else if (h > k) {
      dist[h] = comb(N, h) / d;
    }
  }
  let r = rand();
  for (let h = 0; h <= N; h++) {
    r -= dist[h];
    if (r <= 0) return h;
  }
  return N;
}

export function sampleBinomial(rand, n, p = 0.5) {
  let c = 0;
  for (let i = 0; i < n; i++) if (rand() < p) c++;
  return c;
}

/** 无放回加权抽样（返回抽到的池元素）。 */
export function weightedSample(rand, pool, count) {
  const rest = pool.slice();
  const out = [];
  while (out.length < count && rest.length) {
    const W = rest.reduce((a, b) => a + b.weight, 0);
    let r = rand() * W;
    let idx = rest.length - 1;
    for (let i = 0; i < rest.length; i++) {
      r -= rest[i].weight;
      if (r <= 0) {
        idx = i;
        break;
      }
    }
    out.push(rest[idx]);
    rest.splice(idx, 1);
  }
  return out;
}

export const TIERS = [0.7, 0.8, 0.9, 1.0];
export const sampleTier = (rand) => TIERS[Math.floor(rand() * 4)];
