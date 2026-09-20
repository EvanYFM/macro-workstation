export const MACRO_SERIES = [
  {id:'cpi',group:'inflation',name:'CPI / 核心CPI',ids:['CPIAUCSL','CPILFESL','CPIAUCNS','CPILFENS'],mode:'inflation',frequency:'monthly',provider:'BLS via FRED',lag:20},
  {id:'pce',group:'inflation',name:'PCE / 核心PCE',ids:['PCEPI','PCEPILFE'],mode:'inflation',frequency:'monthly',provider:'BEA via FRED',lag:35},
  {id:'nfp',group:'employment',name:'非农就业变化',ids:['PAYEMS'],mode:'difference',frequency:'monthly',provider:'BLS via FRED',lag:10},
  {id:'unemployment',group:'employment',name:'失业率 / Sahm',ids:['UNRATE','SAHMREALTIME'],mode:'pair',frequency:'monthly',provider:'BLS / Sahm via FRED',lag:10},
  {id:'jolts',group:'employment',name:'JOLTS职位空缺',ids:['JTSJOL'],mode:'thousands',frequency:'monthly',provider:'BLS via FRED',lag:40},
  {id:'realConsumption',group:'growth',name:'实际个人消费',ids:['PCEC96'],mode:'growth',frequency:'monthly',provider:'BEA via FRED',lag:35},
  {id:'initialClaims4w',group:'employment',name:'初请失业金4周均值',ids:['IC4WSA'],mode:'claims',frequency:'weekly',provider:'U.S. DOL via FRED',lag:7},
];

import { fetchFredRows, loadFredKey } from "./fred-api.mjs";

/**
 * Pick the description that matches the basis actually used for this reading.
 *
 * The SOFR instruments have two fillable paths: the futures path implies a rate
 * from the price (100 - price), while the `directRate` fallback is already a
 * spot rate. The static text in `yahooConfig` only explains the futures maths,
 * so a fallback run used to ship a value annotated with a calculation that
 * never happened — the number was right and the explanation was wrong.
 *
 * `fallbackText` is returned untouched for every non-directRate case, so only
 * the two SOFR ids are affected.
 */
export function resolveInterpretation(id, fallbackText, data) {
  if (!data?.directRate) return fallbackText;
  if (id === "sofr3m") return "即期 CME Term SOFR 3M 参考利率（SR3=F 期货隐含报价不可用时的回退）；这是当下三个月的利率水平，不是期货隐含的前瞻利率，与降息路径定价不可直接比较。";
  if (id === "ois1y") return "12M Term SOFR 即期参考利率（1Y OIS 掉期固定端不可用时的回退）；与真正的 1Y OIS 存在基差，仅作方向参考。";
  return fallbackText;
}

export function parseSeriesCsv(text,id) {
  const lines=text.trim().split(/\r?\n/); const header=lines.shift()?.split(',');
  if(!['observation_date','DATE'].includes(header?.[0]) || header?.[1]!==id)throw new Error('Unexpected FRED CSV header: '+id);
  const rows=lines.map(l=>l.split(',')).filter(([d,v])=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&v!=='.'&&v!==''&&Number.isFinite(Number(v))).map(([date,value])=>({date,value:Number(value)}));
  if(rows.length<2 || new Set(rows.map(r=>r.date)).size!==rows.length)throw new Error('Incomplete or duplicate series '+id);
  return rows.sort((a,b)=>a.date.localeCompare(b.date));
}

export function computeMacro(spec,series) {
  const common=series[0].filter(r=>series.every(s=>s.some(x=>x.date===r.date)));
  if(common.length<2)throw new Error('Not enough aligned periods');
  const latest=common.at(-1).date;
  const values=series.map(s=>s.find(r=>r.date===latest).value);
  const monthDate=(n)=>{const d=new Date(latest+'T00:00:00Z');d.setUTCMonth(d.getUTCMonth()-n);return d.toISOString().slice(0,10);};
  const pct=(rows,n)=>{const prior=rows.find(r=>r.date===monthDate(n));if(!prior || prior.value<=0)throw new Error('Missing exact base period');return (rows.find(r=>r.date===latest).value/prior.value-1)*100;};
  const priorDate=spec.frequency==='monthly'?monthDate(1):common.at(-2).date;
  const prev=series[0].find(r=>r.date===priorDate)?.value;
  if(!Number.isFinite(prev))throw new Error('Missing preceding period');
  let displayValue,change,details={};
  if(spec.mode==='inflation'){
    const yoy=(series.length===4?series.slice(2):series).map(s=>pct(s,12)),mom=series.slice(0,2).map(s=>pct(s,1));
    const core3mAnnualized=((1+pct(series[1],3)/100)**4-1)*100;
    displayValue=yoy.map(v=>v.toFixed(1)+'%').join(' / ');
    change='月环比 '+mom.map(v=>v.toFixed(2)+'%').join(' / ');
    details={yoy,mom,core3mAnnualized};
  } else if(spec.mode==='difference'){displayValue=(values[0]-prev).toFixed(0)+'K';change='前期总量 '+prev.toFixed(0)+'K';}
  else if(spec.mode==='pair'){displayValue=values.map(v=>v.toFixed(2)).join(' / ');change=(values[0]-prev).toFixed(2)+'pp';}
  else if(spec.mode==='thousands'){displayValue=(values[0]/1000).toFixed(3)+'M';change=(values[0]-prev).toFixed(0)+'K';}
  else if(spec.mode==='claims'){displayValue=(values[0]/1000).toFixed(2)+'K';change=((values[0]-prev)/1000).toFixed(2)+'K';}
  else {displayValue=values[0].toLocaleString('en-US')+'bn';change='月环比 '+pct(series[0],1).toFixed(2)+'%';}
  return {value:values[0],displayValue,change,period:spec.frequency==='monthly'?latest.slice(0,7):latest,
    dataDate:latest,dateBasis:'observation_period',frequencyKey:spec.frequency,details,
    source:{label:spec.provider+' · '+spec.ids.join('/'),url:'https://fred.stlouisfed.org/series/'+spec.ids[0]},
    interpretation:spec.mode==='inflation'?`CPI同比采用未季调系列，环比采用季调系列；PCE按BEA系列口径。核心3个月年化 ${details.core3mAnnualized.toFixed(2)}%。`: '官方统计序列，需结合趋势与修订；不直接推导交易方向。',
    signal:'统计观测',comparisonDate:priorDate};
}

export async function updateMacroSeries(snapshot,frequencies,fetchText,now=new Date()) {
  const selected=MACRO_SERIES.filter(s=>frequencies.has(s.frequency)); const cache=new Map();
  const fredKey=await loadFredKey();
  const cosd=(now.getUTCFullYear()-2)+'-01-01';
  const load=id=>{if(!cache.has(id))cache.set(id,fetchFredRows(fetchText,id,{key:fredKey,cosd}).catch(e=>{cache.delete(id);throw e;}));return cache.get(id);};
  const results={};
  await Promise.all(selected.map(async spec=>{
    const group=snapshot.macroPulse.find(g=>g.id===spec.group);
    let metric=group.metrics.find(m=>m.id===spec.id);
    if(!metric){metric={id:spec.id,name:spec.name,displayValue:'—',dataDate:'',period:'',change:'—',source:{label:spec.provider,url:'https://fred.stlouisfed.org/series/'+spec.ids[0]}};group.metrics.push(metric);}
    metric.lastAttemptAt=now.toISOString();
    try {
      const value=computeMacro(spec,await Promise.all(spec.ids.map(load)));
      if(value.dataDate>now.toISOString().slice(0,10) || (metric.period && value.period<metric.period))throw new Error('Future or older period rejected');
      // PublishedAt stays unknown unless verified separately; a fetch time is not a release time.
      const revised=metric.period===value.period && metric.displayValue!==value.displayValue;
      const oldValue=metric.displayValue;
      Object.assign(metric,value,{publishedAt:null,nextExpectedRelease:null,lastAttemptStatus:'updated',lastSuccessAt:now.toISOString(),revised});
      if(revised)metric.revision={previousDisplayValue:oldValue,detectedAt:now.toISOString()};
      delete metric.lastError;results['macro.'+spec.id]='updated';
    } catch(error){metric.lastAttemptStatus='failed';metric.lastError=error.message;results['macro.'+spec.id]='failed';}
  }));
  return results;
}
