import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../garden/index.html', import.meta.url), 'utf8');
const helpers = source.slice(source.indexOf('function evidenceState('), source.indexOf('function renderOverview('));
const context = {esc: value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))};
vm.createContext(context);
vm.runInContext(helpers, context);
assert.equal(typeof context.evidenceState, 'function');
const state = value => JSON.parse(JSON.stringify(context.evidenceState(value)));
assert.equal(state({evidence:[]}).label, '依据未接入');
assert.equal(state({evidence:[{status:'fresh', value:0, date:'2026-10-08'}]}).fresh, 1);
assert.equal(state({evidence:[{status:'fresh', value:' ', date:'2026-10-08'}]}).fresh, 0);
assert.equal(state({evidence:[{status:'fresh', health:'failed', value:3}]}).fresh, 0);
assert.equal(state({evidence:[{status:'fresh', health:'manual', value:3}]}).fresh, 0);
assert.equal(state({evidence:[{status:'missing', value:null}]}).label, '依据缺失');
const evidence = [{status:'fresh', value:2, period:'2026Q3'}, {status:'stale', value:3, date:'2026-08-01'}];
const original = JSON.stringify(evidence);
assert.equal(state({evidence}).label, '部分依据需核验');
assert.deepEqual(state({evidence}).dates, ['2026Q3','2026-08-01']);
assert.equal(JSON.stringify(evidence), original);
assert(context.evidenceMeta({evidence:[{status:'stale',value:2,date:'<unsafe>'}]}).includes('&lt;unsafe&gt;'));
const overview = source.slice(source.indexOf('function renderOverview('), source.indexOf('function mkChange('));
const sections = ['macro-state-map', 'Cross-Asset Conflicts', 'Commodity Pricing', '事件日历'];
let position = -1;
for (const section of sections) {
  const at = overview.indexOf(section);
  assert(at > position, 'Missing or misplaced overview section: ' + section);
  position = at;
}
assert(!overview.includes('research-archive'), 'Archived research should stay off the overview');
assert(source.includes("'</h1>' + evidenceMeta(v)"));
assert(source.includes('logic-watch'));
console.log('Macro UI checks passed: source order, zero/missing/manual/failed evidence, immutable periods, escaping.');

const summary = source.slice(source.indexOf('function healthSummary('), source.indexOf('/* ---------- 顶栏'));
vm.runInContext(summary, context);
assert.equal(context.healthSummary({stale: 5, missing: 0, failed: 0, manual: 1, scheduled: 8}), '超期 5 · 失败 0 · 人工 1 · 待窗口 8');
assert.equal(context.healthSummary({stale: 0, missing: 2, failed: 1, manual: 0}), '超期 0 · 失败 1 · 缺失 2');
// 时滞必须与故障分开：lagging 显示为「等发布」，且不并入 stale
assert.equal(context.healthSummary({lagging: 6, stale: 2, failed: 0, missing: 0, manual: 2, scheduled: 8}), '等发布 6 · 超期 2 · 失败 0 · 人工 2 · 待窗口 8');
