// CFTC 黄金管理基金净多头（Disaggregated Futures Only）解析与派生测试。
// 全部用构造数据，不发网络请求：线上取数失败时管线保留上一期对象，这里只保证口径与边界。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GOLD_MARKET,
  buildGoldPositioning,
  buildGoldQueryUrl,
  normalizeGoldRows,
  shiftDate,
  toWan,
} from '../scripts/cftc-gold.mjs';

/** 生成 n 周（每周二）连续记录；netFn(i) 返回净多头（张）。 */
function makeRaw(n, netFn, endDate = '2026-12-08') {
  const out = [];
  const end = Date.parse(`${endDate}T00:00:00Z`);
  for (let i = 0; i < n; i += 1) {
    const date = new Date(end - (n - 1 - i) * 7 * 86_400_000).toISOString().slice(0, 10);
    const net = netFn(i);
    const short = 20000;
    out.push({
      report_date_as_yyyy_mm_dd: `${date}T00:00:00.000`,
      m_money_positions_long_all: String(net + short),
      m_money_positions_short_all: String(short),
      m_money_positions_spread: '30000',
      open_interest_all: '350000',
    });
  }
  return out;
}

test('toWan 把张换算为万张并保留两位小数', () => {
  assert.equal(toWan(107629), 10.76);
  assert.equal(toWan(98851), 9.89);
  assert.equal(toWan(-109500), -10.95);
});

test('normalizeGoldRows 升序、去重、剔除坏行', () => {
  const raw = [
    { report_date_as_yyyy_mm_dd: '2026-12-08T00:00:00.000', m_money_positions_long_all: '124338', m_money_positions_short_all: '25487', m_money_positions_spread: '31380', open_interest_all: '352525' },
    { report_date_as_yyyy_mm_dd: '2026-12-01T00:00:00.000', m_money_positions_long_all: '120824', m_money_positions_short_all: '28530' },
    { report_date_as_yyyy_mm_dd: '2026-12-08T00:00:00.000', m_money_positions_long_all: '125000', m_money_positions_short_all: '25000' }, // 同日修订，后者覆盖
    { report_date_as_yyyy_mm_dd: 'bad-date', m_money_positions_long_all: '1', m_money_positions_short_all: '1' },
    { report_date_as_yyyy_mm_dd: '2026-11-24T00:00:00.000', m_money_positions_long_all: '', m_money_positions_short_all: '1' },
    { report_date_as_yyyy_mm_dd: '2026-11-17T00:00:00.000', m_money_positions_long_all: '1', m_money_positions_short_all: '-5' },
  ];
  const rows = normalizeGoldRows(raw);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((r) => r.date), ['2026-12-01', '2026-12-08']);
  assert.equal(rows[1].net, 100000); // 125000 − 25000，修订值生效
  assert.equal(rows[0].spread, null);
});

test('shiftDate 按 UTC 回退整日', () => {
  assert.equal(shiftDate('2026-12-08', -364), '2025-12-09');
  assert.equal(shiftDate('not-a-date', -7), 'not-a-date');
});

test('buildGoldPositioning 计算周变化、近一年高点回落与近三年分位', () => {
  // 60 周：前 50 周在 8–12 万张之间波动，第 55 周冲到 15 万张（近一年高点），最后两周回落
  const raw = makeRaw(60, (i) => {
    if (i === 54) return 150000;
    if (i === 59) return 102000;
    if (i === 58) return 95000;
    return 100000 + (i % 5) * 2000;
  });
  const gp = buildGoldPositioning(raw, { historyStart: '2016-01-05' });
  assert.equal(gp.asOf, '2026-12-08');
  assert.equal(gp.unit, '万张');
  assert.equal(gp.latest.net, 10.2);
  assert.equal(gp.previous.net, 9.5);
  assert.equal(gp.wowChange, 0.7);
  assert.equal(gp.wowPct, 7.4);
  assert.equal(gp.peak.net, 15);
  assert.equal(gp.offPeakPct, -32);
  assert.ok(gp.percentile3y >= 0 && gp.percentile3y <= 100);
  assert.equal(gp.rows.length, 60);
  assert.equal(gp.rows[0][1], 10); // 万张
  assert.equal(gp.range.min, 9.5);
  assert.equal(gp.range.max, 15);
  assert.equal(gp.source.dataset, 'publicreporting.cftc.gov · 72hh-3qpy');
});

test('buildGoldPositioning 样本不足 52 周直接拒绝，不产出半截序列', () => {
  assert.throws(() => buildGoldPositioning(makeRaw(10, () => 100000)), /need >= 52/);
});

test('buildGoldQueryUrl 锁定黄金合约并显式升序取全量', () => {
  const url = buildGoldQueryUrl();
  assert.ok(url.startsWith('https://publicreporting.cftc.gov/resource/72hh-3qpy.json?'));
  const q = new URL(url).searchParams;
  assert.equal(q.get('$where'), `market_and_exchange_names='${GOLD_MARKET}'`);
  assert.equal(q.get('$order'), 'report_date_as_yyyy_mm_dd ASC');
  assert.equal(q.get('$limit'), '3000');
  assert.ok(!q.get('$where').includes('MICRO GOLD'));
});
