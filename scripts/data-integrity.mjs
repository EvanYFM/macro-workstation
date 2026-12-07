export function parseGdpNow(html) {
  const text=html.replace(/<[^>]+>/g," ").replace(/&nbsp;|&#160;/g," ").replace(/\s+/g," ");
  const valueMatch=text.match(/GDPNow model estimate[\s\S]{0,180}?real GDP growth[\s\S]{0,120}?([+−-]?\d+(?:\.\d+)?)\s*percent/i)
    ?? text.match(/GDPNow[\s\S]{0,240}?([+−-]?\d+(?:\.\d+)?)\s*%/i);
  const dateMatch=text.match(/(?:Last updated|Updated)\s*:?\s*([A-Z][a-z]+\s+\d{1,2},\s+20\d{2})/i);
  const period=text.match(/Latest GDPNow Estimate for\s+(20\d{2}):?Q([1-4])/i) ?? text.match(/(20\d{2})\s*(?:[: -])?\s*Q([1-4])/i);
  if(!valueMatch||!dateMatch)throw new Error("GDPNow page parse failed");
  const value=Number(valueMatch[1].replace("−","-")), date=new Date(dateMatch[1]+" 12:00:00 UTC");
  if(!Number.isFinite(value)||Math.abs(value)>100||!Number.isFinite(date.getTime()))throw new Error("GDPNow invalid observation");
  return {value,dataDate:date.toISOString().slice(0,10),period:period?`${period[1]}Q${period[2]}`:null};
}
export function observationDates(snapshot){
  const rows=[...(snapshot.fedMeetings||[]),...(snapshot.treasuryObservations||[]),...(snapshot.indicators||[]),...(snapshot.marketGroups||[]).flatMap(x=>x.instruments||[]),...(snapshot.macroPulse||[]).flatMap(x=>x.metrics||[])];
  return rows.map(x=>String(x.dataDate||"").match(/^\d{4}-\d{2}-\d{2}/)?.[0]).filter(Boolean).sort();
}
/**
 * P0-2 研究观点复核 SLA：由 reviewedAt + reviewCycleDays 派生 nextReviewDue（应复核日）。
 * 只产出数据支撑；UI 徽标渲染在 garden 的 renderResearchViews（Day 6 强化）。
 * 不做日期虚构：reviewedAt 缺失或非法时返回 null 字段，而不是猜一个日期。
 */
export function computeReviewSla(views, now = new Date()) {
  const cycle = Number.isInteger(views?.reviewCycleDays) && views.reviewCycleDays > 0 ? views.reviewCycleDays : 14;
  const reviewedAt = String(views?.reviewedAt ?? "").match(/^\d{4}-\d{2}-\d{2}/)?.[0];
  if (!reviewedAt) return { reviewCycleDays: cycle, nextReviewDue: null, overdueDays: null, daysLeft: null };
  const dueMs = Date.parse(reviewedAt + "T00:00:00Z") + cycle * 86400000;
  const due = new Date(dueMs).toISOString().slice(0, 10);
  const nowMs = typeof now === "number" ? now : Date.parse(now);
  const diffDays = Math.floor((nowMs - dueMs) / 86400000);
  return {
    reviewCycleDays: cycle,
    nextReviewDue: due,
    overdueDays: diffDays > 0 ? diffDays : 0,
    daysLeft: diffDays < 0 ? Math.ceil(-diffDays) : 0,
  };
}
export function recordAttempt(state,frequency,status,now){
  state.lastAttemptAt??={};state.lastSuccessAt??={};state.retryAfter??={};state.lastCheckedAt??={};
  state.lastAttemptAt[frequency]=now;
  // 审计 MW-005：三者语义必须分开，否则 partial 会让 lastCheckedAt 停在几个月前，
  // 读起来像「这个频率几周没跑」，实际是「跑了但数据不全」。
  //   lastAttemptAt  = 上一次发起采集的时间（无论成败）
  //   lastCheckedAt  = 上一次完成检查的时间（partial 也算检查过）
  //   lastSuccessAt  = 上一次数据完整的时间（只有全部就绪才更新）
  state.lastCheckedAt[frequency]=now;
  const success=["updated","checked_success","no_new_observation"].includes(status);
  if(success){state.lastSuccessAt[frequency]=now;delete state.retryAfter[frequency];}
  else state.retryAfter[frequency]=new Date(new Date(now).getTime()+(status==="manual_verification_required"?24:1)*3600000).toISOString();
}

