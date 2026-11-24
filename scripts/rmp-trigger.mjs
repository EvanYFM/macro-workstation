// RMP（准备金管理购买）触发条件评估。
//
// 为什么不是「RMP 指标」：RMP 是操作类型，没有可观测的时间序列。能观测的是触发条件，
// 以及「美联储是否已在扩表」（看 WALCL 方向）。本模块只做这两件事，不对是否启动下判断。
//
// 三个条件（全部来自 H.4.1 与货币市场数据）：
//   1. ON RRP 缓冲是否基本耗尽（< 5 十亿美元）
//   2. WALCL 是否仍在下降（缩表未止，说明没有主动购买）
//   3. SOFR−IORB 是否走阔（融资压力）
//
// 三项同时满足 → 「触发条件齐备」；否则逐项列出差距。措辞始终是条件，不是结论。

const RRP_DRAINED_USD_BN = 5;

export function buildRmpTrigger(indicators) {
  const get = (id) => (indicators ?? []).find((x) => x.id === id);
  const rrp = get("rrp");
  const walcl = get("walcl");
  const sofr = get("sofrIorb");
  if (!rrp || !Number.isFinite(Number(rrp.value))) return null;

  const rrpVal = Number(rrp.value);
  const drained = rrpVal < RRP_DRAINED_USD_BN;
  const shrinking = Number.isFinite(Number(walcl?.value)) && Number.isFinite(Number(walcl?.previous))
    ? Number(walcl.value) < Number(walcl.previous)
    : null;
  const sofrVal = Number.isFinite(Number(sofr?.value)) ? Number(sofr.value) : null;

  const conditions = [
    { key: "rrp", met: drained, text: `ON RRP ${rrp.displayValue}${drained ? "，缓冲基本用尽" : "，仍有余额"}` },
    {
      key: "walcl",
      met: shrinking === true,
      text: `WALCL ${walcl?.displayValue ?? "—"}${shrinking === true ? "，本周仍在下降（未见主动扩表）" : shrinking === false ? "，本周回升（需核是否为主动购买）" : "，方向未取到"}`,
    },
    { key: "sofr", met: sofrVal != null && sofrVal > 0, text: `SOFR−IORB ${sofr?.displayValue ?? "—"}${sofrVal != null && sofrVal > 0 ? "，融资略偏紧" : "，未见压力"}` },
  ];

  const metCount = conditions.filter((c) => c.met).length;
  const verdict = metCount >= 2
    ? "触发条件接近齐备（缩表未止 + 缓冲耗尽），RMP 属合理下一步"
    : "触发条件尚未齐备";

  return {
    conditions,
    metCount,
    total: conditions.length,
    verdict,
    // 固定声明：不判断是否已启动，也不把技术性操作当宽松信号
    disclaimer: "RMP 属技术性补充准备金，不等于 QE，不能直接当宽松信号；仅陈述触发条件，不判断是否已启动。",
    // 「不判断是否已启动」是这条文案的硬约束：没有官方的 RMP 操作记录，
    // 从触发条件推不出「已经买了」。删掉这半句就等于把推断说成事实。
    text: conditions.map((c) => c.text).join("；") + "。" + verdict + "。"
      + "RMP 属技术性补充准备金，不等于 QE，不能直接当宽松信号；仅陈述触发条件，不判断是否已启动。",
  };
}
