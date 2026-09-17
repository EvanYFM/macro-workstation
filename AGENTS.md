# AGENTS.md — macro-workstation

宏观交易工作台：私有源码仓（Next.js/TS + garden 静态前端 + 数据更新脚本），构建产物镜像发布到公开仓 `EvanYFM/macro-workstation-site`（GitHub Pages，线上 https://evanyfm.github.io/macro-workstation-site/）。

## 怎么跑

- 每日数据更新（标准 SOP）：`node scripts/update-data.mjs --scope=all`，完整流程与异常判读见 `docs/data-update-guide.md`（必读）。
- 构建静态站：`node scripts/build-static.mjs` → 产物在 `dist/pages`。
- 发布：`npm run publish`（garden 版）/ `npm run publish:react`；publish-pages.mjs 被本机 safe-delete shim 拦截时用手动镜像（保护 `.github/`）。

## 硬性规则

1. **republish 必须同步 run-manifest**：`dist/pages/run-manifest.json` 的三个字段 `latestDate` / `snapshotDates` / `snapshotCount` 必须直接从数据 meta 复制（`latestDate` 取 latest.json 观察日期末值；`snapshotDates` = `public/data/history/index.json` 的日期列表；`snapshotCount` = 该列表长度），由 build-static.mjs 自动生成——禁止手工编辑、禁止沿用上一轮发布的旧值。手动镜像发布后必须核对线上 manifest 与 `public/data/` 一致。
2. 发布前验证：提取 dist 内嵌 `<script>` 跑 `node --check`（白屏事故教训，跳过即事故复发）。
3. 远端优先：动手前 `git fetch && git pull --rebase`，以远端最新为基准。
4. Bash 调 node 时路径写 `C:/Users/...` 正斜杠绝对路径，勿依赖 `$TEMP`/`$HOME` 展开。

## 目录与约定

- `scripts/` 数据管线（update-daily / update-low-frequency / build-static / ci-check-pages / publish-pages）；`public/data/` 数据产物（latest.json + history/ 归档）；`garden/index.html` 前端源（单文件）；`docs/` 运维文档；`config/` 密钥与源注册（fred_api_key.txt 等已 gitignore）。
- 双仓架构：本仓为唯一真相源，公开仓只含构建产物、禁止直接修改。

## 当前状态

- 2026-09-15：dataHealth fresh 38/stale 10；FOMC 概率用 CME ZQ=F 自算（Yahoo 拦 curl 时走 retained 保留逻辑）；run-manifest 增加 snapshotDates/snapshotCount 字段。
- 待办：9-16 FOMC 决议后验证自算闭环；10-28/12-9 远月会议人工核验。
