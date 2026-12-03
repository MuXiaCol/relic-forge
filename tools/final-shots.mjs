// 生成交付用截图（docs/screenshots）：真实引擎 + demo 数据，浅/深两套主题
// 前提：`node tools/serve-ui.mjs` 已在 8123 端口运行
// 用法: node tools/final-shots.mjs [--width 1440] [--height 900] [--out docs/screenshots]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const args = process.argv.slice(2);
const getArg = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : def;
};
const width = Number(getArg('--width', '1440'));
const height = Number(getArg('--height', '900'));
const outDir = path.resolve(root, getArg('--out', 'docs/screenshots'));
const baseUrl = getArg('--url', 'http://127.0.0.1:8123/');

const EDGE = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));
if (!EDGE) { console.error('未找到 Edge'); process.exit(2); }
fs.mkdirSync(outDir, { recursive: true });

// [文件名, URL 参数, 等待条件函数（body innerText 判定）]
const SHOTS = [
  ['main-light', { demo: 1, scene: 'data' }, (t) => /已载入|已连接/.test(t)],
  ['dust-light', { demo: 1, scene: 'dust' }, (t) => /已分析/.test(t)],
  ['synth-light', { demo: 1, scene: 'synth' }, (t) => /已排序|足够好/.test(t)],
  ['settings-light', { demo: 1, scene: 'settings' }, (t) => /设置/.test(t)],
  ['main-dark', { demo: 1, dark: 1, scene: 'data' }, (t) => /已载入/.test(t)],
  ['dust-dark', { demo: 1, dark: 1, scene: 'dust' }, (t) => /已分析/.test(t)],
];

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: 'new',
  args: ['--force-device-scale-factor=1', '--hide-scrollbars', '--disable-lcd-text'],
  defaultViewport: { width, height, deviceScaleFactor: 1 },
});

for (const [name, params, ready] of SHOTS) {
  const page = await browser.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  const url = baseUrl + '?' + qs.toString();
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction('window.__UI_READY__ === true', { timeout: 30000 }).catch(() => {});
    await page.waitForFunction((src) => new Function('t', 'return (' + src + ')(t)')(document.body.innerText), { timeout: 60000 }, ready.toString()).catch(() => {});
    await new Promise((r) => setTimeout(r, 1200));
    const file = path.join(outDir, name + '.png');
    await page.screenshot({ path: file });
    console.log(`[shots] ${path.relative(root, file)} ${errors.length ? '⚠ console: ' + errors.length : 'OK'}`);
  } catch (err) {
    console.error(`[shots] ${name} 失败：${err?.message || err}`);
  } finally {
    await page.close();
  }
}

// 榜单单独一张：真实引擎耗时较长，等「已排序」
{
  const page = await browser.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  try {
    await page.goto(baseUrl + '?demo=1&scene=rank', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction('window.__UI_READY__ === true', { timeout: 30000 }).catch(() => {});
    await page.waitForFunction(() => /已排序|榜单/.test(document.body.innerText) && !/生成榜单 \d+\/\d+/.test(document.body.innerText), { timeout: 180000 }).catch(() => {});
    await new Promise((r) => setTimeout(r, 1500));
    const file = path.join(outDir, 'rank-light.png');
    await page.screenshot({ path: file });
    console.log(`[shots] ${path.relative(root, file)} ${errors.length ? '⚠ console: ' + errors.length : 'OK'}`);
  } catch (err) {
    console.error(`[shots] rank 失败：${err?.message || err}`);
  } finally {
    await page.close();
  }
}

await browser.close();
console.log('[shots] 完成');
