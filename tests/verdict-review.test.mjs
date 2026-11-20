import test from 'node:test';
import assert from 'node:assert/strict';
import { buildVerdictReview, callOf } from '../scripts/verdict-review.mjs';

test('direction labels map to bull/bear/neutral without inventing a view', () => {
  assert.equal(callOf('偏多'), 'bull');
  assert.equal(callOf('偏空'), 'bear');
  assert.equal(callOf('中性偏多'), 'bull');
  assert.equal(callOf('中性偏空'), 'bear');
  assert.equal(callOf('中性'), 'neutral');
  assert.equal(callOf(undefined), 'neutral');
});

function snap({ gold, bonds, goldDir, bondDir }) {
  return {
    assetDirections: {
      gold: { direction: goldDir },
      bonds: { direction: bondDir },
    },
    marketGroups: [
      { id: 'commodities', instruments: [{ id: 'gold', value: gold }] },
      // 快照里的真实 ID 是 ust10，不是逻辑资产名 bonds（审计 P0-4）
      { id: 'rates', instruments: [{ id: 'ust10', value: bonds }] },
    ],
  };
}

test('verdict review scores only directional calls and inverts bond yields', () => {
  const docs = [
    { date: '2026-01-01', snapshot: snap({ gold: 100, bonds: 4.0, goldDir: '偏多', bondDir: '偏多' }) },
    { date: '2026-01-08', snapshot: snap({ gold: 101, bonds: 3.9, goldDir: '中性', bondDir: '中性' }) },
  ];
  const r = buildVerdictReview(docs, { horizon: 1 });
  assert.equal(r.samples.length, 1);
  const rows = r.samples[0].rows;
  // 黄金 100→101（涨）+ 看多 = 命中；债券收益率 4.0→3.9（下行=债券涨）+ 看多 = 命中
  assert.equal(rows.length, 2);
  assert.ok(rows.every((x) => x.hit), JSON.stringify(rows));
  assert.equal(r.summary.hits, 2);
  assert.equal(r.summary.hitRate, 100);
  // 中性不计分：第二份快照的方向标签不产生样本
  assert.equal(r.samples.length, 1);
});

test('a missed call is reported as a miss, not smoothed away', () => {
  const docs = [
    { date: '2026-01-01', snapshot: snap({ gold: 100, bonds: 4.0, goldDir: '偏空', bondDir: '偏空' }) },
    { date: '2026-01-08', snapshot: snap({ gold: 105, bonds: 3.8, goldDir: '中性', bondDir: '中性' }) },
  ];
  const r = buildVerdictReview(docs, { horizon: 1 });
  const rows = r.samples[0].rows;
  assert.equal(rows.find((x) => x.asset === 'gold').hit, false); // 看空但上涨
  assert.equal(rows.find((x) => x.asset === 'bonds').hit, false); // 看空但收益率下行（债券涨）
  assert.equal(r.summary.hitRate, 0);
});

test('insufficient history yields zero samples rather than a fabricated rate', () => {
  const docs = [
    { date: '2026-01-01', snapshot: snap({ gold: 100, bonds: 4.0, goldDir: '偏多', bondDir: '偏多' }) },
  ];
  const r = buildVerdictReview(docs, { horizon: 5 });
  assert.equal(r.samples.length, 0);
  assert.equal(r.summary.total, 0);
  assert.equal(r.summary.hitRate, null);
});
