"use client";

import { useState, useEffect } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BookOpen,
  ChevronRight,
  Clock3,
  ExternalLink,
  Gauge,
  History,
  Landmark,
  Layers3,
  LineChart as LineChartIcon,
  Scale,
  ShieldAlert,
  X,
} from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { assessSnapshot, evaluateRules } from "../scripts/snapshot-health.mjs";
import registry from "../config/data-sources.json";
import type {
  DashboardSnapshot,
  HistoryEntry,
  IndicatorRecord,
  MacroPulseMetric,
  MarketInstrument,
} from "./types";

type VariableId = "growth" | "inflation" | "monetary" | "fiscal" | "liquidity" | "dollar";
type Tab = "overview" | VariableId | "review";
type HistoricalSnapshot = {
  date: string;
  mainConflict: string;
  confidence: string;
  relativeChange: string;
  directionChange: string;
  thresholds: string[];
};
type Evidence = {
  id: string;
  name: string;
  value: string;
  change: string;
  date: string;
  interpretation: string;
  status?: string;
  source?: { label: string; url: string };
  indicator?: IndicatorRecord;
};
type VariableDefinition = {
  id: VariableId;
  no: string;
  name: string;
  en: string;
  question: string;
  state: string;
  summary: string;
  sensitiveAssets: string;
  transmission: string;
  watch: string;
  evidence: Evidence[];
};

const chartGrid = "#d9dcd8";
const chartAxis = "#747a77";
const chartTooltip = { background: "#fffefb", border: "1px solid #cfd3cf", borderRadius: 3 };

function deltaClass(value: string) {
  const normalized = value.trim();
  if (/^[+↑]/.test(normalized) || /上涨|上行|扩大|走强/.test(normalized)) return "positive";
  if (/^[-−↓]/.test(normalized) || /下跌|下行|收窄|走弱/.test(normalized)) return "negative";
  return "neutral";
}

function StatusPill({ status }: { status?: string }) {
  if (!status) return null;
  return <span className={`status-pill status-${status}`}>{status === "missing" ? "未读取" : status === "stale" ? "滞后" : "已更新"}</span>;
}

function SectionTitle({ icon, title, note }: { icon: React.ReactNode; title: string; note?: string }) {
  return <div className="section-title"><span>{icon}{title}</span>{note && <small>{note}</small>}</div>;
}

function Delta({ value, text }: { value: number | null; text: string }) {
  const positive = (value ?? 0) > 0;
  const negative = (value ?? 0) < 0;
  const Icon = positive ? ArrowUpRight : negative ? ArrowDownRight : ChevronRight;
  return <span className={`market-change ${positive ? "positive" : negative ? "negative" : "neutral"}`}><Icon size={14} />{text}</span>;
}

/**
 * Daily move plus the weekly (5 sessions) and monthly (20 sessions) views.
 * Macro moves are slow, so the horizon columns carry the actual signal; a
 * missing horizon means the source publishes no usable history, not zero.
 */
function HorizonMoves({ item, compact = false }: { item: MarketInstrument; compact?: boolean }) {
  const rows = [
    { label: "日", value: item.pctChange, text: item.change },
    { label: "周", value: item.pctChange5d, text: item.change5d },
    { label: "月", value: item.pctChange20d, text: item.change20d },
  ];
  return (
    <span className={`horizon-moves${compact ? " compact" : ""}`}>
      {rows.map((row) => (
        <span className="horizon-item" key={row.label}>
          <i>{row.label}</i>
          <Delta value={row.value} text={row.text ?? "—"} />
        </span>
      ))}
    </span>
  );
}

function IndicatorDrawer({ indicator, snapshot, onClose }: { indicator: IndicatorRecord; snapshot: DashboardSnapshot; onClose: () => void }) {
  const insight = snapshot.insights.find((item) => item.indicatorId === indicator.id);
  return (
    <div className="drawer-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <aside className="indicator-drawer" role="dialog" aria-modal="true" aria-labelledby="indicator-title">
        <div className="drawer-head">
          <div><p className="eyebrow">指标解释卡 · INDICATOR NOTE</p><h2 id="indicator-title">{indicator.name}</h2></div>
          <button className="icon-button" onClick={onClose} aria-label="关闭指标解释卡" title="关闭"><X size={18} /></button>
        </div>
        <div className="drawer-value"><strong>{indicator.displayValue}</strong><span className={deltaClass(indicator.change)}>{indicator.change}</span></div>
        <div className="meta-row"><span>{indicator.frequency}</span><span>{indicator.dataDate}</span><span>{indicator.lag}</span><span>置信度 {indicator.confidence}</span></div>
        {insight ? (
          <dl className="insight-list">
            <div><dt>事实</dt><dd>{insight.fact}</dd></div><div><dt>主体</dt><dd>{insight.actor}</dd></div>
            <div><dt>冲击类型</dt><dd>{insight.shockType}</dd></div><div><dt>时间范围</dt><dd>{insight.horizon}</dd></div>
            <div><dt>政策反应</dt><dd>{insight.policyResponse}</dd></div><div><dt>已有定价</dt><dd>{insight.pricing}</dd></div>
            <div><dt>资产传导</dt><dd>{insight.transmission}</dd></div><div><dt>支持证据</dt><dd>{insight.support}</dd></div>
            <div><dt>反向证据</dt><dd>{insight.counterEvidence}</dd></div><div className="conclusion"><dt>当前结论</dt><dd>{insight.conclusion}</dd></div>
            <div className="validation"><dt>验证条件</dt><dd>{insight.validation}</dd></div><div className="invalidation"><dt>失效条件</dt><dd>{insight.invalidation}</dd></div>
          </dl>
        ) : <p className="empty-note">该指标当前只提供数据元信息。</p>}
        <a className="source-link" href={indicator.source.url} target="_blank" rel="noreferrer">{indicator.source.label}<ExternalLink size={14} /></a>
      </aside>
    </div>
  );
}

function makeDefinitions(snapshot: DashboardSnapshot): VariableDefinition[] {
  const indicator = (id: string) => snapshot.indicators.find((item) => item.id === id);
  const instrument = (id: string) => snapshot.marketGroups.flatMap((group) => group.instruments).find((item) => item.id === id);
  const pulse = (id: string) => snapshot.macroPulse.find((group) => group.id === id);
  const fromIndicator = (id: string, interpretation: string): Evidence | null => {
    const item = indicator(id);
    return item ? { id: item.id, name: item.name, value: item.displayValue, change: item.change, date: item.dataDate, interpretation, status: item.status, source: item.source, indicator: item } : null;
  };
  const fromInstrument = (id: string): Evidence | null => {
    const item = instrument(id);
    return item ? { id: item.id, name: item.name, value: item.displayValue, change: item.change, date: item.dataDate, interpretation: item.interpretation, status: item.status, source: item.source } : null;
  };
  const fromMacro = (item: MacroPulseMetric): Evidence => ({ id: item.id, name: item.name, value: item.displayValue, change: item.change, date: item.dataDate, interpretation: item.interpretation, status:item.status, source: item.source });
  const compact = (items: Array<Evidence | null>) => items.filter(Boolean) as Evidence[];
  const growth = pulse("growth");
  const employment = pulse("employment");
  const inflation = pulse("inflation");
  const dxy = instrument("dxy");
  const ust2 = instrument("ust2");

  return [
    {
      id: "growth", no: "01", name: "增长", en: "GROWTH", question: "需求与就业是在扩张、减速，还是走向衰退？",
      state: growth?.conclusion ?? "等待增长数据", summary: `${growth?.conclusion ?? "增长信号未读取"}；${employment?.conclusion ?? "就业信号未读取"}。`,
      sensitiveAssets: "股票、信用、周期商品", transmission: "增长上修通常改善盈利与工业需求；若同时推高实际利率，长久期资产可能反而承压。",
      watch: "优先看GDPNow、ISM与全球制造业PMI是否同向，再用非农、失业率和JOLTS确认劳动力需求。",
      evidence: [...(growth?.metrics ?? []).map(fromMacro), ...(employment?.metrics ?? []).map(fromMacro)],
    },
    {
      id: "inflation", no: "02", name: "通胀", en: "INFLATION", question: "价格压力来自需求、工资，还是供给冲击？",
      state: inflation?.conclusion ?? "等待通胀数据", summary: inflation?.conclusion ?? "通胀信号未读取。",
      sensitiveAssets: "美联储、国债、黄金", transmission: "通胀上修会抬高政策利率或通胀补偿；黄金方向取决于名义通胀能否跑赢实际利率和美元。",
      watch: "区分CPI与核心PCE；用EIA柴油价验证运输和商品成本，再用10Y Breakeven判断市场是否相信通胀会持续。",
      evidence: compact([...(inflation?.metrics ?? []).map(fromMacro), fromIndicator("breakeven10", "市场长期通胀补偿，避免把单月CPI直接外推为长期趋势。")]),
    },
    {
      id: "monetary", no: "03", name: "货币政策", en: "MONETARY POLICY", question: "政策利率路径与实际限制程度如何变化？",
      state: `${ust2?.change ?? "未读取"}，政策预期${(ust2?.pctChange ?? 0) > 0 ? "边际收紧" : "边际缓和"}`,
      summary: `2Y ${ust2?.change ?? "未读取"}至${ust2?.displayValue ?? "未读取"}；以2Y、3M SOFR与预测市场共同判断政策路径，不再另设FOMC分析入口。`,
      sensitiveAssets: "2Y国债、美元", transmission: "政策预期先影响短端和美元，再通过实际利率、信用与估值传导到黄金和权益。",
      watch: "观察2Y、3M SOFR隐含利率与Investing.com是否同向，分歧本身就是政策不确定性。",
      evidence: compact([fromInstrument("ust2"), fromInstrument("sofr3m"), fromIndicator("tips10", "实际利率衡量政策与增长共同形成的真实贴现约束。")]),
    },
    {
      id: "fiscal", no: "04", name: "财政 / 供给", en: "FISCAL / SUPPLY", question: "财政赤字与国债供给是否抬高期限溢价？",
      state: "长端供给与承接待验证", summary: `TGA ${indicator("tga")?.displayValue ?? "未读取"}；长端利率不能直接归因于境外卖盘，需用拍卖尾部、期限溢价、回购压力与发行指引交叉验证。`,
      sensitiveAssets: "10Y、30Y国债", transmission: "财政扩张可托底增长，也会增加久期供给；若拍卖走弱和期限溢价上行，长端利率压力更直接。",
      watch: "先看长债拍卖尾部、10Y期限溢价与回购压力；再核对QRA是否提高中长债发行。TIC仅作持仓线索，不作最终持有人结论。",
      evidence: compact([
        fromIndicator("tga", "财政部现金账户变化影响短期净流动性，也反映融资与支出节奏。"),
        fromInstrument("ust10"), fromIndicator("ust30", "30Y对久期供给与期限溢价最敏感。"),
        ...snapshot.treasuryObservations.map((item) => ({ id:item.id, name:item.name, value:item.displayValue, change:item.change, date:item.dataDate, interpretation:item.interpretation, status:item.status, source:item.source })),
      ]),
    },
    {
      id: "liquidity", no: "05", name: "流动性 / 杠杆", en: "LIQUIDITY / LEVERAGE", question: "资金数量、融资价格与杠杆压力是否同步恶化？",
      state: snapshot.liquiditySummary.state, summary: snapshot.liquiditySummary.interpretation,
      sensitiveAssets: "国债、股票、信用", transmission: "准备金决定底座，SOFR-IORB观察资金价格；CCC与BBB OAS的绝对水平及其利差、VIX与MOVE确认是否已转为信用收缩或去杠杆。",
      watch: snapshot.liquiditySummary.watch,
      evidence: compact([
        fromIndicator("walcl", "美联储基础货币供给的周频底座。"), fromIndicator("reserves", "银行体系可用准备金。"),
        fromIndicator("rrp", "货币基金停泊在美联储的流动性缓冲。"), fromIndicator("sofrIorb", "隔夜融资相对准备金利率的压力。"),
        fromIndicator("proxy", "广义金融条件相对政策利率的松紧。"), fromIndicator("hy", "企业信用风险溢价。"),
        fromIndicator("cccOas", "最低评级垃圾债风险溢价；上升表示违约或流动性补偿增加。"),
        fromIndicator("bbbOas", "投资级信用的基础风险溢价；若与CCC同时扩大，更接近广泛信用收缩。"),
        fromIndicator("cccBbbOas", "CCC减BBB的信用分层差；扩大表示风险开始向低质量债集中，但需BBB同步走阔才升级为系统性压力。"),
        fromIndicator("vix", "权益波动与风险偏好。"), fromIndicator("move", "债券波动与利率去杠杆风险。"),
      ]),
    },
    {
      id: "dollar", no: "06", name: "全球美元", en: "GLOBAL DOLLAR", question: "美元与跨境融资条件是在收紧还是缓和？",
      state: `DXY ${dxy?.change ?? "未读取"}`, summary: `DXY ${dxy?.change ?? "未读取"}至${dxy?.displayValue ?? "未读取"}；同时观察USDJPY与USDCNH，跨币种基差尚未接入。`,
      sensitiveAssets: "外汇、新兴市场、黄金", transmission: "美元走强会收紧离岸美元条件，并通过套息、外债和商品计价压制新兴市场与贵金属。",
      watch: "美元指数只说明价格方向；需要USDJPY、USDCNH与跨币种基差共同确认全球美元压力。",
      evidence: compact([
        fromInstrument("dxy"), fromInstrument("usdjpy"), fromInstrument("usdcnh"),
        { id: "xccy", name: "跨币种基差", value: "未接入", change: "--", date: "--", interpretation: "用于确认离岸美元融资溢价；缺失时不以DXY替代。", status: "missing" },
      ]),
    },
  ];
}

function OverviewView({ snapshot, definitions, openVariable }: { snapshot: DashboardSnapshot; definitions: VariableDefinition[]; openVariable: (id: VariableId) => void }) {
  const outputGroups = snapshot.marketGroups.filter((group) => ["stocks", "commodities"].includes(group.id));
  return (
    <div className="view-stack six-overview">
      <section className="thesis-panel">
        <div className="thesis-index"><span>00</span><p>SIX-VARIABLE REGIME</p></div>
        <div className="thesis-copy"><div><p className="eyebrow">当前主要矛盾</p><h1>{snapshot.mainConflict}</h1></div><div><p>{snapshot.summary}</p><div className="regime-line"><span className="pulse" />{snapshot.regime}</div></div></div>
      </section>

      <section className="variable-matrix" aria-labelledby="variable-matrix-title">
        <div className="matrix-heading"><div><p className="eyebrow">MACRO STATE MAP</p><h2 id="variable-matrix-title">宏观六变量</h2></div><p>先判断状态变量，再看传导和资产结果。每个指标只保留一个分析归属。</p></div>
        <div className="matrix-columns"><span>状态变量</span><span>当前状态与重点数据</span><span>最敏感资产</span></div>
        {definitions.map((item) => (
          <button className="variable-row" key={item.id} onClick={() => openVariable(item.id)}>
            <span className="variable-name"><i>{item.no}</i><strong>{item.name}</strong><small>{item.en}</small></span>
            <span className="variable-state"><strong>{item.state}</strong><small>{item.evidence.slice(0, 3).map((metric) => `${metric.name} ${metric.value}`).join(" · ")}</small></span>
            <span className="variable-assets"><strong>{item.sensitiveAssets}</strong><ChevronRight size={18} /></span>
          </button>
        ))}
      </section>

      <section className="relation-band">
        <SectionTitle icon={<Scale size={17} />} title="跨变量冲突" note="不把单一数据直接翻译成交易方向" />
        <div className="relation-grid">{snapshot.crossAssetRelations.map((item) => <article key={item.title}><h3>{item.title}</h3><p>{item.evidence}</p><small>{item.implication}</small></article>)}</div>
      </section>

      <section className="market-board result-layer">
        <SectionTitle icon={<Activity size={17} />} title="市场结果层" note="利率和汇率已归入六变量页，此处只保留权益与商品结果" />
        <div className="market-groups">{outputGroups.map((group) => <section className={`market-group market-${group.id}`} key={group.id}><h2>{group.name}</h2><div className="market-rows">{group.instruments.map((item) => <article className="market-row" key={item.id}><div className="market-identity"><strong>{item.name}</strong><small>{item.symbol} · {item.dataDate}</small></div><div className="market-quote"><strong>{item.displayValue}</strong><HorizonMoves item={item} /></div><p>{item.interpretation}</p>{item.opportunity && <div className="opportunity"><span>交易观察</span>{item.opportunity}</div>}</article>)}</div></section>)}</div>
      </section>

      <section className="plain-band">
        <SectionTitle icon={<LineChartIcon size={17} />} title="本轮边际变化" note={`相对 ${snapshot.comparisonDate} 快照`} />
        <div className="change-list">{snapshot.keyChanges.map((item, index) => <article className={`change-item tone-${item.tone}`} key={item.title}><span className="change-index">0{index + 1}</span><div><h3>{item.title}</h3><p>{item.detail}</p></div></article>)}</div>
      </section>
    </div>
  );
}

function VariableView({ definition, snapshot, openIndicator }: { definition: VariableDefinition; snapshot: DashboardSnapshot; openIndicator: (indicator: IndicatorRecord) => void }) {
  return (
    <div className={`view-stack variable-view variable-${definition.id}`}>
      <section className="page-lead variable-lead">
        <div><p className="eyebrow">{definition.no} · {definition.en}</p><h1>{definition.name}</h1></div>
        <div><p>{definition.summary}</p><small>{definition.question}</small></div>
        <div className="variable-stamp"><span>最敏感资产</span><strong>{definition.sensitiveAssets}</strong></div>
      </section>

      <section className="variable-logic">
        <article><span>01</span><strong>状态</strong><p>{definition.state}</p></article>
        <i>→</i><article><span>02</span><strong>传导</strong><p>{definition.transmission}</p></article>
        <i>→</i><article><span>03</span><strong>下一验证</strong><p>{definition.watch}</p></article>
      </section>

      <section className="evidence-section">
        <SectionTitle icon={<Gauge size={17} />} title="唯一证据表" note="指标不在其他变量页重复解释" />
        <div className="evidence-grid">{definition.evidence.map((item) => (
          <article className={item.indicator ? "clickable" : ""} key={item.id} onClick={() => item.indicator && openIndicator(item.indicator)}>
            <div className="evidence-head"><strong>{item.name}</strong><StatusPill status={item.status} /></div>
            <div className="evidence-value"><b>{item.value}</b>{item.instrument ? <HorizonMoves item={item.instrument} compact /> : <span className={deltaClass(item.change)}>{item.change}</span>}</div>
            <p>{item.interpretation}</p>
            <div className="evidence-meta"><time>{item.date}</time>{item.source && <a href={item.source.url} target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()}>{item.source.label}<ExternalLink size={12} /></a>}</div>
          </article>
        ))}</div>
      </section>

      {definition.id === "monetary" && <MonetaryDetail snapshot={snapshot} />}
      {definition.id === "fiscal" && <FiscalDetail snapshot={snapshot} />}
      {definition.id === "liquidity" && <LiquidityDetail snapshot={snapshot} />}
    </div>
  );
}

function FiscalDetail({ snapshot }: { snapshot: DashboardSnapshot }) {
  return (
    <section className="panel fiscal-observation">
      <SectionTitle icon={<Landmark size={17} />} title="美债承接观察" note="先看市场承接与供给，再看跨境持仓线索" />
      <div className="transmission-grid">{snapshot.treasuryObservations.map((item, index) => <article key={item.id}><span>{String(index + 1).padStart(2, "0")}</span><strong>{item.name}</strong><small>{item.displayValue} · {item.dataDate}</small><p>{item.interpretation}</p></article>)}</div>
    </section>
  );
}

function MonetaryDetail({ snapshot }: { snapshot: DashboardSnapshot }) {
  return (
    <section className="two-column variable-detail-grid">
      <div className="panel trend-panel">
        <SectionTitle icon={<LineChartIcon size={17} />} title="政策利率定价" note="3M SOFR · 2Y" />
        <div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><LineChart data={snapshot.rateTrend} margin={{ top: 12, right: 10, left: -20, bottom: 0 }}><CartesianGrid stroke={chartGrid} vertical={false} /><XAxis dataKey="date" stroke={chartAxis} tickLine={false} axisLine={false} /><YAxis stroke={chartAxis} tickLine={false} axisLine={false} domain={[3.5, 4.8]} /><Tooltip contentStyle={chartTooltip} connectNulls={false} /><Line type="monotone" dataKey="sofr3m" name="3M SOFR" stroke="#547e68" strokeWidth={2} dot={{ r: 3 }} connectNulls={false} /><Line type="monotone" dataKey="ust2" name="US 2Y" stroke="#b78632" strokeWidth={2} dot={{ r: 3 }} connectNulls={false} /></LineChart></ResponsiveContainer></div>
      </div>
      <div className="panel">
        <SectionTitle icon={<Landmark size={17} />} title="FOMC会议定价" note="Investing.com · 各会议目标利率区间分布" />
        {snapshot.fedPricingStatus?.status === 'failed' && <p role="status">Investing 更新失败；保留原来源及原时间，请打开源站核验。</p>}
        <div className="fed-meeting-list">{snapshot.fedMeetings.map((meeting) => <article key={meeting.decisionDate}>
          <strong>{meeting.meetingDate}</strong>
          {meeting.probabilityBasis === 'target_rate_distribution' ? <div>{meeting.targetRanges?.map(r=><p key={r.lower}>{r.lower.toFixed(2)}–{r.upper.toFixed(2)}%：{r.probability === null ? '—' : r.probability.toFixed(1)+'%'}</p>)}</div> : <p>旧来源留存：加息 {meeting.hikeProbability?.toFixed(1)}% · 不变 {meeting.holdProbability?.toFixed(1)}% · 降息 {meeting.cutProbability?.toFixed(1)}%</p>}
          <p>{meeting.interpretation}</p><small><a href={meeting.source.url} target="_blank" rel="noreferrer">{meeting.source.label}<ExternalLink size={12} /></a> · 源站更新 {meeting.dataDate}</small>
        </article>)}</div>
      </div>
    </section>
  );
}

function LiquidityDetail({ snapshot }: { snapshot: DashboardSnapshot }) {
  return (
    <section className="two-column variable-detail-grid">
      <div className="panel trend-panel"><SectionTitle icon={<Layers3 size={17} />} title="资金底座" note="准备金，周频" /><div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><LineChart data={snapshot.liquidityTrend} margin={{ top: 12, right: 10, left: -10, bottom: 0 }}><CartesianGrid stroke={chartGrid} vertical={false} /><XAxis dataKey="date" stroke={chartAxis} tickLine={false} axisLine={false} /><YAxis stroke={chartAxis} tickLine={false} axisLine={false} domain={[0, 3.5]} /><Tooltip contentStyle={chartTooltip} /><Line type="monotone" dataKey="reserves" name="银行准备金" stroke="#547e68" strokeWidth={2} dot={{ r: 3 }} /></LineChart></ResponsiveContainer></div></div>
      <div className="panel"><SectionTitle icon={<ShieldAlert size={17} />} title="六维流动性评分" note="数量、价格、信用与跨境压力" /><div className="liquidity-grid">{snapshot.liquidity.map((item) => <article className={`liquidity-cell score-${item.score}`} key={item.dimension}><div><strong>{item.dimension}</strong><span>{item.score > 0 ? `+${item.score}` : item.score}</span></div><small>{item.status}</small><p>{item.evidence}</p></article>)}</div></div>
      <div className="panel trend-panel full-span"><SectionTitle icon={<LineChartIcon size={17} />} title="信用分层利差" note="CCC及以下 OAS · BBB OAS · CCC-BBB" /><div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><LineChart data={snapshot.creditSpreadTrend} margin={{ top: 12, right: 10, left: -10, bottom: 0 }}><CartesianGrid stroke={chartGrid} vertical={false} /><XAxis dataKey="date" stroke={chartAxis} tickLine={false} axisLine={false} /><YAxis yAxisId="credit" stroke={chartAxis} tickLine={false} axisLine={false} domain={["auto", "auto"]} /><YAxis yAxisId="bbb" orientation="right" stroke={chartAxis} tickLine={false} axisLine={false} domain={["auto", "auto"]} /><Tooltip contentStyle={chartTooltip} /><Line yAxisId="credit" type="monotone" dataKey="cccOas" name="CCC及以下 OAS" stroke="#b33d32" strokeWidth={2} dot={{ r: 3 }} /><Line yAxisId="bbb" type="monotone" dataKey="bbbOas" name="BBB OAS" stroke="#547e68" strokeWidth={2} dot={{ r: 3 }} /><Line yAxisId="credit" type="monotone" dataKey="cccBbbOas" name="CCC-BBB" stroke="#b78632" strokeWidth={2} strokeDasharray="5 4" dot={{ r: 3 }} /></LineChart></ResponsiveContainer></div></div>
    </section>
  );
}

function ReviewView({ entries, history }: { entries: HistoryEntry[]; history: Record<string, HistoricalSnapshot> }) {
  const [date, setDate] = useState(entries.at(-1)?.date ?? "2026-07-16");
  const selected = history[date];
  const entry = entries.find((item) => item.date === date)!;
  return (
    <div className="view-stack framework-history">
      <section className="page-lead"><div><p className="eyebrow">07 · REVIEW</p><h1>历史复盘</h1></div><div><p>复盘只检查判断如何改变、为什么改变，以及下一次什么条件会推翻结论。</p><small>当期指标与资产价格不在这里重复展示。</small></div></section>
      <section className="review-section">
        <SectionTitle icon={<History size={17} />} title="判断时间线" note="事实、方向与失效条件" />
        <nav className="timeline" aria-label="历史报告时间线">{entries.map((item) => <button key={item.date} onClick={() => setDate(item.date)} className={date === item.date ? "active" : ""} aria-pressed={date === item.date}><span>{item.date.slice(5)}</span><i /></button>)}</nav>
        <div className="history-grid review-only-grid">
          <section className="history-summary"><p className="eyebrow">选中报告 · {selected.date}</p><h2>{selected.mainConflict}</h2><div className="history-deltas"><div><small>相对前次变化</small><p>{selected.relativeChange}</p></div><div><small>方向变化</small><p>{selected.directionChange}</p></div></div><a href={entry.markdownPath} target="_blank" rel="noreferrer" className="source-link">打开原始报告<ExternalLink size={14} /></a></section>
          <section className="panel"><SectionTitle icon={<AlertTriangle size={17} />} title="当期失效条件" note="用于检验而非预测" /><ol className="threshold-list">{selected.thresholds.map((item) => <li key={item}>{item}</li>)}</ol></section>
        </div>
      </section>
    </div>
  );
}

export default function Workbench({ snapshot: rawSnapshot, historyIndex, history }: { snapshot: DashboardSnapshot; historyIndex: { entries: HistoryEntry[] }; history: Record<string, HistoricalSnapshot> }) {
  const [clock,setClock]=useState(()=>Date.parse(rawSnapshot.asOf));
  useEffect(()=>{setClock(Date.now());const timer=setInterval(()=>setClock(Date.now()),60000);return ()=>clearInterval(timer);},[]);
  const snapshot=structuredClone(rawSnapshot);
  const health=assessSnapshot(snapshot,registry,clock);
  const ruleChecks=evaluateRules(snapshot,clock);
  const [tab, setTab] = useState<Tab>("overview");
  const [selectedIndicator, setSelectedIndicator] = useState<IndicatorRecord | null>(null);
  const definitions = makeDefinitions(snapshot);
  definitions.forEach(v=>{if(v.evidence.some(e=>e.status && e.status!=='fresh')){v.state='证据不足，当前判断待确认';}});
  const selectedVariable = definitions.find((item) => item.id === tab);
  const tabs: Array<{ id: Tab; label: string; icon: React.ReactNode }> = [
    { id: "overview", label: "六变量总览", icon: <Gauge size={16} /> },
    ...definitions.map((item) => ({ id: item.id as Tab, label: item.name, icon: item.id === "liquidity" ? <Layers3 size={16} /> : item.id === "fiscal" ? <Landmark size={16} /> : <Activity size={16} /> })),
    { id: "review", label: "历史复盘", icon: <BookOpen size={16} /> },
  ];
  return (
    <main>
      <a className="skip-link" href="#main-content">跳到主要内容</a>
      <header className="site-header"><div className="brand"><span className="brand-mark"><Activity size={18} /></span><div><strong>宏观交易工作台</strong><small>SIX-VARIABLE MACRO WORKBENCH</small></div></div><div className="status-meta"><span><Clock3 size={14} />最近检查 {snapshot.asOf.slice(0, 16).replace("T", " ")}</span><span className="warning"><AlertTriangle size={14} />滞后项 {snapshot.staleCount}</span><span>置信度 {snapshot.confidence}</span></div></header>
      <nav className="tabs six-tabs" role="tablist" aria-label="宏观六变量视图">{tabs.map((item) => <button key={item.id} role="tab" aria-selected={tab === item.id} onClick={() => setTab(item.id)}>{item.icon}{item.label}</button>)}</nav>
      <div className="content-shell" id="main-content">
        <details><summary>数据健康：可用 {health.counts.fresh} · 过期 {health.counts.stale} · 失败 {health.counts.failed} · 缺失 {health.counts.missing} · 待核验 {health.counts.manual}</summary>{health.records.filter(r=>r.health!=='fresh').map(r=><p key={r.key+r.id}>{r.name} · {r.date || '无观察日期'} · {r.reason}</p>)}</details>
        {ruleChecks.map(r=><p key={r.id}>{r.triggered?'反证已触发（留存观察）':'反证待审定'}：{r.name} · {r.currentValue} · 阈值有效期与证据时效需复核</p>)}
        {tab === "overview" && <OverviewView snapshot={snapshot} definitions={definitions} openVariable={setTab} />}
        {selectedVariable && <VariableView definition={selectedVariable} snapshot={snapshot} openIndicator={setSelectedIndicator} />}
        {tab === "review" && <ReviewView entries={historyIndex.entries} history={history} />}
      </div>
      <footer><span>研究框架用于解释与验证，不构成确定性买卖建议。</span><span>数据：Futu · U.S. Treasury · Cboe · FRED · Federal Reserve · Investing.com · ICE · Yahoo Finance · BLS · EIA · FRBSF</span></footer>
      {selectedIndicator && <IndicatorDrawer indicator={selectedIndicator} snapshot={snapshot} onClose={() => setSelectedIndicator(null)} />}
    </main>
  );
}

