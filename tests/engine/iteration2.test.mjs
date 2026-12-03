// 迭代 2 §B 增量验收：反推主词条池 / 4 件套白名单 / 树脂 poolHint / 性能与分箱。
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadStatic, loadDemoSnapshot, loadDemoRaw, findAvatar, makeContext, makePiece } from './helpers.mjs';

const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;
const { engine, staticData } = loadStatic();
const snapshot = loadDemoSnapshot();

function cloneAvatar(avatar) {
  return JSON.parse(JSON.stringify(avatar));
}

function withSetHash(avatar, hashes) {
  const av = cloneAvatar(avatar);
  let i = 0;
  for (const slot of engine.constants.SLOTS) {
    const piece = av.artifacts[slot];
    if (!piece) continue;
    piece.setNameHash = hashes[i] != null ? hashes[i] : piece.setNameHash;
    i++;
  }
  return av;
}

// ---------------- B1 反推主词条池 ----------------
test('B1 inferProfile：已装备的沙/杯/头只保留当前主词条', () => {
  const av = cloneAvatar(findAvatar(snapshot, '甘雨'));
  av.artifacts.goblet.mainKey = 'em'; // 构造 EM 杯角色
  const profile = engine.inferProfile(av);
  assert.deepEqual(profile.mains.goblet, ['em']);
  // 沙/头同样只保留当前主词条
  assert.deepEqual(profile.mains.sands, [av.artifacts.sands.mainKey]);
  assert.deepEqual(profile.mains.circlet, [av.artifacts.circlet.mainKey]);
  // 未装备部位回退默认池
  const av2 = cloneAvatar(av);
  av2.artifacts.circlet = null;
  const p2 = engine.inferProfile(av2);
  assert.ok(p2.mains.circlet.length >= 1);
  assert.notDeepEqual(p2.mains.circlet, [av.artifacts.circlet.mainKey]);
});

test('B1 预设路径不受影响：显式 mains 优先', () => {
  const av = findAvatar(snapshot, '甘雨');
  const preset = engine.listPresetProfiles(av)[0].profile;
  const normalized = engine.normalizeProfile(av, preset);
  assert.deepEqual(normalized.mains.goblet, preset.mains.goblet);
});

// ---------------- B2 4 件套白名单 ----------------
test('B2 describeSetBonus：4 件同套触发、3 件/2 件不触发、可关闭', () => {
  const av = findAvatar(snapshot, '安柏');
  const hash = '730759547'; // 逐影猎人 cr +36%
  const four = withSetHash(av, [hash, hash, hash, hash, av.artifacts.circlet.setNameHash]);
  const profile = engine.normalizeProfile(four, { autoSetBonus: true });
  const res4 = engine.describeSetBonus(four, profile);
  assert.equal(res4.enabled, true);
  assert.equal(res4.detected.length, 1);
  assert.equal(res4.detected[0].setNameHash, hash);
  assert.equal(res4.detected[0].count, 4);
  assert.ok(near(res4.buffs.cr, 0.36));

  const three = withSetHash(av, [hash, hash, hash, av.artifacts.goblet.setNameHash, av.artifacts.circlet.setNameHash]);
  assert.equal(engine.describeSetBonus(three, profile).detected.length, 0);

  const two = withSetHash(av, [hash, hash, av.artifacts.sands.setNameHash, av.artifacts.goblet.setNameHash, av.artifacts.circlet.setNameHash]);
  assert.equal(engine.describeSetBonus(two, profile).detected.length, 0);

  const off = engine.normalizeProfile(four, { autoSetBonus: false });
  const resOff = engine.describeSetBonus(four, off);
  assert.equal(resOff.enabled, false);
  assert.deepEqual(resOff.buffs, {});
});

test('B2 buildContext：自动 4 件套 buffs 叠加进 ctx 并影响估值', () => {
  const av = findAvatar(snapshot, '安柏');
  const hash = '730759547';
  const four = withSetHash(av, [hash, hash, hash, hash, av.artifacts.circlet.setNameHash]);
  const baseProfile = engine.listPresetProfiles(av)[0].profile;
  const onCtx = engine.createContext({
    snapshot, avatar: four, profile: { ...baseProfile, autoSetBonus: true }, rules: {},
  });
  const offCtx = engine.createContext({
    snapshot, avatar: four, profile: { ...baseProfile, autoSetBonus: false }, rules: {},
  });
  assert.equal(onCtx.setBonus.enabled, true);
  assert.equal(onCtx.setBonus.detected.length, 1);
  assert.ok(onCtx.buffsPanel.cr - offCtx.buffsPanel.cr > 0.35);
  // 暴击套装应让候选件 CR 收益出现差异（截断前）：同候选 CR 件在开/关下 oldD 不同
  const piece = makePiece({
    slot: 'flower', mainKey: 'hpFlat', mainValue: 4780,
    subs: [{ key: 'cr', value: 0.2 }, { key: 'cd', value: 0.4 }, { key: 'atkPct', value: 0.3 }, { key: 'em', value: 60 }],
  });
  const onV = engine.evaluatePiece(onCtx, piece).V;
  const offV = engine.evaluatePiece(offCtx, piece).V;
  assert.ok(Number.isFinite(onV) && Number.isFinite(offV));
  assert.notEqual(onV, offV);
});

test('B2 真实 Enka 6.x：setNameTextMapHash 更新时按 setId 命中穹境示现之夜 +30% CR', () => {
  const av = findAvatar(snapshot, '安柏');
  const clone = withSetHash(av, []);
  // 模拟真实用户快照：4 件 setId=15041（穹境示现之夜），但 setNameTextMapHash 是新 hash（旧白名单查不到）
  for (const slot of ['plume', 'sands', 'goblet', 'circlet']) {
    clone.artifacts[slot].setId = 15041;
    clone.artifacts[slot].setNameHash = '3690673363';
  }
  const profile = engine.normalizeProfile(clone, { autoSetBonus: true });
  const res = engine.describeSetBonus(clone, profile);
  assert.equal(res.detected.length, 1);
  assert.equal(res.detected[0].setName, '穹境示现之夜');
  assert.equal(res.detected[0].count, 4);
  assert.ok(near(res.buffs.cr, 0.30));

  // 3 件（同 setId）不触发
  const three = cloneAvatar(clone);
  three.artifacts.circlet.setId = 15027;
  three.artifacts.circlet.setNameHash = '2538235187';
  assert.equal(engine.describeSetBonus(three, profile).detected.length, 0);
});

test('B2 parse：EM 主词条展示取整（187 vs 186.5）不再误报 warning', () => {
  const raw = JSON.parse(JSON.stringify(loadDemoRaw()));
  const relic = raw.avatarInfoList[0].equipList.find((e) => e.reliquary);
  relic.flat.reliquaryMainstat = { mainPropId: 'FIGHT_PROP_ELEMENT_MASTERY', statValue: 187 };
  const snap = engine.parseSnapshot(raw);
  const piece = snap.avatars[0].artifacts.flower;
  assert.equal(piece.mainKey, 'em');
  assert.equal(piece.mainValue, 186.5);
  assert.ok(!piece.warnings.some((w) => w.includes('主词条展示值')), piece.warnings.join('；'));
});

test('B2 parse：piece.setNameHash / avatar.icon 字段（icon 允许 data-dev 未就绪时 null）', () => {
  for (const av of snapshot.avatars) {
    assert.ok('icon' in av);
    assert.ok(av.icon === null || /^UI_AvatarIcon_[A-Za-z0-9_]+$/.test(av.icon), String(av.icon));
    for (const slot of engine.constants.SLOTS) {
      const piece = av.artifacts[slot];
      assert.ok('setNameHash' in piece);
      assert.ok(piece.setNameHash === null || typeof piece.setNameHash === 'string');
      assert.equal(piece.setNameHash, String(piece.raw.flat.setNameTextMapHash));
    }
  }
});

// ---------------- B3 perMain / poolHint ----------------
test('B3 curve.perMain：S(v) = Σ weight·tail(v)，且 tail 为条件尾概率', () => {
  const { ctx } = makeContext('甘雨');
  const curve = engine.makeResinCurve(ctx, 'goblet');
  assert.ok(Array.isArray(curve.perMain));
  for (const entry of curve.perMain) {
    assert.ok(entry.mainKey);
    assert.ok(entry.weight > 0 && entry.weight <= 1);
    assert.equal(typeof entry.tail, 'function');
    assert.ok(entry.tail(curve.min) <= 1 + 1e-9);
    assert.equal(entry.tail(curve.max + 10), 0);
  }
  const weightSum = curve.perMain.reduce((a, e) => a + e.weight, 0);
  // 未在 profile.mains 中的主词条不参与；权重按原始 P_main 计（不重归一，契约 §5.7）
  assert.ok(weightSum > 0 && weightSum <= 1 + 1e-12, `perMain 权重和 ${weightSum}`);
  for (const v of [curve.min, 0.9, 1, 1.03, curve.max]) {
    const combined = curve.perMain.reduce((a, e) => a + e.weight * e.tail(v), 0);
    assert.ok(near(combined, curve.at(v).S, 1e-9), `v=${v} Σ=${combined} S=${curve.at(v).S}`);
  }
});

test('B3 poolHint：多主词条池且其他主词条明显更优时给出提示；单主词条池无提示', () => {
  const av = findAvatar(snapshot, '甘雨');
  const baseProfile = engine.listPresetProfiles(av)[0].profile;
  const multiProfile = engine.normalizeProfile(av, { ...baseProfile, mains: { ...baseProfile.mains, goblet: ['cryoDmg', 'atkPct'] } });
  const multiCtx = engine.createContext({ snapshot, avatar: av, profile: multiProfile, rules: {} });
  const weak = engine.analyzeSynthCombo(multiCtx, 'goblet', 'atkPct', ['cr', 'cd']);
  const hint = weak.resin.poolHint;
  assert.ok(hint, '多主词条池应给出 poolHint');
  assert.ok(hint.message.includes('冰元素伤害加成'), hint.message);
  assert.equal(hint.currentMainKey, 'atkPct');
  assert.equal(hint.otherMainKey, 'cryoDmg');
  assert.ok(hint.otherShare > hint.currentShare);

  const strong = engine.analyzeSynthCombo(multiCtx, 'goblet', 'cryoDmg', ['cr', 'cd']);
  if (strong.resin.poolHint) {
    // 若仍提示，必须指向另一个主词条而不是自己
    assert.notEqual(strong.resin.poolHint.otherMainKey, 'cryoDmg');
  }

  // 单主词条池：无提示
  const singleProfile = engine.normalizeProfile(av, { ...baseProfile, mains: { ...baseProfile.mains, goblet: ['cryoDmg'] } });
  const singleCtx = engine.createContext({ snapshot, avatar: av, profile: singleProfile, rules: {} });
  const single = engine.analyzeSynthCombo(singleCtx, 'goblet', 'cryoDmg', ['cr', 'cd']);
  assert.equal(single.resin.poolHint, null);
});

// ---------------- B4 分箱 / 剪枝 / 概率守恒 / 性能 ----------------
test('B4 分箱：尘保持精确，霜按 Mode 分箱（A 0.05 / B 0.001）', () => {
  const b = makeContext('甘雨', { profile: { mode: 'B' } });
  const dust = b.engine.analyzeDustPiece(b.ctx, b.ctx.pieces.flower);
  // 尘：PMF 值仍按 1e-6 精度（存在非 0.001 整数倍的取值）
  assert.ok(dust.pmf.some(([v]) => Math.abs(Math.round(v * 1000) - v * 1000) > 1e-6));
  const synth = b.engine.analyzeSynthCombo(b.ctx, 'sands', 'atkPct', ['cr', 'cd']);
  for (const [v] of synth.pmf) {
    assert.ok(Math.abs(v / 0.001 - Math.round(v / 0.001)) < 1e-6, `霜 B 分箱 v=${v}`);
  }
  const a = makeContext('甘雨', { profile: { mode: 'A' } });
  const synthA = a.engine.analyzeSynthCombo(a.ctx, 'sands', 'atkPct', ['cr', 'cd']);
  for (const [v] of synthA.pmf) {
    assert.ok(Math.abs(v / 0.05 - Math.round(v / 0.05)) < 1e-6, `霜 A 分箱 v=${v}`);
  }
  // 概率守恒
  const mass = synth.pmf.reduce((s, [, p]) => s + p, 0);
  assert.ok(Math.abs(mass - (1 - synth.win.pInvalid)) < 1e-6);
  const massA = synthA.pmf.reduce((s, [, p]) => s + p, 0);
  assert.ok(Math.abs(massA - (1 - synthA.win.pInvalid)) < 1e-6);
});

test('B4 兜底：权重全 0 / 只有 1 个正权重时，每个合法主词条仍有候选组合', () => {
  const allZero = {
    hpFlat: 0, hpPct: 0, atkFlat: 0, atkPct: 0, defFlat: 0, defPct: 0, em: 0, er: 0, cr: 0, cd: 0,
  };
  for (const weights of [allZero, { ...allZero, cr: 1 }]) {
    const { ctx, engine: eng } = makeContext('甘雨', { profile: { weights } });
    for (const slot of eng.constants.SLOTS) {
      const accepted = (ctx.profile.mains[slot] || []).filter((k) => eng.constants.SLOT_DEFS[slot].mains.includes(k));
      const combos = eng.listSynthCombos(ctx, slot);
      assert.ok(combos.length > 0, `${slot} 兜底后应有组合`);
      const comboMains = new Set(combos.map((c) => c.mainKey));
      for (const mainKey of accepted) {
        assert.ok(comboMains.has(mainKey), `${slot}/${mainKey} 不应为空`);
        const own = combos.filter((c) => c.mainKey === mainKey);
        assert.ok(own.length >= 1, `${slot}/${mainKey} 至少 1 个目标词条对`);
      }
      const view = eng.analyzeSynthSlot(ctx, slot);
      assert.ok(view.best, `${slot} 兜底后应有 best`);
    }
  }
});

test('B4 剪枝：霜目标词条只取权重前 4，组合数 ≤ 6×主词条数，prunedCount 合理', () => {  const { ctx } = makeContext('甘雨');
  const weights = ctx.profile.weights;
  const top4 = engine.constants.SUBSTAT_KEYS
    .filter((k) => (weights[k] || 0) > 0)
    .sort((a, b) => (weights[b] || 0) - (weights[a] || 0) || engine.constants.SUBSTAT_KEYS.indexOf(a) - engine.constants.SUBSTAT_KEYS.indexOf(b))
    .slice(0, 4);
  for (const slot of engine.constants.SLOTS) {
    const view = engine.analyzeSynthSlot(ctx, slot);
    assert.ok(view.combos.length > 0, `${slot} 应仍有组合`);
    const mains = new Set(view.combos.map((c) => c.mainKey));
    assert.ok(view.combos.length <= 6 * mains.size, `${slot} combos=${view.combos.length} mains=${mains.size}`);
    for (const c of view.combos) {
      for (const t of c.targets) assert.ok(top4.includes(t), `${slot} 目标 ${t} 不在权重前 4`);
    }
    assert.ok(view.prunedCount > 0);
  }
});

test('B4 性能：Mode B 霜单槽 ≤1.5s、跨角色榜单 ≤12s、dust 不退化', () => {
  const ctxs = snapshot.avatars.map((av) => {
    const profile = engine.listPresetProfiles(av)[0].profile;
    return engine.createContext({ snapshot, avatar: av, profile: { ...profile, mode: 'B' }, rules: {} });
  });
  // 预热树脂曲线
  for (const ctx of ctxs) engine.makeResinCurve(ctx, 'goblet');
  const t1 = performance.now();
  const synth = engine.analyzeSynthSlot(ctxs[0], 'goblet');
  const dt1 = performance.now() - t1;
  assert.ok(synth.combos.length > 0);
  assert.ok(dt1 < 1500, `霜单槽 ${dt1.toFixed(0)}ms`);
  const t2 = performance.now();
  const report = engine.crossCharacterReport(ctxs);
  const dt2 = performance.now() - t2;
  assert.ok(report.dust.length === 20 && report.synth.length >= 15);
  assert.ok(dt2 < 12000, `跨角色榜单 ${dt2.toFixed(0)}ms`);
  const t3 = performance.now();
  const dustSlot = engine.analyzeDustSlot(ctxs[0], 'flower');
  const dt3 = performance.now() - t3;
  assert.ok(dustSlot.best);
  assert.ok(dt3 < 50, `dust 单槽 ${dt3.toFixed(0)}ms`);
});
