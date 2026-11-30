import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const latest = JSON.parse(await readFile(new URL('../public/data/latest.json', import.meta.url), 'utf8'));
const meta = JSON.parse(await readFile(new URL('../config/metric-meta.json', import.meta.url), 'utf8'));

const allMetrics = [
  ...(latest.indicators ?? []),
  ...(latest.marketGroups ?? []).flatMap((g) => g.instruments ?? []),
  ...(latest.chinaMacro?.metrics ?? []),
  ...(latest.macroPulse ?? []).flatMap((g) => g.metrics ?? []),
];

test('every rendered metric carries a layer and a timing label', () => {
  const missing = allMetrics.filter((x) => x.id && (!x.layer || !x.timing));
  assert.equal(missing.length, 0, `未标注：${missing.map((x) => x.id).join(',')}`);
});

test('layers stay within the declared set', () => {
  const allowed = new Set(Object.keys(meta.layers));
  for (const x of allMetrics) {
    if (!x.layer) continue;
    assert.ok(allowed.has(x.layer), `${x.id} 的 layer=${x.layer} 未在 layers 中声明`);
  }
});

test('timing labels are one of leading / coincident / lagging', () => {
  const ok = new Set(['leading', 'coincident', 'lagging']);
  for (const x of allMetrics) {
    if (!x.timing) continue;
    assert.ok(ok.has(x.timing), `${x.id} 的 timing=${x.timing} 非法`);
  }
});

test('meta does not declare ids that no longer exist (stale entries)', () => {
  // 允许 meta 比快照多（某些指标可能当期缺失），但不允许写成拼写错误后无人发现：
  // 这里只检查 meta 里的 id 是否至少出现在快照或 chinaMacro/macroPulse 的任一容器
  const live = new Set(allMetrics.map((x) => x.id));
  const declared = Object.keys(meta.metrics);
  const orphan = declared.filter((id) => !live.has(id));
  // 允许少量（当期缺失），但不超过 5 个，否则说明 id 写错了
  assert.ok(orphan.length <= 5, `meta 中可能有拼错的 id：${orphan.join(',')}`);
});

test('credit ladder is complete: BBB -> BB -> B -> CCC plus effective yield', () => {
  const live = new Set(allMetrics.map((x) => x.id));
  for (const id of ['bbbOas', 'hyBB', 'hyB', 'cccOas', 'hyEy']) {
    assert.ok(live.has(id), `信用阶梯缺档：${id}`);
  }
  // 阶梯必须单调递增（BBB 最窄、CCC 最宽），否则说明取错了序列
  const val = (id) => Number(allMetrics.find((x) => x.id === id)?.value);
  const seq = ['bbbOas', 'hyBB', 'hyB', 'cccOas'].map(val);
  for (let i = 1; i < seq.length; i++) {
    assert.ok(seq[i] > seq[i - 1], `信用阶梯未单调递增：${seq.join(' → ')}`);
  }
});

test('credit supply exports both quantity and supply-condition series', () => {
  const cs = latest.creditSupply;
  assert.ok(cs, 'creditSupply missing');
  assert.ok(cs.compout, '商业票据余额缺失');
  assert.ok(cs.drblacbs, '银行信贷标准缺失');
  // 折线至少需要 3 个点才有意义
  assert.ok((cs.compout.rows?.length ?? 0) >= 3, 'compout 点数不足');
  assert.ok((cs.drblacbs.rows?.length ?? 0) >= 3, 'drblacbs 点数不足');
  // 两项都必须有解读，不能只给数字
  assert.ok(cs.compout.interpretation?.length > 10);
  assert.ok(cs.drblacbs.interpretation?.length > 10);
});

test('SLOOS series is quarterly and must not be presented as a daily signal', () => {
  const d = latest.creditSupply?.drblacbs;
  assert.equal(d?.freq, '季');
  assert.match(d?.interpretation ?? '', /滞后|趋势/);
});
