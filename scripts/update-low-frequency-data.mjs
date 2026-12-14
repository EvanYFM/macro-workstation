import { updateIsm } from "./ism-pmi.mjs";
import { updateMacroSeries } from "./macro-series.mjs";
import { assessSnapshot, evaluateRules } from "./snapshot-health.mjs";
import { FED_SOURCE, parseInvestingFed, applyInvestingFed } from "./investing-fed.mjs";
import { parseGdpNow } from "./data-integrity.mjs";
import { buildEvents, fetchOfficialReleases } from "./event-calendar.mjs";
import { buildScorecard, extractMetricInputs, twoStageRegime } from "./scorecard.mjs";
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
  await mergeKnownMeetings();
}

/**
 * 补齐 Fed 官网已公布、但尚未进入定价窗口的会议。
 *
 * 2026-12-11：12-09 会议闭幕后 fedMeetings 只剩 3 条历史记录，页面 upcoming 为 0，
 * ci-check-pages 的「必须渲染 1-2 个即将召开会议」直接失败——不是断言太严，
 * 是数据层缺了 2027 年日程；config/fed-meetings.json 已由 Fed 官方日历补齐。
 *
 * 只补「今天及以后」且尚不存在的日期；标 scheduled + awaiting_window 且不带概率，
 * 与既有「窗口未开」语义一致（Guard A 要求此类记录不得出现概率）。
 */
async function mergeKnownMeetings() {
  try {
    const cfg = JSON.parse(await readFile(new URL("../config/fed-meetings.json", import.meta.url), "utf8"));
    const today = new Date().toISOString().slice(0, 10);
    const have = new Set((snapshot.fedMeetings ?? []).map((m) => m.decisionDate));
    let added = 0;
    for (const c of cfg) {
      if (!c?.decisionDate || have.has(c.decisionDate)) continue;
      if (c.decisionDate < today) continue;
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
      added += 1;
    }
    snapshot.fedMeetings.sort((a, b) => String(a.decisionDate).localeCompare(String(b.decisionDate)));
    if (added) console.log(`FOMC: merged ${added} scheduled meetings from official calendar`);
  } catch (error) {
    console.warn(`FOMC calendar merge skipped: ${error.message}`);
  }
}

const checks = [];
const auditResults={};

/* FOMC pricing from CME 30-Day Federal Funds futures (ZQ), FedWatch-style
   self-calculation. CME's own pages block scripted clients outright, and
   Yahoo only carries the continuous front contract (ZQ=F) — per-month
   contracts (ZQV26.CME / ZQZ6.CME / ZQV6.CME …) all return 404
   (tested 2026-09-28) — so the contract's anchor month cannot be read
   directly and must be time-gated:
   • within ~2 weeks of a decision, liquidity concentrates on the meeting
     month and the front contract IS that month → decision-day split applies;
   • earlier, the roll is unpredictable — the 2026-09-21 bug was exactly
     this: the front contract had rolled to DEC while the near meeting was
     OCT, and the naive split printed +25bp @100% vs the official 53.1%.
   Outside the window, and whenever the result contradicts a verified
   official FedWatch value, we refuse to write and keep the manual value.

   2026-10-19 update — the window alone is NOT sufficient. Nine days before
   the 10-28 decision the window was open yet the front contract was already
   November (implied 3.915% vs spot 3.88%), so the October split produced a
   bogus 4.25–4.50 @ 60%. Guard C rejected it, but whether a bad number ships
   must not hinge on a hand-typed value being present. Guard D now checks the
   implied post-decision path against the current band top on every run. */
const CME_FED_SOURCE = { label: "CME 30-Day Fed Funds Futures（FedWatch 算法自算）", url: "https://www.cmegroup.com/markets/interest-rates/cme-fedwatch-tool.html" };
const FOMC_SELF_CALC_WINDOW_DAYS = 14;
const FOMC_VERIFIED_FRESH_DAYS = 7;
const FOMC_SANITY_PROB_GAP_PP = 25;

// NY Fed official effective rate. Yahoo only exposes the continuous front
// contract, so the anchor month has to be *inferred*: the implied month-average
// EFFR is ~1 day of accrual, hence a near-month contract reads close to spot
// (~+0.04) while a contract already pricing a hike reads far from it (~+0.27).
// Unlike FRED, this endpoint needs no API key, so the plausibility check never
// silently degrades when the key file is absent.
async function fetchNyFedEffr() {
  const url = "https://markets.newyorkfed.org/api/rates/unsecured/effr/last/3.json";
  const res = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36", accept: "application/json" }, signal: AbortSignal.timeout(25_000) });
  if (!res.ok) throw new Error(`NY Fed EFFR ${res.status}`);
  const row = (await res.json())?.refRates?.[0];
  if (!row || !Number.isFinite(row.percentRate)) throw new Error("NY Fed EFFR payload missing percentRate");
  return { rate: row.percentRate, targetFrom: row.targetRateFrom, targetTo: row.targetRateTo, effectiveDate: row.effectiveDate };
}
async function updateCmeFedPricing() {
  const meetings = (snapshot.fedMeetings ?? []).filter((m) => m.decisionDate >= new Date().toISOString().slice(0, 10)).sort((a, b) => a.decisionDate.localeCompare(b.decisionDate));
  const next = meetings[0];
  if (!next) throw new Error("No upcoming FOMC meeting in snapshot");

  const d = new Date(next.decisionDate + "T12:00:00Z");
  const daysToMeeting = Math.round((d - new Date()) / 86_400_000);

  // 其余未来会议：不在 14 天自算窗口内，不给概率（ZQ 主连尚未锚定该会议月）。
  // 标 scheduled 而不是 stale/manual：既不是「数据过期」，也不是「需要人工核验」，
  // 而是「定价窗口未开」——决议前 14 天会自动接管，不需要人介入。
  // 必须在 Guard A/B 之前执行：两处都可能在近端会议被拦下时提前 return，
  // 若标记放在函数尾部，近端被拦当天远端会议就会丢失 scheduled 状态
  // （2026-10-28 事故：12-09 退化为 fresh，明天会被 1.5 天窗口判成 stale）。
  for (const later of meetings.slice(1)) {
    const laterDays = Math.round((new Date(later.decisionDate + 'T12:00:00Z') - new Date()) / 86_400_000);
    const windowStart = new Date(Date.parse(later.decisionDate + 'T12:00:00Z') - FOMC_SELF_CALC_WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10);
    later.status = 'scheduled';
    later.healthStatus = 'scheduled';
    later.probabilityBasis = 'awaiting_window';
    later.displayProbability = '—';
    later.dataDate = new Date().toISOString().slice(0, 10);
    later.interpretation = laterDays > 0
      ? `决议尚有 ${laterDays} 天：${windowStart} 起进入自算窗口（决议前 ${FOMC_SELF_CALC_WINDOW_DAYS} 天，ZQ 主连届时锚定 ${later.decisionDate.slice(0, 7)} 月）；现在不给概率，避免用未锚定的主连推算。`
      : '该会议已过定价窗口，等待核验。';
    later.source = { label: 'CME FedWatch（待窗口内自算）', url: 'https://www.cmegroup.com/markets/interest-rates/cme-fedwatch-tool.html' };
  }

  // Guard A — a freshly verified official FedWatch value always wins, so the
  // verified line is not churned by futures noise the same week it was checked.
  // 「自算」标签不算核验值：它自身就是期货推导的近似，若被当成官方核验会冻结重算
  // （2026-10-28 事故：10-26 自算 77.5% 因标签含 FedWatch 被锁在决议日不再更新）。
  const isVerified = next.source?.label?.includes("核验") || (next.source?.label?.includes("FedWatch") && !next.source?.label?.includes("自算"));
  const verifiedAgeDays = next.checkedAt ? (Date.now() - new Date(next.checkedAt).getTime()) / 86_400_000 : Infinity;
  if (isVerified && verifiedAgeDays < FOMC_VERIFIED_FRESH_DAYS) {
    snapshot.fedPricingStatus = {
      provider: next.source?.label ?? CME_FED_SOURCE.label,
      status: "manual_verified",
      checkedAt: new Date().toISOString(),
      message: `近端会议为人工核验官方 FedWatch 值（${verifiedAgeDays.toFixed(1)} 天前核验，${FOMC_VERIFIED_FRESH_DAYS} 天新鲜窗口内）；自算不覆盖。`,
    };
    auditResults.fedMeetings = "manual";
    return;
  }

  // Guard B — outside the self-calc window the front contract's anchor month
  // is unpredictable (see header). Refuse to write instead of guessing wrong;
  // keep whatever verified value exists and re-stamp it manual.
  //
  // Deliberately evaluated BEFORE any ZQ/EFFR fetch: outside the window no
  // market data is needed, so a Yahoo/FRED outage must not flip the meeting
  // to `failed` and mask a perfectly good official value (2026-10-08).
  if (daysToMeeting > FOMC_SELF_CALC_WINDOW_DAYS) {
    next.healthStatus = "manual";
    next.interpretation = `决议尚有 ${daysToMeeting} 天，超出自算窗口（决议前 ${FOMC_SELF_CALC_WINDOW_DAYS} 天内 ZQ 主连才锚定会议月；Yahoo 无月合约，2026-09-28 实测 ZQV26.CME 等全部 404）。${isVerified ? "保留人工核验官方值，待窗口内自算或再次人工核验。" : "请人工核验 CME FedWatch。"}`;
    snapshot.fedPricingStatus = {
      provider: next.source?.label ?? CME_FED_SOURCE.label,
      status: "manual_verified",
      checkedAt: new Date().toISOString(),
      message: `决议前 ${daysToMeeting} 天超出 ${FOMC_SELF_CALC_WINDOW_DAYS} 天自算窗口（主连锚定月不可靠），保留现值。`,
    };
    auditResults.fedMeetings = "manual";
    return;
  }

  // Only the self-calc window actually needs market data — fetch from here on.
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
  let effr;
  let effrSource;
  try {
    const nyFed = await fetchNyFedEffr();
    effr = nyFed.rate;
    effrSource = `NY Fed ${nyFed.effectiveDate} 官方 EFFR ${effr.toFixed(2)}%（目标区间 ${nyFed.targetFrom}–${nyFed.targetTo}%）`;
  } catch (nyError) {
    const effrRows = await fetchFredRows(fetchText, "EFFR", { key: await loadFredKey() });
    effr = effrRows.at(-1).value;
    effrSource = `FRED EFFR ${effr.toFixed(2)}%（NY Fed 直连失败：${nyError.message}）`;
  }

  // Derive the *current* policy band, i.e. the range the decision moves away
  // from. Taking the modal range is wrong: the modal is the most likely
  // outcome, which for a hike meeting is already the post-decision range.
  // The current band is the lowest range still carrying real probability.
  const lo = next.targetRanges?.length
    ? next.targetRanges.reduce((a, b) => (a?.lower ?? Infinity) <= (b?.lower ?? Infinity) ? a : b).lower
    : Math.floor(effr / 0.25) * 0.25;
  const mid = lo + 0.125;

  // Self-calc window: the front contract anchors the meeting month. Implied
  // month-average EFFR = 100 - price; pre-decision days are approximated by
  // the current EFFR band midpoint (same assumption FedWatch makes), and the
  // +25bp probability is solved from E[post].
  //
  // Both sides must use the same calendar: `d` was built as
  // `<date>T12:00:00Z`, so read its day-of-month with getUTCDate() and count
  // the month's days with a UTC round-trip. Mixing a local-time
  // `new Date(y, m+1, 0)` with a UTC day-of-month silently shifts the split.
  const monthDays = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  const pre = d.getUTCDate() - 1;
  const post = monthDays - pre;
  const ePost = (implied * monthDays - mid * pre) / post;

  /* Anchor-month self-consistency gate (Guard D).

     The 14-day window assumes liquidity has concentrated on the meeting month
     by then, but that assumption fails in practice: on 2026-10-19 (9 days
     pre-decision) ZQ=F printed 96.085 ⇒ 3.915% month-average, and the naive
     October split (27 pre / 4 post) read +25bp @ 124%, clamping to a bogus
     "4.25–4.50 @ 60%". Guard C caught it, but only because a hand-typed
     official value happened to disagree — shipping a bad number must not
     depend on that.

     Yahoo ships no per-month contract and the continuous series (ZQ=F) never
     reveals its anchor month, so the contract month cannot be *read*; it can
     only be tested for consistency. The meeting-month reading is validated by
     solving the decision-day split: a contract that really is the meeting
     month must return a probability inside [0, 1]. A contract that has rolled
     past it divides by too few post-decision days and blows well past 1.
     No such test exists for the reverse direction, so the check is one-sided —
     it can veto a write, never bless one. Anchor uncertainty is the real
     constraint here: a hand-typed FedWatch value beats a fabricated one. */
  const pMeetingMonth = (implied - mid) / (0.25 * post / monthDays);
  if (pMeetingMonth > 1 || pMeetingMonth < 0) {
    next.healthStatus = "manual";
    next.interpretation = `决议尚有 ${daysToMeeting} 天，但 ZQ 主连（${price.toFixed(3)}，隐含月均 EFFR ${implied.toFixed(3)}%）按会议月切分解出概率 ${(pMeetingMonth * 100).toFixed(0)}%（越界 [0,100]），说明主连已滚过会议月、不再锚定 ${next.decisionDate.slice(0, 7)}。Yahoo 无月合约且连续合约不暴露锚定月，无法可靠归因，保留人工核验官方值。`;
    snapshot.fedPricingStatus = {
      provider: next.source?.label ?? CME_FED_SOURCE.label,
      status: "manual_verified",
      checkedAt: new Date().toISOString(),
      message: `自算结果不可信：按会议月切分解出概率 ${(pMeetingMonth * 100).toFixed(0)}%（应为 0–100%），主连未锚定会议月（${effrSource}）。拒写保留官方值，请人工核验 CME FedWatch。`,
    };
    auditResults.fedMeetings = "manual";
    return;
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

  // Guard C — cross-check against the same meeting's verified official value:
  // a different modal range, or the same range with a >25pp gap, is the
  // signature of another anchor mismatch → refuse the write, keep official.
  if (isVerified && Array.isArray(next.targetRanges) && next.targetRanges.length) {
    const officialModal = next.targetRanges.reduce((a, b) => (a?.probability ?? 0) >= (b?.probability ?? 0) ? a : b);
    const sameRange = officialModal.lower === modal.lower && officialModal.upper === modal.upper;
    const probGap = Math.abs((officialModal.probability ?? 0) - modal.probability);
    if (!sameRange || probGap > FOMC_SANITY_PROB_GAP_PP) {
      snapshot.fedPricingStatus = {
        provider: next.source?.label ?? CME_FED_SOURCE.label,
        status: "manual_verified",
        checkedAt: new Date().toISOString(),
        message: `自算与官方核验值冲突（官方 modal ${officialModal.lower}–${officialModal.upper} @ ${officialModal.probability}% vs 自算 ${modal.lower}–${modal.upper} @ ${modal.probability}%，${sameRange ? `概率差 ${probGap.toFixed(1)}pp` : "modal 区间错位"}）——疑似主连锚定错位，拒写保留官方值。`,
      };
      auditResults.fedMeetings = "manual";
      return;
    }
  }

  Object.assign(next, {
    meetingDate: next.decisionDate, decisionDate: next.decisionDate,
    probabilityBasis: "target_rate_distribution", targetRanges: ranges,
    displayProbability: modal.probability.toFixed(1) + "%",
    dataDate: new Date().toISOString(), sourceUpdatedAt: new Date().toISOString(),
    checkedAt: new Date().toISOString(), source: CME_FED_SOURCE, confidence: "中",
    interpretation: `基于 30 天联邦基金期货（ZQ 最新 ${price.toFixed(3)}，隐含月均 EFFR ${implied.toFixed(3)}%）按 FedWatch 算法自算（决议前 ${FOMC_SELF_CALC_WINDOW_DAYS} 天窗口内，主连锚定会议月）：最可能区间 ${modal.lower.toFixed(2)}–${modal.upper.toFixed(2)}%，概率 ${modal.probability.toFixed(1)}%。pre 决议日按当前区间中点 ${mid.toFixed(3)}% 近似，现货参考 ${effrSource}。`,
  });
  // Farther meetings are labelled `scheduled` at the top of this function —
  // before Guard A/B can return — so the label survives a refused near meeting.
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
      .then(async () => {
        // 两条路径（CME 自算 / Investing 回退）都要补齐官网日程，
        // 否则 CME 成功时 fedMeetings 只剩历史记录，页面 upcoming 归零。
        await mergeKnownMeetings();
        return auditResults.fedMeetings === "updated"
          ? "Fed pricing self-calculated from CME ZQ futures"
          : `Fed pricing self-calc refused (${snapshot.fedPricingStatus?.message ?? "unknown"}); official value kept`;
      })
      .catch((cmeError) =>
        updateInvestingMeetings()
          .then(() => {auditResults.fedMeetings="updated";return `CME ZQ failed (${cmeError.message}); Fed probabilities updated from Investing.com fallback`;})
          .catch((error) => {auditResults.fedMeetings="failed";snapshot.fedPricingStatus={provider:FED_SOURCE.label,status:"failed",checkedAt:new Date().toISOString(),message:`CME 自算失败（${cmeError.message}）且 Investing 回退失败（${error.message}）；保留原来源和时间，请人工核验 CME FedWatch。`};return `Fed probabilities retained: CME[${cmeError.message}] + Investing[${error.message}]`;}),
      ),
  );
}

if (frequencies.has("monthly")) {
  // ISM 与 S&P Global PMI 已确认不可得（ISM 收回版权致 FRED 400；mql5 页面解析失效）。
  // 直接移除，不留「永久 manual」的僵尸指标——挂着过期值参与分析比缺数据更危险。
  const RETIRED = new Set(['ismMfg', 'ismServices', 'usMfgPmi', 'usServicesPmi', 'globalMfgPmi']);
  for (const group of snapshot.macroPulse) {
    const before = group.metrics.length;
    group.metrics = group.metrics.filter((m) => !RETIRED.has(m.id));
    if (group.metrics.length !== before) console.warn(`[retired] removed ${before - group.metrics.length} unavailable PMI metric(s) from ${group.id}`);
  }
  auditResults.monthly = "partial";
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
    // `dataDate` here is the month the PMI describes (2026-09 for September),
    // not the day mql5 published it. Tag it as an observation period so the
    // health panel ages it from the period end + publication lag instead of
    // treating the whole month as lateness (same fix applied to ISM rows).
    dateBasis: "observation_period", frequencyKey: "monthly",
    signal: actual > 50 ? `${kind}扩张` : `${kind}收缩`,
    interpretation: `S&P Global（原Markit）美国${kind}PMI，50为扩张分界；与 ISM 是不同编制方与样本，作为该行业的独立交叉验证，月度发布且初值/终值可能修订。`,
    source: { label: `S&P Global US ${kind} PMI (mql5 经济日历)`, url },
    lastAttemptStatus: "updated", lastSuccessAt: new Date().toISOString(),
  });
  auditResults[id] = "updated";
}

// S&P Global PMI 抓取停用：mql5 页面结构变更后长期解析失败，数据停在 4 个月前。
// 与 ISM 一起退役，增长侧景气改用地区联储扩散指数（mfgSurvey，当月可得）。
auditResults.spPmi = "retired";
if (frequencies.has("quarterly")) {
  auditResults.quarterly="manual_verification_required";
}

const results = await Promise.all(checks);
Object.assign(auditResults, await updateMacroSeries(snapshot,frequencies,fetchText));
if(frequencies.has('monthly')) {
  // ISM 抓取已停用：来源不可得（FRED 400 / 版权收回）。保留注释以便日后有新源时恢复。
  auditResults.ism = 'retired';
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
// C7 event calendar: refresh from verified schedules every run so the
// overview "next event" can never go stale (the previous hand-typed FOMC
// row sat there for weeks after the meeting had concluded).
const { loadFredKey: loadFredKeyForCalendar } = await import("./fred-api.mjs");
const officialReleases = await fetchOfficialReleases(
  async (url) => await (await fetch(url, { headers: { "user-agent": "Mozilla/5.0" } })).text(), await loadFredKeyForCalendar(),
).catch((error) => { console.warn(`Official release calendar unavailable: ${error.message}`); return null; });
snapshot.events = buildEvents({ snapshot, asOf: snapshot.asOf, officialReleases });
snapshot.dataHealth=assessSnapshot(snapshot,registry);

// P1-6 + 反证上探：与 update-daily-data 同源逻辑（scorecard.mjs 纯函数），低频跑完宏观数字后
// 同样重算 scorecard 与 triggeredAlerts，保证两个生成器产物一致。inputs 缺失即 null，不虚构。
const indById = new Map([...(snapshot.indicators ?? []), ...(snapshot.marketGroups ?? []).flatMap((g) => g.instruments ?? [])].map((x) => [x.id, x]));
const num = (id, key = "value") => { const v = indById.get(id)?.[key]; return Number.isFinite(v) ? v : null; };
snapshot.scorecard = buildScorecard({
  indicators: {
    tips10: num("tips10"), breakeven10: num("breakeven10"),
    sofrIorb: Number.isFinite(num("sofrIorb")) ? num("sofrIorb") * 100 : null,
    proxy: Number.isFinite(num("proxy")) ? num("proxy") * 100 : null,
    move: num("move"), vix: num("vix"), ust10: num("ust10"), hy: num("hy"),
    cccBbb: num("cccBbbOas"), reserves: num("reserves"), reservesPrev: indById.get("reserves")?.previous ?? null,
  },
  metrics: extractMetricInputs(snapshot.macroPulse.flatMap((g) => g.metrics)),
});
const marketRegime = (() => {
  const r = String(snapshot.regime ?? "");
  // 已是两段式「合成 … · 市场结果」则剥掉合成前缀，避免重复堆叠。
  const m = r.match(/合成 [^·]+· (.+)$/);
  return m ? m[1] : r;
})();
// 架构决策（2026-10-27）：合成总分不再进入主论断。regime 只描述市场结果，
// 六维分项在总览以雷达呈现；composite 仅留作历史追踪字段。
snapshot.regime = marketRegime;
snapshot.triggeredAlerts = evaluateRules(snapshot)
  .filter((r) => r.triggered)
  .map((r) => ({
    ruleId: r.id, ruleName: r.name, indicatorId: r.indicatorId, currentValue: r.currentValue,
    threshold: `${r.operator === "gt" ? ">" : r.operator === "gte" ? "≥" : r.operator === "lt" ? "<" : "≤"}${r.threshold}${r.unit ?? ""}`,
    meaning: r.rationale ?? "", dataDate: r.dataDate, status: r.status, needsReview: !!r.needsReview,
  }));
// 2026-12-14 审计 MW-006：周报原先在高频段（update-daily-data）生成，而 GDPNow、
// 央行利率、FOMC 等在本段才刷新 → brief 里永远是上一轮的值（12-13 实测表格 3.1%、
// 字段真值 1.5%）。低频刷新完成后重建一次，让同一份快照内的字段与正文同源。
try {
  const { buildWeeklyBrief } = await import("./weekly-brief.mjs");
  const { readdir } = await import("node:fs/promises");
  const histDir = new URL("../public/data/history/", import.meta.url);
  const files = (await readdir(histDir)).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().reverse();
  const curDay = String(snapshot.asOf).slice(0, 10);
  const curMs = new Date(curDay + "T00:00:00Z").getTime();
  // 基线规则与 daily 保持一致：最近一个周日快照，找不到退「间隔 ≥6 天的最近一份」。
  let previous = null;
  for (const f of files) {
    const d = f.slice(0, 10);
    if (d >= curDay) continue;
    if (new Date(d + "T00:00:00Z").getUTCDay() === 0) {
      previous = JSON.parse(await readFile(new URL(f, histDir), "utf8"));
      break;
    }
  }
  if (!previous) {
    for (const f of files) {
      const d = f.slice(0, 10);
      if (d >= curDay) continue;
      if ((curMs - new Date(d + "T00:00:00Z").getTime()) / 86_400_000 >= 6) {
        previous = JSON.parse(await readFile(new URL(f, histDir), "utf8"));
        break;
      }
    }
  }
  let externalBrief = null;
  let verdictReview = null;
  try { externalBrief = JSON.parse(await readFile(new URL("../config/weekly-external.json", import.meta.url), "utf8")); } catch { externalBrief = null; }
  try { verdictReview = JSON.parse(await readFile(new URL("../public/data/verdict-review.json", import.meta.url), "utf8")); } catch { verdictReview = null; }
  snapshot.weeklyBrief = buildWeeklyBrief({ current: snapshot, previous, external: externalBrief, verdictReview });
  console.log(`[weekly-brief] rebuilt after low-frequency refresh (prev ${previous?.asOf?.slice(0, 10) ?? "—"})`);
} catch (error) {
  console.warn(`[weekly-brief] rebuild skipped: ${error.message}`);
}

snapshot.asOf = new Date().toLocaleString("sv-SE", { timeZone: "Asia/Shanghai" }).replace(" ", "T") + "+08:00";
await writeFile(snapshotUrl, JSON.stringify(snapshot, null, 2) + "\n", "utf8");
for (const result of results) console.log(result);
if(frequencies.has("event"))auditResults.event=Object.values(auditResults).includes("failed")?"failed":"updated";
console.log("UPDATE_RESULT="+JSON.stringify(auditResults));

