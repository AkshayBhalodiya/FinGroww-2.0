# Phase 5: Paper depth and account support Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the licence-independent "depth" features from the roadmap's P2 list that Phases 1–4 did not cover: manual close, CSV trade export, paper session snapshot on stream subscribe, login history with single-session revocation, and user support tickets with an admin desk.

**Architecture:** Each feature extends an existing module (`paper-trading`, `realtime`, `auth`, and a new `support` module). Paper features stay paper-only and reuse the existing order path, so the Phase 1 stale-quote and ledger rules apply unchanged. Support tickets are a new Mongo collection with user-scoped access checks.

**Tech Stack:** NestJS 10, Mongoose 8, Jest (`MongoMemoryReplSet` for transactional tests), existing `@atp/types` for shared DTO types.

**Spec:** `docs/fingroww-integration-plan.md` §4.4 (P7, P8, P11), §4.7 (U4, U8), §5 (items 6 and 7), §6 (P2 list), §7 (acceptance criteria). The FinGroww sources named in §4 apply per task.

## Global Constraints

- Paper-only: no code path reaches a broker (§7 item 5).
- Every API response that carries market data labels its source and freshness (§7 item 3), using the existing `DEVELOPMENT` / `SIMULATED` / `STALE` labels.
- Accounts and tickets are tied to the authenticated user ID, never to a name (§5 item 6).
- MongoDB only; no file or JSON fallback (§5 item 7).
- No secret value in code, tests, logs, or responses.
- Do not commit `.env` or `.claude/settings.local.json`.

## Review Focus

1. A manual close with no fresh quote must be rejected with `STALE_FEED`, not filled at an old or made-up price. Test: Task 2.
2. CSV cells that start with `=`, `+`, `-`, or `@` must be neutralised so that a spreadsheet does not run them as formulas. Test: Task 1.
3. A user must not read another user's ticket, and must not revoke another user's session, by guessing an ID. Test: Tasks 3 and 4.
4. A user who revokes a session that is already revoked, or belongs to someone else, gets 404, not 200. Test: Task 3.
5. A session-snapshot on subscribe must not send a different user's paper account. Test: Task 5.

## Scope decisions (rulings)

- **In:** P11, P8 (manual close only), P7 (snapshot on subscribe, uses the Phase 4 `paper.session` event), U4 (login history and single-session revoke), U8 (support tickets).
- **Out, with reasons:**
  - P8 modify SL/target: `paper-order.schema.ts` has no stop or target fields. Adding them changes the ledger model, so it is a separate phase.
  - P10 walk-forward and regime report: needs more stored history than the current bar store holds.
  - A3 position guardian, J4 sector exposure: need a sector mapping source that is not licensed or chosen yet.
  - U2 Google sign-in: needs an OAuth client. That is a credential and product decision, so it is not started here.
  - U6 RBAC editor, U7 bulk actions: scope creep for this phase.
  - G3, G5: G5 needs the option data licence; G3 is independent and can go in Phase 6.

---

### Task 1: Paper trades CSV export (P11)

**Files:**
- Create: `apps/api/src/paper-trading/paper-csv.ts`, `apps/api/src/paper-trading/paper-csv.spec.ts`
- Modify: `apps/api/src/paper-trading/paper-trading.service.ts`, `apps/api/src/paper-trading/paper-trading.controller.ts`

**Interfaces:**
- Consumes: the paper fills and orders already read by `paper-trading.service.ts`.
- Produces: `toTradesCsv(rows: TradeCsvRow[]): string` in `paper-csv.ts`; `GET /paper-trading/export/trades.csv?accountId=` returning `text/csv` with `Content-Disposition: attachment`.

- [ ] **Step 1: Write the failing test** in `paper-csv.spec.ts`: header row is `symbol,side,quantity,price,fees,filledAt,label`; a `symbol` of `=HYPERLINK("x")` is written as `'=HYPERLINK("x")` (quoted, prefixed); a value containing a comma is quoted; every data row ends with `label` value `SIMULATED`.
- [ ] **Step 2: Run** `cd apps/api && npx jest --runInBand paper-csv` and check it fails with "module not found".
- [ ] **Step 3: Implement** `toTradesCsv` in `paper-csv.ts`. Escape per RFC 4180 and neutralise formula-leading characters.
- [ ] **Step 4: Run** the same test and check it passes.
- [ ] **Step 5: Add a service test** in `paper-trading.service.spec.ts`: `exportTradesCsv(userId, accountId)` returns the header plus one row per filled order of that user's account, and throws 404 for another user's account.
- [ ] **Step 6: Implement** `exportTradesCsv` in the service, and the controller route with `Content-Disposition: attachment; filename="paper-trades.csv"`.
- [ ] **Step 7: Run** `npx jest --runInBand paper-trading` and check it passes.
- [ ] **Step 8: Commit** `feat(paper): trades CSV export with formula-injection guard`.

### Task 2: Manual close of a paper position (P8, close only)

**Files:**
- Modify: `apps/api/src/paper-trading/paper-trading.service.ts`, `apps/api/src/paper-trading/paper-trading.controller.ts`, `apps/api/src/paper-trading/paper-trading.service.spec.ts`

**Interfaces:**
- Consumes: the existing market-order path and quote freshness check (`quote-freshness.ts`).
- Produces: `closePosition(userId, accountId, symbol, idempotencyKey)`; `POST /paper-trading/positions/:symbol/close` with body `{ accountId, idempotencyKey }`.

- [ ] **Step 1: Write the failing tests:**
  - An open long of 10 is closed by one opposite-side MARKET order for 10 at the fresh quote.
  - With a stale quote, it returns `STALE_FEED` (503) and creates no order.
  - With no open position, it returns 404.
  - Calling twice with the same `idempotencyKey` creates one order.
  - The same key sent for a different symbol is a new request, not a replay.
- [ ] **Step 2: Run** `npx jest --runInBand paper-trading.service` and check the new tests fail.
- [ ] **Step 3: Implement** `closePosition` by delegating to the existing order method. Do not write any ledger entry directly.
- [ ] **Step 4: Run** the same tests and check they pass.
- [ ] **Step 5: Run** `npx jest --runInBand paper-ledger.integration` and check the ledger invariants still pass.
- [ ] **Step 6: Commit** `feat(paper): manual close of an open position`.

### Task 3: Login history and single-session revoke (U4)

**Files:**
- Modify: `apps/api/src/auth/auth.service.ts`, `apps/api/src/auth/auth.controller.ts`, `apps/api/src/auth/auth.service.spec.ts`
- Create: `apps/api/src/database/schemas/login-event.schema.ts`

**Interfaces:**
- Consumes: `AuthSession` (`database/schemas/auth-session.schema.ts`) and the login path in `auth.service.ts`.
- Produces: `LoginEvent {userId, outcome: 'SUCCESS'|'FAILURE', ipAddress?, userAgent?, createdAt}` in collection `loginEvents`; `GET /auth/login-history` (last 50 for the current user); `DELETE /auth/sessions/:id` (revokes one session).

- [ ] **Step 1: Write the failing tests:**
  - A successful login writes one `SUCCESS` event; a wrong password writes one `FAILURE` event for the known user. The stored event has no password or token field.
  - Revoking one of the user's own sessions sets `revoked: true` and makes its refresh token fail.
  - Revoking another user's session returns 404 and changes nothing.
  - Revoking an already-revoked session returns 404.
- [ ] **Step 2: Run** `npx jest --runInBand auth.service` and check the new tests fail.
- [ ] **Step 3: Implement** the schema, the event writes in the login path, and the two endpoints.
- [ ] **Step 4: Run** the same tests and check they pass.
- [ ] **Step 5: Commit** `feat(auth): login history and single-session revoke`.

### Task 4: Support tickets with admin desk (U8)

**Files:**
- Create: `apps/api/src/support/support.module.ts`, `support.controller.ts`, `support.service.ts`, `support.service.spec.ts`, `apps/api/src/database/schemas/support-ticket.schema.ts`
- Modify: `apps/api/src/app.module.ts`

**Interfaces:**
- Consumes: `JwtAuthGuard` and the admin role guard already used by `admin/admin.controller.ts`.
- Produces: `SupportTicket {userId, subject (max 120), status: 'OPEN'|'ANSWERED'|'CLOSED', messages: [{authorRole: 'USER'|'ADMIN', body (max 4000), createdAt}]}`; `POST /support/tickets`, `GET /support/tickets` (own only), `GET /support/tickets/:id` (own only), `GET /admin/support/tickets` (admin), `POST /admin/support/tickets/:id/reply` (admin; sets `ANSWERED`).

- [ ] **Step 1: Write the failing tests:**
  - A user creates a ticket; it appears in their list and not in another user's list.
  - A user reading another user's ticket by ID gets 404.
  - A non-admin calling the admin list gets 403.
  - An admin reply sets status `ANSWERED` and appends an `ADMIN` message.
  - A user message longer than 4000 characters is rejected with 400.
- [ ] **Step 2: Run** `npx jest --runInBand support` and check it fails with "module not found".
- [ ] **Step 3: Implement** the schema, the service, the two controllers, and the module. Register the module in `app.module.ts`.
- [ ] **Step 4: Run** the same tests and check they pass.
- [ ] **Step 5: Commit** `feat(support): user tickets and admin reply desk`.

### Task 5: Paper session snapshot on stream subscribe (P7)

**Files:**
- Modify: `apps/api/src/realtime/realtime.service.ts`, `apps/api/src/paper-automation/paper-automation.service.ts`
- Test: `apps/api/src/realtime/realtime.service.spec.ts` (create)

**Interfaces:**
- Consumes: the `paper.session` event from Phase 4 and the `AutomationSettings` read in `paper-automation.store.ts`.
- Produces: on subscribe to a paper room, the server sends one `paper.session` snapshot for that user's own account only, with `label: 'SIMULATED'` and `freshness` set to the time of the last tick.

- [ ] **Step 1: Write the failing tests:**
  - Subscribing sends one snapshot with the subscriber's own account state.
  - A subscriber with no account gets an empty snapshot, not another user's data.
  - The snapshot carries `label: 'SIMULATED'`.
- [ ] **Step 2: Run** `npx jest --runInBand realtime` and check the tests fail.
- [ ] **Step 3: Implement** the snapshot in the subscribe handler, reading only through the paper-automation store.
- [ ] **Step 4: Run** the same tests and check they pass.
- [ ] **Step 5: Commit** `feat(realtime): paper session snapshot on subscribe`.

### Task 6: Verification and closing check

- [ ] **Step 1:** Run `cd apps/api && npx tsc --noEmit -p tsconfig.json` and check exit 0.
- [ ] **Step 2:** Run `timeout 590000 npx jest --runInBand` and check every suite passes. Serial run only; the Mongo suites fail in parallel.
- [ ] **Step 3:** Run `pnpm --filter @atp/api lint` and check exit 0.
- [ ] **Step 4:** Record the counts in the ledger and in the PR description. Do not claim a live smoke test unless one was run.

## Done when

- Each feature in Tasks 1–5 has its tests passing, with the Review Focus items covered.
- Full API suite, typecheck and lint pass on the Phase 5 branch.
- The Phase 5 PR is opened for review; it is not merged without your confirmation.
