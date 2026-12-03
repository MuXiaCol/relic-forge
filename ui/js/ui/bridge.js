// ui/js/ui/bridge.js — C# ↔ UI 桥接（WebView2），浏览器模式自动降级
// 协议见 docs/contracts.md §3。

const ENKA_TIMEOUT_MS = 25000;

function isWebViewAvailable() {
  return typeof window !== 'undefined' && Boolean(window.chrome && window.chrome.webview && window.chrome.webview.postMessage);
}

export function createBridge() {
  const webview = isWebViewAvailable() ? window.chrome.webview : null;
  const listeners = new Set();
  const waiters = new Map(); // type -> [{ resolve, timer, timeoutMs }]
  let initMessage = null;
  const initWaiters = [];

  function rawPost(msg) {
    if (!webview) return false;
    try {
      webview.postMessage(msg);
      return true;
    } catch (err) {
      console.warn('[bridge] postMessage 失败', err);
      return false;
    }
  }

  function settleWaiters(type, payload) {
    const list = waiters.get(type);
    if (!list || !list.length) return;
    waiters.set(type, []);
    for (const w of list) {
      if (w.timer) clearTimeout(w.timer);
      w.resolve(payload);
    }
  }

  function handleMessage(event) {
    const msg = event && event.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'init') {
      initMessage = msg;
      while (initWaiters.length) initWaiters.shift()(msg);
    }
    if (msg.type && waiters.has(msg.type)) settleWaiters(msg.type, msg);
    for (const fn of listeners) {
      try {
        fn(msg);
      } catch (err) {
        console.error('[bridge] listener error', err);
      }
    }
  }

  if (webview) {
    webview.addEventListener('message', handleMessage);
  }

  function waitFor(type, timeoutMs, timeoutPayload) {
    if (!webview) return Promise.resolve(timeoutPayload ?? null);
    return new Promise((resolve) => {
      const entry = { resolve: null, timer: null };
      entry.resolve = (payload) => resolve(payload);
      entry.timer = setTimeout(() => {
        const list = (waiters.get(type) || []).filter((w) => w !== entry);
        waiters.set(type, list);
        resolve(typeof timeoutPayload === 'function' ? timeoutPayload() : (timeoutPayload ?? { timeout: true, type }));
      }, timeoutMs);
      const list = waiters.get(type) || [];
      list.push(entry);
      waiters.set(type, list);
    });
  }

  function onMessage(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function waitInit(timeoutMs = 900) {
    if (initMessage) return Promise.resolve(initMessage);
    if (!webview) return Promise.resolve(null);
    return new Promise((resolve) => {
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        resolve(null);
      }, timeoutMs);
      initWaiters.push((msg) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(msg);
      });
    });
  }

  function post(msg) {
    return rawPost(msg);
  }

  /** 拉取 Enka 展柜；浏览器模式返回中文错误对象（不抛） */
  async function enkaFetch(uid) {
    if (!webview) {
      return {
        ok: false,
        browser: true,
        error: {
          code: 'browser',
          message: '浏览器模式无法直连 Enka.Network（CORS 限制）：请点击「加载示例」「粘贴 JSON」或「打开文件」；桌面版可直接拉取 UID。',
        },
      };
    }
    rawPost({ cmd: 'enkaFetch', uid });
    const res = await waitFor('enkaResult', ENKA_TIMEOUT_MS, () => ({
      ok: false,
      error: { code: 'timeout', message: '请求超时：桌面端 25 秒内没有返回 Enka 结果，请稍后重试。' },
    }));
    return res;
  }

  function cancelEnka() {
    rawPost({ cmd: 'enkaCancel' });
  }

  /** 打开文件；浏览器降级为 <input type=file> */
  async function openFile(kind = 'snapshot') {
    if (!webview) {
      return openFileInBrowser();
    }
    rawPost({ cmd: 'openFile', kind });
    const res = await waitFor('fileResult', 60000, () => ({ ok: false, error: '打开文件超时' }));
    return res;
  }

  function openFileInBrowser() {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.json,application/json,text/plain';
      input.style.position = 'fixed';
      input.style.left = '-9999px';
      document.body.appendChild(input);
      let settled = false;
      const finish = (payload) => {
        if (settled) return;
        settled = true;
        input.remove();
        resolve(payload);
      };
      input.addEventListener('change', () => {
        const file = input.files && input.files[0];
        if (!file) {
          finish({ ok: false, canceled: true, error: '未选择文件' });
          return;
        }
        const reader = new FileReader();
        reader.onload = () => finish({ ok: true, name: file.name, content: String(reader.result || '') });
        reader.onerror = () => finish({ ok: false, error: `读取文件失败：${file.name}` });
        reader.readAsText(file, 'utf-8');
      });
      window.addEventListener('focus', () => {
        setTimeout(() => {
          if (!settled && (!input.files || !input.files.length)) finish({ ok: false, canceled: true, error: '未选择文件' });
        }, 800);
      }, { once: true });
      input.click();
    });
  }

  function saveState(data) {
    if (webview) {
      rawPost({ cmd: 'saveState', data });
      return;
    }
    try {
      localStorage.setItem('relic-forge.state', JSON.stringify(data));
    } catch (err) {
      console.warn('[bridge] localStorage 写入失败', err);
    }
  }

  function loadStateLocal() {
    try {
      const raw = localStorage.getItem('relic-forge.state');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function setTheme(dark) {
    if (webview) rawPost({ cmd: 'setTheme', dark: Boolean(dark) });
    try {
      localStorage.setItem('relic-forge.theme', dark ? 'dark' : 'light');
    } catch { /* ignore */ }
  }

  function loadThemeLocal() {
    try {
      const v = localStorage.getItem('relic-forge.theme');
      if (v === 'dark') return true;
      if (v === 'light') return false;
    } catch { /* ignore */ }
    return null;
  }

  function clearCache() {
    if (webview) rawPost({ cmd: 'clearCache' });
  }

  function drag() {
    if (webview) rawPost({ cmd: 'drag' });
  }

  function windowOpStart(mode, edge) {
    if (webview) rawPost({ cmd: 'windowOpStart', mode, ...(edge ? { edge } : {}) });
  }

  function windowOpMove(dx, dy) {
    if (webview) rawPost({ cmd: 'windowOpMove', dx, dy });
  }

  function windowOpRebase() {
    if (webview) rawPost({ cmd: 'windowOpRebase' });
  }

  function windowOpEnd() {
    if (webview) rawPost({ cmd: 'windowOpEnd' });
  }

  function minimize() {
    if (webview) rawPost({ cmd: 'minimize' });
  }

  function toggleMaximize() {
    if (webview) rawPost({ cmd: 'toggleMaximize' });
  }

  function close() {
    if (webview) rawPost({ cmd: 'close' });
  }

  function setThemeNative(dark) {
    if (webview) rawPost({ cmd: 'setTheme', dark });
  }

  function log(text, level = 'info') {
    if (webview) rawPost({ cmd: 'log', text: String(text), level });
    else if (level === 'error') console.error('[ui]', text);
    else console.info('[ui]', text);
  }

  function openUrl(url) {
    if (!/^https:\/\//i.test(String(url || ''))) return;
    if (webview) rawPost({ cmd: 'openUrl', url });
    else window.open(url, '_blank', 'noopener');
  }

  function screenshotReady(ok, error) {
    if (webview) rawPost({ cmd: 'screenshotReady', ok: Boolean(ok), ...(error ? { error } : {}) });
  }

  return {
    get isWebView() {
      return Boolean(webview);
    },
    post,
    onMessage,
    waitInit,
    enkaFetch,
    cancelEnka,
    openFile,
    saveState,
    loadStateLocal,
    setTheme: setThemeNative,
    loadThemeLocal,
    clearCache,
    drag,
    windowOpStart,
    windowOpMove,
    windowOpRebase,
    windowOpEnd,
    minimize,
    toggleMaximize,
    close,
    log,
    openUrl,
    screenshotReady,
  };
}
