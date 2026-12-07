// 离岸美元基差（CIP 偏离）代理：用 EUR/USD 即期与 CME 6E 近月期货反推，
// 再与「USD 短期利率 − EUR 短期利率」比较，差额即抛补利率平价的偏离方向。
//
// 为什么是「代理」而不是 XCCY Basis：
//   1. 交叉货币基差（EURUSDXCCY）是场外掉期报价，属付费终端数据（BBG/Refinitiv），无免费接口；
//   2. 这里用期货价格推算远期点，期货与掉期在保证金、信用、期限上不同，量级会差；
//   3. 期限是近月合约（约 1–2 个月），不能与 1Y/5Y XCCY 直接比较。
// 因此只用于判断「方向与边际变化」：负值走阔 = 用欧元抵押合成借美元变贵 = 离岸美元趋紧。

const DAY_MS = 86_400_000;

/** 合约月（3/6/9/12）第三个周三之前的第二个营业日，近似为第三个周三 − 2 天。 */
export function contractExpiry(asOf = new Date()) {
  const y = asOf.getUTCFullYear();
  const m = asOf.getUTCMonth() + 1;
  const candidates = [3, 6, 9, 12];
  let year = y, month = candidates.find((x) => x > m);
  if (!month) { year = y + 1; month = candidates[0]; }
  const first = new Date(Date.UTC(year, month - 1, 1));
  const offsetToWed = (3 - first.getUTCDay() + 7) % 7;
  const thirdWed = new Date(Date.UTC(year, month - 1, 1 + offsetToWed + 14));
  return new Date(thirdWed.getTime() - 2 * DAY_MS);
}

const MONTH_CODE = { 3: 'H', 6: 'M', 9: 'U', 12: 'Z' };

/**
 * 具体合约代码（如 6EZ26.CME）。必须用具体合约而不是连续合约 6E=F：
 * 连续合约在换月日会拼接不同合约的价格，远期点跳变能造出上百 bp 的假基差信号（实测 5 日变化 +152bp）。
 */
export function contractSymbol(asOf = new Date()) {
  const expiry = contractExpiry(asOf);
  const month = expiry.getUTCMonth() + 1;
  const yy = String(expiry.getUTCFullYear() % 100).padStart(2, '0');
  return `6E${MONTH_CODE[month]}${yy}.CME`;
}

/**
 * cipBasis({ spot, futures, asOf, expiry, usdRatePct, eurRatePct })
 * spot/futures 为 EURUSD 报价（美元/欧元）；usdRatePct/eurRatePct 为同期限附近的短期利率（百分数）。
 */
export function cipBasis({ spot, futures, asOf, expiry, usdRatePct, eurRatePct }) {
  const nums = [spot, futures, usdRatePct, eurRatePct];
  if (nums.some((x) => !Number.isFinite(x))) return null;
  if (spot <= 0 || futures <= 0) return null;
  const days = Math.round((expiry.getTime() - asOf.getTime()) / DAY_MS);
  if (days < 3 || days > 200) return null; // 期限不合理（换月边界）就不算
  const fwdAnnualPct = (futures / spot - 1) * (365 / days) * 100;
  const impliedDiffBp = fwdAnnualPct * 100;
  const actualDiffBp = (usdRatePct - eurRatePct) * 100;
  const basisBp = Math.round(impliedDiffBp - actualDiffBp);
  return {
    days,
    fwdAnnualPct,
    impliedDiffBp: Math.round(impliedDiffBp),
    actualDiffBp: Math.round(actualDiffBp),
    basisBp,
    // 基差 = 期货隐含利差 − 现金利差 = 合成美元利率 − 现金美元利率。
    // EURUSD 远期 = spot × (1 + (r_usd − r_eur)·t)，所以 fwdAnnualPct 近似「合成美元 − 欧元」。
    // 差值为正 = 合成借美元比直接借更贵 = 美元融资偏紧；为负 = 合成更便宜 = 偏松。
    // 2026-11-19 审计 P0-2：旧实现判 basisBp < 0 为紧张，方向写反（BIS 对同一报价方向的定义相反）。
    tight: null, // 不可靠序列不给方向标签；原为 basisBp > 0，审计 MW-001 要求停止由单点触发紧张判断
    signalUsable: false,
    signalNote: '现货（纽约收盘）与期货（CME 结算）不同时点，单点基差不用于方向判断。',
  };
}

/**
 * buildCipSeries(rows) 把 [{date, spot, futures}] 做成逐日基差序列。
 * 换月日（期货连续合约跳变）会让远期点失真：单日 fwdAnnual 变动超过 2pp 的点标记为 break，不参与趋势判断。
 */
export function buildCipSeries(rows, { usdRatePct, eurRatePct, today }) {
  const out = [];
  let prevFwd = null;
  for (const row of rows) {
    const asOf = new Date(row.date + 'T00:00:00Z');
    const expiry = contractExpiry(asOf);
    const calc = cipBasis({ spot: row.spot, futures: row.futures, asOf, expiry, usdRatePct, eurRatePct });
    if (!calc) continue;
    const breakPoint = prevFwd != null && Math.abs(calc.fwdAnnualPct - prevFwd) > 2;
    out.push({ date: row.date, basisBp: calc.basisBp, fwdAnnualPct: Math.round(calc.fwdAnnualPct * 100) / 100, break: breakPoint });
    prevFwd = calc.fwdAnnualPct;
  }
  return out;
}


/** 把两条 Yahoo 日频序列对齐成 [{date, spot, futures}]（同一交易日才保留）。 */
export function alignSpotFutures(spotRows, futuresRows) {
  // Yahoo 的外汇日线时间戳是 23:00Z（纽约收盘），CME 期货是 04:00Z（结算日），
  // 同一交易日在两条序列里可能差一天标签；直接按字符串 join 会错配，算出的远期点毫无意义。
  // 以期货结算日为主键：先找同日，再找前一日（外汇时间戳偏移）。
  const byDate = new Map(spotRows.map((r) => [r.date, r.value]));
  const out = [];
  for (const f of futuresRows) {
    const d = new Date(f.date + 'T00:00:00Z');
    const prev = new Date(d.getTime() - DAY_MS).toISOString().slice(0, 10);
    const spot = Number.isFinite(byDate.get(f.date)) ? byDate.get(f.date) : byDate.get(prev);
    if (Number.isFinite(spot) && Number.isFinite(f.value)) out.push({ date: f.date, spot, futures: f.value });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * buildCipProxy：管线入口。入参为两条 Yahoo 序列（{date,value}）与两个短期利率（百分数）。
 * 只保留最近 30 个交易日；换月点由 buildCipSeries 标记，趋势段落遇到断点会如实说明。
 */
export function buildCipProxy({ spotRows, futuresRows, usdRatePct, eurRatePct }) {
  if (!spotRows?.length || !futuresRows?.length) return null;
  if (!Number.isFinite(usdRatePct) || !Number.isFinite(eurRatePct)) return null;
  const aligned = alignSpotFutures(spotRows, futuresRows).slice(-30);
  if (aligned.length < 2) return null;
  const latest = aligned.at(-1);
  const asOf = new Date(latest.date + 'T00:00:00Z');
  const expiry = contractExpiry(asOf);
  const calc = cipBasis({ spot: latest.spot, futures: latest.futures, asOf, expiry, usdRatePct, eurRatePct });
  if (!calc) return null;
  const series = buildCipSeries(aligned, { usdRatePct, eurRatePct, today: asOf });
  // 6E=F 是连续合约：换月会让远期点跳变，跨换月比较会产生上百 bp 的假信号。
  // 趋势只在「最近一段同一合约」内计算；段太短就如实标注不可用。
  const breakIdx = series.reduce((acc, s, i) => { if (s.break) acc.push(i); return acc; }, []);
  const segStart = breakIdx.length ? breakIdx.at(-1) : 0;
  const segment = series.slice(segStart);
  const base0 = segment[0];
  const changeBp = segment.length >= 2 ? calc.basisBp - base0.basisBp : null;
  const breaks = breakIdx.length;
  return {
    seriesReliable: false, // Yahoo 外汇日线（23:00Z）与 CME 结算（04:00Z）口径不同，历史配对会错一天
    // 审计 MW-001：既然序列不可靠，当期信号也不该被当成可用结论。
    // 单点计算同样依赖「同一时点的现货与期货」，时点错配 5 小时，方向可能整体翻转。
    signalUsable: false,
    signalNote: '现货（纽约收盘 23:00Z）与期货（CME 结算 04:00Z）不同时点，当期基差仅作构成核对，不用于方向判断。换月后历史还会整段重算，跨期比较不可用。',
    seriesNote: '两条序列的时间戳口径不同（外汇日线为纽约收盘、期货为 CME 结算），逐日配对会产生 ±1 天错配，因此不展示趋势线，只看当期值与构成。',
    asOf: latest.date,
    spot: latest.spot,
    futures: latest.futures,
    expiry: expiry.toISOString().slice(0, 10),
    days: calc.days,
    fwdAnnualPct: Math.round(calc.fwdAnnualPct * 100) / 100,
    impliedDiffBp: calc.impliedDiffBp,
    actualDiffBp: calc.actualDiffBp,
    basisBp: calc.basisBp,
    prevBasisBp: base0 && segment.length >= 2 ? base0.basisBp : null,
    changeBp,
    changeFrom: segment.length >= 2 ? base0.date : null,
    trendPoints: segment.length,
    tight: calc.tight,
    series,
    breaks,
    rates: { usdPct: usdRatePct, eurPct: eurRatePct },
    note:
      '短端代理：用 CME 6E 近月期货与即期 EUR/USD 反推远期点，再与「SOFR − ECB 存款便利利率」比较。'
      + '期货与场外掉期在保证金、信用与期限上不同，量级不能与 1Y/5Y 的 EURUSD XCCY 报价直接比较；'
      + '只用于判断方向与边际变化：负值走阔 = 用欧元抵押合成借美元变贵 = 离岸美元趋紧。',
  };
}
