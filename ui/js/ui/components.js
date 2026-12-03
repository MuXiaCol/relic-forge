// ui/js/ui/components.js — 通用小部件：图标 / Toast / 模态 / 直方图 / 进度条 / 空态 / 骨架屏

import { clamp, fmtV } from './format.js';

/* ------------------------------- 图标 ------------------------------- */

const S = 'stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" fill="none"';
const I = {
  refresh: `<svg viewBox="0 0 24 24" ${S} stroke-width="1.85"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>`,
  sun: `<svg viewBox="0 0 24 24" ${S} stroke-width="1.85"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>`,
  moon: `<svg viewBox="0 0 24 24" ${S} stroke-width="1.85"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`,
  settings: `<svg viewBox="0 0 24 24" ${S} stroke-width="1.85"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`,
  help: `<svg viewBox="0 0 24 24" ${S} stroke-width="1.85"><circle cx="12" cy="12" r="9"/><path d="M9.1 9a3 3 0 1 1 4.4 2.67c-.9.5-1.5 1.2-1.5 2.33v.5"/><line x1="12" y1="17.5" x2="12" y2="17.51"/></svg>`,
  minimize: `<svg viewBox="0 0 24 24" ${S} stroke-width="1.85"><line x1="6" y1="12" x2="18" y2="12"/></svg>`,
  maximize: `<svg viewBox="0 0 24 24" ${S} stroke-width="1.85"><rect x="6" y="6" width="12" height="12" rx="1.5"/></svg>`,
  restore: `<svg viewBox="0 0 24 24" ${S} stroke-width="1.85"><rect x="5" y="8" width="10" height="10" rx="1.5"/><path d="M9 8V6.5A1.5 1.5 0 0 1 10.5 5H17.5A1.5 1.5 0 0 1 19 6.5V13.5A1.5 1.5 0 0 1 17.5 15H15"/></svg>`,
  close: `<svg viewBox="0 0 24 24" ${S} stroke-width="1.85"><line x1="7" y1="7" x2="17" y2="17"/><line x1="17" y1="7" x2="7" y2="17"/></svg>`,
  check: `<svg viewBox="0 0 24 24" ${S} stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>`,
  alert: `<svg viewBox="0 0 24 24" ${S} stroke-width="1.85"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12" y2="17.01"/></svg>`,
  info: `<svg viewBox="0 0 24 24" ${S} stroke-width="1.85"><circle cx="12" cy="12" r="9"/><line x1="12" y1="11" x2="12" y2="16"/><line x1="12" y1="8" x2="12" y2="8.01"/></svg>`,
  chevronDown: `<svg viewBox="0 0 24 24" ${S} stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg>`,
  chevronRight: `<svg viewBox="0 0 24 24" ${S} stroke-width="2"><polyline points="9 18 15 12 9 6"/></svg>`,
  database: `<svg viewBox="0 0 24 24" ${S} stroke-width="1.85"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>`,
  users: `<svg viewBox="0 0 24 24" ${S} stroke-width="1.85"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
  sliders: `<svg viewBox="0 0 24 24" ${S} stroke-width="1.85"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>`,
  chart: `<svg viewBox="0 0 24 24" ${S} stroke-width="1.85"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>`,
  sparkles: `<svg viewBox="0 0 24 24" ${S} stroke-width="1.85"><path d="M12 3v5M12 16v5M3 12h5M16 12h5M5.6 5.6l3.2 3.2M15.2 15.2l3.2 3.2M18.4 5.6l-3.2 3.2M8.8 15.2l-3.2 3.2"/></svg>`,
  play: `<svg viewBox="0 0 24 24" ${S} stroke-width="1.85"><polygon points="6 4 20 12 6 20 6 4"/></svg>`,
  upload: `<svg viewBox="0 0 24 24" ${S} stroke-width="1.85"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>`,
  folder: `<svg viewBox="0 0 24 24" ${S} stroke-width="1.85"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>`,
  clipboard: `<svg viewBox="0 0 24 24" ${S} stroke-width="1.85"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/></svg>`,
  crown: `<svg viewBox="0 0 24 24" ${S} stroke-width="1.85"><path d="M3 18h18M4 8l4 4 4-7 4 7 4-4v10H4z"/></svg>`,
  gem: `<svg viewBox="0 0 24 24" ${S} stroke-width="1.85"><path d="M6 3h12l4 6-10 12L2 9z"/><path d="M2 9h20M12 21 8 9l2-6M12 21l4-12-2-6"/></svg>`,
  target: `<svg viewBox="0 0 24 24" ${S} stroke-width="1.85"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2"/></svg>`,
  activity: `<svg viewBox="0 0 24 24" ${S} stroke-width="1.85"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>`,
  arrowRight: `<svg viewBox="0 0 24 24" ${S} stroke-width="2"><line x1="4" y1="12" x2="20" y2="12"/><polyline points="14 6 20 12 14 18"/></svg>`,
  trash: `<svg viewBox="0 0 24 24" ${S} stroke-width="1.85"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>`,
  shield: `<svg viewBox="0 0 24 24" ${S} stroke-width="1.85"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>`,
  clock: `<svg viewBox="0 0 24 24" ${S} stroke-width="1.85"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></svg>`,
  file: `<svg viewBox="0 0 24 24" ${S} stroke-width="1.85"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>`,
  layers: `<svg viewBox="0 0 24 24" ${S} stroke-width="1.85"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>`,
  wand: `<svg viewBox="0 0 24 24" ${S} stroke-width="1.85"><path d="m3 21 12-12"/><path d="M15 4V2M15 10V8M11 6H9M21 6h-2M19.4 4.6l-1.4 1.4M19.4 7.4 18 6"/></svg>`,
  rotate: `<svg viewBox="0 0 24 24" ${S} stroke-width="1.85"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>`,
  download: `<svg viewBox="0 0 24 24" ${S} stroke-width="1.85"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
  warm: `<svg viewBox="0 0 24 24" ${S} stroke-width="1.85"><path d="M12 2c2 4 5 5 5 9a5 5 0 0 1-10 0c0-4 3-5 5-9z"/></svg>`,
};

export function icon(name, size) {
  const span = document.createElement('span');
  span.className = 'icon';
  span.innerHTML = I[name] || I.info;
  if (size) {
    span.style.width = `${size}px`;
    span.style.height = `${size}px`;
  }
  return span;
}

export function iconHtml(name) {
  return `<span class="icon">${I[name] || I.info}</span>`;
}

/* ------------------------------- DOM ------------------------------- */

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

export function clear(node) {
  if (!node) return;
  while (node.firstChild) node.removeChild(node.firstChild);
}

export function setText(node, text) {
  if (!node) return;
  const value = text == null ? '' : String(text);
  if (node.textContent !== value) node.textContent = value;
}

export function debounce(fn, ms) {
  let timer = 0;
  const wrapped = (...args) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = 0;
      fn(...args);
    }, ms);
  };
  wrapped.cancel = () => {
    if (timer) clearTimeout(timer);
    timer = 0;
  };
  return wrapped;
}

export function tick() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

/* ------------------------------- Toast ------------------------------- */

let toastStack = null;
const MAX_TOASTS = 3;

export function initToasts() {
  toastStack = document.getElementById('toastStack');
}

export function dismissToast(node) {
  if (!node || !node.parentNode) return;
  node.classList.remove('show');
  node.classList.add('leaving');
  setTimeout(() => node.remove(), 220);
}

export function toast(text, level = 'info', options = {}) {
  if (!text) return null;
  if (!toastStack) initToasts();
  if (!toastStack) return null;
  const duration = Number(options.duration) > 0 ? Number(options.duration) : 3500;
  const node = el('div', `toast-item ${level}`);
  const dot = el('span', 'toast-dot');
  const message = el('span', 'toast-text', text);
  const close = el('button', 'toast-x');
  close.type = 'button';
  close.setAttribute('aria-label', '关闭提示');
  close.innerHTML = I.close;
  close.innerHTML = close.innerHTML.replace('<svg', '<svg width="12" height="12"');
  node.append(dot, message, close);
  close.addEventListener('click', () => dismissToast(node));
  toastStack.appendChild(node);
  while (toastStack.children.length > MAX_TOASTS) toastStack.firstElementChild?.remove();
  requestAnimationFrame(() => node.classList.add('show'));
  if (duration > 0) setTimeout(() => dismissToast(node), duration);
  return node;
}

/* ------------------------------- Modal ------------------------------- */

let modalRoot = null;
let modalPanel = null;
let modalTitle = null;
let modalSubtitle = null;
let modalBody = null;
let modalFoot = null;
let modalCloseBtn = null;
let currentClose = null;
let lastFocus = null;
let modalHideTimer = 0;

export function initModals() {
  modalRoot = document.getElementById('modalRoot');
  if (!modalRoot) return;
  modalPanel = modalRoot.querySelector('.modal-panel');
  modalTitle = modalRoot.querySelector('#modalTitle');
  modalSubtitle = modalRoot.querySelector('#modalSubtitle');
  modalBody = modalRoot.querySelector('#modalBody');
  modalFoot = document.getElementById('modalFoot');
  modalCloseBtn = document.getElementById('modalClose');
  modalCloseBtn.addEventListener('click', () => closeModal());
  modalRoot.addEventListener('mousedown', (e) => {
    if (e.target === modalRoot || e.target.classList.contains('modal-backdrop')) closeModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modalRoot && !modalRoot.hidden) {
      e.preventDefault();
      closeModal();
    }
  });
}

function setHeader(title, subtitle) {
  if (!modalTitle) return;
  modalTitle.textContent = title || '';
  if (modalSubtitle) {
    modalSubtitle.textContent = subtitle || '';
    modalSubtitle.hidden = !subtitle;
  }
}

export function openModal(options = {}) {
  if (!modalRoot) initModals();
  if (!modalRoot) return { close: () => {} };
  const {
    title = '', subtitle = '', body = null, footer = null, size = 'md', onClose = null,
  } = options;
  if (currentClose) {
    // 切换模态时直接覆盖内容，不播放关闭动画
    currentClose(false);
  }
  // 清掉上一个模态延迟隐藏的定时器，避免它把刚打开的模态又藏起来
  if (modalHideTimer) {
    clearTimeout(modalHideTimer);
    modalHideTimer = 0;
  }
  lastFocus = document.activeElement;
  setHeader(title, subtitle);
  clear(modalBody);
  if (typeof body === 'string') modalBody.innerHTML = body;
  else if (body) modalBody.appendChild(body);
  clear(modalFoot);
  if (typeof footer === 'string') {
    modalFoot.hidden = false;
    modalFoot.innerHTML = footer;
  } else if (footer) {
    modalFoot.hidden = false;
    modalFoot.appendChild(footer);
  } else {
    modalFoot.hidden = true;
  }
  modalPanel.className = `modal-panel size-${size}`;
  modalRoot.hidden = false;
  modalRoot.classList.remove('open');
  requestAnimationFrame(() => {
    modalRoot.classList.add('open');
    modalPanel.focus({ preventScroll: true });
  });
  let closed = false;
  const doClose = (animate = true) => {
    if (closed) return;
    closed = true;
    currentClose = null;
    if (onClose) {
      try { onClose(); } catch (err) { console.error(err); }
    }
    if (!modalRoot) return;
    if (!animate) {
      modalRoot.hidden = true;
      modalRoot.classList.remove('open');
      return;
    }
    modalRoot.classList.remove('open');
    modalHideTimer = setTimeout(() => {
      modalRoot.hidden = true;
      modalHideTimer = 0;
    }, 160);
    if (lastFocus && typeof lastFocus.focus === 'function') {
      try { lastFocus.focus({ preventScroll: true }); } catch { /* ignore */ }
    }
  };
  currentClose = doClose;
  return { close: doClose, body: modalBody, footer: modalFoot };
}

export function closeModal() {
  if (currentClose) currentClose(true);
}

export function confirmModal({ title = '确认操作', message = '', confirmLabel = '确定', cancelLabel = '取消', danger = false } = {}) {
  return new Promise((resolve) => {
    const body = el('div', 'confirm-body', message);
    const foot = el('div', 'modal-actions');
    const cancel = el('button', 'act-btn secondary');
    cancel.type = 'button';
    cancel.textContent = cancelLabel;
    const ok = el('button', `act-btn ${danger ? 'danger' : 'primary'}`);
    ok.type = 'button';
    ok.textContent = confirmLabel;
    foot.append(cancel, ok);
    const handle = openModal({ title, body, footer: foot, size: 'sm' });
    let decided = false;
    const finish = (value) => {
      if (decided) return;
      decided = true;
      resolve(value);
      handle.close();
    };
    cancel.addEventListener('click', () => finish(false));
    ok.addEventListener('click', () => finish(true));
    setTimeout(() => ok.focus({ preventScroll: true }), 30);
  });
}

/* ------------------------------- 直方图 ------------------------------- */

/**
 * 绘制 div 柱状直方图（20~40 桶）
 * @param {HTMLElement} host
 * @param {{min:number,max:number,bins:{x0:number,x1:number,p:number}[]}} hist
 * @param {{mode?:'A'|'B', threshold?:number, compact?:boolean}} opts
 */
export function renderHistogram(host, hist, opts = {}) {
  clear(host);
  host.classList.add('hist');
  const mode = opts.mode === 'A' ? 'A' : 'B';
  const bins = hist && Array.isArray(hist.bins) ? hist.bins : [];
  if (!bins.length) {
    host.appendChild(el('div', 'hist-empty', '暂无分布数据'));
    return;
  }
  const min = Number.isFinite(hist.min) ? hist.min : bins[0].x0;
  const max = Number.isFinite(hist.max) ? hist.max : bins[bins.length - 1].x1;
  const span = max - min || 1;
  const threshold = Number.isFinite(opts.threshold) ? opts.threshold : null;
  const maxP = Math.max(...bins.map((b) => b.p || 0), 1e-9);

  const frame = el('div', 'hist-frame');
  const plot = el('div', 'hist-plot');
  const readout = el('div', 'hist-readout mono');
  const defaultReadout = '点按或悬停柱条查看区间概率';
  readout.textContent = defaultReadout;
  let activeBar = null;

  for (const bin of bins) {
    const bar = el('div', 'hist-bar');
    bar.tabIndex = 0;
    const ratio = clamp((bin.p || 0) / maxP, 0, 1);
    bar.style.height = `${Math.max(2, Math.round(ratio * 100))}%`;
    const mid = ((bin.x0 || 0) + (bin.x1 || 0)) / 2;
    const isBetter = threshold != null && mid >= threshold;
    bar.classList.add(isBetter ? 'above' : 'below');
    const probText = `${((bin.p || 0) * 100).toFixed(2)}%`;
    const rangeText = `${fmtV(bin.x0, mode)} ~ ${fmtV(bin.x1, mode)}`;
    const statusSuffix = threshold != null ? (isBetter ? '（优于当前）' : '（低于当前）') : '';
    const detailText = `${rangeText} · 概率 ${probText}${statusSuffix}`;
    bar.title = `${rangeText} · ${probText}`;

    const selectBar = () => {
      if (activeBar && activeBar !== bar) activeBar.classList.remove('active');
      activeBar = bar;
      bar.classList.add('active');
      readout.textContent = detailText;
    };
    bar.addEventListener('pointerenter', selectBar);
    bar.addEventListener('click', (event) => {
      event.stopPropagation();
      selectBar();
    });
    bar.addEventListener('focus', selectBar);
    plot.appendChild(bar);
  }
  frame.appendChild(plot);
  if (threshold != null && threshold >= min && threshold <= max) {
    const pos = ((threshold - min) / span) * 100;
    const ref = el('div', 'hist-ref');
    ref.style.left = `${clamp(pos, 0, 100)}%`;
    ref.title = `当前值 ${fmtV(threshold, mode)}`;
    frame.appendChild(ref);
  }
  host.appendChild(frame);

  const axis = el('div', 'hist-axis');
  const left = el('span', 'hist-axis-label mono', fmtV(min, mode));
  const midLabel = el('span', 'hist-axis-label hist-axis-mid mono', `P50 ${fmtV(medianOf(bins), mode)}`);
  const right = el('span', 'hist-axis-label mono', fmtV(max, mode));
  axis.append(left, midLabel, right);
  host.appendChild(axis);
  host.appendChild(readout);

  if (!opts.compact) {
    const legend = el('div', 'hist-legend');
    const current = el('span', 'hist-legend-item');
    current.append(el('span', 'hist-swatch ref'), document.createTextNode('当前面板'));
    const better = el('span', 'hist-legend-item');
    better.append(el('span', 'hist-swatch above'), document.createTextNode('优于当前'));
    legend.append(current, better);
    host.appendChild(legend);
  }
}

function medianOf(bins) {
  const total = bins.reduce((s, b) => s + (b.p || 0), 0) || 1;
  let acc = 0;
  for (const b of bins) {
    acc += b.p || 0;
    if (acc >= total * 0.5) return ((b.x0 || 0) + (b.x1 || 0)) / 2;
  }
  return ((bins[0]?.x0 || 0) + (bins[bins.length - 1]?.x1 || 0)) / 2;
}

/* ------------------------------- 进度 / 忙碌 ------------------------------- */

export function createCardProgress(cardEl) {
  const root = cardEl ? cardEl.querySelector('[data-progress]') : null;
  const fill = root ? root.querySelector('[data-progress-fill]') : null;
  const label = root ? root.querySelector('[data-progress-label]') : null;
  const api = {
    active: false,
    start(text = '计算中…') {
      if (!root) return;
      api.active = true;
      root.classList.add('active');
      if (fill) fill.style.width = '0%';
      if (label) label.textContent = text;
    },
    set(ratio, text) {
      if (!root) return;
      const pct = clamp(ratio, 0, 1) * 100;
      if (fill) fill.style.width = `${pct.toFixed(1)}%`;
      if (text && label) label.textContent = text;
    },
    finish() {
      if (!root) return;
      if (fill) fill.style.width = '100%';
      api.active = false;
      setTimeout(() => {
        if (!api.active) root.classList.remove('active');
      }, 320);
    },
    hide() {
      if (!root) return;
      api.active = false;
      root.classList.remove('active');
    },
  };
  return api;
}

export function setBusy(button, busy, busyText) {
  if (!button) return;
  if (busy) {
    if (!button.dataset.idleHtml) button.dataset.idleHtml = button.innerHTML;
    button.disabled = true;
    button.classList.add('is-busy');
    if (busyText) {
      clear(button);
      button.append(el('span', 'btn-spinner'), document.createTextNode(busyText));
    }
  } else {
    button.disabled = false;
    button.classList.remove('is-busy');
    if (button.dataset.idleHtml) {
      button.innerHTML = button.dataset.idleHtml;
      delete button.dataset.idleHtml;
    }
  }
}

/* ------------------------------- 状态胶囊 / 空态 / 骨架 ------------------------------- */

const STATUS_KIND = {
  on: 'on', ok: 'on', success: 'on',
  off: 'off', idle: 'off', none: 'off',
  partial: 'partial', warn: 'partial', stale: 'partial', busy: 'partial',
  error: 'error', missing: 'error',
};

export function statusPill(kind, text) {
  const cls = STATUS_KIND[kind] || 'off';
  const node = el('span', `status-badge ${cls}`);
  node.appendChild(el('span', 'dot'));
  node.appendChild(el('span', 'status-text', text));
  return node;
}

export function emptyState({ iconName = 'database', title = '', desc = '', actions = [], compact = false } = {}) {
  const wrap = el('div', `empty-state${compact ? ' compact' : ''}`);
  const iconBox = el('div', 'empty-icon');
  iconBox.innerHTML = I[iconName] || I.info;
  wrap.appendChild(iconBox);
  if (title) wrap.appendChild(el('div', 'empty-title', title));
  if (desc) wrap.appendChild(el('div', 'empty-desc', desc));
  if (actions.length) {
    const row = el('div', 'empty-actions');
    for (const action of actions) {
      const btn = el('button', `act-btn ${action.variant || 'secondary'}`);
      btn.type = 'button';
      if (action.icon) btn.appendChild(icon(action.icon));
      btn.appendChild(el('span', null, action.label));
      if (action.onClick) btn.addEventListener('click', action.onClick);
      row.appendChild(btn);
    }
    wrap.appendChild(row);
  }
  return wrap;
}

export function skeletonRows(count = 2, lines = 3) {
  const wrap = el('div', 'skeleton-list');
  for (let i = 0; i < count; i += 1) {
    const block = el('div', 'skeleton-block');
    const title = el('div', 'skeleton-line w-40');
    block.appendChild(title);
    for (let j = 0; j < lines; j += 1) {
      const line = el('div', `skeleton-line ${j === lines - 1 ? 'w-60' : 'w-90'}`);
      block.appendChild(line);
    }
    wrap.appendChild(block);
  }
  return wrap;
}

export function statChip(label, value, cls = '') {
  const chip = el('span', `stat-chip${cls ? ` ${cls}` : ''}`);
  if (label) chip.appendChild(el('span', 'stat-chip-label', label));
  chip.appendChild(el('span', 'stat-chip-value mono', value));
  return chip;
}

export function statBlock(label, value, cls = '') {
  const block = el('div', `stat-block${cls ? ` ${cls}` : ''}`);
  block.appendChild(el('span', 'stat-block-label', label));
  block.appendChild(el('span', 'stat-block-value mono', value));
  return block;
}

export function actionButton({ label, iconName, variant = 'secondary', onClick, title, disabled = false, iconOnly = false } = {}) {
  const btn = el('button', `act-btn ${variant}${iconOnly ? ' icon-only' : ''}`);
  btn.type = 'button';
  if (title) btn.title = title;
  if (iconName) btn.appendChild(icon(iconName));
  if (label) btn.appendChild(el('span', null, label));
  if (onClick) btn.addEventListener('click', onClick);
  btn.disabled = Boolean(disabled);
  return btn;
}

export function switchControl(checked, onChange, options = {}) {
  const btn = el('button', 'switch-btn');
  btn.type = 'button';
  btn.setAttribute('role', 'switch');
  btn.setAttribute('aria-checked', checked ? 'true' : 'false');
  if (options.label) btn.setAttribute('aria-label', options.label);
  btn.appendChild(el('span', 'switch-thumb'));
  btn.addEventListener('click', () => {
    const next = btn.getAttribute('aria-checked') !== 'true';
    btn.setAttribute('aria-checked', next ? 'true' : 'false');
    onChange(next);
  });
  return btn;
}

/* 让顶部触发的全局进度条动起来 */
export function pulseGlobalProgress(ms = 900) {
  const root = document.getElementById('globalProgress');
  if (!root) return;
  root.classList.add('active');
  clearTimeout(root.__timer);
  root.__timer = setTimeout(() => root.classList.remove('active'), ms);
}
