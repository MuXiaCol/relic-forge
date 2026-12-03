import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EDGES,
  detectTouchEdge,
  isInteractiveTarget,
  initWindowFrame,
} from '../../ui/js/ui/window-frame.js';

function createMockEnv({ innerWidth = 1180, innerHeight = 840, dpr = 1 } = {}) {
  const createTarget = (tagName = 'div', classNames = []) => {
    const listeners = new Map();
    const classSet = new Set(classNames);
    const children = [];
    const el = {
      tagName: tagName.toUpperCase(),
      parentElement: null,
      children,
      dataset: {},
      attributes: {},
      capturedPointers: new Set(),
      releasedPointers: new Set(),
      classList: {
        add: (...names) => names.forEach((n) => classSet.add(n)),
        remove: (...names) => names.forEach((n) => classSet.delete(n)),
        contains: (name) => classSet.has(name),
        toggle: (name, force) => {
          const on = force === undefined ? !classSet.has(name) : Boolean(force);
          if (on) classSet.add(name);
          else classSet.delete(name);
          return on;
        },
      },
      get className() {
        return Array.from(classSet).join(' ');
      },
      set className(val) {
        classSet.clear();
        String(val || '').split(/\s+/).filter(Boolean).forEach((n) => classSet.add(n));
      },
      setAttribute: (k, v) => { el.attributes[k] = String(v); },
      getAttribute: (k) => el.attributes[k] ?? null,
      appendChild: (child) => {
        child.parentElement = el;
        children.push(child);
        return child;
      },
      remove: () => {
        if (!el.parentElement) return;
        const idx = el.parentElement.children.indexOf(el);
        if (idx >= 0) el.parentElement.children.splice(idx, 1);
        el.parentElement = null;
      },
      contains: (node) => {
        let cur = node;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      closest: (selector) => {
        const parts = selector.split(',').map((s) => s.trim()).filter(Boolean);
        let cur = el;
        while (cur) {
          for (const sel of parts) {
            if (sel.startsWith('.')) {
              if (cur.classList?.contains(sel.slice(1))) return cur;
            } else if (sel.startsWith('[') && sel.endsWith(']')) {
              const inner = sel.slice(1, -1);
              const eqIdx = inner.indexOf('=');
              if (eqIdx > 0) {
                const attr = inner.slice(0, eqIdx).trim();
                const val = inner.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
                if (cur.getAttribute?.(attr) === val) return cur;
              } else if (cur.getAttribute?.(inner) != null) {
                return cur;
              }
            } else if (cur.tagName?.toLowerCase() === sel.toLowerCase()) {
              return cur;
            }
          }
          cur = cur.parentElement;
        }
        return null;
      },
      setPointerCapture: (id) => { el.capturedPointers.add(id); },
      releasePointerCapture: (id) => { el.releasedPointers.add(id); },
      addEventListener: (type, fn, opts) => {
        const capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
        const list = listeners.get(type) || [];
        list.push({ fn, capture });
        listeners.set(type, list);
      },
      removeEventListener: (type, fn, opts) => {
        const capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
        const list = listeners.get(type) || [];
        listeners.set(
          type,
          list.filter((item) => item.fn !== fn || item.capture !== capture)
        );
      },
      dispatch: (type, event = {}, capturePhase = false) => {
        const list = (listeners.get(type) || []).filter((item) => item.capture === capturePhase);
        for (const item of list) {
          item.fn(event);
        }
      },
    };
    return el;
  };

  const docElement = createTarget('html');
  const body = createTarget('body');
  docElement.appendChild(body);
  const topbar = createTarget('header', ['topbar']);
  const closeBtn = createTarget('button');
  topbar.appendChild(closeBtn);
  body.appendChild(topbar);

  const doc = {
    body,
    documentElement: docElement,
    createElement: (tag) => createTarget(tag),
  };

  const winTarget = createTarget('window');
  const win = {
    innerWidth,
    innerHeight,
    devicePixelRatio: dpr,
    addEventListener: winTarget.addEventListener,
    removeEventListener: winTarget.removeEventListener,
    dispatch: winTarget.dispatch,
  };

  const calls = [];
  const bridge = {
    isWebView: true,
    drag: () => calls.push(['drag']),
    windowOpStart: (mode, edge) => calls.push(['start', mode, edge]),
    windowOpMove: (dx, dy) => calls.push(['move', dx, dy]),
    windowOpRebase: () => calls.push(['rebase']),
    windowOpEnd: () => calls.push(['end']),
    toggleMaximize: () => calls.push(['toggleMaximize']),
  };

  return { doc, win, body, topbar, closeBtn, bridge, calls, createTarget };
}

function makeEvent(overrides = {}) {
  return {
    pointerId: 1,
    pointerType: 'touch',
    isPrimary: true,
    button: 0,
    clientX: 0,
    clientY: 0,
    screenX: 0,
    screenY: 0,
    defaultPrevented: false,
    stopped: false,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this.stopped = true; },
    ...overrides,
  };
}

test('detectTouchEdge 覆盖四边、四角、顶部避让区与非法尺寸', () => {
  assert.equal(detectTouchEdge(5, 5, 1180, 840), 'nw');
  assert.equal(detectTouchEdge(1175, 5, 1180, 840), 'ne');
  assert.equal(detectTouchEdge(5, 835, 1180, 840), 'sw');
  assert.equal(detectTouchEdge(1175, 835, 1180, 840), 'se');

  assert.equal(detectTouchEdge(500, 6, 1180, 840), 'n');
  assert.equal(detectTouchEdge(500, 830, 1180, 840), 's');
  assert.equal(detectTouchEdge(8, 400, 1180, 840), 'w');
  assert.equal(detectTouchEdge(1172, 400, 1180, 840), 'e');

  // 顶部 y=12 在顶栏中部应留给拖动，不能误判为 'n'
  assert.equal(detectTouchEdge(500, 12, 1180, 840), null);
  assert.equal(detectTouchEdge(500, 400, 1180, 840), null);
  assert.equal(detectTouchEdge(5, 5, 0, 840), null);
  assert.equal(detectTouchEdge(5, 5, 1180, -1), null);
});

test('isInteractiveTarget 兼容普通元素与无 closest 对象', () => {
  const { closeBtn, topbar } = createMockEnv();
  assert.equal(isInteractiveTarget(closeBtn), true);
  assert.equal(isInteractiveTarget(topbar), false);
  assert.equal(isInteractiveTarget(null), false);
  assert.equal(isInteractiveTarget({}), false);
});

test('鼠标顶栏拖动走 bridge.drag()，按钮不触发', () => {
  const { doc, win, topbar, closeBtn, bridge, calls } = createMockEnv();
  const frame = initWindowFrame({ bridge, topbar, doc, win });

  topbar.dispatch('pointerdown', makeEvent({ pointerType: 'mouse', target: closeBtn }));
  assert.deepEqual(calls, []);

  topbar.dispatch('pointerdown', makeEvent({ pointerType: 'mouse', target: topbar }));
  assert.deepEqual(calls, [['drag']]);

  frame.destroy();
});

test('触屏/笔在顶栏拖动走 windowOpStart/Move/End 链路，touchstart 拦截默认滚动', () => {
  const { doc, win, body, topbar, closeBtn, bridge, calls } = createMockEnv();
  const frame = initWindowFrame({ bridge, topbar, doc, win });

  // 顶栏按钮不劫持触屏滚动/点击
  const btnTouch = makeEvent({ target: closeBtn, touches: [{ clientX: 1140, clientY: 20 }] });
  win.dispatch('touchstart', btnTouch, true);
  assert.equal(btnTouch.defaultPrevented, false);

  topbar.dispatch('pointerdown', makeEvent({ pointerType: 'touch', target: closeBtn }));
  assert.deepEqual(calls, []);

  // 顶栏空白处 touchstart 拦截
  const barTouch = makeEvent({ target: topbar, touches: [{ clientX: 300, clientY: 20 }] });
  win.dispatch('touchstart', barTouch, true);
  assert.equal(barTouch.defaultPrevented, true);

  // pointerdown -> pointermove -> pointerup
  topbar.dispatch('pointerdown', makeEvent({
    pointerId: 7, pointerType: 'touch', target: topbar, screenX: 200, screenY: 100,
  }));
  assert.equal(body.classList.contains('win-dragging'), true);
  assert.equal(topbar.capturedPointers.has(7), true);

  win.dispatch('pointermove', makeEvent({
    pointerId: 7, pointerType: 'touch', screenX: 265, screenY: 145,
  }));
  win.dispatch('pointerup', makeEvent({ pointerId: 7, pointerType: 'touch' }));

  assert.deepEqual(calls, [
    ['start', 'move', ''],
    ['move', 65, 45],
    ['end'],
  ]);
  assert.equal(body.classList.contains('win-dragging'), false);
  assert.equal(topbar.releasedPointers.has(7), true);

  frame.destroy();
});

test('8 个边缘缩放手柄同时支持鼠标与触屏缩放并设置/清理状态类', () => {
  const { doc, win, body, topbar, bridge, calls } = createMockEnv();
  const frame = initWindowFrame({ bridge, topbar, doc, win });

  const handles = body.children.filter((c) => c.classList.contains('win-resize-handle'));
  assert.equal(handles.length, EDGES.length);

  const seHandle = handles.find((h) => h.dataset.resizeEdge === 'se');
  const nwHandle = handles.find((h) => h.dataset.resizeEdge === 'nw');

  // 鼠标拖东南角
  seHandle.dispatch('pointerdown', makeEvent({
    pointerId: 1, pointerType: 'mouse', target: seHandle, screenX: 1000, screenY: 800,
  }));
  assert.equal(body.classList.contains('win-resizing'), true);
  assert.equal(body.dataset.resizeEdge, 'se');

  win.dispatch('pointermove', makeEvent({
    pointerId: 1, pointerType: 'mouse', screenX: 900, screenY: 750,
  }));
  win.dispatch('pointerup', makeEvent({ pointerId: 1, pointerType: 'mouse' }));
  assert.equal(body.classList.contains('win-resizing'), false);
  assert.equal(body.dataset.resizeEdge, undefined);

  // 触屏拖西北角
  nwHandle.dispatch('pointerdown', makeEvent({
    pointerId: 3, pointerType: 'touch', target: nwHandle, screenX: 100, screenY: 100,
  }));
  win.dispatch('pointermove', makeEvent({
    pointerId: 3, pointerType: 'touch', screenX: 130, screenY: 120,
  }));
  win.dispatch('pointerup', makeEvent({ pointerId: 3, pointerType: 'touch' }));

  assert.deepEqual(calls, [
    ['start', 'resize', 'se'],
    ['move', -100, -50],
    ['end'],
    ['start', 'resize', 'nw'],
    ['move', 30, 20],
    ['end'],
  ]);

  frame.destroy();
  assert.equal(body.children.filter((c) => c.classList.contains('win-resize-handle')).length, 0);
});

test('触屏 11px 边缘空白区触发 capture 兜底缩放，交互控件不劫持', () => {
  const { doc, win, body, topbar, bridge, calls, createTarget } = createMockEnv();
  const frame = initWindowFrame({ bridge, topbar, doc, win });

  const plainArea = createTarget('div');
  body.appendChild(plainArea);
  const inputEl = createTarget('input');
  body.appendChild(inputEl);

  // 交互控件在 11px 处不劫持
  win.dispatch('pointerdown', makeEvent({
    pointerId: 2, pointerType: 'touch', target: inputEl, clientX: 11, clientY: 400,
  }), true);
  assert.deepEqual(calls, []);

  // 普通边缘 11px 空白区命中西侧缩放兜底
  const downEv = makeEvent({
    pointerId: 5, pointerType: 'touch', target: plainArea, clientX: 11, clientY: 400, screenX: 200, screenY: 400,
  });
  win.dispatch('pointerdown', downEv, true);
  assert.equal(downEv.defaultPrevented, true);
  assert.equal(downEv.stopped, true);
  win.dispatch('pointermove', makeEvent({
    pointerId: 5, pointerType: 'touch', screenX: 180, screenY: 405,
  }));
  win.dispatch('pointerup', makeEvent({ pointerId: 5, pointerType: 'touch' }));

  assert.deepEqual(calls, [
    ['start', 'resize', 'w'],
    ['move', -20, 5],
    ['end'],
  ]);

  frame.destroy();
});

test('DPR 变化时触发 windowOpRebase 并重置基准，blur/pointercancel 清理状态', () => {
  const { doc, win, body, topbar, bridge, calls } = createMockEnv({ dpr: 1.25 });
  const frame = initWindowFrame({ bridge, topbar, doc, win });

  topbar.dispatch('pointerdown', makeEvent({
    pointerId: 9, pointerType: 'pen', target: topbar, screenX: 300, screenY: 50,
  }));
  win.dispatch('pointermove', makeEvent({
    pointerId: 9, pointerType: 'pen', screenX: 340, screenY: 60,
  }));

  // 跨屏引起 DPR 变化
  win.devicePixelRatio = 1.5;
  win.dispatch('pointermove', makeEvent({
    pointerId: 9, pointerType: 'pen', screenX: 500, screenY: 90,
  }));
  // 下一次移动基于新起点 (500, 90)
  win.dispatch('pointermove', makeEvent({
    pointerId: 9, pointerType: 'pen', screenX: 525, screenY: 100,
  }));
  win.dispatch('blur');

  assert.deepEqual(calls, [
    ['start', 'move', ''],
    ['move', 40, 10],
    ['rebase'],
    ['move', 25, 10],
    ['end'],
  ]);
  assert.equal(body.classList.contains('win-dragging'), false);

  frame.destroy();
});

test('双击顶栏触发 toggleMaximize，最大化状态下禁用边缘缩放', () => {
  const { doc, win, body, topbar, closeBtn, bridge, calls } = createMockEnv();
  const frame = initWindowFrame({ bridge, topbar, doc, win });

  // 双击按钮不触发最大化
  topbar.dispatch('dblclick', makeEvent({ target: closeBtn }));
  assert.deepEqual(calls, []);

  // 双击顶栏空白处触发 toggleMaximize
  topbar.dispatch('dblclick', makeEvent({ target: topbar }));
  assert.deepEqual(calls, [['toggleMaximize']]);

  // 最大化后手柄缩放和触屏边缘缩放都应忽略
  frame.setMaximized(true);
  assert.equal(body.classList.contains('win-maximized'), true);

  const seHandle = body.children.find((c) => c.dataset.resizeEdge === 'se');
  seHandle.dispatch('pointerdown', makeEvent({
    pointerId: 12, pointerType: 'mouse', target: seHandle, screenX: 1000, screenY: 800,
  }));
  win.dispatch('pointerdown', makeEvent({
    pointerId: 13, pointerType: 'touch', target: body, clientX: 5, clientY: 400,
  }), true);
  assert.deepEqual(calls, [['toggleMaximize']]);

  frame.setMaximized(false);
  assert.equal(body.classList.contains('win-maximized'), false);

  frame.destroy();
});
