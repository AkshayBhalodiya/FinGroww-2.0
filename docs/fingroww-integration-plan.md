# FinGroww → AI Trading Platform (F1): Integration Plan

Written for: product owner review before any code is changed. Status: **draft, not approved**.

## 1. Purpose

FinGroww-Trading (the original project) has a large set of working features. The current project (F1) is a clean rebuild: NestJS API, Expo mobile app, Next.js web, shared types. This document lists every FinGroww feature that should be carried into F1, the logic it implements, where it lives in each project today, and the order to build it in.

It does **not** copy code. Each item is a spec to be re-implemented in F1's architecture and tested under F1's rules (see section 3).

## 2. The two projects at a glance

| Area | FinGroww-Trading (original) | F1 (current) |
|---|---|---|
| Backend | Python Flask (`fingroww_market_server.py`, `backend/`, `routes/`, `agents/`, `paper_engine/`) | NestJS modular monolith (`apps/api/src/*`) |
| Frontend | Static HTML/JS pages (~30 pages, including the dashboard and admin console) | Expo mobile (`apps/mobile`) and Next.js web (`apps/web`) |
| Database | MongoDB with SQLite fallback (`data/paper_trading.db`, JSON datastore) | MongoDB (Mongoose schemas), Redis, BullMQ worker |
| Auth | JWT + refresh rotation, email OTP, Google sign-in, TOTP MFA, recovery codes, RBAC roles | JWT + refresh with reuse detection, OTP register/verify, sessions list |
| Market data | NSE unofficial endpoints, Groww, Yahoo (see §3 risks) | Synthetic fixtures for candles; Yahoo only in non-production (licence gate) |
| Paper trading | Multi-profile engine, auto-entry engine, SSE stream, manual orders, charges, leaderboard | Paper accounts and orders, idempotent `clientOrderId`, stale-feed rejection |
| Strategy | Master Confluence oscillator, 100-point MTF scorer, breakout/Fibonacci/ORB/PDH-PDL filters | Deterministic breakout strategy per blueprint §6 |
| AI agents | 12-agent orchestrator + Chief Risk Supervisor + footprint engine | Not present (assistant module scaffold only) |
| Admin | Users, sessions, roles (maker-checker), approvals, coupons, plans, tickets, broadcasts, feature flags, holidays, audit logs | Admin module (basic) |
| Billing | Plans, checkout, webhook signature, coupons, access requests | Razorpay scaffold in subscriptions module |

## 3. Ground rules for the integration (from F1's own blueprint)

These come from `docs/blueprint-v2-implementation.md` and `docs/architecture.md`. Every integrated feature must follow them.

1. **No live data without licence.** F1 does not enable live NSE/Yahoo data until data rights are approved. FinGroww's NSE-website and Yahoo feeds are therefore **not** to be ported as live sources. Strategy logic can be ported; the data provider is pluggable.
2. **Label every data source.** Synthetic, delayed, illustrative and live data must be shown as such in API responses and UI (`SIMULATED`, `DELAYED`, `STALE`, etc.).
3. **Never fabricate scores, ratings or flows.** If a data source is missing, return `available: false` with a reason. (FinGroww already does this for fundamentals and FII/DII in `fingroww_skills_engine.py`; keep that behaviour.)
4. **Paper accounting invariants** (blueprint §7): atomic fill + order + cash + position updates, no negative cash, no shorts, unique `accountId + clientOrderId`, sells cannot exceed holdings, stale quotes rejected.
5. **Live broker execution stays disabled** until separately approved.
6. **Tested contracts are authoritative.** Port behaviour with tests (F1 uses Jest in `apps/api`).
7. **Market data, free sources only for now (decision §8a-8, revised):**
   - **Intraday and quotes:** Yahoo dev adapter, labelled `DEVELOPMENT` (never `LIVE`). Unofficial and unlicensed; local use only.
   - **Daily bars:** NSE end-of-day bhavcopy (CM and F&O), labelled `HISTORICAL`. Local use only; NSE's website terms restrict automated collection, so automated download is not cleared for production.
   - **Live:** the target, built behind the `LIVE_MARKET_DATA` setting (default off). It needs the TrueData licence (§8a item 1). Production cannot enable it without a licence record.
   - Neither free source is used in production.

## 4. Feature inventory

Status key: **Missing** = no equivalent module in F1 found; **Partial** = related module exists but the logic is not the same; **Have** = equivalent exists.

### 4.1 Market and charts

| # | Feature | FinGroww source | F1 status | Integrate? |
|---|---|---|---|---|
| M1 | Interactive candlestick chart with 1m/5m/15m/1H/1D, pan, zoom, crosshair HUD | `fingroww_trading_intelligence_NSE.html`, `static/js/lightweight-charts.standalone.production.js` | Partial (`apps/web/src/components/ui/LiveChart.tsx`, mobile `MobileCharts.tsx`) | Yes, compare and extend |
| M2 | Market overview: indices, ticker, gainers/losers, most active | `fingroww_market_server.py` (`/api/market/all`, `/api/market/movers`), `js/components/market-overview.js` | Have (`market-overview` module, `HomeSummary`) | Verify fields match |
| M3 | Market status (NSE open/closed, holidays, IST session) | `/api/market-status`, `get_nse_market_status()` | Partial | Yes |
| M4 | Market holidays list (admin-managed) | `backend/services/trading_control_service.py` (`add_holiday`, `is_market_holiday`) | Missing | Yes |
| M5 | Stock analysis page: trend, levels, intraday plan, "what could go wrong" | `stock.html` | Partial (stock detail, `instruments`) | Yes |
| M6 | Support and resistance levels | `/api/quote`, `stock.html` | Partial | Yes |
| M7 | Market pulse: regime, breadth, sector heatmap, option positioning | `market-pulse.html`, `js/components/market-overview.js` | Partial (`market-overview` has no heatmap) | Yes, after data licence |

### 4.2 Scanners and screeners

| # | Feature | FinGroww source | F1 status | Integrate? |
|---|---|---|---|---|
| S1 | Stock screener with live filters | `screener.html`, `/api/symbols/search` | Have (`screeners` web page, `scanners` module) | Compare presets |
| S2 | Stock radar scanner (setup categories) | `trades.html`, `IndianMarketScanner` in `fingroww_skills_engine.py` | Partial (`preset-screeners.ts`) | Yes |
| S3 | Today's options radar with 15m Golden Zone signals | `today-options.html`, `js/options-analytics.js` | Partial (`options` module) | Yes |
| S4 | Confluence radar: "Possible trade setups" + signal performance audit | `trades.html`, `/api/trade-outcomes`, `/api/signals` | Partial (`setups`, `results`) | Yes |

### 4.3 Strategy and signal engines (core logic)

| # | Feature | FinGroww source | F1 status | Integrate? |
|---|---|---|---|---|
| G1 | Master Confluence Oscillator (-100..+100) | `fingroww_trading_intelligence_NSE.html` (Supertrend, session VWAP, EMA 21/50, Wilder RSI 14, ADX 14, volume expansion) | Missing | **Yes, P1** |
| G2 | 100-point multi-timeframe scorer | `agents/mtf_quant_engine.py` (`evaluate_100pt_mtf_setup`) | Missing | **Yes, P1** |
| G3 | Breakout / ORB / PDH-PDL sweep filters | `agents/quant_filters.py` (`evaluate_pdh_pdl_orb_sweep`) | Missing | Yes, P2 |
| G4 | 1H higher-timeframe alignment (EMA 21 vs 50) | `agents/quant_filters.py` (`evaluate_htf_alignment`), `backend/services/intelligence_service.py` | Missing | Yes, P1 (used by G2) |
| G5 | Option OI / PCR / IV crush guard | `agents/quant_filters.py` (`evaluate_option_oi_iv_guard`) | Missing | Yes, P2 (needs option data licence) |
| G6 | Footprint (bid/ask stacked imbalance) engine | `agents/footprint_engine.py` | Missing | Defer: needs tick data |
| G7 | Options analytics: RSI, VWAP, EMA, volume, Supertrend, CPR checks; Fibonacci 0.5–0.618 golden zone; bar-by-bar state WAIT/BUY/IN_PROCESS/COMPLETED/CANCELLED; historical hit-rate with minimum sample size | `js/options-analytics.js`, `tests/options_analytics.test.js` | Partial (`options` module) | **Yes, P1** (port the JS logic to TypeScript; keep its tests) |
| G8 | Breakout strategy (blueprint §6) | F1 `strategy/breakout-strategy.service.ts` | Have | Reference only |

### 4.4 Automated paper trading

| # | Feature | FinGroww source | F1 status | Integrate? |
|---|---|---|---|---|
| P1 | Multi-profile paper accounts with capital, style, archive, reset | `backend/services/paper_v2_service.py`, `routes/paper_routes.py` | Have (`paper-trading` module) | Compare |
| P2 | Auto-entry engine with session gating (weekdays 09:15–15:30 IST, fresh quote, closed candles) | `fingroww_paper_engine.py`, `paper_engine/session.py` (`_entry_allowed`, line ~300) | Partial | **Yes, P1** |
| P3 | Exit engine: target, stop, breakeven stop, trailing stop, time-based exit, 15:15 IST square-off, option expiry exit | `paper_engine/session.py` (lines ~1219–1640) | Missing | **Yes, P1** |
| P4 | Daily drawdown circuit breaker and "stop new trades" session state | `paper_engine/session.py` (`max_daily_drawdown_pct`), `agents/risk_supervisor.py` | Missing | **Yes, P1** |
| P5 | Charges model (brokerage, STT, exchange, SEBI, stamp duty, GST, DP) | `paper_engine/costs.py` | Partial (F1 uses flat ₹20 + 0.03%) | **Yes, P1**, see §5 |
| P6 | Slippage model | `paper_engine/costs.py` (`apply_slippage`) | Partial (F1 uses 5 bps) | Yes, P2 |
| P7 | Live SSE stream of session state | `/api/paper/stream`, `cache_manager.py` (`SessionStreamHub`) | Missing | Yes, P2 (use Nest WebSocket gateway, already present in F1) |
| P8 | Manual close, modify SL/target, modify order | `/api/paper/position/*`, `/api/paper/order/modify` | Partial | Yes, P2 |
| P9 | Leaderboard with hide/disqualify moderation | `/api/paper/leaderboard`, `trading_control_service.py` | Missing | Yes, P3 |
| P10 | Paper analytics, walk-forward, regime report | `paper_engine/engine.py` (`walk_forward_report`, `regime_report`, `_cagr_pct`) | Partial (`backtesting` module) | Yes, P2 |
| P11 | CSV export of trades | `/api/paper/export/trades.csv` | Missing | Yes, P2 |
| P12 | Telegram alerts for paper events | `paper_engine` (`send_telegram_alert`) | Missing | Yes, P3 |

### 4.5 AI agents and risk governance

| # | Feature | FinGroww source | F1 status | Integrate? |
|---|---|---|---|---|
| A1 | Agent orchestrator with event bus | `agents/orchestrator_12.py`, `agents/event_bus.py`, `agents/swarm_orchestrator.py` | Missing | Defer; needs G1/G2 first |
| A2 | Risk Manager with final veto and kill switch | `agents/decision_execution_agents.py` (`RiskManagerAgent`), `agents/risk_supervisor.py` | Missing | **Yes, P1** (rules only, no agent framework) |
| A3 | Position guardian (monitors open positions) | `agents/position_guardian.py` | Missing | Yes, P2 |
| A4 | Execution sniper (limit-order timing) | `agents/execution_sniper.py` | Missing | Defer |
| A5 | Global limits: kill switch, min score, max exposure %, max positions | `backend/services/trading_control_service.py` (`LIMIT_DEFAULTS`) | Missing | **Yes, P1** |
| A6 | Maker-checker approvals for risky admin changes | `trading_control_service.py` (`create_approval`, `review_approval`) | Missing | **Yes, P2** |
| A7 | Circuit breaker and anti-revenge cooldown (2 consecutive stop-losses → 45 min) | `agents/risk_supervisor.py` | Missing | **Yes, P1** |
| A8 | Intraday risk gate: window 09:15–15:15, daily loss limit, max trades/day, RR ≥ 1.5 | `fingroww_skills_engine.py` (`IndianRiskSupervisor.check_order`) | Partial (F1 has `risk` module) | **Yes, P1** |
| A9 | 11-skill suite: scanner, news, entry timer, exit planner, time-machine, budget, risk, broker ticket, alerts, analyst, institutional | `fingroww_skills_engine.py`, `skills_reference/` | Partial | Yes, P2, one skill at a time (see §5) |

### 4.6 Journal, coach, portfolio

| # | Feature | FinGroww source | F1 status | Integrate? |
|---|---|---|---|---|
| J1 | Trade journal with tags, thesis, plan, feedback | `backend/services/journal_service.py`, `journal.html` | Have (`journal`, `coach`) | Compare fields |
| J2 | Auto feedback on journal entries | `journal_service._generate_entry_feedback` | Partial | Yes, P3 |
| J3 | AI coach insights from journal | `journal_service.get_ai_coach_insights` | Partial (`coach` module) | Yes, P3 |
| J4 | Portfolio intelligence: sector exposure, correlated positions, concentration | `portfolio.html` | Partial (`portfolio` service, `portfolio-health`) | Yes, P2 |
| J5 | Saved signals and watchlists with live quotes | `dashboard_service.py` | Have (`watchlists`) | Compare |
| J6 | Notifications inbox | `dashboard_service.get_notifications` | Have (`alerts`) | Compare |

### 4.7 Account, admin and billing

| # | Feature | FinGroww source | F1 status | Integrate? |
|---|---|---|---|---|
| U1 | TOTP MFA with recovery codes | `backend/services/mfa_service.py` | Missing | **Yes, P1** |
| U2 | Google sign-in | `auth_service.google_auth` | Missing | Yes, P2 |
| U3 | Password reset and email verification | `auth_service.py`, `email_service.py` | Partial | Verify |
| U4 | Login history and session revocation | `auth_service.get_login_history`, `revoke_session` | Partial (sessions list exists) | Yes, P2 |
| U5 | Export my data and delete account | `auth_service.export_my_data`, `delete_account` | Missing | **Yes, P1** (privacy requirement) |
| U6 | RBAC roles with custom permissions | `role_service.py`, `routes/admin_v2_routes.py` | Partial (`users` module has roles) | Yes, P2 |
| U7 | Admin user directory, bulk actions, CSV export | `admin_service.py` | Partial | Yes, P2 |
| U8 | Support tickets (user + admin desk) | `admin_service.py` (`create_support_ticket`, `admin_reply_ticket`) | Missing | Yes, P2 |
| U9 | Broadcasts and site announcements | `admin_service.py` (`send_admin_broadcast`) | Partial (`broadcast` mention) | Yes, P3 |
| U10 | Feature flags | `admin_service.py` (`create_feature_flag`, `toggle_feature_flag`) | Missing | Yes, P2 |
| U11 | Audit log of admin actions | `audit_log` in `auth_service.record_audit_log` | Partial (`audit` module, outbox) | Verify coverage |
| U12 | Plans, coupons, access requests, grants with expiry | `grants_service.py`, `billing_service.py` | Partial (`subscriptions` module) | Yes, P3 |
| U13 | Webhook signature verification and idempotent payment processing | `billing_service.verify_webhook_signature`, `process_payment_webhook` | Partial (`webhook-event` schema exists) | Verify, P1 |
| U14 | Academy courses with progress | `academy_service.py` | Have (`academy`) | Compare content |

## 5. Discrepancies and risks found in FinGroww (do not copy as-is)

These were found while reading the source. Each one must be fixed or dropped in F1.

1. **Two charge models disagree.** `paper_engine/costs.py` uses 0.03% brokerage (max ₹20) with a full statutory breakdown and DP charges. `backend/services/paper_v2_service.py` uses flat ₹20 brokerage plus STT/exchange/GST and adds 3 bps slippage. **F1 action:** pick one model (recommend `costs.py`, but reconcile the buy/sell rules first) and write golden tests.
2. **News is a hard-coded catalogue.** `IndianMarketNews.HEADLINES_CATALOG` in `fingroww_skills_engine.py` holds fixed headlines with BULLISH/BEARISH tags. **F1 action:** do not port. Use the licensed news source only; the news module already exists in F1 and should stay the source of truth.
3. **Skill suite uses default prices.** `get_full_11_skill_suite` falls back to hard-coded `default_price` values when no live price is given. It also passes a hard-coded `daily_pnl=+1200` into the risk check. **F1 action:** require a live price or return `available: false`.
4. **Time-machine verdict is a random simulation.** `IndianTimeMachine` runs Monte Carlo with `random.gauss` and then presents a "verdict". **F1 action:** label it as a simulation or drop the verdict wording.
5. **Unofficial NSE endpoints.** `fingroww_market_server.py` calls NSE website endpoints (`nse_get`, `init_nse`), Groww and Yahoo. NSE's website terms prohibit automated collection (see the separate licence research). **F1 action:** no port of these fetchers. Use a licensed vendor behind an adapter.
6. **Profile names are not access control.** README says paper profiles are isolated by name, not authenticated. **F1 action:** paper accounts must be tied to the authenticated user ID (F1 already does this).
7. **SQLite / JSON fallback storage.** Local `data/paper_trading.db` and `paper_datastore.json` are fallbacks. **F1 action:** MongoDB only, with migrations.
8. **Secrets in project files.** FinGroww's folder holds a `.env` file. Its values must never be copied into F1 or into docs. Check whether any of its secrets were ever pushed to git history, and rotate them if so. (This review did not open the `.env` file.)
9. **Strategy claims need verification.** Pages say "verified backtest", "win-rate audit" and "accuracy". Those depend on the illustrative or live feeds above. **F1 action:** no accuracy claims in UI until a reproducible backtest on licensed data exists (matches F1 blueprint §13 Strategy QA).
10. **Duplicate and dead code.** Multiple versions of the same files exist (`FinGroww_Trading_Intelligence_v5.pine`, `_Strategy_v6.pine`, `_Strategy_v7.pine`, and two overlapping strategy/options HTML pages). Ignore older versions when porting.

## 6. Proposed build order

Priorities follow F1's blueprint gap list (§16): financial integrity first, then deterministic strategy, then operations.

> **Note (decision §8a-8, revised to live):** Live features are built against a provider interface. Locally they run on Yahoo dev data (`DEVELOPMENT`). Production live use waits for the TrueData licence (§8a item 1).

### P0 — before any FinGroww logic (safety foundation)
- Paper ledger invariants (blueprint §7), including transactions and unique fill keys. Required before auto-trading can exist.
- Single charge model with golden tests (item P5, §5.1).
- Data-source adapter interface with `LIVE / DELAYED / STALE / SIMULATED` labels.
- TrueData adapter (REST and WebSocket, per TrueData's API). Live prices stay off until the licence is signed and approved in §3 rule 1.

### P1 — core value
1. Confluence oscillator (G1) and 100-point MTF scorer (G2), with the 1H HTF filter (G4).
2. Options analytics checks and golden-zone state machine (G7), porting `options-analytics.js` and its test.
3. Risk gate (A8), circuit breaker and cooldown (A7), global kill switch and limits (A2, A5).
4. Auto-entry rules (P2) and exit engine (P3), running in paper mode only.
5. Daily drawdown breaker and stop-new-trades state (P4).
6. Account and privacy: TOTP MFA (U1), data export and account deletion (U5), webhook idempotency check (U13).

### P2 — depth
- Live SSE/WebSocket session stream (P7), manual close and modify (P8), CSV export (P11), paper analytics and walk-forward (P10).
- Maker-checker approvals (A6), feature flags (U10), support tickets (U8), RBAC editor (U6), admin user bulk actions (U7).
- Portfolio intelligence (J4), position guardian (A3), breakout/ORB/PDH-PDL filters (G3), OI/IV guard (G5, after option data licence).
- Google sign-in (U2), login history (U4), holidays (M4), market status (M3).

### P3 — nice to have
- Leaderboard (P9), Telegram alerts (P12), journal feedback and coach (J2, J3), broadcasts (U9), coupons and grants (U12), academy content (U14), 11-skill suite pieces that pass §5 checks (A9).

### Not planned
- Footprint engine (G6) — requires tick data.
- Execution sniper (A4) and full 12-agent swarm (A1) — revisit after P1 is stable.
- Live broker order routing — blocked by F1 blueprint §1 gate.

## 7. Acceptance criteria (per feature)

Each item is done when:
1. The logic is re-implemented in F1 (not copied) with a short spec comment and a reference to the FinGroww source file.
2. Unit tests cover the rules, including edge cases from the FinGroww test files where they exist (e.g. `tests/options_analytics.test.js`, `tests/test_quant_100pt_engine.py`, `tests/test_entry_rules.py`, `tests/test_trading_controls.py`, `tests/test_mfa.py`, `tests/test_trade_outcomes_honest.py`).
3. The API response labels its data source and freshness.
4. The UI shows the same label; no feature presents simulated data as live.
5. Paper-only: no path reaches a broker.

## 8. Open questions (answered, see 8a)

1. **Data licence.** Which provider (for example TrueData or Global Datafeeds, mentioned in the separate research) will F1 use? Until that is chosen, P1 items can run on the existing synthetic/delayed adapter, but they will not show real prices.
2. **Scope of paper trading.** Should auto-entry (P2, P3) be part of the first release, or only manual paper orders?
3. **Charges model.** Do you want the statutory breakdown in `costs.py` (more accurate, more code) or the flat model already in F1?
4. **Agents.** Do you want the 12-agent framework at all, or only its rules (risk gate, kill switch, scoring)? This document assumes rules only.
5. **Admin scope.** Are maker-checker approvals and feature flags needed for launch, or after?
6. **Billing.** Keep F1's Razorpay scaffold, or port FinGroww's grants/coupons flow first?
7. **Branding.** Feature names such as "Confluence Radar" and "Golden Zone" are FinGroww's. Keep them in F1, or use neutral names?

### 8a. Decisions (from review)

| # | Question | Decision |
|---|---|---|
| 1 | Data licence / real prices | Show real prices. Vendor chosen: **TrueData**. A signed TrueData licence is required before any live price is shown. Licence status: not yet signed. |
| 2 | Auto-entry (P2, P3) in first release? | Yes. |
| 3 | Charges model | Keep F1's existing model (flat ₹20 + 0.03%). Statutory breakdown from `costs.py` is not adopted. |
| 4 | 12-agent framework? | No. Rules only: risk gate, kill switch, scoring. |
| 5 | Maker-checker approvals and feature flags for launch? | Yes, needed for launch. Moved to P1. |
| 6 | Billing | Keep F1's Razorpay scaffold. |
| 7 | Feature names | Keep FinGroww's names (Confluence Radar, Golden Zone, etc.). |
| 8 | Data sources | Free sources only, for now. Intraday and quotes: Yahoo (local, `DEVELOPMENT`). Daily bars: NSE bhavcopy (local, `HISTORICAL`). Live (TrueData) is built but off until the licence is signed. Production uses neither free source. Revisit later (see §3 rule 7). |

Impact on the plan:
- P0 adds: licensed market-data vendor adapter (needed for item 1).
- P1 adds: maker-checker approvals (A6) and feature flags (U10).
- P5 (charges): F1's model is used; no golden tests against `costs.py`.
- A1 (12-agent framework) stays deferred; A2, A5, A7, A8 are rules-only.
- **Live features (blocked for production until the TrueData licence is signed; built and tested locally on Yahoo dev data, labelled `DEVELOPMENT`):** G1 and G2 (15m and 5m inputs), G7 (15m golden zone), P2 (auto-entry), P3 (intraday SL/target/square-off), P4 (intraday drawdown), P7 (live stream), A3 (position guardian), A8 intraday window checks, M1 intraday timeframes, M2 and M7 live index and heatmap, S3 and S4 live radar.
- **Not live-dependent (can ship before the licence):** J1 to J6, U1 to U14, P1, P5, P6 (charges and slippage model), P10 (backtests on stored bars), P11 (CSV export), M5 and M6 (levels from stored bars), S1 and S2 (screeners on stored bars, labelled `HISTORICAL`), and the risk rules on daily loss and position limits.

## 9. How to review

- Check section 4 for any feature you want removed or moved.
- Check section 5 — if you disagree with any "do not copy" item, mark it.
- Answer section 8; the answers change P1 scope.
- Mark changes directly in this file, or tell me which items to change and I will update it.

No code has been changed for this document.
