// UI 端到端自检：批量截图 + DOM/控制台健康检查（puppeteer-core 驱动本机 Edge）
// 前提：先起静态服务 `node tools/serve-ui.mjs`，再运行本脚本。
// 用法:
//   node tools/e2e-ui.mjs --demo                 # 真实数据+引擎（ui/data 就绪时）
//   node tools/e2e-ui.mjs --mock                 # 内置假数据（UI 独立自检）
//   node tools/e2e-ui.mjs --width 1440 --height 900 --scenes data,dust,synth,rank,settings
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
const has = (name) => args.includes(name);

const baseUrl = getArg('--url', 'http://127.0.0.1:8123/');
const width = Number(getArg('--width', '1440'));
const height = Number(getArg('--height', '900'));
const outDir = path.resolve(root, getArg('--out-dir', '.screenshots/e2e'));
const mode = has('--mock') ? 'mock' : 'demo';
const scenes = getArg('--scenes', 'data,dust,synth,rank,settings').split(',').map((s) => s.trim()).filter(Boolean);
const themes = has('--dark') ? ['dark'] : has('--light') ? ['light'] : ['light', 'dark'];

const EDGE = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));
if (!EDGE) {
  console.error('未找到 Edge');
  process.exit(2);
}
fs.mkdirSync(outDir, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: 'new',
  args: ['--force-device-scale-factor=1', '--hide-scrollbars', '--disable-lcd-text'],
  defaultViewport: { width, height, deviceScaleFactor: 1 },
});

const results = [];
let failed = false;

for (const theme of themes) {
  for (const scene of scenes) {
    const page = await browser.newPage();
    const consoleErrors = [];
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
    page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
    const qs = new URLSearchParams();
    qs.set(mode, '1');
    qs.set('scene', scene);
    qs.set('tab', scene === 'data' ? 'data' : scene);
    if (theme === 'dark') qs.set('dark', '1');
    const url = baseUrl + (baseUrl.includes('?') ? '&' : '?') + qs.toString();
    const result = { scene, theme, url, ok: true, errors: [], warnings: [] };
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForFunction('window.__UI_READY__ === true', { timeout: 25000 }).catch(() => {
        result.warnings.push('UI 未在 25s 内上报 __UI_READY__');
      });
      if (scene === 'rank') {
        // 真实引擎全展柜榜单需要较长时间（按角色分片 + 进度条），等它算完再截图
        await page.waitForFunction(() => !/生成榜单|正在生成/.test(document.body.innerText), { timeout: 120000 }).catch(() => {});
      }
      await new Promise((r) => setTimeout(r, 1500));
      const dom = await page.evaluate(() => {
        const cards = document.querySelectorAll('.widget-card, .card, [data-card]').length;
        const bodyBg = getComputedStyle(document.body).backgroundColor;
        const text = (document.body.innerText || '').slice(0, 200);
        const overflowX = document.documentElement.scrollWidth - window.innerWidth;
        const topbar = document.querySelector('.topbar, header');
        return {
          cards,
          bodyBg,
          titleFound: /圣遗物工坊/.test(text),
          overflowX,
          topbarVisible: !!topbar && topbar.getBoundingClientRect().height > 0,
          innerWidth: window.innerWidth,
          innerHeight: window.innerHeight,
        };
      });
      Object.assign(result, { dom });
      if (!dom.titleFound) result.warnings.push('页面没有找到「圣遗物工坊」标题');
      if (dom.cards < 3) result.warnings.push(`卡片数量偏少：${dom.cards}`);
      if (Math.abs(dom.overflowX) > 2) result.warnings.push(`存在横向溢出：${dom.overflowX}px`);
      if (consoleErrors.length) { result.ok = false; result.errors = consoleErrors.slice(0, 10); }
      const shot = path.join(outDir, `${theme}-${scene}.png`);
      await page.screenshot({ path: shot });
      result.shot = path.relative(root, shot);
      console.log(`[e2e] ${theme}/${scene} ${result.ok ? 'OK' : 'FAIL'} -> ${result.shot}${result.warnings.length ? '  ⚠ ' + result.warnings.join('; ') : ''}`);
    } catch (err) {
      result.ok = false;
      result.errors.push(String(err?.message || err));
      console.error(`[e2e] ${theme}/${scene} ERROR ${err?.message || err}`);
    }
    if (!result.ok) failed = true;
    results.push(result);
    await page.close();
  }
}

await browser.close();
fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify({ generatedAt: new Date().toISOString(), mode, results }, null, 2));
const bad = results.filter((r) => !r.ok).length;
const warn = results.filter((r) => r.warnings.length).length;
console.log(`\n[e2e] 完成：${results.length} 个场景，失败 ${bad}，警告 ${warn}，报告 ${path.join(outDir, 'report.json')}`);
process.exit(failed ? 1 : 0);


