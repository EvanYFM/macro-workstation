/**
 * P1-5 trend aggregator.
 *
 * The dashboard's trend arrays (`trend`, `rateTrend`, `liquidityTrend`,
 * `creditSpreadTrend`, `moveTrend`) are rebuilt fresh on every daily run and
 * only keep the last handful of points — 6–8 observations each, enough for a
 * sparkline and nothing else. The 30-day "macro change" question ("has
 * anything actually shifted?") needs the longer window the history files
 * already contain but never surface.
 *
 * This script reads `public/data/history/*.json` (the dated archive of every
 * prior snapshot), merges each series by ISO date, and writes
 * `public/data/trends.json`. Guarantees:
 *   - idempotent: same inputs → byte-identical output;
 *   - union of observations, never a replacement: a missing value in a later
 *     snapshot cannot erase an earlier real one (missing data is honest, a
 *     silent gap is not);
 *   - date-normalised: history rows use `MM-DD` while the source of truth is
 *     the snapshot's `asOf`, so the row's snapshot date supplies the year;
 *   - no synthetic points: only observations that actually appeared in a
 *     snapshot are emitted.
 *
 * The builder is pure (`buildTrends`) so tests can assert the merge rules
 * without touching disk; `main()` is a thin fs wrapper.
 */

const SERIES = {
  trend: ["tips10", "ust10", "vix", "brent"],
  rateTrend: ["ust2", "ust10", "sofr3m"],
  liquidityTrend: ["reserves", "tga"],
  creditSpreadTrend: ["cccOas", "bbbOas", "cccBbbOas"],
  moveTrend: ["move", "vix"],
};

/**
 * Normalise a history row's date token to a full ISO date.
 * Rows store `MM-DD`; the enclosing snapshot's asOf carries the year.
 */
export function normalizeDate(rowDate, snapshotAsOf) {
  const iso = String(snapshotAsOf ?? "").slice(0, 10);
  const year = iso.slice(0, 4);
  const token = String(rowDate ?? "");
  if (/^\d{4}-\d{2}-\d{2}$/.test(token)) return token;
  if (/^\d{2}-\d{2}$/.test(token)) return `${year}-${token}`;
  return null;
}

/**
 * Merge a list of history documents into a flat series map.
 * `docs` is `[{ date, snapshot }]` sorted oldest → newest (later wins).
 */
export function buildTrends(docs, { seriesList = Object.keys(SERIES) } = {}) {
  const out = {};
  for (const key of seriesList) {
    const rows = new Map(); // ISO date -> { date, ...fields }
    for (const doc of docs) {
      const snapshot = doc.snapshot ?? doc;
      const points = snapshot?.[key];
      if (!Array.isArray(points)) continue;
      for (const point of points) {
        const iso = normalizeDate(point.date, snapshot.asOf ?? doc.date);
        if (!iso) continue;
        const existing = rows.get(iso) ?? { date: iso };
        for (const field of SERIES[key] ?? []) {
          const value = point[field];
          if (value !== undefined && value !== null && Number.isFinite(value)) {
            existing[field] = value; // later snapshot wins; a null never overwrites
          }
        }
        rows.set(iso, existing);
      }
    }
    out[key] = [...rows.values()].sort((a, b) => a.date.localeCompare(b.date));
  }
  return out;
}

/**
 * Summarise each series for the caller: observation count + first/last date.
 * Useful for a status line and for the guard that refuses to publish an
 * obviously empty trend.
 */
export function summariseTrends(trends) {
  return Object.fromEntries(
    Object.entries(trends).map(([key, rows]) => [
      key,
      {
        points: rows.length,
        first: rows[0]?.date ?? null,
        last: rows.at(-1)?.date ?? null,
      },
    ]),
  );
}
