import test from 'node:test';
import assert from 'node:assert/strict';
import { parseQuoteDate, lastWeekday, quoteSessionDate } from '../scripts/quote-date.mjs';

test('session stamps parse in every shape the fallback feeds actually use', () => {
  // Sina hf_* / fx_* / DINIW
  assert.equal(parseQuoteDate('2026-10-31'), '2026-10-31');
  // Tencent SH (科创50): YYYYMMDDHHMMSS
  assert.equal(parseQuoteDate('20261030161412'), '2026-10-30');
  // Tencent HK (恒生科技): slash-separated with time
  assert.equal(parseQuoteDate('2026/10/30 16:08:32'), '2026-10-30');
  // Single-digit months still normalise to ISO
  assert.equal(parseQuoteDate('2026/1/5 09:00:00'), '2026-01-05');
});

test('an unparseable stamp yields null rather than a guessed date', () => {
  assert.equal(parseQuoteDate(undefined), null);
  assert.equal(parseQuoteDate(''), null);
  assert.equal(parseQuoteDate('16:08:32'), null);
  assert.equal(parseQuoteDate('2026-13-01'), null);
  assert.equal(parseQuoteDate('2026-10-32'), null);
});

test('lastWeekday walks back to Friday so a Sunday run cannot credit a Sunday quote', () => {
  assert.equal(lastWeekday('2026-11-01'), '2026-10-30'); // Sunday -> Friday
  assert.equal(lastWeekday('2026-10-31'), '2026-10-30'); // Saturday -> Friday
  assert.equal(lastWeekday('2026-10-30'), '2026-10-30'); // trading day unchanged
  assert.equal(lastWeekday('2026-11-02'), '2026-11-02'); // Monday unchanged
});

test('a missing date field falls back to the last weekday, not today', () => {
  // The 2026-11-01 regression: FX feed carried no date at field 12, so the
  // caller stamped the run date and Friday's close looked like a Sunday quote.
  assert.equal(quoteSessionDate(undefined, '2026-11-01'), '2026-10-30');
  // A usable stamp always wins over the fallback.
  assert.equal(quoteSessionDate('20261030161412', '2026-11-01'), '2026-10-30');
});

test('a weekend session stamp folds back to the Friday session it belongs to', () => {
  // Sina FX stamps the Friday New York close as Saturday 04:59 Beijing time.
  assert.equal(quoteSessionDate('2026-10-31', '2026-11-01'), '2026-10-30');
  // Weekday stamps pass through untouched.
  assert.equal(quoteSessionDate('2026-10-30', '2026-11-01'), '2026-10-30');
  assert.equal(quoteSessionDate('2026-11-02', '2026-11-02'), '2026-11-02');
});
