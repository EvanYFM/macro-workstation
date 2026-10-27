/**
 * Verified event calendar (C7).
 *
 * The overview page needs a "next event" that is anchored to official release
 * schedules. The previous snapshot shipped a single hand-typed FOMC row from
 * mid-September: it described a meeting that had already concluded and pointed
 * at no BLS/BEA release at all, so the panel read "当前日历需补充" for most of
 * the month while the real question — when does the next data drop — stayed
 * unanswered.
 *
 * Ground rules (same as the rest of the pipeline):
 *   - only dates a publisher has put on a schedule (FOMC) count as `official`;
 *   - monthly release dates are *projected* from the publisher's standing
 *     cadence and are labelled `projected`; they expire a few days after the
 *     expected date so a missed publication cannot masquerade as a live event;
 *   - consensus/actual stay null until a same-basis source is wired — an empty
 *     slot is honest, a guessed number is not.
 *
 * Sources:
 *   - FOMC:     federalreserve.gov/monetarypolicy/fomccalendars.htm (2026)
 *   - BLS:      bls.gov/schedule — CPI (mid-month, 08:30 ET), Employment
 *               Situation (first Friday, 08:30 ET)
 *   - BEA:      bea.gov/news/schedule — Personal Income and Outlays (PCE)
 *   - Treasury: treasury.gov — quarterly refunding / TBAC
 */

export const EVENT_PATTERNS = {
  cpi: {
    name: "美国 CPI（BLS）",
    rule: "月度，约次月中旬 08:30 ET 发布",
    source: "https://www.bls.gov/schedule/",
  },
  employment: {
    name: "美国非农就业（BLS）",
    rule: "月度，首周五 08:30 ET 发布",
    source: "https://www.bls.gov/schedule/",
  },
  pce: {
    name: "美国 PCE 物价指数（BEA）",
    rule: "月度，月末或次月初发布",
    source: "https://www.bea.gov/news/schedule",
  },
};

/**
 * FRED 发布日历（转发 BLS/BEA 官方日程）。BLS 站点对脚本直连返回 403（bot 拦截），
 * FRED 的 /fred/release/dates 提供同一口径的官方发布日期，是唯一可编程的官方来源。
 * release_id：10=CPI，50=Employment Situation（非农），54=Personal Income & Outlays（PCE）。
 */
export const FRED_RELEASES = [
  { releaseId: 10, kind: "cpi", name: "美国 CPI（BLS）", source: "https://www.bls.gov/schedule/news_release/cpi.htm" },
  { releaseId: 50, kind: "employment", name: "美国非农就业（BLS）", source: "https://www.bls.gov/schedule/news_release/ces.htm" },
  { releaseId: 54, kind: "pce", name: "美国 PCE 物价指数（BEA）", source: "https://www.bea.gov/news/schedule" },
];

/** 抓取某个 release 的未来发布日（ISO 升序，最多 limit 条）。失败返回空数组，由估算兜底。 */
export async function fetchReleaseDates(fetchText, releaseId, key, { now = Date.now(), limit = 4 } = {}) {
  const today = new Date(now).toISOString().slice(0, 10);
  const url = `https://api.stlouisfed.org/fred/release/dates?release_id=${releaseId}&api_key=${encodeURIComponent(key)}&file_type=json&include_release_dates_with_no_data=true&limit=30&sort_order=desc`;
  const payload = JSON.parse(await fetchText(url));
  const dates = (payload?.release_dates ?? [])
    .map((row) => String(row.date ?? ""))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= today)
    .sort();
  return dates.slice(0, limit);
}

/** 汇总三个 release 的官方日程；任一项失败时该项为空数组（不伪造日期）。 */
export async function fetchOfficialReleases(fetchText, key, opts = {}) {
  const out = {};
  await Promise.all(FRED_RELEASES.map(async (r) => {
    try {
      out[r.kind] = await fetchReleaseDates(fetchText, r.releaseId, key, opts);
    } catch (error) {
      console.warn(`FRED release ${r.releaseId} (${r.kind}) unavailable: ${error.message}`);
      out[r.kind] = [];
    }
  }));
  return out;
}

const DAY_MS = 86_400_000;

const isoDay = (d) => d.toISOString().slice(0, 10);
const atUTC = (isoDate) => new Date(isoDate + "T12:00:00Z");

function nthWeekday(year, monthIndex, weekday, n) {
  const first = new Date(Date.UTC(year, monthIndex, 1, 12));
  const shift = (weekday - first.getUTCDay() + 7) % 7;
  return new Date(first.getTime() + (shift + (n - 1) * 7) * DAY_MS);
}

/** Monday–Friday cursor; ±1 business day across a weekend. */
function stepBusiness(day, delta) {
  const d = new Date(day.getTime());
  for (let moved = 0; moved < Math.abs(delta); d.setUTCDate(d.getUTCDate() + Math.sign(delta))) {
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) moved += 1;
  }
  return d;
}

/**
 * Projected candidate release dates (ISO) for one series inside one month.
 * The projection is a range, not a claim of a specific date: every candidate
 * is emitted so the earliest still-future one wins when the list is sorted.
 */
export function projectMonthly(kind, year, monthIndex) {
  const out = [];
  if (kind === "employment") {
    out.push(isoDay(nthWeekday(year, monthIndex, 5, 1)));
  } else if (kind === "cpi") {
    // Mid-month releases cluster on the 13th–15th; only business days are eligible.
    for (const dayNum of [13, 14, 15]) {
      const d = new Date(Date.UTC(year, monthIndex, dayNum, 12));
      if (d.getUTCMonth() === monthIndex && d.getUTCDay() !== 0 && d.getUTCDay() !== 6) out.push(isoDay(d));
    }
    if (!out.length) out.push(isoDay(stepBusiness(new Date(Date.UTC(year, monthIndex, 13, 12)), 1)));
  } else if (kind === "pce") {
    // BEA publishes at the end of the prior month or in the first days of the
    // next one. Offer the edges of both months so the earliest future candidate wins.
    const firstOfNext = new Date(Date.UTC(year, monthIndex + 1, 1, 12));
    const lastOfThis = new Date(firstOfNext.getTime() - DAY_MS);
    out.push(isoDay(lastOfThis));
    // First three business days of the next month.
    for (let day = stepBusiness(firstOfNext, 1), n = 0; n < 3; n++, day = stepBusiness(day, 1)) {
      out.push(isoDay(day));
    }
  }
  return [...new Set(out)];
}

/** True when a projected row is too old to still be expected. */
function expired(time, nowMs) {
  return Date.parse(time) + 3 * DAY_MS < nowMs;
}

/**
 * Build the snapshot.events list from verified schedules + live FOMC rows.
 * Idempotent: same inputs produce the same list, ordered by time.
 */
export function buildEvents({ snapshot, asOf, now = Date.now(), officialReleases = null } = {}) {
  const nowMs = Number(new Date(now));
  // `asOf` is a "+08:00" local stamp; slice(0,10) is the Beijing calendar
  // day, which is the day the release schedule is read against.
  const nowDay = String(asOf ?? new Date(nowMs).toISOString()).slice(0, 10);
  const out = [];
  const seen = new Set();
  const push = (event) => {
    if (!event || !event.time) return;
    const day = event.time.slice(0, 10);
    if (day < nowDay) return; // concluded events are not "next"
    if (seen.has(event.name + "|" + day)) return;
    seen.add(event.name + "|" + day);
    out.push(event);
  };

  // 1. FOMC — authoritative dates from live fedMeetings rows (the only FOMC
  //    dates the pipeline may trust). A meeting earlier than today is
  //    concluded and therefore excluded.
  for (const meeting of snapshot?.fedMeetings ?? []) {
    if (!meeting?.decisionDate || meeting.decisionDate < nowDay) continue;
    push({
      name: `FOMC 利率决议（${meeting.decisionDate}）`,
      time: `${meeting.decisionDate}T18:00:00Z`,
      basis: "official",
      rule: "联邦公开市场委员会会议决议日",
      source: "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm",
      consensus: meeting.displayProbability ?? null,
      actual: null,
    });
  }

  // 2. Projected monthly releases. Keep the current and next month so an
  //    early-next-month release is not missed; drop any candidate already past.
  //    同序列同月的多个候选日（如 PCE 月末+次月初）合并为一条「预期窗口」事件，
  //    而不是摊成多条同名事件——日历是要读的，不是要把不确定性逐条陈列。
  const months = [];
  {
    const anchor = atUTC(String(asOf ?? nowDay).slice(0, 10));
    months.push([anchor.getUTCFullYear(), anchor.getUTCMonth()]);
    months.push([anchor.getUTCFullYear(), anchor.getUTCMonth() + 1]);
  }
  // 官方日程优先：有 FRED release 日期就直接用（cpi/employment 8:30 ET = 13:30 UTC，pce 8:30 ET = 12:30 UTC）
  const officialUsed = new Set();
  for (const kind of ["cpi", "employment", "pce"]) {
    const days = (officialReleases && officialReleases[kind]) || [];
    for (const day of days) {
      const time = `${day}T${kind === "pce" ? "12" : "13"}:30:00Z`;
      if (expired(time, nowMs)) continue;
      const pattern = EVENT_PATTERNS[kind];
      push({
        name: pattern.name,
        time,
        basis: "official",
        rule: "官方发布日程（FRED release calendar）",
        source: pattern.source,
        windowEnd: null,
        consensus: null,
        actual: null,
      });
      officialUsed.add(kind + "|" + day.slice(0, 7));
    }
  }
  for (const [year, monthIndex] of months) {
    for (const kind of ["cpi", "employment", "pce"]) {
      const candidates = projectMonthly(kind, year, monthIndex)
        .map((day) => ({ day, time: `${day}T${kind === "pce" ? "12" : "13"}:30:00Z` }))
        .filter((c) => !expired(c.time, nowMs));
      if (!candidates.length) continue;
      const monthKey = kind + "|" + candidates[0].day.slice(0, 7);
      if (officialUsed.has(monthKey)) continue; // 官方日程已覆盖该月，不再叠加估算
      const pattern = EVENT_PATTERNS[kind];
      push({
        name: pattern.name,
        time: candidates[0].time,
        basis: "projected",
        rule: pattern.rule + "（按发布节奏推算，官方日程未取得）",
        source: pattern.source,
        // 窗口只跨多个候选日才标注；单日（非农）不给 windowEnd，避免误导。
        windowEnd: candidates.length > 1 ? candidates[candidates.length - 1].day : null,
        consensus: null,
        actual: null,
      });
    }
  }

  return out.sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
}
