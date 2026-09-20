/**
 * futu-quote.mjs — Futu quote snapshot adapter.
 *
 * The pipeline never calls Futu directly. An external agent (session) fetches
 * quotes with the Futu MCP tools and hands the raw response in through the
 * FUYU_QUOTE_SNAPSHOT environment variable. This module parses it, validates
 * every field hard, and reports exactly which symbols are trustworthy.
 *
 * Why the validation is this strict (2026-09-20 audit findings):
 *   1. `US.MOVE` resolves to a *stock* named "Corvex" (listing 2021-03-23),
 *      not the ICE BofA MOVE index. The API happily returns a positive price,
 *      so a "did we get data?" check passes and the wrong value is written as
 *      fresh. Every mapping must therefore assert the returned `name`.
 *   2. Symbols with a leading `^` (Yahoo style) are silently dropped: the
 *      response comes back with a shorter quote_list and no error at all.
 *      Silent truncation is more dangerous than an explicit rejection, so the
 *      parser compares requested vs returned counts and records the gap.
 *   3. Futures main contracts carry `after_market`/`pre_market`/`overnight`
 *      blocks that are all zero (they only trade the day session), and their
 *      `turnover` is 0 while `volume` is denominated in contracts. Neither is
 *      an error, but neither may be treated as "no trade" either.
 *   4. Main contracts roll on expiry, which moves the price discontinuously.
 *      The contract month lives in `name` (e.g. "Gold Futures (DEC6)"); it is
 *      captured into contractMonth so a roll is visible instead of silently
 *      corrupting 5d/20d comparisons.
 *
 * Design rules kept from the rest of the pipeline: never impute, never treat
 * an unavailable value as zero, never overwrite a newer observation with an
 * older one.
 */

export const FUTU_SOURCE = {
  label: '富途行情（交易所快照）',
  url: 'https://www.futunn.com/',
};

/**
 * Sanity ranges, in the units Futu returns (NOT display units).
 * A value outside its range is a mapping bug, not a market move — the audit
 * showed a MOVE/index collision lands ~$11 inside a no-range check.
 */
const RANGES = {
  // index points
  sp500Fut: [1000, 20000],
  ndx100Fut: [2000, 60000],
  kospiProxy: [5, 500],
  // ETF / equity price, USD
  soxx: [20, 2000],
  star50: [100, 10000],
  hstech: [500, 50000],
  // futures, USD
  gold: [200, 20000],
  silver: [3, 500],
  copper: [0.5, 50],
  wti: [5, 500],
  dxy: [50, 200],
  // futures, price points
  zn10y: [80, 180],
  sr3: [85, 105],
  zq: [85, 105],
};

/** Contract month token in a Futu futures `name`, e.g. "Gold Futures (DEC6)". */
const CONTRACT_MONTH = /\(([A-Z]{3}\d{1,2})\)\s*$/;

/** Futu names are ASCII; anything else means we matched the wrong instrument. */
const ASCII_ONLY = /^[\x20-\x7E]+$/;

function contractMonthOf(name) {
  return CONTRACT_MONTH.exec(name ?? '')?.[1] ?? null;
}

/**
 * Parse the raw `quote_stock_quote` payload for one requested code.
 * Returns a normalized row or throws with a precise reason.
 */
export function parseFutuRow(row, mapping) {
  const { code, expectName, rangeKey, id } = mapping;
  if (!row || typeof row !== 'object') throw new Error(`${id}: no row returned for ${code}`);

  const name = row.name ?? row.sc_name ?? '';
  if (!name) throw new Error(`${id}: response carries no name for ${code}`);

  // Guard 1 — identity. `US.MOVE` -> "Corvex" is a stock, not the MOVE index.
  // Compare case-insensitively on a normalized form so minor casing/spacing
  // differences do not produce false alarms, but a different instrument does.
  const normalize = (value) => value.toLowerCase().replace(/\s+/g, ' ').trim();
  if (expectName && normalize(name) !== normalize(expectName)) {
    throw new Error(
      `${id}: ${code} resolved to "${name}" but expected "${expectName}" — mapping collision, refusing to write`,
    );
  }
  if (expectName && !ASCII_ONLY.test(name)) {
    throw new Error(`${id}: ${code} name "${name}" is not ASCII — likely the wrong instrument`);
  }

  const last = row.last_price;
  // Guard 2 — unavailability is not zero. A suspended or unsourced symbol
  // returns 0; writing 0 would be a fabricated observation.
  if (!Number.isFinite(last) || last <= 0) {
    throw new Error(`${id}: ${code} has no usable last_price (got ${JSON.stringify(last)})`);
  }

  // Guard 3 — range. Catches collisions whose name happens to match loosely.
  const range = RANGES[rangeKey];
  if (range && (last < range[0] || last > range[1])) {
    throw new Error(
      `${id}: ${code} value ${last} outside plausible range ${range[0]}–${range[1]} — refusing to write`,
    );
  }

  const prevRaw = row.prev_close_price;
  const previous = Number.isFinite(prevRaw) && prevRaw > 0 ? prevRaw : null;
  const isFutures = typeof row.code === 'string' && /main$/i.test(row.code);
  const contractMonth = isFutures ? contractMonthOf(name) : null;

  // A futures contract with no parsable month cannot be roll-checked, so it is
  // reported rather than silently accepted.
  if (isFutures && !contractMonth) {
    throw new Error(`${id}: ${code} is a main contract but name "${name}" carries no contract month`);
  }

  const date = row.data_date ?? null;
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error(`${id}: ${code} has no valid data_date (got ${JSON.stringify(date)})`);
  }

  return {
    id,
    code,
    name,
    value: last,
    previous,
    date,
    contractMonth,
    isFutures,
    // Retained for interpretation only; never used as a change basis because
    // futures turnover is 0 while volume counts contracts.
    volume: Number.isFinite(row.volume) ? row.volume : null,
    turnover: Number.isFinite(row.turnover) ? row.turnover : null,
    openInterest: row.future_ex_data?.position ?? null,
    openInterestChange: row.future_ex_data?.position_change ?? null,
  };
}

/**
 * Parse the whole snapshot blob.
 *
 * Expected shape (handed in by the session that owns the Futu MCP session):
 *   { fetchedAt: "2026-09-20T19:40:00+08:00", payload: { quote_list: [...], skipped: [...] } }
 * or, more simply, the raw object that `quote_stock_quote` returned.
 */
export function parseFutuSnapshot(raw, mappings, now = new Date()) {
  const payload = raw?.payload ?? raw;
  const rows = Array.isArray(payload?.quote_list) ? payload.quote_list : [];
  const skipped = Array.isArray(payload?.skipped) ? payload.skipped : [];

  const fetchedAt = raw?.fetchedAt ?? null;
  if (fetchedAt) {
    const age = now - new Date(fetchedAt);
    // A stale hand-off would defeat the point of switching sources.
    if (!Number.isFinite(age)) throw new Error(`Futu snapshot fetchedAt is unparsable: ${fetchedAt}`);
    if (age < 0) throw new Error(`Futu snapshot fetchedAt is future-dated: ${fetchedAt}`);
    if (age > 6 * 3600_000) throw new Error(`Futu snapshot is ${(age / 3600_000).toFixed(1)}h old; refusing to treat as live`);
  }

  const byCode = new Map(rows.filter((row) => row?.code).map((row) => [row.code, row]));
  // Silent-drop detection: symbols that vanished between request and response.
  const returnedCodes = new Set(byCode.keys());
  const skippedCodes = new Set(skipped.map((item) => item?.code).filter(Boolean));

  const accepted = new Map();
  const rejected = [];
  for (const mapping of mappings) {
    try {
      const row = byCode.get(mapping.code);
      accepted.set(mapping.id, parseFutuRow(row, mapping));
    } catch (error) {
      const requested = mappings.filter((m) => m.code === mapping.code).length;
      const silentlyDropped = !returnedCodes.has(mapping.code) && !skippedCodes.has(mapping.code);
      rejected.push({
        id: mapping.id,
        code: mapping.code,
        reason: error.message,
        // Distinguishes "server said unsupported" from "symbol vanished",
        // which the audit showed produce identical downstream symptoms.
        kind: skippedCodes.has(mapping.code) ? 'unsupported' : silentlyDropped ? 'silently_dropped' : 'validation_failed',
        sharedCode: requested > 1,
      });
    }
  }

  return { accepted, rejected, fetchedAt, returnedCodes, skippedCodes };
}

/**
 * Fold accepted Futu rows into the quote map used by makeInstrument().
 * Never overwrites an observation that is newer, matching the pipeline rule.
 */
export function applyFutuQuotes(quoteMap, parsed, { log = console.warn } = {}) {
  let applied = 0;
  for (const [id, quote] of parsed.accepted) {
    const existing = quoteMap.get(id);
    if (existing?.date && existing.date > quote.date) {
      log(`Futu ${id} observation ${quote.date} is older than retained ${existing.date}; kept retained value`);
      continue;
    }
    quoteMap.set(id, {
      date: quote.date,
      value: quote.value,
      previous: quote.previous ?? existing?.previous ?? null,
      rows: [],
      futuCode: quote.code,
      contractMonth: quote.contractMonth,
      openInterest: quote.openInterest,
      openInterestChange: quote.openInterestChange,
      source: {
        label: `${FUTU_SOURCE.label} · ${quote.name}`,
        url: FUTU_SOURCE.url,
      },
    });
    applied += 1;
  }
  for (const item of parsed.rejected) {
    log(`Futu ${item.id} rejected (${item.kind}): ${item.reason}`);
  }
  return applied;
}

/** Read the hand-off env var. Absent means "no Futu this run", not a failure. */
export function loadFutuSnapshot(env = process.env) {
  const text = env.FUYU_QUOTE_SNAPSHOT;
  if (!text || !text.trim()) return null;
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`FUYU_QUOTE_SNAPSHOT is not valid JSON: ${error.message}`);
  }
}
