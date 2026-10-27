// Thin fs wrapper around the pure builder in aggregate-trends.mjs.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTrends, buildIndicatorTrend, summariseTrends } from './aggregate-trends.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const historyDir = path.join(root, 'public', 'data', 'history');
const outPath = path.join(root, 'public', 'data', 'trends.json');

const files = readdirSync(historyDir)
  .filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f))
  .sort();

const docs = files.map((f) => ({
  date: f.replace(/\.json$/, ''),
  snapshot: JSON.parse(readFileSync(path.join(historyDir, f), 'utf8')).snapshot,
})).filter((d) => d.snapshot);

const trends = buildTrends(docs);
trends.indicatorTrend = buildIndicatorTrend(docs); // 指标直取序列（覆盖到最新快照）
const summary = summariseTrends(trends);
const payload = { generatedAt: new Date().toISOString(), source: 'public/data/history', series: Object.keys(trends), trends, summary };

// Idempotent: only rewrite when the payload (minus the timestamp) changed.
const stable = JSON.stringify({ ...payload, generatedAt: null });
let previous = null;
try {
  previous = JSON.parse(readFileSync(outPath, 'utf8'));
} catch { /* first run */ }
const prevStable = previous ? JSON.stringify({ ...previous, generatedAt: null }) : null;
if (prevStable === stable) {
  console.log('[aggregate-trends] unchanged', JSON.stringify(summary));
} else {
  writeFileSync(outPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  console.log('[aggregate-trends] written', outPath);
  console.log(JSON.stringify(summary));
}
