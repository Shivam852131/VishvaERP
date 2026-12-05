# Vishva ERP Consolidation Deliverables (`docs/`)

**Status: Waves 0-7 Central Consolidation, Safe Migrations, Frontend Alignment, CI Workflows, Staging Pilot, `k6` Benchmark & Playwright Browser Verification COMPLETE on local branches (`wave0-foundations` in `vishva erp`, `feat/central-api-integration` in `vishva erp app`). Zero commits pushed and zero live deployments executed.**

All architecture, audit, migration, security, test, benchmark, and cutover/rollback reports are indexed below:

## Core Reports & Architecture

| # | Deliverable | Scope & Status |
|---|---|---|
| 1 | [SOURCE_VERIFICATION_REPORT.md](SOURCE_VERIFICATION_REPORT.md) | Phase 0 GitHub vs ZIP revision snapshot + post-consolidation branch pointer |
| 2 | [WEBSITE_COMPLETE_AUDIT.md](WEBSITE_COMPLETE_AUDIT.md) | Phase 1 Website audit + companion [WEBSITE_ENDPOINTS.csv](WEBSITE_ENDPOINTS.csv) & [WEBSITE_MODELS.csv](WEBSITE_MODELS.csv) |
| 3 | [ANDROID_COMPLETE_AUDIT.md](ANDROID_COMPLETE_AUDIT.md) | Phase 2 Android audit + companion [ANDROID_ENDPOINTS.csv](ANDROID_ENDPOINTS.csv) & [ANDROID_COLLECTIONS.csv](ANDROID_COLLECTIONS.csv) |
| 4 | [API_FEATURE_PARITY_MATRIX.md](API_FEATURE_PARITY_MATRIX.md) | Phase 3 module parity + [API_FEATURE_PARITY.csv](API_FEATURE_PARITY.csv) |
| 5 | [CENTRAL_BACKEND_ARCHITECTURE.md](CENTRAL_BACKEND_ARCHITECTURE.md) | Implemented Waves 0-7 canonical Express + Mongoose architecture & diagrams |
| 6 | [CENTRAL_DATABASE_MIGRATION_PLAN.md](CENTRAL_DATABASE_MIGRATION_PLAN.md) | Safe idempotent migration pipeline (`00_inventory` - `07_rollback`) & quarantine rules |
| 7 | [CENTRAL_SECURITY_AUDIT.md](CENTRAL_SECURITY_AUDIT.md) | Unified security audit + Wave 0-7 & static download hardening status |
| 8 | [PAYMENTS_SUBSCRIPTION_CONSOLIDATION.md](PAYMENTS_SUBSCRIPTION_CONSOLIDATION.md) | Fail-closed multi-tenant Razorpay, `claimPayment` dedup, wallet/fee sync |
| 9 | [REALTIME_NOTIFICATIONS_CONSOLIDATION.md](REALTIME_NOTIFICATIONS_CONSOLIDATION.md) | Socket.IO room guards, FCM/Twilio/notifications consolidation |
| 10 | [STAGING_PILOT_REPORT.md](STAGING_PILOT_REPORT.md) | Multi-college staging pilot verification + Web/Android sync proof |
| 11 | [CROSS_PLATFORM_TEST_REPORT.md](CROSS_PLATFORM_TEST_REPORT.md) | Full executed Website + Android + k6 + Playwright verification results |
| 12 | [PERFORMANCE_AND_SCALING_REPORT.md](PERFORMANCE_AND_SCALING_REPORT.md) | Measured 25-VU k6 latencies, compound indexes, `job_locks`, 1,000-college roadmap |
| 13 | [PRODUCTION_CUTOVER_RUNBOOK.md](PRODUCTION_CUTOVER_RUNBOOK.md) | Step-by-step owner-authorized production cutover procedure |
| 14 | [ROLLBACK_RUNBOOK.md](ROLLBACK_RUNBOOK.md) | Rapid service/DB/ledger rollback triggers & untouched Android standby procedures |
| 15 | [IMPLEMENTATION_CHANGELOG.md](IMPLEMENTATION_CHANGELOG.md) | Exact changelog of Waves 0-7 code, migrations, tests, and CI workflows |

## Specifications & Baseline Design Documents

- Canonical OpenAPI contract: [OPENAPI.yaml](OPENAPI.yaml) (`2.1.0-consolidated`) & API rules: [API_CONTRACT.md](API_CONTRACT.md)
- Endpoint consolidation ledger: [CONSOLIDATION_LEDGER.csv](CONSOLIDATION_LEDGER.csv) (`68` conflict entries marked `consolidated_verified`)
- Baseline planning & design references: [CANONICAL_BACKEND_DECISION.md](CANONICAL_BACKEND_DECISION.md), [CONSOLIDATION_ARCHITECTURE.md](CONSOLIDATION_ARCHITECTURE.md), [DATABASE_ACCESS_STRATEGY.md](DATABASE_ACCESS_STRATEGY.md), [DATABASE_COMPATIBILITY_MATRIX.md](DATABASE_COMPATIBILITY_MATRIX.md), [AUTH_RBAC_CONSOLIDATION.md](AUTH_RBAC_CONSOLIDATION.md), [FRONTEND_INTEGRATION_PLAN.md](FRONTEND_INTEGRATION_PLAN.md), [MODULE_CONSOLIDATION_PLAN.md](MODULE_CONSOLIDATION_PLAN.md), [MIGRATION_RECONCILIATION_PLAN.md](MIGRATION_RECONCILIATION_PLAN.md), [PERFORMANCE_INDEXING_PLAN.md](PERFORMANCE_INDEXING_PLAN.md), [SCALING_OPERATIONS_PLAN.md](SCALING_OPERATIONS_PLAN.md), [STAGING_PILOT_PLAN.md](STAGING_PILOT_PLAN.md), [TEST_STRATEGY_EXECUTION.md](TEST_STRATEGY_EXECUTION.md), [CICD_QUALITY_GATES.md](CICD_QUALITY_GATES.md).
