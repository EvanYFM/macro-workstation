# Codex Handoff

## 2026-09-16 Research opinion cards

- Pulled both source and public deployment repositories with `--ff-only`; source baseline `529d379`, public baseline `32dcf06`, both already current and clean.
- Added five dated research cards to the Garden overview between key changes and the six-variable map. Reused `line-head` and `rel-grid` typography, theme tokens and the existing mobile breakpoint. Limits and next observations use the existing smaller text size; source links use native disclosure controls.
- Content lives in `public/data/research-views.json`, separately from the market snapshot. These are editorial observations based on the 2026-09-15 17:42 snapshot, not automatically refreshed predictions. Each card retains its evidence window; a changed snapshot timestamp shows a historical/pending-review notice. Original releases were not independently reverified for this editorial addition.
- Changed `garden/index.html`, `scripts/build-static.mjs`, `scripts/ci-check-pages.mjs`, and the new data file. The underlying `latest.json` and source ingestion rules are unchanged.
- Verification: expected failing five-card check before implementation; then all 14 existing tests, static build and renderer execution passed. Added checks for five cards, limits/follow-up, changed-snapshot notice, HTML escaping and HTTPS source links. `git diff --check` passed.
- Browser connection failed (`nodeRepl.fetch`); desktop/mobile screenshots and real UI interactions remain unverified. Inspect the overview card typography, mobile stacking, dark mode and source disclosures when browser access is restored.
- Release follow-up: source commit `6592bc2` pushed with user approval, but public publication stopped before mutation because the artifact allowlist rejected `data/research-views.json`. Prepared a minimal allowlist addition for this file and the already-published dated `market-brief` reports, and added artifact validation to the normal static check. Await another user confirmation before pushing this follow-up. Existing 10 public data files were hash-compared and unchanged.
- Publication: user reviewed the local preview and explicitly approved this five-card release. Preserve all existing market and historical data. Each future push requires a fresh content summary and user confirmation (recorded in README); this approval covers this release only.
- Next: refresh these editorial cards when their evidence changes; do not advance their snapshot date without reviewing the claims. Existing whole-module evidence gates and unrelated stale narratives remain outside this change.


## Current Task

The 2026-09-09 migration splits the macro trading workbench out of this workspace into the standalone dual-repo setup `EvanYFM/macro-workstation` (private source repo) plus `EvanYFM/macro-workstation-site` (public static deploy repo), following the trading-system → futures-workstation pattern. GitHub Pages serves https://evanyfm.github.io/macro-workstation-site/ from the public repo `main` root; browser verification confirmed hydration, all seven tab pages, recharts charts, snapshot data, and source links. `scripts/build-static.mjs` prerenders the worker HTML into `dist/pages` and rewrites root-absolute asset URLs to `./`-relative ones (dynamic `import()` needs the explicit `./` prefix, otherwise client hydration silently never runs). Publish flow from the private repo: `npm run update:data` → `npm test` → commit/push → `npm run build:pages` → `npm run publish`. Codex Sites is no longer the official entry; the local `site/` copy is frozen and not yet deleted pending the user's decision.

The 2026-09-02 update adds EIA's weekly U.S. No. 2 on-highway diesel retail price to the Inflation owner as a transport and goods-cost validation indicator, not a replacement for CPI or core PCE. The updater reads the EIA API series `EMD_EPD2D_PTE_NUS_DPG`; the latest observation is $5.599 per gallon for 2026-08-31, down 0.94% week over week. The site snapshot is timestamped 2026-09-02 11:54 Asia/Shanghai and passed all five build and semantic synchronization tests.

The 2026-08-30 deployed update connects Fiscal / Supply to five source-backed Treasury observations: August 10Y/30Y auction bid quality, the daily Kim-Wright 10Y term premium, New York Fed repo-operation usage, August QRA plus the August 19 long-end buyback adjustment, and June TIC flows with the custody-location caveat. The daily updater refreshes auctions, term premium, and repo usage; QRA and TIC retain their actual low-frequency observation dates. Treasury's auction API does not publish the pre-auction when-issued yield, so the site explicitly leaves auction tail uncalculated. The snapshot is timestamped 2026-08-30 18:36 Asia/Shanghai and passed all five build and semantic synchronization tests.

The 2026-08-27 cadence-aware local refresh checked all 40 registered sources. Daily market, Treasury, FRED credit/liquidity, GDPNow, and Polymarket FOMC data advanced where sources published; unreleased monthly and quarterly releases retained their actual observation dates. The snapshot is timestamped 2026-08-27 11:26 Asia/Shanghai and passed all semantic synchronization tests. No deployment was performed.

The 2026-08-17 local-only update adds FRED daily CCC-and-lower OAS, BBB OAS, and their same-date `CCC-BBB` spread to Liquidity/Leverage, including an eight-observation trend chart. A widening gap is treated as lower-quality credit discrimination; it is escalated toward broad liquidity stress only when BBB also widens. Growth now includes the monthly J.P. Morgan/S&P Global Manufacturing PMI with an explicit trading heuristic: below 50, absence of new bad news is marginally positive; near 55, absence of new good news is marginally negative. The verified June 2026 reading is 52.2, displayed with its release date rather than as a daily update. No deployment was performed.

The 2026-08-12 local-only redesign replaces the prior Asset/Liquidity/Credit/FOMC/Framework navigation with a six-variable macro model: Growth, Inflation, Monetary Policy, Fiscal/Supply, Liquidity/Leverage, and Global Dollar, plus Overview and Review. Indicators have exclusive owners; FOMC is inside Monetary Policy, credit is inside Liquidity/Leverage, and rates/FX no longer repeat in the overview market-result board. Missing QRA/auction and cross-currency-basis data remain explicitly unconnected. No deployment was performed.

The 2026-08-11 semantic-sync guard adds a mandatory `npm.cmd test` check for every market-data or narrative update. It verifies change signs, rise/fall wording, quoted values, observation dates versus `asOf`, `最新` claims, and exclusion of stale indicators from today's summary surfaces. The first run caught and corrected stale gold, TIPS, Brent, stock, bond, dollar, and reserve explanations in both the current snapshot and the daily generator. No deployment was performed.

The 2026-08-11 WSJ, Barron's, and IBD morning report is saved to `output/wsj-barrons-ibd/2026-08-11.md`. It is a Chrome-read homepage snapshot: all three homepages were available, but full paid articles were not expanded. The shared observable tension is rising oil/Hormuz risk and elevated long yields versus AI funding expansion; reports clearly separate homepage facts from causal inference and treat displayed prices as unsynchronized snapshots.

The 2026-08-10 WSJ, Barron's, and IBD morning report was saved to `output/wsj-barrons-ibd/2026-08-10.md`. It is a browser-read weekend homepage snapshot; all displayed prices retain their source caveat and are not treated as synchronized closes. The key observation is a weak-employment/risk-asset rebound narrative alongside still-elevated long yields, private-credit stress, and unresolved Hormuz supply risk. DeepSeek subagent access was unavailable for this ChatGPT account, so Terra medium provided the independent analysis.

The 2026-08-10 FOMC pricing update replaced the legacy CME/Investing snapshots with automatic Polymarket Gamma API reads for the September 16, October 28, and December 9 meetings. Each card now shows single-meeting hike, hold, and cut odds; hike odds sum the 25bp and 50bp-or-more increase contracts. This is explicitly not the former cumulative year-end hike path. The updater keeps prior values if the API fails or the outcome prices do not reconcile, and uses a Windows system-network fallback when Node cannot connect directly. No Sites deployment was performed.

The 2026-08-10 local-only refresh added an expiring Futu Markets screen-snapshot layer for clearly matched intraday instruments and corrected delayed rate sources. The monitor now shows the 12:02 CST Futu snapshot for US 2Y/10Y, COMEX gold/silver, DXY, and WTI, while official history uses the U.S. Treasury's August 7 nominal and real CMT observations. Nominal 2Y/10Y/30Y and 10Y TIPS now prefer Treasury XML over FRED; VIX now prefers the Cboe daily close. Daily records older than the latest U.S. market close are explicitly marked as source-lagged. No Sites deployment was performed.

The 2026-08-08 local-only refresh added a six-part Liquidity Pressure Map that reuses existing 2Y/10Y, 10Y TIPS, SOFR-IORB, HY OAS, VIX, and MOVE records and adds one dynamic interpretation sentence per module. All registered high-frequency sources were refreshed; newly released July employment and ISM data, June JOLTS and PCE data, Q3 GDPNow, and browser-verified September/October/December Fed probabilities were synchronized. The MOVE trend updater now merges new observations instead of deleting retained history when a source returns only one row. No Sites deployment was performed.

The 2026-07-30 full-source refresh added a cadence-aware website data pipeline. `site/config/data-sources.json` catalogs all 36 sources as trading-day daily, daily, weekly, monthly, quarterly, or event-driven; `site/config/update-state.json` records checks and source selection. `npm.cmd run update:data` now selects due frequencies automatically, while `update:all`, `update:daily`, `update:weekly`, and `update:monthly` are explicit overrides. The refresh updated daily markets/rates and weekly Fed liquidity data, retained actual release dates for low-frequency metrics, and browser-verified the blocked FOMC probability page. No Sites deployment was performed.

The 2026-07-30 local-only redesign reorganized the workstation into Asset Monitor, Liquidity, Credit, FOMC Observation, and Framework & Review. It uses a light editorial research layout inspired by the Vantage observation-loop pattern, applies red to rises and green to declines, moves liquidity and credit indicators into owned views, and merges the macro framework with historical review. The FOMC view records the official July 29 decision separately from the July 24 market snapshot, combines the rate framework, growth/employment/inflation pulse, stale future-meeting pricing, and AI-capex transmission, and links to the official Federal Reserve statement. No Sites deployment was performed.

The 2026-07-24 local-only static iteration refreshed daily market and USD-rate fields, added cumulative FOMC hike probabilities under the Policy layer, and added Growth, Employment, and Inflation pulse cards to Macro Framework. The official September meeting is September 15-16, not September 26. The three meeting probabilities retain their individual source timestamps because the available verified observations are not a same-time probability curve. The local site was browser-tested on desktop and mobile and was not deployed.

The 2026-07-21 redesign turns the Monitor view into a daily cross-asset workstation. The main conflict now spans the full row and incorporates price breadth and cross-asset relationships. The asset board groups Nasdaq 100, SOXX, STAR 50, Hang Seng Tech, KOSPI, COMEX gold/silver, Brent, LME 3M tin, US 2Y/10Y, front active 3M SOFR implied rate, DXY, USDJPY, and USDCNH. Commodity rows contain their own opportunity, validation, and countercase. Duplicate metric strips and Monitor-level core indicators were removed; macro indicators, thresholds, and the AI module now live in Macro Framework. `site/scripts/update-daily-data.mjs` refreshes daily fields while preserving weekly dates.

The 2026-07-20 site update refreshed the latest structured snapshot and added a dedicated Liquidity view. It now separates funding quantity (Fed assets, reserves, TGA, ON RRP), funding price (SOFR-IORB), Treasury volatility (MOVE), and market validation (HY OAS and VIX). The latest conclusion is that reserve growth and a lower TGA support net liquidity while high real yields still constrain gold and long-duration assets; MOVE at 70.88 is a low-level rebound, not a confirmed liquidity event. Desktop and 390px mobile flows were exercised through the real UI, including the MOVE explanation drawer.

The 2026-07-18 site milestone implemented Macro Market Workbench V1 in `site/`. It uses a dark, dense transaction-console layout with Monitor, Macro Framework, and History views; static structured data comes from the 2026-07-16 report plus the five existing reports from 2026-07-02 through 2026-07-16. The browser performs no runtime market-data scraping, missing history points remain null, and `automation-2` was deliberately not changed in phase 1.

The 2026-07-12 learning-framework task reviewed six PDFs on economic cycles, the dollar system, the Fed, and global liquidity. It added a reusable macro master framework that starts from actors and spending, passes through growth/inflation/employment, credit, policy, and dollar liquidity, and ends with market pricing and commodity verification.

The user is iterating a precious-metals and macro framework. The 2026-07-07 automation update changed the macro monitor from weekday 08:30 Asia/Shanghai daily runs to twice-weekly runs at 18:00 Asia/Shanghai on Sundays and Wednesdays, because many macro indicators are not updated daily.
The 2026-07-02 task added an AI capex stress and equity-rotation module after a market note argued that AI-sector drawdowns and excess-compute concerns can affect precious-metals trading signals.
The 2026-07-02 PDF research task reviewed five Zhang Yu gold and macro reports and added visible-model residual, GIORI-style order-reconstruction premium, and tail-scenario option-value modules.
The 2026-07-06 update added the San Francisco Fed proxy funds rate versus EFFR as a medium-term financial-conditions gauge for the daily macro monitor.
The 2026-07-06 daily automation run generated the first dated daily macro monitor after the July 3 US holiday skip, using latest available FRED/FRBSF/BLS/ADP/EIA/CME and market-price sources.
The 2026-07-07 update added Investing.com and Yahoo Finance as accepted supplemental sources for Treasury, equity, ETF, futures, FX, index, and relative-performance market data.
The 2026-07-09 semiweekly automation run generated the first report after the twice-weekly schedule change. It used FRED/FRBSF/EIA/BLS/ADP plus market quote snippets, did not skip, and emphasized marginal easing in real-rate/financial-conditions pressure, mixed energy inventory signals, and unresolved AI/neocloud pressure.
The 2026-07-13 semiweekly automation run treated the delayed heartbeat as a valid Sunday-run equivalent because Friday U.S. market data and late-week FRED/EIA updates were available. It emphasized renewed long-end real-rate pressure, AI/semiconductor repair versus gold, and liquidity indicators that did not confirm a credit-stress gold bid.
The 2026-07-14 framework update added a dedicated dollar-liquidity section to the semiweekly macro monitor. It uses six scored dimensions (Fed base money, liability-side net liquidity, Treasury financing, money-market plumbing, bank credit, and offshore dollar conditions), then requires market-price confirmation before translating the score into commodity or precious-metals positioning.
The 2026-07-16 semiweekly run was the first report using this six-dimensional dollar-liquidity module. It found a +1 neutral/mixed score: reserve growth and a low TGA improved the funding base, while real yields rose and SOFR-IORB narrowed, so the evidence did not support treating liquidity as a direct gold or risk-asset catalyst.

## Decisions

- Interpret each FOMC figure as Polymarket's probability of a rate increase at that single meeting relative to the preceding decision. Sum the 25bp and 50bp-or-more increase contracts; do not reinterpret it as a cumulative path from the current target range.
- Keep future probability cards aligned with the official September 16, October 28, and December 9, 2026 decision dates. The July 29 result belongs in the completed-meeting record; September 26 is not an FOMC meeting date.
- Treat MOVE as a market-validation indicator, not a standalone liquidity measure. Escalate only when a sustained MOVE rise is confirmed by repo pressure, credit spreads, or risk-asset deterioration.
- Keep `output/macro-daily/latest.md` untouched when updating the site if it has user or automation changes; refresh the site's structured JSON independently from verified source observations.
- The daily site update runs on weekday trading days at 18:00 Asia/Shanghai. It must skip holidays or runs with no new data, preserve weekly/monthly values and dates, and label each market's actual data date. At 18:00 Beijing time, US cash-market instruments normally still use the previous US close.
- Use `site/config/data-sources.json` as the source of truth for update cadence. A routine request to update data should run `npm.cmd run update:data`; a request to refresh everything should run `npm.cmd run update:all`.
- Never let an older response from Yahoo or another delayed feed roll a newer saved observation backward. MOVE retains its declared fallback; FOMC probabilities use Polymarket Gamma API with validation and retain prior values on failure.
- Separate live quote snapshots from official close series. Futu/TradingView values may populate the current market monitor only with an explicit observation time and expiry; Treasury/Cboe official closes remain the auditable historical layer.
- Prefer U.S. Treasury XML for 2Y/10Y/30Y nominal CMT and 10Y real CMT, and Cboe history for VIX. FRED is the fallback, not the primary source, for those fields.
- Use the nearest active CME 3M SOFR future and display `100 - futures price` as the implied rate; always show the contract symbol and data date.
- Keep the six dashboard variables mutually exclusive. FOMC belongs to Monetary Policy; HY/CCC/BBB OAS, CCC-BBB, VIX, MOVE, funding quantity, and funding price belong to Liquidity/Leverage; global manufacturing PMI belongs to Growth; DXY and currency pairs belong to Global Dollar; equities and commodities are the Overview result layer.

- The current visual direction is a light editorial research workbench: main conflict and six-variable state map first, then one owned evidence path per variable, a separate equities/commodities result layer, and historical review. All market rises are red and declines are green.
- The site lives in `site/` because Sites initialization requires an empty target and the research workspace root already contains durable notes and outputs.
- V1 source data is static under `site/public/data/`; future automation should write this schema directly rather than parse prose Markdown.
- Keep the site owner-only in Sites. Do not add D1, R2, application login, or browser-side external fetching in V1.

## Verification On 2026-07-24

- `npm.cmd test`: 3 tests passed, including the meeting-probability and macro-pulse data contracts.
- Source-only ESLint passed for `app`, `scripts`, and `tests`.
- Desktop and 390px mobile user flows passed for the FOMC and Growth/Employment/Inflation panels with no console errors or layout overlap.
- The local preview runs at `http://localhost:3001`; no Sites deployment was performed.

## Verification On 2026-07-30

- The full refresh checked 36 registered sources across all six frequency classes. Daily Treasury/TIPS/credit/oil data and weekly WALCL/WRESBAL/WTREGEN/proxy-rate data advanced to their latest available observations.
- FOMC probabilities were browser-verified at the source timestamp after the direct script received HTTP 403; September, October, and December cumulative hike probabilities are stored with that timestamp and medium confidence.
- `npm.cmd test`: build and all 4 rendered-data and cadence-registry tests passed.
- `npx.cmd eslint app scripts tests`: passed.
- Desktop and 390px mobile browser flows passed for all five views, the indicator drawer, framework/date selection, FOMC content, and responsive navigation.
- The page has no horizontal overflow, the five mobile tabs do not scroll, rendered rises are red, rendered declines are green, and no page-origin console warnings or errors were observed.
- The readability pass sets explanatory and body copy mainly at 14-16px, technical labels at a 13px floor, and reduces major headings to a 34-36px desktop ceiling; the FOMC view was rechecked at 1440px and 390px.
- The local preview remains at `http://localhost:3001`; no Sites deployment was performed.

## Verification On 2026-08-08

- `npm.cmd test`: build and all 4 data, cadence, synchronization, and rendered-page tests passed.
- Scoped ESLint passed for the changed app, update scripts, and tests. The repository-wide lint still scans archived files under `site/tmp/` and reports pre-existing generated-code warnings and errors.
- The real Liquidity tab was exercised at desktop size and 390px mobile. All six pressure cards render, body width stays within the viewport, and card copy remains at the 14px readability floor.
- The local preview runs at `http://localhost:3002`; port 3001 was already occupied. No Sites deployment was performed.

## Verification On 2026-08-10

- The Polymarket event updater successfully read all three Gamma API events. Latest single-meeting hike odds were 36.0% for September, 26.7% for October, and 30.8% for December, with individual source timestamps retained in CST.
- `npm.cmd test` passed all 4 build and data-contract tests; scoped ESLint passed. The real FOMC tab was exercised at `http://localhost:3012/` and displayed all three hike/hold/cut breakdowns with working Polymarket links and the single-meeting methodology note.
- The earlier `npm.cmd run update:all` checked all 36 registered sources across six frequency classes; the later Polymarket event refresh advanced the site snapshot time to 2026-08-10 12:56 CST.
- Futu screen values were transcribed only where the instrument name and value were unambiguous: 2Y 4.217%, 10Y 4.656%, gold 4385.2, silver 63.820, DXY 99.718, and WTI 78.80 at 12:02 CST.
- U.S. Treasury official August 7 closes are 2Y 4.19%, 10Y 4.65%, 30Y 5.19%, and 10Y real CMT 2.40%. Cboe VIX closed at 14.90 on August 7. SOFR-IORB and HY OAS remain explicitly source-lagged at August 6.
- `npm.cmd test` passed all 4 build, data-contract, cadence, synchronization, and rendered-page tests. Scoped ESLint passed for `app/workbench.tsx`, `scripts/update-daily-data.mjs`, and `tests/rendered-html.test.mjs`.
- The real local UI flow passed on the development server: Asset Monitor displayed the Futu snapshot, Liquidity tab switching worked, 10Y TIPS and VIX displayed the official August 7 values, and the header showed two source-lagged items.
- `vinext start` served the HTML but returned 404 for built client assets, so it was not accepted as an interaction check. Use the development preview at `http://localhost:3006/` for local review until the production asset-serving issue is fixed. No Sites deployment was performed.

## Verification On 2026-08-12

- `npm.cmd test` passed all 5 build, data-contract, cadence, semantic-sync, and six-variable render tests; scoped ESLint passed without errors or warnings.
- Desktop browser navigation passed for Overview, all six variable views, and Review. The 390px viewport initially exposed a result-layer grid specificity bug; after correction, document width equals client width at 373px and there is no horizontal overflow.
- The browser console contained no page errors. Local review remains at `http://localhost:3006/`; no Sites deployment was performed.

## Verification On 2026-08-17

- `npm.cmd run update:daily` refreshed the registered daily sources and aligned the CCC and BBB observations before calculating the spread.
- `npm.cmd test` passed all 5 build, data-contract, cadence, semantic-sync, and six-variable render tests.
- Automated browser interaction with `http://localhost:3006/` was blocked by the browser URL policy, so this run did not claim a real UI-flow pass. The development server remains the local review surface; no Sites deployment was performed.

- For the twice-weekly macro monitor, continue using `output/macro-daily/YYYY-MM-DD.md` as the dated report and mirror the same content to `output/macro-daily/latest.md` for historical compatibility, but title/content should say it is a semiweekly/twice-weekly monitor.
- Prefer official or quasi-official data sources. If a source is blocked, JavaScript-only, or not machine-readable in the run, mark it explicitly instead of inventing a value.
- Investing.com and Yahoo Finance are approved supplemental sources for market prices and relative performance in Treasuries, stocks, ETFs, futures, FX, and indexes. If they conflict with official or exchange data, prefer the official/exchange source.
- Treat the report as a trading-impact document: each indicator should connect current change, macro meaning, cross-asset direction, and the next verification data.
- Semiweekly reports should emphasize latest value versus the previous automation report or prior available value, explicitly marking daily/weekly/monthly data frequency and stale-data risk. Keep them shorter than weekly reports and focus on marginal changes.
- The automation should run at 18:00 Asia/Shanghai on Sundays and Wednesdays. On major market holidays or low-data periods, it should silently skip after recording the skip reason in automation memory.
- Do not include China monthly/quarterly macro data in the weekly commodity report by default. Reintroduce it only for stock-sector work, cyclical-equity work, or an explicit low-frequency demand review.
- Added the view as a medium-term macro module: relative real interest rate differentials drive the dollar, and the dollar can rise even when US real rates fall if non-US real rates fall more.
- Added a silver extension: silver inherits gold's rate/dollar pressure but has higher beta because industrial growth, risk appetite, and positioning amplify moves.
- Added a long-term allocation flywheel module: official reserve gold share, gold per debt, private allocation, bond-to-gold migration, and global liquid wealth expansion.
- Added a guardrail for AI/productivity narratives: require confirmation from GDI/GDP, productivity, corporate profits, and earnings quality before treating the AI story as a durable competitor to gold.
- Added `docs/tradingview-indicator-map.md` with observable TradingView/FRED/ECONOMICS symbols for gold, silver, DXY, TIPS, breakevens, debt, M2, central-bank gold reserves, GDP/GDI, productivity, and profits.
- Added an AI capex stress module: distinguish AI-specific ROI/supply stress, rate-led duration selloffs, and broad risk-off rotations before translating AI weakness into gold or silver signals.
- Added a Zhang Yu research synthesis: treat normal macro models as the first pass, then interpret unexplained gold residuals as possible order-reconstruction premium.
- Added tail-scenario monitors for emerging-market reserve catch-up, reserve-currency transition, crypto-to-gold migration, geopolitical escalation, and monetary-anchor stress.
- Added a Proxy Funds Rate versus EFFR module: use the FRBSF proxy funds rate as a broad financial-conditions policy proxy, compare it with EFFR, and track the proxy-EFFR gap as a warning that market-implied conditions are tighter or easier than the official overnight rate.
- The semiweekly monitor now has a dedicated dollar-liquidity module. Score each of six dimensions against the prior report or prior available value, label low-frequency/stale inputs, and use 10Y TIPS, HY OAS, VIX, long Treasuries, gold/silver, and risk assets as a separate market-validation check.

## Files Touched In 2026-06-29 Run

- `output/macro-weekly/2026-06-29.md`
- `output/macro-weekly/latest.md`
- `docs/codex-handoff.md`

## Existing Framework Files

- `README.md`
- `AGENTS.md`
- `docs/macro-master-framework.md`
- `docs/precious-metals-framework.md`
- `docs/tradingview-indicator-map.md`

## Files Touched In 2026-07-12 Macro Learning Run

- `docs/macro-master-framework.md`
- `learning/fed-macro-observer/MISSION.md`
- `learning/fed-macro-observer/NOTES.md`
- `learning/fed-macro-observer/lessons/0002-macro-master-map.md`
- `learning/fed-macro-observer/reference/macro-event-classifier.md`
- `learning/fed-macro-observer/learning-records/0002-macro-master-map.md`
- `README.md`
- `docs/codex-handoff.md`

## Files Touched In 2026-07-02 Run

- `docs/precious-metals-framework.md`
- `docs/tradingview-indicator-map.md`
- `docs/codex-handoff.md`
- `$CODEX_HOME/automations/automation-2/memory.md`

## Files Touched In 2026-07-02 PDF Research Run

- `README.md`
- `docs/precious-metals-framework.md`
- `docs/tradingview-indicator-map.md`
- `docs/zhang-yu-gold-research-synthesis.md`
- `docs/codex-handoff.md`

## Files Touched In 2026-07-06 Proxy Funds Rate Update

- `docs/precious-metals-framework.md`
- `docs/tradingview-indicator-map.md`
- `docs/codex-handoff.md`
- `$CODEX_HOME/automations/automation-2/memory.md`
- Codex app automation `automation-2`

## Files Touched In 2026-07-06 Daily Monitor Run

- `output/macro-daily/2026-07-06.md`
- `output/macro-daily/latest.md`
- `docs/codex-handoff.md`
- `$CODEX_HOME/automations/automation-2/memory.md`

## Files Touched In 2026-07-07 Schedule Update

- `docs/codex-handoff.md`
- `$CODEX_HOME/automations/automation-2/memory.md`
- Codex app automation `automation-2`

## Files Touched In 2026-07-09 Semiweekly Monitor Run

- `output/macro-daily/2026-07-09.md`
- `output/macro-daily/latest.md`
- `docs/codex-handoff.md`
- `$CODEX_HOME/automations/automation-2/memory.md`
- `tmp/fetch_macro_snapshot.py`
- `tmp/macro_snapshot_2026-07-09.json`
- `tmp/frbsf_proxy_chart1.csv`

## Files Touched In 2026-07-13 Semiweekly Monitor Run

- `output/macro-daily/2026-07-13.md`
- `output/macro-daily/latest.md`
- `docs/codex-handoff.md`
- `$CODEX_HOME/automations/automation-2/memory.md`
- `tmp/macro_snapshot_2026-07-13.json`
- `tmp/frbsf_proxy_chart1_2026-07-13.csv`

## Files Touched In 2026-07-14 Dollar-Liquidity Monitor Update

- `docs/macro-master-framework.md`
- `docs/tradingview-indicator-map.md`
- `docs/codex-handoff.md`
- `$CODEX_HOME/automations/automation-2/memory.md`
- Codex app automation `automation-2`

## Files Touched In 2026-07-16 Semiweekly Monitor Run

- `output/macro-daily/2026-07-16.md`
- `output/macro-daily/latest.md`
- `docs/codex-handoff.md`
- `$CODEX_HOME/automations/automation-2/memory.md`
- `tmp/fetch_macro_snapshot.py`
- `tmp/macro_snapshot_2026-07-16.json`
- `tmp/frbsf_proxy_chart1_2026-07-16.csv`

## Verification

- On 2026-07-21, `npm run update:daily`, `npm test`, and `npm run lint` passed. The structured test checks all 15 required market instruments, commodity opportunity text, and 2Y/10Y/3M SOFR rate history.
- Real-browser checks passed at 1600x1000 and 390x844: full-width main conflict, four asset groups, commodity opportunity rows, populated rate chart, Macro Framework indicator/threshold migration, and Liquidity daily/weekly date separation. Browser console reported no errors or warnings.
- On 2026-07-18, `site/npm test` passed the production build, snapshot contract, five-history check, missing-value guard, and server-rendered workbench checks; `npm run lint` passed.
- Exercised the real UI: Monitor entry, 10Y TIPS explanation drawer, Macro Framework layer switch, History date selection, and original-report link. Desktop 1600x1000 and mobile 390x844 screenshots showed populated charts and no observed text overlap.

- Reviewed all six supplied PDFs: extracted text from the 196-page global-liquidity collection and the upper/lower papers, and rendered all pages of the three image-based articles for visual reading.
- Treated the upper/lower global-liquidity papers as an additional six-dimension taxonomy and de-duplicated them from the longer collection.
- Read the new macro framework, lesson, reference sheet, learning record, and updated mission after writing.

- Read the generated 2026-06-29 macro report and `latest.md` after writing.
- Verified the FRED batch pull returned current available dates for rates, liquidity, credit, inflation, labor, dollar, FX, oil, and gasoline series.
- Removed the China macro-demand section from the 2026-06-29 weekly report after user feedback that these monthly/quarterly indicators are too low-frequency for the current weekly commodity focus.
- Verified the 2026-07-02 AI module against live market and public data: Meta excess-compute/cloud reports, semiconductor/neocloud drawdown, ADP June private payrolls, BLS May JOLTS, and FRED real-rate/SOFR/dollar series.
- Updated automation `automation-2` in the Codex app: weekday 08:30 Asia/Shanghai cron, local execution in this workspace, daily marginal-change prompt, and five AI capex/equity-rotation indicator groups.
- Copied the five Chinese-source PDFs to `tmp/pdfs/sources` with ASCII filenames, extracted text with bundled Python `pdfplumber`, and rendered representative pages with `pypdfium2` for layout checks.
- Read the Markdown files after edits. README was converted to ASCII to avoid console encoding issues.
- Re-read changed docs after the 2026-06-27 edit.
- Ran the neat-freak checklist: document sizes are small, relative-time wording is limited to intentional `latest.md` filenames, and this workspace is not a git repository.
- Verified the FRBSF proxy funds rate official page on 2026-07-06: it describes weekly and monthly series, says the measure maps broad financial conditions into a federal-funds-rate-equivalent stance, and notes weekly data is typically updated on the first or second business day for the previous week.
- Updated Codex app automation `automation-2` to include FRBSF Proxy Funds Rate, EFFR, the Proxy-EFFR gap, weekly change, and interpretation rules in the daily monitor prompt.
- For the 2026-07-06 daily monitor run, verified that the report was not skipped: NYSE listed July 3, 2026 as the Independence Day observed closure, while July 6 was not a listed closure. Generated `output/macro-daily/2026-07-06.md` and mirrored it to `output/macro-daily/latest.md`.
- Pulled latest available FRED values for EFFR, SOFR, IORB, Treasury yields, 10Y TIPS, breakevens, credit spreads, VIX, Fed balance sheet, TGA, RRP, labor, and inflation series. Verified FRBSF proxy CSV through the official chart-data link and used 2026-06-26 proxy funds rate 4.57 versus EFFR 3.63.
- Noted data-source limitations for the run: FRED reads failed for `DTWEXBGS`, `DCOILWTICO`, and `CPIAUCSL`; Yahoo API returned 401; Stooq quote pulls were too slow/empty. The report marks these items as pending next-run verification instead of inventing values.
- Updated Codex app automation `automation-2` on 2026-07-07: name changed to `每周两次宏观指标与商品交易监控`, RRULE changed to `DTSTART;TZID=Asia/Shanghai:20260708T180000` plus `RRULE:FREQ=WEEKLY;BYDAY=WE,SU`, and prompt changed to compare latest values with the previous automation report or prior available value instead of forcing daily changes.
- Verified the updated automation TOML after the 2026-07-07 edit and confirmed model, local execution environment, cwd, and active status were preserved.
- For the 2026-07-09 semiweekly monitor run, verified it should not skip: July 9 was not a weekend, the NYSE/ICE holiday calendar only listed July 3 as the Independence Day observed closure, and China's official 2026 holiday schedule did not list July 9 as a statutory holiday.
- Pulled FRED CSV values successfully for EFFR, SOFR, IORB, Treasury yields, 10Y TIPS, breakevens, credit spreads, VIX, liquidity proxies, JOLTS, WTI/Brent, and broad dollar. Downloaded the FRBSF chart CSV directly and used the 2026-07-03 weekly proxy funds rate of 4.52 versus EFFR 3.63.
- Used EIA WPSR snippets for the week ending 2026-07-03: crude stocks +3.0mn bbl to 411.4mn, gasoline -1.9mn bbl to 212.1mn, and distillates -5.0mn bbl. Used BLS/ADP/JOLTS as unchanged monthly context.
- Market quote limitations in the 2026-07-09 run: Yahoo Finance API and Stooq CSV did not reliably return full 2026-07-08 ETF histories. The report therefore used 2026-07-07 closes/NAVs and 2026-07-08 intraday snippets only for relative-performance context, explicitly noting this limitation.
- For the 2026-07-13 semiweekly monitor run, did not skip despite the U.S. weekend timing because 2026-07-10 U.S. market closes and 2026-07-09/10 FRED data were available. The China 2026 holiday schedule did not list July 13 as a statutory holiday.
- Pulled FRED CSV values for EFFR, SOFR, IORB, Treasury yields, TIPS, breakevens, credit spreads, VIX, TGA, RRP, Fed balance sheet, claims, JOLTS, WTI/Brent, and broad dollar. Downloaded FRBSF chart CSV again; the latest proxy funds rate remained 4.52 for 2026-07-03, so the report marks it as stale.
- Main 2026-07-13 run conclusion: 10Y TIPS rose to 2.31 and 30Y Treasury rose to 5.05, pressuring gold/silver; SOFR-IORB fell to -12bp and TGA fell by about $106bn, so liquidity was not the source of stress; SMH/QQQ and CRWV/NBIS repaired, reducing the gold-versus-AI opportunity-cost signal.
- Market quote limitations in the 2026-07-13 run: FRED WTI/Brent and broad-dollar series lagged; CME FedWatch was kept as an entry/threshold rather than a precise probability because no stable machine-readable value was obtained.
- For the 2026-07-14 dollar-liquidity update, read the user's one-page liquidity map and weekly template, then added the six-dimensional scored monitor, explicit stale-data rule, and market-validation gate. Historical reports were deliberately left unchanged; the new module applies from the next automation run.
- For the 2026-07-16 run, did not skip: the delayed 02:01 Asia/Shanghai heartbeat still had new U.S. CPI/PPI, EIA release, market, and FRED updates. Generated the first six-dimensional report and mirrored it to `latest.md`; FRED provided rates, liquidity, credit, reserves, oil, and broad-dollar values, while H.8 loans timed out and EIA inventory details were not reliably extracted.

## Verification On 2026-08-11

- `npm.cmd test` passed all 5 build, data-contract, cadence, synchronization, semantic-sync, and rendered-page checks.
- Scoped ESLint passed for `site/scripts/update-daily-data.mjs` and `site/tests/rendered-html.test.mjs`.
- The semantic test reproduced the stale narrative mismatch before the generator and current snapshot were corrected.

## Next Steps

- Daily runs should watch for source-symbol or contract-roll changes, especially Yahoo's front SR3 contract and LME tin's delayed table. A failed source must retain or mark the prior value as stale rather than convert it to zero.
- Future twice-weekly runs should retry machine-readable CME FedWatch, EIA inventory, WGC ETF/central-bank, and AI capex/equity-rotation sources before finalizing directional calls.
- Future twice-weekly runs should include FRBSF Proxy Funds Rate versus EFFR when the FRBSF data page or downloadable data is readable; if not updated, report the latest available week and the stale-data risk rather than treating it as fresh run data.
- Add a small data-pull script only if this twice-weekly automation becomes recurring enough to justify code; for now, keep it documentation-first and avoid speculative infrastructure.
- If this framework is later turned into a dashboard, add indicators for US-EUR, US-JPY, and US-GBP real-rate spreads, plus a composite relative-real-rate index.
- Consider a Pine script that computes synthetic real yields and relative real-rate spreads directly in TradingView.
- Consider a lightweight GIORI-style notebook or script that fits gold with visible variables, stores the residual, and compares it with GPR, EPU, WGC official buying, and IMF COFER USD share.
