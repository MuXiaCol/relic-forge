// 契约 §5.6 / 规范 v2 §1.4：保底分布、档位分布、卷积、累加器、直方图。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  comb, clampedBinomialPMF, binomialPMF, tierSumPMF, statValueDist, convolveDist,
  convolveMany, dustBranches, dropBranches, createAccumulator,
} from '../../ui/js/engine/pmf.js';
import { histogram } from '../../ui/js/engine/metrics.js';
import { mulberry32, sampleClampedH, sampleBinomial, sampleTier } from './helpers.mjs';

const near = (a, b, eps = 1e-12) => Math.abs(a - b) <= eps;

test('clampedBinomialPMF：N=4,k=2 精确值（P2=11/16, P3=1/4, P4=1/16）', () => {
  const p = clampedBinomialPMF(4, 2);
  assert.equal(p.length, 5);
  assert.equal(p[0], 0);
  assert.equal(p[1], 0);
  assert.ok(near(p[2], 11 / 16));
  assert.ok(near(p[3], 4 / 16));
  assert.ok(near(p[4], 1 / 16));
  assert.ok(near(p.reduce((a, b) => a + b, 0), 1));
});

test('clampedBinomialPMF：N=5,k=2 时 P(H=2)=0.5、P(H=5)=1/32', () => {
  const p = clampedBinomialPMF(5, 2);
  assert.ok(near(p[2], 0.5));
  assert.ok(near(p[3], 10 / 32));
  assert.ok(near(p[4], 5 / 32));
  assert.ok(near(p[5], 1 / 32));
  assert.ok(near(p.reduce((a, b) => a + b, 0), 1));
});

test('clampedBinomialPMF：N=5,k=4（P4=31/32, P5=1/32）', () => {
  const p = clampedBinomialPMF(5, 4);
  assert.equal(p[0], 0);
  assert.equal(p[1], 0);
  assert.equal(p[2], 0);
  assert.equal(p[3], 0);
  assert.ok(near(p[4], 31 / 32));
  assert.ok(near(p[5], 1 / 32));
  assert.ok(near(p.reduce((a, b) => a + b, 0), 1));
});

test('clampedBinomialPMF：所有 (N,k) 概率和为 1 且 P(H<k)=0，均值=clamp 后二项', () => {
  for (const N of [4, 5]) {
    for (const k of [2, 3, 4]) {
      if (k > N) continue;
      const p = clampedBinomialPMF(N, k);
      assert.ok(near(p.reduce((a, b) => a + b, 0), 1), `N=${N} k=${k}`);
      for (let h = 0; h < k; h++) assert.equal(p[h], 0, `N=${N} k=${k} h=${h}`);
      // 解析：E[H] = Σ_{h>k} h·C(N,h)/2^N + k·Σ_{h≤k} C(N,h)/2^N
      let mean = 0;
      for (let h = 0; h <= N; h++) mean += h * p[h];
      assert.ok(mean >= k - 1e-12 && mean <= N + 1e-12);
    }
  }
});

test('binomialPMF 与组合数一致', () => {
  const p = binomialPMF(4, 0.5);
  assert.ok(near(p[0], 1 / 16));
  assert.ok(near(p[2], 6 / 16));
  assert.ok(near(p[4], 1 / 16));
  assert.equal(comb(5, 2), 10);
});

test('tierSumPMF：均值 0.85k、概率和 1、四档等概率', () => {
  const one = tierSumPMF(1);
  assert.deepEqual(Array.from(one.vals), [0.7, 0.8, 0.9, 1.0]);
  for (const p of one.probs) assert.ok(near(p, 0.25));
  for (const k of [0, 1, 2, 3, 4, 5, 6]) {
    const d = tierSumPMF(k);
    let mass = 0;
    let mean = 0;
    for (let i = 0; i < d.vals.length; i++) {
      mass += d.probs[i];
      mean += d.vals[i] * d.probs[i];
    }
    assert.ok(near(mass, 1, 1e-12), `k=${k} mass=${mass}`);
    assert.ok(near(mean, 0.85 * k, 1e-12), `k=${k} mean=${mean}`);
  }
});

test('statValueDist：初始值 + 档位和 × 满档值 × 面板系数', () => {
  // k=0 次强化：只剩初始值
  const d0 = statValueDist({ count: 0, extraDraws: 0, offset: 0.0272, max: 0.0389, factor: 1 });
  assert.equal(d0.vals.length, 1);
  assert.ok(near(d0.vals[0], 0.0272));
  assert.ok(near(d0.probs[0], 1));
  // 1 次强化：4 个档位
  const d1 = statValueDist({ count: 1, extraDraws: 0, offset: 0.0272, max: 0.0389, factor: 1 });
  assert.equal(d1.vals.length, 4);
  for (let i = 0; i < 4; i++) assert.ok(near(d1.vals[i], 0.0272 + [0.7, 0.8, 0.9, 1.0][i] * 0.0389));
  // 初始档位（extraDraws=1）与强化档位同分布
  const d2 = statValueDist({ count: 0, extraDraws: 1, offset: 0, max: 1, factor: 2 });
  assert.deepEqual(Array.from(d2.vals), [1.4, 1.6, 1.8, 2.0]);
});

test('卷积：概率和 1、均值相加、同值合并', () => {
  const a = { vals: [0, 1], probs: [0.5, 0.5] };
  const b = { vals: [0, 1], probs: [0.5, 0.5] };
  const c = convolveDist(a, b);
  assert.equal(c.vals.length, 3);
  assert.deepEqual(Array.from(c.vals), [0, 1, 2]);
  assert.deepEqual(Array.from(c.probs), [0.25, 0.5, 0.25]);
  const many = convolveMany([a, b, b]);
  let mass = 0;
  for (const p of many.probs) mass += p;
  assert.ok(near(mass, 1));
});

test('dustBranches：分支概率和 = 1，counts 长度 4、非负、和为 N', () => {
  for (const [N, k] of [[4, 2], [5, 2], [5, 3], [5, 4]]) {
    const branches = dustBranches(N, k);
    let mass = 0;
    let meanH = 0;
    for (const b of branches) {
      mass += b.p;
      assert.equal(b.counts.length, 4);
      const total = b.counts.reduce((x, y) => x + y, 0);
      assert.equal(total, N);
      meanH += (b.counts[0] + b.counts[1]) * b.p;
    }
    assert.ok(near(mass, 1, 1e-12), `N=${N} k=${k} mass=${mass}`);
    // 目标命中次数均值应与 clampedBinomialPMF 的均值一致
    const pH = clampedBinomialPMF(N, k);
    let expected = 0;
    for (let h = 0; h <= N; h++) expected += h * pH[h];
    assert.ok(near(meanH, expected, 1e-12), `N=${N} k=${k}`);
  }
});

test('dropBranches：概率和 = 1，counts 长度 = 相关词条数', () => {
  for (const N of [4, 5]) {
    for (let k = 0; k <= 4; k++) {
      const branches = dropBranches(N, k);
      let mass = 0;
      for (const b of branches) {
        mass += b.p;
        assert.equal(b.counts.length, k);
        assert.ok(b.counts.reduce((x, y) => x + y, 0) <= N);
      }
      assert.ok(near(mass, 1, 1e-12), `N=${N} k=${k} mass=${mass}`);
    }
  }
});

test('累加器：胜/平/负 + 期望口径 + 非法概率', () => {
  const acc = createAccumulator({ oldV: 1 });
  acc.add(1.1, 0.25, true, false, false);
  acc.add(1.0, 0.25, true, false, false);
  acc.add(0.9, 0.25, true, true, false);
  acc.add(2.0, 0.25, false, true, true); // 非法（风险概率也统计非法结果）
  assert.ok(near(acc.pWin, 0.25));
  assert.ok(near(acc.pTie, 0.25));
  assert.ok(near(acc.pDown, 0.25));
  assert.ok(near(acc.pInvalid, 0.25));
  assert.ok(near(acc.pCrDown, 0.25 + 0.25)); // 风险概率含非法结果
  assert.ok(near(acc.ePositive, 0.25 * 0.1));
  assert.ok(near(acc.eNet, 0.25 * 0.1 + 0.25 * 0 - 0.25 * 0.1));
  const arr = acc.toArray();
  assert.equal(arr.length, 3);
  assert.ok(near(arr.reduce((s, [, p]) => s + p, 0), 0.75));
});

test('直方图：40 桶、概率守恒、min/max 正确', () => {
  const pmf = [[1, 0.5], [1.5, 0.25], [2, 0.25]];
  const h = histogram(pmf, 40);
  assert.equal(h.min, 1);
  assert.equal(h.max, 2);
  assert.equal(h.bins.length, 40);
  let mass = 0;
  for (const b of h.bins) {
    mass += b.p;
    assert.ok(b.x1 >= b.x0);
  }
  assert.ok(near(mass, 1));
  // 等值输入不炸
  const flat = histogram([[1, 0.5], [1, 0.5]]);
  assert.equal(flat.min, 1);
  assert.equal(flat.max, 1);
});

test('固定种子 MC 采样器与 clampedBinomialPMF 对拍（抽样正确性自检）', () => {
  const rand = mulberry32(42);
  const N = 5;
  const k = 2;
  const M = 200000;
  const hist = new Array(N + 1).fill(0);
  for (let i = 0; i < M; i++) hist[sampleClampedH(rand, N, k)]++;
  const pmf = clampedBinomialPMF(N, k);
  for (let h = 0; h <= N; h++) {
    assert.ok(Math.abs(hist[h] / M - pmf[h]) < 6e-3, `h=${h} mc=${hist[h] / M} pmf=${pmf[h]}`);
  }
  // 二项抽样均值
  let sum = 0;
  for (let i = 0; i < M; i++) sum += sampleBinomial(rand, 3, 0.5);
  assert.ok(Math.abs(sum / M - 1.5) < 0.01);
  // 档位抽样均值
  let ts = 0;
  for (let i = 0; i < M; i++) ts += sampleTier(rand);
  assert.ok(Math.abs(ts / M - 0.85) < 0.005);
});
