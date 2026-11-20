import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSnapshotReport } from '../scripts/snapshot-report.mjs';

const base = {
  asOf: '2026-10-19T17:15:41+08:00',
  mainConflict: '贵金属领涨、美股科技走弱，但2Y -3.0bp、10Y -1.0bp，曲线趋陡',
  regime: '贵金属强 · 美股科技弱',
  confidence: '中',
  keyChanges: [
    { title: '贵金属领涨，美股科技落后', detail: '美股科技均值 -3.32%。' },
    { title: '2Y -3.0bp、10Y -1.0bp', detail: '曲线趋陡。' },
  ],
  assetDirections: {
    gold: { direction: '中性', reason: '黄金上涨 +0.21%。' },
    usd: { direction: '中性', reason: 'DXY 上涨 +0.08%。' },
  },
  indicators: [
    { id: 'ust2', name: '美国 2Y 国债利率', displayValue: '4.740%', change: '-3.0bp', dataDate: '2026-10-17' },
    { id: 'ust10', name: '美国 10Y 国债利率', displayValue: '5.090%', change: '-1.0bp', dataDate: '2026-10-17' },
  ],
  fedMeetings: [{ decisionDate: '2026-12-09', displayProbability: '10.8% 不变', dataDate: '2026-09-21', source: { label: 'CME FedWatch' } }],
  triggers: [{ indicator: 'HY OAS', current: '3.2%', threshold: '4.5%', meaning: '信用压力未触发。' }],
  trend: [{ date: '07-02' }, { date: '07-20' }],
};

test('report quotes the composite scorecard when present, omits it when absent', () => {
  const withSc = buildSnapshotReport({
    ...base,
    scorecard: {
      composite: { score: 0, label: '中性' },
      dimensions: [
        { id: 'capacity', name: '长期生产能力', score: -1, label: '偏紧', confidence: '高' },
        { id: 'real', name: '实体经济循环', score: 1, label: '偏松', confidence: '高' },
      ],
    },
  }, { date: '2026-10-19' });
  assert.match(withSc, /合成水位：0（中性）/);
  assert.match(withSc, /长期生产能力 -1（偏紧，置信高）；实体经济循环 \+1（偏松，置信高）/);
  const withoutSc = buildSnapshotReport(base, { date: '2026-10-19' });
  assert.doesNotMatch(withoutSc, /合成水位/);
});

test('report carries the core judgement and every key change', () => {
  const out = buildSnapshotReport(base, { date: '2026-10-19' });
  assert.match(out, /^# 宏观快照 2026-10-19/m);
  assert.match(out, /贵金属领涨、美股科技走弱/);
  assert.match(out, /市场结果：贵金属强 · 美股科技弱/);
  assert.match(out, /置信度：中/);
  assert.match(out, /1\. \*\*贵金属领涨，美股科技落后\*\*——/);
  assert.match(out, /2\. \*\*2Y -3\.0bp、10Y -1\.0bp\*\*——/);
});

test('report quotes the snapshot and never invents a number', () => {
  const out = buildSnapshotReport(base, { date: '2026-10-19' });
  assert.match(out, /4\.740%/);
  assert.match(out, /-3\.0bp/);
  // 审计 P1-8：矩阵改为四栏（已发生 / 解释变量 / 判定与期限），断言同步
  assert.match(out, /\| 资产 \| 已发生（窗口） \| 解释变量 \| 判定与检验期限 \|/);
  assert.match(out, /\| 黄金 \|/);
  assert.match(out, /中性/);
  assert.match(out, /下次 FOMC（2026-12-09）/);
  assert.match(out, /HY OAS：当前 3\.2%，触发线 4\.5%/);
});

test('a report with no key changes says so and links the previous one', () => {
  const empty = { ...base, keyChanges: [], assetDirections: {}, triggers: [], trend: [], indicators: [] };
  const out = buildSnapshotReport(empty, { date: '2026-10-19', priorDate: '2026-10-12' });
  assert.match(out, /本期无观点变化/);
  assert.match(out, /上一份报告：\[`2026-10-12`\]\(\.\/2026-10-12\.md\)/);
  assert.match(out, /反证字段为空/);
});

test('missing fields render as an em dash, not a fabricated value', () => {
  const out = buildSnapshotReport({}, { date: '2026-10-19' });
  assert.match(out, /\*\*—\*\*/);
  assert.match(out, /市场结果：—/);
  assert.match(out, /置信度：—/);
  assert.match(out, /趋势序列当前保留 0 个观察点（—）/);
  // A missing asOf is itself a data-quality fact; it must surface as a dash,
  // never as the string "undefined".
  assert.doesNotMatch(out, /undefined|NaN/);
});

test('a retained report is at least 1KB of substance for a full snapshot', () => {
  const out = buildSnapshotReport(base, { date: '2026-10-19' });
  assert.ok(Buffer.byteLength(out, 'utf8') >= 1024, `report too small: ${Buffer.byteLength(out, 'utf8')} bytes`);
});
