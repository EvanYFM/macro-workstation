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
if (frequencies.has("event")) {
  checks.push(
    fetchText("https://www.atlantafed.org/research-and-data/data/gdpnow")
      .then(updateGdpNow)
      .then(() => {auditResults.gdpnow="updated";return "GDPNow updated";})
      .catch((error) => {auditResults.gdpnow="failed";return `GDPNow retained: ${error.message}`;}),
    updateInvestingMeetings()
      .then(() => {auditResults.fedMeetings="updated";return "Fed probabilities updated from Investing.com";})
      .catch((error) => {auditResults.fedMeetings="failed";snapshot.fedPricingStatus={provider:FED_SOURCE.label,status:"failed",checkedAt:new Date().toISOString(),message:"Investing 数据未更新；保留原来源和时间，请打开源站核验。"};return `Fed probabilities retained: ${error.message}`;}),
  );
}

if (frequencies.has("monthly")) {
  for(const group of snapshot.macroPulse) for(const metric of group.metrics) if(['ismMfg','globalMfgPmi','ismServices'].includes(metric.id)) metric.lastAttemptStatus='manual_verification_required';
  auditResults.monthly="partial";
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
snapshot.dataHealth=assessSnapshot(snapshot,registry);
snapshot.asOf = new Date().toLocaleString("sv-SE", { timeZone: "Asia/Shanghai" }).replace(" ", "T") + "+08:00";
await writeFile(snapshotUrl, JSON.stringify(snapshot, null, 2) + "\n", "utf8");
for (const result of results) console.log(result);
if(frequencies.has("event"))auditResults.event=Object.values(auditResults).includes("failed")?"failed":"updated";
console.log("UPDATE_RESULT="+JSON.stringify(auditResults));

