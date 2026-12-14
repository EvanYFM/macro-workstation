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
    // Observation-period rows are stamped with the period START (2026-07-01 for
    // July PCE), not a release date. Older snapshots did not carry the
    // `dateBasis` tag at all, so every monthly macro row was aged from the
    // period start and read `stale` weeks before its publisher could have
    // released the next print. The registry now carries `publicationLagDays`
    // for exactly these rows; treat a row with a positive lag as an
    // observation period when it does not say otherwise. The tag is derived,
    // not written, so no snapshot field is mutated and older archives stay
    // byte-identical when re-read.
    const isObservation = item.dateBasis === 'observation_period' || (source?.publicationLagDays > 0 && !item.dateBasis);
    // Age is measured in CALENDAR DAYS (UTC), not elapsed milliseconds. A
    // daily series whose latest observation is 2026-09-16 is "4 days old" on
    // 2026-09-20 whether the run happens at 09:00 or 23:55 Beijing time.
    // Using the wall clock against a date-only stamp made the same data flip
    // between fresh and stale within a single afternoon (4.487d > the 4d
    // daily budget), which trains the reader to ignore the health panel.
    // UTC is used deliberately because every stamp in the pipeline is written
    // as an ISO/UTC instant; the matching UTC day boundary falls at 08:00 CST,
    // so an early-morning run before that is still the previous data day.
    const stamp = item.sourceUpdatedAt || (date ? date+'T00:00:00Z' : null);
    // Observation-period stamps are the period START (2026-07-01 for July PCE),
    // not a release date. Charging the whole period as "lateness" made July PCE
    // read as stale on 2026-09-21 while its August release was still days away —
    // the panel then showed a false alarm in the normal gap between releases.
    // Shift the stamp to the period end so age measures time since the data
    // stopped covering the present. Defined inline because assessSnapshot is
    // inlined into the page via toString() and cannot reference module helpers.
    const periodEnd = (startIso) => {
      const span = { daily:1, weekly:7, monthly:31, quarterly:92 }[frequency];
      if (!span || !startIso) return startIso;
      const d = new Date(Date.parse(startIso + 'T00:00:00Z'));
      if (!Number.isFinite(d.getTime())) return startIso;
      d.setUTCDate(d.getUTCDate() + span - 1);
      return d.toISOString().slice(0,10);
    };
    // 当月数据（period = 本月）的 periodEnd 会落在未来，直接算会触发下面的 age<-1「未来数据」判据，
    // 把当月刚发布的调查标记成 stale。把期末封顶到今天：本月数据 = 0 天龄，天然 fresh。
    const rawPeriodEnd = isObservation && date ? periodEnd(date) : null;
    const cappedPeriodEnd = rawPeriodEnd && Date.parse(rawPeriodEnd + 'T00:00:00Z') > now
      ? new Date(now).toISOString().slice(0, 10)
      : rawPeriodEnd;
    const effectiveStamp = cappedPeriodEnd ? cappedPeriodEnd+'T00:00:00Z' : stamp;
    const dayOf = (value) => {
      // Callers may pass a Date, an ISO string, or an epoch millisecond
      // number — `now` is already normalized to a number above, while the
      // stamp is always a string. Date.parse only accepts the string form,
      // so normalize to milliseconds first or every row would read as stale.
      const t = typeof value === "number" ? value : Date.parse(value);
      return Number.isFinite(t) ? Math.floor(t/86400000) : null;
    };
    const nowDay = dayOf(now), stampDay = dayOf(effectiveStamp);
    const age = (nowDay !== null && stampDay !== null) ? nowDay - stampDay : Infinity;
    let limit = source?.freshnessDays ?? registry.frequencies?.[frequency]?.freshnessDays ?? 4;
    // Observation-period labels are not release dates; allow publication lag only when explicit.
    if (isObservation) limit += source?.publicationLagDays ?? 0;
    // NOTE: this overwrites whatever `freshnessDays` the registry declares for
    // policy.fedMeetings (currently also 1.5), so editing the config alone will
    // NOT change FOMC freshness behaviour. Kept as-is to avoid altering the
    // panel's meaning in this change; prefer deleting this line if the intent
    // is to let policy.* be configured like every other source.
    //
    // A meeting whose decision date has passed is no longer an upcoming
    // pricing row — the outcome is a fact, and it will never "publish again".
    // Charging the 1.5-day pricing window against a concluded decision turned
    // every archived FOMC row into a permanent stale alarm (2026-10-22:
    // the 09-16 meeting sat beside live rows as `stale` three weeks after the
    // decision), which trains the reader to ignore the health panel. Resolved
    // meetings are labelled `resolved` and excluded from stale/missing counts.
    if(category==='policy') limit=1.5;
    // 只在决议真正公布后才算 closed：声明 14:00 ET = 18:00Z（夏令）/19:00Z（冬令）。
    // 原先只比日期，导致决议日 00:00Z 起就把当天会议写成「决议落地」——
    // 2026-10-28 页面在声明前 7 小时宣称已落地。20:00Z 是季节无关的上界，
    // 日更（北京时间 07:00 ≈ 23:00Z）仍能在当晚结清，成本只是当天多留一行「窗口内」。
    const decidedAtMs = category==='policy' && item.decisionDate ? Date.parse(item.decisionDate+'T20:00:00Z') : NaN;
    // 2026-12-14 审计 MW-008：原来只比日期，会议一过就写 resolved，哪怕结果为空。
    // 12-09 的实例：targetRanges=[]、dataDate 仍是 10-28、解释还是「决议尚有 3 天」，
    // 却被标 resolved——「已闭幕」不等于「拿到结果」。
    const hasResult = category==='policy' && Array.isArray(item.targetRanges) && item.targetRanges.length>0;
    const timePassed = Number.isFinite(decidedAtMs) && new Date(now).getTime() >= decidedAtMs;
    const resolved = timePassed && hasResult;
    // 已闭幕但结果没录入：按「待人工核验」处理，不进 resolved，也不冒充 fresh。
    const closedNoResult = timePassed && !hasResult;
    // 已排期但未到定价窗口的会议：不是过期数据，是「窗口未开」，不能计 stale。
    // 三个信号任一命中即认：本轮写出的 healthStatus/status，或数据层留下的
    // probabilityBasis=awaiting_window（上游被 Guard 提前 return 时的兜底）。
    const awaitingWindow = category==='policy' && (item.healthStatus === 'scheduled' || item.status === 'scheduled' || item.probabilityBasis === 'awaiting_window');
    const releaseOverdue = item.nextExpectedRelease && now > Date.parse(item.nextExpectedRelease)+86400000;
    // 还没到预计发布日：下期值尚不存在，age 再大也不是「采集落后」。
    // 2026-12-14 审计 MW-002：10 月的社零/工业/固投被标 stale，而 11 月数据 12-15 才发布。
    const pendingRelease = item.nextExpectedRelease && now < Date.parse(item.nextExpectedRelease);
    const missing = !date || item.displayValue==='—' || (item.value===null && !item.displayValue);
    const failed = item.lastAttemptStatus==='failed' || (category==='policy' && snapshot.fedPricingStatus?.status==='failed');
    const manual = ['manual','manual_verification_required'].includes(item.lastAttemptStatus);
    const status = resolved ? 'resolved' : closedNoResult ? 'manual' : pendingRelease ? 'lagging' : awaitingWindow ? 'scheduled' : missing ? 'missing' : !Number.isFinite(age) || age < -1 || age>limit || releaseOverdue ? 'stale' : 'fresh';
    const health = resolved ? 'resolved' : closedNoResult ? 'manual' : pendingRelease ? 'lagging' : awaitingWindow ? 'scheduled' : failed ? 'failed' : missing ? 'missing' : status==='stale' ? 'stale' : manual ? 'manual' : 'fresh';
    item.status=status; item.healthStatus=health;
    // basisGap：上游从未发布基期月（2026-11-15：BLS 2025-10 CPI），同比不可算属结构性缺口，
    // 不能笼统写成「超过时效」。这类项仍按 stale 计（读数确实落后一期），但理由要可审。
    item.lag=health==='resolved'?'会议已闭幕，决议结果已落定':closedNoResult?'会议已闭幕，但决议结果尚未录入（targetRanges 为空），需人工核验后补录':health==='lagging'?`等下期发布（预计 ${String(item.nextExpectedRelease||'').slice(0,10)}）；数据本身是官方最新，不算采集滞后`:health==='scheduled'?'未到定价窗口（决议前 14 天起自算）':health==='failed'?'最近采集失败；保留原值':health==='missing'?'未接入':health==='stale'?(item.basisGap?`本期不可比：${item.basisGap.missingMonth} 基期未发布（上游缺口），沿用上期读数`:'超过观察时效，请核验发布'):health==='manual'?'待人工核验':'窗口内可用，非实时承诺';
    rows.push({key:source?.id || category+'.'+id,id,name:item.name || 'FOMC '+id,category,frequency,date:date||null,status,health,source:item.source,reason:item.lag});
  });
  add(snapshot.indicators,'indicator');
  add((snapshot.marketGroups||[]).flatMap(g=>g.instruments||[]),'market');
  add((snapshot.macroPulse||[]).flatMap(g=>g.metrics||[]),'macro');
  // 审计 MW-002：中国宏观此前不在扫描范围，导致 SCFIS / EIA 库存等抓取失败
  // 即使被 retained 保留旧值也无健康告警。补入后这些陈旧值会自然落到 stale。
  add((snapshot.chinaMacro&&snapshot.chinaMacro.metrics)||[],'china');
  add(snapshot.treasuryObservations,'treasury');add(snapshot.fedMeetings,'policy');
  // One source displayed twice counts once; retain the worse state.
  const rank={fresh:0,resolved:0,scheduled:1,manual:1,stale:2,missing:3,failed:4}; const unique=new Map();
  rows.forEach(r=>{const key=r.category==='policy'?r.key+'.'+r.id:r.id;const old=unique.get(key);if(!old || rank[r.health]>rank[old.health])unique.set(key,r);});
  const records=[...unique.values()];const counts={fresh:0,lagging:0,stale:0,missing:0,failed:0,manual:0,scheduled:0};records.forEach(r=>{if(r.health!=='resolved')counts[r.health]++;});
  snapshot.staleCount=records.filter(r=>!['fresh','resolved','scheduled'].includes(r.health)).length;
  for(const group of snapshot.macroPulse||[]) {
    const metrics=group.metrics||[];
    const off=metrics.filter(m=>m.healthStatus&&m.healthStatus!=='fresh');
    // Never degrade to a "N items stale, judgement pending" placeholder: a stale
    // reading is still the latest one we have, so report it with its date and
    // name the off-window items as an explicit caveat instead of dropping the read.
    const label=m=>m.name || m.id || '未命名指标';
    const read=metrics.map(m=>`${label(m)} ${m.displayValue}（${m.period || m.dataDate || '日期未列示'}）`).join('；');
    group.conclusion=read + (off.length
      ? `；其中 ${off.map(label).join('、')} 已超出时效窗口，方向判断以未过期项为主`
      : '');
    group.freshCount=metrics.length-off.length;
    group.staleCount=off.filter(m=>m.healthStatus==='stale').length;
    group.missingCount=off.filter(m=>!['stale','fresh'].includes(m.healthStatus)).length;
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

/**
 * A source label that embeds its own capture/observation date must not be older
 * than the value it describes. This catches the failure mode where a refresh
 * replaces the number but skips the label — the row then carries today's value
 * under last month's provenance, so a reader auditing the source is misled even
 * though every freshness number looks correct.
 *
 * The threshold is deliberately generous: a label may legitimately name a
 * capture time a few days before the data date (a Friday close read the
 * following Monday). The defect being guarded is a label stranded by a
 * *previous release cycle*, which is weeks away, not days.
 *
 * Returns one entry per offending row; empty array means clean.
 */
export const LABEL_DRIFT_DAYS = 7;

export function sourceLabelDrift(snapshot, driftDays = LABEL_DRIFT_DAYS) {
  const DATE_IN_LABEL = /(20\d{2})-(\d{2})-(\d{2})/;
  const rows = [
    ...(snapshot.indicators||[]),
    ...(snapshot.marketGroups||[]).flatMap(g=>g.instruments||[]),
    ...(snapshot.macroPulse||[]).flatMap(g=>g.metrics||[]),
    ...(snapshot.treasuryObservations||[]),
  ];
  const out = [];
  for (const item of rows) {
    const label = item.source?.label;
    const dataDate = String(item.dataDate || '').match(/^\d{4}-\d{2}-\d{2}/)?.[0];
    if (!label || !dataDate) continue;
    const found = label.match(DATE_IN_LABEL);
    if (!found) continue;
    // A label legitimately records when the value was captured, which may be a
    // day or two before its data date (a Friday close read on Saturday, a
    // hand-off stamped with its fetch time). Only flag the label as drifted
    // once it is clearly older than the value it is attached to — the defect
    // this guards is a label left behind by a *previous* release cycle, not a
    // small capture-vs-observation offset.
    const gapDays = (Date.parse(dataDate) - Date.parse(found[0])) / 86400000;
    if (gapDays >= driftDays) {
      out.push({ id:item.id, dataDate, labelDate:found[0], gapDays, label });
    }
  }
  return out;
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
