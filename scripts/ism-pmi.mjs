import { loadFredKey } from "./fred-api.mjs";

export function parseIsm(html,kind) {
  const text=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&reg;|&#174;|®/g,'').replace(/\s+/g,' ');
  const monthNames=['January','February','March','April','May','June','July','August','September','October','November','December'];
  const period=text.match(new RegExp('('+monthNames.join('|')+') (20\\d{2}) ISM\\s*'+kind+' PMI'));
  const value=text.match(new RegExp(kind+' PMI\\s*(?:at|registered)\\s*(\\d+(?:\\.\\d+)?)'));
  if(!period||!value)throw new Error('Unrecognized ISM '+kind+' report');
  const n=Number(value[1]);if(n<0||n>100)throw new Error('Invalid PMI');
  return {value:n,displayValue:n.toFixed(1),period:period[2]+'-'+String(monthNames.indexOf(period[1])+1).padStart(2,'0'),change:'详见官方分项',dateBasis:'observation_period'};
}

export async function updateIsm(snapshot,fetchText,now=new Date()) {
  const root='https://www.ismworld.org';
  const landing=await fetchText(root+'/supply-management-news-and-reports/reports/ism-pmi-reports/');
  const links=[...landing.matchAll(/href=["']([^"']+)["']/g)].map(m=>new URL(m[1],root));
  const results={};
  const fredKey=await loadFredKey();
  for(const [id,slug,kind,seriesId] of [['ismMfg','pmi','Manufacturing','NAPM'],['ismServices','services','Services','NAPMSDI']]) {
    const item=snapshot.macroPulse.flatMap(g=>g.metrics).find(m=>m.id===id);item.lastAttemptAt=now.toISOString();
    // Primary: FRED monthly series (official ISM distribution; reachable where
    // ismworld.org's Akamai wall blocks scripted access). Fallback: ISM site crawl.
    try {
      if(!fredKey)throw new Error('No FRED API key');
      const apiUrl=`https://api.stlouisfed.org/fred/series/observations?series_id=${seriesId}&api_key=${encodeURIComponent(fredKey)}&file_type=json&sort_order=desc&limit=3`;
      const obs=JSON.parse(await fetchText(apiUrl)).observations.filter(o=>o.value!=='.');
      if(!obs.length)throw new Error('FRED '+seriesId+' empty');
      const latest=obs[0];
      const value=Number(latest.value);const period=latest.date.slice(0,7);
      if(value<0||value>100)throw new Error('Invalid PMI range');
      if(period<item.period || period>now.toISOString().slice(0,7))throw new Error('Older/future ISM period');
      Object.assign(item,{value,displayValue:value.toFixed(1),period,change:'详见官方分项',dateBasis:'observation_period'},
        {dataDate:period+'-01',publishedAt:null,source:{label:'ISM '+kind+' PMI (FRED '+seriesId+')',url:'https://fred.stlouisfed.org/series/'+seriesId},interpretation:'PMI高于50表示该行业扩张；需结合环比及新订单，不等同GDP增速。',signal:'行业调查',lastAttemptStatus:'updated',lastSuccessAt:now.toISOString()});
      results['macro.'+id]='updated';
      continue;
    }catch(fredError){ item.lastError='FRED path: '+fredError.message; }
    try {
      const url=links.find(u=>u.origin===root&&new RegExp('/ism-pmi-reports/'+slug+'/[a-z]+/$').test(u.pathname));
      if(!url)throw new Error('Current ISM report link missing');
      const parsed=parseIsm(await fetchText(url.href),kind);
      if(parsed.period<item.period || parsed.period>now.toISOString().slice(0,7))throw new Error('Older/future ISM period');
      Object.assign(item,parsed,{dataDate:parsed.period+'-01',publishedAt:null,source:{label:'ISM '+kind+' PMI',url:url.href},interpretation:'PMI高于50表示该行业扩张；需结合环比及新订单，不等同GDP增速。',signal:'行业调查',lastAttemptStatus:'updated',lastSuccessAt:now.toISOString()});
      results['macro.'+id]='updated';
    }catch(error){
      // ISM has no reliable scripted source (FRED distribution was withdrawn;
      // ismworld.org is JS-rendered behind Akamai). Keep the monthly item in
      // manual-verification state instead of failed — the value must be read
      // from the ISM release by hand on publication day (see docs guide).
      item.lastAttemptStatus='manual_verification_required';
      item.lastError=((item.lastError||'')+' | '+error.message).slice(0,400);
      results['macro.'+id]='manual';
    }
  }
  return results;
}
