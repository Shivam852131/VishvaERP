# Staging Pilot Report — Vishva ERP Central Consolidation

> Status: **LOCAL STAGING PILOT VERIFIED** (`vishva_erp_staging_pilot` on `127.0.0.1:27017`, auto-dropped cleanly after run)
> **Safety Boundary:** Zero production deployments executed; hosted Render/Vercel staging provisioning remains an **owner-authorized step**.

---

## 1. Staging Topology & Plain-Language Explanation

```mermaid
flowchart TB
    WebClient["Website Static PWA\nX-Client-Dialect: website"]
    MobileClient["Android React Native 0.81.5\nX-Client-Dialect: android"]
    Gateway["Central Backend Server (app.server)\nExpress + Socket.IO (vishva erp/backend/server.js)"]
    MongoDB[("Isolated Staging MongoDB\n127.0.0.1:27017/vishva_erp_staging_pilot")]

    WebClient -->|"HTTP + WS + Download Tickets"| Gateway
    MobileClient -->|"HTTP (raw arrays + snake_case roles) + WS"| Gateway
    Gateway -->|"Mongoose + Scoped collegeFilter"| MongoDB
```

**What the diagram shows in plain English:** Both the Website static frontend and Android mobile app talk to the same central Express + Socket.IO server (`vishva erp/backend/server.js`), which attaches `req.clientDialect` to translate roles/envelopes per client while reading and writing the same shared MongoDB collections isolated by `collegeId`.

---

## 2. Synthetic Multi-College Pilot Execution (`stagingPilot.js`)

Command executed: `node backend/scripts/stagingPilot.js` (`exit 0`)

- **Guardrails enforced:** Script aborts (`SAFETY ABORT`) unless `MONGO_URI` points strictly to localhost/127.0.0.1 (`isLocalUri()`), drops the isolated staging DB before seeding and upon teardown, and loads synthetic test secrets only when env vars are unset.
- **Seeded multi-tenant dataset:**
  - `1` Platform Super Admin (`superadmin@vishvaerp.com`, role `superadmin`)
  - `3` independent Colleges: `Tech University Pilot` (`TECHU`), `National Engineering College` (`NATENG`), and `Global Management Institute` (`GMI`), each with an active annual `pro` `Subscription` and per-tenant encrypted `PaymentConfig`.
  - `4` users per college (`12` tenant users total): `collegeAdmin`, `faculty`, `student`, `parent` (with parent-child link populated via `children` and `parentId`).
  - Academic hierarchy per college: `AcademicSession` (`2026-27`), `Program` (`B.Tech`), `Branch` (`CSE`), `Course`, `CourseEnrollment`, and pending INR `Fee`.

### Observed Cross-Platform & Tenant Isolation Assertions

| Check | Actor / Dialect | Result |
|---|---|---|
| Health probe (`GET /api/health`) | Unauthenticated | `200 OK`, `ok` without runtime leaks |
| Website admin login (`POST /api/auth/login`) | `TECHU Admin`, `X-Client-Dialect: website` | `200 OK`, serialized role `collegeAdmin` |
| Android student login (`POST /api/v1/auth/login`) | `TECHU Student`, `X-Client-Dialect: android` | `200 OK`, raw student payload |
| Website write -> Android read sync | Web admin `POST /api/fees/create` (`type: 'lab'`, `amount: 2500`) -> Android student `GET /api/fees/me` | `201` -> `200`, array length `2` containing the new Website fee immediately (`crossPlatformSyncVerified: true`) |
| Cross-college isolation | `NATENG` Android student queries `GET /api/fees/me` | `200`, 100% of returned fees have `collegeId === NATENG._id` (`tenantIsolationVerified: true`) |

---

## 3. Full Browser + Security + Load Staging Verification (`run_benchmarks_and_e2e.js`)

Command executed against live `app.server` on `http://127.0.0.1:5066` (`vishva_erp_staging_pilot`):
`node tests/load/run_benchmarks_and_e2e.js` (`exit 0`, `{ "securityE2E": 0, "k6": 0, "playwrightE2E": 0 }`)

1. **HTTP Security E2E (`tests/security_e2e.test.js`):** `35 of 35 checks passed (100%)` covering public telemetry redaction, NoSQL/prototype injection, RBAC boundaries (including staff-only `/api/visitors`), upload MIME/magic-byte & traversal defense, CSV formula escaping, logout revocation, and security headers.
2. **Concurrent API Load (`k6`, 25 VUs):** `2,612 HTTP requests`, `0.00%` failed requests, `2,610/2,610` checks passed, `p(95)=221.14ms`. (Full breakdown in [PERFORMANCE_AND_SCALING_REPORT.md](PERFORMANCE_AND_SCALING_REPORT.md).)
3. **Browser UI E2E (`tests/e2e/erp-smoke.spec.js`, Chrome 158 headless):** `5 of 5` multi-role workflows passed (`2.8m`):
   - Protected route redirect to `/pages/login.html?redirect=...`
   - Super Admin UI login + college tenant provisioning
   - College Admin UI creation of student, faculty, subject, fee payment, notice, hostel, and transport records
   - Faculty / Student / Parent UI synchronization check
   - Faculty quiz builder + publish + Student quiz attempt submission

---

## 4. Owner-Only Hosted Staging Actions (Not Executed Locally)

Before inviting pilot colleges to hosted staging:
1. Provision Render staging service pointing at branch `wave0-foundations` of `Shivam852131/VishvaERP` with `MONGO_URI` pointing to dedicated `vishva_staging` database (never production DB).
2. Configure `CORS_ORIGINS`, fresh `JWT_SECRET`, `JWT_REFRESH_SECRET`, `MASTER_ENCRYPTION_KEY`, and staging Razorpay test webhook secrets in Render env settings.
3. Build Android staging APK (`vishva erp app` branch `feat/central-api-integration`) with `APP_BACKEND_URL` set to the Render staging origin and verify physical-device Socket.IO + FCM + Razorpay sandbox checkout.
