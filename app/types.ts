export type Direction = "偏多" | "中性偏多" | "中性" | "中性偏空" | "偏空";
export type Confidence = "高" | "中" | "中低" | "低";

export interface IndicatorRecord {
  id: string;
  name: string;
  value: number | null;
  displayValue: string;
  previous: number | null;
  change: string;
  frequency: string;
  dataDate: string;
  lag: string;
  source: { label: string; url: string };
  status: "fresh" | "stale" | "missing";
  confidence: Confidence;
}

export interface InsightCard {
  indicatorId: string;
  fact: string;
  actor: string;
  shockType: string;
  horizon: string;
  policyResponse: string;
  pricing: string;
  transmission: string;
  support: string;
  counterEvidence: string;
  conclusion: string;
  validation: string;
  invalidation: string;
}

export interface HistoryEntry {
  date: string;
  mainConflict: string;
  confidence: Confidence;
  relativeChange: string;
  directionChange: string;
  markdownPath: string;
}

export interface MarketInstrument {
  id: string;
  name: string;
  symbol: string;
  value: number | null;
  displayValue: string;
  previous: number | null;
  change: string;
  pctChange: number | null;
  /** Move over the last 5 trading days (weekly view); null when the source exposes no history. */
  change5d: string;
  pctChange5d: number | null;
  /** Move over the last 20 trading days (monthly view); null when the source exposes no history. */
  change20d: string;
  pctChange20d: number | null;
  dataDate: string;
  status: "fresh" | "stale" | "missing";
  source: { label: string; url: string };
  interpretation: string;
  opportunity?: string;
}

export interface MarketGroup {
  id: "stocks" | "commodities" | "rates" | "fx";
  name: string;
  instruments: MarketInstrument[];
}

export interface FedMeetingExpectation {
  meetingDate: string;
  decisionDate: string;
  probabilityBasis: "single_meeting_change" | "target_rate_distribution";
  targetRanges?: { lower:number; upper:number; probability:number|null; previousDayProbability:number|null; previousWeekProbability:number|null }[];
  sourceUpdatedAt?: string;
  checkedAt?: string;
  hikeProbability?: number;
  holdProbability?: number;
  cutProbability?: number;
  hike25Probability?: number;
  hike50PlusProbability?: number;
  displayProbability: string;
  dataDate: string;
  source: { label: string; url: string };
  confidence: Confidence;
  interpretation: string;
}

export interface MacroPulseMetric {
  status?: "fresh" | "stale" | "missing";
  id: string;
  name: string;
  displayValue: string;
  change: string;
  period: string;
  dataDate: string;
  signal: string;
  interpretation: string;
  source: { label: string; url: string };
}

export interface MacroPulseGroup {
  id: "growth" | "employment" | "inflation";
  name: string;
  conclusion: string;
  metrics: MacroPulseMetric[];
}

export interface TreasuryObservation {
  id: string;
  name: string;
  displayValue: string;
  change: string;
  dataDate: string;
  frequency: string;
  status: "fresh" | "stale" | "missing";
  interpretation: string;
  source: { label: string; url: string };
}

export interface DashboardSnapshot {
  title: string;
  asOf: string;
  comparisonDate: string;
  confidence: Confidence;
  staleCount: number;
  regime: string;
  mainConflict: string;
  summary: string;
  keyChanges: Array<{ title: string; detail: string; tone: string }>;
  marketGroups: MarketGroup[];
  crossAssetRelations: Array<{ title: string; evidence: string; implication: string }>;
  assetDirections: Record<string, { direction: Direction; reason: string }>;
  indicators: IndicatorRecord[];
  insights: InsightCard[];
  liquidity: Array<{ dimension: string; score: number; status: string; evidence: string }>;
  liquiditySummary: {
    state: string;
    interpretation: string;
    watch: string;
  };
  liquidityTrend: Array<{ date: string; reserves: number; tga: number }>;
  creditSpreadTrend: Array<{ date: string; cccOas: number; bbbOas: number; cccBbbOas: number }>;
  moveTrend: Array<{ date: string; move: number; vix: number | null }>;
  liquidityTransmission: Array<{ market: string; direction: string; rationale: string }>;
  commodities: Array<{ name: string; change: string; trigger: string; direction: Direction }>;
  aiModule: Array<{ label: string; status: string; meaning: string }>;
  triggers: Array<{ indicator: string; current: string; threshold: string; meaning: string }>;
  framework: Array<{ id: string; name: string; question: string; actors: string[]; indicators: string[]; currentExample: string; assetImpact: string }>;
  fedPricingStatus?: { provider:string; status:string; checkedAt:string; message?:string };
  fedMeetings: FedMeetingExpectation[];
  macroPulse: MacroPulseGroup[];
  treasuryObservations: TreasuryObservation[];
  trend: Array<Record<string, string | number | null>>;
  rateTrend: Array<{ date: string; ust2: number | null; ust10: number | null; sofr3m: number | null }>;
}

