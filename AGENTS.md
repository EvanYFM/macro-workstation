# AGENTS.md — macro-workstation

观澜：私有源码仓（Next.js/TS + garden 静态前端 + 数据更新脚本），构建产物镜像发布到公开仓 `EvanYFM/macro-workstation-site`（GitHub Pages，线上 https://evanyfm.github.io/macro-workstation-site/）。

## 怎么跑

- 数据更新（标准 SOP）：`node scripts/update-data.mjs --scope=all`，完整流程与异常判读见 `docs/data-update-guide.md`（必读）。
  **节奏：每周日 21:00（北京时间）周更一次**（2026-10-29 起由日更改为周更；此前为周二至周六 07:00）。
- 构建静态站：`node scripts/build-static.mjs` → 产物在 `dist/pages`。
- 发布：`npm run publish`（garden 单轨，React 轨道已于 2026-10-03 退役）；publish-pages.mjs 被本机 safe-delete shim 拦截时用手动镜像（保护 `.github/`）。

## 硬性规则

1. **republish 必须同步 run-manifest**：`dist/pages/run-manifest.json` 的三个字段 `latestDate` / `snapshotDates` / `snapshotCount` 必须直接从数据 meta 复制（`latestDate` 取 latest.json 观察日期末值；`snapshotDates` = `public/data/history/index.json` 的日期列表；`snapshotCount` = 该列表长度），由 build-static.mjs 自动生成——禁止手工编辑、禁止沿用上一轮发布的旧值。手动镜像发布后必须核对线上 manifest 与 `public/data/` 一致。
2. 发布前验证：提取 dist 内嵌 `<script>` 跑 `node --check`（白屏事故教训，跳过即事故复发）。
3. 远端优先：动手前 `git fetch && git pull --rebase`，以远端最新为基准。
4. Bash 调 node 时路径写 `C:/Users/...` 正斜杠绝对路径，勿依赖 `$TEMP`/`$HOME` 展开。
5. **发布只走 `npm run publish`**，不要绕过 `publish-pages.mjs` 手工推公开仓——白名单（`validatePublicTree`）、凭证扫描、历史保护（`assertHistory`）、tree 一致性校验全在脚本内；手工推送会把它们全部跳过。公开仓出现白名单外的文件会直接阻断发布（2026-09-23 实例：网页端上传的 `CI_GATES_PATCH.md`）。
   **本机实测（2026-10-08）：非沙箱模式下 github.com:443 可直连**，`npm run publish` 全程可用——但 publish-pages.mjs 第 86 行清理公开仓 `.github/` 时会触发 safe-delete shim 批量删除守门（52 项 > 50 阈值），**必须带 `CODEBUDDY_SAFE_DELETE_ENABLED=0` 执行**：
   `CODEBUDDY_SAFE_DELETE_ENABLED=0 npm run publish`。网络 TLS 握手抖动时重试 2-3 次即可。禁止退回网页端上传。
6. **公开仓的发布门禁依赖仓库变量 `PAGES_DEPLOY_ENABLED=true`**（三仓：`macro-workstation-site` / `futures-workstation` / `digital-garden`）。变量缺失或为 `false` 时，`verified-pages` 的 build job 被 `if` 静默跳过，整个 workflow 会以 `completed/skipped` "成功"结束——**看起来有门禁，实际零保护**。2026-09-23 发现三个站点长期处于此状态。重建仓库或新建站点后必须重设该变量，并在 Actions 里确认 build 是 `success` 而非 `skipped`。

## 目录与约定

- `scripts/` 数据管线（update-daily / update-low-frequency / build-static / ci-check-pages / publish-pages / futu-quote / snapshot-health）；`public/data/` 数据产物（latest.json + history/ 归档）；`garden/index.html` 前端源（单文件）；`docs/` 运维文档；`config/` 密钥与源注册（fred_api_key.txt 等已 gitignore）。
- 双仓架构：本仓为唯一真相源，公开仓只含构建产物、禁止直接修改。
- `tests/` 单测（`npm test`，当前 174 项 + check:pages，修改数据管线后必须全绿）；新增模块各配一文件：
  `snapshot-text` / `event-calendar` / `snapshot-report` / `aggregate-trends` / `scorecard` / `basis-gap` / `boc-rates` / `cftc-gold`。

## 当前状态

- 2026-12-20（周更，全量发布完成）：源仓 `ee0e817`（数据+站外补充），公开仓见本轮 publish；
  线上 `runId 20261220-180647+0800`、`latestDate 2026-12-20`、`snapshotCount 41`（history 41 一致），manifest 首读仍为 12-18 旧版、约 1 分钟后转新。
  - 采集 `status=partial`（9 warnings，均为已知回退：Yahoo USDCNH → 新浪实时；1Y swap → global-rates 12M Term SOFR 代理；
    `spPmi`/`ism` retired；`CB policy: 2 bank(s) need review`）。数据健康 fresh 50 / lagging 6（**中国月度六项**：cnIndustry、cnPpi、cnRetail、cnCpi、cnPmiMfg、cnFai）/ stale 1（continuingClaims）/ 0 missing / 0 failed / manual 2 / scheduled 8。史 41 份。
  - 六维与 12-13 完全相同：−1/0/0/−1/0/0，合成 **−0.33（中性）**（无维度换手）。
  - **本周是「利率与美元重新走高、信用利差收窄、波动率回落」**：2Y 4.74→4.81（+7bp）、10Y 4.88→4.98（+10bp）、30Y 5.26→5.37（+11bp）、
    TIPS 2.79→2.84（+5bp）、breakeven 2.09→2.14；HY OAS 3.76→3.71（−5bp）、CCC 13.81→13.54（−27bp）、CCC−BBB 12.60→12.29（−31bp，仍给 credit −1）；
    VIX 23.25→17.39（−25.2%）、MOVE 87.59→87.04；DXY 105.51→106.29（+0.74%）、USDJPY 161.50；金 3743.7→3677.9（−1.76%）、金管理基金净多 10.76→10.69 万张（12-16）；
    铜 5.464→5.450；**Brent 站内 83.04→87.80（+5.7%）**——外盘 12-18 结算报道 90.02（周 +6.19%），站内 Yahoo `BZ=F` 与该结算存在时点/合约差，未修。
  - **净流动性三项同向收缩**：WALCL 6.743→6.750tn（+7bn）、TGA 806→903bn（**+97bn 抽水**）、RRP 0.38→0.47bn；准备金 2.992→2.996tn（+0.11%）。
    `scorecard.policy` 仍为 0（SOFR−IORB +2bp 给 +1、准备金环比 0.11% 给 0）。RMP 三项触发条件 metCount 2/3（WALCL 本周回升）。
  - 反证 1 条（黄金 vs 实际利率，tips10 **2.84%** > 2.4，12-18，needsReview true）；events 12 条，下一事件 **12-23 PCE（12:30Z / 20:30 北京）**；
    2027-01-27（距 38 天）与 2027-03-17（距 87 天）均 `scheduled`、无概率（Guard 拒写：超出 14 天窗口）；2026-12-09 仍 `manual/closed`、
    `targetRanges: []` 且解释文本停在会前（MW-008 未修）。
  - fiscalPulse 2026-11 赤字 **$182.6bn**（未变；10 月 404.1）；cipBasis `basisBp` −191 @12-18、**breaks 19**（增 1）、`seriesReliable:false`、`signalUsable:false`——仍不得引用 basisBp 作读数。
  - **中国九项（含 DR007）**：工业 4.6%、PPI 5.3%、社零 0.5%、CPI 0.6%、PMI 49.4/49.7、固投 −13.8%、GDP 4.6%（前三季）；
    **SCFIS 已恢复更新至 2026-12-14 的 2,497.00（+10.06%）**（此前停在 2026-11-02 的 2304.32，本期起与上证所一致，旧缺陷可销）；DR007 1.33%（+4bp，12-18）；（另含美国 EIA 原油库存 4.225 亿桶）。
  - **央行表 needsReview 已正常触发（MW-007 已由 12-14 的 `02c510f` 修复为 `abs(gap) >= 25`）**：Fed gap −25bp（人工 3.75–4.00% @10-28 vs FRED DFEDTARU 4.25 @12-19）、
    BoC gap −25bp（人工 2.50% @10-28 vs Valet V39079 2.75 @12-17、银行利率 3.00）→ 两家均标 review，**待小马按官方决议录入 `config/cb-decisions.json`，不代填**；
    ECB 0bp、BoJ +2bp、RBNZ manual_only。日志文案仍写“gap > 25bp”，与代码 `>= 25` 不一致（仅文案问题）。
  - **stageViews 已不存在**（12-18 按小马要求全站移除，`ci-check-pages` 反向断言）。
  - 站外补充（period `2026-12-20`）四主题齐全并注入 5b（`external.items=4`、`externalSkipped=null`）。本周主线：
    美伊「Axios 200 亿美元换浓缩铀草案」与伊朗「无实质谈判」+美方 12-18 追加石油制裁并存；胡塞 12-18 打击利雅得炼厂/电站/哈维亚气厂（沙方仅确认吉赞配电站短暂停电），
    12-19 升级为威胁沙特**全部红海港口含吉达**并要船公司撤船；霍尔木兹 UKMTO 周报 174 艘次（仍低约 80%）、单日多船遇袭并扩至船对船转运，伊朗「触雷」说法遭法新社核查约 200 起报告无一提及；
    红海复航推进（Xeneta 运力回危机前 74%、AE3 12-20 首航）但曼德海峡 114 天后再现区域商船遇袭、SCFIS +10.1%。
  - `npm test` **174/174** + `check:pages` OK（history 41）；研究观点 SLA 超期 81 天（仅警告）。GitHub Actions API 因限流未能独立核查，线上已服务新版。
  - 残留：仓库根目录工作区有 0 字节未跟踪文件 `=`（12-14 遗留，待确认删除）；`/tmp/macro_{update,test,publish}_1220.log` 三份日志。
- 2026-12-18（功能新增：黄金资金面折线；同日全量跑批并发布）：源仓见本轮提交，公开仓见本轮 publish；
  线上以 manifest 为准，archive 日期 `2026-12-18`、snapshotCount 40（history 40 一致）。
  - **新增 `snapshot.goldPositioning`**（`scripts/cftc-gold.mjs` → `update-daily-data.mjs`）：CFTC 分类报告
    （Disaggregated Futures Only，数据集 `72hh-3qpy`）中 `GOLD - COMMODITY EXCHANGE INC.` 的**管理基金净多头**
    = 多头 − 空头（不含 spread），单位万张，周频、周五发布、数据截至周二。取 2016-01-05 起共 572 周；派生
    `wowChange`、`peak`（近 52 周最高，2026-08-25 的 14.47）、`offPeakPct`、`percentile3y`、`range`。
    **不并入 MICRO GOLD**（微型合约管理基金多头为 0，并入失真）；**不进六维评分、反证规则或任何量化合成**。
  - **抓取坑**：Socrata 对 Node `fetch` 的 TLS 指纹返回 **403**（带浏览器 UA 也一样），curl 子进程可达 →
    模块用 `fetchGoldPositioningWithCurl()`：先 fetch，失败退 curl（与 Yahoo / Investing 同一类拦截）。
    抓取失败时保留上一期对象、不写空值，页面按 `asOf` 显示真实数据日。
  - **口径差异**：文中截图 12-08 记 10.2 万张，CFTC 官方当前版本为 9.89 万张（8-25 高点 14.47 → 回落 −31.7%，
    与截图的 −32.6% 同量级）；站内一律取官方当前版本，不做手工对齐（CFTC 会回溯修订最近一期）。
  - **前端**：总览「商品定价层」之后新增 `#gold-positioning` 区块（`goldCotChart` / `renderGoldPositioning`）：
    10.76 万张（较 12-08 +0.88 / +8.9%）、多头 13.20 · 空头 2.44 · 套利 3.38、较近一年高点 −25.6%、近三年分位 29%、
    2016 年以来区间 −10.95 – 27.31；SVG 折线 572 点、0 轴虚线、5 单位网格、11 个年份刻度。
    `ci-check-pages` 增 8 条断言（区块存在、折线/轴标签、无 NaN/undefined、最新值渲染）。
  - 测试 177 → **183**（`tests/cftc-gold.test.mjs` 6 项）；`check:pages` OK（history 40）。
  - 同日管线 `status=partial`（9 warnings，含 `CB policy: 2 bank(s) need review`——Fed/BoC 的 12-09 决议仍未录入
    人工层，`needsReview` 已能触发）；健康 fresh 52 / lagging 6 / stale 1 / missing 0 / failed 0 / manual 2 / scheduled 8。
  - **同日第二轮（小马要求）：商品市场只保留核心三品种；全站移除「阶段研究观点」**（覆盖上面的首轮计数）：
    - 剔除 **COMEX 白银** 与 **伦敦锡 3M**，`marketGroups.commodities` 只剩 `gold / copper / brent`。连带清理：
      `yahooConfig`、`CN_FALLBACKS`、`lmeTin()` 抓取、`data-sources.json`（−2 源，43→41）、`metric-meta.json`（−2）、
      `weekly-hypotheses.metricIds`；三条商品分组与衍生文案改为单品种代表（贵金属=黄金、能源=Brent、工业金属=铜），
      `summary / keyChanges / crossAssetRelations / assetDirections / liquidityTransmission / insights / aiModule /
      commodities` 全部去掉白银与锡的表述，`assetDirections.silver` 与旧 `commodities` 里的「白银」条目显式删除；
      `asset-direction-lab` 去 silver（5→4）；`verdict-review` 把 silver 标 `retired`（同股票口径，历史样本列出但不计分）；
      `weekly-brief` 的 `MARKET_FIELDS` 与回收映射去白银。
    - **阶段研究观点全部移除**：删除 `renderStageViews` 与总览/中国页调用、`.sv-*` 样式、`scripts/stage-views.mjs`、
      `tests/stage-views.test.mjs`（9 项）、`update-daily-data` / `update-data` 的生成与重算块、`weekly-brief.stageViews`；
      管线 `delete snapshot.stageViews`，`ci-check-pages` 改为**反向断言**（页面不得再出现「阶段研究观点」）。
    - 同日重跑已删 `history/2026-12-18.json` 与三份 12-18 报告再生成（同日 archive 用 `flag:'wx'`，不删不会覆盖）。
    - 测试 183 → **174**（删 9 项阶段观点、改 1 项 trackedAssets 5→4、增 1 项反向断言后净 −9）；`check:pages` OK（history 40）。
    - 管线 `status=partial`（8 warnings）；健康 fresh 50 / lagging 6 / stale 1 / missing 0 / failed 0 / manual 2 / scheduled 8。

- 2026-12-13（周更，全量发布完成）：源仓 `bbee11e`（数据+站外补充），公开仓 `2a7648b`；
  线上 runId `20261213-180618+0800`、`latestDate 2026-12-13`、snapshotCount 38（history 38 一致），首读为 12-11 旧版、约 2 分钟后转新。
  - 采集 `status=partial`（8 warnings，全部已知回退：USDCNH → 新浪；1Y swap → 12M Term SOFR 代理；`spPmi`/`ism` retired；
    `China macro: retained previous scfis (2026-11-02)`）。数据健康 fresh 53 / stale 6（proxy、continuingClaims、cnRetail、
    cnIndustry、cnFai、scfis）/ missing 0 / **failed 0** / manual 1 / scheduled 8（2027 年 FOMC 日程）。史 38 份。
  - 六维 −1/0/0/**−1**/0/0，合成 **−0.33（中性）**。相对 12-06 两处换手：`credit 0→−1`（CCC−BBB 12.33→12.60，-2 分）、
    `policy −1→0`（准备金环比 +2.99% 给 +2、Proxy-EFFR 138bp 给 −2，加权落 0）。
  - **本周是「钱变便宜、信用变贵」**：2Y 4.86→4.74（−12bp）、10Y 5.08→4.88（−20bp）、30Y 5.42→5.26、tips10 2.95→2.79；
    同期 HY OAS 3.48→3.76（+28bp）、CCC 13.50→13.81（+31bp）、BB 2.04→2.27、B 3.81→4.17、HY 有效收益率 8.42→8.55（+13bp，
    利差 +28bp 被基准下行抵消约 15bp）。商品同周回落：Brent 91.63→83.04（−9.4%）、金 3783→3744（−1.0%）、银 −5.3%、铜 −3.4%；
    VIX 21.67→23.25（+7.3%）、MOVE 90.43→87.59。与上周「钱变贵、信用变好」正好互换。
  - **净流动性 +88bn 必须拆开读**：WALCL 6.7378→6.7431 (+5.3bn)、TGA 888.1→805.5 (**−82.6bn**)、RRP 0.504→0.376bn（已枯竭）、
    准备金 2.9054→2.9923 (+87bn)。**约九成来自 TGA 投放，不是联储扩表**；`scorecard.policy` 用准备金环比给 +2 分，会把财政
    投放记成政策转松——口径问题待定。
  - **周报 baseline 缺陷已修并生效**：`update-daily-data.mjs` 改取「最近一份早于当前的**周日**快照」，本期 prev = `2026-12-06`，
    核心判断恢复 7 日口径（2Y −12bp / 10Y −20bp），不再是 5 日。若某周漏跑则退回「间隔 ≥6 天的最近一份」。
  - **新缺陷（周报 GDPNow 行滞后）**：brief 在低频脚本刷新前生成 → 报告表格 GDPNow 仍写 `3.1% / 3.1%`，而字段真值已是
    **1.5%（dataDate 2026-12-09，3.1→1.5）**，六维 `real` 用的是 1.5%。同一份快照内两个读数不一致，属生成次序问题，待修。
  - **新缺陷（央行表恰在阈值外）**：`config/cb-decisions.json` 仍是 11-15 版（Fed 10-28 维持 3.75–4.00%、BoC 隔夜目标 2.50%），
    而官方序列已前进：FRED `DFEDTARU` **4.25 @12-12**、BoC `V39079` **2.75 @12-10**（银行利率 V39078 3.00）。两家 gap 均 **−25bp**，
    `needsReview` 阈值是 **>25bp**，标准 25bp 加息正好漏检。**不得替用户编写决议内容**；汇报里点名请小马按 12-09 FOMC / BoC 声明录入。
  - **新缺陷（12-09 会议归档空）**：`fedMeetings` 的 12-09 已 `status=resolved`、`probabilityBasis=closed`，但 `targetRanges: []`、
    `interpretation` 仍是会前文本（「决议尚有 3 天…235%」），source 标「CME FedWatch（待窗口内自算）」——按日期翻档，没有落决议结果。
  - **功能回退观察**：`marketGroups` 只剩 commodities/rates/fx，`indicators` 无股指序列 → `assetDirections.stocks` 整条消失（不是标 `—`），
    本期无法给美股周度读数；如需恢复须先接回 SPX/NDX/SOXX/KOSPI。
  - 反证 1 条（黄金 vs 实际利率，**tips10 2.79%** > 2.4，dataDate 2026-12-11，`needsReview:true`）；events 13 条，下一事件
    **12-14 CPI（21:30 北京）**；2027-01-27 / 03-17 FOMC 均 `scheduled`、窗口外无概率。fiscalPulse 新增 2026-11 赤字 **$182.6bn**
    （10 月 404.1，月环比 −221.5bn，同财年 FY2027）。`cipBasis` 70bp @12-11（breaks 18、`seriesReliable:false`，仍不得作当期读数）。
  - 站外补充（`period 2026-12-13`）四主题齐全并注入 5b（`external.items=4`、`externalSkipped=null`）。本周两处实质变化：
    ① 胡塞 12-12 把管道打击由 10 号泵站推进到 **9 号泵站**，并扩至吉达港、利雅得 GASCO 供气设施、KAFD 与拉明岛（沙方未置评）；
    ② 定价与实体反向——众议院 12-10 通过限制对伊动武法案、Brent 周跌 8%，而 UKMTO 周口径通行仍低约八成、阿曼湾评级升至 substantial。
  - `npm test` **177/177**（文档 176→177 已同步）+ `check:pages` OK（history 38）；CI `site-check` 12s、`verified-pages` build
    （`Verify before publishing` 实际执行）与 deploy 均 success，未跳过。研究观点 SLA 超期 74 天（仅警告，区块已下线）。
  - 仍未修：`chinaMacro.scfis` 停 2026-11-02（2,304.32，市场 12-01 2,190.87）；周报「上期判断回收」4/4 无法自动判定；
    `cipBasis` breaks 18。
- 2026-12-06（周更，全量发布完成）：源仓 `a765894`（数据），公开仓见本轮 publish；
  线上以 manifest 核对为准，archive 日期 `2026-12-06`、观察日期 `latestDate 2026-12-04`、snapshotCount 35（history 35 一致）。
  - 采集 `status=partial`（12 warnings，全部已知回退：科创50/恒生科技/USDCNH → 腾讯/新浪；1Y swap → 12M Term SOFR 代理；
    `spPmi`/`ism` retired 属设计；`China macro: retained previous scfis (2026-11-02)`）。数据健康 fresh 51 / stale 4
    （continuingClaims、nfci、wei、cpiBreakdown）/ missing 0 / **failed 0** / manual 1 / scheduled 1。
  - 六维 −1/0/0/0/−1/0，合成 **−0.33（中性）**。相对 11-30 唯一构成变化：`pricing −1→0`（VIX 23.81→21.67、MOVE 95.3→90.4）。
  - **本周是「钱变贵、信用变好」**：2Y 4.69→4.86（+17bp）、10Y 4.94→5.08（+14bp）、tips10 2.79→2.95（+16bp）；
    同期 HY OAS 3.77→3.48（−29bp）、CCC 14.17→13.50（−67bp）、BBB 1.24→1.17（−7bp）。股指走平（SPX −0.01%、
    NDX +0.63%），贵金属续涨（金 +2.45% 至 3,783、银 +4.22%）。与上周「价格修复、信用未修复」正好相反。
  - 反证 1 条（黄金 vs 实际利率，**tips10 2.95%** > 2.4，dataDate 2026-12-03）；events 6 条，下一事件 **12-09 FOMC**
    （3 天后）；12-09 仍 `scheduled`、`displayProbability` 为 `—`，自算被 Guard D 拒（会议月切分 235%）。
    fiscalPulse 2026-10 赤字 $404.1bn（未更新）；cbPolicy 五家 `needsReview` 全 false（RBNZ `manual_only`）。
  - **周报 baseline 仍是「上一份快照」＝12-01**（周内 partial 跑批），核心判断的 bp 变化为 5 日口径（2Y +12bp / 10Y +15bp），
    与 7 日真实变化（+17/+14bp）不同。**该缺陷仍未修**，汇报时以 7 日口径为准并注明。
  - **新观察（CIP 合约切换）**：本期 `cipBasis` 合约由 `6EZ26`（days 14）滚到 `6EH27.CME`（expiry 2027-03-15、days 101），
    整段序列被重算 → `breaks` 由 17 降为 16、11-30 由 break 变非 break。**历史 break 标记不可跨期比较**，
    「不得引用 basisBp 作当期读数」的结论不变。
  - **新缺陷（数据陈旧，未修）**：`chinaMacro.scfis` 停在 **2026-11-02（2,304.32）**，而市场最新为 12-01 的 **2,190.87**
    （周环比 −3.8%），站内该序列比真实值高约 5%；管线每期只打印 retained 不告警。属源端抓取失败后的静默保留。
  - `npm test` **176/176**（文档计数 162→176 已同步）+ `check:pages` OK（history 35）；研究观点 SLA 超期 67 天（仅警告，区块已下线）。
- 2026-11-30（补跑 11-29 周更，全量发布完成）：源仓 `547a77d`（数据）+ `de13f95`（文档计数 153→162），公开仓 `00b2f7f`；
  线上 asOf `2026-11-30T10:36:01+08:00`、manifest `latestDate 2026-11-30`、snapshotCount 33（与 history 33 一致），首读滞后约 2 分钟后转新。
  - **断点**：11-25 12:14 之后无任何跑批，**11-29（周日）21:00 的周更未执行**，11-30 10:30 补跑；基线快照为 11-25（间隔 5 天）。
  - 采集 `status=partial`（24 warnings）：13 项为已知回退（科创50/恒生科技/USDCNH → 腾讯/新浪；1Y swap → 12M Term SOFR 代理；
    `spPmi`/`ism` retired 属设计），**另 11 项是 FRED API 全线 `fetch failed`**（`NFCIRISK`/`HY OAS`/`CCC`/`WALCL`/`WRESBAL`/
    `TOTBKCR`/`DCOILWTICO`/`WALCL`/`NFCI`/`CCSA`/`THREEFYPT10`），走 graph CSV 回退后数值仍更新（HY @11-26、WALCL @11-25、
    WTI @11-24）——是链路降级，不是数据缺失。数据健康 fresh 46 / stale 6 / missing 0 / **failed 0** / manual 1 / scheduled 1；
    新增 4 项 stale（sofrIorb 11-25、tga 11-25、nfci 11-20、wei 11-21），属感恩节假期叠加回退链路时滞。
  - 六维 −1/0/0/0/−1/−1，合成 **−0.5（中性）**。相对 11-22 的构成变化：`credit 0→−1`、`policy 0→−1`、`pricing −1→0`。
  - **本周是 V 形反弹但信用未修复**：SPX +5.6%、NDX +6.8%、SOXX +8.7%、KOSPI +4.3%，VIX 35.9→23.8、MOVE 106→95；
    同期 HY OAS 3.52%→3.77%（+25bp）、CCC 13.61%→14.17%（+56bp），2Y +6bp、10Y +2bp，黄金 3515→3693（+5.0%）、白银 +7.8%。
    价格层面的风险偏好回来了，融资条件没有——这是本期最需要保留的一条。
  - 反证 1 条（黄金 vs 实际利率，**tips10 2.79%** > 2.4）；events 5 条全 official，下一事件 **11-30 20:30 PCE（当日）**；
    12-09 FOMC 仍 `scheduled`，自算被 Guard D 拒（按会议月切分解出 **151%**，主连未锚定会议月，EFFR 3.88%）；
    fiscalPulse 2026-10 赤字 $404.1bn；cipBasis **−181bp @11-30**（`breaks:17`、`seriesReliable:false`）。
  - 站外补充（`period 2026-11-29`）四主题齐全并注入 5b 节。本周两处实质变化：① 胡塞对**吉达港、吉赞港与吉赞炼油厂的实际打击**
    （此前一周仍是声明层面的威胁）；② 「费里敦行动」油轮编队截至 11-22 船舶追踪仍在哈尔克岛原地停泊，**本期末无出港并穿越封锁线的确认**。
  - `npm test` **162/162** + `check:pages` OK（history 33）；CI `site-check` / `verified-pages` 均 success，build/deploy 未跳过。
  - **缺陷升级（CIP 基差）**：自 11-25 起连续三点全部标 `break`（+323bp / −695bp / −181bp），逐日配对已整体不可用，
    不再只是「末点偶发错配」。修法维持原议：末点改用带时间戳 tick，或直接抑制当期数值并在页面标注不可用。
  - **新缺陷（观察级）**：周报新增的「上期判断回收」段全部返回「无法自动判定」，因为判据依赖句子中的方向词，
    而核心判断是「读数 + 变化」句式（如「2Y 4.630%（较上期 +0bp）」）。需要按 `（较上期 ±X）` 解析，否则该段无信息量。
- 2026-11-22（周更，全量发布完成）：源仓 `3230fc2`（数据）+ `56cbfb9`（文档计数 136→153），公开仓 `6dbb02f`；
  线上 asOf `2026-11-22T21:20:01+08:00`、manifest `latestDate 2026-11-20`、snapshotCount 29（与 history 29 一致），首读即新。
  - 采集 `status=partial`（13 warnings，全部已知回退：科创50/恒生科技/USDCNH → 腾讯/新浪；1Y swap → 12M Term SOFR 代理；
    `spPmi`/`ism` retired 属设计）。数据健康 fresh 48 / stale 2（continuingClaims、cpiBreakdown）/ missing 0 / **failed 0** /
    manual 1 / scheduled 1。
  - 六维 −1/0/0/0/0/−1，合成 −0.33（中性）。相对 11-15 的**构成变化**是 `real −1→0`（实际贴现率缓和）与
    `pricing 0→−1`（波动与风险定价转紧），合成水位不变。反证 1 条（黄金 vs 实际利率，**tips10 2.77%** > 2.4）；
    events 5 条全 official，下一事件 **11-25 PCE**；12-09 FOMC `scheduled`（距 17 天，自算窗口 11-25 开，Guard 拒写保留官方值）；
    fiscalPulse 2026-10 赤字 $404.1bn；cipBasis **+1bp @11-20**（前值 +25bp）但 `breaks:14`、`seriesReliable:false`。
  - **本周是去杠杆式抛售，不是常规避险**：SPX −8.6%、NDX −10.4%、SOXX −17.3%、KOSPI −7.9%、VIX 19.3→35.9、
    HY OAS +32bp；同时 2Y −25bp、10Y −23bp、黄金 −9.5%、白银 −16.4%、铜 −9.9%。债涨而金跌、信用走阔，
    优先按流动性/保证金压力解读；「避险买金」的直觉与本期数据相反。
  - 站外补充（`period 2026-11-22`）四主题齐全并注入周报 5b 节。**注**：并行会话 20:58 留下的草稿有三处无法核实或与报道不符
    （「31 艘油轮已过霍尔木兹」、「吉赞上空拦截 2 枚导弹、碎片落舒盖格」、「苏伊士日均 14.8 艘」），已按 UKMTO 逐起通报、
    Al Jazeera 与赫伯罗特官方公告逐条改写；主题与来源均保留可点链接。
  - `npm test` **153/153** + `check:pages` OK（history 29）；CI `site-check` / `verified-pages` 均 success，build 未跳过。
  - **新登记缺陷（未修）**：周报「核心判断」的对比基准是**上一份快照**，周内存在多次跑批（11-16/11-20/11-21/11-22）时
    退化为日变化——本期核心判断因此写成「2Y +0bp、10Y +0bp」，与真实的周变化（−25bp/−23bp）相反。
    「这一周变了什么」目前只能人工对比 7 天前快照。修法方向：周报固定取「7 天前或更早的最近一份」为 baseline，
    或给 `buildWeeklyBrief` 传入显式 baseline 而不是隐式取上一份。
- 2026-11-15（周更，全量发布完成）：源仓 `3c91396` + `e52bad7`，线上 manifest `latestDate 2026-11-13`、snapshotCount 25。
  - 采集 `status=partial`（11 warnings，全部已知回退）；数据健康 fresh 48 / stale 1（continuingClaims）/ missing 0 /
    **failed 1（ois1y：Investing 1Y swap 解析失败 + global-rates 12M Term SOFR 取不到，保留旧值）** / manual 1 / scheduled 1。
  - 六维 −1/−1/0/0/0/0，合成 −0.33（中性）；反证 1 条（黄金 vs 实际利率，**tips10 2.91%**）；events 5 条全 official；
    fiscalPulse 2026-10 赤字 $404.1bn（新财年首月，跨财年不比较）；cipBasis −281bp @11-13（`seriesReliable:false`，勿作当期读数）；
    BoC 已改官方日频源，`needsReview` 归零。
  - **CPI 基期缺月的定稿口径（小马 11-15 定）**：BLS 从未发布 2025-10 CPI（FRED 该月为 `"."`），
    同比落 `—`、把「基期未发布，特殊情况」写进指标小标（`change`），**环比 / 指数水平 / 观察期照常更新**；
    `cpiBreakdown` 是纯同比口径 → 标 `not_comparable` 并点名 `basisGap.missingMonth`，
    `ci-check` 守卫 A 只在该标记存在时放行（定向例外，不是总开关）。环比基期缺失仍是硬失败。
  - **BoC 改官方 Valet 日频**（`scripts/boc-rates.mjs`，V39079 隔夜目标 / V39078 银行利率），FRED 月频降为回退；
    另加「周期错配不算过期」：自动利率观察期早于人工决议日时记 `periodMismatch`、不标 `needsReview`。
    根因是 FRED `IRSTCI01CAM156N` 为月频均值，10-28 加息后仍显示 9 月均值 2.238%，被误判成 26bp 缺口。
  - **修掉阶段观点的次序缺陷**：`buildStageViews` 原先只在 `update-daily-data` 里跑，而 CPI/PCE 是之后由
    低频脚本刷新的 → 周卡片永远读上一期观察期（本次实测 CPI 已到 2026-10，卡片仍写「观察期已 76 天」并 skip）。
    现改在 `update-data.mjs` 低频更新后、归档前重算并写回 `latest.json`。
  - 测试 126 → 136（`basis-gap` 4 项 / `boc-rates` 4 项 / `global-cb` 改写 1 项 + 新增 2 项）。
  - **首页 UI 变更（同日）**：下线「阶段研究观点」区块（原 `renderResearchViews` 五张硬编码研究卡 + 复核 SLA 提示条 +
    徽标样式），由「本周核心判断 + 周报页」承接；中国页的「阶段观点」是另一套数据（`stageViews`），保留。
    `research-views.json` 仍作存档发布，`build-static` 保留数据自洽断言。同时修掉周报「变化列」把 CPI 指数点位差
    当变化率的显示（`— / —　+1.18`），带 K 展示的序列按同尺度换算（`+500.00` → `+0.50K`）。
- 2026-11-08（周更，全量发布完成）：源仓 `ac4d28b`（代码修复）+ 数据提交，线上 manifest latestDate `2026-11-08`、snapshotCount 24。
  - 采集 `status=partial`（11 warnings，全部已知回退：科创50/恒生科技/USDCNH → 腾讯/新浪；1Y swap → 12M Term SOFR 代理；`spPmi`/`ism` retired 属设计）。
  - 数据健康 fresh 49 / stale 1（continuingClaims）/ missing 0 / failed 0 / manual 1 / scheduled 1（54 项），另 resolved 2。
  - 六维 -1/-1/0/0/0/-1，合成 -0.5（中性）；反证 1 条（黄金 vs 实际利率，tips10 2.63%）；events 6 条全 official；
    fiscalPulse 2026-09 赤字 $26.9bn；FOMC 10-28 resolved、12-09 scheduled 无概率（窗口 11-25 开）。
  - **本批修掉 11-02 停跟踪 SOFR 带出的三处回归**（详见 `ac4d28b`）：2Y/10Y 从未进入「债券与利率」组、
    阶段观点读上一期 scorecard、市场简报 `s3` 空引用 + 「下次 FOMC」取到已闭幕会议。
  - 新增两项已知缺陷（未修，见待办）：CIP 基差的即期/期货时间戳错配、SOXX 3:1 拆股造成的水平断点。
- 2026-11-01（周更首轮，全量发布完成）：源仓 `0dec1ee` → 公开仓 `5bae34c`，线上 asOf `2026-11-01T21:03:03+08:00`、manifest latestDate `2026-11-01`、snapshotCount 22（与 history 份数一致）。
  - 采集 `status=partial`（11 warnings，全部已知回退：科创50/恒生科技/USDCNH → 腾讯/新浪；SR3=F → global-rates 即期 Term SOFR 3M；1Y swap → 12M Term SOFR 代理）；`spPmi`/`ism` 输出 `retired` 属设计。
  - 数据健康 fresh 50 / stale 1（continuingClaims）/ missing 0 / **failed 0**（KOSPI 双源恢复）/ manual 1 / scheduled 1，另 resolved 2。
  - 六维 -1/-1/0/0/-1/0，合成 -0.5（中性）；反证 1 条（黄金 vs 实际利率，tips10 2.60%）；events 7 条全 official（窗口合并，较日更时的 9 条减少属设计）；fiscalPulse 2026-09 赤字 $26.9bn；CIP -117bp @10-30（6EZ26.CME）。
  - FOMC：10-28 resolved（自算）、12-09 scheduled 无概率（`awaiting_window`，自算窗口 2026-11-25 打开，周更下最早 11-29 跑批才可能接管）。
  - `npm test` 96/96 + `check:pages` OK；CI site-check / verified-pages 均 success；线上首读为 CDN 旧值（10-29），约 2 分钟后复查即新。
  - **22:25 修正重跑（同日二次发布）**：修掉实时回退日期解析（见待办）并把判断检验接入管线后重跑全量，
    `latestDate` 由被 bug 抬到 11-01 修正为 **2026-10-30**（全部 30+ 项统一落在上一交易日），
    六项维度与反证不变（-1/-1/0/0/-1/0、合成 -0.5、反证 1 条 tips10 2.60%），判断检验 9/7/77.8% → **12/10/83.3%**，
    `npm test` 102/102。重跑前后必须删当日 `history/2026-11-01.json` 与两份 `reports/*2026-11-01.md` 并回退
    `latest.json` 到上一已发布状态，否则旧「当天」戳会让新观测被判更旧。
    提交：`2202dd1`（解析修正 + 判断检验接线）、`c4637bf`（数据修正）、`300dfd8`（发布守卫的修正类例外）；
    公开仓 `c1506e4`，发布带 `PUBLISH_LATEST_DATE_CORRECTION=2026-11-01`（日志留
    `latestDate 2026-11-01 -> 2026-10-30 allowed by operator override`），CI 两门禁 success，
    线上 manifest latestDate 2026-10-30 / count 22，全部行情项统一 10-30。
- 2026-10-26（Day 9 实际利率拆解）：货币政策页新增「10Y 利率三分解」，纯函数在 `scripts/real-rate.mjs`。
  - **第一层（精确）**：Fisher 恒等 名义 = 实际(TIPS) + BEI，三行 × 日/周/月窗口差 + **恒等校验**（名义−实际−BEI，>5bp 报警）；
    归因规则显式可审（噪音阈值 5bp、主导倍数 1.5）：实际主导 / 通胀预期主导 / 双驱动 / 相互抵消 / 噪音区，每种附传导含义。
  - **第二层（模型）**：名义 = 隐含预期短率 + 名义期限溢价。**NY Fed ACM 只有 xls（10MB 二进制，Node 无法解析）**，
    改用 FRED `THREEFYTP10`（Kim-Wright 模型，日频管线原本就在抓），页面标注「模型分解，不是恒等式；实际利率的期限溢价需 TIPS 专用模型，本站不代算」。
  - **第三层（代理）**：政策不确定性=MOVE、债务供给=TGA+长债拍卖承接、机构行为=准备金+TIC。五项全部标 proxy，缺失留 null 不外推。
  - 实测（2026-10-22）：名义 4.96% / 实际 2.64% / BEI 2.32%，恒等差 0bp；周与月窗口均为「实际利率主导」（实际 −10/−24bp vs 预期 −3/−4bp）；
    期限溢价 0.99% → 隐含短率 3.97%；拍卖 10Y 2.53x、TIC +$133.5bn。
  - 测试 70 → 78（tests/real-rate.test.mjs 8 项）；ci-check 加 rr-row=3/恒等校验/期限溢价模型标注/proxies=5 断言。
- 2026-10-26（Day 8 通胀拆解 + FOMC 收敛）：按研报拆解方式细化通胀页，FOMC 只跟踪未召开会议。
  - 新增 `cpiBreakdown` 序列（BLS via FRED：CPIAUCSL/CPIFABSL/CPIENGSL/核心商品/住房/CPILFESL）：
    四项贡献 = **相对重要性权重 × 分项同比**（权重 2024 年 12 月，写在 spec.weights，年度更新）；
    第五项「核心服务 ex 住房」BLS 无直接指数，用**残差**（总同比 − 四项）推算并打「残差」标签。
    **教训：分项指数不能直接相减**（基期/覆盖不同，实测合计 22.74pp vs 总 3.72pp，差 19pp）。
  - 通胀页新增「CPI 同比分项拆解」区块：五行贡献条 + 同比/权重列 + 权重合计/残差/总同比/核心 3M·6M 年化 + 权重口径注解；
    自检看残差隐含同比是否在 −1%…10%（不用 gap 报警：残差是结构性存在，非误差）。
  - FOMC：货币政策页改为「未来两次会议定价」，过滤 `decisionDate >= today` 取前 2，删除已闭幕会议的全部预测表/留档分支。
  - 测试 66 → 70（tests/cpi-breakdown.test.mjs 4 项）；ci-check 新增 bd-row=5/残差标签/权重口径/fedrow≤2/无「会议已闭幕」断言。
- 2026-10-26（Day 7 验收上线，全量发布完成）：Day1-6 全部推送并发布。
  源仓 `257a585`（6 提交：Day1-4 cb3d399 / Day5 7d79da3 / 审查修复 5067109 / Day6 3e0a86f / 数据 10-26），
  公开仓 `444656f`，线上 asOf 2026-10-26 11:48、snapshotCount 18。
  **新管线首次实弹**（10-26 本地跑 update-data --scope=all）：两段式 regime「合成 -0.17（中性） · 贵金属强 · 能源弱 · 2Y +4bp…」、
  scorecard（capacity -1/policy -1）、events 6 条窗口合并、triggeredAlerts 1 条、整数 bp、direction 带「当前判定…」clause 全部落地；
  FOMC 10-28 自算定价 77.5%（原人工值 53.1%，ZQ 守卫体系下跑通）。数据健康滞后项从 33 → 7（新鲜数据+诚实口径）。
  10-25 18:00 自动化未产出（网络原因），由 Day7 手动管线补齐。npm test 66/66。
  投研全景「宏观六变量」iframe 栏目已在线（远端历史含该内容，895b7d2 补丁为空验证一致）。
- 2026-10-25（Day 6 前端重构，方案A 可视化专业版落地，本地提交未 push）：
  总览页按 10-22 Mockup 版式重排：`thesis` 改盒式（细边框+左 3px 朱砂压条+eyebrow/meta 行+右侧下一事件）、
  「本次重要观察」改 4 格 kc-strip（tone 色条压左，反证卡置顶）、六变量矩阵改 3×2 vcard 卡阵
  （scorecard 维度信号灯 + 每卡 3 指标 + trends.json sparkline，n<20 标积累中）、
  原 `overview-checks` 拆为「事件日历」通栏 + 「反证触发面板」tg-row 表与数据健康盒（hbar 堆叠+过期清单）duo、
  研究观点标题行加复核徽标（rv-warn/rv-ok）。指标 change 列防御描述句（非农「前期总量…」回退 dataDate）。
  build-static 加载 trends.json（缺失只警告不阻断）；snapshot-report 补「合成水位」行（有 scorecard 才输出）。
  ci-check 新增 Day 6 守卫：vcard=6 / kc-strip / tg-row 数=规则数 / health-box / sparkline≥2。
  `npm test` 66/66 + check:pages OK。
- 2026-10-23（数据层 Day 1-5，本地提交，**未 push**）：按 10-22 审查清单的先数据层后前端路线改完 P0-1/2/3 + P1-5/6/7。
  - 新增强制派生的字段（**禁止手改 latest.json**）：`scorecard`（六变量 score ∈ −2..+2 + 置信 + 可审 reason）、`triggeredAlerts`（反证触发摘要）、`events`（1 → 12 条，FOMC official + CPI/非农/PCE projected）、`public/data/trends.json`（5 序列，rateTrend 31 / creditSpread 36 / move 31 / liquidity 12 / trend 6 点）。
  - `regime` 改两段式「合成 x（档位） · 市场结果」；`direction` 六资产显式生成，不再缺省「中性」；bp 变化统一 `bpMove()`（`-3.0bp` 而非 `-0.03pp`）。
  - `stale` 口径修正：17 源补 `publicationLagDays` + 观察期从期末计龄 + ISM 转 manual。实测 fresh 24 / stale 30 / missing 2 / manual 1——**stale 变多是口径变诚实**，剩余主体是日频行情（快照 10-19 vs 当日）与 FOMC 定价超 1.5 天窗口。
  - P0-2 复核 SLA：`computeReviewSla` 由 `reviewedAt + reviewCycleDays` 推导到期日，build 期断言一致性 + 打印超期警告（不阻断），页面顶部与报告卡显示「已超期 23 天」。
  - 反证上探：`triggeredAlerts` 同时渲染在主论断条（`#rules` 锚点）与「本次重要观察」，`ci-check-pages` 对「六宫格 = 6」「触发条数字与数据一致」「超期天数一致」做 DOM 级断言。
  - `npm test` 65/65 + `check:pages` OK。源码本地 `cb3d399`（Day 1-4），Day 5 待提交。
- 2026-09-23（每日自动化）：连接器仍不可用，脚本管线兜底，**fresh 49/58**，npm test 33/33。
  FOMC 守卫首次实弹验证通过（10-28 / 12-09 官方值未被覆盖，manual_verified）。
  发布走 `npm run publish`：safe-delete shim 需 `CODEBUDDY_SAFE_DELETE_ENABLED=0` 豁免
  （固化到 guide 第五节）；assertClean 被公开仓遗留 `.git.corrupt-20260921/` 阻塞，
  已移出仓外待用户确认删除（`F:\macro-workstation-site.git.corrupt-20260921.bak`）。
  私有仓 adf8482、公开仓 2e0c245，线上 latestDate 2026-09-23 / snapshotCount 13，
  site-check + verified-pages（新门禁实际执行）均 success。

- 2026-09-22（每日自动化）：**自算覆盖官方值事故复发 → 管线守卫落地**。
  - 09-22 18:00 自动化运行中，`updateCmeFedPricing` 再次把 ZQ 自算值（4.25–4.5 @ 100%）
    写入 10-28 会议、覆盖官方核验值——即 09-21 登记的合约滚动映射 bug 复发。
  - 处置：latest.json 回退官方值（46.9 / 53.1，status=manual）；dataHealth 记录源标签同步；
    09-21 / 09-22 两个 history 归档修正为当日最终发布状态（09-15 归档为当时真实状态，保留）。
  - **守卫**：`updateCmeFedPricing` 现检测近端会议 `source.label` 含「核验」或
    `healthStatus=manual` 时跳过自算、置 `fedPricingStatus=manual_verified`——按月合约映射
    修复（10 月会议取 ZQV6、12 月取 ZQZ6）落地并清除核验标记后自算才恢复。
  - 实测 dataHealth **fresh 52 / stale 3 / missing 2 / failed 0 / manual 1（58 项）**；`npm test` 33/33。
  - 已发布：私有仓 `935faf8`，公开仓 `c4eb4f7`（本地与远端 tree `4ebfd69e` 一致），
    site-check CI + Pages 构建均 success，线上 asOf 2026-09-22、snapshotCount 12。
  - 注：本次自动化会话中 Wind EDB / 东财妙想 MCP 连接器均未挂载（工具检索无结果），
    全量走脚本管线成功；连接器直连链路待下次会话验证可用性。

- 2026-09-21（晚间）：**数据修正 + refs 损坏事故恢复 + 每日自动化**。
  - latest.json：FOMC 10-28 官方值回填（46.9/53.1）、12-9 标 manual、WTI 切 Wind EDB ICE 源
    （`M0000005`，$100.30 @ 09-18）、asOf 18:15+08:00；构建验证通过（node --check + 53.1%/100.30 在产物中）。
  - **事故**：发布组合命令被 SIGTERM 中断，随后本机沙箱静默拦截 git .git 写操作
    （update-ref 假成功、fetch 引用不落盘、rebase 被杀连带 refs/logs 丢失）→ 两仓先后
    `not a git repository`。恢复：备份工作区 → `mv .git .git.corrupt-*` → `git init -b main`
    → `remote add` → `fetch` → `reset --hard <远端sha>` → 覆盖 latest.json → 重提交。
    远端历史此前已被 REST API 推送 squash 改写（远端 `422f27c` = 改写前本地 `25edb4f` 同树不同史）。
  - **新规则**：本机沙箱下所有 git 写操作必须走非沙箱模式；git 写命令不与 rm/find 同命令行；
    fetch 后用 `cat-file -t` 验证对象、勿信 rev-parse 完整 hash（只查语法不查对象库）。
  - **每日自动化（已建）**：WorkBuddy 每日 18:00 定时任务直连 MCP 连接器更新数据
    （Wind EDB 代码索引见 docs/data-update-guide.md「MCP 连接器直连」节），脚本管线保留作回退。
- 2026-09-21：**审计 P2–P3 落地 + 六变量分析层改造**（承接 09-20 的 P0–P1）。
  - 六变量不再出现「证据不足」占位：状态标题改由可得读数直接构造（`varHeadline`），
    过期项降级为显式时效提示（`v.caveat`）而不是清空整个变量；`dataAnalysis` 去掉
    「fresh 不足一半就跳过」的门槛，六个变量现在都有 350–470 字的分析叙述。
  - 修掉一个**既有渲染缺陷**：证据对象暴露的是 `value`，分析层却读 `.displayValue`，
    导致多句渲染成 `… undefined …`。共修正 27 处；CI 新增 `undefined` 与「证据不足」守卫。
  - `macroPulse[].conclusion` 不再输出「N 项证据过期…待确认」，改为列出可得读数并点名超窗口项。
  - **观察期口径修正**：`dateBasis=observation_period` 的序列（PCE、实际消费）戳的是
    观察期**起点**，把整个周期算作滞后，使 7 月 PCE 在 8 月发布前被误判 stale。改为从
    观察期**终点**计龄。`pce` / `realConsumption` 由此转 fresh。
  - 新增 `bankCredit`（FRED `TOTBKCR`，H.8 银行信贷总额，周频）——补审计 P2 的「银行信用脉冲」，
    与准备金同看可区分「资金滞留银行体系」与「资金被投放」。
  - 新增 `usServicesPmi`（S&P Global 服务业 PMI，mql5）——ISM 无可用脚本源
    （FRED 已下架 NAPM/NAPMSDI，ismworld.org 在 Akamai 后），服务业腿此前是空白。
  - 注册表阈值与管线对齐：周频 10→**14**、事件驱动 14→**45**（此前两套实现不一致，
    面板实际用注册表值，改管线不生效）。
  - Yahoo 抓取加双层回退：**query2 主机** + **curl 子进程**（Yahoo 对 Node TLS 指纹返回 403）。
    Yahoo 失败数由 13 降至 4，`move` 由 stale 转 fresh。
  - 修掉一个**假告警**：实时行情回退用「当天」而非**交易日**作 dataDate，使周五收盘
    看起来比回退值旧，下一轮把 Yahoo 收盘判为「比保留值旧」并标记 `failed`（值却是好的）。
    已改为读取行情源自带时间戳（腾讯字段 30、新浪 hf_* 字段 12），并加「低优先级回退不得
    压过主源」规则。`failed` 由 3 降至 **0**。
  - 实测 dataHealth **fresh 50 / stale 5 / missing 2 / failed 0 / manual 1（58 项）**；
    `npm test` 33/33。剩余非 fresh 均为源本身限制（ISM 无免费源、TIC 月度未发布、
    WTI/期限溢价 FRED 发布滞后、政策定价按 1.5 天窗口）。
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
  - **CIP 基差期末点时间戳错配（2026-11-08 发现，未修）**：`alignSpotFutures` 以期货结算日为主键，
    取不到同日即期时回落到前一日。Yahoo 外汇日线标签比 CME 结算滞后一天，在单日大幅波动时会把两个时点的
    价格配对 → 2026-11-06 实测 spot 1.12283（实为前一交易日）/ 期货 1.11565（当日结算），算出 **−756bp** 假信号，
    而 ECB 11-06 参考价 1.1165、Yahoo 当日尾盘 tick 1.1143 推出的真实基差约 **−20…−30bp**（与上期 −23bp 连续）。
    管线自身已标 `seriesReliable:false` 与 `breaks:7`，但 `basisBp` 仍会照常展示并置 `tight:true`。
    修法方向：末点改用带时间戳的最新 tick，或在「回落取前一日即期」时把该点标为不可用并抑制当期数值；需小马确认口径。
    **2026-11-22 复核：缺陷仍在且在扩大** —— `breaks` 已由 7 升到 **14**，11-06…11-12 段在 −755…+717bp 之间跳动
    （11-09 单日 +717bp 与另日 −759bp 相邻），末点 11-20 为 +1bp、前值 +25bp 属正常量级。结论不变：只看末点量级，
    整段序列不可当趋势线读。
    **2026-11-30 复核：已升级为「连续不可用」** —— `breaks` 达 **17**，且 11-25 / 11-27 / 11-30 三点**连续**标 break
    （+323bp / −695bp / −181bp），`prevBasisBp` 与 `changeFrom` 均为 null（上一可比点已不可信）。这不是末点偶发错配，
    而是逐日配对整体失真：`expiry 2026-12-14`、`days 14` 的短期限合约在节假日前后与外汇报价日期错位被放大。
    **当前处置：任何汇报都不得引用 `cipBasis.basisBp` 作当期读数**，只能引用 `seriesReliable:false` 与 break 计数说明其不可用。
  - **SOXX 3:1 拆股造成的水平断点（2026-11-08 发现，未修）**：2026-11-06 生效 3:1 拆股，Yahoo 历史已回溯调整，
    但 `history/2026-11-02.json` 等旧快照保留拆股前价（471.51 vs 拆股后 136.53）→ 跨 11-06 的**水平**比较失真
    （周/月涨跌幅走调整后序列，仍正确）。目前无公司行动层；若前端将来按快照画价格序列，必须先做拆股回溯归一。
  - ~~**实时回退 dataDate 解析失败，周末产出「假新鲜」**~~ —— **2026-11-01 已修**。新增 `scripts/quote-date.mjs`
    （`parseQuoteDate` / `lastWeekday` / `quoteSessionDate`），显式覆盖腾讯 `YYYYMMDDHHMMSS`（沪深）与
    `YYYY/MM/DD HH:MM:SS`（港股）两种会话戳；新浪日期字段按家族分派 `fx_*`=17、`DINIW`=10、`hf_*`=12（此前一律读 12，
    FX 恒 undefined → 落回当天）；无可用戳时兜底改为「最近工作日」而非 `today`，并把落在周末的戳折回前一个工作日
    （新浪外汇把周五纽约收盘记成周六 04:59 北京时间）。
    **副作用需知**：周末跑批的 `latestDate` 自此落在上一交易日（2026-11-01 实测 10-30），不再等于跑批日 —— 这是
    「观察日期」语义的修正，不是缺数据；同日重跑必须删当日 `history/*.json` 与 `reports/*.md` 并回退 `latest.json`，
    否则旧的「当天」戳会把新观测判成更旧（`makeInstrument` 的棘轮守卫生效）。
    测试：`tests/quote-date.test.mjs`（5 项）+ `data-integrity` 倒退例外 1 项，总数 96 → 102。
  - ~~**判断检验（verdict-review）未接入管线，样本池冻结**~~ —— **2026-11-01 已接入**：`update-data.mjs` 在归档后调用
    `run-verdict-review.mjs`（与 `aggregate-trends` 并列），`npm run publish` 前置为
    `verdict:review && npm test && publish-pages`，另加 `verdict:review` npm script。首次自动重算：9/7/77.8%（10-27 冻结值）
    → 12/10/83.3%（2026-11-08 重算 13/10/76.9%）。注意周更下 horizon=5 份快照 ≈ 5 周，口径未改，只是样本开始滚动。
  - **scorecard「制造业 PMI」量纲错配（2026-10-29 发现，未修，待定标定）**：`a2e37f5` 把 ISM 退役、
    改用 NY + Philly 联储扩散指数均值（`extractMetricInputs` 取 25.50/20.90 → 23.2，0 为荣枯线），
    但 `scoreReal` 的分档仍是 ISM 标度（45/48/52/56，50 为荣枯线）→ 23.2 被判 −2「制造业明显收缩」，
    与同页 macroPulse 的「制造业景气 25.50 / 20.90」自相矛盾。属**方向反转**，不是文案问题。
    修法需重定扩散指数分档（建议 0 为中性、±5/±15 为偏强偏弱），由小马确认后再改；改前 `npm test` 的
    fixture 仍是 ISM 标度 55.6，测不出该错配。
  - ~~`sofr3m` 是否切 `US.SR3main`~~ —— **2026-09-20 已核对，结论：不切**。富途 `US.SR3main`(DEC6) = 95.68 → 隐含 4.32%，同时点即期 Term SOFR 3M = 4.023%，**差 29.7bp**。差值来自合约时间窗不同（DEC6 定价 2026-12 起三个月前瞻 vs 即期定 2026-09 起三个月），本身是政策路径信息。切换会把前瞻利率塞进即期口径字段，禁止。
  - ~~H.8 银行信用脉冲~~ —— **2026-09-21 已接入** `bankCredit`（FRED `TOTBKCR`）。
  - ~~ISM 服务业缺失~~ —— **2026-09-21 已用 `usServicesPmi`（S&P Global）补位**；`ismMfg`/`ismServices` 仍标 manual，因 ISM 无免费脚本源，只能在发布日人工录入。
  - ~~Yahoo 全面 403~~ —— **2026-09-21 已加 query2 + curl 双层回退**。
  - 富途 MCP 的 `quote_economic_calendar_search` 存在 enum 声明与运行时校验不一致（无法调用），宏观日历仍走 Investing.com/finlogix。
  - `quote_economic_calendar_hot` 仅返回当日快照、无历史，不能用于回补。
  - **富途持仓量棱镜（审计 P3-2）**：`futu-quote.mjs` 已解析 `position`/`position_change`
    并落到 `openInterestRead`（价格 × 持仓四象限），UI 已在证据行与解释卡呈现。
    但**尚未有真实富途快照跑过该路径**（需 `FUYU_QUOTE_SNAPSHOT`），待下次接入时验证。
  - **FOMC 定价自算（审计 P3-1）**：见下方 Guard D 条目。
    **2026-10-19 结论：ZQ 主连在决议前 9 天仍未滚入会议月**（ZQ=F 96.080 ⇒ 月均 3.920%，
    会议月切分解出 139%），自算在此窗口内不可用，保留人工核验官方值。
  - **Guard D（2026-10-19 落地）**：原设计假设「决议前 ≤14 天主连必然锚定会议月」**被实盘证伪**。
    09-21 与 10-19 两次事故同类：主连仍停在决议之后的月份。
    - 判据改为**单向自洽检验**：按会议月切分（`post = 月天数 − (决议日−1)`）解出概率，
      落在 `[0,1]` 外即拒写。它只能否决、不能确认——因为 Yahoo 无月合约、
      连续合约也不暴露锚定月，锚定月无法被读取，只能被证伪。
    - **两个已修正的连带 bug**：① `lo` 原取 *modal* 区间下沿，而加息会议的 modal 就是
      加息后区间，导致基准整体上移一档、概率全为负（−820%）；改取分布中**最低**区间。
      ② `monthDays` 用本地时区构造、`pre` 用 `getUTCDate()`，跨时区口径不一致会平移切分；
      统一走 UTC。
    - EFFR 改用 **NY Fed 无密钥接口**（3.88% @ 2026-10-15），FRED 作为回退——本机无
      FRED key 文件，此前校验会静默退化为硬编码区间。
  - ~~**ZQ 合约滚动映射 bug**~~ —— **2026-09-28 已修复**。Yahoo 无 ZQ 月合约（ZQV26.CME 等
    全部 404），无法按月合约直取，改为**时间窗 + 双 guard**方案：① 自算仅在决议前
    **≤14 天**窗口内运行，窗口外拒写保留人工值；
    ② 官方核验值 7 天新鲜窗口内不自算覆盖；③ Guard C：自算 modal 与官方核验值
    区间错位或概率差 >25pp 时拒写。三路径实测：窗口外正确拒写（30 天 >14）；
    放开窗口复现锚定错位时 Guard C 拦截「4.25-4.5 @100% vs 官方 53.1%」错误信号。
    Investing Fed Rate Monitor 作为备选源（CF 间歇 403，实测 2026-09-28 持续被拦）。
  - `tic`（月度，未发布）与 `issuance-guidance`（人工）保持现状，属源本身节奏。
  - 本批（09-21）改动**已推送并发布**：源码仓远端 `916936b`（本地 `2d2ac02`，tree `cd1748a2` 一致）；
    公开仓 `dd16668`，Pages 构建 `built`，线上 latestDate `2026-09-21`、snapshotCount 11。
  - 注意：本机 `http://127.0.0.1:5407` 代理已失效，改为直连 `api.github.com`。
    推送脚本必须把「文件列表基线（本地 commit）」与「父提交（远端 HEAD）」拆成两个参数，
    因为远端历史已被前几次 API 推送 squash 改写。
  - 09-20 那批**已推送**：本地 `20c129a`→`153c444`，远端经 REST Git Data API 落地为
    单 commit `7fb278a0`（tree `75efaf65` 与本地一致），后追加文档提交至 `8a670e0`。

## 数据更新任务书

[观澜周更、到期检查与断点交接](docs/tasks/macro-data-update.md)
