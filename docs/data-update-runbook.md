# Website Data Update Runbook

## Source Registry

The machine-readable catalog is `config/data-sources.json`. It records each website field, provider, series or symbol, frequency, source URL, check interval, and special retrieval rule. The latest execution audit is `config/update-state.json`.

| Frequency | Typical sources | Automatic check rule |
| --- | --- | --- |
| Trading-day daily | Equity indexes, commodity futures, FX, live 2Y/10Y yields, 3M SOFR future, MOVE | Check after each trading session; retain the latest close on holidays |
| Daily | Treasury CMT yields, TIPS, 10Y term premium, Fed repo usage, breakeven, SOFR/IORB, VIX, HY/CCC/BBB OAS, CCC-BBB OAS, WTI, ON RRP | Check at least every 16 hours; derive CCC-BBB only from same-date observations |
| Weekly | Fed balance sheet, reserves, TGA, FRBSF proxy funds rate, EIA U.S. retail diesel price | Check every 72 hours; an observation up to 10 days old can still be normal weekly data |
| Monthly | ISM, global manufacturing PMI, payrolls, unemployment/Sahm, JOLTS, CPI, PCE, TIC | Check the official release calendar weekly; never advance the period before publication |
| Quarterly | Treasury QRA/TBAC issuance guidance | Check the official release calendar weekly; event notices such as buyback changes keep their own release date |
| Event-driven | FOMC/Investing.com, GDPNow, 10Y/30Y auction results | Check after the event; the auction feed does not contain the pre-auction when-issued yield, so tail is not estimated |
| Quarterly | Official GDP and related national accounts | Check the official release calendar weekly |
| Event-driven | GDPNow and Investing.com FOMC meeting odds | Check every 16 hours and on event days; preserve the prior timestamp when the API fails validation |

## Commands

Run from the repository root:

```powershell
npm.cmd run update:data
npm.cmd run update:all
npm.cmd run update:daily
npm.cmd run update:weekly
npm.cmd run update:monthly
```

`update:data` is the normal entry point. It compares the current time with `update-state.json` and selects only due frequencies. `update:all` forces a full source check. The other commands are explicit overrides.

## Data Integrity Rules

- `asOf` is the website build/check time. `dataDate` is the provider's observation or release date. They are not interchangeable.
- Live screen quotes and official closes are different layers. A Futu/TradingView screen snapshot may update the top-level market monitor only when it has an explicit timestamp and has not expired; historical rate charts continue to use official Treasury closes.
- Nominal 2Y/10Y/30Y CMT and 10Y real CMT use the U.S. Treasury XML feed first, with FRED only as a fallback. VIX uses the Cboe daily close first.
- Do not combine a Futu on-the-run Treasury yield with the previous U.S. Treasury CMT close when calculating a change. Preserve the change and comparison value from the same screen source.
- A source check with no new publication does not change `dataDate`.
- Daily and weekly fields use different freshness windows.
- A feed returning an older observation cannot roll a newer saved value backward.
- Missing, stale, blocked, or browser-verified sources remain explicitly labeled; they never become zero.
- When MOVE returns only one new row, merge it into the retained trend instead of replacing the history. Monthly releases require an official release or official-series check before their period and release date are advanced.
- `config/market-snapshot.local.json` is an optional, expiring local screen snapshot. Expired records are ignored automatically; they are never rolled forward as current data.


## Corrected execution semantics

Unimplemented monthly/quarterly official checks use manual_verification_required. lastAttemptAt and lastSuccessAt are separate; failed/partial attempts retry after one hour, manual work after one day. Child scripts return structured UPDATE_RESULT status. archive-snapshot.mjs appends the current retained snapshot without overwriting historical dates. generatedAt, checkedAt and per-field dataDate are distinct. Tests: tests/data-integrity.test.mjs.


## Investing FOMC source

The target-rate distribution is cumulative to each decision date, not a single-meeting change probability. The updater retains the original range probabilities, previous-day/week columns and source EDT/EST timestamp converted to UTC. Missing cells remain null; no renormalization. Invalid totals, duplicate meetings, old/future timestamps and fetch errors fail closed with a visible failure status. Keep the first three upcoming meetings; config/fed-meetings.json is legacy and no longer drives this adapter.

Default retrieval attempts the public page; this environment returned HTTP 403 on 2026-09-14, so unattended operation is NOT verified. A verified visible-text export can be supplied via INVESTING_FED_FILE when running update:monthly. Do not circumvent access controls. Confirm provider permission before public redistribution or production automated collection. Parsing a successful public HTML response must be validated in the execution environment before claiming automation is ready.

The initial replacement snapshot is a manual transcription of the three visible Investing tables, source timestamp 2026-09-12T04:35:00Z; it does not update other macro observations or the global asOf timestamp. Rebuild and publish are still required for any later update.
