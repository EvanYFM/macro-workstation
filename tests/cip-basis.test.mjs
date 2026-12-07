import test from 'node:test';
import assert from 'node:assert/strict';
import { cipBasis, contractExpiry, contractSymbol, buildCipProxy } from '../scripts/cip-basis.mjs';

test('contract expiry is the second business day before the third Wednesday', () => {
  // 2026-10-27 → 下一个季月是 12 月，第三个周三是 12/16，最后交易日约为 12/14
  const exp = contractExpiry(new Date('2026-10-27T00:00:00Z'));
  assert.equal(exp.toISOString().slice(0, 10), '2026-12-14');
  assert.equal(exp.getUTCDay(), 1); // 周一
  // 跨年：12 月中旬之后应指向次年 3 月
  const next = contractExpiry(new Date('2026-12-20T00:00:00Z'));
  assert.equal(next.toISOString().slice(0, 4), '2027');
  assert.equal(next.getUTCMonth() + 1, 3);
});

test('contract symbol encodes month and year (6EZ26.CME, never the continuous 6E=F)', () => {
  assert.equal(contractSymbol(new Date('2026-10-27T00:00:00Z')), '6EZ26.CME');
  assert.match(contractSymbol(new Date('2026-10-27T00:00:00Z')), /^6E[HMUZ]\d{2}\.CME$/);
});

test('cip basis: negative when futures imply a smaller rate differential than the actual one', () => {
  const asOf = new Date('2026-10-27T00:00:00Z');
  const expiry = contractExpiry(asOf); // 48 天
  // 期货远期点年化 ≈ 1.28%，实际利差 4.05% − 2.50% = 1.55% → 基差约 −27bp
  const r = cipBasis({ spot: 1.11707, futures: 1.11895, asOf, expiry, usdRatePct: 4.05, eurRatePct: 2.50 });
  assert.ok(r, 'basis must compute');
  assert.equal(r.days, 48);
  assert.ok(r.basisBp < 0, `expected negative basis, got ${r.basisBp}`);
  assert.equal(r.basisBp, Math.round(r.impliedDiffBp - r.actualDiffBp));
  // 2026-12-07 审计 MW-001：序列不可靠时不再输出方向标签。
  // 现货与期货时点错配 5 小时，单点基差的方向可能整体翻转，因此 tight 置 null。
  assert.equal(r.tight, null);
  assert.equal(r.signalUsable, false);
  assert.ok(r.signalNote && r.signalNote.length > 10, '必须说明为什么不可用');
});

test('cip basis refuses invalid inputs instead of guessing', () => {
  const asOf = new Date('2026-10-27T00:00:00Z');
  const expiry = contractExpiry(asOf);
  assert.equal(cipBasis({ spot: null, futures: 1.118, asOf, expiry, usdRatePct: 4, eurRatePct: 2 }), null);
  assert.equal(cipBasis({ spot: 0, futures: 1.118, asOf, expiry, usdRatePct: 4, eurRatePct: 2 }), null);
  // 到期日已过 → 期限不合理，不算
  assert.equal(cipBasis({ spot: 1.11, futures: 1.118, asOf, expiry: new Date('2026-10-25T00:00:00Z'), usdRatePct: 4, eurRatePct: 2 }), null);
});

test('proxy marks its series unreliable and never claims a trend', () => {
  const spot = [];
  const fut = [];
  for (let i = 0; i < 10; i++) {
    const d = `2026-10-${String(10 + i).padStart(2, '0')}`;
    spot.push({ date: d, value: 1.117 + i * 0.0001 });
    fut.push({ date: d, value: 1.119 + i * 0.0001 });
  }
  const r = buildCipProxy({ spotRows: spot, futuresRows: fut, usdRatePct: 4.05, eurRatePct: 2.5 });
  assert.ok(r);
  assert.equal(r.seriesReliable, false);
  assert.match(r.seriesNote, /时间戳口径不同/);
  assert.match(r.note, /短端代理/);
  assert.ok(r.contract === undefined || typeof r.contract === 'string');
});
