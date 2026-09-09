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
  const lastChecked = state.lastCheckedAt?.[frequency];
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
const lowFrequency = frequencies.some((frequency) => ["monthly", "quarterly", "event"].includes(frequency));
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
    if (frequencies.some((frequency) => ["market_daily", "daily"].includes(frequency))) lastResults.highFrequency = "updated";
    if (frequencies.includes("weekly")) lastResults.weekly = "updated";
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
    if (frequencies.includes("monthly")) lastResults.monthly = "checked_no_new_release";
    if (frequencies.includes("quarterly")) lastResults.quarterly = "checked_no_new_release";
    if (result.stdout.includes("GDPNow updated")) lastResults["macro.gdpnow"] = "updated_from_primary_source";
    if (result.stdout.includes("Fed probabilities updated")) lastResults["policy.fedMeetings"] = "updated_from_polymarket_gamma_api";
    if (result.stdout.includes("Fed probabilities retained")) lastResults["policy.fedMeetings"] = "retained_polymarket_update_failed";
  } catch (error) {
    console.error(`Low-frequency update retained prior values: ${error.message}`);
    lastResults.lowFrequency = "retained_update_failed";
  }
}

const finishedAt = new Date().toISOString();
for (const frequency of frequencies) state.lastCheckedAt[frequency] = finishedAt;
state.lastRunAt = finishedAt;
state.lastSelection = { scope: scopeArg, frequencies, sourceIds };
state.lastResults = lastResults;
await writeFile(stateUrl, JSON.stringify(state, null, 2) + "\n", "utf8");
console.log(`Checked ${sourceIds.length} sources across: ${frequencies.join(", ")}`);
