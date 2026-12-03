// 契约 §7：PMF 与独立固定种子蒙特卡洛对拍（引擎运行时禁止 MC，测试里仅用于验证）。
// 两组 ≥5e5 采样：重塑 B（N=5,k=2）与祝圣之霜 B（initial4 混合,k=2）；另加重塑 N=4。
import test from 'node:test';
import assert from 'node:assert/strict';
import { constants } from '../../ui/js/engine/index.js';
import { compileBEvaluator, substatPanelFactor } from '../../ui/js/engine/value.js';
import { statTierValues } from '../../ui/js/engine/parse.js';
import { makeContext, loadStatic, mulberry32, sampleClampedH, sampleBinomial, weightedSample } from './helpers.mjs';

const STORE = loadStatic().engine.staticData;
const TIER_CACHE = new Map();
function tierValues(key) {
  let t = TIER_CACHE.get(key);
  if (!t) {
    t = statTierValues(STORE, key);
    TIER_CACHE.set(key, t);
  }
  return t;
}
const tierValue = (rand, key) => {
  const t = tierValues(key);
  return t[Math.floor(rand() * 4)];
};

const SUB = constants.SUBSTAT_BY_KEY;
const PANEL = constants.SUBSTAT_PANEL;

function deltaFromValues(order, values, white) {
  const delta = {};
  for (let i = 0; i < order.length; i++) {
    const key = order[i];
    const dim = PANEL[key].dim;
    delta[dim] = (delta[dim] || 0) + values[i] * substatPanelFactor(key, white);
  }
  return delta;
}

/** 重塑蒙特卡洛：返回 { mean, win, n } */
function mcDust({ ctx, piece, targets, runs, seed, compiled }) {
  const rand = mulberry32(seed);
  const N = piece.upgradeCount;
  const k = ctx.rules.dustK;
  const idxA = piece.substats.findIndex((s) => s.key === targets[0]);
  const idxB = piece.substats.findIndex((s) => s.key === targets[1]);
  const others = [0, 1, 2, 3].filter((i) => i !== idxA && i !== idxB);
  const order = [idxA, idxB, ...others]; // 与 dustBranches 的 counts 顺序一致
  const keys = order.map((i) => piece.substats[i].key);
  const evaluator = compiled || compileBEvaluator(ctx, piece.slot, piece.mainKey, piece.mainValue, keys);
  let sum = 0;
  let win = 0;
  let legal = 0;
  for (let it = 0; it < runs; it++) {
    const h = sampleClampedH(rand, N, k);
    const h1 = sampleBinomial(rand, h, 0.5);
    const m1 = sampleBinomial(rand, N - h, 0.5);
    const counts = [h1, h - h1, m1, N - h - m1];
    const values = new Array(4);
    for (let i = 0; i < 4; i++) {
      const sub = piece.substats[order[i]];
      let v = sub.initial;
      for (let c = 0; c < counts[i]; c++) v += tierValue(rand, sub.key);
      values[i] = v;
    }
    evaluator.evaluate(deltaFromValues(keys, values, ctx.white));
    if (!evaluator.state.ok) continue;
    legal++;
    sum += evaluator.state.V;
    if (evaluator.state.V > 1 + 1e-9) win++;
  }
  return { mean: sum / legal, win: win / runs, n: runs, legal };
}

/** 祝圣之霜蒙特卡洛：随机初始条数 / 随机 2 条副词条 / 初始档位 / 保底强化 */
function mcSynth({ ctx, slot, mainKey, targets, runs, seed }) {
  const rand = mulberry32(seed);
  const engine = { constants };
  const mainDef = constants.MAIN_DEFS[mainKey];
  const mainstats = ctx.staticData.mainstats;
  const mainValue = Number(mainstats['5:20'][String(mainDef.propId)]);
  const pool = constants.SUBSTATS
    .filter((s) => !targets.includes(s.key) && s.propId !== mainDef.propId)
    .map((s) => ({ key: s.key, weight: s.weight }));
  // 固定维度（该 profile 无阈值/无 er 底线）→ 编译一次估值器
  const compiled = compileBEvaluator(ctx, slot, mainKey, mainValue, pool.map((x) => x.key));
  let sum = 0;
  let win = 0;
  let legal = 0;
  for (let it = 0; it < runs; it++) {
    const isFour = rand() < ctx.rules.initial4Prob;
    const N = isFour ? 5 : 4;
    const extra = weightedSample(rand, pool, 2);
    const keys = [targets[0], targets[1], extra[0].key, extra[1].key];
    const values = keys.map((key) => tierValue(rand, key));
    const h = sampleClampedH(rand, N, 2);
    const h1 = sampleBinomial(rand, h, 0.5);
    const m1 = sampleBinomial(rand, N - h, 0.5);
    const counts = [h1, h - h1, m1, N - h - m1];
    for (let i = 0; i < 4; i++) {
      for (let c = 0; c < counts[i]; c++) values[i] += tierValue(rand, keys[i]);
    }
    compiled.evaluate(deltaFromValues(keys, values, ctx.white));
    if (!compiled.state.ok) continue;
    legal++;
    sum += compiled.state.V;
    if (compiled.state.V > 1 + 1e-9) win++;
  }
  return { mean: sum / legal, win: win / runs, n: runs, legal };
}

const closeMean = (pmfMean, mcMean) => Math.abs(pmfMean - mcMean) / Math.max(1e-12, Math.abs(mcMean));
const closeWin = (pmfWin, mcWin) => Math.abs(pmfWin - mcWin);

test('MC 对拍：重塑 B 模式（甘雨生之花，N=5,k=2），5e5 次', () => {
  const { ctx, engine } = makeContext('甘雨', { profile: { erMin: 0 } });
  const piece = ctx.pieces.flower;
  const dust = engine.analyzeDustPiece(ctx, piece);
  const combo = dust.combos[0];
  assert.equal(combo.k, 2);
  const mc = mcDust({ ctx, piece, targets: combo.targets, runs: 500000, seed: 20261203 });
  assert.ok(closeMean(combo.stats.mean, mc.mean) < 1e-3, `均值相对误差 ${closeMean(combo.stats.mean, mc.mean)}`);
  assert.ok(closeWin(combo.win.pWin, mc.win) < 5e-3, `胜率差 ${closeWin(combo.win.pWin, mc.win)}`);
});

test('MC 对拍：重塑 B 模式（安柏生之花，N=4,k=2），5e5 次', () => {
  const { ctx, engine } = makeContext('安柏', { profile: { erMin: 0 } });
  const piece = ctx.pieces.flower;
  assert.equal(piece.upgradeCount, 4);
  const combo = engine.analyzeDustPiece(ctx, piece).combos[0];
  const mc = mcDust({ ctx, piece, targets: combo.targets, runs: 500000, seed: 7 });
  assert.ok(closeMean(combo.stats.mean, mc.mean) < 1e-3, `均值相对误差 ${closeMean(combo.stats.mean, mc.mean)}`);
  assert.ok(closeWin(combo.win.pWin, mc.win) < 5e-3, `胜率差 ${closeWin(combo.win.pWin, mc.win)}`);
});

test('MC 对拍：祝圣之霜 B 模式（沙 atkPct + cr/cd，initial4 混合），5e5 次', () => {
  const { ctx, engine } = makeContext('甘雨', { profile: { erMin: 0 } });
  const analysis = engine.analyzeSynthCombo(ctx, 'sands', 'atkPct', ['cr', 'cd']);
  const mc = mcSynth({ ctx, slot: 'sands', mainKey: 'atkPct', targets: ['cr', 'cd'], runs: 500000, seed: 99 });
  assert.ok(closeMean(analysis.stats.mean, mc.mean) < 1e-3, `均值相对误差 ${closeMean(analysis.stats.mean, mc.mean)}`);
  assert.ok(closeWin(analysis.win.pWin, mc.win) < 5e-3, `胜率差 ${closeWin(analysis.win.pWin, mc.win)}`);
});

test('MC 对拍：重塑 A 模式（甘雨生之花，N=5,k=2），2e5 次', () => {
  const { ctx, engine } = makeContext('甘雨', { profile: { mode: 'A', erMin: 0 } });
  const piece = ctx.pieces.flower;
  const dust = engine.analyzeDustPiece(ctx, piece);
  const combo = dust.combos[0];
  const rand = mulberry32(1234);
  const N = piece.upgradeCount;
  const k = ctx.rules.dustK;
  const idxA = piece.substats.findIndex((s) => s.key === combo.targets[0]);
  const idxB = piece.substats.findIndex((s) => s.key === combo.targets[1]);
  const others = [0, 1, 2, 3].filter((i) => i !== idxA && i !== idxB);
  const order = [idxA, idxB, ...others];
  let sum = 0;
  let win = 0;
  const runs = 200000;
  for (let it = 0; it < runs; it++) {
    const h = sampleClampedH(rand, N, k);
    const h1 = sampleBinomial(rand, h, 0.5);
    const m1 = sampleBinomial(rand, N - h, 0.5);
    const counts = [h1, h - h1, m1, N - h - m1];
    const subs = order.map((si, oi) => {
      const sub = piece.substats[si];
      let v = sub.initial;
      for (let c = 0; c < counts[oi]; c++) v += tierValue(rand, sub.key);
      return { key: sub.key, initial: sub.initial, value: v, rolls: [] };
    });
    const candidate = { ...piece, substats: subs };
    const ev = engine.evaluatePiece(ctx, candidate);
    if (!ev.ok) continue;
    sum += ev.V;
    if (ev.V > combo.oldV + 1e-9) win++;
  }
  const mcMean = sum / runs;
  assert.ok(closeMean(combo.stats.mean, mcMean) < 2e-3, `A 模式均值相对误差 ${closeMean(combo.stats.mean, mcMean)}`);
  assert.ok(closeWin(combo.win.pWin, win / runs) < 1e-2, `A 模式胜率差 ${closeWin(combo.win.pWin, win / runs)}`);
});
