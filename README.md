# 观澜（macro-workstation）

[![观澜 · 观看演示](public/assets/demo/cover.webp)](public/assets/demo/demo.mp4)

[▶ 观看演示 · 00:30 · MP4](public/assets/demo/demo.mp4)　从六变量地图进入增长页，对照数据日期、周报与历史判断。画面取自 2026-12-11 公开快照。

中文私人宏观研究站点，使用结构化快照按增长、通胀、货币政策、财政/供给、流动性/杠杆和全球美元六个状态变量组织分析。

每个指标只归属一个变量页：FOMC会议定价归货币政策，信用与市场压力归流动性/杠杆，利率供给归财政/供给，汇率归全球美元。总览只汇总六变量状态、跨变量冲突，以及权益和商品的市场结果；历史复盘不重复当期指标。

本仓库是**唯一源码来源**（私有仓）。线上访问走双仓模式的公开部署仓：

- 私有源码仓：`EvanYFM/macro-workstation`（本仓库，含源码、数据层、更新脚本、测试、文档）
- 公开部署仓：`EvanYFM/macro-workstation-site`（只含构建后的静态产物，GitHub Pages 托管）
- 线上地址：https://evanyfm.github.io/macro-workstation-site/

## 数据更新（agent 必读）

任何执行数据更新的 agent，动手前必须先读 [`docs/data-update-guide.md`](docs/data-update-guide.md)：环境前置、数据源总表（主源/回退）、异常判读与发布核验都在那里。

## 运行（Garden 静态前端）

要求 Node.js ≥ 22.13，**零 npm 依赖**。

2026-10-03 起 React/RSC 双轨退役（接入以来零次发布、CI 从未覆盖，见 build-static.mjs 头注）。
唯一前端为 `garden/index.html` 单文件版：运行 `node scripts/build-static.mjs` 构建，`npm test` 验证。

## 验证

```powershell
npm test        # 数据/发布回归 + Garden静态构建验证
```

## 数据更新

```powershell
npm.cmd run update:data
```

`update:data` 会依据 `config/data-sources.json` 和 `config/update-state.json` 自动选择到期的日频、周频、月频、季频或事件驱动数据。使用 `npm.cmd run update:all` 强制检查全部来源；也可用 `update:daily`、`update:weekly` 和 `update:monthly` 指定范围。

数据位于 `public/data/`。更新脚本优先使用 U.S. Treasury XML 获取美债名义/实际日终曲线、Cboe 获取 VIX 日终值，并抓取 FRED、Yahoo Finance、FRBSF、Atlanta Fed、Investing.com Fed Rate Monitor 和 LME 延迟数据；浏览器不直接访问外部数据源。每个字段保留真实数据日期，缺失值不补零，旧观测不能覆盖新观测。完整规则见 `docs/data-update-runbook.md`。

`config/market-snapshot.local.json` 可保存带时间戳和到期时间的盘中快照，属机器本地文件，已被 .gitignore 排除，不进入任何仓库。

## 双仓发布流程

每次推送前，先向用户列出本次修改内容；仅在用户确认后提交并推送。单次确认只覆盖该次列明的修改，不作为后续推送的长期授权。

页面数据在构建时打包（源码静态 import 快照 JSON），因此每次数据更新后必须重新构建并发布。

```powershell
# 1. 更新结构化数据
npm.cmd run update:data

# 2. 构建并运行语义同步测试
npm.cmd test

# 3. 提交并推送私有源码仓
git fetch origin main
git pull --rebase origin main
git add <本次相关文件>
git commit -m "data: YYYY-MM-DD update"
git push origin main

# 4. 构建静态产物并镜像同步到公开部署仓（自动 commit + push）
npm.cmd run build:pages   # 生成 dist/pages/（含预渲染 index.html、404.html、.nojekyll、run-manifest.json）
npm.cmd run publish       # 同步到 ../macro-workstation-site 并推送 main
```

`publish` 前提：本地已克隆公开部署仓到本仓库同级目录，例如 `git clone https://github.com/EvanYFM/macro-workstation-site.git ../macro-workstation-site`。脚本会先 `fetch + pull --rebase` 同步远端，镜像替换除 `.git` 外的全部文件，校验不含源码/密钥目录后提交推送。

发布后在浏览器验证 Pages：首页渲染、六变量页面切换、图表、数据日期和外部链接。

## 仓库结构

- `garden/`：唯一前端，`index.html` 单文件
- `public/data/`：`latest.json` + `history/` 历史快照
- `config/`：数据源目录 `data-sources.json` 与最近一次执行审计 `update-state.json`
- `scripts/`：数据更新（`update-*.mjs`）、静态化构建（`build-static.mjs`）、双仓发布（`publish-pages.mjs`）
- `tests/`：`*.test.mjs` 单测；`npm test` 按 `package.json` 跑登记的测试文件，再执行 `check:pages`
- `docs/`：运维文档；入口为 `data-update-guide.md` 与 `data-update-runbook.md`
- `researchoutput/`：研究笔记与历史产出（框架、学习记录、宏观日报/周报），不参与站点构建

## 架构

总览汇总六个变量页。发布从私有源码仓经 `npm run publish` 镜像到公开 Pages 仓。

```mermaid
flowchart TB
  subgraph pages ["页面"]
    overview[总览]
    overview --- growth[增长]
    overview --- inflation[通胀]
    overview --- monetary[货币政策]
    overview --- fiscal["财政 / 供给"]
    overview --- liquidity["流动性 / 杠杆"]
    overview --- dollar[全球美元]
  end
  subgraph release ["发布"]
    src[私有源码仓] --> publish["npm run publish"] --> site[公开 Pages 仓]
  end
```

## 迁移说明

- 本仓库由原 `macro-economics-codex` 工作区的 `site/` 目录拆分而来；Codex Sites 托管配置（`.openai/`、`build/sites-vite-plugin.ts`）已移除，构建不再依赖 Codex 平台。
- 已排除：临时截图、Playwright 运行文件、`config/market-snapshot.local.json` 本地快照、构建缓存（`dist/`、`.wrangler/`、`.vinext/`、`node_modules/`）、密钥与机器本地文件。
- 原 Codex Sites 站点暂停使用但未删除；GitHub Pages 验证通过后再决定是否下线。


## 审计修复后的约定

月频/季频尚未实现的来源明确标记manual_verification_required。尝试和成功分别登记，失败/部分失败一小时后重试。GDPNow保留正负号和跨年日期；会议配置在config/fed-meetings.json，到期报错。

更新后归档现有快照，既有历史不覆盖。本次仅补留存已存在的9月9日快照，没有补造中间缺失历史。manifest区分构建generatedAt、检查checkedAt和指标最新观察日期latestDate；latestDate不代表所有指标新鲜。

发布先校验完整目标owner/repo、分支、未保存文件、公开产物白名单和历史保留，再镜像。默认npm run publish先执行测试和构建。


FOMC改为会议目标利率区间分布。HTTP抓取可能403；可用 INVESTING_FED_FILE 指定已核验页面文本导入。失败保留原数据与原来源并显示失败。不是实时行情承诺。详见 docs/data-update-runbook.md。
