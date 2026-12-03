// 契约 §5.6 / §5.8：启圣之尘精确分布、指标、六组合寻优、单槽分析。
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeContext } from './helpers.mjs';

const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;
let cached = null;
function ganyu(opts = {}) {
  if (!opts.profile && !opts.rules) {
    if (!cached) cached = makeContext('甘雨');
    return cached;
  }
  return makeContext('甘雨', opts);
}

test('analyzeDustPiece：6 个二组合、best = combos[0]、返回形状完整', () => {
  const { ctx, engine } = ganyu();
  const piece = ctx.pieces.flower;
  const dust = engine.analyzeDustPiece(ctx, piece);
  assert.equal(dust.ok, true);
  assert.equal(dust.kind, 'dust');
  assert.equal(dust.combos.length, 6);
  assert.equal(dust.bestIndex, 0);
  assert.deepEqual(dust.bestTargets, dust.combos[0].targets);
  assert.equal(dust.piece, piece);
  // 6 组合 = C(4,2)，目标词条都来自该件
  const keys = piece.substats.map((s) => s.key).sort();
  const seen = new Set();
  for (const combo of dust.combos) {
    assert.equal(combo.targets.length, 2);
    assert.notEqual(combo.targets[0], combo.targets[1]);
    for (const t of combo.targets) assert.ok(keys.includes(t));
    const pairKey = combo.targets.slice().sort().join('|');
    assert.ok(!seen.has(pairKey), `重复组合 ${pairKey}`);
    seen.add(pairKey);
    assert.equal(combo.kind, 'dust');
    assert.equal(combo.mode, 'B');
    assert.equal(combo.cost, engine.constants.SLOT_DEFS.flower.dustCost);
    assert.equal(combo.oldV, 1);
    assert.equal(combo.k, ctx.rules.dustK);
    assert.deepEqual(Object.keys(combo.delta).sort(), ['eNet', 'ePct', 'ePositive']);
    assert.deepEqual(Object.keys(combo.win).sort(), ['pDown', 'pInvalid', 'pTie', 'pWin']);
    assert.deepEqual(Object.keys(combo.risk).sort(), ['crDown', 'dmgDown', 'erBreak']);
    const r = combo.resin;
    for (const key of ['Rold', 'Rnew', 'saved', 'savedPerCost', 'capped']) assert.ok(key in r, key);
    for (const v of [r.Rold, r.Rnew, r.saved, r.savedPerCost]) assert.ok(Number.isFinite(v));
    assert.ok(r.saved >= 0);
    // combos 按 scorePerCost 降序
    for (let i = 1; i < dust.combos.length; i++) {
      assert.ok(dust.combos[i - 1].scorePerCost >= dust.combos[i].scorePerCost - 1e-9);
    }
  }
  assert.equal(dust.scorePerCost, dust.combos[0].scorePerCost);
});

test('analyzeDustPiece：PMF / 直方图 / 分位点 / 胜率 / 期望一致性', () => {
  const { ctx, engine } = ganyu();
  const dust = engine.analyzeDustPiece(ctx, ctx.pieces.sands);
  const a = dust.combos[0];
  const legalMass = a.pmf.reduce((s, [, p]) => s + p, 0);
  assert.ok(near(legalMass, 1 - a.win.pInvalid, 1e-6), `pmf 质量和 ${legalMass} vs 1-pInvalid ${1 - a.win.pInvalid}`);
  assert.ok(near(a.win.pWin + a.win.pTie + a.win.pDown, legalMass, 1e-9));
  assert.equal(a.risk.dmgDown, a.win.pDown);
  // hist
  assert.equal(a.hist.bins.length, 40);
  const histMass = a.hist.bins.reduce((s, b) => s + b.p, 0);
  assert.ok(near(histMass, legalMass, 1e-9));
  assert.ok(near(a.hist.min, a.pmf[0][0]));
  assert.ok(near(a.hist.max, a.pmf[a.pmf.length - 1][0]));
  // stats
  assert.ok(a.stats.p50 <= a.stats.p90 + 1e-9);
  assert.ok(a.stats.p90 <= a.stats.p95 + 1e-9);
  assert.ok(a.stats.p95 <= a.stats.max + 1e-9);
  const meanByPmf = a.pmf.reduce((s, [v, p]) => s + v * p, 0) / legalMass;
  assert.ok(Math.abs(a.stats.mean - meanByPmf) < 2e-6);
  // delta：eNet = Σ p(V-oldV)，ePositive = Σ_{V>oldV} p(V-oldV)
  let eNet = 0;
  let ePos = 0;
  for (const [v, p] of a.pmf) {
    eNet += p * (v - a.oldV);
    if (v > a.oldV + 1e-9) ePos += p * (v - a.oldV);
  }
  assert.ok(near(a.delta.eNet, eNet, 2e-6));
  assert.ok(near(a.delta.ePositive, ePos, 2e-6));
  assert.ok(near(a.delta.ePct, a.delta.ePositive / a.oldV, 1e-9));
  // resin：saved 口径 = R(旧值 + 正收益期望) − R(旧值)，R 单调不减
  if (!a.resin.capped) {
    assert.ok(near(a.resin.Rold, Math.max(1e-12, a.resin.Rold)));
    assert.ok(a.resin.saved >= 0);
  }
  assert.ok(near(a.scorePerCost, a.resin.savedPerCost, 1e-12));
});

test('analyzeDustPiece：k 随 dustTier 切换（2/3/4）', () => {
  const piece = ganyu().ctx.pieces.flower;
  for (const [tier, k] of [['normal', 2], ['advanced', 3], ['oracle', 4]]) {
    const { ctx, engine } = makeContext('甘雨', { rules: { dustTier: tier } });
    const dust = engine.analyzeDustPiece(ctx, piece);
    for (const combo of dust.combos) assert.equal(combo.k, k);
  }
});

test('analyzeDustPiece：非法/不可用圣遗物返回 ok:false + 中文说明', () => {
  const { ctx, engine } = ganyu();
  const bad = { ...ctx.pieces.flower, usable: false, warnings: ['测试'] };
  for (const input of [null, bad]) {
    let res;
    assert.doesNotThrow(() => {
      res = engine.analyzeDustPiece(ctx, input);
    });
    assert.equal(res.ok, false);
    assert.ok(res.combos.length === 0);
    assert.ok(res.warnings.length > 0 && res.warnings.every((w) => /[\u4e00-\u9fa5]/.test(w)));
  }
});

test('analyzeDustSlot：返回 piece / view / analysis / best；空槽位安全', () => {
  const { ctx, engine } = ganyu();
  const slot = engine.analyzeDustSlot(ctx, 'goblet');
  assert.equal(slot.slot, 'goblet');
  assert.equal(slot.pieces.length, 1);
  const entry = slot.pieces[0];
  assert.ok(entry.piece);
  assert.ok(entry.view && entry.view.setName && entry.view.mainLabel && entry.view.mainValueText);
  assert.ok(Array.isArray(entry.view.substatTexts) && entry.view.substatTexts.length === 4);
  assert.equal(entry.analysis.kind, 'dust');
  assert.ok(Array.isArray(entry.analysis.combos) && entry.analysis.combos.length === 6);
  assert.equal(slot.best, entry.analysis);
  // 空槽位
  const fakeAvatar = JSON.parse(JSON.stringify(ctx.avatar));
  fakeAvatar.artifacts.flower = null;
  const emptyCtx = engine.createContext({ snapshot: ctx.snapshot, avatar: fakeAvatar, profile: ctx.profile, rules: {} });
  const empty = engine.analyzeDustSlot(emptyCtx, 'flower');
  assert.equal(empty.pieces.length, 0);
  assert.equal(empty.best, null);
  assert.ok(empty.warnings.length > 0);
});

test('性能：analyzeDustPiece / analyzeDustSlot 在缓存后就绪（< 50ms / < 500ms）', () => {
  const { ctx, engine } = ganyu();
  // 预热树脂曲线
  engine.makeResinCurve(ctx, 'flower');
  const t1 = performance.now();
  engine.analyzeDustPiece(ctx, ctx.pieces.flower);
  const dt1 = performance.now() - t1;
  assert.ok(dt1 < 50, `analyzeDustPiece 热态耗时 ${dt1.toFixed(1)}ms`);
  const t2 = performance.now();
  engine.analyzeDustSlot(ctx, 'flower');
  const dt2 = performance.now() - t2;
  assert.ok(dt2 < 500, `analyzeDustSlot 热态耗时 ${dt2.toFixed(1)}ms`);
});
