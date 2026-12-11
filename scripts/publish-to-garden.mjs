// 把当期宏观周报发布到数字花园（digital-garden/user-articles.json）。
//
// 边界（2026-12-11 用户确认 B 方案）：
//   - 只发布周报 Markdown 本身；页面上的「交易观察」（含具体触发价）不在 Markdown 里，天然不会外发
//   - 不修改、不删除任何既有文章；只按「标题中的日期」去重后追加或更新
//   - 写入前读最新版，保留 deletions 与其它分类文章
//
// 幂等：同一日期已存在则更新 body 并 rev+1，不会重复新增。

import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const GARDEN_DIR = new URL("../../digital-garden/", import.meta.url);
const ARTICLES = new URL("user-articles.json", GARDEN_DIR);

const CATEGORY = "宏观研究";
const TITLE_PREFIX = "宏观数据与重点市场周报精选";

const H1 = /^#\s+[^\r\n]*\r?\n+/;

/** 从 Markdown 抽出正文；去掉一级标题（数字花园有自己的文章标题）。
 *  Windows 生成的 .md 是 CRLF，只写 \n+ 会匹配失败、把标题一起发出去。 */
function normalizeBody(markdown) {
  return markdown.replace(H1, "").trim();
}

/** 生成或更新一条文章记录 */
export async function publishWeeklyReport({ reportPath, date, dryRun = false }) {
  const markdown = await readFile(reportPath, "utf8");
  const body = normalizeBody(markdown);
  if (!body || body.length < 200) throw new Error(`周报内容过短（${body.length} 字符），拒绝发布`);
  if (/^#\s/.test(body)) throw new Error("正文仍以 H1 开头，标题未剥离干净，拒绝发布");

  let store;
  try {
    store = JSON.parse(await readFile(ARTICLES, "utf8"));
  } catch {
    store = { generated: Date.now(), articles: [], deletions: [] };
  }
  store.articles ??= [];
  store.deletions ??= [];

  const title = `${TITLE_PREFIX}｜${date}`;
  const now = Date.now();
  const existing = store.articles.find((a) => a.title === title);
  const deletedIds = new Set((store.deletions ?? []).map((d) => d.id));

  if (existing && !deletedIds.has(existing.id)) {
    existing.body = body;
    existing.updated = now;
    existing.rev = (Number(existing.rev) || 1) + 1;
    store.generated = now;
    if (!dryRun) await writeFile(ARTICLES, JSON.stringify(store, null, 1) + "\n", "utf8");
    return { action: "updated", title, id: existing.id, rev: existing.rev, chars: body.length };
  }

  const article = {
    id: `u${now}`,
    title,
    cat: CATEGORY,
    state: "seed",
    created: date,
    updated: now,
    rev: 1,
    body,
    seeds: [],
    src: null,
  };
  store.articles.push(article);
  store.generated = now;
  if (!dryRun) await writeFile(ARTICLES, JSON.stringify(store, null, 1) + "\n", "utf8");
  return { action: "created", title, id: article.id, rev: 1, chars: body.length };
}

/** CLI: node scripts/publish-to-garden.mjs [--date YYYY-MM-DD] [--dry-run] */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const di = args.indexOf("--date");
  const idx = JSON.parse(await readFile(new URL("../public/reports/weekly/index.json", import.meta.url), "utf8"));
  const date = di >= 0 ? args[di + 1] : (idx[0]?.date ?? idx[0]?.asOf);
  if (!date) throw new Error("找不到周报日期");
  const reportPath = new URL(`../public/reports/weekly/${date}.md`, import.meta.url);
  const r = await publishWeeklyReport({ reportPath, date, dryRun });
  console.log(JSON.stringify({ ...r, dryRun }, null, 2));
}
