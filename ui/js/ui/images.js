// ui/js/ui/images.js — Enka UI 图片（头像 / 圣遗物图标）工具
// 规格：docs/iteration-2.md §C1
// - URL: https://enka.network/ui/{icon}.png，icon 允许带路径（取 basename）
// - loading=lazy / referrerpolicy=no-referrer
// - 内存 Map 缓存加载结果，失败平滑回退到调用方给的占位节点
// - 加载期间保持占位可见，加载成功后才淡入图片，避免布局闪动

const ENKA_UI_BASE = 'https://enka.network/ui/';
const ICON_NAME_RE = /^UI_[A-Za-z0-9_]+$/;

/** URL → 'ok' | 'error'，仅用于避免重复创建注定失败的 img */
const loadCache = new Map();

/** icon 字符串/路径 → 合法文件名，非法返回 null */
export function normalizeIconName(raw) {
  if (raw == null) return null;
  let name = String(raw).trim();
  if (!name) return null;
  name = name.split('/').pop() || '';
  name = name.replace(/\.png$/i, '');
  if (!name || name === 'None' || !ICON_NAME_RE.test(name)) return null;
  return name;
}

/** icon 字符串/路径 → https://enka.network/ui/xxx.png，非法返回 null */
export function enkaIconUrl(raw) {
  const name = normalizeIconName(raw);
  return name ? `${ENKA_UI_BASE}${name}.png` : null;
}

/**
 * 创建一个带占位的 icon 槽。
 * @param {object} opts
 * @param {string|null} opts.icon   Enka 图片名或带路径
 * @param {HTMLElement|null} opts.fallback 失败时展示的占位节点（默认空块）
 * @param {string} opts.className   额外 class（如 'avatar-slot sm'）
 * @param {string} opts.alt         无障碍文本
 * @param {boolean} opts.loadedClass 加载成功时额外加的 class
 * @returns {HTMLElement}
 */
export function createIcon({ icon = null, fallback = null, className = '', alt = '', loadedClass = '' } = {}) {
  const wrap = document.createElement('span');
  wrap.className = `img-slot ${className}`.trim();
  const placeholder = fallback || document.createElement('span');
  if (!fallback) placeholder.className = 'img-fallback';
  placeholder.classList.add('img-placeholder');
  wrap.appendChild(placeholder);
  if (alt) wrap.setAttribute('aria-label', alt);
  wrap.setAttribute('role', 'img');

  const url = enkaIconUrl(icon);
  if (!url) {
    wrap.classList.add('failed');
    return wrap;
  }
  const cached = loadCache.get(url);
  if (cached === 'error') {
    wrap.classList.add('failed');
    return wrap;
  }
  const img = document.createElement('img');
  img.className = 'img-el';
  img.loading = 'lazy';
  img.decoding = 'async';
  img.referrerPolicy = 'no-referrer';
  img.alt = alt || '';
  img.draggable = false;
  img.addEventListener('load', () => {
    loadCache.set(url, 'ok');
    wrap.classList.add('loaded');
    if (loadedClass) wrap.classList.add(loadedClass);
  });
  img.addEventListener('error', () => {
    loadCache.set(url, 'error');
    img.remove();
    wrap.classList.remove('loaded');
    wrap.classList.add('failed');
  });
  img.src = url;
  wrap.appendChild(img);
  return wrap;
}

/** 头像占位：元素色圆点（用于角色口令 / 榜单行） */
export function avatarFallback(element, color, extraClass = '') {
  const dot = document.createElement('span');
  dot.className = `elem-dot ${extraClass}`.trim();
  dot.style.background = color || 'var(--status-off-dot)';
  return dot;
}

/** 圣遗物图标占位：套装首字，保持低对比度 */
export function relicFallback(setName) {
  const box = document.createElement('span');
  box.className = 'img-fallback mono';
  box.textContent = (setName && String(setName)[0]) || '圣';
  return box;
}

/** 清空内存缓存（测试 / 调试用） */
export function clearImageCache() {
  loadCache.clear();
}
