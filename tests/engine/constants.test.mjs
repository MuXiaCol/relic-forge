// 契约 §5.9 / 规范 v2 §1.2 / §1.3：常量与规范一致。
import test from 'node:test';
import assert from 'node:assert/strict';
import { constants, createEngine } from '../../ui/js/engine/index.js';
import { loadStatic } from './helpers.mjs';

const {
  SUBSTATS, SUBSTAT_KEYS, MAIN_DEFS, SLOT_DEFS, SLOTS, MAIN_DROP_WEIGHTS,
  TIERS, ELEMENTS, ARCHETYPES, DEFAULT_RULES,
} = constants;

test('10 条副词条：propId / 满档值 / 抽样权重与规范 §1.2 一致', () => {
  assert.equal(SUBSTATS.length, 10);
  assert.deepEqual(SUBSTAT_KEYS, SUBSTATS.map((s) => s.key));
  const expected = {
    hpFlat: { propId: 2, max: 298.75, weight: 6 },
    atkFlat: { propId: 5, max: 19.45, weight: 6 },
    defFlat: { propId: 8, max: 23.15, weight: 6 },
    hpPct: { propId: 3, max: 0.0583, weight: 4 },
    atkPct: { propId: 6, max: 0.0583, weight: 4 },
    defPct: { propId: 9, max: 0.0729, weight: 4 },
    em: { propId: 28, max: 23.31, weight: 4 },
    er: { propId: 23, max: 0.0648, weight: 4 },
    cr: { propId: 20, max: 0.0389, weight: 3 },
    cd: { propId: 22, max: 0.0777, weight: 3 },
  };
  for (const s of SUBSTATS) {
    assert.deepEqual({ propId: s.propId, max: s.max, weight: s.weight }, expected[s.key], s.key);
  }
});

test('四档成长 = 0.7 / 0.8 / 0.9 / 1.0', () => {
  assert.deepEqual(TIERS, [0.7, 0.8, 0.9, 1.0]);
});

test('主词条定义：propId 与契约 §5.9 一致', () => {
  const expected = {
    hpFlat: 2, hpPct: 3, atkFlat: 5, atkPct: 6, defFlat: 8, defPct: 9, em: 28, er: 23, cr: 20, cd: 22,
    heal: 26, physicalDmg: 30, pyroDmg: 40, electroDmg: 41, hydroDmg: 42, dendroDmg: 43, anemoDmg: 44, geoDmg: 45, cryoDmg: 46,
  };
  for (const [key, propId] of Object.entries(expected)) {
    assert.equal(MAIN_DEFS[key].propId, propId, key);
    assert.ok(MAIN_DEFS[key].label.length > 0, key);
  }
});

test('槽位消耗 / 合法主词条池', () => {
  assert.deepEqual(SLOTS, ['flower', 'plume', 'sands', 'goblet', 'circlet']);
  assert.equal(SLOT_DEFS.flower.dustCost, 1);
  assert.equal(SLOT_DEFS.plume.dustCost, 1);
  assert.equal(SLOT_DEFS.sands.dustCost, 2);
  assert.equal(SLOT_DEFS.goblet.dustCost, 2);
  assert.equal(SLOT_DEFS.circlet.dustCost, 2);
  assert.deepEqual(
    ['flower', 'plume', 'sands', 'goblet', 'circlet'].map((s) => SLOT_DEFS[s].synthCost),
    [1, 1, 2, 4, 3],
  );
  assert.deepEqual(SLOT_DEFS.flower.mains, ['hpFlat']);
  assert.deepEqual(SLOT_DEFS.plume.mains, ['atkFlat']);
  assert.deepEqual(SLOT_DEFS.sands.mains, ['hpPct', 'atkPct', 'defPct', 'er', 'em']);
  assert.ok(SLOT_DEFS.goblet.mains.includes('cryoDmg'));
  assert.ok(SLOT_DEFS.circlet.mains.includes('heal'));
  // 主词条不能是另外 2 个部位的合法项
  assert.ok(!SLOT_DEFS.sands.mains.includes('cr'));
  assert.ok(!SLOT_DEFS.circlet.mains.includes('er'));
});

test('主词条掉落权重（规范 §1.3）：各槽位概率和为 1', () => {
  const sum = (slot) => Object.values(MAIN_DROP_WEIGHTS[slot]).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum('flower') - 1) < 1e-12);
  assert.ok(Math.abs(sum('plume') - 1) < 1e-12);
  assert.ok(Math.abs(sum('sands') - 1) < 1e-9, `sands=${sum('sands')}`);
  assert.ok(Math.abs(sum('goblet') - 1) < 1e-9, `goblet=${sum('goblet')}`);
  assert.ok(Math.abs(sum('circlet') - 1) < 1e-9, `circlet=${sum('circlet')}`);
  assert.equal(MAIN_DROP_WEIGHTS.sands.em, 0.1);
  assert.equal(MAIN_DROP_WEIGHTS.goblet.em, 0.025);
  assert.equal(MAIN_DROP_WEIGHTS.circlet.cr, 0.1);
  // 杯子的 7 系元素伤 + 物伤各 5%
  const gobletDmg = ['pyroDmg', 'electroDmg', 'hydroDmg', 'dendroDmg', 'anemoDmg', 'geoDmg', 'cryoDmg', 'physicalDmg'];
  for (const key of gobletDmg) assert.equal(MAIN_DROP_WEIGHTS.goblet[key], 0.05, key);
});

test('元素映射 / 模板 / 默认规则', () => {
  assert.equal(ELEMENTS.Ice.propId, 46);
  assert.equal(ELEMENTS.Electric.propId, 41);
  assert.equal(ELEMENTS.None.propId, null);
  assert.equal(ARCHETYPES.length, 6); // 契约把攻击/生命/防御直伤拆成 3 个 key（规范 5 套模板）
  assert.equal(DEFAULT_RULES.dustTier, 'normal');
  assert.equal(DEFAULT_RULES.initial4Prob, 0.2);
  assert.equal(DEFAULT_RULES.dropInitial4Prob, 0.2);
  assert.equal(DEFAULT_RULES.crCap, true);
  assert.equal(DEFAULT_RULES.erMode, 'hard');
  assert.equal(DEFAULT_RULES.erPenalty, 0.5);
  assert.equal(DEFAULT_RULES.objective, 'resinPerCost');
  assert.equal(DEFAULT_RULES.resinPerRun, 20);
  assert.equal(DEFAULT_RULES.fiveStarPerRun, 1.065);
  assert.equal(DEFAULT_RULES.targetSetProb, 0.5);
  assert.equal(DEFAULT_RULES.slotProb, 0.2);
  assert.equal(DEFAULT_RULES.tailCapResin, 300000);
});

test('静态数据 affixes 与 SUBSTATS.max 一致（五星 1.0 档）', () => {
  const { staticData } = loadStatic();
  const affixes = staticData.affixes;
  for (const stat of SUBSTATS) {
    const hit = Object.entries(affixes).find(([id, v]) => {
      const propId = Array.isArray(v) ? v[0] : v.PropType;
      const value = Array.isArray(v) ? v[1] : v.Value;
      return String(id)[0] === '5' && Number(propId) === stat.propId && Math.abs(value - stat.max) < 1e-9;
    });
    assert.ok(hit, `affixes 缺少 ${stat.key} 的五星满档条目`);
  }
});

test('createEngine 导出与契约一致：createEngine / constants', () => {
  const { engine } = loadStatic();
  for (const fn of [
    'parseSnapshot', 'listPresetProfiles', 'inferProfile', 'normalizeProfile', 'createContext',
    'evaluatePiece', 'describeSetBonus', 'analyzeDustPiece', 'analyzeDustSlot', 'listSynthCombos', 'analyzeSynthCombo',
    'analyzeSynthSlot', 'crossCharacterReport', 'makeResinCurve', 'histogram',
  ]) {
    assert.equal(typeof engine[fn], 'function', `engine.${fn} 缺失`);
  }
  assert.equal(engine.constants, constants);
  assert.equal(typeof createEngine, 'function');
});
