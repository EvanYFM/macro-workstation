import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLabDirections, labCall } from '../scripts/asset-direction-lab.mjs';

function doc(tips10, dxy = 100) {
  return {
    indicators: [
      { id: 'tips10', value: tips10 },
      { id: 'dxy', value: dxy },
      { id: 'ust10', value: 4.5 },
    ],
    marketGroups: [],
  };
}

// 10 份快照：实际利率从 1.0 递增到 2.8
const rising = Array.from({ length: 10 }, (_, i) => ({ date: `2026-01-${String(i + 1).padStart(2, '0')}`, snapshot: doc(1.0 + i * 0.2) }));

test('extreme high percentile for an inverted driver yields bearish', () => {
  const out = buildLabDirections({ docs: rising });
  // 最后一档 tips10 = 2.8，处于最高分位 → 实际利率高 → 黄金看空
  assert.equal(out.gold.direction, '偏空');
  assert.ok(out.gold.percentile >= 0.8);
});

test('extreme low percentile flips to bullish for an inverted driver', () => {
  const falling = Array.from({ length: 10 }, (_, i) => ({ date: `2026-02-${String(i + 1).padStart(2, '0')}`, snapshot: doc(2.8 - i * 0.2) }));
  const out = buildLabDirections({ docs: falling });
  assert.equal(out.gold.direction, '偏多');
  assert.ok(out.gold.percentile <= 0.2);
});

test('middle percentile yields neutral, not a forced call', () => {
  // 序列 1.0–1.8，但最后一份取 1.4（中间位置），否则末值必然是极值
  const middle = Array.from({ length: 10 }, (_, i) => ({
    date: `2026-03-${String(i + 1).padStart(2, '0')}`,
    snapshot: doc(i === 9 ? 1.4 : 1.0 + i * 0.1),
  }));
  const out = buildLabDirections({ docs: middle });
  assert.equal(out.gold.direction, '中性');
  assert.match(out.gold.rule, /中间区/);
});

test('missing driver returns neutral with an explicit reason', () => {
  const noTips = Array.from({ length: 10 }, (_, i) => ({ date: `2026-04-${String(i + 1).padStart(2, '0')}`, snapshot: { indicators: [{ id: 'dxy', value: 100 }] } }));
  const out = buildLabDirections({ docs: noTips });
  assert.equal(out.gold.direction, '中性');
  assert.match(out.gold.rule, /缺失/);
});

test('insufficient sample returns neutral instead of guessing', () => {
  const few = [doc(1.0), doc(2.0), doc(3.0)].map((snapshot, i) => ({ date: `2026-05-0${i + 1}`, snapshot }));
  const out = buildLabDirections({ docs: few });
  assert.equal(out.gold.direction, '中性');
  assert.match(out.gold.rule, /样本不足/);
});

test('labCall maps labels to the same bull/bear vocabulary as production', () => {
  assert.equal(labCall('偏多'), 'bull');
  assert.equal(labCall('偏空'), 'bear');
  assert.equal(labCall('中性'), 'neutral');
  assert.equal(labCall('中性偏多'), 'bull');
  assert.equal(labCall('中性偏空'), 'bear');
});

test('eia crude driver is found in chinaMacro metrics', () => {
  const docs = Array.from({ length: 10 }, (_, i) => ({ date: `2026-06-${String(i + 1).padStart(2, '0')}`, snapshot: { chinaMacro: { metrics: [{ id: 'eiaCrude', value: 400 + i * 5 }] } } }));
  const out = buildLabDirections({ docs });
  assert.equal(out.oil.direction, '偏空'); // 库存处于最高分位 → 看空原油
  assert.ok(out.oil.sampleSize >= 8);
});
