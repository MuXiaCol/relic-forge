// 解析自检：用 ui/data 静态数据解析 demo（或指定 JSON 文件），打印面板/圣遗物还原结果
// 用法: node tools/parse-check.mjs [--file ui/data/demo.json] [--verbose]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const args = process.argv.slice(2);
const getArg = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : def;
};
const verbose = args.includes('--verbose');
const file = path.resolve(root, getArg('--file', 'ui/data/demo.json'));
const dataDir = path.join(root, 'ui', 'data');
const read = (f) => JSON.parse(fs.readFileSync(path.join(dataDir, f), 'utf8').replace(/^\uFEFF/, ''));

const { buildStaticStore, parseSnapshot } = await import(
  pathToFileURL(path.join(root, 'ui/js/engine/parse.js')).href
);

const staticData = {
  affixes: read('affixes.json'),
  mainstats: read('mainstats.json'),
  sets: read('sets.json'),
  chars: read('chars.json'),
  locZh: read('loc-zh.json'),
  presets: read('presets.json'),
  meta: read('meta.json'),
};
const store = buildStaticStore(staticData);
const raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const snap = parseSnapshot(raw, store);

console.log(`文件: ${path.relative(root, file)}`);
console.log(`uid=${snap.uid} nickname=${snap.nickname} level=${snap.level} avatars=${snap.avatars.length} warnings=${snap.warnings.length}`);
if (snap.warnings.length) for (const w of snap.warnings.slice(0, 20)) console.log('  ⚠ ' + w);

const pct = (v) => (v * 100).toFixed(1) + '%';
const fmtSub = (s) => {
  const stat = s.key;
  const isPct = ['hpPct', 'atkPct', 'defPct', 'er', 'cr', 'cd'].includes(stat);
  return `${s.key}=${isPct ? pct(s.value) : Math.round(s.value)} (init ${isPct ? pct(s.initial) : Math.round(s.initial)}, rolls ${s.rolls.length}/${s.rolls.map((r) => r.toFixed(1)).join('·')})`;
};

for (const av of snap.avatars) {
  console.log(`\n${av.name} (${av.avatarId}) ${av.element} Lv.${av.level} C${av.constellation} 武器:${av.weapon?.name || '—'}`);
  console.log(`  面板 HP=${Math.round(av.panel.hp)} ATK=${Math.round(av.panel.atk)} DEF=${Math.round(av.panel.def)} CR=${pct(av.panel.cr)} CD=${pct(av.panel.cd)} ER=${pct(av.panel.er)} EM=${Math.round(av.panel.em)}`);
  console.log(`  白值 HP=${Math.round(av.base.hp)} ATK=${Math.round(av.base.atk)} DEF=${Math.round(av.base.def)}`);
  for (const [slot, p] of Object.entries(av.artifacts)) {
    if (!p) continue;
    console.log(`  [${slot}] ${p.setName || '?'} ${p.mainKey}=${p.mainValue} ${p.usable ? '可用' : '不可用(可展示)'} 初始${p.initialCount}/强化${p.upgradeRolls}`);
    if (verbose) for (const s of p.substats) console.log('      ' + fmtSub(s));
    for (const w of p.warnings) console.log('      ⚠ ' + w);
  }
}
