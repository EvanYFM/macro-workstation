// 加拿大央行官方利率（Bank of Canada Valet API，免 key、日频）。
//
// 为什么必须直连官方：FRED 的 BoC 序列 IRSTCI01CAM156N 是**月频均值**，决议后一个月内
// 仍显示上月均值。2026-11-15 实测：人工录入 2.50%（10-28 加息后）vs FRED 2026-09 月均
// 2.238%，差 26bp → 被标 needsReview，与「是否已开新会」无关，是周期错配。
// 小马同日用 BoC 官方声明确认「上调 25 个基点至 2.5%，银行利率 2.75%、存款利率 2.45%」，
// 因此改为：官方日频为主，FRED 月频仅作回退。
//
//   V39079 = Target for the overnight rate（政策利率，日频）
//   V39078 = Bank Rate（走廊上限，日频）
// 存款利率（2.45%）无对应可得序列，只在 config/cb-decisions.json 的人工核验层记录。

const BASE = "https://www.bankofcanada.ca/valet/observations";

/** 从 Valet 观测数组里取最新一条（Valet 默认倒序返回，这里显式排序不依赖返回顺序）。 */
export function lastObservation(payload, seriesId) {
  const rows = (payload?.observations ?? [])
    .map((row) => {
      const raw = row?.[seriesId]?.v;
      // 空字符串/缺失必须当「无观测」，否则 Number('') === 0 会写出一个假的 0% 利率。
      const text = String(raw ?? "").trim();
      return { date: row?.d, value: text === "" ? NaN : Number(text) };
    })
    .filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.date ?? "") && Number.isFinite(r.value));
  if (!rows.length) throw new Error(`BoC ${seriesId}: no usable observations`);
  return rows.sort((a, b) => a.date.localeCompare(b.date)).at(-1);
}

/**
 * fetchBocRates(fetchJson) -> { value, date, cadence, series, provider, bankRate, source }
 * fetchJson(url) 必须返回已解析的 JSON。银行利率取不到时 bankRate 为 null，不影响政策利率。
 */
export async function fetchBocRates(fetchJson) {
  const [target, bank] = await Promise.all([
    fetchJson(`${BASE}/V39079/json?recent=5`),
    fetchJson(`${BASE}/V39078/json?recent=5`).catch(() => null),
  ]);
  const policy = lastObservation(target, "V39079");
  let bankRate = null;
  try {
    bankRate = bank ? lastObservation(bank, "V39078") : null;
  } catch {
    bankRate = null;
  }
  return {
    value: policy.value,
    date: policy.date,
    cadence: "daily",
    series: "V39079",
    provider: "Bank of Canada Valet",
    bankRate,
    source: {
      label: `Bank of Canada Valet · V39079（${policy.date}）`,
      url: `${BASE}/V39079/json`,
    },
  };
}
