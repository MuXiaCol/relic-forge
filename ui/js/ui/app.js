// ui/js/ui/app.js — 入口：桥接、状态机、数据载入、分片计算、事件委托、持久化、截图场景。
// 依赖：./bridge.js / ./engine-adapter.js / ./components.js / ./format.js / ./render.js

import { createBridge } from './bridge.js';
import { createAdapter } from './engine-adapter.js';
import {
  toast, initToasts, initModals, openModal, closeModal, confirmModal,
  createCardProgress, tick, debounce, nextFrame, pulseGlobalProgress, setBusy,
  el, clear, icon, iconHtml,
} from './components.js';
import {
  fmtSlot, fmtDuration, fmtWin, fmtDeltaValue, fmtNum, fmtMain,
  DUST_TIER_LABELS, DUST_TIER_K, OBJECTIVE_LABELS, clamp,
} from './format.js';
import {
  initRender, renderAll, renderTopbar, renderDataCard, renderProfileCard,
  renderMainsPool, renderThresholds, renderSettingsCard, renderDustCard,
  renderSynthCard, renderRankCard, renderThemeIcon, renderMaximizeIcon,
  renderRightNav, syncRuleControls,
  fillSettingsModalInfo, buildAnalysisDetail, isUsablePiece, getPath,
  applyWeightVisibility, renderSetBonusDetected,
} from './render.js';
import {
  mergeEnkaWithLib, charLibStats, clearCharLib, loadCharLib,
} from './char-lib.js';
import { initWindowFrame } from './window-frame.js';

/* ============================== URL 参数 / 常量 ============================== */

const params = new URLSearchParams(window.location.search);
const flags = {
  mock: params.get('mock') === '1',
  demo: params.get('demo') === '1',
  dark: params.get('dark'),
  scene: params.get('scene'),
  tab: params.get('tab'),
  uid: params.get('uid'),
};

const SLOTS = ['flower', 'plume', 'sands', 'goblet', 'circlet'];
const ELEMENT_MAIN_KEY = {
  Ice: 'cryoDmg', Fire: 'pyroDmg', Water: 'hydroDmg', Electric: 'electroDmg',
  Wind: 'anemoDmg', Rock: 'geoDmg', Grass: 'dendroDmg', None: 'physicalDmg',
};

const CARD_BY_TAB = {
  data: 'cardData', profile: 'cardProfile', settings: 'cardSettings',
  dust: 'cardDust', synth: 'cardSynth', rank: 'cardRank',
};

/* ============================== DOM 引用 ============================== */

const $ = (id) => document.getElementById(id);

const els = {
  topbar: $('topbar'),
  btnRefresh: $('btnRefresh'),
  btnTheme: $('btnTheme'),
  btnSettings: $('btnSettings'),
  btnHelp: $('btnHelp'),
  btnMin: $('btnMin'),
  btnMax: $('btnMax'),
  btnClose: $('btnClose'),
  pillStatus: $('pillStatus'),
  pillStatusText: $('pillStatusText'),
  pillUid: $('pillUid'),
  pillTtl: $('pillTtl'),
  pillChars: $('pillChars'),
  appVersion: $('appVersion'),
  globalProgress: $('globalProgress'),
  workspace: $('workspace'),
  colResizer: $('colResizer'),

  cardData: $('cardData'),
  btnToggleDataCard: $('btnToggleDataCard'),
  dataCollapsible: $('dataCollapsible'),
  uidHistoryRow: $('uidHistoryRow'),
  dataStatus: $('dataStatus'),
  dataPrimary: $('dataPrimary'),
  dataExtras: $('dataExtras'),
  dataStats: $('dataStats'),
  dataMetaText: $('dataMetaText'),
  dataSourcePill: $('dataSourcePill'),
  dataError: $('dataError'),
  dataErrorText: $('dataErrorText'),
  btnDataErrorClose: $('btnDataErrorClose'),
  btnDataRetry: $('btnDataRetry'),
  uidInput: $('uidInput'),
  btnFetchUid: $('btnFetchUid'),
  btnDemo: $('btnDemo'),
  btnPaste: $('btnPaste'),
  btnOpenFile: $('btnOpenFile'),
  btnDataHelp: $('btnDataHelp'),
  dataHint: $('dataHint'),
  charLibRow: $('charLibRow'),
  charLibInfo: $('charLibInfo'),
  btnClearCharLib: $('btnClearCharLib'),

  cardProfile: $('cardProfile'),
  profileStatus: $('profileStatus'),
  profileEmpty: $('profileEmpty'),
  profileContent: $('profileContent'),
  charList: $('charList'),
  profileSelect: $('profileSelect'),
  btnInferProfile: $('btnInferProfile'),
  archetypeSelect: $('archetypeSelect'),
  modeSeg: $('modeSeg'),
  mainsSands: $('mainsSands'),
  mainsGoblet: $('mainsGoblet'),
  mainsCirclet: $('mainsCirclet'),
  mainsPool: $('mainsPool'),
  foldBuffs: $('foldBuffs'),
  foldBuffsHead: $('foldBuffsHead'),
  foldBuffsBody: $('foldBuffsBody'),
  btnAddThreshold: $('btnAddThreshold'),
  thresholdList: $('thresholdList'),
  profileNotes: $('profileNotes'),
  profileHint: $('profileHint'),
  btnResetWeights: $('btnResetWeights'),
  weightGrid: $('weightGrid'),
  btnToggleWeights: $('btnToggleWeights'),
  weightVisibleHint: $('weightVisibleHint'),
  setBonusDetected: $('setBonusDetected'),

  cardSettings: $('cardSettings'),
  settingsStatus: $('settingsStatus'),
  btnAdvancedSettings: $('btnAdvancedSettings'),
  btnOpenHelp2: $('btnOpenHelp2'),
  dataVersion: $('dataVersion'),
  engineModeText: $('engineModeText'),

  rightNav: $('rightNav'),
  navBadgeDust: $('navBadgeDust'),
  navBadgeSynth: $('navBadgeSynth'),
  navBadgeRank: $('navBadgeRank'),

  cardDust: $('cardDust'),
  dustStatus: $('dustStatus'),
  dustViewSeg: $('dustViewSeg'),
  btnCopyDust: $('btnCopyDust'),
  dustSlots: $('dustSlots'),
  dustInfo: $('dustInfo'),
  dustInfoPrimary: $('dustInfoPrimary'),
  dustInfoStats: $('dustInfoStats'),
  dustList: $('dustList'),

  cardSynth: $('cardSynth'),
  synthStatus: $('synthStatus'),
  btnCopySynth: $('btnCopySynth'),
  synthSlots: $('synthSlots'),
  synthCostInfo: $('synthCostInfo'),
  btnSolveSynth: $('btnSolveSynth'),
  synthSummary: $('synthSummary'),
  synthList: $('synthList'),

  cardRank: $('cardRank'),
  rankStatus: $('rankStatus'),
  btnCopyRank: $('btnCopyRank'),
  rankTabs: $('rankTabs'),
  btnSolveRank: $('btnSolveRank'),
  rankList: $('rankList'),

  onboardingOverlay: $('onboardingOverlay'),
  onboardingUidInput: $('onboardingUidInput'),
  btnOnboardingFetch: $('btnOnboardingFetch'),
  onboardingError: $('onboardingError'),
  onboardingErrorText: $('onboardingErrorText'),
  onboardingBrowserHint: $('onboardingBrowserHint'),
  btnOnboardingDemo: $('btnOnboardingDemo'),
  btnOnboardingImport: $('btnOnboardingImport'),
  btnOnboardingSkip: $('btnOnboardingSkip'),
};

/* ============================== 状态 ============================== */

const state = {
  adapter: null,
  constants: null,
  theme: 'light',
  windowMaximized: false,
  flags,
  snapshot: null,
  data: { status: 'idle', error: null, errorDismissed: false, source: null, showcaseCount: null, libCount: null },
  lastUid: '',
  recentUids: [],
  selectedAvatarId: null,
  avatarProfiles: {},
  savedProfiles: {},
  savedProfileMeta: {},
  charLibStats: { count: 0, bytes: 0, updatedAt: 0 },
  leftWidth: 372,
  rules: {},
  activeSlot: 'flower',
  activeSynthSlot: 'sands',
  dust: { status: 'idle', slot: 'flower', rows: [], error: null, elapsedMs: null },
  synth: { bySlot: {}, token: 0 },
  rank: { status: 'idle', activeTab: 'dust', data: { dust: [], synth: [] }, stale: false, token: 0 },
  ui: {
    expandedDust: null,
    dustCombo: {},
    expandedSynth: null,
    showAllWeights: false,
    dataCollapsed: false,
    rightView: 'all',
    dustView: 'slot',
    onboardingDone: false,
  },
  cache: { dust: new Map(), tierCompare: new Map() },
  recomputeToken: 0,
  booted: false,
  persistedApplied: false,
  initMessage: null,
};

const bridge = createBridge();
const view = { state, els, bridge, adapter: null, getTierCompare };
initRender(view);

let saveDebounce = null;
let dustRecomputeDebounce = null;
let readyTimer = 0;
let readySent = false;
let windowFrame = null;

/* ============================== 启动 ============================== */

initToasts();
initModals();

window.__UI_READY__ = false;
window.__applyScene = (name) => applyScene(name);

bindStaticEvents();
applyEarlyTheme();
bridge.post({ cmd: 'ready', dark: state.theme === 'dark' });

boot();

async function boot() {
  // 截图模式兜底：8s 内没等到首屏数据就绪也通知 C#，避免截图工具无限等待
  readyTimer = setTimeout(() => {
    if (readySent) return;
    bridge.log('初始数据加载超过 8s，先通知截图就绪（空态/加载中）', 'warn');
    markReady({ ok: false, error: '初始数据加载超过 8 秒（超时兜底）' }).catch(() => {});
  }, 8000);

  let adapter = null;
  let initMsg = null;
  try {
    [initMsg, adapter] = await Promise.all([
      bridge.waitInit(900),
      createAdapter({ forceMock: flags.mock }),
    ]);
  } catch (err) {
    toast(`初始化失败：${err?.message || err}`, 'error', { duration: 8000 });
    console.error(err);
    await markReady({ ok: false, error: err?.message || String(err) });
    return;
  }

  if (!adapter) {
    toast('引擎适配器初始化失败', 'error', { duration: 8000 });
    await markReady({ ok: false, error: '引擎适配器初始化失败' });
    return;
  }

  state.adapter = adapter;
  state.constants = adapter.constants;
  view.adapter = adapter;
  state.initMessage = initMsg;
  state.windowMaximized = Boolean(initMsg?.maximized);
  windowFrame?.setMaximized?.(state.windowMaximized);
  bridge.log(`UI 启动：engine=${adapter.mode}，mock=${flags.mock}，demo=${flags.demo}，uid=${flags.uid || '-'}`);

  applyPersisted(initMsg?.state);

  initRender(view);
  renderAll();

  if (adapter.mode === 'mock' && !flags.mock) {
    const reason = adapter.notes?.length ? adapter.notes.join('；') : '';
    toast(`引擎/数据未就绪，已使用内置演示数据${reason ? `（${reason}）` : ''}`, 'warn', { duration: 7000 });
  }

  // 数据载入策略：?demo=1 > ?uid=... > 桌面版上次 UID；浏览器无 UID 拉取能力
  let dataAttempted = false;
  try {
    if (flags.demo) {
      dataAttempted = true;
      await loadDemo({ silent: true });
    } else if (flags.uid) {
      dataAttempted = true;
      state.lastUid = String(flags.uid);
      if (els.uidInput) els.uidInput.value = state.lastUid;
      renderDataCard();
      await fetchUid(flags.uid, { auto: true, silent: true });
    } else if (state.lastUid && bridge.isWebView) {
      dataAttempted = true;
      await fetchUid(state.lastUid, { auto: true, silent: true });
    }
  } catch (err) {
    // loadDemo 内部已经 toast 过，这里只兜底记录
    bridge.log(`初始数据载入失败：${err?.message || err}`, 'error');
  }

  renderAll();
  // 首屏等尘埃分析完成再通知截图就绪，避免 C# 截到列表尚未落位的中间态
  if (state.snapshot) {
    try {
      await recomputeDust();
    } catch (err) {
      bridge.log(`首屏尘埃分析失败：${err?.message || err}`, 'error');
    }
  }
  renderAll();
  await markReady({
    ok: !(dataAttempted && state.data.status === 'error'),
    error: dataAttempted && state.data.status === 'error' ? (state.data.error || '初始数据加载失败') : null,
  });

  if (!state.snapshot && !state.lastUid && !flags.demo && !flags.uid && !flags.scene && !flags.mock && !state.ui.onboardingDone) {
    showOnboarding();
  }

  if (flags.scene) {
    setTimeout(() => {
      applyScene(flags.scene).catch((err) => console.warn('[scene]', err));
    }, 40);
  }
  if (flags.tab) setTimeout(() => scrollToCard(flags.tab), 60);

  // TTL 等时间文本定时刷新
  setInterval(() => {
    if (!state.booted) return;
    renderTopbar();
    renderDataCard();
  }, 30000);
}

async function markReady({ ok = true, error = null } = {}) {
  if (readySent) return;
  readySent = true;
  if (readyTimer) {
    clearTimeout(readyTimer);
    readyTimer = 0;
  }
  await nextFrame();
  await nextFrame();
  state.booted = true;
  window.__UI_READY__ = true;
  // 截图模式：等首屏数据加载 + 渲染完成后再通知 C#（含超时兜底）
  bridge.screenshotReady(ok, error || undefined);
}

/* ============================== 主题 / 持久化 ============================== */

function systemPrefersDark() {
  try {
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

function applyEarlyTheme() {
  let dark = false;
  if (flags.dark === '1') dark = true;
  else if (flags.dark === '0') dark = false;
  else {
    const local = bridge.loadThemeLocal();
    dark = local == null ? systemPrefersDark() : local;
  }
  state.theme = dark ? 'dark' : 'light';
  document.body.classList.toggle('dark', dark);
}

function setTheme(dark, options = {}) {
  const { persist = true, notifyNative = true } = options;
  const next = dark ? 'dark' : 'light';
  const changed = state.theme !== next;
  state.theme = next;
  document.body.classList.toggle('dark', dark);
  renderThemeIcon();
  if (notifyNative) bridge.setTheme(dark);
  if (persist && changed) schedulePersist();
}

function applyPersisted(savedInput) {
  if (state.persistedApplied) return;
  const saved = savedInput && typeof savedInput === 'object' ? savedInput : (bridge.loadStateLocal() || {});

  // 主题优先级：URL > init.dark > localStorage > 系统
  let dark = state.theme === 'dark';
  if (flags.dark === '1') dark = true;
  else if (flags.dark === '0') dark = false;
  else if (state.initMessage && typeof state.initMessage.dark === 'boolean') dark = state.initMessage.dark;
  else {
    const local = bridge.loadThemeLocal();
    if (local != null) dark = local;
  }
  setTheme(dark, { persist: false });

  state.savedProfiles = saved.profiles && typeof saved.profiles === 'object' ? saved.profiles : {};
  state.savedProfileMeta = saved.profileMeta && typeof saved.profileMeta === 'object' ? saved.profileMeta : {};
  state.lastUid = saved.lastUid ? String(saved.lastUid) : '';
  state.recentUids = Array.isArray(saved.recentUids)
    ? saved.recentUids.map(String).filter((u) => /^\d{9,10}$/.test(u)).slice(0, 5)
    : [];
  state.selectedAvatarId = saved.selectedAvatarId != null ? String(saved.selectedAvatarId) : null;
  const defaults = state.constants?.DEFAULT_RULES || {};
  state.rules = { ...defaults, ...(saved.rules && typeof saved.rules === 'object' ? saved.rules : {}) };
  state.activeSlot = SLOTS.includes(saved.activeSlot) ? saved.activeSlot : 'flower';
  state.activeSynthSlot = SLOTS.includes(saved.activeSynthSlot) ? saved.activeSynthSlot : 'sands';
  state.rank.activeTab = saved.rankTab === 'synth' ? 'synth' : 'dust';
  state.ui.rightView = ['all', 'dust', 'synth', 'rank'].includes(saved.rightView) ? saved.rightView : 'all';
  state.ui.dustView = saved.dustView === 'avatar' ? 'avatar' : 'slot';
  state.ui.onboardingDone = Boolean(saved.onboardingDone);
  const savedWidth = Number(saved.colLeftWidth);
  state.leftWidth = Number.isFinite(savedWidth) ? clamp(savedWidth, 320, 520) : 372;
  applyLeftWidth();
  state.charLibStats = charLibStats(state.lastUid);
  if (els.uidInput) els.uidInput.value = state.lastUid;
  state.persistedApplied = true;
  renderThemeIcon();
  renderMaximizeIcon();
  renderTopbar();
}

/** 左栏宽度：写 CSS 变量（拖拽 / 启动恢复共用） */
function applyLeftWidth() {
  const width = clamp(Number(state.leftWidth) || 372, 320, 520);
  state.leftWidth = width;
  document.documentElement.style.setProperty('--col-left-w', `${width}px`);
}

function schedulePersist() {
  if (!saveDebounce) {
    saveDebounce = debounce(() => {
      const profiles = { ...state.savedProfiles };
      const profileMeta = { ...state.savedProfileMeta };
      for (const [id, entry] of Object.entries(state.avatarProfiles)) {
        if (entry?.profile) {
          profiles[id] = entry.profile;
          profileMeta[id] = { source: entry.source || 'custom', presetIndex: entry.presetIndex ?? -1 };
        }
      }
      const payload = {
        lastUid: state.snapshot?.uid || state.lastUid || '',
        recentUids: state.recentUids,
        selectedAvatarId: state.selectedAvatarId,
        profiles,
        profileMeta,
        rules: state.rules,
        theme: state.theme,
        activeSlot: state.activeSlot,
        activeSynthSlot: state.activeSynthSlot,
        rankTab: state.rank.activeTab,
        rightView: state.ui.rightView,
        dustView: state.ui.dustView,
        onboardingDone: Boolean(state.ui.onboardingDone),
        colLeftWidth: state.leftWidth,
      };
      // 同步一份到内存，重载示例/切换快照时不会把用户刚改的流派冲掉
      state.savedProfiles = { ...profiles };
      state.savedProfileMeta = { ...profileMeta };
      bridge.saveState(payload);
    }, 400);
  }
  saveDebounce();
}

/* ============================== 数据载入 ============================== */

function applySnapshot(snapshot, { source = 'demo', showcaseCount = null, libCount = null } = {}) {
  if (!snapshot || !Array.isArray(snapshot.avatars) || !snapshot.avatars.length) {
    throw new Error('解析结果里没有角色数据');
  }
  state.snapshot = snapshot;
  state.data = {
    status: 'ready',
    error: null,
    errorDismissed: false,
    source,
    showcaseCount: Number.isFinite(showcaseCount) ? showcaseCount : snapshot.avatars.length,
    libCount: Number.isFinite(libCount) ? libCount : (Number(state.charLibStats?.count) || 0),
  };
  state.lastUid = snapshot.uid ? String(snapshot.uid) : state.lastUid;
  state.cache.dust.clear();
  state.cache.tierCompare.clear();
  state.synth = { bySlot: {}, token: state.synth.token + 1 };
  state.rank = { status: 'idle', activeTab: state.rank.activeTab, data: { dust: [], synth: [] }, stale: false, token: state.rank.token + 1 };
  state.ui = {
    expandedDust: null,
    dustCombo: {},
    expandedSynth: null,
    showAllWeights: Boolean(state.ui.showAllWeights),
    dataCollapsed: flags.scene !== 'data',
    rightView: state.ui.rightView || 'all',
    dustView: state.ui.dustView === 'avatar' ? 'avatar' : 'slot',
    onboardingDone: true,
  };
  hideOnboarding({ markDone: true, persist: false });
  state.avatarProfiles = {};

  for (const avatar of snapshot.avatars) {
    ensureEntry(avatar);
  }
  const wanted = state.selectedAvatarId ? String(state.selectedAvatarId) : null;
  const hasWanted = wanted && snapshot.avatars.some((a) => String(a.avatarId) === wanted);
  state.selectedAvatarId = hasWanted ? wanted : String(snapshot.avatars[0].avatarId);
  if (state.activeSlot == null) state.activeSlot = 'flower';

  if (els.uidInput) els.uidInput.value = state.lastUid || '';
  renderAll();
  recomputeDust();
  schedulePersist();
}

async function loadDemo({ silent = false } = {}) {
  if (!state.adapter) return null;
  state.data = { ...state.data, status: 'loading', error: null, errorDismissed: false };
  renderTopbar();
  renderDataCard();
  pulseGlobalProgress(1200);
  try {
    const snapshot = await state.adapter.loadDemoSnapshot();
    applySnapshot(snapshot, { source: 'demo' });
    if (!silent) toast('已载入内置示例数据（无需网络）', 'ok');
    return snapshot;
  } catch (err) {
    state.data = { ...state.data, status: 'error', error: err?.message || String(err), errorDismissed: false };
    renderTopbar();
    renderDataCard();
    if (!silent) toast(`示例数据加载失败：${err?.message || err}`, 'error', { duration: 7000 });
    throw err;
  }
}

async function fetchUid(uid, options = {}) {
  const { auto = false, silent = false } = options;
  const id = String(uid || '').trim();
  if (!/^\d{9,10}$/.test(id)) {
    state.data = { ...state.data, error: 'UID 格式不正确：请输入 9~10 位数字的原神 UID（例如 618285856）。', errorDismissed: false };
    renderDataCard();
    if (!auto) toast('UID 格式不正确：需要 9~10 位数字', 'warn');
    return;
  }
  if (!state.adapter) return;
  state.lastUid = id;
  state.data = { ...state.data, status: 'loading', error: null, errorDismissed: false };
  renderTopbar();
  renderDataCard();
  pulseGlobalProgress(1800);
  setBusy(els.btnFetchUid, true, '拉取中…');
  try {
    const result = await bridge.enkaFetch(id);
    if (!result || result.ok === false || result.error) {
      const message = result?.error?.message || '拉取展柜失败，请稍后重试';
      const suffix = result?.error?.retryAfter ? `（${Math.ceil(result.error.retryAfter)} 秒后可重试）` : '';
      throw new Error(message + suffix);
    }
    const raw = result.data;
    let merged = null;
    try {
      if (raw && Array.isArray(raw.avatarInfoList)) {
        merged = mergeEnkaWithLib(raw, id);
        state.charLibStats = charLibStats(id);
      }
    } catch (err) {
      console.warn('[charLib] 本地角色库合并失败，按单次展柜处理', err);
      state.charLibStats = charLibStats(id);
    }
    const snapshot = state.adapter.parseSnapshot(merged?.raw || raw);
    snapshot.ttl = Number(result.ttl) > 0 ? Number(result.ttl) : snapshot.ttl;
    snapshot.fetchedAt = Number(result.fetchedAt) > 0 ? Number(result.fetchedAt) : Date.now();
    snapshot.cached = Boolean(result.cached);
    snapshot.stale = Boolean(result.stale);
    snapshot.staleReason = result.staleReason ? String(result.staleReason) : '';
    state.recentUids = [id, ...(state.recentUids || []).filter((u) => u !== id)].slice(0, 5);
    applySnapshot(snapshot, {
      source: 'uid',
      showcaseCount: merged ? merged.showcaseCount : snapshot.avatars.length,
      libCount: merged ? merged.libCount : state.charLibStats.count,
    });
    if (!silent) {
      if (snapshot.stale) {
        toast(`联网失败（${snapshot.staleReason || '网络不可用'}），已回退加载上次本地缓存`, 'warn', { duration: 7000 });
      } else {
        const libText = merged && merged.libCount > merged.showcaseCount ? `，本地库合并 ${merged.libCount} 名` : '';
        toast(`已拉取 ${snapshot.nickname || '玩家'} 的展柜${snapshot.cached ? '（命中缓存）' : ''}${libText}`, 'ok');
      }
    }
  } catch (err) {
    state.ui.dataCollapsed = false;
    state.data = { ...state.data, status: 'error', error: err?.message || String(err), errorDismissed: false };
    renderTopbar();
    renderDataCard();
    if (!silent) toast(err?.message || '拉取失败', 'error', { duration: 7000 });
  } finally {
    setBusy(els.btnFetchUid, false);
    renderDataCard();
  }
}

async function openFileSnapshot() {
  const result = await bridge.openFile('snapshot');
  if (!result || result.canceled) return;
  if (result.ok === false) {
    toast(result.error || '读取文件失败', 'error');
    return;
  }
  try {
    let raw;
    try {
      raw = JSON.parse(result.content);
    } catch {
      throw new Error('文件不是合法 JSON，请确认是 Enka 接口的原始响应');
    }
    const snapshot = state.adapter.parseSnapshot(raw);
    applySnapshot(snapshot, { source: 'file' });
    toast(`已载入文件：${result.name || '快照'}`, 'ok');
  } catch (err) {
    toast(err?.message || '解析文件失败', 'error', { duration: 7000 });
  }
}

/* ============================== 角色 profile ============================== */

function selectedAvatar() {
  if (!state.snapshot) return null;
  return state.snapshot.avatars.find((a) => String(a.avatarId) === String(state.selectedAvatarId)) || null;
}

function entryFor(avatar) {
  if (!avatar) return null;
  return state.avatarProfiles[String(avatar.avatarId)] || null;
}

function currentEntry() {
  return entryFor(selectedAvatar());
}

function currentProfile() {
  return currentEntry()?.profile || null;
}

function ensureEntry(avatar) {
  if (!avatar) return null;
  const id = String(avatar.avatarId);
  if (state.avatarProfiles[id]) return state.avatarProfiles[id];
  let presets = [];
  try {
    presets = state.adapter.listPresetProfiles(avatar) || [];
  } catch (err) {
    console.warn('[profile] listPresetProfiles 失败', err);
  }
  let profile = null;
  let source = 'preset';
  let presetIndex = -1;
  const saved = state.savedProfiles[id];
  try {
    if (saved) {
      profile = state.adapter.normalizeProfile(avatar, saved);
      // 迭代 2：旧版反推 profile 的主词条池窄化迁移（只影响已保存的 inferred）
      profile = migrateInferredProfile(avatar, profile);
      const meta = state.savedProfileMeta?.[id];
      source = isInferredProfile(profile) ? 'inferred' : (meta?.source || 'custom');
      presetIndex = Number.isInteger(meta?.presetIndex) ? meta.presetIndex : -1;
      if (source === 'preset' && (presetIndex < 0 || presetIndex >= presets.length)) {
        source = 'custom';
        presetIndex = -1;
      }
    } else if (presets.length) {
      profile = presets[0].profile;
      source = presets[0].source || 'preset';
      presetIndex = 0;
    } else {
      profile = state.adapter.inferProfile(avatar);
      source = 'inferred';
    }
  } catch (err) {
    console.warn('[profile] 初始化失败，尝试反推', err);
    try {
      profile = state.adapter.inferProfile(avatar);
      source = 'inferred';
    } catch (err2) {
      console.error(err2);
    }
  }
  const entry = { profile, presets, presetIndex, source };
  state.avatarProfiles[id] = entry;
  return entry;
}

/** 严格识别「反推」profile：预设 notes 里提到“反推”不算 */
function isInferredProfile(profile) {
  if (!profile) return false;
  const id = String(profile.id || '');
  if (/inferred/i.test(id)) return true;
  const notes = String(profile.notes || '');
  return /自动反推|面板反推的初始|根据当前展柜.{0,12}反推/.test(notes);
}

/**
 * 迭代 2 §C 迁移：旧存档里的「反推」profile 主词条池把当前装备主词条 + 默认池混在一起，
 * 导致省树脂偏低。这里对 sands/goblet/circlet 做窄化：若该部位已装备且主词条合法，
 * mains[slot] 收缩为当前主词条；并补 autoSetBonus: true。weights/buffs/mode 保持用户值。
 */
function migrateInferredProfile(avatar, profile) {
  if (!profile) return profile;
  if (!isInferredProfile(profile)) return profile;
  if (profile.autoSetBonus == null) profile.autoSetBonus = true;
  const constants = state.constants || {};
  for (const slot of ['sands', 'goblet', 'circlet']) {
    const piece = avatar?.artifacts?.[slot];
    const mainKey = piece?.mainKey;
    if (!mainKey) continue;
    const allowed = constants.SLOT_DEFS?.[slot]?.mains;
    if (Array.isArray(allowed) && allowed.length && !allowed.includes(mainKey)) continue;
    profile.mains = { ...(profile.mains || {}), [slot]: [mainKey] };
  }
  return profile;
}

function selectAvatar(avatarId) {
  if (!state.snapshot) return;
  if (String(state.selectedAvatarId) === String(avatarId)) return;
  const avatar = state.snapshot.avatars.find((a) => String(a.avatarId) === String(avatarId));
  if (!avatar) return;
  ensureEntry(avatar);
  state.selectedAvatarId = String(avatarId);
  state.ui.expandedDust = null;
  state.ui.expandedSynth = null;
  state.cache.dust.clear();
  state.cache.tierCompare.clear();
  renderProfileCard({ full: true });
  renderDustCard();
  renderSynthCard();
  renderRankCard();
  recomputeDust();
  schedulePersist();
}

function buildTemplateMains(archetype, element) {
  const elementMain = ELEMENT_MAIN_KEY[element] || 'physicalDmg';
  switch (archetype) {
    case 'hpDamage':
      return { sands: ['hpPct'], goblet: [elementMain, 'hpPct'], circlet: ['cr', 'cd'] };
    case 'defDamage':
      return { sands: ['defPct'], goblet: [elementMain, 'defPct'], circlet: ['cr', 'cd'] };
    case 'emHybrid':
      return { sands: ['em'], goblet: [elementMain, 'em'], circlet: ['em', 'cr', 'cd'] };
    case 'emTransform':
      return { sands: ['em'], goblet: [elementMain], circlet: ['em'] };
    case 'support':
      return { sands: ['hpPct'], goblet: ['hpPct'], circlet: ['hpPct'] };
    default:
      return { sands: ['atkPct'], goblet: [elementMain, 'atkPct'], circlet: ['cr', 'cd'] };
  }
}

function applyPreset(value) {
  const avatar = selectedAvatar();
  const entry = currentEntry();
  if (!avatar || !entry) return;
  try {
    if (value === 'infer') {
      entry.profile = state.adapter.inferProfile(avatar);
      entry.source = 'inferred';
      entry.presetIndex = -1;
      toast(`已按面板反推：${entry.profile.name}`, 'info');
    } else {
      const item = entry.presets[Number(value)];
      if (!item) return;
      entry.profile = state.adapter.normalizeProfile(avatar, item.profile);
      entry.source = item.source || 'preset';
      entry.presetIndex = Number(value);
      toast(`已套用预设：${item.profile?.name || '流派'}`, 'info');
    }
  } catch (err) {
    toast(`套用流派失败：${err?.message || err}`, 'error');
    return;
  }
  renderProfileCard({ full: true });
  markAnalysisStale();
  scheduleDustRecompute();
  schedulePersist();
}

function applyArchetype(key) {
  const avatar = selectedAvatar();
  const entry = currentEntry();
  const profile = entry?.profile;
  if (!avatar || !profile) return;
  const defaults = state.constants?.ARCHETYPE_DEFAULTS?.[key] || {};
  profile.archetype = key;
  if (defaults.weights) profile.weights = { ...profile.weights, ...defaults.weights };
  if (defaults.supportWeights) profile.supportWeights = { ...profile.supportWeights, ...defaults.supportWeights };
  if (defaults.emCurve) profile.emCurve = { ...profile.emCurve, ...defaults.emCurve };
  if (Number.isFinite(defaults.erMin)) profile.erMin = defaults.erMin;
  if (defaults.scalingStat) profile.scalingStat = defaults.scalingStat;
  profile.mains = buildTemplateMains(key, profile.element || avatar.element);
  entry.source = 'custom';
  entry.presetIndex = -1;
  renderProfileCard({ full: true });
  markAnalysisStale();
  scheduleDustRecompute();
  schedulePersist();
}

function resetWeights() {
  const profile = currentProfile();
  if (!profile) return;
  const defaults = state.constants?.ARCHETYPE_DEFAULTS?.[profile.archetype] || {};
  if (defaults.weights) profile.weights = { ...profile.weights, ...defaults.weights };
  const entry = currentEntry();
  if (entry) { entry.source = 'custom'; entry.presetIndex = -1; }
  renderProfileCard({ full: false });
  markAnalysisStale();
  scheduleDustRecompute();
  schedulePersist();
  toast('已按当前模板重置副词条权重', 'info');
}

function toggleMain(slot, key) {
  const profile = currentProfile();
  if (!profile) return;
  const entry = currentEntry();
  const list = Array.isArray(profile.mains?.[slot]) ? [...profile.mains[slot]] : [];
  const index = list.indexOf(key);
  if (index >= 0) {
    if (list.length <= 1) {
      toast('至少保留一个有效主词条', 'warn');
      return;
    }
    list.splice(index, 1);
  } else {
    list.push(key);
  }
  profile.mains = { ...profile.mains, [slot]: list };
  if (entry) { entry.source = 'custom'; entry.presetIndex = -1; }
  renderMainsPool();
  renderProfileCard({ full: false });
  markAnalysisStale();
  scheduleDustRecompute();
  schedulePersist();
}

function mutateProfile(fn) {
  const entry = currentEntry();
  const profile = entry?.profile;
  if (!profile) return;
  fn(profile);
  entry.source = 'custom';
  entry.presetIndex = -1;
  renderProfileCard({ full: false });
  markAnalysisStale();
  scheduleDustRecompute();
  schedulePersist();
}

function markAnalysisStale() {
  for (const entry of Object.values(state.synth.bySlot)) {
    if (entry?.status === 'done') entry.stale = true;
  }
  if (state.rank.status === 'done') state.rank.stale = true;
  scheduleAnalysisRefresh();
}

const scheduleAnalysisRefresh = debounce(() => {
  renderSynthCard();
  renderRankCard();
}, 80);

/* ============================== 启圣之尘计算 ============================== */

function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function dustCacheKey(avatar, profile, slot) {
  return [
    avatar.avatarId,
    slot,
    hashString(JSON.stringify(profile)),
    hashString(JSON.stringify(state.rules)),
  ].join('|');
}

let dustProgress = null;

async function recomputeDust() {
  const token = ++state.recomputeToken;
  dustRecomputeDebounce?.cancel?.();
  const dustView = state.ui?.dustView === 'avatar' ? 'avatar' : 'slot';
  if (!state.snapshot || !state.adapter) {
    state.dust = { status: 'idle', slot: state.activeSlot, rows: [], error: null, elapsedMs: null };
    renderDustCard();
    return;
  }
  const slot = state.activeSlot;
  const tasks = [];
  if (dustView === 'avatar') {
    const avatar = selectedAvatar();
    if (avatar) {
      for (const s of SLOTS) {
        if (isUsablePiece(avatar, s)) tasks.push({ avatar, slot: s });
      }
    }
  } else {
    for (const avatar of state.snapshot.avatars) {
      if (isUsablePiece(avatar, slot)) tasks.push({ avatar, slot });
    }
  }
  if (!tasks.length) {
    state.dust = { status: 'ready', slot, rows: [], error: null, elapsedMs: 0 };
    renderDustCard();
    return;
  }
  state.dust = { ...state.dust, status: 'loading', slot, error: null };
  renderDustCard();

  if (!dustProgress) dustProgress = createCardProgress(els.cardDust);
  const progressTitle = dustView === 'avatar'
    ? `分析 ${selectedAvatar()?.name || '当前角色'} · 0/${tasks.length}`
    : `分析 ${fmtSlot(slot)} · 0/${tasks.length}`;
  dustProgress.start(progressTitle);
  pulseGlobalProgress(1000);

  const rows = [];
  const started = performance.now();
  try {
    for (let i = 0; i < tasks.length; i += 1) {
      if (token !== state.recomputeToken) { dustProgress.hide(); return; }
      const item = tasks[i];
      const avatar = item.avatar;
      const itemSlot = item.slot;
      const entry = ensureEntry(avatar);
      if (!entry?.profile) continue;
      const label = dustView === 'avatar' ? fmtSlot(itemSlot) : avatar.name;
      dustProgress.set(i / tasks.length, `分析 ${i + 1}/${tasks.length} · ${label}…`);
      await tick();
      const cacheKey = dustCacheKey(avatar, entry.profile, itemSlot);
      let analysis = state.cache.dust.get(cacheKey);
      if (!analysis) {
        const engineCtx = state.adapter.createContext({
          snapshot: state.snapshot,
          avatar,
          profile: entry.profile,
          rules: state.rules,
        });
        const result = state.adapter.analyzeDustSlot(engineCtx, itemSlot);
        analysis = result?.pieces?.[0]?.analysis || null;
        if (analysis) {
          if (state.cache.dust.size > 240) state.cache.dust.clear();
          state.cache.dust.set(cacheKey, analysis);
        }
      }
      if (analysis) {
        rows.push({
          avatar,
          profile: entry.profile,
          piece: avatar.artifacts[itemSlot],
          analysis,
          targetIndex: analysis.bestIndex ?? 0,
        });
      }
      dustProgress.set((i + 1) / tasks.length, `分析 ${i + 1}/${tasks.length} · ${label}`);
      await tick();
    }
    if (token !== state.recomputeToken) { dustProgress.hide(); return; }
    if (dustView === 'avatar') {
      rows.sort((a, b) => (b.analysis?.scorePerCost || 0) - (a.analysis?.scorePerCost || 0));
    } else {
      const selectedId = String(state.selectedAvatarId);
      rows.sort((a, b) => {
        const aSel = String(a.avatar.avatarId) === selectedId ? 1 : 0;
        const bSel = String(b.avatar.avatarId) === selectedId ? 1 : 0;
        if (aSel !== bSel) return bSel - aSel;
        return (b.analysis?.scorePerCost || 0) - (a.analysis?.scorePerCost || 0);
      });
    }
    state.dust = {
      status: 'ready',
      slot,
      rows,
      error: null,
      elapsedMs: performance.now() - started,
    };
    dustProgress.finish();
    renderDustCard();
  } catch (err) {
    if (token !== state.recomputeToken) return;
    state.dust = { status: 'error', slot, rows: [], error: err?.message || String(err), elapsedMs: null };
    dustProgress.hide();
    renderDustCard();
    toast(`启圣之尘分析失败：${err?.message || err}`, 'error', { duration: 6000 });
    console.error(err);
  }
}

function getTierCompare(row, activeCombo) {
  if (!row || !state.snapshot || !state.adapter) return null;
  const targetKeys = Array.isArray(activeCombo?.targets) ? activeCombo.targets.map(String) : [];
  const targetSig = targetKeys.slice().sort().join(',');
  const cacheKey = [
    row.avatar.avatarId,
    row.piece.slot,
    targetSig,
    hashString(JSON.stringify(row.profile)),
    hashString(JSON.stringify({ ...state.rules, dustTier: '*' })),
  ].join('|');
  const cached = state.cache.tierCompare.get(cacheKey);
  if (cached) return cached;

  const currentTier = state.rules.dustTier || 'normal';
  const tiers = ['normal', 'advanced', 'oracle'].map((tier) => {
    let matched = null;
    if (tier === currentTier && activeCombo) {
      matched = activeCombo;
    } else {
      try {
        const engineCtx = state.adapter.createContext({
          snapshot: state.snapshot,
          avatar: row.avatar,
          profile: row.profile,
          rules: { ...state.rules, dustTier: tier },
        });
        const res = state.adapter.analyzeDustSlot(engineCtx, row.piece.slot);
        const analysis = res?.pieces?.[0]?.analysis || null;
        const combos = Array.isArray(analysis?.combos) ? analysis.combos : (analysis ? [analysis] : []);
        matched = combos.find((c) => (c.targets || []).map(String).slice().sort().join(',') === targetSig)
          || combos[analysis?.bestIndex ?? 0]
          || analysis;
      } catch {
        matched = null;
      }
    }
    return {
      tier,
      label: DUST_TIER_LABELS[tier] || tier,
      k: DUST_TIER_K[tier] || 2,
      analysis: matched,
    };
  });

  if (state.cache.tierCompare.size > 120) state.cache.tierCompare.clear();
  state.cache.tierCompare.set(cacheKey, tiers);
  return tiers;
}

function scheduleDustRecompute(delay = 80) {
  if (!dustRecomputeDebounce) dustRecomputeDebounce = debounce(() => recomputeDust(), delay);
  else dustRecomputeDebounce.cancel();
  dustRecomputeDebounce();
}

/* ============================== 祝圣之霜求解 ============================== */

function synthSlotEntry() {
  const slot = state.activeSynthSlot;
  const entry = state.synth.bySlot[slot];
  if (!entry) return null;
  if (String(entry.avatarId) !== String(state.selectedAvatarId)) return null;
  return entry;
}

async function solveSynth(options = {}) {
  const { silent = false, force = false } = options;
  const avatar = selectedAvatar();
  const profile = currentProfile();
  if (!state.snapshot || !avatar || !profile) {
    toast('请先载入展柜数据并选择角色', 'warn');
    return;
  }
  const slot = state.activeSynthSlot;
  const existing = synthSlotEntry();
  if (!force && existing?.status === 'done' && !existing.stale) {
    if (!silent) toast('当前槽位已有求解结果', 'info');
    return;
  }
  let ctx;
  let combos;
  try {
    ctx = state.adapter.createContext({ snapshot: state.snapshot, avatar, profile, rules: state.rules });
    combos = state.adapter.listSynthCombos(ctx, slot) || [];
  } catch (err) {
    toast(`列出合成组合失败：${err?.message || err}`, 'error');
    return;
  }
  if (!combos.length) {
    state.synth.bySlot[slot] = {
      status: 'done', avatarId: String(avatar.avatarId), results: [], total: 0, error: null, stale: false,
    };
    renderSynthCard();
    toast('没有合法的合成组合：请检查主词条池和副词条权重', 'warn');
    return;
  }

  const token = ++state.synth.token;
  state.synth.bySlot[slot] = {
    status: 'running', avatarId: String(avatar.avatarId), results: [], total: combos.length, error: null, stale: false,
  };
  renderSynthCard();
  const progress = createCardProgress(els.cardSynth);
  progress.start(`求解 ${fmtSlot(slot)} · 0/${combos.length}`);
  pulseGlobalProgress(1200);
  const started = performance.now();
  const results = [];
  try {
    for (let i = 0; i < combos.length; i += 1) {
      if (token !== state.synth.token) { progress.hide(); return; }
      const combo = combos[i];
      try {
        const analysis = state.adapter.analyzeSynthCombo(ctx, slot, combo.mainKey, combo.targets);
        results.push({ combo, analysis });
      } catch (err) {
        console.warn('[synth] 组合分析失败', combo, err);
      }
      if (i % 3 === 0 || i === combos.length - 1) {
        progress.set((i + 1) / combos.length, `求解 ${i + 1}/${combos.length} · ${avatar.name}`);
        await tick();
      }
    }
    if (token !== state.synth.token) { progress.hide(); return; }
    results.sort((a, b) => (b.analysis?.scorePerCost || 0) - (a.analysis?.scorePerCost || 0)
      || (b.analysis?.win?.pWin || 0) - (a.analysis?.win?.pWin || 0)
      || (b.analysis?.delta?.ePositive || 0) - (a.analysis?.delta?.ePositive || 0));
    state.synth.bySlot[slot] = {
      status: 'done',
      avatarId: String(avatar.avatarId),
      results,
      total: combos.length,
      error: null,
      stale: false,
      elapsedMs: performance.now() - started,
    };
    progress.finish();
    renderSynthCard();
    if (!silent) toast(`祝圣之霜求解完成：${results.length} 组组合`, 'ok');
  } catch (err) {
    if (token !== state.synth.token) return;
    state.synth.bySlot[slot] = {
      status: 'error', avatarId: String(avatar.avatarId), results: [], total: combos.length,
      error: err?.message || String(err), stale: false,
    };
    progress.hide();
    renderSynthCard();
    toast(`祝圣之霜求解失败：${err?.message || err}`, 'error', { duration: 6000 });
    console.error(err);
  }
}

/* ============================== 全展柜榜单 ============================== */

async function solveRank(options = {}) {
  const { silent = false, force = false } = options;
  if (!state.snapshot || !state.snapshot.avatars.length) {
    toast('请先载入展柜数据', 'warn');
    return;
  }
  if (!force && state.rank.status === 'done' && !state.rank.stale) {
    if (!silent) toast('榜单已生成，切换尘埃 / 祝圣之霜查看', 'info');
    return;
  }
  // §C7 防重入：同一时间只允许一个榜单计算在跑
  if (state.rank.status === 'running' && !force) return;
  const token = ++state.rank.token;
  state.rank = { ...state.rank, status: 'running', token, error: null, stale: false };
  renderRankCard();
  const progress = createCardProgress(els.cardRank);
  const avatars = state.snapshot.avatars;
  const slots = SLOTS;
  const total = avatars.length * slots.length;
  const slowEngine = state.adapter?.mode === 'real';
  progress.start(`生成榜单 · 0/${total}${slowEngine ? '（真实引擎，按槽位分片计算）' : ''}`);
  pulseGlobalProgress(1500);
  const started = performance.now();
  const dust = [];
  const synth = [];
  const objective = state.rules.objective;
  let done = 0;
  try {
    for (const avatar of avatars) {
      if (token !== state.rank.token) { progress.hide(); return; }
      const entry = ensureEntry(avatar);
      if (!entry?.profile) continue;
      const ctx = state.adapter.createContext({
        snapshot: state.snapshot, avatar, profile: entry.profile, rules: state.rules,
      });
      for (const slot of slots) {
        if (token !== state.rank.token) { progress.hide(); return; }
        // 每个槽位计算前先让出事件循环，进度条与按钮状态才能持续更新
        progress.set(done / total, `生成榜单 ${Math.min(done + 1, total)}/${total} · ${avatar.name} · ${fmtSlot(slot)}…`);
        await nextFrame();
        if (token !== state.rank.token) { progress.hide(); return; }
        const entries = state.adapter.rankSlotEntries(ctx, slot);
        if (entries?.dust) dust.push(entries.dust);
        if (entries?.synth) synth.push(entries.synth);
        done += 1;
        progress.set(done / total, `生成榜单 ${done}/${total} · ${avatar.name} · ${fmtSlot(slot)}`);
        await tick();
      }
      // 角色之间再让一帧，避免长任务把界面锁死
      await nextFrame();
    }
    if (token !== state.rank.token) { progress.hide(); return; }
    const sortFn = (a, b) => (b.analysis?.scorePerCost || 0) - (a.analysis?.scorePerCost || 0)
      || (b.analysis?.win?.pWin || 0) - (a.analysis?.win?.pWin || 0)
      || (b.analysis?.delta?.ePositive || 0) - (a.analysis?.delta?.ePositive || 0);
    dust.sort(sortFn);
    synth.sort(sortFn);
    state.rank = {
      status: 'done',
      activeTab: state.rank.activeTab,
      data: { dust, synth },
      stale: false,
      token,
      elapsedMs: performance.now() - started,
    };
    progress.finish();
    renderRankCard();
    if (!silent) toast(`榜单已生成：尘埃 ${dust.length} 项 / 祝圣之霜 ${synth.length} 项`, 'ok');
  } catch (err) {
    if (token !== state.rank.token) return;
    state.rank = { ...state.rank, status: 'error', error: err?.message || String(err), stale: false };
    progress.hide();
    renderRankCard();
    toast(`榜单生成失败：${err?.message || err}`, 'error', { duration: 6000 });
    console.error(err);
  }
}

/* ============================== 详情 / 模态 ============================== */

function footerCloseButton(label = '关闭') {
  const wrap = el('div', 'modal-actions');
  const btn = el('button', 'act-btn primary');
  btn.type = 'button';
  btn.textContent = label;
  btn.addEventListener('click', () => closeModal());
  wrap.appendChild(btn);
  return wrap;
}

function openHelpModal() {
  const tpl = document.getElementById('tplHelp');
  if (!tpl) return;
  const body = tpl.content.firstElementChild.cloneNode(true);
  openModal({
    title: '帮助与模型说明',
    subtitle: '计算模型、指标口径与免责声明',
    body,
    footer: footerCloseButton('知道了'),
    size: 'lg',
  });
}

function openSettingsModal() {
  const tpl = document.getElementById('tplSettings');
  if (!tpl) return;
  const body = tpl.content.firstElementChild.cloneNode(true);
  const footer = el('div', 'modal-actions');
  const resetBtn = el('button', 'act-btn secondary');
  resetBtn.type = 'button';
  resetBtn.textContent = '恢复默认设置';
  const doneBtn = el('button', 'act-btn primary');
  doneBtn.type = 'button';
  doneBtn.textContent = '完成';
  footer.append(resetBtn, doneBtn);
  openModal({
    title: '设置',
    subtitle: '修改即时生效，并自动持久化到本机',
    body,
    footer,
    size: 'lg',
  });
  fillSettingsModalInfo();
  body.querySelector('#btnClearCharLibModal')?.addEventListener('click', () => clearLocalCharLib());
  doneBtn.addEventListener('click', () => closeModal());
  resetBtn.addEventListener('click', async () => {
    const ok = await confirmModal({
      title: '恢复默认设置',
      message: '将把启圣之尘档位、掉落基准、暴击截断、充能违规、排序口径与树脂常量全部恢复为默认值。角色流派配置不受影响。',
      confirmLabel: '恢复默认',
      danger: true,
    });
    if (!ok) return;
    state.rules = { ...state.constants.DEFAULT_RULES };
    syncRuleControls();
    renderSettingsCard();
    state.synth.bySlot = {};
    state.rank = { ...state.rank, status: 'idle', data: { dust: [], synth: [] }, stale: false };
    markAnalysisStale();
    renderSynthCard();
    renderRankCard();
    scheduleDustRecompute(0);
    schedulePersist();
    toast('已恢复默认求解设置', 'ok');
  });
  body.querySelector('#btnClearCache')?.addEventListener('click', () => {
    if (!bridge.isWebView) {
      toast('浏览器模式没有 Enka 磁盘缓存；桌面版会清理 %APPDATA% 下的缓存。', 'info');
      return;
    }
    bridge.clearCache();
    toast('已请求清理 Enka 磁盘缓存', 'ok');
  });
}

function openImportModal() {
  const tpl = document.getElementById('tplImport');
  if (!tpl) return;
  const body = tpl.content.firstElementChild.cloneNode(true);
  openModal({
    title: '导入 Enka JSON',
    subtitle: '粘贴接口响应，或从本地文件载入',
    body,
    size: 'md',
  });
  const textarea = body.querySelector('#importText');
  const errorBar = body.querySelector('#importError');
  const errorText = body.querySelector('#importErrorText');
  const showError = (message) => {
    if (!errorBar) return;
    errorBar.hidden = !message;
    if (message) errorText.textContent = message;
  };
  body.querySelector('#btnImportParse')?.addEventListener('click', () => {
    const text = textarea?.value?.trim();
    if (!text) { showError('请先粘贴 JSON 内容'); return; }
    let raw;
    try {
      raw = JSON.parse(text);
    } catch (err) {
      showError(`不是合法 JSON：${err?.message || err}`);
      return;
    }
    try {
      const snapshot = state.adapter.parseSnapshot(raw);
      closeModal();
      applySnapshot(snapshot, { source: 'paste' });
      toast('已解析并载入展柜数据', 'ok');
    } catch (err) {
      showError(err?.message || '解析快照失败');
    }
  });
  body.querySelector('#btnImportFile')?.addEventListener('click', async () => {
    closeModal();
    await openFileSnapshot();
  });
  body.querySelector('#btnImportDemo')?.addEventListener('click', async () => {
    closeModal();
    try {
      await loadDemo();
    } catch { /* toast 已提示 */ }
  });
  setTimeout(() => textarea?.focus(), 60);
}

function openDustDetail(key) {
  const row = (state.dust.rows || []).find((r) => `${r.avatar.avatarId}:${r.piece.slot}` === key);
  if (!row) return;
  const analysis = row.analysis;
  const combos = Array.isArray(analysis?.combos) ? analysis.combos : [analysis];
  const index = Number.isInteger(state.ui.dustCombo[key]) ? state.ui.dustCombo[key] : (analysis?.bestIndex ?? 0);
  const active = combos[index] || analysis;
  openModal({
    title: `${row.avatar.name} · ${fmtSlot(row.piece.slot)}`,
    subtitle: `${row.piece.setName || ''} · ${row.piece.mainKey} · 目标 ${(active?.targetLabels || []).join(' + ')}`,
    body: buildAnalysisDetail(active),
    footer: footerCloseButton('关闭'),
    size: 'md',
  });
}

function openRankDetail(item) {
  if (!item) return;
  const analysis = item.analysis;
  openModal({
    title: `${item.avatarName} · ${item.slotLabel || fmtSlot(item.slot)}`,
    subtitle: `${item.source === 'dust' ? '启圣之尘' : '祝圣之霜'} · ${item.mainLabel || ''}${item.subtitle ? ` · ${item.subtitle}` : ''}`,
    body: buildAnalysisDetail(analysis),
    footer: footerCloseButton('关闭'),
    size: 'md',
  });
}

/* ============================== 场景（截图 / 调试钩子） ============================== */

function findScrollParent(node) {
  let parent = node?.parentElement || null;
  while (parent) {
    const style = window.getComputedStyle(parent);
    if (/(auto|scroll)/.test(style.overflowY) && parent.scrollHeight > parent.clientHeight + 4) return parent;
    parent = parent.parentElement;
  }
  return null;
}

function setRightView(viewName, { scrollReset = true } = {}) {
  const next = ['all', 'dust', 'synth', 'rank'].includes(viewName) ? viewName : 'all';
  if (state.ui.rightView === next) return;
  state.ui.rightView = next;
  renderRightNav();
  if (scrollReset) {
    const right = document.getElementById('colRight');
    if (right) right.scrollTop = 0;
  }
  schedulePersist();
}

async function copyTextToClipboard(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    await navigator.clipboard.writeText(text);
    return;
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.left = '-9999px';
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  ta.remove();
}

async function copySummary(kind) {
  if (!state.snapshot) return;
  const uid = state.snapshot.uid || state.lastUid || '--';
  const tierLabel = `${DUST_TIER_LABELS[state.rules.dustTier] || '常规'}(k=${DUST_TIER_K[state.rules.dustTier] || 2})`;
  const lines = [];

  if (kind === 'dust') {
    const rows = state.dust?.rows || [];
    if (!rows.length) { toast('暂无可复制的启圣之尘结果', 'warn'); return; }
    const scope = state.ui.dustView === 'avatar'
      ? `${selectedAvatar()?.name || '当前角色'} · 全身 5 件`
      : fmtSlot(state.activeSlot);
    lines.push(`### 祝圣工坊 · 启圣之尘寻优（${scope} · ${tierLabel} · UID ${uid}）`);
    for (const row of rows) {
      const combos = Array.isArray(row.analysis?.combos) ? row.analysis.combos : [row.analysis];
      const active = combos[state.ui.dustCombo[`${row.avatar.avatarId}:${row.piece.slot}`] ?? row.analysis?.bestIndex ?? 0] || row.analysis;
      const targets = (active?.targetLabels || []).join(' + ') || '—';
      lines.push(`- **${row.avatar.name} · ${fmtSlot(row.piece.slot)}**（${row.piece.setName || ''} · ${fmtMain(row.piece.mainKey, row.piece.mainValue)}）：锁定 **${targets}** | 胜率 ${fmtWin(active?.win?.pWin)} | 期望 ${fmtDeltaValue(active?.delta?.ePositive, active?.mode)} | 省树脂 ${fmtNum(active?.resin?.savedPerCost, 0)}/尘`);
    }
  } else if (kind === 'synth') {
    const entry = synthSlotEntry();
    const results = entry?.results || [];
    if (!results.length) { toast('暂无可复制的祝圣之霜结果', 'warn'); return; }
    const avatar = selectedAvatar();
    lines.push(`### 祝圣工坊 · 祝圣之霜寻优（${avatar?.name || ''} · ${fmtSlot(state.activeSynthSlot)} · UID ${uid}）`);
    for (const item of results.slice(0, 6)) {
      const a = item.analysis;
      const targets = (item.targetLabels || a?.targetLabels || []).join(' + ');
      lines.push(`- **${item.mainLabel || a?.mainLabel || ''} + ${targets}**：胜率 ${fmtWin(a?.win?.pWin)} | 期望 ${fmtDeltaValue(a?.delta?.ePositive, a?.mode)} | 省树脂 ${fmtNum(a?.resin?.savedPerCost, 0)}/霜`);
    }
  } else if (kind === 'rank') {
    const tab = state.rank.activeTab === 'synth' ? 'synth' : 'dust';
    const items = state.rank.data?.[tab] || [];
    if (!items.length) { toast('暂无可复制的全展柜榜单', 'warn'); return; }
    lines.push(`### 祝圣工坊 · 全展柜${tab === 'dust' ? '启圣之尘' : '祝圣之霜'}榜单（UID ${uid}）`);
    items.slice(0, 10).forEach((item, idx) => {
      const a = item.analysis;
      lines.push(`${idx + 1}. **${item.avatarName} · ${item.slotLabel || fmtSlot(item.slot)}**（${item.mainLabel || ''} · ${item.subtitle || ''}）：胜率 ${fmtWin(a?.win?.pWin)} | 期望 ${fmtDeltaValue(a?.delta?.ePositive, a?.mode)} | 省树脂 ${fmtNum(a?.resin?.savedPerCost, 0)}/成本`);
    });
  }

  try {
    await copyTextToClipboard(lines.join('\n'));
    toast('已复制决策摘要到剪贴板', 'ok');
  } catch (err) {
    toast(`复制失败：${err?.message || err}`, 'error');
  }
}

function scrollToCard(tab) {
  if (['dust', 'synth', 'rank'].includes(tab) && state.ui.rightView !== 'all' && state.ui.rightView !== tab) {
    state.ui.rightView = 'all';
    renderRightNav();
  }
  const id = CARD_BY_TAB[tab];
  const card = id ? document.getElementById(id) : null;
  if (!card) return;
  const apply = () => {
    const scroller = findScrollParent(card);
    if (!scroller) {
      card.scrollIntoView({ behavior: 'auto', block: 'start' });
      return;
    }
    const navOffset = scroller.id === 'colRight' && els.rightNav && !els.rightNav.hidden
      ? els.rightNav.offsetHeight + 10
      : 0;
    const delta = card.getBoundingClientRect().top - scroller.getBoundingClientRect().top - navOffset;
    scroller.scrollTop += delta;
  };
  apply();
  requestAnimationFrame(apply);
  setTimeout(apply, 140);
}

function resetToEmpty() {
  state.snapshot = null;
  state.data = { status: 'idle', error: null, errorDismissed: false, source: null };
  state.selectedAvatarId = null;
  state.avatarProfiles = {};
  state.cache.dust.clear();
  state.cache.tierCompare.clear();
  state.ui.dataCollapsed = false;
  state.dust = { status: 'idle', slot: state.activeSlot, rows: [], error: null, elapsedMs: null };
  state.synth = { bySlot: {}, token: state.synth.token + 1 };
  state.rank = { status: 'idle', activeTab: state.rank.activeTab, data: { dust: [], synth: [] }, stale: false, token: state.rank.token + 1 };
  renderAll();
  if (els.uidInput) els.uidInput.value = state.lastUid || '';
  const left = document.getElementById('colLeft');
  const right = document.getElementById('colRight');
  if (left) left.scrollTop = 0;
  if (right) right.scrollTop = 0;
}

async function ensureDemoLoaded() {
  if (state.snapshot) return;
  await loadDemo({ silent: true });
  if (!state.snapshot) throw new Error('示例数据未载入');
}

const sceneInFlight = new Map();

/** 场景切换：同一个场景并发调用（URL 参数 + 截图工具）时复用同一次执行 */
function applyScene(rawName) {
  const name = String(rawName || '').trim();
  if (!name) return Promise.resolve();
  if (sceneInFlight.has(name)) return sceneInFlight.get(name);
  const promise = doApplyScene(name).finally(() => sceneInFlight.delete(name));
  sceneInFlight.set(name, promise);
  return promise;
}

function showOnboarding() {
  if (!els.onboardingOverlay) return;
  if (els.onboardingError) els.onboardingError.hidden = true;
  if (els.onboardingBrowserHint) els.onboardingBrowserHint.hidden = bridge.isWebView;
  if (els.onboardingUidInput && state.lastUid && !els.onboardingUidInput.value) {
    els.onboardingUidInput.value = state.lastUid;
  }
  els.onboardingOverlay.hidden = false;
  setTimeout(() => {
    try { els.onboardingUidInput?.focus({ preventScroll: true }); } catch { /* ignore */ }
  }, 40);
}

function hideOnboarding({ markDone = true, persist = true } = {}) {
  if (markDone) state.ui.onboardingDone = true;
  if (els.onboardingOverlay) els.onboardingOverlay.hidden = true;
  if (markDone && persist) schedulePersist();
}

async function handleOnboardingFetch() {
  const uid = String(els.onboardingUidInput?.value || '').trim();
  if (!/^\d{9,10}$/.test(uid)) {
    if (els.onboardingError && els.onboardingErrorText) {
      els.onboardingErrorText.textContent = 'UID 格式不正确：请输入 9~10 位纯数字原神 UID（例如 618285856）。';
      els.onboardingError.hidden = false;
    }
    try { els.onboardingUidInput?.focus({ preventScroll: true }); } catch { /* ignore */ }
    return;
  }
  if (!bridge.isWebView) {
    if (els.onboardingError && els.onboardingErrorText) {
      els.onboardingErrorText.textContent = '浏览器预览模式受 CORS 限制无法直连 Enka.Network，请点击下方「先看内置示例」或「粘贴 / 导入 JSON」。';
      els.onboardingError.hidden = false;
    }
    return;
  }
  if (els.onboardingError) els.onboardingError.hidden = true;
  setBusy(els.btnOnboardingFetch, true, '拉取中…');
  try {
    await fetchUid(uid);
    if (!state.snapshot && state.data.status === 'error' && els.onboardingError && els.onboardingErrorText) {
      els.onboardingErrorText.textContent = state.data.error || '拉取展柜失败，请确认游戏内展柜已公开';
      els.onboardingError.hidden = false;
    }
  } finally {
    setBusy(els.btnOnboardingFetch, false);
  }
}

async function doApplyScene(rawName) {
  const name = String(rawName || '').trim();
  if (!name) return;
  closeModal();
  // 截图/调试场景：给滚动容器补底部留白，保证任意卡片都能滚到顶部再截图
  document.body.classList.add('scene-shot');
  const base = name.split(':')[0];
  state.ui.rightView = 'all';
  if (base === 'data') state.ui.dataCollapsed = false;
  if (base === 'onboarding') {
    resetToEmpty();
    showOnboarding();
    await nextFrame();
    return;
  }
  hideOnboarding({ markDone: false, persist: false });
  try {
    if (base !== 'empty') await ensureDemoLoaded();
    // 先把启圣之尘卡片分析稳定下来（它会改变右侧卡片高度，影响后面的滚动定位）
    if (base !== 'empty' && state.snapshot) await recomputeDust();
  } catch (err) {
    toast(`场景数据准备失败：${err?.message || err}`, 'error');
  }
  renderDataCard();
  renderRightNav();

  try {
    switch (base) {
      case 'empty':
        resetToEmpty();
        break;
      case 'data':
        scrollToCard('data');
        break;
      case 'dust':
      case 'detail': {
        const first = state.snapshot?.avatars?.[0];
        if (first && String(state.selectedAvatarId) !== String(first.avatarId)) {
          state.selectedAvatarId = String(first.avatarId);
          ensureEntry(first);
          state.cache.dust.clear();
          renderProfileCard({ full: true });
          renderDustCard();
          renderRankCard();
        }
        await recomputeDust();
        const row = (state.dust.rows || [])[0];
        if (row) {
          const key = `${row.avatar.avatarId}:${row.piece.slot}`;
          state.ui.expandedDust = key;
          state.ui.dustCombo[key] = row.analysis?.bestIndex ?? 0;
          renderDustCard();
        }
        scrollToCard('dust');
        break;
      }
      case 'synth': {
        await solveSynth({ silent: true });
        scrollToCard('synth');
        break;
      }
      case 'rank': {
        await solveRank({ silent: true });
        scrollToCard('rank');
        break;
      }
      case 'settings':
        openSettingsModal();
        break;
      case 'import':
        openImportModal();
        break;
      case 'help':
        openHelpModal();
        break;
      default:
        break;
    }
  } catch (err) {
    console.warn('[applyScene]', name, err);
    toast(`场景切换失败：${err?.message || err}`, 'error');
  }
  await nextFrame();
}

/* ============================== 事件绑定 ============================== */

function bindStaticEvents() {
  // 顶栏
  els.btnTheme?.addEventListener('click', () => {
    setTheme(state.theme !== 'dark');
  });
  els.btnRefresh?.addEventListener('click', handleRefresh);
  els.btnSettings?.addEventListener('click', openSettingsModal);
  els.btnHelp?.addEventListener('click', openHelpModal);
  els.btnMin?.addEventListener('click', () => bridge.minimize());
  els.btnMax?.addEventListener('click', () => bridge.toggleMaximize());
  els.btnClose?.addEventListener('click', () => bridge.close());
  els.btnOpenHelp2?.addEventListener('click', openHelpModal);
  els.btnAdvancedSettings?.addEventListener('click', openSettingsModal);

  // 顶栏拖动（鼠标 + 触屏/笔）、双击最大化与窗口八方向边缘缩放
  windowFrame = initWindowFrame({ bridge, topbar: els.topbar });
  bridge.onMessage((msg) => {
    if (msg?.type === 'windowState') {
      state.windowMaximized = Boolean(msg.maximized);
      windowFrame?.setMaximized?.(state.windowMaximized);
      renderMaximizeIcon();
    }
  });

  // 01 数据接入折叠与历史 UID
  els.btnToggleDataCard?.addEventListener('click', () => {
    state.ui.dataCollapsed = !state.ui.dataCollapsed;
    renderDataCard();
  });
  els.uidHistoryRow?.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-recent-uid]');
    if (!chip) return;
    const uid = chip.dataset.recentUid;
    if (els.uidInput) els.uidInput.value = uid;
    if (bridge.isWebView) fetchUid(uid);
  });

  // 右栏吸顶视图切换与复制摘要
  els.rightNav?.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-view]');
    if (btn) setRightView(btn.dataset.view);
  });
  els.dustViewSeg?.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-value]');
    if (!btn) return;
    const next = btn.dataset.value === 'avatar' ? 'avatar' : 'slot';
    if (state.ui.dustView === next) return;
    state.ui.dustView = next;
    state.ui.expandedDust = null;
    renderDustCard();
    recomputeDust();
    schedulePersist();
  });
  els.btnCopyDust?.addEventListener('click', () => copySummary('dust'));
  els.btnCopySynth?.addEventListener('click', () => copySummary('synth'));
  els.btnCopyRank?.addEventListener('click', () => copySummary('rank'));

  // 新用户 UID 引导页
  els.btnOnboardingFetch?.addEventListener('click', () => handleOnboardingFetch());
  els.onboardingUidInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      handleOnboardingFetch();
    }
  });
  els.btnOnboardingDemo?.addEventListener('click', () => {
    loadDemo().catch(() => {});
  });
  els.btnOnboardingImport?.addEventListener('click', () => {
    hideOnboarding({ markDone: true });
    openImportModal();
  });
  els.btnOnboardingSkip?.addEventListener('click', () => {
    hideOnboarding({ markDone: true });
  });

  // 01 数据接入
  els.btnFetchUid?.addEventListener('click', () => fetchUid(els.uidInput?.value));
  els.uidInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      fetchUid(els.uidInput.value);
    }
  });
  els.btnDemo?.addEventListener('click', () => loadDemo().catch(() => {}));
  els.btnPaste?.addEventListener('click', openImportModal);
  els.btnOpenFile?.addEventListener('click', () => openFileSnapshot());
  els.btnDataHelp?.addEventListener('click', openHelpModal);
  els.btnDataErrorClose?.addEventListener('click', () => {
    state.data = { ...state.data, errorDismissed: true };
    renderDataCard();
  });
  els.btnDataRetry?.addEventListener('click', () => handleRefresh());

  // 本地角色库
  els.btnClearCharLib?.addEventListener('click', () => clearLocalCharLib());

  // 左栏拖拽分隔线
  bindColumnResizer();

  // 权重默认只显示 >0：展开/收起 + 输入框失焦后重新收敛
  els.btnToggleWeights?.addEventListener('click', () => {
    state.ui.showAllWeights = !state.ui.showAllWeights;
    applyWeightVisibility();
  });
  els.weightGrid?.addEventListener('focusout', () => {
    setTimeout(() => applyWeightVisibility(), 0);
  });

  // 02 角色与流派
  els.charList?.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-avatar-id]');
    if (chip) selectAvatar(chip.dataset.avatarId);
  });
  els.profileSelect?.addEventListener('change', () => {
    const value = els.profileSelect.value;
    if (value === 'custom') return;
    applyPreset(value);
  });
  els.archetypeSelect?.addEventListener('change', () => {
    if (els.archetypeSelect.value === 'infer') {
      applyPreset('infer');
      return;
    }
    applyArchetype(els.archetypeSelect.value);
  });
  els.btnInferProfile?.addEventListener('click', () => applyPreset('infer'));
  els.btnResetWeights?.addEventListener('click', resetWeights);
  els.mainsPool?.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-main-key]');
    if (chip) toggleMain(chip.dataset.mainSlot, chip.dataset.mainKey);
  });
  els.foldBuffsHead?.addEventListener('click', () => {
    const expanded = els.foldBuffsHead.getAttribute('aria-expanded') === 'true';
    els.foldBuffsHead.setAttribute('aria-expanded', expanded ? 'false' : 'true');
    els.foldBuffs?.classList.toggle('open', !expanded);
    els.foldBuffsBody.hidden = expanded;
  });
  els.btnAddThreshold?.addEventListener('click', () => {
    const profile = currentProfile();
    if (!profile) return;
    const list = Array.isArray(profile.thresholds) ? profile.thresholds : [];
    if (list.length >= 3) {
      toast('最多设置 3 条阈值线段', 'warn');
      return;
    }
    list.push({ stat: 'atk', T: 2000, wPre: 1, wPost: 0.5 });
    profile.thresholds = list;
    renderThresholds();
    mutateProfile(() => {});
  });
  els.thresholdList?.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-threshold-remove]');
    if (!btn) return;
    const index = Number(btn.dataset.thresholdRemove);
    const profile = currentProfile();
    if (!profile || !Array.isArray(profile.thresholds)) return;
    profile.thresholds.splice(index, 1);
    renderThresholds();
    mutateProfile(() => {});
  });
  els.thresholdList?.addEventListener('change', (event) => handleThresholdInput(event.target));
  els.thresholdList?.addEventListener('input', (event) => {
    if (event.target.tagName === 'INPUT') handleThresholdInput(event.target);
  });

  // 槽位 tabs
  els.dustSlots?.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-slot]');
    if (!btn) return;
    const slot = btn.dataset.slot;
    if (slot === state.activeSlot) return;
    state.activeSlot = slot;
    state.ui.expandedDust = null;
    state.dust = { status: 'idle', slot, rows: [], error: null, elapsedMs: null };
    renderDustCard();
    recomputeDust();
    schedulePersist();
  });
  els.synthSlots?.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-slot]');
    if (!btn) return;
    const slot = btn.dataset.slot;
    if (slot === state.activeSynthSlot) return;
    state.activeSynthSlot = slot;
    state.ui.expandedSynth = null;
    renderSynthCard();
    schedulePersist();
  });

  // 04 尘埃列表
  els.dustList?.addEventListener('click', (event) => {
    const comboRow = event.target.closest('[data-combo-index]');
    if (comboRow) {
      const rowEl = comboRow.closest('[data-dust-key]');
      if (rowEl) {
        const key = rowEl.dataset.dustKey;
        state.ui.dustCombo[key] = Number(comboRow.dataset.comboIndex);
        renderDustCard();
      }
      return;
    }
    const action = event.target.closest('[data-action]');
    if (action) {
      const key = action.dataset.dustKey;
      if (action.dataset.action === 'view-dust-detail') openDustDetail(key);
      else if (action.dataset.action === 'set-dust-tier') {
        const tier = action.dataset.tier;
        if (tier && tier !== state.rules.dustTier) {
          applyRuleChange('dustTier', tier);
          toast(`已切换保底档位：${DUST_TIER_LABELS[tier] || tier}`, 'info');
        }
      }
      else if (action.dataset.action === 'apply-dust') {
        const row = (state.dust.rows || []).find((r) => `${r.avatar.avatarId}:${r.piece.slot}` === key);
        const analysis = row?.analysis;
        const combos = Array.isArray(analysis?.combos) ? analysis.combos : [analysis];
        const active = combos[state.ui.dustCombo[key] ?? analysis?.bestIndex ?? 0] || analysis;
        toast(`已记录方案：${(active?.targetLabels || []).join(' + ') || '最优组合'}（仅作规划提示，不会修改游戏内圣遗物）`, 'ok', { duration: 5000 });
      }
      return;
    }
    const head = event.target.closest('[data-dust-head]');
    if (head) {
      const key = head.dataset.dustHead;
      state.ui.expandedDust = state.ui.expandedDust === key ? null : key;
      renderDustCard();
    }
  });
  els.dustList?.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const head = event.target.closest('[data-dust-head]');
    if (!head) return;
    event.preventDefault();
    const key = head.dataset.dustHead;
    state.ui.expandedDust = state.ui.expandedDust === key ? null : key;
    renderDustCard();
  });

  // 05 祝圣之霜
  els.btnSolveSynth?.addEventListener('click', () => solveSynth());
  els.synthList?.addEventListener('click', (event) => {
    const head = event.target.closest('[data-synth-head]');
    if (!head) return;
    const key = head.dataset.synthHead;
    state.ui.expandedSynth = state.ui.expandedSynth === key ? null : key;
    renderSynthCard();
  });
  els.synthList?.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const head = event.target.closest('[data-synth-head]');
    if (!head) return;
    event.preventDefault();
    state.ui.expandedSynth = state.ui.expandedSynth === head.dataset.synthHead ? null : head.dataset.synthHead;
    renderSynthCard();
  });

  // 06 榜单
  els.btnSolveRank?.addEventListener('click', () => solveRank());
  els.rankTabs?.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-value]');
    if (!btn) return;
    if (state.rank.activeTab === btn.dataset.value) return;
    state.rank = { ...state.rank, activeTab: btn.dataset.value };
    renderRankCard();
    schedulePersist();
  });
  els.rankList?.addEventListener('click', (event) => {
    const row = event.target.closest('[data-rank-index]');
    if (!row) return;
    const tab = row.dataset.rankTab || state.rank.activeTab;
    const index = Number(row.dataset.rankIndex);
    const item = state.rank.data?.[tab]?.[index];
    openRankDetail(item);
  });

  // 空态按钮
  document.addEventListener('click', (event) => {
    const empty = event.target.closest('[data-empty-action]');
    if (empty) handleEmptyAction(empty.dataset.emptyAction);
  });

  // 规则控件（设置卡片 / 设置模态 / 角色卡片里的 erMode 等）
  document.addEventListener('click', (event) => {
    const profileSwitch = event.target.closest('button[role="switch"][data-profile]');
    if (profileSwitch) {
      const path = profileSwitch.dataset.profile;
      const next = profileSwitch.getAttribute('aria-checked') !== 'true';
      mutateProfile((profile) => setPath(profile, path, next));
      return;
    }
    const seg = event.target.closest('.seg-group[data-rule]');
    if (seg) {
      const btn = event.target.closest('.seg-btn');
      if (!btn) return;
      const key = seg.dataset.rule;
      const raw = btn.dataset.value;
      const current = state.rules[key];
      const type = seg.dataset.type;
      const value = type === 'number' || typeof current === 'number' ? Number(raw) : raw;
      applyRuleChange(key, value);
      return;
    }
    const profileSeg = event.target.closest('.seg-group[data-profile]');
    if (profileSeg) {
      const btn = event.target.closest('.seg-btn');
      if (!btn) return;
      const path = profileSeg.dataset.profile;
      mutateProfile((profile) => setPath(profile, path, btn.dataset.value));
      return;
    }
    const sw = event.target.closest('button[role="switch"][data-rule]');
    if (sw) {
      const key = sw.dataset.rule;
      const next = sw.getAttribute('aria-checked') !== 'true';
      applyRuleChange(key, next);
    }
  });

  // 规则输入（数字 / 下拉）
  document.addEventListener('input', (event) => {
    const target = event.target;
    if (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA') return;
    if (target.dataset.rule) { handleRuleInput(target); return; }
    if (target.dataset.profile) handleProfileInput(target);
  });
  document.addEventListener('change', (event) => {
    const target = event.target;
    if (target.tagName === 'SELECT' && target.dataset.rule) handleRuleInput(target);
    else if (target.tagName === 'SELECT' && target.dataset.profile) handleProfileInput(target);
  });

  // 键盘：F5 刷新
  window.addEventListener('keydown', (event) => {
    if (event.key === 'F5' || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'r')) {
      event.preventDefault();
      handleRefresh();
    }
  });
}

/* ---------- 左栏宽度拖拽（迭代 2 §C2） ---------- */

function bindColumnResizer() {
  const handle = els.colResizer;
  if (!handle) return;
  let dragging = false;
  let startX = 0;
  let startW = 0;

  const finish = () => {
    if (!dragging) return;
    dragging = false;
    handle.classList.remove('dragging');
    document.body.classList.remove('col-resizing');
    schedulePersist();
  };

  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    dragging = true;
    startX = event.clientX;
    startW = state.leftWidth;
    try { handle.setPointerCapture(event.pointerId); } catch { /* ignore */ }
    handle.classList.add('dragging');
    document.body.classList.add('col-resizing');
    event.preventDefault();
  });
  window.addEventListener('pointermove', (event) => {
    if (!dragging) return;
    state.leftWidth = clamp(startW + (event.clientX - startX), 320, 520);
    applyLeftWidth();
    event.preventDefault();
  }, { passive: false });
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);

  handle.addEventListener('dblclick', () => {
    state.leftWidth = 372;
    applyLeftWidth();
    schedulePersist();
    toast('左栏宽度已复位', 'info');
  });

  handle.addEventListener('keydown', (event) => {
    const step = event.shiftKey ? 40 : 16;
    if (event.key === 'ArrowLeft') state.leftWidth = clamp(state.leftWidth - step, 320, 520);
    else if (event.key === 'ArrowRight') state.leftWidth = clamp(state.leftWidth + step, 320, 520);
    else if (event.key === 'Home') state.leftWidth = 372;
    else return;
    event.preventDefault();
    applyLeftWidth();
    schedulePersist();
  });
}

/* ---------- Enka 本地角色库（迭代 2 §C6） ---------- */

function refreshCharLibStats(uid = state.snapshot?.uid || state.lastUid) {
  state.charLibStats = charLibStats(uid);
  return state.charLibStats;
}

function clearLocalCharLib() {
  const uid = state.snapshot?.uid || state.lastUid;
  if (!uid) {
    toast('当前没有可清理的 UID', 'warn');
    return;
  }
  const stats = charLibStats(uid);
  if (!stats.count) {
    toast(`UID ${uid} 的本地角色库为空`, 'info');
    return;
  }
  const ok = clearCharLib(uid);
  state.charLibStats = charLibStats(uid);
  state.data = { ...state.data, libCount: 0 };
  renderDataCard();
  fillSettingsModalInfo();
  toast(ok ? `已清空 UID ${uid} 的本地角色库（${stats.count} 名角色）` : '清空本地角色库失败', ok ? 'ok' : 'error');
}

function setPath(obj, path, value) {
  const keys = String(path).split('.');
  let cursor = obj;
  for (let i = 0; i < keys.length - 1; i += 1) {
    if (cursor[keys[i]] == null || typeof cursor[keys[i]] !== 'object') cursor[keys[i]] = {};
    cursor = cursor[keys[i]];
  }
  cursor[keys[keys.length - 1]] = value;
}

function readScaledNumber(target) {
  const raw = Number(target.value);
  if (!Number.isFinite(raw)) return undefined;
  const scale = Number(target.dataset.scale);
  return scale ? raw / scale : raw;
}

function handleRuleInput(target) {
  const key = target.dataset.rule;
  if (!key) return;
  let value;
  if (target.tagName === 'SELECT') value = target.value;
  else {
    value = readScaledNumber(target);
    if (value === undefined) return;
  }
  applyRuleChange(key, value);
}

function applyRuleChange(key, value) {
  if (value === undefined) return;
  if (typeof value === 'number' && !Number.isFinite(value)) return;
  if (state.rules[key] === value) {
    syncRuleControls();
    return;
  }
  state.rules = { ...state.rules, [key]: value };
  state.cache.tierCompare.clear();
  for (const entry of Object.values(state.synth.bySlot)) {
    if (entry?.status === 'done') entry.stale = true;
  }
  if (state.rank.status === 'done') state.rank.stale = true;
  syncRuleControls();
  renderSettingsCard();
  scheduleAnalysisRefresh();
  scheduleDustRecompute();
  schedulePersist();
}

function handleProfileInput(target) {
  const path = target.dataset.profile;
  if (!path) return;
  const profile = currentProfile();
  if (!profile) return;
  let value;
  if (target.tagName === 'SELECT') value = target.value;
  else if (target.type === 'number') {
    value = readScaledNumber(target);
    if (value === undefined) return;
  } else value = target.value;
  if (getPath(profile, path) === value) return;
  setPath(profile, path, value);
  const entry = currentEntry();
  if (entry) { entry.source = 'custom'; entry.presetIndex = -1; }
  if (els.profileSelect) els.profileSelect.value = 'custom';
  markAnalysisStale();
  if (path !== 'notes') scheduleDustRecompute();
  schedulePersist();
}

function handleThresholdInput(target) {
  const field = target.dataset.thresholdField;
  if (!field) return;
  const row = target.closest('[data-threshold-index]');
  if (!row) return;
  const index = Number(row.dataset.thresholdIndex);
  const profile = currentProfile();
  const item = profile?.thresholds?.[index];
  if (!item) return;
  if (field === 'stat') item.stat = target.value;
  else {
    const value = Number(target.value);
    if (!Number.isFinite(value)) return;
    item[field] = value;
  }
  mutateProfile(() => {});
}

function handleEmptyAction(action) {
  switch (action) {
    case 'demo':
      loadDemo().catch(() => {});
      break;
    case 'paste':
      openImportModal();
      break;
    case 'open-file':
      openFileSnapshot();
      break;
    case 'focus-data':
      scrollToCard('data');
      els.cardData?.classList.add('flash');
      setTimeout(() => els.cardData?.classList.remove('flash'), 900);
      break;
    case 'solve-synth':
      solveSynth();
      break;
    case 'solve-rank':
      solveRank();
      break;
    case 'recompute-dust':
      recomputeDust();
      break;
    default:
      break;
  }
}

function handleRefresh() {
  els.btnRefresh?.classList.remove('spinning');
  void els.btnRefresh?.offsetWidth;
  els.btnRefresh?.classList.add('spinning');
  setTimeout(() => els.btnRefresh?.classList.remove('spinning'), 650);
  if (bridge.isWebView && state.lastUid) {
    fetchUid(state.lastUid, { auto: true });
    return;
  }
  if (state.snapshot) {
    loadDemo({ silent: true })
      .then(() => toast('已重新载入示例数据', 'ok'))
      .catch(() => {});
    return;
  }
  toast('浏览器模式无法拉取 UID：请加载示例、粘贴 JSON 或打开文件。', 'warn', { duration: 5000 });
}

/* ============================== 视觉辅助 ============================== */

// 空态按钮的 data-empty-action 已经由 render.js 写入；这里补一个高亮样式钩子。
const style = document.createElement('style');
style.textContent = '.widget-card.flash { box-shadow: 0 0 0 2px var(--accent-soft), var(--shadow-card-hover); }';
document.head.appendChild(style);

/* 把内部状态暴露给调试（截图工具/hand 检查用，不影响功能） */
window.__ui = {
  get state() { return state; },
  get adapter() { return state.adapter; },
  applyScene,
  recomputeDust,
  solveSynth,
  solveRank,
  renderAll,
};
