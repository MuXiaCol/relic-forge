// 契约 §5.5：双模式估值（A 加权词条 / B 面板稀释）、充能底线、暴击截断、阈值分段。
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeContext, makePiece } from './helpers.mjs';

const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;
let cachedGanyu = null;
function ganyu(opts = {}) {
  if (!opts.profile && !opts.rules) {
    if (!cachedGanyu) cachedGanyu = makeContext('甘雨');
    return cachedGanyu;
  }
  return makeContext('甘雨', opts);
}

test('B 模式：当前实装件的 V 恒为 1（所有槽位）', () => {
  const { ctx, engine } = ganyu();
  for (const slot of engine.constants.SLOTS) {
    const piece = ctx.pieces[slot];
    const ev = engine.evaluatePiece(ctx, piece);
    assert.equal(ev.ok, true, `${slot} 应合法`);
    assert.ok(near(ev.V, 1, 1e-9), `${slot} V=${ev.V}`);
  }
});

test('B 模式：加暴击率/暴击伤害的候选件 V > 1，加废词条 V < 1', () => {
  const { ctx, engine, avatar } = ganyu();
  const oldPiece = ctx.pieces.flower;
  const good = makePiece({
    slot: 'flower', mainKey: 'hpFlat', mainValue: 4780,
    subs: [{ key: 'cr', value: 0.35 }, { key: 'cd', value: 0.7 }, { key: 'atkPct', value: 0.4 }, { key: 'em', value: 100 }],
  });
  const bad = makePiece({
    slot: 'flower', mainKey: 'hpFlat', mainValue: 4780,
    subs: [{ key: 'hpFlat', value: 900 }, { key: 'defFlat', value: 80 }, { key: 'defPct', value: 0.2 }, { key: 'hpPct', value: 0.2 }],
  });
  const evGood = engine.evaluatePiece(ctx, good);
  const evBad = engine.evaluatePiece(ctx, bad);
  assert.ok(evGood.V > 1.1, `好件 V=${evGood.V}`);
  assert.ok(evBad.V < 1, `废件 V=${evBad.V}`);
  // 攻击力主词条对攻击直伤角色应有增益
  const atkMain = makePiece({ slot: 'flower', mainKey: 'atkPct', mainValue: 0.466, subs: good.substats });
  assert.ok(engine.evaluatePiece(ctx, atkMain).V > evGood.V);
});

test('B 模式：暴击率溢出截断（crCap）——超过 100% 的 CR 不再提升', () => {
  const base = makeContext('甘雨', { profile: { buffs: { cr: 0.8 } } }); // 面板 CR ≈ 1.28 > 1
  const { ctx, engine } = base;
  const subsBase = [{ key: 'atkPct', value: 0.3 }, { key: 'cd', value: 0.6 }, { key: 'em', value: 80 }];
  const lowCr = makePiece({ slot: 'flower', mainKey: 'hpFlat', mainValue: 4780, subs: [...subsBase, { key: 'cr', value: 0.05 }] });
  const highCr = makePiece({ slot: 'flower', mainKey: 'hpFlat', mainValue: 4780, subs: [...subsBase, { key: 'cr', value: 0.2 }] });
  const vLow = engine.evaluatePiece(ctx, lowCr).V;
  const vHigh = engine.evaluatePiece(ctx, highCr).V;
  assert.ok(near(vHigh, vLow, 1e-9), `CR 溢出后 V 应相同：${vHigh} vs ${vLow}`);
  // 关掉 crCap 后就有差异
  const noCap = makeContext('甘雨', { profile: { buffs: { cr: 0.8 } }, rules: { crCap: false } });
  const nvLow = noCap.engine.evaluatePiece(noCap.ctx, lowCr).V;
  const nvHigh = noCap.engine.evaluatePiece(noCap.ctx, highCr).V;
  assert.ok(nvHigh > nvLow, `crCap=false 时 CR 仍应提升：${nvHigh} vs ${nvLow}`);
});

test('B 模式：充能硬底线 hard → 候选 ok=false；soft → 乘惩罚系数', () => {
  const { ctx } = ganyu();
  const erMin = ctx.panel.er + 0.1;
  const hard = makeContext('甘雨', { profile: { erMin }, rules: { erMode: 'hard' } });
  const soft = makeContext('甘雨', { profile: { erMin }, rules: { erMode: 'soft', erPenalty: 0.5 } });
  const piece = hard.ctx.pieces.flower; // 该件带 ER 副词条，替换后总充能不变
  const hardEv = hard.engine.evaluatePiece(hard.ctx, piece);
  const softEv = soft.engine.evaluatePiece(soft.ctx, piece);
  const plainEv = ganyu().engine.evaluatePiece(ganyu().ctx, piece);
  assert.equal(hardEv.ok, false);
  assert.ok(near(softEv.V, plainEv.V * 0.5, 1e-9), `soft V=${softEv.V} plain=${plainEv.V}`);
  // erMin=0 时恒合法
  assert.equal(plainEv.ok, true);
});

test('B 模式：阈值分段 —— 候选把 ATK 推过阈值后收益降权', () => {
  const { ctx } = ganyu();
  // 阈值设在当前面板 ATK 附近，wPost 降权
  const threshold = [{ stat: 'atk', T: ctx.panel.atk, wPre: 1, wPost: 0.2 }];
  const withThr = makeContext('甘雨', { profile: { thresholds: threshold } });
  const piece = makePiece({
    slot: 'flower', mainKey: 'hpFlat', mainValue: 4780,
    subs: [{ key: 'atkPct', value: 0.35 }, { key: 'cr', value: 0.2 }, { key: 'cd', value: 0.5 }, { key: 'em', value: 80 }],
  });
  const vPlain = ganyu().engine.evaluatePiece(ganyu().ctx, piece).V;
  const vThr = withThr.engine.evaluatePiece(withThr.ctx, piece).V;
  assert.ok(vThr < vPlain - 1e-9, `阈值后 V 应下降：${vThr} vs ${vPlain}`);
  // 不改变 ATK 的候选：阈值不改变其相对值
  const noAtk = makePiece({
    slot: 'flower', mainKey: 'hpFlat', mainValue: 4780,
    subs: [{ key: 'hpPct', value: 0.2 }, { key: 'defPct', value: 0.2 }, { key: 'em', value: 80 }, { key: 'er', value: 0.2 }],
  });
  const a = ganyu().engine.evaluatePiece(ganyu().ctx, noAtk).V;
  const b = withThr.engine.evaluatePiece(withThr.ctx, noAtk).V;
  assert.ok(near(a, b, 1e-6), `无 ATK 变化时 V 应基本不变：${a} vs ${b}`);
});

test('A 模式：旧件分 = oldV，加有效词条提升、权重为 0 的词条无影响', () => {
  const { ctx, engine } = makeContext('甘雨', { profile: { mode: 'A' } });
  const oldPiece = ctx.pieces.flower;
  const oldScore = ctx.oldA.flower;
  assert.ok(oldScore > 0);
  const evOld = engine.evaluatePiece(ctx, oldPiece);
  assert.ok(near(evOld.V, oldScore, 1e-9), `A 模式旧件分 ${evOld.V} vs ${oldScore}`);
  // 只有 cr/cd/atkPct/em 权重大；造一件更强的
  const strong = makePiece({
    slot: 'flower', mainKey: 'hpFlat', mainValue: 4780,
    subs: [{ key: 'cr', value: 0.3 }, { key: 'cd', value: 0.6 }, { key: 'atkPct', value: 0.35 }, { key: 'em', value: 90 }],
  });
  const weak = makePiece({
    slot: 'flower', mainKey: 'hpFlat', mainValue: 4780,
    subs: [{ key: 'hpFlat', value: 900 }, { key: 'defFlat', value: 80 }, { key: 'defPct', value: 0.2 }, { key: 'hpPct', value: 0.3 }],
  });
  const sv = engine.evaluatePiece(ctx, strong).V;
  const wv = engine.evaluatePiece(ctx, weak).V;
  assert.ok(sv > oldScore, `强件 ${sv} 应大于旧件分 ${oldScore}`);
  assert.ok(wv < oldScore, `废件 ${wv} 应小于旧件分 ${oldScore}`);
});

test('A 模式：暴击贡献截断到剩余空间', () => {
  const { ctx } = makeContext('甘雨', { profile: { mode: 'A', buffs: { cr: 1.0 } } });
  const mk = (cr) => makePiece({
    slot: 'flower', mainKey: 'hpFlat', mainValue: 4780,
    subs: [{ key: 'cr', value: cr }, { key: 'cd', value: 0.4 }, { key: 'atkPct', value: 0.2 }, { key: 'em', value: 50 }],
  });
  const { engine } = makeContext('甘雨');
  // 面板 CR 已 > 100%，剩余空间为 0 → 不同 CR 词条得分一致
  const a = engine.evaluatePiece(ctx, mk(0.03)).V;
  const b = engine.evaluatePiece(ctx, mk(0.3)).V;
  assert.ok(near(a, b, 1e-9), `CR 溢出处 ${a} vs ${b}`);
});

test('A 模式：不计主词条（契约 §5.5 只算副词条）', () => {
  const { ctx, engine } = makeContext('甘雨', { profile: { mode: 'A' } });
  const subs = [{ key: 'cr', value: 0.1 }, { key: 'cd', value: 0.2 }, { key: 'atkPct', value: 0.2 }, { key: 'em', value: 50 }];
  const atkMain = makePiece({ slot: 'flower', mainKey: 'atkPct', mainValue: 0.466, subs });
  const hpMain = makePiece({ slot: 'flower', mainKey: 'hpFlat', mainValue: 4780, subs });
  const vAtk = engine.evaluatePiece(ctx, atkMain).V;
  const vHp = engine.evaluatePiece(ctx, hpMain).V;
  assert.ok(near(vAtk, vHp, 1e-12), `A 模式分数不应受主词条影响：${vAtk} vs ${vHp}`);
});

test('A 模式：权重全 0 的退化流派 — 分数为 0 且分析不崩', () => {
  const { ctx, engine } = makeContext('甘雨', {
    profile: {
      mode: 'A',
      weights: { hpFlat: 0, hpPct: 0, atkFlat: 0, atkPct: 0, defFlat: 0, defPct: 0, em: 0, er: 0, cr: 0, cd: 0 },
    },
  });
  const piece = ctx.pieces.flower;
  const ev = engine.evaluatePiece(ctx, piece);
  assert.equal(ev.V, 0);
  const dust = engine.analyzeDustPiece(ctx, piece);
  assert.equal(dust.ok, true);
  assert.equal(dust.oldV, ctx.oldA.flower || 0);
  assert.equal(dust.win.pWin, 0);
  assert.equal(dust.win.pTie, 1);
  assert.ok(Number.isFinite(dust.stats.mean));
  assert.equal(dust.pmf.length, 1);
  assert.equal(dust.pmf[0][0], 0);
});

test('evaluatePiece：非法/不可用圣遗物返回 ok:false 不 throw', () => {
  const { ctx, engine } = ganyu();
  for (const bad of [null, undefined, {}, { slot: 'flower', usable: false, warnings: [] }]) {
    let res;
    assert.doesNotThrow(() => {
      res = engine.evaluatePiece(ctx, bad);
    });
    assert.equal(res.ok, false);
    assert.ok(res.warnings.length > 0);
  }
});

test('充能底线读取 profile.erMin（契约 §5.4）：hard 全非法 / soft 乘惩罚', () => {
  const { engine } = ganyu();
  // erMin=3 不可达 → 所有候选非法
  const hard = makeContext('甘雨', { profile: { erMin: 3 } });
  const dust = hard.engine.analyzeDustPiece(hard.ctx, hard.ctx.pieces.flower);
  assert.ok(Math.abs(dust.win.pInvalid - 1) < 1e-9, `pInvalid=${dust.win.pInvalid}`);
  assert.equal(dust.pmf.length, 0);
  assert.ok(Math.abs(dust.risk.erBreak - 1) < 1e-6);
  assert.equal(hard.engine.evaluatePiece(hard.ctx, hard.ctx.pieces.flower).ok, false);
  const synth = hard.engine.analyzeSynthCombo(hard.ctx, 'sands', 'atkPct', ['cr', 'cd']);
  assert.ok(Math.abs(synth.win.pInvalid - 1) < 1e-9);
  // 掉落基准：全非法 → S=0、R 截断到 cap
  const curve = hard.engine.makeResinCurve(hard.ctx, 'flower');
  assert.equal(curve.at(1).S, 0);
  assert.equal(curve.at(1).capped, true);
  // soft：不非法，但整段乘 erPenalty
  const soft = makeContext('甘雨', { profile: { erMin: 3 }, rules: { erMode: 'soft', erPenalty: 0.5 } });
  const softDust = soft.engine.analyzeDustPiece(soft.ctx, soft.ctx.pieces.flower);
  assert.ok(softDust.win.pInvalid < 1e-9);
  assert.ok(softDust.risk.erBreak > 0);
  assert.ok(softDust.win.pWin < 0.5);
  // soft 模式下同组合 V 是 hard 数值的 0.5 倍（用均值对比）
  const plain = makeContext('甘雨', { profile: { erMin: 0 } });
  const plainDust = plain.engine.analyzeDustPiece(plain.ctx, plain.ctx.pieces.flower);
  const plainCombo = plainDust.combos.find((c) => c.targets.join('|') === softDust.targets.join('|'));
  const softCombo = softDust;
  assert.ok(near(softCombo.stats.mean, plainCombo.stats.mean * 0.5, 1e-6), `soft 均值 ${softCombo.stats.mean} vs 一半 ${plainCombo.stats.mean * 0.5}`);
});

test('规则校验：非法参数抛中文 Error', () => {
  const { engine, avatar, snapshot } = ganyu();
  const profile = engine.listPresetProfiles(avatar)[0].profile;
  const badRules = [
    { dustTier: 'ultra' },
    { erMode: 'mid' },
    { objective: 'x' },
    { initial4Prob: 1.5 },
    { tailCapResin: -1 },
  ];
  for (const rules of badRules) {
    assert.throws(
      () => engine.createContext({ snapshot, avatar, profile, rules }),
      (err) => err instanceof Error && /[\u4e00-\u9fa5]/.test(err.message),
      JSON.stringify(rules),
    );
  }
});
