# Phase 3: Account Security, Privacy and Admin Governance Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the security gaps found in the current code (default secrets, payment webhook race), add TOTP MFA, finish the account deletion flow, and add maker-checker approvals and feature flags for admin changes that are needed for launch.

**Architecture:** TOTP lives in a small `mfa` module with pure RFC 6238 functions; secrets are encrypted at rest with AES-256-GCM using a key from the environment. Approvals are a generic collection (`admin_approvals`) that stores a proposed action and applies it only when a different super admin approves. Feature flags are a collection read through a guard decorator.

**Tech Stack:** NestJS 10, Mongoose 8, Jest, Node `crypto` (no new packages for TOTP; RFC 6238 is implemented directly, using HMAC-SHA1 with `crypto.createHmac`).

**Spec:** `docs/fingroww-integration-plan.md` section 4.7 (U1 to U13); `docs/blueprint-v2-implementation.md` section 12 (Security and Privacy), section 13 (Testing matrix).

**Depends on:** Nothing in Phase 1 or 2. Phase 4 (kill switch and limit changes) depends on the approvals in Task 4.

## Findings from the current code (drive the tasks below)

1. `config/env.config.ts`: `jwtAccessSecret` and `jwtRefreshSecret` fall back to committed dev strings even in production. Nothing stops a production start with the defaults.
2. `subscriptions/subscriptions.service.ts`: `verifyWebhookSignature` falls back to `'dev-webhook-secret'` when `PAYMENT_WEBHOOK_SECRET` is unset.
3. `subscriptions/subscriptions.service.ts`: the duplicate check is `findOne` then `create`. The `webhook-event` schema has a unique `eventId`, so a race produces an `11000` error (HTTP 500), not a clean duplicate response.
4. `users/users.controller.ts` already has `GET me/export` and `POST/DELETE me/deletion-request`. Phase 3 completes them (the hard delete and the grace period are missing). This corrects an earlier note that called them missing.
5. `database/schemas/user.schema.ts` already has `mfaEnabled`, but no secret, no recovery codes, and no login step-up.
6. No approvals or feature flags exist.

## Decisions taken in this plan

| # | Decision | Why |
|---|---|---|
| D1 | Production refuses to start if any JWT secret or the webhook secret is a dev default. Development keeps the defaults with a warning log. | Finding 1 and 2. |
| D2 | TOTP: 6 digits, 30-second step, SHA-1 (the RFC 6238 default that authenticator apps use), ±1 step window. The last accepted step is stored to block replay. | Standard authenticator-app compatibility. |
| D3 | MFA secret encrypted with AES-256-GCM. Key from `MFA_ENCRYPTION_KEY` (32 bytes, base64). Recovery codes: 10 codes, stored as SHA-256 hashes, single use. | Secret must not be readable from a database dump. |
| D4 | Deletion: request sets `deletionRequestedAt`; a worker job hard-deletes accounts 14 days after request. Login during the grace period cancels the request. | Standard grace period; the spec does not set a number, so 14 days is my call. |
| D5 | Maker-checker covers: role changes to `ADMIN` or `SUPER_ADMIN`, and manual subscription grants. Proposer cannot approve their own request. Approvals expire after 72 hours. | Launch requirement (§8a item 5). Other actions are added later. |
| D6 | Feature flags: boolean `enabled` plus optional `allowRoles`. Read by a guard. Changing a flag goes through no approval in Phase 3 (flags are reversible). | Keeps the first version small. |

## Global Constraints

- Secrets (`JWT_*`, `PAYMENT_WEBHOOK_SECRET`, `MFA_ENCRYPTION_KEY`) are read from environment only. No secret value appears in code, tests, logs, or API responses.
- Errors use the existing envelope: `{ code, message }` with HTTP status, as in `paper-trading.service.ts`.
- Every admin action writes an audit record through `AuditService.record` (existing).
- Role checks use the existing `@Roles(...)` decorator and `RolesGuard`.
- No new npm packages.

## Review Focus

1. Production start with the dev JWT secret must fail, not warn. Expected: process exits with code 1 and a message naming the variable.
2. Two identical webhook deliveries arriving at the same moment must produce one subscription change and one `200` response. Expected: second request gets `{ duplicate: true }`, not a 500.
3. A TOTP code cannot be used twice within its window. Expected: second use returns `INVALID_MFA_CODE`.
4. A super admin cannot approve their own maker-checker request. Expected: `APPROVAL_SELF_REVIEW_FORBIDDEN` (403).
5. A user who logs in during the deletion grace period keeps the account, and the scheduled hard delete does not run for them. Expected: `deletionRequestedAt` cleared, job skips the account.

---

## File Structure

| File | Status | Responsibility |
|---|---|---|
| `apps/api/src/config/env.config.ts` | Modify | Expose `isProduction`; fail fast on dev secrets in production (D1) |
| `apps/api/src/config/secrets.guard.ts` | Create | Pure check: list of insecure secret names given env |
| `apps/api/src/main.ts` | Modify | Call the secret check before `listen` |
| `apps/api/src/subscriptions/subscriptions.service.ts` | Modify | Require webhook secret in production; catch duplicate `eventId` |
| `apps/api/src/mfa/totp.ts` | Create | Pure: RFC 6238 code generation and verification with step tracking |
| `apps/api/src/mfa/mfa-crypto.ts` | Create | Pure: AES-256-GCM encrypt/decrypt for the secret |
| `apps/api/src/mfa/mfa.service.ts` | Create | Enrol, confirm, disable, recovery codes |
| `apps/api/src/mfa/mfa.controller.ts` | Create | `POST mfa/enrol`, `POST mfa/confirm`, `POST mfa/disable`, `POST mfa/recovery/regenerate` |
| `apps/api/src/mfa/mfa.module.ts` | Create | Module wiring |
| `apps/api/src/database/schemas/user.schema.ts` | Modify | Add `mfaSecretEncrypted`, `mfaLastStep`, `mfaRecoveryCodeHashes` |
| `apps/api/src/auth/auth.service.ts` | Modify | Login step-up when `mfaEnabled` (`login` method) |
| `apps/api/src/auth/dto/auth.dto.ts` | Modify | Optional `mfaCode` on login |
| `apps/api/src/users/users.service.ts` | Modify | Grace-period request, cancel-on-login |
| `apps/worker/src/account-deletion.ts` | Create | Scheduled hard delete (D4) |
| `apps/worker/src/main.ts` | Modify | Register the deletion job |
| `apps/api/src/database/schemas/approval.schema.ts` | Create | `admin_approvals` collection |
| `apps/api/src/admin/approvals.service.ts` | Create | Propose, approve, reject, apply (D5) |
| `apps/api/src/admin/approvals.controller.ts` | Create | Admin endpoints |
| `apps/api/src/admin/admin.module.ts` | Modify | Register approvals |
| `apps/api/src/database/schemas/feature-flag.schema.ts` | Create | `feature_flags` collection |
| `apps/api/src/feature-flags/feature-flags.service.ts`, `.controller.ts`, `.guard.ts`, `.module.ts` | Create | Flags CRUD, public read, `@RequireFlag` guard (D6) |

---

### Task 1: Refuse dev secrets in production

**Files:**
- Create: `apps/api/src/config/secrets.guard.ts`
- Modify: `apps/api/src/main.ts`
- Test: `apps/api/src/config/secrets.guard.spec.ts`

**Interfaces:**
- Produces: `findInsecureSecrets(env: NodeJS.ProcessEnv): string[]` returns the names of `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `PAYMENT_WEBHOOK_SECRET` that are unset or equal to a known dev default, but only when `NODE_ENV === 'production'`. Returns `[]` otherwise.

- [ ] **Step 1: Write the failing tests**

- `NODE_ENV=production`, no `JWT_ACCESS_SECRET`: returns it in the list.
- `NODE_ENV=production`, `JWT_ACCESS_SECRET` set to `'dev-access-secret-change-in-production-32ch'`: returns it.
- `NODE_ENV=production`, all three set to strong random values: returns `[]`.
- `NODE_ENV=development`, no secrets set: returns `[]`.

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm --filter @atp/api test -- secrets.guard`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement** `findInsecureSecrets`. In `main.ts`, before `app.listen`, call it; if non-empty, `console.error` the names and `process.exit(1)` (Review Focus 1).

- [ ] **Step 4: Run to verify pass**

Run: `pnpm --filter @atp/api test -- secrets.guard`
Expected: PASS.

- [ ] **Step 5: Commit** (if under git)

---

### Task 2: Payment webhook hardening

**Files:**
- Modify: `apps/api/src/subscriptions/subscriptions.service.ts` (`verifyWebhookSignature`, `handlePaymentWebhook`)
- Test: `apps/api/src/subscriptions/subscriptions.service.spec.ts`

**Interfaces:**
- Changes: `verifyWebhookSignature` throws `ServiceUnavailableException({ code: 'WEBHOOK_NOT_CONFIGURED' })` in production when `PAYMENT_WEBHOOK_SECRET` is unset (no default).
- Changes: `handlePaymentWebhook` wraps the `webhookModel.create` in try/catch; on `11000` returns `{ processed: true, duplicate: true }` without applying the subscription change again.

- [ ] **Step 1: Write the failing tests**

- Production, secret unset: `verifyWebhookSignature` throws `WEBHOOK_NOT_CONFIGURED`.
- Two concurrent calls with the same `eventId` (mock `webhookModel.create` to throw `11000` on the second): exactly one subscription update call; second response `duplicate: true` (Review Focus 2).
- Valid HMAC still verifies; altered body fails.

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm --filter @atp/api test -- subscriptions.service`
Expected: FAIL.

- [ ] **Step 3: Implement** the changes. Apply the subscription update only after `create` succeeds, so the duplicate path never reaches it.

- [ ] **Step 4: Run to verify pass**

Run: `pnpm --filter @atp/api test -- subscriptions.service`
Expected: PASS.

- [ ] **Step 5: Commit** (if under git)

---

### Task 3: TOTP primitives (pure)

**Files:**
- Create: `apps/api/src/mfa/totp.ts`
- Create: `apps/api/src/mfa/mfa-crypto.ts`
- Test: `apps/api/src/mfa/totp.spec.ts`, `apps/api/src/mfa/mfa-crypto.spec.ts`

**Interfaces:**
- Produces (`totp.ts`):
  - `generateSecret(): string` (20 random bytes, base32)
  - `totpAt(secretBase32: string, unixSeconds: number): string` (6 digits, step 30, SHA-1)
  - `verifyTotp(secretBase32: string, code: string, nowSeconds: number, lastStep: number | null): { ok: true; step: number } | { ok: false }` — checks steps `current−1`, `current`, `current+1`; rejects a step `≤ lastStep`.
  - `otpauthUri(secretBase32: string, accountEmail: string, issuer: string): string`
- Produces (`mfa-crypto.ts`): `encryptSecret(plain: string, keyBase64: string): string` and `decryptSecret(payload: string, keyBase64: string): string`. Payload is `iv:tag:ciphertext` base64.

- [ ] **Step 1: Write the failing tests**

- RFC 6238 test vector: secret = ASCII `"12345678901234567890"` (base32 `GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ`), time 59 s → code `287082` (the 8-digit RFC value `94287082` truncated to 6 digits = `287082`). Assert `totpAt(secret, 59) === '287082'`.
- `verifyTotp` accepts the code for the previous step (time − 30 s); rejects a code for two steps ago.
- Replay: `verifyTotp(secret, code, now, lastStep = step)` returns `{ ok: false }` (Review Focus 3).
- Encrypt then decrypt returns the original; decrypt with a different key throws; two encryptions of the same text differ (random IV).

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm --filter @atp/api test -- totp mfa-crypto`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement.** Base32 encoding is written in-file (RFC 4648 alphabet). Use `crypto.createHmac('sha1', key)`, dynamic truncation per RFC 4226. Use `crypto.createCipheriv('aes-256-gcm', key, iv)`.

- [ ] **Step 4: Run to verify pass**

Run: `pnpm --filter @atp/api test -- totp mfa-crypto`
Expected: PASS.

- [ ] **Step 5: Commit** (if under git)

---

### Task 4: MFA enrolment, login step-up, recovery codes

**Files:**
- Create: `apps/api/src/mfa/mfa.service.ts`, `mfa.controller.ts`, `mfa.module.ts`
- Modify: `apps/api/src/database/schemas/user.schema.ts` (add `mfaSecretEncrypted?: string`, `mfaLastStep?: number`, `mfaRecoveryCodeHashes?: string[]`)
- Modify: `apps/api/src/auth/auth.service.ts` (`login`)
- Modify: `apps/api/src/auth/dto/auth.dto.ts` (`mfaCode?: string` on login)
- Modify: `apps/api/src/app.module.ts` (import `MfaModule`)
- Test: `apps/api/src/mfa/mfa.service.spec.ts`, `apps/api/src/auth/auth.service.spec.ts` (extend)

**Interfaces:**
- Produces:
  - `MfaService.enrol(userId): Promise<{ otpauthUri: string; secretForManualEntry: string }>` (stores encrypted secret; `mfaEnabled` still false)
  - `MfaService.confirm(userId, code): Promise<{ recoveryCodes: string[] }>` (verifies code, sets `mfaEnabled: true`, `mfaLastStep`; returns 10 recovery codes once)
  - `MfaService.disable(userId, password, code): Promise<{ disabled: true }>`
  - `MfaService.regenerateRecoveryCodes(userId, code): Promise<{ recoveryCodes: string[] }>`
  - `MfaService.verifyLoginCode(user, code): Promise<boolean>` — accepts TOTP or an unused recovery code (recovery code is then removed from the list).
- Login: if `user.mfaEnabled` and no `mfaCode`, respond `401 { code: 'MFA_REQUIRED' }`. If `mfaCode` is wrong, `401 { code: 'INVALID_MFA_CODE' }`.

- [ ] **Step 1: Write the failing tests**

- Enrol → confirm with the correct code: `mfaEnabled` true, 10 recovery codes returned, stored list has 10 hashes, no plain code stored.
- Login with `mfaEnabled` and no code → `MFA_REQUIRED`.
- Login with a correct TOTP → succeeds; reusing the same code within the window → `INVALID_MFA_CODE` (Review Focus 3).
- Login with a recovery code → succeeds once; second use fails.
- Disable without a valid password → rejected.

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm --filter @atp/api test -- mfa.service auth.service`
Expected: FAIL.

- [ ] **Step 3: Implement.** Encrypt with `MFA_ENCRYPTION_KEY` (throw at startup if missing when MFA is used). Recovery codes: 10 random 10-character codes; store SHA-256 hex. Use `findOneAndUpdate` with `mfaLastStep: { $lt: step }` to set the step atomically (replay guard).

- [ ] **Step 4: Run to verify pass**

Run: `pnpm --filter @atp/api test -- mfa.service auth.service`
Expected: PASS.

- [ ] **Step 5: Commit** (if under git)

---

### Task 5: Deletion grace period and scheduled hard delete

**Files:**
- Modify: `apps/api/src/users/users.service.ts` (`requestDeletion` exists; add cancel-on-login, and a `status` for the grace period)
- Modify: `apps/api/src/auth/auth.service.ts` (`login` clears `deletionRequestedAt`)
- Create: `apps/worker/src/account-deletion.ts`
- Modify: `apps/worker/src/main.ts` (register the job, daily)
- Test: `apps/api/src/users/users.service.spec.ts`, `apps/worker/src/account-deletion.spec.ts`

**Interfaces:**
- Produces: `runAccountDeletion(now: Date): Promise<{ deleted: number; skipped: number }>` in the worker. Deletes users with `deletionRequestedAt <= now − 14 days`, and removes their paper accounts, orders, ledger entries, journal entries, watchlists, alerts, sessions, and consents. Writes one audit record per user with `action: 'ACCOUNT_HARD_DELETED'` and no personal data in the record.
- Constant: `DELETION_GRACE_DAYS = 14` (D4).

- [ ] **Step 1: Write the failing tests**

- User with `deletionRequestedAt` 15 days ago → deleted with all related collections; audit record written without email (Review Focus 5 is about the skip case below).
- User with `deletionRequestedAt` 5 days ago → not deleted.
- User who logs in on day 5: `deletionRequestedAt` cleared, and the job on day 15 skips them (Review Focus 5).
- Export (`GET me/export`) output contains the user's profile, orders, journal, and alerts (existing endpoint; add an assertion on the keys).

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm --filter @atp/api test -- users.service && pnpm --filter @atp/worker test -- account-deletion`
Expected: FAIL.

- [ ] **Step 3: Implement.** Use a single function for the cascade so it can be tested with the in-memory collections. Run the worker job with an injected `now` for tests.

- [ ] **Step 4: Run to verify pass**

Run: the same two commands.
Expected: PASS.

- [ ] **Step 5: Commit** (if under git)

---

### Task 6: Maker-checker approvals (D5)

**Files:**
- Create: `apps/api/src/database/schemas/approval.schema.ts`
- Create: `apps/api/src/admin/approvals.service.ts`, `approvals.controller.ts`
- Modify: `apps/api/src/admin/admin.module.ts`
- Test: `apps/api/src/admin/approvals.service.spec.ts`

**Interfaces:**
- Schema `Approval`: `{ action: 'SET_ROLE' | 'GRANT_SUBSCRIPTION'; payload: Record<string, unknown>; requestedBy: ObjectId; status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXPIRED' | 'APPLIED'; reviewedBy?: ObjectId; expiresAt: Date }`.
- `ApprovalsService.propose(actor, action, payload): Promise<Approval>`
- `ApprovalsService.approve(actor, id): Promise<Approval>` — throws `APPROVAL_SELF_REVIEW_FORBIDDEN` if `actor.id === requestedBy`; applies the action on success; status `APPLIED`.
- `ApprovalsService.reject(actor, id, reason)`.
- Who may do what: `propose` needs `ADMIN` or `SUPER_ADMIN`; `approve` and `reject` need `SUPER_ADMIN`.
- Expiry: an approval past `expiresAt` cannot be approved (`APPROVAL_EXPIRED`).

- [ ] **Step 1: Write the failing tests**

- Admin proposes `SET_ROLE` to `ADMIN` for user X; the user's role is unchanged until a different super admin approves.
- Same super admin proposes and approves → `APPROVAL_SELF_REVIEW_FORBIDDEN` (Review Focus 4).
- Approval after 72 hours → `APPROVAL_EXPIRED`.
- Rejection leaves the role unchanged and records `reason`.
- Each step writes an audit record.

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm --filter @atp/api test -- approvals.service`
Expected: FAIL.

- [ ] **Step 3: Implement.** Apply by calling the same functions the direct admin endpoints use today (`users` role update), so there is one code path for the change itself. Approval status change and the apply step run in one transaction.

- [ ] **Step 4: Run to verify pass**

Run: `pnpm --filter @atp/api test -- approvals.service`
Expected: PASS.

- [ ] **Step 5: Commit** (if under git)

---

### Task 7: Feature flags (D6)

**Files:**
- Create: `apps/api/src/database/schemas/feature-flag.schema.ts`
- Create: `apps/api/src/feature-flags/feature-flags.service.ts`, `.controller.ts`, `.guard.ts`, `.module.ts`
- Modify: `apps/api/src/app.module.ts`
- Test: `apps/api/src/feature-flags/feature-flags.service.spec.ts`

**Interfaces:**
- Schema `FeatureFlag`: `{ key: string (unique); enabled: boolean; allowRoles: UserRole[] }`.
- `FeatureFlagsService.isEnabled(key: string, role: UserRole): Promise<boolean>` — `false` when flag missing (safe default), `enabled && (allowRoles empty || allowRoles includes role)`.
- `RequireFlag(key)` decorator + `FeatureFlagGuard` returns `403 { code: 'FEATURE_DISABLED' }`.
- Routes: `GET feature-flags` (public, returns `{ key, enabled }` only, no `allowRoles`), `PUT admin/feature-flags/:key` (`SUPER_ADMIN`, audited).

- [ ] **Step 1: Write the failing tests**

- Missing flag → `isEnabled` false.
- Flag enabled, `allowRoles: []` → true for every role.
- Flag enabled, `allowRoles: ['PRO']` → true for PRO, false for FREE.
- Guarded route returns `FEATURE_DISABLED` when the flag is off.
- Public `GET feature-flags` response has no `allowRoles` field.

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm --filter @atp/api test -- feature-flags`
Expected: FAIL.

- [ ] **Step 3: Implement** the schema, service, guard, decorator, and controller. Cache flags for 10 seconds in memory (same pattern as `trading_control_service` `get_ai_limits`).

- [ ] **Step 4: Run to verify pass**

Run: `pnpm --filter @atp/api test -- feature-flags`
Expected: PASS.

- [ ] **Step 5: Commit** (if under git)

---

### Task 8: Verification

- [ ] **Step 1:** `pnpm --filter @atp/api test` and `pnpm --filter @atp/worker test`. Expected: PASS.
- [ ] **Step 2:** `pnpm --filter @atp/api lint`. Expected: exit 0.
- [ ] **Step 3: Production start check.** `NODE_ENV=production pnpm --filter @atp/api start` without secrets. Expected: exit 1 and a message naming the missing variables.
- [ ] **Step 4: MFA smoke test.** Enrol with an authenticator app, confirm, log out, log in with the password only → `MFA_REQUIRED`. Log in with the app code → succeeds.

## Done when

- Tasks 1 to 8 pass their tests.
- Review Focus items 1 to 5 each have a passing test named above.
- No dev default secret starts in production.
- The deletion job's test shows that a login during the grace period cancels the deletion.
