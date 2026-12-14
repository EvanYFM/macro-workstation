import test from 'node:test';
import assert from 'node:assert/strict';
import {assessSnapshot,alignedDifference,curveDescription,evaluateRules,sourceLabelDrift} from '../scripts/snapshot-health.mjs';
import {computeMacro,parseSeriesCsv,resolveInterpretation} from '../scripts/macro-series.mjs';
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
test('freshness is judged in whole days so one day cannot flip a row',()=>{
  // A daily observation dated 2026-09-16 has a 4-day budget. Judging by
  // elapsed milliseconds made it stale after roughly noon on 2026-09-20
  // (4.487d > 4d), so the same unchanged data reported fresh in the morning
  // and stale in the afternoon. Age must be counted in calendar days.
  const reg={frequencies:{daily:{freshnessDays:4}},sources:[]};
  const make=()=>({indicators:[{id:'tips10',value:2.68,displayValue:'2.68%',frequency:'日频',dataDate:'2026-09-16'}]});
  // 09:00 and 23:00 on the same UTC day must agree.
  const morning=assessSnapshot(make(),reg,'2026-09-20T09:00:00Z');
  const evening=assessSnapshot(make(),reg,'2026-09-20T23:00:00Z');
  assert.equal(morning.records[0].health,evening.records[0].health);
  assert.equal(morning.records[0].health,'fresh');
  // Epoch milliseconds, ISO string and Date inputs must all resolve the same.
  const asNumber=assessSnapshot(make(),reg,Date.parse('2026-09-20T19:40:00+08:00'));
  const asDate=assessSnapshot(make(),reg,new Date('2026-09-20T19:40:00+08:00'));
  assert.equal(asNumber.records[0].health,'fresh');
  assert.equal(asDate.records[0].health,'fresh');
  // One more day must still go stale — the budget is not made unbounded.
  assert.equal(assessSnapshot(make(),reg,'2026-09-21T09:00:00Z').records[0].health,'stale');
});
test('a stale source label cannot outlive the value it describes',()=>{
  // Regression: the WTI row was refreshed from FRED but kept the label
  // "Futu Markets screen snapshot · 2026-08-10 12:02 CST" because the source
  // restamp was guarded on `wtiData.source`, which FRED does not provide. The
  // freshness panel looked correct while the provenance was a month stale.
  const withDrift={indicators:[
    {id:'wti',dataDate:'2026-09-15',source:{label:'Futu Markets screen snapshot · 2026-08-10 12:02 CST'}},
  ]};
  assert.equal(sourceLabelDrift(withDrift).length,1);
  assert.equal(sourceLabelDrift(withDrift)[0].gapDays,36);
  // A label may legitimately name a capture time a few days before the data
  // date (Friday close read the following Monday) and must not be flagged.
  const legit={indicators:[
    {id:'close',dataDate:'2026-09-21',source:{label:'来源 · 2026-09-18 收盘'}},
    {id:'nextday',dataDate:'2026-09-18',source:{label:'官方接口 · 2026-09-17 收盘'}},
    {id:'nodate',dataDate:'2026-09-18',source:{label:'FRED DCOILWTICO'}},
  ]};
  assert.deepEqual(sourceLabelDrift(legit),[]);
});

test('health covers all categories, ages at read time, preserves failed status and deduplicates',()=>{
  const s={indicators:[{id:'x',value:1,dataDate:'2026-09-11'}],marketGroups:[{instruments:[{id:'x',value:1,dataDate:'2026-09-11'}]}],macroPulse:[{name:'增长',metrics:[{id:'pmi',displayValue:'50',dataDate:'2026-06-01',lastAttemptStatus:'manual_verification_required'}]}],treasuryObservations:[{id:'qra',displayValue:'—'}],fedMeetings:[{decisionDate:'2026-09-16',dataDate:'2026-09-12T04:35:00Z'}]};
  const h=assessSnapshot(s,{sources:[]},'2026-09-14T12:00:00Z');assert.equal(h.total,4);assert.equal(h.counts.missing,1);assert.equal(h.counts.stale,2);
  // A stale reading is still the latest one available, so the group must report
  // it with its date and name the off-window item — not collapse into a
  // "judgement pending" placeholder that discards the reading entirely.
  assert.match(s.macroPulse[0].conclusion,/pmi 50/);
  assert.match(s.macroPulse[0].conclusion,/已超出时效窗口/);
  assert.doesNotMatch(s.macroPulse[0].conclusion,/待确认|undefined/);
  assert.equal(s.macroPulse[0].staleCount,1);
  assert.equal(s.macroPulse[0].freshCount,0);
  assert.equal(assessSnapshot(s,{sources:[]},'2026-10-14').counts.fresh,0);
  s.indicators[0].lastAttemptStatus='failed';assert.equal(assessSnapshot(s,{sources:[]},'2026-09-14').counts.failed,1);
});
test('triggered old rule is visible but explicitly needs review',()=>{
  const s={indicators:[{id:'tips',value:2.43,displayValue:'2.43%',dataDate:'2026-09-08',healthStatus:'stale'}],validationRules:[{indicatorId:'tips',operator:'gt',threshold:2.4,validUntil:null}]};
  assert.equal(evaluateRules(s)[0].triggered,true);assert.equal(evaluateRules(s)[0].needsReview,true);
});
test('triggered alerts carry structured name/value/threshold/meaning for front-end escalation',()=>{
  // 反证上探（Day 5）：triggeredAlerts 由 evaluateRules 派生，必须能单独渲染成主论断条下的
  // 反证提示（规则名/当前值/阈值/含义），不能只有布尔 triggered。
  const s={
    indicators:[
      {id:'tips',value:2.74,displayValue:'2.74%',dataDate:'2026-10-16',healthStatus:'fresh'},
      {id:'hy',value:3.23,displayValue:'3.23%',dataDate:'2026-10-15',healthStatus:'fresh'},
    ],
    validationRules:[
      {id:'gold-real-yield',name:'黄金 vs 实际利率',indicatorId:'tips',operator:'gt',threshold:2.4,unit:'%',rationale:'实际利率走高压制金银',validUntil:null},
      {id:'credit-stress',name:'信用压力反证',indicatorId:'hy',operator:'gt',threshold:2.9,unit:'%',rationale:'利差走阔指向信用压力',validUntil:null},
    ],
  };
  const alerts=evaluateRules(s).filter(r=>r.triggered).map(r=>({
    ruleId:r.id,ruleName:r.name,indicatorId:r.indicatorId,currentValue:r.currentValue,
    threshold:`${r.operator==='gt'?'>':r.operator==='gte'?'≥':r.operator==='lt'?'<':'≤'}${r.threshold}${r.unit??''}`,
    meaning:r.rationale??'',dataDate:r.dataDate,status:r.status,needsReview:!!r.needsReview,
  }));
  assert.equal(alerts.length,2);
  for(const a of alerts){
    assert.ok(a.ruleName && a.currentValue && a.threshold && a.meaning,'alert must carry name/value/threshold/meaning');
    assert.match(a.threshold,/^[><≥≤]/,'threshold must be human-comparable');
    assert.equal(a.status,'triggered');
    // validUntil:null = 开放式阈值，按 evaluateRules 语义标记 needsReview（阈值有效期待复核）。
    assert.equal(a.needsReview,true);
  }
  assert.deepEqual(alerts.map(a=>a.ruleId).sort(),['credit-stress','gold-real-yield']);
  assert.equal(alerts.find(a=>a.ruleId==='gold-real-yield').currentValue,'2.74%');
});
test('observation-period stamps are aged from the period end, not the period start',()=>{
  // PCE is stamped with the observation period's START (2026-07-01 for July), so
  // charging the whole period as lateness flagged July PCE stale on 2026-09-21
  // while its August release was still days away. Age must run from the period end.
  const reg={sources:[{id:'macro.pce',target:'macroPulse.inflation.pce',frequency:'monthly',publicationLagDays:35}],frequencies:{monthly:{freshnessDays:45}}};
  const s={macroPulse:[{name:'通胀',metrics:[{id:'pce',name:'PCE',displayValue:'3.7%',dataDate:'2026-07-01',dateBasis:'observation_period',frequencyKey:'monthly'}]}]};
  const h=assessSnapshot(s,reg,'2026-09-21T02:00:00Z');
  assert.equal(h.records[0].status,'fresh');
  // Past a full extra period plus the release lag it must still go stale, so the
  // wider window does not hide a genuinely missed release.
  assert.equal(assessSnapshot(s,reg,'2026-12-01T02:00:00Z').records[0].status,'stale');
});
test('SOFR description follows the basis actually used',()=>{
  // sofr3m can be filled either from the future price (implied = 100 - price)
  // or from a spot Term SOFR fallback. The static text only described the
  // futures maths, so a fallback run displayed a spot rate under an
  // explanation of a calculation that never ran.
  const futuresText='按 100 减期货价格计算；该报价为连续期货序列，换月可能影响比较。';
  assert.equal(resolveInterpretation('sofr3m',futuresText,{value:95.68}),futuresText);
  const spot=resolveInterpretation('sofr3m',futuresText,{value:4.023,directRate:true});
  assert.notEqual(spot,futuresText);
  assert.match(spot,/即期/);
  assert.match(spot,/不是期货隐含/);
  // The 1Y OIS proxy must be labelled a proxy, not presented as the real swap.
  assert.match(resolveInterpretation('ois1y','x',{directRate:true}),/基差/);
  // Unknown ids are never rewritten.
  assert.equal(resolveInterpretation('gold','gold text',{directRate:true}),'gold text');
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

test('a meeting awaiting its pricing window is scheduled, not fresh or stale',()=>{
  // 12-09 is six weeks out: no far contract is wired, so there is no probability
  // to report. Filing it under `fresh` overstates coverage, and once the 1.5-day
  // pricing window ages out a deliberate "window not open" turns into a stale
  // alarm the reader learns to ignore. Only probabilityBasis is reliable here:
  // the upstream guard can return before healthStatus is stamped (2026-10-28).
  const reg={sources:[{id:'policy.fedMeetings',frequency:'event'}],frequencies:{event:{freshnessDays:45}}};
  const s={fedMeetings:[
    {decisionDate:'2026-10-28',dataDate:'2026-10-28T00:00:00Z'},
    {decisionDate:'2026-12-09',dataDate:'2026-10-27',probabilityBasis:'awaiting_window',displayProbability:'—'},
  ]};
  const h=assessSnapshot(s,reg,'2026-10-28T03:05:00Z');
  const later=h.records.find(r=>r.id==='2026-12-09');
  assert.equal(later.health,'scheduled');
  assert.equal(later.reason,'未到定价窗口（决议前 14 天起自算）');
  assert.equal(h.counts.scheduled,1);
  assert.equal(s.fedMeetings[1].healthStatus,'scheduled');
  // Neither stale nor missing: the header must not charge it against freshness.
  assert.equal(h.counts.stale,0);
  assert.equal(h.counts.missing,0);
  assert.equal(s.staleCount,0);
});

test('a concluded FOMC meeting is resolved, never a stale alarm',()=>{
  // The 1.5-day policy window exists to police the *pricing* of an upcoming
  // decision. Once the decision date has passed the outcome is a fact and will
  // never publish again, so charging the pricing window against it turned every
  // archived meeting into a permanent stale row (the 09-16 meeting still read
  // `stale` three weeks after the decision, teaching readers to ignore the panel).
  const reg={sources:[{id:'policy.fedMeetings',frequency:'event'}],frequencies:{event:{freshnessDays:45}}};
  const s={fedMeetings:[
    {decisionDate:'2026-09-16',dataDate:'2026-09-17T17:10:00+08:00',targetRanges:[{lower:4.0,upper:4.25,probability:92}]},
    {decisionDate:'2026-10-28',dataDate:'2026-10-19T18:10:00+08:00'},
  ]};
  const h=assessSnapshot(s,reg,'2026-10-22T02:00:00Z');
  assert.equal(h.records.find(r=>r.id==='2026-09-16').health,'resolved');
  assert.equal(h.records.find(r=>r.id==='2026-09-16').reason,'会议已闭幕，决议结果已落定');
  assert.equal(s.fedMeetings[0].healthStatus,'resolved');
  // 2026-12-14 审计 MW-008 负向用例：会议已闭幕但结果为空，不能记 resolved。
  // 12-09 的实际形态就是 targetRanges=[] + dataDate 停在上一会 + 会前解释文本。
  {
    const s2={fedMeetings:[{decisionDate:'2026-12-09',dataDate:'2026-10-28T18:00:00+08:00',targetRanges:[],
      interpretation:'决议尚有 3 天，但 ZQ 主连按会议月切分解出概率 235%（越界）'}]};
    const h2=assessSnapshot(s2,reg,'2026-12-14T02:00:00Z');
    const rec=h2.records.find(r=>r.id==='2026-12-09');
    assert.equal(rec.health,'manual','空结果的已闭幕会议必须等人工补录，不得冒充 resolved');
    assert.ok(/尚未录入/.test(rec.reason||''),'理由要写明结果未录入');
  }
  // Resolved meetings are conclusions, not gaps: they must not inflate the
  // stale/missing counts or the aggregate staleCount the header renders.
  assert.equal(h.counts.stale,1);
  assert.equal(h.counts.missing,0);
  assert.equal(s.staleCount,1);
  // An upcoming meeting keeps the normal pricing window (a fresh quote is
  // fresh; only a quote left untouched for 2+ days flips to stale).
  assert.equal(h.records.find(r=>r.id==='2026-10-28').health,'stale');
  // On the decision date itself the meeting is still pricing until the
  // statement is out (14:00 ET ≈ 18:00–19:00Z); from 20:00Z it is a fact.
  assert.equal(assessSnapshot({fedMeetings:[{decisionDate:'2026-10-22',dataDate:'2026-10-21T18:10:00+08:00'}]},reg,'2026-10-22T02:00:00Z').records[0].health,'fresh');
  assert.equal(assessSnapshot({fedMeetings:[{decisionDate:'2026-10-22',dataDate:'2026-10-21T18:10:00+08:00',targetRanges:[{lower:4.0,upper:4.25,probability:95}]}]},reg,'2026-10-22T21:00:00Z').records[0].health,'resolved');
});
