// 假设层求值：把人工写的假设与站内指标对照，判「已验证 / 已证伪 / 待定 / 超期」。
//
// 设计原则（防止重蹈「派生判断无法回收」的覆辙）：
//   1. 假设必须由人写，且必须带「什么算对、什么算错」——机器的判断无法被机器证伪。
//   2. 判据必须是可机械求值的结构（metric + op + value），不解析自然语言。
//   3. 基准值取「假设写入后的第一份快照」，不是假设里的手写数字——避免事后修改基准。
//   4. 求值不了（指标缺失 / 未启用 / 超期）必须显式说明，不给缺省结论。

// (delta 或 0, 当前水平, 阈值) → boolean
// 注意：delta 类判据也必须和阈值比，不能写成「< 0」——那会把「下行 1bp」也判成满足「下行 10bp」。
const OPS = {
  "delta>": (d, _v, t) => d > t,
  "delta>=": (d, _v, t) => d >= t,
  "delta<": (d, _v, t) => d < t,
  "delta<=": (d, _v, t) => d <= t,
  "level>": (_d, v, t) => v > t,
  "level<": (_d, v, t) => v < t,
  "level>=": (_d, v, t) => v >= t,
  "level<=": (_d, v, t) => v <= t,
};

/** 从四类容器里找指标（indicators / marketGroups / chinaMacro / macroPulse） */
export function lookupMetric(snapshot, id) {
  const pools = [
    snapshot?.indicators ?? [],
    (snapshot?.marketGroups ?? []).flatMap((g) => g.instruments ?? []),
    snapshot?.chinaMacro?.metrics ?? [],
    (snapshot?.macroPulse ?? []).flatMap((g) => g.metrics ?? []),
  ];
  for (const pool of pools) {
    const hit = pool.find((x) => x.id === id);
    if (hit && Number.isFinite(Number(hit.value))) return Number(hit.value);
  }
  return null;
}

function evalCheck(check, current, baseline) {
  const op = OPS[check?.op];
  if (!op) return { ok: false, error: `未知运算符 ${check?.op}` };
  const cur = lookupMetric(current, check.metric);
  if (cur == null) return { ok: false, error: `指标 ${check.metric} 当前缺失` };
  const useDelta = String(check.op).startsWith("delta");
  if (useDelta) {
    const base = lookupMetric(baseline, check.metric);
    if (base == null) return { ok: false, error: `指标 ${check.metric} 无基准值` };
    const delta = cur - base;
    return { ok: op(delta, cur, check.value), delta: Math.round(delta * 10000) / 10000, current: cur, baseline: base };
  }
  return { ok: op(0, cur, check.value), current: cur, baseline: null };
}

/**
 * evaluateHypotheses({ config, current, baseline })
 * baseline: 假设写入后的第一份快照（用于 delta）；缺省则只能用 level 类判据
 */
export function evaluateHypotheses({ config, current, baseline, findBaseline }) {
  const list = config?.hypotheses ?? [];
  if (!list.length) return { items: [], summary: { total: 0, open: 0, verified: 0, falsified: 0, pending: 0, skipped: 0 } };

  const today = Date.parse(String(current?.asOf ?? ""));
  const items = list.map((h) => {
    if (h.status === "draft") {
      return { id: h.id, claim: h.claim, status: "draft", reason: "草稿，未启用求值", checks: [] };
    }
    if (h.status === "verified" || h.status === "falsified") {
      return { id: h.id, claim: h.claim, status: h.status, reason: "已结案", checks: [] };
    }
    const created = Date.parse(String(h.createdAt ?? ""));
    const horizon = Number(h.horizonDays ?? 28);
    if (Number.isFinite(created) && Number.isFinite(today) && today - created > horizon * 86_400_000) {
      return { id: h.id, claim: h.claim, status: "expired", reason: `超过 ${horizon} 天有效期，未触发验证或证伪`, checks: [] };
    }

    // 基准必须固定为「该假设写入后的第一份快照」；用滑动基准会让假设永远判不出来
    const base = typeof findBaseline === "function" ? (findBaseline(h.createdAt) ?? baseline) : baseline;
    const verify = (h.checks?.verifyAll ?? []).map((c) => ({ ...evalCheck(c, current, base), note: c.note, metric: c.metric, op: c.op, value: c.value }));
    const falsify = (h.checks?.falsifyAny ?? []).map((c) => ({ ...evalCheck(c, current, base), note: c.note, metric: c.metric, op: c.op, value: c.value }));
    const all = [...verify, ...falsify];
    const errors = all.filter((x) => x.error);
    if (errors.length === all.length && all.length > 0) {
      return { id: h.id, claim: h.claim, status: "unevaluable", reason: errors[0].error, checks: all };
    }
    const falsified = falsify.some((x) => x.ok);
    const verified = verify.length > 0 && verify.every((x) => x.ok);
    const status = falsified ? "falsified" : verified ? "verified" : "pending";
    const reason = falsified
      ? `证伪条件已触发：${falsify.filter((x) => x.ok).map((x) => x.note ?? x.metric).join("、")}`
      : verified
        ? "全部验证条件已满足"
        : "尚未触发任何条件";
    return { id: h.id, claim: h.claim, status, reason, checks: all };
  });

  const count = (s) => items.filter((x) => x.status === s).length;
  return {
    items,
    summary: {
      total: items.length,
      open: count("pending"),
      verified: count("verified"),
      falsified: count("falsified"),
      expired: count("expired"),
      draft: count("draft"),
      unevaluable: count("unevaluable"),
    },
  };
}

/** 给人读的一句话汇总 */
export function hypothesesNarrative(result) {
  if (!result?.items?.length) return null;
  const s = result.summary;
  const active = s.open + s.verified + s.falsified;
  if (!active) {
    return `假设层共 ${s.total} 条，其中草稿 ${s.draft}、无法求值 ${s.unevaluable}——尚无启用中的可验证假设。`;
  }
  return `假设层共 ${s.total} 条：待定 ${s.open}、已验证 ${s.verified}、已证伪 ${s.falsified}` +
    (s.expired ? `、超期 ${s.expired}` : "") + (s.draft ? `、草稿 ${s.draft}` : "") + "。";
}
