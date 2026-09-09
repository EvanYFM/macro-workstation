# TradingView Indicator Map For Precious Metals

Use this map to turn the precious-metals framework into observable charts. TradingView supports many public macro series through the `FRED:` prefix and country economy symbols through the `ECONOMICS:` namespace.

Observation date for this map: 2026-07-02.

## Price And Market Layer

| Question | TradingView symbols | How to read |
|---|---|---|
| Gold price trend | `TVC:GOLD`, `OANDA:XAUUSD` | Base price series. Use monthly/weekly for regime, daily for tactical entries. |
| Silver price trend | `TVC:SILVER`, `OANDA:XAGUSD` | High-beta precious metal. Watch for underperformance when growth or liquidity weakens. |
| Gold/silver ratio | `TVC:GOLD/TVC:SILVER` or `OANDA:XAUUSD/OANDA:XAGUSD` | Rising ratio means gold defensive bid or silver stress; falling ratio means reflation and risk appetite. |
| Gold miners | `AMEX:GDX`, `AMEX:GDXJ`, `AMEX:GLD`, `AMEX:SLV` | Miners amplify gold but add equity, margin, and operating risk. |
| Volatility | `CBOE:GVZ`, `CBOE:VIX` | High volatility raises position risk and can mark liquidation phases. |

## Dollar, Rates, And Inflation Layer

| Question | TradingView symbols | How to read |
|---|---|---|
| Dollar pressure | `TVC:DXY`, `INDEX:DXY`, `CAPITALCOM:DXY` | Strong dollar is usually a headwind for USD gold and silver. |
| Nominal yields | `TVC:US02Y`, `TVC:US05Y`, `TVC:US10Y`, `FRED:DGS10` | Higher yields raise the opportunity cost of holding gold. |
| TIPS real yields | `FRED:DFII5`, `FRED:DFII10` | Cleaner real-rate gauge. Rising real yields usually pressure gold. |
| Breakeven inflation | `FRED:T5YIE`, `FRED:T10YIE` | Inflation expectations. Gold likes breakevens up when real yields do not rise too much. |
| Synthetic real yield | `TVC:US10Y-FRED:T10YIE`; `TVC:US05Y-FRED:T5YIE` | Useful if direct TIPS series are stale or delayed. |
| Fed policy rate | `FRED:FEDFUNDS`, `FRED:EFFR`, `CBOT:ZQ1!` | Policy stance and expected path. Higher-for-longer is usually bearish for gold. |
| Financial-conditions policy proxy | FRBSF proxy funds rate; compare with `FRED:EFFR` | Use the proxy funds rate minus EFFR to see whether markets experience policy as tighter or easier than the official overnight rate. Treat it as weekly/monthly, not daily, data. |

## Dollar Liquidity, Fiscal, And Reserve Layer

| Question | TradingView symbols | How to read |
|---|---|---|
| US debt burden | `FRED:GFDEGDQ188S`, `FRED:GFDEBTN` | Rising debt/GDP supports long-term debasement and reserve diversification narratives. |
| Money supply | `FRED:M2SL`, `FRED:WM2NS` | Broad liquidity proxy. More useful on long horizons than daily trading. |
| Fed balance sheet | `FRED:WALCL` | Liquidity regime proxy. Combine with TGA/RRP if building a net-liquidity script. |
| Bank reserves | `FRED:WRESBAL` | The banking-system liquidity base. Read with TGA, ON RRP, and currency rather than alone. |
| Treasury General Account | `FRED:WTREGEN` | TGA down usually releases funds; TGA up usually drains them. Its impact grows after ON RRP is depleted. |
| ON RRP | `FRED:RRPONTSYD` | A money-fund buffer. A falling balance is not automatically bullish once the stock is already near zero. |
| Currency in circulation | `FRED:WCURCIR` | Persistent growth mechanically absorbs balance-sheet capacity and can reduce reserve growth. |
| Money-market plumbing | `FRED:SOFR`, `FRED:IORB`, `FRED:EFFR` | Track SOFR-IORB. A sustained positive spread needs repo/SRF confirmation before calling reserve scarcity. |
| Treasury financing mix | Treasury quarterly refunding and auction results | Distinguish Bill from Coupon supply; financing structure changes the path through MMFs, dealers, and the long end. |
| Bank credit pulse | `FRED:WLOANS`, `FRED:DPSACBW027SBOG`, SLOOS | Tests whether base liquidity is becoming credit. H.8 is weekly; SLOOS is quarterly and stale between releases. |
| Offshore dollar stress | `TVC:DXY`, cross-currency basis, Fed swap-line data | DXY alone is insufficient. Confirm with basis deterioration or actual swap-line use when data is available. |
| Gold reserves by country | `ECONOMICS:USGRES`, `ECONOMICS:CNGRES`, `ECONOMICS:INGRES` | Official-sector allocation. Use quarterly and compare across countries. |
| Reserves excluding gold | `FRED:TRESEGCNM052N` and similar country IMF series | Helps estimate gold share of reserves when combined with gold reserve value. |

## Growth, Productivity, And AI Narrative Layer

| Question | TradingView symbols | How to read |
|---|---|---|
| Real GDP | `FRED:GDPC1`, `FRED:GDP` | Growth backdrop. Strong growth can support risk assets and real rates. |
| Gross domestic income | `FRED:GDI`, `FRED:A261RX1Q020SBEA` | Income-side confirmation of growth. Important for productivity-boom claims. |
| Labor productivity | `FRED:OPHNFB`, `FRED:MPU4910063` | Tests whether the AI/productivity story is becoming real. |
| Corporate profits | `FRED:CP`, `ECONOMICS:USCPR` | Confirms whether revenue and productivity are turning into profits. |
| Manufacturing cycle | `ECONOMICS:USMPMI`, `FRED:IPMAN` | Important for silver because of industrial demand. |

## AI Capex Stress And Equity Rotation Layer

| Question | TradingView symbols | How to read |
|---|---|---|
| Is the AI trade cracking or only rotating? | `NASDAQ:QQQ`, `AMEX:SMH`, `NASDAQ:SOXX`, `NASDAQ:NVDA`, `NASDAQ:META`, `NASDAQ:MSFT`, `NASDAQ:GOOGL`, `NASDAQ:AMZN` | Compare AI leaders with Nasdaq 100. AI-specific weakness is different from broad risk-off. |
| Are semis losing leadership? | `AMEX:SMH/NASDAQ:QQQ`, `NASDAQ:NVDA/NASDAQ:QQQ`, `NASDAQ:AVGO/NASDAQ:QQQ`, `NASDAQ:AMD/NASDAQ:QQQ`, `NASDAQ:MU/NASDAQ:QQQ` | Falling ratios mean the market is questioning AI capex beneficiaries. |
| Is gold gaining against the AI opportunity cost? | `AMEX:GLD/NASDAQ:QQQ`, `AMEX:GLD/AMEX:SMH`, `AMEX:GDX/NASDAQ:QQQ` | Rising ratios show capital rotating from growth/AI toward gold or miners. |
| Is AI stress helping or hurting silver? | `TVC:SILVER/AMEX:SMH`, `TVC:GOLD/TVC:SILVER`, `TVC:COPPER/TVC:GOLD` | Silver likes reflation and industrial demand; it may lag gold if AI weakness becomes a growth scare. |
| Are neoclouds showing excess-compute stress? | `NASDAQ:CRWV`, `NASDAQ:NBIS` | Sharp underperformance versus hyperscalers suggests spare-capacity and pricing risk. |
| Is the AI power-chain still being rewarded? | `NASDAQ:CEG`, `NYSE:VST`, `NYSE:ETN`, `NYSE:PWR`, `NYSE:GNRC` | Power-chain resilience can support copper/silver even if software or neoclouds weaken. |
| Is the selloff rate-led? | `FRED:DFII10`, `TVC:DXY`, `CBOE:VIX`, `FRED:BAMLH0A0HYM2` | Real yields and DXY up means gold hedge quality is weaker; credit and VIX up means portfolio-insurance demand is rising. |
| Is labor-market AI stress appearing? | `FRED:JTSJOL`, `FRED:JTSHIR`, `FRED:JTSQUR`, `FRED:JTSLDR`, `FRED:UNEMPLOY` | Watch openings versus hires/quits/layoffs. Openings can look firm while hiring confidence weakens. |

## Order-Reconstruction And Residual Layer

| Question | TradingView symbols or source | How to read |
|---|---|---|
| Is gold above what normal macro explains? | `TVC:GOLD`, `FRED:DFII10`, `TVC:DXY`, `FRED:T10YIE`, `FRED:M2SL`, `FRED:FYFSGDA188S` | Build a visible-variable model first, then track the residual as a possible order-reconstruction premium. |
| Is fiscal-credit stress rising? | `FRED:GFDEGDQ188S`, `FRED:GFDEBTN`, `FRED:FYFSGDA188S`, `FRED:A091RC1Q027SBEA` | Higher debt, deficits, and net interest increase the long-term monetary-credit bid for gold. |
| Is the dollar's reserve role weakening? | IMF COFER USD share, official reserve data | Not always available as a clean TradingView symbol. Use IMF COFER as the primary source and compare with gold reserve shares. |
| Are central banks creating structural demand? | World Gold Council central-bank data; `ECONOMICS:CNGRES`, `ECONOMICS:INGRES`, `ECONOMICS:USGRES` | Rising official gold purchases support the long-term allocation layer even when monthly return models do not capture it well. |
| Is geopolitical risk priced in gold? | `FRED:USEPUINDXD`; GPR index from Caldara-Iacoviello source if available | EPU is not the same as GPR. GIORI-style residuals have historically aligned more with geopolitical risk than with US policy uncertainty in some regimes. |
| Is reflation broadening? | `FRED:CPIAUCSL`, `FRED:CPILFESL`, `FRED:T10YIE`, `ECONOMICS:USCPI`, `ECONOMICS:USMPMI` | Gold likes inflation expectations when real yields do not rise too much; silver needs manufacturing confirmation. |
| Is China/industrial reflation helping silver? | `ECONOMICS:CNM1`, `ECONOMICS:CNPPI`, `TVC:COPPER`, `TVC:SILVER`, `TVC:GOLD/TVC:SILVER` | China M1 and PPI are slow but useful for silver and copper demand regimes. Verify symbol availability in TradingView search. |
| Is a crypto-to-gold flow possible? | `CRYPTOCAP:BTC`, `TVC:GOLD`, `AMEX:GLD`, `BITSTAMP:BTCUSD/TVC:GOLD` | A fast BTC drawdown with rising gold ETF flow can indicate safe-haven migration. |

## Practical Dashboard Layout

1. Top panel: `TVC:GOLD`, `TVC:SILVER`, and gold/silver ratio.
2. Dollar and real-rate panel: `TVC:DXY`, `FRED:DFII5`, `FRED:DFII10`, `FRED:T5YIE`, `FRED:T10YIE`.
3. Dollar-liquidity panel: `FRED:WALCL`, `FRED:WRESBAL`, `FRED:WTREGEN`, `FRED:RRPONTSYD`, `FRED:WCURCIR`, `FRED:SOFR-FRED:IORB`, `TVC:DXY`.
4. Policy, credit, and reserve panel: `FRED:FEDFUNDS`, `FRED:EFFR`, FRBSF proxy funds rate, `CBOT:ZQ1!`, `FRED:WLOANS`, `FRED:GFDEGDQ188S`, `ECONOMICS:CNGRES`, `ECONOMICS:INGRES`, `ECONOMICS:USGRES`.
5. Growth proof panel: `FRED:GDPC1`, `FRED:GDI`, `FRED:OPHNFB`, `FRED:CP`.
6. AI stress panel: `AMEX:SMH/NASDAQ:QQQ`, `AMEX:GLD/AMEX:SMH`, `NASDAQ:CRWV`, `NASDAQ:NBIS`, `FRED:DFII10`, `FRED:JTSJOL`, `FRED:JTSHIR`, `FRED:JTSQUR`, `FRED:JTSLDR`.
7. Residual and order panel: `TVC:GOLD`, `FRED:DFII10`, `TVC:DXY`, `FRED:T10YIE`, `FRED:FYFSGDA188S`, `FRED:USEPUINDXD`, WGC central-bank purchases, and IMF COFER USD share.

## Reading Rules

- Gold most bullish: real yields down, DXY down, liquidity up, central-bank gold allocation up, fiscal credit stress up.
- Gold most bearish: real yields up, DXY up, liquidity tight, ETF/futures positioning crowded, risk assets supported by real productivity gains.
- Silver most bullish: gold up, real yields down, DXY down, manufacturing cycle improving, gold/silver ratio falling.
- Silver most bearish: gold down, DXY up, real yields up, growth weakening, gold/silver ratio rising.

## Source Notes

- TradingView examples verified on 2026-06-27: [TVC:DXY](https://www.tradingview.com/symbols/TVC-DXY/), [FRED:DFII10](https://www.tradingview.com/symbols/FRED-DFII10/), [FRED:GFDEGDQ188S](https://www.tradingview.com/symbols/FRED-GFDEGDQ188S/), and [FRED:OPHNFB](https://www.tradingview.com/symbols/FRED-OPHNFB/).
- FRED source pages to cross-check economic series: [DFII10](https://fred.stlouisfed.org/series/DFII10), [T10YIE](https://fred.stlouisfed.org/series/T10YIE), [GFDEGDQ188S](https://fred.stlouisfed.org/series/GFDEGDQ188S), [M2SL](https://fred.stlouisfed.org/series/M2SL), [WALCL](https://fred.stlouisfed.org/series/WALCL), [WRESBAL](https://fred.stlouisfed.org/series/WRESBAL), [WTREGEN](https://fred.stlouisfed.org/series/WTREGEN), [RRPONTSYD](https://fred.stlouisfed.org/series/RRPONTSYD), [SOFR](https://fred.stlouisfed.org/series/SOFR), [IORB](https://fred.stlouisfed.org/series/IORB), [GDPC1](https://fred.stlouisfed.org/series/GDPC1), [GDI](https://fred.stlouisfed.org/series/GDI), [OPHNFB](https://fred.stlouisfed.org/series/OPHNFB), and [CP](https://fred.stlouisfed.org/series/CP).
- [San Francisco Fed proxy funds rate](https://www.frbsf.org/research-and-insights/data-and-indicators/proxy-funds-rate/) is the primary source for the broad financial-conditions policy proxy. Compare it with [FRED EFFR](https://fred.stlouisfed.org/series/EFFR) and label the proxy data date because it is usually updated weekly for the prior week.
- [World Gold Council](https://www.gold.org/goldhub/data/gold-reserves-by-country) is the primary source for central-bank gold reserves and gold as a percentage of international reserves.
- [Incrementum's 2026 In Gold We Trust allocation work](https://ingoldwetrust.report/nuggets/the-renaissance-of-gold-allocation/?lang=en) is the source for the global liquid wealth chart used in the long-term allocation module.
- The Zhang Yu gold research series reviewed on 2026-07-02 is summarized in `docs/zhang-yu-gold-research-synthesis.md`. It adds GIORI-style residual analysis, WGC model-stack variables, and five tail-scenario monitors.
