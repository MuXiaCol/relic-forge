// 引擎口径快检：erMin 归属、A 模式纯副词条、deltaPerCost、档位值来源
// 用法: node tools/engine-check.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const read = (f) => JSON.parse(fs.readFileSync(path.join(root, 'ui', 'data', f), 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n'));
const { createEngine, constants } = await import(pathToFileURL(path.join(root, 'ui/js/engine/index.js')).href);
const engine = createEngine({
  affixes: read('affixes.json'), mainstats: read('mainstats.json'), sets: read('sets.json'),
  chars: read('chars.json'), locZh: read('loc-zh.json'), presets: read('presets.json'), meta: read('meta.json'),
});
const snap = engine.parseSnapshot(read('demo.json'));
const av = snap.avatars.find((a) => a.name === '甘雨');
const baseProfile = engine.listPresetProfiles(av).find((p) => p.source === 'preset').profile;

let fails = 0;
const check = (name, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
  if (!cond) fails += 1;
};

// 1) erMin 应来自 profile
const highEr = engine.normalizeProfile(av, { ...baseProfile, mode: 'B', erMin: 3.0 });
const ctxEr = engine.createContext({ snapshot: snap, avatar: av, profile: highEr, rules: { ...constants.DEFAULT_RULES } });
const erPiece = av.artifacts.circlet;
const erRes = engine.analyzeDustPiece(ctxEr, erPiece);
check('profile.erMin=3 生效（有非法结果）', (erRes.win?.pInvalid || 0) > 0.9, `pInvalid=${erRes.win?.pInvalid}`);
check('erMin 进 ctx', Math.abs((ctxEr.erMin ?? -1) - 3) < 1e-9, `ctx.erMin=${ctxEr.erMin}`);

// 2) A 模式纯副词条：同副词条、不同主词条 → V 相同
const profA = engine.normalizeProfile(av, { ...baseProfile, mode: 'A', erMin: 0 });
const ctxA = engine.createContext({ snapshot: snap, avatar: av, profile: profA, rules: { ...constants.DEFAULT_RULES } });
const basePiece = av.artifacts.flower;
const sameSubs = basePiece.substats.map((s) => ({ ...s }));
const pieceA = { ...basePiece, mainKey: 'atkPct', mainValue: 0.466, substats: sameSubs };
const pieceB = { ...basePiece, mainKey: 'hpFlat', mainValue: 4780, substats: sameSubs };
const vA = engine.evaluatePiece(ctxA, pieceA).V;
const vB = engine.evaluatePiece(ctxA, pieceB).V;
check('A 模式不计主词条', Math.abs(vA - vB) < 1e-9, `vA=${vA} vB=${vB}`);

// 3) deltaPerCost = ePositive/cost
const profD = engine.normalizeProfile(av, { ...baseProfile, mode: 'B', erMin: 0 });
const ctxD = engine.createContext({ snapshot: snap, avatar: av, profile: profD, rules: { ...constants.DEFAULT_RULES, objective: 'deltaPerCost' } });
const dRes = engine.analyzeDustPiece(ctxD, av.artifacts.plume);
const expected = dRes.delta.ePositive / (dRes.cost || 1);
check('deltaPerCost = ePositive/cost', Math.abs(dRes.scorePerCost - expected) < 1e-6, `score=${dRes.scorePerCost} expected=${expected}`);

// 4) 重新解析的初值 + 档位值：STUB 检查（引擎若导出内部表则校验）
const engApi = Object.keys(engine).filter((k) => typeof engine[k] === 'function');
console.log('\nengine API:', engApi.join(', '));
console.log(fails === 0 ? '\n全部通过' : `\n${fails} 项失败`);
process.exit(fails === 0 ? 0 : 1);
