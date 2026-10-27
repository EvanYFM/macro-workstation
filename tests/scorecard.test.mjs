import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildScorecard, extractMetricInputs, synthDimension,
  scoreCapacity, scoreTriangle, twoStageRegime, SCORECARD_SCALE,
} from '../scripts/scorecard.mjs';

test('scorecard scale is tight-to-loose and bounded', () => {
  assert.equal(SCORECARD_SCALE.min, -2);
  assert.equal(SCORECARD_SCALE.max, 2);
  assert.equal(SCORECARD_SCALE.labels['-2'], '很紧');
  assert.equal(SCORECARD_SCALE.labels['2'], '很松');
});

test('each dimension produces an auditable reason chain', () => {
  const d = scoreCapacity({ tips10: 2.74, breakeven10: 2.35 });
  // tips10 2.74 → -1，breakeven 2.35 → 0，等权平均 -0.5 → 半数远离零取 -1（偏紧）。
  // 取 0 会把「实际利率偏高」这条唯一负向证据抹成中性，正是本次要修的缺陷。
  assert.equal(d.score, -1);
  assert.equal(d.confidence, '高');
  assert.equal(d.missingCount, 0);
  assert.equal(d.evidence.length, 2);
  for (const e of d.evidence) {
    assert.ok(e.label && typeof e.score === 'number', 'evidence must carry label and score');
  }
  assert.match(d.reason, /10Y TIPS/);
  // every score must be reconstructable from the evidence table
  for (const e of d.evidence) {
    assert.ok([-2, -1, 0, 1, 2].includes(e.score), `score out of range: ${e.score}`);
    assert.ok(e.note, 'band note must document the threshold rationale');
  }
});

test('missing inputs lower confidence and never invent values', () => {
  const d = scoreTriangle({ nfp: 29, unemployment: 4.2, sahm: null, initialClaims4w: 198.5, core3mAnnualized: 3.41 });
  assert.equal(d.confidence, '中');
  assert.equal(d.missingCount, 1);
  const sahmEv = d.evidence.find((e) => e.label.includes('Sahm'));
  assert.equal(sahmEv.value, null);
  assert.equal(sahmEv.score, null);
  assert.match(d.reason, /Sahm 规则值缺失/);
  // all-missing dimension is low confidence and score 0
  const empty = scoreCapacity({ tips10: null, breakeven10: null });
  assert.equal(empty.confidence, '低');
  assert.equal(empty.score, 0);
});

test('inflation bands are inverted (hotter = tighter = negative)', () => {
  const hot = scoreTriangle({ nfp: null, unemployment: null, sahm: null, initialClaims4w: null, core3mAnnualized: 4.5 });
  const cool = scoreTriangle({ nfp: null, unemployment: null, sahm: null, initialClaims4w: null, core3mAnnualized: 1.0 });
  assert.equal(hot.score, -2);
  assert.equal(cool.score, 2);
});

test('buildScorecard covers all six dimensions and composes honestly', () => {
  const sc = buildScorecard({
    indicators: { tips10: 2.74, breakeven10: 2.35, sofrIorb: -1, proxy: 123, move: 101.1, vix: 19.99, ust10: 5.09, hy: 3.23, cccBbb: 11.73, reserves: 3.022, reservesPrev: 3.03 },
    metrics: { gdpnow: 3.6, realConsumptionMom: 0.55, mfgPmi: 55.6, nfp: 29, unemployment: 4.2, sahm: 0, initialClaims4w: 198.5, core3mAnnualized: 3.41 },
  });
  assert.equal(sc.dimensions.length, 6);
  assert.deepEqual(sc.dimensions.map((d) => d.id), ['capacity', 'real', 'triangle', 'credit', 'policy', 'pricing']);
  for (const d of sc.dimensions) {
    assert.ok([-2, -1, 0, 1, 2].includes(d.score), `${d.id} score ${d.score}`);
    assert.ok(['高', '中', '低'].includes(d.confidence));
  }
  assert.notEqual(sc.composite.score, null);
  assert.equal(typeof sc.composite.score, 'number');
  assert.match(sc.composite.note, /可用水位 6\/6/);
});

test('twoStageRegime renders synthesis then market state', () => {
  const sc = buildScorecard({
    indicators: { tips10: 2.74, breakeven10: 2.35, sofrIorb: -1, proxy: 123, move: 101.1, vix: 19.99, ust10: 5.09, hy: 3.23, cccBbb: 11.73, reserves: 3.022, reservesPrev: 3.03 },
    metrics: { gdpnow: 3.6, realConsumptionMom: 0.55, mfgPmi: 55.6, nfp: 29, unemployment: 4.2, sahm: 0, initialClaims4w: 198.5, core3mAnnualized: 3.41 },
  });
  const s = twoStageRegime(sc, '贵金属强 · 美股科技弱');
  assert.match(s, /^合成 -?\d+(\.\d+)?（.+） · 贵金属强/);
  // 零值不带正号：'+0' 与 '-0.0bp' 是同一类格式化残留，看起来像 bug。
  assert.ok(!/合成 \+0/.test(s), 'zero composite must render as 0, not +0');
  assert.equal(twoStageRegime({ composite: { score: 1.5, label: '偏松' } }, 'x'), '合成 +1.5（偏松） · x');
  assert.match(twoStageRegime({ composite: { score: null } }, 'x'), /合成 —（证据不足） · x/);
});

test('extractMetricInputs parses display strings without inventing', () => {
  const metrics = [
    { id: 'gdpnow', value: 3.6, displayValue: '3.6%' },
    { id: 'realConsumption', value: 16955.3, change: '月环比 0.55%' },
    { id: 'mfgSurvey', displayValue: '25.50 / 20.90' },
    { id: 'nfp', displayValue: '29K', value: 159044 },
    { id: 'unemployment', value: 4.2, displayValue: '4.20 / 0.00' },
    { id: 'initialClaims4w', value: 198500, displayValue: '198.50K' },
    { id: 'cpi', details: { core3mAnnualized: 3.41, yoy: [3.7, 2.6] } },
    { id: 'pce', details: { core3mAnnualized: 2.05, yoy: [3.4, 3.0] } },
  ];
  const m = extractMetricInputs(metrics);
  assert.equal(m.gdpnow, 3.6);
  assert.equal(m.realConsumptionMom, 0.55);
  assert.equal(m.mfgPmi, 23.2); // (25.50 + 20.90) / 2，地区联储扩散指数均值
  assert.equal(m.nfp, 29);
  assert.equal(m.unemployment, 4.2);
  assert.equal(m.sahm, 0);
  assert.equal(m.initialClaims4w, 198.5);
  assert.equal(m.core3mAnnualized, 3.41);
  assert.equal(m.coreYoy, 2.6);
  const empty = extractMetricInputs([]);
  for (const v of Object.values(empty)) assert.equal(v, null);
});

test('synthDimension clamps weighted means to the scale', () => {
  const d = synthDimension({
    id: 't', name: 't', question: 'q', theme: 't',
    inputs: [
      { label: 'a', value: 99, bands: [{ min: -Infinity, max: Infinity, score: 2, note: 'x' }] },
      { label: 'b', value: 99, bands: [{ min: -Infinity, max: Infinity, score: 2, note: 'x' }] },
    ],
  });
  assert.equal(d.score, 2);
  const l = synthDimension({
    id: 't', name: 't', question: 'q', theme: 't',
    inputs: [
      { label: 'a', value: -99, bands: [{ min: -Infinity, max: Infinity, score: -2, note: 'x' }] },
      { label: 'b', value: 99, bands: [{ min: -Infinity, max: Infinity, score: 2, note: 'x' }] },
    ],
  });
  assert.equal(l.score, 0);
});
