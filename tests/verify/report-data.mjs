// 从 last-compare.json 提取报告用的汇总数字与代表性表格
import fs from 'node:fs';

const j = JSON.parse(fs.readFileSync(new URL('./last-compare.json', import.meta.url), 'utf8'));
const rows = j.rows;
const byGroup = (name) => rows.filter((r) => r.group === name);

function maxBy(list, fn) {
  let best = null;
  let bestV = -Infinity;
  for (const r of list) {
    const v = fn(r);
    if (Number.isFinite(v) && v > bestV) { bestV = v; best = r; }
  }
  return { value: bestV, row: best };
}

const groups = {};
for (const r of rows) groups[r.group] = (groups[r.group] || 0) + 1;

const b = byGroup('MC-dust-B');
const a = byGroup('MC-dust-A');
const syn = byGroup('MC-synth');
const res = byGroup('MC-resin');
const tier = byGroup('MC-dust-tier');
const arch = byGroup('MC-archetype');

const out = {
  totals: j.totals,
  samples: j.samples,
  groups,
  dustB: {
    meanRel: maxBy(b, (r) => r.detail.mean[2]),
    winAbs: maxBy(b, (r) => r.detail.pWin[2]),
    ePosRel: maxBy(b, (r) => {
      const s = String(r.detail.ePos[2]);
      return s.startsWith('rel:') ? parseFloat(s.slice(4)) : 0;
    }),
    ePosAbsMax: maxBy(b, (r) => (String(r.detail.ePos[2]).startsWith('abs:') ? parseFloat(String(r.detail.ePos[2]).slice(4)) : 0)),
  },
  dustA: {
    oldRel: maxBy(a, (r) => r.detail.oldV[2]),
    meanRel: maxBy(a, (r) => r.detail.mean[2]),
    winAbs: maxBy(a, (r) => r.detail.pWin[2]),
  },
  synth: {
    meanRel: maxBy(syn, (r) => r.detail.mean[2]),
    winAbs: maxBy(syn, (r) => r.detail.pWin[2]),
  },
  resin: {
    rRelMax: maxBy(res, (r) => parseFloat(String(r.detail.R[2]))),
    sRelMax: maxBy(res, (r) => r.detail.S[2]),
  },
  tier: {
    meanRel: maxBy(tier, (r) => r.detail.mean[2]),
    winAbs: maxBy(tier, (r) => r.detail.pWin[2]),
  },
  arch: {
    meanRel: maxBy(arch, (r) => r.detail.mean[2]),
    winAbs: maxBy(arch, (r) => r.detail.pWin[2]),
  },
  skips: rows.filter((r) => r.ok === 'skip').map((r) => ({ group: r.group, label: r.label, detail: r.detail })),
};

// 代表性行（engine vs MC）
const pickB = [];
for (const av of ['安柏', '班尼特', '甘雨', '行秋']) {
  for (const slot of ['flower', 'plume', 'sands', 'goblet', 'circlet']) {
    const row = b.find((r) => r.label.startsWith(`${av}/${slot}/`));
    if (row && pickB.length < 8) pickB.push(row);
  }
}
out.pickB = pickB.map((r) => ({ label: r.label, detail: r.detail }));
out.pickA = a.slice(0, 4).map((r) => ({ label: r.label, detail: r.detail }));
out.pickSynth = syn.map((r) => ({ label: r.label, detail: r.detail }));
out.pickResin = res.map((r) => ({ label: r.label, detail: r.detail }));
out.pickTier = tier.map((r) => ({ label: r.label, detail: r.detail }));
out.pickArch = arch.map((r) => ({ label: r.label, detail: r.detail }));
out.thresholdB = byGroup('audit-threshold-B').map((r) => ({ label: r.label, detail: r.detail }));
out.crcapB = byGroup('audit-crcap-B').map((r) => ({ label: r.label, detail: r.detail }));
out.erMin = byGroup('MC-erMin').map((r) => ({ label: r.label, detail: r.detail }));

fs.writeFileSync(new URL('./report-data.json', import.meta.url), JSON.stringify(out, null, 2), 'utf8');
console.log(JSON.stringify(out, null, 1).slice(0, 6000));
