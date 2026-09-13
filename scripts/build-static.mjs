/**
 * Static-site builder for GitHub Pages.
 *
 * Two UI tracks:
 *   - garden (default): reads garden/index.html, injects the fresh data
 *     snapshot (public/data/*.json) into the __SNAP__ placeholder, and
 *     assembles dist/pages. Requires no build dependencies at all —
 *     `node scripts/build-static.mjs` is enough.
 *   - react (UI=react): renders "/" through the built RSC worker, as
 *     before. Requires `npm run build` first (see build:pages:react).
 *
 * Both tracks end with the same assembly: dist/pages/ = index.html +
 * 404.html + .nojekyll + robots.txt + README.md + run-manifest.json +
 * data/reports/static assets, ready to mirror into the public repo.
 *
 * Usage: node scripts/build-static.mjs
 * Optional env: PAGES_URL (absolute site URL used for og:image / canonical)
 *               UI=react (opt back into the React/RSC render path)
 */
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pagesUrl = process.env.PAGES_URL;
const uiMode = process.env.UI === "react" ? "react" : "garden";
const gardenDir = path.join(root, "garden");
const clientDir = path.join(root, "dist", "client");
const dataDir = path.join(root, "public", "data");
const pagesDir = path.join(root, "dist", "pages");

/** Read the data snapshot in the exact shape page.tsx hands to Workbench. */
async function loadGardenData() {
  const latest = JSON.parse(await readFile(path.join(dataDir, "latest.json"), "utf8"));
  const index = JSON.parse(await readFile(path.join(dataDir, "history", "index.json"), "utf8"));
  const history = {};
  const files = (await readdir(path.join(dataDir, "history")))
    .filter((f) => f.endsWith(".json") && f !== "index.json")
    .sort();
  for (const file of files) {
    const doc = JSON.parse(await readFile(path.join(dataDir, "history", file), "utf8"));
    history[doc.date ?? file.replace(/\.json$/, "")] = doc;
  }
  return { snapshot: latest, historyIndex: index.entries, history };
}

/** Inject the snapshot into the garden template and verify it round-trips. */
async function buildGardenIndex() {
  const template = await readFile(path.join(gardenDir, "index.html"), "utf8");
  assert(template.includes("__SNAP__"), "garden/index.html is missing its __SNAP__ placeholder");
  assert(!template.includes("github.io/macro-workstation-site"), "garden template must use relative report links");

  const data = await loadGardenData();
  // Content-parity guards (mirror the rendered-html test expectations).
  assert(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+08:00$/.test(data.snapshot.asOf ?? ""), "latest.asOf format");
  assert(Array.isArray(data.snapshot.indicators) && data.snapshot.indicators.length >= 10, "latest.indicators");
  assert(typeof data.snapshot.mainConflict === "string" && data.snapshot.mainConflict, "latest.mainConflict");
  assert(Object.keys(data.history).length === data.historyIndex.length, "history count mismatch");

  const json = JSON.stringify(data).replaceAll("</", "<\\/"); // keep </script> from closing early
  let html = template.replace("__SNAP__", json);
  if (pagesUrl) {
    html = html.replace('content="og.png"', `content="${pagesUrl}/og.png"`);
  }

  // Round-trip: the injected payload must parse back to exactly the source data.
  const match = html.match(/<script type="application\/json" id="snap">([\s\S]*?)<\/script>/);
  assert(match, "snap script tag not found in output");
  assert.deepStrictEqual(JSON.parse(match[1]), data, "injected snapshot differs from source data");

  return html;
}

/** Render "/" through the built RSC worker (React track). */
async function renderIndexHtml() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);
  const response = await worker.fetch(
    new Request("http://localhost/", { headers: { accept: "text/html" } }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
  assert.equal(response.status, 200, `worker returned ${response.status}`);
  const out = await response.text();
  return out;
}

function rewriteAbsoluteUrls(html) {
  let out = html;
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
    if (!/^[\w./-]+$/.test(ref)) {
      continue; // not a clean static path (JS template-string fragment inside <script>)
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
  let indexHtml;
  let notFoundHtml;

  await rm(pagesDir, { recursive: true, force: true });
  await mkdir(pagesDir, { recursive: true });

  if (uiMode === "garden") {
    indexHtml = await buildGardenIndex();
    notFoundHtml = await readFile(path.join(gardenDir, "404.html"), "utf8");
    // public/ carries data/, reports/, favicon.svg, og.png — no vite build needed.
    await cp(path.join(root, "public"), pagesDir, { recursive: true });
  } else {
    indexHtml = rewriteAbsoluteUrls(await renderIndexHtml());
    notFoundHtml = indexHtml;
    await copyClientAssets();
  }

  await writeFile(path.join(pagesDir, "index.html"), indexHtml, "utf8");
  await writeFile(path.join(pagesDir, "404.html"), notFoundHtml, "utf8");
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
      "- 发布方式（默认花园版 UI）: 在私有仓运行 `npm run publish`",
      "- 发布方式（React 版 UI）: 在私有仓运行 `npm run publish:react`",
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
    ui: uiMode,
    latestDate: asOf.slice(0, 10),
    historyDates,
    sourceRepo: "EvanYFM/macro-workstation",
  };
  await writeFile(path.join(pagesDir, "run-manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

  await assertAssetsExist(indexHtml, pagesDir);
  const absoluteRefs = findAbsoluteRefs(indexHtml);
  assert(absoluteRefs.length === 0, `unresolved absolute refs remain: ${absoluteRefs.join(", ")}`);

  void stat;
  console.log(`[build-static] ui=${uiMode} index.html (${indexHtml.length} bytes)`);
  console.log(`[build-static] latest data date: ${manifest.latestDate}`);
  console.log(`[build-static] static site assembled at ${pagesDir}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
