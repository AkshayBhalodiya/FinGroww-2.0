# Implementation plans (F1)

Source: `docs/fingroww-integration-plan.md`, with decisions in its section 8a. Run the phases in order. Each plan lists its own dependencies.

| # | Plan | Scope | Depends on | Runs on |
|---|---|---|---|---|
| 1 | [phase1-paper-ledger-and-data-labels](2026-12-26-phase1-paper-ledger-and-data-labels.md) | Paper ledger invariants, provider interface, dev-only Yahoo, labels | — | Local now |
| 2 | [phase2-eod-features](2026-12-26-phase2-eod-features.md) | Daily bars, EOD screener, daily levels, daily risk limits, relabelled synthetic data | Phase 1 (Tasks 1, 2) | Local now |
| 3 | [phase3-account-and-admin](2026-12-26-phase3-account-and-admin.md) | Production secret guard, webhook hardening, TOTP MFA, deletion grace period, approvals, feature flags | — (can run in parallel with 1 and 2) | Local now |
| 4 | [phase4-intraday-strategy](2026-12-26-phase4-intraday-strategy.md) | Confluence, 100-point scorer, golden zone, auto-entry/exit (paper), risk supervisor | Phases 1, 2, 3 (Task 6) | Local only until a licensed intraday source is approved |
| 5 | [phase5-paper-depth-and-account-support](2026-12-26-phase5-paper-depth-and-account-support.md) | Manual close, trades CSV export, paper snapshot on stream subscribe, login history and session revoke, support tickets | Phases 1, 3 | Local now |

## Data mode (current)

Free sources only, local use: Yahoo for intraday and quotes (`DEVELOPMENT`), NSE bhavcopy for daily bars (`DEVELOPMENT` / `HISTORICAL`). Live (TrueData, `LICENSED`) is built but off until the licence is signed. Production uses neither free source.

## Open items that block parts of these plans

| Item | Blocks | Owner |
|---|---|---|
| TrueData API access approval and redistribution/display licence (the cheap Velocity plans do not include the API; API price is by quote) | Live quotes and intraday bars in production (Phase 2 Task 2B, Phase 4) | Product |
| NSE holiday list for 2026 | Phase 4 Task 5 (session calendar); job runs with warning until provided | Product |
| Option data source | Phase 4 options component (scorer reports out of 90 until then) | Product |
| Fundamentals source | Phase 2 fundamental presets (shown as unavailable) | Product |

## Corrections found while planning

- `users.controller` already has data export and deletion request. Phase 3 completes them; it does not create them.
- Option chain and scanner values were labelled `DELAYED` while they are synthetic. Phase 2 Task 1 fixes the labels.
- Webhook duplicate check is race-prone; the `webhook-event` schema has a unique `eventId`, so the fix is to handle the duplicate-key error (Phase 3 Task 2).
- JWT and webhook secrets fall back to committed dev strings in production (Phase 3 Task 1).
