// 资产方向实验分支 v2：用「宏观水平分位」定方向，完全不用价格变化。
//
// 对照关系（与生产版 v1 的本质差别）：
//   v1（assetDirections）= 当期价格方向 + 利率顺风 → 本质是动量 + 一个修正项
//   v2（本文件）       = 驱动变量的历史分位 → 极端分位做均值回归，中间分位给中性
//
// 设计约束：
//   1. 不引入任何拟合参数。阈值固定在 0.8 / 0.2 分位，不做网格搜索。
//   2. 分位用「最近 window 份快照」的经验分布，样本小就是样本小，不假装有统计功效。
//   3. 驱动项缺失 → 该资产不给方向（不猜）。
//   4. 结果只进复盘对比与实验栏，不参与 scorecard、不影响生产版方向。

const SPEC = [
  // 驱动项分位高 → 对资产的含义（invert=true 表示分位高反而利好）
  { key: "gold", name: "黄金", driver: "tips10", invert: true, label: "10Y 实际利率" },
  { key: "silver", name: "白银", driver: "tips10", invert: true, label: "10Y 实际利率" },
  { key: "oil", name: "原油", driver: "eiaCrude", invert: true, label: "美国商业原油库存" },
  { key: "bonds", name: "债券", driver: "ust10", invert: false, label: "10Y 名义收益率" },
  { key: "usd", name: "美元", driver: "dxy", invert: true, label: "DXY" },
];

const HI = 0.8;
const LO = 0.2;

/** 取某驱动项在单份快照里的值；顺手兼容市场指标、分组指标与中国宏观（EIA 库存在 chinaMacro 里） */
function valueOf(snap, driverId) {
  const s = snap.snapshot ?? snap;
  const items = [
    ...(s.indicators ?? []),
    ...(s.marketGroups ?? []).flatMap((g) => g.instruments ?? []),
    ...(s.chinaMacro?.metrics ?? []),
  ];
  const hit = items.find((x) => x.id === driverId);
  return hit && Number.isFinite(Number(hit.value)) ? Number(hit.value) : null;
}

function seriesOf(docs, driverId) {
  const out = [];
  for (const doc of docs) {
    const v = valueOf(doc, driverId);
    if (v != null) out.push(v);
  }
  return out;
}

/** 当前值在序列中的经验分位（0-1）；序列太短返回 null */
function percentileOf(value, series, minSize = 8) {
  const clean = series.filter((x) => Number.isFinite(x));
  if (clean.length < minSize || !Number.isFinite(value)) return null;
  const below = clean.filter((x) => x < value).length;
  const equal = clean.filter((x) => x === value).length;
  return (below + equal / 2) / clean.length;
}

/**
 * buildLabDirections({ docs, currentIndex, window })
 * docs 为升序历史快照（含当前这份）；window 限制分位样本（默认全量，样本小就诚实小）
 * 返回 { key: { direction, driver, label, percentile, rule } }
 */
export function buildLabDirections({ docs, window = 60 } = {}) {
  if (!Array.isArray(docs) || !docs.length) return {};
  const cur = docs.at(-1);
  const curSnap = cur.snapshot ?? cur;
  const hist = docs.slice(Math.max(0, docs.length - window));

  const out = {};
  for (const spec of SPEC) {
    const curValue = valueOf(curSnap, spec.driver);
    if (curValue == null) {
      out[spec.key] = { direction: "中性", driver: spec.driver, label: spec.label, percentile: null, rule: "驱动项缺失，不给方向" };
      continue;
    }
    const series = seriesOf(hist, spec.driver);
    const pct = percentileOf(curValue, series);
    if (pct == null) {
      out[spec.key] = { direction: "中性", driver: spec.driver, label: spec.label, percentile: null, rule: `样本不足（${series.length} 份，需 ≥8）` };
      continue;
    }
    const extremeHigh = pct >= HI;
    const extremeLow = pct <= LO;
    let direction = "中性";
    let rule = `分位 ${(pct * 100).toFixed(0)}% 位于中间区，不给方向`;
    if (extremeHigh) {
      direction = spec.invert ? "偏空" : "偏多";
      rule = `分位 ${(pct * 100).toFixed(0)}% ≥ 80%，按均值回归判${direction}`;
    } else if (extremeLow) {
      direction = spec.invert ? "偏多" : "偏空";
      rule = `分位 ${(pct * 100).toFixed(0)}% ≤ 20%，按均值回归判${direction}`;
    }
    out[spec.key] = {
      direction,
      driver: spec.driver,
      label: spec.label,
      value: curValue,
      percentile: Math.round(pct * 1000) / 1000,
      sampleSize: series.length,
      rule,
    };
  }
  return out;
}

/** 与复盘兼容的方向标签（bull/bear/neutral） */
export function labCall(direction) {
  const d = String(direction ?? "");
  if (/偏多/.test(d) && !/偏空/.test(d)) return "bull";
  if (/偏空/.test(d) && !/偏多/.test(d)) return "bear";
  return "neutral";
}
