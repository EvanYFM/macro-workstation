# 宏观数据更新指南（必读）

> **给所有执行数据更新的 agent**：每次更新 macro-workstation 数据前，先完整阅读本文档，再动手。本文档是数据源的单一事实来源；发现文档与代码不一致时，以代码为准并回来修订本文档。

## 一、环境前置

1. Node 22+（本机 `node` 即可）。首次运行先 `npm install`。
2. FRED API key 存于 `config/fred_api_key.txt`（已被 .gitignore 保护，**绝不提交、绝不写入日志/HTML/公开仓**），或环境变量 `FRED_API_KEY`。key 失效时去 stlouisfed.org 重新申请并只更新上述文件。
3. 网络环境为国内直连时，以下行为已内置，无需人工干预：
   - **Yahoo Finance 对脚本客户端返回 403**（TLS 指纹拦截，加 UA 也无效）→ `update-daily-data.mjs` 自动切换国内实时源（新浪/腾讯，见下表），显示"实时行情（tencent/sina）"。
   - **fred.stlouisfed.org 网页端点超时** → `scripts/fred-api.mjs` 自动走 `api.stlouisfed.org` + key，失败再回退网页端点。
   - **SOFR / EFFR** 在 FRED 失败时自动回退纽约联储官方 API（`markets.newyorkfed.org`）。
   - 单个 FRED 序列失败只影响该指标（per-series 容错），不再拖垮整批。

## 二、标准更新流程

```bash
node scripts/update-data.mjs            # 按频率自动判断到期项
node scripts/update-data.mjs --scope=all # 强制全量
```

跑完必须核验：

1. `UPDATE_RESULT=...` 输出：`updated` 为佳；`partial` 时逐条看 console.warn 的 `Xxx fallback failed` / `FRED ... unavailable` 行。
2. `public/data/latest.json` 的 `dataHealth.counts`：fresh 应 ≥ 34；对照 `dataHealth.records` 中非 fresh 项逐个判断（见第四节）。
3. 行情部分抽查 2–3 项的 `dataDate` 是否为最近交易日。

## 三、数据源总表（2026-09-14 全面替换后）

| 指标 | 主源 | 回退 | 说明 |
| --- | --- | --- | --- |
| KOSPI | Yahoo | **Investing.com**（Node fetch 被 403，脚本自动走 curl 子进程；CF 间歇拦截时保留旧值标 stale） | 回退源只给最新价+昨收，周/月变动为空是设计行为 |
| MOVE | Yahoo ^MOVE | **Investing.com**（同上 curl 方案） | 同上 |
| 3M SOFR | Yahoo SR3=F（期货隐含口径） | **global-rates.com CME Term SOFR 3M**（即期利率口径） | 回退时口径变化已在 quoteBasis 标注：Term SOFR 是即期参考利率，非期货隐含前瞻，两者数值接近但含义不同 |
| CPI/PCE 即时预估 | **克利夫兰联储 Inflation Nowcasting**（cpiNowcast/pceNowcast，日度） | — | 领先官方发布的预估；官方初值发布后以 FRED 序列为准，不得用 nowcast 覆盖已发布值 |
| 美股/科创50/恒生科技/SOXX | Yahoo chart API | **腾讯**（usINX/usIXIC/usSOXX/sh000688/hkHSTECH） | 回退源只给最新价+昨收，周/月变动为空是设计行为，不得估算 |
| 黄金/白银/铜/Brent | Yahoo | **新浪**（hf_GC/hf_SI/hf_HG÷100/hf_OIL） | hf_HG 单位为美分/磅，脚本内 ÷100 换算成美元 |
| DXY/USDJPY/USDCNH | Yahoo | **新浪**（DINIW/fx_susdjpy/fx_susdcnh） | fx 系列字段 0 是时间戳，最新价在字段 1、昨收在字段 5 |
| KOSPI、3M SOFR 隐合（SR3=F）、MOVE | Yahoo | 无 | 无国内免费源；失败时保留旧值并标 stale，不得伪造 |
| WTI | FRED DCOILWTICO（EIA 现货口径） | 新浪 hf_CL | EIA 现货天然滞后 1–2 日，不要为"新鲜"切换口径 |
| SOFR/EFFR/IORB、OAS×4、期限溢价、DGS、WALCL 等 | **FRED API**（api.stlouisfed.org） | 网页 CSV；SOFR/EFFR 另有纽约联储 API | OAS 系列与 SOFR 官方发布时效为 T+1/T+2，dataDate 落后 1–2 个交易日属正常，勿误判为采集失败 |
| ISM 制造/服务业 PMI | 无稳定机器源（FRED 已下架分发，官网 JS 渲染+Akamai） | — | **月度人工核验**：发布日（每月第 1 个工作日左右）从 ismworld.org 官网读取，更新 latest.json 对应 metric；脚本失败时状态为 manual_verification_required，不标 failed |
| 全球制造业 PMI | 无（S&P 新闻页 403） | — | 月度人工核验，同上 |
| FOMC 概率 | Investing.com Fed Rate Monitor（Cloudflare 间歇拦截 Node） | curl 多重试几次，或人工浏览器读取 | curl 可达时：`curl -s --compressed -A "Mozilla/5.0 ... Chrome/126" https://www.investing.com/central-banks/fed-rate-monitor -o fed.html` 然后 `INVESTING_FED_FILE=fed.html node scripts/update-low-frequency-data.mjs`；解析器会校验概率合计=100%，不要手工编造分布 |
| 长债拍卖承接 | FiscalData auctions_query API | — | 事件驱动，无新拍卖时保留原数据日 |
| TIC 跨境资金 | home.treasury.gov/data/treasury-international-capital-tic-system | — | 月度人工核验 |
| GDPNow | Atlanta Fed 官网 | — | 自动 |
| VIX | CBOE 历史 CSV | FRED VIXCLS | 自动 |
| Proxy-EFFR | FRBSF CSV | — | 自动 |

## 四、常见异常判读

| 现象 | 定性 | 处理 |
| --- | --- | --- |
| `Yahoo xxx: 403` 后跟 `used ... realtime fallback` | 正常（国内网络） | 无需处理；若 fallback 也失败才需要排查 |
| `FRED API xxx failed, falling back to graph CSV` | 降级运行 | 单次出现可忽略；持续出现检查 key 与网络 |
| OAS/SOFR 指标 stale 但 `lastAttemptStatus=updated` | 数据发布时效 | 等官方下一天发布，勿重跑硬刷 |
| ISM 项 `manual_verification_required` | 设计行为 | 月度人工核验后更新数值 |
| `Fed probabilities retained: 403` | ZQ=F 被拦（2026-09-15 实测：Yahoo 对 curl 也返回 HTML 质询页，Stooq 不可用） | 数值保留上次 checkedAt 的快照不写坏；决议日前必须人工核验 CME FedWatch；决议公布后次日更新会自动重算 |
| dataHealth fresh 数下降 5+ | 系统性网络问题 | 先重跑一次再逐项排查，不要逐指标手改 latest.json |

## 五、发布

```bash
node scripts/publish-pages.mjs   # 同步到公开仓 macro-workstation-site 触发 Pages
```

发布后核验线上 `dataHealth` 面板与 latestDate，不得以本地成功替代线上核验。公开仓只放静态站点与数据，**密钥、Cookie、个人数据一律不得进入**。

**run-manifest 同步规则（AGENTS.md 硬性规则）**：每次 republish，`run-manifest.json` 的 `latestDate` / `snapshotDates` / `snapshotCount` 三字段必须直接从数据 meta 复制（build-static.mjs 自动派生），发布后核对线上 manifest 与 `public/data/` 一致；禁止手工编辑或沿用旧值。

## 六、修订记录

- 2026-09-14：FRED 全线切 API（key）；行情加新浪/腾讯回退（Yahoo 403）；ISM 改月度人工核验；FRED 单序列容错；Fetch UA 与重试加固。审计报告见对话存档。
