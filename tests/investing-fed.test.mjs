import test from 'node:test';
import assert from 'node:assert/strict';
import { parseInvestingFed, applyInvestingFed } from '../scripts/investing-fed.mjs';
const now = new Date('2026-09-14T12:00:00Z');
const text = `Meeting Time: Sep 16, 2026 02:00PM ET
Target Rate Current Probability% Previous Day Probability% Previous Week Probability%
3.50 - 3.75 40.0% — 50.0%
3.75 - 4.00 60.0% 50.0% 50.0%
Updated: Sep 12, 2026 12:35AM EDT`;
test('range semantics, missing comparisons and source timezone are preserved',()=>{
  const [m]=parseInvestingFed(text,now);
  assert.equal(m.probabilityBasis,'target_rate_distribution');
  assert.equal(m.targetRanges[0].previousDayProbability,null);
  assert.equal(m.sourceUpdatedAt,'2026-09-12T04:35:00.000Z');
  assert.equal(m.hikeProbability,undefined);
});
test('reject missing outcomes, broken sums, duplicates, blocked pages and stale dates',()=>{
  for(const bad of [text.replace('40.0%','—'),text.replace('40.0%','90.0%'),text+text,'403 Forbidden',text.replace('Sep 12','Sep 01'),text.replace('Sep 12','Sep 15')]) assert.throws(()=>parseInvestingFed(bad,now));
});
test('reject older source data without mutating the snapshot',()=>{
  const meetings=parseInvestingFed(text,now); const snapshot={fedMeetings:[{decisionDate:'2026-09-16',sourceUpdatedAt:'2026-09-13T00:00:00.000Z'}]};
  const original=structuredClone(snapshot); assert.throws(()=>applyInvestingFed(snapshot,meetings));assert.deepEqual(snapshot,original);
});
