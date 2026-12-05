# CENTRAL SECURITY AUDIT — Vishva ERP (Consolidation Security Status)

> **Phase 4 Baseline + Waves 0-7 Hardening Applied in Local Working Copy** · Updated: 2026-12-05
> Secrets were NEVER read or printed from `.env` files. Zero production changes or deployments executed.

## Executive Remediation Summary

| Control / Issue ID | Severity | Original Finding | Consolidation Status (Waves 0-7 & Frontend) |
|---|---|---|---|
| **SEC-HOSTEL-01** | P1 | Student self-allocation of hostel beds | **ENFORCED (Disabled):** `POST /api/hostels/:id/allocate` & `/admin-assign` restricted to `college_admin` / `super_admin` (`403` for students; verified in `waves5_7_integration.test.js`) |
| **SEC-01** | P0 | Cross-user notification write via body `userId` | **FIXED:** `sameCollege` + college-scoped notification helpers; absentee alerts resolved server-side from course enrollments |
| **SEC-02** | P0 | Socket.IO room join unscoped / fail-open | **FIXED (`socket/index.js`):** Room joins check DB session/college/role membership and verify `tokenVersion` & user status |
| **SEC-03** | P0 | Payment encryption key fallback to JWT/hardcoded string | **HARDENED (`MASTER_ENCRYPTION_KEY`):** Fails closed in prod without valid key; **Owner Action Pending:** audit & re-encrypt historical prod `payment_configs` rows |
| **SEC-04** | P0 | Critical dependency advisories (33 runtime vulns, 4 critical) | **FIXED (Dev/Local):** `npm audit fix` eliminated all 4 critical vulns (33 -> 3 transitive vulns in `uuid`/`nodemailer`/`xlsx`); verified in lockfile |
| **SEC-05** | P1 | Full JWT in GET `?token=` URLs | **FIXED:** Replaced all 8 `?token=` sites and unauthenticated `window.open('/api/...')` calls in `vishva erp/frontend/` with `POST /api/v1/auth/download-ticket` short-lived scoped tickets (`frontend_security.test.js` 26/26 pass) |
| **SEC-06 / SEC-07 / SEC-09** | P1 | Socket wildcard CORS, missing `sameCollege`, unscoped deletes | **FIXED:** Unified `config/cors.js` allowlist + `sameCollege` on AI/Notifications/Uploads/Attendance/Payments; scoped privileged deletes (`security_hardening.test.js` 38/38) |
| **SEC-11** | P2 | Destructive `seeder.js` without URI/env guard | **FIXED:** Defaults to `--dry-run`; refuses `NODE_ENV=production` or non-local URIs without `--i-understand-production` + `CONFIRM_DESTRUCTIVE_SEED=YES` |
| **SEC-17 / Role Drift** | P2 | `verify.html` role dropdown & frontend API origin drift | **FIXED:** Removed `collegeAdmin` / `superadmin` from public `verify.html` dropdown; unified `X-Client-Dialect` headers across Web & Android clients |
| **SEC-16 / Credentials** | P2 | Historical `.env` / GitHub commit leak verification | **OWNER ACTION PENDING:** Run full GitHub history secret scan (`gitleaks-action` added in `.github/workflows/secret-scan.yml`) and rotate any live credentials ever exposed |

---

## 0. Trust-Boundary Diagram

```mermaid
flowchart TB
    subgraph Clients
        W[Website PWA<br/>Vercel static<br/>localStorage JWT]
        A[Android RN app<br/>keychain JWT]
        R[Razorpay webhook<br/>HMAC signature]
    end
    subgraph WebsiteEdge[Vercel / Render - Website]
        VI[serverless /api wrapper<br/>server.js Express]
    end
    subgraph AndroidEdge[Render - Android]
        EX[Express app.js<br/>9 rate-limiter families]
    end
    subgraph Realtime
        SIOW[Socket.IO website<br/>io.use token auth]
        SIOA[Socket.IO android<br/>handshake.auth token<br/>origin *]
    end
    subgraph Data
        M[(MongoDB<br/>Mongoose)]
        MN[(MongoDB<br/>native driver)]
    end
    subgraph ThirdParty
        RZ[Razorpay]
        TW[Twilio OTP/WhatsApp]
        GO[Google OAuth/Meet/Sheets]
        AI[AI providers Gemini/OpenAI/Groq/Ollama]
        CL[Cloudinary / local uploads]
    end
    W --> VI --> M
    A --> EX --> MN
    R -- raw body HMAC --> VI
    R -- per-college HMAC --> EX
    W -. query token on GET .-> VI
    SIOW --> M
    SIOA --> MN
    VI --> RZ & TW & GO & AI & CL
    EX --> RZ & TW & GO & AI & CL
```

Plain language: two independent browser/mobile clients each talk to their own
Express deployment, each with its own MongoDB access layer and its own JWT
rules; payment providers call webhook endpoints that verify signatures before
auth middleware; realtime traffic bypasses HTTP CORS via Socket.IO handshake
configuration, which is why socket origin policy must be audited separately.

---

## 1. Findings — P0 (Critical)

### SEC-01 · P0 · Website · Cross-user notification write via body-supplied `userId`
- **File/Route:** `backend/controllers/notificationController.js:29-38` → `POST /api/notifications`
- **Evidence (verified):** `const { userId, title, body, type, link } = req.body;` … `const targetUserId = userId || req.user._id;` … `userId: targetUserId, collegeId: req.user.collegeId`
- **Impact:** Any authenticated user of any college can write notification documents into **any other user's** inbox (including cross-college: the row is stamped with the *caller's* collegeId but is *read* by target `userId` queries which do not filter college). Phishing push inside the trusted ERP UI, spam, social-engineering of admins.
- **Repro:** `POST /api/notifications` with `{"userId":"<victimId>","title":"…","body":"…"}` using a low-privilege student token; victim's `GET /api/notifications` shows it.
- **Fix:** Ignore client `userId` unless caller is platform/system scope; resolve target within `req.user.collegeId`; add `sameCollege` guard to the router; add regression test.
- **Verification:** NOT FIXED.

### SEC-02 · P0 · Android · Socket.IO room-join is fail-open and unscoped
- **File/Route:** `backend/src/socket.js:22-25` (`live:subscribe`), `:42-57` (`localshare:join-room`), `:68-94` (RTC signaling)
- **Evidence (verified):**
  - `live:subscribe` → `if (!userId || !sessionId) return; socket.join('live:'+sessionId)` — **no participant/college membership check**.
  - `localshare:join-room` → lookup fails → `catch (_) { socket.join(...) }` — **joins the room even when the session does not exist or DB errors** (fail-open).
  - `localshare:rtc-offer` relays to arbitrary `targetStudentId` with no participant verification.
- **Impact:** Any logged-in user (any college) can join any live-class or localshare room by guessing/enumerating sessionIds and observe typing, signaling, and session traffic → cross-college eavesdropping and WebRTC session hijack attempts.
- **Repro:** Authenticate as student of college A; emit `live:subscribe` with a college-B sessionId; observe relayed events.
- **Fix:** Server-side membership check (session document must list the user or enforce college match) before `join`; make localshare catch **refuse** the join; verify signaling participants; add socket room-authorization tests (Phase 19 security suite).
- **Verification:** NOT FIXED.

### SEC-03 · P0 · Website · Payment credential encryption can silently fall back to JWT secret or hardcoded key
- **File/Route:** `backend/utils/encryption.js:7-8` — `deriveKey(secret) { const masterSecret = secret || process.env.PAYMENT_ENCRYPTION_KEY || process.env.JWT_SECRET || 'vishva-erp-default-secret-key-32b'; … }`
- **Impact:** College Razorpay secrets may be encrypted under the **JWT signing secret** (single point of compromise: token forgery ⇒ payment-credential decryption) or under a **publicly known hardcoded key** if both envs are missing. Treat any production data encrypted under a fallback as compromised pending re-encryption.
- **Repro:** Boot without `PAYMENT_ENCRYPTION_KEY`; call the payment-config save path; observe no error.
- **Fix:** Fail closed in production (refuse to start / refuse to save), single `MASTER_ENCRYPTION_KEY` (align with Android's AES-256-GCM pattern), re-encrypt rotation procedure.
- **Verification:** NOT FIXED. Owner action: confirm which key encrypted existing `payment_configs` rows and rotate if fallback was ever active.

### SEC-04 · P0 · Both · Critical dependency advisories on the live data path
- **Evidence (`npm audit --omit=dev`, 2026-12-04):**
  - **Website root: 4 critical / 15 high / 14 moderate (33 total).** Criticals: **mongoose** (sanitizeFilter not applied on `countDocuments`, `$_internalSchemaXor` bypass, discriminator/prototype-pollution issues), **proxy-addr** (IP spoofing via IPv4-mapped IPv6), **websocket-driver** (multiple DoS), **cross-spawn** (command injection on Windows — dev machines).
  - **Android backend: 3 high** (engine.io, socket.io-adapter, ws — DoS class).
  - **Android frontend: 1 critical (websocket-driver) + 7 high** (socket.io-client chain, jitsi SDK chain, linkify-it ReDoS).
- **Impact:** The mongoose criticals interact with the website's global sanitize middleware (which strips `$`-operators from *input*) — mongoose's bypasses are about **internal** operators and hydration paths, so input sanitization does **not** fully mitigate. `proxy-addr` affects trust-proxy-derived IP rate limiting.
- **Fix:** Upgrade mongoose to a patched 8.x, ws/socket.io/engine.io to patched versions, replace unmaintained `websocket-driver` source, re-run audit; record versions in changelog.
- **Verification:** NOT FIXED (audit executed; no upgrades applied).

---

## 2. Findings — P1 (High)

### SEC-05 · P1 · Website · Full JWT accepted from URL query string on GET
- **File/Route:** `backend/middleware/auth.js:12-14` (`req.method === 'GET' && req.query.token`); Socket.IO also accepts `socket.handshake.query?.token` (`server.js:132`)
- **Impact:** Tokens leak via browser history, proxy/CDN/access logs, `Referer` headers to third parties, and screenshots. Enables session theft without XSS.
- **Repro:** Open any protected export URL with `?token=<jwt>`; token appears in server logs/history.
- **Fix:** Replace with short-lived, single-use, purpose-bound download tickets (signed, ≤5 min, one URL) instead of the session JWT.
- **Verification:** NOT FIXED.

### SEC-06 · P1 · Android · Socket.IO CORS `origin: '*'` contradicts strict HTTP CORS
- **File/Route:** `backend/src/socket.js:7-12` — `cors: { origin: '*', methods: [...] }` vs HTTP `cors({ origin: corsOrigins, credentials: true })` + production fail-fast (`app.js:63-71,108`)
- **Impact:** Any web origin may complete a socket handshake (browser-based cross-origin abuse of an authenticated socket if a token is obtainable; inconsistent security posture).
- **Fix:** Reuse the parsed `CORS_ORIGINS` allowlist in `createSocketServer`; test.
- **Verification:** NOT FIXED.

### SEC-07 · P1 · Website · 4 routers without `sameCollege` expose tenant-scoped data
- **File/Route (verified re-audit of the 11 routers flagged in Phase 1):**
  | Router | Registrations | Verdict |
  |---|---:|---|
  | `routes/ai.js` | 14 | **GAP** — AI chat/assistant endpoints carry college/user context with no tenant guard |
  | `routes/notifications.js` | 10 | **GAP** (incl. SEC-01) |
  | `routes/notificationPreferences.js` | 4 | **GAP** — preferences read/write by caller only; verify target scoping |
  | `routes/upload.js` | 5 | **GAP** — see SEC-09 |
  | `superAdmin.js`, `collegeAdmin.js`, `auth.js`, `config.js`, `health.js`, `public.js`, `verification.js` | 84 | **Legitimate** — platform-scope role-gated (`routerRole`), public, or inline-scoped (verified id-card/upload ownership checks below) |
- **Impact:** Cross-tenant read/write through AI, notifications, uploads.
- **Fix:** Add `sameCollege` where the resource is college-scoped; explicit platform-scope assertions where not.
- **Verification:** NOT FIXED (existence verified; exploitability of AI context leakage UNVERIFIED).

### SEC-08 · P1 · Website · Cookie-accepted JWT without CSRF protection
- **File/Route:** `backend/middleware/auth.js:10-11` accepts `req.cookies.token`; **no CSRF token middleware found anywhere** (grep across backend).
- **Impact:** If a cookie is ever set (or planted via subdomain), state-changing requests ride the victim's session. Cookie `SameSite` attributes UNVERIFIED (no cookie-setting code confirmed this phase).
- **Fix:** Either drop cookie acceptance (frontend uses `Authorization` header — verified shared.js) or add SameSite=strict + CSRF tokens for cookie paths.
- **Verification:** NOT FIXED; cookie attributes UNVERIFIED.

### SEC-09 · P1 · Website · Privileged upload deletion is not tenant-scoped
- **File/Route:** `backend/controllers/uploadController.js:185-191` (`DELETE /api/upload/delete`)
- **Evidence:** ownership check exists for normal users ✅ (corrects Phase 1's "bypass" wording), **but** `isPrivileged` (`superadmin`/`collegeAdmin`) skips all scoping — a collegeAdmin of college A who knows/guesses a file URL can delete college B's files; also `!record && isPrivileged` deletes by URL with no record at all.
- **Fix:** Scope privileged deletes to `record.collegeId === req.user.collegeId` (superadmin exempt); require record presence.
- **Verification:** NOT FIXED.

---

## 3. Findings — P2 (Medium)

### SEC-10 · P2 · Website · Production CSP allows `'unsafe-inline'` + `'unsafe-eval'`
`backend/server.js:168-177`: `scriptSrc` includes both; `connectSrc` allows any `ws:`/`wss:`; `imgSrc` allows any `https:`. Weakens XSS containment for a frontend that renders API data into the DOM (breadth of `innerHTML` use across `frontend/live/*.js` ≈ 500 KB — **UNVERIFIED**). Fix: nonces for inline scripts, explicit connect-src origins, remove `unsafe-eval`.

### SEC-11 · P2 · Website · Seeder runs destructive `deleteMany` with no production guard
`backend/seeder.js` auto-loads `.env` (line 1) and executes college-scoped `deleteMany` (lines 528–652) with **no `NODE_ENV`/URI allow-list check** before deleting. Scoped per collegeId (mitigation) but still destructive against whatever `MONGO_URI` points to. Fix: hard refuse when `NODE_ENV=production` or URI not allow-listed; require `--dry-run`/`--college` flags.

### SEC-12 · P2 · Android · Production Render config sets `MONGODB_DB: test`
`backend/render.yaml` envVars: `MONGODB_DB value: test` with `autoDeploy: false`. Either production writes to a DB literally named `test` or the real value is dashboard-managed — **UNVERIFIED which**. Owner action: confirm actual production DB name; never let a destructive script resolve to it by accident.

### SEC-13 · P2 · Both · Ephemeral security state (lockout, OTP, rate buckets)
Website login lockout = in-memory `Map` (`authController.js:36-38`); Android OTP store = in-memory (Phase 2 §5). Survives neither restart nor horizontal scaling (Phase 18 will add instances) → lockout/OTP protections silently degrade. Fix: shared store (Redis or DB) before scaling out.

### SEC-14 · P2 · Both · JWT configuration drift
Website: 7d access + 30d refresh, **separate** refresh secret enforced in prod (`config/jwt.js:35-46` ✅). Android: single `JWT_SECRET`, expiry `2h` (code default) vs `7d` (Render) — a token minted under one config is validated under the other after consolidation. Fix: single canonical claim contract (Phase 9) + migration note for existing tokens.

### SEC-15 · P2 · Android · Validation coverage gap
Only 3/33 route files use zod (auth + academic-structure + …); 30 rely on manual checks — completeness per endpoint **UNVERIFIED** (Phase 2). Native-driver injection surface: no `$where`, no raw string queries found; `$regex` inputs pass through `safeRegex()` escaping ✅ (`academic-structure.js:360,395,455…`). Risk is input-validation inconsistency rather than classic injection.

### SEC-16 · P2 · Android · `.env` on disk with secret-shaped material; history exposure unverifiable
`backend/.env` exists (observed in Phase 2 — contents not read). This workspace copy has `.git` but the agent could not confirm historical commits containing it; upstream `secret-scan.yml` workflow exists. Owner action: run gitleaks/GitHub secret scanning on full history; rotate any exposed credential category until verified.

### SEC-17 · P2 · Website · Three parallel frontend API implementations
`shared.js` `window.api` (live), `js/api.js` (dead but precached), inline `login/register/verify` fetch logic — divergent token handling and error handling increase the chance of inconsistent security behavior during Phase 16 migration. Fix: single helper during integration (no UI redesign).

### SEC-18 · P2 · Both · No request-ID/error-code contract
Website has `correlationId` middleware ✅ but no `meta.requestId` in responses; Android has none found. Impedes incident tracing. Fix: canonical envelope (Phase 10).

---

## 4. Findings — P3 (Low)

| ID | Platform | Finding | Evidence |
|---|---|---|---|
| SEC-19 | Website | Hardcoded fallback Google OAuth client id (public identifier, low risk, env-hygiene) | `authController.js:20` |
| SEC-20 | Website | Dev-only JWT fallback secret exists but prod refuses missing/placeholder secrets ✅ (residual risk: `NODE_ENV` misconfiguration) | `config/jwt.js:17-33`; deploy configs set `NODE_ENV=production` (render.yaml, vercel.json) |
| SEC-21 | Website | Docker-compose default container credentials in tracked file (category only) | `docker-compose.yml` |
| SEC-22 | Website | Seeder seed passwords in tracked file (category only; seed-only) | `backend/seeder.js` |
| SEC-23 | Website | `trust proxy` hardcoded `2` in prod (safe, not spoofable; less flexible than Android's clamped config) | `server.js:162` |
| SEC-24 | Android | Face verification has a weaker non-ML fallback mode (accuracy/anti-spoof downgrade path) | Phase 2 §15 |
| SEC-25 | Android | `ALLOW_DEV_OTP` escape hatch exists — must be impossible in production | Phase 2 §5; verify boot guard before cutover |
| SEC-26 | Both | CSV exports: website neutralizes CSV-formula injection ✅; Android export formula-safety **UNVERIFIED** | Phase 1/2 audits |

---

## 5. Strengths (verified — carry these into the central backend)

1. **Website global sanitize middleware** — strips `$`-operators, `__proto__`/`constructor`/`prototype`, HTML tags, depth caps (`middleware/sanitize.js:2-16`).
2. **Webhook signatures:** website verifies Razorpay HMAC over preserved raw body with **`crypto.timingSafeEqual`** (`services/razorpayService.js:91,109-122`; raw body route `server.js:193-197`); Android adds per-college fail-closed HMAC + AES-256-GCM at rest + `claimPayment` idempotency (Phase 2 §13).
3. **Boot-time secret hygiene:** both backends refuse to start in production with missing/placeholder secrets; Android additionally refuses empty `CORS_ORIGINS` in production (SEC-014) and clamps `trust proxy` to [0,3].
4. **`tokenVersion` revocation on both sides**; website additionally hashes password-reset tokens (SHA-256) and enforces a strong password regex.
5. **Upload hardening both sides:** MIME allow-list + magic-byte sniffing, size caps, path-traversal rejection (`uploadController.js:175-177`), college-derived folders (Android SEC-018).
6. **Rate limiting:** Android 9 limiter families incl. per-phone OTP limits; website `authLimiter`/`verifyLimiter` + `trust proxy` fixed.
7. **Socket token auth exists on both sides** (`server.js:129-132`; `socket.js:14-19`) — room *authorization* is the gap (SEC-02), not authentication.
8. **No secret leakage in git:** website history contains only `.env.example`; Android history contains only RN-template `frontend/ios/.xcode.env` (verified contents = `NODE_BINARY` path only, no secret) ✅.

---

## 6. Prioritised Remediation Roadmap

| Priority | ID | Action | Gate |
|---|---|---|---|
| 1 | SEC-01 | Strip client `userId` from notification create; add tenant guard + test | before staging pilot |
| 2 | SEC-02 | Socket room membership checks; fail-open → fail-closed; socket security tests | before staging pilot |
| 3 | SEC-03 | Fail-closed encryption key; inventory keys used at rest; rotation runbook | before any payment migration |
| 4 | SEC-04 | Upgrade mongoose/ws/engine.io/socket.io; re-run audit to 0 critical | before cutover |
| 5 | SEC-05 | Download tickets replace query JWTs | before cutover |
| 6 | SEC-06/07/09 | Socket CORS allowlist; `sameCollege` on ai/notifications/preferences/uploads; tenant-scope privileged deletes | before cutover |
| 7 | SEC-08/10–18 | CSRF/CSP/seeder-guard/DB-name confirmation/lockout store/JWT unification/validation coverage | staged through Phases 9–14 |
| 8 | SEC-19–26 | Hygiene items + owner-side verification actions | before cutover |

**Owner-side actions (cannot be done by this audit):** confirm production `MONGODB_DB` (SEC-12), run secret scanning on full GitHub history (SEC-16), verify which encryption key protects existing payment configs (SEC-03), rotate any credential category confirmed exposed.

---

## 7. UNVERIFIED

- Exploitability depth of SEC-01/SEC-02 beyond the concrete repro paths described (no live execution this phase).
- Cookie `SameSite` attributes; stored-XSS breadth across `frontend/live/*.js`; AI prompt persistence/logging; PM2 job duplication at runtime; real index/query plans; Playwright E2E; live third-party behavior.
- Whether production Render/Vercel services currently run with any of the vulnerable versions **deployed** (local lockfiles audited; deployed artifact UNVERIFIED).
- `ALLOW_DEV_OTP` production guard; `GEOFENCE_TASK` consumer.

**Consolidation Gate:** Security hardening waves (`wave0_security.test.js`, `security_hardening.test.js`, `frontend_security.test.js`, `security_verification.js`, `waves1_2`, `waves3_4`, `waves5_7`) implemented & passing locally. Remaining owner actions before production cutover: **SEC-03** historical key inventory, **SEC-12** Atlas DB name verification, and **SEC-16** full-history GitHub secret scan + rotation.
