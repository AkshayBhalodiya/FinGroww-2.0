# AI Trading Platform - Complete Blueprint V2 Implementation Guide

## 1. Document Basis

This document consolidates the complete 76-page `AI Trading Platform - Complete Functional Blueprint V2.0`.

Source:
- Functional specification: pages 1-38
- Prior Master Technical Blueprint V1.0: pages 39-62
- V1.1 implementation addendum: pages 63-76

The repository implementation and tested code are authoritative over illustrative PDF examples.

## 2. Product Definition

Build an AI-assisted research and paper-trading platform for web and mobile.

Core promises:
- Explainable, time-bound trade setups
- Deterministic calculations for levels, scores, quantity and risk
- AI used only to explain validated facts
- Cash-equity and paper-trading MVP
- Licensed or synthetic timestamped data
- No real broker execution
- No guaranteed returns or paid personalized recommendations

Beta scope:
- Identity and sessions
- Market overview
- Instruments and candles
- Watchlists
- AI trade desk
- Breakout setup lifecycle
- CapitalGuard
- Paper trading
- Trade journal
- In-app alerts
- Journal analytics
- Admin operations
- Web and mobile parity

Out of beta:
- Live broker orders
- Automated trading
- Shorting and leveraged options
- Advanced options
- Paid subscriptions
- Sector heatmaps
- Coaching and assistant
- News monetization
- Portfolio live brokerage data
- Broker integrations

## 3. Architecture

Use a modular NestJS monolith with:
- `apps/api`: REST and WebSocket
- `apps/web`: Next.js
- `apps/mobile`: React Native and Expo
- `apps/worker`: BullMQ ingestion and background jobs
- `packages/types`: shared contracts
- `packages/api-client`: typed HTTP client
- `packages/ui-tokens`: shared design tokens

MongoDB is the financial and domain data store. Redis is cache and queue infrastructure only.

### Ownership boundaries

| Module | Responsibility |
|---|---|
| Market | Normalize provider observations and publish timestamped snapshots |
| Instrument | Resolve canonical instrument identity |
| Candle | Store and return exchange-session-aware bars |
| Strategy | Evaluate immutable, versioned rules |
| Setup | Publish immutable setup versions |
| Risk | Calculate position size and exposure |
| Paper | Maintain virtual account, orders, fills and ledger |
| Journal | Store user trades and analytics |
| Alert | Define and trigger conditions |
| Admin | Operate providers, jobs and strategy publication |
| AI | Explain validated facts without overriding deterministic results |

## 4. API Standard

- Base path: `/api/v1`
- JSON
- UTC ISO timestamps
- Decimal prices and money as strings
- Stable instrument IDs
- Cursor pagination: default 25, maximum 100
- Authenticated ownership from the session
- `Idempotency-Key` for setup apply and paper order creation
- Request ID in every error response
- OpenAPI publication and generated client types

Canonical error envelope:

```json
{
  "error": {
    "code": "SETUP_EXPIRED",
    "message": "Setup is no longer active",
    "requestId": "req_demo",
    "details": []
  }
}
```

Status codes:
- `400`: invalid input
- `401`: unauthenticated
- `403`: forbidden
- `404`: resource not found
- `409`: conflict or duplicate key mismatch
- `422`: business rule rejection
- `429`: rate limit
- `503`: stale or unavailable data

## 5. The 30 Functional Modules

### 01 Market Dashboard - MVP

Shows:
- Index quote and previous close
- Change, day range and sparkline
- Market session status
- Source and timestamp
- Advances, declines and unchanged
- Breadth

Rules:
- Missing previous close means unavailable, not zero
- Market snapshot and breadth use consistent timestamps
- Feed outage freezes the last quote and labels it stale
- Closed session is distinct from stale feed

Acceptance:
- Known fixture produces exact change and breadth
- Closed and stale states are visually distinct

### 02 Market Summary AI - MVP

Produces a short factual briefing from market facts. If the model fails, use a deterministic summary.

Prohibited:
- Invented causes
- Unsupported numeric claims
- Directional conclusions from incomplete critical data

### 03 AI Trade Desk - MVP

Returns candidate setups with:
- Symbol and strategy
- Entry zone
- Stop and targets
- Timeframe
- R/R
- Rule score
- Validity
- Risk flags
- Evidence and timestamp

No Trade is returned for stale, missing, expired or risky inputs.

### 04 Setup Lifecycle - MVP

States:
- Detected
- Watch
- Confirmed
- Invalidated
- Expired
- Cancelled

Every transition records reason, timestamp, observed price and source. Atomic updates prevent duplicate transitions. Expired or invalidated setups cannot create paper orders.

### 05 Smart Stock Scanner - MVP basic

Presets:
- Volume spike
- Breakout
- Breakdown
- Momentum

Initial scans run against a fixed universe and closed bars. Missing history is unknown, not zero.

### 06 Stock Detail - MVP

Shows canonical instrument details, quote, OHLC, volume, previous close, sector, chart and related setups. Independent timestamps prevent mixing stale or incompatible observations.

### 07 Interactive Charts - MVP basic

Supports:
- Bounded candle ranges
- Candles and volume
- Crosshair
- Entry, stop and target overlays
- Timeframe switching

Adjusted and unadjusted values must be labeled.

### 08 Technical Analysis Engine - MVP basic

Initial indicators:
- EMA 20
- EMA 50
- VWAP
- Relative volume
- ATR

Later:
- RSI
- MACD
- ADX
- Bands

Every formula is versioned. Warm-up periods have no fabricated values.

### 09 Breakout and Breakdown Engine - MVP breakout

Rules:
- Resistance uses prior bars and excludes the current bar
- A closed candle must cross the level
- Volume threshold must be met
- Retest is tracked separately
- Bearish variant requires independent validation

No look-ahead is permitted.

### 10 Market Sentiment - Phase 2

Uses breadth, index trend, volatility and sector inputs. Missing required inputs return insufficient data.

### 11 Sector Analysis - Phase 2

Compares sector return against benchmark for the same window. Sector membership must come from licensed data.

### 12 Support and Resistance - MVP basic

Shows:
- Previous session high/low
- Opening range
- Later pivot and swing levels

Levels are reference points, not guaranteed reversals.

### 13 Options Chain - Phase 2

Requires licensed contracts and compatible snapshots. Provider and model Greeks are labeled separately.

### 14 Options Intelligence - Phase 2

Explains OI, PCR, IV and Greeks. Contract selection requires spread, volume, lot size, premium and underlying setup checks.

### 15 CapitalGuard - MVP

Inputs:
- Capital
- Risk percentage
- Available cash
- Entry
- Stop
- Lot size
- Daily loss
- Open positions

Cash-equity formula:

```text
riskBudget = capital * riskPercent / 100
unitRisk = abs(entry - stop)
riskQty = floor(riskBudget / unitRisk)
cashQty = floor(availableCash / entry)
quantity = floor(min(riskQty, cashQty) / lotSize) * lotSize
```

Reject invalid stop ordering, zero risk, insufficient cash and position limits.

### 16 Setup Scoring - MVP

Illustrative factors:
- Trend: 20
- Breakout: 25
- Volume: 20
- Momentum: 15
- Market alignment: 10
- R/R: 10

Bands:
- 80+: Candidate
- 65-79: Watch
- Below 65: Rejected

Hard gates override the score.

### 17 AI Explanation - MVP

The model receives only structured facts and validated numbers. It must return fact references and may only explain:
- Summary
- Evidence
- Conflicts
- Risks
- Invalidation
- Limitations

Fallback is deterministic rule-based text.

### 18 Smart Alerts - Phase 2

Supports price and setup conditions with:
- Cooldown
- Dedupe key
- Quiet hours
- Expiry
- Channel consent

Stale feeds pause evaluation.

### 19 Smart Watchlist - MVP

- Unique items per list
- User-owned records
- Capacity limits
- Cross-device persistence
- Idempotent duplicate add

### 20 Paper Trading - MVP

Supports virtual long-only cash-equity market and limit orders. States:

```text
NEW -> OPEN -> PARTIALLY_FILLED -> FILLED
OPEN/PARTIALLY_FILLED -> CANCELLED
INVALID -> REJECTED
```

No real broker order is created.

### 21 Trade Journal - MVP basic

Records:
- Instrument
- Side
- Entry and exit
- Quantity
- Fees
- Strategy
- Notes
- Mistake and emotion tags
- Attachments

Paper imports use stable references and cannot be imported twice.

### 22 Journal Analytics - MVP basic

Calculates:
- Net P&L
- Win rate
- Average win
- Average loss
- Expectancy
- Profit factor
- Maximum drawdown

Open trades are excluded from realized win rate.

### 23 AI Trading Coach - Phase 3

Aggregates journal facts first, then explains possible patterns. It does not diagnose psychology or claim causality.

### 24 Strategy Backtesting - Phase 2

Uses:
- Point-in-time data
- Next eligible fill
- Fees and slippage
- Corporate actions
- Train/validation/test separation
- Walk-forward testing

Backtests are never forecasts.

### 25 News and Events - Phase 3

Every item requires source and timestamp. AI summaries summarize only supplied text.

### 26 Portfolio Analytics - Phase 3

Manual holdings are supported first. Paper and real holdings are never silently combined.

### 27 AI Market Assistant - Phase 3

Answers using authorized read-only data tools only. No order execution and no cross-user access.

### 28 Subscription and Payments - Phase 3

Entitlements are server-side. Verified payment webhooks grant access once.

### 29 Admin Dashboard - MVP operations

Shows:
- Feed health
- Worker failures
- Setup counts
- User status
- AI usage
- Audit trail

Every privileged action records actor, timestamp and reason.

### 30 Web and Mobile Experience - MVP

Web:
- Dashboard
- Trade Desk
- Watchlists
- Paper
- Journal
- Alerts
- Settings

Mobile:
- Dashboard
- Desk
- Watchlists
- Journal
- More

All data-dependent states need loading, empty, stale, error and retry states.

## 6. Combined Bullish Breakout Strategy

Beta hypothesis:
- 15-minute closed bars
- Bullish breakout
- Cash-equity only
- Trend and volume confirmation

Example candidate rule:
1. EMA20 is above EMA50
2. 5-minute close is above session VWAP
3. Close is above the highest high of the prior 20 completed bars
4. Current volume is at least 1.5 times the mean prior-20-bar volume
5. The current bar is excluded from historical baselines

Entry:
- Reference entry zone with tick/ATR tolerance
- Only fill on a subsequent eligible quote

Stop:
- Below breakout structure
- A stop above or equal to entry is invalid

Targets:
- Target 1: entry + 2 x risk
- Target 2: entry + 3 x risk

Hard gates:
- Fresh feed
- Closed signal bar
- Valid entry
- Valid stop
- Liquidity
- Market session
- Risk budget
- Daily loss
- Position limits

## 7. Paper Trading Accounting

Recommended order state:

```text
CREATED -> ACCEPTED -> FILLED / PARTIALLY_FILLED / CANCELLED / REJECTED
```

Buy fill:

```text
cashDelta = -(fillPrice * quantity + charges)
```

Sell fill:

```text
cashDelta = fillPrice * quantity - charges
realizedPnl = (sellPrice - averageCost) * soldQuantity - allocatedFees
```

Weighted average cost:

```text
(oldQuantity * oldAverageCost + fillQuantity * fillPrice) / newQuantity
```

Unrealized P&L:

```text
(markPrice - averageCost) * openQuantity
```

Required invariants:
- Atomic fill, order, cash and position updates
- No negative cash
- No short positions in beta
- Unique `accountId + clientOrderId`
- Unique fill key
- Sell cannot exceed holdings
- Limit fill cannot use a pre-acceptance quote
- Completed fills cannot be reversed by cancellation

## 8. Data and Event Contracts

Realtime envelope:

```json
{
  "eventId": "evt_demo",
  "type": "quote.updated",
  "schemaVersion": 1,
  "occurredAt": "2026-12-23T04:00:00Z",
  "entityId": "inst_demo",
  "sequence": 42,
  "payload": {
    "lastPrice": "250.00"
  }
}
```

Events:
- `quote.updated`
- `candle.closed`
- `setup.created`
- `setup.updated`
- `setup.invalidated`
- `alert.triggered`
- `paper.order.updated`
- `paper.position.updated`
- `journal.trade.created`
- `feed.status`

Use a transaction outbox for durable events:
- Commit domain write and outbox in the same transaction
- Retry with bounded backoff
- Dedupe at the consumer
- Send exhausted jobs to dead-letter review
- Never rely on WebSocket as the order ledger

## 9. MongoDB Collections

Core:
- users
- sessions
- instruments
- candles
- market_snapshots
- watchlists
- strategies
- trade_setups
- setup_events
- signal_evaluations
- setup_explanations
- risk_profiles
- sizing_results
- paper_accounts
- paper_orders
- paper_fills
- paper_positions
- ledger_entries
- journal_trades
- journal_notes
- attachments
- alerts
- notification_deliveries
- audit_logs
- outbox
- idempotency_records

Storage rules:
- UTC timestamps
- Decimal128 or scaled integers
- Quantity as integer instrument units
- `schemaVersion` on mutable records
- `createdAt` and `updatedAt`
- Exchange timezone stored separately
- Unique candle key: instrument, interval, open time and source
- Unique paper order key: account and client order ID
- User-owned queries always include `userId`

## 10. Core Endpoint Catalogue

### Identity
- `POST /auth/register`
- `POST /auth/verify-otp`
- `POST /auth/login`
- `POST /auth/refresh`
- `POST /auth/logout`
- `GET /auth/sessions`
- `GET /me`

### Market
- `GET /market/overview`
- `GET /instruments?query=`
- `GET /instruments/:id`
- `GET /instruments/:id/candles`

### Setups
- `GET /setups`
- `GET /setups/:id`
- `GET /setups/:id/explanation`
- `POST /setups/:id/apply`

### Watchlists
- `GET/POST /watchlists`
- `PATCH/DELETE /watchlists/:id`
- `POST /watchlists/:id/items`
- `DELETE /watchlists/:id/items/:instrumentId`

### Risk
- `GET/PUT /risk/profile`
- `POST /risk/position-size`
- `GET /risk/exposure`

### Paper
- `POST /paper/accounts`
- `GET /paper/accounts/:id`
- `POST /paper/orders`
- `DELETE /paper/orders/:id`
- `GET /paper/orders`
- `GET /paper/positions`
- `GET /paper/fills`

### Journal
- `GET/POST /journal/trades`
- `GET/PATCH/DELETE /journal/trades/:id`
- `POST /journal/trades/:id/close`
- `GET /journal/analytics`
- `GET /journal/export`

### Alerts
- `GET/POST /alerts`
- `PATCH/DELETE /alerts/:id`
- `GET /notifications`
- `PATCH /notifications/:id/read`

### Admin
- `GET /admin/health`
- `GET /admin/jobs`
- `GET /admin/audit`
- `POST /admin/strategies/:id/publish`

## 11. Web and Mobile Requirements

### Web
- Responsive Next.js App Router
- Accessible keyboard navigation
- Price and change badges
- Stale data labels
- Confirmation dialogs
- Deep links to setup and instrument detail
- Loading, empty, stale, error and retry states

### Mobile
- Expo Router
- Bottom tabs for Dashboard, Desk, Watchlists, Journal and More
- Paper and Alerts reachable without broken navigation
- Offline read-only cache
- No unconfirmed order queue
- Screen-reader labels
- Dynamic text and touch targets

## 12. Security and Privacy

- Server-side authorization
- Role-based admin access
- Secure session lifecycle
- Refresh-token rotation
- Input validation
- Rate limits
- Redacted logs
- Attachment restrictions
- User data export and deletion
- No secrets in responses or logs
- Cross-user access denied

## 13. Testing Matrix

### Unit tests
- Indicator warm-up
- EMA and VWAP reset
- ATR
- Relative volume
- Score factors
- Risk sizing
- Tick and lot rounding
- Fees
- P&L
- Drawdown
- State transitions

### API integration tests
- Ownership
- Pagination
- Idempotency
- DTO validation
- Error envelope
- Persistence
- Stale feed
- Concurrent orders

### Strategy QA
- Golden candles
- No look-ahead
- Exclude current bar
- Stop/target simultaneous touch
- Insufficient lookback
- Invalid stop
- Version separation

### Paper QA
- Duplicate order
- Concurrent buy
- Partial fill
- Cancel race
- Stale quote
- Insufficient cash
- Sell without holdings
- Gap handling
- Ledger reconciliation

### Cross-platform QA
- Login
- Watchlist sync
- Setup detail
- Risk preview
- Paper confirmation
- Journal
- Alert read status
- Offline and reconnect
- Session expiry
- Deep links
- Narrow screens

## 14. Release Gates

Release is blocked if:
- Data rights are not confirmed
- Compliance review is incomplete
- Real broker execution is enabled accidentally
- Stale state is hidden
- Ledger reconciliation fails
- Ownership tests fail
- Critical API or UI errors remain
- Monitoring, backup and rollback are absent

Before public beta:
- Legal/compliance sign-off
- Provider rights confirmation
- Privacy notice
- Risk disclosures
- Support channel
- Backup restoration rehearsal
- Incident runbook
- On-call owner
- Feature flags

## 15. Repository Status Snapshot

The repository already contains substantial Phase 0 to Phase 4 scaffolding:
- Modular NestJS API
- Web and mobile applications
- Shared types
- MongoDB schemas
- Authentication and session support
- Market and synthetic candle support
- Watchlists
- Setups
- Risk sizing
- Paper accounts and orders
- Journal
- Alerts
- Backtesting
- Admin
- Health modules
- Unit and service tests

Implementation must preserve the existing source labels and not present synthetic data as live or historical exchange data.

## 16. Implementation Gap Priorities

### P0 - Financial integrity
- Add transaction-based paper fill/account/ledger updates
- Add reserve and release logic for pending cash
- Add unique fill identity and concurrency control
- Prevent selling without holdings
- Track and reconcile positions from immutable fill records
- Add stale-feed rejection to paper order and setup apply

### P1 - Deterministic strategy
- Replace curated setup cards with or supplement them by versioned evaluations
- Persist evaluation input references and rejection reasons
- Add immutable strategy configuration
- Verify no look-ahead and no duplicate evaluation records
- Add golden candle fixtures for breakout, risk and expiry

### P1 - Setup lifecycle
- Add strict expired and invalidated setup checks
- Add idempotent apply version conflict checks
- Persist setup apply destination and setup version
- Define and test setup state transitions

### P1 - API and reliability
- Publish complete OpenAPI
- Normalize error details and field errors
- Add idempotency response replay for setup apply and paper orders
- Add transaction outbox
- Add reconnect snapshot/sequence reconciliation

### P2 - Cross-platform parity
- Verify web and mobile core journeys
- Add explicit loading, stale, offline and retry states
- Protect all time-sensitive actions with server revalidation
- Add accessibility and narrow-screen tests

### P2 - Operations
- Define provider stale thresholds
- Add feed health and worker lag metrics
- Add ledger reconciliation job
- Add backup restoration evidence
- Add runbooks and alert thresholds

### Deferred
- Options and Greeks
- Sentiment and sector
- Backtesting UI as licensed capability
- Coaching
- Assistant
- Portfolio live holdings
- News ingestion
- Billing activation
- Broker execution

## 17. Suggested Sprint Execution

### Sprint 0
- Confirm monorepo build
- Shared contracts
- Mock provider
- CI and fixtures
- Document open decisions

### Sprint 1
- Identity and session flows
- Navigation
- Ownership tests

### Sprint 2
- Instrument master
- Candles
- Dashboard
- Explicit stale state

### Sprint 3
- Watchlist synchronization
- Instrument search
- Cross-device persistence

### Sprint 4
- Versioned breakout strategy
- Evaluations
- Setup list/detail
- Deduplication

### Sprint 5
- CapitalGuard
- Rule explanation
- Optional deterministic fallback

### Sprint 6
- Paper accounts
- Concurrency-safe fills
- Ledger and positions

### Sprint 7
- Journal
- Paper import
- Analytics
- CSV export

### Sprint 8
- In-app alerts
- Notification preferences
- Cooldown and dedupe

### Sprint 9
- Admin health
- Audit
- E2E
- Compliance sign-off
- Backup drill
- Beta pilot

## 18. Decision Register

| ID | Decision | Owner | Status | Blocked Capability |
|---|---|---|---|---|
| D01 | Market provider and commercial rights | Product + legal | Open | Live data |
| D02 | Instrument universe and intervals | Product | Open | Strategy publication |
| D03 | Strategy parameters and validation | Quant owner | Open | Production setup generation |
| D04 | Fill, fee, slippage and session policy | Product + engineering | Open | Paper fill confidence |
| D05 | AI provider, budget and retention | Engineering + product | Open | External AI summaries |
| D06 | Hosting region and scale | Engineering | Open | Production |
| D07 | Plan pricing, tax and provider | Business + finance | Open | Billing |
| D08 | Applicable regulatory obligations | Qualified compliance reviewer | Open | Public launch |

Each decision must record:
- Owner
- Deadline
- Alternatives
- Evidence
- Approval
- Contract/version impact

## 19. Source Disclaimer

The blueprint is a planning baseline, not a substitute for:
- Final OpenAPI contracts
- Vendor agreements
- Qualified legal and regulatory advice
- Approved data rights
- Tested production code

No strategy, setup or backtest result is a promise of profit.
