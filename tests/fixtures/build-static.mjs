// 从仓库内 ui/data 静态数据构造 tests/fixtures/static-mini.json。
// 引擎单测优先读 ui/data（data-dev 并行产出）；若缺失则回退到本 fixture，保证测试自洽。
// 运行：node tests/fixtures/build-static.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const dataDir = join(root, 'ui', 'data');

const readJson = (name) => JSON.parse(readFileSync(join(dataDir, `${name}.json`), 'utf8'));

/** 内置预设：契约 §4.7 形状，测试与兜底用（真实 presets.json 由 data-dev 输出）。 */
const presets = {
  version: 1,
  characters: {
    10000002: {
      name: '神里绫华',
      profiles: [
        {
          name: '永冻主C',
          archetype: 'atkDamage',
          mode: 'B',
          element: 'Cryo',
          scalingStat: 'atk',
          weights: { hpFlat: 0, hpPct: 0, atkFlat: 0.5, atkPct: 1, defFlat: 0, defPct: 0, em: 0.1, er: 0.3, cr: 1, cd: 1 },
          mains: { sands: ['atkPct'], goblet: ['cryoDmg', 'atkPct'], circlet: ['cr', 'cd'] },
          buffs: { atkPct: 0, cr: 0.2, cd: 0, em: 0, er: 0, dmg: 0 },
          erMin: 0,
          thresholds: [],
          notes: '双冰共鸣外置 20% 暴击',
        },
      ],
    },
    10000046: {
      name: '胡桃',
      profiles: [
        {
          name: '蒸发主C',
          archetype: 'hpDamage',
          mode: 'B',
          element: 'Fire',
          scalingStat: 'hp',
          weights: { hpFlat: 0.3, hpPct: 1, atkFlat: 0, atkPct: 0.1, defFlat: 0, defPct: 0, em: 0.6, er: 0, cr: 1, cd: 1 },
          mains: { sands: ['hpPct', 'em'], goblet: ['pyroDmg', 'hpPct'], circlet: ['cr', 'cd'] },
          buffs: { atkPct: 0, cr: 0.1, cd: 0, em: 0, er: 0, dmg: 0 },
          erMin: 0,
          thresholds: [],
        },
      ],
    },
    10000047: {
      name: '枫原万叶',
      profiles: [
        {
          name: '扩散增伤',
          archetype: 'emTransform',
          mode: 'B',
          element: 'Wind',
          scalingStat: 'em',
          weights: { hpFlat: 0, hpPct: 0, atkFlat: 0, atkPct: 0, defFlat: 0, defPct: 0, em: 1, er: 0.8, cr: 0, cd: 0 },
          mains: { sands: ['em'], goblet: ['em'], circlet: ['em'] },
          buffs: { atkPct: 0, cr: 0, cd: 0, em: 0, er: 0, dmg: 0 },
          erMin: 1.4,
          thresholds: [],
          notes: '充能底线 140%',
        },
      ],
    },
    10000003: {
      name: '琴',
      profiles: [
        {
          name: '治疗辅助',
          archetype: 'support',
          mode: 'B',
          element: 'Wind',
          scalingStat: 'atk',
          weights: { hpFlat: 0, hpPct: 0, atkFlat: 0.5, atkPct: 1, defFlat: 0, defPct: 0, em: 0, er: 1, cr: 0, cd: 0 },
          mains: { sands: ['atkPct', 'er'], goblet: ['atkPct'], circlet: ['heal', 'atkPct'] },
          buffs: { atkPct: 0, cr: 0, cd: 0, em: 0, er: 0, dmg: 0, heal: 0 },
          supportWeights: { hp: 0, atk: 1, def: 0, em: 0, er: 1, cr: 0, cd: 0, heal: 1, dmg: 0 },
          erMin: 1.6,
          thresholds: [],
        },
      ],
    },
  },
};

const staticData = {
  meta: readJson('meta'),
  affixes: readJson('affixes'),
  mainstats: readJson('mainstats'),
  sets: readJson('sets'),
  chars: readJson('chars'),
  locZh: readJson('loc-zh'),
  presets,
};

const out = join(here, 'static-mini.json');
writeFileSync(out, JSON.stringify(staticData), 'utf8');
console.log(`wrote ${out} (${(JSON.stringify(staticData).length / 1024).toFixed(1)} KiB)`);
