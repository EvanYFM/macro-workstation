// 一次性迁移：反证规则名「黄金原计划实际利率反证」→「黄金 vs 实际利率」
// 背景：原名带「原计划」三字，是早期从旧站沿用时的临时命名，读起来像未完成的计划。
// 规则内容（tips10 > 2.4%）不变，只改展示名；历史快照保留原名（历史记录不改写）。
import { readFileSync, writeFileSync } from 'node:fs';

const p = new URL('../public/data/latest.json', import.meta.url);
const snap = JSON.parse(readFileSync(p, 'utf8'));
const OLD = '黄金原计划实际利率反证';
const NEW = '黄金 vs 实际利率';

let changed = 0;
for (const rule of snap.validationRules ?? []) {
  if (rule.name === OLD) { rule.name = NEW; changed++; }
}
for (const alert of snap.triggeredAlerts ?? []) {
  if (alert.ruleName === OLD) { alert.ruleName = NEW; changed++; }
}
if (!changed) {
  console.log('[rename-rule] nothing to rename (already migrated?)');
} else {
  writeFileSync(p, JSON.stringify(snap, null, 2) + '\n', 'utf8');
  console.log(`[rename-rule] renamed ${changed} occurrence(s): ${OLD} -> ${NEW}`);
}
