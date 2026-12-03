// 契约 §5.2 / 规范 v2 §4：Enka v1 响应解析（真实样例逐件还原）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadStatic, loadDemoRaw, loadDemoSnapshot, tryReadJson, DATA_DIR, FIXTURE_DIR } from './helpers.mjs';
import { join } from 'node:path';

const { engine, staticData } = loadStatic();
const MAINSTATS = staticData.mainstats;
const SETS = staticData.sets || {};

function displayValue(stat, substat) {
  const shown = Number(substat.statValue);
  return stat.pct ? shown / 100 : shown;
}

test('parseSnapshot：真实 demo 响应解析成功、4 角色、5 槽、无 warning', () => {
  const raw = loadDemoRaw();
  const snap = engine.parseSnapshot(raw);
  assert.equal(snap.ok, true);
  assert.equal(snap.avatars.length, 4);
  assert.equal(snap.uid, String(raw.uid));
  assert.equal(snap.nickname, raw.playerInfo.nickname);
  assert.equal(snap.warnings.length, 0, snap.warnings.join('；'));
  for (const avatar of snap.avatars) {
    assert.ok(avatar.avatarId > 10000000);
    assert.ok(avatar.name && avatar.name.length > 0);
    assert.ok(avatar.base.hp > 0 && avatar.base.atk > 0 && avatar.base.def > 0);
    assert.ok(avatar.panel.hp > 0 && avatar.panel.atk > 0);
    for (const slot of engine.constants.SLOTS) {
      const piece = avatar.artifacts[slot];
      assert.ok(piece, `${avatar.name} 缺少 ${slot}`);
      assert.equal(piece.slot, slot);
      assert.equal(piece.rarity, 5);
      assert.equal(piece.level, 20);
      assert.equal(piece.usable, true, `${avatar.name} ${slot} 应可用：${piece.warnings.join('；')}`);
      assert.equal(piece.warnings.length, 0, `${avatar.name} ${slot}：${piece.warnings.join('；')}`);
      assert.equal(piece.substats.length, 4);
      assert.ok([3, 4].includes(piece.initialCount));
      assert.equal(piece.upgradeCount, piece.initialCount === 3 ? 4 : 5);
      assert.equal(piece.upgradeRolls, piece.upgradeCount);
      const listLen = piece.raw.reliquary.appendPropIdList.length;
      assert.equal(listLen, piece.initialCount === 3 ? 8 : 9);
      // 主词条值来自 mainstats["5:20"]
      const mainDef = engine.constants.MAIN_DEFS[piece.mainKey];
      assert.equal(piece.mainValue, MAINSTATS['5:20'][String(mainDef.propId)]);
      // 套装名用 setId 兜底（demo 的 setNameTextMapHash 在当前 locs 里缺失是已知的）
      if (SETS[String(piece.setId)]) assert.equal(piece.setName, SETS[String(piece.setId)]);
    }
  }
});

test('parseSnapshot：副词条终值与 flat.reliquarySubstats 展示值在展示精度内一致', () => {
  const snap = loadDemoSnapshot();
  let checked = 0;
  for (const avatar of snap.avatars) {
    for (const slot of engine.constants.SLOTS) {
      const piece = avatar.artifacts[slot];
      const shown = new Map();
      for (const s of piece.raw.flat.reliquarySubstats) {
        const key = engine.constants.FIGHT_PROP_TO_KEY[s.appendPropId];
        const stat = engine.constants.SUBSTAT_BY_KEY[key];
        shown.set(stat.propId, displayValue(stat, s));
      }
      for (const sub of piece.substats) {
        const stat = engine.constants.SUBSTAT_BY_KEY[sub.key];
        const display = shown.get(stat.propId);
        assert.ok(display != null, `${avatar.name} ${slot} 展示缺少 ${sub.key}`);
        const tol = stat.pct ? 0.00051 : 0.51;
        assert.ok(
          Math.abs(display - sub.value) <= tol,
          `${avatar.name} ${slot} ${sub.key}: 还原 ${sub.value} vs 展示 ${display}`,
        );
        checked++;
      }
    }
  }
  assert.ok(checked >= 20 * 4);
});

test('parseSnapshot：初始值来自 appendPropIdList 前 4 项，rolls 档位在四档内', () => {
  const snap = loadDemoSnapshot();
  for (const avatar of snap.avatars) {
    for (const slot of engine.constants.SLOTS) {
      const piece = avatar.artifacts[slot];
      const ids = piece.raw.reliquary.appendPropIdList;
      const affixes = staticData.affixes;
      // 前 4 项：每个类型首次出现即为初始值
      const initialSeen = new Map();
      for (let i = 0; i < 4; i++) {
        const def = affixes[String(ids[i])];
        assert.ok(def, `affix ${ids[i]} 缺失`);
        const propId = def[0];
        if (!initialSeen.has(propId)) initialSeen.set(propId, def[1]);
      }
      for (const sub of piece.substats) {
        const stat = engine.constants.SUBSTAT_BY_KEY[sub.key];
        assert.equal(sub.initial, initialSeen.get(stat.propId), `${avatar.name} ${slot} ${sub.key} 初值`);
      }
      // 档位数量 = 强化次数
      const totalRolls = piece.substats.reduce((a, s) => a + s.rolls.length, 0);
      assert.equal(totalRolls, piece.upgradeCount);
      for (const sub of piece.substats) {
        for (const tier of sub.rolls) {
          assert.ok([0.7, 0.8, 0.9, 1.0].some((t) => Math.abs(t - tier) < 1e-9), `非法档位 ${tier}`);
        }
      }
    }
  }
});

test('parseSnapshot：展示值不参与反推 —— 篡改展示值只产生 warning，不影响还原结果', () => {
  const raw = JSON.parse(JSON.stringify(loadDemoRaw()));
  const avatar = raw.avatarInfoList[0];
  const relic = avatar.equipList.find((e) => e.reliquary);
  const before = engine.parseSnapshot(raw);
  const beforePiece = before.avatars[0].artifacts[relic.flat.equipType === 'EQUIP_BRACER' ? 'flower' : 'flower'];
  // 把所有展示副词条改成离谱值
  relic.flat.reliquarySubstats = relic.flat.reliquarySubstats.map((s) => ({ ...s, statValue: Number(s.statValue) + 100 }));
  const after = engine.parseSnapshot(raw);
  const afterPiece = after.avatars[0].artifacts.flower;
  assert.deepEqual(afterPiece.substats, beforePiece.substats);
  assert.ok(afterPiece.warnings.some((w) => w.includes('展示值') || w.includes('不一致')), afterPiece.warnings.join('；'));
});

test('parseSnapshot：非法输入返回 ok:false + 中文 warnings，不抛异常', () => {
  for (const bad of [null, undefined, {}, { avatarInfoList: [] }, 42, '{"bad": true}', 'not json']) {
    let snap;
    assert.doesNotThrow(() => {
      snap = engine.parseSnapshot(bad);
    });
    assert.equal(snap.ok, false, `输入 ${JSON.stringify(bad)} 应失败`);
    assert.ok(Array.isArray(snap.warnings) && snap.warnings.length > 0);
    assert.ok(snap.warnings.every((w) => typeof w === 'string' && w.length > 0));
  }
  // 空展柜：给出明确中文提示
  const empty = engine.parseSnapshot({ uid: '123', playerInfo: { nickname: 'x' }, avatarInfoList: [] });
  assert.equal(empty.ok, false);
  assert.ok(empty.warnings.some((w) => w.includes('没有角色') || w.includes('展柜')));
});

test('parseSnapshot：武器与面板字段', () => {
  const snap = loadDemoSnapshot();
  const ganyu = snap.avatars.find((a) => a.name === '甘雨');
  assert.ok(ganyu.weapon, '甘雨应解析出武器');
  assert.ok(ganyu.weapon.name && ganyu.weapon.name.length > 0);
  assert.equal(ganyu.weapon.rarity, 5);
  assert.ok(ganyu.weapon.baseAtk > 0);
  assert.ok(ganyu.weapon.subStat && ganyu.weapon.subStat.key);
  assert.equal(ganyu.constellation, 0); // 无 talentIdList = C0
  assert.equal(ganyu.element, 'Ice');
  assert.ok(ganyu.panel.dmg.cryo > 0);
  const amber = snap.avatars.find((a) => a.name === '安柏');
  assert.equal(amber.constellation, 6); // talentIdList 6 项 = 满命
  assert.ok(amber.panel.em > 0);
});

test('parsePiece：4★ / 非 +20 标记 usable=false 但仍可解析展示', () => {
  const raw = JSON.parse(JSON.stringify(loadDemoRaw()));
  const avatar = raw.avatarInfoList[0];
  const relic = avatar.equipList.find((e) => e.reliquary);
  relic.reliquary.level = 17; // 实际 +16
  const snap = engine.parseSnapshot(raw);
  const piece = snap.avatars[0].artifacts.flower;
  assert.equal(piece.level, 16);
  assert.equal(piece.usable, false);
  assert.ok(piece.warnings.some((w) => w.includes('+20')));
  assert.equal(piece.substats.length, 4);
});

test('parsePiece：未知 affix id / propId 只 warning 不 throw', () => {
  const raw = JSON.parse(JSON.stringify(loadDemoRaw()));
  const avatar = raw.avatarInfoList[0];
  const relic = avatar.equipList.find((e) => e.reliquary);
  relic.reliquary.appendPropIdList[4] = 999999; // 未知档位
  let piece;
  assert.doesNotThrow(() => {
    const snap = engine.parseSnapshot(raw);
    piece = snap.avatars[0].artifacts.flower;
  });
  assert.ok(piece.warnings.some((w) => w.includes('未知副词条')), piece.warnings.join('；'));
});
