// Pure text/verdict helpers for snapshot generation.
// Kept separate from update-daily-data.mjs so tests can import them without
// touching the network pipeline. (C1 bp formatting + C2 direction verdicts)

/** Basis-point *change* label: integer bp, zero reads 持平, missing reads —. */
export function bpMove(value) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const rounded = Math.round(value);
  if (rounded === 0) return "持平";
  return `${rounded > 0 ? "+" : ""}${rounded}bp`;
}

/** Basis-point *level* label (e.g. SOFR-IORB −1bp): integer bp, never 持平. */
export function bpLevel(value) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const rounded = Math.round(value);
  return `${rounded > 0 ? "+" : ""}${rounded}bp`;
}

/** Sign of a numeric move: +1 / -1 / 0 (null-safe). */
export function dirOf(value) {
  if (value === null || value === undefined || !Number.isFinite(value)) return 0;
  return value > 0 ? 1 : value < 0 ? -1 : 0;
}

/**
 * Derive an asset direction label from the price move and a macro tailwind sum
 * (each input dir in −1/0/+1, summed). The label is provisional by design —
 * 中性 means "price and macro signals disagree / lack confirmation", not a
 * default fallback. (C2: direction must follow evidence, never a stale constant.)
 */
export function deriveDirection({ priceMove, tailwind = 0 }) {
  const priceDir = dirOf(priceMove);
  const tw = Number.isFinite(tailwind) ? tailwind : 0;
  if (priceDir === 0 && tw === 0) return "中性";
  if (priceDir === 0) return tw > 0 ? "中性偏多" : "中性偏空";
  // support > 0 means macro signals confirm the price move.
  const support = tw * priceDir;
  if (support >= 2) return priceDir > 0 ? "偏多" : "偏空";
  if (support >= 1) return priceDir > 0 ? "中性偏多" : "中性偏空";
  return "中性"; // mixed or divergent — confirmation absent
}

/** Whether deriveDirection fell back to 中性 because price and macro diverged. */
export function isDivergent({ priceMove, tailwind = 0 }) {
  const priceDir = dirOf(priceMove);
  const tw = Number.isFinite(tailwind) ? tailwind : 0;
  return priceDir !== 0 && tw * priceDir <= 0 && tw !== 0;
}

/** Suffix clause that keeps the reason text consistent with the label. (C2) */
export function directionClause({ priceMove, tailwind = 0 }) {
  const direction = deriveDirection({ priceMove, tailwind });
  const divergent = isDivergent({ priceMove, tailwind });
  return `当前判定${direction}${divergent ? "（价格与宏观信号背离）" : ""}。`;
}
