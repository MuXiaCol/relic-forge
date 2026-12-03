// UI 截图工具：puppeteer-core 驱动本机 Edge（不下载浏览器）
// 用法:
//   node tools/screenshot.mjs --out .screenshots/ui.png --demo --dark --width 1280 --height 900
//   node tools/screenshot.mjs --out shot.png --url http://127.0.0.1:8123/ --full
// 先 npm i（只装 puppeteer-core）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const getArg = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : def;
};
const has = (name) => args.includes(name);

const out = path.resolve(here, '..', getArg('--out', '.screenshots/ui.png'));
const url = getArg('--url', 'http://127.0.0.1:8123/');
const width = Number(getArg('--width', '1280'));
const height = Number(getArg('--height', '900'));
const wait = Number(getArg('--wait', '1500'));
const full = has('--full');
const scene = getArg('--scene', null);

const EDGE_PATHS = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
];
const executablePath = EDGE_PATHS.find((p) => fs.existsSync(p));
if (!executablePath) {
  console.error('未找到 Edge 可执行文件');
  process.exit(2);
}

fs.mkdirSync(path.dirname(out), { recursive: true });

const query = new URLSearchParams();
if (has('--demo')) query.set('demo', '1');
if (has('--dark')) query.set('dark', '1');
if (has('--light')) query.set('dark', '0');
if (scene) query.set('scene', scene);
if (has('--tab')) query.set('tab', getArg('--tab', 'dust'));
if (has('--mock')) query.set('mock', '1');
const target = url + (url.includes('?') ? '&' : '?') + query.toString();

const browser = await puppeteer.launch({
  executablePath,
  headless: 'new',
  args: ['--force-device-scale-factor=1', '--hide-scrollbars', '--disable-lcd-text'],
  defaultViewport: { width, height, deviceScaleFactor: 1 },
});
const page = await browser.newPage();
const consoleErrors = [];
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(m.text());
});
page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));

try {
  await page.goto(target, { waitUntil: 'networkidle2', timeout: 30000 });
  // 等 UI 自报就绪（window.__UI_READY__），最多等 wait 毫秒；没有标记就等固定时间
  await page
    .waitForFunction('window.__UI_READY__ === true', { timeout: wait })
    .catch(() => {});
  await new Promise((r) => setTimeout(r, Math.min(600, wait / 3)));
  if (scene && typeof (await page.evaluate(() => window.__applyScene)) === 'function') {
    await page.evaluate((s) => window.__applyScene(s), scene);
    await new Promise((r) => setTimeout(r, 900));
  }
  await page.screenshot({ path: out, fullPage: full });
  console.log(`[screenshot] ${out} (${width}x${height}${full ? ' full' : ''}) url=${target}`);
  if (consoleErrors.length) {
    console.error('[screenshot] console errors:');
    for (const e of consoleErrors.slice(0, 20)) console.error('  - ' + e);
    process.exitCode = 1;
  }
} finally {
  await browser.close();
}
