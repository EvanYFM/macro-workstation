// 中国 PMI 分项：人工核验层（config/cn-pmi-detail.json）+ 派生指标。
//
// 为什么是人工层：东财只有总指数（RPT_ECONOMY_PMI 的 MAKE_INDEX/NMAKE_INDEX），
// 分项（生产/新订单/新出口/库存/价格/大中小企业）只出现在统计局与中物联的月度新闻稿里，
// 没有结构化接口。每月录入一次，比每天去猜 HTML 更可靠。
//
// 派生指标口径（对齐卖方固收团队的常见算法）：
//   供需缺口   = 新订单 − 生产（负值 = 需求弱于供给，价格与利润承压）
//   价格剪刀差 = 购进价格 − 出厂价格（正值扩大 = 上游涨价向下游传导受阻、中下游利润被挤压）
//   大中小落差 = 大型 − 小型（分化程度）
// 这些都只是「当月读数之间的关系」，不做预测。

export function buildPmiDerived(detail) {
  const m = detail?.manufacturing;
  if (!m) return null;
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);

  const production = num(m.production);
  const newOrders = num(m.newOrders);
  const newExport = num(m.newExportOrders);
  const inputPrices = num(m.inputPrices);
  const outputPrices = num(m.outputPrices);
  const large = num(m.large);
  const small = num(m.small);

  const gap = production != null && newOrders != null ? Math.round((newOrders - production) * 10) / 10 : null;
  const priceScissors = inputPrices != null && outputPrices != null ? Math.round((inputPrices - outputPrices) * 10) / 10 : null;
  const sizeSpread = large != null && small != null ? Math.round((large - small) * 10) / 10 : null;
  const headlineChange = num(m.headline) != null && num(m.prevHeadline) != null
    ? Math.round((num(m.headline) - num(m.prevHeadline)) * 10) / 10
    : null;

  const below50 = [
    ["生产", production], ["新订单", newOrders], ["新出口订单", newExport],
    ["原材料库存", num(m.rawInventory)], ["产成品库存", num(m.finishedInventory)],
    ["从业人员", num(m.employment)], ["在手订单", num(m.backlog)], ["采购量", num(m.purchases)],
  ].filter(([, v]) => v != null && v < 50).map(([k]) => k);

  return {
    period: detail.period,
    headline: num(m.headline),
    headlineChange,
    gap,
    gapRead: gap == null ? null : gap < 0 ? "需求弱于供给" : gap > 0 ? "需求强于供给" : "供需持平",
    priceScissors,
    priceScissorsRead: priceScissors == null ? null : priceScissors > 5 ? "上游涨价向下游传导不畅，中下游利润受压" : "价格传导相对顺畅",
    sizeSpread,
    sizeSpreadRead: sizeSpread == null ? null : sizeSpread > 2 ? "大中小企业分化明显" : "企业规模差异有限",
    below50,
    constructionWeakest: num(detail.nonManufacturing?.constructionNewOrders),
  };
}

/** 给页面用的「分项一句话」：只描述读数关系，不预测 */
export function pmiNarrative(detail) {
  const d = buildPmiDerived(detail);
  if (!d) return null;
  const m = detail.manufacturing;
  const parts = [];
  if (d.headline != null) {
    parts.push(`制造业 PMI ${d.headline.toFixed(1)}${d.headlineChange == null ? "" : `（环比 ${d.headlineChange > 0 ? "+" : ""}${d.headlineChange.toFixed(1)}pct）`}`);
  }
  if (m.production != null && m.newOrders != null) {
    parts.push(`生产 ${Number(m.production).toFixed(1)}、新订单 ${Number(m.newOrders).toFixed(1)}` +
      (m.newExportOrders != null ? `、新出口订单 ${Number(m.newExportOrders).toFixed(1)}` : "") +
      `，供需缺口 ${d.gap > 0 ? "+" : ""}${d.gap.toFixed(1)}pct（${d.gapRead}）`);
  }
  if (d.priceScissors != null) {
    parts.push(`购进价格 ${Number(m.inputPrices).toFixed(1)} − 出厂价格 ${Number(m.outputPrices).toFixed(1)} = 剪刀差 ${d.priceScissors.toFixed(1)}pct（${d.priceScissorsRead}）`);
  }
  if (d.sizeSpread != null) {
    parts.push(`大型 ${Number(m.large).toFixed(1)} / 中型 ${Number(m.medium).toFixed(1)} / 小型 ${Number(m.small).toFixed(1)}，大中小落差 ${d.sizeSpread.toFixed(1)}pct（${d.sizeSpreadRead}）`);
  }
  if (detail.nonManufacturing?.construction != null) {
    parts.push(`建筑业 ${Number(detail.nonManufacturing.construction).toFixed(1)}` +
      (detail.nonManufacturing.constructionNewOrders != null ? `、建筑业新订单仅 ${Number(detail.nonManufacturing.constructionNewOrders).toFixed(1)}` : "") +
      `，是本月最弱环节之一`);
  }
  return parts.join("；") + "。";
}
