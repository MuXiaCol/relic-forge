// verify 性能与稳定性采样（独立脚本，不参与 node --test）
//   node tests/verify/perf.mjs
// 输出：控制台表格 + tests/verify/perf-result.json（供 docs/verify-report.md 引用）
//
// 冷/热口径：
// - 冷 = 新建 ctx 后第一次调用（内部会构建并缓存精确掉落 PMF / 树脂曲线）；
// - 热 = 预构建树脂曲线后再调用（UI 在同一 ctx 内切换组合/展开详情时的典型耗时）。

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const DATA_DIR = path.join(ROOT, 'ui', 'data');
const readJson = (name) => JSON.parse(fs.readFileSync(path.join(DATA_DIR, name), 'utf8').replace(/^\uFEFF/, ''));

const staticData = {
  affixes: readJson('affixes.json'),
  mainstats: readJson('mainstats.json'),
  sets: readJson('sets.json'),
  chars: readJson('chars.json'),
  locZh: readJson('loc-zh.json'),
  presets: readJson('presets.json'),
  meta: readJson('meta.json'),
};

const { createEngine } = await import(pathToFileURL(path.join(ROOT, 'ui/js/engine/index.js')).href);
const engine = createEngine(staticData);
const { constants } = engine;
const demo = readJson('demo.json');

const rows = [];
function bench(label, fn, { budgetMs = null, repeat = 1 } = {}) {
  // 先跑一次丢弃（JIT 预热），再计时
  try {
    fn();
  } catch (error) {
    rows.push({ label, ms: null, budgetMs, over: false, error: String(error && error.message ? error.message : error) });
    return null;
  }
  let last = null;
  const t0 = performance.now();
  for (let i = 0; i < repeat; i += 1) last = fn();
  const ms = (performance.now() - t0) / repeat;
  const over = budgetMs != null && ms > budgetMs;
  rows.push({ label, ms: +ms.toFixed(2), budgetMs, over });
  return last;
}

const rules = { ...constants.DEFAULT_RULES, dustTier: 'normal' };

// ---------------- 解析 / 建 ctx ----------------
const tParse0 = performance.now();
const snapshot = engine.parseSnapshot(demo);
const parseMs = performance.now() - tParse0;
rows.push({ label: 'parseSnapshot(demo 4 角色)', ms: +parseMs.toFixed(2), budgetMs: null, over: false });

const avatar = snapshot.avatars.find((a) => a.artifacts.goblet && a.artifacts.goblet.usable) || snapshot.avatars[0];
const presets = engine.listPresetProfiles(avatar);
const profile = engine.normalizeProfile(avatar, presets[0].profile);
const profileA = engine.normalizeProfile(avatar, { ...presets[0].profile, mode: 'A' });

let ctx = null;
bench('createContext（B 模式）', () => { ctx = engine.createContext({ snapshot, avatar, profile, rules }); });

// ---------------- 单件评估 ----------------
bench('evaluatePiece（单件估值，热）', () => engine.evaluatePiece(ctx, avatar.artifacts.goblet), { repeat: 200 });

// ---------------- 启圣之尘 ----------------
// 冷：新 ctx 第一次 analyzeDustPiece
bench('analyzeDustPiece（冷，新 ctx 首次）', () => {
  const c = engine.createContext({ snapshot, avatar, profile, rules });
  return engine.analyzeDustPiece(c, avatar.artifacts.goblet);
});
// 热：预构建树脂曲线后
bench('analyzeDustPiece（热，曲线已缓存）', () => {
  const c = engine.createContext({ snapshot, avatar, profile, rules });
  engine.makeResinCurve(c, 'goblet');
  return engine.analyzeDustPiece(c, avatar.artifacts.goblet);
});
bench('analyzeDustSlot（热，曲线已缓存）', () => {
  const c = engine.createContext({ snapshot, avatar, profile, rules });
  engine.makeResinCurve(c, 'goblet');
  return engine.analyzeDustSlot(c, 'goblet');
}, { budgetMs: 500 });

// A 模式单件
bench('analyzeDustPiece（A 模式，冷）', () => {
  const c = engine.createContext({ snapshot, avatar, profile: profileA, rules });
  return engine.analyzeDustPiece(c, avatar.artifacts.goblet);
});

// ---------------- 树脂曲线 ----------------
bench('makeResinCurve（冷，新 ctx）', () => {
  const c = engine.createContext({ snapshot, avatar, profile, rules });
  return engine.makeResinCurve(c, 'goblet');
});
bench('makeResinCurve（同 ctx 二次命中缓存）', () => engine.makeResinCurve(ctx, 'goblet'), { repeat: 50 });
{
  let total = 0;
  const c = engine.createContext({ snapshot, avatar, profile, rules });
  for (const slot of constants.SLOTS) {
    const t = performance.now();
    engine.makeResinCurve(c, slot);
    total += performance.now() - t;
  }
  rows.push({ label: 'makeResinCurve × 5 槽（冷）', ms: +total.toFixed(2), budgetMs: null, over: false });
}

// ---------------- 祝圣之霜 ----------------
let synthCtx = engine.createContext({ snapshot, avatar, profile, rules });
bench('listSynthCombos（goblet）', () => engine.listSynthCombos(synthCtx, 'goblet'), { repeat: 20 });
bench('analyzeSynthCombo（冷）', () => {
  const c = engine.createContext({ snapshot, avatar, profile, rules });
  return engine.analyzeSynthCombo(c, 'goblet', 'atkPct', ['cr', 'cd']);
}, { budgetMs: 500 });
bench('analyzeSynthCombo（热，曲线已缓存）', () => {
  const c = engine.createContext({ snapshot, avatar, profile, rules });
  engine.makeResinCurve(c, 'goblet');
  return engine.analyzeSynthCombo(c, 'goblet', 'atkPct', ['cr', 'cd']);
});
const synthSlotReport = bench('analyzeSynthSlot（热，曲线已缓存）', () => {
  const c = engine.createContext({ snapshot, avatar, profile, rules });
  engine.makeResinCurve(c, 'goblet');
  return engine.analyzeSynthSlot(c, 'goblet');
}, { budgetMs: 500 });

// ---------------- 全展柜榜单 ----------------
bench('crossCharacterReport（4 角色，含 5 槽 × 霜寻优）', () => {
  const ctxList = [];
  for (const av of snapshot.avatars) {
    const pr = engine.normalizeProfile(av, engine.listPresetProfiles(av)[0].profile);
    ctxList.push(engine.createContext({ snapshot, avatar: av, profile: pr, rules }));
  }
  return engine.crossCharacterReport(ctxList, { objective: 'resinPerCost' });
});

// ---------------- 输出 ----------------
const overBudget = rows.filter((r) => r.over);
console.log('\n=== verify 性能采样（Node ' + process.version + '）===');
for (const r of rows) {
  const budget = r.budgetMs != null ? `预算 ${r.budgetMs}ms` : '';
  const mark = r.over ? ' ⚠ 超标' : r.budgetMs != null ? ' ✓' : '';
  const ms = r.ms == null ? `ERROR: ${r.error}` : `${r.ms}ms`;
  console.log(`  ${r.label.padEnd(44, ' ')} ${ms.padStart(10)}  ${budget}${mark}`);
}
if (overBudget.length) console.log(`\n⚠ 超出契约 §7 预算 ${overBudget.length} 项`);
console.log(`\n祝圣之霜槽组合数：${synthSlotReport ? synthSlotReport.combos.length : 'n/a'}，剪枝 ${synthSlotReport ? synthSlotReport.prunedCount : 'n/a'}`);

fs.writeFileSync(
  path.join(HERE, 'perf-result.json'),
  JSON.stringify({ generatedAt: new Date().toISOString(), node: process.version, rows, synthCombos: synthSlotReport ? synthSlotReport.combos.length : null }, null, 2),
  'utf8'
);
console.log('已写入 tests/verify/perf-result.json');
