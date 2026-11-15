// 基期缺月（basisGap）与 CPI 环比可用性的回归测试。
//
// 背景（2026-11-15）：BLS **从未发布 2025 年 10 月 CPI**，FRED 该月为 "."。
// 规则是「缺少准确基期拒绝计算同比」（审计 2026-09-14），但直接判 failed 会让整条 CPI
// 停在一期之前，还会被 ci-check 守卫 A 当成「不可得源」。定稿口径：
//   - 同比：落 "—"，并在指标小标（change）里写「基期未发布，特殊情况」；
//   - 环比 / 指数水平 / 观察期：照常更新；
//   - 分项拆解（纯同比口径）：无可算，标 not_comparable 并点名缺的月份。
import test from 'node:test';
import assert from 'node:assert/strict';
import { computeMacro, MACRO_SERIES } from '../scripts/macro-series.mjs';

/** 2024-11 … 2026-10 的月度日期序列；skip 用于剔除上游未发布的月份。 */
function monthDates({ skip = [] } = {}) {
  const out = [];
  let y = 2024;
  let m = 11;
  while (y < 2026 || (y === 2026 && m <= 10)) {
    const d = `${y}-${String(m).padStart(2, '0')}-01`;
    if (!skip.includes(d)) out.push(d);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

const mkSeries = (dates, offset) => dates.map((d, i) => ({ date: d, value: 300 + offset + i }));

const cpiSpec = MACRO_SERIES.find((s) => s.id === 'cpi');
const breakdownSpec = MACRO_SERIES.find((s) => s.id === 'cpiBreakdown');

test('缺失 2025-10 基期时 CPI 同比落 "—"，环比与观察期照常推进', () => {
  const dates = monthDates({ skip: ['2025-10-01'] });
  const series = [0, 10, 20, 30].map((k) => mkSeries(dates, k));
  const r = computeMacro(cpiSpec, series);

  assert.equal(r.period, '2026-10');
  assert.equal(r.displayValue, '— / —');
  assert.match(r.change, /月环比/);
  assert.match(r.change, /同比不可算/);
  assert.match(r.change, /2025-10/);
  assert.deepEqual(r.details.yoy, [null, null]);
  assert.equal(r.details.basisGap.missingMonth, '2025-10-01');
  assert.ok(Number.isFinite(r.details.core3mAnnualized), '3M 年化不依赖 12 个月基期，应仍可算');
});

test('基期齐全时不产生 basisGap，同比正常输出', () => {
  const dates = monthDates();
  const series = [0, 10, 20, 30].map((k) => mkSeries(dates, k));
  const r = computeMacro(cpiSpec, series);

  assert.equal(r.period, '2026-10');
  assert.match(r.displayValue, /^-?\d+\.\d% \/ -?\d+\.\d%$/);
  assert.equal(r.details.basisGap, undefined);
  assert.equal(r.change.includes('同比不可算'), false);
});

test('CPI 分项拆解是纯同比口径，缺基期时抛带 basisGap 标记的错误而不是静默出数', () => {
  const dates = monthDates({ skip: ['2025-10-01'] });
  const series = [0, 10, 20, 30, 40, 50].map((k) => mkSeries(dates, k));
  assert.throws(
    () => computeMacro(breakdownSpec, series),
    (error) => error?.basisGap?.missingMonth === '2025-10-01',
  );
});

test('环比基期缺失仍属硬失败，不能被当作「特殊情况」放过', () => {
  const dates = monthDates({ skip: ['2026-09-01'] });
  const series = [0, 10, 20, 30].map((k) => mkSeries(dates, k));
  assert.throws(
    () => computeMacro(cpiSpec, series),
    (error) => !error?.basisGap && /Missing (?:exact base|preceding) period/.test(error.message),
  );
});
