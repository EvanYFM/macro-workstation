import test from 'node:test';
import assert from 'node:assert/strict';
import { parseEastmoneyRow, parseEiaCrude, parseScfis, parseEiaDnav } from '../scripts/china-macro.mjs';

test('eastmoney GDP row: uses cumulative YoY, not single-quarter', () => {
  const m = parseEastmoneyRow('cnGdp', 'RPT_ECONOMY_GDP', {
    TIME: '2026年第1-3季度', SUM_SAME: 4.6, DOMESTICL_PRODUCT_BASE: 1071071.2,
  });
  assert.equal(m.displayValue, '4.6%');
  assert.equal(m.value, 4.6);
  assert.match(m.interpretation, /累计同比/);
  assert.match(m.change, /107\.1 万亿元/);
});

test('eastmoney retail: keeps YoY and refuses the unclear sequential field', () => {
  const m = parseEastmoneyRow('cnRetail', 'RPT_ECONOMY_TOTAL_RETAIL', {
    TIME: '2026年09月份', RETAIL_TOTAL: 42432.5, RETAIL_TOTAL_SAME: 1.1, RETAIL_TOTAL_SEQUENTIAL: 6.549,
  });
  assert.equal(m.displayValue, '1.1%');
  assert.match(m.interpretation, /SEQUENTIAL 字段口径不明/);
  assert.doesNotMatch(m.change, /6\.5/);
});

test('eastmoney PMI: manufacturing and services stay separate', () => {
  const m = parseEastmoneyRow('cnPmiMfg', 'RPT_ECONOMY_PMI', { TIME: '2026年09月份', MAKE_INDEX: 50.1, NMAKE_INDEX: 50.2 });
  assert.equal(m.displayValue, '50.1 / 50.2');
  assert.equal(m.value, 50.1);
  assert.match(m.interpretation, /不合并/);
});

test('eastmoney CPI: YoY plus MoM from the same publisher basis', () => {
  const m = parseEastmoneyRow('cnCpi', 'RPT_ECONOMY_CPI', { TIME: '2026年09月份', NATIONAL_SAME: 0.9, NATIONAL_SEQUENTIAL: 0.2 });
  assert.equal(m.displayValue, '0.9%');
  assert.equal(m.change, '环比 0.2%');
});

test('missing fields produce null instead of zeros', () => {
  assert.equal(parseEastmoneyRow('cnGdp', 'RPT_ECONOMY_GDP', { TIME: '2026Q3' }), null);
  assert.equal(parseEastmoneyRow('cnRetail', 'RPT_ECONOMY_TOTAL_RETAIL', {}), null);
  assert.equal(parseEastmoneyRow('cnPmiMfg', 'RPT_ECONOMY_PMI', { MAKE_INDEX: null }), null);
  assert.equal(parseEastmoneyRow('cnCpi', 'RPT_ECONOMY_CPI', {}), null);
  assert.equal(parseEastmoneyRow('cnCpi', 'RPT_ECONOMY_CPI', null), null);
});

test('EIA crude stock converts thousand barrels to 100M barrels', () => {
  const m = parseEiaCrude({ response: { data: [{ period: '2026-10-16', value: 412517 }] } });
  assert.equal(m.displayValue, '4.125 亿桶'); // 412,517 千桶 = 4.125 亿桶（1 亿桶 = 100,000 千桶）
  assert.equal(m.period, '2026-10-16');
  assert.match(m.interpretation, /不等于全球供需缺口/);
  assert.equal(parseEiaCrude({}), null);
});

test('SCFIS parses the table rows and computes week-over-week change', () => {
  const html = `
    <table>
      <tr><td>时间<br/>(YYYY-MM-DD)</td><td>单位</td><td>欧洲航线（基本港）</td><td>美西航线（基本港）</td></tr>
      <tr><td>2026-10-26</td><td>点</td><td>2197.95</td><td>4752.32</td></tr>
      <tr><td>2026-10-19</td><td>点</td><td>2154.77</td><td>4620.10</td></tr>
    </table>`;
  const m = parseScfis(html);
  assert.equal(m.displayValue, '2197.95');
  assert.equal(m.period, '2026-10-26');
  assert.equal(m.change, '+2.00%');
  assert.match(m.interpretation, /不是 EC 期货价格/);
});

test('SCFIS returns null when there is not enough history', () => {
  const html = '<tr><td>2026-10-26</td><td>点</td><td>2197.95</td><td>4752.32</td></tr>';
  assert.equal(parseScfis(html), null);
  assert.equal(parseScfis(''), null);
});

test('EIA dnav table: month rows with alternating date/value cells', () => {
  const html = [
    '<tr><td>&nbsp;&nbsp;2026-Oct</td><td>10/09&nbsp;</td><td>418,000&nbsp;&nbsp;</td><td>10/16&nbsp;</td><td>412,517&nbsp;&nbsp;</td></tr>',
    '<tr><td>&nbsp;&nbsp;2026-Nov</td><td>10/23&nbsp;</td><td>410,630&nbsp;&nbsp;</td></tr>',
  ].join('');
  const r = parseEiaDnav(html);
  assert.equal(r.period, '2026-10-23'); // 11 月行里的 10/23 属于 10 月
  assert.equal(r.displayValue, '4.106 亿桶');
});
test('EIA dnav returns null when no parsable rows', () => {
  assert.equal(parseEiaDnav('<table><tr><td>header</td></tr></table>'), null);
  assert.equal(parseEiaDnav(''), null);
});
