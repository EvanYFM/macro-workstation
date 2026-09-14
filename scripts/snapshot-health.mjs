// Self-contained so the default static frontend can run the identical rules.
export function assessSnapshot(snapshot, registry, now = Date.now()) {
  now = Number(new Date(now));
  const sourceFor = (id, category) => (registry.sources || []).find(s => s.id === category+'.'+id || s.target?.split('.').at(-1) === id);
  const rows = [];
  const add = (items, category) => (items || []).forEach(item => {
    const id = item.id || item.decisionDate;
    const source = category === 'policy' ? (registry.sources || []).find(s=>s.id==='policy.fedMeetings') : sourceFor(id, category);
    const frequency = item.frequencyKey || source?.frequency || ({'日频':'daily','周频':'weekly','月频':'monthly','季频':'quarterly'}[item.frequency]) || (category==='macro'?'monthly':'daily');
    const dates = String(item.sourceUpdatedAt || item.dataDate || '').match(/\d{4}-\d{2}-\d{2}/g) || [];
    const date = dates.sort()[0]; // composite rows are only as current as their oldest input
    const stamp = item.sourceUpdatedAt || (date ? date+'T00:00:00Z' : null);
    const age = stamp ? (now-Date.parse(stamp))/86400000 : Infinity;
    let limit = source?.freshnessDays ?? registry.frequencies?.[frequency]?.freshnessDays ?? 4;
    // Observation-period labels are not release dates; allow publication lag only when explicit.
    if (item.dateBasis === 'observation_period') limit += source?.publicationLagDays ?? 0;
    if(category==='policy') limit=1.5;
    const releaseOverdue = item.nextExpectedRelease && now > Date.parse(item.nextExpectedRelease)+86400000;
    const missing = !date || item.displayValue==='—' || (item.value===null && !item.displayValue);
    const failed = item.lastAttemptStatus==='failed' || (category==='policy' && snapshot.fedPricingStatus?.status==='failed');
    const manual = ['manual','manual_verification_required'].includes(item.lastAttemptStatus);
    const status = missing ? 'missing' : !Number.isFinite(age) || age < -1 || age>limit || releaseOverdue ? 'stale' : 'fresh';
    const health = failed ? 'failed' : missing ? 'missing' : status==='stale' ? 'stale' : manual ? 'manual' : 'fresh';
    item.status=status; item.healthStatus=health;
    item.lag=health==='failed'?'最近采集失败；保留原值':health==='missing'?'未接入':health==='stale'?'超过观察时效，请核验发布':health==='manual'?'待人工核验':'窗口内可用，非实时承诺';
    rows.push({key:source?.id || category+'.'+id,id,name:item.name || 'FOMC '+id,category,frequency,date:date||null,status,health,source:item.source,reason:item.lag});
  });
  add(snapshot.indicators,'indicator');
  add((snapshot.marketGroups||[]).flatMap(g=>g.instruments||[]),'market');
  add((snapshot.macroPulse||[]).flatMap(g=>g.metrics||[]),'macro');
  add(snapshot.treasuryObservations,'treasury');add(snapshot.fedMeetings,'policy');
  // One source displayed twice counts once; retain the worse state.
  const rank={fresh:0,manual:1,stale:2,missing:3,failed:4}; const unique=new Map();
  rows.forEach(r=>{const key=r.category==='policy'?r.key+'.'+r.id:r.id;const old=unique.get(key);if(!old || rank[r.health]>rank[old.health])unique.set(key,r);});
  const records=[...unique.values()];const counts={fresh:0,stale:0,missing:0,failed:0,manual:0};records.forEach(r=>counts[r.health]++);
  snapshot.staleCount=records.filter(r=>r.health!=='fresh').length;
  for(const group of snapshot.macroPulse||[]) {
    const invalid=group.metrics.filter(m=>m.healthStatus!=='fresh');
    group.conclusion=invalid.length ? `${invalid.length}项证据过期、缺失或待核验，当前${group.name}判断待确认` : group.metrics.map(m=>`${m.name} ${m.displayValue}（${m.period || m.dataDate}）`).join('；');
  }
  return {evaluatedAt:new Date(now).toISOString(),counts,total:records.length,records};
}

export function alignedDifference(left, right) {
  const values=new Map(right.map(r=>[r.date,r.value]));
  const rows=left.filter(r=>Number.isFinite(r.value)&&Number.isFinite(values.get(r.date))).map(r=>({date:r.date,value:r.value-values.get(r.date)})).sort((a,b)=>a.date.localeCompare(b.date));
  if(rows.length<2)throw new Error('Not enough same-date observations');
  return {...rows.at(-1),previous:rows.at(-2).value,previousDate:rows.at(-2).date,rows};
}

export function curveDescription(two, ten, toleranceBp=0.1) {
  if(!Number.isFinite(two)||!Number.isFinite(ten))return '曲线变化待核验';
  const move=(ten-two)*100;
  return Math.abs(move)<=toleranceBp ? '曲线基本平行移动' : move>0 ? '曲线趋陡' : '曲线趋平';
}

export function evaluateRules(snapshot, now=Date.now()) {
  const all=[...(snapshot.indicators||[]),...(snapshot.marketGroups||[]).flatMap(g=>g.instruments||[])];
  return (snapshot.validationRules||[]).map(rule=>{
    const item=all.find(i=>i.id===rule.indicatorId);
    const valid=Number.isFinite(item?.value);
    const triggered=valid && (rule.operator==='gt'?item.value>rule.threshold:rule.operator==='gte'?item.value>=rule.threshold:rule.operator==='lt'?item.value<rule.threshold:item.value<=rule.threshold);
    const expired=!rule.validUntil || now>Date.parse(rule.validUntil);
    return {...rule,currentValue:item?.displayValue||'—',dataDate:item?.dataDate||null,triggered,status:!valid?'missing':triggered?'triggered':expired?'review_required':item.healthStatus!=='fresh'?'unverified':'not_triggered',needsReview:expired||item?.healthStatus!=='fresh'};
  });
}
