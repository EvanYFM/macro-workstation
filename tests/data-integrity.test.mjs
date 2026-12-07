import {test} from "node:test";import assert from "node:assert/strict";import {mkdtemp,writeFile,rm} from "node:fs/promises";import os from "node:os";import path from "node:path";
import {parseGdpNow,recordAttempt,observationDates,computeReviewSla} from "../scripts/data-integrity.mjs";
import {assertTarget,assertClean,assertHistory,validatePublicTree} from "../scripts/publish-guards.mjs";
test("GDPNow sign, zero and next year",()=>{for(const value of [-1.2,0,2.3]){const x=parseGdpNow(`GDPNow model estimate real GDP growth ${value} percent Updated January 10, 2027 Latest GDPNow Estimate for 2027:Q1`);assert.equal(x.value,value);assert.equal(x.dataDate,"2027-01-10");}assert.throws(()=>parseGdpNow("changed page"));});
test("failure and manual work do not advance successful check time",()=>{let s={lastCheckedAt:{monthly:"old"}};recordAttempt(s,"monthly","manual_verification_required","2026-09-13T00:00:00Z");// MW-005：lastCheckedAt 记录「检查过」，partial/manual 也应推进；lastSuccessAt 才代表数据完整
assert.equal(s.lastCheckedAt.monthly,"2026-09-13T00:00:00Z");assert.equal(s.lastSuccessAt.monthly,undefined);recordAttempt(s,"daily","failed","2026-09-13T00:00:00Z");assert.equal(s.retryAfter.daily,"2026-09-13T01:00:00.000Z");recordAttempt(s,"daily","updated","2026-09-13T02:00:00Z");assert.equal(s.lastSuccessAt.daily,"2026-09-13T02:00:00Z");});
test("observation date is not build time",()=>assert.deepEqual(observationDates({asOf:"2026-09-13",indicators:[{dataDate:"2026-09-09"}]}),["2026-09-09"]));
test("publisher refuses wrong owner, dirty checkout and history loss",()=>{assert.throws(()=>assertTarget("https://github.com/Other/macro-workstation-site.git","EvanYFM/macro-workstation-site"));assert.doesNotThrow(()=>assertTarget("git@github.com:EvanYFM/macro-workstation-site.git","EvanYFM/macro-workstation-site"));assert.throws(()=>assertClean("?? notes.txt"));assert.throws(()=>assertHistory({historyDates:["2026-07-16"]},{historyDates:[]}));});
test("a backward latestDate is refused unless the operator names the exact previous value",()=>{
  const previous={historyDates:["2026-11-01"],latestDate:"2026-11-01"};
  const next={historyDates:["2026-11-01"],latestDate:"2026-10-30"};
  assert.throws(()=>assertHistory(previous,next),/move data backward/);
  // Naming a different value must not open the door for a genuine rollback.
  assert.throws(()=>assertHistory(previous,next,{allowLatestDateRegression:"2026-10-28"}),/move data backward/);
  assert.doesNotThrow(()=>assertHistory(previous,next,{allowLatestDateRegression:"2026-11-01"}));
  // History dates are still protected under the override.
  assert.throws(()=>assertHistory(previous,{historyDates:[],latestDate:"2026-11-01"},{allowLatestDateRegression:"2026-11-01"}),/remove history/);
});
test("public allowlist rejects private files",async()=>{const d=await mkdtemp(path.join(os.tmpdir(),"publish-test-"));try{await writeFile(path.join(d,"journal.json"),"{}");await assert.rejects(validatePublicTree(d),/allowlist/);}finally{await rm(d,{recursive:true,force:true});}});
test("review SLA derives a due date and flags overdue without inventing dates",()=>{
  const onTime=computeReviewSla({reviewedAt:"2026-09-16",reviewCycleDays:14},"2026-09-20T00:00:00Z");
  assert.equal(onTime.nextReviewDue,"2026-09-30");
  assert.equal(onTime.daysLeft,10);
  assert.equal(onTime.overdueDays,0);
  const overdue=computeReviewSla({reviewedAt:"2026-09-16",reviewCycleDays:14},"2026-10-23T00:00:00Z");
  assert.equal(overdue.nextReviewDue,"2026-09-30");
  assert.equal(overdue.overdueDays,23);
  assert.equal(overdue.daysLeft,0);
  // 缺 reviewedAt 不猜日期，只保留周期。
  const missing=computeReviewSla({reviewCycleDays:7},"2026-10-23T00:00:00Z");
  assert.equal(missing.nextReviewDue,null);
  assert.equal(missing.overdueDays,null);
  assert.equal(missing.reviewCycleDays,7);
  // 非法周期回退默认 14。
  assert.equal(computeReviewSla({reviewedAt:"2026-09-16",reviewCycleDays:-3},"2026-09-20T00:00:00Z").reviewCycleDays,14);
});
