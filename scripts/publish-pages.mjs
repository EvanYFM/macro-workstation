import {assertTarget,assertClean,validatePublicTree,assertHistory} from "./publish-guards.mjs";
/**
 * Publish dist/pages/ to the public GitHub Pages repository.
 *
 * Mirrors the trading-system -> futures-workstation dual-repo flow: the public
 * repo's main branch contains ONLY deployable static files; everything except
 * .git is replaced by the fresh build, then committed and pushed.
 *
 * Usage: node scripts/publish-pages.mjs
 * Env/args:
 *   PUBLIC_REPO      GitHub repo (default EvanYFM/macro-workstation-site)
 *   PUBLIC_REPO_DIR  local clone of the public repo (default ../macro-workstation-site)
 *   --no-push        validate and commit locally without pushing
 */
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = new Set(process.argv.slice(2));
const publicRepo = process.env.PUBLIC_REPO ?? "EvanYFM/macro-workstation-site";
const publicDir = path.resolve(
  root,
  process.env.PUBLIC_REPO_DIR ?? path.join("..", publicRepo.split("/").pop() ?? publicRepo),
);
const pagesDir = path.join(root, "dist", "pages");
const shouldPush = !args.has("--no-push");

function git(cwd, ...gitArgs) {
  return execFileSync("git", gitArgs, { cwd, encoding: "utf8" }).trim();
}

async function exists(target) {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

async function main() {
  if (!(await exists(path.join(pagesDir, "index.html")))) {
    throw new Error("dist/pages/index.html missing; run `npm run build:pages` first");
  }
  if (!(await exists(path.join(publicDir, ".git")))) {
    throw new Error(
      `${publicDir} is not a git clone. Run: git clone https://github.com/${publicRepo}.git "${publicDir}"`,
    );
  }
  const remoteUrl = git(publicDir, "remote", "get-url", "origin");
  assertTarget(remoteUrl,publicRepo);
  if(publicDir===root||root.startsWith(publicDir+path.sep)||publicDir.startsWith(root+path.sep))throw new Error("Deployment directory must be separate from source");
  if(git(publicDir,"branch","--show-current")!=="main")throw new Error("Deployment checkout must be on main");
  assertClean(git(publicDir,"status","--porcelain","--untracked-files=all","--ignored"));
  await validatePublicTree(pagesDir);
  execFileSync(process.execPath,[path.join(root,"scripts","ci-check-pages.mjs")],{cwd:root,stdio:"inherit"});


  // 1. Sync remote first (remote-first rule). An empty fresh repo has no
  //    main ref yet — skip the pull in that case.
  let hasRemoteMain = true;
  try {
    git(publicDir, "rev-parse", "--verify", "origin/main");
  } catch {
    hasRemoteMain = false;
  }
  if (hasRemoteMain) {
    git(publicDir, "fetch", "origin", "main");
    git(publicDir, "pull", "--rebase", "origin", "main");
  }

  assertClean(git(publicDir,"status","--porcelain","--untracked-files=all","--ignored"));
  await validatePublicTree(publicDir);
  if(await exists(path.join(publicDir,"run-manifest.json"))){
    assertHistory(JSON.parse(await readFile(path.join(publicDir,"run-manifest.json"),"utf8")),JSON.parse(await readFile(path.join(pagesDir,"run-manifest.json"),"utf8")),{allowLatestDateRegression:process.env.PUBLISH_LATEST_DATE_CORRECTION});
  }
  // 2. Mirror: remove everything except repo housekeeping files, then copy the fresh build.
  //    .gitignore must be preserved: it is not part of dist/pages, so the mirror would delete
  //    it every run — and validatePublicTree would then reject the next run for a missing
  //    allowlist entry (2026-09-23: this broke `npm run publish` end to end).
  const preserve = new Set([".git", ".gitignore"]);
  for (const entry of await readdir(publicDir)) {
    if (preserve.has(entry)) continue;
    await rm(path.join(publicDir, entry), { recursive: true, force: true });
  }
  await cp(pagesDir, publicDir, { recursive: true, verbatimSymlinks: false });
  await mkdir(publicDir, { recursive: true });
  await writeFile(path.join(publicDir, ".nojekyll"), "", "utf8");

  // 3. Guard: the public repo must not contain obvious secrets or source files.
  const forbidden = ["node_modules", "scripts", "app", ".playwright-cli", ".env"];
  const published = await readdir(publicDir);
  const leaked = forbidden.filter((name) => published.includes(name));
  if (leaked.length > 0) throw new Error(`forbidden entries found in public repo: ${leaked.join(", ")}`);

  // 4. Commit (and push).
  git(publicDir, "add", "-A");
  const manifest = JSON.parse(await readFile(path.join(publicDir, "run-manifest.json"), "utf8"));
  const status = git(publicDir, "status", "--short");
  if (status) {
    git(publicDir, "commit", "-m", `publish: data ${manifest.latestDate} (${manifest.runId})`);
  } else {
    console.log("[publish-pages] no changes to publish");
    return;
  }
  let pushed = "not pushed (dry run)";
  if (shouldPush) {
    git(publicDir, "push", "origin", "main");
    pushed = "pushed to origin/main";
  }
  const commit = git(publicDir, "rev-parse", "--short", "HEAD");
  console.log(`[publish-pages] commit ${commit} ${pushed}`);
  console.log(`[publish-pages] pages: https://${publicRepo.split("/")[0].toLowerCase()}.github.io/${publicRepo.split("/")[1]}/`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
