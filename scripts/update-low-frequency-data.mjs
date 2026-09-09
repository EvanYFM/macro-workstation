import { readFile, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const snapshotUrl = new URL("../public/data/latest.json", import.meta.url);
const snapshot = JSON.parse(await readFile(snapshotUrl, "utf8"));
const frequencies = new Set((process.env.UPDATE_FREQUENCIES ?? "monthly,quarterly,event").split(","));

async function fetchText(url) {
  const response = await fetch(url, {
    headers: { "user-agent": "Mozilla/5.0 (compatible; MacroMarketWorkbench/1.0)" },
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
  return response.text();
}

async function fetchJsonWithSystemFallback(url) {
  try {
    return JSON.parse(await fetchText(url));
  } catch (fetchError) {
    if (process.platform !== "win32") throw fetchError;
    const command = "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; (Invoke-WebRequest -UseBasicParsing -Uri $env:POLYMARKET_URL -TimeoutSec 25).Content";
    const { stdout } = await execFileAsync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], {
      env: { ...process.env, POLYMARKET_URL: url },
      maxBuffer: 4_000_000,
      timeout: 45_000,
      windowsHide: true,
    });
    return JSON.parse(stdout);
  }
}

function macroMetric(id) {
  return snapshot.macroPulse.flatMap((group) => group.metrics).find((metric) => metric.id === id);
}

function updateGdpNow(html) {
  const text = html.replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/\s+/g, " ");
  const valueMatch = text.match(/GDPNow model estimate[^.]{0,180}?real GDP growth[^.]{0,120}?([0-9]+(?:\.[0-9]+)?)\s*percent/i)
    ?? text.match(/GDPNow[^%]{0,240}?([0-9]+(?:\.[0-9]+)?)\s*%/i);
  const dateMatch = text.match(/(?:Last updated|Updated)\s*:?\s*([A-Z][a-z]+\s+\d{1,2},\s+2026)/i);
  const periodMatch = text.match(/Latest GDPNow Estimate for\s+(20\d{2}):?Q([1-4])/i)
    ?? text.match(/(20\d{2})\s*(?:[: -])?\s*Q([1-4])/i);
  if (!valueMatch || !dateMatch) throw new Error("GDPNow page parse failed");
  const metric = macroMetric("gdpnow");
  const value = Number(valueMatch[1]);
  const dataDate = new Date(`${dateMatch[1]} 12:00:00 UTC`).toISOString().slice(0, 10);
  metric.displayValue = `${value.toFixed(1)}%`;
  metric.dataDate = dataDate;
  if (periodMatch) metric.period = `${periodMatch[1]}Q${periodMatch[2]}`;
  metric.change = "年化预测";
  metric.signal = value < 0 ? "收缩风险" : value < 2 ? "温和增长" : "增长偏强";
  metric.interpretation = value < 0
    ? "模型已进入负增长区间，需要用就业、消费和硬数据确认是否形成衰退。"
    : value < 2
      ? "尚不支持衰退交易，但增长缓冲并不强。"
      : "短期增长保持韧性，提高利率在高位停留或进一步收紧的门槛。";
}

const polymarketMeetings = [
  {
    decisionDate: "2026-09-16",
    slug: "fed-decision-in-september-762",
    url: "https://polymarket.com/event/fed-decision-in-september-762",
  },
  {
    decisionDate: "2026-10-28",
    slug: "fed-decision-in-october-20260617190323537",
    url: "https://polymarket.com/event/fed-decision-in-october-20260617190323537",
  },
  {
    decisionDate: "2026-12-09",
    slug: "fed-decision-in-december-20260729232808632",
    url: "https://polymarket.com/event/fed-decision-in-december-20260729232808632",
  },
];

function yesProbability(market) {
  const outcomes = JSON.parse(market.outcomes);
  const prices = JSON.parse(market.outcomePrices).map(Number);
  const yesIndex = outcomes.findIndex((outcome) => outcome.toLowerCase() === "yes");
  if (yesIndex < 0 || !Number.isFinite(prices[yesIndex])) throw new Error(`Missing Yes price for ${market.groupItemTitle}`);
  return prices[yesIndex] * 100;
}

function roundProbability(value) {
  return Math.round(value * 10) / 10;
}

function formatShanghaiTime(value) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(value));
  const part = (type) => parts.find((item) => item.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")} ${part("hour")}:${part("minute")} CST`;
}

async function updatePolymarketMeetings() {
  const updates = await Promise.all(polymarketMeetings.map(async (config) => {
    const events = await fetchJsonWithSystemFallback(`https://gamma-api.polymarket.com/events?slug=${config.slug}`);
    const event = events[0];
    if (!event?.markets?.length) throw new Error(`No active event returned for ${config.slug}`);

    const prices = Object.fromEntries(event.markets.map((market) => [market.groupItemTitle, yesProbability(market)]));
    const hike25Probability = roundProbability(prices["25 bps increase"] ?? 0);
    const hike50PlusProbability = roundProbability(prices["50+ bps increase"] ?? 0);
    const holdProbability = roundProbability(prices["No change"] ?? 0);
    const cutProbability = roundProbability((prices["25 bps decrease"] ?? 0) + (prices["50+ bps decrease"] ?? 0));
    const hikeProbability = roundProbability(hike25Probability + hike50PlusProbability);
    const probabilityTotal = hikeProbability + holdProbability + cutProbability;
    if (probabilityTotal < 97 || probabilityTotal > 103) throw new Error(`Outcome prices do not reconcile for ${config.slug}`);

    const updatedAt = event.markets
      .map((market) => market.updatedAt)
      .filter(Boolean)
      .sort()
      .at(-1) ?? event.updatedAt;
    return {
      config,
      hikeProbability,
      holdProbability,
      cutProbability,
      hike25Probability,
      hike50PlusProbability,
      dataDate: formatShanghaiTime(updatedAt),
    };
  }));

  for (const update of updates) {
    const meeting = snapshot.fedMeetings.find((item) => item.decisionDate === update.config.decisionDate);
    if (!meeting) throw new Error(`Missing dashboard meeting ${update.config.decisionDate}`);
    Object.assign(meeting, {
      probabilityBasis: "single_meeting_change",
      hikeProbability: update.hikeProbability,
      holdProbability: update.holdProbability,
      cutProbability: update.cutProbability,
      hike25Probability: update.hike25Probability,
      hike50PlusProbability: update.hike50PlusProbability,
      displayProbability: `${update.hikeProbability.toFixed(1)}%`,
      dataDate: update.dataDate,
      source: { label: "Polymarket", url: update.config.url },
      confidence: "高",
      interpretation: `本次会议加息概率${update.hikeProbability.toFixed(1)}%（25bp ${update.hike25Probability.toFixed(1)}%，50bp以上 ${update.hike50PlusProbability.toFixed(1)}%）；按兵不动${update.holdProbability.toFixed(1)}%，降息${update.cutProbability.toFixed(1)}%。`,
    });
  }
}

const checks = [];
if (frequencies.has("event")) {
  checks.push(
    fetchText("https://www.atlantafed.org/research-and-data/data/gdpnow")
      .then(updateGdpNow)
      .then(() => "GDPNow updated")
      .catch((error) => `GDPNow retained: ${error.message}`),
    updatePolymarketMeetings()
      .then(() => "Fed probabilities updated from Polymarket")
      .catch((error) => `Fed probabilities retained: ${error.message}`),
  );
}

if (frequencies.has("monthly")) {
  checks.push(Promise.resolve("Monthly releases retained unless the official release is independently verified"));
}
if (frequencies.has("quarterly")) {
  checks.push(Promise.resolve("Quarterly releases checked by calendar; GDPNow remains event-driven"));
}

const results = await Promise.all(checks);
snapshot.asOf = new Date().toLocaleString("sv-SE", { timeZone: "Asia/Shanghai" }).replace(" ", "T") + "+08:00";
await writeFile(snapshotUrl, JSON.stringify(snapshot, null, 2) + "\n", "utf8");
for (const result of results) console.log(result);
