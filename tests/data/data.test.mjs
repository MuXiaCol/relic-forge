/**
 * relic-forge 静态数据测试（node --test tests/data）。
 *
 * 覆盖 ui/data/ 下所有提交进仓库的 JSON：
 *  - 全部文件 UTF-8 无 BOM、可 JSON.parse；
 *  - affixes 5★ 四档数值与规范 §1.2 逐项一致，rarity 1~5 结构完整；
 *  - mainstats 5★ +20 / 4★ +16 主词条与契约 §4.3 一致；
 *  - sets / chars / loc-zh 非空、形状正确、能互相反查；
 *  - presets 的 archetype / weights / mains / buffs / erMin / thresholds 合法，
 *    角色 id 必须存在于 chars.json，且覆盖各元素与各 archetype；
 *  - demo 是可用作离线示例的真 Enka 响应：4 角色 × 5 件 +20 五星，
 *    appendPropIdList 长度 8/9，逐件还原的副词条/主词条与 flat 展示值一致。
 *
 * 测试独立于引擎 constants，直接按契约硬编码校验，避免引擎 bug 掩盖数据错误。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../../ui/data');

const DATA_FILES = [
  'affixes.json',
  'mainstats.json',
  'sets.json',
  'chars.json',
  'loc-zh.json',
  'meta.json',
  'presets.json',
  'demo.json',
];

const cache = new Map();
/** 读取并缓存 ui/data 下的 JSON。 */
function data(name) {
  if (!cache.has(name)) {
    cache.set(name, JSON.parse(readFileSync(path.join(DATA_DIR, name), 'utf8')));
  }
  return cache.get(name);
}

// ---------------------------------------------------------------- 契约常量

const AFFIX_PROP_IDS = [2, 3, 5, 6, 8, 9, 20, 22, 23, 28];

// 规范 §1.2：5★ 副词条 0.7 / 0.8 / 0.9 / 1.0 档
const SPEC_5STAR = {
  2: [209.13, 239.0, 268.88, 298.75], // 小生命
  3: [0.0408, 0.0466, 0.0525, 0.0583], // 大生命
  5: [13.62, 15.56, 17.51, 19.45], // 小攻击
  6: [0.0408, 0.0466, 0.0525, 0.0583], // 大攻击
  8: [16.2, 18.52, 20.83, 23.15], // 小防御
  9: [0.051, 0.0583, 0.0656, 0.0729], // 大防御
  20: [0.0272, 0.0311, 0.035, 0.0389], // 暴击率
  22: [0.0544, 0.0622, 0.0699, 0.0777], // 暴击伤害
  23: [0.0453, 0.0518, 0.0583, 0.0648], // 元素充能效率
  28: [16.32, 18.65, 20.98, 23.31], // 元素精通
};
const TIER_RATIOS = [0.7, 0.8, 0.9, 1.0];

// 契约 §4.3：5★ +20 与 4★ +16 主词条数值
const EXPECTED_5_20 = {
  2: 4780, 3: 0.466, 5: 311, 6: 0.466, 8: 741, 9: 0.583,
  20: 0.311, 22: 0.622, 23: 0.518, 26: 0.359, 28: 186.5,
  30: 0.583,
  40: 0.466, 41: 0.466, 42: 0.466, 43: 0.466, 44: 0.466, 45: 0.466, 46: 0.466,
};
const EXPECTED_4_16 = {
  2: 3571, 3: 0.348, 5: 232, 6: 0.348, 8: 553, 9: 0.435,
  20: 0.232, 22: 0.464, 23: 0.387, 26: 0.268, 28: 139.3,
  30: 0.435,
  40: 0.348, 41: 0.348, 42: 0.348, 43: 0.348, 44: 0.348, 45: 0.348, 46: 0.348,
};

// 副词条 / 主词条里以小数表示（×100 后是百分比展示值）的 propId
const PCT_PROP_IDS = new Set([3, 6, 9, 20, 22, 23, 26, 30, 40, 41, 42, 43, 44, 45, 46]);

const SUBSTAT_KEYS = ['hpFlat', 'hpPct', 'atkFlat', 'atkPct', 'defFlat', 'defPct', 'em', 'er', 'cr', 'cd'];
const LEGAL_MAIN_KEYS = {
  flower: ['hpFlat'],
  plume: ['atkFlat'],
  sands: ['hpPct', 'atkPct', 'defPct', 'er', 'em'],
  goblet: [
    'hpPct', 'atkPct', 'defPct', 'em', 'physicalDmg',
    'pyroDmg', 'electroDmg', 'hydroDmg', 'dendroDmg', 'anemoDmg', 'geoDmg', 'cryoDmg',
  ],
  circlet: ['hpPct', 'atkPct', 'defPct', 'em', 'cr', 'cd', 'heal'],
};
const ARCHETYPES = ['atkDamage', 'hpDamage', 'defDamage', 'emHybrid', 'emTransform', 'support'];
const DAMAGE_ARCHETYPES = new Set(['atkDamage', 'hpDamage', 'defDamage', 'emHybrid']);
const ELEMENTS = ['Ice', 'Wind', 'Fire', 'Water', 'Electric', 'Rock', 'Grass', 'None'];
const ELEMENT_DMG_KEYS = new Set([
  'pyroDmg', 'electroDmg', 'hydroDmg', 'dendroDmg', 'anemoDmg', 'geoDmg', 'cryoDmg',
]);
const SUPPORT_WEIGHT_KEYS = ['hp', 'atk', 'def', 'em', 'er', 'cr', 'cd', 'heal', 'dmg'];
const BUFF_CORE_KEYS = ['atkPct', 'cr', 'cd', 'em', 'er', 'dmg'];

// Enka fightPropMap / FIGHT_PROP_* 与主词条 propId 的映射
const FIGHT_PROP_TO_ID = {
  FIGHT_PROP_HP: 2,
  FIGHT_PROP_ATTACK: 5,
  FIGHT_PROP_DEFENSE: 8,
  FIGHT_PROP_HP_PERCENT: 3,
  FIGHT_PROP_ATTACK_PERCENT: 6,
  FIGHT_PROP_DEFENSE_PERCENT: 9,
  FIGHT_PROP_CRITICAL: 20,
  FIGHT_PROP_CRITICAL_HURT: 22,
  FIGHT_PROP_CHARGE_EFFICIENCY: 23,
  FIGHT_PROP_ELEMENT_MASTERY: 28,
  FIGHT_PROP_HEAL_ADD: 26,
  FIGHT_PROP_PHYSICAL_ADD_HURT: 30,
  FIGHT_PROP_FIRE_ADD_HURT: 40,
  FIGHT_PROP_ELEC_ADD_HURT: 41,
  FIGHT_PROP_WATER_ADD_HURT: 42,
  FIGHT_PROP_GRASS_ADD_HURT: 43,
  FIGHT_PROP_WIND_ADD_HURT: 44,
  FIGHT_PROP_ROCK_ADD_HURT: 45,
  FIGHT_PROP_ICE_ADD_HURT: 46,
};

const isNum = (value) => typeof value === 'number' && Number.isFinite(value);

// --------------------------------------------------------------------- 基础

test('ui/data 所有 JSON：UTF-8 无 BOM 且可解析', () => {
  for (const name of DATA_FILES) {
    const buffer = readFileSync(path.join(DATA_DIR, name));
    assert.ok(buffer.length > 2, `${name} 不应为空`);
    assert.notDeepEqual(
      [...buffer.subarray(0, 3)],
      [0xef, 0xbb, 0xbf],
      `${name} 不能带 UTF-8 BOM`,
    );
    assert.doesNotThrow(() => JSON.parse(buffer.toString('utf8')), `${name} 应可解析`);
  }
});

test('meta.json：版本 / 来源 / 生成时间形状正确', () => {
  const meta = data('meta.json');
  assert.match(meta.version, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(typeof meta.source, 'string');
  assert.match(meta.source, /Enka/i);
  assert.equal(typeof meta.gameVersionHint, 'string');
  assert.ok(meta.gameVersionHint.length > 0);
  assert.equal(typeof meta.generatedAt, 'string');
  assert.ok(meta.generatedAt.endsWith('Z'), 'generatedAt 应为 UTC ISO 时间');
  assert.ok(!Number.isNaN(Date.parse(meta.generatedAt)), 'generatedAt 应可被 Date.parse');
});

// ------------------------------------------------------------------ affixes

test('affixes.json：rarity 1~5 结构完整，只收 10 种副词条 propId', () => {
  const affixes = data('affixes.json');
  const keys = Object.keys(affixes);
  assert.equal(keys.length, 170, 'affixes 应为 20+30+40+40+40 = 170 条');

  for (const key of keys) {
    assert.match(key, /^[1-5]\d{5}$/, `affixId ${key} 应为 6 位数字且 rarity 前缀 1~5`);
    const value = affixes[key];
    assert.ok(Array.isArray(value) && value.length === 2, `${key} 值应为 [propId, value]`);
    assert.ok(AFFIX_PROP_IDS.includes(value[0]), `${key} propId ${value[0]} 不在契约允许的 10 种内`);
    assert.ok(isNum(value[1]) && value[1] > 0, `${key} 数值应为正数`);
  }

  const rarityCount = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const key of keys) rarityCount[key[0]] += 1;
  assert.deepEqual(rarityCount, { 1: 20, 2: 30, 3: 40, 4: 40, 5: 40 });

  // 武器 / 特殊 affix 的 94x/95x/96x id 不应出现
  assert.ok(keys.every((key) => !/^(9[456])\d+$/.test(key)), '不应包含武器/特殊 affix id');
});

test('affixes.json：5★ 四档数值与规范 §1.2 逐项一致', () => {
  const affixes = data('affixes.json');
  const fiveStar = Object.entries(affixes).filter(([key]) => key[0] === '5');
  assert.equal(fiveStar.length, 40, '5★ 应为 10 词条 × 4 档 = 40 条');

  for (const propId of AFFIX_PROP_IDS) {
    const rows = fiveStar
      .filter(([, value]) => value[0] === propId)
      .sort((a, b) => a[1][1] - b[1][1]);
    assert.equal(rows.length, 4, `5★ propId=${propId} 应有 4 档`);
    const expected = SPEC_5STAR[propId];
    rows.forEach(([affixId, value], index) => {
      assert.ok(
        Math.abs(value[1] - expected[index]) <= 1e-9,
        `affixId=${affixId} 的 ${TIER_RATIOS[index]} 档应为 ${expected[index]}，实际 ${value[1]}`,
      );
      const ratio = value[1] / expected[3];
      assert.ok(
        Math.abs(ratio - TIER_RATIOS[index]) <= 0.01,
        `affixId=${affixId} 档位比例 ${ratio.toFixed(4)} 应接近 ${TIER_RATIOS[index]}`,
      );
    });
  }

  // 契约 §4.2 的示例与 4★ 展示兼容性抽查
  assert.deepEqual(affixes['501201'], [20, 0.0272]);
  assert.deepEqual(affixes['501204'], [20, 0.0389]);
  assert.deepEqual(affixes['401201'], [20, 0.0218]);
  assert.deepEqual(affixes['101201'], [20, 0.0078]);
});

// ---------------------------------------------------------------- mainstats

test('mainstats.json：5★ +20 与 4★ +16 主词条数值正确', () => {
  const mainstats = data('mainstats.json');
  assert.deepEqual(Object.keys(mainstats).sort(), ['4:16', '5:20']);

  for (const [label, expected] of [['5:20', EXPECTED_5_20], ['4:16', EXPECTED_4_16]]) {
    const table = mainstats[label];
    assert.equal(typeof table, 'object');
    assert.deepEqual(
      Object.keys(table).map(Number).sort((a, b) => a - b),
      Object.keys(expected).map(Number).sort((a, b) => a - b),
      `${label} 主词条 propId 集合不符`,
    );
    for (const [propId, want] of Object.entries(expected)) {
      assert.ok(isNum(table[propId]) && table[propId] > 0, `${label}.${propId} 应为正数`);
      assert.ok(
        Math.abs(table[propId] - want) <= 1e-9,
        `${label}.${propId} 应为 ${want}，实际 ${table[propId]}`,
      );
    }
    assert.equal(table['50'], undefined, `${label} 不应包含 Enka 泛指行 propId=50`);
  }
});

// --------------------------------------------------------------------- sets

test('sets.json：setId -> 中文套装名，可被 demo/引擎反查', () => {
  const sets = data('sets.json');
  const entries = Object.entries(sets);
  assert.ok(entries.length >= 60, `套装数应 ≥60，实际 ${entries.length}`);
  for (const [setId, name] of entries) {
    assert.match(setId, /^\d+$/, `setId ${setId} 应为数字字符串`);
    assert.equal(typeof name, 'string');
    assert.ok(name.trim().length > 0, `setId ${setId} 缺少中文名`);
    assert.notEqual(name, setId, `setId ${setId} 的中文名不应是数字本身`);
  }
  // 当前数据快照已知集合（Enka store/gi）
  assert.equal(sets['15018'], '苍白之火');
  assert.equal(sets['15017'], '千岩牢固');
  assert.equal(sets['15020'], '绝缘之旗印');
  assert.equal(sets['15002'], '翠绿之影');
  assert.equal(sets['15008'], '染血的骑士道');
  assert.equal(sets['10001'], '行者之心');
});

// -------------------------------------------------------------------- chars

test('chars.json：avatarId -> {name, element, weapon, rarity, icon}', () => {
  const chars = data('chars.json');
  const locZh = data('loc-zh.json');
  const ids = Object.keys(chars);
  assert.ok(ids.length >= 120, `角色数应 ≥120，实际 ${ids.length}`);
  assert.equal(new Set(Object.values(locZh)).size > 0, true);

  const rarityCount = { 4: 0, 5: 0 };
  const elementSeen = new Set();
  const iconRe = /^UI_AvatarIcon_[A-Za-z0-9_]+$/;
  const nullIcons = [];
  for (const avatarId of ids) {
    assert.match(avatarId, /^\d{5,}$/, `avatarId ${avatarId} 应为数字字符串`);
    const char = chars[avatarId];
    assert.deepEqual(
      Object.keys(char).sort(),
      ['element', 'icon', 'name', 'rarity', 'weapon'],
      `${avatarId} 字段集合应为 name/element/weapon/rarity/icon`,
    );
    assert.equal(typeof char.name, 'string');
    assert.ok(char.name.trim().length > 0, `${avatarId} 名字为空`);
    assert.ok(Object.values(locZh).includes(char.name), `${char.name} 应能在 loc-zh.json 里反查到`);
    assert.ok(ELEMENTS.includes(char.element), `${avatarId} element ${char.element} 非法`);
    assert.ok(char.weapon === null || /^WEAPON_[A-Z_]+$/.test(char.weapon), `${avatarId} weapon 非法`);
    assert.ok(char.rarity === 4 || char.rarity === 5, `${avatarId} rarity 应为 4/5`);
    // 迭代 2 §A1：icon 为 Enka UI 头像图片名（或 null；当前快照要求 100% 非空）
    if (char.icon === null) {
      nullIcons.push(avatarId);
    } else {
      assert.equal(typeof char.icon, 'string', `${avatarId} icon 应为字符串或 null`);
      assert.match(char.icon, iconRe, `${avatarId} icon ${char.icon} 格式非法`);
      assert.ok(!char.icon.includes('Side_'), `${avatarId} icon 应去掉 Side_ 前缀`);
      assert.ok(!char.icon.endsWith('.png'), `${avatarId} icon 不应带路径或 .png`);
    }
    rarityCount[char.rarity] += 1;
    elementSeen.add(char.element);
  }
  assert.deepEqual(nullIcons, [], `当前快照应所有角色都有 icon（100% 非空），null: ${nullIcons}`);
  assert.ok(rarityCount[5] >= 60, `5★ 角色数应 ≥60，实际 ${rarityCount[5]}`);
  assert.ok(rarityCount[4] >= 40, `4★ 角色数应 ≥40，实际 ${rarityCount[4]}`);
  for (const element of ['Ice', 'Wind', 'Fire', 'Water', 'Electric', 'Rock', 'Grass']) {
    assert.ok(elementSeen.has(element), `缺少 ${element} 系角色`);
  }

  // 契约 §4.5 示例、icon 推导规则与 demo 角色
  assert.deepEqual(chars['10000002'], {
    name: '神里绫华',
    element: 'Ice',
    weapon: 'WEAPON_SWORD_ONE_HAND',
    rarity: 5,
    icon: 'UI_AvatarIcon_Ayaka',
  });
  assert.equal(chars['10000046'].name, '胡桃');
  assert.equal(chars['10000046'].element, 'Fire');
  assert.equal(chars['10000032'].name, '班尼特');
  assert.equal(chars['10000032'].rarity, 4);
  assert.equal(chars['10000122'].name, '奈芙尔');
  assert.equal(chars['10000122'].element, 'Grass');
  assert.equal(chars['10000122'].icon, 'UI_AvatarIcon_Nefer');
  // 旅行者基础条目按 SideIconName 分别推导出男女头像
  assert.equal(chars['10000005'].icon, 'UI_AvatarIcon_PlayerBoy');
  assert.equal(chars['10000007'].icon, 'UI_AvatarIcon_PlayerGirl');
  for (const demoAvatarId of ['10000021', '10000032', '10000037', '10000025']) {
    assert.ok(chars[demoAvatarId], `demo 角色 ${demoAvatarId} 应存在于 chars.json`);
  }
});

// ------------------------------------------------------------------ loc-zh

test('loc-zh.json：hash -> 中文文本表', () => {
  const locZh = data('loc-zh.json');
  const entries = Object.entries(locZh);
  assert.ok(entries.length >= 450, `loc-zh 应 ≥450 条，实际 ${entries.length}`);
  for (const [key, value] of entries) {
    assert.equal(typeof key, 'string');
    assert.equal(typeof value, 'string');
    assert.ok(value.length > 0, `${key} 的文本为空`);
  }
  assert.equal(locZh['FIGHT_PROP_CRITICAL'], '暴击率');
  assert.equal(locZh['FIGHT_PROP_CRITICAL_HURT'], '暴击伤害');
  assert.equal(locZh['FIGHT_PROP_ELEMENT_MASTERY'], '元素精通');
  assert.equal(locZh['FIGHT_PROP_CHARGE_EFFICIENCY'], '元素充能效率');
  assert.equal(locZh['2704460819'], '苍白之火');
  assert.ok(Object.values(locZh).includes('神里绫华'));
});

// ----------------------------------------------------------------- presets

test('presets.json：角色/流派预设结构合法且覆盖各元素与模板', () => {
  const presets = data('presets.json');
  const chars = data('chars.json');

  assert.equal(presets.version, 1);
  assert.equal(typeof presets.characters, 'object');
  const avatarIds = Object.keys(presets.characters);
  assert.ok(avatarIds.length >= 30, `预设角色数应 ≥30，实际 ${avatarIds.length}`);

  const archetypeSeen = new Set();
  const damageElements = new Set();
  let profileCount = 0;

  for (const avatarId of avatarIds) {
    assert.ok(chars[avatarId], `presets 角色 ${avatarId} 不在 chars.json（视为错误）`);
    const entry = presets.characters[avatarId];
    assert.equal(entry.name, chars[avatarId].name, `${avatarId} 名字与 chars.json 不一致`);
    assert.ok(Array.isArray(entry.profiles));
    assert.ok(entry.profiles.length >= 1 && entry.profiles.length <= 2, `${entry.name} 应有 1~2 个流派`);

    for (const profile of entry.profiles) {
      profileCount += 1;
      const where = `${entry.name}/${profile.name}`;
      assert.ok(profile.name && typeof profile.name === 'string', `${entry.name} 流派缺少 name`);
      assert.ok(ARCHETYPES.includes(profile.archetype), `${where} archetype ${profile.archetype} 非法`);
      assert.ok(['A', 'B'].includes(profile.mode), `${where} mode 应为 A/B`);
      archetypeSeen.add(profile.archetype);

      // weights：10 个 key、0~1、至少一个有效权重
      assert.deepEqual(Object.keys(profile.weights).sort(), [...SUBSTAT_KEYS].sort(), `${where} weights key 不符`);
      let positive = 0;
      for (const key of SUBSTAT_KEYS) {
        const value = profile.weights[key];
        assert.ok(isNum(value) && value >= 0 && value <= 1, `${where} weights.${key}=${value} 应在 0~1`);
        if (value > 0) positive += 1;
      }
      assert.ok(positive > 0, `${where} 至少要有一个非零副词条权重`);
      if (profile.archetype === 'atkDamage') assert.ok(profile.weights.atkPct > 0, `${where} 攻击直伤应给 atkPct 权重`);
      if (profile.archetype === 'hpDamage') assert.ok(profile.weights.hpPct > 0, `${where} 生命直伤应给 hpPct 权重`);
      if (profile.archetype === 'defDamage') assert.ok(profile.weights.defPct > 0, `${where} 防御直伤应给 defPct 权重`);
      if (profile.archetype === 'emHybrid' || profile.archetype === 'emTransform') {
        assert.ok(profile.weights.em > 0, `${where} 精通向流派应给 em 权重`);
      }

      // mains：5 个部位各 1~3 个合法主词条
      for (const slot of ['flower', 'plume', 'sands', 'goblet', 'circlet']) {
        const keys = profile.mains[slot];
        assert.ok(Array.isArray(keys) && keys.length >= 1 && keys.length <= 3, `${where} mains.${slot} 应为 1~3 个 key`);
        for (const mainKey of keys) {
          assert.ok(LEGAL_MAIN_KEYS[slot].includes(mainKey), `${where} mains.${slot} 含非法主词条 ${mainKey}`);
        }
        if (slot === 'goblet') {
          assert.ok(
            keys.some((key) => key === 'hpPct' || key === 'atkPct' || key === 'defPct' || key === 'em' || ELEMENT_DMG_KEYS.has(key)),
            `${where} 空之杯主词条应至少含一个通用/元素伤害 key`,
          );
        }
      }

      // buffs：契约 §5.4 的字段，默认全 0 且核心 key 齐全
      assert.equal(typeof profile.buffs, 'object');
      for (const key of BUFF_CORE_KEYS) {
        assert.ok(isNum(profile.buffs[key]) && profile.buffs[key] >= 0, `${where} buffs.${key} 非法或缺失`);
      }

      // erMin / thresholds
      assert.ok(isNum(profile.erMin) && profile.erMin >= 0 && profile.erMin <= 3, `${where} erMin 非法`);
      assert.ok(Array.isArray(profile.thresholds) && profile.thresholds.length <= 3, `${where} thresholds 最多 3 条`);
      for (const threshold of profile.thresholds) {
        assert.ok(['hp', 'atk', 'def', 'em'].includes(threshold.stat), `${where} threshold.stat 非法`);
        assert.ok(isNum(threshold.T) && threshold.T > 0, `${where} threshold.T 非法`);
        assert.ok(isNum(threshold.wPre) && threshold.wPre >= 0, `${where} threshold.wPre 非法`);
        assert.ok(isNum(threshold.wPost) && threshold.wPost >= 0, `${where} threshold.wPost 非法`);
      }

      // support 模板与 emHybrid 的额外字段
      if (profile.archetype === 'support') {
        assert.equal(typeof profile.supportWeights, 'object', `${where} support 流派应有 supportWeights`);
        for (const [key, value] of Object.entries(profile.supportWeights)) {
          assert.ok(SUPPORT_WEIGHT_KEYS.includes(key), `${where} supportWeights 含未知 key ${key}`);
          assert.ok(isNum(value) && value >= 0 && value <= 1, `${where} supportWeights.${key} 应在 0~1`);
        }
      }
      if (profile.archetype === 'emHybrid') {
        assert.ok(['atk', 'hp', 'def', 'em'].includes(profile.scalingStat), `${where} emHybrid 应有合法 scalingStat`);
      }

      if (DAMAGE_ARCHETYPES.has(profile.archetype)) {
        damageElements.add(chars[avatarId].element);
      }
    }
  }

  assert.ok(profileCount >= 30, `流派总数应 ≥30，实际 ${profileCount}`);
  for (const archetype of ARCHETYPES) {
    assert.ok(archetypeSeen.has(archetype), `预设库应覆盖 archetype ${archetype}`);
  }
  // 冰/火/水/雷/草/岩/风各系都要有伤害向主C预设
  for (const element of ['Ice', 'Fire', 'Water', 'Electric', 'Grass', 'Rock', 'Wind']) {
    assert.ok(damageElements.has(element), `缺少 ${element} 系伤害向预设`);
  }
});

test('presets.json：奈芙尔（10000122）精通主 C 预设符合迭代 2 §A2', () => {
  const presets = data('presets.json');
  const chars = data('chars.json');

  assert.ok(chars['10000122'], 'chars.json 应包含奈芙尔 10000122');
  assert.equal(chars['10000122'].name, '奈芙尔');
  assert.equal(chars['10000122'].element, 'Grass');

  const entry = presets.characters['10000122'];
  assert.ok(entry, 'presets.json 应包含奈芙尔预设');
  assert.equal(entry.name, '奈芙尔');
  assert.ok(Array.isArray(entry.profiles) && entry.profiles.length >= 1);
  const profile = entry.profiles.find((p) => p.name === '精通主 C');
  assert.ok(profile, '奈芙尔应有「精通主 C」流派');

  // 迭代 2 §A2 指定的字段
  assert.equal(profile.archetype, 'emHybrid');
  assert.equal(profile.mode, 'B');
  assert.equal(profile.element, 'Grass');
  assert.equal(profile.element, chars['10000122'].element);
  assert.equal(profile.scalingStat, 'em');
  assert.deepEqual(profile.weights, {
    hpFlat: 0,
    hpPct: 0,
    atkFlat: 0.3,
    atkPct: 0.4,
    defFlat: 0,
    defPct: 0,
    em: 1,
    er: 0.2,
    cr: 1,
    cd: 1,
  });

  // 空之杯主词条池只勾 em；沙只勾 em；头冠暴击/爆伤
  assert.deepEqual(profile.mains, {
    flower: ['hpFlat'],
    plume: ['atkFlat'],
    sands: ['em'],
    goblet: ['em'],
    circlet: ['cr', 'cd'],
  });
  assert.deepEqual(profile.mains.goblet, ['em']);
  assert.deepEqual(profile.mains.sands, ['em']);
  assert.equal(profile.mains.goblet.length, 1);

  const zeroBuffs = {
    hpFlat: 0, hpPct: 0, atkFlat: 0, atkPct: 0, defFlat: 0, defPct: 0,
    cr: 0, cd: 0, em: 0, er: 0, dmg: 0, heal: 0,
  };
  assert.deepEqual(profile.buffs, zeroBuffs);
  assert.equal(profile.erMin, 0);
  assert.deepEqual(profile.thresholds, []);
  assert.deepEqual(profile.emCurve, { coef: 2.78, base: 1400 });
  assert.deepEqual(profile.supportWeights, {
    hp: 0, atk: 0, def: 0, em: 0, er: 0, cr: 0, cd: 0, heal: 0, dmg: 0,
  });
  assert.equal(typeof profile.notes, 'string');
  assert.ok(profile.notes.includes('空之杯'), 'notes 应说明空之杯只勾精通');
  assert.ok(profile.notes.includes('精通'), 'notes 应说明精通主词条');
});

// -------------------------------------------------------------------- demo

test('demo.json：真实 Enka 响应结构（4 角色 × 5 件 +20 五星）', () => {
  const demo = data('demo.json');
  const chars = data('chars.json');
  const sets = data('sets.json');
  const affixes = data('affixes.json');
  const mainstats = data('mainstats.json');

  assert.equal(String(demo.uid), '618285856');
  assert.ok(demo.playerInfo && typeof demo.playerInfo.nickname === 'string' && demo.playerInfo.nickname.length > 0);
  assert.ok(Array.isArray(demo.avatarInfoList));
  assert.equal(demo.avatarInfoList.length, 4, 'demo 应有 4 个角色');

  let relicTotal = 0;
  let weaponTotal = 0;
  const appendLengths = new Set();

  for (const avatar of demo.avatarInfoList) {
    assert.ok(chars[String(avatar.avatarId)], `demo 角色 ${avatar.avatarId} 应存在于 chars.json`);
    const relics = (avatar.equipList ?? []).filter((entry) => entry.flat?.itemType === 'ITEM_RELIQUARY');
    const weapons = (avatar.equipList ?? []).filter((entry) => entry.flat?.itemType === 'ITEM_WEAPON');
    assert.equal(relics.length, 5, `角色 ${avatar.avatarId} 应有 5 件圣遗物`);
    assert.equal(weapons.length, 1, `角色 ${avatar.avatarId} 应有 1 把武器`);
    weaponTotal += weapons.length;
    assert.ok([4, 5].includes(weapons[0].flat.rankLevel), 'demo 武器应有合法星级');

    for (const relic of relics) {
      relicTotal += 1;
      const reliquary = relic.reliquary;
      const flat = relic.flat;
      assert.equal(flat.rankLevel, 5, `itemId=${relic.itemId} 应为五星圣遗物`);
      assert.equal(reliquary.level, 21, `itemId=${relic.itemId} 应为 +20（Enka level=21）`);
      assert.equal(reliquary.rankLevel, undefined); // 五星等级信息在 flat.rankLevel

      // appendPropIdList 必须原样保留，长度 8 = 初始 3 词条，9 = 初始 4 词条
      const appendIds = reliquary.appendPropIdList;
      assert.ok(Array.isArray(appendIds), `itemId=${relic.itemId} 缺少 appendPropIdList`);
      appendLengths.add(appendIds.length);
      assert.ok([8, 9].includes(appendIds.length), `itemId=${relic.itemId} appendPropIdList 长度 ${appendIds.length}`);

      const propTypes = appendIds.map((affixId) => {
        const affix = affixes[String(affixId)];
        assert.ok(affix, `itemId=${relic.itemId} 的 affixId ${affixId} 不在 affixes.json`);
        assert.equal(String(affixId)[0], '5', `itemId=${relic.itemId} 的副词条 ${affixId} 应为五星档位`);
        return affix[0];
      });

      // 前 4 项是 4 条不同副词条的初始值，之后每项是一次强化
      const initialTypes = propTypes.slice(0, 4);
      assert.equal(new Set(initialTypes).size, 4, `itemId=${relic.itemId} 前 4 条副词条类型应互不相同`);
      for (const type of propTypes.slice(4)) {
        assert.ok(initialTypes.includes(type), `itemId=${relic.itemId} 强化词条 ${type} 不在初始 4 条内`);
      }
      // 契约 §5.2：长度 8 -> initialCount=3 / N=4；长度 9 -> initialCount=4 / N=5
      const initialCount = appendIds.length === 8 ? 3 : 4;
      const upgradeCount = appendIds.length - 4;
      assert.equal(upgradeCount, initialCount + 1, '强化次数 N 应等于 initialCount + 1');

      // 用 appendPropIdList + affixes 还原副词条终值，与 flat 展示值交叉校验
      const restored = new Map();
      for (const affixId of appendIds) {
        const [propId, value] = affixes[String(affixId)];
        restored.set(propId, (restored.get(propId) ?? 0) + value);
      }
      const displayed = new Map(
        (flat.reliquarySubstats ?? []).map((stat) => [FIGHT_PROP_TO_ID[stat.appendPropId], stat.statValue]),
      );
      assert.equal(displayed.size, 4, `itemId=${relic.itemId} 展示的副词条应为 4 条`);
      for (const [propId, total] of restored) {
        const shown = displayed.get(propId);
        assert.ok(shown !== undefined, `itemId=${relic.itemId} 还原词条 ${propId} 在展示值里缺失`);
        const isPct = PCT_PROP_IDS.has(propId);
        const restoredDisplay = isPct ? total * 100 : total;
        const tolerance = isPct ? 0.051 : 0.51; // flat 展示值分别按 0.1% / 整数四舍五入
        assert.ok(
          Math.abs(restoredDisplay - shown) <= tolerance,
          `itemId=${relic.itemId} 词条 ${propId} 还原 ${restoredDisplay} 与展示 ${shown} 超出展示精度`,
        );
      }

      // 主词条：FIGHT_PROP_* 字符串 -> propId，数值应等于 mainstats["5:20"]
      const mainPropId = flat.reliquaryMainstat?.mainPropId;
      assert.ok(mainPropId, `itemId=${relic.itemId} 缺少 flat.reliquaryMainstat.mainPropId`);
      const mainStatProp = FIGHT_PROP_TO_ID[mainPropId];
      assert.ok(mainStatProp, `itemId=${relic.itemId} 主词条 ${mainPropId} 无法映射 propId`);
      const expectedMain = mainstats['5:20'][String(mainStatProp)];
      assert.ok(isNum(expectedMain), `mainstats 缺少主词条 propId=${mainStatProp}`);
      const expectedDisplay = PCT_PROP_IDS.has(mainStatProp) ? expectedMain * 100 : expectedMain;
      assert.ok(
        Math.abs(expectedDisplay - flat.reliquaryMainstat.statValue) <= 1e-6,
        `itemId=${relic.itemId} 主词条展示 ${flat.reliquaryMainstat.statValue} 与 mainstats ${expectedDisplay} 不一致`,
      );

      assert.ok(sets[String(flat.setId)], `itemId=${relic.itemId} 的 setId ${flat.setId} 不在 sets.json`);
      assert.equal(typeof flat.icon, 'string');
      assert.equal(typeof flat.equipType, 'string');
    }
  }

  assert.equal(relicTotal, 20, 'demo 共应有 20 件圣遗物');
  assert.equal(weaponTotal, 4, 'demo 共应有 4 把武器');
  assert.deepEqual([...appendLengths].sort((a, b) => a - b), [8, 9], 'demo 应同时包含初始 3/4 词条样例');
});
