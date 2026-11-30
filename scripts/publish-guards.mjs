import {readdir,readFile,lstat} from "node:fs/promises";
import path from "node:path";
export function assertTarget(remote,expected){
 const actual=remote.replace(/^git@github\.com:/,"https://github.com/").replace(/\.git$/,"");
 if(actual!=="https://github.com/"+expected)throw new Error("Unexpected deployment remote");
}
export function assertClean(status){if(status.trim())throw new Error("Deployment checkout has modified, untracked or ignored files; preserve them before publishing");}
export async function validatePublicTree(root){
 const allow=/^(?:index\.html|404\.html|README\.md|robots\.txt|favicon\.svg|og\.png|run-manifest\.json|\.nojekyll|\.gitignore|\.github\/workflows\/(?:site-check|deploy|guard-public-tree)\.yml|data\/(?:latest\.json|judgment-card\.json|weekly-brief\.json|research-views\.json|trends\.json|verdict-review\.json|history\/(?:index|\d{4}-\d{2}-\d{2})\.json)|reports\/(?:weekly\/(?:\d{4}-\d{2}-\d{2}\.md|index\.json)|(?:market-brief-)?\d{4}-\d{2}-\d{2}\.md)|assets\/[A-Za-z0-9_.\/-]+)$/;
 async function walk(dir){for(const name of await readdir(dir)){if(name===".git")continue;const f=path.join(dir,name),rel=path.relative(root,f).split(path.sep).join("/"),st=await lstat(f);
  if(st.isSymbolicLink())throw new Error("Symlink prohibited: "+rel);
  if(st.isDirectory()){await walk(f);continue;}
  if(!allow.test(rel))throw new Error("Not in public artifact allowlist: "+rel);
  if(/\.(?:html|js|json|md|yml|txt|css|svg)$/.test(rel)){
   const text=await readFile(f,"utf8");
   if(/github_pat_[A-Za-z0-9_]{30,}|gh[pousr]_[A-Za-z0-9]{30,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(text))throw new Error("Credential pattern found: "+rel);
  }
 }}await walk(root);
}
export function assertHistory(previous,next,{allowLatestDateRegression}={}){
 for(const date of previous.historyDates||[])if(!(next.historyDates||[]).includes(date))throw new Error("Publishing would remove history: "+date);
 if(previous.latestDate&&next.latestDate<previous.latestDate){
  // Correcting an already-published snapshot can legitimately move the
  // observation label backward (2026-11-01: a date-parsing bug stamped the run
  // date on Friday's closes, so fixing it takes latestDate 11-01 → 10-30 while
  // the data itself only gets more accurate). The operator must name the exact
  // previous value, so a blind retry, a stale build or a genuine rollback still
  // fails here — this is not a switch that silences the check.
  if(allowLatestDateRegression!==previous.latestDate)throw new Error("Publishing would move data backward");
  console.warn(`[publish-guards] latestDate ${previous.latestDate} -> ${next.latestDate} allowed by operator override`);
 }
}
