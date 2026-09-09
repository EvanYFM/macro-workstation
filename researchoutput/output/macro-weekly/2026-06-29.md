# 每周宏观指标与市场影响周报

报告日期：2026-06-29  
面向对象：大宗商品交易员  
数据核验口径：优先使用官方或准官方来源。FRED 序列为圣路易斯联储发布/转引的官方统计序列；部分需要 JavaScript、反爬或 API key 的页面保留官方入口并标注本次未能机器读取。月度/季度宏观数据暂不纳入每周例行更新，后续交易科技股、周期股或需要低频需求复盘时再单独加入。

## 一页式结论

本周宏观状态：**再通胀压力仍在、但增长和就业的结构性裂缝扩大**。美国端的政策利率维持高位，2Y/10Y/30Y 名义利率分别在 4.09%/4.40%/4.86%（FRED，2026-06-25），10Y TIPS 实际利率 2.19%（FRED，2026-06-25），仍然压制久期资产和贵金属估值；但失业率 4.3%、初请回落到 21.5 万（FRED，2026-06-20），就业表面稳定，细项更多依赖政府、医疗、教育等非周期行业托底，需要警惕“就业强”掩盖低收入消费和信用质量压力。

最重要的 3 个变化：

1. **真实利率仍高但边际回落**：10Y TIPS 最新 2.19%，较前一交易日 -4bp；10Y breakeven 2.20%，5y5y 2.19%。含义是“名义利率高、实际利率偏紧、通胀补偿未失控”，对黄金白银是压估值但提供避险底仓的组合。
2. **美元和融资条件仍偏紧**：广义美元指数 120.396（2026-06-18），USD/JPY 161.37，USD/CNY 6.7686，美元强势继续挤压非美商品购买力；高收益 OAS 2.78%、投资级 OAS 0.76%，信用利差尚未释放硬着陆信号。
3. **商品线索转向能源通胀、库存和风险偏好**：油价和汽油仍影响通胀预期与低收入消费，信用利差尚未显示硬着陆，商品内部应优先看 EIA库存、裂解价差、交易所库存、TC、钢厂利润、铁水和五大材库存，而不是每周重复月度宏观数据。

方向判断：

| 资产/变量 | 判断                 | 理由                                                          |
| ----- | ------------------ | ----------------------------------------------------------- |
| 美元利率  | 中性偏空债券 / 偏多短端利率    | Fed 目标区间 3.50%-3.75% 未变，实际利率仍高；但10Y TIPS 单日回落，若就业转弱会支持长债反弹。 |
| 美元    | 偏多                 | 美元指数和 USD/JPY 仍强，非美增长分化与高实际利率支撑美元；风险是日本干预或美国就业明显转弱。         |
| 商品    | 分化，中性偏多能源和电力链，黑色链条等待库存/利润确认 | 油价和汽油仍对通胀有传导风险，电力链受结构需求支持；黑色链条以钢厂利润、库存、铁水和现货成交作为高频验证。 |
| 股票    | 中性偏空               | 信用利差未恶化但估值对实际利率敏感；若通胀粘性导致降息推迟，成长股折现压力仍在。                    |
| 债券    | 中性偏多长端、偏空短端        | 曲线已正斜率化，2Y 仍受政策利率锚定；若初请/消费恶化，长端实际利率有下行空间。                   |

## 数据质量与滞后说明

- 已自动读取：FRED 利率、真实利率、breakeven、SOFR/IORB、准备金、ON RRP、TGA、Fed 资产负债表、NFCI、信用利差、CPI/PCE、工资、单位劳动力成本、进口价格、零售、PCE、就业、JOLTS、美元指数、汇率、油价、汽油价格。
- 官方入口保留但本次未能机器读取数值：CME FedWatch、EIA WPSR/API、World Gold Council ETF/央行购金。报告中这类字段不作为精确触发条件，只作为待验证清单。
- 6月29日当日仍有自然滞后：美国大部分月度数据最新为 5月；JOLTS 最新为 4月。

## 指标框架

### 1. 美元利率与政策预期

| 指标                          | 最新变化                                                                                                                                                                                                                                  | 宏观含义                                                 | 交易影响                                      | 下一数据                                   |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | ----------------------------------------- | -------------------------------------- |
| 联邦基金目标区间                    | 3.50%-3.75%，上下限来自 FRED DFEDTARL/DFEDTARU，数据日 2026-06-28；来源：[lower](https://fred.stlouisfed.org/series/DFEDTARL)、[upper](https://fred.stlouisfed.org/series/DFEDTARU)。                                                                 | 政策利率仍处限制性区间，实际融资成本没有明显松动。                            | 短端利率偏高，美元偏多，黄金估值受压。                       | 下一次 FOMC 声明、SEP 和主席新闻发布会。              |
| FOMC/SEP                    | 6月FOMC官方入口：[statement](https://www.federalreserve.gov/newsevents/pressreleases/monetary20260617a.htm)、[SEP table](https://www.federalreserve.gov/monetarypolicy/fomcprojtabl20260617.htm)。                                            | 点阵图和SEP是降息节奏的硬锚；本周未再更新。                              | 若SEP继续显示通胀上修/失业率不上修，短端利率维持偏多。             | 下一次 SEP；官员讲话是否从“耐心”转向“就业风险”。           |
| CME FedWatch                | 官方工具入口：[CME FedWatch](https://www.cmegroup.com/markets/interest-rates/cme-fedwatch-tool.html)。本次未能机器读取概率。                                                                                                                             | 期权/期货隐含概率需与FRED利率、SOFR、2Y收益率交叉验证。                    | 未纳入本期精确触发；交易上用2Y和SOFR变化替代观察。              | 下次运行优先重新读取；若降息概率一周内上升超过15pct，利多长债和贵金属。 |
| 2Y/10Y/30Y 美债               | 2Y 4.09%、10Y 4.40%、30Y 4.86%，数据日 2026-06-25；来源：[DGS2](https://fred.stlouisfed.org/series/DGS2)、[DGS10](https://fred.stlouisfed.org/series/DGS10)、[DGS30](https://fred.stlouisfed.org/series/DGS30)。                                   | 10Y-2Y 约 +31bp，30Y-2Y 约 +77bp，曲线正斜率化说明长端供给/期限溢价仍有压力。 | 长端收益率高位压制黄金、成长股和工业金属估值；但若就业转弱，长端反弹弹性大于短端。 | 10Y 是否跌破 4.25% 或升破 4.60%。              |
| 10Y TIPS / breakeven / 5y5y | 10Y TIPS 2.19%（2026-06-25），10Y breakeven 2.20%、5y5y 2.19%（2026-06-26）；来源：[DFII10](https://fred.stlouisfed.org/series/DFII10)、[T10YIE](https://fred.stlouisfed.org/series/T10YIE)、[T5YIFR](https://fred.stlouisfed.org/series/T5YIFR)。 | 实际利率仍是贵金属的核心压力；通胀补偿没有失控，市场尚未定价典型滞胀。                  | 实际利率下破 2.05% 才会明显释放黄金上行；上破 2.30% 则压制白银和铜。 | 核心PCE、ISM价格分项、油价。                      |
| SOFR-IORB                   | SOFR 3.64%（2026-06-25），IORB 3.65%（2026-06-29），SOFR-IORB 约 -1bp；来源：[SOFR](https://fred.stlouisfed.org/series/SOFR)、[IORB](https://fred.stlouisfed.org/series/IORB)。                                                                    | 货币市场没有出现明显准备金稀缺冲击。                                   | 对风险资产中性；若SOFR持续高于IORB，需转为流动性冲击框架。         | 月末/季末回购压力。                             |

### 2. 美元与全球流动性

| 指标                   | 最新变化                                                                                                                                                                                                                                                                                                                                          | 宏观含义                                                    | 交易影响                                        | 下一数据                          |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------- | ----------------------------- |
| 美元指数与主要汇率            | 广义美元指数 120.396（2026-06-18）；USD/CNY 6.7686、USD/JPY 161.37、EUR/USD 1.147；来源：[DTWEXBGS](https://fred.stlouisfed.org/series/DTWEXBGS)、[DEXCHUS](https://fred.stlouisfed.org/series/DEXCHUS)、[DEXJPUS](https://fred.stlouisfed.org/series/DEXJPUS)、[DEXUSEU](https://fred.stlouisfed.org/series/DEXUSEU)。                                          | 美元强势说明美国真实利率和避险需求仍压制非美购买力。                              | 商品以美元计价承压，尤其新兴市场需求敏感品种；日元弱势也增加干预风险。         | USD/JPY 160-162 区间是否触发官方干预口径。 |
| 准备金/ON RRP/TGA/Fed资产 | 准备金 2.951万亿美元（2026-06-24，周降约820亿美元）；ON RRP 64.26亿美元（2026-06-26）；TGA 9187亿美元（2026-06-24，周增约380亿美元）；Fed资产 6.736万亿美元；来源：[WRESBAL](https://fred.stlouisfed.org/series/WRESBAL)、[RRPONTSYD](https://fred.stlouisfed.org/series/RRPONTSYD)、[WTREGEN](https://fred.stlouisfed.org/series/WTREGEN)、[WALCL](https://fred.stlouisfed.org/series/WALCL)。 | ON RRP 已很低，TGA 上升会抽走银行准备金；准备金周降值得跟踪，但尚未通过SOFR-IORB显示稀缺。 | 若准备金继续下行且SOFR上穿IORB，利空股票和商品，利多美元现金。         | H.4.1、TGA、月末回购。               |
| 金融条件/信用利差            | NFCI -0.516（2026-06-19），高收益 OAS 2.78%、投资级 OAS 0.76%（2026-06-25）；来源：[NFCI](https://fred.stlouisfed.org/series/NFCI)、[BAMLH0A0HYM2](https://fred.stlouisfed.org/series/BAMLH0A0HYM2)、[BAMLC0A0CM](https://fred.stlouisfed.org/series/BAMLC0A0CM)。                                                                                               | 金融条件仍宽松、信用利差低，市场没有定价硬着陆。                                | 风险资产短线仍有韧性；但低利差意味着风险补偿不足，一旦就业或信用卡拖欠恶化，反转会快。 | HY OAS 3.25%/3.75% 阈值。        |
| 财政部发债与长端供给           | 官方入口：[US Treasury announcements](https://home.treasury.gov/news/press-releases)、[auction data](https://home.treasury.gov/policy-issues/financing-the-government/interest-rate-statistics)。本次未逐项读取拍卖供给。                                                                                                                                        | TGA 高位与长端供给共同推升期限溢价。                                    | 30Y收益率若继续钝化上行，利空黄金和成长股，利多美元。                | 下次季度再融资、10Y/30Y拍卖尾部。          |

### 3. 美国通胀

| 指标          | 最新变化                                                                                                                                                                                                                                                                                                                                 | 宏观含义                              | 交易影响                                       | 下一数据                                |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------- | ------------------------------------------ | ----------------------------------- |
| CPI / 核心CPI | CPI 指数 333.979，环比约 +0.47%、同比约 +4.17%；核心CPI 336.121，环比约 +0.21%、同比约 +2.82%，数据日 2026-05-01；来源：[CPIAUCSL](https://fred.stlouisfed.org/series/CPIAUCSL)、[CPILFESL](https://fred.stlouisfed.org/series/CPILFESL)。                                                                                                                          | 头部通胀受能源/商品扰动更大，核心仍在目标上方。          | 对降息预期不友好；贵金属只有在实际利率同步下行时才受益。               | 下一份 CPI 的住房和超级核心服务。                 |
| PCE / 核心PCE | PCE价格指数环比约 +0.45%、同比约 +4.07%；核心PCE环比约 +0.32%、同比约 +3.41%，数据日 2026-05-01；来源：[PCEPI](https://fred.stlouisfed.org/series/PCEPI)、[PCEPILFE](https://fred.stlouisfed.org/series/PCEPILFE)。                                                                                                                                                 | Fed偏好的核心PCE仍粘，支持“高利率更久”。          | 利空短债和高估值股票；若核心PCE连续两个月低于0.20% m/m，贵金属压力缓和。 | BEA下一次 Personal Income and Outlays。 |
| 工资/单位劳动力成本  | 平均时薪 37.53美元，环比约 +0.32%、同比约 +3.45%；单位劳动力成本 2026Q1 为 +1.8%；来源：[CES0500000003](https://fred.stlouisfed.org/series/CES0500000003)、[PRS85006112](https://fred.stlouisfed.org/series/PRS85006112)。                                                                                                                                        | 工资没有失控，但仍支撑服务通胀。                  | 若工资降到3%以下且初请上升，长债和黄金更容易走强。                 | 非农平均时薪、ECI。                         |
| 进口价格/油价/汽油  | 进口价格指数 150.5，5月环比约 +1.9%；WTI 78.94（2026-06-22），Brent 76.49（2026-06-22），汽油零售 3.914美元/加仑（2026-06-22）；来源：[IR](https://fred.stlouisfed.org/series/IR)、[DCOILWTICO](https://fred.stlouisfed.org/series/DCOILWTICO)、[DCOILBRENTEU](https://fred.stlouisfed.org/series/DCOILBRENTEU)、[GASREGW](https://fred.stlouisfed.org/series/GASREGW)。 | 油价和汽油仍是CPI上行尾部风险，且会挤压低收入消费。       | 原油上行会推升通胀补偿、压制实际消费；铜铝受需求和成本双向影响。           | Brent 82/90美元、美国汽油库存和裂解价差。          |
| 通胀预期        | 密歇根1年通胀预期 4.8%，消费者信心 44.8，数据日 2026-05-01；5y5y 2.19%，数据日 2026-06-26；来源：[MICH](https://fred.stlouisfed.org/series/MICH)、[UMCSENT](https://fred.stlouisfed.org/series/UMCSENT)、[T5YIFR](https://fred.stlouisfed.org/series/T5YIFR)。                                                                                                     | 家庭通胀预期偏高而市场长期预期稳定，说明消费端感受比资产市场更差。 | 低收入消费压力会先影响零售、汽油需求和信用质量，再传导到原油和股市。         | 密歇根终值和5y5y是否上破2.35%。                |

### 4. 美国增长与就业质量

| 指标          | 最新变化                                                                                                                                                                                                                                                                                    | 宏观含义                                | 交易影响                                 | 下一数据                                               |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- | ------------------------------------ | -------------------------------------------------- |
| GDP/Nowcast | 实际GDP 2026Q1 为 24.180万亿美元折年，来源：[GDPC1](https://fred.stlouisfed.org/series/GDPC1)；GDPNow官方入口：[Atlanta Fed GDPNow](https://www.atlantafed.org/cqer/research/gdpnow)。本次未机器读取最新Nowcast数值。                                                                                                   | 已公布GDP仍不弱，但Nowcast更适合捕捉拐点。          | 若Nowcast下修且信用利差走阔，商品从再通胀切换到需求担忧。     | GDPNow下一次更新、耐用品、贸易、库存。                             |
| 零售/PCE      | 零售销售 7637亿美元，5月环比约 +0.88%、同比约 +6.88%；实际PCE环比约 +0.26%、同比约 +2.13%；来源：[RSAFS](https://fred.stlouisfed.org/series/RSAFS)、[PCEC96](https://fred.stlouisfed.org/series/PCEC96)。                                                                                                               | 名义零售强于实际消费，反映价格和收入分化影响。             | 对原油和铜有短期支撑，但若汽油价格再涨，会挤压可选消费。         | 信用卡拖欠、汽车贷款拖欠、低收入零售商同店销售。                           |
| ISM         | 官方入口：[ISM Report on Business](https://www.ismworld.org/supply-management-news-and-reports/reports/ism-report-on-business/)。本次未机器读取最新PMI分项。                                                                                                                                              | 需要重点看新订单/库存/价格，而不是只看总指数。            | 新订单上行且库存下行利多铜铝和能源；价格上行但订单下行是滞胀组合。    | 6月制造业/服务业PMI。                                      |
| 非农/失业率/参与率  | 非农就业 159001千人，5月新增约17.2万人；失业率 4.3%，参与率 61.8%；来源：[PAYEMS](https://fred.stlouisfed.org/series/PAYEMS)、[UNRATE](https://fred.stlouisfed.org/series/UNRATE)、[CIVPART](https://fred.stlouisfed.org/series/CIVPART)。                                                                          | 表面就业稳定，但总就业同比仅约 +0.32%，结构托底比总量更重要。  | 就业若由政府、医疗、教育支撑而周期行业降温，铜油需求要打折。       | 非农行业结构、临时帮助、扩散指数。                                  |
| 初请/续请/JOLTS | 初请 21.5万（2026-06-20），续请 182.1万（2026-06-13），职位空缺 761.8万（2026-04-01），离职率 1.9%；来源：[ICSA](https://fred.stlouisfed.org/series/ICSA)、[CCSA](https://fred.stlouisfed.org/series/CCSA)、[JTSJOL](https://fred.stlouisfed.org/series/JTSJOL)、[JTSQUR](https://fred.stlouisfed.org/series/JTSQUR)。 | 初请不差，但续请上行和离职率低说明再就业难度上升、劳动者议价能力减弱。 | 若初请>24万且续请>190万，转向利多长债/黄金、利空原油/铜/股票。 | 每周初请、JOLTS 5月。                                     |
| 收入分化与信贷压力   | 本次未自动读取 NY Fed/银行口径拖欠数据；需跟踪信用卡、汽车贷款、低收入消费。                                                                                                                                                                                                                                              | 这是判断“就业强是否只是结构性托底”的关键。              | 拖欠上行会先利空汽油、可选消费、股票，再传导到铜油需求。         | NY Fed Household Debt and Credit、银行信用卡 charge-off。 |

### 5. 商品供需与风险

| 品种        | 最新变化                                                                                                                                                                                                                                                                               | 宏观含义                                 | 交易影响                                          | 下一数据                             |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | --------------------------------------------- | -------------------------------- |
| 原油        | WTI 78.94、Brent 76.49，数据日 2026-06-22；汽油 3.914美元/加仑；来源：[WTI](https://fred.stlouisfed.org/series/DCOILWTICO)、[Brent](https://fred.stlouisfed.org/series/DCOILBRENTEU)、[汽油](https://fred.stlouisfed.org/series/GASREGW)。EIA周报入口：[WPSR](https://www.eia.gov/petroleum/supply/weekly/)。 | 油价仍足以影响通胀预期和低收入消费。                   | Brent 82上方偏多通胀交易；若库存累积且裂解走弱，需求担忧压制油价。         | EIA库存、汽油裂解、OPEC+执行率、地缘风险。        |
| 黄金/白银     | 核心驱动是10Y TIPS 2.19%、美元偏强、5y5y 2.19%；WGC入口：[ETF flows](https://www.gold.org/goldhub/data/global-gold-backed-etf-holdings-and-flows)、[central bank statistics](https://www.gold.org/goldhub/data/monthly-central-bank-statistics)。                                                   | 高实际利率压制估值，央行购金和避险需求提供底仓。白银额外受工业周期影响。 | 黄金：等实际利率下破2.05%或美元转弱再加仓；白银：只有铜/制造PMI共振时才优于黄金。 | ETF连续流入、央行购金、DXY、TIPS。           |
| 铜/铝 | 本周不更新月度宏观需求；以交易所库存、现货升贴水、TC、电网/AI电力链订单和能源成本作高频验证。 | 需求判断从宏观月度数据转向盘面和产业链高频信号。 | 库存下降、现货升水和TC走弱时偏多；美元走强、库存累积时谨慎。 | SHFE/LME库存、TC、社会库存、电网订单、现货升贴水。 |
| 铁矿/螺纹/焦煤 | 本周不更新低频投资月度宏观；以钢厂利润、铁水、五大材库存、现货成交和焦煤库存作高频验证。 | 黑色链条更适合用产业利润和库存节奏判断，而不是每周重复低频宏观。 | 利润改善、铁水稳定、库存去化才看反弹延续；库存累积或铁水回落则反弹做空。 | 钢厂利润、五大材库存、铁水、焦煤库存、现货成交。 |
| 天然气/铀/电力链 | 本次未稳定读取EIA天然气库存；结构上电力需求和AI数据中心仍支撑电力链。                                                                                                                                                                                                                                              | 与传统周期相关性低，更受电网、发电燃料、长周期资本开支影响。     | 电力链中期优于地产链；天然气短期需看天气和库存。                      | EIA天然气库存、Henry Hub、电厂煤气切换、铀长期合约。 |

### 6. 风险资产与债券情景

当前更接近：**再通胀/软着陆之间摇摆，尚未进入硬着陆或流动性冲击**。

- 再通胀证据：核心PCE同比约3.41%，油价和汽油仍高，5y5y稳定但未下行，美元强。
- 软着陆证据：初请 21.5万、失业率 4.3%、信用利差低、金融条件宽松。
- 滞胀尾部：消费者信心 44.8、密歇根1年通胀预期 4.8%，美国低收入消费和贷款拖欠需要补证。
- 硬着陆未触发：HY OAS 2.78%仍低，初请未突破24万，NFCI仍宽松。
- 流动性冲击未触发：SOFR-IORB约 -1bp，准备金虽降但未体现在回购压力。

交易含义：

- 股票：高估值资产仍怕实际利率；信用未坏前不做单边崩盘判断。
- 债券：长端更像“等待就业和消费裂缝验证”的多头期权；短端仍受Fed限制。
- 商品：能源和电力链有结构支撑；黑色链条看库存、利润和铁水；贵金属看实际利率和美元。

## 商品机会清单

| 品种        | 多头条件                                                | 空头条件                            | 风险点                        |
| --------- | --------------------------------------------------- | ------------------------------- | -------------------------- |
| 黄金        | 10Y TIPS <2.05%，DXY转弱，FedWatch降息概率显著上升，WGC ETF连续流入。 | 10Y TIPS >2.30%，美元继续走强，核心PCE粘性。 | 地缘风险会使黄金短线脱离实际利率模型。        |
| 白银        | 黄金上行 + 铜/制造PMI共振 + ETF/库存改善。                        | 实际利率上行、美元强、工业金属库存累积。            | 白银工业属性使其在风险资产回撤时比黄金更脆。     |
| 原油        | Brent站上82，EIA库存去化，汽油裂解走强，OPEC+供给纪律或地缘风险升温。          | Brent跌破72，库存累积，汽油需求弱，信用利差走阔。    | 油价上涨既利多能源也会挤压消费并触发政策干预。    |
| 铜         | 电网/AI电力链订单改善，库存下降，现货升水，TC走低。                     | 美元走强，全球PMI新订单转弱，交易所库存累积。    | 铜容易被“结构需求”叙事推高，但现货升水不跟会反噬。 |
| 铝         | 电力成本支撑、库存下降、现货升水。                                 | 电解铝利润引发供给释放，库存连续累积，美元走强。     | 供给政策和电力成本变化可能比宏观更快。        |
| 黑色链条      | 钢厂利润恢复，铁水稳定，五大材库存去化，现货成交放量。                    | 库存累积，铁水见顶，钢厂利润恶化，焦煤库存压力上升。        | 政策预期反弹可快，但若没有实物需求容易回落。     |
| 天然气/铀/电力链 | 天气负荷、数据中心电力需求、电网资本开支和长期合约共振。                        | 库存高、气价弱、利率压制长久期项目估值。            | 天气和政策扰动大，不能只用宏观指标定方向。      |

## 下周观察清单与触发阈值

| 观察项          | 当前参考                         | 改变判断的阈值                                                           |
| ------------ | ---------------------------- | ----------------------------------------------------------------- |
| 10Y TIPS实际利率 | 2.19%                        | <2.05%：利多黄金/长债；>2.30%：利空黄金、白银、成长股和铜。                              |
| DXY/广义美元     | 广义美元 120.396                 | 周度跌破前低并伴随美债实际利率下行：商品和贵金属压力缓和；USD/JPY >162：干预风险上升。                 |
| SOFR-IORB    | 约 -1bp                       | 连续高于 +5bp：流动性冲击风险，利空股票和商品、利多美元现金。                                 |
| 准备金/TGA      | 准备金 2.951万亿美元，TGA 9187亿美元    | 准备金连续下降且TGA继续上升：回购压力上升。                                           |
| 核心PCE        | 同比约3.41%，环比约0.32%            | 连续两个月 <0.20% m/m：降息交易恢复；>0.35% m/m：高利率更久。                         |
| 初请/续请        | 初请21.5万，续请182.1万             | 初请>24万且续请>190万：从软着陆转向增长担忧。                                        |
| HY OAS       | 2.78%                        | >3.25%：风险资产降温；>3.75%：硬着陆/信用冲击概率上升。                                |
| Brent        | 76.49美元                      | >82：再通胀风险上升；>90：消费挤出和政策风险上升；<72：需求担忧。 |
| 工业金属库存/TC | 本周未形成完整自动化读取 | LME/SHFE库存连续下降且TC走弱：铜铝偏多；库存累积且现货贴水扩大：转谨慎。 |
| 黑色高频 | 本周未形成完整自动化读取 | 铁水稳定、钢厂利润改善、五大材库存去化：黑色反弹延续；库存累积或铁水回落：反弹做空。 |

## 本期来源索引

- Federal Reserve FOMC statement, 2026-06-17: <https://www.federalreserve.gov/newsevents/pressreleases/monetary20260617a.htm>
- Federal Reserve SEP table, 2026-06-17: <https://www.federalreserve.gov/monetarypolicy/fomcprojtabl20260617.htm>
- FRED rate/liquidity/credit/macro series: <https://fred.stlouisfed.org/>
- BLS/FRED CPI and labor market series: <https://fred.stlouisfed.org/series/CPIAUCSL>, <https://fred.stlouisfed.org/series/PAYEMS>, <https://fred.stlouisfed.org/series/UNRATE>
- BEA/FRED PCE series: <https://fred.stlouisfed.org/series/PCEPI>, <https://fred.stlouisfed.org/series/PCEPILFE>
- DOL/FRED initial and continuing claims: <https://fred.stlouisfed.org/series/ICSA>, <https://fred.stlouisfed.org/series/CCSA>
- ISM official report portal: <https://www.ismworld.org/supply-management-news-and-reports/reports/ism-report-on-business/>
- Atlanta Fed GDPNow portal: <https://www.atlantafed.org/cqer/research/gdpnow>
- EIA Weekly Petroleum Status Report portal: <https://www.eia.gov/petroleum/supply/weekly/>
- World Gold Council ETF and central-bank data portals: <https://www.gold.org/goldhub/data/global-gold-backed-etf-holdings-and-flows>, <https://www.gold.org/goldhub/data/monthly-central-bank-statistics>
