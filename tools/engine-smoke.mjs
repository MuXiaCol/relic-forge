// 引擎联调冒烟：用真实静态数据 + 内置 demo 跑完整链路，打印指标与耗时
// 用法: node tools/engine-smoke.mjs [--avatar 10000021] [--mode B]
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
const onlyAvatar = getArg('--avatar', null);
const mode = getArg('--mode', 'B');

const dataDir = path.join(root, 'ui', 'data');
const readJson = (name) => JSON.parse(fs.readFileSync(path.join(dataDir, name), 'utf8').replace(/^\uFEFF/, ''));

function need(files) {
  const missing = files.filter((f) => !fs.existsSync(path.join(dataDir, f)));
  if (missing.length) {
    console.error(`缺少数据文件：${missing.join(', ')}（data-dev 还没生成完？）`);
    process.exit(2);
  }
}

need(['affixes.json', 'mainstats.json', 'sets.json', 'chars.json', 'loc-zh.json', 'presets.json', 'demo.json', 'meta.json']);

const staticData = {
  affixes: readJson('affixes.json'),
  mainstats: readJson('mainstats.json'),
  sets: readJson('sets.json'),
  chars: readJson('chars.json'),
  locZh: readJson('loc-zh.json'),
  presets: readJson('presets.json'),
  meta: readJson('meta.json'),
};

const enginePath = path.join(root, 'ui', 'js', 'engine', 'index.js');
if (!fs.existsSync(enginePath)) {
  console.error('缺少 ui/js/engine/index.js（engine-dev 还没提交？）');
  process.exit(2);
}
const { createEngine, constants } = await import(pathToFileURL(enginePath).href);
const engine = createEngine(staticData);

const demo = readJson('demo.json');
const raw = demo.raw && demo.avatarInfoList === undefined ? demo.raw : demo;
const snapshot = engine.parseSnapshot(raw);
console.log(`\n=== 账号 ${snapshot.uid} ${snapshot.nickname || ''} · 角色 ${snapshot.avatars.length} ===`);

const fmt = (n, d = 2) => (Number.isFinite(n) ? n.toFixed(d) : '—');
const pct = (n, d = 1) => (Number.isFinite(n) ? (n * 100).toFixed(d) + '%' : '—');

const avatars = snapshot.avatars.filter((a) => !onlyAvatar || String(a.avatarId) === String(onlyAvatar));
let profileCount = 0;

for (const avatar of avatars) {
  const owned = Object.values(avatar.artifacts || {}).filter(Boolean);
  if (!owned.length) continue;

  const presets = engine.listPresetProfiles(avatar);
  const chosen = (presets.find((p) => p.source === 'preset') || presets[0])?.profile
    || engine.inferProfile(avatar);
  const profile = engine.normalizeProfile(avatar, { ...chosen, mode });
  profileCount++;

  const rules = { ...constants.DEFAULT_RULES, dustTier: 'normal' };
  const tCtx = performance.now();
  const ctx = engine.createContext({ snapshot, avatar, profile, rules });
  const ctxMs = performance.now() - tCtx;

  console.log(`\n--- ${avatar.name}（${avatar.avatarId} / Lv.${avatar.level} / ${profile.archetype} / 模式${profile.mode}）`);
  console.log(`  ctx ${fmt(ctxMs, 1)}ms · 5★+20 圣遗物 ${owned.length} 件 · 预设 ${presets.length} 个（${presets.map((p) => p.source + ':' + p.profile.name).join(', ')}）`);

  for (const slot of constants.SLOTS) {
    const piece = avatar.artifacts[slot];
    if (!piece) continue;
    let t = performance.now();
    const report = engine.analyzeDustSlot(ctx, slot);
    const ms = performance.now() - t;
    const best = report.best?.analysis || report.best;
    const a = best || report.pieces?.[0]?.analysis;
    if (!a) { console.log(`  [${slot}] 无可用分析`); continue; }
    const label = constants.SLOT_DEFS[slot].label;
    console.log(
      `  [${label}] ${a.targetLabels?.join('+') || a.targets.join('+')} | 胜率 ${pct(a.win?.pWin)} | 正收益期望 +${fmt(a.delta?.ePositive)} | 净期望 ${fmt(a.delta?.eNet)} | 省树脂 ${fmt(a.resin?.saved, 0)}（capped=${!!a.resin?.capped}）| ${fmt(ms, 1)}ms`
    );
  }

  // 祝圣之霜：只跑一个槽位，避免冒烟太慢
  const synthSlot = ['goblet', 'sands', 'circlet'].find((s) => constants.SLOT_DEFS[s].synthCost) || 'goblet';
  let t = performance.now();
  const combos = engine.listSynthCombos(ctx, synthSlot);
  const listMs = performance.now() - t;
  t = performance.now();
  const synthReport = engine.analyzeSynthSlot(ctx, synthSlot);
  const synthMs = performance.now() - t;
  const sbest = synthReport.best;
  console.log(`  [祝圣之霜·${constants.SLOT_DEFS[synthSlot].label}] 组合 ${combos.length} 个（列举 ${fmt(listMs, 1)}ms）| 求解 ${fmt(synthMs, 0)}ms`);
  if (sbest) {
    const a = sbest.analysis || sbest;
    console.log(
      `    最优：${(a.mainLabel || sbest.mainLabel || '')} + ${(a.targetLabels || sbest.targetLabels || []).join('+')} | 胜率 ${pct(a.win?.pWin)} | 省树脂/成本 ${fmt(a.resin?.savedPerCost, 0)} | 期望/成本 ${fmt(a.scorePerCost)}`
    );
  }

  // 树脂曲线单槽耗时
  t = performance.now();
  const curve = engine.makeResinCurve(ctx, 'flower');
  const curveMs = performance.now() - t;
  const at = curve.at ? curve.at(1.05) : curve(1.05);
  console.log(`  [树脂曲线·花] ${fmt(curveMs, 0)}ms · R(1.05)=${fmt(at?.R ?? at, 0)} capped=${!!(at?.capped)}`);
}

const tCross = performance.now();
const reports = [];
for (const avatar of avatars.slice(0, 3)) {
  const owned = Object.values(avatar.artifacts || {}).filter(Boolean);
  if (!owned.length) continue;
  const presets = engine.listPresetProfiles(avatar);
  const chosen = (presets.find((p) => p.source === 'preset') || presets[0])?.profile || engine.inferProfile(avatar);
  const profile = engine.normalizeProfile(avatar, { ...chosen, mode });
  const ctx = engine.createContext({ snapshot, avatar, profile, rules: { ...constants.DEFAULT_RULES } });
  reports.push(ctx);
}
if (reports.length) {
  const cross = engine.crossCharacterReport(reports, { objective: 'resinPerCost' });
  console.log(`\n=== 全展柜榜单（${fmt(performance.now() - tCross, 0)}ms）===`);
  const top = (cross.dust || []).slice(0, 5);
  for (const row of top) {
    console.log(`  ${row.avatarName} · ${row.slotLabel} · ${row.mainLabel || ''} | ${fmt(row.analysis?.resin?.savedPerCost, 0)} 树脂/成本`);
  }
  console.log(`  dust=${(cross.dust || []).length} synth=${(cross.synth || []).length}`);
}

console.log(`\nOK · 角色 ${profileCount} 个跑通`);
