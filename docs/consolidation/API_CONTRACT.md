# API CONTRACT — Canonical `/api/v1` Envelope & Versioning

**Phase 10 deliverable** · Generated: 2026-12-04 · Status: CONTRACT (spec frozen for
implementation; no runtime code changed)

Companion machine-readable spec: **`docs/OPENAPI.yaml`** (OpenAPI 3.1, generated from
`WEBSITE_ENDPOINTS.csv` 525 rows + `ANDROID_ENDPOINTS.csv` 382 rows → **967 operations /
790 paths / 81 tags**, validated to parse with `js-yaml`). Counts corrected during
ledger seeding: the original generator registered only each route's first mount
prefix (843 ops / 696 paths, 55 conflicts); registering every distinct canonical
path raised the totals and surfaced the 13 previously missed conflicts (68 total,
see §5).

---

## 1. The problem this contract solves

| Client today | Success shape | Error shape | requestId |
|---|---|---|---|
| Website PWA | `{ success: true, message?, …fields }` | `{ success: false, message }` | ❌ (correlationId middleware exists but is not echoed) |
| Android RN | raw document, or `{ ok: true, … }` | `{ error: string }` / `{ detail: string }` | ❌ |
| **Canonical (target)** | `{ success: true, data, meta.requestId }` | `{ success: false, error: { code, message, details? }, meta.requestId }` | ✅ |

Neither existing shape matches the target. **Adapters translate serialization only —
business logic is never forked per dialect** (invariant I6).

## 2. Canonical envelope

```jsonc
// success
{
  "success": true,
  "data": { /* route-specific payload */ },
  "meta": { "requestId": "b7e1…" }
}

// error
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",        // machine-readable, SCREAMING_SNAKE
    "message": "Human-readable summary",
    "details": [ { "field": "email", "issue": "invalid" } ]   // optional
  },
  "meta": { "requestId": "b7e1…" }
}

// paginated success (page/limit/total move into meta)
{
  "success": true,
  "data": { "items": [ … ] },
  "meta": { "requestId": "b7e1…", "page": 1, "limit": 20, "total": 137, "totalPages": 7 }
}
```

**Rules:**
1. `meta.requestId` is **always** present; it echoes the inbound `X-Request-Id` (or a
   generated one) — implemented by promoting the website's existing `correlationId`
   middleware to also stamp the response body.
2. HTTP status codes carry meaning (200/201/400/401/403/404/409/422/429/500) and must
   agree with `error.code`.
3. `error.code` vocabulary (closed set for v1):

| Code | HTTP | Meaning |
|---|---|---|
| `VALIDATION_FAILED` | 400/422 | schema/param validation |
| `UNAUTHENTICATED` | 401 | missing/invalid/expired token, tokenVersion mismatch |
| `FORBIDDEN` | 403 | role not authorized |
| `FORBIDDEN_TENANT` | 403 | tenant mismatch (sameCollege/collegeFilter fail-closed) |
| `ACCOUNT_DISABLED` | 403 | suspended/deactivated account |
| `NOT_FOUND` | 404 | resource absent **or not in caller's tenant** (never leak cross-tenant existence) |
| `CONFLICT` | 409 | duplicate email/idempotency conflict |
| `PAYMENT_SIGNATURE_INVALID` | 400 | HMAC verification failure (fail-closed) |
| `RATE_LIMITED` | 429 | rate limiter hit (`Retry-After` header) |
| `SUBSCRIPTION_REQUIRED` | 402 | college subscription gate (`requireSubscription`) |
| `INTERNAL` | 500 | unexpected (message never leaks stack/secret) |

4. **Pagination contract:** `page` (1-based), `limit` (default 20, max 100), `total`,
   `totalPages` in `meta`; items array key is **`items`** canonically. Android's
   `sendPaginated` and website's `utils/paginate.js` both adapt to this.
5. **Idempotency:** mutating payment endpoints accept `Idempotency-Key` header; server
   (via imported `claimPayment`) returns the original result on replay.

## 3. Dialect adapters (legacy preservation)

Mounted as response-serialization middleware per router group — controllers return
canonical internally; adapters re-shape on the way out:

| Dialect | Applies to | Success out | Error out | requestId |
|---|---|---|---|---|
| `canonical` | `/api/v1/*` (new/changed routes) | §2 | §2 | body + `X-Request-Id` header |
| `legacyWebsite` | website `/api/*` spellings | `{ success, message?, ...data }` (fields hoisted as before) | `{ success: false, message }` | header only (body unchanged — avoids breaking PWA parsers) |
| `legacyAndroid` | android alias spellings (`/api/academic/*`, `/api/exam-prep/*`, …) | **raw doc** or `{ ok: true, … }` per route family | `{ error: string }` / `{ detail: string }` | header only |

**Adapter registration rule:** each route declares its dialect by *mount*, not by
handler. One handler, up to three serializers. The 68 same-path conflicts (§5) are the
only places where two dialects meet on one path — those get explicit per-client content
negotiation (§5).

## 4. Versioning & deprecation policy

- **Canonical namespace:** `/api/v1`. The website already serves every router under
  both `/api/*` and `/api/v1/*` (`routes/v1.js`, 54 mounts) and sets
  `X-API-Deprecated: true` + `X-API-Deprecation-Info` on legacy `/api`
  (`server.js:207-211`) ✅ — this policy adopts and completes that mechanism.
- **Aliases are permanent during transition, removable only after cutover + one full
  deprecation window** (Phase 21 defines the window; minimum: both frontends released
  and 30 days stable on canonical paths).
- **Breaking changes** (envelope, field removal, role semantics) require `/api/v2` —
  never silent changes under v1.
- **Non-breaking additions** (new fields, new endpoints) ship under v1 freely.
- Inbound **webhooks are unversioned** (`/api/razorpay/webhook`, `/api/webhooks/*`) —
  provider dashboards pin URLs (`x-inbound: true` in the spec).
- OpenAPI spec is generated from the endpoint CSVs (regeneration script
  `gen_openapi.js`, kept with the docs) — the spec cannot silently drift from the
  route inventory.

## 5. Cross-repo path conflicts (68) — resolution policy

> **Correction (ledger seeding):** the Phase 10 generator registered only the
> *first* mount prefix per website route, missing 13 genuine conflicts on
> multi-mounted routes (`/api/hostel ; /api/hostels`, `/api/placements ;
> /api/placement`, `/api/complaints ; /api/grievances`, …). Re-derivation from
> both endpoint CSVs found **68** method+path pairs, not 55. `CONSOLIDATION_LEDGER.csv`
> is the authoritative list; counts below updated.

Generation surfaced **68 method+path pairs that both repos serve with different
handlers/envelopes** (listed in the generator output; examples):

`POST /auth/login`, `GET /auth/me`, `GET|POST /fees`, `GET|POST /timetable`,
`GET|POST /assignments` (+submit/submissions), `GET /exams`, `GET /events`,
`POST /face/verify`, `GET|POST /library/books` (+issue/stats), `GET|POST /live-classes`
(+join/leave), `GET /notifications`, `POST /notifications/read-all`,
`GET|POST /payment-config`, `POST /upload/image`, `GET|POST /visitors`,
`GET /attendance/analytics|export|heatmap`, `POST /attendance/notify-absentees`,
`POST /ai/chat|stream`, assessments, mentorship sessions, notes, mess-menu…

**Resolution rules (per conflict, executed in Phase 11/12 with parity tests):**
1. **Same semantics, different envelope** → one canonical handler + dialect adapters
   (e.g., login, notes, timetable reads).
2. **Same path, genuinely different payload semantics** (likely: `POST /fees`
   website=Fee with installments vs android=fee with `userId/type`; `GET /fees`
   filters) → **content negotiation by client dialect header** during transition:
   `X-Client-Dialect: website|android|canonical` (default canonical), with the
   divergence documented per route. RN app sends its dialect via existing
   `api.ts` headers (one-line change, Phase 16).
3. **One side's handler is strictly better** → adopt it for canonical, keep the other
   side's response shape via adapter (decision recorded per route in Phase 11 ledger).
4. Every resolution must pass **both** clients' parity tests (Phase 19) before the
   route is marked done.

The conflict list is the concrete worklist for Phase 11 — it is not a backlog of
"maybe" items.

## 6. Auth contract (summary — full detail in `AUTH_RBAC_CONSOLIDATION.md`)

- `Authorization: Bearer <JWT>` only (cookie/query acceptance removed — SEC-05/08).
- Claims: `{ sub, id, role, collegeId, tokenVersion }` (dual id during transition).
- `POST /api/v1/auth/login|refresh|register|logout`, `GET /api/v1/auth/me`.
- Refresh rotation with distinct `JWT_REFRESH_SECRET` (website pattern, canonical).
- Rate limits on auth routes (imported Android normalized-phone OTP families).

## 7. Headers

| Header | Direction | Meaning |
|---|---|---|
| `X-Request-Id` | in (optional) / out (always) | correlation id; echoed if provided |
| `X-Client-Dialect` | in (optional) | `website` \| `android` \| `canonical`; controls conflict-route payload flavor (§5.2) |
| `X-API-Deprecated` / `X-API-Deprecation-Info` | out on legacy `/api` | existing website mechanism, kept |
| `Retry-After` | out on 429 | standard |
| `Authorization` | in | Bearer JWT |

## 8. UNVERIFIED

- Whether the Website PWA parses error `message` vs `error.message` everywhere
  (adapter hoisting must be verified against `frontend/shared.js` + `js/api.js` in
  Phase 16 — no UI redesign allowed, so adapters must match actual parser expectations).
- Whether the RN client tolerates unknown extra fields in responses (needed for
  canonical envelope added under legacy dialects) — likely yes (JSON spread), to be
  confirmed in Phase 16.
- Full per-conflict payload diffs (68 routes) — Phase 11 ledger.

**Phase 10 gate:** ✅ OpenAPI 3.1 spec generated + parse-validated (967 ops; corrected
from 843 — see §5 note) · envelope
+ error-code + pagination + idempotency contract · three-dialect adapter design ·
versioning/deprecation policy · 68-conflict worklist with resolution rules.
