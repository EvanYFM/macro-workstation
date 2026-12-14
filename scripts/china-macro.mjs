// 中国宏观与中国相关的实物指标（第一步：Node 侧可稳定获取的部分）。
//
// 口径纪律：
//   1. 东财（东方财富）是**转发源**，不是原始发布方；数值可能与统计局原文有末位差异
//      （例如 2026Q3 GDP 东财给 4.6%，某周报写 4.5%）。页面必须标注「转发源，以统计局原文为准」。
//   2. 只用字段语义明确的项。社零的 SEQUENTIAL 字段实测 6.549（既非环比%也非任何可比口径），
//      直接弃用——宁可少一个数，不猜。
//   3. EIA / SCFIS 是「实物证据」，与中国宏观并列展示但不参与中国的增长/通胀判断。

const EM_BASE = "https://datacenter-web.eastmoney.com/api/data/v1/get";
const BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

const EM_SERIES = [
  { id: "cnGdp", report: "RPT_ECONOMY_GDP", name: "GDP（累计同比）", group: "增长", unit: "%" },
  { id: "cnRetail", report: "RPT_ECONOMY_TOTAL_RETAIL", name: "社会消费品零售（当月同比）", group: "增长", unit: "%" },
  // 工业增加值与固投的报表名来自东财 cjsj 页面的数据 JS（newstatic/js/cjsj/cn/gyzjz.js / gdzctz.js），
  // 页面 HTML 不暴露，只能从 JS bundle 里取；这两个名字是逆向所得，改版后需重查。
  { id: "cnIndustry", report: "RPT_ECONOMY_INDUS_GROW", name: "工业增加值（当月同比）", group: "增长", unit: "%" },
  { id: "cnFai", report: "RPT_ECONOMY_ASSET_INVEST", name: "固定资产投资（当月同比）", group: "增长", unit: "%" },
  { id: "cnPmiMfg", report: "RPT_ECONOMY_PMI", name: "制造业 PMI", group: "增长", unit: "" },
  { id: "cnCpi", report: "RPT_ECONOMY_CPI", name: "CPI（全国同比）", group: "通胀", unit: "%" },
  { id: "cnPpi", report: "RPT_ECONOMY_PPI", name: "PPI（同比）", group: "通胀", unit: "%" },
];

// Number(null) === 0、Number("") === 0 —— 直接转数字会把「缺失」读成 0。
// 所有外部字段先过这道闸，缺值一律 NaN，由调用方返回 null。
const num = (v) => (v === null || v === undefined || v === "" || v === "." ? NaN : Number(v));

function emUrl(report, size = 1) {
  return `${EM_BASE}?reportName=${report}&columns=ALL&pageSize=${size}&sortColumns=REPORT_DATE&sortTypes=-1`;
}

/** 解析东财一行 → 统一 metric 形态；字段缺失返回 null（不补零） */
export function parseEastmoneyRow(id, report, row) {
  if (!row) return null;
  const period = String(row.TIME ?? String(row.REPORT_DATE ?? "").slice(0, 10));
  const base = { id, period, source: { label: "东方财富（转发国家统计局）", url: "https://data.eastmoney.com/cjsj/" } };
  if (id === "cnGdp") {
    const yoy = num(row.SUM_SAME);
    if (!Number.isFinite(yoy)) return null;
    return {
      ...base,
      displayValue: `${yoy.toFixed(1)}%`,
      change: Number.isFinite(num(row.DOMESTICL_PRODUCT_BASE)) ? `总量 ${(num(row.DOMESTICL_PRODUCT_BASE) / 10000).toFixed(1)} 万亿元` : "—",
      value: yoy,
      interpretation: "累计同比（年初至该季），不是单季同比；季度总量不能代替商品终端需求。",
    };
  }
  if (id === "cnRetail") {
    const yoy = num(row.RETAIL_TOTAL_SAME);
    if (!Number.isFinite(yoy)) return null;
    return {
      ...base,
      displayValue: `${yoy.toFixed(1)}%`,
      change: Number.isFinite(num(row.RETAIL_TOTAL)) ? `当月 ${(num(row.RETAIL_TOTAL) / 10000).toFixed(2)} 万亿元` : "—",
      value: yoy,
      interpretation: "当月同比。东财的 SEQUENTIAL 字段口径不明（实测值与环比不符），不采用。",
    };
  }
  if (id === "cnIndustry") {
    const yoy = num(row.BASE_SAME), acc = num(row.BASE_ACCUMULATE);
    if (!Number.isFinite(yoy)) return null;
    return {
      ...base,
      displayValue: yoy.toFixed(1) + "%",
      change: Number.isFinite(acc) ? "累计同比 " + acc.toFixed(1) + "%" : "—", // 工业 BASE_ACCUMULATE 已是百分数（5.3）
      value: yoy,
      interpretation: "当月同比（规模以上工业）。生产端改善需要订单、库存与终端消耗配合验证。",
    };
  }
  if (id === "cnFai") {
    const yoy = num(row.BASE_SAME), accAmt = num(row.BASE_ACCUMULATE);
    if (!Number.isFinite(yoy)) return null;
    return {
      ...base,
      displayValue: yoy.toFixed(1) + "%",
      change: Number.isFinite(accAmt) ? "累计 " + (accAmt / 10000).toFixed(2) + " 万亿元" : "—",
      value: yoy,
      interpretation: "东财当月同比口径；官方发布的累计同比（如 1—9 月）需以统计局原文为准，本站不用金额自算替代。",
    };
  }
  if (id === "cnPmiMfg") {
    const mfg = num(row.MAKE_INDEX), svc = num(row.NMAKE_INDEX);
    if (!Number.isFinite(mfg)) return null;
    return {
      ...base,
      displayValue: Number.isFinite(svc) ? `${mfg.toFixed(1)} / ${svc.toFixed(1)}` : mfg.toFixed(1),
      change: "制造业 / 非制造业",
      value: mfg,
      interpretation: "官方 PMI，50 为荣枯线；制造业与非制造业分别列示，不合并成一个数。",
    };
  }
  if (id === "cnPpi") {
    const yoy = num(row.BASE_SAME), acc = num(row.BASE_ACCUMULATE);
    if (!Number.isFinite(yoy)) return null;
    return {
      ...base,
      displayValue: yoy.toFixed(1) + "%",
      change: Number.isFinite(acc) ? "累计同比 " + (acc - 100).toFixed(1) + "%" : "—", // PPI BASE_ACCUMULATE 是指数（102.3）
      value: yoy,
      interpretation: "工业品出厂价格同比。PPI 正增长说明工业品价格仍在上涨，与 PMI 出厂价格分项可相互印证；" +
        "它不是 CPI 的领先指标，两者覆盖的商品与服务篮子不同。",
    };
  }
  if (id === "cnCpi") {
    const yoy = num(row.NATIONAL_SAME), mom = num(row.NATIONAL_SEQUENTIAL);
    if (!Number.isFinite(yoy)) return null;
    return {
      ...base,
      displayValue: `${yoy.toFixed(1)}%`,
      change: Number.isFinite(mom) ? `环比 ${mom.toFixed(1)}%` : "—",
      value: yoy,
      interpretation: "全国 CPI 同比；环比同为统计局口径。",
    };
  }
  return null;
}

/**
 * 银行间质押式回购定盘利率（货币网 cm-u-bk-currency/FrrHis）。
 * frValueMap 里同时给出 FDR007（存款类机构 7 天质押式回购，即 DR007）、FDR001、FR001/007/014。
 * 取最新一条与上一条算日变化（bp）。
 */
export function parseFrrHistory(payload) {
  const rows = payload?.records ?? payload?.data ?? [];
  const parsed = rows
    .map((r) => {
      const map = r?.frValueMap || {};
      const date = String(map.date || r?.lfiProducDate || "");
      const dr007 = num(map.FDR007), dr001 = num(map.FDR001), fr007 = num(map.FR007);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(dr007)) return null;
      return { date, dr007, dr001, fr007 };
    })
    .filter(Boolean)
    .sort((a, b) => a.date.localeCompare(b.date));
  if (!parsed.length) return null;
  const latest = parsed.at(-1), prior = parsed.at(-2);
  const bp = prior ? Math.round((latest.dr007 - prior.dr007) * 100) : null;
  return {
    id: "cnDr007",
    name: "DR007（银行间 7 天质押式回购）",
    displayValue: latest.dr007.toFixed(2) + "%",
    change: bp == null ? "—" : (bp >= 0 ? "+" : "") + bp + "bp（日）",
    value: latest.dr007,
    period: latest.date,
    source: { label: "中国货币网 · 回购定盘利率（FDR007）", url: "https://www.chinamoney.com.cn/chinese/bkfrr/" },
    interpretation: "存款类机构 7 天质押式回购加权利率，是中国资金面松紧的高频锚；与政策利率（OMO/MLF）不同，反映的是实际成交价。",
  };
}

/** EIA 美国商业原油库存（不含 SPR），千桶 → 亿桶（1 亿桶 = 100,000 千桶） */
export function parseEiaCrude(payload) {
  const row = payload?.response?.data?.[0];
  if (!row) return null;
  const kb = num(row.value);
  if (!Number.isFinite(kb)) return null;
  return {
    id: "eiaCrude",
    name: "美国商业原油库存（不含 SPR）",
    // 2026-11-19 审计 P0-3：旧实现除 10000，把 4.125 亿桶写成 41.25 亿桶（放大十倍），
    // 且与同卡片的「413 百万桶」自相矛盾。1 亿桶 = 100,000 千桶，1 百万桶 = 1,000 千桶。
    displayValue: `${(kb / 100000).toFixed(3)} 亿桶`,
    change: `${(kb / 1000).toFixed(0)} 百万桶`,
    value: kb / 100000,
    period: String(row.period ?? ""),
    source: { label: "EIA Weekly Petroleum Status Report", url: "https://www.eia.gov/petroleum/supply/weekly/" },
    interpretation: "美国库存证据，不等于全球供需缺口；不能据此推算任何单一产地的断供量。",
  };
}

/**
 * EIA dnav 表格页解析（无 API key、无限流）。
 * 页面结构：每个 <tr> 是一个月，首格为 `YYYY-Mon`，其后交替出现 `MM/DD` 与「千桶」数值。
 * 取全表最新的一个（日期, 值）对；任何一格解析不出数字就跳过该行，不猜。
 */
export function parseEiaDnav(html) {
  const text = String(html ?? "");
  const rows = [...text.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)];
  const points = [];
  const MONTHS = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };
  for (const row of rows) {
    const raw = [...row[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)]
      .map((c) => c[1].replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim())
      .filter((c) => c !== "");
    if (!raw.length) continue;
    const ym = raw[0].match(/^(\d{4})-([A-Za-z]{3})$/);
    if (!ym) continue;
    const year = Number(ym[1]);
    const month = MONTHS[ym[2]];
    if (!month) continue;
    let pendingMonth = null, pendingDay = null;
    for (const cell of raw.slice(1)) {
      const md = cell.match(/^(\d{2})\/(\d{2})$/);
      // 月份行会跨月（如 2026-Nov 行里出现 10/23）：必须用 MM/DD 自己的月，不能套行首月份
      if (md) { pendingMonth = Number(md[1]); pendingDay = Number(md[2]); continue; }
      const val = cell.replace(/,/g, "").match(/^(\d{4,7})$/);
      if (val && pendingMonth != null && pendingDay != null) {
        // 跨年：1 月行里出现 12 月日期，年份要回退一年
        const y = pendingMonth > month + 6 ? year - 1 : year;
        points.push({
          date: `${y}-${String(pendingMonth).padStart(2, "0")}-${String(pendingDay).padStart(2, "0")}`,
          value: Number(val[1]),
        });
        pendingMonth = null; pendingDay = null;
      }
    }
  }
  if (!points.length) return null;
  points.sort((a, b) => a.date.localeCompare(b.date));
  return parseEiaCrude({ response: { data: [{ period: points.at(-1).date, value: points.at(-1).value }] } });
}

/** 上航所 SCFIS 欧线：按表格行解析（日期 / 单位 / 欧洲航线 / 美西航线），取最近两条 */
export function parseScfis(html) {
  const rows = [...String(html ?? "").matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)]
    .map((tr) => [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)]
      .map((td) => td[1].replace(/<br\s*\/?>/g, " ").replace(/<[^>]+>/g, "").trim()))
    .filter((cells) => cells.length >= 3 && /^\d{4}-\d{2}-\d{2}$/.test(cells[0]));
  const parsed = rows
    .map((cells) => ({ date: cells[0], europe: Number(cells[2]) }))
    .filter((r) => Number.isFinite(r.europe))
    .sort((a, b) => a.date.localeCompare(b.date));
  if (parsed.length < 2) return null;
  const latest = parsed.at(-1), prior = parsed.at(-2);
  const chg = ((latest.europe / prior.europe) - 1) * 100;
  return {
    id: "scfis",
    name: "SCFIS 欧线",
    displayValue: latest.europe.toFixed(2),
    change: (chg >= 0 ? "+" : "") + chg.toFixed(2) + "%",
    value: latest.europe,
    period: latest.date,
    source: { label: "上海航运交易所 SCFIS", url: "https://www.sse.net.cn/index/scfisTrace" },
    interpretation: "结算运价指数，反映已结算的欧线运价；不是 EC 期货价格，也不代表未来运价。",
  };
}

/**
 * 中国月度指标的「预计发布日」：统计局节奏稳定，CPI/PPI 约次月 9-10 日，
 * 社零/工业增加值/固投约次月 15 日。用于把「等下期发布」与「采集故障」分开——
 * 2026-12-14 审计时 10 月数据被标 stale，但 11 月数据本就 12-15 才发布。
 */
function nextReleaseFor(id, period) {
  const m = String(period ?? "").match(/(\d{4})年(\d{1,2})月/);
  if (!m) return null;
  const day = /cnCpi|cnPpi/i.test(id) ? 10 : 15;
  let y = Number(m[1]);
  // 该指标已发布的月份是 m[2]，下一期是 m[2]+1，而它要到「再下一个月」中旬才发布。
  // 例：10 月数据已发布（11 月中），11 月数据 12 月 15 日才出——所以是 +2 不是 +1。
  let mo = Number(m[2]) + 2;
  while (mo > 12) { mo -= 12; y += 1; }
  return `${y}-${String(mo).padStart(2, "0")}-${String(day).padStart(2, "0")}T10:00:00+08:00`;
}

async function getText(url, fetchText, { timeout = 25000 } = {}) {
  return await fetchText(url, { timeout });
}

/** 拉取东财四条 + EIA + SCFIS，任一项失败留 null（不阻断其他项） */
export async function fetchChinaMacro(fetchText, { eiaKey } = {}) {
  const out = { updatedAt: new Date().toISOString(), metrics: [], failures: [] };

  await Promise.all(EM_SERIES.map(async (spec) => {
    try {
      const raw = await getText(emUrl(spec.report), fetchText);
      const payload = JSON.parse(raw);
      const metric = parseEastmoneyRow(spec.id, spec.report, payload?.result?.data?.[0]);
      if (metric) out.metrics.push({ ...metric, name: spec.name, group: spec.group, nextExpectedRelease: nextReleaseFor(spec.id, metric.period) });
      else out.failures.push(spec.id);
    } catch (error) {
      out.failures.push(`${spec.id}: ${error.message}`);
    }
  }));

  // EIA 库存：优先解析官方 dnav 表格页（无 key、无限流）；配置了 EIA_API_KEY 时才走 v2 API。
  // 2026-11-02 实测 DEMO_KEY 反复 429，而 dnav 页面稳定 200，故默认走页面。
  try {
    const dnav = "https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s=WCESTUS1&f=W";
    let metric = null;
    if (eiaKey) {
      const apiUrl = "https://api.eia.gov/v2/petroleum/stoc/wstk/data/"
        + `?frequency=weekly&data[0]=value&facets[series][]=WCESTUS1&sort[0][column]=period&sort[0][direction]=desc&length=1&api_key=${encodeURIComponent(eiaKey)}`;
      try { metric = parseEiaCrude(JSON.parse(await getText(apiUrl, fetchText))); } catch { /* 落到 dnav */ }
    }
    if (!metric) metric = parseEiaDnav(await getText(dnav, fetchText, { timeout: 30000 }));
    if (metric) out.metrics.push({ ...metric, group: "外部与实物" });
    else out.failures.push("eiaCrude: dnav parse empty");
  } catch (error) {
    out.failures.push(`eiaCrude: ${error.message}`);
  }

  try {
    const end = new Date();
    const start = new Date(end.getTime() - 20 * 86_400_000);
    const iso = (d) => d.toISOString().slice(0, 10);
    const url = "https://www.chinamoney.com.cn/ags/ms/cm-u-bk-currency/FrrHis"
      + `?lang=CN&startDate=${iso(start)}&endDate=${iso(end)}`;
    const metric = parseFrrHistory(JSON.parse(await getText(url, fetchText)));
    if (metric) out.metrics.push({ ...metric, group: "货币与流动性" });
    else out.failures.push("cnDr007");
  } catch (error) {
    out.failures.push(`cnDr007: ${error.message}`);
  }

  // 2026-12-14 审计 MW-002：`parseScfis` 一直存在，但 fetchChinaMacro 从未调用它——
  // 所以 SCFIS 从 11-02 起「保留旧值」并非源站不可达，而是根本没有抓取。
  // 源站实测可达（HTTP 200，表格含日期/单位/欧线/美西四列），这里接回来。
  try {
    const html = await getText("https://www.sse.net.cn/index/scfisTrace", fetchText);
    const metric = parseScfis(html);
    if (metric) out.metrics.push(metric);
    else out.failures.push("scfis: 表格解析为空（页面结构可能变更）");
  } catch (error) {
    out.failures.push(`scfis: ${error.message}`);
  }

  return out;
}
