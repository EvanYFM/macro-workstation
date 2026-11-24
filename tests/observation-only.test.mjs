import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const latest = JSON.parse(await readFile(new URL('../public/data/latest.json', import.meta.url), 'utf8'));

test('NFCI and WEI are present as observation-only indicators', () => {
  for (const id of ['nfci', 'wei']) {
    const item = (latest.indicators ?? []).find((x) => x.id === id);
    assert.ok(item, `${id} missing`);
    assert.equal(item.observationOnly, true, `${id} must be flagged observationOnly`);
    assert.ok(item.interpretation, `${id} needs an interpretation string`);
  }
});

test('observation-only indicators never enter the six-dimension scorecard', () => {
  const dims = latest.scorecard?.dimensions ?? [];
  const labels = dims.flatMap((d) => (d.evidence ?? []).map((e) => String(e.label)));
  for (const banned of ['NFCI', 'WEI', '金融条件指数', '周度经济指数']) {
    assert.ok(!labels.some((l) => l.includes(banned)), `${banned} must not be a scorecard input`);
  }
});

test('NFCI sign convention is documented, not implied', () => {
  const nfci = (latest.indicators ?? []).find((x) => x.id === 'nfci');
  assert.match(nfci.interpretation, /负值.*宽松|负.*宽松/);
  assert.match(nfci.interpretation, /不能换算|不能直接比较/);
});

test('NFCI cross-check states both data dates and downgrades on lag', () => {
  const nfci = (latest.indicators ?? []).find((x) => x.id === 'nfci');
  assert.ok(nfci?.crossCheck, 'crossCheck missing');
  // 必须把两边的数据日摆出来，否则会把时间差误读成结构性分歧
  assert.match(nfci.crossCheck.detail, /数据日/);
  if (nfci.crossCheck.lagDays != null && nfci.crossCheck.lagDays >= 5) {
    assert.match(nfci.crossCheck.verdict, /滞后/);
  }
});

test('RMP is described as a trigger condition, never as a confirmed operation', () => {
  const liq = (latest.liquidity ?? []).find((x) => x.dimension === '负债端净流动性');
  assert.ok(liq, 'liquidity row missing');
  const txt = String(liq.evidence ?? '');
  assert.match(txt, /RMP/);
  // 必须写明「不等于 QE」与「不判断是否已启动」，不能把触发条件说成已发生
  assert.match(txt, /不等于 QE/);
  assert.match(txt, /不判断是否已启动/);
  assert.doesNotMatch(txt, /RMP 已启动|已开始购买/);
});
