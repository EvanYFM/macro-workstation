import test from 'node:test';
import assert from 'node:assert/strict';
import { computeMacro, MACRO_SERIES } from '../scripts/macro-series.mjs';

/* 构造 24 个月序列：基线 100，按年化涨幅逐月复利。 */
function series(id, annualPct, months = 24) {
  const rows = [];
  for (let i = 0; i < months; i++) {
    const date = new Date(Date.UTC(2025, i, 1)).toISOString().slice(0, 10);
    rows.push({ date, value: 100 * Math.pow(1 + annualPct / 100, i / 12) });
  }
  return rows;
}
const spec = MACRO_SERIES.find((s) => s.id === 'cpiBreakdown');

test('cpi breakdown: contributions = weight × yoy, residual closes the gap', () => {
  // 总 4%、食品 2%、能源 10%、核心商品 1%、住房 4%、核心 3%（超级核心用不到序列本身）
  const r = computeMacro(spec, [
    series('CPIAUCSL', 4), series('CPIFABSL', 2), series('CPIENGSL', 10),
    series('CUSR0000SACL1E', 1), series('CUSR0000SAH1', 4), series('CPILFESL', 3),
  ]);
  const d = r.details;
  const byName = Object.fromEntries(d.breakdown.map((b) => [b.name, b]));
  // 贡献 = 权重/100 × 同比
  for (const b of d.breakdown) {
    if (b.residual) continue;
    assert.ok(Math.abs(b.contrib - (b.weight / 100) * b.yoy) < 1e-9, `${b.name} contrib must equal weight × yoy`);
  }
  const four = d.breakdown.filter((b) => !b.residual).reduce((s, b) => s + b.contrib, 0);
  assert.ok(Math.abs(d.weightedSum - four) < 1e-9);
  // 残差项：总同比 − 四项，且合计恒等于总同比（不隐藏误差，而是显式归入残差）
  assert.ok(Math.abs(d.residual - (d.totalYoy - four)) < 1e-9);
  assert.ok(Math.abs(d.weightedSum + d.residual - d.totalYoy) < 1e-9);
  assert.equal(byName['核心服务 ex 住房'].residual, true);
  assert.equal(d.missing, 0);
  assert.equal(d.weightYear, 2024);
  assert.match(r.displayValue, /权重合计 .+pp \+ 残差 .+pp = 总 .+%/);
});

test('cpi breakdown: missing weights never fabricate contributions', () => {
  const bare = { ...spec, weights: undefined };
  const r = computeMacro(bare, [
    series('CPIAUCSL', 4), series('CPIFABSL', 2), series('CPIENGSL', 10),
    series('CUSR0000SACL1E', 1), series('CUSR0000SAH1', 4), series('CPILFESL', 3),
  ]);
  assert.equal(r.details.weightedSum, null);
  assert.equal(r.details.residual, null);
  assert.equal(r.details.gap, null);
  assert.ok(r.details.breakdown.every((b) => b.contrib === null), 'no weight means no contribution');
  assert.match(r.displayValue, /分项权重未配置/);
  assert.match(String(r.change), /权重未配置/);
});

test('cpi breakdown: a missing component is reported, not zero-filled', () => {
  // 只有最近 6 个月：本期有值、上年同期缺失（13 个月会覆盖上年同期，构造不出缺项）
  const short = series('CPIFABSL', 2).slice(-6);
  const r = computeMacro(spec, [
    series('CPIAUCSL', 4), short, series('CPIENGSL', 10),
    series('CUSR0000SACL1E', 1), series('CUSR0000SAH1', 4), series('CPILFESL', 3),
  ]);
  const food = r.details.breakdown.find((b) => b.name === '食品');
  assert.equal(food.contrib, null);
  assert.equal(food.yoy, null);
  assert.equal(r.details.missing, 1);
  // 缺项时不给合计（否则会静默低估），但总同比照常可读
  assert.equal(r.details.weightedSum, null);
  assert.ok(r.details.totalYoy > 0);
  assert.match(String(r.change), /分项缺失 1 项/);
});

test('cpi breakdown: core 3M/6M annualisation is reported for momentum', () => {
  const r = computeMacro(spec, [
    series('CPIAUCSL', 4), series('CPIFABSL', 2), series('CPIENGSL', 10),
    series('CUSR0000SACL1E', 1), series('CUSR0000SAH1', 4), series('CPILFESL', 3),
  ]);
  // 核心 3% 年化的合成序列，3M/6M 年化应接近 3%
  assert.ok(Math.abs(r.details.core3mAnnualized - 3) < 0.2, `core3m ${r.details.core3mAnnualized}`);
  assert.ok(Math.abs(r.details.core6mAnnualized - 3) < 0.2, `core6m ${r.details.core6mAnnualized}`);
});
