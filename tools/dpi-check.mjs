// 高 DPI / 多显示器自查：连到正在运行的窗口，打印 CSS 视口 / DPR / 布局方向并截图。
// 前提：应用带 RELICFORGE_DEBUG_PORT=9223 启动（WebView2 会开放 CDP 端口）。
// 用法：
//   $env:RELICFORGE_DEBUG_PORT='9223'; .\publish\relic-forge.exe --demo
//   node tools/dpi-check.mjs                       # 默认 SHOT_NAME=stage
//   $env:SHOT_NAME='secondary'; node tools/dpi-check.mjs
// 输出目录默认 .screenshots/dpi-check，可用 SHOT_DIR 覆盖。
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const name = process.env.SHOT_NAME || 'stage';
const dir = process.env.SHOT_DIR || path.join(root, '.screenshots', 'dpi-check');
const port = process.env.CDP_PORT || '9223';
fs.mkdirSync(dir, { recursive: true });

const browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null });
const pages = await browser.pages();
const page = pages.find((p) => p.url().includes('relic.local')) || pages[0];
await page.waitForSelector('.workspace', { timeout: 5000 });
const info = await page.evaluate(() => {
  const r = document.querySelector('.col-right');
  const l = document.querySelector('.col-left');
  return {
    iw: innerWidth,
    ih: innerHeight,
    dpr: devicePixelRatio,
    layout: getComputedStyle(document.querySelector('.workspace')).flexDirection,
    docScrollW: document.documentElement.scrollWidth,
    colRightScroll: r ? [r.clientHeight, r.scrollHeight] : null,
    colLeftScroll: l ? [l.clientHeight, l.scrollHeight] : null,
    appVersion: document.querySelector('#appVersion')?.textContent,
  };
});
console.log(name, JSON.stringify(info));
await page.screenshot({ path: path.join(dir, `${name}.png`) });
await browser.disconnect();
