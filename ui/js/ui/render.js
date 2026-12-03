// ui/js/ui/render.js — 只做渲染：根据 state 生成 / 增量更新 DOM。
// 事件全部通过 data-* 属性交给 app.js 的委托处理，这里不写业务逻辑。

import {
  el, clear, setText, icon, iconHtml, statusPill, emptyState, skeletonRows,
  renderHistogram, statChip, statBlock,
} from './components.js';
import {
  fmtPct, fmtNum, fmtResin, fmtWin, fmtScore, fmtV, fmtDeltaValue, fmtMain,
  fmtMainValue, fmtSubValue, fmtSlot, fmtAgo, fmtTtl, fmtDuration,
  elemColor, elemLabel, archetypeLabel, OBJECTIVE_LABELS, DUST_TIER_K, DUST_TIER_LABELS,
  MAIN_IS_PCT, SUBSTAT_LABELS, SLOT_LABELS, clamp,
} from './format.js';
import { createIcon, avatarFallback, relicFallback } from './images.js';

const MAIN_SHORT = {
  hpFlat: '生命', atkFlat: '攻击', defFlat: '防御',
  hpPct: '生命%', atkPct: '攻击%', defPct: '防御%',
  er: '充能', em: '精通', cr: '暴击', cd: '爆伤', heal: '治疗',
  physicalDmg: '物伤', pyroDmg: '火伤', electroDmg: '雷伤', hydroDmg: '水伤',
  dendroDmg: '草伤', anemoDmg: '风伤', geoDmg: '岩伤', cryoDmg: '冰伤',
};

const SLOT_MAINS_FALLBACK = {
  sands: ['hpPct', 'atkPct', 'defPct', 'er', 'em'],
  goblet: ['hpPct', 'atkPct', 'defPct', 'pyroDmg', 'electroDmg', 'hydroDmg', 'dendroDmg', 'anemoDmg', 'geoDmg', 'cryoDmg', 'physicalDmg', 'em'],
  circlet: ['hpPct', 'atkPct', 'defPct', 'cr', 'cd', 'heal', 'em'],
};

// 版本号唯一来源：index.html 里 #appVersion 的初始文本，避免多处手改不一致
const APP_VERSION = (document.getElementById('appVersion')?.textContent || 'v1.1').trim();

let ctx = null;

export function initRender(view) {
  ctx = view;
}

/** 首次 / 全量渲染 */
export function renderAll() {
  renderThemeIcon();
  renderMaximizeIcon();
  renderTopbar();
  renderRightNav();
  renderDataCard();
  renderProfileCard({ full: true });
  renderSettingsCard();
  renderDustCard();
  renderSynthCard();
  renderRankCard();
}

/* ------------------------------- 小工具 ------------------------------- */

function setStatus(host, kind, text) {
  if (!host) return;
  clear(host);
  if (text) host.appendChild(statusPill(kind, text));
}

export function isUsablePiece(avatar, slot) {
  const piece = avatar?.artifacts?.[slot];
  return Boolean(piece && piece.rarity === 5 && piece.level === 20);
}

function selectedAvatar() {
  const { state } = ctx;
  if (!state.snapshot) return null;
  return state.snapshot.avatars.find((a) => String(a.avatarId) === String(state.selectedAvatarId)) || null;
}

function currentEntry() {
  const { state } = ctx;
  if (!state.selectedAvatarId) return null;
  return state.avatarProfiles[String(state.selectedAvatarId)] || null;
}

function currentProfile() {
  return currentEntry()?.profile || null;
}

/** 引擎部分版本不返回 analysis.cost，这里按部位与类型兜底 */
function costOf(analysis) {
  if (Number.isFinite(analysis?.cost)) return analysis.cost;
  const slot = analysis?.slot;
  const defs = ctx.state.constants?.SLOT_DEFS?.[slot];
  if (analysis?.kind === 'synth') return defs?.synthCost ?? 1;
  return defs?.dustCost ?? 1;
}

function sourcePillText() {
  const { state } = ctx;
  const data = state.data;
  if (!state.snapshot) return '未连接';
  if (data.source === 'demo') return '内置示例';
  if (data.source === 'uid') return 'Enka 在线';
  if (data.source === 'file') return '本地文件';
  if (data.source === 'paste') return '粘贴导入';
  if (state.adapter?.mode === 'mock') return '演示数据';
  return '已连接';
}

function avatarById(id) {
  const { state } = ctx;
  return state.snapshot?.avatars.find((a) => String(a.avatarId) === String(id)) || null;
}

function mainLabelShort(key) {
  return MAIN_SHORT[key] || SUBSTAT_LABELS[key] || key;
}

function mainTargetText(analysis) {
  if (!analysis) return '—';
  if (analysis.mainLabel) return analysis.mainLabel;
  if (analysis.mainKey) return MAIN_SHORT[analysis.mainKey] || analysis.mainKey;
  return '—';
}

function targetText(analysis) {
  if (!analysis) return '—';
  if (Array.isArray(analysis.targetLabels) && analysis.targetLabels.length) return analysis.targetLabels.join(' + ');
  return (analysis.targets || []).map((k) => SUBSTAT_LABELS[k] || k).join(' + ');
}

function substatRollCount(sub) {
  return Array.isArray(sub?.rolls) ? sub.rolls.length : 0;
}

function riskChips(analysis) {
  const row = el('div', 'risk-row');
  const risk = analysis?.risk || {};
  const crDown = Number(risk.crDown) || 0;
  const erBreak = Number(risk.erBreak) || 0;
  const dmgDown = Number(risk.dmgDown) || 0;
  const add = (label, value, inverse = false) => {
    const n = Number(value) || 0;
    const cls = n <= 0.0001 ? 'ok' : (inverse ? 'danger' : (n > 0.2 ? 'warn' : ''));
    const chip = el('span', `risk-chip ${cls}`.trim());
    chip.appendChild(document.createTextNode(`${label} `));
    chip.appendChild(el('b', null, fmtPct(n, 1)));
    row.appendChild(chip);
  };
  add('暴击率下降', crDown, true);
  add('充能破线', erBreak, true);
  add('总体倒退', dmgDown, true);
  return row;
}

function detailGrid(analysis, objective) {
  const grid = el('div', 'detail-grid');
  const add = (label, value, cls = '') => {
    const block = el('div', 'detail-stat');
    block.appendChild(el('span', 'detail-stat-label', label));
    block.appendChild(el('span', `detail-stat-value ${cls}`.trim(), value));
    grid.appendChild(block);
  };
  if (!analysis) return grid;
  add('胜率', fmtWin(analysis.win?.pWin), (analysis.win?.pWin || 0) >= 0.5 ? 'ok' : '');
  add('正收益期望', fmtDeltaValue(analysis.delta?.ePositive, analysis.mode), 'accent');
  add('期望净提升', fmtDeltaValue(analysis.delta?.eNet, analysis.mode), (analysis.delta?.eNet || 0) >= 0 ? 'ok' : 'warn');
  add('P50', fmtV(analysis.stats?.p50, analysis.mode));
  add('P90', fmtV(analysis.stats?.p90, analysis.mode));
  add('省树脂', fmtResin(analysis.resin?.saved), 'ok');
  add('省树脂/成本', fmtNum(analysis.resin?.savedPerCost, 0));
  add('评分', fmtScore(analysis, objective));
  return grid;
}

/* ------------------------------- 顶栏 ------------------------------- */

export function renderThemeIcon() {
  const { state, els } = ctx;
  const dark = state.theme === 'dark';
  els.btnTheme.innerHTML = iconHtml(dark ? 'sun' : 'moon');
  els.btnTheme.title = dark ? '切换到浅色模式' : '切换到深色模式';
  els.btnTheme.setAttribute('aria-label', dark ? '切换到浅色模式' : '切换到深色模式');
}

export function renderMaximizeIcon() {
  const { state, els } = ctx;
  if (!els.btnMax) return;
  const max = Boolean(state.windowMaximized);
  els.btnMax.innerHTML = iconHtml(max ? 'restore' : 'maximize');
  const label = max ? '还原窗口' : '最大化';
  els.btnMax.title = label;
  els.btnMax.setAttribute('aria-label', label);
}

export function renderRightNav() {
  const { state, els } = ctx;
  const view = state.ui?.rightView || 'all';
  if (els.rightNav) {
    for (const btn of els.rightNav.querySelectorAll('.right-nav-btn')) {
      const on = btn.dataset.view === view;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    }
  }
  if (els.cardDust) els.cardDust.hidden = !(view === 'all' || view === 'dust');
  if (els.cardSynth) els.cardSynth.hidden = !(view === 'all' || view === 'synth');
  if (els.cardRank) els.cardRank.hidden = !(view === 'all' || view === 'rank');

  const dustCount = state.snapshot ? (state.dust?.rows?.length || 0) : 0;
  if (els.navBadgeDust) {
    els.navBadgeDust.hidden = dustCount === 0;
    if (dustCount > 0) setText(els.navBadgeDust, String(dustCount));
  }

  const se = synthEntry();
  const synthCount = se?.status === 'done' ? (se.results?.length || 0) : 0;
  if (els.navBadgeSynth) {
    els.navBadgeSynth.hidden = synthCount === 0;
    if (synthCount > 0) setText(els.navBadgeSynth, String(synthCount));
  }

  const rk = state.rank;
  const rankCount = rk?.status === 'done' ? ((rk.data?.[rk.activeTab] || []).length) : 0;
  if (els.navBadgeRank) {
    els.navBadgeRank.hidden = rankCount === 0;
    if (rankCount > 0) setText(els.navBadgeRank, String(rankCount));
  }
}

export function renderTopbar() {
  const { state, els } = ctx;
  const snap = state.snapshot;
  let kind = 'off';
  let text = '未连接';
  if (state.data.status === 'loading') {
    kind = 'partial';
    text = '载入中…';
  } else if (state.data.status === 'error') {
    kind = 'error';
    text = '加载失败';
  } else if (snap) {
    if (state.adapter?.mode === 'mock') {
      kind = 'partial';
      text = '演示数据';
    } else {
      kind = 'on';
      text = '已连接';
    }
  }
  els.pillStatus.className = `meta-pill ${kind}`;
  setText(els.pillStatusText, text);
  setText(els.pillUid, snap ? `UID ${snap.uid || '--'}` : (state.lastUid ? `UID ${state.lastUid}` : 'UID --'));
  setText(els.pillTtl, snap
    ? (state.data.source === 'demo' ? '示例数据' : fmtTtl(snap.ttl, snap.fetchedAt))
    : '缓存 --');
  setText(els.pillChars, snap ? `${snap.avatars.length} 角色` : '0 角色');
  setText(els.appVersion, state.adapter?.mode === 'mock' ? `${APP_VERSION} · demo` : APP_VERSION);
}

/* ------------------------------- 01 数据接入 ------------------------------- */

export function renderDataCard() {
  const { state, els, bridge } = ctx;
  const snap = state.snapshot;
  const data = state.data;

  const collapsed = Boolean(snap && state.ui?.dataCollapsed);
  els.cardData?.classList.toggle('collapsed', collapsed);
  if (els.btnToggleDataCard) {
    els.btnToggleDataCard.hidden = !snap;
    setText(els.btnToggleDataCard, collapsed ? '展开' : '收起');
    els.btnToggleDataCard.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  }

  let kind = 'off';
  let text = '未连接';
  if (data.status === 'loading') {
    kind = 'partial';
    text = '载入中';
  } else if (data.status === 'error') {
    kind = 'error';
    text = '加载失败';
  } else if (snap) {
    kind = state.adapter?.mode === 'mock' ? 'partial' : 'on';
    text = state.adapter?.mode === 'mock' ? '演示模式' : '已载入';
  }
  setStatus(els.dataStatus, kind, text);

  if (data.status === 'loading') {
    setText(els.dataPrimary, '正在载入展柜数据…');
  } else if (snap) {
    setText(els.dataPrimary, `${snap.nickname || '旅行者'} · Lv.${snap.level || '--'}`);
  } else {
    setText(els.dataPrimary, '尚未载入展柜数据');
  }

  // 附加信息
  clear(els.dataExtras);
  const extras = [];
  if (snap) {
    extras.push(`UID ${snap.uid || '--'} · 世界等级 ${snap.worldLevel || '--'} · ${snap.avatars.length} 名角色`);
    extras.push(`获取于 ${fmtAgo(snap.fetchedAt)}${snap.cached ? ' · 命中缓存' : ''} · ${state.adapter?.mode === 'mock' ? '内置演示数据' : 'Enka.Network'}`);
  } else if (data.status === 'idle') {
    extras.push('支持 UID 拉取、内置示例、粘贴 JSON、打开本地文件');
  }
  if (data.status === 'error' && data.error && !data.errorDismissed) {
    /* 错误走下方 error-bar */
  }
  els.dataExtras.hidden = extras.length === 0;
  for (const line of extras) els.dataExtras.appendChild(el('div', null, line));

  // 统计胶囊
  clear(els.dataStats);
  if (snap) {
    els.dataStats.hidden = false;
    els.dataStats.appendChild(statChip('', sourcePillText(), state.adapter?.mode === 'mock' ? 'warn' : 'accent'));
    els.dataStats.appendChild(statChip('', state.adapter?.mode === 'mock' ? '演示引擎' : '真实引擎'));
    const ttlLeft = Number(snap.ttl) - (Date.now() - Number(snap.fetchedAt)) / 1000;
    if (state.data.source === 'demo') {
      els.dataStats.appendChild(statChip('', '离线示例', 'accent'));
    } else if (snap.stale) {
      els.dataStats.appendChild(statChip('', '离线回退缓存', 'warn'));
    } else {
      els.dataStats.appendChild(statChip('', ttlLeft > 0 ? '缓存有效' : '缓存过期', ttlLeft > 0 ? 'ok' : 'warn'));
    }
    const showcaseCount = Number.isFinite(state.data.showcaseCount) ? state.data.showcaseCount : snap.avatars.length;
    const libCount = Number(state.charLibStats?.count) || 0;
    if (libCount > 0 && state.data.source === 'uid') {
      els.dataStats.appendChild(statChip('展柜', `${showcaseCount} · 本地库 ${libCount}`, 'accent'));
    } else {
      els.dataStats.appendChild(statChip('展柜', String(showcaseCount)));
    }
  } else {
    els.dataStats.hidden = true;
  }

  // Enka 本地增量角色库
  const libCount = Number(state.charLibStats?.count) || 0;
  if (els.charLibRow) {
    const showLib = libCount > 0;
    els.charLibRow.hidden = !showLib;
    if (showLib) {
      setText(els.charLibInfo, `本地角色库 · ${libCount} 名${state.lastUid ? ` · UID ${state.lastUid}` : ''}`);
      if (els.btnClearCharLib) els.btnClearCharLib.disabled = false;
    }
  }

  // 历史 UID 快捷切换
  if (els.uidHistoryRow) {
    const list = Array.isArray(state.recentUids) ? state.recentUids : [];
    clear(els.uidHistoryRow);
    els.uidHistoryRow.hidden = list.length === 0;
    if (list.length > 0) {
      els.uidHistoryRow.appendChild(el('span', 'uid-history-label', '最近'));
      for (const uid of list) {
        const chip = el('button', 'uid-chip', uid);
        chip.type = 'button';
        chip.dataset.recentUid = uid;
        chip.title = `点击拉取 UID ${uid}`;
        els.uidHistoryRow.appendChild(chip);
      }
    }
  }

  setText(els.dataMetaText, snap
    ? (state.data.source === 'demo'
      ? `内置示例 · 获取于 ${fmtAgo(snap.fetchedAt)}`
      : `${fmtTtl(snap.ttl, snap.fetchedAt)} · ${snap.ttl ? `TTL ${Math.round(snap.ttl)}s` : ''}`)
    : '等待载入数据');
  setText(els.dataSourcePill, sourcePillText());

  // 错误条
  const showError = Boolean(data.error && data.errorDismissed !== true);
  els.dataError.hidden = !showError;
  if (showError) setText(els.dataErrorText, data.error);

  // UID 输入
  if (document.activeElement !== els.uidInput) {
    const uid = snap?.uid || state.lastUid || '';
    if (els.uidInput.value !== String(uid)) els.uidInput.value = String(uid);
  }

  setText(
    els.dataHint,
    bridge.isWebView
      ? '桌面版：输入 UID 直接拉取，按 Enka 返回的 ttl 缓存；也可以导入 JSON 离线分析。'
      : '浏览器模式：仅支持示例 / 粘贴 / 文件导入；桌面版可直接拉取 UID。'
  );
}

/* ------------------------------- 02 角色与流派 ------------------------------- */

export function renderProfileCard(options = {}) {
  const { state, els } = ctx;
  const full = options.full !== false;
  const snap = state.snapshot;
  const profile = currentProfile();
  const entry = currentEntry();

  if (!snap || !profile) {
    els.profileName = null;
    setStatus(els.profileStatus, 'off', '待载入');
    els.profileEmpty.hidden = false;
    els.profileContent.hidden = true;
    return;
  }

  els.profileEmpty.hidden = true;
  els.profileContent.hidden = false;

  const source = entry?.source || 'preset';
  let kind = 'on';
  let text = '预设';
  if (source === 'inferred') { kind = 'partial'; text = '面板反推'; } else if (source === 'custom') { kind = 'on'; text = '自定义'; }
  setStatus(els.profileStatus, kind, text);

  if (full) {
    renderCharList();
    renderProfileSelect();
    renderArchetypeSelect();
    renderMainsPool();
    renderThresholds();
  }

  // 值同步（不重建输入控件，避免打断输入）
  syncProfileControls();
  applyWeightVisibility();
  renderSetBonusDetected();
  if (els.profileNotes && document.activeElement !== els.profileNotes) {
    els.profileNotes.value = profile.notes || '';
  }
  if (els.archetypeSelect) els.archetypeSelect.value = profile.archetype || 'atkDamage';
}

/** 只显示权重 > 0 的词条；展开状态存在 UI state，不进 C# 持久化 */
export function applyWeightVisibility() {
  const { state, els } = ctx;
  const profile = currentProfile();
  const grid = els.weightGrid;
  if (!grid || !profile) return;
  const showAll = Boolean(state.ui.showAllWeights);
  let visible = 0;
  let total = 0;
  for (const item of grid.querySelectorAll('.weight-item')) {
    const input = item.querySelector('[data-profile^="weights."]');
    if (!input) continue;
    total += 1;
    const key = input.dataset.profile.slice('weights.'.length);
    const value = Number(profile.weights?.[key]) || 0;
    const focused = document.activeElement === input;
    const hidden = !showAll && !(value > 0) && !focused;
    item.classList.toggle('weight-hidden', hidden);
    if (!hidden) visible += 1;
  }
  if (els.btnToggleWeights) {
    els.btnToggleWeights.textContent = showAll ? '收起（只看 >0）' : `展开全部 ${total || 10} 项`;
    els.btnToggleWeights.setAttribute('aria-expanded', showAll ? 'true' : 'false');
  }
  if (els.weightVisibleHint) {
    els.weightVisibleHint.textContent = showAll ? `已显示全部 ${total || 10} 项` : `显示 ${visible} 项（权重 > 0）`;
  }
}

function formatBonusBuffs(buffs) {
  if (!buffs || typeof buffs !== 'object') return '';
  const defs = [
    ['cr', '暴击率', true], ['cd', '暴击伤害', true], ['atkPct', '攻击力', true],
    ['hpPct', '生命值', true], ['defPct', '防御力', true], ['em', '元素精通', false],
    ['er', '元素充能效率', true], ['dmg', '伤害加成', true],
  ];
  const parts = [];
  for (const [key, label, isPct] of defs) {
    const value = Number(buffs[key]) || 0;
    if (!value) continue;
    parts.push(`${label} ${value >= 0 ? '+' : ''}${isPct ? `${(value * 100).toFixed(0)}%` : value.toFixed(0)}`);
  }
  return parts.join(' · ');
}

/** 4 件套检测结果（C5）：引擎未就绪时安静降级为空 */
export function renderSetBonusDetected() {
  const { state, els } = ctx;
  const host = els.setBonusDetected;
  if (!host) return;
  clear(host);
  const avatar = selectedAvatar();
  const profile = currentProfile();
  if (!avatar || !profile) return;
  let result = { enabled: profile.autoSetBonus !== false, detected: [], buffs: {} };
  try {
    if (typeof state.adapter?.describeSetBonus === 'function') {
      const res = state.adapter.describeSetBonus(avatar, profile);
      if (res && typeof res === 'object') {
        result = {
          enabled: res.enabled !== false,
          detected: Array.isArray(res.detected) ? res.detected : [],
          buffs: res.buffs || {},
        };
      }
    }
  } catch (err) {
    console.warn('[setBonus] describeSetBonus 不可用，已降级', err);
  }
  host.classList.toggle('disabled', result.enabled === false);
  if (!result.detected.length) {
    const hint = result.enabled === false
      ? '已关闭自动 4 件套加成'
      : '未检测到白名单 4 件套（2 件套已含在 Enka 面板）';
    host.appendChild(el('span', 'set-bonus-empty', hint));
    return;
  }
  for (const item of result.detected) {
    const line = el('div', 'set-bonus-item');
    const name = el('b', null, `${item.setName || '套装'} ${item.count || 4}件`);
    line.appendChild(name);
    const buffText = item.desc || formatBonusBuffs(item.buffs);
    line.appendChild(document.createTextNode(buffText ? ` · ${buffText}` : ' · 已计入'));
    host.appendChild(line);
  }
  if (result.enabled === false) {
    host.appendChild(el('span', 'set-bonus-empty', '开关已关闭，以上加成未计入估值'));
  }
}

function renderCharList() {
  const { state, els } = ctx;
  clear(els.charList);
  if (!state.snapshot) return;
  for (const avatar of state.snapshot.avatars) {
    const id = String(avatar.avatarId);
    const chip = el('button', 'char-chip');
    chip.type = 'button';
    chip.dataset.avatarId = id;
    chip.setAttribute('role', 'option');
    const active = id === String(state.selectedAvatarId);
    chip.classList.toggle('active', active);
    chip.setAttribute('aria-selected', active ? 'true' : 'false');
    chip.appendChild(createIcon({
      icon: avatar.icon,
      fallback: avatarFallback(avatar.element, elemColor(avatar.element)),
      className: 'avatar-slot',
      alt: avatar.name || '',
    }));
    const textCol = el('span', 'char-text');
    textCol.appendChild(el('span', 'char-name', avatar.name || `角色 ${avatar.avatarId}`));
    textCol.appendChild(el('span', 'char-lv', `Lv.${avatar.level || '--'}`));
    chip.appendChild(textCol);
    chip.title = `${avatar.name} · ${elemLabel(avatar.element)}元素 · Lv.${avatar.level || '--'}`;
    els.charList.appendChild(chip);
  }
  requestAnimationFrame(() => {
    if (!els.charList) return;
    const scrollable = els.charList.scrollHeight > els.charList.clientHeight + 2;
    els.charList.classList.toggle('no-fade', !scrollable);
  });
}

function renderProfileSelect() {
  const { state, els } = ctx;
  const entry = currentEntry();
  if (!entry) return;
  clear(els.profileSelect);
  const customOption = el('option', null, '当前配置（手动调整）');
  customOption.value = 'custom';
  els.profileSelect.appendChild(customOption);
  entry.presets.forEach((item, index) => {
    const prefix = item.source === 'preset' ? '预设' : '反推';
    const conf = item.source === 'inferred' ? ` · ${Math.round((item.confidence || 0.5) * 100)}%` : '';
    const option = el('option', null, `${prefix} · ${item.profile?.name || '流派'}${conf}`);
    option.value = String(index);
    els.profileSelect.appendChild(option);
  });
  const value = entry.source === 'custom' ? 'custom' : String(entry.presetIndex ?? 0);
  els.profileSelect.value = value;
}

function renderArchetypeSelect() {
  const { state, els } = ctx;
  const constants = state.constants || {};
  clear(els.archetypeSelect);
  const list = Array.isArray(constants.ARCHETYPES) && constants.ARCHETYPES.length
    ? constants.ARCHETYPES
    : Object.keys(constants.ARCHETYPE_DEFAULTS || {}).map((key) => ({ key, label: key }));
  for (const item of list) {
    const option = el('option', null, item.label || archetypeLabel(item.key));
    option.value = item.key;
    els.archetypeSelect.appendChild(option);
  }
  // 「5 类模板 + 反推」：反推选项交给 app 处理
  const inferOption = el('option', null, '面板反推 · 自动识别');
  inferOption.value = 'infer';
  els.archetypeSelect.appendChild(inferOption);
}

export function renderMainsPool() {
  const { state, els } = ctx;
  const profile = currentProfile();
  if (!profile) return;
  const constants = state.constants || {};
  const slots = [['sands', els.mainsSands], ['goblet', els.mainsGoblet], ['circlet', els.mainsCirclet]];
  for (const [slot, host] of slots) {
    if (!host) continue;
    clear(host);
    const def = constants.SLOT_DEFS?.[slot] || {};
    const allowed = Array.isArray(def.mains) && def.mains.length ? def.mains : (SLOT_MAINS_FALLBACK[slot] || []);
    const chosen = Array.isArray(profile.mains?.[slot]) ? profile.mains[slot] : [];
    for (const key of allowed) {
      const chip = el('button', `main-chip${chosen.includes(key) ? ' active' : ''}`);
      chip.type = 'button';
      chip.dataset.mainSlot = slot;
      chip.dataset.mainKey = key;
      chip.textContent = mainLabelShort(key);
      chip.title = `${fmtSlot(slot)} · ${MAIN_IS_PCT[key] ? '百分比主词条' : '固定值主词条'}`;
      chip.setAttribute('aria-pressed', chosen.includes(key) ? 'true' : 'false');
      host.appendChild(chip);
    }
  }
}

export function renderThresholds() {
  const { state, els } = ctx;
  const profile = currentProfile();
  if (!profile || !els.thresholdList) return;
  clear(els.thresholdList);
  const list = Array.isArray(profile.thresholds) ? profile.thresholds : [];
  if (!list.length) {
    els.thresholdList.appendChild(el('div', 'threshold-empty', '未设置阈值线段：默认超出部分不降权。'));
    return;
  }
  const statOptions = [
    ['hp', '生命'], ['atk', '攻击'], ['def', '防御'], ['em', '精通'],
  ];
  list.forEach((t, index) => {
    const row = el('div', 'threshold-row');
    row.dataset.thresholdIndex = String(index);
    const select = el('select', 'select');
    select.dataset.thresholdField = 'stat';
    select.setAttribute('aria-label', '阈值属性');
    for (const [key, label] of statOptions) {
      const option = el('option', null, label);
      option.value = key;
      select.appendChild(option);
    }
    select.value = t.stat || 'atk';
    row.appendChild(select);

    const mkInput = (field, value, step, min, max, aria) => {
      const input = el('input', 'num-input');
      input.type = 'number';
      input.dataset.thresholdField = field;
      input.value = String(value);
      input.step = String(step);
      input.min = String(min);
      input.max = String(max);
      input.setAttribute('aria-label', aria);
      return input;
    };
    row.appendChild(mkInput('T', t.T ?? 0, 100, 0, 999999, '阈值'));
    row.appendChild(mkInput('wPre', t.wPre ?? 1, 0.05, 0, 1, '达标前权重'));
    row.appendChild(mkInput('wPost', t.wPost ?? 0.5, 0.05, 0, 1, '超出权重'));

    const remove = el('button', 'mini-x');
    remove.type = 'button';
    remove.dataset.thresholdRemove = String(index);
    remove.setAttribute('aria-label', '删除阈值');
    remove.innerHTML = iconHtml('close');
    row.appendChild(remove);
    els.thresholdList.appendChild(row);
  });
}

export function syncProfileControls() {
  const { state } = ctx;
  const profile = currentProfile();
  if (!profile) return;
  for (const node of document.querySelectorAll('[data-profile]')) {
    const path = node.dataset.profile;
    const value = getPath(profile, path);
    if (node.getAttribute('role') === 'switch') {
      node.setAttribute('aria-checked', value === false ? 'false' : 'true');
      continue;
    }
    if (node.classList.contains('seg-group')) {
      for (const btn of node.querySelectorAll('.seg-btn')) {
        const on = String(btn.dataset.value) === String(value);
        btn.classList.toggle('active', on);
        btn.setAttribute('aria-checked', on ? 'true' : 'false');
      }
      continue;
    }
    if (node.tagName === 'SELECT') {
      if (document.activeElement !== node) node.value = value == null ? '' : String(value);
      continue;
    }
    if (node.tagName === 'INPUT') {
      if (document.activeElement === node) continue;
      const scale = Number(node.dataset.scale);
      let display = value;
      if (scale) display = Number((Number(value) * scale).toFixed(4));
      if (node.type === 'number') node.value = Number.isFinite(display) ? String(display) : '';
      else node.value = display == null ? '' : String(display);
    }
  }
}

function getPath(obj, path) {
  return String(path).split('.').reduce((acc, key) => (acc == null ? undefined : acc[key]), obj);
}

export function syncRuleControls() {
  const { state } = ctx;
  const rules = state.rules || {};
  for (const node of document.querySelectorAll('[data-rule]')) {
    const key = node.dataset.rule;
    const value = rules[key];
    if (node.getAttribute('role') === 'switch') {
      node.setAttribute('aria-checked', value ? 'true' : 'false');
      continue;
    }
    if (node.classList.contains('seg-group')) {
      for (const btn of node.querySelectorAll('.seg-btn')) {
        const on = String(btn.dataset.value) === String(value);
        btn.classList.toggle('active', on);
        btn.setAttribute('aria-checked', on ? 'true' : 'false');
      }
      continue;
    }
    if (node.tagName === 'SELECT') {
      if (document.activeElement !== node) node.value = value == null ? '' : String(value);
      continue;
    }
    if (node.tagName === 'INPUT') {
      if (document.activeElement === node) continue;
      const scale = Number(node.dataset.scale);
      let display = value;
      if (scale) display = Number((Number(value) * scale).toFixed(4));
      if (node.type === 'number') node.value = Number.isFinite(display) ? String(display) : '';
      else node.value = display == null ? '' : String(display);
    }
  }
}

/* ------------------------------- 03 求解设置 ------------------------------- */

export function renderSettingsCard() {
  const { state, els } = ctx;
  const constants = state.constants || {};
  const defaults = constants.DEFAULT_RULES || {};
  const keys = ['dustTier', 'dropInitial4Prob', 'crCap', 'erMode', 'objective'];
  const customized = keys.some((key) => JSON.stringify(state.rules[key]) !== JSON.stringify(defaults[key]));
  setStatus(els.settingsStatus, customized ? 'partial' : 'on', customized ? '已调整' : '默认');

  if (els.dataVersion) setText(els.dataVersion, String(state.adapter?.meta?.version || '—'));
  if (els.engineModeText) {
    setText(els.engineModeText, state.adapter?.mode === 'real' ? '真实引擎' : '演示引擎');
    els.engineModeText.title = state.adapter?.mode === 'real'
      ? 'ui/js/engine 已加载，计算使用真实精确分布引擎'
      : '引擎或静态数据未就绪，当前使用 mock/mock-engine.js 的演示结果';
  }
  syncRuleControls();
}

/* ------------------------------- 槽位 tabs ------------------------------- */

function buildSlotTabs(host, { active, ariaLabel, countFor }) {
  if (!host) return;
  clear(host);
  host.setAttribute('aria-label', ariaLabel);
  const slots = ['flower', 'plume', 'sands', 'goblet', 'circlet'];
  for (const slot of slots) {
    const btn = el('button', `slot-tab${slot === active ? ' active' : ''}`);
    btn.type = 'button';
    btn.dataset.slot = slot;
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', slot === active ? 'true' : 'false');
    btn.appendChild(el('span', null, fmtSlot(slot)));
    const count = countFor ? countFor(slot) : null;
    if (count != null) btn.appendChild(el('span', 'slot-count', String(count)));
    host.appendChild(btn);
  }
}

/* ------------------------------- 04 启圣之尘 ------------------------------- */

export function renderDustCard() {
  const { state, els } = ctx;
  const snap = state.snapshot;
  const dust = state.dust || { status: 'idle', slot: state.activeSlot, rows: [] };
  const slot = state.activeSlot || 'flower';
  const dustView = state.ui?.dustView === 'avatar' ? 'avatar' : 'slot';
  const selected = selectedAvatar();

  if (els.dustViewSeg) {
    for (const btn of els.dustViewSeg.querySelectorAll('.seg-btn')) {
      const on = btn.dataset.value === dustView;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    }
  }
  if (els.btnCopyDust) {
    els.btnCopyDust.disabled = !(snap && dust.rows?.length);
  }

  let kind = 'off';
  let text = '待载入';
  if (!snap) {
    kind = 'off'; text = '待载入';
  } else if (dust.status === 'loading') {
    kind = 'partial'; text = '计算中';
  } else if (dust.status === 'error') {
    kind = 'error'; text = '分析失败';
  } else if (dust.rows?.length) {
    kind = 'on'; text = `${dust.rows.length} 件 · 已分析`;
  } else {
    kind = 'off'; text = '暂无数据';
  }
  setStatus(els.dustStatus, kind, text);
  renderRightNav();

  if (els.dustSlots) {
    els.dustSlots.hidden = dustView === 'avatar';
    if (dustView !== 'avatar') {
      buildSlotTabs(els.dustSlots, {
        active: slot,
        ariaLabel: '启圣之尘部位',
        countFor: (s) => (snap ? snap.avatars.filter((a) => isUsablePiece(a, s)).length : null),
      });
    }
  }

  clear(els.dustInfoStats);
  if (snap && selected) {
    setText(
      els.dustInfoPrimary,
      dustView === 'avatar'
        ? `${selected.name} · 全身 ${dust.rows?.length || 0} 件可重塑圣遗物（按收益排序）`
        : `${selected.name} · ${fmtSlot(slot)} · 自动寻优 6 种二词条组合`
    );
    const cost = dustView === 'avatar'
      ? '1~2'
      : String(state.constants?.SLOT_DEFS?.[slot]?.dustCost ?? 1);
    els.dustInfoStats.appendChild(statChip('档位', DUST_TIER_LABELS[state.rules.dustTier] || '常规'));
    els.dustInfoStats.appendChild(statChip('保底', `k=${DUST_TIER_K[state.rules.dustTier] || 2}`));
    els.dustInfoStats.appendChild(statChip('消耗', `${cost} 尘`));
    if (dust.status === 'ready' && Number.isFinite(dust.elapsedMs)) {
      els.dustInfoStats.appendChild(statChip('耗时', `${Math.round(dust.elapsedMs)} ms`));
    }
  } else {
    setText(els.dustInfoPrimary, snap ? '当前角色没有可分析的槽位' : '载入数据后自动分析当前槽位');
  }
  els.dustInfo.hidden = false;

  clear(els.dustList);
  if (!snap) {
    els.dustList.appendChild(emptyState({
      iconName: 'gem',
      title: '还没有展柜数据',
      desc: '在左侧 01 卡片拉取 UID，或加载内置示例 / 粘贴 Enka JSON，载入后会自动分析。',
      actions: [
        { label: '加载示例', icon: 'database', variant: 'primary', onClick: null },
        { label: '粘贴 JSON', icon: 'clipboard', variant: 'secondary', onClick: null },
      ],
    }));
    // 空态按钮统一挂 data-empty-action，交给 app 处理
    wireEmptyActions(els.dustList);
    return;
  }
  if (dust.status === 'loading' && !(dust.rows || []).length) {
    els.dustList.appendChild(skeletonRows(2, 3));
    return;
  }
  if (dust.status === 'error') {
    els.dustList.appendChild(emptyState({
      iconName: 'alert',
      title: '分析失败',
      desc: dust.error || '引擎返回了错误，请检查流派配置后重试。',
      actions: [{ label: '重新分析', icon: 'refresh', variant: 'secondary' }],
    }));
    wireEmptyActions(els.dustList);
    return;
  }
  if (!(dust.rows || []).length) {
    els.dustList.appendChild(emptyState({
      iconName: 'gem',
      title: `当前槽位（${fmtSlot(slot)}）没有可分析的 +20 五星圣遗物`,
      desc: '切换上方部位查看其它槽位，或载入含该部位的展柜数据。',
      compact: true,
    }));
    return;
  }

  for (const row of dust.rows) els.dustList.appendChild(buildDustRow(row));
}

function wireEmptyActions(root) {
  const buttons = root.querySelectorAll('.empty-actions .act-btn');
  buttons.forEach((btn) => {
    const label = btn.textContent || '';
    if (/示例/.test(label)) btn.dataset.emptyAction = 'demo';
    else if (/粘贴/.test(label)) btn.dataset.emptyAction = 'paste';
    else if (/文件/.test(label)) btn.dataset.emptyAction = 'open-file';
    else if (/重新分析/.test(label)) btn.dataset.emptyAction = 'recompute-dust';
    else if (/重新求解|开始求解/.test(label)) btn.dataset.emptyAction = 'solve-synth';
    else if (/重新生成|生成榜单/.test(label)) btn.dataset.emptyAction = 'solve-rank';
    else if (/数据接入|展柜/.test(label)) btn.dataset.emptyAction = 'focus-data';
    else btn.dataset.emptyAction = 'focus-data';
  });
}

function buildDustRow(row) {
  const { state } = ctx;
  const key = `${row.avatar.avatarId}:${row.piece.slot}`;
  const analysis = row.analysis;
  const combos = Array.isArray(analysis?.combos) ? analysis.combos : (analysis ? [analysis] : []);
  const best = combos[analysis?.bestIndex ?? 0] || combos[0] || analysis;
  const selectedCombo = Number.isInteger(state.ui.dustCombo[key]) ? state.ui.dustCombo[key] : (analysis?.bestIndex ?? 0);
  const active = combos[selectedCombo] || best;
  const expanded = state.ui.expandedDust === key;

  const rowEl = el('div', `art-row${expanded ? ' expanded' : ''}`);
  rowEl.dataset.dustKey = key;

  const head = el('div', 'art-head');
  head.dataset.dustHead = key;
  head.setAttribute('role', 'button');
  head.setAttribute('tabindex', '0');
  head.setAttribute('aria-expanded', expanded ? 'true' : 'false');

  const main = el('div', 'art-main');
  const line1 = el('div', 'art-line1');
  const dustView = state.ui?.dustView === 'avatar' ? 'avatar' : 'slot';
  if (dustView === 'avatar') {
    line1.appendChild(el('span', 'dust-slot-pill', fmtSlot(row.piece.slot)));
  } else if (state.snapshot && state.snapshot.avatars.length > 1) {
    const avatarTag = el('span', 'art-avatar');
    avatarTag.appendChild(createIcon({
      icon: row.avatar.icon,
      fallback: avatarFallback(row.avatar.element, elemColor(row.avatar.element)),
      className: 'avatar-slot',
      alt: row.avatar.name || '',
    }));
    avatarTag.appendChild(document.createTextNode(row.avatar.name));
    line1.appendChild(avatarTag);
  }
  line1.appendChild(createIcon({
    icon: row.piece.icon,
    fallback: relicFallback(row.piece.setName),
    className: 'relic-slot',
    alt: row.piece.setName || '圣遗物',
  }));
  line1.appendChild(el('span', 'art-set', row.piece.setName || `套装 ${row.piece.setId}`));
  line1.appendChild(el('span', 'art-main-pill', fmtMain(row.piece.mainKey, row.piece.mainValue)));
  line1.appendChild(el('span', 'art-level', `+${row.piece.level ?? 20}`));
  if (expanded) line1.appendChild(el('span', 'result-tag best', '展开中'));
  main.appendChild(line1);

  // 副词条胶囊
  const subs = el('div', 'art-subs');
  const targetKeys = (best?.targets || []).map(String);
  for (const sub of row.piece.substats || []) {
    const isTarget = targetKeys.includes(sub.key);
    const pill = el('span', `sub-pill${isTarget ? ' target' : ''}`);
    pill.appendChild(document.createTextNode(`${SUBSTAT_LABELS[sub.key] || sub.key} `));
    pill.appendChild(el('span', 'sub-val', fmtSubValue(sub.key, sub.value)));
    const rolls = substatRollCount(sub);
    if (rolls > 0) pill.appendChild(el('span', 'sub-rolls', ` ·${rolls}`));
    pill.title = `${SUBSTAT_LABELS[sub.key] || sub.key} 初始 ${fmtSubValue(sub.key, sub.initial)}，强化 ${rolls} 次`;
    subs.appendChild(pill);
  }
  main.appendChild(subs);

  if (best) {
    const metrics = el('div', 'art-metrics');
    const targetMetric = el('span', 'metric accent');
    targetMetric.appendChild(document.createTextNode('最优 '));
    targetMetric.appendChild(el('b', null, targetText(best)));
    metrics.appendChild(targetMetric);
    const winMetric = el('span', 'metric');
    winMetric.appendChild(document.createTextNode('胜率 '));
    winMetric.appendChild(el('b', null, fmtWin(best.win?.pWin)));
    metrics.appendChild(winMetric);
    const expMetric = el('span', 'metric ok');
    expMetric.appendChild(document.createTextNode('期望 '));
    expMetric.appendChild(el('b', null, fmtDeltaValue(best.delta?.ePositive, best.mode)));
    metrics.appendChild(expMetric);
    const saveMetric = el('span', 'metric');
    saveMetric.appendChild(document.createTextNode('省树脂/成本 '));
    saveMetric.appendChild(el('b', null, fmtNum(best.resin?.savedPerCost, 0)));
    metrics.appendChild(saveMetric);
    main.appendChild(metrics);
  }

  head.appendChild(main);

  const aside = el('div', 'art-aside');
  const adviseAgainst = best && ((Number(best.win?.pWin) || 0) < 0.2 || (Number(best.delta?.eNet) || 0) <= 0);
  const badge = el('span', `art-badge${adviseAgainst ? ' warn' : ' neutral'}`);
  badge.textContent = adviseAgainst ? '不建议重塑' : '6 组';
  if (adviseAgainst) badge.title = '最优组合胜率低于 20% 或期望净增不为正，建议保留现状';
  aside.appendChild(badge);
  const chev = el('span', 'art-chevron');
  chev.innerHTML = iconHtml('chevronDown');
  aside.appendChild(chev);
  head.appendChild(aside);
  rowEl.appendChild(head);

  if (expanded) rowEl.appendChild(buildDustDetail({ row, combos, key, selectedCombo, active, best }));
  return rowEl;
}

function buildPoolHint(analysis) {
  const hint = analysis?.resin?.poolHint;
  if (!hint || !hint.message) return null;
  const box = el('div', 'pool-hint');
  const iconSpan = el('span', 'pool-hint-icon');
  iconSpan.innerHTML = iconHtml('alert');
  box.appendChild(iconSpan);
  box.appendChild(el('span', 'pool-hint-text', hint.message));
  return box;
}

function buildDustDetail({ row, combos, key, selectedCombo, active, best }) {
  const { state } = ctx;
  const detail = el('div', 'art-detail');

  const poolHint = buildPoolHint(active);
  if (poolHint) detail.appendChild(poolHint);

  // 组合对比表
  const block = el('div', 'detail-block');
  const title = el('div', 'detail-title');
  title.appendChild(el('span', null, '6 种二词条组合对比'));
  title.appendChild(el('span', 'detail-note', '点击某行切换下方分布'));
  block.appendChild(title);
  const table = document.createElement('table');
  table.className = 'combo-table';
  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  for (const label of ['目标词条', '胜率', '正收益期望', '省树脂/成本', '评分']) {
    const th = document.createElement('th');
    th.textContent = label;
    headRow.appendChild(th);
  }
  thead.appendChild(headRow);
  table.appendChild(thead);
  const tbody = document.createElement('tbody');
  combos.forEach((combo, index) => {
    const tr = document.createElement('tr');
    tr.dataset.comboIndex = String(index);
    if (index === selectedCombo) tr.className = 'selected';
    const targetCell = el('td', 'target-cell');
    targetCell.textContent = targetText(combo);
    tr.appendChild(targetCell);
    const cells = [
      fmtWin(combo.win?.pWin),
      fmtDeltaValue(combo.delta?.ePositive, combo.mode),
      `${fmtNum(combo.resin?.savedPerCost, 0)} / ${costOf(combo)}`,
      fmtScore(combo, state.rules.objective),
    ];
    for (const value of cells) {
      const td = document.createElement('td');
      td.textContent = value;
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  block.appendChild(table);
  detail.appendChild(block);

  // 三档保底并排对比（常规 k=2 / 高级 k=3 / 启示 k=4）
  const tiers = ctx.getTierCompare?.(row, active);
  if (Array.isArray(tiers) && tiers.length) {
    const tierBlock = el('div', 'detail-block');
    const tierTitle = el('div', 'detail-title');
    tierTitle.appendChild(el('span', null, `保底档位对比 · ${targetText(active)}`));
    tierTitle.appendChild(el('span', 'detail-note', '点击卡片切换全局保底档位'));
    tierBlock.appendChild(tierTitle);

    const grid = el('div', 'tier-compare-grid');
    const currentTier = state.rules.dustTier || 'normal';
    for (const item of tiers) {
      const card = el('button', `tier-card${item.tier === currentTier ? ' active' : ''}`);
      card.type = 'button';
      card.dataset.action = 'set-dust-tier';
      card.dataset.tier = item.tier;
      const headRow = el('div', 'tier-card-head');
      headRow.appendChild(el('span', null, item.label));
      headRow.appendChild(el('span', 'tier-card-k mono', `k=${item.k}`));
      card.appendChild(headRow);

      const metrics = el('div', 'tier-card-metrics mono');
      if (item.analysis) {
        metrics.appendChild(el('span', null, `胜率 ${fmtWin(item.analysis.win?.pWin)}`));
        metrics.appendChild(el('span', null, `期望 ${fmtDeltaValue(item.analysis.delta?.ePositive, item.analysis.mode)}`));
        metrics.appendChild(el('span', null, `省树脂 ${fmtNum(item.analysis.resin?.savedPerCost, 0)}/尘`));
      } else {
        metrics.appendChild(el('span', null, '暂无数据'));
      }
      card.appendChild(metrics);
      grid.appendChild(card);
    }
    tierBlock.appendChild(grid);
    detail.appendChild(tierBlock);
  }

  // 分布
  const histBlock = el('div', 'detail-block');
  const histTitle = el('div', 'detail-title');
  histTitle.appendChild(el('span', null, `V 分布 · ${targetText(active)}`));
  histTitle.appendChild(el('span', 'detail-note', `P50 ${fmtV(active?.stats?.p50, active?.mode)} · P90 ${fmtV(active?.stats?.p90, active?.mode)}`));
  histBlock.appendChild(histTitle);
  const histHost = el('div', 'hist');
  histBlock.appendChild(histHost);
  detail.appendChild(histBlock);

  // 风险与分位（风险胶囊与小标题同一行）
  const statBlock = el('div', 'detail-block');
  const statTitle = el('div', 'detail-title risk-title');
  const statTitleLeft = el('span');
  statTitleLeft.textContent = '风险与分位';
  statTitle.appendChild(statTitleLeft);
  statTitle.appendChild(riskChips(active));
  statBlock.appendChild(statTitle);
  statBlock.appendChild(detailGrid(active, state.rules.objective));
  detail.appendChild(statBlock);

  if (Array.isArray(active?.warnings) && active.warnings.length) {
    const error = el('div', 'error-bar');
    const iconSpan = el('span', 'error-icon');
    iconSpan.innerHTML = iconHtml('alert');
    error.appendChild(iconSpan);
    error.appendChild(el('span', 'error-text', active.warnings.join('；')));
    detail.appendChild(error);
  }

  const actions = el('div', 'detail-actions');
  const detailBtn = el('button', 'act-btn secondary compact');
  detailBtn.type = 'button';
  detailBtn.dataset.action = 'view-dust-detail';
  detailBtn.dataset.dustKey = key;
  detailBtn.appendChild(icon('activity'));
  detailBtn.appendChild(el('span', null, '完整详情'));
  actions.appendChild(detailBtn);
  const applyBtn = el('button', 'act-btn primary compact');
  applyBtn.type = 'button';
  applyBtn.dataset.action = 'apply-dust';
  applyBtn.dataset.dustKey = key;
  applyBtn.appendChild(icon('check'));
  applyBtn.appendChild(el('span', null, '采用该方案'));
  actions.appendChild(applyBtn);
  actions.appendChild(el('span', 'detail-note', `指标基准：${best?.mode === 'A' ? '加权词条分' : '实战面板相对值'}`));
  detail.appendChild(actions);

  // 延迟到插入 DOM 后再画直方图，避免取不到宽度（其实这里用百分比，无所谓）
  queueMicrotask(() => {
    if (!histHost.isConnected) return;
    renderHistogram(histHost, active?.hist, { mode: active?.mode, threshold: active?.oldV });
  });
  return detail;
}

/* ------------------------------- 05 祝圣之霜 ------------------------------- */

function synthEntry() {
  const { state } = ctx;
  const slot = state.activeSynthSlot || 'sands';
  const entry = state.synth?.bySlot?.[slot];
  if (!entry) return null;
  if (entry.avatarId !== String(state.selectedAvatarId)) return null;
  return entry;
}

export function renderSynthCard() {
  const { state, els } = ctx;
  const snap = state.snapshot;
  const avatar = selectedAvatar();
  const slot = state.activeSynthSlot || 'sands';
  const entry = synthEntry();
  const running = entry?.status === 'running';
  const zeroValue = Boolean(entry?.status === 'done' && entry.results.length
    && entry.results.every((item) => (Number(item.analysis?.win?.pWin) || 0) < 0.01));

  let kind = 'off';
  let text = '未求解';
  if (!snap) { kind = 'off'; text = '待载入'; }
  else if (running) { kind = 'partial'; text = '求解中'; }
  else if (zeroValue) { kind = 'off'; text = '无推荐方案'; }
  else if (entry?.status === 'done') { kind = entry.stale ? 'partial' : 'on'; text = entry.stale ? '结果已过期' : `${entry.results.length} 组 · 已排序`; }
  else if (entry?.status === 'error') { kind = 'error'; text = '求解失败'; }
  setStatus(els.synthStatus, kind, text);
  if (els.btnCopySynth) {
    els.btnCopySynth.disabled = !(snap && entry?.status === 'done' && entry.results?.length);
  }
  renderRightNav();

  buildSlotTabs(els.synthSlots, {
    active: slot,
    ariaLabel: '祝圣之霜部位',
    countFor: null,
  });

  const constants = state.constants || {};
  const cost = constants.SLOT_DEFS?.[slot]?.synthCost ?? 1;
  const profile = currentProfile();
  clear(els.synthCostInfo);
  if (!snap || !avatar || !profile) {
    setText(els.synthCostInfo, '载入展柜数据后可求解');
  } else {
    const mains = (profile.mains?.[slot] || []).map(mainLabelShort).join(' / ') || '—';
    els.synthCostInfo.append(
      document.createTextNode(`消耗 祝圣之霜 ×${cost} · 主词条池 ${mains}`)
    );
  }

  els.btnSolveSynth.disabled = !snap || !avatar || running;
  if (running) {
    if (!els.btnSolveSynth.dataset.idleHtml) els.btnSolveSynth.dataset.idleHtml = els.btnSolveSynth.innerHTML;
    const spinner = el('span', 'btn-spinner');
    clear(els.btnSolveSynth);
    els.btnSolveSynth.appendChild(spinner);
    els.btnSolveSynth.appendChild(el('span', null, '求解中…'));
  } else if (els.btnSolveSynth.dataset.idleHtml) {
    els.btnSolveSynth.innerHTML = els.btnSolveSynth.dataset.idleHtml;
    delete els.btnSolveSynth.dataset.idleHtml;
  }

  // 摘要
  clear(els.synthSummary);
  const best = entry?.results?.[0];
  if (entry?.status === 'done' && best && !entry.stale && !zeroValue) {
    els.synthSummary.hidden = false;
    els.synthSummary.appendChild(el('span', null, '最佳：'));
    const strong = el('b', null, `${mainTargetText(best.analysis)} · ${targetText(best.analysis)}`);
    els.synthSummary.appendChild(strong);
    els.synthSummary.appendChild(statChip('胜率', fmtWin(best.analysis.win?.pWin), 'ok'));
    els.synthSummary.appendChild(statChip('期望', fmtDeltaValue(best.analysis.delta?.ePositive, best.analysis.mode), 'accent'));
    els.synthSummary.appendChild(statChip('省树脂/成本', fmtNum(best.analysis.resin?.savedPerCost, 0), 'ok'));
  } else {
    els.synthSummary.hidden = true;
  }

  clear(els.synthList);
  if (!snap) {
    els.synthList.appendChild(emptyState({
      iconName: 'sparkles',
      title: '还没有展柜数据',
      desc: '先载入展柜，再对当前角色的部位开始求解。',
      actions: [
        { label: '加载示例', icon: 'database', variant: 'primary' },
        { label: '数据接入', icon: 'database', variant: 'secondary' },
      ],
    }));
    wireEmptyActions(els.synthList);
    return;
  }
  if (!entry) {
    els.synthList.appendChild(emptyState({
      iconName: 'sparkles',
      title: `尚未求解 · ${fmtSlot(slot)}`,
      desc: `将遍历「主词条池 × 两条目标副词条」组合，按 ${OBJECTIVE_LABELS[state.rules.objective] || '成本收益'}排序。`,
      actions: [{ label: '开始求解', icon: 'play', variant: 'primary' }],
    }));
    wireEmptyActions(els.synthList);
    return;
  }
  if (entry.status === 'running') {
    els.synthList.appendChild(skeletonRows(3, 2));
    return;
  }
  if (entry.status === 'error') {
    els.synthList.appendChild(emptyState({
      iconName: 'alert',
      title: '求解失败',
      desc: entry.error || '引擎抛出错误，请稍后重试。',
      actions: [{ label: '重新求解', icon: 'refresh', variant: 'secondary' }],
    }));
    wireEmptyActions(els.synthList);
    return;
  }
  if (!entry.results.length) {
    els.synthList.appendChild(emptyState({
      iconName: 'target',
      title: '当前权重配置下没有可枚举的目标词条对',
      desc: '剪枝后该部位没有「两条权重 > 0」的目标副词条组合：请提高相关副词条权重，或换一个部位 / 主词条池后重新求解。',
      compact: true,
    }));
    return;
  }

  if (entry.stale) {
    const warn = el('div', 'error-bar');
    const iconSpan = el('span', 'error-icon');
    iconSpan.innerHTML = iconHtml('alert');
    warn.appendChild(iconSpan);
    warn.appendChild(el('span', 'error-text', '配置已变更，下列结果基于旧设置，请重新求解。'));
    els.synthList.appendChild(warn);
  }

  if (zeroValue && !entry.stale) {
    const maxWin = entry.results.reduce((max, item) => Math.max(max, Number(item.analysis?.win?.pWin) || 0), 0);
    const avgNet = entry.results.reduce((sum, item) => sum + (Number(item.analysis?.delta?.eNet) || 0), 0) / entry.results.length;
    els.synthList.appendChild(emptyState({
      iconName: 'shield',
      title: '当前部位的圣遗物已经足够好',
      desc: `已遍历 ${entry.results.length} 组「主词条 × 目标副词条」组合，最高胜率 ${fmtWin(maxWin)}、平均净增 ${fmtDeltaValue(avgNet, entry.results[0]?.analysis?.mode)}；继续定向合成大概率不划算，建议保留现状或换一个部位。`,
      compact: false,
    }));
    return;
  }

  const top = entry.results.slice(0, 12);
  top.forEach((item, index) => els.synthList.appendChild(buildSynthRow(item, index)));
  if (entry.results.length > top.length) {
    els.synthList.appendChild(el('div', 'hint-line', `仅展示前 ${top.length} 组，共 ${entry.results.length} 组组合。`));
  }
}

function buildSynthRow(item, index) {
  const { state } = ctx;
  const analysis = item.analysis;
  const combo = item.combo || {};
  const slot = state.activeSynthSlot || 'sands';
  const key = `${slot}:${index}`;
  const expanded = state.ui.expandedSynth === key;
  const rowEl = el('div', `result-row${expanded ? ' expanded' : ''}${index === 0 ? ' top-1' : ''}`);
  rowEl.dataset.synthIndex = String(index);

  const head = el('div', 'result-head');
  head.dataset.synthHead = key;
  head.setAttribute('role', 'button');
  head.setAttribute('tabindex', '0');
  head.setAttribute('aria-expanded', expanded ? 'true' : 'false');

  const rank = el('span', `result-rank${index < 3 ? ' top' : ''}`, String(index + 1).padStart(2, '0'));
  head.appendChild(rank);

  const main = el('div', 'result-main');
  const line1 = el('div', 'result-line1');
  const title = el('span', 'result-title');
  title.appendChild(document.createTextNode(`${mainTargetText(analysis)} · `));
  title.appendChild(el('span', 'muted', targetText(analysis)));
  line1.appendChild(title);
  if (index === 0) line1.appendChild(el('span', 'result-tag best', '推荐'));
  main.appendChild(line1);
  const sub = el('div', 'result-sub');
  sub.textContent = `${fmtSlot(slot)} · ${analysis?.mode === 'A' ? '加权词条' : '实战面板'} · 消耗 ${costOf(analysis)} 霜`;
  main.appendChild(sub);
  head.appendChild(main);

  const metrics = el('div', 'result-metrics');
  const mk = (label, value, cls = '') => {
    const metric = el('span', `metric${cls ? ` ${cls}` : ''}`);
    metric.appendChild(document.createTextNode(`${label} `));
    metric.appendChild(el('b', null, value));
    return metric;
  };
  metrics.appendChild(mk('胜率', fmtWin(analysis?.win?.pWin), (analysis?.win?.pWin || 0) >= 0.5 ? 'ok' : ''));
  metrics.appendChild(mk('期望', fmtDeltaValue(analysis?.delta?.ePositive, analysis?.mode), 'accent'));
  metrics.appendChild(mk('省树脂/成本', fmtNum(analysis?.resin?.savedPerCost, 0), 'ok'));
  head.appendChild(metrics);

  const chev = el('span', 'result-chevron');
  chev.innerHTML = iconHtml('chevronDown');
  head.appendChild(chev);
  rowEl.appendChild(head);

  if (expanded) {
    const detail = el('div', 'result-detail');
    const poolHint = buildPoolHint(analysis);
    if (poolHint) detail.appendChild(poolHint);
    const histBlock = el('div', 'detail-block');
    const titleRow = el('div', 'detail-title');
    titleRow.appendChild(el('span', null, 'V 分布（40 桶精确 PMF）'));
    titleRow.appendChild(el('span', 'detail-note', `P50 ${fmtV(analysis?.stats?.p50, analysis?.mode)} · P90 ${fmtV(analysis?.stats?.p90, analysis?.mode)}`));
    histBlock.appendChild(titleRow);
    const host = el('div', 'hist');
    histBlock.appendChild(host);
    detail.appendChild(histBlock);
    // 风险与分位：风险胶囊与小标题同一行
    const riskTitle = el('div', 'detail-title risk-title');
    riskTitle.appendChild(el('span', null, '风险与分位'));
    riskTitle.appendChild(riskChips(analysis));
    detail.appendChild(riskTitle);
    detail.appendChild(detailGrid(analysis, state.rules.objective));
    rowEl.appendChild(detail);
    queueMicrotask(() => {
      if (host.isConnected) renderHistogram(host, analysis?.hist, { mode: analysis?.mode, threshold: analysis?.oldV });
    });
  }
  return rowEl;
}

/* ------------------------------- 06 全展柜榜单 ------------------------------- */

export function renderRankCard() {
  const { state, els } = ctx;
  const snap = state.snapshot;
  const rank = state.rank || { status: 'idle', data: { dust: [], synth: [] }, activeTab: 'dust' };
  const activeTab = rank.activeTab || 'dust';

  let kind = 'off';
  let text = '未生成';
  if (!snap) { kind = 'off'; text = '待载入'; }
  else if (rank.status === 'running') { kind = 'partial'; text = '生成中'; }
  else if (rank.status === 'done') {
    const count = (rank.data?.[activeTab] || []).length;
    kind = rank.stale ? 'partial' : 'on';
    text = rank.stale ? '结果已过期' : `${count} 项 · 已排序`;
  } else if (rank.status === 'error') { kind = 'error'; text = '生成失败'; }
  setStatus(els.rankStatus, kind, text);
  if (els.btnCopyRank) {
    els.btnCopyRank.disabled = !(snap && rank.status === 'done' && ((rank.data?.[activeTab] || []).length > 0));
  }
  renderRightNav();

  for (const btn of els.rankTabs.querySelectorAll('.seg-btn')) {
    const on = btn.dataset.value === activeTab;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-selected', on ? 'true' : 'false');
  }

  const running = rank.status === 'running';
  els.btnSolveRank.disabled = !snap || running;
  if (running) {
    if (!els.btnSolveRank.dataset.idleHtml) els.btnSolveRank.dataset.idleHtml = els.btnSolveRank.innerHTML;
    clear(els.btnSolveRank);
    els.btnSolveRank.appendChild(el('span', 'btn-spinner'));
    els.btnSolveRank.appendChild(el('span', null, '生成中…'));
  } else if (els.btnSolveRank.dataset.idleHtml) {
    els.btnSolveRank.innerHTML = els.btnSolveRank.dataset.idleHtml;
    delete els.btnSolveRank.dataset.idleHtml;
  }

  clear(els.rankList);
  if (!snap) {
    els.rankList.appendChild(emptyState({
      iconName: 'crown',
      title: '还没有展柜数据',
      desc: '载入展柜后，可跨角色生成「启圣之尘 / 祝圣之霜」推荐榜单。',
      actions: [
        { label: '加载示例', icon: 'database', variant: 'primary' },
        { label: '数据接入', icon: 'database', variant: 'secondary' },
      ],
    }));
    wireEmptyActions(els.rankList);
    return;
  }
  if (rank.status === 'idle') {
    els.rankList.appendChild(emptyState({
      iconName: 'crown',
      title: '尚未生成榜单',
      desc: '会遍历展柜内所有角色与 5 个部位，按当前排序口径取 Top 10；计算较多时会分片进行。',
      actions: [{ label: '生成榜单', icon: 'chart', variant: 'primary' }],
    }));
    wireEmptyActions(els.rankList);
    return;
  }
  if (rank.status === 'running') {
    els.rankList.appendChild(skeletonRows(3, 2));
    return;
  }
  if (rank.status === 'error') {
    els.rankList.appendChild(emptyState({
      iconName: 'alert',
      title: '生成失败',
      desc: rank.error || '引擎返回错误，请稍后重试。',
      actions: [{ label: '重新生成', icon: 'refresh', variant: 'secondary' }],
    }));
    wireEmptyActions(els.rankList);
    return;
  }

  if (rank.stale) {
    const warn = el('div', 'error-bar');
    const iconSpan = el('span', 'error-icon');
    iconSpan.innerHTML = iconHtml('alert');
    warn.appendChild(iconSpan);
    warn.appendChild(el('span', 'error-text', '配置已变更，榜单基于旧设置，请重新生成。'));
    els.rankList.appendChild(warn);
  }

  const items = (rank.data?.[activeTab] || []).slice(0, 10);
  if (!items.length) {
    els.rankList.appendChild(emptyState({
      iconName: 'chart',
      title: '该榜单暂无结果',
      desc: '可能是当前角色在该类型下没有可分析装备，试试切换榜单类型。',
      compact: true,
    }));
    return;
  }
  items.forEach((item, index) => els.rankList.appendChild(buildRankRow(item, index, activeTab)));
}

function buildRankRow(item, index, tab) {
  const { state } = ctx;
  const avatar = avatarById(item.avatarId);
  const analysis = item.analysis;
  const row = el('div', `rank-row${index === 0 ? ' top-1' : ''}`);
  row.dataset.rankIndex = String(index);
  row.dataset.rankTab = tab;

  row.appendChild(createIcon({
    icon: avatar?.icon,
    fallback: avatarFallback(avatar?.element, elemColor(avatar?.element)),
    className: 'rank-avatar',
    alt: item.avatarName || avatar?.name || '',
  }));
  row.appendChild(el('span', 'rank-index', String(index + 1).padStart(2, '0')));

  const main = el('div', 'rank-main');
  const line = el('div', 'rank-line');
  const who = el('span', 'rank-who');
  who.appendChild(document.createTextNode(item.avatarName || avatar?.name || '角色'));
  line.appendChild(who);
  line.appendChild(el('span', 'rank-slot', item.slotLabel || fmtSlot(item.slot)));
  line.appendChild(el('span', 'result-tag', tab === 'dust' ? '尘埃' : '祝圣之霜'));
  if (item.mode) line.appendChild(el('span', 'result-tag', item.mode === 'A' ? 'A 词条' : 'B 面板'));
  main.appendChild(line);

  const plan = el('div', 'rank-plan');
  const planParts = [];
  const isDust = (item.source || tab) === 'dust';
  if (item.mainLabel) planParts.push(`${isDust ? '主词条' : '主词条'} ${item.mainLabel}`);
  if (item.subtitle) planParts.push(isDust ? item.subtitle : `目标 ${item.subtitle}`);
  plan.textContent = planParts.join(' · ') || '—';
  plan.title = plan.textContent;
  main.appendChild(plan);
  row.appendChild(main);

  const metrics = el('div', 'rank-metrics');
  const mk = (label, value, cls = '') => {
    const metric = el('span', `metric${cls ? ` ${cls}` : ''}`);
    metric.appendChild(document.createTextNode(`${label} `));
    metric.appendChild(el('b', null, value));
    return metric;
  };
  metrics.appendChild(mk('胜率', fmtWin(analysis?.win?.pWin), (analysis?.win?.pWin || 0) >= 0.5 ? 'ok' : ''));
  metrics.appendChild(mk('期望', fmtDeltaValue(analysis?.delta?.ePositive, analysis?.mode), 'accent'));
  metrics.appendChild(mk('省树脂/成本', fmtNum(analysis?.resin?.savedPerCost, 0), 'ok'));
  row.appendChild(metrics);
  return row;
}

/* ------------------------------- 模态内容 ------------------------------- */

export function buildAnalysisDetail(analysis, options = {}) {
  const { state } = ctx;
  const wrap = el('div', 'detail-modal');
  if (!analysis) {
    wrap.appendChild(el('div', 'hint-line', '暂无分析数据'));
    return wrap;
  }
  const meta = el('div', 'stats-row');
  meta.appendChild(statChip('目标', targetText(analysis)));
  if (analysis.mainLabel) meta.appendChild(statChip('主词条', analysis.mainLabel));
  meta.appendChild(statChip('模式', analysis.mode === 'A' ? 'A 加权词条' : 'B 面板稀释'));
  meta.appendChild(statChip('成本', String(costOf(analysis))));
  meta.appendChild(statChip('保底', `k=${analysis.k ?? '—'}`));
  wrap.appendChild(meta);

  const histBlock = el('div', 'detail-block');
  const histTitle = el('div', 'detail-title');
  histTitle.appendChild(el('span', null, 'V 值精确分布（40 桶）'));
  histTitle.appendChild(el('span', 'detail-note', `P50 ${fmtV(analysis.stats?.p50, analysis.mode)} · P90 ${fmtV(analysis.stats?.p90, analysis.mode)} · P95 ${fmtV(analysis.stats?.p95, analysis.mode)}`));
  histBlock.appendChild(histTitle);
  const host = el('div', 'hist');
  histBlock.appendChild(host);
  wrap.appendChild(histBlock);
  queueMicrotask(() => {
    if (host.isConnected) renderHistogram(host, analysis.hist, { mode: analysis.mode, threshold: analysis.oldV });
  });

  wrap.appendChild(detailGrid(analysis, state.rules.objective));
  wrap.appendChild(riskChips(analysis));

  const note = el('div', 'hint-line');
  note.textContent = analysis.mode === 'A'
    ? '模式 A：V 为加权有效词条分；期望按词条分计。'
    : '模式 B：V 为相对当前面板的倍数（1 = 当前实装）；期望按相对提升百分比计。';
  wrap.appendChild(note);

  if (Array.isArray(analysis.warnings) && analysis.warnings.length) {
    const error = el('div', 'error-bar');
    const iconSpan = el('span', 'error-icon');
    iconSpan.innerHTML = iconHtml('alert');
    error.appendChild(iconSpan);
    error.appendChild(el('span', 'error-text', analysis.warnings.join('；')));
    wrap.appendChild(error);
  }
  return wrap;
}

export function fillSettingsModalInfo() {
  const { state } = ctx;
  const modal = document.getElementById('modalRoot');
  if (!modal) return;
  const version = modal.querySelector('#setDataVersion');
  const source = modal.querySelector('#setMetaSource');
  const engine = modal.querySelector('#setEngineMode');
  const meta = state.adapter?.meta || {};
  if (version) setText(version, String(meta.version || '—'));
  if (source) setText(source, `${meta.source || '未知来源'} · 版本 ${meta.version || '—'}`);
  if (engine) {
    const tag = state.adapter?.mode === 'real' ? '真实引擎（ui/js/engine）' : '内置演示引擎（ui/js/mock）';
    engine.textContent = tag;
  }
  const libInfo = modal.querySelector('#setCharLibInfo');
  if (libInfo) {
    const count = Number(state.charLibStats?.count) || 0;
    setText(libInfo, `${count} 名`);
    libInfo.title = count > 0 ? '本地增量角色库：拉取过的角色会按 UID 合并保存' : '暂无本地角色库';
  }
  const clearLibBtn = modal.querySelector('#btnClearCharLibModal');
  if (clearLibBtn) clearLibBtn.disabled = (Number(state.charLibStats?.count) || 0) === 0;
  syncRuleControls();
}

export { getPath };

/* 空态按钮的类型标记（wireEmptyActions 简化版：直接按 data-empty-action 写死） */
export function setEmptyAction(root, selector, action) {
  const btn = root.querySelector(selector);
  if (btn) btn.dataset.emptyAction = action;
}
