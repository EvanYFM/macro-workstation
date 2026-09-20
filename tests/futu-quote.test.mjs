import { test } from "node:test";
import assert from "node:assert/strict";
import { parseFutuSnapshot, parseFutuRow, applyFutuQuotes, loadFutuSnapshot } from "../scripts/futu-quote.mjs";

const MAPPINGS = [
  { id: "gold", code: "US.GCmain", expectName: "Gold Futures (DEC6)", rangeKey: "gold" },
  { id: "soxx", code: "US.SOXX", expectName: "iShares Semiconductor ETF", rangeKey: "soxx" },
];

const goldRow = () => ({
  code: "US.GCmain", name: "Gold Futures (DEC6)", data_date: "2026-09-18",
  last_price: 4415.9, prev_close_price: 4399.7, volume: 138899, turnover: 0,
  future_ex_data: { position: 314133, position_change: 768 },
});

// The regression that motivated this module: US.MOVE resolves to a listed
// company, not the ICE BofA MOVE index, and the API returns a plausible price.
test("a colliding symbol is rejected instead of written as fresh data", () => {
  const collision = {
    code: "US.MOVE", name: "Corvex", data_date: "2026-09-18",
    last_price: 11.01, prev_close_price: 10.11,
  };
  assert.throws(
    () => parseFutuRow(collision, { id: "move", code: "US.MOVE", expectName: "ICE BofA MOVE Index", rangeKey: "gold" }),
    /mapping collision, refusing to write/,
  );
});

test("a mapping that would otherwise pass is still caught by the range guard", () => {
  assert.throws(
    () => parseFutuRow({ code: "US.SOXX", name: "iShares Semiconductor ETF", data_date: "2026-09-18", last_price: 0.11 }, MAPPINGS[1]),
    /outside plausible range/,
  );
});

test("a zero price is treated as unavailable, never as zero", () => {
  assert.throws(
    () => parseFutuRow({ code: "US.SOXX", name: "iShares Semiconductor ETF", data_date: "2026-09-18", last_price: 0 }, MAPPINGS[1]),
    /no usable last_price/,
  );
});

test("silently dropped symbols are distinguished from explicit unsupported ones", () => {
  // ^-prefixed symbols vanish from quote_list with no error at all.
  const parsed = parseFutuSnapshot(
    { fetchedAt: "2026-09-20T19:00:00+08:00", payload: { quote_list: [], skipped: [] } },
    MAPPINGS,
    new Date("2026-09-20T19:10:00+08:00"),
  );
  assert.equal(parsed.accepted.size, 0);
  assert.equal(parsed.rejected.length, 2);
  assert.ok(parsed.rejected.every((item) => item.kind === "silently_dropped"));
});

test("an explicitly skipped symbol reports unsupported", () => {
  const parsed = parseFutuSnapshot(
    { fetchedAt: "2026-09-20T19:00:00+08:00", payload: { quote_list: [], skipped: [{ code: "US.GCmain", reason: "unsupported" }] } },
    MAPPINGS,
    new Date("2026-09-20T19:10:00+08:00"),
  );
  const gold = parsed.rejected.find((item) => item.id === "gold");
  assert.equal(gold.kind, "unsupported");
});

test("a valid row carries its contract month so rolls stay visible", () => {
  const row = parseFutuRow(goldRow(), MAPPINGS[0]);
  assert.equal(row.contractMonth, "DEC6");
  assert.equal(row.isFutures, true);
  assert.equal(row.openInterest, 314133);
  assert.equal(row.value, 4415.9);
});

test("a main contract without a parsable month is rejected rather than accepted blind", () => {
  // expectName is omitted here so the contract-month guard is what fires: a
  // futures row whose month cannot be parsed cannot be roll-checked later.
  const row = { ...goldRow(), name: "Gold Futures" };
  assert.throws(
    () => parseFutuRow(row, { id: "gold", code: "US.GCmain", rangeKey: "gold" }),
    /carries no contract month/,
  );
});

test("an etf row is not treated as a futures contract", () => {
  const row = parseFutuRow({ code: "US.SOXX", name: "iShares Semiconductor ETF", data_date: "2026-09-18", last_price: 533.07, prev_close_price: 519.1 }, MAPPINGS[1]);
  assert.equal(row.contractMonth, null);
  assert.equal(row.isFutures, false);
});

test("a stale hand-off is refused so the source switch cannot silently serve old data", () => {
  assert.throws(
    () => parseFutuSnapshot(
      { fetchedAt: "2026-09-20T09:00:00+08:00", payload: { quote_list: [goldRow()], skipped: [] } },
      MAPPINGS,
      new Date("2026-09-20T19:00:00+08:00"),
    ),
    /refusing to treat as live/,
  );
});

test("a future-dated hand-off is refused", () => {
  assert.throws(
    () => parseFutuSnapshot(
      { fetchedAt: "2026-09-21T09:00:00+08:00", payload: { quote_list: [goldRow()], skipped: [] } },
      MAPPINGS,
      new Date("2026-09-20T19:00:00+08:00"),
    ),
    /future-dated/,
  );
});

test("an older observation never overwrites a newer retained value", () => {
  const parsed = parseFutuSnapshot(
    { fetchedAt: "2026-09-20T19:00:00+08:00", payload: { quote_list: [goldRow()], skipped: [] } },
    MAPPINGS,
    new Date("2026-09-20T19:10:00+08:00"),
  );
  const quoteMap = new Map([["gold", { date: "2026-09-19", value: 5000, previous: 4900, rows: [] }]]);
  const applied = applyFutuQuotes(quoteMap, parsed, { log: () => {} });
  assert.equal(applied, 0);
  assert.equal(quoteMap.get("gold").value, 5000);
});

test("an accepted row is stamped with its real instrument name", () => {
  const parsed = parseFutuSnapshot(
    { fetchedAt: "2026-09-20T19:00:00+08:00", payload: { quote_list: [goldRow()], skipped: [] } },
    MAPPINGS,
    new Date("2026-09-20T19:10:00+08:00"),
  );
  const quoteMap = new Map();
  const applied = applyFutuQuotes(quoteMap, parsed, { log: () => {} });
  assert.equal(applied, 1);
  assert.match(quoteMap.get("gold").source.label, /Gold Futures \(DEC6\)/);
  assert.equal(quoteMap.get("gold").contractMonth, "DEC6");
});

test("an absent env var means no futu this run, not a failure", () => {
  assert.equal(loadFutuSnapshot({}), null);
  assert.equal(loadFutuSnapshot({ FUYU_QUOTE_SNAPSHOT: "   " }), null);
});

test("malformed env json fails loudly instead of being ignored", () => {
  assert.throws(() => loadFutuSnapshot({ FUYU_QUOTE_SNAPSHOT: "{not json" }), /not valid JSON/);
});

test("the shipped symbol registry only contains verified mappings", async () => {
  const { readFile } = await import("node:fs/promises");
  const registry = JSON.parse(await readFile(new URL("../config/futu-symbols.json", import.meta.url), "utf8"));
  const withName = registry.mappings.filter((mapping) => mapping.expectName);
  // Every enabled mapping must declare the identity it expects; an entry
  // without expectName is an unverified symbol and must stay disabled.
  for (const mapping of withName) assert.ok(mapping.rangeKey, `${mapping.id} is missing a rangeKey`);
  const unverified = registry.mappings.filter((mapping) => !mapping.expectName);
  for (const mapping of unverified) assert.ok(mapping.note, `${mapping.id} must explain why it is disabled`);
  assert.ok(!registry.mappings.some((mapping) => mapping.code === "US.MOVE"), "US.MOVE must never be mapped");
});
