// 性能/内存检查：逐角色逐槽位跑 dust/synth，打印耗时与 PMF 规模
// 用法: node --expose-gc tools/perf-check.mjs [--mode A|B] [--avatar 10000021] [--cross]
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
const mode = getArg('--mode', 'B');
const only = getArg('--avatar', null);
const doCross = args.includes('--cross');
const read = (f) => JSON.parse(fs.readFileSync(path.join(root, 'ui', 'data', f), 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n'));
const { createEngine, constants } = await import(pathToFileURL(path.join(root, 'ui/js/engine/index.js')).href);
const engine = createEngine({
  affixes: read('affixes.json'), mainstats: read('mainstats.json'), sets: read('sets.json'),
  chars: read('chars.json'), locZh: read('loc-zh.json'), presets: read('presets.json'), meta: read('meta.json'),
});
const snap = engine.parseSnapshot(read('demo.json'));
const avatars = snap.avatars.filter((a) => !only || String(a.avatarId) === String(only));
const heap = () => (process.memoryUsage().heapUsed / 1048576).toFixed(0) + 'MB';
const ctxs = [];

for (const av of avatars) {
  const preset = engine.listPresetProfiles(av);
  const prof = engine.normalizeProfile(av, { ...(preset.find((p) => p.source === 'preset') || preset[0]).profile, mode });
  const ctx = engine.createContext({ snapshot: snap, avatar: av, profile: prof, rules: { ...constants.DEFAULT_RULES } });
  ctxs.push(ctx);
  console.log(`\n== ${av.name} mode=${prof.mode} heap=${heap()}`);
  for (const slot of constants.SLOTS) {
    const t0 = performance.now();
    const report = engine.analyzeDustSlot(ctx, slot);
    const ms = performance.now() - t0;
    let pmfMax = 0;
    let pmfTotal = 0;
    for (const p of report.pieces) for (const c of p.analysis?.combos || []) {
      pmfMax = Math.max(pmfMax, c.pmf?.length || 0);
      pmfTotal += c.pmf?.length || 0;
    }
    console.log(`  dust ${slot}: ${ms.toFixed(0)}ms pmfMax=${pmfMax} pmfTotal=${pmfTotal} heap=${heap()}`);
  }
  const t1 = performance.now();
  const synth = engine.analyzeSynthSlot(ctx, 'goblet');
  console.log(`  synth goblet: ${(performance.now() - t1).toFixed(0)}ms combos=${synth.combos?.length} heap=${heap()}`);
}

if (doCross) {
  const t = performance.now();
  const cross = engine.crossCharacterReport(ctxs, { objective: 'resinPerCost' });
  console.log(`\ncross: ${(performance.now() - t).toFixed(0)}ms dust=${cross.dust.length} synth=${cross.synth.length} heap=${heap()}`);
}
console.log('\nfinal heap=' + heap() + ' rss=' + (process.memoryUsage().rss / 1048576).toFixed(0) + 'MB');
