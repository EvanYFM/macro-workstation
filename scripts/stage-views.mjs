// 阶段研究观点（周度）：把当期读数压成「判断 / 证据 / 分歧 / 下一验证 / 失效条件」。
//
// 硬约束（对应审计与用户要求）：
//   1. 不手写叙事：所有句子从快照字段拼出，数值一律引用当期读数与观察期。
//   2. 关键数据未出就不硬写：核心项缺失/过期时，对应模块标 skipped 并写明缺什么，
//      其余模块照常更新——宁可少一节，不写看起来完整的空话。
//   3. 「已计价程度」无共识/定价数据，一律不写（不猜比例）。

const CORE_MACRO = [
  { id: "gdpnow", label: "GDPNow" },
  { id: "nfp", label: "非农" },
  { id: "cpi", label: "CPI" },
  { id: "pce", label: "PCE" },
];
const CORE_MARKET = [
  { id: "tips10", label: "10Y TIPS" },
  { id: "ust2", label: "2Y" },
];

function isoWeek(dateStr) {
  const d = new Date(dateStr + "T00:00:00Z");
  if (!Number.isFinite(d.getTime())) return null;
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = (target.getUTCDay() + 6) % 7;
  target.setUTCDate(target.getUTCDate() - dayNum + 3);
  const firstThursday = new Date(Date.UTC(target.getUTCFullYear(), 0, 4));
  const firstDayNum = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstDayNum + 3);
  const week = 1 + Math.round((target - firstThursday) / (7 * 86_400_000));
  return `${target.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

function daysSince(dateStr, now) {
  const t = Date.parse(String(dateStr) + "T00:00:00Z");
  return Number.isFinite(t) ? Math.round((now - t) / 86_400_000) : null;
}

/** 判断某项是否「已出且够新」：返回 {ok, reason} */
function freshness(item, now, maxDays) {
  if (!item) return { ok: false, reason: "未接入" };
  const hasValue = item.displayValue && item.displayValue !== "—";
  if (!hasValue) return { ok: false, reason: "无读数" };
  const stamp = item.dataDate || item.period || "";
  const age = daysSince(String(stamp).slice(0, 10), now);
  if (age == null) return { ok: true, reason: "" };
  if (age > maxDays) return { ok: false, reason: `观察期已 ${age} 天（>${maxDays}）` };
  return { ok: true, reason: "" };
}

function fmtWithPeriod(item) {
  if (!item) return "—";
  const p = item.period || item.dataDate || "";
  return `${item.displayValue}${p ? "（" + p + "）" : ""}`;
}

/** 中国侧判断：用 PMI / 工业 / 固投 / 社零 / CPI / DR007 组合出可检验的句子 */
function chinaHeadline(by) {
  const pmiItem = by.cnPmiMfg;
  const pmi = pmiItem ? Number(String(pmiItem.value)) : NaN;
  const industry = by.cnIndustry ? Number(String(by.cnIndustry.value)) : NaN;
  const fai = by.cnFai ? Number(String(by.cnFai.value)) : NaN;
  const retail = by.cnRetail ? Number(String(by.cnRetail.value)) : NaN;
  const cpi = by.cnCpi ? Number(String(by.cnCpi.value)) : NaN;
  const dr = by.cnDr007 ? Number(String(by.cnDr007.value)) : NaN;

  const parts = [];
  if (Number.isFinite(pmi)) parts.push(pmi >= 50 ? `PMI ${pmi.toFixed(1)} 仍在扩张区` : `PMI ${pmi.toFixed(1)} 已跌破荣枯线`);
  if (Number.isFinite(industry)) parts.push(industry > 0 ? `工业 ${industry.toFixed(1)}% 维持正增` : `工业 ${industry.toFixed(1)}% 转负`);
  if (Number.isFinite(fai)) parts.push(fai < 0 ? `固投 ${fai.toFixed(1)}% 继续收缩` : `固投 ${fai.toFixed(1)}% 转为扩张`);
  if (!parts.length) return null;

  const growthSide = Number.isFinite(pmi) && pmi >= 50 && Number.isFinite(industry) && industry > 0;
  const investSide = Number.isFinite(fai) && fai < 0;
  let verdict;
  if (growthSide && investSide) verdict = "生产端与景气尚可，但投资端仍在拖累，属于「增长有量、需求无质」的组合";
  else if (!growthSide && investSide) verdict = "景气与投资同时走弱，内需承压更明确";
  else if (growthSide && !investSide) verdict = "生产与投资同向改善，需看消费与价格能否接棒";
  else verdict = "指标之间方向不一致，暂不给单一结论";

  const extra = [];
  if (Number.isFinite(retail)) extra.push(`社零 ${retail.toFixed(1)}%`);
  if (Number.isFinite(cpi)) extra.push(`CPI ${cpi.toFixed(1)}%`);
  if (Number.isFinite(dr)) extra.push(`DR007 ${dr.toFixed(2)}%`);
  return parts.join("，") + "；" + verdict + (extra.length ? "（" + extra.join("、") + "）" : "") + "。";
}

/**
 * buildStageViews(snapshot, { now })
 * 返回 { week, asOf, macro, china }，每个模块含 status（active/partial/skipped）与 reasons。
 */
export function buildStageViews(snapshot, { now = Date.now() } = {}) {
  const asOf = String(snapshot?.asOf ?? "").slice(0, 10) || new Date(now).toISOString().slice(0, 10);
  const week = isoWeek(asOf);

  // ---------- 宏观（六变量） ----------
  const metrics = (snapshot?.macroPulse ?? []).flatMap((g) => g.metrics ?? []);
  const by = {};
  for (const m of metrics) by[m.id] = m;
  const market = [...(snapshot?.indicators ?? []), ...(snapshot?.marketGroups ?? []).flatMap((g) => g.instruments ?? [])];
  const byId = {};
  for (const i of market) byId[i.id] = i;

  const macroSkipped = [];
  // 月频指标用 75 天窗口：9 月数据在 11 月初仍是最新（10 月数据要到次月中旬才发布），
  // 用 45 天会把「下一个数据点还没到」误判成「数据没出」。
  for (const c of CORE_MACRO) {
    const f = freshness(by[c.id], now, 75);
    if (!f.ok) macroSkipped.push(`${c.label}：${f.reason}`);
  }
  for (const c of CORE_MARKET) {
    const f = freshness(byId[c.id], now, 10);
    if (!f.ok) macroSkipped.push(`${c.label}：${f.reason}`);
  }

  const dims = (snapshot?.scorecard?.dimensions ?? []).slice();
  let supports = dims.filter((d) => d.score >= 1).map((d) => `${d.name} ${d.score > 0 ? "+" : ""}${d.score}（${d.label}）`);
  if (!supports.length) {
    // 六个维度全在偏紧侧时，用「方向性市场变化」补位，而不是留一句空话
    supports = (snapshot?.keyChanges ?? [])
      .filter((k) => k.tone === "loose")
      .slice(0, 2)
      .map((k) => `${k.title}（市场侧，非宏观分项）`);
  }
  const counters = dims.filter((d) => d.score <= -1).map((d) => `${d.name} ${d.score}（${d.label}）`);
  const divergence = supports.length && counters.length
    ? [`分项方向相反：偏松侧 ${supports.length} 项（${supports.map((x) => x.split(" ")[0]).join("、")}），偏紧侧 ${counters.length} 项（${counters.map((x) => x.split(" ")[0]).join("、")}）；这正是不能合成单一总分的理由。`]
    : [];

  const events = (snapshot?.events ?? [])
    .filter((e) => Date.parse(e.time) > now)
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time))
    .slice(0, 2)
    .map((e) => `${e.name} · ${e.time.slice(0, 10)}（${e.basis === "official" ? "官方日程" : "按节奏推算"}）`);

  const invalidation = (snapshot?.validationRules ?? [])
    .map((r) => `${r.name}：${r.operator === "gt" ? ">" : r.operator === "gte" ? "≥" : r.operator === "lt" ? "<" : "≤"}${r.threshold}${r.unit || ""}`);

  const macroStatus = macroSkipped.length >= 3 ? "skipped" : macroSkipped.length ? "partial" : "active";
  const macro = {
    status: macroStatus,
    headline: macroStatus === "skipped" ? null : snapshot?.mainConflict || null,
    observation: `${new Date(now - 7 * 86_400_000).toISOString().slice(0, 10)} → ${asOf}（近 7 天）`,
    supports,
    counters,
    divergence,
    nextCheck: events,
    invalidation,
    skipped: macroSkipped,
    dataRefs: [
      ["GDPNow", by.gdpnow], ["非农", by.nfp], ["CPI", by.cpi], ["PCE", by.pce],
    ].filter(([, x]) => x).map(([label, x]) => `${label} ${fmtWithPeriod(x)}`),
  };

  // ---------- 中国 ----------
  const cn = snapshot?.chinaMacro?.metrics ?? [];
  const cnBy = {};
  for (const m of cn) cnBy[m.id] = m;

  const cnSkipped = [];
  for (const [id, label, maxDays] of [
    ["cnPmiMfg", "官方 PMI", 45],
    ["cnIndustry", "工业增加值", 75],
    ["cnFai", "固定资产投资", 75],
    ["cnRetail", "社零", 75],
    ["cnCpi", "CPI", 75],
    ["cnDr007", "DR007", 10],
  ]) {
    const f = freshness(cnBy[id], now, maxDays);
    if (!f.ok) cnSkipped.push(`${label}：${f.reason}`);
  }

  const cnSupports = [];
  const cnCounters = [];
  const pmiVal = cnBy.cnPmiMfg ? Number(String(cnBy.cnPmiMfg.value)) : NaN;
  const indVal = cnBy.cnIndustry ? Number(String(cnBy.cnIndustry.value)) : NaN;
  const faiVal = cnBy.cnFai ? Number(String(cnBy.cnFai.value)) : NaN;
  const retVal = cnBy.cnRetail ? Number(String(cnBy.cnRetail.value)) : NaN;
  if (Number.isFinite(indVal) && indVal > 0) cnSupports.push(`工业增加值 ${fmtWithPeriod(cnBy.cnIndustry)}`);
  if (Number.isFinite(pmiVal) && pmiVal >= 50) cnSupports.push(`PMI ${fmtWithPeriod(cnBy.cnPmiMfg)} 在荣枯线上`);
  if (Number.isFinite(pmiVal) && pmiVal < 50) cnCounters.push(`PMI ${fmtWithPeriod(cnBy.cnPmiMfg)} 跌破荣枯线`);
  if (Number.isFinite(faiVal) && faiVal < 0) cnCounters.push(`固定资产投资 ${fmtWithPeriod(cnBy.cnFai)} 仍在收缩`);
  if (Number.isFinite(retVal) && retVal < 2) cnCounters.push(`社零 ${fmtWithPeriod(cnBy.cnRetail)} 增速偏低`);

  const cnStatus = cnSkipped.length >= 3 ? "skipped" : cnSkipped.length ? "partial" : "active";
  const china = {
    status: cnStatus,
    headline: cnStatus === "skipped" ? null : chinaHeadline(cnBy),
    // 中国各项观察期差异大（季度 GDP / 月度 PMI / 日频 DR007），字符串排序会把「第1-3季度」排到最前，
    // 所以不加总一个「最新观察期」，直接用快照日并提示逐项标注。
    observation: cn.length ? `数据截至 ${asOf}（各项观察期不同，卡片内单独标注）` : "—",
    supports: cnSupports,
    counters: cnCounters,
    divergence: Number.isFinite(indVal) && Number.isFinite(faiVal) && indVal > 0 && faiVal < 0
      ? [`工业 ${indVal.toFixed(1)}% 与固投 ${faiVal.toFixed(1)}% 背离：生产端与投资端不同步，不能用一个「复苏」概括。`]
      : [],
    nextCheck: [],
    invalidation: [],
    skipped: cnSkipped,
    external: [cnBy.eiaCrude, cnBy.scfis].filter(Boolean).map((m) => `${m.name} ${fmtWithPeriod(m)}`),
  };

  return { week, asOf, generatedAt: new Date(now).toISOString(), macro, china };
}
