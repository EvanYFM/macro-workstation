import { recordAttempt } from "./data-integrity.mjs";
import { buildStageViews } from "./stage-views.mjs";
import { readFile, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const registryUrl = new URL("../config/data-sources.json", import.meta.url);
const stateUrl = new URL("../config/update-state.json", import.meta.url);
const registry = JSON.parse(await readFile(registryUrl, "utf8"));
const state = JSON.parse(await readFile(stateUrl, "utf8"));
const now = new Date();
const scopeArg = process.argv.find((arg) => arg.startsWith("--scope="))?.split("=")[1] ?? "auto";
const requested = scopeArg === "all"
  ? Object.keys(registry.frequencies)
  : scopeArg === "auto"
    ? null
    : scopeArg.split(",").map((value) => value.trim()).filter(Boolean);

function isDue(frequency) {
  if (requested) return requested.includes(frequency);
  if(state.retryAfter?.[frequency])return now>=new Date(state.retryAfter[frequency]);
  const lastChecked = state.lastSuccessAt?.[frequency] ?? state.lastCheckedAt?.[frequency];
  if (!lastChecked) return true;
  const elapsedHours = (now - new Date(lastChecked)) / 3_600_000;
  return elapsedHours >= registry.frequencies[frequency].checkEveryHours;
}

const frequencies = Object.keys(registry.frequencies).filter(isDue);
const sourceIds = registry.sources
  .filter((source) => frequencies.includes(source.frequency))
  .map((source) => source.id);

if (!frequencies.length) {
  console.log("No data frequency is due. Use --scope=all to force a full check.");
  process.exit(0);
}

const highFrequency = frequencies.some((frequency) => ["market_daily", "daily", "weekly"].includes(frequency));
const lowFrequency = frequencies.some((frequency) => ["weekly", "monthly", "quarterly", "event"].includes(frequency));
const env = { ...process.env, UPDATE_FREQUENCIES: frequencies.join(",") };
const lastResults = {};

if (highFrequency) {
  try {
    const result = await execFileAsync(process.execPath, ["scripts/update-daily-data.mjs"], {
      cwd: new URL("../", import.meta.url),
      env,
      maxBuffer: 4_000_000,
      timeout: 240_000,
    });
    if (result.stdout.trim()) console.log(result.stdout.trim());
    if (result.stderr.trim()) console.error(result.stderr.trim());
    const marker=result.stdout.split("\n").find(line=>line.startsWith("UPDATE_RESULT="));
    if(!marker)throw new Error("High-frequency updater did not return structured results");
    const highStatus=JSON.parse(marker.slice("UPDATE_RESULT=".length)).status;
    if(frequencies.some(f=>["market_daily","daily"].includes(f)))lastResults.highFrequency=highStatus;
    if(frequencies.includes("weekly"))lastResults.weekly=highStatus;
  } catch (error) {
    console.error(`High-frequency update retained prior values: ${error.message}`);
    lastResults.highFrequency = "retained_update_failed";
    if (frequencies.includes("weekly")) lastResults.weekly = "retained_update_failed";
  }
}

if (lowFrequency) {
  try {
    const result = await execFileAsync(process.execPath, ["scripts/update-low-frequency-data.mjs"], {
      cwd: new URL("../", import.meta.url),
      env,
      maxBuffer: 4_000_000,
      timeout: 120_000,
    });
    if (result.stdout.trim()) console.log(result.stdout.trim());
    if (result.stderr.trim()) console.error(result.stderr.trim());
    const marker=result.stdout.split("\n").find(line=>line.startsWith("UPDATE_RESULT="));
    if(!marker)throw new Error("Low-frequency updater did not return structured results");
    const lowResults=JSON.parse(marker.slice("UPDATE_RESULT=".length));
    if(lastResults.weekly && lowResults.weekly && lastResults.weekly!=='updated')lowResults.weekly='partial';
    Object.assign(lastResults,lowResults);

  } catch (error) {
    console.error(`Low-frequency update retained prior values: ${error.message}`);
    lastResults.lowFrequency = "retained_update_failed";
  }
}

const finishedAt = new Date().toISOString();
for (const frequency of frequencies) {
  const result=lastResults[frequency] ?? (["market_daily","daily"].includes(frequency)?lastResults.highFrequency:null) ?? "failed";
  recordAttempt(state,frequency,result,finishedAt);
}
state.lastRunAt = finishedAt;
state.lastSelection = { scope: scopeArg, frequencies, sourceIds };
state.lastResults = lastResults;
await writeFile(stateUrl, JSON.stringify(state, null, 2) + "\n", "utf8");
console.log(`Attempted ${sourceIds.length} sources across: ${frequencies.join(", ")}`);
if(Object.values(lastResults).some(x=>x.includes("failed")))process.exitCode=1;


if(Object.values(lastResults).some(x=>["updated","partial"].includes(x))){
  // 阶段观点必须在低频宏观更新之后重算。它原先只由 update-daily-data 生成，而 CPI/PCE 等
  // 宏观序列是随后由 update-low-frequency-data 刷新的 → 周卡片永远读上一期的观察期：
  // 2026-11-15 实例，CPI 已到 2026-10，卡片仍写「观察期已 76 天」并把它 skip 掉。
  try {
    const snapshotUrl = new URL("../public/data/latest.json", import.meta.url);
    const fresh = JSON.parse(await readFile(snapshotUrl, "utf8"));
    const rebuilt = buildStageViews(fresh);
    if (rebuilt) {
      fresh.stageViews = rebuilt;
      await writeFile(snapshotUrl, JSON.stringify(fresh, null, 2) + "\n", "utf8");
      console.log(`Stage views rebuilt after macro update: macro=${rebuilt.macro?.status} china=${rebuilt.china?.status}`);
    }
  } catch (error) {
    console.warn(`Stage views rebuild failed: ${error.message}`);
  }
  const archived=await execFileAsync(process.execPath,["scripts/archive-snapshot.mjs"],{cwd:new URL("../",import.meta.url)});
  console.log(archived.stdout.trim());
  // Narrative market brief regenerated after every successful data update.
  try {
    const report=await execFileAsync(process.execPath,["scripts/generate-market-report.mjs"],{cwd:new URL("../",import.meta.url),maxBuffer:4_000_000,timeout:60_000});
    if(report.stdout.trim())console.log(report.stdout.trim());
  } catch (error) {
    console.error(`Market report generation failed: ${error.message}`);
  }
  // P1-5: aggregate the archived history into public/data/trends.json so the
  // dashboard can show a real multi-month window instead of a 6-point stub.
  try {
    const agg=await execFileAsync(process.execPath,["scripts/run-aggregate-trends.mjs"],{cwd:new URL("../",import.meta.url),maxBuffer:2_000_000,timeout:30_000});
    if(agg.stdout.trim())console.log(agg.stdout.trim());
  } catch (error) {
    console.error(`Trend aggregation failed: ${error.message}`);
  }
  // Judgement check: rebuild public/data/verdict-review.json from the archived
  // snapshots. It used to be a standalone script nobody called, so the sample
  // pool froze at its generation date (2026-11-01 发现：停在 10-27 的 9 个样本).
  try {
    const verdict=await execFileAsync(process.execPath,["scripts/run-verdict-review.mjs"],{cwd:new URL("../",import.meta.url),maxBuffer:2_000_000,timeout:30_000});
    if(verdict.stdout.trim())console.log(verdict.stdout.trim());
  } catch (error) {
    console.error(`Verdict review failed: ${error.message}`);
  }
}

