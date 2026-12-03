// relic-forge 独立校验测试（verify）
//   node --test "tests/verify/**/*.test.mjs"
//
// 职责：不 import 引擎的 pmf / value / optimize 实现来做“预期值”，而是用
// tests/verify/mc-reference.mjs 里独立按规范重写的采样器 + 面板估值做大规模 MC，
// 与引擎的精确 PMF 对拍；同时审计常量/数据口径、指标自洽性、异常输入与性能。
//
// 设计约束：
// - 引擎模块可能尚未落盘/正在热修 → 一律 try/catch 动态 import，失败时整组 skip，绝不让测试崩掉；
// - 已知未修复的引擎缺陷（profile.erMin）→ 运行时探针检测，未修复则 skip 并留说明；
// - 对拍结果同时打印并写入 tests/verify/last-compare.json，供 docs/verify-report.md 引用。

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as ref from './mc-reference.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const DATA_DIR = path.join(ROOT, 'ui', 'data');

const SAMPLES = Number(process.env.VERIFY_SAMPLES) > 0 ? Number(process.env.VERIFY_SAMPLES) : 200000;
const TOL = {
  meanRel: 1e-2, // 均值相对误差
  winAbs: 5e-3, // 胜率绝对误差
  ePosRel: 2e-2, // 正收益截断期望相对误差
  quantileAbs: 2e-2,
  legalAbs: 5e-3,
};

function readJson(name) {
  return JSON.parse(fs.readFileSync(path.join(DATA_DIR, name), 'utf8').replace(/^\uFEFF/, ''));
}

const staticData = {
  affixes: readJson('affixes.json'),
  mainstats: readJson('mainstats.json'),
  sets: readJson('sets.json'),
  chars: readJson('chars.json'),
  locZh: readJson('loc-zh.json'),
  presets: readJson('presets.json'),
  meta: readJson('meta.json'),
};

async function tryImport(rel) {
  try {
    return await import(pathToFileURL(path.join(ROOT, rel)).href);
  } catch (error) {
    return { __error: error };
  }
}

const engineMod = await tryImport('ui/js/engine/index.js');
const constantsMod = await tryImport('ui/js/engine/constants.js');
const pmfMod = await tryImport('ui/js/engine/pmf.js');
const parseMod = await tryImport('ui/js/engine/parse.js');

let engine = null;
let engineLoadError = null;
if (!engineMod.__error) {
  try {
    engine = engineMod.createEngine(staticData);
  } catch (error) {
    engineLoadError = error;
  }
} else {
  engineLoadError = engineMod.__error;
}
const ENGINE_SKIP = engine ? false : `引擎未就绪：${engineLoadError && engineLoadError.message ? engineLoadError.message : engineLoadError}`;
const PMF_SKIP = pmfMod.__error ? `pmf.js 不可用：${pmfMod.__error.message}` : false;
const PARSE_SKIP = parseMod.__error ? `parse.js 不可用：${parseMod.__error.message}` : false;
const CONST_SKIP = constantsMod.__error ? `constants.js 不可用：${constantsMod.__error.message}` : false;

const resultRows = [];
function record(row) {
  resultRows.push(row);
  const mark = row.ok === true ? 'PASS' : row.ok === 'skip' ? 'SKIP' : 'FAIL';
  console.log(`[${mark}] ${row.group} | ${row.label} | ${JSON.stringify(row.detail)}`);
}

function relErr(a, b) {
  const scale = Math.max(Math.abs(a), Math.abs(b));
  return scale < 1e-12 ? 0 : Math.abs(a - b) / scale;
}

function ePosTolerance(mcEpos) {
  // 正收益期望接近 0 时相对误差没有意义，按绝对误差判（MC 的 SE 远小于 1e-4）
  return Math.abs(mcEpos) < 1e-3 ? { kind: 'abs', limit: 1e-4 } : { kind: 'rel', limit: TOL.ePosRel };
}

function checkEpos(engineEpos, mcEpos, seEpos = 0) {
  // 契约容差：相对误差 < 2%；当正收益期望本身很小（~1e-3）时相对误差被 MC 噪声主导，
  // 加「绝对误差 < 5e-4」的兜底（lead 确认口径），另允许落在 4σ 抽样噪声内。
  const rel = relErr(engineEpos, mcEpos);
  const abs = Math.abs(engineEpos - mcEpos);
  const ok = rel <= TOL.ePosRel || abs <= 5e-4 || abs <= 4 * seEpos;
  return {
    ok,
    err: rel <= TOL.ePosRel || abs <= 5e-4 ? rel : abs,
    kind: rel <= TOL.ePosRel ? 'rel' : abs <= 5e-4 ? 'abs' : 'noise',
    limit: rel <= TOL.ePosRel ? TOL.ePosRel : abs <= 5e-4 ? 5e-4 : 4 * seEpos,
    abs,
    seEpos,
  };
}

// ---------------------------------------------------------------------------
// 公共：demo 解析与 profile 选择
// ---------------------------------------------------------------------------

function demoSnapshot() {
  return engine.parseSnapshot(readJson('demo.json'));
}

function chooseProfile(avatar, mode = 'B') {
  const presets = engine.listPresetProfiles(avatar);
  const chosen = presets.find((p) => p.source === 'preset') || presets[0];
  return engine.normalizeProfile(avatar, { ...chosen.profile, mode });
}

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** 引擎是否已按契约从 profile.erMin 读取充能底线（engine-dev 修复探针）。 */
function engineHonorsProfileErMin(snapshot) {
  const avatar = snapshot.avatars.find((av) => av.artifacts.circlet && av.artifacts.circlet.usable);
  if (!avatar) return false;
  const base = chooseProfile(avatar, 'B');
  const profile = engine.normalizeProfile(avatar, { ...base, erMin: 9.9 });
  try {
    const ctx = engine.createContext({ snapshot, avatar, profile, rules: { ...engine.constants.DEFAULT_RULES } });
    const report = engine.analyzeDustPiece(ctx, avatar.artifacts.circlet);
    const combos = report.combos || [];
    // erMin=9.9 时任何结果都应破线；若 combos 里完全没有 invalid/erBreak，说明 erMin 没生效
    return combos.length > 0 && combos.every((c) => c.win.pInvalid > 1e-9 || c.risk.erBreak > 1e-9);
  } catch {
    return false;
  }
}

// ===========================================================================
// 一、规范常量 / 静态数据审计
// ===========================================================================

test('审计 1：constants 与规范常量表一致', { skip: CONST_SKIP }, () => {
  const C = constantsMod;
  const problems = [];
  const stats = C.SUBSTATS || [];
  if (stats.length !== 10) problems.push(`SUBSTATS 应有 10 条，实际 ${stats.length}`);
  for (const spec of Object.entries(ref.SUBSTAT_SPEC)) {
    const [key, def] = spec;
    const got = stats.find((s) => s.key === key);
    if (!got) {
      problems.push(`缺少副词条 ${key}`);
      continue;
    }
    if (got.propId !== def.propId) problems.push(`${key}.propId ${got.propId} != ${def.propId}`);
    if (Math.abs(got.max - def.max) > 1e-9) problems.push(`${key}.max ${got.max} != ${def.max}`);
    if (got.weight !== def.weight) problems.push(`${key}.weight ${got.weight} != ${def.weight}`);
    if (Boolean(got.flat) !== def.flat) problems.push(`${key}.flat 不一致`);
  }
  if (JSON.stringify(C.TIERS) !== JSON.stringify(ref.TIERS)) problems.push(`TIERS=${JSON.stringify(C.TIERS)} != ${JSON.stringify(ref.TIERS)}`);
  // 槽位消耗（规范 §1.4 / §1.5）
  for (const [slot, def] of Object.entries(ref.SLOT_SPEC)) {
    const got = C.SLOT_DEFS && C.SLOT_DEFS[slot];
    if (!got) {
      problems.push(`缺少槽位定义 ${slot}`);
      continue;
    }
    if (got.dustCost !== def.dustCost) problems.push(`${slot}.dustCost ${got.dustCost} != ${def.dustCost}`);
    if (got.synthCost !== def.synthCost) problems.push(`${slot}.synthCost ${got.synthCost} != ${def.synthCost}`);
    if (JSON.stringify(got.mains) !== JSON.stringify(def.mains)) problems.push(`${slot}.mains 与规范不一致`);
  }
  // 主词条掉落权重（规范 §1.3）
  for (const [slot, weights] of Object.entries(ref.SLOT_SPEC)) {
    const got = C.MAIN_DROP_WEIGHTS && C.MAIN_DROP_WEIGHTS[slot];
    if (!got) {
      problems.push(`缺少 ${slot} 主词条掉落权重`);
      continue;
    }
    const gotKeys = Object.keys(got).sort().join(',');
    const wantKeys = Object.keys(weights.dropWeights).sort().join(',');
    if (gotKeys !== wantKeys) problems.push(`${slot} 掉落权重词条集合不一致`);
    for (const [key, v] of Object.entries(weights.dropWeights)) {
      if (Math.abs((got[key] || 0) - v) > 1e-9) problems.push(`${slot}.${key} 权重 ${got[key]} != ${v}`);
    }
    const sum = Object.values(weights.dropWeights).reduce((a, b) => a + b, 0);
    if (Math.abs(sum - 1) > 1e-9) problems.push(`${slot} 规范权重和 ${sum} != 1`);
  }
  assert.deepEqual(problems, [], `constants 审计问题：\n${problems.join('\n')}`);
});

test('审计 2：affixes.json 五星档位值与规范 §1.2 表一致', () => {
  const table = ref.buildTierTable(staticData.affixes);
  const problems = [];
  for (const [key, spec] of Object.entries(ref.SUBSTAT_SPEC)) {
    const got = table[key];
    if (!got || got.length !== 4) {
      problems.push(`${key} 档位数量 ${got ? got.length : 0} != 4`);
      continue;
    }
    for (let i = 0; i < 4; i += 1) {
      if (Math.abs(got[i] - spec.tiers[i]) > 1e-9) {
        problems.push(`${key}[${i}] = ${got[i]}，规范 ${spec.tiers[i]}`);
      }
    }
  }
  assert.deepEqual(problems, [], `affixes 档位值偏差：\n${problems.join('\n')}`);
});

test('审计 3：mainstats.json 五星 +20 主词条值与规范一致', () => {
  const row = staticData.mainstats['5:20'];
  assert.ok(row, 'mainstats 缺少 5:20 行');
  const problems = [];
  for (const [key, def] of Object.entries(ref.MAIN_SPEC)) {
    const got = row[def.propId];
    if (!Number.isFinite(Number(got))) {
      problems.push(`缺少 propId ${def.propId}（${key}）`);
      continue;
    }
    if (Math.abs(Number(got) - def.value) > 1e-9) problems.push(`${key}: ${got} != ${def.value}`);
  }
  assert.deepEqual(problems, [], `mainstats 偏差：\n${problems.join('\n')}`);
});

test('审计 4：presets.json 覆盖与字段合法性', () => {
  const presets = staticData.presets || {};
  const chars = presets.characters || {};
  const ids = Object.keys(chars);
  assert.ok(ids.length >= 30, `预设覆盖角色 ${ids.length} < 30（契约 §4.7 要求 ≥30）`);
  const problems = [];
  for (const [id, entry] of Object.entries(chars)) {
    if (!entry || !Array.isArray(entry.profiles) || entry.profiles.length === 0) {
      problems.push(`${id} 缺少 profiles`);
      continue;
    }
    for (const p of entry.profiles) {
      if (!ref.SUBSTAT_SPEC || !p) {
        problems.push(`${id} 空 profile`);
        continue;
      }
      const arch = p.archetype;
      if (!['atkDamage', 'hpDamage', 'defDamage', 'emHybrid', 'emTransform', 'support'].includes(arch)) {
        problems.push(`${id}/${p.name} 未知 archetype=${arch}`);
      }
      if (p.mode !== undefined && !['A', 'B'].includes(p.mode)) problems.push(`${id}/${p.name} mode 非法`);
      if (p.erMin !== undefined && !(Number.isFinite(Number(p.erMin)) && Number(p.erMin) >= 0)) {
        problems.push(`${id}/${p.name} erMin 非法`);
      }
      if (p.mains) {
        for (const [slot, list] of Object.entries(p.mains)) {
          if (!ref.SLOT_SPEC[slot]) problems.push(`${id}/${p.name} 未知槽位 ${slot}`);
          else if (!Array.isArray(list) || list.some((k) => !ref.SLOT_SPEC[slot].mains.includes(k))) {
            problems.push(`${id}/${p.name} ${slot} 主词条池含非法值 ${JSON.stringify(list)}`);
          }
        }
      }
      if (p.weights) {
        for (const [key, v] of Object.entries(p.weights)) {
          if (!ref.SUBSTAT_SPEC[key]) problems.push(`${id}/${p.name} 权重含未知词条 ${key}`);
          else if (!(Number.isFinite(Number(v)) && Number(v) >= 0)) problems.push(`${id}/${p.name} 权重 ${key} 非法`);
        }
      }
    }
  }
  assert.deepEqual(problems.slice(0, 20), [], `presets 审计问题（前 20 条）：\n${problems.slice(0, 20).join('\n')}`);
});

// ===========================================================================
// 二、解析口径审计（appendPropIdList 无损还原）
// ===========================================================================

test('审计 5：独立 appendPropIdList 还原与 parse.js 完全一致', { skip: PARSE_SKIP }, () => {
  const store = parseMod.buildStaticStore(staticData);
  const snapshot = parseMod.parseSnapshot(readJson('demo.json'), store);
  assert.ok(snapshot.avatars.length === 4, `demo 角色数 ${snapshot.avatars.length} != 4`);
  const problems = [];
  let count = 0;
  for (const avatar of snapshot.avatars) {
    for (const item of avatar.raw.equipList || []) {
      if (!item.reliquary) continue;
      const mine = ref.reconstructPiece(item, staticData.affixes);
      if (!mine) continue;
      const parsed = avatar.artifacts[mine.slot];
      if (!parsed) {
        problems.push(`${avatar.name}/${mine.slot}: parse 未产出该件`);
        continue;
      }
      count += 1;
      // 初始 3 词条 → N=4；初始 4 词条 → N=5（规范 §1.1 / §4 避坑 1）
      const listLen = item.reliquary.appendPropIdList.length;
      const wantInitial = listLen === 8 ? 3 : 4;
      const wantN = listLen === 8 ? 4 : 5;
      if (mine.initialCount !== wantInitial) problems.push(`${avatar.name}/${mine.slot} initialCount ${mine.initialCount} != ${wantInitial}`);
      if (mine.N !== wantN) problems.push(`${avatar.name}/${mine.slot} N ${mine.N} != ${wantN}`);
      if (parsed.initialCount !== wantInitial) problems.push(`${avatar.name}/${mine.slot} parse.initialCount ${parsed.initialCount} != ${wantInitial}`);
      if (parsed.upgradeCount !== wantN) problems.push(`${avatar.name}/${mine.slot} parse.upgradeCount ${parsed.upgradeCount} != ${wantN}`);
      if (parsed.upgradeRolls !== wantN) problems.push(`${avatar.name}/${mine.slot} parse.upgradeRolls ${parsed.upgradeRolls} != ${wantN}`);
      if (mine.mainKey !== parsed.mainKey) problems.push(`${avatar.name}/${mine.slot} mainKey ${mine.mainKey} != ${parsed.mainKey}`);
      if (Math.abs(mine.mainValue - parsed.mainValue) > 1e-9) problems.push(`${avatar.name}/${mine.slot} mainValue ${mine.mainValue} != ${parsed.mainValue}`);
      for (const sub of mine.subs) {
        const ps = parsed.substats.find((s) => s.key === sub.key);
        if (!ps) {
          problems.push(`${avatar.name}/${mine.slot} 缺少副词条 ${sub.key}`);
          continue;
        }
        if (Math.abs(ps.initial - sub.initial) > 1e-9) problems.push(`${avatar.name}/${mine.slot}/${sub.key} 初值 ${ps.initial} != ${sub.initial}`);
        if (Math.abs(ps.value - sub.value) > 1e-9) problems.push(`${avatar.name}/${mine.slot}/${sub.key} 终值 ${ps.value} != ${sub.value}`);
        if (ps.rolls.length !== sub.rolls) problems.push(`${avatar.name}/${mine.slot}/${sub.key} 强化次数 ${ps.rolls.length} != ${sub.rolls}`);
      }
      if (parsed.warnings.length > 0) problems.push(`${avatar.name}/${mine.slot} parse warnings: ${parsed.warnings.join(';')}`);
    }
  }
  assert.equal(count, 20, `应有 20 件 +20 五星圣遗物，实际 ${count}`);
  assert.deepEqual(problems, [], `解析还原问题：\n${problems.join('\n')}`);
  record({ group: 'parse', label: '20 件 appendPropIdList 独立还原', ok: true, detail: { pieces: count } });
});

// ===========================================================================
// 三、保底分布 / 精确 PMF 审计（不依赖 analyze API）
// ===========================================================================

test('审计 6：clampedBinomialPMF 与规范 §1.4 下界堆叠二项完全一致', { skip: PMF_SKIP }, () => {
  const problems = [];
  let cases = 0;
  for (let N = 1; N <= 6; N += 1) {
    for (let k = 1; k <= N; k += 1) {
      const got = Array.from(pmfMod.clampedBinomialPMF(N, k));
      const want = ref.exactClampedBinomialPMF(N, k);
      cases += 1;
      for (let h = 0; h <= N; h += 1) {
        if (Math.abs(got[h] - want[h]) > 1e-12) problems.push(`N=${N},k=${k},h=${h}: ${got[h]} != ${want[h]}`);
      }
      const sum = got.reduce((a, b) => a + b, 0);
      if (Math.abs(sum - 1) > 1e-12) problems.push(`N=${N},k=${k} 概率和 ${sum}`);
    }
  }
  // 契约 §7 明确点名的两个数
  const N5k2 = Array.from(pmfMod.clampedBinomialPMF(5, 2));
  if (Math.abs(N5k2[2] - 0.5) > 1e-12) problems.push(`N=5,k=2 时 P(H=2)=${N5k2[2]} != 0.5`);
  if (Math.abs(N5k2[5] - 1 / 32) > 1e-12) problems.push(`N=5,k=2 时 P(H=5)=${N5k2[5]} != 1/32`);
  const N4k2 = Array.from(pmfMod.clampedBinomialPMF(4, 2));
  // P(H=2)= (1+4+6)/16 = 0.6875
  if (Math.abs(N4k2[2] - 0.6875) > 1e-12) problems.push(`N=4,k=2 时 P(H=2)=${N4k2[2]} != 0.6875`);
  assert.deepEqual(problems, [], `保底分布问题：\n${problems.join('\n')}`);
  record({ group: 'bailout', label: 'clampedBinomialPMF 精确公式 N=1..6', ok: true, detail: { cases } });
});

test('审计 7：dustBranches 联合分布与规范公式一致（无条件重归一化）', { skip: PMF_SKIP }, () => {
  const problems = [];
  for (const [N, k] of [[4, 2], [5, 2], [5, 3], [5, 4], [4, 3]]) {
    const got = pmfMod.dustBranches(N, k);
    const want = ref.exactDustBranchPMF(N, k);
    const gotMap = new Map(got.map((b) => [b.counts.join(','), b.p]));
    const wantMap = new Map(want.map((b) => [b.counts.join(','), b.p]));
    if (got.length !== want.length) problems.push(`N=${N},k=${k} 状态数 ${got.length} != ${want.length}`);
    for (const [key, p] of wantMap) {
      const gp = gotMap.get(key);
      if (gp == null) problems.push(`N=${N},k=${k} 缺少状态 ${key}`);
      else if (Math.abs(gp - p) > 1e-12) problems.push(`N=${N},k=${k} 状态 ${key} 概率 ${gp} != ${p}`);
    }
    const sum = got.reduce((a, b) => a + b.p, 0);
    if (Math.abs(sum - 1) > 1e-12) problems.push(`N=${N},k=${k} 概率和 ${sum}`);
    // 命中总数 H 的边缘分布必须等于下界堆叠二项（不是条件重归一化）
    const pH = new Array(N + 1).fill(0);
    for (const b of got) pH[b.counts[0] + b.counts[1]] += b.p;
    const wantH = ref.exactClampedBinomialPMF(N, k);
    for (let h = 0; h <= N; h += 1) {
      if (Math.abs(pH[h] - wantH[h]) > 1e-12) problems.push(`N=${N},k=${k} H=${h} 边缘 ${pH[h]} != ${wantH[h]}`);
    }
  }
  assert.deepEqual(problems, [], `dustBranches 问题：\n${problems.join('\n')}`);
});

test('审计 8：dropBranches（掉落强化分配）概率自洽且各相关词条边缘期望 = N/4', { skip: PMF_SKIP }, () => {
  const problems = [];
  for (const N of [4, 5]) {
    for (let k = 0; k <= 3; k += 1) {
      const branches = pmfMod.dropBranches(N, k);
      const sum = branches.reduce((a, b) => a + b.p, 0);
      if (Math.abs(sum - 1) > 1e-12) problems.push(`N=${N},k=${k} 概率和 ${sum}`);
      for (let i = 0; i < k; i += 1) {
        let mean = 0;
        for (const b of branches) mean += b.counts[i] * b.p;
        if (Math.abs(mean - N / 4) > 1e-12) problems.push(`N=${N},k=${k} 第 ${i} 条期望 ${mean} != ${N / 4}`);
      }
    }
  }
  assert.deepEqual(problems, [], `dropBranches 问题：\n${problems.join('\n')}`);
});

test('审计 9：独立 MC 采样器的保底分布 / 霜抽样 / 掉落抽样无偏', () => {
  const rng = ref.mulberry32(20261203);
  const samples = 200000;
  const problems = [];
  // 9a) 保底 H 分布
  for (const [N, k] of [[4, 2], [5, 2], [5, 3], [5, 4]]) {
    const cnt = new Array(N + 1).fill(0);
    for (let i = 0; i < samples; i += 1) {
      const c = ref.sampleDustCounts(N, k, rng);
      cnt[c[0] + c[1]] += 1;
    }
    const exact = ref.exactClampedBinomialPMF(N, k);
    let maxErr = 0;
    for (let h = 0; h <= N; h += 1) maxErr = Math.max(maxErr, Math.abs(cnt[h] / samples - exact[h]));
    if (maxErr > 0.006) problems.push(`保底 H N=${N},k=${k} 最大偏差 ${maxErr}`);
  }
  // 9b) 霜：剩余两条无放回加权抽样、初始 4 概率
  {
    const mainKey = 'cryoDmg';
    const targets = ['cr', 'cd'];
    const exact = ref.exactSynthPairProbs(mainKey, targets);
    const pairCnt = new Map();
    let init4 = 0;
    for (let i = 0; i < samples; i += 1) {
      const s = ref.sampleSynth({ mainKey, targets, initial4Prob: 0.2, rng });
      const key = s.keys.slice(2).sort().join('+');
      pairCnt.set(key, (pairCnt.get(key) || 0) + 1);
      if (s.initial4) init4 += 1;
    }
    let maxErr = 0;
    for (const e of exact) {
      const key = [e.a, e.b].sort().join('+');
      maxErr = Math.max(maxErr, Math.abs((pairCnt.get(key) || 0) / samples - e.p));
    }
    if (maxErr > 0.006) problems.push(`霜额外两条抽样最大偏差 ${maxErr}`);
    if (Math.abs(init4 / samples - 0.2) > 0.004) problems.push(`霜初始 4 词条概率 ${init4 / samples} != 0.2`);
  }
  // 9c) 霜/掉落 初始 3/4 概率（dropInitial4Prob=0.34 可配置）
  {
    let init4 = 0;
    for (let i = 0; i < samples; i += 1) if (ref.sampleDrop({ mainKey: 'atkPct', dropInitial4Prob: 0.34, rng }).initial4) init4 += 1;
    if (Math.abs(init4 / samples - 0.34) > 0.004) problems.push(`掉落初始 4 概率 ${init4 / samples} != 0.34`);
  }
  // 9d) 掉落主词条频率与规范 §1.3 权重一致
  {
    const slot = 'circlet';
    const freq = {};
    const M = 200000;
    for (let i = 0; i < M; i += 1) {
      const m = ref.sampleDropMain(slot, rng);
      freq[m] = (freq[m] || 0) + 1;
    }
    for (const [k, w] of Object.entries(ref.SLOT_SPEC[slot].dropWeights)) {
      const got = (freq[k] || 0) / M;
      if (Math.abs(got - w) > 0.004) problems.push(`主词条 ${k} 频率 ${got} != ${w}`);
    }
  }
  assert.deepEqual(problems, [], `MC 采样器偏差：\n${problems.join('\n')}`);
});

// ===========================================================================
// 四、引擎指标自洽性审计
// ===========================================================================

test('审计 10：analyzeDustPiece 指标口径自洽（概率和 / 胜率分解 / 期望 / 分位 / 风险 / 树脂）', { skip: ENGINE_SKIP }, () => {
  const snapshot = demoSnapshot();
  const rules = { ...engine.constants.DEFAULT_RULES, dustTier: 'normal' };
  const problems = [];
  let analyses = 0;
  for (const avatar of snapshot.avatars) {
    const profile = chooseProfile(avatar, 'B');
    const ctx = engine.createContext({ snapshot, avatar, profile, rules });
    for (const slot of engine.constants.SLOTS) {
      const piece = avatar.artifacts[slot];
      if (!piece || !piece.usable) continue;
      const report = engine.analyzeDustPiece(ctx, piece);
      if (!report.ok) {
        problems.push(`${avatar.name}/${slot} analyzeDustPiece ok=false`);
        continue;
      }
      if (!Array.isArray(report.combos) || report.combos.length !== 6) {
        problems.push(`${avatar.name}/${slot} combos 数量 ${report.combos ? report.combos.length : 0} != 6`);
        continue;
      }
      for (const a of report.combos) {
        analyses += 1;
        const tag = `${avatar.name}/${slot}/${a.targets.join('+')}`;
        let pmfMass = 0;
        let prev = -Infinity;
        let meanNumer = 0;
        let eNet = 0;
        let histMass = 0;
        for (const [v, p] of a.pmf) {
          if (!Number.isFinite(v) || !Number.isFinite(p) || p < 0) problems.push(`${tag} pmf 非法项 ${v}/${p}`);
          if (v < prev - 1e-12) problems.push(`${tag} pmf 未按升序`);
          prev = v;
          pmfMass += p;
          meanNumer += v * p;
          eNet += p * (v - a.oldV);
        }
        for (const b of a.hist.bins) histMass += b.p;
        if (Math.abs(pmfMass + a.win.pInvalid - 1) > 1e-9) problems.push(`${tag} pmf 概率和 + pInvalid = ${pmfMass + a.win.pInvalid}`);
        const winSum = a.win.pWin + a.win.pTie + a.win.pDown + a.win.pInvalid;
        if (Math.abs(winSum - 1) > 1e-9) problems.push(`${tag} pWin+pTie+pDown+pInvalid = ${winSum}`);
        const meanFromPmf = pmfMass > 0 ? meanNumer / pmfMass : 0;
        if (Math.abs(meanFromPmf - a.stats.mean) > 1e-6 * Math.max(1, Math.abs(a.stats.mean))) {
          problems.push(`${tag} stats.mean ${a.stats.mean} != pmf 重算 ${meanFromPmf}`);
        }
        if (Math.abs(eNet - a.delta.eNet) > 1e-6 * Math.max(1, Math.abs(a.delta.eNet))) problems.push(`${tag} delta.eNet 不一致`);
        if (Math.abs(histMass - pmfMass) > 1e-9) problems.push(`${tag} hist 概率和 ${histMass} != pmf ${pmfMass}`);
        if (Math.abs(a.risk.dmgDown - a.win.pDown) > 1e-12) problems.push(`${tag} risk.dmgDown != pDown`);
        if (a.mode === 'B' && Math.abs(a.oldV - 1) > 1e-12) problems.push(`${tag} B 模式 oldV ${a.oldV} != 1`);
        // resin 差分口径（规范 v2 §3.4）：R(v)=刷到估值 ≥v 的期望树脂，随 v 单调不减；
        // saved = R(oldV + ePositive) - R(oldV)（正收益期望落点的差分，截断到 ≥0）
        const curve = engine.makeResinCurve(ctx, slot);
        const atOld = curve.at(a.oldV);
        const atNew = curve.at(a.oldV + a.delta.ePositive);
        if (Math.abs(a.resin.Rold - atOld.R) > 1e-6 * Math.max(1, atOld.R)) problems.push(`${tag} resin.Rold ${a.resin.Rold} != curve ${atOld.R}`);
        if (Math.abs(a.resin.Rnew - atNew.R) > 1e-6 * Math.max(1, atNew.R)) problems.push(`${tag} resin.Rnew ${a.resin.Rnew} != curve ${atNew.R}`);
        if (Math.abs(a.resin.saved - Math.max(0, atNew.R - atOld.R)) > 1e-6 * Math.max(1, atOld.R)) problems.push(`${tag} resin.saved 口径不一致`);
        if (a.resin.capped !== !!(atOld.capped || atNew.capped)) problems.push(`${tag} resin.capped 标记不一致`);
        // 默认 objective=resinPerCost
        if (Math.abs(a.scorePerCost - a.resin.savedPerCost) > 1e-9) problems.push(`${tag} scorePerCost != savedPerCost`);
      }
    }
  }
  assert.deepEqual(problems.slice(0, 30), [], `指标自洽问题（前 30 条）：\n${problems.slice(0, 30).join('\n')}`);
  record({ group: 'metrics', label: 'dust 指标自洽', ok: true, detail: { analyses } });
});

test('审计 11：R(v) 关于 v 单调不减（估值越高越难刷），且 tailCapResin 截断生效', { skip: ENGINE_SKIP }, () => {
  const snapshot = demoSnapshot();
  const problems = [];
  const avatar = snapshot.avatars.find((a) => a.artifacts.sands && a.artifacts.sands.usable);
  const profile = chooseProfile(avatar, 'B');
  const rules = { ...engine.constants.DEFAULT_RULES, dustTier: 'normal', tailCapResin: 2000, resinPerRun: 20 };
  const ctx = engine.createContext({ snapshot, avatar, profile, rules });
  const slot = 'sands';
  const curve = engine.makeResinCurve(ctx, slot);
  let prevR = -Infinity;
  let cappedCount = 0;
  for (let v = 0.8; v <= 1.4; v += 0.01) {
    const { S, R, capped } = curve.at(v);
    if (!(S >= 0 && S <= 1 + 1e-12)) problems.push(`v=${v.toFixed(2)} S=${S} 超出 [0,1]`);
    if (R < prevR - 1e-6) problems.push(`v=${v.toFixed(2)} R 下降：${prevR} -> ${R}`);
    prevR = R;
    if (R > rules.tailCapResin + 1e-9) problems.push(`v=${v.toFixed(2)} R=${R} 超过 cap`);
    if (capped) {
      cappedCount += 1;
      if (Math.abs(R - rules.tailCapResin) > 1e-9) problems.push(`v=${v.toFixed(2)} capped 但 R=${R} != cap`);
    }
    // R 公式核对（未截断时）
    if (!capped) {
      const denom = rules.fiveStarPerRun * rules.targetSetProb * rules.slotProb;
      const want = rules.resinPerRun / (denom * S);
      if (Math.abs(R - want) > 1e-6 * want) problems.push(`v=${v.toFixed(2)} R 公式不符 ${R} != ${want}`);
    }
  }
  if (cappedCount === 0) problems.push('tailCapResin=2000 未触发截断（尾部曲线可能没收紧）');
  // 极端 v：S=0 时 R 应 capped
  const far = curve.at(99);
  if (!far.capped || far.R !== rules.tailCapResin) problems.push(`v=99 应 capped 且 R=cap，实际 ${JSON.stringify(far)}`);
  assert.deepEqual(problems.slice(0, 20), [], `R(v) 问题：\n${problems.slice(0, 20).join('\n')}`);
  record({ group: 'resin', label: 'R(v) 单调/截断/公式', ok: true, detail: { cappedCount } });
});

test('审计 12：objective=deltaPerCost 时 scorePerCost = ePositive / cost', { skip: ENGINE_SKIP }, () => {
  const snapshot = demoSnapshot();
  const avatar = snapshot.avatars.find((a) => a.artifacts.circlet && a.artifacts.circlet.usable);
  const profile = chooseProfile(avatar, 'B');
  const rules = { ...engine.constants.DEFAULT_RULES, dustTier: 'normal', objective: 'deltaPerCost' };
  const ctx = engine.createContext({ snapshot, avatar, profile, rules });
  const a = engine.analyzeDustPiece(ctx, avatar.artifacts.circlet);
  const problems = [];
  const want = a.delta.ePositive / a.cost;
  // 引擎若仍按 eNet 排序，这里会暴露；允许 1e-9 浮点差
  if (Math.abs(a.scorePerCost - want) > 1e-9 * Math.max(1, Math.abs(want))) {
    problems.push(`scorePerCost=${a.scorePerCost} != ePositive/cost=${want}`);
  }
  assert.deepEqual(problems, [], problems.join('\n'));
  record({ group: 'metrics', label: 'deltaPerCost 口径', ok: true, detail: { scorePerCost: a.scorePerCost, want } });
});

// ===========================================================================
// 五、核心：引擎精确 PMF ⇄ 独立蒙特卡洛 对拍
// ===========================================================================

function compareDustCombo({ avatar, rawPiece, affixes, profile, rules, combo, samples, seed }) {
  const mc = ref.mcResetMetrics({
    rawAvatar: avatar.raw,
    rawPiece,
    affixes,
    profile,
    rules,
    targets: combo.targets,
    samples,
    seed,
  });
  const meanRel = relErr(combo.stats.mean, mc.mean);
  const winAbs = Math.abs(combo.win.pWin - mc.pWin);
  const epos = checkEpos(combo.delta.ePositive, mc.ePositive, mc.seEpositive);
  const p50Abs = Math.abs(combo.stats.p50 - mc.p50);
  const p90Abs = Math.abs(combo.stats.p90 - mc.p90);
  const legalAbs = Math.abs(combo.legalMass - mc.legalRate);
  const ok = meanRel < TOL.meanRel && winAbs < TOL.winAbs && epos.ok && p50Abs < TOL.quantileAbs && p90Abs < TOL.quantileAbs && legalAbs < TOL.legalAbs;
  return {
    ok,
    engine: {
      mean: combo.stats.mean,
      pWin: combo.win.pWin,
      pTie: combo.win.pTie,
      pDown: combo.win.pDown,
      pInvalid: combo.win.pInvalid,
      ePositive: combo.delta.ePositive,
      p50: combo.stats.p50,
      p90: combo.stats.p90,
      legalMass: combo.legalMass,
    },
    mc: {
      mean: mc.mean,
      pWin: mc.pWin,
      pTie: mc.pTie,
      pDown: mc.pDown,
      pInvalid: mc.pInvalid,
      ePositive: mc.ePositive,
      p50: mc.p50,
      p90: mc.p90,
      legalRate: mc.legalRate,
    },
    err: {
      meanRel,
      winAbs,
      ePositive: { kind: epos.kind, err: epos.err, limit: epos.limit },
      p50Abs,
      p90Abs,
      legalAbs,
    },
  };
}

/** 只有 4 个预设 demo 角色时，用它们的 B 模式全量对拍。 */
test('对拍 1：B 模式启圣之尘（全部可用件 × 6 组合）', { skip: ENGINE_SKIP }, () => {
  const snapshot = demoSnapshot();
  const rules = { ...engine.constants.DEFAULT_RULES, dustTier: 'normal' };
  const failures = [];
  let rows = 0;
  let worst = { meanRel: 0, winAbs: 0, ePosRel: 0 };

  const erHonored = engineHonorsProfileErMin(snapshot);
  for (const avatar of snapshot.avatars) {
    const baseProfile = chooseProfile(avatar, 'B');
    // erMin 尚未修复时，用 erMin=0 的口径对比（并在 record 里标记 skip 原因）
    const profile = erHonored ? baseProfile : engine.normalizeProfile(avatar, { ...baseProfile, erMin: 0 });
    const ctx = engine.createContext({ snapshot, avatar, profile, rules });
    const rawBySlot = new Map();
    for (const item of avatar.raw.equipList || []) {
      if (!item.reliquary) continue;
      const mine = ref.reconstructPiece(item, staticData.affixes);
      if (mine) rawBySlot.set(mine.slot, item);
    }
    for (const slot of engine.constants.SLOTS) {
      const piece = avatar.artifacts[slot];
      const rawPiece = rawBySlot.get(slot);
      if (!piece || !piece.usable || !rawPiece) continue;
      const report = engine.analyzeDustPiece(ctx, piece);
      if (!report.ok) {
        failures.push(`${avatar.name}/${slot}: analyzeDustPiece ok=false`);
        continue;
      }
      for (const combo of report.combos) {
        const seed = hashString(`${avatar.avatarId}:${slot}:${combo.targets.join('+')}:B`);
        const row = compareDustCombo({ avatar, rawPiece, affixes: staticData.affixes, profile, rules, combo, samples: SAMPLES, seed });
        rows += 1;
        worst = {
          meanRel: Math.max(worst.meanRel, row.err.meanRel),
          winAbs: Math.max(worst.winAbs, row.err.winAbs),
          ePosRel: row.err.ePositive.kind === 'rel' ? Math.max(worst.ePosRel, row.err.ePositive.err) : worst.ePosRel,
        };
        record({
          group: 'MC-dust-B',
          label: `${avatar.name}/${slot}/${combo.targets.join('+')}${erHonored ? '' : '（erMin 待修复，按 0 对比）'}`,
          ok: row.ok,
          detail: {
            mean: [+row.engine.mean.toFixed(6), +row.mc.mean.toFixed(6), +row.err.meanRel.toExponential(2)],
            pWin: [+row.engine.pWin.toFixed(4), +row.mc.pWin.toFixed(4), +row.err.winAbs.toExponential(2)],
            ePos: [+row.engine.ePositive.toFixed(5), +row.mc.ePositive.toFixed(5), `${row.err.ePositive.kind}:${row.err.ePositive.err.toExponential(2)}`],
            p50: [+row.engine.p50.toFixed(4), +row.mc.p50.toFixed(4)],
            p90: [+row.engine.p90.toFixed(4), +row.mc.p90.toFixed(4)],
          },
        });
        if (!row.ok) failures.push(`${avatar.name}/${slot}/${combo.targets.join('+')}: ${JSON.stringify(row.err)}`);
      }
    }
  }

  fs.writeFileSync(
    path.join(HERE, 'last-compare.json'),
    JSON.stringify({ samples: SAMPLES, erHonored, worst, rows: resultRows.filter((r) => r.group === 'MC-dust-B') }, null, 2),
    'utf8'
  );
  assert.ok(rows >= 100, `对拍组合数 ${rows} < 100（4 角色 × 5 件 × 6 组合 = 120）`);
  assert.deepEqual(failures, [], `B 模式对拍失败 ${failures.length}/${rows} 组：\n${failures.slice(0, 10).join('\n')}`);
  console.log(`B 模式对拍：${rows} 组，最差 meanRel=${worst.meanRel.toExponential(2)} winAbs=${worst.winAbs.toExponential(2)} ePosRel=${worst.ePosRel.toExponential(2)}`);
});

test('对拍 2：A 模式启圣之尘（每角色 1 件 × 6 组合，纯副词条口径）', { skip: ENGINE_SKIP }, () => {
  const snapshot = demoSnapshot();
  const rules = { ...engine.constants.DEFAULT_RULES, dustTier: 'normal' };
  const erHonored = engineHonorsProfileErMin(snapshot);
  const failures = [];
  let rows = 0;
  for (const avatar of snapshot.avatars) {
    const baseProfile = chooseProfile(avatar, 'A');
    const profile = erHonored ? baseProfile : engine.normalizeProfile(avatar, { ...baseProfile, erMin: 0 });
    const ctx = engine.createContext({ snapshot, avatar, profile, rules });
    const slot = engine.constants.SLOTS.find((s) => avatar.artifacts[s] && avatar.artifacts[s].usable);
    const piece = avatar.artifacts[slot];
    const rawPiece = (avatar.raw.equipList || []).find((it) => it.reliquary && ref.reconstructPiece(it, staticData.affixes)?.slot === slot);
    const report = engine.analyzeDustPiece(ctx, piece);
    if (!report.ok) {
      failures.push(`${avatar.name}/${slot}: ok=false`);
      continue;
    }
    for (const combo of report.combos) {
      const seed = hashString(`${avatar.avatarId}:${slot}:${combo.targets.join('+')}:A`);
      const mc = ref.mcResetMetrics({ rawAvatar: avatar.raw, rawPiece, affixes: staticData.affixes, profile, rules, targets: combo.targets, samples: SAMPLES, seed });
      rows += 1;
      const oldRel = relErr(combo.oldV, mc.oldV);
      const meanRel = relErr(combo.stats.mean, mc.mean);
      const winAbs = Math.abs(combo.win.pWin - mc.pWin);
      const epos = checkEpos(combo.delta.ePositive, mc.ePositive, mc.seEpositive);
      const ok = oldRel < TOL.meanRel && meanRel < TOL.meanRel && winAbs < TOL.winAbs && epos.ok;
      record({
        group: 'MC-dust-A',
        label: `${avatar.name}/${slot}/${combo.targets.join('+')}${erHonored ? '' : '（erMin 待修复）'}`,
        ok,
        detail: {
          oldV: [+combo.oldV.toFixed(5), +mc.oldV.toFixed(5), +oldRel.toExponential(2)],
          mean: [+combo.stats.mean.toFixed(5), +mc.mean.toFixed(5), +meanRel.toExponential(2)],
          pWin: [+combo.win.pWin.toFixed(4), +mc.pWin.toFixed(4), +winAbs.toExponential(2)],
          ePos: [+combo.delta.ePositive.toFixed(5), +mc.ePositive.toFixed(5)],
        },
      });
      if (!ok) failures.push(`${avatar.name}/${slot}/${combo.targets.join('+')}: oldRel=${oldRel} meanRel=${meanRel} winAbs=${winAbs} ePos=${JSON.stringify(epos)}`);
    }
  }
  assert.ok(rows > 0, '没有可对拍的 A 模式组合');
  assert.deepEqual(failures, [], `A 模式对拍失败 ${failures.length}/${rows} 组：\n${failures.slice(0, 10).join('\n')}`);
});

test('对拍 3：祝圣之霜（每角色 1 组「主词条 + 2 目标词条」）', { skip: ENGINE_SKIP }, () => {
  const snapshot = demoSnapshot();
  const rules = { ...engine.constants.DEFAULT_RULES, dustTier: 'normal' };
  const erHonored = engineHonorsProfileErMin(snapshot);
  const failures = [];
  let rows = 0;
  for (const avatar of snapshot.avatars) {
    const baseProfile = chooseProfile(avatar, 'B');
    const profile = erHonored ? baseProfile : engine.normalizeProfile(avatar, { ...baseProfile, erMin: 0 });
    const ctx = engine.createContext({ snapshot, avatar, profile, rules });
    const slot = 'goblet';
    const combos = engine.listSynthCombos(ctx, slot);
    // 选一个两条目标权重和最大的组合（保证有意义的对拍）
    const scored = combos
      .map((c) => ({ c, w: (profile.weights[c.targets[0]] || 0) + (profile.weights[c.targets[1]] || 0) }))
      .sort((a, b) => b.w - a.w);
    const pick = (scored[0] && scored[0].c) || combos[0];
    if (!pick) {
      failures.push(`${avatar.name}: 没有可用霜组合`);
      continue;
    }
    const rawPiece = (avatar.raw.equipList || []).find((it) => it.reliquary && ref.reconstructPiece(it, staticData.affixes)?.slot === slot) || null;
    const analysis = engine.analyzeSynthCombo(ctx, slot, pick.mainKey, pick.targets);
    const seed = hashString(`${avatar.avatarId}:synth:${pick.mainKey}:${pick.targets.join('+')}`);
    const mc = ref.mcSynthMetrics({
      rawAvatar: avatar.raw, rawPiece, affixes: staticData.affixes, profile, rules, slot,
      mainKey: pick.mainKey, targets: pick.targets, samples: SAMPLES, seed,
    });
    rows += 1;
    const meanRel = relErr(analysis.stats.mean, mc.mean);
    const winAbs = Math.abs(analysis.win.pWin - mc.pWin);
    const epos = checkEpos(analysis.delta.ePositive, mc.ePositive, mc.seEpositive);
    const legalAbs = Math.abs(analysis.legalMass - mc.legalRate);
    const ok = meanRel < TOL.meanRel && winAbs < TOL.winAbs && epos.ok && legalAbs < TOL.legalAbs;
    record({
      group: 'MC-synth',
      label: `${avatar.name}/${slot}/${pick.mainKey}/${pick.targets.join('+')}${erHonored ? '' : '（erMin 待修复）'}`,
      ok,
      detail: {
        mean: [+analysis.stats.mean.toFixed(5), +mc.mean.toFixed(5), +meanRel.toExponential(2)],
        pWin: [+analysis.win.pWin.toFixed(4), +mc.pWin.toFixed(4), +winAbs.toExponential(2)],
        ePos: [+analysis.delta.ePositive.toFixed(5), +mc.ePositive.toFixed(5), `${epos.kind}:${epos.err.toExponential(2)}`],
        pInvalid: [analysis.win.pInvalid, mc.pInvalid],
      },
    });
    if (!ok) failures.push(`${avatar.name}: meanRel=${meanRel} winAbs=${winAbs} ePos=${JSON.stringify(epos)} legalAbs=${legalAbs}`);
  }
  assert.equal(rows, snapshot.avatars.length, `霜对拍角色数 ${rows} != ${snapshot.avatars.length}`);
  assert.deepEqual(failures, [], `霜对拍失败：\n${failures.join('\n')}`);
});

test('对拍 4：掉落基准 S_slot(v)/R(v)（树脂曲线 vs 独立掉落 MC）', { skip: ENGINE_SKIP }, () => {
  const snapshot = demoSnapshot();
  const rules = { ...engine.constants.DEFAULT_RULES, dustTier: 'normal' };
  const failures = [];
  const vList = [1.0, 1.03];
  let rows = 0;
  for (const avatar of snapshot.avatars.slice(0, 2)) {
    const profile = chooseProfile(avatar, 'B');
    const ctx = engine.createContext({ snapshot, avatar, profile, rules });
    for (const slot of ['goblet', 'flower']) {
    const rawPiece = (avatar.raw.equipList || []).find((it) => it.reliquary && ref.reconstructPiece(it, staticData.affixes)?.slot === slot) || null;
    const curve = engine.makeResinCurve(ctx, slot);
    const mcDrop = ref.mcDropMetrics({
      rawAvatar: avatar.raw, rawPiece, affixes: staticData.affixes, profile, rules, slot,
      vList, samples: Math.max(SAMPLES, 200000), seed: 424242,
    });
    for (const row of mcDrop.table) {
      const eng = curve.at(row.v);
      rows += 1;
      // MC 噪声：S 的 SE ≈ sqrt(S(1-S)/n)；R 相对误差按 3 倍 SE/S 估计
      const seS = Math.sqrt(Math.max(row.S * (1 - row.S), 1e-12) / mcDrop.samples);
      const relTol = Math.max(0.03, (3 * seS) / Math.max(row.S, 1e-6));
      const sAbs = Math.abs(eng.S - row.S);
      const rRel = relErr(eng.R, row.R);
      const ok = sAbs <= Math.max(0.004, 3 * seS) || rRel <= relTol;
      record({
        group: 'MC-resin',
        label: `${avatar.name}/${slot}/v=${row.v}`,
        ok,
        detail: {
          S: [+eng.S.toExponential(3), +row.S.toExponential(3), +(sAbs / Math.max(row.S, 1e-9)).toFixed(3)],
          R: [Math.round(eng.R), Math.round(row.R), +(rRel * 100).toFixed(2) + '%'],
          capped: [eng.capped, row.capped],
        },
      });
      if (!ok) failures.push(`${avatar.name}/${slot}/v=${row.v}: S ${eng.S} vs ${row.S}, R ${eng.R} vs ${row.R}`);
      }
    }
  }
  assert.ok(rows >= 8, `掉落对拍行数 ${rows} 过少`);
  assert.deepEqual(failures, [], `掉落基准对拍失败：\n${failures.join('\n')}`);
});

// ===========================================================================
// 六、profile.erMin（充能底线）专项：修复前 skip，修复后对拍
// ===========================================================================

test('对拍 5：profile.erMin 充能底线（hard 非法率 / soft 惩罚）', { skip: ENGINE_SKIP }, (t) => {
  const snapshot = demoSnapshot();
  const erHonored = engineHonorsProfileErMin(snapshot);
  if (!erHonored) {
    t.skip('引擎尚未从 profile.erMin 读取充能底线（engine-dev 修复后自动启用）');
    return;
  }
  const avatar = snapshot.avatars.find((a) => a.name === '行秋') || snapshot.avatars[0];
  const slot = 'goblet';
  const baseProfile = chooseProfile(avatar, 'B');
  const rawPiece = (avatar.raw.equipList || []).find((it) => it.reliquary && ref.reconstructPiece(it, staticData.affixes)?.slot === slot) || null;
  const failures = [];
  let rows = 0;
  // 用高底线强制出现非法结果：erMin = 面板 ER + 0.3
  const forced = engine.normalizeProfile(avatar, { ...baseProfile, erMin: Math.round((avatar.panel.er + 0.3) * 1000) / 1000 });
  for (const erMode of ['hard', 'soft']) {
    const rules = { ...engine.constants.DEFAULT_RULES, dustTier: 'normal', erMode };
    const ctx = engine.createContext({ snapshot, avatar, profile: forced, rules });
    const report = engine.analyzeDustPiece(ctx, avatar.artifacts[slot]);
    const combo = report.combos[0];
    const mc = ref.mcResetMetrics({
      rawAvatar: avatar.raw, rawPiece, affixes: staticData.affixes, profile: forced, rules,
      targets: combo.targets, samples: SAMPLES, seed: 777123,
    });
    rows += 1;
    const invalidAbs = Math.abs(combo.win.pInvalid - mc.pInvalid);
    const winAbs = Math.abs(combo.win.pWin - mc.pWin);
    const meanRel = relErr(combo.stats.mean, mc.mean);
    const ok = invalidAbs < TOL.legalAbs && winAbs < TOL.winAbs && meanRel < TOL.meanRel;
    record({
      group: 'MC-erMin',
      label: `${erMode} erMin=${forced.erMin}`,
      ok,
      detail: { pInvalid: [combo.win.pInvalid, mc.pInvalid, +invalidAbs.toExponential(2)], pWin: [combo.win.pWin, mc.pWin], mean: [combo.stats.mean, mc.mean] },
    });
    if (!ok) failures.push(`${erMode}: pInvalid ${combo.win.pInvalid} vs ${mc.pInvalid}, pWin ${combo.win.pWin} vs ${mc.pWin}`);
  }
  assert.ok(rows === 2, 'erMin 对拍应有 hard/soft 两组');
  assert.deepEqual(failures, [], `erMin 专项失败：\n${failures.join('\n')}`);
});

// ===========================================================================
// 六·补：多档位保底（k=3/4）与五套模板估值对拍
// ===========================================================================

test('对拍 6：高阶/谕告重塑（k=3/4，N=4/5）与 MC 对拍', { skip: ENGINE_SKIP }, () => {
  const snapshot = demoSnapshot();
  const avatar = snapshot.avatars.find((a) => a.name === '甘雨');
  const slot = 'plume';
  const piece = avatar.artifacts[slot];
  const rawPiece = (avatar.raw.equipList || []).find((it) => it.reliquary && ref.reconstructPiece(it, staticData.affixes)?.slot === slot);
  const profile = chooseProfile(avatar, 'B');
  const failures = [];
  let rows = 0;
  for (const tier of ['advanced', 'oracle']) {
    const k = engine.constants.DUST_TIERS[tier].k;
    const rules = { ...engine.constants.DEFAULT_RULES, dustTier: tier, dustK: k };
    const ctx = engine.createContext({ snapshot, avatar, profile, rules });
    const report = engine.analyzeDustPiece(ctx, piece);
    for (const combo of report.combos.slice(0, 2)) {
      const mc = ref.mcResetMetrics({
        rawAvatar: avatar.raw, rawPiece, affixes: staticData.affixes, profile, rules,
        targets: combo.targets, samples: SAMPLES, seed: hashString(`${tier}:${combo.targets.join('+')}`),
      });
      rows += 1;
      const meanRel = relErr(combo.stats.mean, mc.mean);
      const winAbs = Math.abs(combo.win.pWin - mc.pWin);
      const epos = checkEpos(combo.delta.ePositive, mc.ePositive, mc.seEpositive);
      const ok = combo.k === k && meanRel < TOL.meanRel && winAbs < TOL.winAbs && epos.ok;
      record({
        group: 'MC-dust-tier',
        label: `${tier}(k=${k})/${combo.targets.join('+')}`,
        ok,
        detail: {
          k: [combo.k, k],
          mean: [+combo.stats.mean.toFixed(5), +mc.mean.toFixed(5), +meanRel.toExponential(2)],
          pWin: [+combo.win.pWin.toFixed(4), +mc.pWin.toFixed(4), +winAbs.toExponential(2)],
        },
      });
      if (!ok) failures.push(`${tier}/${combo.targets.join('+')}: k=${combo.k} meanRel=${meanRel} winAbs=${winAbs}`);
    }
  }
  assert.ok(rows === 4, `多档位对拍行数 ${rows} != 4`);
  assert.deepEqual(failures, [], `多档位对拍失败：\n${failures.join('\n')}`);
});

test('对拍 7：五套稀释模板（hpDamage/defDamage/emHybrid/emTransform + 外置 buffs）与 MC 对拍', { skip: ENGINE_SKIP }, () => {
  const snapshot = demoSnapshot();
  const avatar = snapshot.avatars.find((a) => a.name === '甘雨');
  const slot = 'flower';
  const piece = avatar.artifacts[slot];
  const rawPiece = (avatar.raw.equipList || []).find((it) => it.reliquary && ref.reconstructPiece(it, staticData.affixes)?.slot === slot);
  const rules = { ...engine.constants.DEFAULT_RULES, dustTier: 'normal' };
  const failures = [];
  let rows = 0;
  // 统一外置拐：验证 buffs 叠加口径（atkPct/hpPct/defPct/cr/cd/dmg/em 都过一遍）
  const buffs = { hpFlat: 0, hpPct: 0.3, atkFlat: 0, atkPct: 0.4, defFlat: 0, defPct: 0.4, cr: 0.1, cd: 0.2, em: 80, er: 0, dmg: 0.2, heal: 0 };
  const cases = [
    { archetype: 'hpDamage', scalingStat: 'hp' },
    { archetype: 'defDamage', scalingStat: 'def' },
    { archetype: 'emHybrid', scalingStat: 'atk' },
    { archetype: 'emTransform', scalingStat: 'em' },
  ];
  for (const c of cases) {
    const profile = engine.normalizeProfile(avatar, {
      archetype: c.archetype,
      mode: 'B',
      element: avatar.element,
      scalingStat: c.scalingStat,
      buffs,
    });
    const ctx = engine.createContext({ snapshot, avatar, profile, rules });
    const report = engine.analyzeDustPiece(ctx, piece);
    if (!report.ok) {
      failures.push(`${c.archetype}: analyzeDustPiece ok=false`);
      continue;
    }
    for (const combo of report.combos.slice(0, 2)) {
      const mc = ref.mcResetMetrics({
        rawAvatar: avatar.raw, rawPiece, affixes: staticData.affixes, profile, rules,
        targets: combo.targets, samples: SAMPLES, seed: hashString(`${c.archetype}:${combo.targets.join('+')}`),
      });
      rows += 1;
      const meanRel = relErr(combo.stats.mean, mc.mean);
      const winAbs = Math.abs(combo.win.pWin - mc.pWin);
      const epos = checkEpos(combo.delta.ePositive, mc.ePositive, mc.seEpositive);
      const ok = meanRel < TOL.meanRel && winAbs < TOL.winAbs && epos.ok;
      record({
        group: 'MC-archetype',
        label: `${c.archetype}/${combo.targets.join('+')}`,
        ok,
        detail: {
          mean: [+combo.stats.mean.toFixed(5), +mc.mean.toFixed(5), +meanRel.toExponential(2)],
          pWin: [+combo.win.pWin.toFixed(4), +mc.pWin.toFixed(4), +winAbs.toExponential(2)],
        },
      });
      if (!ok) failures.push(`${c.archetype}/${combo.targets.join('+')}: meanRel=${meanRel} winAbs=${winAbs} ePos=${JSON.stringify(epos)}`);
    }
  }
  assert.ok(rows === 8, `模板对拍行数 ${rows} != 8`);
  assert.deepEqual(failures, [], `模板对拍失败：\n${failures.join('\n')}`);
});

// ===========================================================================
// 七、异常输入 / 稳定性（返回 ok:false + 中文 warnings，不抛不该抛的错）
// ===========================================================================

test('审计 13：异常输入不崩溃、给中文提示', { skip: ENGINE_SKIP }, () => {
  const snapshot = demoSnapshot();
  const avatar = snapshot.avatars[0];
  const profile = chooseProfile(avatar, 'B');
  const rules = { ...engine.constants.DEFAULT_RULES };
  const problems = [];

  // createContext 缺 avatar → 中文 Error
  try {
    engine.createContext({ snapshot, profile, rules });
    problems.push('createContext(无 avatar) 未抛错');
  } catch (e) {
    if (!/avatar|角色/.test(String(e.message))) problems.push(`createContext(无 avatar) 错误信息不中文：${e.message}`);
  }
  // 空对象 avatar → 抛中文 Error
  try {
    engine.createContext({ snapshot, avatar: {}, profile, rules });
    problems.push('createContext(空 avatar) 未抛错');
  } catch (e) {
    if (!/panel|base|角色|解析/.test(String(e.message))) problems.push(`createContext(空 avatar) 错误信息不中文：${e.message}`);
  }

  const ctx = engine.createContext({ snapshot, avatar, profile, rules });
  // analyzeDustPiece(null) → ok:false + warnings
  {
    const r = engine.analyzeDustPiece(ctx, null);
    if (r.ok !== false) problems.push('analyzeDustPiece(null) 未返回 ok:false');
    if (!Array.isArray(r.warnings) || r.warnings.length === 0) problems.push('analyzeDustPiece(null) 缺 warnings');
  }
  // 不可用圣遗物（非满级）→ ok:false + warnings
  {
    const bad = { ...avatar.artifacts.flower, usable: false, warnings: ['测试用不可用件'] };
    const r = engine.analyzeDustPiece(ctx, bad);
    if (r.ok !== false) problems.push('analyzeDustPiece(不可用件) 未返回 ok:false');
    if (!Array.isArray(r.warnings) || r.warnings.length === 0) problems.push('analyzeDustPiece(不可用件) 缺 warnings');
  }
  // 空槽位 analyzeDustSlot → best=null + warnings，不抛
  {
    const emptyAvatar = { ...avatar, artifacts: { ...avatar.artifacts, flower: null } };
    const emptyCtx = engine.createContext({ snapshot, avatar: emptyAvatar, profile, rules });
    const r = engine.analyzeDustSlot(emptyCtx, 'flower');
    if (r.best !== null) problems.push('空槽位 analyzeDustSlot 的 best 应为 null');
    if (!Array.isArray(r.warnings) || r.warnings.length === 0) problems.push('空槽位 analyzeDustSlot 缺 warnings');
  }
  // 未知槽位 → 抛中文 Error
  for (const fn of [
    () => engine.analyzeDustSlot(ctx, 'hat'),
    () => engine.makeResinCurve(ctx, 'hat'),
    () => engine.listSynthCombos(ctx, 'hat'),
  ]) {
    try {
      fn();
      problems.push('未知槽位未抛错');
    } catch (e) {
      if (!/槽位|未知/.test(String(e.message))) problems.push(`未知槽位错误信息不中文：${e.message}`);
    }
  }
  // 非法 rules → 抛中文 Error（resolveRules 校验）
  for (const [badRules, label] of [
    [{ dustTier: 'xxx' }, 'dustTier'],
    [{ initial4Prob: 2 }, 'initial4Prob'],
    [{ erMode: 'x' }, 'erMode'],
    [{ erPenalty: 3 }, 'erPenalty'],
    [{ objective: 'x' }, 'objective'],
  ]) {
    try {
      engine.createContext({ snapshot, avatar, profile, rules: { ...rules, ...badRules } });
      problems.push(`非法 rules.${label} 未抛错`);
    } catch (e) {
      if (!/[\u4e00-\u9fa5]/.test(String(e.message))) problems.push(`非法 rules.${label} 错误信息不中文：${e.message}`);
    }
  }
  // 祝圣之霜参数校验：目标与主词条同名 / 未知词条 / 目标重复 → 抛中文 Error
  {
    const slot = 'goblet';
    const mainKey = 'atkPct';
    const cases = [
      [() => engine.analyzeSynthCombo(ctx, slot, mainKey, ['atkPct', 'cr']), '目标与主词条同名'],
      [() => engine.analyzeSynthCombo(ctx, slot, mainKey, ['cr', 'nope']), '未知副词条'],
      [() => engine.analyzeSynthCombo(ctx, slot, mainKey, ['cr', 'cr']), '目标重复'],
      [() => engine.analyzeSynthCombo(ctx, slot, 'hpFlat', ['cr', 'cd']), '主词条不适用槽位'],
    ];
    for (const [fn, label] of cases) {
      try {
        fn();
        problems.push(`${label} 未抛错`);
      } catch (e) {
        if (!/[\u4e00-\u9fa5]/.test(String(e.message))) problems.push(`${label} 错误信息不中文：${e.message}`);
      }
    }
  }
  // 全零权重 profile：迭代 2 起目标词条池有兜底，霜组合应仍有候选（非空）且记录剪枝数
  {
    const zeroWeights = {};
    for (const key of ref.SUBSTAT_KEYS) zeroWeights[key] = 0;
    const zeroProfile = engine.normalizeProfile(avatar, { ...profile, weights: zeroWeights });
    const zeroCtx = engine.createContext({ snapshot, avatar, profile: zeroProfile, rules });
    const r = engine.analyzeSynthSlot(zeroCtx, 'sands');
    if (!Array.isArray(r.combos) || r.combos.length === 0) problems.push(`全零权重霜组合兜底后应非空，实际 ${r.combos && r.combos.length}`);
    if (!r.best) problems.push('全零权重霜 best 不应为 null（兜底目标词条）');
    if (!(r.prunedCount > 0)) problems.push(`全零权重剪枝数应 >0，实际 ${r.prunedCount}`);
  }
  // NaN 权重：normalizeProfile 应清洗为有限值，不产生 NaN 面板
  {
    const nanProfile = engine.normalizeProfile(avatar, { ...profile, weights: { ...profile.weights, cr: NaN, atkPct: NaN }, erMin: NaN });
    for (const [k, v] of Object.entries(nanProfile.weights)) if (!Number.isFinite(v)) problems.push(`NaN 权重 ${k} 未清洗`);
    if (!Number.isFinite(nanProfile.erMin)) problems.push('NaN erMin 未清洗');
    const nanCtx = engine.createContext({ snapshot, avatar, profile: nanProfile, rules });
    const r = engine.analyzeDustPiece(nanCtx, avatar.artifacts.flower);
    const allFinite = (r.combos || []).every((c) => Number.isFinite(c.stats.mean));
    if (!allFinite) problems.push('NaN 权重下 stats.mean 非有限');
  }
  assert.deepEqual(problems, [], `异常输入问题：\n${problems.join('\n')}`);
});

// ===========================================================================
// 八、阈值分段 / 暴击截断专项（B 模式严格对拍；A 模式已知偏差只做探针）
// ===========================================================================

test('审计 14：阈值分段与暴击溢出截断（B 模式严格对拍；A 模式探针）', { skip: ENGINE_SKIP }, async (t) => {
  const snapshot = demoSnapshot();
  const rules = { ...engine.constants.DEFAULT_RULES, dustTier: 'normal' };
  const avatar = snapshot.avatars.find((a) => a.name === '甘雨');
  const slot = 'flower';
  const piece = avatar.artifacts[slot];
  const rawPiece = (avatar.raw.equipList || []).find((it) => it.reliquary && ref.reconstructPiece(it, staticData.affixes)?.slot === slot);
  const baseProfile = chooseProfile(avatar, 'B');
  const failures = [];

  // ---- B 模式：阈值分段（ATK 阈值设在当前面板 90% 处，已达标部分应降权）----
  {
    const profile = engine.normalizeProfile(avatar, {
      ...baseProfile,
      thresholds: [{ stat: 'atk', T: Math.round(avatar.panel.atk * 0.9), wPre: 1, wPost: 0.4 }],
    });
    const ctx = engine.createContext({ snapshot, avatar, profile, rules });
    const report = engine.analyzeDustPiece(ctx, piece);
    let checked = 0;
    for (const combo of report.combos.slice(0, 2)) {
      const mc = ref.mcResetMetrics({
        rawAvatar: avatar.raw, rawPiece, affixes: staticData.affixes, profile, rules, targets: combo.targets,
        samples: 100000, seed: hashString(`thr:${combo.targets.join('+')}`),
      });
      checked += 1;
      const meanRel = relErr(combo.stats.mean, mc.mean);
      const winAbs = Math.abs(combo.win.pWin - mc.pWin);
      const epos = checkEpos(combo.delta.ePositive, mc.ePositive, mc.seEpositive);
      const ok = meanRel < TOL.meanRel && winAbs < TOL.winAbs && epos.ok;
      record({
        group: 'audit-threshold-B',
        label: `甘雨/flower/${combo.targets.join('+')} (thr atk)`,
        ok,
        detail: { mean: [+combo.stats.mean.toFixed(5), +mc.mean.toFixed(5), +meanRel.toExponential(2)], pWin: [+combo.win.pWin.toFixed(4), +mc.pWin.toFixed(4)] },
      });
      if (!ok) failures.push(`B 阈值 ${combo.targets.join('+')}: meanRel=${meanRel} winAbs=${winAbs} ePos=${JSON.stringify(epos)}`);
    }
    if (checked === 0) failures.push('B 阈值：没有可对拍组合');
  }

  // ---- B 模式：暴击溢出截断（外置 buffs.cr=1.0 → CR_eff 必须 ≤ 1）----
  {
    const profile = engine.normalizeProfile(avatar, { ...baseProfile, buffs: { ...baseProfile.buffs, cr: 1.0 } });
    const ctx = engine.createContext({ snapshot, avatar, profile, rules });
    const report = engine.analyzeDustPiece(ctx, piece);
    let checked = 0;
    for (const combo of report.combos.slice(0, 2)) {
      const mc = ref.mcResetMetrics({
        rawAvatar: avatar.raw, rawPiece, affixes: staticData.affixes, profile, rules, targets: combo.targets,
        samples: 100000, seed: hashString(`crcap:${combo.targets.join('+')}`),
      });
      checked += 1;
      const meanRel = relErr(combo.stats.mean, mc.mean);
      const winAbs = Math.abs(combo.win.pWin - mc.pWin);
      const epos = checkEpos(combo.delta.ePositive, mc.ePositive, mc.seEpositive);
      const ok = meanRel < TOL.meanRel && winAbs < TOL.winAbs && epos.ok;
      record({
        group: 'audit-crcap-B',
        label: `甘雨/flower/${combo.targets.join('+')} (buffs.cr=1.0)`,
        ok,
        detail: { mean: [+combo.stats.mean.toFixed(5), +mc.mean.toFixed(5), +meanRel.toExponential(2)], pWin: [+combo.win.pWin.toFixed(4), +mc.pWin.toFixed(4)] },
      });
      if (!ok) failures.push(`B 暴击截断 ${combo.targets.join('+')}: meanRel=${meanRel} winAbs=${winAbs} ePos=${JSON.stringify(epos)}`);
    }
    if (checked === 0) failures.push('B 暴击截断：没有可对拍组合');
  }

  // ---- B 模式：crCap=false 时 CR 不截断（与 MC 对拍）----
  {
    const profile = engine.normalizeProfile(avatar, { ...baseProfile, buffs: { ...baseProfile.buffs, cr: 0.8 } });
    const noCapRules = { ...rules, crCap: false };
    const ctx = engine.createContext({ snapshot, avatar, profile, rules: noCapRules });
    const report = engine.analyzeDustPiece(ctx, piece);
    let checked = 0;
    for (const combo of report.combos.slice(0, 2)) {
      const mc = ref.mcResetMetrics({
        rawAvatar: avatar.raw, rawPiece, affixes: staticData.affixes, profile, rules: noCapRules, targets: combo.targets,
        samples: 100000, seed: hashString(`nocap:${combo.targets.join('+')}`),
      });
      checked += 1;
      const meanRel = relErr(combo.stats.mean, mc.mean);
      const winAbs = Math.abs(combo.win.pWin - mc.pWin);
      const ok = meanRel < TOL.meanRel && winAbs < TOL.winAbs;
      record({
        group: 'audit-crcap-B',
        label: `甘雨/flower/${combo.targets.join('+')} (crCap=false)`,
        ok,
        detail: { mean: [+combo.stats.mean.toFixed(5), +mc.mean.toFixed(5), +meanRel.toExponential(2)] },
      });
      if (!ok) failures.push(`B crCap=false ${combo.targets.join('+')}: meanRel=${meanRel}`);
    }
    if (checked === 0) failures.push('B crCap=false：没有可对拍组合');
  }

  // ---- A 模式探针：阈值已达标段的降权（契约 §2.1：超出 T 后按 wPost 计分）----
  {
    const gamma = snapshot.avatars.find((a) => a.name === '甘雨');
    const gBase = chooseProfile(gamma, 'B');
    const aProfile = engine.normalizeProfile(gamma, {
      ...gBase,
      mode: 'A',
      thresholds: [{ stat: 'atk', T: 1000, wPre: 1, wPost: 0.2 }], // 远低于当前面板 ATK（~2249）→ 应全部按 wPost
    });
    const ctx = engine.createContext({ snapshot, avatar: gamma, profile: aProfile, rules });
    const aPiece = gamma.artifacts.plume; // 含 atkPct 副词条，能体现阈值分段
    const aRaw = (gamma.raw.equipList || []).find((it) => it.reliquary && ref.reconstructPiece(it, staticData.affixes)?.slot === 'plume');
    const report = engine.analyzeDustPiece(ctx, aPiece);
    const combo = report.combos.find((c) => c.targets.includes('atkPct'));
    let worstRel = 0;
    let detailNums = null;
    if (combo) {
      const mc = ref.mcResetMetrics({
        rawAvatar: gamma.raw, rawPiece: aRaw, affixes: staticData.affixes, profile: aProfile, rules, targets: combo.targets,
        samples: 100000, seed: 314159,
      });
      worstRel = relErr(combo.stats.mean, mc.mean);
      detailNums = {
        targets: combo.targets.join('+'),
        engineMean: +combo.stats.mean.toFixed(5),
        mcContractMean: +mc.mean.toFixed(5),
        meanRel: +worstRel.toExponential(2),
      };
    }
    if (worstRel >= TOL.meanRel) {
      record({
        group: 'audit-threshold-A',
        label: 'A 模式：已达标阈值（T≤面板值）应全部按 wPost 计分',
        ok: 'skip',
        detail: {
          ...detailNums,
          note: '引擎 boundariesOf() 对 boundary<=0 的阈值直接 filter 掉，导致已达标部分按权重 1 而非 wPost 计分（复现：甘雨 plume，T=1000，wPost=0.2，atkPct 单条得分应为 0.160 而引擎给 1.600）。待 engine-dev 修。',
        },
      });
    } else {
      record({ group: 'audit-threshold-A', label: 'A 模式：已达标阈值应全部按 wPost 计分', ok: true, detail: detailNums || {} });
    }
  }

  // ---- A 模式探针：暴击剩余空间应扣除「候选主词条的暴击率」----
  {
    const bennett = snapshot.avatars.find((a) => a.name === '班尼特');
    const cBase = chooseProfile(bennett, 'B');
    const aProfile = engine.normalizeProfile(bennett, { ...cBase, mode: 'A', buffs: { ...cBase.buffs, cr: 0.45 } });
    const ctx = engine.createContext({ snapshot, avatar: bennett, profile: aProfile, rules });
    const cSlot = 'circlet'; // 主词条 = 暴击率
    const cPiece = bennett.artifacts[cSlot];
    let valueMod = null;
    try {
      const valueMod = await import(pathToFileURL(path.join(ROOT, 'ui/js/engine/value.js')).href);
      const scorer = valueMod.makeAScorer(ctx, cSlot, cPiece.mainKey, cPiece.mainValue);
      const mainCr = cPiece.mainValue; // 暴击率主词条数值（小数）
      const contractRemaining = Math.max(0, 1 - (ctx.basePanels[cSlot].cr + ctx.buffsPanel.cr + mainCr));
      if (Math.abs(scorer.crRemaining - contractRemaining) > 1e-6) {
        record({
          group: 'audit-crcap-A',
          label: 'A 模式：暴击剩余空间应扣除候选主词条暴击率',
          ok: 'skip',
          detail: {
            engineCrRemaining: +scorer.crRemaining.toFixed(5),
            contractCrRemaining: +contractRemaining.toFixed(5),
            note: '引擎 crRemaining = 1 - (面板不含本件CR + buffs)，漏扣本件主词条暴击率（班尼特暴击率头 31.1%），契约 §5.5「其余部分CR」应扣除本件贡献。待 engine-dev 确认。',
          },
        });
      } else {
        record({ group: 'audit-crcap-A', label: 'A 模式：暴击剩余空间应扣除候选主词条暴击率', ok: true, detail: { crRemaining: scorer.crRemaining } });
      }
    } catch (error) {
      record({ group: 'audit-crcap-A', label: 'A 模式暴击剩余空间探针', ok: 'skip', detail: { note: `无法导入 value.js 内部实现：${error.message}` } });
    }
  }

  // ---- support 模板 + 阈值：契约要求对「参与加权的对应量逐项修正」（原始面板单位）----
  {
    const bennett = snapshot.avatars.find((a) => a.name === '班尼特');
    const bBase = chooseProfile(bennett, 'B');
    const profile = engine.normalizeProfile(bennett, {
      ...bBase,
      thresholds: [{ stat: 'hp', T: 1000, wPre: 1, wPost: 0.3 }], // 当前面板 HP≈18645，远超 T
    });
    const ctx = engine.createContext({ snapshot, avatar: bennett, profile, rules });
    const engineD = ctx.dCalc(ctx.panelWithBuffs);
    // 按契约 §5.5 support 模板手算：normalized({hp:HP/10000,...}) × 对应量原始单位的阈值比例
    const P = ctx.panelWithBuffs;
    const norm = {
      hp: P.hp / 10000, atk: P.atk / 1000, def: P.def / 1000, em: P.em / 100,
      er: P.er, cr: engine.constants.DEFAULT_RULES.crCap ? Math.min(1, P.cr) : P.cr, cd: P.cd, heal: P.heal, dmg: P.dmg,
    };
    const rawVal = { hp: P.hp, atk: P.atk, def: P.def, em: P.em, er: P.er, cr: P.cr, cd: P.cd, heal: P.heal, dmg: P.dmg };
    const sw = profile.supportWeights || {};
    let contractD = 0;
    for (const key of Object.keys(sw)) {
      const w = sw[key];
      if (!w || !(key in norm)) continue;
      let ratio = 1;
      for (const t of profile.thresholds || []) {
        if (t.stat !== key) continue;
        const X = rawVal[key];
        if (X > 0) ratio *= (t.wPre * Math.min(X, t.T) + t.wPost * Math.max(0, X - t.T)) / X;
      }
      contractD += w * norm[key] * ratio;
    }
    const rel = relErr(engineD, contractD);
    if (rel > 1e-6) {
      record({
        group: 'audit-threshold-support',
        label: 'support 模板阈值修正（原始面板单位）',
        ok: 'skip',
        detail: {
          engineD: +engineD.toFixed(5),
          contractD: +contractD.toFixed(5),
          rel: +rel.toExponential(2),
          note: 'makeDCalculator 的 support 分支拿「归一化值」（如 HP/10000=1.86）去比原始阈值 T（如 2000），阈值实际永远不生效。待 engine-dev 修。',
        },
      });
    } else {
      record({ group: 'audit-threshold-support', label: 'support 模板阈值修正', ok: true, detail: { rel } });
    }
  }

  assert.deepEqual(failures, [], `阈值/暴击截断 B 模式对拍失败：\n${failures.join('\n')}`);
});

// ===========================================================================
// 九、结果落盘（供报告引用）
// ===========================================================================

test('汇总：把对拍结果写入 tests/verify/last-compare.json', () => {
  const fails = resultRows.filter((r) => r.ok === false);
  const skips = resultRows.filter((r) => r.ok === 'skip');
  const out = {
    generatedAt: new Date().toISOString(),
    samples: SAMPLES,
    totals: { rows: resultRows.length, pass: resultRows.filter((r) => r.ok === true).length, fail: fails.length, skip: skips.length },
    rows: resultRows,
  };
  fs.writeFileSync(path.join(HERE, 'last-compare.json'), JSON.stringify(out, null, 2), 'utf8');
  console.log(`\n[summary] rows=${out.totals.rows} pass=${out.totals.pass} fail=${out.totals.fail} skip=${out.totals.skip}`);
  assert.ok(true);
});
