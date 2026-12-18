import test from 'node:test';
import assert from 'node:assert/strict';
import { buildVerdictReview } from '../scripts/verdict-review.mjs';

function snap({ gold, goldDir, ust10 }) {
  return {
    assetDirections: { gold: { direction: goldDir } },
    marketGroups: [
      { id: 'commodities', instruments: [{ id: 'gold', value: gold }] },
      { id: 'rates', instruments: [{ id: 'ust10', value: ust10 ?? 4.0 }] },
    ],
  };
}

// 三个窗口：价格 100 → 110（涨）→ 105（跌）→ 115（涨）
const docs = [
  { date: '2026-01-01', snapshot: snap({ gold: 100, goldDir: '偏多' }) },
  { date: '2026-01-08', snapshot: snap({ gold: 110, goldDir: '偏多' }) },
  { date: '2026-01-15', snapshot: snap({ gold: 105, goldDir: '偏空' }) },
  { date: '2026-01-22', snapshot: snap({ gold: 115, goldDir: '中性' }) },
];

test('benchmarks cover fixed-bull, fixed-bear, persist and momentum', () => {
  const r = buildVerdictReview(docs, { horizonDays: 1 });
  assert.ok(r.summary.benchmarks, 'benchmarks must exist');
  const b = r.summary.benchmarks;
  // 三个窗口：涨、跌、涨 → 固定看多 2/3、固定看空 1/3
  assert.equal(b.bull.total, 3);
  assert.equal(b.bull.hits, 2);
  assert.equal(b.bear.hits, 1);
  assert.equal(b.momentum.total, 2); // 第一个窗口没有上一窗口
});

test('per-asset edge is measured against the best benchmark, not against 50%', () => {
  const r = buildVerdictReview(docs, { horizonDays: 1 });
  const gold = r.byAsset.gold;
  assert.ok(gold, 'gold must be scored');
  const best = Math.max(...Object.values(gold.benchmarks).map((x) => (x.rate == null ? -Infinity : x.rate)));
  assert.equal(gold.edgeVsBestBenchmark, Math.round((gold.hitRate - best) * 10) / 10);
});

test('coverage reports how many assets actually had evaluable samples', () => {
  const r = buildVerdictReview(docs, { horizonDays: 1 });
  assert.equal(r.summary.coverage.trackedAssets, 4); // 股票（11-20）、白银（12-18）已退出方向判断
  assert.equal(r.summary.coverage.judgedAssets, 1); // 只有 gold 有方向与价格
});

test('favorable and adverse magnitudes are reported separately', () => {
  const r = buildVerdictReview(docs, { horizonDays: 1 });
  const gold = r.byAsset.gold;
  assert.ok(gold.avgFavorable != null || gold.avgAdverse != null);
  // 命中时平均涨幅应大于 0（若存在命中样本）
  if (gold.hits > 0) assert.ok(gold.avgFavorable > 0);
});

test('empty history does not throw and yields null summary', () => {
  const r = buildVerdictReview([], { horizonDays: 1 });
  assert.equal(r.summary.hitRate, null);
  assert.equal(r.summary.total, 0);
  assert.deepEqual(r.summary.coverage.judgedAssets, 0);
});
