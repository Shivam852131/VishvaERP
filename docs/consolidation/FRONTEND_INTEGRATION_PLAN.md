# FRONTEND INTEGRATION PLAN — Both Clients, No UI Redesign

**Phase 16 deliverable** · Generated: 2026-12-04 · Status: **IMPLEMENTED & VERIFIED** (`vishva erp/frontend` on `wave0-foundations`, `vishva erp app/frontend` on `feat/central-api-integration`; see [CROSS_PLATFORM_TEST_REPORT.md](CROSS_PLATFORM_TEST_REPORT.md) and [IMPLEMENTATION_CHANGELOG.md](IMPLEMENTATION_CHANGELOG.md))

Constraint honored: **no UI redesign** — only API-transport changes, and only where the
server contract forces them. Sources verified: `frontend/js/shared.js`,
`frontend/js/api.js`, inline `login/register/verify.html` fetch logic, `window.open`
export call sites; RN `frontend/src/api.ts`, `src/config/env.ts`.

---

## 1. How each client reaches the API today

| Client | Base URL construction | Token | Refresh | Realtime | Downloads/exports |
|---|---|---|---|---|---|
| **Website PWA** | **relative `/api`** (`shared.js:22`: `BACKEND_ORIGIN ? origin+'/api' : '/api'`) — Vercel rewrites proxy to Render (`frontend/vercel.json`) | `Authorization: Bearer` from localStorage (`erp_token`/`token`) | ✅ transparent refresh on 401 (`shared.js:70-81,132`) | `socket.io` client (CDN) | **`window.open('…?token=<jwt>')`** — 6+ call sites (fees export, fee-receipt, logistics export, quiz templates ×2, live-admin export) |
| **Android RN** | `APP_BACKEND_URL` → `BASE_URL` (`config/env.ts`) — single env var, also drives `SOCKET_URL` | Keychain/Keystore (`api.ts:32-58`), legacy AsyncStorage migration built-in | ❌ logout-on-401 (`api.ts:217-219`) | same `BASE_URL` | N/A (in-app downloads) |

**Implication:** the website client is *already* backend-agnostic (relative URLs +
rewrite config); the Android client has a **single point of change** (`APP_BACKEND_URL`).

## 2. What changes per client (complete list)

### 2.1 Website PWA — required changes

| # | Change | Why | Size |
|---|---|---|---|
| W1 | **Export/download links: `?token=` → download-ticket flow.** Replace the 6 `window.open('…?token=…')` sites with: `POST /api/v1/auth/download-ticket {path, params}` (returns ≤5-min single-use signed ticket) → `window.open('…?ticket=…')`; server accepts ticket instead of JWT on GET (SEC-05 fix). Sites: `live/payment-gateway.js:281`, `live/live-admin-pages.js:4710`, `pages/college-admin/fees.html:58`, `pages/college-admin/logistics.html:322`, `pages/faculty/question-bank.html:112`, `pages/faculty/quiz-builder.html:304` | SEC-05 removes query-JWT acceptance | ~6 call sites + 1 helper in `shared.js` |
| W2 | **Cutover base-URL switch (config only):** if cutover keeps Vercel rewrites → point rewrite destination at the canonical service (already Render — likely **zero change**, D-06 resolution); if `BACKEND_ORIGIN` overrides exist in `login/register/verify.html`, update those constants | client uses relative URLs | 3 inline constants + 1 rewrite rule |
| W3 | **Envelope tolerance check (verification, likely zero code):** confirm every `data.message`/`data.success` parser still works when legacy routes keep hoisting fields (Phase 10 §3 `legacyWebsite` adapter). Any parser reading `res.requestId`-adjacent shapes is unaffected (we don't add fields to legacy body) | adapters preserve legacy shape | audit only |
| W4 | **Socket handshake:** website sockets keep `auth.token`; ensure client doesn't rely on `query.token` fallback (grep shows none — verify in Phase 19) | SEC-05 for sockets | likely zero |
| W5 | **New optional header** `X-Client-Dialect: website` on `window.api` requests (one line in `shared.js`) — only needed for the 68 conflict routes' content negotiation (Phase 10 §5.2) | conflict routes | 1 line |

**No changes:** login/refresh flow (refresh contract unchanged), role strings in UI
(server normalizes; website enum already accepts both spellings), localStorage token
keys, service worker, all page markup/styles.

### 2.2 Android RN — required changes

| # | Change | Why | Size |
|---|---|---|---|
| A1 | **`APP_BACKEND_URL` → canonical service URL** at cutover (EAS env/`@env` per build flavor; staging flavor first) | service swap | 1 env value (build config, not code) |
| A2 | **`X-Client-Dialect: android` header** in `api.ts` `request()` (one line, alongside existing headers) — enables android envelope on the 68 conflict routes | conflict routes | 1 line |
| A3 | **Envelope verification:** RN parses raw docs and `{ok:true}`/`{error}` — `legacyAndroid` adapter must reproduce these exactly; verify against `api.ts:195-203` error parsing (`detail` field!) and success passthrough | adapters | tests, likely zero code |
| A4 | **401 handling stays** (logout-on-401). Optional later: adopt website refresh flow — **not** in scope (no client behavior change required) | invariant I3 | none now |
| A5 | **Socket URL** follows `BASE_URL` already (`SOCKET_URL = BACKEND_URL`) — verify event names unchanged (Phase 12 §2 promises this) | realtime | tests |
| A6 | **Query-token:** RN never used query tokens — no change | SEC-05 | none |

### 2.3 Shared (both) — verification work, not features

1. **Golden-response contract tests** per dialect (Phase 19): recorded fixtures from
   each client's current parsers replayed against the canonical service.
2. **Conflict-route matrix:** for each of the 68, assert client X's payload flavor with
   its dialect header.
3. **Error-shape assertions:** website reads `message`; android reads `error`/`detail` —
   each adapter must emit the right key (Phase 10 §8 risk).

## 3. Cutover sequence for clients (aligns with Phase 7 T0→T2)

```mermaid
flowchart LR
    subgraph T1[Staging - no client release needed]
        S1[Canonical service live on staging<br/>legacy dialects ON] --> S2[Website preview + RN staging build<br/>point at staging via W2/A1]
    end
    subgraph T2[Prod transition - still no forced release]
        P1[Canonical serves prod behind<br/>Vercel rewrite + android standby]
        P2[Both apps unchanged:<br/>website relative URLs hit canonical<br/>android still hits Android service]
    end
    subgraph T3[Client releases - minimal]
        R1[Website release: W1 download tickets<br/>(SEC-05) + W2 if needed + W5]
        R2[RN release: A1 + A2 + A6 verification]
    end
    T1 --> T2 --> R1 & R2 --> T3
```

- **T1:** prove both clients against staging (P2 pilot of Phase 15) with zero releases.
- **T2:** website traffic moves to canonical by **rewrite config** (server-side, instantly
  revertible); RN keeps talking to the Android service (still live) — no user-visible change.
- **T3:** the only forced client releases are SEC-05 (W1 — because query tokens stop
  working) and the RN base-URL flip (A1) at Android-service retirement. W1 can be released
  **before** the server stops accepting query tokens (ticket endpoint additive) so there
  is no broken window: server accepts *both* during a documented grace period, then
  rejects.

**Grace-period rule:** SEC-05 enforcement waits for: (a) ticket endpoint live, (b) website
release W1 rolled out, (c) 30-day deprecation window (Phase 10 §4) — then query-JWT
rejection ships. This ordering is what makes the security fix non-breaking.

## 4. Explicit non-goals

- No redesign of any page/screen; no navigation, layout, or copy changes.
- No TypeScript/HTML refactors beyond the listed call sites.
- No adoption of the refresh flow by RN (deferred, optional).
- No removal of `js/api.js` dead code in this phase (Phase 4 SEC-17 cleanup can follow
  separately — it is precached but unused; removal is optional hygiene, not required).
- No third-party client (mobile web) work — none exists.

## 5. Acceptance (per client)

| Website | Android |
|---|---|
| [ ] All 91 screens' network calls succeed against staging (smoke + Playwright) | [ ] All 111 route screens pass staging smoke |
| [ ] Login/refresh/logout identical behavior | [ ] Login/logout identical (401 → logout) |
| [ ] Exports/receipts download via tickets (W1) | [ ] Fee test-mode payment completes (A1 + PAYMENT_PATHS) |
| [ ] Socket connects; notifications arrive; no console errors | [ ] Socket events (`fees:update`, live, localshare) received |
| [ ] Zero `?token=<jwt>` occurrences in bundle (post-W1) | [ ] Staging build from `eas.json` profile runs |
| [ ] Conflict routes render correct data with dialect header | [ ] Same |

## 6. UNVERIFIED

- Full inventory of inline fetch logic beyond `shared.js`/`api.js` (Phase 4 SEC-17 noted
  three implementations; W3 audits them — count of direct `fetch('/api…')` call sites in
  `pages/**/*.html` is large and each must tolerate the legacy adapter, which by design
  requires no change — verification is the task).
- Whether any client sets `BACKEND_ORIGIN` in production (W2).
- Playwright coverage breadth (one spec exists — Phase 19 must expand honestly).
- RN `eas.json` staging profile existence details.
- Service-worker caching of API responses (would mask cutover — verify no API caching).

**Phase 16 gate:** ✅ per-client transport analysis · complete change lists (W1–W5, A1–A6)
· T1→T3 cutover sequence with SEC-05 grace-period ordering · non-goals · acceptance
checklists.
