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

const payload = { generatedAt: new Date().toISOString(), ...buildVerdictReview(docs, { horizon: 5 }) };
writeFileSync(outPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
console.log(`[verdict-review] samples=${payload.summary.samples} hits=${payload.summary.hits}/${payload.summary.total} hitRate=${payload.summary.hitRate}%`);
