// Generates a narrative macro market report from public/data/latest.json
// after each full data update. Output: public/reports/market-brief-YYYY-MM-DD.md
// The report summarizes — it never invents numbers; every figure is quoted
// from the snapshot with its own data date.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const root = new URL("../", import.meta.url);
const snapshot = JSON.parse(await readFile(new URL("../public/data/latest.json", import.meta.url), "utf8"));

const today = new Date().toLocaleString("sv-SE", { timeZone: "Asia/Shanghai" }).slice(0, 10);
const ind = Object.fromEntries((snapshot.indicators ?? []).map((i) => [i.id, i]));
const inst = Object.fromEntries((snapshot.marketGroups ?? []).flatMap((g) => g.instruments).map((i) => [i.id, i]));
const pulse = Object.fromEntries((snapshot.macroPulse ?? []).map((g) => [g.id, g]));
const metric = (g, id) => (pulse[g]?.metrics ?? []).find((m) => m.id === id);
const L = [];
const ref = (label, value, date) => `- ${label}：**${value}**（数据日 ${date ?? "—"}）`;

L.push(`# 宏观市场简报 · ${today}`);
L.push("");
L.push(`> 由数据更新流水线自动生成于 ${snapshot.asOf}。所有数字均引自当日快照并保留原始数据日期；过期观察仅作背景，不参与结论。本文是数据综述，不构成交易指令。`);
L.push("");
L.push(`## 一句话概括`);
L.push("");
L.push(`${snapshot.regime || snapshot.mainConflict || "（快照缺概括字段）"}`);
L.push("");

/* 流动性与资金价格 */
L.push(`## 流动性与资金价格`);
L.push("");
const si = ind.sofrIorb, rr = ind.rrp, walcl = ind.walcl, res = ind.reserves, tga = ind.tga;
if (si) L.push(ref("SOFR-IORB", si.displayValue + "（" + (si.change ?? "") + "）", si.dataDate));
if (rr) L.push(ref("ON RRP", rr.displayValue, rr.dataDate));
if (walcl) L.push(ref("美联储总资产 WALCL", walcl.displayValue, walcl.dataDate));
if (res) L.push(ref("银行准备金", res.displayValue, res.dataDate));
if (tga) L.push(ref("财政账户 TGA", tga.displayValue, tga.dataDate));
const liqu = snapshot.liquiditySummary ?? {};
if (liqu.state) L.push(`- 流动性总评：${liqu.state}。${liqu.interpretation ?? ""}`);
L.push("");

/* 利率与政策定价 */
L.push(`## 利率与政策定价`);
L.push("");
const u2 = ind.ust2 ?? inst.ust2, u10 = ind.ust10 ?? inst.ust10, tp = ind.tips10;
if (u2) L.push(ref("美国 2Y", u2.displayValue + "（" + (u2.change ?? "") + "）", u2.dataDate));
if (u10) L.push(ref("美国 10Y", u10.displayValue + "（" + (u10.change ?? "") + "）", u10.dataDate));
if (tp) L.push(ref("10Y TIPS 实际利率", tp.displayValue + "（" + (tp.change ?? "") + "）", tp.dataDate));
// 只取「未闭幕」的最近一次会议：fedMeetings 按时间升序，直接取 [0] 会把已决议的旧会标成「下次」。
const fm = (snapshot.fedMeetings ?? []).find((m) => String(m.decisionDate ?? m.meetingDate ?? "").slice(0, 10) >= today);
if (fm) {
  const fmDate = String(fm.decisionDate ?? fm.meetingDate).slice(0, 10);
  if (fm.status === "scheduled" || fm.probabilityBasis === "awaiting_window") {
    L.push(`- 下次 FOMC（${fmDate}）：未到定价窗口（决议前 14 天起才自算），本期不发概率。`);
  } else {
    L.push(`- 下次 FOMC（${fmDate}）：市场定价最可能区间 ${fm.displayProbability}（${(fm.source ?? {}).label ?? ""} · ${fm.dataDate}）。${String(fm.source?.label ?? "").includes("Investing") ? "Investing.com 存在间歇拦截，决议日前需人工复核。" : ""}`);
  }
}
const tpx = (snapshot.treasuryObservations ?? []).find((t) => t.id === "term-premium");
if (tpx) L.push(ref("10Y 期限溢价（Kim-Wright）", tpx.displayValue, tpx.dataDate));
L.push("");

/* 信用与风险偏好 */
L.push(`## 信用与风险偏好`);
L.push("");
for (const id of ["hy", "cccOas", "bbbOas", "cccBbbOas"]) {
  const i = ind[id];
  if (i) L.push(ref(i.name, i.displayValue + "（" + (i.change ?? "") + "）", i.dataDate));
}
const vix = ind.vix, move = ind.move;
if (vix) L.push(ref("VIX", vix.displayValue, vix.dataDate));
if (move) L.push(ref("MOVE", move.displayValue, move.dataDate));
L.push("");

/* 增长与通胀 */
L.push(`## 增长与通胀`);
L.push("");
const gdp = metric("growth", "gdpnow");
if (gdp) L.push(ref("亚特兰大联储 GDPNow", gdp.displayValue + "（" + (gdp.signal ?? "") + "）", gdp.dataDate));
const survey = metric("growth", "mfgSurvey");
if (survey) L.push(ref("制造业景气（NY / Philly 联储扩散指数）", survey.displayValue, survey.dataDate));
const claims = metric("employment", "initialClaims4w");
if (claims) L.push(ref("初请失业金 4 周均值", claims.displayValue, claims.dataDate));
const cpi = metric("inflation", "cpi"), pce = metric("inflation", "pce");
if (cpi) L.push(ref("官方 CPI/核心 CPI（同比）", cpi.displayValue, cpi.dataDate));
if (pce) L.push(ref("官方 PCE/核心 PCE（同比）", pce.displayValue, pce.dataDate));
for (const id of ["cpiNowcast", "pceNowcast"]) {
  const n = metric("inflation", id);
  if (n) L.push(ref(n.name, n.displayValue + "（环比，12个月 " + (n.change ?? "").replace("12个月 ", "") + "）", n.dataDate));
}
L.push("");

/* 市场结果 */
L.push(`## 市场结果（股票 · 商品 · 汇率）`);
L.push("");
for (const g of snapshot.marketGroups ?? []) {
  const rows = g.instruments
    .filter((i) => i.displayValue && i.displayValue !== "未读取")
    .map((i) => `- ${i.name}：**${i.displayValue}**（${i.change ?? "—"}，周 ${i.change5d ?? "—"}、月 ${i.change20d ?? "—"}；${i.dataDate}）`);
  if (rows.length) { L.push(`**${g.name}**`); L.push(""); L.push(...rows); L.push(""); }
}

/* 反证与触发 */
L.push(`## 反证条件与触发`);
L.push("");
for (const t of snapshot.triggers ?? []) {
  L.push(`- ${t.indicator}：当前 ${t.current}，触发线 ${t.threshold}。${t.meaning ?? ""}`);
}
L.push("");
L.push(`---`);
L.push(`*报告由流水线自动生成；分析性语句仅描述数据方向，投资决策需按工作台六变量框架与反证流程另行完成。*`);

const outDir = new URL("../public/reports/", import.meta.url);
await mkdir(outDir, { recursive: true });
const outFile = new URL(`../public/reports/market-brief-${today}.md`, import.meta.url);
await writeFile(outFile, L.join("\n") + "\n", "utf8");
console.log(`[market-report] written ${outFile.pathname}`);
