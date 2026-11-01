// Session-date parsing for the domestic realtime fallbacks (Sina / Tencent).
//
// The fallback feeds stamp each quote with its own session timestamp, and the
// shapes differ per market — none of them ISO-8601:
//   Sina hf_*   (COMEX futures) field 12 : "2026-10-31"
//   Sina fx_*   (USDCNH/USDJPY) field 17 : "2026-10-31"
//   Sina DINIW  (dollar index)  field 10 : "2026-10-31"
//   Tencent SH  (科创50)        field 30 : "20261030161412"
//   Tencent HK  (恒生科技)      field 30 : "2026/10/30 16:08:32"
//
// A parser that only understood dashes returned null for the Tencent shapes and
// for any wrong field index, and the caller then silently fell back to the
// wall-clock date. On a weekend that turned Friday's close into a same-day
// quote (2026-11-01 周更实测：科创50/恒生科技/USDCNH 的 dataDate 被写成 11-01，
// 值实为 10-30 收盘)，使健康面板的 fresh 计数虚高。解析必须显式覆盖全部形态，
// 且兜底不得使用当天，而是「最近一个工作日」。

/** Parse a quote session stamp into `YYYY-MM-DD`; null when unrecognised. */
export function parseQuoteDate(text) {
  const value = String(text ?? '').trim();
  if (!value) return null;
  const dashed = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(value);
  if (dashed) return build(dashed[1], dashed[2], dashed[3]);
  const slashed = /(\d{4})\/(\d{1,2})\/(\d{1,2})/.exec(value);
  if (slashed) return build(slashed[1], slashed[2], slashed[3]);
  // Tencent's compact form: YYYYMMDD, optionally followed by HHMMSS.
  const compact = /^(\d{4})(\d{2})(\d{2})(?:\d{6})?$/.exec(value);
  if (compact) return build(compact[1], compact[2], compact[3]);
  return null;
}

function build(year, month, day) {
  const m = Number(month);
  const d = Number(day);
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  return `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * Most recent weekday on or before `isoDate`. Used only when a feed carries no
 * usable date field: a Sunday run must not credit itself with a Sunday quote,
 * because the underlying market last traded on Friday. Weekday inputs are
 * returned unchanged, so this never shifts a live trading-day run.
 */
export function lastWeekday(isoDate) {
  const at = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(at.getTime())) return isoDate;
  while (at.getUTCDay() === 0 || at.getUTCDay() === 6) at.setUTCDate(at.getUTCDate() - 1);
  return at.toISOString().slice(0, 10);
}

/**
 * Observation date for a fallback quote: the source stamp, with weekend stamps
 * folded back to the preceding weekday, else the last weekday when the feed
 * carries no usable stamp.
 *
 * Two reasons the fold is not cosmetic:
 *  · Sina's FX session stamp is Beijing wall-clock — the Friday New York close
 *    arrives as "2026-10-31 04:59", a Saturday date for a Friday session.
 *  · `dataDate` is an observation date, and none of the tracked instruments
 *    trade on a weekend, so a Saturday/Sunday stamp would drag the snapshot's
 *    `latestDate` onto a non-trading day (2026-11-01 实测：manifest 变成 10-31，
 *    与其余 30+ 项的 10-30 不一致).
 */
export function quoteSessionDate(text, fallbackIsoDate) {
  return lastWeekday(parseQuoteDate(text) ?? fallbackIsoDate);
}
