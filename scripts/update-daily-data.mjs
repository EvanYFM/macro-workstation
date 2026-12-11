import { parseSeriesCsv, resolveInterpretation } from "./macro-series.mjs";
import { loadFredKey, fetchFredRows, fetchNyFedRefRate } from "./fred-api.mjs";
import { alignedDifference, curveDescription, assessSnapshot, sourceLabelDrift, evaluateRules } from "./snapshot-health.mjs";
import { parseFutuSnapshot, applyFutuQuotes, loadFutuSnapshot } from "./futu-quote.mjs";
import { bpMove, bpLevel, dirOf, deriveDirection, directionClause } from "./snapshot-text.mjs";
import { buildEvents, fetchOfficialReleases } from "./event-calendar.mjs";
import { buildScorecard, extractMetricInputs, twoStageRegime } from "./scorecard.mjs";
import { buildRealRateDecomp } from "./real-rate.mjs";
import { buildCipProxy, contractSymbol } from "./cip-basis.mjs";
import { fetchChinaMacro } from "./china-macro.mjs";
import { buildStageViews } from "./stage-views.mjs";
import { mergeCbPolicy, pickFredRates } from "./global-cb.mjs";
import { fetchBocRates } from "./boc-rates.mjs";
import { buildPmiDerived, pmiNarrative } from "./cn-pmi-detail.mjs";
import { buildWeeklyBrief, renderWeeklyMarkdown } from "./weekly-brief.mjs";
import { buildLabDirections } from "./asset-direction-lab.mjs";
import { buildRmpTrigger } from "./rmp-trigger.mjs";
import { evaluateHypotheses, hypothesesNarrative } from "./hypotheses.mjs";
import { quoteSessionDate } from "./quote-date.mjs";
import { readFile, writeFile, readdir, mkdir } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const updateWarnings=[];
const originalWarn=console.warn;
console.warn=(...args)=>{updateWarnings.push(String(args[0]));originalWarn(...args);};

const snapshotUrl = new URL("../public/data/latest.json", import.meta.url);
const snapshot = JSON.parse(await readFile(snapshotUrl, "utf8"));
const previousSnapshotDate = snapshot.asOf.slice(0, 10);
const localSnapshotUrl = new URL("../config/market-snapshot.local.json", import.meta.url);

let localMarketSnapshot = null;
try {
  const candidate = JSON.parse(await readFile(localSnapshotUrl, "utf8"));
  if (new Date(candidate.expiresAt).getTime() >= Date.now()) localMarketSnapshot = candidate;
  else console.warn(`Ignored expired local market snapshot: ${candidate.asOf}`);
} catch (error) {
  if (error.code !== "ENOENT") console.warn(`Local market snapshot ignored: ${error.message}`);
}

const yahooConfig = [
  ["copper", "COMEX 铜", "HG=F", "commodities", 4, "连续期货；换月会影响比较，需结合库存与中国需求。"],
  ["gold", "COMEX 黄金", "GC=F", "commodities", 2, "金价上行若同时伴随实际利率和美元下行，趋势质量更高。"],
  ["silver", "COMEX 白银", "SI=F", "commodities", 3, "白银需要黄金、工业需求和风险偏好三重确认。"],
  ["brent", "BRN 原油", "BZ=F", "commodities", 2, "油价主要反映供给风险；需用库存与月差验证。"],
  ["dxy", "DXY", "DX-Y.NYB", "fx", 3, "美元方向影响全球金融条件与美元计价商品。"],
  ["usdjpy", "USDJPY", "JPY=X", "fx", 3, "观察美日利差与套息交易是否收缩。"],
  ["usdcnh", "USDCNH", "CNH=X", "fx", 4, "观察离岸人民币压力及其对中国资产的约束。"],

  ["ois1y", "1Y 美元利率掉期(OIS)", "USDSB3L1Y=", "rates", 3, "1 年期 SOFR 掉期固定端，代表未来一年政策路径定价；介于 3M SOFR 与 2Y 之间，不含 2Y 的期限溢价。"],
];

const sources = {
  yahoo: (symbol) => ({ label: `Yahoo Finance ${symbol}`, url: `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}/` }),
  fred: (id) => ({ label: `FRED ${id}`, url: `https://fred.stlouisfed.org/series/${id}` }),
  treasuryNominal: { label:"U.S. Treasury Daily Par Yield Curve", url:"https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?type=daily_treasury_yield_curve" },
  treasuryReal: { label:"U.S. Treasury Daily Par Real Yield Curve", url:"https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?type=daily_treasury_real_yield_curve" },
};

async function fetchWithRetry(url, options = {}, attempts = 3) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(url, { ...options, signal:AbortSignal.timeout(20_000) });
      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
      return response;
    } catch (error) {
      lastError = error;
      if (attempt < attempts) await new Promise((resolve) => setTimeout(resolve, attempt * 1_000));
    }
  }
  throw lastError;
}

function signed(value, digits = 2, suffix = "%") {
  if (value === null || !Number.isFinite(value)) return "—";
  return `${value > 0 ? "+" : ""}${value.toFixed(digits)}${suffix}`;
}

const moveWord = (value) => value > 0 ? "上涨" : value < 0 ? "下跌" : "持平";

function price(value, digits = 2, prefix = "") {
  return value === null || !Number.isFinite(value) ? "未读取" : `${prefix}${value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

/**
 * 取单条 Yahoo 日频序列（近 3 个月），用于 CIP 代理：EUR/USD 即期与 6E 近月期货。
 * 与 yahooBatch 分开写是因为这里要「时间戳 + 收盘价」对齐，而批量接口只回最新报价。
 */
async function yahooDailySeries(symbol) {
  const url = 'https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(symbol) + '?range=3mo&interval=1d';
  const headers = { "user-agent": BROWSER_UA, "accept": "application/json" };
  let text;
  try {
    text = await (await fetchWithRetry(url, { headers }, 2)).text();
  } catch (error) {
    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const result = await promisify(execFile)("curl", ["-s", "--compressed", "-A", BROWSER_UA, "-H", "accept: application/json", url], { timeout: 45_000, maxBuffer: 20_000_000 });
    text = result.stdout;
  }
  const payload = JSON.parse(text);
  const result = payload?.chart?.result?.[0];
  const ts = result?.timestamp ?? [];
  const closes = result?.indicators?.quote?.[0]?.close ?? [];
  const rows = [];
  for (let i = 0; i < ts.length; i++) {
    const value = closes[i];
    if (!Number.isFinite(value)) continue;
    rows.push({ date: new Date(ts[i] * 1000).toISOString().slice(0, 10), value });
  }
  if (rows.length < 2) throw new Error(`Yahoo series ${symbol} returned <2 usable rows`);
  return rows;
}

async function yahooBatch(symbols) {
  // Yahoo rejects Node's TLS fingerprint (403) while allowing curl, the same way
  // investing.com does, so a curl subprocess is the third attempt. Host fallback
  // is separate: Yahoo rate-limits per host and one run hit 429 on query1 for
  // every symbol while query2 answered normally. ^MOVE has no working secondary
  // source, so without both layers it silently keeps a stale value.
  const hosts = ["query1.finance.yahoo.com", "query2.finance.yahoo.com"];
  const headers = { "user-agent": BROWSER_UA, "accept": "application/json" };
  async function chartText(symbol, host) {
    const url = 'https://' + host + '/v8/finance/chart/' + encodeURIComponent(symbol) + '?range=3mo&interval=1d';
    try {
      return await (await fetchWithRetry(url, { headers }, 2)).text();
    } catch (error) {
      const { execFile } = await import("node:child_process");
      const { promisify } = await import("node:util");
      const result = await promisify(execFile)("curl", ["-s", "--compressed", "-A", BROWSER_UA, "-H", "accept: application/json", url], { timeout: 45_000, maxBuffer: 20_000_000 });
      return result.stdout;
    }
  }
  return new Map(await Promise.all(symbols.map(async symbol=>{
    let lastError;
    for (const host of hosts) {
      try {
        const data=JSON.parse(await chartText(symbol, host)).chart?.result?.[0];
        if(!data?.timestamp?.length)throw new Error('No quote rows');
        const rows=data.timestamp.map((t,i)=>({date:new Date(t*1000).toISOString().slice(0,10),value:data.indicators.quote[0].close[i]})).filter(r=>Number.isFinite(r.value));
        if(rows.length<2)throw new Error('Insufficient quote history');
        return [symbol,{...rows.at(-1),previous:rows.at(-2).value,rows,contractSymbol:data.meta.symbol}];
      } catch(error){ lastError=error; }
    }
    console.warn(symbol+': '+lastError.message);
    return [symbol,null];
  })));
}

const fredKey = await loadFredKey();
const BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

/**
 * Investing.com blocks Node's TLS fingerprint (403) but allows curl most of
 * the time. Try plain fetch first, then fall back to a curl subprocess.
 * Price fields used: "last" (latest) and "lastClose" (prior close).
 */
async function investingIndex(slug) {
  const url = `https://www.investing.com/${slug}`;
  let html = "";
  try {
    html = await (await fetchWithRetry(url, { headers: { "user-agent": BROWSER_UA, "accept": "text/html" } }, 1)).text();
  } catch {
    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const result = await promisify(execFile)("curl", ["-s", "--compressed", "-A", BROWSER_UA, url], { timeout: 45_000, maxBuffer: 20_000_000 });
    html = result.stdout;
  }
  const last = html.match(/"last"\s*:\s*"?([\d.]+)"?/)?.[1];
  const prior = html.match(/"lastClose"\s*:\s*"?([\d.]+)"?/)?.[1];
  if (!last || !prior || Number(last) <= 0 || Number(prior) <= 0) throw new Error(`Investing ${slug} price fields missing`);
  const date = new Date().toLocaleString("sv-SE", { timeZone: "Asia/Shanghai" }).slice(0, 10);
  return { date, value: Number(last), previous: Number(prior), rows: [] };
}

/**
 * CME Term SOFR 3M from global-rates.com (direct spot term rate, NOT the
 * SR3=F futures-implied quote). Table rows: date dd-mm-yyyy + value %.
 */
async function globalRatesTermSofr(tenorPath = "2/term-sofr-interest-3-months", tenorLabel = "3M") {
  const url = `https://www.global-rates.com/en/interest-rates/cme-term-sofr/${tenorPath}`;
  const text = await (await fetchWithRetry(url, { headers: { "user-agent": BROWSER_UA } }, 2)).text();
  const rows = [...text.matchAll(/<td[^>]*>\s*<div[^>]*>(\d{2})-(\d{2})-(\d{4})<\/div>\s*<\/td>\s*<td[^>]*>\s*<div[^>]*>([\d.]+)\s*%/g)]
    .map((m) => ({ date: `${m[3]}-${m[1]}-${m[2]}`, value: Number(m[4]) })); // dates are mm-dd-yyyy
  if (rows.length < 2 || !Number.isFinite(rows[0].value)) throw new Error("global-rates Term SOFR table parse failed [" + tenorLabel + "]");
  return {
    date: rows[0].date, value: rows[0].value, previous: rows[1].value, rows: [], directRate: true,
    source: { label: "CME Term SOFR 3M (global-rates.com)", url },
  };
}

async function fred(id) {
  try {
    const rows = await fetchFredRows(async (url) => await (await fetchWithRetry(url)).text(), id, { key: fredKey });
    return { ...rows.at(-1), previous: rows.at(-2)?.value ?? null, rows };
  } catch (error) {
    // SOFR/EFFR have an official primary source at the NY Fed; other series fail hard.
    if (id === "SOFR" || id === "EFFR") {
      const rows = await fetchNyFedRefRate(async (url) => await (await fetchWithRetry(url)).text(), id);
      console.warn(`FRED ${id} unavailable; using NY Fed reference rates (${rows.at(-1).date})`);
      return { ...rows.at(-1), previous: rows.at(-2)?.value ?? null, rows, source: { label: `Federal Reserve Bank of New York ${id}`, url: "https://www.newyorkfed.org/markets/reference-rates" } };
    }
    throw error;
  }
}

async function treasuryCurves() {
  const year = new Date().getFullYear();
  const fetchCurve = async (type) => {
    const response = await fetchWithRetry(`https://home.treasury.gov/resource-center/data-chart-center/interest-rates/pages/xml?data=${type}&field_tdr_date_value=${year}`);
    const xml = await response.text();
    const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((match) => match[1]);
    const field = (entry, name) => entry.match(new RegExp(`<d:${name}[^>]*>([^<]+)<\\/d:${name}>`))?.[1] ?? null;
    return entries.map((entry) => ({
      date: field(entry, "NEW_DATE")?.slice(0, 10),
      ust2: Number(field(entry, "BC_2YEAR")),
      ust10: Number(field(entry, "BC_10YEAR")),
      ust30: Number(field(entry, "BC_30YEAR")),
      tips10: Number(field(entry, "TC_10YEAR")),
    })).filter((row) => row.date);
  };
  const [nominalRows, realRows] = await Promise.all([
    fetchCurve("daily_treasury_yield_curve"),
    fetchCurve("daily_treasury_real_yield_curve"),
  ]);
  const series = (rows, key, source) => {
    const valid = rows.filter((row) => Number.isFinite(row[key]) && row[key] !== 0).map((row) => ({ date:row.date, value:row[key] }));
    if (valid.length < 2) throw new Error(`Treasury ${key} series parse failed`);
    return { ...valid.at(-1), previous:valid.at(-2).value, rows:valid, source };
  };
  return {
    ust2:series(nominalRows, "ust2", sources.treasuryNominal),
    ust10:series(nominalRows, "ust10", sources.treasuryNominal),
    ust30:series(nominalRows, "ust30", sources.treasuryNominal),
    tips10:series(realRows, "tips10", sources.treasuryReal),
  };
}

async function treasuryAuctions() {
  const url = "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/od/auctions_query?filter=security_term:in:(10-Year,30-Year),auction_date:gte:2026-01-01,inflation_index_security:eq:No&sort=-auction_date&page%5Bsize%5D=20";
  const rows = (await (await fetchWithRetry(url)).json()).data;
  const latest = Object.fromEntries(["10-Year", "30-Year"].map((term) => [term, rows.find((row) => row.security_term === term)]));
  if (!latest["10-Year"] || !latest["30-Year"]) throw new Error("Treasury auction results incomplete");
  return latest;
}

/**
 * Treasury General Account, DAILY closing balance — official source.
 *
 * Replaces FRED WTREGEN, which republishes the same account as a Wednesday
 * weekly average. Three gains: daily instead of weekly, one concrete official
 * publisher instead of an aggregator, and no API key.
 *
 * The two series are NOT interchangeable: WTREGEN is a weekly average level,
 * this is an end-of-day level. Callers must not splice them into one history
 * without labelling the break (see the tga break note in update-daily-data).
 */
async function treasuryTgaDaily() {
  const url = "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/dts/operating_cash_balance"
    + "?filter=account_type:eq:Treasury%20General%20Account%20(TGA)%20Closing%20Balance"
    + "&sort=-record_date&page%5Bsize%5D=10";
  const payload = await (await fetchWithRetry(url)).json();
  // Fiscal Data returns numbers as strings, in millions of USD. Values may be
  // null for the most recent day, so filter before taking the head — never
  // treat a null as zero.
  const rows = (payload.data ?? [])
    .map((row) => ({ date: row.record_date, value: Number(row.open_today_bal) }))
    .filter((row) => Number.isFinite(row.value) && row.value > 0);
  if (rows.length < 2) throw new Error("Treasury TGA daily series returned fewer than 2 usable rows");
  const [latest, prior] = rows;
  if (latest.date <= prior.date) throw new Error("Treasury TGA daily series is not in descending date order");
  return {
    date: latest.date,
    // Millions -> billions to match the existing tga display convention.
    value: latest.value / 1_000,
    previous: prior.value / 1_000,
    source: { label: "U.S. Treasury Fiscal Data · DTS TGA 日终余额", url: "https://fiscaldata.treasury.gov/datasets/daily-treasury-statement/operating-cash-balance" },
  };
}

/**
 * 财政脉冲（MTS 月度收支）：Treasury Fiscal Data 的 mts_table_1 按月给出当月赤字/盈余。
 * 只取最新 record_date 那一批「本财年月份行」，跨财年不混合——财年切换会让月度口径断裂。
 */
async function fiscalPulse() {
  const url = "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/mts/mts_table_1"
    + "?sort=-record_date&page%5Bsize%5D=300";
  const payload = await (await fetchWithRetry(url)).json();
  const rows = payload.data ?? [];
  const latestRecord = rows[0]?.record_date;
  if (!latestRecord) throw new Error("MTS returned no rows");
  // 只取最新财年那批月份行：同一 record_date 下可能同时带两个财年的月份，混在一起会把去年 10-12 月算成今年
  const latestFy = rows.find((r) => r.record_date === latestRecord)?.record_fiscal_year;
  const MONTHS = { January:1, February:2, March:3, April:4, May:5, June:6, July:7, August:8, September:9, October:10, November:11, December:12 };
  const recMonth = Number(String(latestRecord).slice(5, 7));
  const recYear = Number(String(latestRecord).slice(0, 4));
  const pick = rows
    .filter((r) => r.record_date === latestRecord)
    .filter((r) => r.record_type_cd === 'MTH') // 只要月度行：SL 是财年累计/汇总行
    // seq 1.x 是「上年同期对照行」（值固定、跨月重复），2.x 才是当期——必须区分，否则每月出现两个值
    .filter((r) => String(r.sequence_number_cd || '').startsWith('2.'))
    .filter((r) => !latestFy || r.record_fiscal_year === latestFy)
    .map((r) => {
      const m = MONTHS[String(r.classification_desc ?? "").trim()];
      const amt = Number(r.current_month_dfct_sur_amt);
      if (!m || !String(r.current_month_dfct_sur_amt ?? "").match(/^-?\d+(\.\d+)?$/)) return null;
      // 财年从 10 月开始：record_month < 10 时，10-12 月属于上一年
      const year = (m >= 10 && recMonth < 10) ? recYear - 1 : recYear;
      // 财年顺序：10,11,12,1,...,9
      const order = (m - 10 + 12) % 12;
      return { month: `${year}-${String(m).padStart(2, "0")}`, order, deficitBn: amt / 1e9 };
    })
    .filter(Boolean)
    .sort((a, b) => a.order - b.order);
  if (!pick.length) throw new Error("MTS monthly deficit rows not parseable");
  const latest = pick.at(-1);
  const prior = pick.at(-2);
  return {
    asOf: latestRecord,
    fiscalYear: latestFy ?? null,
    months: pick.map((x) => ({ month: x.month, deficitBn: Math.round(x.deficitBn * 10) / 10 })),
    latestMonth: latest.month,
    latestDeficitBn: Math.round(latest.deficitBn * 10) / 10,
    momChangeBn: prior ? Math.round((latest.deficitBn - prior.deficitBn) * 10) / 10 : null,
    source: { label: "U.S. Treasury Fiscal Data · MTS Table 1（月度收支）", url: "https://fiscaldata.treasury.gov/datasets/monthly-treasury-statement/" },
    note: "赤字为正、盈余为负；按财年（10 月起）排序，跨财年不混合；MTS 月度数据通常滞后约 1 个月。",
  };
}

async function repoUsage() {
  const url = "https://markets.newyorkfed.org/api/rp/repo/all/results/lastTwoWeeks.json";
  const operations = (await (await fetchWithRetry(url)).json()).repo.operations;
  const date = operations[0]?.operationDate;
  const accepted = operations.filter((item) => item.operationDate === date).reduce((sum, item) => sum + Number(item.totalAmtAccepted || 0), 0);
  return { date, acceptedBn:accepted / 1_000_000_000 };
}

async function eiaDieselRetail() {
  const url = "https://api.eia.gov/v2/petroleum/pri/gnd/data/?api_key=DEMO_KEY&frequency=weekly&data[0]=value&facets[series][]=EMD_EPD2D_PTE_NUS_DPG&sort[0][column]=period&sort[0][direction]=desc&length=2";
  const rows = (await (await fetchWithRetry(url)).json()).response.data;
  if (rows.length < 2) throw new Error("EIA diesel retail series incomplete");
  return { date:rows[0].period, value:Number(rows[0].value), previous:Number(rows[1].value) };
}

/**
 * Cleveland Fed Inflation Nowcasting — daily estimates that lead the official
 * CPI/PCE releases. Two tables on the page: month-over-month and 12-month,
 * columns [Month, CPI, Core CPI, PCE, Core PCE, Updated MM/DD].
 * Empty cells mean the official number is already published for that month.
 */
async function clevelandNowcast() {
  const html = await (await fetchWithRetry("https://www.clevelandfed.org/indicators-and-data/inflation-nowcasting", { headers: { "user-agent": BROWSER_UA } }, 2)).text();
  const tables = [...html.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/g)].map((m) => m[1]);
  const parseRows = (table) => [...table.matchAll(/<tr><td>([\s\S]*?)<\/td>([\s\S]*?)<\/tr>/g)]
    .map((m) => [m[1], ...[...m[2].matchAll(/<td>([\s\S]*?)<\/td>/g)].map((c) => c[1])]
      .map((c) => c.replace(/<[^>]+>|\s+/g, " ").trim()));
  const monthly = parseRows(tables[0] ?? ""), yearly = parseRows(tables[1] ?? "");
  const pick = (rows, col) => rows.map((r) => r[col]).find((v) => v !== "");
  const monthLabel = monthly[0]?.[0] ?? "";
  const updated = monthly[0]?.[5] ?? "";
  if (!monthLabel || !updated) throw new Error("Cleveland nowcast tables missing");
  const dataDate = `${new Date().getFullYear()}-${updated.replace("/", "-")}`;
  return {
    cpiMom: Number(pick(monthly, 1)), cpiYoy: Number(pick(yearly, 1)),
    pceMom: Number(pick(monthly, 3)), pceYoy: Number(pick(yearly, 3)),
    monthLabel, dataDate,
  };
}

async function cboeVix() {  const response = await fetchWithRetry("https://cdn.cboe.com/api/global/us_indices/daily_prices/VIX_History.csv");
  const rows = (await response.text()).trim().split(/\r?\n/).slice(1).map((line) => line.split(","))
    .filter(([, , , , close]) => Number.isFinite(Number(close)))
    .map(([date, , , , close]) => {
      const [month, day, year] = date.split("/");
      return { date:`${year}-${month}-${day}`, value:Number(close) };
    });
  if (rows.length < 2) throw new Error("CBOE VIX history parse failed");
  return { ...rows.at(-1), previous:rows.at(-2).value, rows, source:{ label:"Cboe VIX daily close", url:"https://www.cboe.com/tradable_products/vix/vix_historical_data/" } };
}

async function proxyFundsRate() {
  const response = await fetchWithRetry("https://www.frbsf.org/wp-content/uploads/proxy-funds-rate-chart1-data.csv", {
    headers: { "user-agent": "Mozilla/5.0" },
  });
  const rows = (await response.text()).trim().split(/\r?\n/).slice(1)
    .map((line) => line.split(","))
    .filter(([, effr, proxy]) => Number.isFinite(Number(effr)) && Number.isFinite(Number(proxy)))
    .map(([date, effr, proxy]) => ({ date, effr: Number(effr), proxy: Number(proxy) }));
  if (rows.length < 2) throw new Error("FRBSF proxy funds rate CSV parse failed");
  return { ...rows.at(-1), previous: rows.at(-2) };
}

async function lmeTin() {
  const response = await fetchWithRetry("https://www.westmetall.com/en/markdaten.php?action=table&field=LME_Sn_cash", { headers: { "user-agent": "Mozilla/5.0" } });
  const text = await response.text();
  const matches = [...text.matchAll(/(\d{2})\.\s*([A-Za-z]+)\s*(\d{4})[\s\S]{0,180}?([\d,]+\.\d{2})[\s\S]{0,80}?([\d,]+\.\d{2})/g)];
  if (matches.length < 2) throw new Error("LME tin table parse failed");
  const month = { January:1, February:2, March:3, April:4, May:5, June:6, July:7, August:8, September:9, October:10, November:11, December:12 };
  const rows = matches.slice(0, 2).map((match) => ({ date: `${match[3]}-${String(month[match[2]]).padStart(2, "0")}-${match[1]}`, value: Number(match[5].replaceAll(",", "")) }));
  return { value: rows[0].value, previous: rows[1].value, date: rows[0].date };
}

function oldInstrument(id) {
  return snapshot.marketGroups?.flatMap((group) => group.instruments).find((item) => item.id === id);
}

/**
 * Percentage move over the last `offset` trading days, derived from the daily
 * close series. Returns null when the series is too short, so the UI shows a
 * missing value instead of a fabricated one.
 */
function moveOver(rows, offset, transform = (value) => value) {
  if (!Array.isArray(rows) || rows.length <= offset) return null;
  const latest = rows.at(-1)?.value;
  const base = rows.at(-1 - offset)?.value;
  if (!Number.isFinite(latest) || !Number.isFinite(base)) return null;
  const value = transform(latest);
  const previous = transform(base);
  return previous !== 0 ? ((value - previous) / previous) * 100 : null;
}

/** Basis-point move over the last `offset` observations of a rate series. */
function bpOver(rows, offset) {
  if (!Array.isArray(rows) || rows.length <= offset) return null;
  const latest = rows.at(-1)?.value;
  const base = rows.at(-1 - offset)?.value;
  if (!Number.isFinite(latest) || !Number.isFinite(base)) return null;
  return (latest - base) * 100;
}

/** Weekly (5 trading days) and monthly (20 trading days) move pair. */
function horizonMoves({ rows, offsetRows, unit }) {
  if (unit === "bp") {
    return {
      pctChange5d: bpOver(offsetRows ?? rows, 5),
      pctChange20d: bpOver(offsetRows ?? rows, 20),
    };
  }
  return {
    pctChange5d: moveOver(rows, 5),
    pctChange20d: moveOver(rows, 20),
  };
}

function moveLabels({ pctChange5d, pctChange20d, unit }) {
  // C1: bp moves are integers with 持平 for zero — no more "0.0bp" residue in prose.
  if (unit === "bp") return { change5d: bpMove(pctChange5d), change20d: bpMove(pctChange20d) };
  return {
    change5d: signed(pctChange5d, 2, "%"),
    change20d: signed(pctChange20d, 2, "%"),
  };
}

/**
 * Open-interest prism (audit P3-2). Price direction alone cannot separate new
 * positioning from position closing — both move the price. Combining price and
 * open interest yields four distinct regimes. Only futures carry position data
 * (Futu `future_ex_data.position`), so this returns null for everything else
 * rather than guessing a direction from price alone.
 */
function openInterestRead(value, previous, data) {
  const oi = data?.openInterest, oiChg = data?.openInterestChange;
  if (!Number.isFinite(oi) || !Number.isFinite(oiChg) || !Number.isFinite(previous)) return null;
  const flat = oiChg === 0;
  const priceUp = value > previous;
  const regime = flat ? '持仓基本持平，价格变动由存量头寸推动，不构成新增资金证据'
    : priceUp && oiChg > 0 ? '价格与持仓同增，属新增资金推动，趋势可信度较高'
    : priceUp && oiChg < 0 ? '价格上涨但持仓减少，多为空头回补，缺乏新增买盘，趋势持续性弱'
    : !priceUp && oiChg > 0 ? '价格下跌且持仓增加，属新增空头建仓，下行压力有资金支持'
    : '价格下跌且持仓减少，多为多头平仓离场，而非新空进场';
  return {
    openInterest: oi,
    openInterestChange: oiChg,
    regime,
    text: `${regime}（持仓 ${oi.toLocaleString("en-US")}，变动 ${oiChg > 0 ? "+" : ""}${oiChg.toLocaleString("en-US")}）`,
  };
}

function makeInstrument(config, data) {
  const [id, name, symbol, group, digits, interpretation] = config;
  if (!data) {
    const prior = oldInstrument(id);
    if (prior) return { ...prior, status:"stale",lastAttemptAt:new Date().toISOString(),lastAttemptStatus:"failed" };
    return { id, name, symbol, value: null, displayValue: "未读取", previous: null, change: "—", pctChange: null, change5d: "—", change20d: "—", pctChange5d: null, pctChange20d: null, dataDate: "未读取", status: "missing", source: sources.yahoo(symbol), interpretation };
  }
  const prior=oldInstrument(id);
  // A lower-priority fallback quote must not block the primary source for the
  // same session. Realtime feeds used to be stamped with the wall-clock date,
  // which made Friday's close look older than a "today"-stamped fallback and
  // locked the instrument into lastAttemptStatus=failed while still showing the
  // fallback's value — a false health alarm on data that was present and
  // current. The stamping bug is fixed at the source; this keeps an already
  // retained fallback value from perpetuating it.
  const priorFromFallback = /国内实时行情|Investing\.com|global-rates/.test(prior?.source?.label ?? '');
  const incomingIsPrimary = !data.source || /^Yahoo Finance/.test(data.source.label ?? '');
  if(prior?.dataDate && data.date < prior.dataDate.slice(0,10) && !(priorFromFallback && incomingIsPrimary))return {...prior,lastAttemptAt:new Date().toISOString(),lastAttemptStatus:'failed',lastError:'Source observation older than retained value'};
  const implied = id === "sofr3m" && !data.directRate;
  const value = implied ? 100 - data.value : data.value;
  const previous = implied && Number.isFinite(data.previous) ? 100 - data.previous : data.previous;
  const pctChange = Number.isFinite(previous) && previous !== 0 ? ((value - previous) / previous) * 100 : null;
  const unitPrefix = group === "commodities" || id === "lmeTin" ? "$" : "";
  // The SR3 future price moves inversely to the implied rate, so convert the
  // series to implied rates first and express horizon moves in basis points.
  // A directRate fallback (CME Term SOFR) skips the inversion: values are
  // already rates and are still labelled in basis points for moves.
  const series = implied && Array.isArray(data.rows) ? data.rows.map((row) => ({ ...row, value: 100 - row.value })) : data.rows;
  const unit = implied || id === "sofr3m" || id === "ois1y" ? "bp" : "%";
  const { pctChange5d, pctChange20d } = horizonMoves({ rows: series, unit });
  const { change5d, change20d } = moveLabels({ pctChange5d, pctChange20d, unit });
  return { id, name, symbol, quoteBasis: data.directRate ? (id === "ois1y" ? "回退口径：12M Term SOFR（与 1Y OIS 掉期固定端存在基差，仅供参考）" : "即期 CME Term SOFR 口径（SR3=F 期货隐含报价不可用时的回退，与期货隐含含义不同）") : symbol.endsWith("=F") ? "连续期货；合约月份未核验，换月可能影响比较" : undefined, lastAttemptAt:new Date().toISOString(),lastSuccessAt:new Date().toISOString(),lastAttemptStatus:"updated",value, displayValue: id === "sofr3m" || id === "ois1y" ? `${value.toFixed(digits)}%` : price(value, digits, unitPrefix), previous, change: implied || id === "sofr3m" || id === "ois1y" ? bpMove((value-previous)*100) : signed(pctChange), pctChange, change5d, change20d, pctChange5d, pctChange20d, dataDate: data.date, status: "fresh", source: data.source ?? sources.yahoo(symbol), interpretation: resolveInterpretation(id, interpretation, data), openInterestRead: openInterestRead(value, previous, data) };
}

let yahooBySymbol;
try {
  yahooBySymbol = await yahooBatch([...yahooConfig.map((config) => config[2]), "^MOVE"]);
} catch (error) {
  console.warn(`Yahoo batch retained prior values: ${error.message}`);
  yahooBySymbol = new Map([...yahooConfig.map((config) => config[2]), "^MOVE"].map((symbol) => [symbol, null]));
}

/**
 * Domestic-source fallback for the Yahoo symbols that keep failing from
 * CN networks. Eastmoney push2 for A-share index / FX / WTI, Tencent gtimg for
 * the Hang Seng Tech index. Real-time fields only (latest + prior close), so
 * rows stay empty and horizon moves stay null by design — never estimated.
 */
async function cnQuote(code, { market = "sina", scale = 1 } = {}) {
  const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
  // Realtime feeds stamp the quote with the SESSION date, not the wall-clock
  // date. Using today's date made a realtime fallback look newer than Yahoo's
  // last close (2026-09-21 vs 2026-09-18), so the next run's "observation older
  // than retained value" guard rejected the Yahoo close and marked the
  // instrument failed while keeping the realtime value — a ratchet that also
  // raised a false health alarm on data that was present and current.
  const today = new Date().toLocaleString("sv-SE", { timeZone: "Asia/Shanghai" }).slice(0, 10);
  // The stamp is the quote's own session date. scripts/quote-date.mjs owns the
  // per-market field/format matrix and the "never fall back to today" rule.
  const sessionDate = (text) => quoteSessionDate(text, today);
  if (market === "sina") {
    // Sina realtime: GBK body. Overseas futures (hf_*): field 0=latest,
    // 7=prior settle, 12=session date. FX/global indices (fx_s*, DINIW):
    // field 1=latest, 5=prior close; session date at 17 (fx_*) / 10 (DINIW)
    // — reading field 12 there yielded undefined and silently stamped today.
    const url = `https://hq.sinajs.cn/list=${encodeURIComponent(code)}`;
    const buffer = await (await fetchWithRetry(url, { headers: { "user-agent": UA, "referer": "https://finance.sina.com.cn/" } }, 2)).arrayBuffer();
    const fields = new TextDecoder("gbk").decode(buffer).match(/="([^"]*)"/)?.[1]?.split(",") ?? [];
    const isFx = code.startsWith("fx_") || code.startsWith("DINI");
    const stampField = code.startsWith("fx_") ? 17 : code.startsWith("DINI") ? 10 : 12;
    const latest = Number(fields[isFx ? 1 : 0]), prior = Number(fields[isFx ? 5 : 7]);
    if (!Number.isFinite(latest) || !Number.isFinite(prior)) throw new Error(`Sina ${code} quote incomplete`);
    return { date: sessionDate(fields[stampField]), value: latest / scale, previous: prior / scale, rows: [] };
  }
  // Tencent: GBK body, "~"-separated fields: 3=latest, 4=prior close,
  // 30=session stamp — "YYYYMMDDHHMMSS" on SH, "YYYY/MM/DD HH:MM:SS" on HK.
  const url = `https://qt.gtimg.cn/q=${encodeURIComponent(code)}`;
  const buffer = await (await fetchWithRetry(url, { headers: { "user-agent": UA, "referer": "https://gu.qq.com/" } }, 2)).arrayBuffer();
  const fields = new TextDecoder("gbk").decode(buffer).match(/="([^"]*)"/)?.[1]?.split("~") ?? [];
  if (!Number.isFinite(Number(fields[3])) || !Number.isFinite(Number(fields[4]))) throw new Error(`Tencent ${code} quote incomplete`);
  return { date: sessionDate(fields[30]), value: Number(fields[3]) / scale, previous: Number(fields[4]) / scale, rows: [] };
}

// Diagnose short histories: weekly (5 sessions) and monthly (20 sessions)
// horizon moves stay null when the source returns fewer observations.
for (const [symbol, item] of yahooBySymbol) {
  if (item && Array.isArray(item.rows) && item.rows.length < 21) console.warn(`Yahoo ${symbol} returned ${item.rows.length} sessions; horizon moves unavailable`);
}
const yahooResults = new Map(yahooConfig.map((config) => [config[0], yahooBySymbol.get(config[2])]));
yahooResults.set("move", yahooBySymbol.get("^MOVE"));
for (const [id, data] of Object.entries(localMarketSnapshot?.instruments ?? {})) yahooResults.set(id, { ...data, source:localMarketSnapshot.source });
// Domestic-source fallback for Yahoo symbols that keep failing from CN
// networks. Yahoo now rejects scripted clients outright (403), so these are
// primary during such outages. Realtime fields only (latest + prior
// close/settle); rows stay empty so horizon moves stay null by design.
// NOTE: COMEX copper is quoted in cents/lb by Sina (hf_HG), scaled by 100.
const CN_FALLBACKS = [
  ["gold", async () => await cnQuote("hf_GC"), "sina COMEX黄金"],
  ["silver", async () => await cnQuote("hf_SI"), "sina COMEX白银"],
  ["copper", async () => await cnQuote("hf_HG", { scale: 100 }), "sina COMEX铜"],
  ["brent", async () => await cnQuote("hf_OIL"), "sina 布伦特原油"],
  ["dxy", async () => await cnQuote("DINIW"), "sina 美元指数"],
  ["usdjpy", async () => await cnQuote("fx_susdjpy"), "sina USDJPY"],
  ["usdcnh", async () => await cnQuote("fx_susdcnh"), "sina USDCNH"],
];
for (const [id, loader, label, sourceObj] of CN_FALLBACKS) {
  if (yahooResults.get(id)) continue;
  try {
    const data = await loader();
    yahooResults.set(id, { ...data, source: sourceObj ?? { label: `国内实时行情（${label}）`, url: "https://finance.sina.com.cn/futuremarket/" } });
    console.warn(`Yahoo ${id} failed; used ${label} realtime fallback for ${data.date}`);
  } catch (error) {
    console.warn(`${label} fallback failed: ${error.message}`);
  }
}
// MOVE index: Investing.com page as the non-Yahoo fallback.
if (!yahooResults.get("move")) {
  try {
    const data = await investingIndex("indices/ice-bofaml-move");
    yahooResults.set("move", { ...data, source: { label: "ICE BofA MOVE (Investing.com)", url: "https://www.investing.com/indices/ice-bofaml-move" } });
    console.warn(`Yahoo ^MOVE failed; used investing MOVE realtime fallback for ${data.date}`);
  } catch (error) {
    console.warn(`investing MOVE fallback failed: ${error.message}`);
  }
}
// 1Y OIS: primary source is the Investing 1-year swap page (user-confirmed
// 4.675 quoting); global-rates 12M Term SOFR is the fallback with a basis note.
if (!yahooResults.get("ois1y")) {
  try {
    const data = await investingIndex("rates-bonds/usd-1-year-interest-rate-swap");
    yahooResults.set("ois1y", { ...data, source: { label: "USD 1Y Interest Rate Swap (Investing.com)", url: "https://www.investing.com/rates-bonds/usd-1-year-interest-rate-swap" } });
    console.warn(`Yahoo ois1y failed; used investing 1Y swap realtime fallback for ${data.date}`);
  } catch (error) {
    console.warn(`investing 1Y swap fallback failed: ${error.message}`);
    try {
      const t12 = await globalRatesTermSofr("4/term-sofr-interest-12-months", "12M");
      yahooResults.set("ois1y", { ...t12, directRate: true, source: { label: "CME Term SOFR 12M (global-rates.com) — 1Y OIS 代理，口径有差异", url: "https://www.global-rates.com/en/interest-rates/cme-term-sofr/4/term-sofr-interest-12-months/" } });
      console.warn("investing 1Y swap also failed; used global-rates 12M Term SOFR proxy");
    } catch (error2) {
      console.warn(`12M Term SOFR fallback failed: ${error2.message}`);
    }
  }
}
// Optional Futu quote snapshot. It sits AFTER the Yahoo/CN/Investing attempts
// on purpose: those are the proven primary paths on this network (Yahoo is
// TLS-blocked from CN, which is why the CN realtime feeds exist). Futu only
// fills gaps for mappings that were individually verified — see
// config/futu-symbols.json. Every accepted row passed a name-identity check,
// because `US.MOVE` resolves to a stock ("Corvex") rather than the MOVE index
// and would otherwise be written as fresh data.
try {
  const rawFutu = loadFutuSnapshot();
  if (rawFutu) {
    const futuMappings = JSON.parse(await readFile(new URL("../config/futu-symbols.json", import.meta.url), "utf8"))
      .mappings.filter((mapping) => mapping.expectName);
    const parsedFutu = parseFutuSnapshot(rawFutu, futuMappings);
    const applied = applyFutuQuotes(yahooResults, parsedFutu);
    console.warn(`Futu snapshot: applied ${applied}/${futuMappings.length}, rejected ${parsedFutu.rejected.length}`);
  }
} catch (error) {
  console.warn(`Futu snapshot ignored: ${error.message}`);
}
const fredIds = [
  "DGS2", "DGS10", "DGS30", "DFII10", "T10YIE", "SOFR", "IORB", "EFFR",
  "RRPONTSYD", "VIXCLS", "BAMLH0A0HYM2", "BAMLH0A3HYC", "BAMLC0A4CBBB", "DCOILWTICO",
  "WALCL", "WRESBAL", "WTREGEN", "THREEFYTP10", "TOTBKCR", "ECBDFR", "CCSA",
  "DFEDTARU", "IRSTCI01JPM156N", "IRSTCI01CAM156N",
  // 高盛三大指数的免费等价物（只观察，不进 scorecard）
  "NFCI", "NFCIRISK", "NFCICREDIT", "WEI",
  // 信用阶梯补全：BB / B 两档 + HY 有效收益率（日度）
  "BAMLH0A1HYBB", "BAMLH0A2HYB", "BAMLH0A0HYM2EY",
  // 信用供给：商业票据余额（周）+ 银行 C&I 贷款标准（季）
  "COMPOUT", "DRBLACBS",
];
// Per-series tolerance: one unreachable series must not wipe out the whole
// FRED batch (the old all-or-nothing Promise.all turned a single timeout into
// 6+ stale indicators at once). Failed entries are stored as null and every
// consumer guards with fget()/null checks.
const fredResults = new Map(await Promise.all(fredIds.map(async (id) => {
  try {
    return [id, await fred(id)];
  } catch (error) {
    console.warn(`FRED ${id} unavailable after retries: ${error.message}`);
    return [id, null];
  }
})));
function fget(id) {
  const value = fredResults.get(id);
  if (!value) throw new Error(`FRED ${id} unavailable`);
  return value;
}
let treasury = null;
try { treasury = await treasuryCurves(); } catch (error) { console.warn(`Treasury curves fell back to FRED: ${error.message}`); }
let vixData = null;
try { vixData = await cboeVix(); } catch (error) { console.warn(`CBOE VIX fell back to FRED: ${error.message}`); }
let proxyData = null;
try { proxyData = await proxyFundsRate(); } catch (error) { console.warn(error.message); }
// Treasury auctions_query 自 2026-08 起不再返回新记录（10Y/30Y 最新仅到 08-12/08-13），
// 源头停更即停用：挂着两个月前的拍卖值参与长端供给判断，比没有更危险。
const auctionData = null;
let repoData = null;
try { repoData = await repoUsage(); } catch (error) { console.warn(error.message); }
let dieselData = null;
try { dieselData = await eiaDieselRetail(); } catch (error) { console.warn(error.message); }

let tinData = null;
try { tinData = await lmeTin(); } catch (error) { console.warn(error.message); }

const instruments = yahooConfig.map((config) => makeInstrument(config, yahooResults.get(config[0])));
// Westmetall only exposes the last two LME sessions, so weekly and monthly
// moves stay null rather than being estimated from an unrelated series.
const tin = tinData ? {
  id: "lmeTin", name: "伦敦锡 3M", symbol: "LME Tin 3M", value: tinData.value, displayValue: price(tinData.value, 0, "$"), previous: tinData.previous,
  change: signed(((tinData.value - tinData.previous) / tinData.previous) * 100), pctChange: ((tinData.value - tinData.previous) / tinData.previous) * 100,
  change5d: "—", change20d: "—", pctChange5d: null, pctChange20d: null,
  dataDate: tinData.date, status: "fresh", source: { label: "Westmetall / LME delayed data", url: "https://www.westmetall.com/en/markdaten.php?action=table&field=LME_Sn_cash" },
  interpretation: "锡价方向需与亚洲科技、库存和现货升贴水共同验证；该源只有最近两个交易日，不计算周与月变动。",
} : oldInstrument("lmeTin") ? { ...oldInstrument("lmeTin"), status:"stale" } : null;

const fredFallback = (id) => { try { return { ...fget(id), source: sources.fred(id) }; } catch (error) { console.warn(error.message); return null; } };
const officialDgs2 = treasury?.ust2 ?? fredFallback("DGS2");
const officialDgs10 = treasury?.ust10 ?? fredFallback("DGS10");
const officialDgs30 = treasury?.ust30 ?? fredFallback("DGS30");
const officialTips10 = treasury?.tips10 ?? fredFallback("DFII10");
const dgs2 = localMarketSnapshot?.rates?.ust2 ? { ...localMarketSnapshot.rates.ust2, source:localMarketSnapshot.source } : officialDgs2;
const dgs10 = localMarketSnapshot?.rates?.ust10 ? { ...localMarketSnapshot.rates.ust10, source:localMarketSnapshot.source } : officialDgs10;
const rateItems = [
  { id:"ust2", name:"美国 2Y 国债利率", symbol:"US 2Y", data:dgs2, interpretation:dgs2.value > dgs2.previous ? "短端上升表示近端政策预期偏紧。" : "短端回落表示近端政策预期边际转松。" },
  { id:"ust10", name:"美国 10Y 国债利率", symbol:"US 10Y", data:dgs10, interpretation:dgs10.value > dgs10.previous ? "长端上升增加资产贴现压力，需区分增长、通胀与期限溢价驱动。" : "长端回落缓解贴现压力，但需观察是否来自增长担忧。" },
].map(({ id, name, symbol, data, interpretation }) => {
  const rateMoves = horizonMoves({ rows: data.rows, unit:"bp" });
  const rateLabels = moveLabels({ ...rateMoves, unit:"bp" });
  return { id, name, symbol, value:data.value, displayValue:price(data.value,3)+"%", previous:data.previous, change:bpMove((data.value-data.previous)*100), pctChange:((data.value-data.previous)/data.previous)*100, ...rateLabels, ...rateMoves, dataDate:data.date, status:"fresh", source:data.source, interpretation };
});

// 3M SOFR 已停止跟踪（口径为即期 Term SOFR，不是期货隐含）：利率序列只保留 2Y / 10Y / 1Y OIS
// 锚点必须是 instruments 里已存在的品种：原先锚 sofr3m（来自 yahooConfig），它退役后改锚 ust2 会
// 永远落空（ust2 只存在于 rateItems，尚未进 instruments），导致 2Y/10Y 从未插入。改锚汇率组首项 dxy。
if (rateItems.length) {
  const anchor = instruments.findIndex((candidate) => candidate.id === "dxy");
  if (anchor >= 0) instruments.splice(anchor, 0, ...rateItems);
  else instruments.push(...rateItems);
}
if (tin) instruments.splice(instruments.findIndex((item) => item.id === "dxy"), 0, tin);

const byId = Object.fromEntries(instruments.map((item) => [item.id, item]));
const brentHold = Math.floor(byId.brent.value / 5) * 5;
const brentFailure = byId.brent.previous.toFixed(0);
const tinHold = Math.floor(byId.lmeTin.value / 1_000) * 1_000;
const commodityOpportunity = {
  gold: `机会：金价${byId.gold.pctChange > 0 ? "走强" : "回落"}，若实际利率下行且 DXY 不走强，趋势质量才会提升。反证：参照结构化反证检查；旧2.40%阈值需审定有效期。`,
  silver: `机会：白银${byId.silver.pctChange > 0 ? "走强" : "回落"}，仍需黄金、工业金属和风险偏好共同确认。反证：金银背离，或科技与工业金属转跌。`,
  brent: `机会：守住 ${brentHold} 美元且库存下降或近月升水扩大。反证：跌回 ${brentFailure} 美元下方并伴随库存累积。`,
  lmeTin: `机会：守住 ${tinHold.toLocaleString("en-US")} 美元并与库存下降共振。反证：库存回升且亚洲科技转弱。`,
};
for (const item of instruments) if (commodityOpportunity[item.id]) item.opportunity = commodityOpportunity[item.id];

snapshot.marketGroups = [
  { id:"commodities", name:"商品市场", instruments:instruments.filter((item) => ["gold","silver","brent","lmeTin","copper"].includes(item.id)) },
  { id:"rates", name:"债券与利率", instruments:instruments.filter((item) => ["ust2","ust10","sofr3m","ois1y"].includes(item.id)) },
  { id:"fx", name:"汇率", instruments:instruments.filter((item) => ["dxy","usdjpy","usdcnh"].includes(item.id)) },
];

snapshot.asOf = new Date().toLocaleString("sv-SE", { timeZone:"Asia/Shanghai" }).replace(" ", "T") + "+08:00";
if (previousSnapshotDate !== snapshot.asOf.slice(0, 10)) snapshot.comparisonDate = previousSnapshotDate;
const average = (ids) => {
  const vals = ids.map((id) => byId[id]?.pctChange).filter((v) => Number.isFinite(v));
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
};
// 2026-12-07：权益指数（SPX/NDX/SOXX/科创50/恒科/KOSPI）已彻底移除，
// 市场强弱改为「商品内部三分组」——观澜只负责周月尺度的宏观定价，日频权益看美股站。
const groupMoves = [
  { name:"贵金属", score:average(["gold", "silver"]) },
  { name:"能源", score:average(["brent", "wti"]) },
  { name:"工业金属", score:average(["copper", "lmeTin"]) },
].sort((a, b) => b.score - a.score);
const leader = groupMoves[0], laggard = groupMoves.at(-1);
if (byId.lmeTin) {
  // 权益移除后，锡的对照物从「亚洲科技」改为「铜」——同为工业金属，需求信号可比。
  const copperMove = byId.copper?.pctChange ?? 0;
  const sameDirection = Math.sign(byId.lmeTin.pctChange ?? 0) === Math.sign(copperMove);
  byId.lmeTin.interpretation = `${sameDirection
    ? "锡与铜同向，工业金属需求信号一致"
    : "锡与铜背离，当前更偏供给或品种自身驱动"}；仍需库存和现货升贴水确认，该源只有最近两个交易日，不计算周与月变动。`;
}
const twoYearMove = dgs2.value - dgs2.previous;
const tenYearMove = dgs10.value - dgs10.previous;
const curveMoveBp = (tenYearMove - twoYearMove) * 100;
const ratesState = dgs2.date!==dgs10.date ? "利率日期不一致，曲线变化待核验" : `2Y ${bpMove(twoYearMove*100)}、10Y ${bpMove(tenYearMove*100)}，${curveDescription(twoYearMove,tenYearMove)}`;
// Weekly/monthly view: only cite instruments whose source really provides
// history; missing horizons are skipped, never estimated.
const horizonDetail = () => {
  const parts = ["copper", "gold", "silver", "brent", "dxy", "usdjpy", "ust2", "ust10"]
    .filter((id) => byId[id]?.pctChange5d !== null && byId[id]?.pctChange5d !== undefined && byId[id]?.pctChange20d !== null && byId[id]?.pctChange20d !== undefined)
    .map((id) => `${byId[id].name} 周${byId[id].change5d}、月${byId[id].change20d}`);
  return `${parts.join("；")}。日变动更多是噪音，方向与持续性按周和月确认；科创50、恒生科技、USDCNH、3M SOFR 隐含利率与伦敦锡的源不提供可用历史，不做周月外推。`;
};
// 强弱结论必须带窗口与截止日：审计 P1-7 指出旧文案把「日变化」写成了无限定语的「领涨/走弱」，
// 而各品种的价格截止时间不同（美股上一交易日 / 亚洲与商品当日盘中）。这里显式标注口径。
{
  const asOfDate = byId.gold?.dataDate || snapshot.asOf.slice(0, 10);
  const windowNote = `（日变化，行情截至 ${asOfDate}；COMEX 与 BRN 为最近收盘，国内时段刷新可能含盘中）`;
  snapshot.mainConflict = `${leader.name}领涨、${laggard.name}${laggard.score < 0 ? "走弱" : "相对落后"}${windowNote}，但${ratesState}`;
}
snapshot.summary = `商品内部：${groupMoves.map((g) => `${g.name} ${signed(g.score)}`).join("、")}。黄金 ${byId.gold.change}、白银 ${byId.silver.change}、COMEX 铜 ${byId.copper.change}、Brent ${byId.brent.change}。美国 2Y ${rateItems[0].change} 至 ${rateItems[0].displayValue}，10Y ${rateItems[1].change} 至 ${rateItems[1].displayValue}；DXY ${byId.dxy.change}。上述均为日变化，各品种价格截止时间不同，不构成同一收盘窗口的横截面排序。同时${ratesState}。权益与汇率水位见美股站，本页只做宏观定价。`;
const marketRegime = `${leader.name}强 · ${laggard.name}${laggard.score < 0 ? "弱" : "落后"} · ${ratesState}`;
snapshot.regime = marketRegime; // 两段式合成在 scorecard 落盘前覆写为「合成结果 + 市场结果」
snapshot.keyChanges = [
  { title:`${leader.name}领涨，${laggard.name}落后`, detail:`贵金属 ${signed(average(["gold", "silver"]))}、能源 ${signed(average(["brent", "wti"]))}、工业金属 ${signed(average(["copper", "lmeTin"]))}；三类不可归为同一需求信号。`, tone:"loose" },
  { title:"商品方向分化，驱动需要拆分", detail:`黄金 ${byId.gold.change}、白银 ${byId.silver.change}、Brent ${byId.brent.change}、伦敦锡 ${byId.lmeTin.change}；贵金属、能源和工业金属不可归为同一需求信号。`, tone:"warning" },
  { title:ratesState, detail:`2Y ${rateItems[0].change} 至 ${rateItems[0].displayValue}，10Y ${rateItems[1].change} 至 ${rateItems[1].displayValue}，10Y TIPS 最新 ${officialTips10.value.toFixed(2)}%。`, tone:"tight" },
  { title:"周度与月度视角：宏观变化看周期", detail:horizonDetail(), tone:"warning" },
];
snapshot.crossAssetRelations = [
  { title:"金银 vs 美元/实际利率", evidence:`黄金 ${byId.gold.change}、白银 ${byId.silver.change}，DXY ${byId.dxy.change}；10Y TIPS ${bpMove((officialTips10.value-officialTips10.previous)*100)} 至 ${officialTips10.value.toFixed(2)}%。`, implication:average(["gold", "silver"]) > 0 && officialTips10.value > officialTips10.previous ? "金银在实际利率上行背景下仍走强，不能只用利率解释，需继续验证通胀、避险和持仓驱动。" : "金银方向与美元、实际利率是否一致，决定行情更偏宏观驱动还是品种自身驱动。" },
  { title:"工业金属 vs 贵金属", evidence:`COMEX 铜 ${byId.copper.change}、伦敦锡 ${byId.lmeTin?.change ?? "—"}；黄金 ${byId.gold.change}、白银 ${byId.silver.change}。`, implication:"工业金属代表需求侧、贵金属代表货币与避险侧；两者同涨才说明是流动性驱动，仅贵金属强则更可能是避险或实际利率下行。" },
  { title:"利率曲线 vs 风险资产", evidence:`2Y ${rateItems[0].change}、10Y ${rateItems[1].change}，10Y TIPS ${byId.tips10?.displayValue ?? "—"}。`, implication:"风险资产内部明显分化，利率上行也不支持把局部上涨归因于降息或全面宽松。" },
];

// 金融条件与实时活动（观察项，不进 scorecard）
//   NFCI ≈ 高盛 GS FCI 的公开等价物：芝加哥联储全国金融条件指数，周频，0 = 历史平均，负 = 宽松。
//   WEI  ≈ 高盛 GS CAI 的公开等价物：纽约联储周度经济指数，按年化增速理解。
// 两者都只用于观察与交叉验证，不参与六维评分——WEI 与 GDPNow 测同一件事，进评分会重复计权。
{
  const obs = [
    {
      id: "nfci", name: "金融条件指数（NFCI）", fredId: "NFCI",
      frequencyKey: "weekly", frequencyLabel: "周频",
      fmt: (v) => v.toFixed(3),
      interpretation: "芝加哥联储全国金融条件指数：0 = 历史平均，负值 = 金融条件宽松，正值 = 偏紧。" +
        "与高盛 GS FCI 同向，但口径、分项权重与标准化方式不同，不能换算或直接比较数值。",
    },
    {
      id: "wei", name: "周度经济指数（WEI）", fredId: "WEI",
      frequencyKey: "weekly", frequencyLabel: "周频",
      fmt: (v) => v.toFixed(2) + "%",
      interpretation: "纽约联储周度经济指数，按年化增速理解，覆盖硬数据为主。" +
        "它与 GDPNow 测的是同一件事（实时活动），一个周频、一个季度 nowcast，不要当成两个独立证据。",
    },
  ];
  for (const spec of obs) {
    const row = fredResults.get(spec.fredId);
    if (!row || !Number.isFinite(row.value)) {
      console.warn(`Observation ${spec.fredId} unavailable; skipped`);
      continue;
    }
    const idx = snapshot.indicators.findIndex((x) => x.id === spec.id);
    const item = {
      id: spec.id,
      name: spec.name,
      symbol: spec.fredId,
      value: row.value,
      displayValue: spec.fmt(row.value),
      previous: Number.isFinite(row.previous) ? row.previous : null,
      change: Number.isFinite(row.previous) ? `${row.value > row.previous ? "+" : ""}${(row.value - row.previous).toFixed(3)}` : "—",
      dataDate: String(row.date ?? ""),
      status: "fresh",
      source: sources.fred(spec.fredId),
      interpretation: spec.interpretation,
      observationOnly: true, // 标记：不进评分
      // 审计 MW-004：这两个是周频序列，健康检查若按日频预算（4 天）会天天报 stale。
      frequencyKey: spec.frequencyKey,
      frequency: spec.frequencyLabel,
    };
    if (idx >= 0) snapshot.indicators[idx] = item;
    else snapshot.indicators.push(item);
  }
  const nfci = snapshot.indicators.find((x) => x.id === "nfci");
  const risk = fredResults.get("NFCIRISK");
  const credit = fredResults.get("NFCICREDIT");
  if (nfci && risk && credit) {
    nfci.components = {
      risk: Number(risk.value),
      credit: Number(credit.value),
      note: "风险与信用两个子指数；杠杆子指数在 FRED 已停更，不展示。",
    };
  }
  // 交叉验证：NFCI 周变化（+ = 收紧）与 HY OAS 5 日变化（+bp = 走阔）是否同向
  // 同向收紧 = 股票端压力已传到信用端；同向放松 = 两端同步改善；
  // 背离则说明压力/改善还停在单一市场，不能据此升级为系统性判断。
  if (nfci && Number.isFinite(nfci.value) && Number.isFinite(nfci.previous)) {
    const dNfci = nfci.value - nfci.previous;
    const hyItem = snapshot.indicators.find((x) => x.id === "hy");
    const hy5 = hyItem?.change5d;
    if (Number.isFinite(hy5)) {
      const sign = (x) => (x > 0 ? 1 : x < 0 ? -1 : 0);
      const nfciDir = sign(dNfci), hyDir = sign(hy5);
      const fmtNfci = `${dNfci > 0 ? "+" : ""}${dNfci.toFixed(3)}`;
      const fmtHy = `${hy5 > 0 ? "+" : ""}${hy5}bp`;
      let verdict;
      if (nfciDir === hyDir) {
        verdict = nfciDir > 0
          ? "同向收紧：股票端压力已传到信用端，可升级为信用条件观察"
          : nfciDir < 0
            ? "同向放松：金融条件与信用利差同步改善"
            : "两端基本持平";
      } else if (nfciDir > 0 && hyDir < 0) {
        verdict = "背离：金融条件收紧但信用利差未走阔，压力仍集中在股票与估值端";
      } else if (nfciDir < 0 && hyDir > 0) {
        verdict = "背离：信用利差走阔但综合金融条件仍在放松，需查是否单一行业事件";
      } else {
        verdict = "一端持平，方向未确认";
      }
      // 两个源的数据日不同步时，「背离」可能只是滞后：NFCI 是周频（通常滞后 1 周），
      // HY 是日频。必须把数据日摆出来，否则会把时间差误读成结构性分歧。
      const lagDays = Math.abs(
        (Date.parse(String(nfci.dataDate)) || 0) - (Date.parse(String(hyItem?.dataDate)) || 0)
      ) / 86_400_000;
      const lagged = Number.isFinite(lagDays) && lagDays >= 5;
      nfci.crossCheck = {
        detail: `NFCI 周变化 ${fmtNfci}（${dNfci > 0 ? "收紧" : dNfci < 0 ? "放松" : "持平"}，数据日 ${nfci.dataDate}）、HY OAS 5 日 ${fmtHy}（数据日 ${hyItem?.dataDate ?? "—"}）`,
        verdict: lagged ? `${verdict}；但两者数据日相差 ${Math.round(lagDays)} 天，该背离可能是周频滞后造成，不宜当作结构性分歧` : verdict,
        agreement: nfciDir === hyDir,
        lagDays: Number.isFinite(lagDays) ? Math.round(lagDays) : null,
      };
    }
  }
}

// 信用阶梯补全：BB / B 两档 + HY 有效收益率
//   阶梯意义：BBB → BB → B → CCC，看压力停在哪一档。
//   若只有 CCC 走阔而 BB 未动，多为个别事件；若 BB 同步走阔，才更像系统性重定价。
{
  const creditLadder = [
    { id: "hyBB", name: "HY · BB 档 OAS", fredId: "BAMLH0A1HYBB", rank: 2 },
    { id: "hyB", name: "HY · B 档 OAS", fredId: "BAMLH0A2HYB", rank: 3 },
  ];
  for (const spec of creditLadder) {
    const row = fredResults.get(spec.fredId);
    if (!row || !Number.isFinite(row.value)) { console.warn(`${spec.fredId} unavailable; skipped`); continue; }
    const idx = snapshot.indicators.findIndex((x) => x.id === spec.id);
    const item = {
      id: spec.id, name: spec.name, symbol: spec.fredId,
      value: row.value,
      displayValue: `${row.value.toFixed(2)}%`,
      previous: Number.isFinite(row.previous) ? row.previous : null,
      change: Number.isFinite(row.previous) ? `${row.value > row.previous ? "+" : ""}${Math.round((row.value - row.previous) * 100)}bp` : "—",
      dataDate: String(row.date ?? ""), status: "fresh",
      source: sources.fred(spec.fredId),
      interpretation: `信用阶梯第 ${spec.rank} 档。与相邻档位一起读：单档走阔多为个别事件，多档同步走阔才是系统性重定价。`,
    };
    if (idx >= 0) snapshot.indicators[idx] = item;
    else snapshot.indicators.push(item);
  }
  const ey = fredResults.get("BAMLH0A0HYM2EY");
  if (ey && Number.isFinite(ey.value)) {
    const idx = snapshot.indicators.findIndex((x) => x.id === "hyEy");
    const item = {
      id: "hyEy", name: "HY 有效收益率", symbol: "BAMLH0A0HYM2EY",
      value: ey.value, displayValue: `${ey.value.toFixed(2)}%`,
      previous: Number.isFinite(ey.previous) ? ey.previous : null,
      change: Number.isFinite(ey.previous) ? `${ey.value > ey.previous ? "+" : ""}${Math.round((ey.value - ey.previous) * 100)}bp` : "—",
      dataDate: String(ey.date ?? ""), status: "fresh",
      source: sources.fred("BAMLH0A0HYM2EY"),
      interpretation: "高收益债的到期收益率（不是价差），代表企业实际融资成本。与 OAS 的差别是它把无风险利率也算进去了：OAS 收窄但收益率上升，说明是无风险利率在推高融资成本。",
    };
    if (idx >= 0) snapshot.indicators[idx] = item;
    else snapshot.indicators.push(item);
  }
}

// 信用供给：量与供给条件（第二批）
//   价格（OAS）回答「借贵不贵」，供给回答「借不借得到」。两者背离时，后者更接近真实约束。
{
  const threeYearsAgo = new Date(Date.now() - 3 * 365 * 86_400_000).toISOString().slice(0, 10);
  const cut = (rows) => (rows ?? []).filter((r) => String(r.date) >= threeYearsAgo);
  const compout = fredResults.get("COMPOUT");
  const drblacbs = fredResults.get("DRBLACBS");
  if (compout || drblacbs) {
    snapshot.creditSupply = {
      asOf: snapshot.asOf,
      compout: compout
        ? {
            id: "COMPOUT", name: "商业票据余额（非金融）", unit: "十亿美元", freq: "周",
            latest: compout.value, previous: compout.previous ?? null,
            dataDate: String(compout.date ?? ""),
            rows: cut(compout.rows).slice(-160),
            interpretation: "短端融资的「量」。与 SOFR−IORB 配对读：利差走阔 + 余额萎缩 = 真借不到钱；利差走阔 + 余额平稳 = 只是价格变了。",
          }
        : null,
      drblacbs: drblacbs
        ? {
            id: "DRBLACBS", name: "银行 C&I 贷款标准（净收紧比例）", unit: "%", freq: "季",
            latest: drblacbs.value, previous: drblacbs.previous ?? null,
            dataDate: String(drblacbs.date ?? ""),
            rows: cut(drblacbs.rows),
            interpretation: "来自 SLOOS（高级信贷官员调查），唯一免费的「信贷供给」量化指标。正值 = 净收紧的银行占比，负值 = 净放松。季度数据、滞后约 6 周，看趋势不看单点。",
          }
        : null,
    };
  }
}

const indicatorMap = new Map(snapshot.indicators.map((item) => [item.id, item]));
function updateIndicator(id, data, displayValue, change) {
  const item = indicatorMap.get(id);
  if (!item) return;
  if (item.dataDate && data.date && item.dataDate.slice(0, 10) > data.date.slice(0, 10)) return;
  item.lastAttemptAt=new Date().toISOString();item.lastSuccessAt=item.lastAttemptAt;item.lastAttemptStatus="updated";item.previous = data.previous; item.value = data.value; item.displayValue = displayValue; item.change = change; item.dataDate = data.date; item.status = "fresh"; item.lag = "最新可得";
}
updateIndicator("tips10", officialTips10, `${officialTips10.value.toFixed(2)}%`, bpMove((officialTips10.value-officialTips10.previous)*100));
indicatorMap.get("tips10").source = officialTips10.source;
updateIndicator("ust10", officialDgs10, `${officialDgs10.value.toFixed(2)}%`, bpMove((officialDgs10.value-officialDgs10.previous)*100));
indicatorMap.get("ust10").source = officialDgs10.source;
updateIndicator("ust30", officialDgs30, `${officialDgs30.value.toFixed(2)}%`, bpMove((officialDgs30.value-officialDgs30.previous)*100));
indicatorMap.get("ust30").source = officialDgs30.source;
try {
  const t10yie = fget("T10YIE");
  updateIndicator("breakeven10", t10yie, `${t10yie.value.toFixed(2)}%`, bpMove((t10yie.value-t10yie.previous)*100));
} catch (error) { indicatorMap.get("breakeven10").lastAttemptStatus="failed"; console.warn(error.message); }
const sofr = fredResults.get("SOFR"), iorb = fredResults.get("IORB");
try {
  const spread=alignedDifference(sofr.rows,iorb.rows);
  updateIndicator("sofrIorb",spread,signed(spread.value*100,0,"bp"),bpMove((spread.value-spread.previous)*100));
} catch(error) { indicatorMap.get("sofrIorb").lastAttemptStatus="failed"; console.warn(error.message); }
const resolvedVix = vixData ?? fredFallback("VIXCLS");
if (resolvedVix) {
  updateIndicator("vix", resolvedVix, resolvedVix.value.toFixed(2), signed(resolvedVix.value-resolvedVix.previous,2,""));
  indicatorMap.get("vix").source = resolvedVix.source;
} else { indicatorMap.get("vix").lastAttemptStatus="failed"; }
try {
  const hy = fget("BAMLH0A0HYM2");
  updateIndicator("hy", hy, `${hy.value.toFixed(2)}%`, bpMove((hy.value-hy.previous)*100));
} catch (error) { indicatorMap.get("hy").lastAttemptStatus="failed"; console.warn(error.message); }
let cccOas = null, bbbOas = null;
try {
  cccOas = fget("BAMLH0A3HYC"); bbbOas = fget("BAMLC0A4CBBB");
  updateIndicator("cccOas", cccOas, `${cccOas.value.toFixed(2)}%`, bpMove((cccOas.value-cccOas.previous)*100));
  updateIndicator("bbbOas", bbbOas, `${bbbOas.value.toFixed(2)}%`, bpMove((bbbOas.value-bbbOas.previous)*100));
  const alignedCredit = cccOas.rows.filter((row) => bbbOas.rows.some((item) => item.date === row.date)).map((row) => ({ date:row.date, value:row.value-bbbOas.rows.find((item) => item.date === row.date).value }));
  const cccBbbOas = { ...alignedCredit.at(-1), previous:alignedCredit.at(-2).value };
  updateIndicator("cccBbbOas", cccBbbOas, `${cccBbbOas.value.toFixed(2)}%`, bpMove((cccBbbOas.value-cccBbbOas.previous)*100));
} catch (error) { ["cccOas","bbbOas","cccBbbOas"].forEach((id)=>indicatorMap.get(id).lastAttemptStatus="failed"); console.warn(error.message); }
let wtiData = localMarketSnapshot?.indicators?.wti ? { ...localMarketSnapshot.indicators.wti, source:localMarketSnapshot.source } : null;
// A local screen snapshot is only authoritative while it is unexpired, and the
// expiry is enforced when the file is loaded above. Re-assert it here and stamp
// the real capture time into the label, because a hardcoded "as of" string is
// how a month-old screen value previously shipped labelled fresh.
if (wtiData) {
  const capturedAt = localMarketSnapshot.asOf ?? localMarketSnapshot.fetchedAt ?? null;
  wtiData = {
    ...wtiData,
    source: {
      label: `${localMarketSnapshot.source?.label ?? "本地盘中快照"}${capturedAt ? ` · 采集于 ${capturedAt}` : ""}`,
      url: localMarketSnapshot.source?.url ?? "https://www.futunn.com/",
    },
  };
}
if (!wtiData) {
  try { wtiData = fget("DCOILWTICO"); }
  catch (error) {
    console.warn(`FRED WTI unavailable: ${error.message}; trying Eastmoney CL00Y fallback`);
    try {
      const cl = await cnQuote("hf_CL");
      wtiData = { date: cl.date, value: cl.value, previous: cl.previous, rows: [], source: { label: "Sina NYMEX 原油连续 (hf_CL)", url: "https://finance.sina.com.cn/futuremarket/" } };
    } catch (fallbackError) { console.warn(`Sina WTI fallback failed: ${fallbackError.message}`); }
  }
}
if (wtiData) {
  updateIndicator("wti", wtiData, price(wtiData.value, 2, "$"), `${wtiData.value >= wtiData.previous ? "+" : "-"}$${Math.abs(wtiData.value-wtiData.previous).toFixed(2)}`);
  // Always restamp the source, even when the value came from FRED (which
  // carries no `source` of its own). Guarding this on `wtiData.source` left
  // the previous run's label in place, so a "Futu Markets screen snapshot ·
  // 2026-08-10" string kept describing a value FRED had just replaced.
  indicatorMap.get("wti").source = wtiData.source ?? sources.fred("DCOILWTICO");
} else { indicatorMap.get("wti").lastAttemptStatus="failed"; }
try {
  const rrp = fget("RRPONTSYD");
  updateIndicator("rrp", rrp, `$${rrp.value.toFixed(2)}bn`, signed(rrp.value-rrp.previous,2,"bn"));
} catch (error) { indicatorMap.get("rrp").lastAttemptStatus="failed"; console.warn(error.message); }

let walclRow = null, reservesRow = null, tgaRow = null;
try {
  walclRow = fget("WALCL");
  reservesRow = fget("WRESBAL");
  updateIndicator("walcl", { value:walclRow.value/1_000_000, previous:walclRow.previous/1_000_000, date:walclRow.date }, `$${(walclRow.value/1_000_000).toFixed(3)}tn`, signed((walclRow.value-walclRow.previous)/1_000,0,"bn"));
  updateIndicator("reserves", { value:reservesRow.value/1_000_000, previous:reservesRow.previous/1_000_000, date:reservesRow.date }, `$${(reservesRow.value/1_000_000).toFixed(3)}tn`, signed((reservesRow.value-reservesRow.previous)/1_000,0,"bn"));
} catch (error) { ["walcl","reserves"].forEach((id)=>indicatorMap.get(id).lastAttemptStatus="failed"); console.warn(error.message); }
// H.8 total bank credit (TOTBKCR, weekly, $bn). Reserves are the base layer; bank
// credit is where those reserves turn into actual lending. Reading them together
// separates "liquidity parked in the banking system" from "liquidity being
// intermediated", which the reserves/TGA/RRP block alone cannot distinguish.
try {
  const bank = fget("TOTBKCR");
  let item = indicatorMap.get("bankCredit");
  if (!item) {
    item = { id:"bankCredit", name:"银行信贷总额", symbol:"H.8 Total Bank Credit", frequency:"周频" };
    snapshot.indicators.push(item);
    indicatorMap.set("bankCredit", item);
  }
  updateIndicator("bankCredit", { value:bank.value/1_000, previous:bank.previous/1_000, date:bank.date },
    `$${(bank.value/1_000).toFixed(2)}tn`, signed((bank.value-bank.previous)/1_000,0,"bn"));
  item.interpretation = "H.8 全部商业银行信贷总额（周频）。准备金是流动性底座，银行信贷是传导出口：信贷同步扩张说明资金在被投放，信贷停滞而准备金上升则说明资金滞留在银行体系内。";
  item.source = sources.fred("TOTBKCR");
} catch (error) { console.warn(`bank credit unavailable: ${error.message}`); }
// TGA: official Treasury daily DTS closes. FRED WTREGEN (weekly average) is
// the fallback so the indicator still updates if Fiscal Data is unreachable.
try {
  const tgaDaily = await treasuryTgaDaily();
  const tgaItem = indicatorMap.get("tga");
  // Break guard: WTREGEN (weekly average) and DTS (daily close) are different
  // constructions. Record the earlier cutoff when crossing between them so the
  // series is auditable instead of silently spliced.
  if (tgaItem.dataDate && tgaItem.source?.label?.includes("FRED WTREGEN")) {
    tgaItem.seriesBreak = {
      at: tgaDaily.date,
      from: "FRED WTREGEN（周三周平均余额）",
      to: "U.S. Treasury DTS（日终余额）",
      note: "口径由周平均改为日终，跨该日期比较余额水平需注意基准不同。",
    };
    console.warn(`TGA source switched from FRED WTREGEN weekly average to Treasury DTS daily close at ${tgaDaily.date}`);
  }
  updateIndicator("tga", { value:tgaDaily.value, previous:tgaDaily.previous, date:tgaDaily.date }, `$${tgaDaily.value.toFixed(0)}bn`, signed(tgaDaily.value-tgaDaily.previous,0,"bn"));
  if (tgaDaily.source) indicatorMap.get("tga").source = tgaDaily.source;
  indicatorMap.get("tga").frequency = "日频";
  indicatorMap.get("tga").lag = "最新可得";
  // 名称必须跟着口径走：数据源已是 DTS 日终余额，旧名「周平均余额」会误导
  indicatorMap.get("tga").name = "TGA（日终余额）";
} catch (error) {
  console.warn(`Treasury TGA daily unavailable: ${error.message}; falling back to FRED WTREGEN weekly average`);
  try {
    tgaRow = fget("WTREGEN");
    updateIndicator("tga", { value:tgaRow.value/1_000_000, previous:tgaRow.previous/1_000_000, date:tgaRow.date }, `$${(tgaRow.value/1_000).toFixed(0)}bn`, signed((tgaRow.value-tgaRow.previous)/1_000,0,"bn"));
  } catch (fallbackError) { indicatorMap.get("tga").lastAttemptStatus="failed"; console.warn(fallbackError.message); }
}

if (proxyData) {
  const effr = fredResults.get("EFFR");
  const value = proxyData.proxy - proxyData.effr;
  const previous = proxyData.previous.proxy - proxyData.previous.effr;
  updateIndicator("proxy", { value, previous, date:proxyData.date }, signed(value*100,0,"bp"), bpMove((value-previous)*100));
  indicatorMap.get("proxy").source = {
    label: "FRBSF Proxy Funds Rate",
    url: "https://www.frbsf.org/research-and-insights/data-and-indicators/proxy-funds-rate/",
  };
  indicatorMap.get("proxy").confidence = effr ? "高" : "中";
}

let move = yahooResults.get("move");
if (move && indicatorMap.get("move").dataDate.slice(0, 10) > move.date) {
  const retained = indicatorMap.get("move");
  move = { value:retained.value, previous:retained.previous, date:retained.dataDate, rows:[] };
}
if (move) updateIndicator("move", move, move.value.toFixed(2), signed(move.value-move.previous,2,""));
const brent = yahooResults.get("brent");
if (brent) {
  const brentDelta = brent.value - brent.previous;
  updateIndicator("brent", brent, price(brent.value, 2, "$"), `${brentDelta > 0 ? "+" : brentDelta < 0 ? "-" : ""}$${Math.abs(brentDelta).toFixed(2)}`);
  indicatorMap.get("brent").source = sources.yahoo("BZ=F");
}
// C2: direction is derived from evidence every run — never a stale constant.
// tailwind for gold/silver: real yields and the dollar; silver also leans on
// the industrial complex. Divergent price vs macro reads 中性 with an explicit
// clause instead of a silent default.
const tipsDelta = officialTips10.value - officialTips10.previous;
const ratesDeltaBp = (twoYearMove + tenYearMove) * 100;
const goldTailwind = -dirOf(tipsDelta) - dirOf(byId.dxy.pctChange);
const silverTailwind = dirOf(byId.gold.pctChange) + dirOf(byId.copper?.pctChange ?? 0); // 亚洲科技已移除，银的工业端只看铜
const oilTailwind = dirOf(byId.brent.pctChange5d);
const bondsTailwind = -dirOf(twoYearMove * 100); // 3M SOFR 已停跟踪：债券顺风改用 2Y 变动方向
const usdTailwind = dirOf(twoYearMove * 100);
const dirInput = (priceMove, tailwind) => ({ priceMove, tailwind });
// 审计 P1-8：资产矩阵原先混用「当期表现」「宏观解释」「未来方向」。
// 拆成三栏：realized（已经发生的收益，标窗口）/ drivers（独立解释变量）/ horizon（这条判断的检验期限）。
const pct = (x) => (Number.isFinite(Number(x)) ? `${Number(x) > 0 ? "+" : ""}${Number(x).toFixed(2)}%` : "—");
const realizedOf = (id) => {
  const x = byId[id];
  if (!x) return null;
  return `日 ${pct(x.pctChange)}${Number.isFinite(Number(x.pctChange5d)) ? `、5 日 ${pct(x.pctChange5d)}` : ""}（截至 ${x.dataDate ?? "—"}）`;
};
const horizonOf = "7 个自然日"; // 与复盘的验收窗口同口径
Object.assign(snapshot.assetDirections.gold, {
  direction: deriveDirection(dirInput(byId.gold.pctChange, goldTailwind)),
  realized: realizedOf("gold"),
  drivers: [`10Y TIPS ${bpMove(tipsDelta * 100)} 至 ${indicatorMap.get("tips10").displayValue}`, `DXY ${byId.dxy.change}`],
  horizon: horizonOf,
  reason:`黄金${moveWord(byId.gold.pctChange)} ${byId.gold.change}，10Y TIPS ${bpMove(tipsDelta*100)} 至 ${indicatorMap.get("tips10").displayValue}；价格方向仍需美元、通胀和持仓确认。${directionClause(dirInput(byId.gold.pctChange, goldTailwind))}`,
});
Object.assign(snapshot.assetDirections.silver, {
  direction: deriveDirection(dirInput(byId.silver.pctChange, silverTailwind)),
  realized: realizedOf("silver"),
  drivers: [`与黄金${Math.sign(byId.silver.pctChange) === Math.sign(byId.gold.pctChange) ? "同向" : "背离"}`, `铜 ${byId.copper?.change ?? "—"}`],
  horizon: horizonOf,
  reason:`白银${moveWord(byId.silver.pctChange)} ${byId.silver.change}，与黄金${Math.sign(byId.silver.pctChange) === Math.sign(byId.gold.pctChange) ? "同向" : "背离"}；工业需求与风险偏好仍需确认。${directionClause(dirInput(byId.silver.pctChange, silverTailwind))}`,
});
Object.assign(snapshot.assetDirections.oil, {
  direction: deriveDirection(dirInput(byId.brent.pctChange, oilTailwind)),
  realized: realizedOf("brent"),
  drivers: [`Brent 5 日 ${pct(byId.brent.pctChange5d)}`, `美国商业原油库存 ${snapshot.chinaMacro?.metrics?.find((m) => m.id === "eiaCrude")?.displayValue ?? "—"}`],
  horizon: horizonOf,
  reason:`Brent${moveWord(byId.brent.pctChange)} ${byId.brent.change} 至 ${byId.brent.displayValue}；供给风险、库存与月差仍需确认。${directionClause(dirInput(byId.brent.pctChange, oilTailwind))}`,
});
// 股票方向判断已停止（2026-11-20）：股票有独立仪表盘日频观察，宏观站不重复判断。
// 行情本身（ndx/soxx/star50/hstech/kospi）仍在指标里，用于风险偏好与市场强弱对比，不产出方向标签。
delete snapshot.assetDirections.stocks;
Object.assign(snapshot.assetDirections.bonds, {
  direction: deriveDirection(dirInput(-ratesDeltaBp, bondsTailwind)),
  realized: `10Y 收益率日 ${rateItems[1].change}（收益率下行=债券上涨）`,
  drivers: [`2Y ${rateItems[0].change}、10Y ${rateItems[1].change}，${ratesState}`, `10Y TIPS ${indicatorMap.get("tips10").displayValue}`],
  horizon: horizonOf,
  reason:`${ratesState}；2Y ${rateItems[0].change} 至 ${rateItems[0].displayValue}，10Y ${rateItems[1].change} 至 ${rateItems[1].displayValue}。${directionClause(dirInput(-ratesDeltaBp, bondsTailwind))}`,
});
Object.assign(snapshot.assetDirections.usd, {
  direction: deriveDirection(dirInput(byId.dxy.pctChange, usdTailwind)),
  realized: realizedOf("dxy"),
  drivers: [`2Y ${rateItems[0].change}、10Y ${rateItems[1].change}`, `USDCNH ${byId.usdcnh?.change ?? "—"}`],
  horizon: horizonOf,
  reason:`DXY${moveWord(byId.dxy.pctChange)} ${byId.dxy.change}；2Y ${rateItems[0].change}、10Y ${rateItems[1].change}，利差与风险偏好需共同确认。${directionClause(dirInput(byId.dxy.pctChange, usdTailwind))}`,
});
const liquidityByName = new Map(snapshot.liquidity.map((item) => [item.dimension, item]));
liquidityByName.get("负债端净流动性").evidence = `准备金 ${indicatorMap.get("reserves").displayValue}，TGA ${indicatorMap.get("tga").displayValue}，ON RRP ${indicatorMap.get("rrp").displayValue}` +
  // RMP 触发条件由共享模块计算（管线与周报同源）
  (() => {
    const rmp = buildRmpTrigger(snapshot.indicators);
    return rmp ? `。RMP 触发条件：${rmp.text}` : "";
  })();
liquidityByName.get("货币市场/回购").evidence = `SOFR-IORB ${indicatorMap.get("sofrIorb").displayValue}，需结合准备金与回购使用量验证融资压力`;
const hyData = fredResults.get("BAMLH0A0HYM2");
const creditState = !hyData ? "待核验" : hyData.value > hyData.previous ? "走弱" : hyData.value < hyData.previous ? "改善" : "持稳";
const moveState = !move ? "未更新" : move.value > move.previous ? "升温" : move.value < move.previous ? "回落" : "持平";
const ratesConstraint = twoYearMove > 0 && tenYearMove > 0 ? "上升" : twoYearMove < 0 && tenYearMove < 0 ? "缓和" : "分化";
snapshot.liquiditySummary.state = `资金价格顺畅，信用${creditState}，MOVE ${moveState}，利率约束${ratesConstraint}`;
snapshot.liquiditySummary.interpretation = `周频准备金与 TGA 保持 ${indicatorMap.get("reserves").dataDate} 数据；日频 SOFR-IORB 为 ${indicatorMap.get("sofrIorb").displayValue}。CCC及以下 OAS ${indicatorMap.get("cccOas").change} 至 ${indicatorMap.get("cccOas").displayValue}，BBB OAS ${indicatorMap.get("bbbOas").change} 至 ${indicatorMap.get("bbbOas").displayValue}，CCC-BBB ${indicatorMap.get("cccBbbOas").change} 至 ${indicatorMap.get("cccBbbOas").displayValue}；MOVE ${indicatorMap.get("move").change} 至 ${indicatorMap.get("move").displayValue}。若两类信用利差同步扩大，才更接近广泛信用收缩；仅CCC-BBB扩大更偏低质量信用分层。`;
snapshot.liquiditySummary.watch = "重点观察 TGA 回补、MOVE 80、SOFR-IORB +10bp，以及CCC与BBB OAS是否同步扩大";
const transmissionByMarket = new Map(snapshot.liquidityTransmission.map((item) => [item.market, item]));
Object.assign(transmissionByMarket.get("美元利率"), { direction:ratesState, rationale:`2Y ${rateItems[0].change}、10Y ${rateItems[1].change}；需同时验证融资利差与各期限利率方向。` });
Object.assign(transmissionByMarket.get("美元"), { direction:"高位震荡", rationale:`DXY ${byId.dxy.change}，USDJPY ${byId.usdjpy.change}，USDCNH ${byId.usdcnh.change}；各汇率方向应分别核对，不直接推断美元融资松紧。` });
const commodityState = [byId.gold, byId.silver, byId.brent].every((item) => item.pctChange > 0) ? "贵金属与能源共同走强" : [byId.gold, byId.silver, byId.brent].every((item) => item.pctChange < 0) ? "贵金属与能源共同走弱" : "贵金属与能源分化";
Object.assign(transmissionByMarket.get("商品"), { direction:commodityState, rationale:`黄金 ${byId.gold.change}、白银 ${byId.silver.change}、Brent ${byId.brent.change}；需分别核对美元、实际利率、供给和工业需求。` });
// 权益移除后，这一格改为「工业金属 vs 信用」：铜是全球需求最直接的代理，比股指更贴近实体。
{
  const copperMove = byId.copper?.pctChange ?? 0;
  const metalState = copperMove > 0 ? "偏强" : copperMove < 0 ? "偏弱" : "持平";
  Object.assign(transmissionByMarket.get("股票与信用"), {
    direction: `工业金属${metalState}、信用${creditState}`,
    rationale: `COMEX 铜 ${byId.copper.change}、伦敦锡 ${byId.lmeTin?.change ?? "—"}；CCC-BBB OAS ${indicatorMap.get("cccBbbOas").change}，需结合 BBB OAS 判断压力是否广泛化。权益内部结构见美股站。`,
  });
}

const commodityByName = new Map(snapshot.commodities.map((item) => [item.name, item]));
Object.assign(commodityByName.get("黄金"), { change:`黄金 ${byId.gold.change}，10Y TIPS ${indicatorMap.get("tips10").change} 至 ${indicatorMap.get("tips10").displayValue}，价格方向仍需实际利率确认。`, trigger:"TIPS < 2.30%，美元不走强，MOVE 不突破 80；反证为 TIPS > 2.40% 或 DXY 转强。", direction:byId.gold.pctChange > 0 ? "中性偏多" : "中性偏空" });
Object.assign(commodityByName.get("白银"), { change:`白银 ${byId.silver.change}，与黄金${Math.sign(byId.silver.pctChange) === Math.sign(byId.gold.pctChange) ? "同向" : "背离"}；科技和工业金属信号仍需确认。`, trigger:"金银继续同涨、工业金属企稳且 TIPS 下行；反证为银强金弱或风险资产转跌。", direction:byId.silver.pctChange > 0 ? "中性偏多" : "中性偏空" });
Object.assign(commodityByName.get("原油"), { change:`Brent ${byId.brent.change} 至 ${byId.brent.displayValue}，库存与月差仍需新增确认。`, trigger:`EIA 去库或近月升水扩大且 Brent 守住 ${brentHold}；反证为跌回 ${brentFailure} 下方并累库。`, direction:byId.brent.pctChange > 0 ? "中性偏多" : "中性偏空" });

const triggerCurrent = { "10Y TIPS":indicatorMap.get("tips10").displayValue, "SOFR-IORB":indicatorMap.get("sofrIorb").displayValue, MOVE:indicatorMap.get("move").displayValue, "HY OAS":indicatorMap.get("hy").displayValue, VIX:indicatorMap.get("vix").displayValue, Brent:byId.brent.displayValue, "Proxy-EFFR":indicatorMap.get("proxy").displayValue };
for (const trigger of snapshot.triggers) if (triggerCurrent[trigger.indicator]) trigger.current = triggerCurrent[trigger.indicator];

const insightById = new Map(snapshot.insights.map((item) => [item.indicatorId, item]));
const realYieldDirection = officialTips10.value > officialTips10.previous ? "上升" : officialTips10.value < officialTips10.previous ? "回落" : "持平";
Object.assign(insightById.get("tips10"), { fact:`10Y TIPS ${indicatorMap.get("tips10").change} 至 ${indicatorMap.get("tips10").displayValue}。`, support:`10Y Treasury 同期 ${indicatorMap.get("ust10").change} 至 ${indicatorMap.get("ust10").displayValue}。`, counterEvidence:`黄金 ${byId.gold.change}、白银 ${byId.silver.change}，贵金属内部出现${Math.sign(byId.gold.pctChange) === Math.sign(byId.silver.pctChange) ? "同向" : "背离"}。`, conclusion:`实际贴现压力${realYieldDirection === "上升" ? "增强" : realYieldDirection === "回落" ? "缓和" : "未变"}，但贵金属仍需美元、通胀和持仓共同确认。` });
Object.assign(insightById.get("sofrIorb"), { fact:`SOFR-IORB 为 ${indicatorMap.get("sofrIorb").displayValue}，较前值 ${indicatorMap.get("sofrIorb").change}。`, support:`ON RRP ${indicatorMap.get("rrp").change} 至 ${indicatorMap.get("rrp").displayValue}。`, conclusion:"融资价格判断需结合最新同日利差、准备金与回购数据；不由单个旧值推断宽松。" });
Object.assign(insightById.get("move"), { fact:`MOVE ${indicatorMap.get("move").change} 至 ${indicatorMap.get("move").displayValue}，数据日 ${indicatorMap.get("move").dataDate}。`, support:`MOVE ${moveState}，2Y、10Y 与 10Y TIPS 的方向需共同验证利率冲击。`, counterEvidence:`VIX ${indicatorMap.get("vix").change}、HY OAS ${indicatorMap.get("hy").change}，权益波动与信用尚未确认压力外溢。`, conclusion:`债券波动${moveState}，但需连续突破 80 并伴随融资或信用压力，才升级为系统性信号。` });
Object.assign(insightById.get("reserves"), { fact:`银行准备金 ${indicatorMap.get("reserves").change} 至 ${indicatorMap.get("reserves").displayValue}，数据日 ${indicatorMap.get("reserves").dataDate}。` });
Object.assign(insightById.get("brent"), { fact:`Brent ${byId.brent.change} 至 ${byId.brent.displayValue}，数据日 ${byId.brent.dataDate}。`, support:`黄金 ${byId.gold.change}、白银 ${byId.silver.change}、实际利率${realYieldDirection}，商品内部并非一致的宽松交易。`, validation:`Brent 守住 ${brentHold} 美元且 EIA 去库或近月升水扩大。`, invalidation:`Brent 跌回 ${brentFailure} 美元下方并伴随库存累积。` });

const frameworkById = new Map(snapshot.framework.map((item) => [item.id, item]));
frameworkById.get("pricing").currentExample = `美股科技偏强、商品内部${commodityState.includes("分化") ? "分化" : commodityState.includes("走强") ? "偏强" : "偏弱"}、亚洲科技分化；${ratesState}。`;
frameworkById.get("pricing").assetImpact = `美股科技相对占优；实际利率${realYieldDirection}，商品与长久期资产仍需分别验证驱动。`;
frameworkById.get("policy").currentExample = `SOFR-IORB ${indicatorMap.get("sofrIorb").displayValue}、ON RRP ${indicatorMap.get("rrp").displayValue}；周频准备金与 TGA 尚未更新。`;
frameworkById.get("policy").assetImpact = `资金价格仍顺畅、信用${creditState}，但 MOVE ${moveState}且利率约束${ratesConstraint}，不支持把当前行情定义为流动性宽松驱动。`;
frameworkById.get("credit").currentExample = (() => {
  const ladder = [
    ["BBB", indicatorMap.get("bbbOas")],
    ["BB", indicatorMap.get("hyBB")],
    ["B", indicatorMap.get("hyB")],
    ["CCC", indicatorMap.get("cccOas")],
  ].filter(([, x]) => x);
  const text = ladder.map(([k, x]) => `${k} ${x.displayValue}`).join(" → ");
  const widening = ladder.filter(([, x]) => /^\+/.test(String(x.change ?? ""))).length;
  const verdict = widening === 0
    ? "四档均未走阔，信用条件本期稳定。"
    : widening >= 3
      ? "多档同步走阔，更像系统性重定价。"
      : `局部走阔（${widening}/${ladder.length} 档），先按个别事件处理。`;
  return `信用阶梯 ${text}（${widening}/${ladder.length} 档本期走阔）；${verdict}`;
})() + ` CCC-BBB 分层 ${indicatorMap.get("cccBbbOas").change}；分层扩大不等于系统性流动性收缩。` +
  (indicatorMap.get("nfci")
    ? ` 金融条件 NFCI ${indicatorMap.get("nfci").displayValue}（${indicatorMap.get("nfci").change}，负值=宽松，观察项不进评分）` +
      (indicatorMap.get("nfci").components ? `，其中风险 ${indicatorMap.get("nfci").components.risk}、信用 ${indicatorMap.get("nfci").components.credit}` : "") + "。"
    : "");

const aiByLabel = new Map(snapshot.aiModule.map((item) => [item.label, item]));
Object.assign(aiByLabel.get("AI vs 黄金"), { status:(byId.copper?.pctChange ?? 0) > average(["gold", "silver"]) ? "工业金属占优" : "贵金属占优", meaning:`COMEX 铜 ${byId.copper.change}（AI 与工业需求的公开代理），贵金属均值 ${signed(average(["gold", "silver"]))}；实际利率${realYieldDirection}，黄金机会成本${realYieldDirection === "上升" ? "提高" : realYieldDirection === "回落" ? "缓和" : "未变"}。权益侧 AI 交易强弱请查美股站。` });
Object.assign(aiByLabel.get("AI 回撤三分法"), { status:"见美股站", meaning:`本页已移除权益指数：AI 交易回撤的地域分化需在美股站查看（SOXX 与恒生科技/科创50 在同一交易日口径下对比）。宏观侧只保留铜与贵金属作为需求与货币的两端。` });

const dates = [...new Set([...officialDgs2.rows.slice(-6).map((row) => row.date), ...officialDgs10.rows.slice(-6).map((row) => row.date)])].sort().slice(-6);
const valueAt = (series, date) => series.rows.find((row) => row.date === date)?.value ?? null;
// 3M SOFR 已停跟踪：利率趋势只留 2Y / 10Y 官方曲线，不再补 SOFR 点
snapshot.rateTrend = dates.map((date) => ({ date:date.slice(5), ust2:valueAt(officialDgs2,date), ust10:valueAt(officialDgs10,date) }));

const moveRows = move?.rows ?? [];
if (moveRows.length) {
  const mergedMoveTrend = new Map(snapshot.moveTrend.map((row) => [row.date, row]));
  for (const row of moveRows) {
    mergedMoveTrend.set(row.date.slice(5), { date:row.date.slice(5), move:Number(row.value.toFixed(2)), vix:null });
  }
  snapshot.moveTrend = [...mergedMoveTrend.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-6);
}
if (reservesRow) {
  // Weekly net-liquidity chart: reserves (weekly) paired with TGA. When TGA
  // comes from the daily DTS source it has no `rows`, so only the weekly FRED
  // series can populate this trend. Mixing a daily end-of-day close into a
  // weekly-average chart would compare two different constructions, so the
  // trend keeps the weekly framing and simply leaves TGA null when the daily
  // source is active — a gap is honest, a spliced level is not.
  const tgaRows = tgaRow?.rows ?? [];
  const weeklyDates = [...new Set([...reservesRow.rows.slice(-6).map((row) => row.date), ...tgaRows.slice(-6).map((row) => row.date)])].sort().slice(-6);
  snapshot.liquidityTrend = weeklyDates.map((date) => ({
    date: date.slice(5),
    reserves: valueAt(reservesRow, date) === null ? null : valueAt(reservesRow, date) / 1_000_000,
    tga: tgaRows.length && valueAt(tgaRow, date) !== null ? valueAt(tgaRow, date) / 1_000_000 : null,
  }));
}
const creditDates = (cccOas && bbbOas) ? cccOas.rows.map((row) => row.date).filter((date) => bbbOas.rows.some((row) => row.date === date)).slice(-8) : [];
snapshot.creditSpreadTrend = creditDates.length ? creditDates.map((date) => {
  const ccc = valueAt(cccOas, date), bbb = valueAt(bbbOas, date);
  return { date:date.slice(5), cccOas:ccc, bbbOas:bbb, cccBbbOas:Number((ccc-bbb).toFixed(2)) };
}) : snapshot.creditSpreadTrend;

const snapshotDate = new Date(`${snapshot.asOf.slice(0,10)}T00:00:00Z`);
/**
 * Freshness is judged as "has the publisher plausibly had a chance to publish
 * again?", NOT "is this number less than N days old". Getting that wrong
 * produces stale alarms on series that are perfectly current for their release
 * cadence, which trains the reader to ignore the health panel.
 *
 *   weekly  — observations are weekly averages; the weekly figure is normally
 *             1-2 weeks behind today, so 10 days is too tight for series that
 *             also carry a publication lag. 14 days covers a normal cycle plus
 *             one missed release.
 *   monthly — a monthly series is up to ~31 days old by construction, plus the
 *             publication lag (JOLTS ~40 days, PCE ~30 days, ISM next business
 *             day). 45 days covers the observation gap but not a genuinely
 *             missed release for slow publishers, so those carry an explicit
 *             publicationLagDays below instead of inflating the global value.
 *   event / quarterly — infrequent by nature; only flag when clearly overdue.
 */
const freshnessDays = { "日频":4, "周频":14, "月频":45, "季频":120, "事件驱动":45 };
/**
 * Normal publication lag (observation -> release) for slow publishers. Added
 * on top of the base threshold for these ids only. Values are the realistic
 * worst-case days for a normal cycle, not the fast case.
 */
const publicationLagDays = {
  tic: 60,             // TIC is ~6-7 weeks behind the reference month
  jolts: 15,           // JOLTS releases ~40 days after the reference month
  "auction-absorption": 0, // event driven, handled by its own status
};
for (const item of snapshot.indicators) {
  const dataDate = new Date(`${item.dataDate}T00:00:00Z`);
  const ageDays = Number.isFinite(dataDate.getTime()) ? Math.floor((snapshotDate - dataDate) / 86_400_000) : null;
  const threshold = (freshnessDays[item.frequency] ?? 4) + (publicationLagDays[item.id] ?? 0);
  if (ageDays !== null && ageDays > threshold) {
    item.status = "stale";
    item.lag = item.frequency === "周频" ? `沿用周频值 ${ageDays} 日，已超 ${threshold} 日容差` : `滞后 ${ageDays} 日，已超 ${threshold} 日容差`;
  } else if (ageDays !== null) {
    item.status = "fresh";
    item.lag = item.frequency === "周频" && ageDays > 3 ? `周频正常，观测距今 ${ageDays} 日` : "最新可得";
  }
}
for (const item of snapshot.indicators) {
  const itemDate = item.dataDate?.slice(0, 10);
  if (item.frequency === "日频" && itemDate && itemDate < officialDgs10.date) {
    item.status = "stale";
    item.lag = `源端截至 ${itemDate}，早于最近美国市场日终 ${officialDgs10.date}`;
  }
}
for (const id of ["tips10", "ust10", "ust30"]) indicatorMap.get(id).confidence = "高";
snapshot.staleCount = snapshot.indicators.filter((item) => item.status !== "fresh").length;

const priorTreasury = Object.fromEntries((snapshot.treasuryObservations ?? []).map((item) => [item.id, item]));
const tenAuction = auctionData?.["10-Year"], thirtyAuction = auctionData?.["30-Year"];
const termPremium = fredResults.get("THREEFYTP10");
snapshot.treasuryObservations = [
  tenAuction && thirtyAuction ? {
    id:"auction-absorption", name:"长债拍卖承接", displayValue:`10Y ${Number(tenAuction.bid_to_cover_ratio).toFixed(2)}x · 30Y ${Number(thirtyAuction.bid_to_cover_ratio).toFixed(2)}x`, change:"WI尾部未列示",
    dataDate:`${tenAuction.auction_date} / ${thirtyAuction.auction_date}`, frequency:"事件驱动", status:"fresh",
    interpretation:`10Y间接投标占发行额${(Number(tenAuction.indirect_bidder_accepted)/Number(tenAuction.offering_amt)*100).toFixed(1)}%，30Y为${(Number(thirtyAuction.indirect_bidder_accepted)/Number(thirtyAuction.offering_amt)*100).toFixed(1)}%；官方接口不含拍卖前WI收益率，因此不估算尾部。`,
    source:{ label:"U.S. Treasury Fiscal Data", url:"https://fiscaldata.treasury.gov/datasets/treasury-securities-auctions-data/treasury-securities-auctions-data" },
  } : priorTreasury["auction-absorption"],
  termPremium ? {
    id:"term-premium", name:"10Y期限溢价", displayValue:`${termPremium.value.toFixed(2)}%`, change:bpMove((termPremium.value-termPremium.previous)*100), dataDate:termPremium.date, frequency:"日频", status:"fresh",
    interpretation:"Kim-Wright 10Y零息债期限溢价衡量投资者持有久期所要求的额外补偿；30Y暂用收益率和拍卖表现交叉验证。",
    source:sources.fred("THREEFYTP10"),
  } : priorTreasury["term-premium"],
  repoData ? {
    id:"repo-stress", name:"回购市场压力", displayValue:`$${repoData.acceptedBn.toFixed(3)}bn`, change:"当日Fed回购接纳", dataDate:repoData.date, frequency:"日频", status:"fresh",
    interpretation:`最新Fed回购操作合计接纳${repoData.acceptedBn.toFixed(3)}十亿美元，使用量很低；仍需与SOFR-IORB持续偏高或SRF使用放大共同确认融资紧张。`,
    source:{ label:"New York Fed Repo Operations", url:"https://www.newyorkfed.org/markets/desk-operations/repo" },
  } : priorTreasury["repo-stress"],
  ...["issuance-guidance", "tic"].map(id => priorTreasury[id] ? {...priorTreasury[id], lastAttemptStatus:"manual"} : null),
].filter(Boolean);

// 中国宏观 + 实物侧（东财转发统计局 / EIA / 上航所）：任一源失败只记录，不阻断美国侧更新
try {
  const chinaFetchText = async (url) => await (await fetchWithRetry(url, { headers: { "user-agent": BROWSER_UA } }, 2)).text();
  const prevChina = snapshot.chinaMacro;
  snapshot.chinaMacro = await fetchChinaMacro(chinaFetchText, { eiaKey: process.env.EIA_API_KEY });
  // 抓取失败时保留上次值（标 retained），不要把已有指标直接删掉；周更下一次就补回来了
  if (prevChina?.metrics?.length) {
    const have = new Set((snapshot.chinaMacro.metrics ?? []).map((m) => m.id));
    for (const old of prevChina.metrics) {
      if (!have.has(old.id) && (old.id === "eiaCrude" || old.id === "scfis")) {
        snapshot.chinaMacro.metrics.push({ ...old, retained: true, retainedNote: "本期抓取失败，保留上次值（不参与当期判断）" });
        console.warn(`China macro: retained previous ${old.id} (${old.period})`);
      }
    }
  }
  // 审计 MW-002：中国宏观用中文 period（"2026年10月份"），健康检查提不出日期，
  // 全部判 missing。这里统一补一个 dataDate（观察期起始日），供 freshness 使用。
  {
    const toDate = (period) => {
      const t = String(period ?? '');
      if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t; // 已是 ISO（SCFIS / EIA / DR007）
      let m = t.match(/(\d{4})年(\d{1,2})月份?/);
      if (m) return `${m[1]}-${String(m[2]).padStart(2, '0')}-01`;
      m = t.match(/(\d{4})年第(\d+)[-–~至]?(\d+)?季度/);
      if (m) return `${m[1]}-${String(Number(m[3] || m[2]) * 3).padStart(2, '0')}-01`;
      m = t.match(/(\d{4})年(\d{1,2})月(\d{1,2})日/);
      if (m) return `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
      return null;
    };
    // 同时补 frequencyKey：健康检查对 category!=='macro' 默认按日频（4 天预算），
    // 中国宏观多为月度/季度，不补会被天天误报 stale。
    const CN_FREQ = {
      cnPmiMfg: 'monthly', cnIndustry: 'monthly', cnRetail: 'monthly',
      cnFai: 'monthly', cnCpi: 'monthly', cnPpi: 'monthly',
      cnGdp: 'quarterly', cnDr007: 'daily', eiaCrude: 'weekly', scfis: 'weekly',
    };
    for (const m of (snapshot.chinaMacro.metrics ?? [])) {
      if (!m.dataDate) {
        const d = toDate(m.period);
        if (d) m.dataDate = d;
      }
      if (!m.frequencyKey && CN_FREQ[m.id]) m.frequencyKey = CN_FREQ[m.id];
    }
  }
  if (snapshot.chinaMacro.failures?.length) {
    console.warn(`China macro partial: ${snapshot.chinaMacro.failures.join(' | ')}`);
  }
} catch (error) {
  console.warn(`China macro unavailable: ${error.message}`);
}

// 美国续请失业金（CCSA）：与初请互补——初请看裁员速度，续请看再就业难度
try {
  const ccsa = fredResults.get("CCSA");
  if (ccsa && Number.isFinite(ccsa.value)) {
    const map = snapshot.indicators ?? [];
    let row = map.find((x) => x.id === "continuingClaims");
    if (!row) {
      row = { id: "continuingClaims", name: "续请失业金", unit: "万人" };
      map.push(row);
    }
    const prev = ccsa.previous;
    Object.assign(row, {
      value: ccsa.value / 10000,
      previous: Number.isFinite(prev) ? prev / 10000 : null,
      displayValue: (ccsa.value / 10000).toFixed(1) + " 万人",
      change: Number.isFinite(prev) ? (((ccsa.value - prev) / 10000) >= 0 ? "+" : "") + ((ccsa.value - prev) / 10000).toFixed(1) + " 万人" : "—",
      dataDate: ccsa.date,
      frequency: "周频",
      status: "fresh",
      interpretation: "续请（持续领取）人数反映再就业难度；与初请观察周不同，两者需分开读。",
      source: { label: "U.S. DOL via FRED · CCSA", url: "https://fred.stlouisfed.org/series/CCSA" },
    });
  }
} catch (error) {
  console.warn(`Continuing claims unavailable: ${error.message}`);
}

// 财政脉冲（MTS）：取不到就保留上一期，不阻断主流程
try {
  snapshot.fiscalPulse = await fiscalPulse();
} catch (error) {
  console.warn(`Fiscal MTS unavailable: ${error.message}`);
}

// Cleveland Fed inflation nowcasts lead official releases; they are estimates,
// never substitutes for published values.
try {
  const nc = await clevelandNowcast();
  const inflation = snapshot.macroPulse.find((group) => group.id === "inflation");
  const upsertNowcast = (id, name, mom, yoy) => {
    let metric = inflation.metrics.find((item) => item.id === id);
    if (!metric) { metric = { id, name }; inflation.metrics.push(metric); }
    if (metric.dataDate && nc.dataDate < String(metric.dataDate).slice(0, 10)) return;
    Object.assign(metric, {
      displayValue: `${mom >= 0 ? "+" : ""}${mom.toFixed(2)}%`, change: `12个月 ${yoy >= 0 ? "+" : ""}${yoy.toFixed(2)}%`,
      period: nc.monthLabel, dataDate: nc.dataDate, signal: "通胀即时预估",
      interpretation: "克利夫兰联储 Inflation Nowcasting 日度预估，早于官方发布；预估值不等同官方初值，官方数据发布后以 FRED 序列为准。",
      source: { label: "Cleveland Fed Inflation Nowcasting", url: "https://www.clevelandfed.org/center-for-inflation-research" },
      lastAttemptAt: new Date().toISOString(), lastSuccessAt: new Date().toISOString(), lastAttemptStatus: "updated",
    });
  };
  upsertNowcast("cpiNowcast", "CPI 即时预估(Nowcast)", nc.cpiMom, nc.cpiYoy);
  upsertNowcast("pceNowcast", "PCE 即时预估(Nowcast)", nc.pceMom, nc.pceYoy);
  // Keep official CPI/PCE rows' interpretation current: point at the nowcast
  // for the not-yet-published month instead of stale boilerplate.
  const officialCpi = inflation.metrics.find((m) => m.id === "cpi");
  if (officialCpi) officialCpi.interpretation = `CPI同比采用未季调系列，环比采用季调系列。官方已发布至 ${String(officialCpi.dataDate || "").slice(0, 7)}；${nc.monthLabel} 环比克利夫兰联储 Nowcast 预估 ${nc.cpiMom >= 0 ? "+" : ""}${nc.cpiMom.toFixed(2)}%（${nc.dataDate}），官方值发布后以 FRED 序列为准。`;
  const officialPce = inflation.metrics.find((m) => m.id === "pce");
  if (officialPce) officialPce.interpretation = `PCE按BEA系列口径。官方已发布至 ${String(officialPce.dataDate || "").slice(0, 7)}；${nc.monthLabel} 环比克利夫兰联储 Nowcast 预估 ${nc.pceMom >= 0 ? "+" : ""}${nc.pceMom.toFixed(2)}%（${nc.dataDate}），官方值发布后以 FRED 序列为准。`;
} catch (error) { console.warn(`Cleveland nowcast update failed: ${error.message}`); }

if (dieselData) {
  const inflation = snapshot.macroPulse.find((group) => group.id === "inflation");
  const metric = {
    id:"dieselRetail", name:"EIA全美公路柴油零售价", displayValue:`$${dieselData.value.toFixed(3)}/gal`, change:`周环比 ${signed(((dieselData.value-dieselData.previous)/dieselData.previous)*100,2)}`,
    period:dieselData.date, dataDate:dieselData.date, signal:dieselData.value > dieselData.previous ? "成本压力上升" : "高位小幅回落",
    interpretation:`柴油价格${dieselData.value > dieselData.previous ? "上涨" : "下跌"}，更贴近卡车、农业、建筑和铁路的燃料成本；它是商品与运输通胀的周频验证项，不替代核心PCE。`,
    source:{ label:"EIA Weekly U.S. No. 2 Diesel Retail Price", url:"https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?f=W&n=PET&s=EMD_EPD2D_PTE_NUS_DPG" },
  };
  const index = inflation.metrics.findIndex((item) => item.id === metric.id);
  if (index >= 0) inflation.metrics[index] = metric; else inflation.metrics.push(metric);
}

// C7: rebuild the verified event calendar on every daily run so the overview
// never shows a concluded event as "next" just because the monthly updater
// has not been due yet.
// 官方发布日程（FRED release calendar 转发 BLS/BEA）：优先于按节奏推算，取不到时 buildEvents 自动回退估算
const officialReleases = await fetchOfficialReleases(
  async (url) => await (await fetchWithRetry(url)).text(), fredKey,
).catch((error) => { console.warn(`Official release calendar unavailable: ${error.message}`); return null; });
snapshot.events = buildEvents({ snapshot, asOf: snapshot.asOf, officialReleases });
// 信用利差的 5/20 日变化（审计 P1-6）：水平温和不等于没有恶化，必须单独给出变化。
// 快照非逐日，所以按「N 天前最近一份快照」取值，并在字段名里保留天数而非「第 N 份」。
try {
  const histDir = new URL('../public/data/history/', import.meta.url);
  const histFiles = (await readdir(histDir)).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
  const loadHist = async (name) => {
    const doc = JSON.parse(await readFile(new URL(name, histDir), 'utf8'));
    return doc.snapshot ?? doc;
  };
  const asOfMs = Date.parse(snapshot.asOf);
  const findAgo = async (days) => {
    const target = new Date(asOfMs - days * 86_400_000).toISOString().slice(0, 10);
    for (let k = histFiles.length - 1; k >= 0; k--) {
      if (histFiles[k].slice(0, 10) <= target) return await loadHist(histFiles[k]);
    }
    return null;
  };
  const creditIds = ["hy", "cccOas", "bbbOas", "cccBbbOas"];
  for (const [days, field] of [[7, "change5d"], [28, "change20d"]]) {
    const old = await findAgo(days);
    if (!old) continue;
    const oldItems = [...(old.indicators ?? []), ...(old.marketGroups ?? []).flatMap((g) => g.instruments ?? [])];
    const oldMap = new Map(oldItems.map((x) => [x.id, x.value]));
    for (const item of [...(snapshot.indicators ?? []), ...(snapshot.marketGroups ?? []).flatMap((g) => g.instruments ?? [])]) {
      if (!creditIds.includes(item.id)) continue;
      const prev = oldMap.get(item.id);
      if (Number.isFinite(prev) && Number.isFinite(item.value)) {
        item[field] = Math.round((item.value - prev) * 100); // 美债利差以 % 存，转 bp
        item[field + "Ref"] = old.asOf ? String(old.asOf).slice(0, 10) : null;
      }
    }
  }
} catch (error) {
  console.warn(`Credit change unavailable: ${error.message}`);
}

// 中国 PMI 分项（人工核验层）：东财只有总指数，分项只在统计局/中物联新闻稿里，按月经人录入
try {
  const pmiDetail = JSON.parse(await readFile(new URL('../config/cn-pmi-detail.json', import.meta.url), 'utf8'));
  if (snapshot.chinaMacro) {
    snapshot.chinaMacro.pmiDetail = {
      ...pmiDetail,
      derived: buildPmiDerived(pmiDetail),
      narrative: pmiNarrative(pmiDetail),
    };
  }
} catch (error) {
  console.warn(`China PMI detail unavailable: ${error.message}`);
}

// 全球主要央行政策：人工核验的决议文本 + 官方日频/FRED 利率交叉校验（只记录最近一次结果，不做预测）
try {
  const cbConfig = JSON.parse(await readFile(new URL('../config/cb-decisions.json', import.meta.url), 'utf8'));
  // BoC 走官方 Valet 日频：FRED 的 IRSTCI01CAM156N 是月频均值，10-28 加息后仍显示 9 月均值 2.238%，
  // 会把「人工 2.50%」误判成 26bp 缺口并每周标 needsReview（2026-11-15 定位）。取不到时退回 FRED。
  let bocOfficial = {};
  try {
    bocOfficial = { BoC: await fetchBocRates(async (url) => await (await fetchWithRetry(url)).json()) };
  } catch (error) {
    console.warn(`BoC official rate unavailable, falling back to FRED: ${error.message}`);
  }
  snapshot.cbPolicy = mergeCbPolicy({ decisions: cbConfig.decisions ?? [], fredRates: pickFredRates(fredResults), officialRates: bocOfficial });
  if (snapshot.cbPolicy.summary.needsReview) {
    console.warn(`CB policy: ${snapshot.cbPolicy.summary.needsReview} bank(s) need review (manual rate vs official/FRED gap > 25bp)`);
  }
} catch (error) {
  console.warn(`CB policy unavailable: ${error.message}`);
}

// 阶段研究观点（周度）：必须在 events / chinaMacro / scorecard 全部就绪之后生成
// ⚠️ 调用点原在 buildScorecard 之前，supports/counters 读到的其实是上一期 scorecard（落后一周）。
// 故移至 scorecard / triggeredAlerts 之后，确保观点与同页雷达同源。
snapshot.dataHealth=assessSnapshot(snapshot,JSON.parse(await readFile(new URL("../config/data-sources.json",import.meta.url),"utf8")));

// P1-6 六变量合成层 + P0/反证上探：scorecard 与 triggeredAlerts 都从本次快照派生。
// 阈值表在 scorecard.mjs 内可审计；触发规则由 evaluateRules 结构化输出（规则名/当前值/阈值/含义），
// 供 Day 6 前端在主论断条与关键变化区渲染（triggeredAlerts 为空时前端折叠为计数）。
const scoreContext = {
  indicators: {
    tips10: indicatorMap.get("tips10")?.value ?? null,
    breakeven10: indicatorMap.get("breakeven10")?.value ?? null,
    sofrIorb: Number.isFinite(indicatorMap.get("sofrIorb")?.value) ? indicatorMap.get("sofrIorb").value * 100 : null, // % → bp（value 为百分点，−0.01% = −1bp）
    proxy: Number.isFinite(indicatorMap.get("proxy")?.value) ? indicatorMap.get("proxy").value * 100 : null, // % → bp（1.23% = 123bp）
    move: indicatorMap.get("move")?.value ?? null,
    vix: indicatorMap.get("vix")?.value ?? null,
    ust10: indicatorMap.get("ust10")?.value ?? null,
    hy: indicatorMap.get("hy")?.value ?? null,
    cccBbb: indicatorMap.get("cccBbbOas")?.value ?? null,
    hyChange5d: Number.isFinite(indicatorMap.get("hy")?.change5d) ? indicatorMap.get("hy").change5d : null,
    // 三档里 5 日走阔超过 +10bp 的个数（0-3）；缺任一档则该输入为 null，不让缺失被算成「未走阔」
    ratingBreadth: (() => {
      const ids = ["hy", "bbbOas", "cccOas"];
      const vals = ids.map((id) => indicatorMap.get(id)?.change5d);
      return vals.every((v) => Number.isFinite(v)) ? vals.filter((v) => v > 10).length : null;
    })(),
    reserves: indicatorMap.get("reserves")?.value ?? null,
    reservesPrev: indicatorMap.get("reserves")?.previous ?? null,
  },
  metrics: extractMetricInputs(snapshot.macroPulse.flatMap((g) => g.metrics)),
};
snapshot.scorecard = buildScorecard(scoreContext);
// 架构决策（2026-10-27）：合成总分不再进入主论断。regime 只描述市场结果，
// 六维分项在总览以雷达呈现；composite 仅留作历史追踪字段。
snapshot.regime = marketRegime;
snapshot.triggeredAlerts = evaluateRules(snapshot)
  .filter((r) => r.triggered)
  .map((r) => ({
    ruleId: r.id,
    ruleName: r.name,
    indicatorId: r.indicatorId,
    currentValue: r.currentValue,
    threshold: `${r.operator === "gt" ? ">" : r.operator === "gte" ? "≥" : r.operator === "lt" ? "<" : "≤"}${r.threshold}${r.unit ?? ""}`,
    meaning: r.rationale ?? "",
    dataDate: r.dataDate,
    status: r.status,
    needsReview: !!r.needsReview,
  }));

// 阶段研究观点（周度）：放在 scorecard / triggeredAlerts 之后，观点与同页雷达同源（见上方说明）。
try {
  snapshot.stageViews = buildStageViews(snapshot);
  if (snapshot.stageViews.macro.status !== "active" || snapshot.stageViews.china.status !== "active") {
    console.warn(`Stage views partial: macro=${snapshot.stageViews.macro.status} china=${snapshot.stageViews.china.status}`);
  }
} catch (error) {
  console.warn(`Stage views unavailable: ${error.message}`);
}

// 10Y 利率三分解：Fisher 恒等（名义 = 实际 + BEI）+ 名义期限溢价分层 + 三因子代理。
// 纯函数在 real-rate.mjs，缺任一序列即返回 null（不虚构分解）。
snapshot.realRateDecomp = buildRealRateDecomp({
  nominal: fredResults.get("DGS10"),
  real: fredResults.get("DFII10"),
  bei: fredResults.get("T10YIE"),
  termPremium: fredResults.get("THREEFYTP10"),
  move: { value: indicatorMap.get("move")?.value, date: indicatorMap.get("move")?.dataDate },
  tga: { value: indicatorMap.get("tga")?.value, date: indicatorMap.get("tga")?.dataDate },
  reserves: { value: indicatorMap.get("reserves")?.value, date: indicatorMap.get("reserves")?.dataDate },
  tic: snapshot.treasuryObservations?.find((t) => t.id === "tic") ?? null,
  auction: snapshot.treasuryObservations?.find((t) => t.id === "auction-absorption") ?? null,
});

// 离岸美元基差（CIP 偏离代理）：EUR/USD 即期 + 6E 近月期货 + SOFR − ECB 存款便利利率。
// 无免费 XCCY 报价（BBG/Refinitiv 付费），故用期货反推，只作方向与边际判断。
try {
  const eurSpot = await yahooDailySeries('EURUSD=X');
  // 优先具体合约（无换月跳变）；取不到才退回连续合约，并在 note 里标注趋势不可用
  let eurFut = null, contract = null;
  try {
    contract = contractSymbol(new Date());
    eurFut = await yahooDailySeries(contract);
  } catch (error) {
    console.warn(`CIP contract ${contract ?? '?'} unavailable (${error.message}); falling back to 6E=F`);
    eurFut = await yahooDailySeries('6E=F');
    contract = '6E=F（连续合约，跨换月趋势不可用）';
  }
  snapshot.cipBasis = buildCipProxy({
    spotRows: eurSpot,
    futuresRows: eurFut,
    usdRatePct: fredResults.get('SOFR')?.value,
    eurRatePct: fredResults.get('ECBDFR')?.value,
  });
  if (snapshot.cipBasis) snapshot.cipBasis.contract = contract;
  else console.warn('CIP basis proxy could not be computed (missing rates or series)');
} catch (error) {
  console.warn(`CIP basis proxy unavailable: ${error.message}`);
}

// Provenance check: a value may be refreshed while its source label is left
// behind, which no freshness number can detect. Warn (never fail the run) so
// the label can be fixed on the next pass instead of shipping silently.
const labelDrift = sourceLabelDrift(snapshot);
if (labelDrift.length) {
  updateWarnings.push(...labelDrift.map((row) => `source label drift: ${row.id} label says ${row.labelDate} but dataDate is ${row.dataDate} (${row.gapDays}d)`));
  for (const row of labelDrift) console.warn(`Source label drift: ${row.id} — label ${row.labelDate}, dataDate ${row.dataDate} (${row.gapDays}d gap)`);
}
// 指标元数据（时序属性 / 频率 / 所属层级）：供数据概览页与主线排序使用
try {
  const meta = JSON.parse(await readFile(new URL('../config/metric-meta.json', import.meta.url), 'utf8'));
  snapshot.metricMeta = { layers: meta.layers, metrics: meta.metrics };
  // 顺手给每个指标打上标签，避免前端反复查表
  const pools = [
    ...(snapshot.indicators ?? []),
    ...(snapshot.marketGroups ?? []).flatMap((g) => g.instruments ?? []),
    ...(snapshot.chinaMacro?.metrics ?? []),
    ...(snapshot.macroPulse ?? []).flatMap((g) => g.metrics ?? []),
  ];
  for (const item of pools) {
    const m = meta.metrics?.[item.id];
    if (m) {
      item.timing = m.timing;
      item.freq = m.freq;
      item.layer = m.layer;
    }
  }
} catch (error) {
  console.warn(`Metric meta unavailable: ${error.message}`);
}

// 假设层求值：人工写的可证伪假设 vs 站内指标
try {
  const hypCfg = JSON.parse(await readFile(new URL('../config/weekly-hypotheses.json', import.meta.url), 'utf8'));
  const hypHistDir = new URL('../public/data/history/', import.meta.url);
  const hypFiles = (await readdir(hypHistDir)).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
  const hypCache = new Map();
  const loadHyp = async (f) => {
    if (!hypCache.has(f)) hypCache.set(f, JSON.parse(await readFile(new URL(f, hypHistDir), 'utf8')));
    return hypCache.get(f);
  };
  // 每条假设的基准 = 「创建日之后的第一份快照」，固定不变，避免滑动基准
  const findBaseline = (createdAt) => {
    const d = String(createdAt ?? "").slice(0, 10);
    if (!d) return null;
    const f = hypFiles.find((x) => x.slice(0, 10) >= d);
    return f ? hypCache.get(f) ?? null : null;
  };
  // 预热缓存（同步返回需要先加载）
  for (const f of hypFiles) await loadHyp(f);
  const hypResult = evaluateHypotheses({ config: hypCfg, current: snapshot, findBaseline });
  hypResult.narrative = hypothesesNarrative(hypResult);
  snapshot.hypotheses = hypResult;
} catch (error) {
  console.warn(`Hypotheses unavailable: ${error.message}`);
}

// 资产方向实验分支 v2（宏观水平分位 / 均值回归）：只用于对比，不进 scorecard
try {
  const labHistDir = new URL('../public/data/history/', import.meta.url);
  const labFiles = (await readdir(labHistDir)).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
  const labDocs = [];
  for (const f of labFiles) labDocs.push(JSON.parse(await readFile(new URL(f, labHistDir), 'utf8')));
  labDocs.push(snapshot);
  snapshot.assetDirectionsLab = buildLabDirections({ docs: labDocs });
  console.warn(`Lab directions generated: ${Object.keys(snapshot.assetDirectionsLab).length} assets`);
} catch (error) {
  console.warn(`Lab directions unavailable: ${error.message}`);
}

// 判断卡：供美股站（同域 evanyfm.github.io）fetch 引用，是两站协同的唯一接口。
// 只放「已经发布的判断与读数」，不放预测；字段尽量扁平，便于另一站直接渲染。
try {
  const pickItems = (ids) => ids.map((id) => {
    const pools = [
      ...(snapshot.indicators ?? []),
      ...(snapshot.marketGroups ?? []).flatMap((g) => g.instruments ?? []),
      ...(snapshot.chinaMacro?.metrics ?? []),
    ];
    const x = pools.find((y) => y.id === id);
    return x ? { name: x.name ?? id, value: x.displayValue, change: x.change ?? null, dataDate: x.dataDate ?? null } : null;
  }).filter(Boolean);

  // 下周验证点：取官方日程，仅保留未来 14 天
  const nowMs = Date.parse(snapshot.asOf ?? "");
  const nextCheck = (snapshot.events ?? [])
    .filter((e) => e.basis === "official" && Date.parse(e.time) >= nowMs)
    .slice(0, 8)
    .map((e) => ({ date: String(e.time).slice(0, 10), time: e.time, name: e.name }));

  snapshot.judgmentCard = {
    schemaVersion: 1,
    period: String(snapshot.asOf).slice(0, 10),
    generatedAt: snapshot.asOf,
    dataAsOf: String(snapshot.asOf).slice(0, 10),
    lens: "先看流动性水位，再看信用传导，最后看资产定价。",
    layers: [
      { key: "liquidity", label: "流动性水位", items: pickItems(["reserves", "rrp", "sofrIorb", "tga"]) },
      { key: "credit", label: "信用传导", items: pickItems(["hy", "hyBB", "hyB", "cccOas", "cccBbbOas"]) },
      { key: "pricing", label: "资产定价", items: pickItems(["tips10", "ust2", "dxy", "gold"]) },
    ],
    judgements: (snapshot.weeklyBrief?.core ?? []).slice(0, 4),
    hypotheses: (snapshot.hypotheses?.items ?? [])
      .filter((h) => h.status !== "draft")
      .map((h) => ({ id: h.id, claim: h.claim, status: h.status, reason: h.reason })),
    nextCheck,
    invalidations: (snapshot.validationRules ?? []).map((r) => ({
      name: r.name, threshold: `${r.operator}${r.threshold}${r.unit ?? ""}`, status: r.status ?? null,
    })),
    watchOnly: pickItems(["nfci", "wei"]),
    sourceUrl: "https://evanyfm.github.io/macro-workstation-site/#overview",
    // 明确告诉消费方：数据有截止日，晚于该日的市场动作不属于这份卡
    validityNote: `本卡反映 ${String(snapshot.asOf).slice(0, 10)} 及之前已发布的读数；晚于该日的价格变化不由本卡解释。`,
  };
} catch (error) {
  console.warn(`Judgment card unavailable: ${error.message}`);
}

// 周报：与「上一期可比快照」逐项对比后生成，正文只描述已发布读数
try {
  const histDir = new URL('../public/data/history/', import.meta.url);
  const files = (await readdir(histDir)).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().reverse();
  // 基线 = 最近一个「周日」的快照（周报固定在周日 21:00 生成，快照日期即周报日）。
  // 演进过程：① 硬编码 7 天 → 11-21 跳过 11-20 直接对比 11-08，把两周说成本周；
  //   ② 「上一份快照」→ 12-06 周报拿 12-01 的周中临时快照做基线（审计 MW-003）；
  //   ③ 「上一自然周的周日之后」仍会漏掉 11-30（它落在 12-06 所在 ISO 周的周一之前，
  //      但周日本身属于该周最后一天，按周一起算会把它排除）。
  // 现在直接按「周报日 = 周日」取：找最近一份早于当前、且日期为周日的快照；
  // 若某周漏跑导致找不到，退回「至少间隔 6 天的最近一份」，并在 brief 里标注间隔。
  const today_ = String(snapshot.asOf).slice(0, 10);
  let previous = null;
  let prevDate = null;
  for (const f of files) {
    const d = f.slice(0, 10);
    if (d >= today_) continue;
    const isSunday = new Date(d + "T00:00:00Z").getUTCDay() === 0;
    if (isSunday) { previous = JSON.parse(await readFile(new URL(f, histDir), "utf8")); prevDate = d; break; }
  }
  if (!previous) {
    const cur = new Date(today_ + "T00:00:00Z").getTime();
    for (const f of files) {
      const d = f.slice(0, 10);
      if (d >= today_) continue;
      if ((cur - new Date(d + "T00:00:00Z").getTime()) / 86_400_000 >= 6) {
        previous = JSON.parse(await readFile(new URL(f, histDir), "utf8")); prevDate = d; break;
      }
    }
  }
  // 站外补充（地缘/航运）由 Agent 周更时检索后写入 config/weekly-external.json；期间不匹配则不注入
  let externalBrief = null;
  try {
    externalBrief = JSON.parse(await readFile(new URL('../config/weekly-external.json', import.meta.url), 'utf8'));
  } catch { externalBrief = null; }
  // 复盘在周报之后生成，这里读到的是上一期（滞后一次），quarterTally 会带上截止日
  let verdictReview = null;
  try {
    verdictReview = JSON.parse(await readFile(new URL('../public/data/verdict-review.json', import.meta.url), 'utf8'));
  } catch { verdictReview = null; }
  const brief = buildWeeklyBrief({ current: snapshot, previous, external: externalBrief, verdictReview });
  // 存档索引进 brief 内嵌渲染：file:// 下 fetch 本地 JSON 被浏览器安全策略拦截，不能靠运行时拉取
  let arch = [];
  try {
    arch = JSON.parse(await readFile(new URL('../public/reports/weekly/index.json', import.meta.url), 'utf8'));
  } catch { arch = []; }
  brief.archive = arch;
  snapshot.weeklyBrief = brief;

  // 存档：每期一份 markdown + 索引（用于历史周报栏目）
  const weeklyDir = new URL('../public/reports/weekly/', import.meta.url);
  await mkdir(weeklyDir, { recursive: true });
  await writeFile(new URL(`${brief.asOf}.md`, weeklyDir), renderWeeklyMarkdown(brief) + '\n', 'utf8');
  const idxPath = new URL('index.json', weeklyDir);
  let index = [];
  try { index = JSON.parse(await readFile(idxPath, 'utf8')); } catch { index = []; }
  if (!index.some((x) => x.asOf === brief.asOf)) {
    index.unshift({ asOf: brief.asOf, title: brief.title, core: brief.core.slice(0, 2), generatedAt: brief.generatedAt });
    index.sort((a, b) => String(b.asOf).localeCompare(String(a.asOf)));
    await writeFile(idxPath, JSON.stringify(index.slice(0, 60), null, 2) + '\n', 'utf8');
  }
  console.warn(`Weekly brief generated: ${brief.asOf} (prev ${brief.previousAsOf ?? '—'})`);
} catch (error) {
  console.warn(`Weekly brief unavailable: ${error.message}`);
}

// FOMC 官网日程补齐：不依赖 low-frequency 的 CME/Investing 分支。
// 2026-12-11：12-09 会议闭幕后 fedMeetings 只剩 3 条历史，页面 upcoming 归零，
// ci-check-pages 的「必须渲染 1-2 个即将召开会议」失败。断言没错，是数据缺 2027 年日程。
// 这里统一补：只加「今天及以后」且不存在的日期，标 scheduled + awaiting_window、不带概率。
try {
  const cfg = JSON.parse(await readFile(new URL("../config/fed-meetings.json", import.meta.url), "utf8"));
  const todayStr = String(snapshot.asOf).slice(0, 10);
  const have = new Set((snapshot.fedMeetings ?? []).map((m) => m.decisionDate));
  let addedFomc = 0;
  for (const c of cfg) {
    if (!c?.decisionDate || have.has(c.decisionDate) || c.decisionDate < todayStr) continue;
    snapshot.fedMeetings.push({
      decisionDate: c.decisionDate,
      meetingDate: c.decisionDate,
      healthStatus: "scheduled",
      status: "scheduled",
      probabilityBasis: "awaiting_window",
      displayProbability: "—",
      checkedAt: new Date().toISOString(),
      source: { label: "Federal Reserve FOMC calendar", url: "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm" },
      interpretation: `官方日程已公布（${c.note ?? ""}），定价窗口未开，暂不给出概率。`,
    });
    addedFomc += 1;
  }
  if (addedFomc) {
    snapshot.fedMeetings.sort((a, b) => String(a.decisionDate).localeCompare(String(b.decisionDate)));
    console.log(`FOMC: merged ${addedFomc} scheduled meetings from official calendar`);
  }
  // 已闭幕的会议不能再带 awaiting_window：这个标记的含义是「窗口未开」，
  // 而 12-09 已决议并标为 resolved，留着会让「未开窗必须 scheduled」的断言失败。
  for (const m of snapshot.fedMeetings) {
    if (String(m.decisionDate) < todayStr && m.probabilityBasis === "awaiting_window") {
      m.probabilityBasis = "closed";
    }
  }
} catch (error) {
  console.warn(`FOMC calendar merge skipped: ${error.message}`);
}

// 数字花园已有同期文章时优先引用它：用户 2026-12-11 定的分工是
// 「数字花园出成品 → 宏观站引用」，所以这里先读，读到就不再自己发。
try {
  const gPath = new URL("../../digital-garden/user-articles.json", import.meta.url);
  const g = JSON.parse(await readFile(gPath, "utf8"));
  const d = String(snapshot.asOf).slice(0, 10);
  const hit = (g.articles ?? []).find(
    (a) => a.cat === "宏观研究" && String(a.title ?? "").includes(d),
  );
  if (hit) {
    snapshot.gardenArticle = {
      action: "linked",
      title: hit.title,
      id: hit.id,
      chars: String(hit.body ?? "").length,
      rev: hit.rev ?? 1,
      url: `https://evanyfm.github.io/digital-garden/article.html?id=${hit.id}`,
    };
    console.log(`Garden article linked: ${hit.title} (${String(hit.body ?? "").length} chars)`);
  } else {
    // 本期数字花园没有对应文章：清掉上一期的链接，避免页面上挂着一份过期的「在线阅读」。
    delete snapshot.gardenArticle;
  }
} catch {
  // 读不到就不显示；不猜、不用上一期的链接
  delete snapshot.gardenArticle;
}

// 发布到数字花园（用户 2026-12-11 确认 B 方案：只发周报 Markdown 正文）
//   只在周更时执行，避免日更把同一期反复重发；失败不阻塞管线（文章可以补发）。
const _gwFreqs = String(process.env.UPDATE_FREQUENCIES ?? "").split(",").map((s) => s.trim());
// 只在「周报日」（周日）发布：周更之外的 weekly 跑批（补数、测试）不该把当期稿发出去。
// 漏跑的周日用 `npm run publish:garden -- --date YYYY-MM-DD` 手动补发。
const _gwDow = new Date(String(snapshot.asOf).slice(0, 10) + "T00:00:00Z").getUTCDay();
// 数字花园已有同期文章（action=linked）就不再自己发，避免一份周报两个版本。
if (_gwFreqs.includes("weekly") && _gwDow === 0 && snapshot.gardenArticle?.action !== "linked") {
  try {
    const { publishWeeklyReport } = await import("./publish-to-garden.mjs");
    const d = String(snapshot.asOf).slice(0, 10);
    const r = await publishWeeklyReport({
      reportPath: new URL(`../public/reports/weekly/${d}.md`, import.meta.url),
      date: d,
    });
    snapshot.gardenArticle = {
      ...r,
      url: `https://evanyfm.github.io/digital-garden/article.html?id=${r.id}`,
    };
    console.log(`Garden article ${r.action}: ${r.title} (${r.chars} chars)`);
  } catch (error) {
    console.warn(`Garden publish skipped: ${error.message}`);
  }
}

await writeFile(snapshotUrl, JSON.stringify(snapshot, null, 2) + "\n", "utf8");
// 判断卡单独落盘：美股站只读这一个文件，不必解析整个 latest.json
if (snapshot.judgmentCard) {
  await writeFile(new URL("../public/data/judgment-card.json", import.meta.url),
    JSON.stringify(snapshot.judgmentCard, null, 2) + "\n", "utf8");
}
console.log(`Updated ${snapshot.marketGroups.flatMap((group) => group.instruments).length} daily market instruments at ${snapshot.asOf}`);


console.log("UPDATE_RESULT="+JSON.stringify({status:updateWarnings.length?"partial":"updated",warningCount:updateWarnings.length}));

