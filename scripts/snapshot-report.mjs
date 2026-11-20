/**
 * Report body builder for the archived snapshot (C4).
 *
 * Extracted so tests can assert the report's shape without writing files and
 * so archive-snapshot.mjs stays a thin fs wrapper. Rules:
 *   - every number is quoted from the snapshot; nothing is synthesised;
 *   - a missing field prints as "—" instead of a guess;
 *   - when the snapshot carries no keyChanges the report says so explicitly
 *     and points at the previous report rather than padding.
 */

const ASSET_LABELS = { gold: "黄金", silver: "白银", oil: "原油", stocks: "股票", bonds: "债券", usd: "美元" };
const RATE_IDS = ["ust2", "ust10", "tips10", "sofrIorb", "hy", "cccOas"];

const fmt = (v) => (v == null ? "—" : String(v));

export function buildSnapshotReport(snapshot, { date, priorDate } = {}) {
  const L = [];
  const indOf = (id) => (snapshot.indicators ?? []).find((x) => x.id === id);

  L.push(`# 宏观快照 ${date}`);
  L.push("");
  L.push(`> 记录检查时间：${fmt(snapshot.asOf)}。各字段以原始数据日期为准，缺失项标「—」，不补造期间缺失历史。`);
  L.push("");
  L.push("## 核心判断");
  L.push("");
  L.push(`**${snapshot.mainConflict || "—"}**`);
  L.push("");
  L.push(`- 市场结果：${snapshot.regime || "—"}`);
  L.push(`- 置信度：${snapshot.confidence || "—"}`);
  if (snapshot.scorecard?.dimensions?.length) {
    const comp = snapshot.scorecard.composite || {};
    const dims = snapshot.scorecard.dimensions
      .map((d) => `${d.name} ${d.score > 0 ? "+" : ""}${d.score}（${d.label}，置信${d.confidence}）`)
      .join("；");
    L.push(`- 合成水位：${comp.score != null ? `${comp.score > 0 ? "+" : ""}${comp.score}（${comp.label}）` : "—"} —— ${dims}`);
  }
  L.push("");
  L.push("## 本期关键变化");
  L.push("");
  const changes = snapshot.keyChanges ?? [];
  if (changes.length) {
    changes.forEach((c, i) => {
      L.push(`${i + 1}. **${c.title}**——${c.detail}`);
    });
  } else {
    L.push("本期无观点变化，关键变化字段为空；请对照上一份报告阅读。");
    if (priorDate) L.push(`上一份报告：[\`${priorDate}\`](./${priorDate}.md)`);
  }
  L.push("");
  L.push("## 资产方向矩阵");
  L.push("");
  // 审计 P1-8：拆成「已发生收益 / 解释变量 / 检验期限 / 判定」四栏，
  // 避免把当期表现、宏观解释与未来方向混在同一格里。
  L.push("| 资产 | 已发生（窗口） | 解释变量 | 判定与检验期限 |");
  L.push("| --- | --- | --- | --- |");
  for (const [key, row] of Object.entries(snapshot.assetDirections ?? {})) {
    const realized = fmt(row.realized);
    const drivers = Array.isArray(row.drivers) && row.drivers.length ? row.drivers.join("；") : fmt(row.reason);
    const verdict = `${fmt(row.direction)}${row.horizon ? "（" + row.horizon + "）" : ""}`;
    L.push(`| ${ASSET_LABELS[key] ?? key} | ${realized} | ${drivers} | ${verdict} |`);
  }
  L.push("");
  L.push("注：已发生收益只用于复盘，不作为方向判断的依据；判定列的检验期限指这条判断日后按多少份快照验收。");
  L.push("");
  L.push("## 利率与政策定价");
  L.push("");
  for (const id of RATE_IDS) {
    const item = indOf(id);
    if (!item) continue;
    L.push(`- ${item.name || id}：**${fmt(item.displayValue)}**（${fmt(item.change)}，数据日 ${fmt(item.dataDate)}）`);
  }
  const nextMeeting = (snapshot.fedMeetings ?? []).find((m) => m.decisionDate >= date);
  if (nextMeeting) {
    L.push(`- 下次 FOMC（${nextMeeting.decisionDate}）：市场定价 ${fmt(nextMeeting.displayProbability)}（${nextMeeting.source?.label ?? ""} · ${fmt(nextMeeting.dataDate)}）`);
  }
  L.push("");
  L.push("## 反证与触发");
  L.push("");
  const triggers = snapshot.triggers ?? [];
  if (triggers.length) {
    triggers.forEach((t) => {
      L.push(`- ${t.indicator}：当前 ${fmt(t.current)}，触发线 ${fmt(t.threshold)}。${t.meaning ?? ""}`);
    });
  } else {
    L.push("反证字段为空，本期未列示触发条件。");
  }
  L.push("");
  L.push("## 趋势窗口");
  L.push("");
  const trend = snapshot.trend ?? [];
  const span = trend.length ? `${fmt(trend[0].date)} → ${fmt(trend[trend.length - 1].date)}` : "—";
  L.push(`趋势序列当前保留 ${trend.length} 个观察点（${span}）；完整序列见同步 JSON。`);
  L.push("");
  L.push("## 数据口径提示");
  L.push("");
  L.push("- 过期观察仅作背景，不参与当前交易结论。");
  L.push("- 各指标的原始数据日可能不同，跨市场日期不对齐属正常。");
  L.push("");
  L.push("---");
  L.push("");
  L.push("*本报告由数据留存管线生成，引用的数字全部来自当期快照，不含新增判断。*");
  return L.join("\n") + "\n";
}
