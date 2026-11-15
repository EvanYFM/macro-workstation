import { validatePublicTree } from "./publish-guards.mjs";
import vm from "node:vm";
import { observationDates } from "./data-integrity.mjs";
/**
 * Zero-dependency verification for the built static site (dist/pages) and the
 * garden template it comes from. Mirrors the deploy repo's site-check.yml so
 * the same gates run locally (pre-publish) and in CI (source repo) before a
 * publish ever leaves the machine.
 *
 * Usage: node scripts/build-static.mjs && node scripts/ci-check-pages.mjs
 */
import { readFileSync, existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pagesDir = path.join(root, "dist", "pages");
const gardenTemplate = readFileSync(path.join(root, "garden", "index.html"), "utf8");

function assert(condition, message) {
  if (!condition) throw new Error(`ci-check-pages: ${message}`);
}

/* ---------- template guards (regression fences for past audit fixes) ---------- */
assert(!gardenTemplate.includes("fonts.googleapis"), "garden template re-introduced Google Fonts (audit S1)");
assert(!gardenTemplate.includes("fonts.gstatic"), "garden template re-introduced fonts.gstatic (audit S1)");
assert(gardenTemplate.includes("hashchange"), "garden template lost the hashchange listener (audit S3)");

/* ---------- built output ---------- */
assert(existsSync(path.join(pagesDir, "index.html")), "dist/pages/index.html missing; run build-static first");
await validatePublicTree(pagesDir);
const html = readFileSync(path.join(pagesDir, "index.html"), "utf8");
const manifest = JSON.parse(readFileSync(path.join(pagesDir, "run-manifest.json"), "utf8"));

assert(!html.includes("fonts.googleapis") && !html.includes("fonts.gstatic"), "render-blocking Google Fonts found in output (audit S1)");
assert(!html.includes("__SNAP__"), "unreplaced __SNAP__ placeholder in output");
assert(/property="og:image" content="https:\/\//.test(html), "og:image is not an absolute URL (audit S4)");

const snap = html.match(/<script type="application\/json" id="snap">([\s\S]*?)<\/script>/);
assert(snap, "snap data script missing in output");
JSON.parse(snap[1].replaceAll("<\\/", "</"));
const js = html.match(/<script>([\s\S]*?)<\/script>\s*<\/body>/);
assert(js, "inline app script missing in output");
new Function(js[1]); // throws on syntax errors
// Execute the actual inline renderer with a minimal DOM, catching runtime errors.
const nodes=new Map();
function node(key){if(!nodes.has(key))nodes.set(key,{innerHTML:"",textContent:"",dataset:{},style:{},classList:{add(){},remove(){},toggle(){}},appendChild(){},addEventListener(){},querySelectorAll(){return [];},setAttribute(){}});return nodes.get(key);}
node("snap").textContent=snap[1];
const context={document:{getElementById:node,querySelector:node,querySelectorAll:()=>[],createElement:node,addEventListener(){},documentElement:node("root")},window:{addEventListener(){},scrollTo(){}},location:{hash:""},history:{replaceState(){}},localStorage:{getItem(){return null;}},requestAnimationFrame:fn=>fn(),setTimeout:fn=>fn(),console,Date,Intl};
vm.runInNewContext(js[1],context,{timeout:5000});
const rendered=[...nodes.values()].map(n=>n.innerHTML).join("\n");
assert(rendered.includes("数据健康"),"data health panel did not render");
assert(!rendered.includes("NaN"),"renderer emitted NaN");
// Evidence objects expose `value`, not `displayValue`; reading the latter renders
// "… undefined …" into the analysis prose. Cheap fence against that regression.
assert(!rendered.includes("undefined"),"renderer emitted undefined (evidence objects expose .value, not .displayValue)");
// A stale reading is still the latest one available, so it must be disclosed as a
// caveat rather than collapsing the whole variable into a placeholder.
assert(!/证据不足/.test(rendered),"a variable degraded to the '证据不足' placeholder instead of reporting its latest reading");
for(const id of ["growth","inflation","monetary","fiscal","liquidity","dollar"]){
  const def=context.VAR_DEFS.find(v=>v.id===id);
  assert(def,`missing variable definition: ${id}`);
  assert(def.state && def.state.length>=6,`variable ${id} has no readable state`);
  const analysis=(context.dataAnalysis(def)||"").replace(/<[^>]*>/g,"").trim();
  assert(analysis.length>=120,`variable ${id} rendered no data analysis (${analysis.length} chars)`);
}
// A resolved FOMC meeting has no hike/hold/cut odds, so the legacy probability
// bars emitted "width:NaN%". `rendered` is the post-execution DOM text, so this
// inspects real output values rather than the template source.
const badWidths=[...rendered.matchAll(/width:\s*([^;"']*)/g)].map(m=>m[1].trim()).filter(v=>v!==""&&!/^\d+(\.\d+)?%$/.test(v));
assert(badWidths.length===0,`non-numeric bar width(s): ${badWidths.join(", ")}`);
assert(!/probabilityBasis/.test(rendered),"renderer leaked the raw probabilityBasis field name into the page");
assert((rendered.match(/class="research-card"/g)||[]).length===5,"five research cards must render");
assert((rendered.match(/限制：/g)||[]).length>=5 && (rendered.match(/下一关注：/g)||[]).length>=5,"research cards must show limits and follow-up");
const views=JSON.parse(snap[1]).researchViews;
assert(context.renderResearchViews(views,"changed").includes("数据快照已变化"),"old research must be labelled when data advances");
assert(!context.renderResearchViews(views,views.snapshotAsOf).includes("数据快照已变化"),"matching research snapshot must not warn about changed data");
const escaped=structuredClone(views);
escaped.cards[0].title='<img src=x onerror=alert(1)>';
assert(context.renderResearchViews(escaped,views.snapshotAsOf).includes('&lt;img'),"research copy must be HTML escaped");
assert(views.cards.every(c=>c.limit && c.watch && c.sources.length && c.sources.every(s=>new URL(s.url).protocol==='https:')),"research cards require limits, follow-up and HTTPS sources");
assert(Number.isInteger(views.reviewCycleDays) && views.reviewCycleDays>0,"research views must declare a reviewCycleDays SLA");
assert(/^\d{4}-\d{2}-\d{2}$/.test(views.nextReviewDue||""),"research views must carry nextReviewDue (YYYY-MM-DD)");
const slaNow=context.computeReviewSla(views,Date.now());
assert(slaNow.nextReviewDue===views.nextReviewDue,"nextReviewDue must be derived from reviewedAt + reviewCycleDays, not hand-written");
if(slaNow.overdueDays>0){
  assert(rendered.includes(`研究观点已超期 ${slaNow.overdueDays} 天未复核`),"overdue research views must raise the SLA flag near the main thesis");
}else{
  assert(rendered.includes("研究观点复核"),"review cadence must be stated even when the SLA is met");
}

/* Day 5 surfaces: 合成水位 + 反证上探。两条都必须由数据驱动渲染，
   否则「反证触发只在页面下半部可见」的缺陷会悄悄回归。 */
// 架构决策（2026-10-27）：合成总分不再作为主判断，改为六维雷达 + 分项证据
assert(rendered.includes("Six-Dimension Radar"),"score radar section missing from overview");
const radarItems=(rendered.match(/class="rl-item"/g)||[]).length;
assert(radarItems===6,`radar must list six dimensions (got ${radarItems})`);
assert(/class="rshape"/.test(rendered),"radar polygon missing");
assert(rendered.includes("不做等权合成"),"radar must state that no equal-weight composite is produced");
assert(rendered.includes("不输出「合成总分」"),"page must say the composite is not used as a verdict");
// 统一结论模板（审计第九节）：八个字段可缺失但标题必须在
for(const k of ["支持证据","反对证据","传导假说","已计价程度","下一验证","失效条件"]){
  assert(rendered.includes(k),`thesis template missing field: ${k}`);
}
// 卡阵指示灯只反映时效，不得再跨维度借分
assert(!/SIG_DIM/.test(html),"variable card lights must not map to scorecard dimensions (cross-dimension borrowing)");
assert(/class="alert-strip"/.test(rendered),"thesis block must carry the triggered-alert strip");
assert(/id="rules"/.test(rendered),"rules panel must expose an #rules anchor for the alert strip");
const latestSnapshot=JSON.parse(snap[1]).snapshot;
const trigList=latestSnapshot.triggeredAlerts||[];
const rulesInData=latestSnapshot.validationRules||[];
if(trigList.length){
  assert(rendered.includes(`反证已触发 ${trigList.length} 条`),"triggered rules must be escalated into the thesis strip");
  for(const a of trigList){
    assert(rendered.includes("反证触发 · "+a.ruleName),`triggered rule ${a.ruleId} missing from 本次重要观察`);
  }
}else{
  assert(rulesInData.length>0,"validation rules must exist even when nothing is triggered");
  assert(rendered.includes("反证未触发"),"untriggered state must be stated, not left blank");
}

/* Day 6 重构（方案A 版式）：六张变量卡、关键变化横条、反证 tg-row、健康盒、卡阵 sparkline。 */
const vcards=(rendered.match(/class="vcard"/g)||[]).length;
assert(vcards===6,`macro variable cards must render six (got ${vcards})`);
assert(/class="kc-strip"/.test(rendered),"key changes must render as the kc-strip");
assert(/class="var-grid"/.test(rendered),"variable card grid missing");
const tgRows=(rendered.match(/class="tg-row /g)||[]).length;
assert(context.RULES.length===0||tgRows===context.RULES.length,`trigger rows (${tgRows}) must match rules (${context.RULES.length})`);
assert(/class="health-box"/.test(rendered),"data health box missing");
assert(/class="hbar"/.test(rendered),"health bar missing");
{ // 卡阵指标缺失标「—」而不是 undefined/NaN 已由全局守卫兜底；这里验证值确实落进卡里
  const cardSection=rendered.slice(rendered.indexOf("var-grid"));
  assert(!/undefined|NaN/.test(cardSection.slice(0,cardSection.indexOf("</section"))),"variable cards leaked undefined/NaN");
}
// 新增模块：财政脉冲（MTS）与判断检验（verdict review）——有数据就必须渲染出来
const payloadAll=JSON.parse(snap[1]);
if(payloadAll.snapshot&&payloadAll.snapshot.fiscalPulse){
  assert(rendered.includes("财政收支脉冲"),"fiscal pulse data present but section missing");
  assert(/class="fp-bar/.test(rendered),"fiscal pulse bars missing");
}
if(payloadAll.snapshot&&payloadAll.snapshot.cbPolicy){
  assert(rendered.includes("全球央行政策边际"),"cb policy data present but section missing");
  assert(rendered.includes("不预测下一次")||rendered.includes("不做预测"),"cb policy must state that it does not forecast");
  assert((rendered.match(/class="cb-row /g)||[]).length>=3,"cb policy table must list the banks");
  // 只看当前快照：历史快照仍保留 sofr3m 字段（历史记录不改写），不能据此判定仍在跟踪
  assert(!((JSON.parse(snap[1]).snapshot.indicators)||[]).some((i)=>i.id==="sofr3m"),"3M SOFR must no longer be tracked in the current snapshot");
}
if(payloadAll.snapshot&&payloadAll.snapshot.stageViews){
  const sv=payloadAll.snapshot.stageViews;
  assert(rendered.includes("阶段研究观点"),"stage views data present but block missing");
  assert(rendered.includes("随数据每周更新"),"stage view must state its update cadence");
  if(sv.macro&&sv.macro.status==="skipped") assert(rendered.includes("本期不更新"),"skipped stage view must say so explicitly");
  if(sv.macro&&sv.macro.headline) assert(rendered.includes(sv.macro.headline.slice(0,18)),"macro stage headline must be rendered");
  if(sv.china&&sv.china.headline) assert(rendered.includes(sv.china.headline.slice(0,18)),"china stage headline must be rendered");
}
if(payloadAll.snapshot&&payloadAll.snapshot.chinaMacro&&(payloadAll.snapshot.chinaMacro.metrics||[]).length){
  assert(rendered.includes("中国宏观"),"china macro data present but view missing");
  const cnCards=(rendered.match(/class="cn-card"/g)||[]).length;
  assert(cnCards>=4,);
  assert(rendered.includes("以原始发布方为准"),"china view must disclose that Eastmoney is a relay source");
  // 未接入项必须显式披露（文案随接入进度变化，故只断言「未接入」与其具体项）
  assert(rendered.includes("未接入"),"not-yet-wired items must be disclosed, not silently omitted");
  assert(/未接入：.*LPR/.test(rendered),"LPR must be named among the not-yet-wired items");
}
if(payloadAll.snapshot&&payloadAll.snapshot.cipBasis){
  assert(rendered.includes("离岸美元基差"),"CIP basis data present but section missing");
  assert(/class="cip-big/.test(rendered),"CIP basis headline value missing");
  assert(rendered.includes("短端代理"),"CIP basis must disclose that it is a futures-based proxy");
  assert(!/seriesReliable":true/.test(rendered)||!rendered.includes("基差趋势"),"unreliable CIP series must not be presented as a trend");
}
if(payloadAll.verdictReview){
  assert(rendered.includes("判断检验"),"verdict review data present but section missing");
  assert(/class="vr-row"/.test(rendered),"verdict review table missing");
  assert(rendered.includes("中性不计分"),"verdict review must state that neutral calls are not scored");
}

const trendsInData=JSON.parse(snap[1]).trends;
if(trendsInData&&trendsInData.trends){
  const sparks=(rendered.match(/<svg class="chart"/g)||[]).length;
  assert(sparks>=2,`trends data present but only ${sparks} sparkline(s) rendered`);
}

/* Day 8：CPI 分项拆解 + FOMC 只跟踪未召开会议。 */
const bdRows=(rendered.match(/class="bd-row"/g)||[]).length;
if(bdRows>0){
  assert(bdRows===5,`CPI breakdown must render five rows (got ${bdRows})`);
  assert(rendered.includes("核心服务 ex 住房"),"residual supercore row missing from breakdown");
  assert(/class="bd-tag">残差</.test(rendered),"residual row must be tagged, never presented as an observation");
  assert(rendered.includes("权重口径"),"breakdown must state the weight vintage");
}
// 已闭幕会议不得再以「预测表」形式出现（用户要求只跟踪未来两次会议）
assert(!/会议已闭幕|决议前定价留档/.test(rendered),"concluded FOMC meetings must not render as pricing tables");
assert(rendered.includes("未来两次会议定价"),"monetary page must title the section as the next two meetings");
// 只按会议卡片计数判断（不要用日期字符串：复盘时间线里也会出现历史日期，会误伤）
const fedRows=(rendered.match(/class="fedrow"/g)||[]).length;
assert(fedRows>0&&fedRows<=2,`one or two upcoming FOMC meetings must render (got ${fedRows})`);
// 窗口未开的会议必须是 scheduled，且不得带概率（2026-10-28：Guard A 提前 return 时
// 远端会议被漏标，退化成 fresh，次日会被 1.5 天窗口判成 stale 假告警）
{
  const snapObj=JSON.parse(snap[1]).snapshot;
  const awaiting=(snapObj.fedMeetings||[]).filter((m)=>m.probabilityBasis==="awaiting_window");
  assert(awaiting.every((m)=>m.healthStatus==="scheduled"&&m.displayProbability==="—"),
    `meetings awaiting the pricing window must stay scheduled without a probability: ${awaiting.map((m)=>`${m.decisionDate}:${m.healthStatus}/${m.displayProbability}`).join(", ")}`);
}

/* Day 9：10Y 利率三分解（Fisher + 期限溢价层 + 三因子代理）。 */
const rrRows=(rendered.match(/class="rr-row"/g)||[]).length;
if(rrRows>0){
  assert(rrRows===3,`rate decomposition must render three rows (got ${rrRows})`);
  assert(rendered.includes("恒等校验"),"decomposition must show the identity check, not hide it");
  assert(/class="rr-attrib"/.test(rendered),"attribution panel missing");
  assert(rendered.includes("名义期限溢价"),"term-premium layer missing");
  assert(rendered.includes("Kim-Wright"),"term premium must name its model (ACM xls is not parseable in Node)");
  assert(rendered.includes("模型分解，不是恒等式"),"term premium layer must be labelled as a model decomposition");
  const rrd=JSON.parse(snap[1]).snapshot.realRateDecomp;
  assert(rrd&&rrd.rows.length===3,"snapshot.realRateDecomp must be generated by the daily pipeline");
  assert(Math.abs(rrd.identityGapBp)<=5,`identity gap ${rrd.identityGapBp}bp outside tolerance`);
  assert(rrd.proxies.length===5,"three-factor proxies must all be listed (missing ones stay null)");
}

/* ===== 守卫 A：数据源全可得（用户要求「所有数据都要能取到」） =====
   永久 manual / failed 的指标一旦恢复出现，说明有人把不可得的源又接回来了；
   这类僵尸指标挂着旧值参与分析，比缺数据更危险。 */
{
  const snapObj = JSON.parse(snap[1]).snapshot;
  const metrics = (snapObj.macroPulse || []).flatMap((g) => (g.metrics || []).map((m) => ({ group: g.id, ...m })));
  const badAttempt = metrics.filter((m) => m.lastAttemptStatus === 'failed' || m.lastAttemptStatus === 'manual_verification_required');
  assert(!badAttempt.length, `unavailable metrics must be retired, not left as manual/failed: ${badAttempt.map((m) => m.id).join(', ')}`);
  // 「本期不可比（not_comparable）」是上游从未发布基期月造成的结构性缺口
  // （2026-11-15：BLS 2025-10 CPI 未发布，FRED 该月为 "."），与「源不可得」不是一回事，
  // 不该被 retired 掉。放行的前提是**必须点名缺哪个月**，否则仍视为无依据的免死金牌。
  const bareNotComparable = metrics.filter((m) => m.lastAttemptStatus === 'not_comparable' && !m.basisGap?.missingMonth);
  assert(!bareNotComparable.length, `not_comparable metrics must name the missing base month: ${bareNotComparable.map((m) => m.id).join(', ')}`);
  const noPeriod = metrics.filter((m) => !m.period && !m.dataDate);
  assert(!noPeriod.length, `metrics without observation period: ${noPeriod.map((m) => m.id).join(', ')}`);
  const missingInd = (snapObj.indicators || []).filter((i) => i.status === 'missing' || i.status === 'failed');
  assert(!missingInd.length, `indicators still missing/failed: ${missingInd.map((i) => i.id).join(', ')}`);
}

/* ===== 守卫 B：分析文案必须跟随数据（用户要求「不要数据更新了、分析还是旧话」） =====
   每个变量页的「数据分析」区块必须引用具体日期。
   若某页的分析通篇没有任何数据日期，说明它讲的是结构性套话而不是当期读数。 */
{
  const views = ['growth', 'inflation', 'monetary', 'fiscal', 'liquidity', 'dollar'];
  const stale = [];
  for (const vid of views) {
    const start = rendered.indexOf(`id="view-${vid}"`);
    if (start < 0) continue;
    const seg = rendered.slice(start, start + 30000);
    const daAt = seg.indexOf('class="da"');
    if (daAt < 0) { stale.push(vid + '(无分析区块)'); continue; }
    const daBlock = seg.slice(daAt, daAt + 6000);
    if (!/\d{4}-\d{2}(-\d{2})?/.test(daBlock)) stale.push(vid + '(无数据日期)');
  }
  assert(!stale.length, `analysis text is out of sync with data (no date cited): ${stale.join(', ')}`);
}

const latest = JSON.parse(readFileSync(path.join(pagesDir, "data", "latest.json"), "utf8"));
assert(manifest.latestDate === (observationDates(latest).at(-1) ?? null), "manifest.latestDate does not match data/latest.json");
const hist = readdirSync(path.join(pagesDir, "data", "history"))
  .filter((f) => f.endsWith(".json") && f !== "index.json")
  .sort();
assert(
  JSON.stringify(manifest.historyDates) === JSON.stringify(hist.map((f) => f.replace(/\.json$/, ""))),
  "history files out of sync with manifest",
);
for (const date of manifest.historyDates) {
  assert(existsSync(path.join(pagesDir, "reports", `${date}.md`)), `missing report for ${date}`);
}

/* ---------- pages plumbing + emitted deploy guard ---------- */
for (const f of [".nojekyll", "404.html", "robots.txt", "favicon.svg", "og.png"]) {
  assert(existsSync(path.join(pagesDir, f)), `missing ${f}`);
}
const siteCheck = path.join(pagesDir, ".github", "workflows", "site-check.yml");
assert(existsSync(siteCheck), "deploy-repo site-check.yml not emitted");
const yml = readFileSync(siteCheck, "utf8");
assert(yml.includes("name: site-check") && yml.includes("Verify published site"), "site-check.yml looks wrong");
const deployYml = path.join(pagesDir, ".github", "workflows", "deploy.yml");
assert(existsSync(deployYml), "deploy-repo deploy.yml not emitted");
const deployYmlText = readFileSync(deployYml, "utf8");
assert(/deploy:\s*\n\s*needs:\s*build/.test(deployYmlText), "deploy.yml lost its needs:build gate");

console.log(`[ci-check-pages] OK · data ${manifest.latestDate} · ui=${manifest.ui} · history ${hist.length} 份`);

