import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWeeklyBrief, renderWeeklyMarkdown } from '../scripts/weekly-brief.mjs';

function snap(asOf, overrides = {}) {
  return {
    asOf: asOf + 'T18:00:00+08:00',
    macroPulse: [{ id: 'growth', metrics: [
      { id: 'gdpnow', displayValue: '3.4%', period: '2026Q4', value: 3.4 },
      { id: 'nfp', displayValue: '165K', period: '2026-10', value: 165 },
    ] }],
    indicators: [
      { id: 'ust2', displayValue: '4.88%', period: '2026-11-13', value: 4.88 },
      { id: 'ust10', displayValue: '5.15%', period: '2026-11-13', value: 5.15 },
      { id: 'gold', displayValue: '$3,886.30', period: '2026-11-13', value: 3886.3 },
      { id: 'dxy', displayValue: '103.41', period: '2026-11-13', value: 103.41 },
    ],
    chinaMacro: { metrics: [
      { id: 'cnPmiMfg', displayValue: '49.3 / 49.7', period: '2026年10月份', value: 49.3 },
      { id: 'cnIndustry', displayValue: '5.5%', period: '2026年09月份', value: 5.5 },
      { id: 'cnFai', displayValue: '-9.7%', period: '2026年09月份', value: -9.7 },
    ], failures: [] },
    events: [{ name: '中国 10 月经济活动数据', time: '2026-11-16T10:00:00+08:00', basis: 'official' }],
    validationRules: [{ name: '黄金 vs 实际利率', operator: 'gt', threshold: 2.4, unit: '%' }],
    ...overrides,
  };
}

test('compares against the previous snapshot and marks missing prior values', () => {
  const b = buildWeeklyBrief({ current: snap('2026-11-15'), previous: snap('2026-11-08') });
  const ust2 = b.marketRows.find((r) => r.label === '美国 2Y');
  assert.equal(ust2.current, '4.88%');
  assert.equal(ust2.previous, '4.88%');
  const noPrev = buildWeeklyBrief({ current: snap('2026-11-15'), previous: null });
  assert.equal(noPrev.marketRows.find((r) => r.label === '美国 2Y').previous, '—');
});

test('core judgements read rates, dollar, inflation, china and central banks', () => {
  const b = buildWeeklyBrief({ current: snap('2026-11-15'), previous: snap('2026-11-08') });
  const joined = b.core.join(' ');
  assert.match(joined, /2Y|10Y/);
  assert.match(joined, /PMI/);
  assert.ok(b.core.length >= 2 && b.core.length <= 4);
});

test('external section is injected when the period is in the same weekly cycle', () => {
  const ext = { period: '2026-11-15', items: [{ topic: '霍尔木兹', stance: '偏紧', confidence: '中等', evidence: 'e', counter: 'c' }], transmission: 't', gaps: ['g'] };
  const b = buildWeeklyBrief({ current: snap('2026-11-16'), previous: null, external: ext });
  assert.ok(b.external, 'external should be injected within ±3 days');
  assert.equal(b.external.items.length, 1);
  const md = renderWeeklyMarkdown(b);
  assert.match(md, /站外补充/);
  assert.match(md, /霍尔木兹/);
});

test('external is skipped with an explicit note when the period is stale', () => {
  const ext = { period: '2026-11-01', items: [{ topic: '旧事件', stance: 's', confidence: 'c', evidence: 'e' }] };
  const b = buildWeeklyBrief({ current: snap('2026-11-15'), previous: null, external: ext });
  assert.equal(b.external, null);
  assert.equal(b.externalSkipped.recordedPeriod, '2026-11-01');
  const md = renderWeeklyMarkdown(b);
  assert.match(md, /本期未补充/);
  assert.doesNotMatch(md, /旧事件/);
});

test('markdown keeps the seven sections and never predicts', () => {
  const b = buildWeeklyBrief({ current: snap('2026-11-15'), previous: snap('2026-11-08') });
  const md = renderWeeklyMarkdown(b);
  for (const h of ['本周核心判断', '六变量与宏观数据变化', '中国宏观', '重点市场周度表现', '下周验证与失效条件', '数据健康与缺口']) {
    assert.ok(md.includes(h), `missing section: ${h}`);
  }
  assert.doesNotMatch(md, /预计|将会|有望/);
});

test('quarter tally only counts samples inside the current quarter', () => {
  const vr = {
    generatedAt: '2026-11-22T00:00:00Z',
    samples: [
      { date: '2026-09-20', rows: [{ hit: true, labHit: true }] },   // 上一季度，应排除
      { date: '2026-10-05', rows: [{ hit: true, labHit: null }, { hit: false, labHit: true }] },
      { date: '2026-11-10', rows: [{ hit: false, labHit: true }] },
    ],
  };
  const b = buildWeeklyBrief({ current: snap('2026-11-15'), previous: null, verdictReview: vr });
  assert.equal(b.quarterTally.quarter, '2026Q4');
  assert.equal(b.quarterTally.v1.total, 3); // 10-05 两条 + 11-10 一条
  assert.equal(b.quarterTally.v1.hits, 1);
  assert.equal(b.quarterTally.v2.total, 2); // labHit 非 null 的两条
  assert.equal(b.quarterTally.v2.hits, 2);
  const md = renderWeeklyMarkdown(b);
  assert.match(md, /本季度（2026Q4）/);
  assert.match(md, /滞后一期/);
});

test('missing verdict review yields null tally instead of zeros', () => {
  const b = buildWeeklyBrief({ current: snap('2026-11-15'), previous: null });
  assert.equal(b.quarterTally, null);
});

test('negated direction words are not treated as calls', async () => {
  const { recallPreviousJudgement } = await import('../scripts/weekly-brief.mjs');
  const prevBrief = { asOf: '2026-11-08', core: ['CPI 同比未发布，不能据此说同比回落'] };
  const cur = { indicators: [{ id: 'cpi', name: 'CPI', displayValue: '3.7%', change: '月环比 0.35%', pctChange: 0.35 }], marketGroups: [], chinaMacro: { metrics: [] }, macroPulse: [] };
  const r = recallPreviousJudgement({ prevBrief, current: cur });
  assert.equal(r.rows[0].verdict, '无法自动判定');
});

test('direction continuation and reversal are distinguished', async () => {
  const { recallPreviousJudgement } = await import('../scripts/weekly-brief.mjs');
  const mk = (pct) => ({ indicators: [{ id: 'gold', name: '黄金', displayValue: 'x', change: '+1', pctChange: pct }], marketGroups: [], chinaMacro: { metrics: [] }, macroPulse: [] });
  const prev = { asOf: '2026-11-08', core: ['黄金下跌 -26.00'] };
  const cont = recallPreviousJudgement({ prevBrief: prev, current: mk(-1.5) });
  const rev = recallPreviousJudgement({ prevBrief: prev, current: mk(1.5) });
  assert.equal(cont.rows[0].verdict, '延续');
  assert.equal(rev.rows[0].verdict, '反转');
});
