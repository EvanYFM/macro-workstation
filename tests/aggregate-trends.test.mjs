import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTrends, summariseTrends, normalizeDate } from '../scripts/aggregate-trends.mjs';

test('history rows are keyed by ISO date, using the snapshot year for MM-DD tokens', () => {
  assert.equal(normalizeDate('07-02', '2026-07-06T00:00:00+08:00'), '2026-07-02');
  assert.equal(normalizeDate('2026-07-02', '2026-07-06T00:00:00+08:00'), '2026-07-02');
  assert.equal(normalizeDate('', '2026-07-06T00:00:00+08:00'), null);
  assert.equal(normalizeDate(undefined, '2026-07-06T00:00:00+08:00'), null);
});

test('a later snapshot wins per field and a null never erases a real value', () => {
  const docs = [
    { date: '2026-10-01', snapshot: { asOf: '2026-10-01T00:00:00+08:00', rateTrend: [{ date: '10-01', ust2: 4.7, ust10: 5.1, sofr3m: 4.0 }] } },
    { date: '2026-10-02', snapshot: { asOf: '2026-10-02T00:00:00+08:00', rateTrend: [{ date: '10-01', ust2: 4.9, ust10: 5.1, sofr3m: null }] } },
  ];
  const out = buildTrends(docs);
  assert.equal(out.rateTrend.length, 1);
  assert.deepEqual(out.rateTrend[0], { date: '2026-10-01', ust2: 4.9, ust10: 5.1, sofr3m: 4.0 });
});

test('missing values are honest gaps, never a fabricated zero', () => {
  const docs = [
    { date: '2026-10-01', snapshot: { asOf: '2026-10-01', creditSpreadTrend: [{ date: '10-01', cccOas: 12.1, bbbOas: 1.0, cccBbbOas: 11.1 }] } },
    { date: '2026-10-02', snapshot: { asOf: '2026-10-02', creditSpreadTrend: [{ date: '10-02', cccOas: 12.2, bbbOas: null, cccBbbOas: 11.2 }] } },
  ];
  const out = buildTrends(docs);
  assert.equal(out.creditSpreadTrend.length, 2);
  assert.equal(out.creditSpreadTrend[1].bbbOas, undefined);
  assert.equal(out.creditSpreadTrend[1].cccOas, 12.2);
});

test('aggregation is idempotent and rows are sorted oldest first', () => {
  const docs = [
    { date: '2026-10-03', snapshot: { asOf: '2026-10-03', moveTrend: [{ date: '10-03', move: 101, vix: 16 }] } },
    { date: '2026-10-01', snapshot: { asOf: '2026-10-01', moveTrend: [{ date: '10-01', move: 99, vix: 15 }] } },
    { date: '2026-10-02', snapshot: { asOf: '2026-10-02', moveTrend: [{ date: '10-02', move: 100, vix: 15.5 }] } },
  ];
  const a = buildTrends(docs);
  const b = buildTrends(docs);
  assert.deepEqual(a, b);
  assert.deepEqual(a.moveTrend.map((r) => r.date), ['2026-10-01', '2026-10-02', '2026-10-03']);
});

test('summary reports the observation count and first/last date per series', () => {
  const docs = [
    { date: '2026-10-01', snapshot: { asOf: '2026-10-01', trend: [{ date: '10-01', tips10: 2.2, ust10: 4.4, vix: 16, brent: 70 }] } },
    { date: '2026-10-02', snapshot: { asOf: '2026-10-02', trend: [{ date: '10-02', tips10: 2.3, ust10: 4.5, vix: 16.2, brent: 71 }] } },
  ];
  const summary = summariseTrends(buildTrends(docs));
  assert.deepEqual(summary.trend, { points: 2, first: '2026-10-01', last: '2026-10-02' });
});

test('a trend with fewer observations than the target is still emitted, not padded', () => {
  const docs = [
    { date: '2026-10-01', snapshot: { asOf: '2026-10-01', trend: [{ date: '10-01', tips10: 2.2, ust10: 4.4, vix: 16, brent: 70 }] } },
  ];
  const out = buildTrends(docs);
  assert.equal(out.trend.length, 1);
  assert.equal(out.trend[0].date, '2026-10-01');
});
