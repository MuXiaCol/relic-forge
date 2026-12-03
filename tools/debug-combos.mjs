// 调试：打印某角色某槽位的 6 个目标词条组合明细，排查排序/树脂异常
// 用法: node tools/debug-combos.mjs [角色名] [slot] [mode] [objective]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const args = process.argv.slice(2);
const who = args[0] || '安柏';
const slot = args[1] || 'flower';
const mode = (args[2] || 'B').toUpperCase();
const objective = args[3] || 'resinPerCost';

const dataDir = path.join(root, 'ui', 'data');
const read = (f) => JSON.parse(fs.readFileSync(path.join(dataDir, f), 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n'));
const { createEngine, constants } = await import(pathToFileURL(path.join(root, 'ui/js/engine/index.js')).href);
const engine = createEngine({
  affixes: read('affixes.json'), mainstats: read('mainstats.json'), sets: read('sets.json'),
  chars: read('chars.json'), locZh: read('loc-zh.json'), presets: read('presets.json'), meta: read('meta.json'),
});
const snap = engine.parseSnapshot(read('demo.json'));
const av = snap.avatars.find((a) => a.name === who) || snap.avatars[0];
const preset = engine.listPresetProfiles(av);
const prof = engine.normalizeProfile(av, { ...(preset.find((p) => p.source === 'preset') || preset[0]).profile, mode });
const rules = { ...constants.DEFAULT_RULES, objective };
const ctx = engine.createContext({ snapshot: snap, avatar: av, profile: prof, rules });

const pct = (v) => (v * 100).toFixed(1) + '%';
const round = (v, d = 0) => (Number.isFinite(v) ? v.toFixed(d) : '—');
console.log(`${av.name} · ${prof.name} · ${prof.archetype} · 模式${prof.mode} · objective=${objective} · 槽位 ${slot}`);
console.log(`面板 ATK=${round(av.panel.atk)} CR=${pct(av.panel.cr)} CD=${pct(av.panel.cd)} ER=${pct(av.panel.er)} EM=${round(av.panel.em)}`);
const res = engine.analyzeDustPiece(ctx, av.artifacts[slot]);
console.log('result keys:', Object.keys(res).join(','));
console.log('best:', res.bestTargets || res.targets, 'pWin', pct(res.win?.pWin));
const combos = res.combos || [];
combos.forEach((c, i) => {
  console.log(`  ${i}. ${(c.targetLabels || c.targets).join('+')} | pWin ${pct(c.win?.pWin)} | pInvalid ${pct(c.win?.pInvalid)} | ePos ${round(c.delta?.ePositive, 4)} | eNet ${round(c.delta?.eNet, 4)} | Rold ${round(c.resin?.Rold)} → Rnew ${round(c.resin?.Rnew)} | saved ${round(c.resin?.saved)} | score ${round(c.scorePerCost, 1)} | capped ${c.resin?.capped}`);
});

// 树脂曲线局部放大
const curve = engine.makeResinCurve(ctx, slot);
console.log('\n树脂曲线（B 模式，V 为相对当前面板比值）：');
for (const v of [0.98, 0.99, 1.0, 1.005, 1.01, 1.02, 1.03, 1.05, 1.1]) {
  const r = curve.at(v);
  console.log(`  V=${v.toFixed(3)} S=${round(r.S, 8)} R=${round(r.R)} capped=${r.capped}`);
}
