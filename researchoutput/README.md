# researchoutput — 宏观经济与贵金属研究笔记

这里是 `macro-economics-codex` 工作区迁移过来的**研究笔记与产出**，并入私有源码仓 `EvanYFM/macro-workstation` 统一维护。仓库根目录之外的内容（站点源码、数据层、脚本、测试）见仓库 README。

## 目录

- `docs/`：长期框架与交接记录
  - `macro-master-framework.md`：宏观总览地图
  - `precious-metals-framework.md`：贵金属主框架
  - `zhang-yu-gold-research-synthesis.md`：研究综述
  - `tradingview-indicator-map.md`：TradingView 指标映射
  - `codex-handoff.md`：每次有意义工作后的交接记录（含数据更新与发布验证结果）
  - 数据更新规则手册在 `../docs/data-update-runbook.md`（随站点一起维护，此处不重复）
- `learning/fed-macro-observer/`：美联储观察的学习任务、笔记、 lesson 与参考手册
- `output/macro-daily/`、`output/macro-weekly/`：历史宏观日报与周报

## 迁移说明

- 站点源码已拆分为独立的双仓结构（私有源码仓 + 公开 Pages 部署仓），正式入口为 https://evanyfm.github.io/macro-workstation-site/。
- 临时截图、`output/playwright/` 下的 UI 抓图、本地盘中快照、构建缓存与机器路径均已排除。
- 这些文档是历史研究产出，未经本次迁移重新核对数据；引用时以文档内标注的数据日期为准。
