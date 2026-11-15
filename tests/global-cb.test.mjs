import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeCbPolicy, pickFredRates, cbTiltLabel } from '../scripts/global-cb.mjs';

const NOW = Date.parse('2026-11-02T00:00:00Z');

const decisions = [
  { bank: '美联储', code: 'Fed', date: '2026-10-28', decision: '维持', rate: '3.75–4.00%', rateUpper: 4.0, vote: '10 比 2', reason: '通胀仍高' },
  { bank: '加拿大央行', code: 'BoC', date: '2026-10-28', decision: '加息 25bp', rate: '2.50%', rateUpper: 2.5 },
  { bank: '欧央行', code: 'ECB', date: '2026-10-29', decision: '维持', rate: '存款 2.50%', rateUpper: 2.5 },
  { bank: '日本银行', code: 'BoJ', date: '2026-10-30', decision: '维持', rate: '~1.25%', rateUpper: 1.25 },
];

test('picks the latest decision per bank and ignores stale duplicates', () => {
  const withDup = [
    ...decisions,
    { bank: '美联储', code: 'Fed', date: '2026-09-17', decision: '降息 25bp', rate: '3.75–4.00%', rateUpper: 4.0 },
  ];
  const r = mergeCbPolicy({ decisions: withDup, fredRates: {}, now: NOW });
  const fed = r.banks.find((b) => b.code === 'Fed');
  assert.equal(fed.lastDecision.date, '2026-10-28');
  assert.equal(fed.lastDecision.decision, '维持');
});

test('cross-checks manual rate against automatic rate and flags large gaps', () => {
  const fredRates = {
    Fed: { value: 4.0, date: '2026-11-01', cadence: 'daily' },
    BoC: { value: 2.238, date: '2026-09-01', cadence: 'monthly' },
  };
  const r = mergeCbPolicy({ decisions, fredRates, now: NOW });
  const fed = r.banks.find((b) => b.code === 'Fed');
  const boc = r.banks.find((b) => b.code === 'BoC');
  assert.equal(fed.gapBp, 0);
  assert.equal(fed.needsReview, false);
  // 2.50 vs 2.238 ≈ 26bp，但 FRED 观察期（2026-09）早于人工决议日（2026-10-28）：
  // 这是月频序列的周期错配，不是「已开新会」，不标 needsReview（2026-11-15 定）。
  assert.equal(boc.gapBp, 26);
  assert.equal(boc.periodMismatch, true);
  assert.equal(boc.needsReview, false);
  assert.equal(boc.status, 'ok');
  assert.equal(r.summary.needsReview, 0);
});

test('same-period gap still demands review (period mismatch must not mask a missed meeting)', () => {
  const r = mergeCbPolicy({
    decisions,
    fredRates: { BoC: { value: 2.20, date: '2026-11-12', cadence: 'daily' } },
    now: NOW,
  });
  const boc = r.banks.find((b) => b.code === 'BoC');
  assert.equal(boc.gapBp, 30);
  assert.equal(boc.periodMismatch, false);
  assert.equal(boc.needsReview, true);
  assert.equal(boc.status, 'review');
});

test('official daily rate takes precedence over the FRED monthly fallback', () => {
  const r = mergeCbPolicy({
    decisions,
    fredRates: { BoC: { value: 2.238, date: '2026-09-01', cadence: 'monthly' } },
    officialRates: { BoC: { value: 2.5, date: '2026-11-12', cadence: 'daily', provider: 'Bank of Canada Valet' } },
    now: NOW,
  });
  const boc = r.banks.find((b) => b.code === 'BoC');
  assert.equal(boc.fredRate.value, 2.5);
  assert.equal(boc.rateProvider, 'Bank of Canada Valet');
  assert.equal(boc.gapBp, 0);
  assert.equal(boc.needsReview, false);
  assert.equal(boc.status, 'ok');
});

test('banks without a manual decision are marked missing, not filled by FRED alone', () => {
  const r = mergeCbPolicy({ decisions, fredRates: { RBNZ: { value: 2.75, date: '2026-10-01', cadence: 'monthly' } }, now: NOW });
  const rbnz = r.banks.find((b) => b.code === 'RBNZ');
  assert.equal(rbnz.lastDecision, null);
  assert.equal(rbnz.status, 'missing');
  // 利率存在但没有决议文本：不能凭空生成「维持」
  assert.ok(rbnz.fredRate);
});

test('summary counts direction of the latest decisions only', () => {
  const r = mergeCbPolicy({ decisions, fredRates: {}, now: NOW });
  assert.equal(r.summary.withDecision, 4);
  assert.equal(r.summary.tightening, 1);
  assert.equal(r.summary.holding, 3);
  assert.equal(r.summary.easing, 0);
});

test('tilt label describes the current tilt without forecasting', () => {
  assert.match(cbTiltLabel({ withDecision: 5, tightening: 1, easing: 0, holding: 4 }), /偏紧/);
  assert.match(cbTiltLabel({ withDecision: 5, tightening: 0, easing: 3, holding: 2 }), /偏松/);
  assert.match(cbTiltLabel({ withDecision: 5, tightening: 1, easing: 1, holding: 3 }), /分化/);
  assert.match(cbTiltLabel({ withDecision: 5, tightening: 0, easing: 0, holding: 5 }), /暂停/);
  assert.match(cbTiltLabel(null), /尚无决议/);
});

test('pickFredRates accepts the pipeline Map and returns null for banks without series', () => {
  const map = new Map([
    ['DFEDTARU', { value: 4.0, date: '2026-11-01' }],
    ['IRSTCI01JPM156N', { value: 1.043, date: '2026-09-01' }],
  ]);
  const r = pickFredRates(map);
  assert.equal(r.Fed.value, 4.0);
  assert.equal(r.BoJ.cadence, 'monthly');
  assert.equal(r.RBNZ, null);
  assert.equal(r.BoC, null);
});

test('empty config yields missing status instead of invented decisions', () => {
  const r = mergeCbPolicy({ decisions: [], fredRates: {}, now: NOW });
  assert.equal(r.banks.every((b) => b.lastDecision === null), true);
  assert.equal(r.summary.withDecision, 0);
});
