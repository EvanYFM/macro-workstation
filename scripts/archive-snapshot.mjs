import {readFile,writeFile,mkdir} from 'node:fs/promises';
const root=new URL('../',import.meta.url),snapshot=JSON.parse(await readFile(new URL('public/data/latest.json',root),'utf8'));
const date=snapshot.asOf.slice(0,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw new Error('Invalid snapshot check date');
const history=new URL('public/data/history/',root),reports=new URL('public/reports/',root);await mkdir(history,{recursive:true});await mkdir(reports,{recursive:true});
const indexUrl=new URL('index.json',history),index=JSON.parse(await readFile(indexUrl,'utf8'));
const doc={date,checkedAt:snapshot.asOf,mainConflict:snapshot.mainConflict,confidence:snapshot.confidence,relativeChange:'留存现有快照；各字段以原始数据日期为准',directionChange:'详见当次快照',assetDirections:Object.fromEntries(Object.entries(snapshot.assetDirections||{}).map(([k,v])=>[k,v.direction??v])),indicators:snapshot.indicators,thresholds:[],snapshot};
const file=new URL(date+'.json',history);let existing=null;try{existing=JSON.parse(await readFile(file,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
if(!existing){await writeFile(file,JSON.stringify(doc,null,2)+'\n',{flag:'wx'});}
const reportUrl=new URL(date+'.md',reports);try{await writeFile(reportUrl,`# 宏观快照 ${date}\n\n记录原有检查时间：${snapshot.asOf}。这是留存的结构化快照摘要，不补造期间缺失历史。\n\n${(existing||doc).mainConflict}\n\n各指标观察日期见同期 JSON。\n`,{flag:'wx'});}catch(e){if(e.code!=='EEXIST')throw e;}
if(!index.entries.some(x=>x.date===date)){index.entries.push({date,mainConflict:(existing||doc).mainConflict,confidence:(existing||doc).confidence,relativeChange:doc.relativeChange,directionChange:doc.directionChange,markdownPath:'/reports/'+date+'.md'});index.entries.sort((a,b)=>a.date.localeCompare(b.date));await writeFile(indexUrl,JSON.stringify(index,null,2)+'\n');}
console.log(`Archived ${date}; existing history was preserved`);
