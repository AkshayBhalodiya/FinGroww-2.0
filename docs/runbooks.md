# Operations, Backup & Incident Runbooks

## 1. Market Data Provider Outage
1. Check `GET /api/v1/admin/health` and `GET /api/v1/admin/data-status`.
2. Confirm `MarketGateway` marks snapshots `STALE` when upstream quotes fail.
3. Verify `PaperTradingService` and `SetupsService` reject new fills/applications on `STALE` feeds (`503 STALE_FEED` / `400 SETUP_DATA_NOT_FRESH`).

## 2. Queue Backlog / Worker Failure
1. Check `GET /api/v1/admin/jobs` and `GET /ready` (Redis connectivity).
2. Inspect `outbox` collection for `state: "DEAD_LETTER"` or `attempts > 5`.
3. Restart `apps/worker` (`pnpm dev:worker`) after resolving Redis/MongoDB connectivity.

## 3. MongoDB Backup & Restore Drill
1. Take snapshot / `mongodump --uri="$MONGODB_URI" --out=./backup-$(date +%F)`.
2. Restore into an isolated staging database (`mongorestore`).
3. Reconcile `paperAccounts.cashBalance` against `paperLedgerEntries` sum and verify `auditLogs` and `users` counts match.

## 4. Deployment Rollback
1. Keep `BROKER_EXECUTION_ENABLED=false` unless explicitly approved.
2. Disable new feature flags in `systemConfigs` before rolling back container/build artifacts.
3. Re-verify `GET /health` and `GET /ready` after rollback.
