import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEvents, projectMonthly, EVENT_PATTERNS } from '../scripts/event-calendar.mjs';

test('FOMC events are official and concluded meetings are dropped', () => {
  const snapshot = {
    fedMeetings: [
      { decisionDate: '2026-09-16', displayProbability: '46.9% 不变' },
      { decisionDate: '2026-10-28', displayProbability: '53.1% 加息至 4.00–4.25%' },
      { decisionDate: '2026-12-09', displayProbability: '10.8% 不变' },
    ],
  };
  const events = buildEvents({
    snapshot,
    asOf: '2026-10-19T17:15:41+08:00',
    now: Date.parse('2026-10-19T17:15:41+08:00'),
  });
  const fomc = events.filter((e) => e.name.startsWith('FOMC'));
  assert.equal(fomc.length, 2);
  // The concluded 09-16 meeting must not reappear as a "next" event.
  assert.ok(fomc.every((e) => !e.name.includes('2026-09-16')));
  assert.ok(fomc.every((e) => e.basis === 'official'));
  assert.equal(fomc[0].consensus, '53.1% 加息至 4.00–4.25%');
});

test('at least five verifiable events are produced and sorted by time', () => {
  const snapshot = { fedMeetings: [{ decisionDate: '2026-12-09' }] };
  const events = buildEvents({
    snapshot,
    asOf: '2026-10-19T17:15:41+08:00',
    now: Date.parse('2026-10-19T17:15:41+08:00'),
  });
  // 合并窗口后：PCE(10-31–11-05) + 非农(11-06) + CPI(11-13–11-15) + PCE(11-30–12-04) + FOMC(12-09) = 5。
  assert.ok(events.length >= 5, `expected >=5 events, got ${events.length}`);
  const times = events.map((e) => Date.parse(e.time));
  assert.deepEqual(times, [...times].sort((a, b) => a - b));
  // 同序列同观察月只出现一条：不确定窗口合并展示，不逐条陈列。
  const bySeriesMonth = {};
  for (const e of events) {
    if (e.basis !== 'projected') continue;
    const key = e.name + '|' + e.time.slice(0, 7);
    bySeriesMonth[key] = (bySeriesMonth[key] || 0) + 1;
  }
  for (const [key, n] of Object.entries(bySeriesMonth)) {
    assert.equal(n, 1, `${key} must collapse to one windowed event, got ${n}`);
  }
  // 多日窗口带 windowEnd；单日事件（非农）不带，避免误导成窗口。
  const pce = events.filter((e) => e.name.includes('PCE'));
  assert.ok(pce.every((e) => e.windowEnd && e.windowEnd > e.time.slice(0, 10)));
  const nfp = events.find((e) => e.name.includes('非农'));
  assert.equal(nfp.windowEnd, null);
  // Every event carries a source and an explicit schedule rule; consensus and
  // actual stay null because no same-basis expectation feed is wired.
  for (const e of events) {
    assert.ok(e.name && e.time && e.source && e.rule);
    assert.equal(e.consensus, null);
    assert.equal(e.actual, null);
    assert.ok(['official', 'projected'].includes(e.basis));
  }
});

test('projected monthly releases follow the publisher cadence', () => {
  const firstFriday = projectMonthly('employment', 2026, 9); // October 2026
  assert.deepEqual(firstFriday, ['2026-10-02']);
  const cpi = projectMonthly('cpi', 2026, 9);
  assert.deepEqual(cpi, ['2026-10-13', '2026-10-14', '2026-10-15']);
  const pce = projectMonthly('pce', 2026, 9);
  assert.ok(pce.includes('2026-10-31'));
  assert.ok(pce.some((d) => d.startsWith('2026-11-0')));
  // Every candidate is a weekday except the PCE month-end edge (BEA has
  // published on month-end regardless); CPI/employment are business days.
  assert.ok(cpi.every((d) => {
    const day = new Date(d + 'T12:00:00Z').getUTCDay();
    return day !== 0 && day !== 6;
  }));
});

test('a projected event expires instead of lingering after its date', () => {
  const snapshot = { fedMeetings: [] };
  // 2026-10-02 non-farm was projected; by 2026-10-10 it is more than 3 days
  // past and must not appear even though the projection itself was correct.
  const events = buildEvents({
    snapshot,
    asOf: '2026-10-10T09:00:00+08:00',
    now: Date.parse('2026-10-10T09:00:00+08:00'),
  });
  assert.ok(events.every((e) => e.time.slice(0, 10) >= '2026-10-10'));
  assert.ok(!events.some((e) => e.time.startsWith('2026-10-02')));
});

test('buildEvents is idempotent and never duplicates a name+date', () => {
  const snapshot = {
    fedMeetings: [{ decisionDate: '2026-12-09' }],
  };
  const once = buildEvents({ snapshot, asOf: '2026-10-19', now: Date.parse('2026-10-19T17:15:41+08:00') });
  const twice = buildEvents({ snapshot, asOf: '2026-10-19', now: Date.parse('2026-10-19T17:15:41+08:00') });
  assert.deepEqual(once, twice);
  const keys = once.map((e) => e.name + '|' + e.time.slice(0, 10));
  assert.equal(new Set(keys).size, keys.length);
});

test('pattern catalogue names the publisher behind each series', () => {
  assert.match(EVENT_PATTERNS.cpi.source, /bls\.gov/);
  assert.match(EVENT_PATTERNS.pce.source, /bea\.gov/);
  assert.match(EVENT_PATTERNS.employment.source, /bls\.gov/);
});
