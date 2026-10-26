import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRealRateDecomp, attributeMove, ATTRIBUTION } from '../scripts/real-rate.mjs';

/* 构造日频序列：从 start 起，按工作周填充（跳过周末），线性走到 endValue。 */
function series(startIso, days, startValue, endValue) {
  const rows = [];
  const step = (endValue - startValue) / Math.max(1, days - 1);
  let t = Date.parse(startIso + 'T00:00:00Z');
  let i = 0;
  while (rows.length < days) {
    const d = new Date(t);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) {
      rows.push({ date: d.toISOString().slice(0, 10), value: Number((startValue + step * rows.length).toFixed(4)) });
    }
    t += 86400000;
    if (++i > days * 3) break;
  }
  return { rows, value: rows.at(-1).value, date: rows.at(-1).date };
}

test('fisher identity: nominal − real − BEI is exposed, not smoothed', () => {
  const nom = series('2026-09-01', 40, 4.80, 5.00);
  const real = series('2026-09-01', 40, 2.50, 2.66);
  const bei = series('2026-09-01', 40, 2.30, 2.34);
  const d = buildRealRateDecomp({ nominal: nom, real, bei });
  assert.ok(d, 'decomposition must build');
  assert.equal(d.identityOk, true);
  // 100bp − 82bp − 78bp ≈ 恒等误差 ±5bp 内
  assert.ok(Math.abs(d.identityGapBp) <= 5, `identity gap ${d.identityGapBp}bp`);
  assert.equal(d.rows.length, 3);
  for (const row of d.rows) {
    for (const w of d.windows) {
      assert.ok(row[w.id] !== undefined, `${row.id}.${w.id} must be present (null allowed, undefined is not)`);
    }
  }
});

test('attribution: actual-rate move dominates when it is 1.5x the BEI move', () => {
  const a = attributeMove({ realBp: 10, beiBp: 1 });
  assert.equal(a.driver, 'real');
  assert.equal(a.driverLabel, ATTRIBUTION.labels.real);
  assert.match(a.detail, /实际利率/);
});

test('attribution: inflation-expectation move dominates symmetrically', () => {
  const a = attributeMove({ realBp: 1, beiBp: 12 });
  assert.equal(a.driver, 'bei');
  assert.match(a.detail, /通胀预期/);
});

test('attribution: same-direction legs beyond noise are "both", opposite legs are "offset"', () => {
  assert.equal(attributeMove({ realBp: 8, beiBp: 6 }).driver, 'both');
  assert.equal(attributeMove({ realBp: 9, beiBp: -9 }).driver, 'offset');
  assert.equal(attributeMove({ realBp: 2, beiBp: -2 }).driver, 'noise');
});

test('attribution: missing legs never produce a verdict', () => {
  assert.equal(attributeMove({ realBp: null, beiBp: 12 }).driver, 'noise');
  assert.match(attributeMove({ realBp: null, beiBp: 12 }).detail, /缺失/);
});

test('decomposition refuses to build when a leg is missing', () => {
  const nom = series('2026-09-01', 30, 4.8, 5.0);
  const real = series('2026-09-01', 30, 2.5, 2.66);
  assert.equal(buildRealRateDecomp({ nominal: nom, real, bei: null }), null);
  assert.equal(buildRealRateDecomp({}), null);
});

test('term premium layer is modelled, labelled and never additive', () => {
  const nom = series('2026-09-01', 40, 4.80, 5.00);
  const real = series('2026-09-01', 40, 2.50, 2.66);
  const bei = series('2026-09-01', 40, 2.30, 2.34);
  const tp = series('2026-09-01', 40, 0.80, 1.00);
  const d = buildRealRateDecomp({ nominal: nom, real, bei, termPremium: tp });
  assert.ok(d.termPremium);
  assert.match(d.termPremium.model, /Kim-Wright/);
  assert.match(d.termPremium.note, /模型分解，不是恒等式/);
  // 隐含短率 = 名义 − 期限溢价
  assert.ok(Math.abs(d.termPremium.impliedExpectedShort - (d.level.nominal - d.termPremium.level)) < 1e-9);
});

test('three-factor proxies are labelled as proxies and stay null when missing', () => {
  const nom = series('2026-09-01', 40, 4.80, 5.00);
  const real = series('2026-09-01', 40, 2.50, 2.66);
  const bei = series('2026-09-01', 40, 2.30, 2.34);
  const d = buildRealRateDecomp({ nominal: nom, real, bei, move: { value: 103.3, date: '2026-10-23' } });
  assert.equal(d.proxies.length, 5);
  const factors = new Set(d.proxies.map((p) => p.factor));
  assert.deepEqual([...factors].sort(), ['债务供给', '政策不确定性', '机构行为'].sort());
  const tic = d.proxies.find((p) => p.proxy.includes('TIC'));
  assert.equal(tic.value, null, 'TIC must stay null when not wired, never 0');
  assert.ok(d.proxies.every((p) => p.note && p.note.length > 10), 'each proxy must explain itself');
});
