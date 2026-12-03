// ui/js/ui/engine-adapter.js
// UI 与计算引擎之间唯一的对接层：
//  - 动态 import ui/js/engine/index.js，真引擎就绪就用真引擎；
//  - 静态数据来自 ui/data/*.json；缺失/损坏时整体回退到 ui/js/mock 的内置数据 + 假引擎；
//  - ?mock=1 强制走 mock，不需要 ui/data 与 ui/js/engine 任何文件；
//  - 所有 analyze* 返回形状在这里归一（补 mode/slot/combos），UI 其余代码只依赖本模块。

import { MOCK_CONSTANTS, MOCK_META, mockSnapshot, mockStaticData } from '../mock/mock-data.js';
import { createMockEngine } from '../mock/mock-engine.js';

const DATA_FILES = {
  affixes: 'data/affixes.json',
  mainstats: 'data/mainstats.json',
  sets: 'data/sets.json',
  chars: 'data/chars.json',
  locZh: 'data/loc-zh.json',
  presets: 'data/presets.json',
  meta: 'data/meta.json',
};

async function fetchJson(file) {
  let res;
  try {
    res = await fetch(file, { cache: 'no-store' });
  } catch (err) {
    throw new Error(`${file} 请求失败（${err?.message || err}）`);
  }
  if (!res.ok) throw new Error(`${file} 加载失败（HTTP ${res.status}）`);
  try {
    return await res.json();
  } catch {
    throw new Error(`${file} 不是合法的 JSON`);
  }
}

async function loadStaticData() {
  const entries = Object.entries(DATA_FILES);
  const settled = await Promise.allSettled(entries.map(([, file]) => fetchJson(file)));
  const data = {};
  const missing = [];
  settled.forEach((result, index) => {
    const [key, file] = entries[index];
    if (result.status === 'fulfilled') data[key] = result.value;
    else missing.push(`${file}：${result.reason?.message || result.reason}`);
  });
  if (missing.length) {
    throw new Error(`静态数据不完整：${missing.join('；')}`);
  }
  if (!data.affixes || typeof data.affixes !== 'object') throw new Error('data/affixes.json 形状不正确');
  if (!data.mainstats || typeof data.mainstats !== 'object') throw new Error('data/mainstats.json 形状不正确');
  return data;
}

async function importEngineModule() {
  let mod;
  try {
    mod = await import('../engine/index.js');
  } catch (err) {
    throw new Error(`引擎模块加载失败（${err?.message || err}）`);
  }
  if (!mod || typeof mod.createEngine !== 'function') {
    throw new Error('引擎模块缺少 createEngine 导出');
  }
  return mod;
}

function mergeConstants(realConstants) {
  if (!realConstants || typeof realConstants !== 'object') return { ...MOCK_CONSTANTS };
  return {
    ...MOCK_CONSTANTS,
    ...realConstants,
    // 形状兜底：缺失的嵌套键用 mock 的补上（真引擎会覆盖自己有的）
    SLOT_DEFS: { ...MOCK_CONSTANTS.SLOT_DEFS, ...(realConstants.SLOT_DEFS || {}) },
    MAIN_DEFS: { ...MOCK_CONSTANTS.MAIN_DEFS, ...(realConstants.MAIN_DEFS || {}) },
    ELEMENTS: { ...MOCK_CONSTANTS.ELEMENTS, ...(realConstants.ELEMENTS || {}) },
    DEFAULT_RULES: { ...MOCK_CONSTANTS.DEFAULT_RULES, ...(realConstants.DEFAULT_RULES || {}) },
    ARCHETYPE_DEFAULTS: { ...MOCK_CONSTANTS.ARCHETYPE_DEFAULTS, ...(realConstants.ARCHETYPE_DEFAULTS || {}) },
    ARCHETYPES: Array.isArray(realConstants.ARCHETYPES) && realConstants.ARCHETYPES.length
      ? realConstants.ARCHETYPES
      : MOCK_CONSTANTS.ARCHETYPES,
    SUBSTATS: Array.isArray(realConstants.SUBSTATS) && realConstants.SUBSTATS.length
      ? realConstants.SUBSTATS
      : MOCK_CONSTANTS.SUBSTATS,
    SLOTS: Array.isArray(realConstants.SLOTS) && realConstants.SLOTS.length ? realConstants.SLOTS : MOCK_CONSTANTS.SLOTS,
    SUBSTAT_KEYS: Array.isArray(realConstants.SUBSTAT_KEYS) && realConstants.SUBSTAT_KEYS.length
      ? realConstants.SUBSTAT_KEYS
      : MOCK_CONSTANTS.SUBSTAT_KEYS,
  };
}

function decorateAnalysis(analysis, mode, slot) {
  if (!analysis || typeof analysis !== 'object') return analysis;
  return { ...analysis, mode: analysis.mode || mode, slot: analysis.slot || slot };
}

/**
 * 归一单件分析：优先使用引擎返回的 analysis.combos；
 * 老形态（只有单个 best）时按副词条 6 组合逐组调用 analyzeDustPiece 兜底。
 */
function normalizeDustPieceResult(engineMethod, ctx, piece, raw) {
  const mode = ctx.profile?.mode;
  const slot = piece?.slot || raw?.slot;
  const baseAnalysis = raw?.analysis || raw;
  let analysis = decorateAnalysis(baseAnalysis, mode, slot);
  let combos = Array.isArray(analysis?.combos) ? analysis.combos.map((a) => decorateAnalysis(a, mode, slot)) : null;
  if (!combos || !combos.length) combos = analysis ? [analysis] : [];
  combos = combos.slice().sort((a, b) => (b.scorePerCost || 0) - (a.scorePerCost || 0));
  const best = combos[0] || analysis;
  if (analysis) {
    analysis = {
      ...analysis,
      slot,
      mode: analysis.mode || mode,
      combos,
      bestIndex: Number.isInteger(analysis.bestIndex) ? analysis.bestIndex : 0,
    };
  } else {
    analysis = { ...best, combos, mode, slot };
  }
  return {
    piece,
    view: raw?.view || null,
    analysis,
    warnings: raw?.warnings || [],
    combos,
    best: best,
  };
}

export async function createAdapter({ forceMock = false, onPhase = null } = {}) {
  const notes = [];
  const phase = (name) => {
    if (typeof onPhase === 'function') {
      try { onPhase(name); } catch { /* ignore */ }
    }
  };

  let staticData = null;
  let engine = null;
  let constants = null;
  let mode = 'mock';
  let engineKind = 'mock';
  let demoSource = 'builtin';
  let reason = '';

  if (forceMock) {
    phase('mock');
    staticData = mockStaticData();
    engine = createMockEngine(staticData);
    constants = mergeConstants(null);
    mode = 'mock';
    engineKind = 'mock';
    demoSource = 'builtin';
    reason = '?mock=1：使用内置演示数据与演示引擎';
  } else {
    phase('data');
    const [dataResult, engineResult] = await Promise.allSettled([loadStaticData(), importEngineModule()]);
    const dataError = dataResult.status === 'rejected' ? dataResult.reason : null;
    const engineError = engineResult.status === 'rejected' ? engineResult.reason : null;

    if (dataResult.status === 'fulfilled' && engineResult.status === 'fulfilled') {
      const module = engineResult.value;
      try {
        engine = module.createEngine(dataResult.value);
        staticData = dataResult.value;
        constants = mergeConstants(module.constants);
        mode = 'real';
        engineKind = 'real';
        demoSource = 'data';
      } catch (err) {
        notes.push(`引擎初始化失败：${err?.message || err}`);
      }
    }

    if (!engine) {
      mode = 'mock';
      engineKind = 'mock';
      staticData = mockStaticData();
      engine = createMockEngine(staticData);
      constants = mergeConstants(null);
      demoSource = 'builtin';
      if (dataError) notes.push(`静态数据回退：${dataError.message}`);
      if (engineError) notes.push(`引擎回退：${engineError.message}`);
      reason = notes.join('；') || '引擎或数据未就绪，使用内置演示';
    }
  }

  const meta = staticData?.meta || MOCK_META;

  function ensureEngineMethod(name) {
    if (engine && typeof engine[name] === 'function') return engine[name].bind(engine);
    return null;
  }

  /** 组装与 crossCharacterReport 元素同形的榜单条目（用于 UI 逐槽分片） */
  function entryFor(ctx, source, slot, analysis) {
    const avatar = ctx.avatar || {};
    const piece = ctx.pieces?.[slot] || avatar.artifacts?.[slot];
    const mainDef = source === 'dust' && piece ? constants?.MAIN_DEFS?.[piece.mainKey] : null;
    const mainLabel = source === 'synth' ? (analysis?.mainLabel || '') : (mainDef?.label || '');
    const subtitle = Array.isArray(analysis?.targetLabels) && analysis.targetLabels.length
      ? analysis.targetLabels.join(' + ')
      : (ctx.profile?.name || '');
    return {
      uid: ctx.snapshot?.uid || null,
      avatarId: avatar.avatarId,
      avatarName: avatar.name,
      slot,
      slotLabel: constants?.SLOT_DEFS?.[slot]?.label || slot,
      source,
      mainLabel,
      subtitle,
      analysis: decorateAnalysis(analysis, ctx.profile?.mode, slot),
      mode: analysis?.mode || ctx.profile?.mode,
    };
  }

  const api = {
    mode,
    engineKind,
    isMock: mode === 'mock',
    staticData,
    constants,
    meta,
    notes,
    reason,
    engine,
    demoSource,

    async loadDemoSnapshot() {
      if (mode === 'mock') {
        phase('demo-mock');
        return mockSnapshot();
      }
      phase('demo-fetch');
      let raw;
      try {
        raw = await fetchJson('data/demo.json');
      } catch (err) {
        throw new Error(`内置示例加载失败：${err?.message || err}`);
      }
      return api.parseSnapshot(raw);
    },

    parseSnapshot(raw) {
      const fn = ensureEngineMethod('parseSnapshot');
      if (!fn) throw new Error('引擎不支持 parseSnapshot');
      let snapshot;
      try {
        snapshot = fn(raw);
      } catch (err) {
        throw new Error(err?.message || '解析快照失败');
      }
      if (!snapshot || !Array.isArray(snapshot.avatars) || !snapshot.avatars.length) {
        throw new Error('解析结果里没有角色数据：请确认是 Enka.Network 的展柜响应');
      }
      if (!snapshot.ttl) snapshot.ttl = 300;
      if (!snapshot.fetchedAt) snapshot.fetchedAt = Date.now();
      return snapshot;
    },

    listPresetProfiles(avatar) {
      const fn = ensureEngineMethod('listPresetProfiles');
      if (!fn) return [{ profile: api.normalizeProfile(avatar, null), source: 'inferred', confidence: 0.4 }];
      const list = fn(avatar) || [];
      return list.map((item) => ({
        source: item.source === 'preset' ? 'preset' : 'inferred',
        confidence: Number.isFinite(item.confidence) ? item.confidence : 0.5,
        profile: api.normalizeProfile(avatar, item.profile),
      }));
    },

    inferProfile(avatar) {
      const fn = ensureEngineMethod('inferProfile');
      if (!fn) return api.normalizeProfile(avatar, null);
      return api.normalizeProfile(avatar, fn(avatar));
    },

    normalizeProfile(avatar, raw) {
      const fn = ensureEngineMethod('normalizeProfile');
      if (!fn) return raw || null;
      try {
        return fn(avatar, raw);
      } catch (err) {
        throw new Error(`profile 校验失败：${err?.message || err}`);
      }
    },

    createContext({ snapshot, avatar, profile, rules }) {
      const fn = ensureEngineMethod('createContext');
      if (!fn) throw new Error('引擎不支持 createContext');
      return fn({ snapshot, avatar, profile, rules });
    },

    analyzeDustSlot(ctx, slot) {
      const slotFn = ensureEngineMethod('analyzeDustSlot');
      const pieceFn = ensureEngineMethod('analyzeDustPiece');
      if (slotFn) {
        const res = slotFn(ctx, slot) || { slot, pieces: [] };
        const pieces = (res.pieces || []).map((item) => normalizeDustPieceResult(
          (c, p) => pieceFn(c, p), ctx, item.piece, item
        ));
        return { slot, pieces, best: pieces[0]?.analysis || res.best || null };
      }
      if (pieceFn) {
        const piece = ctx.avatar?.artifacts?.[slot];
        if (!piece) return { slot, pieces: [], best: null };
        const raw = { piece, analysis: pieceFn(ctx, piece) };
        const normalized = normalizeDustPieceResult((c, p) => pieceFn(c, p), ctx, piece, raw);
        return { slot, pieces: [normalized], best: normalized.analysis };
      }
      throw new Error('引擎缺少 analyzeDustSlot / analyzeDustPiece');
    },

    listSynthCombos(ctx, slot) {
      const fn = ensureEngineMethod('listSynthCombos');
      if (!fn) throw new Error('引擎不支持 listSynthCombos');
      return fn(ctx, slot) || [];
    },

    analyzeSynthCombo(ctx, slot, mainKey, targets) {
      const fn = ensureEngineMethod('analyzeSynthCombo');
      if (!fn) throw new Error('引擎不支持 analyzeSynthCombo');
      const analysis = fn(ctx, slot, mainKey, targets);
      return decorateAnalysis(analysis, ctx.profile?.mode, slot);
    },

    analyzeSynthSlot(ctx, slot, options) {
      const fn = ensureEngineMethod('analyzeSynthSlot');
      if (!fn) throw new Error('引擎不支持 analyzeSynthSlot');
      const res = fn(ctx, slot, options || {});
      if (res && Array.isArray(res.combos)) {
        res.combos = res.combos.map((item) => ({
          ...item,
          analysis: decorateAnalysis(item.analysis, ctx.profile?.mode, slot),
        }));
      }
      return res;
    },

    crossCharacterReport(ctxList, options = {}) {
      const fn = ensureEngineMethod('crossCharacterReport');
      if (!fn) throw new Error('引擎不支持 crossCharacterReport');
      const res = fn(ctxList, { objective: options.objective || 'resinPerCost', onProgress: options.onProgress }) || { dust: [], synth: [] };
      const decorateItem = (item) => ({
        ...item,
        mode: item.mode || item.analysis?.mode || 'B',
        analysis: decorateAnalysis(item.analysis, item.mode || item.analysis?.mode || 'B', item.slot),
      });
      return {
        dust: (res.dust || []).map(decorateItem),
        synth: (res.synth || []).map(decorateItem),
      };
    },

    /** 单槽榜单条目：UI 逐角色 × 逐槽调用并在之间让出事件循环（§C7） */
    rankSlotEntries(ctx, slot) {
      const out = { dust: null, synth: null };
      try {
        const dustFn = ensureEngineMethod('analyzeDustSlot');
        if (dustFn) {
          const view = dustFn(ctx, slot);
          if (view?.best) out.dust = entryFor(ctx, 'dust', slot, view.best);
        }
      } catch (err) {
        console.warn('[adapter] 榜单尘埃单槽失败', slot, err);
      }
      try {
        const synthFn = ensureEngineMethod('analyzeSynthSlot');
        if (synthFn) {
          const res = synthFn(ctx, slot, {});
          const bestAnalysis = res?.best?.analysis || res?.combos?.[0]?.analysis || null;
          if (bestAnalysis) out.synth = entryFor(ctx, 'synth', slot, bestAnalysis);
        }
      } catch (err) {
        console.warn('[adapter] 榜单祝圣之霜单槽失败', slot, err);
      }
      return out;
    },

    /** 4 件套检测（§C5）：引擎未就绪时安静降级 */
    describeSetBonus(avatar, profile) {
      const fallback = { enabled: profile?.autoSetBonus !== false, detected: [], buffs: {} };
      const fn = ensureEngineMethod('describeSetBonus');
      if (!fn) return fallback;
      try {
        const res = fn(avatar, profile);
        if (!res || typeof res !== 'object') return fallback;
        return {
          enabled: res.enabled !== false,
          detected: Array.isArray(res.detected) ? res.detected : [],
          buffs: res.buffs && typeof res.buffs === 'object' ? res.buffs : {},
        };
      } catch (err) {
        console.warn('[adapter] describeSetBonus 失败，已降级', err);
        return fallback;
      }
    },

    makeResinCurve(ctx, slot) {
      const fn = ensureEngineMethod('makeResinCurve');
      return fn ? fn(ctx, slot) : null;
    },

    evaluatePiece(ctx, piece) {
      const fn = ensureEngineMethod('evaluatePiece');
      if (!fn) return { V: 1, D: 1, ok: false, warnings: ['引擎不支持 evaluatePiece'] };
      return fn(ctx, piece);
    },
  };

  return api;
}
