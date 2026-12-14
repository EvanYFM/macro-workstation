// 全球主要央行政策：只记录「最近一次决议结果」，不做预测。
//
// 数据分两层：
//   1) 人工核验层（config/cb-decisions.json）：决议日、结果、票型、官方理由。文本类信息没有免费接口，
//      由人按声明录入；这是唯一可信来源，管线只做合并与校验，绝不自己编。
//   2) 自动利率层（FRED）：Fed DFEDTARU 与 ECB ECBDFR 为日频；BoJ/BoC 只有月频且滞后约 1 个月；
//      RBNZ 无可用序列。自动层只用于「利率连续性校验」，不覆盖人工层的决议文本。
//
// 交叉校验规则：人工录入的 rateUpper 与自动利率最新值相差 > 25bp 时标 needsReview——
// 说明决议已过期（例如又开了一次会）或录入有误，必须人工确认后再信任。
//
// **周期错配不算过期（2026-11-15 新增）**：月频序列（BoJ / BoC via FRED）最新观察期早于
// 人工决议日时，两者的差只是「FRED 还没进入决议后的月份」，不是漏记新会议。实测 2026-11-15：
// 人工 2.50%（BoC 10-28 加息）vs FRED 2026-09 月均 2.238%，26bp 全来自周期错配。
// 这类情形记 periodMismatch:true、照常保留 gapBp 供审计，但不标 needsReview。
// 另：BoC 已改走官方 Valet 日频（V39079），从源头消除该错配；FRED 月频降为回退。

const BANKS = [
  { code: "Fed", name: "美联储", series: "DFEDTARU", basis: "目标区间上限", cadence: "daily" },
  { code: "ECB", name: "欧央行", series: "ECBDFR", basis: "存款便利利率", cadence: "daily" },
  { code: "BoJ", name: "日本银行", series: "IRSTCI01JPM156N", basis: "政策利率", cadence: "monthly" },
  { code: "BoC", name: "加拿大央行", series: "IRSTCI01CAM156N", basis: "政策利率", cadence: "monthly", official: "Bank of Canada Valet V39079（日频）" },
  { code: "RBNZ", name: "新西兰联储", series: null, basis: "官方现金利率", cadence: null },
];

export const CB_BANKS = BANKS;

/**
 * 从 FRED 结果里取各家最新值（缺失返回 null）。
 * 支持两种输入：Map<seriesId, {value, date}>（管线里的 fredResults）或 {seriesId: [{value,date}]}。
 */
export function pickFredRates(fredRows) {
  const out = {};
  for (const b of BANKS) {
    if (!b.series) { out[b.code] = null; continue; }
    const raw = fredRows instanceof Map ? fredRows.get(b.series) : fredRows?.[b.series];
    const item = Array.isArray(raw) ? raw.at(-1) : raw;
    out[b.code] = item && Number.isFinite(Number(item.value))
      ? { value: Number(item.value), date: String(item.date ?? ""), cadence: b.cadence, series: b.series }
      : null;
  }
  return out;
}

/**
 * mergeCbPolicy({ decisions, fredRates, officialRates, now })
 * decisions: config/cb-decisions.json 的 decisions 数组
 * officialRates: 官方日频源（目前只有 BoC 的 Valet），优先于 fredRates；形状 { CODE: {value,date,provider,source} }
 * 返回 { updatedAt, banks: [...], summary }
 */
export function mergeCbPolicy({ decisions = [], fredRates = {}, officialRates = {}, now = Date.now() } = {}) {
  const byCode = {};
  for (const d of decisions) {
    if (!d?.code) continue;
    const prev = byCode[d.code];
    if (!prev || String(d.date) > String(prev.date)) byCode[d.code] = d;
  }

  const banks = BANKS.map((b) => {
    const manual = byCode[b.code] || null;
    // 官方日频优先；`fredRate` 字段名保持不变（页面与周报都读它），另给 rateProvider 标源。
    const fred = officialRates[b.code] || fredRates[b.code] || null;
    const gapBp = manual && Number.isFinite(Number(manual.rateUpper)) && fred
      ? Math.round((Number(manual.rateUpper) - fred.value) * 100)
      : null;
    // 月频序列的观察期可能早于人工决议日：此时差值反映的是周期错配，不是「决议过期」。
    const periodMismatch = !!(manual && fred && String(fred.date ?? "").slice(0, 7) < String(manual.date ?? "").slice(0, 7));
    // 2026-12-14 审计 MW-007：原为 `> 25`，把「标准 25bp 变动」正好漏在边界外——
    // 12-09 Fed 上调 25bp（人工表仍 4.00，官方 4.25）、BoC 亦然，两条 gap 都是 -25 却判 ok。
    // 25bp 是最常见的步长，必须进复核；真正可忽略的是 ±24bp 以内的四舍五入残差。
    const needsReview = gapBp != null && Math.abs(gapBp) >= 25 && !periodMismatch;
    const decisionAgeDays = manual ? Math.round((now - Date.parse(String(manual.date) + "T00:00:00Z")) / 86_400_000) : null;
    return {
      code: b.code,
      name: b.name,
      basis: b.basis,
      lastDecision: manual
        ? {
            date: manual.date,
            decision: manual.decision,
            rate: manual.rate,
            vote: manual.vote || "—",
            reason: manual.reason || "",
            source: manual.source || "央行声明",
            ageDays: decisionAgeDays,
          }
        : null,
      fredRate: fred,
      rateProvider: fred?.provider || (fred ? "FRED" : null),
      gapBp,
      periodMismatch,
      needsReview,
      status: !manual ? "missing" : needsReview ? "review" : fred ? "ok" : "manual_only",
    };
  });

  const withDecision = banks.filter((x) => x.lastDecision).length;
  const tightening = banks.filter((x) => x.lastDecision && /加息/.test(x.lastDecision.decision)).length;
  const easing = banks.filter((x) => x.lastDecision && /降息/.test(x.lastDecision.decision)).length;
  const holding = banks.filter((x) => x.lastDecision && /维持/.test(x.lastDecision.decision)).length;

  return {
    updatedAt: new Date(now).toISOString(),
    source: "人工核验（决议文本）+ 官方日频 / FRED（利率交叉校验）",
    banks,
    summary: {
      total: banks.length,
      withDecision,
      tightening,
      easing,
      holding,
      needsReview: banks.filter((x) => x.needsReview).length,
    },
  };
}

/** 一句话概括边际变化方向（不做预测，只描述最近一次结果） */
export function cbTiltLabel(summary) {
  if (!summary || !summary.withDecision) return "尚无决议记录";
  const { tightening, easing, holding, withDecision } = summary;
  if (tightening && !easing) return `偏紧：${tightening}/${withDecision} 家最近一次为加息`;
  if (easing && !tightening) return `偏松：${easing}/${withDecision} 家最近一次为降息`;
  if (tightening && easing) return `分化：${tightening} 家加息、${easing} 家降息、${holding} 家维持`;
  return `暂停：${holding}/${withDecision} 家最近一次为维持`;
}
