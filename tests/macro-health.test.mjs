import test from 'node:test';
import assert from 'node:assert/strict';
import {assessSnapshot,alignedDifference,curveDescription,evaluateRules} from '../scripts/snapshot-health.mjs';
import {computeMacro,parseSeriesCsv} from '../scripts/macro-series.mjs';
import {parseIsm} from '../scripts/ism-pmi.mjs';
test('same-date spreads use common current and previous observations',()=>{
  const a=[{date:'2026-09-10',value:4},{date:'2026-09-11',value:5},{date:'2026-09-12',value:6}];
  const b=[{date:'2026-09-10',value:3},{date:'2026-09-11',value:3}];
  assert.deepEqual(alignedDifference(a,b),{date:'2026-09-11',value:2,previous:1,previousDate:'2026-09-10',rows:[{date:'2026-09-10',value:1},{date:'2026-09-11',value:2}]});
  assert.throws(()=>alignedDifference(a,[]));
});
test('curve has explicit neutral tolerance',()=>{
  assert.equal(curveDescription(.02,.02),'曲线基本平行移动');
  assert.equal(curveDescription(.02,.02001),'曲线基本平行移动');
  assert.equal(curveDescription(.01,.03),'曲线趋陡');assert.equal(curveDescription(.03,.01),'曲线趋平');
});
test('health covers all categories, ages at read time, preserves failed status and deduplicates',()=>{
  const s={indicators:[{id:'x',value:1,dataDate:'2026-09-11'}],marketGroups:[{instruments:[{id:'x',value:1,dataDate:'2026-09-11'}]}],macroPulse:[{name:'增长',metrics:[{id:'pmi',displayValue:'50',dataDate:'2026-06-01',lastAttemptStatus:'manual_verification_required'}]}],treasuryObservations:[{id:'qra',displayValue:'—'}],fedMeetings:[{decisionDate:'2026-09-16',dataDate:'2026-09-12T04:35:00Z'}]};
  const h=assessSnapshot(s,{sources:[]},'2026-09-14T12:00:00Z');assert.equal(h.total,4);assert.equal(h.counts.missing,1);assert.equal(h.counts.stale,2);assert.match(s.macroPulse[0].conclusion,/待确认/);
  assert.equal(assessSnapshot(s,{sources:[]},'2026-10-14').counts.fresh,0);
  s.indicators[0].lastAttemptStatus='failed';assert.equal(assessSnapshot(s,{sources:[]},'2026-09-14').counts.failed,1);
});
test('triggered old rule is visible but explicitly needs review',()=>{
  const s={indicators:[{id:'tips',value:2.43,displayValue:'2.43%',dataDate:'2026-09-08',healthStatus:'stale'}],validationRules:[{indicatorId:'tips',operator:'gt',threshold:2.4,validUntil:null}]};
  assert.equal(evaluateRules(s)[0].triggered,true);assert.equal(evaluateRules(s)[0].needsReview,true);
});
test('monthly rates use exact base months, not adjacent rows',()=>{
  const rows=Array.from({length:14},(_,i)=>({date:new Date(Date.UTC(2025,i,1)).toISOString().slice(0,10),value:100*1.01**i}));
  const out=computeMacro({mode:'inflation',frequency:'monthly',provider:'test',ids:['a','b']},[rows,rows]);assert.ok(Math.abs(out.details.mom[0]-1)<1e-8);assert.ok(Math.abs(out.details.core3mAnnualized-((1.01**12-1)*100))<1e-8);
  assert.throws(()=>computeMacro({mode:'inflation',frequency:'monthly'},[rows.filter((r,i)=>i!==12),rows]));
  assert.throws(()=>parseSeriesCsv('observation_date,X\n2026-01-01,\n2026-02-01,1','X'));
});
test('ISM extracts year and correct headline, never a subindex',()=>{
  const p=parseIsm('<h1>Services PMI® at 55.4%</h1><h2>August 2026 ISM® Services PMI® Report</h2><p>New Orders 60.9</p>','Services');assert.equal(p.value,55.4);assert.equal(p.period,'2026-08');
});
