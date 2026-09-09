import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request("http://localhost/", { headers: { accept: "text/html" } }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

test("publishes a complete latest snapshot and five historical snapshots", async () => {
  const latest = JSON.parse(await readFile(new URL("public/data/latest.json", root), "utf8"));
  const history = JSON.parse(await readFile(new URL("public/data/history/index.json", root), "utf8"));

  assert.match(latest.asOf, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+08:00$/);
  assert.equal(latest.confidence, "中");
  assert.equal(latest.indicators.length >= 10, true);
  assert.equal(latest.indicators.some((item) => item.id === "move"), true);
  assert.equal(latest.indicators.some((item) => item.id === "rrp"), true);
  assert.equal(latest.liquidityTrend.length >= 2, true);
  assert.equal(latest.creditSpreadTrend.length >= 5, true);
  assert.equal(latest.moveTrend.length >= 5, true);
  assert.equal(latest.insights.length >= 3, true);
  assert.deepEqual(latest.marketGroups.map((group) => group.id), ["stocks", "commodities", "rates", "fx"]);
  assert.deepEqual(latest.marketGroups.flatMap((group) => group.instruments).map((item) => item.id), ["ndx", "soxx", "star50", "hstech", "kospi", "gold", "silver", "brent", "lmeTin", "ust2", "ust10", "sofr3m", "dxy", "usdjpy", "usdcnh"]);
  assert.equal(latest.marketGroups.find((group) => group.id === "commodities").instruments.every((item) => item.opportunity), true);
  assert.equal(latest.rateTrend.some((item) => item.ust2 !== null && item.ust10 !== null), true);
  assert.equal(latest.rateTrend.some((item) => item.sofr3m !== null), true);
  assert.deepEqual(latest.fedMeetings.map((item) => item.decisionDate), ["2026-09-16", "2026-10-28", "2026-12-09"]);
  assert.equal(latest.fedMeetings.every((item) => item.hikeProbability >= 0 && item.hikeProbability <= 100), true);
  assert.equal(latest.fedMeetings.every((item) => item.probabilityBasis === "single_meeting_change"), true);
  assert.equal(latest.fedMeetings.every((item) => item.source.label === "Polymarket"), true);
  assert.equal(latest.fedMeetings.every((item) => Math.abs(item.hikeProbability + item.holdProbability + item.cutProbability - 100) < 3), true);
  assert.deepEqual(latest.macroPulse.map((item) => item.id), ["growth", "employment", "inflation"]);
  assert.equal(latest.macroPulse.flatMap((item) => item.metrics).every((item) => item.dataDate && item.source.url), true);
  const macroMetrics = Object.fromEntries(latest.macroPulse.flatMap((group) => group.metrics).map((item) => [item.id, item]));
  assert.equal(macroMetrics.gdpnow.period, "2026Q3");
  assert.equal(macroMetrics.ismMfg.period, "2026-07");
  assert.equal(macroMetrics.globalMfgPmi.period, "2026-06");
  assert.equal(macroMetrics.dieselRetail.source.label, "EIA Weekly U.S. No. 2 Diesel Retail Price");
  assert.equal(macroMetrics.nfp.period, "2026-07");
  assert.equal(macroMetrics.unemployment.period, "2026-07");
  assert.equal(macroMetrics.jolts.period, "2026-06");
  assert.equal(macroMetrics.pce.period, "2026-06");
  assert.match(latest.framework.find((item) => item.id === "pricing").currentExample, /2Y与10Y利率/);
  const instruments = Object.fromEntries(latest.marketGroups.flatMap((group) => group.instruments).map((item) => [item.id, item]));
  const indicators = Object.fromEntries(latest.indicators.map((item) => [item.id, item]));
  assert.match(indicators.ust10.source.label, /U\.S\. Treasury/);
  assert.match(indicators.ust30.source.label, /U\.S\. Treasury/);
  assert.match(indicators.tips10.source.label, /U\.S\. Treasury/);
  assert.match(indicators.vix.source.label, /Cboe/);
  assert.equal(latest.rateTrend.filter((item) => item.ust10 !== null).at(-1).date, indicators.ust10.dataDate.slice(5));
  if (instruments.ust10.value > instruments.ust10.previous) {
    assert.doesNotMatch(instruments.ust10.interpretation, /长端回落/);
  }
  const asiaTechAverage = ["star50", "hstech", "kospi"].reduce((sum, id) => sum + instruments[id].pctChange, 0) / 3;
  if (Math.sign(instruments.lmeTin.pctChange) !== Math.sign(asiaTechAverage)) {
    assert.match(instruments.lmeTin.interpretation, /背离/);
  }
  // Horizon moves: sign of the label must agree with the numeric value, and a
  // missing horizon must be an explicit dash, never zero or a fabricated move.
  for (const item of Object.values(instruments)) {
    for (const [value, text] of [[item.pctChange5d, item.change5d], [item.pctChange20d, item.change20d]]) {
      if (value === null || value === undefined) {
        assert.equal(text, "—", `${item.id} horizon move must be an explicit dash when unavailable`);
      } else {
        assert.equal(text === "—", false, `${item.id} horizon text missing while value exists`);
        assert.equal(Math.sign(value) > 0 ? text.startsWith("+") : Math.sign(value) < 0 ? !text.startsWith("+") && text !== "—" : true, true, `${item.id} horizon sign mismatch: ${text} vs ${value}`);
      }
    }
  }
  // Sources without history (SS/HK/FX futures on Yahoo) must explain why the
  // horizon columns stay empty instead of silently showing zeros.
  assert.match(instruments.lmeTin.interpretation, /周与月变动|不计算周/);
  assert.match(latest.keyChanges.find((item) => item.title.includes("周度与月度视角")).detail, /不做周月外推/);
  assert.deepEqual(history.entries.map((entry) => entry.date), [
    "2026-07-02",
    "2026-07-06",
    "2026-07-09",
    "2026-07-13",
    "2026-07-16",
  ]);

  for (const entry of history.entries) {
    const snapshot = JSON.parse(
      await readFile(new URL(`public/data/history/${entry.date}.json`, root), "utf8"),
    );
    assert.equal(snapshot.date, entry.date);
    assert.ok(snapshot.mainConflict);
    assert.ok(snapshot.assetDirections.gold);
    assert.equal(snapshot.indicators.some((item) => item.value === 0 && item.status === "missing"), false);
  }
});

test("keeps a complete cadence registry and an auditable update state", async () => {
  const latest = JSON.parse(await readFile(new URL("public/data/latest.json", root), "utf8"));
  const registry = JSON.parse(await readFile(new URL("config/data-sources.json", root), "utf8"));
  const state = JSON.parse(await readFile(new URL("config/update-state.json", root), "utf8"));
  const sourceIds = registry.sources.map((source) => source.id);
  const registeredIds = new Set(sourceIds);

  assert.equal(new Set(sourceIds).size, sourceIds.length);
  assert.deepEqual(Object.keys(registry.frequencies), ["market_daily", "daily", "weekly", "monthly", "quarterly", "event"]);
  assert.equal(registry.sources.every((source) => registry.frequencies[source.frequency] && source.url), true);
  assert.equal(latest.marketGroups.flatMap((group) => group.instruments).every((item) => registeredIds.has(`market.${item.id}`)), true);
  assert.equal(latest.indicators.every((item) => registeredIds.has(`indicator.${item.id}`) || registeredIds.has(`market.${item.id}`)), true);
  assert.equal(latest.macroPulse.flatMap((group) => group.metrics).every((item) => registeredIds.has(`macro.${item.id}`)), true);
  assert.ok(state.lastRunAt);
  assert.equal(Object.keys(state.lastCheckedAt).length, Object.keys(registry.frequencies).length);
});

test("keeps daily market indicators, triggers, and narratives synchronized", async () => {
  const latest = JSON.parse(await readFile(new URL("public/data/latest.json", root), "utf8"));
  const indicators = Object.fromEntries(latest.indicators.map((item) => [item.id, item]));
  const instruments = Object.fromEntries(latest.marketGroups.flatMap((group) => group.instruments).map((item) => [item.id, item]));
  const moveTrigger = latest.triggers.find((item) => item.indicator === "MOVE");
  const moveInsight = latest.insights.find((item) => item.indicatorId === "move");
  const tipsInsight = latest.insights.find((item) => item.indicatorId === "tips10");

  assert.equal(moveTrigger.current, indicators.move.displayValue);
  assert.match(moveInsight.fact, new RegExp(indicators.move.displayValue.replace(".", "\\.")));
  assert.match(moveInsight.fact, new RegExp(indicators.move.dataDate));
  assert.match(latest.liquiditySummary.interpretation, new RegExp(indicators.move.displayValue.replace(".", "\\.")));
  assert.equal(indicators.brent.value, instruments.brent.value);
  assert.equal(indicators.brent.dataDate, instruments.brent.dataDate);
  assert.equal(latest.staleCount, latest.indicators.filter((item) => item.status !== "fresh").length);
  if (indicators.tips10.value < indicators.tips10.previous) {
    assert.match(tipsInsight.conclusion, /缓和/);
    assert.doesNotMatch(tipsInsight.conclusion, /增强/);
  }
});

test("keeps signs, quoted values, dates, and today conclusions semantically synchronized", async () => {
  const latest = JSON.parse(await readFile(new URL("public/data/latest.json", root), "utf8"));
  const instruments = Object.fromEntries(latest.marketGroups.flatMap((group) => group.instruments).map((item) => [item.id, item]));
  const indicators = Object.fromEntries(latest.indicators.map((item) => [item.id, item]));
  const asOfDate = latest.asOf.slice(0, 10);
  const sign = (value) => value > 0 ? 1 : value < 0 ? -1 : 0;
  const displayedSign = (value) => value.trim().startsWith("+") ? 1 : value.trim().startsWith("-") ? -1 : 0;
  const word = (value) => value > 0 ? "上涨" : value < 0 ? "下跌" : "持平";

  for (const item of Object.values(instruments)) {
    assert.equal(displayedSign(item.change), sign(item.pctChange), `${item.name} change sign`);
    assert.ok(item.dataDate.slice(0, 10) <= asOfDate, `${item.name} dataDate must not exceed asOf`);
  }
  for (const item of Object.values(indicators)) {
    if (item.value !== null && item.previous !== null) assert.equal(displayedSign(item.change), sign(item.value - item.previous), `${item.name} change sign`);
    assert.ok(item.dataDate.slice(0, 10) <= asOfDate, `${item.name} dataDate must not exceed asOf`);
    if (item.status === "stale") assert.doesNotMatch(item.lag, /最新|今日|已更新/, `${item.name} stale label`);
  }
  for (const item of [...latest.macroPulse.flatMap((group) => group.metrics), ...latest.fedMeetings]) {
    assert.ok(item.dataDate.slice(0, 10) <= asOfDate, `${item.id ?? item.meetingDate} dataDate must not exceed asOf`);
  }
  assert.deepEqual(latest.treasuryObservations.map((item) => item.id), ["auction-absorption", "term-premium", "repo-stress", "issuance-guidance", "tic"]);
  for (const item of latest.treasuryObservations) {
    assert.ok(item.displayValue && item.dataDate && item.source.url, `${item.id} must be source-backed`);
    assert.doesNotMatch(item.displayValue, /待接入|未读取/, `${item.id} must not render a placeholder`);
  }

  const directionChecks = [
    ["gold", instruments.gold], ["silver", instruments.silver], ["oil", instruments.brent], ["usd", instruments.dxy],
  ];
  for (const [asset, item] of directionChecks) {
    assert.match(latest.assetDirections[asset].reason, new RegExp(word(item.pctChange)), `${asset} direction wording`);
    assert.match(latest.assetDirections[asset].reason, new RegExp(item.change.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `${asset} quoted change`);
  }
  assert.match(latest.assetDirections.gold.reason, new RegExp(indicators.tips10.displayValue.replace(".", "\\.")));
  assert.match(latest.assetDirections.gold.reason, new RegExp(indicators.tips10.change.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  const usTechMove = (instruments.ndx.pctChange + instruments.soxx.pctChange) / 2;
  assert.match(latest.assetDirections.stocks.reason, new RegExp(`美股科技${word(usTechMove)}`));

  for (const insight of latest.insights) {
    const item = indicators[insight.indicatorId] ?? instruments[insight.indicatorId];
    if (item) assert.match(insight.fact, new RegExp(item.displayValue.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `${insight.indicatorId} quoted value`);
  }

  const todayText = [latest.mainConflict, latest.summary, latest.regime, ...latest.keyChanges.flatMap((item) => [item.title, item.detail])].join(" ");
  for (const item of Object.values(indicators).filter((indicator) => indicator.status === "stale")) {
    assert.doesNotMatch(todayText, new RegExp(item.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `${item.name} must not enter today conclusions`);
    // Short values such as "0bp" are substrings of other readings ("2.0bp"), so
    // only match stale values that are distinctive enough to attribute. The
    // name assertion above still catches any real stale-value citation.
    const staleValue = item.displayValue.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (/\d\.\d{2,}/.test(item.displayValue) || item.displayValue.replace(/[^\d]/g, "").length >= 3) {
      assert.doesNotMatch(todayText, new RegExp(staleValue), `${item.name} stale value must not enter today conclusions`);
    }
  }
  for (const match of todayText.matchAll(/最新\s+([^，。；\s]+)/g)) {
    assert.ok([...Object.values(indicators), ...Object.values(instruments)].some((item) => item.status === "fresh" && match[1].includes(item.displayValue)), `unmatched latest claim: ${match[0]}`);
  }
});

test("server-renders the six-variable macro workbench without duplicate analysis paths", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  const css = await readFile(new URL("app/globals.css", root), "utf8");
  const workbenchSource = await readFile(new URL("app/workbench.tsx", root), "utf8");
  assert.match(html, /<title>宏观交易工作台/);
  assert.match(html, /六变量总览/);
  assert.match(html, /宏观六变量/);
  assert.match(html, /增长/);
  assert.match(html, /通胀/);
  assert.match(html, /货币政策/);
  assert.match(html, /财政 \/ 供给/);
  assert.match(html, /流动性 \/ 杠杆/);
  assert.match(html, /全球美元/);
  assert.match(html, /历史复盘/);
  assert.match(workbenchSource, /FOMC会议定价/);
  assert.match(workbenchSource, /单次会议相对上次决议/);
  assert.match(workbenchSource, /美债承接观察/);
  assert.match(html, /长债拍卖承接/);
  assert.match(html, /10Y期限溢价/);
  assert.match(html, /回购市场压力/);
  assert.match(html, /中长债发行指引/);
  assert.match(html, /TIC跨境资金线索/);
  assert.match(workbenchSource, /跨币种基差/);
  assert.match(workbenchSource, /信用分层利差/);
  assert.match(html, /全球制造业PMI/);
  assert.match(html, /市场结果层/);
  assert.match(html, /纳斯达克100/);
  assert.doesNotMatch(html, /<h2>债券与利率<\/h2>/);
  assert.doesNotMatch(html, /<h2>汇率<\/h2>/);
  assert.doesNotMatch(html, /FOMC观察/);
  assert.doesNotMatch(html, />信贷</);
  assert.doesNotMatch(html, />流动性</);
  assert.doesNotMatch(html, /关键指标快照/);
  assert.doesNotMatch(html, />商品机会</);
  assert.match(html, /交易观察/);
  assert.match(css, /\.positive\s*\{\s*color:\s*var\(--red\)/);
  assert.match(css, /\.negative\s*\{\s*color:\s*var\(--green\)/);
  const literalFontSizes = [...css.matchAll(/(?:font-size|font)\s*:\s*[^;]*?(\d+(?:\.\d+)?)px/g)]
    .map((match) => Number(match[1]));
  assert.equal(Math.min(...literalFontSizes), 13);
  assert.doesNotMatch(html, /codex-preview|Your site is taking shape|react-loading-skeleton/i);
});
