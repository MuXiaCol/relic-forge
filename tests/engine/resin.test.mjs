// 契约 §5.7 / 规范 v2 §3.4：等价节省体力（精确尾概率 S_slot(v) / R(v) / capped / 缓存）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeContext } from './helpers.mjs';

let cached = null;
function ganyu(opts = {}) {
  if (!opts.profile && !opts.rules) {
    if (!cached) cached = makeContext('甘雨');
    return cached;
  }
  return makeContext('甘雨', opts);
}

test('makeResinCurve：形状 / S 量级 / R 公式 / 同一 ctx 缓存复用', () => {
  const { ctx, engine } = ganyu();
  const curve = engine.makeResinCurve(ctx, 'flower');
  assert.equal(typeof curve.at, 'function');
  assert.equal(curve.slot, 'flower');
  assert.equal(curve.mode, 'B');
  assert.ok(curve.mass > 0.99 && curve.mass <= 1 + 1e-9);
  assert.ok(Array.isArray(curve.STable) && curve.STable.length > 0);
  const at1 = curve.at(1);
  assert.ok(at1.S > 0 && at1.S <= 1, `S(1)=${at1.S}`);
  assert.ok(at1.R > 0);
  const rules = ctx.rules;
  const expected = rules.resinPerRun / (rules.fiveStarPerRun * rules.targetSetProb * rules.slotProb * at1.S);
  assert.ok(Math.abs(at1.R - expected) / expected < 1e-9, `R 公式不一致 ${at1.R} vs ${expected}`);
  // 缓存：同一 ctx 内同对象
  assert.equal(engine.makeResinCurve(ctx, 'flower'), curve);
  assert.ok(ctx.cache.size >= 1);
});

test('S(v) 单调不增；R(v) 单调不减（规范 v2 §3.4 定义：尾概率越小所需树脂越多）', () => {
  const { ctx, engine } = ganyu();
  const curve = engine.makeResinCurve(ctx, 'flower');
  // 契约 §5.6 括注「R 随 v 单调递减」与 §5.7 公式矛盾；这里按 §5.7 公式/规范 §3.4 验证 R 单调不减。
  const grid = [];
  const min = curve.STable[0][0];
  const max = curve.STable[curve.STable.length - 1][0];
  for (let i = 0; i <= 60; i++) grid.push(min + ((max - min) * i) / 60);
  let prevS = Infinity;
  let prevR = -Infinity;
  for (const v of grid) {
    const { S, R } = curve.at(v);
    assert.ok(S <= prevS + 1e-12, `S 非单调：v=${v} S=${S} prev=${prevS}`);
    if (!Number.isNaN(R)) assert.ok(R >= prevR - 1e-9, `R 非单调：v=${v} R=${R} prev=${prevR}`);
    prevS = S;
    prevR = R;
  }
});

test('R 的 tailCap 截断生效', () => {
  const { ctx, engine } = ganyu();
  const curve = engine.makeResinCurve(ctx, 'flower');
  const far = curve.at(1e6);
  assert.equal(far.S, 0);
  assert.equal(far.R, ctx.rules.tailCapResin);
  assert.equal(far.capped, true);
  // 极小值：S 接近 1，R 很小
  const low = curve.at(-1e6);
  assert.ok(low.S >= 0.999);
  assert.equal(low.capped, false);
});

test('主词条池收窄后 S 不会变大（P_main 不重归一）', () => {
  // 甘雨杯：预设接受 cryoDmg + atkPct；收窄为只接受 cryoDmg 后 S 应 ≤ 原 S
  const wide = ganyu();
  const narrow = makeContext('甘雨', { profile: { mains: { goblet: ['cryoDmg'] } } });
  const cWide = wide.engine.makeResinCurve(wide.ctx, 'goblet');
  const cNarrow = narrow.engine.makeResinCurve(narrow.ctx, 'goblet');
  for (const v of [0.9, 1.0, 1.02, 1.05, 1.1]) {
    assert.ok(cNarrow.at(v).S <= cWide.at(v).S + 1e-12, `v=${v} narrow=${cNarrow.at(v).S} wide=${cWide.at(v).S}`);
  }
});

test('性能：makeResinCurve 单槽冷启动 < 2s', () => {
  const fresh = makeContext('甘雨'); // 新 ctx，无缓存
  const t = performance.now();
  fresh.engine.makeResinCurve(fresh.ctx, 'sands');
  const dt = performance.now() - t;
  assert.ok(dt < 2000, `makeResinCurve 冷启动 ${dt.toFixed(0)}ms`);
});

test('A 模式也有树脂曲线且单调', () => {
  const aCtx = makeContext('甘雨', { profile: { mode: 'A' } });
  const curve = aCtx.engine.makeResinCurve(aCtx.ctx, 'flower');
  assert.ok(curve.mass > 0);
  let prevS = Infinity;
  let prevR = -Infinity;
  const arr = curve.STable;
  const lo = arr[Math.floor(arr.length * 0.1)][0];
  const hi = arr[Math.floor(arr.length * 0.9)][0];
  for (let i = 0; i <= 20; i++) {
    const v = lo + ((hi - lo) * i) / 20;
    const { S, R } = curve.at(v);
    assert.ok(S <= prevS + 1e-12);
    assert.ok(R >= prevR - 1e-9);
    prevS = S;
    prevR = R;
  }
});
