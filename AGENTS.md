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

- `scripts/` 数据管线（update-daily / update-low-frequency / build-static / ci-check-pages / publish-pages / futu-quote / snapshot-health）；`public/data/` 数据产物（latest.json + history/ 归档）；`garden/index.html` 前端源（单文件）；`docs/` 运维文档；`config/` 密钥与源注册（fred_api_key.txt 等已 gitignore）。
- 双仓架构：本仓为唯一真相源，公开仓只含构建产物、禁止直接修改。
- `tests/` 单测（`npm test`，当前 32 项，修改数据管线后必须全绿）。

## 当前状态

- 2026-09-20：**数据层审计 P0–P1 落地**（审计报告 `macro-data-source-audit.md`）。
  - `wti`：来源标签改为无条件重写，修掉"数值来自 FRED、标签仍是 `Futu Markets screen snapshot · 2026-08-10`"的溯源失真。
  - 新增 `scripts/futu-quote.mjs` + `config/futu-symbols.json`：富途行情作为补位链路，四道校验防撞名（已知 `US.MOVE` → 个股 Corvex，禁止映射）。
  - `tga`：FRED WTREGEN（周平均）→ U.S. Treasury Fiscal Data DTS 日终余额（官方、日频、免 key），切换写入 `seriesBreak`；两口径不可互换。
  - freshness 改为按整日（UTC）判定并按真实频率设阈值；新增 `sourceLabelDrift()` 溯源漂移检查。
  - `resolveInterpretation()`：sofr3m/ois1y 的说明文案跟随实际口径（即期 vs 期货隐含），修掉"值对了、解释错了"。
  - 实测 dataHealth fresh 41 / stale 10 / missing 2 / failed 2 / manual 1（56 项）；`npm test` 32/32。
  - **已发布到线上**（2026-09-20）：公开仓 `main` `9cf7b2f`→`e66e1429`，GitHub Pages 构建 `built`。
    线上 `data/latest.json` / `run-manifest.json` 的 sha256 与本地构建逐字节一致。
    注：`npm run publish` 在本机不可用（内含 `git fetch/pull/push`，而 `github.com:443` 被封），
    须手工走 REST Git Data API，且内容必须取自**已提交 blob** 以保留 LF 规范化（详见 `docs/data-update-guide.md`）。
- 2026-09-15：dataHealth fresh 38/stale 10；FOMC 概率用 CME ZQ=F 自算（Yahoo 拦 curl 时走 retained 保留逻辑）；run-manifest 增加 snapshotDates/snapshotCount 字段。
- 待办：
  - ~~`sofr3m` 是否切 `US.SR3main`~~ —— **2026-09-20 已核对，结论：不切**。富途 `US.SR3main`(DEC6) = 95.68 → 隐含 4.32%，同时点即期 Term SOFR 3M = 4.023%，**差 29.7bp**。差值来自合约时间窗不同（DEC6 定价 2026-12 起三个月前瞻 vs 即期定 2026-09 起三个月），本身是政策路径信息。切换会把前瞻利率塞进即期口径字段，禁止。
  - 富途 MCP 的 `quote_economic_calendar_search` 存在 enum 声明与运行时校验不一致（无法调用），宏观日历仍走 Investing.com/finlogix。
  - `quote_economic_calendar_hot` 仅返回当日快照、无历史，不能用于回补。
  - 9-16 FOMC 决议后验证自算闭环；10-28/12-9 远月会议人工核验。
  - 本批改动**已推送到远端**（2026-09-20，用户确认后执行）。本地提交栈 `20c129a`→`153c444`，
    远端因本机 `github.com:443` 被封而经 REST Git Data API 落地为单 commit `7fb278a0`，
    tree `75efaf65` 与本地 `153c444^{tree}` 逐字节一致。
