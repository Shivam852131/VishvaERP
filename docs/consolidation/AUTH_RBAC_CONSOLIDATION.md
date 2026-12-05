# AUTHENTICATION & RBAC CONSOLIDATION — Central Backend

**Phase 9 deliverable** · Generated: 2026-12-04 · Status: SPEC (no auth code changed)

Reconciles the two auth systems into one canonical contract while both frontends keep
working. Evidence: website `middleware/auth.js`, `config/jwt.js`,
`controllers/authController.js`, `middleware/rbac.js`; Android `src/auth.js`,
`frontend/src/api.ts`.

---

## 1. Side-by-side (verified)

| Aspect | Website | Android | Canonical decision |
|---|---|---|---|
| Token transport | `Authorization: Bearer` **+ cookie `req.cookies.token` + GET query `?token=`** (`auth.js:8-15`) | Bearer only (`auth.js:71`) | **Bearer only.** Cookie acceptance dropped (no `res.cookie(` exists anywhere in the website backend — dead code, SEC-08 fix). Query tokens replaced by short-lived download tickets (SEC-05 fix) |
| Access token claims | `{ id, role, collegeId, tokenVersion }` (`authController.js:169`) | `{ sub, role, collegeId, tokenVersion }` (`auth.js:35-41`) | **Dual-claim issue:** mint **both `id` and `sub`** (same ObjectId) during transition so neither client breaks; readers prefer `sub`, fall back to `id`. Remove `id` after cutover window |
| Access expiry | `JWT_EXPIRE` default **7d** (`config/jwt.js:56`) | **2h** code default, **7d** in Render env | **Canonical: 15 min access + 30 d refresh** would be ideal, but changing expiry mid-transition forces client changes. Decision: keep **7d access** for the transition (matches both deployments' real behavior), shorten only in a Phase 16 client-coordinated step. Documented as follow-up, not a cutover blocker |
| Refresh tokens | Yes — separate `JWT_REFRESH_SECRET`, 30 d, rotation on refresh (`authController.js:287-312`) | **None** — 401 → `onUnauthorized()` → logout (`api.ts:217-219`) | Keep website's refresh flow as canonical. Android client **keeps its logout-on-401 behavior** (no client change required); refresh is opt-in per client later |
| Secret hygiene | Fail-closed in prod, strong-secret assertion, distinct refresh secret (`config/jwt.js:8-52`) | Fail-closed at module load (`auth.js:10-12`) | Keep website's (strictest). Import Android's "throw at boot if unset" as defense-in-depth |
| Revocation | `tokenVersion` mismatch → 401 (`auth.js:33-35`) | `tokenVersion` mismatch → null → 401 (`auth.js:64`) | **Already identical** ✅ — keep. Bump `tokenVersion` on: password change, role change, suspension |
| Account status check | `isActive` only (`auth.js:28-30`) | `status === 'suspended' \|\| isActive === false` (`auth.js:75`) | **Check both** fields: `status !== 'active'` OR `isActive === false` → 403. Website's `status` enum is otherwise unenforced at login (gap found this phase) |
| Role canonicalization | `ROLE_ALIASES` → **camelCase** canonical (`rbac.js:1-18`) | `ROLE_ALIASES` → **snake_case** canonical (`auth.js:113-121`) | **snake_case canonical** (Phase 6 §6.3, invariant I7). Website's alias map direction is inverted during import; both spellings accepted in enum, JWT, and guards |
| Privilege guard | `authorize(...roles)` normalizes both spellings (`rbac.js:20-35`) | `requireRole(...)` normalizes both + historical-exploit comment (`auth.js:90-100`) | Keep Android's hardened semantics (canonical compare on **both** sides of the check — the alias-escalation fix) + website's `authorize` API shape |
| Tenant guard (single doc) | `sameCollege` — **fail-closed 403** on null collegeId (`rbac.js:38-71`) | `requireCollegeAccess` — fail-closed 403 (`auth.js:129-133`) | Equivalent ✅ — keep website's `sameCollege` as the route guard |
| Tenant guard (list query) | *(none — controller-level only; 4 routers missing it, SEC-07)* | `collegeFilter()` — fail-closed `{_id:null}` + `$or` covering ObjectId **and** string `collegeId` (`auth.js:135-147`) | **Import `collegeFilter`** and require it (or `sameCollege`) on every college-scoped query. The `$or` dual-type match is needed because Android writes `collegeId` as both types (Phase 5) |
| Super-admin detection | scattered `role === 'superadmin'` string compares | `req.isSuperAdmin` computed once via `canonicalRole` (`auth.js:82`) | **Import `req.isSuperAdmin`** (computed once, canonicalized); replace scattered compares during module work |
| Public paths | per-route middleware composition (public routers mounted before `protect`) | global middleware + `PUBLIC_PATHS` set (`auth.js:14-22,69`) | Keep website's per-route composition (more explicit, no global bypass list to maintain); android alias routes adopt it |
| Password policy | strong regex, 8+, 4 char classes (`authController.js:46-47`) | bcrypt, no regex policy | **Adopt website's policy** for all new/reset paths |
| Password reset | email/phone reset with **SHA-256-hashed** reset tokens | **absent** | keep website's — Android users gain reset via central backend (feature gain, no client change needed if UI exists; otherwise additive) |
| 2FA / trusted devices | TOTP + trusted devices | absent | keep website's, additive for mobile |
| Login lockout | in-memory `Map`, 5/15 min (`authController.js:36-38`) | per-phone OTP limiters (rate-limit store) | keep semantics; **move to shared store before scale-out** (SEC-13, Phase 18) |
| OTP storage | `OTP` model (DB) | in-memory store | **DB-backed wins** (restart-safe); import website's OTP model for android flows |
| Rate limiting | `authLimiter`/`verifyLimiter` + global | 9 families incl. **normalized-phone keys** (`app.js:148-176`) | import Android's normalized-phone OTP limiters (strictly better — fixes bucket-bypass) |
| Google sign-in | `GOOGLE_PROVISION_ROLES = {student,parent,collegeAdmin}`, superadmin excluded (`authController.js:34`) | Google signup creates `student` only (`auth.js:152-156`) | keep website's (stricter, deliberate) |

## 2. Canonical Auth Contract (Phase 10 will encode in OpenAPI)

```
POST /api/v1/auth/login        → { success, data: { accessToken, refreshToken, user } }
POST /api/v1/auth/refresh      → { success, data: { accessToken, refreshToken } }   (rotated)
POST /api/v1/auth/logout       → tokenVersion unchanged; client discards tokens
POST /api/v1/auth/register     → website policy (role provisioning rules)
POST /api/v1/auth/*otp*        → DB-backed OTP + normalized-phone rate limits
GET  /api/v1/auth/me           → canonical user shape (role snake_case)

JWT access:  HS256, secret JWT_SECRET (fail-closed prod, ≥32 chars, non-placeholder)
             claims: { sub, id, role, collegeId, tokenVersion, iat, exp }
JWT refresh: HS256, secret JWT_REFRESH_SECRET (MUST differ — enforced at boot)
             claims: same + rotated on every refresh
```

**Legacy aliases served unchanged:** website `/api/auth/*` and android `/auth/*`
spellings route to the same handlers with their original response envelopes
(invariant I6).

## 3. Canonical RBAC Contract

```
Roles (canonical, snake_case): super_admin, college_admin, faculty, student, parent,
                               accountant, librarian, warden, transport
Accepted aliases (never granted, only read): superadmin, college_admin→college_admin,
                               collegeAdmin→college_admin, superadmin→super_admin
```

**Guard stack applied to every college-scoped route, in order:**
1. `protect` — Bearer JWT, active account, `tokenVersion` match.
2. `requireRole(...)` — canonical compare of **both** spellings (anti-escalation).
3. `sameCollege` — single-document tenant check, fail-closed 403.
4. `collegeFilter(req)` — list-query tenant filter, fail-closed `{_id:null}`.

**Platform-scope routes** (super-admin only): step 3 replaced by explicit
`req.isSuperAdmin` assertion. **SEC-07 routers** (ai, notifications,
notificationPreferences, upload) receive this stack in Phase 11 before any import work.

## 4. Token Migration (existing sessions)

| Population | Behavior after central backend deploys |
|---|---|
| Website sessions (7 d access + 30 d refresh, `id` claim) | **Valid as-is** — verifier accepts `id` fallback; refresh rotation continues |
| Android sessions (2 h or 7 d, `sub` claim, single secret) | **Valid only if JWT_SECRET matches.** Owner must confirm both services currently sign with the same secret (Phase 6 §8.1). If different: central backend temporarily verifies **both secrets** (primary + `LEGACY_ANDROID_JWT_SECRET` env) until earliest natural expiry, then drops the legacy secret |
| `tokenVersion` | already aligned on both sides (both default 0 for pre-existing users) ✅ |
| Password hashes | bcrypt both sides — **no rehash** (Phase 5 §1.1) ✅ |

No forced logout is planned. If secrets differ and the legacy window must be shorter,
a coordinated `tokenVersion` bump (owner-approved) invalidates all sessions at once —
documented in the cutover runbook (Phase 21), not executed here.

## 5. Security Fixes bundled with this phase (must land before imports)

| Fix | From | Change |
|---|---|---|
| Remove cookie + query-token acceptance | SEC-05, SEC-08 | `middleware/auth.js` Bearer-only; download tickets for exports |
| Add `sameCollege` + `collegeFilter` to SEC-07 routers | SEC-07 | ai, notifications, notificationPreferences, upload |
| Strip client `userId` from notification create | SEC-01 | target resolved within caller's tenant |
| Socket room authorization + origin allowlist | SEC-02, SEC-06 | Phase 12/16 work, spec'd in Phase 7 §6 |
| Normalized-phone OTP rate limiters | Android strength | import |
| Account status dual-check | found this phase | `status` + `isActive` |

## 6. Explicit Non-Goals

- No OAuth redesign, no algorithm change (HS256 stays), no third-party IdP.
- No forced session invalidation of live users.
- No removal of refresh flow (website) or logout-on-401 (android client).
- Android backend auth code untouched until cutover (invariant I8).

## 7. UNVERIFIED

- Whether both production services sign tokens with the **same JWT_SECRET** (env not read — owner input required, gates §4).
- Whether any website client actually sets an auth cookie (no `res.cookie(` found server-side; client-side `document.cookie` use UNVERIFIED).
- Google OAuth client-ID configuration overlap between services (website has a hardcoded fallback id, SEC-19).
- Behavior of `tokenVersion` bumps on role change in website controllers (android documents it; website coverage UNVERIFIED).

**Phase 9 gate:** ✅ full auth/RBAC comparison table · canonical token + guard contracts ·
dual-claim/dual-secret migration path · bundled security-fix list · non-goals ·
owner questions enumerated.
