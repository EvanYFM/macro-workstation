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
| Event-driven | FOMC/Polymarket, GDPNow, 10Y/30Y auction results | Check after the event; the auction feed does not contain the pre-auction when-issued yield, so tail is not estimated |
| Quarterly | Official GDP and related national accounts | Check the official release calendar weekly |
| Event-driven | GDPNow and Polymarket FOMC meeting odds | Check every 16 hours and on event days; preserve the prior timestamp when the API fails validation |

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
- FOMC cards use Polymarket's single-meeting contracts. `hikeProbability` is the raw 25bp plus 50bp-or-more increase odds for that meeting relative to the preceding decision; it is not a cumulative year-end path.
- Polymarket odds come from the Gamma API. The updater validates that increase, hold, and cut outcome prices reconcile within a narrow tolerance; small deviations from 100% can remain because the displayed contracts have bid-ask spreads. A failed request or failed reconciliation retains the prior timestamp and values.
- When MOVE returns only one new row, merge it into the retained trend instead of replacing the history. Monthly releases require an official release or official-series check before their period and release date are advanced.
- `config/market-snapshot.local.json` is an optional, expiring local screen snapshot. Expired records are ignored automatically; they are never rolled forward as current data.


## Corrected execution semantics

Unimplemented monthly/quarterly official checks use manual_verification_required. lastAttemptAt and lastSuccessAt are separate; failed/partial attempts retry after one hour, manual work after one day. Child scripts return structured UPDATE_RESULT status. archive-snapshot.mjs appends the current retained snapshot without overwriting historical dates. generatedAt, checkedAt and per-field dataDate are distinct. Tests: tests/data-integrity.test.mjs.
