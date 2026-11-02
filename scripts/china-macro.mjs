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
      change: Number.isFinite(acc) ? "累计同比 " + acc.toFixed(1) + "%" : "—",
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

/** EIA 美国商业原油库存（不含 SPR），千桶 → 亿桶 */
export function parseEiaCrude(payload) {
  const row = payload?.response?.data?.[0];
  if (!row) return null;
  const kb = num(row.value);
  if (!Number.isFinite(kb)) return null;
  return {
    id: "eiaCrude",
    name: "美国商业原油库存（不含 SPR）",
    displayValue: `${(kb / 10000).toFixed(3)} 亿桶`,
    change: `${(kb / 1000).toFixed(0)} 百万桶`,
    value: kb / 10000,
    period: String(row.period ?? ""),
    source: { label: "EIA Weekly Petroleum Status Report", url: "https://www.eia.gov/petroleum/supply/weekly/" },
    interpretation: "美国库存证据，不等于全球供需缺口；不能据此推算任何单一产地的断供量。",
  };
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
      if (metric) out.metrics.push({ ...metric, name: spec.name, group: spec.group });
      else out.failures.push(spec.id);
    } catch (error) {
      out.failures.push(`${spec.id}: ${error.message}`);
    }
  }));

  try {
    const url = "https://api.eia.gov/v2/petroleum/stoc/wstk/data/"
      + `?frequency=weekly&data[0]=value&facets[series][]=WCESTUS1&sort[0][column]=period&sort[0][direction]=desc&length=1&api_key=${encodeURIComponent(eiaKey || "DEMO_KEY")}`;
    const metric = parseEiaCrude(JSON.parse(await getText(url, fetchText)));
    if (metric) out.metrics.push({ ...metric, group: "外部与实物" });
    else out.failures.push("eiaCrude");
  } catch (error) {
    out.failures.push(`eiaCrude: ${error.message}`);
  }

  try {
    const html = await getText("https://www.sse.net.cn/index/scfisTrace", fetchText, { timeout: 30000 });
    const metric = parseScfis(html);
    if (metric) out.metrics.push({ ...metric, group: "外部与实物" });
    else out.failures.push("scfis");
  } catch (error) {
    out.failures.push(`scfis: ${error.message}`);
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

  return out;
}
