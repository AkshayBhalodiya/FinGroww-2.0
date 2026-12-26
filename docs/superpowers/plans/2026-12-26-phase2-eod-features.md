# Phase 2: 
 Features and Honest Labels Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the static screener and option-chain data with data from the Phase 1 provider (daily bars now, live quotes behind a flag), relabel every value that is still synthetic, and ship daily charts, a daily screener, daily levels, daily risk limits, and the live quote path that switches on when the TrueData licence is signed.

**Architecture:** `MarketDataProvider` (Phase 1) gains `getCandles` for daily bars. Daily candles are stored in the existing `Candle` collection with a `source` key, so Yahoo dev data and the licensed live feed never mix. A `TrueDataProvider` implements the same interface and is selected by `MARKET_DATA_PROVIDER`; it is off until the licence is signed (Task 2B). Screener and levels are pure functions over stored daily bars. Fundamental presets are shown as unavailable until a fundamentals source exists.

**Tech Stack:** NestJS 10, Mongoose 8, Jest, Next.js (web), Expo (mobile), `@atp/types`.

**Spec:** `docs/fingroww-integration-plan.md` section 4.1, 4.2 and section 3 rule 2 (labels); `docs/blueprint-v2-implementation.md` sections 5 (modules 05, 06, 07, 12), 16 (P1 deterministic strategy); `docs/architecture.md` (Market Data and Freshness).

**Depends on:** Phase 1 Tasks 1 and 2 (quote freshness rule, `MarketDataProvider`, Yahoo dev provider).

## Decisions taken in this plan

| # | Decision | Why |
|---|---|---|
| D1 | Fundamental presets (PE, ROE, dividend yield, debt, revenue growth, market cap) return `available: false` with reason `FUNDAMENTALS_NOT_CONNECTED`. They are not computed from fixed numbers. | Current `preset-screeners.ts` uses typed-in values; no source exists. |
| D2 | Screener universe is the list of symbols in `UNIVERSE` (same names), but the price and volume values come from stored daily bars. If bars are missing for a symbol, that row is skipped and counted in `skipped`. | Keeps the symbol list; removes fixed prices. |
| D3 | Free sources only, for now. Daily bars: NSE bhavcopy (`source: 'NSE_BHAVCOPY'`, `label: 'DEVELOPMENT'`, freshness `HISTORICAL`), loaded from local files. Yahoo (`YAHOO_DEV`, `DEVELOPMENT`) is the fallback for daily bars when no file exists for a date. The live path (TrueData, `LICENSED`) is built and switched off by config (Task 2B). | Free sources now (§8a item 8); live is the target and needs the licence (§8a item 1). |
| D4 | The option chain stays available but is labelled `SIMULATED` and its freshness is `SIMULATED`. No new option data source in Phase 2. | Option data is a licensing question. |
| D5 | Daily risk limits: daily realised loss ≥ `dailyLossLimit` blocks new paper orders; open positions ≥ `maxOpenPositions` blocks new BUY orders. Both read `RiskProfile`. | `risk-profile.schema.ts` already stores these fields. |

## Global Constraints

- A value is labelled `LIVE` only when it came from the licensed live provider and passes `classifyQuoteAge` (Phase 1). Yahoo dev values are never `LIVE`.
- Labels use the `DataFreshness` enum from `packages/types/src/trading.ts` (`LIVE`, `DELAYED`, `HISTORICAL`, `SIMULATED`, `STALE`). Daily bars are `HISTORICAL`. Synthetic values are `SIMULATED`. `DELAYED` is never used for synthetic data.
- Money is rounded with `round2`. Prices are never shown with more than 2 decimals.
- Daily indicators use the existing functions in `apps/api/src/strategy/indicators.ts` (`computeEma`, `computeAtr`, `computeRelativeVolume`). Do not write new versions.
- Every endpoint that returns a list states `source` and `freshness` at the top level.
- No new npm packages.

## Review Focus

1. A symbol with fewer than 252 daily bars must not show a 52-week high or low. Expected: field `null` with reason `INSUFFICIENT_HISTORY`.
2. A holiday or weekend gap in daily bars must not break the 20-day breakout rule. Expected: rule uses the last 20 stored bars, whatever their dates.
3. A stock split in the bars (price drops by more than half in one bar with no matching volume change) must not trigger a false breakout or 52-week high. Expected: the bar pair is flagged `SPLIT_SUSPECTED` and the screener row shows a warning.
4. An option chain request for an unknown underlying must not return a chain labelled as live or delayed. Expected: `SIMULATED` label on every response.
5. A daily loss limit reached in the middle of the day must block the next order, not just log it. Expected: `DAILY_LOSS_LIMIT_REACHED` (403) for the next order.

---

## File Structure

| File | Status | Responsibility |
|---|---|---|
| `apps/api/src/market-data/market-data.provider.ts` | Modify | Add `getCandles(symbol, interval, from, to)` to the interface |
| `apps/api/src/market-data/yahoo-dev.provider.ts` | Modify | Implement daily candle fetch |
| `apps/api/src/market-data/daily-candles.service.ts` | Create | Read-through cache: provider → `Candle` collection (source-keyed) |
| `apps/api/src/market-data/split-detector.ts` | Create | Pure: flag suspected split bars |
| `apps/api/src/scanners/preset-screeners.ts` | Modify | Keep symbols; remove fixed prices; add `available` and `reason` per preset |
| `apps/api/src/scanners/scanners.service.ts` | Modify | Compute rows from daily bars; labels `HISTORICAL` |
| `apps/api/src/scanners/eod-screener.ts` | Create | Pure: row computation from bars (52w high/low, breakout, volume ratio) |
| `apps/api/src/options/options.service.ts` | Modify | Label chain `SIMULATED` (D4) |
| `apps/api/src/instruments/instruments.service.ts` | Modify | `getCandles` reads daily bars for `1d` via the daily cache |
| `apps/api/src/instruments/levels.ts` | Create | Pure: pivot support and resistance from the last 20 daily bars |
| `apps/api/src/instruments/instruments.controller.ts` | Modify | `GET instruments/:id/levels` |
| `apps/api/src/paper-trading/paper-trading.service.ts` | Modify | Daily risk limits (D5) |
| `apps/api/src/risk/risk.service.ts` | Modify | Expose `getDailyRiskState(userId)` |
| `apps/web/src/app/scanners/page.tsx`, `apps/web/src/app/screeners/page.tsx` | Modify | Show source, freshness, unavailable presets |
| `apps/mobile/app/discover.tsx`, `apps/mobile/app/index.tsx` | Modify | Same labels on mobile |
| Tests | Create/modify | Next to each file |

---

### Task 1: Relabel synthetic and delayed values (no behaviour change)

**Files:**
- Modify: `apps/api/src/options/options.service.ts` (line ~131, `freshness: DataFreshness.DELAYED`)
- Modify: `apps/api/src/scanners/scanners.service.ts` (lines ~122, ~182, ~199, ~218)
- Test: `apps/api/src/options/options.service.spec.ts`, `apps/api/src/scanners/scanners.service.spec.ts`

**Interfaces:**
- Produces: option chain and scanner responses have `freshness: DataFreshness.SIMULATED` and `label: 'SIMULATED'`.

- [ ] **Step 1: Write the failing tests**

- `getChain('NIFTY')` returns `freshness` `SIMULATED` and `label` `SIMULATED`.
- `runPreset('breakout', 'PREMIUM')` returns `freshness` `SIMULATED` (not `DELAYED`).

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm --filter @atp/api test -- options.service scanners.service`
Expected: FAIL, `freshness` is `DELAYED`.

- [ ] **Step 3: Change the values** at the listed lines. Add `label: 'SIMULATED'` next to each `freshness`.

- [ ] **Step 4: Run to verify pass**

Run: `pnpm --filter @atp/api test -- options.service scanners.service`
Expected: PASS.

- [ ] **Step 5: Commit** (if under git)

---

### Task 2: Daily candles from the provider, cached by source

**Files:**
- Modify: `apps/api/src/market-data/market-data.provider.ts` (add `getCandles`)
- Modify: `apps/api/src/market-data/yahoo-dev.provider.ts` (implement `getCandles` for `1d`)
- Create: `apps/api/src/market-data/daily-candles.service.ts`
- Modify: `apps/api/src/market-data/market-data.module.ts` (provide the service, import `MongooseModule` for `Candle`)
- Test: `apps/api/src/market-data/daily-candles.service.spec.ts`, `apps/api/src/market-data/yahoo-dev.provider.spec.ts` (extend)

**Interfaces:**
- Produces:
  - `MarketDataProvider.getCandles(symbol: string, interval: '1d', from: Date, to: Date): Promise<ProviderCandle[] | null>`
  - `ProviderCandle = { time: Date; open: number; high: number; low: number; close: number; volume: number }`
  - `DailyCandlesService.getDailyBars(symbol: string, days: number): Promise<{ bars: ProviderCandle[]; source: 'YAHOO_DEV'; label: SourceLabel; freshness: DataFreshness.HISTORICAL }>`
- Consumes: `Candle` schema (`database/schemas/candle.schema.ts`), unique key `{ instrumentId, interval, openTime, source }`.

- [ ] **Step 1: Write the failing tests**

- Yahoo provider: a mocked chart response with 3 daily bars maps to `ProviderCandle[]` with `time` as `Date` from `timestamp` seconds; production without the unlicensed flag returns `null`.
- `DailyCandlesService.getDailyBars('RELIANCE', 300)`: first call fetches from the provider and stores bars; second call with the same range reads from the collection and does not call the provider (spy).
- Provider returns `null`: service returns `bars: []` and does not throw.
- Stored bars are returned in ascending time order.

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm --filter @atp/api test -- daily-candles yahoo-dev.provider`
Expected: FAIL.

- [ ] **Step 3: Implement**

- Yahoo URL: `interval=1d` with `range` derived from `days`. Map `indicators.quote[0]` arrays to `ProviderCandle`, skipping any bar with a null `close`.
- `DailyCandlesService`: resolve or create an `Instrument` document for the symbol (existing `instruments` schema); upsert bars with `{ instrumentId, interval: '1d', openTime, source: 'YAHOO_DEV' }`; read back sorted.

- [ ] **Step 4: Run to verify pass**

Run: `pnpm --filter @atp/api test -- daily-candles yahoo-dev.provider`
Expected: PASS.

- [ ] **Step 5: Commit** (if under git)

---

### Task 2B: Live quote path behind a configuration switch

**Files:**
- Create: `apps/api/src/market-data/truedata.provider.ts`
- Modify: `apps/api/src/market-data/market-data.module.ts` (select provider by `MARKET_DATA_PROVIDER`)
- Modify: `apps/api/src/market-data/market-data.provider.ts` (add `'LICENSED'` to `SourceLabel`)
- Test: `apps/api/src/market-data/truedata.provider.spec.ts`, `apps/api/src/market-data/market-data.module.spec.ts`

**Interfaces:**
- Changes: `SourceLabel = 'DEVELOPMENT' | 'SIMULATED' | 'LICENSED'`.
- Produces: `TrueDataProvider implements MarketDataProvider` with `source: 'TRUEDATA'`, `label: 'LICENSED'`. Freshness for a quote is `classifyQuoteAge` (Phase 1). It returns `null` on any transport failure (no fabricated price).
- Config: `MARKET_DATA_PROVIDER` = `yahoo-dev` (default in development) or `truedata`. `TRUEDATA_*` credentials are read from environment only. `MARKET_DATA_LICENCE_ID` must be set when the provider is `truedata` and `NODE_ENV === 'production'`.

- [ ] **Step 1: Write the failing tests**

- Production, provider `yahoo-dev`: module construction throws (existing Yahoo rule).
- Production, provider `truedata`, no `MARKET_DATA_LICENCE_ID`: throws `MARKET_DATA_LICENCE_MISSING`.
- Provider `truedata` with a fake transport returning a quote: returns `label: 'LICENSED'`, `source: 'TRUEDATA'`, and `freshness` from `classifyQuoteAge`.
- Transport throws: `getQuote` returns `null`.

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm --filter @atp/api test -- truedata.provider market-data.module`
Expected: FAIL.

- [ ] **Step 3: Implement** the provider with an injected transport (so tests never reach TrueData). The real TrueData message mapping is written after API credentials and the API documentation are available (open item in the README).

- [ ] **Step 4: Run to verify pass**

Run: the same command.
Expected: PASS.

- [ ] **Step 5: Commit** (if under git)

---

### Task 3: Split detector (pure)

**Files:**
- Create: `apps/api/src/market-data/split-detector.ts`
- Test: `apps/api/src/market-data/split-detector.spec.ts`

**Interfaces:**
- Produces: `flagSuspectedSplits(bars: ProviderCandle[]): number[]` returns the indexes of bars whose `close / previous close` is below 0.6 or above 1.6 AND whose volume ratio to the previous bar is below 0.5 or above 2.0. Returns the index of the later bar in each pair.

- [ ] **Step 1: Write the failing tests**

- Bars `[100, 101, 50, 51]` with volumes `[1000, 1000, 2000, 2000]`: returns `[2]`. (50% drop, volume doubled: suspected split.)
- Bars `[100, 101, 60, 61]` with volumes `[1000, 1000, 1000, 1000]`: returns `[]`. (Price falls 41%, but volume ratio is 1.0, so it is treated as a real move, not a split.)
- Empty input and single bar: returns `[]`.

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm --filter @atp/api test -- split-detector`
Expected: FAIL.

- [ ] **Step 3: Implement** the rule above with the two thresholds as named constants.

- [ ] **Step 4: Run to verify pass**

Run: `pnpm --filter @atp/api test -- split-detector`
Expected: PASS.

- [ ] **Step 5: Commit** (if under git)

---

### Task 4: EOD screener rows and daily presets

**Files:**
- Create: `apps/api/src/scanners/eod-screener.ts`
- Modify: `apps/api/src/scanners/preset-screeners.ts` (remove fixed prices; add `available`, `reason`)
- Modify: `apps/api/src/scanners/scanners.service.ts` (`runPreset`, `listPresets` read daily bars)
- Test: `apps/api/src/scanners/eod-screener.spec.ts`, `apps/api/src/scanners/scanners.service.spec.ts`

**Interfaces:**
- Produces (`eod-screener.ts`):
  - `computeRow(symbol: string, bars: ProviderCandle[]): EodRow | { skipped: true; reason: 'INSUFFICIENT_HISTORY' | 'SPLIT_SUSPECTED' }`
  - `EodRow = { symbol; close; changePercent; high52: number | null; low52: number | null; breakoutLevel: number; volumeRatio: number | null; splitWarning: boolean }`
- Presets (`preset-screeners.ts`): each gets `requires: 'DAILY' | 'FUNDAMENTALS'`. Fundamental presets (`value-investing`, `monopoly`, `high-dividend-yield`, `blue-chips`, `multibagger`) get `requires: 'FUNDAMENTALS'` and return `available: false, reason: 'FUNDAMENTALS_NOT_CONNECTED'` (D1).
- Daily presets: `breakout` (close > 20-day high of prior 19 bars and volume ratio ≥ 1.5), `possible-breakouts` (within 2% below that level), `52w-high` (within 3% of 252-bar high), `52w-low` (within 10% of 252-bar low), `daily-watchlist` (change > 1% and volume ratio ≥ 1.3).
- Consumes: `computeRelativeVolume` from `strategy/indicators.ts`; `flagSuspectedSplits` from Task 3; `DailyCandlesService` from Task 2.

- [ ] **Step 1: Write the failing tests**

- `computeRow` with 100 bars: `high52` and `low52` are `null`, reason `INSUFFICIENT_HISTORY` (Review Focus 1).
- With 252 bars where bar 200 has a 50% price drop and 2× volume: returns skipped with `SPLIT_SUSPECTED` (Review Focus 3).
- Breakout: prior 19 bars high 100, last bar close 101 with volume 1.6× average → `breakout` matches; with volume 1.2× → does not match.
- Gap in dates (weekend) does not change the 20-bar window (Review Focus 2): build bars with a 3-day gap and assert the same match.
- `listPresets` returns `available: false` for the five fundamental presets with the reason string.
- `runPreset('value-investing')` returns `available: false` and no rows.

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm --filter @atp/api test -- eod-screener scanners.service`
Expected: FAIL.

- [ ] **Step 3: Implement** `computeRow`, the daily match functions, and the fundamental-preset guard. Replace `scanners.service.ts` row source: for each symbol in `UNIVERSE`, `DailyCandlesService.getDailyBars(symbol, 300)`, then `computeRow`. Count skipped rows in the response as `skipped`.

- [ ] **Step 4: Run to verify pass**

Run: `pnpm --filter @atp/api test -- eod-screener scanners.service`
Expected: PASS.

- [ ] **Step 5: Commit** (if under git)

---

### Task 5: Daily levels for stock detail

**Files:**
- Create: `apps/api/src/instruments/levels.ts`
- Modify: `apps/api/src/instruments/instruments.service.ts` (`getCandles` for `1d` uses `DailyCandlesService`)
- Modify: `apps/api/src/instruments/instruments.controller.ts` (`GET instruments/:id/levels`)
- Test: `apps/api/src/instruments/levels.spec.ts`

**Interfaces:**
- Produces: `computeLevels(bars: ProviderCandle[]): { pivot: number; support1: number; support2: number; resistance1: number; resistance2: number; window: 20; freshness: 'HISTORICAL' } | { available: false; reason: 'INSUFFICIENT_HISTORY' }`
- Pivot uses the last 20 bars: `P = (H + L + C) / 3` with H, L the max high and min low of the window and C the last close. `S1 = 2P − H`, `R1 = 2P − L`, `S2 = P − (H − L)`, `R2 = P + (H − L)`.

- [ ] **Step 1: Write the failing tests**

- 20 bars with known highs 110 max, lows 90 min, last close 100: pivot = (110 + 90 + 100) / 3 = 100, S1 = 90, R1 = 110, S2 = 80, R2 = 120. Use `toBeCloseTo(x, 2)`.
- 19 bars → `available: false`.
- Endpoint `GET instruments/:id/levels` returns `freshness: 'HISTORICAL'` and `source: 'YAHOO_DEV'` in development.

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm --filter @atp/api test -- levels`
Expected: FAIL.

- [ ] **Step 3: Implement** `computeLevels` and the endpoint. Keep `getCandles` for intraday intervals (`1m`, `5m`, `15m`, `1h`) on the existing synthetic path, labelled `SIMULATED` (Task 1 done), until Phase 4.

- [ ] **Step 4: Run to verify pass**

Run: `pnpm --filter @atp/api test -- levels`
Expected: PASS.

- [ ] **Step 5: Commit** (if under git)

---

### Task 6: Daily risk limits on paper orders

**Files:**
- Modify: `apps/api/src/risk/risk.service.ts` (add `getDailyRiskState(userId): Promise<{ realizedLossToday: number; openPositions: number; dailyLossLimit: number; maxOpenPositions: number }>`)
- Modify: `apps/api/src/paper-trading/paper-trading.service.ts` (`submitOrder`, before fill)
- Modify: `apps/api/src/paper-trading/paper-trading.module.ts` (import `RiskModule`)
- Test: `apps/api/src/paper-trading/paper-trading.service.spec.ts`, `apps/api/src/risk/risk.service.spec.ts`

**Interfaces:**
- Consumes: `RiskProfile` (`dailyLossLimit`, `maxOpenPositions`), ledger entries of today (IST day boundary), `listPositions`.
- Produces: error `DAILY_LOSS_LIMIT_REACHED` (403) and `MAX_OPEN_POSITIONS_REACHED` (400).

- [ ] **Step 1: Write the failing tests**

- Realised loss today equal to the limit: next BUY rejected with `DAILY_LOSS_LIMIT_REACHED` (Review Focus 5). Check the next order is not created.
- Open positions equal to `maxOpenPositions`: new BUY on a new symbol is rejected; BUY on an existing symbol is allowed.
- Realised loss from yesterday (IST) is not counted.

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm --filter @atp/api test -- risk.service paper-trading.service`
Expected: FAIL.

- [ ] **Step 3: Implement** the day boundary as IST midnight (`UTC+05:30`), sum of negative realised P&L for SELL fills of today, and the two checks before the fill. Read the profile with defaults if none exists (existing schema defaults).

- [ ] **Step 4: Run to verify pass**

Run: `pnpm --filter @atp/api test -- risk.service paper-trading.service`
Expected: PASS.

- [ ] **Step 5: Commit** (if under git)

---

### Task 7: Web and mobile labels and unavailable states

**Files:**
- Modify: `apps/web/src/app/scanners/page.tsx`, `apps/web/src/app/screeners/page.tsx`
- Modify: `apps/mobile/app/discover.tsx`
- Modify: `apps/web/src/lib/api.ts` (types for `source`, `freshness`, `available`, `reason`)

**Interfaces:**
- Consumes: the response fields from Tasks 1, 4 and 5.
- Produces: a small `SourceBadge` (web) and `SourceBadge` (mobile, in `src/components/MobilePrimitives.tsx`) showing `source` and `freshness` text, and an `UnavailableCard` for `available: false` with the reason text.

- [ ] **Step 1: Write the failing tests**

Web: a component test (Playwright or Jest, whichever the web app already uses) rendering a preset with `available: false` shows the reason and no rows. Mobile: the same behaviour in `discover.tsx` (manual check acceptable; record it in the task notes).

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm --filter @atp/web test` (or the existing e2e command in `apps/web/package.json`)
Expected: FAIL.

- [ ] **Step 3: Implement** the badge, the unavailable card, and the type changes.

- [ ] **Step 4: Run to verify pass**

Run: `pnpm --filter @atp/web test` and `pnpm --filter @atp/mobile lint`
Expected: PASS, lint exit 0.

- [ ] **Step 5: Commit** (if under git)

---

### Task 8: Verification

- [ ] **Step 1: Full API suite**

Run: `pnpm --filter @atp/api test`
Expected: PASS.

- [ ] **Step 2: Type-check all apps**

Run: `pnpm --filter @atp/api lint && pnpm --filter @atp/web build`
Expected: exit 0.

- [ ] **Step 3: Smoke test locally**

1. `pnpm dev:api`.
2. `GET /api/v1/scanners/presets` → fundamental presets show `available: false`.
3. `GET /api/v1/instruments/<RELIANCE id>/levels` → `source: YAHOO_DEV`, `freshness: HISTORICAL`.
4. `GET /api/v1/options/chain` → `freshness: SIMULATED`.

- [ ] **Step 4: Commit** (if under git)

---

## Done when

- Tasks 1 to 8 pass their tests.
- Review Focus items 1 to 5 each have a passing test named above.
- No response in this phase shows a synthetic value as `DELAYED` or `LIVE`.
- Fundamental presets never return a number.
