import { updateIsm } from "./ism-pmi.mjs";
import { updateMacroSeries } from "./macro-series.mjs";
import { assessSnapshot } from "./snapshot-health.mjs";
import { FED_SOURCE, parseInvestingFed, applyInvestingFed } from "./investing-fed.mjs";
import { parseGdpNow } from "./data-integrity.mjs";
import { readFile, writeFile } from "node:fs/promises";


const snapshotUrl = new URL("../public/data/latest.json", import.meta.url);
const snapshot = JSON.parse(await readFile(snapshotUrl, "utf8"));
const frequencies = new Set((process.env.UPDATE_FREQUENCIES ?? "monthly,quarterly,event").split(","));

async function fetchText(url) {
  const response = await fetch(url, {
    headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36", "accept": "text/html,application/json;q=0.9,*/*;q=0.8", "accept-language": "en-US,en;q=0.9" },
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
  return response.text();
}

function macroMetric(id) {
  return snapshot.macroPulse.flatMap((group) => group.metrics).find((metric) => metric.id === id);
}

function updateGdpNow(html) {
  const {value,dataDate,period}=parseGdpNow(html);
  const metric=macroMetric("gdpnow");
  if(metric.dataDate && dataDate < String(metric.dataDate).slice(0,10))throw new Error("GDPNow older observation retained");
  metric.displayValue=`${value.toFixed(1)}%`;
  metric.dataDate=dataDate;
  if(period)metric.period=period;
  metric.change = "年化预测";
  metric.signal = value < 0 ? "收缩风险" : value < 2 ? "温和增长" : "增长偏强";
  metric.interpretation = value < 0
    ? "模型已进入负增长区间，需要用就业、消费和硬数据确认是否形成衰退。"
    : value < 2
      ? "尚不支持衰退交易，但增长缓冲并不强。"
      : "短期增长保持韧性，提高利率在高位停留或进一步收紧的门槛。";
}

async function updateInvestingMeetings() {
  const input = process.env.INVESTING_FED_FILE
    ? await readFile(process.env.INVESTING_FED_FILE, "utf8")
    : await fetchText(FED_SOURCE.url);
  applyInvestingFed(snapshot, parseInvestingFed(input));
}

const checks = [];
const auditResults={};

/* FOMC pricing from CME 30-Day Federal Funds futures (ZQ), FedWatch-style
   self-calculation. CME's own pages block scripted clients outright, but the
   underlying ZQ quote is on Yahoo (via curl; Node fetch gets 403 there too).
   Algorithm: implied month-average EFFR = 100 - ZQ price; split the meeting
   month into pre/post decision days and solve the +25bp probability from
   E[post] = (implied*30 - effr_mid*pre)/post. Distributions beyond the near
   contract are NOT fabricated — farther meetings stay manual. */
const CME_FED_SOURCE = { label: "CME 30-Day Fed Funds Futures（FedWatch 算法自算）", url: "https://www.cmegroup.com/markets/interest-rates/cme-fedwatch-tool.html" };
async function updateCmeFedPricing() {
  const chartUrl = "https://query1.finance.yahoo.com/v8/finance/chart/ZQ%3DF?range=10d&interval=1d";
  let body = "";
  try {
    body = await fetchText(chartUrl);
  } catch {
    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const r = await promisify(execFile)("curl", ["-s", "--compressed", "-A", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36", chartUrl], { timeout: 45_000, maxBuffer: 10_000_000 });
    body = r.stdout;
  }
  const chart = JSON.parse(body).chart?.result?.[0];
  const closes = (chart?.indicators?.quote?.[0]?.close ?? []).filter(Number.isFinite);
  if (!closes.length) throw new Error("ZQ=F quote missing");
  const price = closes.at(-1);
  const implied = 100 - price;

  const { loadFredKey, fetchFredRows } = await import("./fred-api.mjs");
  const effrRows = await fetchFredRows(fetchText, "EFFR", { key: await loadFredKey() });
  const effr = effrRows.at(-1).value;
  const lo = Math.floor(effr / 0.25) * 0.25;
  const mid = lo + 0.125;

  const meetings = (snapshot.fedMeetings ?? []).filter((m) => m.decisionDate >= new Date().toISOString().slice(0, 10)).sort((a, b) => a.decisionDate.localeCompare(b.decisionDate));
  const next = meetings[0];
  if (!next) throw new Error("No upcoming FOMC meeting in snapshot");
  // AGENTS.md 待办：ZQ 主力合约滚动错位（应按会议月份取 ZQV6/ZQZ6）修复前，
  // 人工核验的官方 FedWatch 值禁止被自算覆盖——检测到核验来源直接跳过自算。
  if (next.source?.label?.includes("核验") || next.healthStatus === "manual") {
    snapshot.fedPricingStatus = {
      provider: next.source?.label ?? CME_FED_SOURCE.label,
      status: "manual_verified",
      checkedAt: new Date().toISOString(),
      message: "近端会议为人工核验官方 FedWatch 值；自算按月合约映射修复前不覆盖（AGENTS.md 待办）。",
    };
    auditResults.fedMeetings = "manual";
    return;
  }
  const d = new Date(next.decisionDate + "T12:00:00Z");
  const monthDays = new Date(d.getUTCFullYear(), d.getUTCMonth() + 1, 0).getUTCDate();
  const daysToMeeting = Math.round((d - new Date()) / 86_400_000);
  // Within ~2 weeks of the decision the liquid ZQ contract has rolled to the
  // post-meeting month, so implied maps linearly onto the whole-month rate.
  // Earlier than that the near contract is the meeting month itself and the
  // decision-day split applies.
  let ePost;
  if (daysToMeeting <= 14) ePost = implied;
  else {
    const pre = d.getUTCDate() - 1;
    const post = monthDays - pre;
    ePost = (implied * monthDays - mid * pre) / post;
  }
  let p25 = (ePost - mid) / 0.25;
  let p50 = 0;
  if (p25 > 1) { p50 = Math.min((ePost - (mid + 0.25)) / 0.25, 1); p25 = 1 - p50; }
  if (p25 < 0) { throw new Error(`Implied path ${ePost.toFixed(3)} below current range — cut priced; distribution needs cut buckets`); }
  const ranges = [];
  if (1 - p25 - p50 > 0.0001) ranges.push({ lower: lo, upper: lo + 0.25, probability: Number(((1 - p25 - p50) * 100).toFixed(1)), previousDayProbability: null, previousWeekProbability: null });
  if (p25 > 0.0001) ranges.push({ lower: lo + 0.25, upper: lo + 0.5, probability: Number((p25 * 100).toFixed(1)), previousDayProbability: null, previousWeekProbability: null });
  if (p50 > 0.0001) ranges.push({ lower: lo + 0.5, upper: lo + 0.75, probability: Number((p50 * 100).toFixed(1)), previousDayProbability: null, previousWeekProbability: null });
  const modal = ranges.reduce((a, b) => a.probability >= b.probability ? a : b);

  Object.assign(next, {
    meetingDate: next.decisionDate, decisionDate: next.decisionDate,
    probabilityBasis: "target_rate_distribution", targetRanges: ranges,
    displayProbability: modal.probability.toFixed(1) + "%",
    dataDate: new Date().toISOString(), sourceUpdatedAt: new Date().toISOString(),
    checkedAt: new Date().toISOString(), source: CME_FED_SOURCE, confidence: "中",
    interpretation: `基于 30 天联邦基金期货（ZQ 最新 ${price.toFixed(3)}，隐含月均 EFFR ${implied.toFixed(3)}%）按 FedWatch 算法自算：最可能区间 ${modal.lower.toFixed(2)}–${modal.upper.toFixed(2)}%，概率 ${modal.probability.toFixed(1)}%。近月合约为准；之前来源的日/周对比不适用于自算口径。`,
  });
  // Farther meetings: CME blocks scripted access and no far-contract feed is
  // wired, so keep prior data but mark manual instead of implying freshness.
  for (const farther of meetings.slice(1)) {
    farther.healthStatus = "manual";
    farther.interpretation = "远月合约未接入自动计算；CME 官方页面对脚本封锁，请人工打开 FedWatch 工具核验后更新。";
  }
  snapshot.fedPricingStatus = { provider: CME_FED_SOURCE.label, status: "updated", checkedAt: new Date().toISOString() };
  auditResults.fedMeetings = "updated";
}

if (frequencies.has("event")) {
  checks.push(
    fetchText("https://www.atlantafed.org/research-and-data/data/gdpnow")
      .then(updateGdpNow)
      .then(() => {auditResults.gdpnow="updated";return "GDPNow updated";})
      .catch((error) => {auditResults.gdpnow="failed";return `GDPNow retained: ${error.message}`;}),
    updateCmeFedPricing()
      .then(() => "Fed pricing self-calculated from CME ZQ futures")
      .catch((cmeError) =>
        updateInvestingMeetings()
          .then(() => {auditResults.fedMeetings="updated";return `CME ZQ failed (${cmeError.message}); Fed probabilities updated from Investing.com fallback`;})
          .catch((error) => {auditResults.fedMeetings="failed";snapshot.fedPricingStatus={provider:FED_SOURCE.label,status:"failed",checkedAt:new Date().toISOString(),message:"CME 自算与 Investing 均未更新；保留原来源和时间，请人工核验 CME FedWatch。"};return `Fed probabilities retained: ${error.message}`;}),
      ),
  );
}

if (frequencies.has("monthly")) {
  for(const group of snapshot.macroPulse) for(const metric of group.metrics) if(['ismMfg','globalMfgPmi','ismServices'].includes(metric.id)) metric.lastAttemptStatus='manual_verification_required';
  auditResults.monthly="partial";
}

/* S&P Global (Markit) US PMI via the mql5 economic calendar.
   Node fetch times out on mql5, so fall back to a curl subprocess.
   Row shape: <td id="actualValueDate" data-date="ms"> + actual / forecast / previous cells.
   Manufacturing is the primary read; Services exists because ISM has no
   scriptable source (FRED withdrew NAPM/NAPMSDI and ismworld.org sits behind
   Akamai), so the services leg of the growth read would otherwise be a blank.
   Both are always labelled S&P Global so they are never mistaken for ISM. */
async function updateSpGlobalPmi({ slug, id, name, kind }) {
  let metric = macroMetric(id);
  if (!metric) {
    metric = { id, name };
    snapshot.macroPulse.find((g) => g.id === "growth").metrics.push(metric);
  }
  metric.id = id;
  metric.name = name;
  metric.lastAttemptAt = new Date().toISOString();
  const url = `https://www.mql5.com/zh/economic-calendar/united-states/${slug}`;
  let html = "";
  try {
    html = await fetchText(url);
  } catch {
    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const result = await promisify(execFile)("curl", ["-s", "--compressed", "-A", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36", url], { timeout: 45_000, maxBuffer: 20_000_000 });
    html = result.stdout;
  }
  const ms = Number(html.match(/id="actualValueDate"[^>]*data-date="(\d{13})"/)?.[1]);
  const actual = Number(html.match(/event-table__actual[^>]*>\s*(?:<span[^>]*>)?\s*([\d.]+)\s*(?:<\/span>)?\s*<\/td>/)?.[1]);
  if (!Number.isFinite(ms) || !Number.isFinite(actual) || actual < 20 || actual > 80) throw new Error(`mql5 US ${kind} PMI parse failed`);
  const dataDate = new Date(ms).toISOString().slice(0, 10);
  if (metric.dataDate && dataDate < String(metric.dataDate).slice(0, 10)) throw new Error(`Older ${kind} PMI observation retained`);
  Object.assign(metric, {
    displayValue: actual.toFixed(1), value: actual, change: "50 为荣枯线", dataDate,
    signal: actual > 50 ? `${kind}扩张` : `${kind}收缩`,
    interpretation: `S&P Global（原Markit）美国${kind}PMI，50为扩张分界；与 ISM 是不同编制方与样本，作为该行业的独立交叉验证，月度发布且初值/终值可能修订。`,
    source: { label: `S&P Global US ${kind} PMI (mql5 经济日历)`, url },
    lastAttemptStatus: "updated", lastSuccessAt: new Date().toISOString(),
  });
  auditResults[id] = "updated";
}

if (frequencies.has("monthly")) {
  for (const cfg of [
    { slug: "markit-manufacturing-pmi", id: "usMfgPmi", name: "美国制造业PMI(S&P Global)", kind: "制造业" },
    { slug: "markit-services-pmi", id: "usServicesPmi", name: "美国服务业PMI(S&P Global)", kind: "服务业" },
  ]) {
    checks.push(updateSpGlobalPmi(cfg)
      .then(() => `${cfg.name} updated from mql5`)
      .catch((error) => { auditResults[cfg.id] = "manual"; return `${cfg.name} kept for manual verification: ${error.message}`; }));
  }
}
if (frequencies.has("quarterly")) {
  auditResults.quarterly="manual_verification_required";
}

const results = await Promise.all(checks);
Object.assign(auditResults, await updateMacroSeries(snapshot,frequencies,fetchText));
if(frequencies.has('monthly')) {
  try {Object.assign(auditResults,await updateIsm(snapshot,fetchText));}catch(error){for(const metric of snapshot.macroPulse.flatMap(g=>g.metrics).filter(m=>['ismMfg','ismServices'].includes(m.id))){metric.lastAttemptStatus='failed';metric.lastError=error.message;}auditResults.ism='failed';}
}
if(frequencies.has('weekly')) auditResults.weekly=Object.entries(auditResults).some(([k,v])=>k==='macro.initialClaims4w' && v==='failed')?'failed':'updated';
const registry=JSON.parse(await readFile(new URL('../config/data-sources.json',import.meta.url),'utf8'));
// Re-apply the nowcast cross-reference after updateMacroSeries may have
// overwritten the official CPI/PCE interpretations (low-frequency writes last).
(function linkNowcastToOfficial(){
  const inflation = snapshot.macroPulse.find((g) => g.id === "inflation");
  const cn = inflation?.metrics.find((m) => m.id === "cpiNowcast");
  const pn = inflation?.metrics.find((m) => m.id === "pceNowcast");
  const officialCpi = inflation?.metrics.find((m) => m.id === "cpi");
  const officialPce = inflation?.metrics.find((m) => m.id === "pce");
  if (cn && officialCpi) officialCpi.interpretation = `CPI同比采用未季调系列，环比采用季调系列。官方已发布至 ${String(officialCpi.dataDate || "").slice(0, 7)}；${cn.period || "下一期"} 环比克利夫兰联储 Nowcast 预估 ${cn.displayValue}（${cn.dataDate}），官方值发布后以 FRED 序列为准。`;
  if (pn && officialPce) officialPce.interpretation = `PCE按BEA系列口径。官方已发布至 ${String(officialPce.dataDate || "").slice(0, 7)}；${pn.period || "下一期"} 环比克利夫兰联储 Nowcast 预估 ${pn.displayValue}（${pn.dataDate}），官方值发布后以 FRED 序列为准。`;
})();
snapshot.dataHealth=assessSnapshot(snapshot,registry);
snapshot.asOf = new Date().toLocaleString("sv-SE", { timeZone: "Asia/Shanghai" }).replace(" ", "T") + "+08:00";
await writeFile(snapshotUrl, JSON.stringify(snapshot, null, 2) + "\n", "utf8");
for (const result of results) console.log(result);
if(frequencies.has("event"))auditResults.event=Object.values(auditResults).includes("failed")?"failed":"updated";
console.log("UPDATE_RESULT="+JSON.stringify(auditResults));

