// Shared FRED API client. Primary endpoint api.stlouisfed.org (key required),
// fallback fred.stlouisfed.org graph CSV for environments where the API is
// unreachable. Key is read from FRED_API_KEY or config/fred_api_key.txt and
// must never be committed or logged.
import { readFile } from "node:fs/promises";

export async function loadFredKey() {
  if (process.env.FRED_API_KEY) return process.env.FRED_API_KEY.trim();
  try {
    const keyUrl = new URL("../config/fred_api_key.txt", import.meta.url);
    const key = (await readFile(keyUrl, "utf8")).trim();
    return key || null;
  } catch {
    return null;
  }
}

/** FRED observations JSON -> [{date,'YYYY-MM-DD',value,Number}] */
export function parseSeriesJson(payload, id) {
  const rows = (payload?.observations ?? [])
    .filter((row) => /^\d{4}-\d{2}-\d{2}$/.test(row.date ?? "") && row.value !== "." && row.value !== "" && Number.isFinite(Number(row.value)))
    .map((row) => ({ date: row.date, value: Number(row.value) }));
  if (rows.length < 2 || new Set(rows.map((r) => r.date)).size !== rows.length) throw new Error("Incomplete or duplicate FRED API series " + id);
  return rows.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Fetch one FRED series as [{date,value}] rows.
 * Order: api.stlouisfed.org JSON (key) -> fredgraph.csv (public graph endpoint).
 * fetchText(url, options?) must return the response body as text.
 */
export async function fetchFredRows(fetchText, id, { key, cosd } = {}) {
  const startDate = cosd ?? "2024-01-01";
  if (key) {
    const apiUrl = `https://api.stlouisfed.org/fred/series/observations?series_id=${encodeURIComponent(id)}&api_key=${encodeURIComponent(key)}&file_type=json&sort_order=asc&observation_start=${startDate}`;
    try {
      return parseSeriesJson(JSON.parse(await fetchText(apiUrl)), id);
    } catch (error) {
      console.warn(`FRED API ${id} failed, falling back to graph CSV: ${error.message}`);
    }
  }
  const csvUrl = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${encodeURIComponent(id)}&cosd=${startDate}`;
  const { parseSeriesCsv } = await import("./macro-series.mjs");
  return parseSeriesCsv(await fetchText(csvUrl), id);
}

/** NY Fed reference rates (official primary source for SOFR/EFFR). */
export async function fetchNyFedRefRate(fetchText, kind) {
  const payload = JSON.parse(await fetchText(`https://markets.newyorkfed.org/api/rates/${kind === "SOFR" ? "secured/sofr" : "unsecured/effr"}/last/90.json`));
  const rows = (payload?.refRates ?? [])
    .filter((row) => Number.isFinite(Number(row.percentRate)))
    .map((row) => ({ date: row.effectiveDate, value: Number(row.percentRate) }));
  if (rows.length < 2) throw new Error("NY Fed " + kind + " series incomplete");
  return rows.sort((a, b) => a.date.localeCompare(b.date));
}
