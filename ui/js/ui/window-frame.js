// ui/js/ui/window-frame.js — 无边框窗口拖动（鼠标原生 + 触屏/笔通用）与八方向边缘缩放。

export const EDGES = ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'];

export const EDGE_CURSORS = {
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
  nw: 'nwse-resize',
  se: 'nwse-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
};

export const INTERACTIVE_SELECTOR =
  'button, input, select, textarea, a, [role="button"], [role="switch"], .col-resizer';

export function isInteractiveTarget(target) {
  if (!target || typeof target.closest !== 'function') return false;
  return Boolean(target.closest(INTERACTIVE_SELECTOR));
}

/**
 * 判断触屏/触控笔坐标是否命中窗口边缘热区。
 * 顶部保留较窄（默认 10px）与较小角高（12px），避免与顶栏中部拖动/按钮冲突。
 */
export function detectTouchEdge(clientX, clientY, width, height, opts = {}) {
  if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;

  const edge = opts.edge ?? 14;
  const topEdge = opts.topEdge ?? 10;
  const corner = opts.corner ?? 22;
  const topCorner = opts.topCorner ?? 12;

  const onTopCorner = clientY <= topCorner;
  const onBottomCorner = clientY >= height - corner;
  const onLeftCorner = clientX <= corner;
  const onRightCorner = clientX >= width - corner;

  if (onTopCorner && onLeftCorner) return 'nw';
  if (onTopCorner && onRightCorner) return 'ne';
  if (onBottomCorner && onLeftCorner) return 'sw';
  if (onBottomCorner && onRightCorner) return 'se';

  const onTop = clientY <= topEdge;
  const onBottom = clientY >= height - edge;
  const onLeft = clientX <= edge;
  const onRight = clientX >= width - edge;

  if (onTop && onLeft) return 'nw';
  if (onTop && onRight) return 'ne';
  if (onBottom && onLeft) return 'sw';
  if (onBottom && onRight) return 'se';

  if (onTop) return 'n';
  if (onBottom) return 's';
  if (onLeft) return 'w';
  if (onRight) return 'e';
  return null;
}

function isResizeHandleTarget(target) {
  if (!target || typeof target.closest !== 'function') return false;
  return Boolean(target.closest('.win-resize-handle'));
}

export function initWindowFrame({
  bridge,
  topbar,
  doc = document,
  win = window,
  forceEnable = false,
} = {}) {
  if (!bridge || (!bridge.isWebView && !forceEnable)) {
    return { setMaximized() {}, destroy() {} };
  }

  const handles = [];
  const cleanups = [];
  let activeOp = null;

  const isMaximized = () => Boolean(doc.body?.classList?.contains('win-maximized'));

  const cancelRaf = (id) => {
    if (!id) return;
    if (typeof win.cancelAnimationFrame === 'function') {
      win.cancelAnimationFrame(id);
    }
  };

  const scheduleRaf = (fn) => {
    if (typeof win.requestAnimationFrame === 'function') {
      return win.requestAnimationFrame(fn);
    }
    fn();
    return 0;
  };

  const finishOp = (flushPending) => {
    const op = activeOp;
    if (!op) return;
    activeOp = null;

    cancelRaf(op.rafId);
    op.rafId = 0;

    if (flushPending && op.hasPending) {
      op.hasPending = false;
      bridge.windowOpMove?.(op.pendingDx, op.pendingDy);
    }

    try {
      op.captureTarget?.releasePointerCapture?.(op.pointerId);
    } catch { /* ignore */ }

    doc.body?.classList?.remove('win-resizing', 'win-dragging');
    if (doc.body?.dataset) {
      delete doc.body.dataset.resizeEdge;
    }

    bridge.windowOpEnd?.();
  };

  const startPointerOp = (event, captureTarget, mode, edge) => {
    if (activeOp) {
      finishOp(false);
    }

    const op = {
      pointerId: event.pointerId,
      captureTarget,
      mode,
      edge: mode === 'resize' ? edge : '',
      startScreenX: event.screenX ?? 0,
      startScreenY: event.screenY ?? 0,
      startDpr: win.devicePixelRatio || 1,
      pendingDx: 0,
      pendingDy: 0,
      hasPending: false,
      rafId: 0,
    };
    activeOp = op;

    try {
      captureTarget?.setPointerCapture?.(event.pointerId);
    } catch { /* ignore */ }

    if (mode === 'resize') {
      doc.body?.classList?.add('win-resizing');
      if (doc.body?.dataset) doc.body.dataset.resizeEdge = edge;
    } else {
      doc.body?.classList?.add('win-dragging');
    }

    bridge.windowOpStart?.(mode, op.edge);
  };

  // 挂载 8 个透明边缘/角缩放手柄
  for (const edge of EDGES) {
    const handle = doc.createElement('div');
    handle.className = `win-resize-handle win-resize-${edge}`;
    handle.dataset.resizeEdge = edge;
    handle.setAttribute('aria-hidden', 'true');
    doc.body.appendChild(handle);
    handles.push(handle);

    const onHandlePointerDown = (event) => {
      if (isMaximized()) return;
      if (event.isPrimary === false) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault?.();
      event.stopPropagation?.();
      startPointerOp(event, handle, 'resize', edge);
    };
    handle.addEventListener('pointerdown', onHandlePointerDown);
    cleanups.push(() => handle.removeEventListener('pointerdown', onHandlePointerDown));
  }

  // 顶栏拖动：鼠标沿用原生 WM_NCLBUTTONDOWN；触屏/笔走统一坐标管线；双击顶栏切换最大化
  if (topbar) {
    const onTopbarPointerDown = (event) => {
      if (event.isPrimary === false) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      if (isInteractiveTarget(event.target) || isResizeHandleTarget(event.target)) return;

      if (event.pointerType === 'mouse') {
        bridge.drag?.();
        return;
      }

      if (isMaximized()) return;
      event.preventDefault?.();
      startPointerOp(event, topbar, 'move', '');
    };
    const onTopbarDblClick = (event) => {
      if (isInteractiveTarget(event.target) || isResizeHandleTarget(event.target)) return;
      bridge.toggleMaximize?.();
    };
    topbar.addEventListener('pointerdown', onTopbarPointerDown);
    topbar.addEventListener('dblclick', onTopbarDblClick);
    cleanups.push(() => {
      topbar.removeEventListener('pointerdown', onTopbarPointerDown);
      topbar.removeEventListener('dblclick', onTopbarDblClick);
    });
  }

  // 触屏/笔边缘加宽捕获兜底
  const onWinPointerDownCapture = (event) => {
    if (activeOp || isMaximized()) return;
    if (event.isPrimary === false) return;
    if (!event.pointerType || event.pointerType === 'mouse') return;
    if (isResizeHandleTarget(event.target) || isInteractiveTarget(event.target)) return;

    const edge = detectTouchEdge(event.clientX, event.clientY, win.innerWidth, win.innerHeight);
    if (!edge) return;

    event.preventDefault?.();
    event.stopPropagation?.();
    startPointerOp(event, doc.documentElement || topbar || doc.body, 'resize', edge);
  };

  // 防止 Chromium 将触屏顶栏拖动/边缘缩放手势劫持成页面滚动并派发 pointercancel
  const onWinTouchStartCapture = (event) => {
    const touches = event.touches;
    if (!touches || touches.length !== 1) return;
    if (isInteractiveTarget(event.target)) return;

    const t = touches[0];
    const inTopbar = Boolean(topbar && (event.target === topbar || topbar.contains?.(event.target)));
    const onHandle = !isMaximized() && isResizeHandleTarget(event.target);
    const onEdge = !isMaximized() && Boolean(
      t && detectTouchEdge(t.clientX, t.clientY, win.innerWidth, win.innerHeight)
    );

    if (onHandle || (inTopbar && !isMaximized()) || onEdge) {
      event.preventDefault?.();
    }
  };

  const onWinPointerMove = (event) => {
    const op = activeOp;
    if (!op || event.pointerId !== op.pointerId) return;
    event.preventDefault?.();

    const curDpr = win.devicePixelRatio || 1;
    if (Math.abs(curDpr - op.startDpr) > 0.001) {
      cancelRaf(op.rafId);
      op.rafId = 0;
      op.hasPending = false;
      op.startScreenX = event.screenX ?? op.startScreenX;
      op.startScreenY = event.screenY ?? op.startScreenY;
      op.startDpr = curDpr;
      bridge.windowOpRebase?.();
      return;
    }

    const dx = (event.screenX ?? op.startScreenX) - op.startScreenX;
    const dy = (event.screenY ?? op.startScreenY) - op.startScreenY;
    op.pendingDx = dx;
    op.pendingDy = dy;
    op.hasPending = true;

    if (typeof win.requestAnimationFrame !== 'function') {
      op.hasPending = false;
      bridge.windowOpMove?.(dx, dy);
      return;
    }

    if (!op.rafId) {
      op.rafId = scheduleRaf(() => {
        if (activeOp !== op) return;
        op.rafId = 0;
        if (!op.hasPending) return;
        op.hasPending = false;
        bridge.windowOpMove?.(op.pendingDx, op.pendingDy);
      });
    }
  };

  const onWinPointerUp = (event) => {
    if (!activeOp || event.pointerId !== activeOp.pointerId) return;
    finishOp(true);
  };

  const onWinPointerCancel = (event) => {
    if (!activeOp || event.pointerId !== activeOp.pointerId) return;
    finishOp(false);
  };

  const onWinLostCapture = (event) => {
    if (!activeOp || event.pointerId !== activeOp.pointerId) return;
    finishOp(false);
  };

  const onWinBlur = () => {
    if (!activeOp) return;
    finishOp(false);
  };

  win.addEventListener('pointerdown', onWinPointerDownCapture, true);
  win.addEventListener('touchstart', onWinTouchStartCapture, { capture: true, passive: false });
  win.addEventListener('pointermove', onWinPointerMove, { passive: false });
  win.addEventListener('pointerup', onWinPointerUp);
  win.addEventListener('pointercancel', onWinPointerCancel);
  win.addEventListener('lostpointercapture', onWinLostCapture);
  win.addEventListener('blur', onWinBlur);

  cleanups.push(() => {
    win.removeEventListener('pointerdown', onWinPointerDownCapture, true);
    win.removeEventListener('touchstart', onWinTouchStartCapture, { capture: true, passive: false });
    win.removeEventListener('pointermove', onWinPointerMove, { passive: false });
    win.removeEventListener('pointerup', onWinPointerUp);
    win.removeEventListener('pointercancel', onWinPointerCancel);
    win.removeEventListener('lostpointercapture', onWinLostCapture);
    win.removeEventListener('blur', onWinBlur);
  });

  return {
    setMaximized(maximized) {
      if (maximized && activeOp) finishOp(false);
      doc.body?.classList?.toggle('win-maximized', Boolean(maximized));
    },
    destroy() {
      finishOp(false);
      for (const fn of cleanups) {
        try { fn(); } catch { /* ignore */ }
      }
      for (const handle of handles) {
        try { handle.remove?.(); } catch { /* ignore */ }
      }
      handles.length = 0;
    },
  };
}
