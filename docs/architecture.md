# Architecture Overview (Phase 0)

## Monorepo Layout
- `apps/api`: NestJS modular monolith (REST `/api/v1`, Swagger `/docs`, Mongoose, BullMQ)
- `apps/web`: Next.js App Router web workspace
- `apps/mobile`: React Native + Expo mobile app with `expo-secure-store`
- `apps/worker`: BullMQ background worker
- `packages/types`: Shared TypeScript contracts and enums
- `packages/ui-tokens`: Shared color, spacing, radius, and typography tokens
- `packages/api-client`: Shared typed HTTP client

## Blueprint V1.1 Delivery Scope
Use the supplied Master Blueprint V1.1 as the planning baseline and implement its beta in MVP sequence: identity, market/watchlists, deterministic cash-equity setups, risk sizing, paper trading, journal, in-app alerts, and basic admin health. Existing options, scanner, backtest, coaching, billing, and broker screens or modules do not expand the beta scope; curated or generated data remains clearly identified as illustrative. Do not enable live data, paid recommendations, or broker execution until their separate data-rights, compliance, and operational gates are approved. Tested contracts and code in this repository are authoritative over proposed PDF examples.

## Phase 0 Endpoints
- `GET /health` — Liveness check
- `GET /ready` — Readiness check (MongoDB + Redis)
- `POST /api/v1/auth/register` — Account registration + OTP challenge
- `POST /api/v1/auth/verify-otp` — OTP verification & account activation
- `POST /api/v1/auth/login` — JWT access + rotating refresh token issuance
- `POST /api/v1/auth/refresh` — Refresh token rotation with reuse detection
- `POST /api/v1/auth/logout` — Session revocation
- `GET /api/v1/auth/sessions` — Active session listing

## Paper Trading Workflow
- `GET /api/v1/paper/accounts` — List the authenticated user's simulated accounts
- `POST /api/v1/paper/accounts` — Create a virtual account
- `GET /api/v1/paper/accounts/:id` — Read virtual balance and charges
- `POST /api/v1/paper/orders` — Submit a simulated order with slippage and charges
- `GET /api/v1/paper/orders?accountId=:id` — Read simulated orders
- `GET /api/v1/paper/positions?accountId=:id` — Read simulated positions

Paper orders use virtual funds only. Live broker order submission remains disabled unless separately enabled after broker, security, and compliance approval.
Paper order creation requires a `clientOrderId` unique within the account. Retrying the same order request returns its original result; reusing the key with different order details returns `409 PAPER_ORDER_IDEMPOTENCY_CONFLICT`. Web and mobile retain the key after a failed submission so a retry cannot create a second order.

## Market Data and Freshness
The market overview adapter uses an unlicensed Yahoo Finance endpoint only in non-production environments; it is disabled in production unless a licensed provider replaces it. WebSocket connectivity describes transport only and is not proof that quotes are live. Cached market snapshots retain their original timestamp and are marked `STALE` when refreshes return no quotes. Options, scanners, news, backtests, and replay currently include curated or illustrative data and must be identified as such in the UI. Portfolio prices are user-entered. IPO and mutual-fund data are not available from the current APIs.
`GET /api/v1/instruments/:id` returns instrument details. `GET /api/v1/instruments/:id/candles?interval=15m&from=...&to=...` returns bounded OHLC candles (1m, 5m, 15m, 1h, 1d; 100 recent bars by default, 500 maximum). Both range timestamps must include a timezone, and future/unclosed bars are rejected. Candle responses are stored with a unique instrument/interval/open-time/source key and currently use deterministic synthetic fixtures marked `SIMULATED` / `SYNTHETIC_FIXTURE`; they are not exchange history. Replace the fixture provider only after data rights are approved.

## Current Mobile Workspace
The mobile Workspace includes watchlists, portfolio health and stress scenarios, trade journaling, source-attributed market news/events, custom scanners, backtesting, historical replay, and journal-based coaching. The paper-trading terminal is reachable from the AI Trade Desk and uses the same simulated-account APIs. Scanner runs identify their curated MVP feed and freshness. The current backtest uses a fixed illustrative series/trade rule, and replay uses generated illustrative candles; both are labeled as sample data in the app and are not real market history. Coach reviews and goals use the signed-in user's journal data.

IPO and mutual-fund research are deferred until a data provider and licensing scope are selected. Sample market data must not be presented as live or historical exchange data.
