// 观澜宏观周报生成器：按卖方周报范式组织，但只使用站内真实数据。
//
// 硬约束（对齐用户与审计要求）：
//   1. 不写预测：所有句子描述「本周读数如何变化」，不下方向性预言。
//   2. 比较口径：与「上一期可比快照」逐项对比，缺前值就标「—」，不拿旧值冒充。
//   3. 缺口显式披露：站内没有的数据（地缘事件、航运流量、一致预期）一律写「未接入」，
//      不从研报或推算补齐。
//   4. 市场只列站内实际跟踪的品种；AU/SC/RU/P/JM/EC 属期货工作站，不在这里重复。

import { buildRmpTrigger } from "./rmp-trigger.mjs";

const CN_FIELDS = [
  ["cnGdp", "GDP（累计同比）"],
  ["cnIndustry", "工业增加值（当月同比）"],
  ["cnRetail", "社零（当月同比）"],
  ["cnFai", "固定资产投资（当月同比）"],
  ["cnCpi", "CPI（同比）"],
  ["cnPpi", "PPI（同比）"],
  ["cnPmiMfg", "官方 PMI 制造/非制造"],
  ["cnDr007", "DR007"],
  ["eiaCrude", "美国商业原油库存"],
  ["scfis", "SCFIS 欧线"],
];

const MACRO_FIELDS = [
  ["gdpnow", "GDPNow", "growth"],
  ["nfp", "非农新增", "employment"],
  ["unemployment", "失业率", "employment"],
  ["cpi", "CPI（同比/核心）", "inflation"],
  ["pce", "PCE（同比/核心）", "inflation"],
  ["initialClaims4w", "初请 4 周均值", "employment"],
  ["continuingClaims", "续请失业金", "employment"],
];

const MARKET_FIELDS = [
  ["gold", "黄金"],
  ["silver", "白银"],
  ["brent", "布伦特"],
  ["dxy", "DXY"],
  ["ust2", "美国 2Y", "bp"],
  ["ust10", "美国 10Y", "bp"],
  ["tips10", "10Y TIPS", "bp"],
  ["ndx", "纳指 100"],
  ["soxx", "费城半导体"],
  ["hstech", "恒生科技"],
  ["star50", "科创 50"],
];

function indexBy(list, key = "id") {
  const out = {};
  for (const x of list ?? []) out[x[key]] = x;
  return out;
}

function val(item) {
  return item?.displayValue ?? "—";
}

function periodOf(item) {
  return item?.period || item?.dataDate || "—";
}

/** 从 "-13bp" / "+0.12" 这类展示字符串里取数值（利率以 bp 展示后，Number() 会得到 NaN） */
function numFromDisplay(s) {
  const m = String(s ?? "").match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : NaN;
}

function numericChange(cur, prev) {
  const a = Number(cur?.value), b = Number(prev?.value);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return a - b;
}

function rowOf(cur, prev, label, unit = null) {
  const current = val(cur);
  const delta = numericChange(cur, prev);
  // 本期不可用（如 CPI 同比因 2025-10 基期未发布显示 "— / —"）时，底层 value 是价格指数点位，
  // 相减得到的不是变化率 —— 2026-11-15 线上曾出现「— / —　+1.18」的假变化，必须落 "—"。
  const unavailable = typeof current === "string" && current.includes("—");
  // 展示单位带 K 的序列（初请/续请以人存储、以 K 展示）要把差值同尺度换算，否则凭空放大 1000 倍。
  const kilo = typeof current === "string" && /K$/.test(current.trim());
  let change;
  if (unavailable) change = "—";
  else if (delta == null) change = cur?.change ?? "—";
  else if (kilo) change = `${delta >= 0 ? "+" : ""}${(delta / 1000).toFixed(2)}K`;
  else if (unit === "bp") change = `${delta >= 0 ? "+" : ""}${Math.round(delta * 100)}bp`; // 利率以百分点存储，差 ×100 = bp
  else change = `${delta >= 0 ? "+" : ""}${delta.toFixed(2)}`;
  return {
    label,
    current,
    previous: val(prev),
    period: periodOf(cur),
    change,
    available: !!cur,
    // 审计 P1-9：中国宏观多为月度/季度数据，本期与上期同值时不能暗示「本周变了」
    unchanged: !unavailable && current === val(prev) && periodOf(cur) === periodOf(prev),
  };
}

/** 生成核心判断：只从「本周变化最大且方向一致/相反」的证据组出 */
function coreJudgements({ macroRows, cnRows, marketRows, snapshot }) {
  const out = [];
  const significant = (rows, threshold = 0.2) =>
    rows.filter((r) => {
      const d = Number(String(r.change).replace("%", ""));
      return Number.isFinite(d) && Math.abs(d) >= threshold;
    });

  // 利率与美元同向是判断黄金/实际利率的关键
  const ust2 = marketRows.find((r) => r.label === "美国 2Y");
  const ust10 = marketRows.find((r) => r.label === "美国 10Y");
  const dxy = marketRows.find((r) => r.label === "DXY");
  const gold = marketRows.find((r) => r.label === "黄金");
  if (ust2?.available && ust10?.available) {
    const d2 = numFromDisplay(ust2.change), d10 = numFromDisplay(ust10.change);
    if (Number.isFinite(d2) && Number.isFinite(d10)) {
      const dir = d2 > 0 && d10 > 0 ? "上行" : d2 < 0 && d10 < 0 ? "下行" : "分化";
      out.push(
        `美国利率${dir === "分化" ? "分化" : `整体${dir}`}：2Y ${ust2.current}（较上期 ${ust2.change}）、10Y ${ust10.current}（${ust10.change}）。` +
        (dir !== "分化" && gold?.available
          ? (() => {
              // 反向关系判断要看两侧方向：利率上行+金跌、或利率下行+金涨 = 成立；
              // 同向（利率下行+金跌）就是背离，不能说成「缓和」。
              const goldUp = numFromDisplay(gold.change) > 0;
              const consistent = (dir === "上行" && !goldUp) || (dir === "下行" && goldUp);
              return `黄金 ${gold.current}（${gold.change}），` +
                (consistent ? "实际利率与贵金属的反向关系成立" : "但金价与利率同向，反向关系本期背离，不能据此归因") + "。";
            })()
          : "")
      );
    }
  }
  if (dxy?.available) {
    out.push(`DXY ${dxy.current}（${dxy.change}）；美元属市场结果，跨境融资条件仍需基差等独立验证。`);
  }

  const cpi = macroRows.find((r) => r.label.startsWith("CPI"));
  const pce = macroRows.find((r) => r.label.startsWith("PCE"));
  if (cpi?.available || pce?.available) {
    const cpiMissing = !cpi?.current || /—/.test(String(cpi.current));
    out.push(
      `美国通胀：CPI ${cpi?.current ?? "—"}（${cpi?.period ?? "—"}）、PCE ${pce?.current ?? "—"}（${pce?.period ?? "—"}）。` +
      (cpiMissing ? "本期 CPI 同比未发布（BLS 说明 2025 年 10 月缺少基期，多数序列无法计算同比），只能用环比判断，不能据此说同比回落。" : "") +
      "环比与同比口径不同，不能用单个月份确认趋势反转。"
    );
  }

  const pmi = cnRows.find((r) => r.label.startsWith("官方 PMI"));
  const fai = cnRows.find((r) => r.label.startsWith("固定资产"));
  const ind = cnRows.find((r) => r.label.startsWith("工业增加值"));
  if (pmi?.available) {
    const v = Number(pmi.current.split("/")[0]);
    const below = Number.isFinite(v) && v < 50;
    out.push(
      `中国：PMI ${pmi.current}（${pmi.period}）${below ? "跌破荣枯线" : "在扩张区"}；` +
      (ind?.available && fai?.available
        ? `工业 ${ind.current} 与固投 ${fai.current} 的背离仍在，生产端与投资端不同步。`
        : "投资与生产的交叉验证需等下期数据。")
    );
  }

  const cb = snapshot?.cbPolicy?.summary;
  if (cb?.withDecision) {
    out.push(
      `全球央行边际：${cb.tightening ? `${cb.tightening} 家加息、` : ""}${cb.easing ? `${cb.easing} 家降息、` : ""}${cb.holding} 家维持。` +
      "只记录最近一次决议结果，不做预测。"
    );
  }
  return out.slice(0, 4);
}

/**
 * buildWeeklyBrief({ current, previous, generatedAt })
 * current/previous 为两份快照 JSON（previous 可为 null）
 */
/** 两个日期是否属于同一周报周期（±3 天容差） */
function sameWeeklyCycle(a, b) {
  const t1 = Date.parse(String(a) + "T00:00:00Z");
  const t2 = Date.parse(String(b) + "T00:00:00Z");
  return Number.isFinite(t1) && Number.isFinite(t2) && Math.abs(t1 - t2) <= 3 * 86_400_000;
}

/**
 * 本季度累计命中（v1 趋势 / v2 水平分位）。
 * 注意：复盘在周报之后生成，传入的 verdictReview 是「上一期」的，所以要带 generatedAt 一起展示。
 */
function quarterTally(verdictReview, asOf) {
  if (!verdictReview?.samples?.length) return null;
  const d = new Date(asOf + "T00:00:00Z");
  if (!Number.isFinite(d.getTime())) return null;
  const q = Math.floor(d.getUTCMonth() / 3) + 1;
  const start = `${d.getUTCFullYear()}-${String((q - 1) * 3 + 1).padStart(2, "0")}-01`;
  const rows = verdictReview.samples.filter((x) => String(x.date) >= start);
  if (!rows.length) return { quarter: `${d.getUTCFullYear()}Q${q}`, v1: null, v2: null, reviewedAt: verdictReview.generatedAt ?? null };
  const v1Rows = rows.flatMap((x) => x.rows ?? []);
  const v2Rows = v1Rows.filter((r) => r.labHit != null);
  return {
    quarter: `${d.getUTCFullYear()}Q${q}`,
    v1: { hits: v1Rows.filter((r) => r.hit).length, total: v1Rows.length },
    v2: { hits: v2Rows.filter((r) => r.labHit).length, total: v2Rows.length },
    reviewedAt: verdictReview.generatedAt ?? null,
  };
}

export function buildWeeklyBrief({ current, previous, external = null, verdictReview = null, generatedAt = new Date().toISOString() }) {
  const asOf = String(current?.asOf ?? "").slice(0, 10);
  // history 快照有两种包装：{asOf,...} 或 {date, snapshot:{asOf,...}}，统一取内层
  const prev = previous ? (previous.snapshot ?? previous) : null;
  const prevAsOf = prev ? String(prev.asOf ?? prev.date ?? "").slice(0, 10) : null;

  const curMacro = (current?.macroPulse ?? []).flatMap((g) => (g.metrics ?? []).map((m) => ({ ...m, _g: g.id })));
  const prevMacro = (prev?.macroPulse ?? []).flatMap((g) => (g.metrics ?? []).map((m) => ({ ...m, _g: g.id })));
  const macroIdx = indexBy(curMacro);
  const prevMacroIdx = indexBy(prevMacro);

  const curInd = indexBy([...(current?.indicators ?? []), ...(current?.marketGroups ?? []).flatMap((g) => g.instruments ?? [])]);
  const prevInd = indexBy([...(prev?.indicators ?? []), ...(prev?.marketGroups ?? []).flatMap((g) => g.instruments ?? [])]);

  const curCn = indexBy(current?.chinaMacro?.metrics ?? []);
  const prevCn = indexBy(prev?.chinaMacro?.metrics ?? []);

  const macroRows = MACRO_FIELDS.map(([id, label]) => rowOf(macroIdx[id], prevMacroIdx[id], label));
  const marketRows = MARKET_FIELDS.map(([id, label, unit]) => rowOf(curInd[id], prevInd[id], label, unit));
  const cnRows = CN_FIELDS.map(([id, label]) => rowOf(curCn[id], prevCn[id], label));

  const events = (current?.events ?? [])
    .filter((e) => Date.parse(e.time) > Date.parse(generatedAt))
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time))
    .slice(0, 3)
    .map((e) => ({ name: e.name, time: e.time, basis: e.basis }));

  return {
    asOf,
    previousAsOf: prevAsOf,
    generatedAt,
    title: `观澜宏观周报｜${asOf}`,
    core: coreJudgements({ macroRows, cnRows, marketRows, snapshot: current }),
    macroRows,
    cnRows,
    marketRows,
    centralBanks: current?.cbPolicy ?? null,
    events,
    invalidation: (current?.validationRules ?? []).map((r) => ({
      name: r.name,
      operator: r.operator,
      threshold: r.threshold,
      unit: r.unit,
    })),
    health: current?.dataHealth?.counts ?? null,
    chinaMetricsCount: (current?.chinaMacro?.metrics ?? []).length,
    notWired: (current?.chinaMacro?.failures ?? []).slice(),
    // 审计 P1-8：资产方向拆出「已发生 / 解释变量 / 检验期限」，与当期表现分开呈现
    assets: Object.entries(current?.assetDirections ?? {}).map(([key, v]) => ({
      key,
      name: { gold: "黄金", silver: "白银", oil: "原油", stocks: "股票", bonds: "债券", usd: "美元" }[key] ?? key,
      direction: v?.direction ?? "—",
      realized: v?.realized ?? null,
      drivers: Array.isArray(v?.drivers) ? v.drivers : [],
      horizon: v?.horizon ?? null,
    })),
    stageViews: current?.stageViews ?? null,
    pmiDetail: current?.chinaMacro?.pmiDetail ?? null,
    quarterTally: quarterTally(verdictReview, asOf),
    recall: recallPreviousJudgement({ prevBrief: previous?.weeklyBrief ?? previous?.snapshot?.weeklyBrief, current }),
    // 美国流动性与 RMP 触发条件（观察层，不进六维评分）
    usLiquidity: (() => {
      const items = current?.indicators ?? [];
      const pick = (id) => items.find((x) => x.id === id);
      const w = pick("walcl"), r = pick("reserves"), t = pick("tga"), rp = pick("rrp"), so = pick("sofrIorb");
      return {
        rows: [
          ["WALCL 总资产", w?.displayValue ?? "—", w?.change ?? "—"],
          ["准备金", r?.displayValue ?? "—", r?.change ?? "—"],
          ["TGA", t?.displayValue ?? "—", t?.change ?? "—"],
          ["ON RRP", rp?.displayValue ?? "—", rp?.change ?? "—"],
          ["SOFR−IORB", so?.displayValue ?? "—", so?.change ?? "—"],
        ],
        rmp: buildRmpTrigger(items),
      };
    })(),
    // 站外补充只在「同一周报周期」内生效：录入按周日锚定，而管线可能在周一才补跑，
    // 所以用 ±3 天容差判定同周；超过容差说明本周没人补，不能拿上期事件充数。
    external: external && sameWeeklyCycle(external.period, asOf)
      ? { items: external.items ?? [], transmission: external.transmission ?? "", gaps: external.gaps ?? [], compiledAt: external.compiledAt ?? null }
      : null,
    externalSkipped: external && !sameWeeklyCycle(external.period, asOf)
      ? { recordedPeriod: String(external.period) }
      : null,
  };
}

function mdTable(headers, rows) {
  if (!rows.length) return "";
  const head = `| ${headers.join(" | ")} |`;
  const sep = `|${headers.map(() => "---").join("|")}|`;
  const body = rows.map((r) => `| ${r.join(" | ")} |`).join("\n");
  return `${head}\n${sep}\n${body}`;
}

/**
 * 上期判断回收：把上一期的核心判断原文取出来，与本期读数对照。
 *
 * 只做「能机械核对」的判定，不做语义推断：
 *   - 上期句子里出现方向词（上行/下行/上涨/下跌/走弱/走强）且能映射到站内指标 → 判延续或反转
 *   - 映射不到、或本期读数没更新 → 明确写「无法自动判定」
 * 这与方法论里的警告一致：不能把「页面刷新了」读成「多了一条证据」。
 */
const RECALL_MAP = [
  { tag: "利率", ids: ["ust2", "ust10"], label: "美债 2Y/10Y" },
  { tag: "黄金", ids: ["gold"], label: "黄金" },
  { tag: "白银", ids: ["silver"], label: "白银" },
  { tag: "美元", ids: ["dxy"], label: "DXY" },
  { tag: "DXY", ids: ["dxy"], label: "DXY" },
  { tag: "原油", ids: ["brent"], label: "Brent" },
  { tag: "PMI", ids: ["cnPmiMfg"], label: "中国官方 PMI" },
  { tag: "工业", ids: ["cnIndustry"], label: "中国工业增加值" },
  { tag: "消费", ids: ["cnRetail"], label: "中国社零" },
  { tag: "CPI", ids: ["cpi"], label: "美国 CPI" },
  { tag: "PCE", ids: ["pce"], label: "美国 PCE" },
];

const UP_WORDS = /上行|上涨|走强|走高|反弹|涨/;
const DOWN_WORDS = /下行|下跌|走弱|走低|回落|跌/;

const NEGATION = /不能|并非|不是|不宜|未发布|未公布|无法|难以|缺少/;

function directionWord(text) {
  // 否定语境里的方向词不算方向。例：「不能据此说同比回落」里的「回落」是否定用法，
  // 若照字面判为看空，会把「拒绝推断」误读成「看空判断」，进而产出一个假的反转。
  if (NEGATION.test(text)) return 0;
  // 先看是否明确「上行/下行」这类成对表述，避免「跌」与「回落」重复计数
  if (UP_WORDS.test(text) && !DOWN_WORDS.test(text)) return 1;
  if (DOWN_WORDS.test(text) && !UP_WORDS.test(text)) return -1;
  return 0;
}

export function recallPreviousJudgement({ prevBrief, current }) {
  if (!prevBrief?.core?.length) return null;
  // 指标散落在四个地方：顶层 indicators、marketGroups、中国宏观、宏观脉冲。
  // 只查 indicators 会把 DXY、黄金、CPI 全判成「缺失」（实际是查错了地方）。
  const pools = [
    current?.indicators ?? [],
    (current?.marketGroups ?? []).flatMap((g) => g.instruments ?? []),
    current?.chinaMacro?.metrics ?? [],
    (current?.macroPulse ?? []).flatMap((g) => g.metrics ?? []),
  ];
  const find = (id) => pools.map((pool) => pool.find((x) => x.id === id)).find(Boolean);

  const rows = prevBrief.core.map((text) => {
    const hit = RECALL_MAP.find((m) => text.includes(m.tag));
    if (!hit) {
      return { text, target: null, now: null, verdict: "无法自动判定", reason: "上期句子没有可映射到站内指标的变量" };
    }
    const got = hit.ids.map((id) => find(id)).filter(Boolean);
    if (!got.length) {
      return { text, target: hit.label, now: null, verdict: "无法自动判定", reason: "本期该指标缺失" };
    }
    const prevDir = directionWord(text);
    if (prevDir === 0) {
      return {
        text, target: hit.label,
        now: got.map((x) => `${x.name ?? x.id} ${x.displayValue}`).join("、"),
        verdict: "无法自动判定",
        reason: "上期句子未含明确方向词（或同时出现涨跌），只列本期读数",
      };
    }
    // 本期方向：用 pctChange（价格类）或 change 符号（利率类）
    const dirs = got.map((x) => {
      const pct = Number(x.pctChange);
      if (Number.isFinite(pct) && pct !== 0) return Math.sign(pct);
      const ch = String(x.change ?? "");
      const m = ch.match(/-?\d+(\.\d+)?/);
      if (m) {
        const v = Number(m[0]);
        if (v !== 0) return Math.sign(v);
      }
      return 0;
    });
    const nowDir = dirs.find((d) => d !== 0) ?? 0;
    if (nowDir === 0) {
      return {
        text, target: hit.label,
        now: got.map((x) => `${x.name ?? x.id} ${x.displayValue}`).join("、"),
        // 上期自己就说「分化 / 持平」，本期也没动 —— 这是「未变化」，不是「判不出来」
        verdict: prevDir === 0 ? "持平" : "无法自动判定",
        reason: prevDir === 0 ? "上期即无明确方向，本期读数未变" : "本期读数与上期持平，方向未确认",
      };
    }
    return {
      text,
      target: hit.label,
      now: got.map((x) => `${x.name ?? x.id} ${x.displayValue}（${x.change}）`).join("、"),
      verdict: nowDir === prevDir ? "延续" : "反转",
      reason: nowDir === prevDir ? "本期方向与上期一致" : "本期方向与上期相反",
    };
  });

  return {
    previousAsOf: prevBrief.asOf ?? null,
    generatedAt: prevBrief.generatedAt ?? null,
    rows,
    summary: {
      total: rows.length,
      continued: rows.filter((r) => r.verdict === "延续").length,
      reversed: rows.filter((r) => r.verdict === "反转").length,
      flat: rows.filter((r) => r.verdict === "持平").length,
      undetermined: rows.filter((r) => r.verdict === "无法自动判定").length,
    },
  };
}

/** 渲染为 Markdown（用于存档与阅读） */
export function renderWeeklyMarkdown(brief) {
  const L = [];
  L.push(`# ${brief.title}`);
  L.push("");
  L.push(`> 数据截至 ${brief.asOf}；与上一期${brief.previousAsOf ? `（${brief.previousAsOf}）` : "（无）"}逐项对比。生成时间 ${brief.generatedAt}。`);
  L.push(`> 本报告只描述已发布读数与变化，不做预测；未接入的数据一律显式标注，不从研报或推算补齐。`);
  L.push("");
  L.push("## 1. 本周核心判断");
  L.push("");
  brief.core.forEach((c, i) => L.push(`${i + 1}. ${c}`));
  L.push("");

  L.push("## 2. 六变量与宏观数据变化");
  L.push("");
  L.push(mdTable(
    ["指标", "观察期", "本期值", "上期值", "变化"],
    brief.macroRows.map((r) => [r.label, r.period, r.current, r.previous, r.change])
  ));
  L.push("");

  L.push("## 3. 中国宏观与流动性");
  L.push("");
  L.push(mdTable(
    ["指标", "观察期", "本期值", "上期值", "变化"],
    brief.cnRows.map((r) => [r.label, r.period, r.current, r.previous, r.unchanged ? "与上期相同（沿用上期判断）" : r.change])
  ));
  L.push("");
  if (brief.cnRows.some((r) => r.unchanged)) {
    L.push("注：标注「与上期相同」的项本期无新发布，不构成本周新增证据，不得据此推断本周变化。");
    L.push("");
  }
  if (brief.pmiDetail?.derived) {
    const d = brief.pmiDetail.derived;
    L.push(`PMI 派生（${brief.pmiDetail.period}）：供需缺口 ${d.gap}pct（${d.gapRead}）、价格剪刀差 ${d.priceScissors}pct、大中小落差 ${d.sizeSpread}pct；低于 50 的分项 ${d.below50.length} 项。`);
    L.push("");
  }

  if (brief.centralBanks) {
    L.push("## 4. 全球央行政策边际");
    L.push("");
    L.push(mdTable(
      ["央行", "最近决议日", "结果", "票型", "FRED 校验"],
      brief.centralBanks.banks.map((b) => [
        b.name,
        b.lastDecision?.date ?? "—",
        b.lastDecision ? `${b.lastDecision.decision}（${b.lastDecision.rate}）` : "—",
        b.lastDecision?.vote ?? "—",
        b.fredRate ? `${b.fredRate.value}%` : "无序列",
      ])
    ));
    L.push("");
    L.push("决议文本为人工核验录入，仅描述最近一次结果，不预测下一次。");
    L.push("");
  }

  L.push("## 5. 重点市场周度表现");
  L.push("");
  L.push(mdTable(
    ["品种", "观察期", "本期值", "上期值", "变化"],
    brief.marketRows.map((r) => [r.label, r.period, r.current, r.previous, r.change])
  ));
  L.push("");
  L.push("市场只列站内实际跟踪品种；国内商品（AU/SC/RU/P/JM/EC）属期货工作站，不在此重复。");
  L.push("");

  if (brief.usLiquidity) {
    L.push("### 美国流动性与 RMP 触发条件");
    L.push("");
    L.push(mdTable(["指标", "读数", "变化"], brief.usLiquidity.rows.map((r) => [r[0], r[1], r[2]])));
    L.push("");
    if (brief.usLiquidity.rmp) {
      L.push(brief.usLiquidity.rmp.text);
      L.push("");
    }
  }

  if (brief.assets?.length) {
    L.push("### 资产方向与检验期限");
    L.push("");
    L.push("已发生收益只用于复盘，不作为方向判断的依据。判定列的检验期限为 5 个快照，与复盘的验收窗口一致。");
    L.push("");
    L.push(mdTable(
      ["资产", "已发生（窗口）", "解释变量", "判定与期限"],
      brief.assets.map((a) => [a.name ?? a.key, a.realized ?? "—", a.drivers.join("；") || "—", `${a.direction}${a.horizon ? "（" + a.horizon + "）" : ""}`])
    ));
    L.push("");
  }

  if (brief.external) {
    L.push("## 5b. 站外补充：能源与航运地缘");
    L.push("");
    L.push(mdTable(
      ["主题", "判断", "证据", "反向证据"],
      brief.external.items.map((x) => [x.topic, `${x.stance}（${x.confidence}）`, x.evidence, x.counter || "—"])
    ));
    L.push("");
    if (brief.external.transmission) {
      L.push(`传导：${brief.external.transmission}`);
      L.push("");
    }
    if (brief.external.gaps?.length) {
      L.push(`未取得的证据：${brief.external.gaps.join("、")}。`);
      L.push("");
    }
    L.push("本节为站外检索录入（人工核验层），不属于站内数据；只记录已报道事实，不做断供量或运价的量化推断。");
    L.push("");
  } else if (brief.externalSkipped) {
    L.push("## 5b. 站外补充：能源与航运地缘");
    L.push("");
    L.push(`本期未补充：站外录入的期间为 ${brief.externalSkipped.recordedPeriod}，与本期 ${brief.asOf} 不一致；不用上期事件充当本周。地缘与航运流量不在站内数据范围内。`);
    L.push("");
  }

  if (brief.quarterTally && (brief.quarterTally.v1 || brief.quarterTally.v2)) {
    const t = brief.quarterTally;
    const pct = (h, n) => (n ? `${Math.round((h / n) * 1000) / 10}%（n=${n}）` : "—");
    L.push(`本季度（${t.quarter}）方向命中：v1 趋势 ${pct(t.v1?.hits, t.v1?.total)} / v2 水平分位 ${pct(t.v2?.hits, t.v2?.total)}` +
      `。数据截至 ${String(t.reviewedAt ?? "—").slice(0, 10)} 的复盘（复盘在周报之后生成，滞后一期）。`);
    L.push("");
  }

  L.push("## 6. 下周验证与失效条件");
  L.push("");
  if (brief.events.length) {
    brief.events.forEach((e, i) => {
      L.push(`${i + 1}. **${e.name}** · ${e.time.slice(0, 10)}（${e.basis === "official" ? "官方日程" : "按节奏推算"}）。`);
    });
  } else {
    L.push("事件日历待补充。");
  }
  L.push("");
  if (brief.invalidation.length) {
    L.push("失效条件（反证阈值）：" + brief.invalidation.map((r) => `${r.name} ${r.operator}${r.threshold}${r.unit || ""}`).join("；") + "。");
  }
  L.push("");

  if (brief.recall) {
    L.push("## 6b. 上期判断回收");
    L.push("");
    const rs = brief.recall.summary;
    L.push(`上期（${brief.recall.previousAsOf ?? "—"}）共 ${rs.total} 条核心判断：` +
      `延续 ${rs.continued}、反转 ${rs.reversed}、持平 ${rs.flat}、无法自动判定 ${rs.undetermined}。`);
    if (rs.continued === 0 && rs.reversed === 0) {
      L.push("");
      L.push("**诊断**：本期没有任何一条判断可被判定为延续或反转。这说明上期判断的表述是「描述当期状态」，" +
        "不是「可验证的假设」——它没有方向、没有验证条件，因此无法回收。要真正做判断回收，" +
        "需要先有带验证条件的假设层（见 docs/ 中的协同方法论评估）。");
    }
    L.push("");
    L.push(mdTable(
      ["上期判断", "本期读数", "判定", "说明"],
      brief.recall.rows.map((r) => [
        r.text.length > 60 ? r.text.slice(0, 60) + "…" : r.text,
        r.now ?? "—",
        r.verdict,
        r.reason,
      ])
    ));
    L.push("");
    L.push("说明：只核对能机械映射到站内指标的方向词；映射不到的一律标「无法自动判定」，不做事后合理化。");
    L.push("");
  }

  L.push("## 7. 数据健康与缺口");
  L.push("");
  if (brief.health) {
    L.push("数据健康：" + Object.entries(brief.health).map(([k, v]) => `${k} ${v}`).join(" / ") + "。");
  }
  if (brief.notWired.length) L.push("本期未接入或失败：" + brief.notWired.join("、") + "。");
  L.push("LPR 与 OMO 净投放仍未接入（中国货币网接口未打通）；地缘事件与航运流量不在站内数据范围内。");
  return L.join("\n");
}
