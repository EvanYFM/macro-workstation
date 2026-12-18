// COMEX 黄金管理基金净多头（CFTC Commitments of Traders · Disaggregated Futures Only）。
//
// 口径与取舍：
//   1) 只取「GOLD - COMMODITY EXCHANGE INC.」（COMEX 黄金期货，代码 088691），
//      不并入 MICRO GOLD（微型合约持仓量级小、且 2026-12 的管理基金多头为 0，并入会失真）。
//   2) 净多头 = 管理基金多头 − 空头（m_money_positions_long_all − m_money_positions_short_all），
//      不含 spread（套利）头寸。spread 单独保留，供核对「多空是否被套利盘放大」。
//   3) 官方 Socrata 数据集 72hh-3qpy 是「当前版本」，CFTC 会回溯修订最近一期；
//      与卖方图表里的历史截图数字不一致时，一律以官方当前版本为准，不做手工对齐。
//   4) 周频、周五发布、数据截至周二：属滞后确认（趋势资金的仓位），不是择时信号，
//      也不进入六维评分、反证规则或任何量化合成。

export const GOLD_MARKET = "GOLD - COMMODITY EXCHANGE INC.";
export const CFTC_DISAGGREGATED_URL = "https://publicreporting.cftc.gov/resource/72hh-3qpy.json";
const SELECT_FIELDS = [
  "report_date_as_yyyy_mm_dd",
  "m_money_positions_long_all",
  "m_money_positions_short_all",
  "m_money_positions_spread",
  "open_interest_all",
].join(",");

/** 合约张 → 万张（保留两位小数）。全站统一用「万张」，与卖方图表口径一致。 */
export function toWan(contracts) {
  return Math.round(contracts / 100) / 100;
}

/**
 * 规范化原始记录：只保留日期可解析、多空均为非负数的行；按日期升序并去重（同日取最后一条）。
 * 单位保持「张」，换算在 buildGoldPositioning 里做，避免中间层混用两种单位。
 */
export function normalizeGoldRows(raw) {
  // 空字符串必须当缺失：Number('') === 0 会把缺行写成「零多头」，比缺数据更糟。
  const num = (v) => (v === null || v === undefined || String(v).trim() === "" ? NaN : Number(v));
  const byDate = new Map();
  for (const row of raw ?? []) {
    const date = String(row?.report_date_as_yyyy_mm_dd ?? "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const long = num(row?.m_money_positions_long_all);
    const short = num(row?.m_money_positions_short_all);
    if (!Number.isFinite(long) || !Number.isFinite(short) || long < 0 || short < 0) continue;
    const spread = num(row?.m_money_positions_spread);
    const oi = num(row?.open_interest_all);
    byDate.set(date, {
      date,
      long,
      short,
      spread: Number.isFinite(spread) ? spread : null,
      oi: Number.isFinite(oi) ? oi : null,
      net: long - short,
    });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** 以 YYYY-MM-DD 为基准回退 N 天（UTC，仅用于窗口切分）。 */
export function shiftDate(date, days) {
  const t = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(t)) return date;
  return new Date(t + days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * 由周度记录构建前端所需的派生对象。
 *   - peak：近 52 周内的最高净多头（用于「较年内高点回落多少」，与图表标题的写法一致）；
 *   - percentile3y：近 3 年周度观测中不高于当前值的占比（拥挤度的位置，0=最空，100=最满）；
 *   - rows：自 historyStart 起的 [日期, 净多头(万张)]，供折线图使用。
 */
export function buildGoldPositioning(raw, { historyStart = "2016-01-05" } = {}) {
  const rows = normalizeGoldRows(raw);
  if (rows.length < 52) throw new Error(`CFTC gold: only ${rows.length} weekly observations, need >= 52`);
  const last = rows[rows.length - 1];
  const prev = rows[rows.length - 2];

  const since52w = shiftDate(last.date, -364);
  const peakRow = rows.filter((r) => r.date >= since52w).reduce((a, b) => (b.net > a.net ? b : a));
  const since3y = shiftDate(last.date, -3 * 365);
  const window3y = rows.filter((r) => r.date >= since3y);
  const percentile3y = Math.round((100 * window3y.filter((r) => r.net <= last.net).length) / window3y.length);

  const series = rows.filter((r) => r.date >= historyStart).map((r) => [r.date, toWan(r.net)]);
  const values = series.map((r) => r[1]);
  const wowChange = toWan(last.net - prev.net);
  const wowPct = prev.net !== 0 ? Math.round((wowChange / toWan(prev.net)) * 1000) / 10 : null;
  const offPeakPct = peakRow.net > 0 ? Math.round((last.net / peakRow.net - 1) * 1000) / 10 : null;

  return {
    id: "goldCftc",
    name: "COMEX 黄金管理基金净多头",
    unit: "万张",
    frequency: "周",
    asOf: last.date,
    latest: {
      date: last.date,
      net: toWan(last.net),
      long: toWan(last.long),
      short: toWan(last.short),
      spread: last.spread == null ? null : toWan(last.spread),
      oi: last.oi == null ? null : toWan(last.oi),
    },
    previous: { date: prev.date, net: toWan(prev.net) },
    wowChange,
    wowPct,
    peak: { date: peakRow.date, net: toWan(peakRow.net) },
    offPeakPct,
    percentile3y,
    range: {
      from: series[0]?.[0] ?? last.date,
      to: last.date,
      min: Math.min(...values),
      max: Math.max(...values),
    },
    rows: series,
    source: {
      label: "CFTC Commitments of Traders · Disaggregated Futures Only（GOLD - COMMODITY EXCHANGE INC.）",
      url: "https://www.cftc.gov/MarketReports/CommitmentsofTraders/index.htm",
      dataset: "publicreporting.cftc.gov · 72hh-3qpy",
    },
    interpretation:
      "管理基金（Managed Money）是 CTA、宏观基金等趋势型资金的代理。净多头 = 多头 − 空头（不含套利头寸），读的是方向与拥挤度：连续增仓表示趋势资金回流，降至多年低位表示拥挤度出清。它是周五发布、数据截至周二的滞后确认，不单独作为择时信号；拐点需要价格、实际利率与美元共同验证。",
  };
}

/** 构造 Socrata 查询 URL（单独导出便于测试编码与过滤条件）。 */
export function buildGoldQueryUrl() {
  const params = new URLSearchParams({
    $where: `market_and_exchange_names='${GOLD_MARKET}'`,
    $order: "report_date_as_yyyy_mm_dd ASC",
    $limit: "3000",
    $select: SELECT_FIELDS,
  });
  return `${CFTC_DISAGGREGATED_URL}?${params.toString()}`;
}

/** 拉取并构建。失败时抛出，由调用方决定是否保留上一期对象。 */
export async function fetchGoldPositioning({
  fetchImpl = fetch,
  attempts = 3,
  timeoutMs = 20_000,
  historyStart = "2016-01-05",
} = {}) {
  const url = buildGoldQueryUrl();
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetchImpl(url, {
        headers: { "User-Agent": BROWSER_UA, Accept: "application/json" },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
      const raw = await response.json();
      if (!Array.isArray(raw) || !raw.length) throw new Error("CFTC gold: empty response");
      return buildGoldPositioning(raw, { historyStart });
    } catch (error) {
      lastError = error;
      if (attempt < attempts) await new Promise((resolve) => setTimeout(resolve, attempt * 1_000));
    }
  }
  throw lastError;
}

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

/**
 * 生产入口：Socrata 对 Node 的 TLS 指纹返回 403（curl 可达），与 Yahoo / Investing 同一类拦截。
 * 先走 fetch（带浏览器 UA），失败再退 curl 子进程；两者都失败才抛出。
 */
export async function fetchGoldPositioningWithCurl({ historyStart = "2016-01-05" } = {}) {
  try {
    return await fetchGoldPositioning({ attempts: 1, historyStart });
  } catch (fetchError) {
    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const result = await promisify(execFile)(
      "curl",
      ["-s", "--compressed", "-A", BROWSER_UA, "-H", "accept: application/json", buildGoldQueryUrl()],
      { timeout: 45_000, maxBuffer: 20_000_000 }
    );
    const raw = JSON.parse(result.stdout);
    if (!Array.isArray(raw) || !raw.length) throw new Error(`CFTC gold: empty curl response (fetch: ${fetchError.message})`);
    return buildGoldPositioning(raw, { historyStart });
  }
}
