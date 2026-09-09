/**
 * Static-site builder for GitHub Pages.
 *
 * `vinext build` produces dist/client (static assets) + dist/server (the RSC
 * worker). GitHub Pages can only serve static files, so this script:
 *   1. renders "/" through the built worker (same technique as the HTML test),
 *   2. rewrites absolute "/" asset URLs to relative ones so the site works
 *      under the GitHub Pages project subpath,
 *   3. assembles dist/pages/ = dist/client + index.html + 404.html +
 *      .nojekyll + run-manifest.json, ready to mirror into the public repo.
 *
 * Usage: node scripts/build-static.mjs
 * Optional env: PAGES_URL (absolute site URL used for og:image / canonical)
 */
import { cp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const clientDir = path.join(root, "dist", "client");
const serverEntry = path.join(root, "dist", "server", "index.js");
const pagesDir = path.join(root, "dist", "pages");
const pagesUrl = (process.env.PAGES_URL ?? "").replace(/\/$/, "");

function assert(condition, message) {
  if (!condition) throw new Error(`build-static: ${message}`);
}

async function renderIndexHtml() {
  assert(existsSync(serverEntry), "dist/server/index.js is missing, run `npm run build` first");
  const { default: worker } = await import(pathToFileURL(serverEntry).href);
  const response = await worker.fetch(
    new Request("http://localhost/", { headers: { accept: "text/html" } }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    { waitUntil() {}, passThroughOnException() {} },
  );
  assert(response.status === 200, `worker fetch returned ${response.status}`);
  const html = await response.text();
  assert(html.includes("<!DOCTYPE html>") || html.includes("<!doctype html>"), "rendered HTML looks empty");
  return html;
}

/**
 * Rewrite root-absolute references to paths relative to the site root, so the
 * page works both at "/" (local check) and at "/<repo>/" (GitHub Pages).
 * Only touches attributes; data/RSC payload strings are validated afterwards.
 */
function rewriteAbsoluteUrls(html) {
  let out = html.replace(
    /((?:\s|")(?:src|href|poster|imagesrcset|data-rsc-css-href)=")\/([^/"])/g,
    "$1$2",
  );
  // The RSC flight payload inside inline scripts carries escaped JSON strings
  // with asset URLs (preload hints, css link props); rewrite those too.
  out = out
    .replaceAll('\\"/assets/', '\\"assets/')
    .replaceAll('\\"/og.png', '\\"og.png')
    .replaceAll('\\"/favicon.svg', '\\"favicon.svg');
  // vinext bootstrap script: import("/assets/entry.js") -> relative specifier.
  // ESM dynamic import() requires an explicit "./" prefix for path specifiers.
  out = out.replaceAll('import("/assets/', 'import("./assets/');
  // og:image should be an absolute URL for social scrapers when known.
  if (pagesUrl) {
    out = out.replace(/(content=")\/((?:assets|og\.png|favicon\.svg)[^"]*)"/g, `$1${pagesUrl}/$2"`);
  }
  return out;
}

/** Collect remaining root-absolute URLs for inspection. */
function findAbsoluteRefs(html) {
  const refs = new Set();
  for (const match of html.matchAll(/(?:[\s"'])(?:src|href|data-rsc-css-href)="(\/[^"]*)"/g)) refs.add(match[1]);
  for (const match of html.matchAll(/import\("((?:\.?\/)[^"]*)"/g)) {
    if (!match[1].startsWith("./")) refs.add(match[1]);
  }
  for (const match of html.matchAll(/\\\\"\/(assets|og\.png|favicon\.svg|data|reports)/g)) refs.add(match[0]);
  return [...refs];
}

async function assertAssetsExist(html, baseDir) {
  const missing = [];
  for (const match of html.matchAll(/(?:src|href)="([^"#?]+)(?:[?#][^"]*)?"/g)) {
    const ref = match[1];
    if (/^(https?:)?\/\//.test(ref) || ref.startsWith("mailto:") || !ref.endsWith(".svg") && !/\.[a-z0-9]+$/i.test(ref)) {
      continue; // external or route link
    }
    const target = path.resolve(baseDir, ref);
    if (!existsSync(target)) missing.push(ref);
  }
  assert(missing.length === 0, `missing local assets referenced by index.html: ${missing.join(", ")}`);
}

async function readLatestSnapshotDate() {
  const latest = JSON.parse(await readFile(path.join(root, "public", "data", "latest.json"), "utf8"));
  const history = JSON.parse(await readFile(path.join(root, "public", "data", "history", "index.json"), "utf8"));
  return { asOf: latest.asOf, historyDates: history.entries.map((entry) => entry.date) };
}

async function copyClientAssets() {
  await rm(pagesDir, { recursive: true, force: true });
  await mkdir(pagesDir, { recursive: true });
  await cp(clientDir, pagesDir, {
    recursive: true,
    filter: (source) => {
      const name = path.basename(source);
      return !["_headers", ".openai", ".vite", ".assetsignore", ".dev.vars"].includes(name);
    },
  });
}

async function main() {
  const html = await renderIndexHtml();
  const rewritten = rewriteAbsoluteUrls(html);

  await copyClientAssets();
  await writeFile(path.join(pagesDir, "index.html"), rewritten, "utf8");
  await writeFile(path.join(pagesDir, "404.html"), rewritten, "utf8");
  await writeFile(path.join(pagesDir, ".nojekyll"), "", "utf8");
  await writeFile(
    path.join(pagesDir, "robots.txt"),
    "User-agent: *\nAllow: /\n",
    "utf8",
  );
  await writeFile(
    path.join(pagesDir, "README.md"),
    [
      "# macro-workstation-site",
      "",
      "宏观交易工作台的 GitHub Pages 静态部署仓。**本仓库只包含构建产物**，",
      "源码、数据更新脚本、测试和文档位于私有源码仓 `EvanYFM/macro-workstation`，",
      "请勿直接修改本仓库（改动会在下次发布时被覆盖）。",
      "",
      "- 线上地址: https://evanyfm.github.io/macro-workstation-site/",
      "- 发布方式: 在私有仓运行 `npm run build:pages && npm run publish`",
      "- `run-manifest.json` 记录每次发布的构建时间与数据日期",
      "",
    ].join("\n"),
    "utf8",
  );

  const { asOf, historyDates } = await readLatestSnapshotDate();
  const now = new Date();
  const pad = (value) => String(value).padStart(2, "0");
  const bj = new Date(now.getTime() + 8 * 3600 * 1000);
  const runId = `${bj.getUTCFullYear()}${pad(bj.getUTCMonth() + 1)}${pad(bj.getUTCDate())}-${pad(bj.getUTCHours())}${pad(bj.getUTCMinutes())}${pad(bj.getUTCSeconds())}+0800`;
  const manifest = {
    schemaVersion: 1,
    runId,
    generatedAt: `${bj.toISOString().slice(0, 19)}+08:00`,
    latestDate: asOf.slice(0, 10),
    historyDates,
    sourceRepo: "EvanYFM/macro-workstation",
  };
  await writeFile(path.join(pagesDir, "run-manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

  await assertAssetsExist(rewritten, pagesDir);
  const absoluteRefs = findAbsoluteRefs(rewritten);
  assert(absoluteRefs.length === 0, `unresolved absolute refs remain: ${absoluteRefs.join(", ")}`);

  const outputStat = await stat(pagesDir);
  console.log(`[build-static] rendered index.html (${rewritten.length} bytes)`);
  console.log(`[build-static] latest data date: ${manifest.latestDate}`);
  console.log(`[build-static] static site assembled at ${pagesDir}`);
  void outputStat;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
