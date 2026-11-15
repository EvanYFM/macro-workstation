export const MACRO_SERIES = [
  {id:'cpi',group:'inflation',name:'CPI（总体 / 核心）',ids:['CPIAUCSL','CPILFESL','CPIAUCNS','CPILFENS'],mode:'inflation',frequency:'monthly',provider:'BLS via FRED',lag:20},
  // CPI 同比分项拆解：食品/能源/核心商品/住房/超级核心服务 各自对总同比的贡献（pp）。
  // 贡献 = 相对重要性权重 × 分项同比。**权重必须显式配置**（BLS 每年 12 月更新相对重要性），
  // 直接拿分项指数相减是错的：各分项指数基期/覆盖不同，相减得到的不是可加总的支出份额指数。
  // weights.source 写明来源与生效年份；缺失时不输出贡献（不虚构）。
  {id:'cpiBreakdown',group:'inflation',name:'CPI 分项贡献',ids:['CPIAUCSL','CPIFABSL','CPIENGSL','CUSR0000SACL1E','CUSR0000SAH1','CPILFESL'],mode:'cpi-breakdown',frequency:'monthly',provider:'BLS via FRED',lag:20,
    weights:{year:2024,source:'BLS CPI 相对重要性（2024 年 12 月），每年 12 月更新',food:13.719,energy:6.378,coreGoods:19.290,shelter:35.680,coreServices:60.653}},
  {id:'pce',group:'inflation',name:'PCE（总体 / 核心）',ids:['PCEPI','PCEPILFE'],mode:'inflation',frequency:'monthly',provider:'BEA via FRED',lag:35},
  {id:'nfp',group:'employment',name:'非农就业变化',ids:['PAYEMS'],mode:'difference',frequency:'monthly',provider:'BLS via FRED',lag:10},
  {id:'unemployment',group:'employment',name:'失业率 / Sahm',ids:['UNRATE','SAHMREALTIME'],mode:'pair',frequency:'monthly',provider:'BLS / Sahm via FRED',lag:10},
  {id:'jolts',group:'employment',name:'JOLTS职位空缺',ids:['JTSJOL'],mode:'thousands',frequency:'monthly',provider:'BLS via FRED',lag:40},
  {id:'realConsumption',group:'growth',name:'实际个人消费',ids:['PCEC96'],mode:'growth',frequency:'monthly',provider:'BEA via FRED',lag:35},
  // ISM 自 2023 年起收回版权，FRED 已下架（400 Bad Request）、mql5 解析也失效，
  // 改用纽约联储与费城联储的制造业景气扩散指数：同为月频季调、当月可得，>0 表示扩张。
  // 注意：这是「地区联储调查均值」，不是全国 ISM/S&P PMI，页面上必须如实标注。
  {id:'mfgSurvey',group:'growth',name:'制造业景气（NY/Philly 联储）',ids:['GACDISA066MSFRBNY','GACDFSA066MSFRBPHI'],mode:'pair',frequency:'monthly',provider:'NY Fed / Philadelphia Fed via FRED',lag:40},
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
  // tagAnnual=true 时把「基期缺月」标成 basisGap：这不是采集失败，而是上游从未发布该月
  // （2026-11-15 实测：BLS 2025-10 CPI 从未发布，FRED 该月为 "."），同比在数学上不可算。
  // 调用方据此落「本期不可比」状态并保留上期读数，而不是把整条序列判 failed。
  const pct=(rows,n,tagAnnual=false)=>{
    const prior=rows.find(r=>r.date===monthDate(n));
    if(!prior || prior.value<=0){
      const error=new Error('Missing exact base period');
      if(tagAnnual)error.basisGap={missingMonth:monthDate(n),latest};
      throw error;
    }
    return (rows.find(r=>r.date===latest).value/prior.value-1)*100;
  };
  const priorDate=spec.frequency==='monthly'?monthDate(1):common.at(-2).date;
  const prev=series[0].find(r=>r.date===priorDate)?.value;
  if(!Number.isFinite(prev))throw new Error('Missing preceding period');
  let displayValue,change,details={};
  if(spec.mode==='inflation'){
    // 同比基期缺月不判失败：2025-10 CPI 从未发布（BLS 表 A「All items」的 12 个月列即为空），
    // 但环比与指数水平照常可得。此时同比落 "—"，把小字说明写进 change（页面上的指标小标），
    // 环比与观察期正常推进——不因为一个结构性缺口把整条 CPI 停在一期之前。
    let yoyMissing=null;
    const yoy=(series.length===4?series.slice(2):series).map(s=>{
      try{ return pct(s,12,true); }
      catch(error){ if(error?.basisGap){ yoyMissing=yoyMissing||error.basisGap.missingMonth; return null; } throw error; }
    });
    const mom=series.slice(0,2).map(s=>pct(s,1));
    const core3mAnnualized=((1+pct(series[1],3)/100)**4-1)*100;
    displayValue=yoy.map(v=>v==null?'—':v.toFixed(1)+'%').join(' / ');
    change='月环比 '+mom.map(v=>v.toFixed(2)+'%').join(' / ')
      +(yoyMissing?` · 同比不可算（${yoyMissing.slice(0,7)} 基期未发布，特殊情况）`:'');
    details={yoy,mom,core3mAnnualized};
    if(yoyMissing)details.basisGap={missingMonth:yoyMissing,latest,scope:'yoy'};
  } else if(spec.mode==='cpi-breakdown'){
    // series: [CPIAUCSL 总, CPIFABSL 食品, CPIENGSL 能源, 核心商品, 住房, CPILFESL 核心]
    // 四项（食品/能源/核心商品/住房）用「权重 × 同比」直接算贡献；
    // 第五项「核心服务 ex 住房」BLS 无直接公布指数，只能用残差（总同比 − 四项）推算并显式标注，
    // 不能用「核心CPI 同比」冒充（核心含核心商品，会把住房+商品的涨幅重复计入）。
    const at=(rows,date)=>{const r=rows.find(x=>x.date===date);return r?r.value:NaN;};
    const baseDate=monthDate(12);
    const totalNow=at(series[0],latest), totalBase=at(series[0],baseDate);
    if(!Number.isFinite(totalNow)||!Number.isFinite(totalBase)||totalBase<=0){
      const error=new Error('Missing CPI total level for breakdown');
      error.basisGap={missingMonth:baseDate,latest};
      throw error;
    }
    const w=spec.weights||null;
    const pctOf=(rows)=>{const n=at(rows,latest),b=at(rows,baseDate);return Number.isFinite(n)&&Number.isFinite(b)?(n/b-1)*100:null;};
    const part=(name,rows,weight)=>{const yoy=pctOf(rows);
      return {name,note:'',yoy,weight:Number.isFinite(weight)?weight:null,
        contrib:(w&&Number.isFinite(weight)&&yoy!=null)?weight/100*yoy:null,residual:false};};
    const base=[part('食品',series[1],w?w.food:null),part('能源',series[2],w?w.energy:null),
      part('核心商品',series[3],w?w.coreGoods:null),part('住房',series[4],w?w.shelter:null)];
    const totalYoy=(totalNow/totalBase-1)*100;
    const weightedSum=base.reduce((s,b)=>s+(b.contrib==null?0:b.contrib),0);
    const missing=base.filter(b=>b.contrib==null).length;
    const superWeight=(w&&Number.isFinite(w.coreServices)&&Number.isFinite(w.shelter))?(w.coreServices-w.shelter):null;
    const residualContrib=(w&&missing===0)?totalYoy-weightedSum:null;
    // 隐含同比：残差 ÷ 权重。它同时吸收「权重年度差」与「真实超级核心涨幅」，必须按残差口径读
    const residualYoy=(Number.isFinite(superWeight)&&superWeight>0&&residualContrib!=null)?residualContrib/(superWeight/100):null;
    const breakdown=[...base,{name:'核心服务 ex 住房',note:'残差推算 · BLS 无直接指数，含权重年度差异',yoy:residualYoy,
      weight:superWeight,contrib:residualContrib,residual:true}];
    displayValue=w?`权重合计 ${weightedSum.toFixed(2)}pp + 残差 ${residualContrib==null?'—':residualContrib.toFixed(2)}pp = 总 ${totalYoy.toFixed(2)}%`:`总 ${totalYoy.toFixed(2)}%（分项权重未配置）`;
    change=w?(missing?`分项缺失 ${missing} 项`:`核心3M年化 ${(((1+pct(series[5],3)/100)**4-1)*100).toFixed(2)}%`):'权重未配置';
    details={totalYoy,breakdown,weightedSum:missing===0?weightedSum:null,residual:residualContrib,
      // gap 保留自检语义：四项权重合计与总同比的差 = 残差项；绝对值过大说明分项/权重/日期错位
      gap:missing===0?weightedSum-totalYoy:null,missing,weightYear:w?w.year:null,weightSource:w?w.source:null,
      core3mAnnualized:((1+pct(series[5],3)/100)**4-1)*100,
      core6mAnnualized:((1+pct(series[5],6)/100)**2-1)*100};
  } else if(spec.mode==='difference'){displayValue=(values[0]-prev).toFixed(0)+'K';change='前期总量 '+prev.toFixed(0)+'K';}
  else if(spec.mode==='pair'){displayValue=values.map(v=>v.toFixed(2)).join(' / ');change=(values[0]-prev).toFixed(2)+'pp';}
  else if(spec.mode==='thousands'){displayValue=(values[0]/1000).toFixed(3)+'M';change=(values[0]-prev).toFixed(0)+'K';}
  else if(spec.mode==='claims'){displayValue=(values[0]/1000).toFixed(2)+'K';change=((values[0]-prev)/1000).toFixed(2)+'K';}
  else {displayValue=values[0].toLocaleString('en-US')+'bn';change='月环比 '+pct(series[0],1).toFixed(2)+'%';}
  const interpretation = spec.mode==='inflation'
    ? `CPI同比采用未季调系列，环比采用季调系列；PCE按BEA系列口径。核心3个月年化 ${details.core3mAnnualized.toFixed(2)}%。`
    : spec.mode==='cpi-breakdown'
      ? `季调 CPI 指数口径：分项贡献 =(分项本期指数−上年同期)/上年同期总指数×100，五项合计应等于总同比（结构校验差 ${details.gap==null?'—':details.gap.toFixed(2)+'pp'}）。核心服务=核心CPI−核心商品，超级核心=核心服务−住房；指数相减为 BLS 常用合成口径，非官方发布值。`
      : '官方统计序列，需结合趋势与修订；不直接推导交易方向。';
  return {value:spec.mode==='cpi-breakdown'?details.totalYoy:values[0],displayValue,change,period:spec.frequency==='monthly'?latest.slice(0,7):latest,
    dataDate:latest,dateBasis:'observation_period',frequencyKey:spec.frequency,details,
    source:{label:spec.provider+' · '+spec.ids.join('/'),url:'https://fred.stlouisfed.org/series/'+spec.ids[0]},
    interpretation,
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
      // name 每次随 spec 覆写：展示名（如「CPI（总体 / 核心）」）属于代码约定，不能靠首次入库时就固定下来
      Object.assign(metric,value,{name:spec.name,publishedAt:null,nextExpectedRelease:null,lastAttemptStatus:'updated',lastSuccessAt:now.toISOString(),revised});
      if(revised)metric.revision={previousDisplayValue:oldValue,detectedAt:now.toISOString()};
      delete metric.lastError;
      // 同比基期缺月仍算「已更新」（环比与水平可用），但把缺口记在 metric 上，供页面小标与守卫审计。
      if(value.details?.basisGap)metric.basisGap={...value.details.basisGap,checkedAt:now.toISOString()};
      else delete metric.basisGap;
      results['macro.'+spec.id]='updated';
    } catch(error){
      if(error?.basisGap){
        // 上游从未发布基期月（如 BLS 2025-10 CPI，FRED 该月为 "."）：同比在数学上不可算。
        // 保留上期读数并标「本期不可比」，与「采集失败」区分开——后者可能是临时故障，
        // 前者是结构性缺口，重试无用。保留 basisGap 让页面/守卫能点名缺的是哪个月。
        metric.lastAttemptStatus='not_comparable';
        metric.basisGap={...error.basisGap,checkedAt:now.toISOString()};
        delete metric.lastError;
        results['macro.'+spec.id]='not_comparable';
      } else {
        metric.lastAttemptStatus='failed';metric.lastError=error.message;results['macro.'+spec.id]='failed';
      }
    }
  }));
  return results;
}
