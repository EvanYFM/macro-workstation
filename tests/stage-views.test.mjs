import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStageViews } from '../scripts/stage-views.mjs';

const NOW = Date.parse('2026-11-02T00:00:00Z');

function snap(overrides = {}) {
  return {
    asOf: '2026-11-02T10:00:00+08:00',
    comparisonDate: '2026-10-27',
    mainConflict: '增长有韧性、就业偏弱、通胀限制转松',
    macroPulse: [
      { id: 'growth', metrics: [
        { id: 'gdpnow', displayValue: '3.5%', period: '2026Q3', dataDate: '2026-10-20' },
        { id: 'nfp', displayValue: '29K', period: '2026-09', dataDate: '2026-09-01' },
      ] },
      { id: 'inflation', metrics: [
        { id: 'cpi', displayValue: '3.7% / 2.6%', period: '2026-09', dataDate: '2026-09-01' },
        { id: 'pce', displayValue: '3.4% / 3.0%', period: '2026-09', dataDate: '2026-09-30' }, // 8 月 PCE 到 11 月初已 93 天，属真过期，fixture 用 9 月
      ] },
    ],
    indicators: [
      { id: 'tips10', displayValue: '2.66%', dataDate: '2026-10-31' },
      { id: 'ust2', displayValue: '4.68%', dataDate: '2026-10-31' },
    ],
    scorecard: { dimensions: [
      { name: '实体经济循环', score: 1, label: '偏松' },
      { name: '长期生产能力', score: -1, label: '偏紧' },
    ] },
    events: [{ name: 'FOMC 利率决议', time: '2026-11-05T19:00:00Z', basis: 'official' }],
    validationRules: [{ name: '黄金 vs 实际利率', operator: 'gt', threshold: 2.4, unit: '%' }],
    chinaMacro: { metrics: [
      { id: 'cnPmiMfg', name: '制造业 PMI', displayValue: '49.3 / 49.7', value: 49.3, period: '2026年10月份' },
      { id: 'cnIndustry', name: '工业增加值', displayValue: '5.5%', value: 5.5, period: '2026年09月份' },
      { id: 'cnFai', name: '固定资产投资', displayValue: '-9.7%', value: -9.7, period: '2026年09月份' },
      { id: 'cnRetail', name: '社零', displayValue: '1.1%', value: 1.1, period: '2026年09月份' },
      { id: 'cnCpi', name: 'CPI', displayValue: '0.9%', value: 0.9, period: '2026年09月份' },
      { id: 'cnDr007', name: 'DR007', displayValue: '1.36%', value: 1.36, period: '2026-11-02' },
    ] },
    ...overrides,
  };
}

test('both modules active when core data is present and fresh', () => {
  const v = buildStageViews(snap(), { now: NOW });
  assert.equal(v.macro.status, 'active');
  assert.equal(v.china.status, 'active');
  assert.equal(v.week, '2026-W45');
  assert.match(v.macro.headline, /增长有韧性/);
});

test('macro goes partial (not silently active) when a core item is missing', () => {
  const s = snap();
  s.macroPulse[1].metrics = s.macroPulse[1].metrics.filter((m) => m.id !== 'cpi');
  const v = buildStageViews(s, { now: NOW });
  assert.equal(v.macro.status, 'partial');
  assert.ok(v.macro.skipped.some((x) => x.includes('CPI')), JSON.stringify(v.macro.skipped));
});

test('macro suppresses the headline entirely when too many core items are missing', () => {
  const s = snap({ macroPulse: [], indicators: [] });
  const v = buildStageViews(s, { now: NOW });
  assert.equal(v.macro.status, 'skipped');
  assert.equal(v.macro.headline, null);
  assert.ok(v.macro.skipped.length >= 3);
});

test('stale monthly data within the 75-day release window is not treated as missing', () => {
  // 9 月数据在 11 月初：62 天，仍在下一个发布周期内 → 不应判过期
  const v = buildStageViews(snap(), { now: Date.parse('2026-11-02T00:00:00Z') });
  assert.ok(!v.macro.skipped.some((x) => x.includes('CPI')));
});

test('old monthly data beyond the window is flagged', () => {
  const s = snap();
  s.macroPulse[1].metrics[0].dataDate = '2026-08-01'; // 93 天
  const v = buildStageViews(s, { now: NOW });
  assert.equal(v.macro.status, 'partial');
  assert.ok(v.macro.skipped.some((x) => x.includes('CPI')));
});

test('china headline combines PMI, industry and FAI without inventing a single verdict', () => {
  const v = buildStageViews(snap(), { now: NOW });
  assert.match(v.china.headline, /PMI 49\.3/);
  assert.match(v.china.headline, /工业 5\.5%/);
  assert.match(v.china.headline, /固投 -9\.7%/);
  assert.match(v.china.headline, /内需承压|方向不一致/);
  assert.ok(v.china.divergence.some((x) => /背离/.test(x)));
});

test('china excludes DR007 from judgement when it is stale, and says so', () => {
  const s = snap();
  s.chinaMacro.metrics = s.chinaMacro.metrics.map((m) => (m.id === 'cnDr007' ? { ...m, period: '2026-09-01' } : m));
  const v = buildStageViews(s, { now: NOW });
  assert.equal(v.china.status, 'partial');
  assert.ok(v.china.skipped.some((x) => x.includes('DR007')));
});

test('divergence is named when scorecard dimensions point in opposite directions', () => {
  const v = buildStageViews(snap(), { now: NOW });
  assert.ok(v.macro.divergence.length);
  assert.match(v.macro.divergence[0], /不能合成单一总分/);
});

test('no data means no fabricated headline', () => {
  const v = buildStageViews({ asOf: '2026-11-02T00:00:00Z' }, { now: NOW });
  assert.equal(v.macro.headline, null);
  assert.equal(v.china.headline, null);
  assert.equal(v.macro.status, 'skipped');
  assert.equal(v.china.status, 'skipped');
});

// 站外补充：期间匹配才注入，不匹配则显式跳过（不用上期事件充当本周）
import { buildWeeklyBrief } from '../scripts/weekly-brief.mjs';
