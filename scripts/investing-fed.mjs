export const FED_SOURCE = { label: 'Investing.com Fed Rate Monitor', url: 'https://www.investing.com/central-banks/fed-rate-monitor' };

// Accept the public page HTML or its visible text. Never infer missing outcomes.
export function parseInvestingFed(input, now = new Date()) {
  const text = input.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ').replace(/&ndash;|&#8211;/g, '–').replace(/&mdash;|&#8212;/g, '—')
    .replace(/\s+/g, ' ');
  const blocks = [...text.matchAll(/Meeting Time:\s*([A-Z][a-z]{2}\s+\d{1,2},\s+\d{4})\s+([\s\S]*?)Updated:\s*([A-Z][a-z]{2}\s+\d{1,2},\s+\d{4}\s+\d{1,2}:\d{2}\s*[AP]M\s+(?:EDT|EST))/g)];
  const meetings = [];
  for (const [, date, body, timestamp] of blocks) {
    const decisionDate = new Date(date + ' 12:00:00 GMT').toISOString().slice(0,10);
    if (decisionDate < now.toISOString().slice(0,10)) continue;
    const table = body.split('Target Rate')[1];
    if (!table || !/Current Probability/.test(table)) throw new Error('Missing target-rate table');
    const rows = [...table.matchAll(/(\d+\.\d+)\s*[-–]\s*(\d+\.\d+)\s*\|?\s*(\d+(?:\.\d+)?%|—|–)\s*\|?\s*(\d+(?:\.\d+)?%|—|–)\s*\|?\s*(\d+(?:\.\d+)?%|—|–)/g)];
    const targetRanges = rows.map(([,lower,upper,current,day,week]) => ({
      lower: Number(lower), upper: Number(upper),
      probability: current.endsWith('%') ? Number(current.slice(0,-1)) : null,
      previousDayProbability: day.endsWith('%') ? Number(day.slice(0,-1)) : null,
      previousWeekProbability: week.endsWith('%') ? Number(week.slice(0,-1)) : null,
    }));
    if (!targetRanges.length || targetRanges.some(r => r.upper <= r.lower || [r.probability,r.previousDayProbability,r.previousWeekProbability].some(p => p !== null && (!Number.isFinite(p) || p < 0 || p > 100)))) throw new Error('Invalid target ranges');
    if (new Set(targetRanges.map(r=>r.lower)).size !== targetRanges.length) throw new Error('Duplicate target ranges');
    const total = targetRanges.reduce((s,r)=>s+(r.probability ?? 0),0);
    if (Math.abs(total-100) > 0.3) throw new Error('Current probabilities do not sum to 100%');
    const sourceUpdatedAt = new Date(timestamp.replace(/(\d)(AM|PM)/,'$1 $2').replace('EDT','GMT-0400').replace('EST','GMT-0500')).toISOString();
    if (new Date(sourceUpdatedAt) > now || now-new Date(sourceUpdatedAt)>7*86400000) throw new Error('Source timestamp is future-dated or more than 7 days old');
    const modal = targetRanges.filter(r=>r.probability!==null).reduce((a,b)=>a.probability>=b.probability?a:b);
    meetings.push({ meetingDate:decisionDate, decisionDate, probabilityBasis:'target_rate_distribution', targetRanges,
      displayProbability: modal.probability.toFixed(1)+'%', dataDate:sourceUpdatedAt, sourceUpdatedAt,
      checkedAt:now.toISOString(), source:FED_SOURCE, confidence:'中',
      interpretation:`最可能目标区间 ${modal.lower.toFixed(2)}–${modal.upper.toFixed(2)}%，概率 ${modal.probability.toFixed(1)}%。这是届时目标利率分布，不是相对上次会议的加息概率。` });
  }
  if (!meetings.length || new Set(meetings.map(m=>m.decisionDate)).size!==meetings.length) throw new Error('No valid unique upcoming meetings');
  return meetings.sort((a,b)=>a.decisionDate.localeCompare(b.decisionDate));
}

export function applyInvestingFed(snapshot, meetings) {
  // Validate the complete batch before replacing existing data.
  for (const m of meetings) {
    const prior = snapshot.fedMeetings.find(p=>p.decisionDate===m.decisionDate);
    if (prior?.sourceUpdatedAt && prior.sourceUpdatedAt>m.sourceUpdatedAt) throw new Error('Older Investing observation retained');
  }
  snapshot.fedMeetings = meetings.slice(0,3);
  snapshot.fedPricingStatus = { provider:FED_SOURCE.label, status:'updated', checkedAt:meetings[0].checkedAt };
}
