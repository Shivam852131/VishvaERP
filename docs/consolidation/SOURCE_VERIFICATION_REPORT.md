# SOURCE VERIFICATION REPORT — Vishva ERP

**Phase 0 deliverable** · Generated: 2026-12-03 · Updated: 2026-12-05
> **Post-Consolidation Status:** Baseline Phase 0 snapshot below (`8156e51` on `VishvaERP/main`, `1895315` on `Vishva-ERP-App/main`) was preserved untouched on GitHub remotes. Local working branches now hold the verified central backend consolidation (`wave0-foundations` in `vishva erp/`) and React Native client alignment (`feat/central-api-integration` in `vishva erp app/`, with `vishva erp app/backend/` unchanged from `main`). Zero commits pushed and zero live deployments executed without owner authorization.

---

## 1. Executive Summary

| Question | Answer |
|---|---|
| ZIP archives in workspace? | **None found** (recursive search, depth 4, excluding `node_modules`) |
| Website repo matches GitHub? | **YES** — local `main` == `origin/main` after `git fetch` |
| Android repo matches GitHub? | **YES** — local `main` == `origin/main` after `git fetch` |
| Uncommitted user changes? | **NONE** in either repository (`git status --porcelain` empty) |
| GitHub accessibility | **Verified** — `git fetch origin` succeeded for both remotes on 2026-12-03 |
| ZIP-vs-Git comparison | **N/A** — no ZIP archives exist to compare |

Because no ZIP archives exist, all ZIP-comparison requirements are recorded as
**NOT APPLICABLE (no ZIP present)** rather than as failures. The current
GitHub-synced source code is the single source of truth.

---

## 2. Website Repository — `Shivam852131/VishvaERP`

Local path: `C:\Users\shiva\OneDrive\Desktop\vishva\vishva erp`

| Field | Value |
|---|---|
| Remote | `https://github.com/Shivam852131/VishvaERP.git` |
| Branch | `main` |
| HEAD SHA | `8156e51fc7cbe35bd86c8c8ea93fc57af9e89587` |
| `origin/main` SHA | `8156e51fc7cbe35bd86c8c8ea93fc57af9e89587` (identical) |
| HEAD commit | `chore: snapshot all project files (backend, docs, tests) - synced with origin/main c448707` (2026-12-03 18:42 +0530) |
| Working tree | **Clean** (0 modified/untracked entries) |
| Tracked files (excl. `node_modules`, `.git`) | **412** |
| Node.js requirement | `>=18.0.0` (package.json `engines`); npm `>=9.0.0` |
| Lockfile | `package-lock.json` (root only — single-package repo) |
| `.env` tracked in git? | **No** — only `.env.example` and `backend/.env.example` are tracked; `.env`/`.env.*` gitignored |

### 2.1 Stack

| Layer | Technology | Version (declared) |
|---|---|---|
| Backend framework | Express | `^4.18.2` |
| Database access | **Mongoose** | `^8.3.4` |
| Auth | `jsonwebtoken` + `bcryptjs` | `^9.0.2` / `^2.4.3` |
| Realtime | Socket.IO | `^4.8.1` |
| Payments | Razorpay SDK | `^2.9.6` |
| Frontend | **Static HTML/CSS/vanilla JS** (no framework, no bundler) | — |
| Frontend hosting | Vercel (static build + serverless `/api`) | `vercel.json` v2 |
| Backend hosting | Render (`render.yaml`, `node backend/server.js`), also Docker/PM2/Nginx configs | — |

### 2.2 Backend structure (counts exclude `node_modules`, `uploads`)

| Directory | Files |
|---|---|
| `backend/` total | 175 |
| `backend/models/` | 49 |
| `backend/routes/` | 35 |
| `backend/controllers/` | 37 |
| `backend/services/` | 13 |
| `backend/modules/` (recursive) | 15 |
| `backend/jobs/` | 3 |
| `backend/middleware/` | 10 |
| `api/index.js` | Vercel serverless wrapper (`serverless-http`) around `backend/server.js` |

### 2.3 Frontend structure

- `frontend/pages/` — role areas: `super-admin/`, `college-admin/`, `faculty/`, `student/`, `parent/`, `legal/` + top-level `login.html`, `register.html`, `verify.html`, `messages.html`, `ai-tools.html`
- `frontend/js/` — `api.js` (API helper), `shared.js`, plus branding/CMS helpers
- `frontend/service-worker.js`, `offline.html` — PWA offline support
- **Stale script detected:** `package.json` defines `frontend:build` → `npm --prefix frontend-react run build`, but **no `frontend-react/` directory exists**. Recorded as a known defect (non-blocking; Vercel build script is a no-op echo).

### 2.4 Tests present (not yet executed in Phase 0)

`tests/`: `security_verification.js`, `security_hardening.test.js`, `frontend_security.test.js`, `phase2_verification.test.js`, `college_lifecycle_e2e.test.js`, `security_e2e.test.js`, plus ad-hoc scripts (`test_ai_output_style.js`, `test_chat_mobile.js`, `test_notifications.js`, `test_profile_pages.js`, `verify_atlas_sync.js`), and `tests/e2e/erp-smoke.spec.js` (Playwright).

> Execution status recorded in Phase 19; Phase 0 only inventories them.

### 2.5 Security / migration documentation present

`SECURITY_AUDIT_REPORT.md`, `SECURITY_DEPLOYMENT_CHECKLIST.md`, `SECURITY_HARDENING_REPORT.md`, `SECURITY_IMPLEMENTATION_REPORT.md`, `SECURITY_TEST_REPORT.md`, `docs/DATABASE_MIGRATION_GUIDE.md`, `docs/IMPLEMENTATION_CHANGELOG.md`, `PLAN.md`.

---

## 3. Android Repository — `Shivam852131/Vishva-ERP-App`

Local path: `C:\Users\shiva\OneDrive\Desktop\vishva\vishva erp app`

| Field | Value |
|---|---|
| Remote | `https://github.com/Shivam852131/Vishva-ERP-App.git` |
| Branch | `main` |
| HEAD SHA | `189531580124548974ae740fc411824688c938b6` |
| `origin/main` SHA | `189531580124548974ae740fc411824688c938b6` (identical) |
| HEAD commit | `chore: full repository snapshot 2026-12-03 (all 643 files)` (2026-12-03 18:43 +0530) |
| Working tree | **Clean** (0 modified/untracked entries) |
| Tracked files (excl. `node_modules`, `.git`) | **2603** |
| Node.js requirement | `>=18.0.0` (backend `engines`); README states Node 20+ recommended |
| Lockfiles | `backend/package-lock.json`, `frontend/package-lock.json` (two packages) |
| `.env` tracked in git? | **No** — `.env` gitignored; `.env.example` / `.env.test.example` tracked |

### 3.1 Stack

| Layer | Technology | Version (declared) |
|---|---|---|
| Backend framework | Express (+ `express-async-errors`) | `^4.21.2` |
| Database access | **MongoDB Native Driver** | `^6.21.0` |
| Validation | Zod | `^4.6.7` |
| Logging | pino + pino-http | `^9.5.0` / `^10.3.0` |
| Auth | `jsonwebtoken` + `bcrypt` | `^9.0.2` / `^6.0.0` |
| Realtime | Socket.IO | `^4.8.1` |
| Payments | Razorpay (platform + per-college `payment_configs`) | — |
| Mobile frontend | **React Native 0.81.5** (bare CLI, Hermes, new architecture) | `react-native: 0.81.5` |
| Tests | Jest 30 (backend), Jest 29 (frontend) + Supertest | — |
| CI | GitHub Actions: `android-ci`, `android-release`, `backend-ci`, `codeql`, `secret-scan` | `.github/workflows/` |

Note: a `backend/prisma/` directory exists (`schema.prisma`, seed scripts) but the
runtime data access is the **MongoDB native driver**; Prisma appears used for
seeding/tooling only. To be confirmed in Phase 2 audit.

### 3.2 Structure counts

| Location | Count |
|---|---|
| `backend/src/` files | 61 |
| `backend/src/routes/` route files | 33 |
| `backend/src/services/` | 4 |
| `backend/src/ml/` | 5 |
| `backend/models/` | 14 |
| `backend/tests/` | 38 |
| `frontend/src/` files | 214 |
| `frontend/src/screens/` directories | 17 top-level screen groups |
| `frontend/tests/` files | 37 |

### 3.3 Deployment configuration

- `backend/render.yaml` — Render free plan, `node src/server.js`, health `/health`,
  `autoDeploy: false`, full env-var inventory (names only inspected).
- Android release: GitHub Actions `android-release.yml` using
  `ANDROID_KEYSTORE_BASE64` secret; release keystore intentionally NOT the debug key.
- EAS config present (`eas.json`) though primary build path is local Gradle script.

---

## 4. Environment-Variable Name Inventory (names only — **no values read or reproduced**)

### Website (`MONGO_URI` family)
`NODE_ENV`, `PORT`, `MONGO_URI`, `MONGO_APP_NAME`, `MONGO_MAX_POOL_SIZE`, `MONGO_MIN_POOL_SIZE`, `MONGO_CONNECT_RETRIES`, `MONGO_RETRY_DELAY_MS`, `MONGO_SERVER_SELECTION_TIMEOUT_MS`, `MONGO_SOCKET_TIMEOUT_MS`, `MONGO_HEARTBEAT_MS`, `MONGO_RETRY_WRITES`, `MONGO_AUTO_INDEX`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, `JWT_EXPIRE`, `RATE_LIMIT_GENERAL`, `RATE_LIMIT_AUTH`, `PUBLIC_EXPOSE_FINANCIAL_METRICS`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `AI_PROVIDER`, `OPENAI_API_KEY`, `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_USER`, `EMAIL_PASS`, `EMAIL_FROM`, `GOOGLE_CLIENT_ID`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `FRONTEND_URL`, `CAPACITOR_SERVER_URL`, `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_FROM`, `ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_ALIAS_PASSWORD`, `SUPER_ADMIN_EMAIL`, `SUPER_ADMIN_PASSWORD`, `LOG_LEVEL`

### Android backend (`MONGODB_URI` family)
`MONGODB_URI`, `MONGODB_DB`, `PORT`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `CORS_ORIGINS`, `TRUST_PROXY_HOPS`, `MASTER_ENCRYPTION_KEY`, `PLATFORM_RAZORPAY_KEY_ID`, `PLATFORM_RAZORPAY_KEY_SECRET`, `PLATFORM_RAZORPAY_WEBHOOK_SECRET`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `LOG_LEVEL`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, `OLLAMA_TIMEOUT`, `GROQ_API_KEY`, `GROQ_MODEL`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `OPENAI_API_KEY`, `OPENAI_MODEL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `GOOGLE_APP_REDIRECT_URI`, `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_SERVICE_ACCOUNT_KEY`, `GOOGLE_CALENDAR_ID`, `GOOGLE_SHEET_SYNC_INTERVAL_MS`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_FROM`
Frontend (build-time, `react-native-dotenv`): `APP_BACKEND_URL`, `APP_RAZORPAY_KEY_ID`

### Critical divergence noted for Phase 9
- Website: `MONGO_URI` + `JWT_SECRET`/`JWT_REFRESH_SECRET`/`JWT_EXPIRE`
- Android: `MONGODB_URI` + `JWT_SECRET`/`JWT_EXPIRES_IN` (**single secret, no refresh secret**)
- These MUST be reconciled in the central backend without breaking either login flow.

### Secret-hygiene verification performed in Phase 0
- `git ls-files | grep '\.env$'` → only `.env.example` files tracked in both repos. ✅
- `.env` files exist on disk locally but are gitignored. **Their values were not opened.**
- Historical leak scan of tracked files: deferred to Phase 4 (CENTRAL_SECURITY_AUDIT.md).

---

## 5. ZIP Comparison Results

| Check | Result |
|---|---|
| ZIP archives present in workspace | **NONE** (searched `**/*.zip` at workspace root and depth-4 recursive) |
| ZIP vs GitHub file diff | **N/A — no ZIP** |
| ZIP vs GitHub hash diff | **N/A — no ZIP** |
| ZIP package.json diff | **N/A — no ZIP** |

**Limitation documented:** any ZIP the owner may have uploaded elsewhere was not
visible in this workspace; if one exists, re-run comparison before cutover.

---

## 6. Divergence Between the Two Repositories (summary — detail in Phase 3/5 docs)

| Aspect | Website | Android |
|---|---|---|
| DB access | Mongoose ODM | MongoDB native driver |
| DB env var | `MONGO_URI` | `MONGODB_URI` |
| DB name default | `vishvaerp` (URI path) | `MONGODB_DB=test` (render.yaml!) |
| Port | 5000 | 8000 |
| JWT | HS256, 7d, refresh secret separate | HS256, `JWT_EXPIRES_IN` 2h–7d (config), no refresh secret |
| Password hash | bcryptjs | bcrypt (compatible algorithm, different lib) |
| Validation | express-validator | Zod |
| Logging | morgan | pino |
| CORS | `FRONTEND_URL` | `CORS_ORIGINS` (refuses to start empty in production) |
| Payments | Platform Razorpay keys only | Platform keys + **per-college encrypted `payment_configs`** |
| Tests | Security-focused scripts + Playwright | Jest suites (backend 300 tests / frontend 704 tests claimed — **UNVERIFIED until executed**) |

---

## 7. Unverified Assumptions (explicitly NOT assumed)

1. README test counts (33 suites/300 backend, 36 suites/704 frontend) — **UNVERIFIED** until Phase 19 execution.
2. Production deployment status of either Render service — **UNVERIFIED** (no live-system access; no deployment attempted).
3. Production database contents/counts — **UNVERIFIED** (no production connection used).
4. Whether both backends currently point at the same Atlas cluster — **UNVERIFIED** (requires owner confirmation; env values not read).
5. "Phases 1–10 complete" claim in Android README — treated as a claim; source inspection governs.
6. Whether `frontend/` static site and Android app are the only frontends (a Capacitor reference exists in website env comments) — **UNVERIFIED**, to be checked in Phase 1.

---

## 8. Phase 0 Gate

- [x] Both repositories inspected
- [x] Exact revisions recorded (SHA above)
- [x] Branch + working-tree status recorded
- [x] package.json / lockfile inventory recorded
- [x] Environment-variable names inventoried (no values)
- [x] Deployment configuration recorded
- [x] ZIP comparison performed (N/A — none present)
- [x] Unverified items labeled

**Phase 0 status: PASSED.** Proceeding to Phase 1 (Website audit) and Phase 2 (Android audit).
