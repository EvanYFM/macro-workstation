// 生成 public/data/verdict-review.json（复盘页「判断检验」数据源）。
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildVerdictReview } from './verdict-review.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const historyDir = path.join(root, 'public', 'data', 'history');
const outPath = path.join(root, 'public', 'data', 'verdict-review.json');

const docs = readdirSync(historyDir)
  .filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f))
  .sort()
  .map((f) => {
    const doc = JSON.parse(readFileSync(path.join(historyDir, f), 'utf8'));
    return { date: f.replace(/\.json$/, ''), snapshot: doc.snapshot ?? doc };
  });

const payload = { generatedAt: new Date().toISOString(), ...buildVerdictReview(docs, { horizonDays: 7 }) };

// Idempotent write: `npm run publish` recomputes this every time so the sample
// pool can never freeze, but a rewrite that only moves `generatedAt` would leave
// the source tree dirty after each publish — and the next scheduled run's
// `git pull --rebase` refuses a dirty tree. `generatedAt` therefore documents
// when the *content* was last computed, not when the script last ran.
let previous = null;
try {
  previous = JSON.parse(readFileSync(outPath, 'utf8'));
} catch {
  previous = null;
}
const strip = ({ generatedAt, ...rest }) => JSON.stringify(rest);
if (previous && strip(previous) === strip(payload)) {
  console.log(`[verdict-review] unchanged samples=${payload.summary.samples} hits=${payload.summary.hits}/${payload.summary.total}`);
} else {
  writeFileSync(outPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  console.log(`[verdict-review] samples=${payload.summary.samples} hits=${payload.summary.hits}/${payload.summary.total} hitRate=${payload.summary.hitRate}%`);
}
