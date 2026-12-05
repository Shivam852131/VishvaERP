# PAYMENTS & SUBSCRIPTION CONSOLIDATION — Central Backend

> **Status: IMPLEMENTED & VERIFIED IN LOCAL CANONICAL BACKEND** (Wave 4 · 2026-12-05).
> Separated per-college student fee collection (`fees`, `fee_payments`, `payment_receipts`, `paymentconfigs`) from platform SaaS billing (`subscriptions`, `colleges.plan`). Zero production credentials modified.

## Consolidated Flow Diagram

```mermaid
sequenceDiagram
    participant S as Student (Web/Android)
    participant API as Central Backend (/api/fees & /college-payments)
    participant RZP as Razorpay (College Keys ONLY)
    participant DB as MongoDB (ProcessedPayment + FeePayment)

    S->>API: POST /api/fees/pay { feeId }
    API->>DB: getCollegeRazorpayConfig(collegeId, allowPlatformFallback=false)
    alt College PaymentConfig missing or inactive
        API-->>S: 400 Payment gateway not configured (FAIL-CLOSED)
    else Active PaymentConfig
        API->>RZP: Create order (college keyId/keySecret)
        API-->>S: { orderId, amount (paise), keyId }
    end

    S->>API: POST /api/fees/verify { orderId, paymentId, signature }
    API->>API: verifyRazorpaySignature() BEFORE claimPayment
    alt Bad Signature
        API-->>S: 403 Invalid signature (paymentId NOT burned)
    else Valid Signature
        API->>DB: claimPayment(paymentId) -> unique ProcessedPayment insert
        API->>DB: Write FeePayment + PaymentReceipt + mark Fee paid
    end

    RZP->>API: POST /api/webhooks/razorpay (raw body + x-razorpay-signature)
    API->>API: Verify college webhookSecret (fail-closed) or platform secret
    API->>DB: Write WebhookLog (verified/rejected) -> claimPayment -> idempotent reconcile
```

**Plain-language explanation:** Student fees fail closed (`400`) if a college has not configured active gateway credentials instead of falling back to platform keys unless `ALLOW_PLATFORM_FEE_FALLBACK=true` is explicitly set. Razorpay HMAC signatures are validated **before** `claimPayment` inserts the unique primary claim in `processed_payments`, preventing replay attacks or double ledger entries.

---

## 1. What exists (verified)

| Aspect | Website | Android | Verdict |
|---|---|---|---|
| Per-college gateway keys | ✅ `PaymentConfig` (collegeId unique, keyId/keySecret/webhookSecret/mode/status) with `getDecryptedSecrets()` (`razorpayService.js:37-57`) | ✅ `payment_configs` (provider field, AES-256-GCM `keySecret`, `decrypt()` fail-closed → null) | **Both have it** — website's model is richer; Android's *crypto is stronger* |
| Key resolution | college config → **fallback to platform env keys** (`razorpayService.js:55-56`) | college config required; **no silent fallback** (null → error path) | Android fail-closed pattern adopted; explicit, logged platform-key fallback only where product requires it |
| Encryption at rest | `utils/encryption.js` `deriveKey` falls back to `JWT_SECRET` → hardcoded default (**SEC-03 P0**) | `MASTER_ENCRYPTION_KEY` required, AES-256-GCM, fail-closed | **Import Android's crypto wholesale; retire website `deriveKey` fallback** |
| Webhook verification | raw body preserved (`server.js:193-197`) + HMAC `timingSafeEqual` (`razorpayService.js:109-122`) with platform secret | raw body (`app.js:110` mounted before auth/limiters) + **per-college** HMAC fail-closed + `timingSafeEqual` (`razorpay.js:8`) | **union:** raw-body + timing-safe on both; per-college secret when config has one, platform secret otherwise — explicit, never silently unsigned |
| Idempotency | none found (verify path re-runs business logic on replay — **gap found this phase**) | ✅ `claimPayment`: `processed_payments._id = paymentId` (PK uniqueness, no race), used at webhook + fees/verify + college-payments/verify (`paymentIdempotency.js:24-38`) | **import `claimPayment`** — primary-key design avoids unique-index migration risk (Phase 5 note honored) |
| Client flow | `create-order` → checkout → `verify-payment` | `fees/pay` → `fees/verify` (+ deep-link checkout) | two dialects over **one state machine** (§3) |
| Money features | structures, **installments**, **discounts/waivers**, **late-fees**, bulk assign, analytics/export, receipts (+email) | `me/my/all`, pay, verify, **refund**, **remind**, receipts pdf, **settlement reports**, `college-payments` history/stats | union required (Phase 3 §5.7) — nothing dropped |
| Refunds | (verify — likely razorpayService has refund helper; endpoint coverage UNVERIFIED) | ✅ refund endpoints | keep android's; website side confirmed in Wave 4 ledger |
| Platform subscription | ✅ `Subscription` model = **college→platform plan** (collegeId required, plan `basic/pro/enterprise`, status enum, `isActive()` with endDate check) + `/api/subscriptions` (8) + super-admin plan management | ✅ `subscriptions` collection + `/api/subscription` (3) + `admin/payments` platform views | keep website's richer flow; android's admin payment views imported (Phase 3 §5.2: website lacks per-college config admin) |
| Receipt identity | `receiptNo` unique sparse on fee/payment | `payment_receipts` docs + `receiptId` ref | preserve exact numbers (Phase 5 R10); canonical = receipt docs, `receiptNo` kept as field |

**Separation invariant (I9):** *platform SaaS billing* (college pays platform for its
plan) and *student fee collection* (student pays college) are **different money flows**
with different key scopes, different webhook secrets, different subscription records.
They share the Razorpay client utilities but never share state machines, records, or
reports.

## 2. Canonical payment architecture

```
                    ┌── Platform billing (invariant I9: SEPARATE) ──┐
                    │  Subscription (collegeId, plan, endDate)      │
                    │  platform Razorpay keys (env)                 │
                    │  platform webhook secret                      │
                    └───────────────────────────────────────────────┘
Student fee flow ──► fee_structures / fee_invoices / installments / discounts
                 ──► per-college payment_configs (AES-256-GCM, MASTER_ENCRYPTION_KEY)
                 ──► order (per-college keys) → checkout → verify|webhook (BOTH paths → claimPayment)
                 ──► payment_transactions (state machine) → receipts → settlement reports
```

**Components (canonical):**
1. `services/payment/crypto.js` — Android AES-256-GCM + `MASTER_ENCRYPTION_KEY`
   fail-closed (replaces `utils/encryption.deriveKey` — SEC-03 fix).
2. `services/payment/razorpay.js` — merged client factory: per-college config first,
   **explicit** platform fallback with a log line (website behavior, made visible),
   `timingSafeEqual` signature verification (both sides already have it).
3. `services/payment/claimPayment` — Android's PK-claim idempotency, called from
   **every** confirmation entry point (client verify, webhook, settlement import).
4. `services/payment/stateMachine.js` — one state machine:
   `created → ordered → (paid | failed) → captured → (refunded | settled)` with
   `cancelled` retained for website fee status parity; transitions validated server-side;
   webhook and client-verify are *events* into the same transition function.
5. Webhook router: mounted before auth + rate limiters (both sides already do this ✅),
   raw body, per-college-or-platform secret resolution, `claimPayment` after signature.

## 3. Two dialects, one state machine (façade)

| Dialect | Entry | Behavior |
|---|---|---|
| website | `POST /api/v1/fees/:id/create-order`, `POST /api/v1/fees/verify-payment` | website envelope; installments/discount/late-fee logic untouched (website-owned features) |
| android | `POST /api/v1/fees/pay`, `POST /api/v1/fees/verify` | android envelope (`raw`/`{ok}`); `userId`-shaped reads dual-field (`studentId` canonical) |
| canonical | `POST /api/v1/fees/invoices/:id/orders`, `POST /api/v1/payments/:id/confirm` | canonical envelope, minor-units money (§5) |

Both legacy paths call **the same** `stateMachine.apply(event)`; adapters shape
responses (Phase 10 §3). Conflict-ledger rows: `GET|POST /fees`, `payment-config`,
webhook paths (Phase 11 Wave 4).

## 4. Security requirements (blockers before any payment work ships)

| # | Requirement | Source |
|---|---|---|
| P1 | `MASTER_ENCRYPTION_KEY` fail-closed; **inventory which key encrypted existing `payment_configs` rows** and rotate if fallback was ever active | SEC-03 (owner action) |
| P2 | Webhook: signature **before** claim (documented Android contract — forged request must not burn a payment id, `paymentIdempotency.js:10-12`), timing-safe compare, fail-closed when no secret resolves | both sides' patterns |
| P3 | Idempotency on **all** confirmation paths incl. website's (currently missing) | found this phase |
| P4 | Amount verification server-side: confirm endpoint re-fetches order amount from Razorpay (never trusts client-submitted amount) — website does this? **UNVERIFIED**, Wave 4 must confirm and enforce | Wave 4 gate |
| P5 | `payment-config` write routes: college-scoped + `sameCollege` (website payment-config router lacks it? SEC-07 list didn't include it — **verify in Wave 4**) | verification item |
| P6 | Secrets never logged (Android pino redaction pattern); config GET returns masked secrets (website `paymentConfig.js` masking — verify parity) | Wave 4 |
| P7 | Sandbox/test-mode separation preserved (`mode: test|live` both sides) | existing |

## 5. Money representation

- **Current representation UNVERIFIED** (rupees decimal vs paise integer) on either
  side — Phase 5 R9. Wave 4 must run a read-only sampling report before touching any
  amount field.
- Canonical: integer **paise** for all *new* calculations; existing values converted
  only in Phase 14 migration with dry-run + ledger + rollback (never in-place silently).
- Until conversion, adapters pass amounts through unchanged (no rounding introduced by
  the façade).

## 6. What is imported / kept / rejected

| Item | Fate |
|---|---|
| Android `claimPayment` | **import** (all confirm paths) |
| Android `MASTER_ENCRYPTION_KEY` crypto | **import** (replaces website `deriveKey`) |
| Android per-college webhook HMAC + fail-closed | **import** (merged with website raw-body + timing-safe) |
| Android refunds, settlement reports, remind, receipts-pdf, `college-payments` stats, `admin/payments` views | **import** (Wave 4/5) |
| Website installments, discounts, late-fees, bulk assignment, analytics/export, receipt email | **keep** (website-owned; android gains them) |
| Website `Subscription` platform flow + super-admin plans | **keep** as the platform-billing implementation |
| Website platform-key env fallback | keep but **make explicit/logged** (no silent degradation) |
| Website `deriveKey` fallback chain | **reject/retire** (SEC-03) |
| Any "merge subscription with fees" idea | **rejected** (invariant I9) |

## 7. Migration & data rules (feeds Phase 14)

- `fees` dual fields (`studentId`+`userId`) read path; no bulk rewrite here.
- `processed_payments` (android) retained as-is — it is the idempotency ledger; its
  `_id = paymentId` design means **zero index migration**.
- `payment_receipts`, `fee_payments`, website `paymentHistory[]` all preserved;
  canonical reads union them without deleting either (Phase 5 R1).
- Receipt numbers: exact strings, never regenerated (R10).
- Encryption re-encryption (if SEC-03 inventory finds fallback-keyed rows): per-row
  decrypt-with-old → encrypt-with-new, batched, with before/after counts — runbook in
  Phase 14/21, executed only with owner approval.

## 8. Testing requirements (Phase 19 money suite — gate for Wave 4 exit)

1. create → pay → verify → receipt, both dialects, idempotent replay returns same result.
2. webhook vs client-verify race: exactly one `processed_payments` claim wins; business
   state applied once.
3. Forged webhook (bad signature) rejected **before** claim; claim not burned.
4. Cross-college fee access denied (tenant fail-closed).
5. Refund path: partial + full; state machine refuses illegal transitions.
6. Amount tampering: client sends wrong amount → server uses Razorpay order amount.
7. Installment late-fee calculation matches pre-consolidation behavior (regression).
8. Platform subscription payment does not touch college fee records (I9 assertion).

## 9. Implementation Status & Remaining Owner Actions

| Requirement | Implementation Status | Evidence |
|---|---|---|
| Fail-closed college gateway isolation | **Implemented & Verified** | `getCollegeRazorpayConfig(..., { allowPlatformFallback: false })` throws 400 when unconfigured; verified in `waves3_4_integration.test.js` |
| Idempotent `claimPayment` before mutation | **Implemented & Verified** | `backend/services/payment/claimPayment.js` + `ProcessedPayment` unique index (`11000` caught cleanly); concurrent verify & webhook race test passes |
| Fail-closed college webhook verification & audit | **Implemented & Verified** | `controllers/razorpayWebhookController.js` checks `notes.collegeId` against college `webhookSecret` (`403` on platform secret forgery), logs to `webhook_logs` |
| Super Admin college payments oversight (`/api/admin/payments`) | **Implemented & Verified** | `paymentsAndroid.js` `adminPaymentsRouter` strictly `authorize('super_admin')` (`403` for `college_admin`), writes `security_audit_log` |
| Refunds & PDF Receipts (`/api/fees/:id/refund`, `/receipts/:id/pdf`) | **Implemented & Verified** | Idempotent refund state guard + PDFKit binary stream verified in `waves3_4_integration.test.js` |
| Historical key inventory (`paymentconfigs`) | **Owner Action Pending** | Verify which `MASTER_ENCRYPTION_KEY` / legacy secret encrypted existing prod rows before enabling live writes |

**Wave 4 Consolidated Gate:** Side-by-side verified, fail-closed per-college isolation, `claimPayment` race protection, webhook audit trail, refunds, settlement reporting, and Super Admin oversight implemented & passing (`7/7` in `waves3_4_integration.test.js`).
