import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateHypotheses, hypothesesNarrative, lookupMetric } from '../scripts/hypotheses.mjs';

const snap = (ust2, hy) => ({
  asOf: '2026-12-15T18:00:00+08:00',
  indicators: [
    { id: 'ust2', value: ust2 },
    { id: 'hy', value: hy },
  ],
});

const cfg = (checks, extra = {}) => ({
  hypotheses: [{
    id: 'h-1', period: '2026-12-01', claim: '测试假设',
    checks,
    horizonDays: 28, status: 'open',
    createdAt: '2026-12-01T18:00:00+08:00',
    ...extra,
  }],
});

const base = snap(4.8, 3.2);

test('verified when all verify checks pass and no falsify triggers', () => {
  const c = cfg({
    verifyAll: [{ metric: 'ust2', op: 'delta<=', value: -0.10, note: '2Y 下行' }],
    falsifyAny: [{ metric: 'hy', op: 'delta>', value: 0.30, note: 'HY 大幅走阔' }],
  });
  const r = evaluateHypotheses({ config: c, current: snap(4.6, 3.2), baseline: base });
  assert.equal(r.items[0].status, 'verified');
  assert.equal(r.summary.verified, 1);
});

test('falsified takes precedence over verified', () => {
  const c = cfg({
    verifyAll: [{ metric: 'ust2', op: 'delta<=', value: -0.10 }],
    falsifyAny: [{ metric: 'hy', op: 'delta>', value: 0.30, note: 'HY 走阔' }],
  });
  // 2Y 下行满足验证，但 HY 从 3.2 走阔到 3.6（+0.4）触发证伪
  const r = evaluateHypotheses({ config: c, current: snap(4.6, 3.6), baseline: base });
  assert.equal(r.items[0].status, 'falsified', '证伪优先于验证');
});

test('pending when neither side is triggered', () => {
  const c = cfg({
    verifyAll: [{ metric: 'ust2', op: 'delta<=', value: -0.10 }],
    falsifyAny: [{ metric: 'hy', op: 'delta>', value: 0.30 }],
  });
  const r = evaluateHypotheses({ config: c, current: snap(4.8, 3.2), baseline: base });
  assert.equal(r.items[0].status, 'pending');
});

test('expired after the horizon passes', () => {
  const c = cfg({ verifyAll: [{ metric: 'ust2', op: 'delta<=', value: -0.1 }] }, { createdAt: '2026-10-01T00:00:00+08:00' });
  const r = evaluateHypotheses({ config: c, current: snap(4.8, 3.2), baseline: base });
  assert.equal(r.items[0].status, 'expired');
});

test('draft entries are skipped, not silently treated as pending', () => {
  const c = cfg({ verifyAll: [] }, { status: 'draft' });
  const r = evaluateHypotheses({ config: c, current: snap(4.8, 3.2), baseline: base });
  assert.equal(r.items[0].status, 'draft');
  assert.match(hypothesesNarrative(r), /草稿/);
});

test('unknown metric is reported as unevaluable, not guessed', () => {
  const c = cfg({
    verifyAll: [{ metric: 'not_a_metric', op: 'level>', value: 1 }],
    falsifyAny: [{ metric: 'not_a_metric', op: 'level<', value: 0 }],
  });
  const r = evaluateHypotheses({ config: c, current: snap(4.8, 3.2), baseline: base });
  assert.equal(r.items[0].status, 'unevaluable');
});

test('lookupMetric reads marketGroups and chinaMacro, not just indicators', () => {
  const s = {
    indicators: [],
    marketGroups: [{ instruments: [{ id: 'gold', value: 3500 }] }],
    chinaMacro: { metrics: [{ id: 'cnPmiMfg', value: 49.3 }] },
    macroPulse: [],
  };
  assert.equal(lookupMetric(s, 'gold'), 3500);
  assert.equal(lookupMetric(s, 'cnPmiMfg'), 49.3);
  assert.equal(lookupMetric(s, 'missing'), null);
});
