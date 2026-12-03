// 契约 §5.6 / §5.8：祝圣之霜解算、寻优、跨角色榜单、profile 归一化 / 反推 / 预设。
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeContext, loadStatic, loadDemoSnapshot, findAvatar } from './helpers.mjs';
import { compareAnalysis } from '../../ui/js/engine/optimize.js';

const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;
let cached = null;
function ganyu(opts = {}) {
  if (!opts.profile && !opts.rules) {
    if (!cached) cached = makeContext('甘雨');
    return cached;
  }
  return makeContext('甘雨', opts);
}

test('listSynthCombos：主词条合法、目标不与主词条同名、不剪枝零权重对', () => {
  const { ctx, engine } = ganyu();
  for (const slot of engine.constants.SLOTS) {
    const combos = engine.listSynthCombos(ctx, slot);
    assert.ok(combos.length > 0, `${slot} 应有可行组合`);
    for (const c of combos) {
      assert.ok(engine.constants.SLOT_DEFS[slot].mains.includes(c.mainKey), `${slot} 主词条 ${c.mainKey}`);
      assert.equal(c.targets.length, 2);
      assert.notEqual(c.targets[0], c.targets[1]);
      for (const t of c.targets) {
        assert.ok(engine.constants.SUBSTAT_BY_KEY[t]);
        assert.notEqual(
          engine.constants.SUBSTAT_BY_KEY[t].propId,
          engine.constants.MAIN_DEFS[c.mainKey].propId,
          `${slot} ${c.mainKey} 与目标 ${t} 同名`,
        );
      }
      assert.ok(c.mainWeight > 0 && c.mainWeight <= 1);
      assert.equal(c.legal, true);
    }
    // 主词条权重（同一槽位）之和 ≈ 1
    const byMain = new Map();
    for (const c of combos) if (!byMain.has(c.mainKey)) byMain.set(c.mainKey, c.mainWeight);
    if (slot !== 'flower' && slot !== 'plume') {
      const sum = [...byMain.values()].reduce((a, b) => a + b, 0);
      assert.ok(Math.abs(sum - 1) < 1e-9, `${slot} mainWeight 和 ${sum}`);
    }
  }
});

test('analyzeSynthCombo：形状与概率不变量', () => {
  const { ctx, engine } = ganyu();
  const mainKey = 'atkPct';
  const targets = ['cr', 'cd'];
  const a = engine.analyzeSynthCombo(ctx, 'sands', mainKey, targets);
  assert.equal(a.kind, 'synth');
  assert.equal(a.mode, 'B');
  assert.equal(a.k, 2);
  assert.equal(a.mainKey, mainKey);
  assert.equal(a.mainLabel, engine.constants.MAIN_DEFS[mainKey].label);
  assert.deepEqual(a.targets, targets);
  assert.deepEqual(a.targetLabels, targets.map((k) => engine.constants.SUBSTAT_BY_KEY[k].label));
  assert.equal(a.cost, engine.constants.SLOT_DEFS.sands.synthCost);
  assert.equal(a.oldV, 1);
  const pmfMass = a.pmf.reduce((s, [, p]) => s + p, 0);
  assert.ok(near(pmfMass, 1 - a.win.pInvalid, 1e-6));
  assert.ok(a.hist.bins.length === 40);
  assert.ok(a.stats.p50 <= a.stats.p90 && a.stats.p90 <= a.stats.p95);
  assert.ok(a.resin.saved >= 0);
  assert.ok(Number.isFinite(a.scorePerCost));
  assert.ok(a.win.pWin > 0 && a.win.pWin < 1);
});

test('analyzeSynthCombo：参数非法时抛中文 Error', () => {
  const { ctx, engine } = ganyu();
  const cases = [
    ['bad-slot', 'atkPct', ['cr', 'cd']],
    ['sands', 'unknownMain', ['cr', 'cd']],
    ['sands', 'cr', ['atkPct', 'cd']], // 主词条不适用于沙
    ['sands', 'atkPct', ['cr']],
    ['sands', 'atkPct', ['cr', 'cr']],
    ['sands', 'atkPct', ['atkPct', 'cd']], // 目标与主词条同名
    ['sands', 'atkPct', ['cr', 'unknownSub']],
  ];
  for (const [slot, mainKey, targets] of cases) {
    assert.throws(
      () => engine.analyzeSynthCombo(ctx, slot, mainKey, targets),
      (err) => err instanceof Error && /[\u4e00-\u9fa5]/.test(err.message),
      `${slot}/${mainKey}/${targets}`,
    );
  }
});

test('analyzeSynthSlot：返回 {slot, combos:[{mainKey, mainLabel, targets, targetLabels, analysis}], best}', () => {
  const { ctx, engine } = ganyu();
  const slotView = engine.analyzeSynthSlot(ctx, 'circlet');
  assert.equal(slotView.slot, 'circlet');
  assert.ok(Array.isArray(slotView.combos) && slotView.combos.length > 0);
  assert.ok(slotView.best && slotView.best.analysis === slotView.combos[0].analysis);
  assert.equal(typeof slotView.prunedCount, 'number');
  for (const combo of slotView.combos) {
    assert.equal(combo.mainKey, combo.analysis.mainKey);
    assert.equal(combo.mainLabel, combo.analysis.mainLabel);
    assert.deepEqual(combo.targets, combo.analysis.targets);
    assert.deepEqual(combo.targetLabels, combo.analysis.targetLabels);
  }
  // 降序
  for (let i = 1; i < slotView.combos.length; i++) {
    const prev = slotView.combos[i - 1].analysis;
    const cur = slotView.combos[i].analysis;
    assert.ok(prev.scorePerCost >= cur.scorePerCost - 1e-9 || Math.abs(prev.scorePerCost - cur.scorePerCost) < 1e-9 * Math.max(1, Math.abs(prev.scorePerCost)));
  }
});

test('analyzeSynthSlot：onProgress 分片回调', () => {
  const { ctx, engine } = ganyu();
  const calls = [];
  engine.analyzeSynthSlot(ctx, 'flower', { onProgress: (p) => calls.push(p) });
  assert.ok(calls.length > 0);
  const last = calls[calls.length - 1];
  assert.equal(last.done, last.total);
  assert.ok(last.phase);
});

test('crossCharacterReport：单 ctx 也能返回 {dust, synth}，元素字段齐全且降序', () => {
  const { ctx, engine } = ganyu();
  const report = engine.crossCharacterReport([ctx], { objective: 'resinPerCost' });
  assert.ok(Array.isArray(report.dust) && report.dust.length === 5);
  assert.ok(Array.isArray(report.synth) && report.synth.length === 5);
  for (const entry of [...report.dust, ...report.synth]) {
    for (const key of ['uid', 'avatarId', 'avatarName', 'slot', 'slotLabel', 'source', 'mainLabel', 'subtitle', 'analysis', 'mode']) {
      assert.ok(key in entry, key);
    }
    assert.ok(['dust', 'synth'].includes(entry.source));
    assert.ok(entry.analysis.kind === entry.source);
    assert.equal(entry.mode, entry.analysis.mode);
    assert.equal(entry.avatarName, ctx.avatar.name);
  }
  // 排序口径：主键 scorePerCost（近乎持平用胜率作次级键），与引擎 compareAnalysis 一致
  for (let i = 1; i < report.dust.length; i++) {
    assert.ok(compareAnalysis(report.dust[i - 1].analysis, report.dust[i].analysis, 'resinPerCost') <= 1e-12, 'dust 未按目标口径排序');
  }
  for (let i = 1; i < report.synth.length; i++) {
    assert.ok(compareAnalysis(report.synth[i - 1].analysis, report.synth[i].analysis, 'resinPerCost') <= 1e-12, 'synth 未按目标口径排序');
  }
});

test('normalizeProfile：raw=null 返回完整默认 profile，且不抛异常', () => {
  const { engine } = ganyu();
  const avatar = findAvatar(loadDemoSnapshot(), '甘雨');
  const p = engine.normalizeProfile(avatar, null);
  assert.ok(p.archetype && p.mode && p.element);
  assert.equal(p.mode, 'B');
  assert.equal(p.weights && typeof p.weights.atkPct, 'number');
  for (const slot of engine.constants.SLOTS) assert.ok(Array.isArray(p.mains[slot]) && p.mains[slot].length > 0);
  assert.ok(Array.isArray(p.thresholds));
  assert.ok(p.erMin >= 0);
  assert.ok(p.emCurve && p.emCurve.base > 0);
  // 非法 raw 也不抛
  for (const bad of [undefined, 1, 'x', [], { archetype: 'nope', mode: 'C', weights: { cr: 5 }, thresholds: 'x' }]) {
    assert.doesNotThrow(() => engine.normalizeProfile(avatar, bad));
  }
});

test('inferProfile / listPresetProfiles：预设优先、无预设走反推、形状正确', () => {
  const { engine } = loadStatic();
  const snapshot = loadDemoSnapshot();
  for (const avatar of snapshot.avatars) {
    const list = engine.listPresetProfiles(avatar);
    assert.ok(Array.isArray(list) && list.length > 0);
    for (const item of list) {
      assert.ok(item.profile && item.profile.archetype);
      assert.ok(['preset', 'inferred'].includes(item.source));
      assert.ok(item.confidence >= 0 && item.confidence <= 1);
    }
    const inferred = engine.inferProfile(avatar);
    assert.ok(inferred.archetype && inferred.weights);
    assert.equal(inferred.mode === 'A' || inferred.mode === 'B', true);
  }
  // 无预设角色应走 inferred
  const fake = { avatarId: 99999999, name: '测试角色', element: 'Fire', artifacts: {}, weapon: null };
  const list = engine.listPresetProfiles(fake);
  assert.equal(list.length, 1);
  assert.equal(list[0].source, 'inferred');
});

test('A 模式祝圣之霜：主词条折算使不同主词条可比，oldV = A 旧件分', () => {
  const { ctx, engine } = makeContext('甘雨', { profile: { mode: 'A' } });
  const a1 = engine.analyzeSynthCombo(ctx, 'sands', 'atkPct', ['cr', 'cd']);
  assert.equal(a1.mode, 'A');
  assert.equal(a1.oldV, ctx.oldA.sands);
  const a2 = engine.analyzeSynthCombo(ctx, 'sands', 'em', ['cr', 'cd']);
  // 主词条不同 → 分布均值应不同（主词条折成等价词条）
  assert.ok(Math.abs(a1.stats.mean - a2.stats.mean) > 1e-6, `A 模式跨主词条无差异：${a1.stats.mean} vs ${a2.stats.mean}`);
  assert.ok(a1.oldV > 0);
});
