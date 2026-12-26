# Phase 1: Paper Ledger Integrity and Data Labels Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make paper orders financially correct (atomic fills, no overdraft, no overselling, server-side stale-quote rejection) and make every market-data value carry an honest label, using the local Yahoo source for development only.

**Architecture:** A pure fill/charges module feeds `PaperTradingService`, which writes order, ledger entry and account balance in one MongoDB transaction with an optimistic version check on the account. A `MarketDataProvider` interface sits in front of quotes; the Yahoo implementation is dev-only and labelled `DEVELOPMENT`. Quote freshness is decided on the server from the quote timestamp, never from the client.

**Tech Stack:** NestJS 10, Mongoose 8 (transactions), Jest + ts-jest, `@atp/types`, MongoDB 7 as a single-node replica set.

**Spec:** `docs/fingroww-integration-plan.md` section 6 (P0), `docs/blueprint-v2-implementation.md` sections 7 (Paper Trading Accounting) and 16 (P0 Financial integrity), `docs/architecture.md` (Paper Trading Workflow, Market Data and Freshness).

## Decisions taken in this plan (not in the spec)

These are my calls. Change any of them before execution starts.

| # | Decision | Why |
|---|---|---|
| D1 | Charges and slippage stay exactly as in `computeOrderFill`: slippage 5 bps; brokerage flat ₹20 + 0.03% of turnover. | Decision §8a item 3 (keep F1's model). |
| D2 | Quote is stale when older than `PAPER_MAX_QUOTE_AGE_SECONDS` (default 60). A quote dated more than 5 seconds in the future is also stale (clock skew). | Spec sets no number; 60 s is a placeholder. |
| D3 | Atomicity uses MongoDB transactions. Local MongoDB runs as a single-node replica set. | Transactions need a replica set. Current `docker-compose` runs a standalone node. |
| D4 | Client-supplied `feedFreshness` is ignored. Server decides freshness. | The DTO has no such field, so the stale check never runs from the API today. |
| D5 | Pending LIMIT SELL orders reserve holdings. The order stores `reservedAmount` (cash or quantity) at placement; cancel releases exactly that. | Current cancel recomputes the amount from the formula; a formula change would break releases. |
| D6 | No LIMIT fill engine in Phase 1. Pending orders stay pending until cancelled. | Fill matching is a separate feature; Phase 1 only makes reservations correct. |

**Blocking decision for Task 4:** D3 needs your OK. Option A: change `infrastructure/docker-compose.yml` to a single-node replica set (`--replSet rs0`), needs Docker. Option B: `mongodb-memory-server` as a dev dependency for the transaction tests (downloads a MongoDB binary once). Default recommendation: A for local dev, and the test suite uses mocks for everything except the transaction test, which is marked as an integration test.

## Global Constraints

- Money is rounded to 2 decimals with `round2` (existing helper in `paper-trading.service.ts`). Every stored money value is a `round2` result.
- Cash never goes below zero. Holdings never go below zero. No short positions.
- `accountId + clientOrderId` is unique (existing index). Ledger `fillKey` is unique (existing index).
- Every paper response carries `label: 'SIMULATED'` (existing).
- Market-data quotes carry a `label` of `DEVELOPMENT` or `SIMULATED`, and a `freshness` of `LIVE` or `STALE`, using `DataFreshness` from `packages/types/src/trading.ts`.
- Yahoo is disabled when `NODE_ENV === 'production'` unless `MARKET_DATA_ALLOW_UNLICENSED === 'true'` (existing rule in `market-overview/market-data.adapter.ts`).
- Live broker execution stays disabled. Nothing in this plan imports `brokers/`.
- Tests use Jest. Run with `pnpm --filter @atp/api test`.

## Review Focus

Five cases the spec implies but the existing tests do not cover:

1. Two BUY orders submitted at the same time, each affordable alone but not together, must not both succeed. Expected: one succeeds, one gets `INSUFFICIENT_VIRTUAL_CASH`.
2. A failure after the order is written but before the ledger or balance is written must leave nothing behind. Expected: no order document, balance unchanged.
3. Cancelling the same pending BUY LIMIT order twice must release its reserved cash once. Expected: second cancel is a no-op.
4. A pending LIMIT SELL must reserve holdings, so a second sell for the same units is rejected. Expected: `INSUFFICIENT_HOLDINGS`.
5. A MARKET order during a quote outage, or on a quote older than the limit, must be rejected, not filled at an old or made-up price. Expected: `STALE_FEED` (503), no order created.

Each has its test in the owning task (Tasks 4, 5, 6, 7 below).

---

## File Structure

| File | Status | Responsibility |
|---|---|---|
| `apps/api/src/market-data/market-data.provider.ts` | Create | `MarketDataProvider` interface, `Quote` type, `SourceLabel` type |
| `apps/api/src/market-data/quote-freshness.ts` | Create | Pure function: quote age to `DataFreshness` |
| `apps/api/src/market-data/yahoo-dev.provider.ts` | Create | Yahoo quote implementation, dev-only guard |
| `apps/api/src/market-data/market-data.module.ts` | Create | Provides `MARKET_DATA_PROVIDER` token |
| `apps/api/src/paper-trading/paper-fill.ts` | Create | Pure `computeFill`, `availableQuantity`, `reconcileAccount` |
| `apps/api/src/paper-trading/paper-trading.service.ts` | Modify | Transactional submit, cancel, holdings reservation, server freshness check |
| `apps/api/src/paper-trading/paper-trading.controller.ts` | Modify | Remove nothing; `SubmitPaperOrderDto` unchanged except doc comment |
| `apps/api/src/database/schemas/paper-account.schema.ts` | Modify | Keep `version` as the optimistic lock field (no new field) |
| `apps/api/src/database/schemas/paper-order.schema.ts` | Modify | Add `reservedAmount` |
| `apps/api/src/instruments/instruments.service.ts` | Modify | Candle response adds `label` |
| `apps/api/src/paper-trading/paper-trading.module.ts` | Modify | Import `MarketDataModule` |
| `infrastructure/docker-compose.yml` | Modify | Mongo single-node replica set (D3 option A) |
| `apps/api/src/paper-trading/paper-trading.service.spec.ts` | Modify | Update the stale-feed test; add concurrency and reservation tests |
| `apps/api/src/market-data/*.spec.ts`, `apps/api/src/paper-trading/paper-fill.spec.ts` | Create | Unit tests |

---

### Task 1: Quote freshness rule (pure)

**Files:**
- Create: `apps/api/src/market-data/quote-freshness.ts`
- Test: `apps/api/src/market-data/quote-freshness.spec.ts`

**Interfaces:**
- Produces: `classifyQuoteAge(asOf: Date, now: Date, maxAgeSeconds: number): DataFreshness.LIVE | DataFreshness.STALE`

- [ ] **Step 1: Write the failing test**

```ts
import { DataFreshness } from '@atp/types';
import { classifyQuoteAge } from './quote-freshness';

const now = new Date('2026-12-26T04:00:00.000Z');

it('is LIVE when the quote is exactly at the age limit', () => {
  expect(classifyQuoteAge(new Date(now.getTime() - 60_000), now, 60)).toBe(DataFreshness.LIVE);
});
it('is STALE one millisecond past the limit', () => {
  expect(classifyQuoteAge(new Date(now.getTime() - 60_001), now, 60)).toBe(DataFreshness.STALE);
});
it('is STALE when the quote is more than 5 seconds in the future (clock skew)', () => {
  expect(classifyQuoteAge(new Date(now.getTime() + 5_001), now, 60)).toBe(DataFreshness.STALE);
});
it('is LIVE when the quote is up to 5 seconds in the future', () => {
  expect(classifyQuoteAge(new Date(now.getTime() + 5_000), now, 60)).toBe(DataFreshness.LIVE);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @atp/api test -- quote-freshness`
Expected: FAIL with "Cannot find module './quote-freshness'".

- [ ] **Step 3: Implement `classifyQuoteAge` in `quote-freshness.ts`**

Compute `ageMs = now - asOf`. Return STALE if `ageMs < -5000` or `ageMs > maxAgeSeconds * 1000`; otherwise LIVE.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @atp/api test -- quote-freshness`
Expected: PASS, 4 tests.

- [ ] **Step 5: Commit** (only if the repo is under git; otherwise skip)

---

### Task 2: Market-data provider interface and dev-only Yahoo implementation

**Files:**
- Create: `apps/api/src/market-data/market-data.provider.ts`
- Create: `apps/api/src/market-data/yahoo-dev.provider.ts`
- Create: `apps/api/src/market-data/market-data.module.ts`
- Test: `apps/api/src/market-data/yahoo-dev.provider.spec.ts`

**Interfaces:**
- Produces:
  - `export type SourceLabel = 'DEVELOPMENT' | 'SIMULATED'`
  - `export interface Quote { symbol: string; price: number; asOf: Date; source: string; label: SourceLabel }`
  - `export interface MarketDataProvider { getQuote(symbol: string): Promise<Quote | null> }`
  - `export const MARKET_DATA_PROVIDER = 'MARKET_DATA_PROVIDER'`
  - `YahooDevProvider implements MarketDataProvider`, label `'DEVELOPMENT'`, source `'YAHOO_DEV'`.

- [ ] **Step 1: Write the failing tests**

Test cases (mock global `fetch` with Jest; set `process.env.NODE_ENV` per case, restore in `afterEach`):
- In production without `MARKET_DATA_ALLOW_UNLICENSED`: `getQuote('RELIANCE')` resolves to `null` and `fetch` is never called.
- Outside production: a Yahoo JSON response with `meta.regularMarketPrice = 2980.5` and `regularMarketTime` (epoch seconds) returns `{ symbol: 'RELIANCE', price: 2980.5, label: 'DEVELOPMENT', source: 'YAHOO_DEV', asOf: <Date from regularMarketTime * 1000> }`.
- Network error or non-OK response: resolves to `null`, never throws, never returns a price of `0`.
- Symbol mapping: `getQuote('RELIANCE')` requests `RELIANCE.NS` (URL-encoded).

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter @atp/api test -- yahoo-dev.provider`
Expected: FAIL with module not found.

- [ ] **Step 3: Implement the interface, the provider and the module**

- `market-data.provider.ts`: the types and token above, nothing else.
- `yahoo-dev.provider.ts`: `isAllowed()` reuses the same rule as `market-overview/market-data.adapter.ts` (`isSourceAllowed`). Timeout 3500 ms with AbortController. Maps `meta.regularMarketTime` (seconds) to `asOf`. Returns `null` on any failure.
- `market-data.module.ts`: provides `{ provide: MARKET_DATA_PROVIDER, useClass: YahooDevProvider }` and exports it.
- Do not change `market-overview/market-data.adapter.ts` in this task. Consolidating it onto the new provider is a later task.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter @atp/api test -- yahoo-dev.provider`
Expected: PASS.

- [ ] **Step 5: Commit** (if under git)

---

### Task 3: Label candle responses

**Files:**
- Modify: `apps/api/src/instruments/instruments.service.ts` (the `getCandles` return object, around line 185)
- Test: `apps/api/src/instruments/instruments.service.spec.ts`

**Interfaces:**
- Consumes: `SYNTHETIC_CANDLE_SOURCE` from `synthetic-candles.ts`.
- Produces: `getCandles` response gains `label: 'SIMULATED'`.

- [ ] **Step 1: Write the failing test**

Add to `instruments.service.spec.ts`: calling `getCandles` on a seeded instrument returns `label: 'SIMULATED'` and `source: 'SYNTHETIC_FIXTURE'`, and `freshness: 'SIMULATED'`. Assert all three.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @atp/api test -- instruments.service`
Expected: FAIL, `label` is undefined.

- [ ] **Step 3: Add `label: 'SIMULATED'` to the returned object**

Add the field next to `freshness`. Add `label: 'SIMULATED'` to the declared return type.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @atp/api test -- instruments.service`
Expected: PASS.

- [ ] **Step 5: Commit** (if under git)

---

### Task 4: Atomic fills with a versioned account (needs D3)

**Files:**
- Create: `apps/api/src/paper-trading/paper-fill.ts`
- Modify: `apps/api/src/paper-trading/paper-trading.service.ts` (`submitOrder`, MARKET branch)
- Modify: `infrastructure/docker-compose.yml` (D3 option A)
- Test: `apps/api/src/paper-trading/paper-fill.spec.ts` (unit), `apps/api/src/paper-trading/paper-ledger.integration.spec.ts` (transaction, needs replica set)

**Interfaces:**
- Produces (`paper-fill.ts`):
  - `computeFill(side: SetupDirection, requestedPrice: number, quantity: number): { slippage: number; fillPrice: number; charges: number; cashDelta: number }` — same arithmetic as the existing `computeOrderFill` (D1).
  - `reconcileAccount(initialBalance: number, ledgerCashDeltas: number[]): number` — returns the expected cash balance.
- Consumes: `round2` (move it into `paper-fill.ts` and import it back into the service).

- [ ] **Step 1: Write the failing unit tests**

`paper-fill.spec.ts`:
- BUY 10 @ 1000: `slippage` 0.5, `fillPrice` 1000.5, `turnover` 10005, `charges` 20 + 3.0015 = 23.0 (rounded), `cashDelta` -(10005 + 23.0) = -10028.0.
- SELL 10 @ 1000: `fillPrice` 999.5, `cashDelta` = 9995 − charges.
- `reconcileAccount(100000, [-10028, 500])` = 90472.

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm --filter @atp/api test -- paper-fill`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement `paper-fill.ts`** with the arithmetic above. Copy the formula from `computeOrderFill`; do not change constants.

- [ ] **Step 4: Run to verify pass**

Run: `pnpm --filter @atp/api test -- paper-fill`
Expected: PASS.

- [ ] **Step 5: Write the failing integration tests**

`paper-ledger.integration.spec.ts` (runs only against a replica set; skip with a clear message if `MONGODB_URI` is unset):
- Happy path: one MARKET BUY. Afterwards `order.count === 1`, `ledger.count === 1`, and `account.cashBalance === reconcileAccount(initial, [cashDelta])`.
- Injected failure: make `ledgerModel.create` throw on the second call (use a `jest.spyOn` on the model). The order count stays 0 and the account balance is unchanged.
- Two concurrent BUYs (Review Focus 1): `Promise.allSettled` on two `submitOrder` calls each needing 70% of cash. Exactly one fulfils; the other rejects with `INSUFFICIENT_VIRTUAL_CASH`; `cashBalance >= 0`.

- [ ] **Step 6: Run to verify they fail**

Run: `pnpm --filter @atp/api test -- paper-ledger.integration`
Expected: FAIL (current code writes outside any transaction, so the injected failure leaves an order behind).

- [ ] **Step 7: Make the replica set and the transaction**

- `docker-compose.yml`: `mongodb` command `--replSet rs0 --bind_ip_all`, plus a one-time `rs.initiate()` step in the README runbook. Update `MONGODB_URI` example to `?replicaSet=rs0&directConnection=true`.
- `submitOrder`, MARKET branch: open `session = await this.accountModel.db.startSession()`, run `session.withTransaction(async () => {...})` with: (a) `orderModel.create([...], { session })`; (b) `ledgerModel.create([...], { session })`; (c) `accountModel.updateOne({ _id, version: account.version }, { $inc: { version: 1 }, $set: { cashBalance, totalChargesPaid, realizedPnl } }, { session })` and throw `ConflictException({ code: 'PAPER_ACCOUNT_CONCURRENT_UPDATE' })` if `matchedCount === 0`. Re-read the account inside the transaction before computing the new balance.
- Keep the duplicate-key path (`11000`) unchanged.

- [ ] **Step 8: Run to verify pass**

Run: `pnpm --filter @atp/api test -- paper-ledger.integration paper-fill paper-trading`
Expected: PASS. Existing unit tests in `paper-trading.service.spec.ts` that use mocked models must still pass; if a mock lacks `startSession`, add it to the test factory (not a code change).

- [ ] **Step 9: Commit** (if under git)

---

### Task 5: Holdings and cash reservations for pending orders

**Files:**
- Modify: `apps/api/src/database/schemas/paper-order.schema.ts` (add `reservedAmount?: number`)
- Modify: `apps/api/src/paper-trading/paper-trading.service.ts` (`submitOrder` LIMIT branch, `cancelOrder`, add `availableQuantity`)
- Modify: `apps/api/src/paper-trading/paper-fill.ts` (add `availableQuantity`)
- Test: `apps/api/src/paper-trading/paper-fill.spec.ts`, `paper-trading.service.spec.ts`

**Interfaces:**
- Produces: `availableQuantity(filledQty: number, pendingSellQty: number): number` = `max(0, filledQty − pendingSellQty)`.
- Stored on each order: `reservedAmount` = cash reserved (BUY LIMIT) or quantity reserved (SELL LIMIT); 0 for MARKET.

- [ ] **Step 1: Write the failing tests**

- Unit: `availableQuantity(10, 4)` = 6; `availableQuantity(3, 5)` = 0.
- Service: account holds 10 units (via a FILLED BUY). A PENDING LIMIT SELL of 6 succeeds. A second LIMIT SELL of 5 is rejected with `INSUFFICIENT_HOLDINGS` (available 4). After cancelling the first, the same 5-unit sell succeeds.
- Service: cancelling the same PENDING BUY LIMIT twice releases its reserved cash once (Review Focus 3). `reservedCash` is equal before the second cancel and after it.

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm --filter @atp/api test -- paper-fill paper-trading`
Expected: FAIL.

- [ ] **Step 3: Implement**

- `submitOrder`: for SELL, compute available units as `availableQuantity(held, sum of PENDING SELL quantities for symbol)`. Replace the two existing holdings checks (they are duplicates) with this single check, same error code.
- LIMIT branch: store `reservedAmount` (BUY: `Math.abs(cashDelta)` from `computeFill`; SELL: `quantity`). For SELL, nothing is written to the account.
- `cancelOrder`: release using `order.reservedAmount` (BUY → `reservedCash`; SELL → nothing to account). Guard: only release when status transitions from `PENDING` to `CANCELLED` in one conditional update (`findOneAndUpdate({ _id, status: 'PENDING' }, { status: 'CANCELLED' })`); if no document matched, return the current order without releasing.
- Orders created before this change have no `reservedAmount`: treat `undefined` as the old formula result (`computeFill(...).cashDelta` abs) so existing pending orders still release correctly.

- [ ] **Step 4: Run to verify pass**

Run: `pnpm --filter @atp/api test -- paper-fill paper-trading`
Expected: PASS.

- [ ] **Step 5: Commit** (if under git)

---

### Task 6: Server-side freshness for MARKET orders

**Files:**
- Modify: `apps/api/src/paper-trading/paper-trading.service.ts` (`submitOrder` start, constructor)
- Modify: `apps/api/src/paper-trading/paper-trading.module.ts` (import `MarketDataModule`)
- Modify: `apps/api/src/paper-trading/paper-trading.service.spec.ts` (replace the stale-feed test)
- Test: `apps/api/src/paper-trading/paper-trading.service.spec.ts`

**Interfaces:**
- Consumes: `MARKET_DATA_PROVIDER`, `classifyQuoteAge`, `Quote`.
- Changes: `submitOrder` ignores `payload.feedFreshness`. For MARKET orders, it fetches `getQuote(symbol)`; if null → `ServiceUnavailableException({ code: 'STALE_FEED' })`; if `classifyQuoteAge(...)` is STALE → same. The fill price base is `requestedPrice` (unchanged), and the quote must be within `PAPER_MAX_QUOTE_AGE_SECONDS` (default 60).
- LIMIT orders are not checked for freshness in Phase 1 (no fill yet, D6).

- [ ] **Step 1: Write the failing tests**

- Provider returns `null` → MARKET order rejected with `STALE_FEED`; no order document created (check `orderModel.create` not called).
- Provider returns a quote 61 s old → rejected with `STALE_FEED`.
- Provider returns a quote 10 s old → accepted.
- `feedFreshness: 'STALE'` in the payload with a fresh provider quote → accepted (client flag ignored, D4). Replaces the old test that relied on the client flag.

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm --filter @atp/api test -- paper-trading.service`
Expected: FAIL (the first three fail; the fourth fails on the old client-flag logic).

- [ ] **Step 3: Implement**

Inject `@Inject(MARKET_DATA_PROVIDER) private readonly marketData: MarketDataProvider` into the service constructor. Read `PAPER_MAX_QUOTE_AGE_SECONDS` once at construction (default 60). Keep the constructor's `@Optional() realtime` as is. Add `MarketDataModule` to the module imports.

- [ ] **Step 4: Run to verify pass**

Run: `pnpm --filter @atp/api test -- paper-trading.service`
Expected: PASS. Mocked provider in the test factory returns a fresh quote by default, so older tests still pass.

- [ ] **Step 5: Commit** (if under git)

---

### Task 7: Ledger reconciliation check and full verification

**Files:**
- Modify: `apps/api/src/paper-trading/paper-trading.service.ts` (add `reconcile(userId, accountId)`)
- Modify: `apps/api/src/paper-trading/paper-trading.controller.ts` (add `GET accounts/:id/reconcile`, owner-only)
- Test: `apps/api/src/paper-trading/paper-ledger.integration.spec.ts`

**Interfaces:**
- Produces: `reconcile(userId: string, accountId: string): Promise<{ accountId: string; expectedCash: number; actualCash: number; balanced: boolean }>` using `reconcileAccount`.

- [ ] **Step 1: Write the failing test**

After a sequence of: BUY (MARKET), BUY (MARKET), SELL (MARKET), and a PENDING LIMIT BUY that is cancelled — `reconcile` returns `balanced: true` and `expectedCash === actualCash` to the paisa.

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @atp/api test -- paper-ledger.integration`
Expected: FAIL, method not found.

- [ ] **Step 3: Implement `reconcile`** using ledger sums (`cashDelta` of entries for the account) and `initialBalance`. Add the GET route in the controller.

- [ ] **Step 4: Run the full API suite**

Run: `pnpm --filter @atp/api test`
Expected: PASS, no new failures in other modules.

- [ ] **Step 5: Type-check**

Run: `pnpm --filter @atp/api lint`
Expected: exit 0, no errors.

- [ ] **Step 6: Manual smoke test**

1. `pnpm docker:up`, then initialise the replica set (see Task 4 runbook note).
2. `pnpm dev:api`.
3. Create an account, submit one MARKET BUY, call `GET /api/v1/paper/accounts/:id/reconcile`.
Expected: `balanced: true`.

- [ ] **Step 7: Commit** (if under git)

---

## Done when

- All seven tasks pass their tests and `pnpm --filter @atp/api test` is green.
- Review Focus items 1 to 5 each have a passing test named in the table above.
- Every quote returned by the API carries `label` and `freshness`; no value is shown as live unless `freshness` is `LIVE`.
- No file in `brokers/` was imported or changed.
