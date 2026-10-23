import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {buildSnapshotReport} from './snapshot-report.mjs';

/**
 * Archive the retained snapshot into public/data/history + public/reports.
 *
 * C4 (2026-10-22): the per-date report used to be a 280-byte stub that
 * repeated the main-conflict line and pointed at the JSON. That is not a
 * report — it left the timeline hollow exactly when a reader wants to know
 * *what changed*. The body is now built by snapshot-report.mjs from the
 * snapshot the pipeline actually holds (see that module for the rules).
 *
 * Discipline unchanged: never invent a number. Existing archives are never
 * overwritten ({flag:'wx'}); when the retained snapshot has nothing new the
 * report says so explicitly and links to the previous report instead of padding.
 */
const root=new URL('../',import.meta.url),snapshot=JSON.parse(await readFile(new URL('public/data/latest.json',root),'utf8'));
const date=snapshot.asOf.slice(0,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw new Error('Invalid snapshot check date');
const history=new URL('public/data/history/',root),reports=new URL('public/reports/',root);await mkdir(history,{recursive:true});await mkdir(reports,{recursive:true});
const indexUrl=new URL('index.json',history),index=JSON.parse(await readFile(indexUrl,'utf8'));
const doc={date,checkedAt:snapshot.asOf,mainConflict:snapshot.mainConflict,confidence:snapshot.confidence,relativeChange:'留存现有快照；各字段以原始数据日期为准',directionChange:'详见当次快照',assetDirections:Object.fromEntries(Object.entries(snapshot.assetDirections||{}).map(([k,v])=>[k,v.direction??v])),indicators:snapshot.indicators,thresholds:[],snapshot};
const file=new URL(date+'.json',history);let existing=null;try{existing=JSON.parse(await readFile(file,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
if(!existing){await writeFile(file,JSON.stringify(doc,null,2)+'\n',{flag:'wx'});}

const priorEntry = [...index.entries].filter(x=>x.date<date).pop();
const reportUrl=new URL(date+'.md',reports);
try{
  await writeFile(reportUrl,buildSnapshotReport(snapshot,{date,priorDate:priorEntry?.date}),{flag:'wx'});
}catch(e){if(e.code!=='EEXIST')throw e;}
if(!index.entries.some(x=>x.date===date)){index.entries.push({date,mainConflict:(existing||doc).mainConflict,confidence:(existing||doc).confidence,relativeChange:doc.relativeChange,directionChange:doc.directionChange,markdownPath:'/reports/'+date+'.md'});index.entries.sort((a,b)=>a.date.localeCompare(b.date));await writeFile(indexUrl,JSON.stringify(index,null,2)+'\n');}
console.log(`Archived ${date}; existing history was preserved`);
