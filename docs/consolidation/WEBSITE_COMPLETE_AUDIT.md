# Vishva ERP Website — Complete Engineering Audit (Phase 1)

> **Post-Consolidation Note (2026-12-05):** This baseline Phase 1 audit captures the pre-consolidation Website state (`vishva erp` on `main` @ `8156e51`). Waves 0-7 backend consolidation, safe migration scripts, static download-ticket hardening (`frontend/js/{shared,api}.js`), CI workflows, and end-to-end tests are now implemented on local branch `wave0-foundations`; see [CENTRAL_BACKEND_ARCHITECTURE.md](CENTRAL_BACKEND_ARCHITECTURE.md) and [IMPLEMENTATION_CHANGELOG.md](IMPLEMENTATION_CHANGELOG.md).

| Item | Value |
|---|---|
| Repository audited | `C:\Users\shiva\OneDrive\Desktop\vishva\vishva erp` |
| Audit date | 2026-12-03 |
| Audit mode | **READ-ONLY** — no file inside the repository was created, modified or deleted |
| Evidence rule | Every claim below is traced to source code (path + line). Where `README.md` / `docs/*.md` disagree with code, **code wins** and the contradiction is recorded in §13 |
| Secret rule | No secret values were read or printed. `.env` was never opened. Only `.env.example` and `process.env.*` **names** are referenced. Secret-*lookalike* strings are reported by **location + category only** |
| Test rule | Tests were inventoried from source only; **none were executed** |
| Companion data | `docs/WEBSITE_ENDPOINTS.csv` (525 rows), `docs/WEBSITE_MODELS.csv` (49 rows) |

**Headline counts**

| Dimension | Count |
|---|---|
| Endpoint registrations (source-level) | **525** (522 router-level + 3 app-level in `backend/server.js`) |
| Reachable method+URL pairs (after dual-mount expansion) | **1,300** distinct (1,050 distinct URL paths) |
| Router files | **47** (34 `routes/*.js` + 12 `modules/*Routes.js` + `server.js`) |
| Mongoose model registrations | **68** across **49** model files |
| Frontend HTML files | **96** → **91 distinct product screens** |

---

## 1. Scope & Method

### 1.1 What was examined
```
vishva erp/
├── backend/          server.js, routes/ (35), modules/ (12), controllers/ (36),
│                     services/ (13), jobs/ (3), middleware/ (10), utils/ (6),
│                     config/ (3), models/ (49), seeder.js
├── frontend/         index.html, 96 *.html total, js/ (7), live/ (3), css/, icons/
├── api/index.js      Vercel serverless entry
├── tests/            11 root test files + tests/e2e/ (2)
├── scripts/          15 build/utility scripts
├── scratch/          15 ad-hoc scripts (not production code)
├── docs/             21 markdown docs
└── deploy configs    vercel.json, frontend/vercel.json, render.yaml, Dockerfile,
                      backend/Dockerfile, docker-compose.yml, nginx.conf,
                      ecosystem.config.js, playwright.config.js, package.json
```

### 1.2 How endpoints were extracted
A balanced-parenthesis JavaScript parser (written **outside** the repo at
`C:\Users\shiva\AppData\Local\Temp\opencode\parse_routes.js` / `gen_csv.js`)
walked every `routes/*.js` and `modules/*.js` file and captured:

* `router.<method>(...)` registrations
* `router.route('path').<method>()` chains
* `router.use(<identifier>)` / `router.use(protect)` / `router.use(sameCollege)` guards — attributed to all routes declared **after** them in the same file
* `authorize('a','b')` role lists extracted from both route args and router-level guards

Three app-level routes registered directly on the Express app in `backend/server.js`
were added manually (webhook, robots, sitemap).

### 1.3 How models were extracted
`parse_models.js` / `gen_models_csv.js` captured every `mongoose.model(...)` call
plus the preceding `new Schema(...)` block, and emitted per-schema field names,
`unique: true` constraints, `.index(...)` declarations, `collection:` overrides and
`ref:` targets.

### 1.4 What was *not* done
* No test executed, no server started, no DB touched.
* No `.env` read.
* No runtime behaviour verified — anything requiring a running system is listed in §15.

---

## 2. Architecture

### 2.1 Component diagram

```mermaid
flowchart TB
    subgraph Clients["Clients"]
        WEB["Browser (Vanilla JS + Tailwind PWA)<br/>frontend/index.html + frontend/pages/**<br/>96 HTML files"]
        SW["service-worker.js<br/>offline cache / precache"]
        MOB["Mobile client (external repo)<br/>not present in this repository"]
    end

    subgraph Edge["Ingress"]
        VERCEL["Vercel — root vercel.json<br/>api/index.js (@vercel/node, 1024MB, 30s)<br/>+ @vercel/static for frontend/**"]
        VERCEL2["frontend/vercel.json<br/>rewrites /api,/uploads,/socket.io -> Render<br/>(conflicting config — see D-06)"]
    end

    subgraph Render["Render web service 'vishva-erp' (node backend/server.js :5000)"]
        SRV["backend/server.js<br/>compression -> correlationId -> CORS -> Helmet<br/>-> sanitize -> generalLimiter -> routes"]
        LEG["Legacy tree: app.use('/api/*') x50  (lines 271-320)<br/>X-API-Deprecated headers (207-209)"]
        V1["Versioned tree: app.use('/api/v1', routes/v1)<br/>50 mounts (routes/v1.js:5-54)"]
        SOCK["Socket.IO server (server.js:112)<br/>auth handshake + room-join authz (356-413)"]
        JOBS["jobs/index.js (server.js:439)<br/>feeScheduler / quizScheduler / scheduledNotificationService"]
        STATIC["static serving: /uploads (224, nosniff+attachment)<br/>+ frontendDir (242), SPA fallback"]
    end

    subgraph Routers["47 router files -> 525 registrations"]
        R1["routes/*.js (34)"]
        R2["modules/*Routes.js (12)"]
        R3["server.js app-level (3)"]
    end

    subgraph Core["Cross-cutting middleware"]
        AUTH["middleware/auth.js  protect()"]
        RBAC["middleware/rbac.js  authorize() / sameCollege() / ROLE_ALIASES"]
        SUB["middleware/subscription.js  requireSubscription() (collegeAdmin only)"]
        RL["middleware/rateLimiter.js general/auth/ai"]
        UPL["middleware/upload.js  magic-byte + allow-list + CSV-formula neutralisation"]
    end

    subgraph Services["backend/services (13)"]
        AI["aiService.js (Gemini preferred / OpenAI fallback / local templates)"]
        PAY["razorpayService.js (HMAC-SHA256 order+webhook verify)"]
        MAIL["emailService.js (nodemailer SMTP)"]
        TW["twilioVerifyService.js / whatsappService.js"]
        PUSH["pushNotificationService.js (firebase-admin)"]
        AUD["auditService.js (wired into ~25 controllers)"]
        SYNC["crossPlatformSync.js (mirrors into mobile-platform collections)"]
        PDF["pdfService.js / fileService.js / importService.js"]
        NT["parentNotificationService.js / scheduledNotificationService.js (node-cron)"]
    end

    subgraph Data["Persistence"]
        MONGO[("MongoDB (Atlas or local)<br/>49 model files / 68 model registrations")]
        UPDIR["backend/uploads/  (gitignored)"]
    end

    subgraph External["External systems"]
        GEM["Google Gemini generativelanguage.googleapis.com"]
        OA["OpenAI api.openai.com"]
        GGL["Google Identity Services (OIDC)"]
        RZP["Razorpay (orders, checkout, webhooks)"]
        SMTP["SMTP provider"]
        TWV["Twilio (WhatsApp OTP)"]
        FB["Firebase Cloud Messaging"]
        JITSI["Jitsi Meet (iframe + external_api.js)"]
    end

    WEB --> VERCEL
    WEB --> VERCEL2
    SW -.precache.-> WEB
    MOB -.HTTPS.-> VERCEL2
    VERCEL --> SRV
    VERCEL2 --> SRV
    SRV --> LEG
    SRV --> V1
    SRV --> SOCK
    SRV --> JOBS
    SRV --> STATIC
    LEG --> R1
    V1 --> R2
    SRV --> R3
    R1 --> AUTH
    R1 --> RBAC
    R1 --> SUB
    R1 --> RL
    R3 --> UPL
    R1 --> Services
    Services --> MONGO
    Services --> UPDIR
    Services --> External
    JOBS --> NT
    JOBS --> MONGO
```

### 2.2 Runtime request pipeline (`backend/server.js`)

| Order | Line | Stage |
|---|---|---|
| 1 | 163 | `compression({ level: 6, threshold: 1024 })` |
| 2 | 164 | `correlationId` (X-Correlation-Id) |
| 3 | 165 | `cors(corsOptions)` — prod allow-list from `FRONTEND_URL` + `RENDER_EXTERNAL_URL`, dev allow-all, `credentials: true` (lines 48–107) |
| 4 | 166–193 | `helmet` — CSP (prod only, `'unsafe-inline'`/`'unsafe-eval'` allowed in `scriptSrc`), HSTS, `frameAncestors 'self'`, `formAction 'self'` |
| 5 | 195–198 | **Raw-body route** `POST /api/razorpay/webhook` (`express.raw`, 2mb) — registered *before* `express.json` so HMAC can be verified over untouched bytes |
| 6 | 200–201 | `express.json({ limit: '2mb' })` + urlencoded |
| 7 | 202 | `sanitize` — strips `$`-prefixed keys, `__proto__`/`constructor`/`prototype`, HTML tags, depth/width caps |
| 8 | 204 | `generalLimiter` — 100 req/15 min prod (1000 dev), overridable by `RATE_LIMIT_GENERAL` |
| 9 | 207–209 | Legacy `/api` deprecation headers (`X-API-Deprecated`, `X-API-Deprecation-Info`) |
| 10 | 224–236 | `express.static(/uploads)` — `dotfiles: deny`, `nosniff`, `Content-Disposition: attachment` + `CSP: default-src 'none'; sandbox` for non-inline-safe extensions |
| 11 | 242–256 | `express.static(frontendDir)` — index disabled, per-extension cache policy |
| 12 | 259–265 | `GET /robots.txt`, `GET /sitemap.xml` (see defect **D-01**) |
| 13 | 268 | `app.use('/api/v1', routes/v1)` — versioned tree |
| 14 | 271–320 | 50 legacy `app.use('/api/<path>', ...)` mounts |
| 15 | 322+ | SPA fallback → `frontendIndex`, 404 JSON for unknown `/api/*` |
| 16 | 439 | `startAllJobs()` |
| 17 | 485 | `module.exports = app` (Vercel serverless import) |

### 2.3 Route-mount duality (important for interpreting counts)
Every router is reachable under **both** trees: `backend/server.js:271–320` (legacy
`/api/*`, 50 mounts) and `backend/routes/v1.js:5–54` (`/api/v1/*`, 50 mounts).
Several routers are double-mounted for path parity:

| Router | Mount prefixes |
|---|---|
| `leave.js` | `/api/leave`, `/api/hr`, `/api/v1/leave`, `/api/v1/hr` |
| `hostel.js` | `/api/hostel`, `/api/hostels`, `/api/logistics/hostels`, + all `v1` variants |
| `transport.js` | `/api/transport`, `/api/logistics/transport`, + all `v1` variants |
| `grievance.js` | `/api/complaints`, `/api/grievances`, + `v1` |
| `library.js` | `/api/library`, `/api/books`, + `v1` |
| `placement.js` | `/api/placements`, `/api/placement`, + `v1` |

**Tree asymmetries** (code-verified):
* `paymentConfig.js` → **legacy only** (`server.js:280`); absent from `routes/v1.js`.
* `notesRoutes.js` → **v1 only** (`routes/v1.js:33`); absent from the legacy mount list.

> **525 is a source-registration count, not a unique-URL count.** After expanding
> every mount prefix the same handler is reachable at **1,300 method+URL pairs**.

---

## 3. Endpoint Inventory

**Full data:** [`WEBSITE_ENDPOINTS.csv`](./WEBSITE_ENDPOINTS.csv) — columns
`RouterFile, Line, Method, RouterPath, MountPrefixes, RoleAuthorize, RouteGuards`.

### 3.1 Totals

| Metric | Value |
|---|---|
| Rows in CSV | **525** |
| — router-level registrations | 522 |
| — app-level (`server.js`) | 3 (`POST /api/razorpay/webhook`, `GET /robots.txt`, `GET /sitemap.xml`) |
| Method mix | GET 224 · POST 205 · PUT 46 · DELETE 36 · PATCH 14 |
| Distinct router files | 47 |
| Reachable method+URL pairs | 1,300 |
| Distinct URL paths | 1,050 |

### 3.2 Largest routers (registrations)

| Router file | Count | | Router file | Count |
|---|---:|---|---|---:|
| `routes/superAdmin.js` | 37 | | `routes/visitor.js` | 15 |
| `modules/quizRoutes.js` | 30 | | `routes/liveClasses.js` | 14 |
| `routes/placement.js` | 28 | | `routes/ai.js` | 14 |
| `routes/fee.js` | 24 | | `routes/transport.js` | 12 |
| `routes/attendance.js` | 23 | | `routes/event.js` | 12 |
| `routes/library.js` | 23 | | `routes/examGenerator.js` | 12 |
| `routes/hostel.js` | 22 | | `modules/campusRoutes.js` | 12 |
| `routes/leave.js` | 21 | | `modules/careerRoutes.js` | 11 |
| `modules/academicsRoutes.js` | 19 | | `modules/notesRoutes.js` | 11 |
| `routes/auth.js` | 18 | | `routes/collegeAdmin.js` | 11 |

Remaining 27 files carry 1–10 registrations each (full list in CSV).

### 3.3 Guard coverage

| Guard | Registrations | Share |
|---|---:|---:|
| `protect` (authentication) | **497 / 525** | 94.7% |
| explicit `authorize('...')` role list | **324 / 525** | 61.7% |
| `requireSubscription` (router-level) | **291 / 525** | 55.4% |
| rate limiter (`authLimiter`/`aiLimiter`/`verifyLimiter`) | **14 / 525** | 2.7% |
| `sameCollege` (tenant scoping) | **407 / 525** | 77.5% (118 lack it) |

**The 28 endpoints without `protect`** (all plausibly intentional, listed for completeness):

| File | Count | Nature |
|---|---:|---|
| `routes/auth.js` | 14 | register / login / OTP / Google / refresh / forgot / reset |
| `routes/verification.js` | 5 | OTP send/check/verify-and-login, channels, attempts |
| `server.js` | 3 | webhook (signature-verified), robots, sitemap |
| `routes/public.js` | 2 | `/website`, `/live-overview` (landing telemetry) |
| `routes/health.js` | 2 | `/`, `/db` (deliberately minimal public payload, `health.js:9-15`) |
| `routes/subscription.js` | 1 | `GET /plans` (public price list) |
| `routes/config.js` | 1 | `GET /config/public` |

> `routes/health.js:39` `GET /deep` **is** protected and restricted to
> `superadmin`/`collegeAdmin` — runtime details are intentionally not public.

### 3.4 Authentication surface (`routes/auth.js`)

| Line | Method + path | Limiter |
|---|---|---|
| 10 | `POST /auth/register` | authLimiter + validators |
| 17 | `POST /auth/login` | authLimiter + validators |
| 22–23 | `POST /auth/send-otp`, `/auth/verify-otp-login` | authLimiter |
| 24–25 | `POST /auth/send-phone-otp`, `/auth/verify-phone-otp` | authLimiter |
| 26 | `POST /auth/send-verification-otp` | authLimiter |
| 27–31 | `verify-email`, `check-device`, `google-login`, `google-origin-check` | — |
| 32–34 | `refresh-token`, `forgot-password`, `reset-password/:token` | authLimiter |
| 36–39 | `logout`, `GET /me`, `PUT /profile`, `PUT /change-password` | `protect` |

### 3.5 Notable app-level routes
* `POST /api/razorpay/webhook` — `server.js:195-198`, raw body, HMAC verified in `services/razorpayService.js:109-116`.
* `GET /robots.txt` — `server.js:260-262` → `<repo>/robots.txt` (exists).
* `GET /sitemap.xml` — `server.js:263-265` → `<repo>/sitemap.xml` (**missing**, see **D-01**).

---

## 4. Model Inventory

**Full data:** [`WEBSITE_MODELS.csv`](./WEBSITE_MODELS.csv) — columns
`File, ModelName, Collection, SchemaIdx, KeyFields, UniqueConstraints, Indexes, References`.

| Metric | Value |
|---|---|
| Model files (`backend/models/*.js`) | **49** |
| `mongoose.model()` registrations | **68** |
| Files containing a `collegeId` field | **45 / 49** |
| Files without `collegeId` | `Broadcast.js`, `College.js`, `OTP.js`, `PlatformSetting.js` |
| Files referencing `userId` | 12 |
| `mongoose.model()` calls outside `models/` | 0 |

### 4.1 Multi-model files

| File | Models registered |
|---|---|
| `Hostel.js` | Hostel, Room, Bed, HostelApplication, HostelOutpass, HostelVisitor, MessMenu (7) |
| `Placement.js` | PlacementCompany, PlacementJob, PlacementApplication (3) |
| `Alumni.js` | Alumni, AlumniEvent, AlumniDonation (3) |
| `SmartAttendance.js` | ClassroomLocation, LocationConsent, LivePresence (3) |
| `Assignment.js` | Assignment, Submission (2) |
| `CampusSensor.js` | CampusSensor, SensorReading (2) |
| `Communication.js` | Message, Notification (2) |
| `EnergyLog.js` | EnergyLog, SustainabilityGoal (2) |
| `Library.js` | Book, LibraryRecord (2) |
| `Mentorship.js` | Mentorship, MentorSession (2) |
| `SkillAssessment.js` | SkillAssessment, AssessmentAttempt (2) |

The remaining 38 files register exactly one model each (see CSV).

### 4.2 Tenant-column coverage
`collegeId` is present in 45/49 files. The four exceptions are defensible by design:
`College` **is** the tenant, `PlatformSetting` and `Broadcast` are platform-global,
`OTP` is keyed to an identifier rather than a tenant. Enforcement, however, is a
*middleware* concern — see §8.

### 4.3 Credential-bearing model
`backend/models/User.js`
* line 2 — `require('bcryptjs')`
* lines 58–72 — `pre('save')` hook, re-hash guard, `bcrypt.hash(password, 12)`
* lines 74–95 — `matchPassword()`; accepts `password` **or** `passwordHash` (mobile field), validates `$2a$`/`$2b$` prefix

---

## 5. Frontend Screens

### 5.1 Inventory

**96 HTML files** under `frontend/`.

| Area | Files | Guard (`shared.js:271-281`) |
|---|---:|---|
| `pages/college-admin/` | 30 | `['collegeAdmin']` |
| `pages/student/` | 25 | `['student']` |
| `pages/faculty/` | 12 | `['faculty']` |
| `pages/super-admin/` | 12 | `['superadmin']` |
| `pages/parent/` | 8 | `['parent']` |
| `pages/legal/` | 1 | public |
| top-level (`index`, `login`, `register`, `verify`, `messages`, `ai-tools`, `offline`, `googleb…`) | 8 | `messages`/`ai-tools` = all 5 roles; `login`/`register`/`verify`/`index` public |

**Distinct product screens = 91** (96 − 1 webmaster-verification file
`googleb05a3d008c49ca86.html` − 4 redirect stubs, see 5.3).

### 5.2 Screen → role map

* **Student (25):** dashboard, attendance, assignments, assessments, courses, results, fees, timetable, notes, library, complaints, leave, hostel, transport, live-class, mentorship, career, skills, placements, exam-prep, quiz-take, quiz-history, face-id, profile, settings†
* **College admin (30):** dashboard, students, faculty, courses, attendance, fees, fee-structures, fee-analytics, exams… (`exam-generator`), notices, events, grievances, complaints, hostel, transport, logistics, library, inventory, visitors, alumni, placement, feedback, hr, branding, iot-dashboard, sustainability, ai-intelligence, subscription, profile, settings†
* **Faculty (12):** dashboard, attendance, assignments, grades, timetable, notes, question-bank, quiz-builder, live-class, leave, profile, settings†
* **Super admin (12):** dashboard, colleges, users, plans, analytics, audit-logs, broadcast, database, system, website-editor, profile, settings
* **Parent (8):** dashboard, attendance, fees, results, notifications, child-profile, profile, settings†

† = redirect stub (5.3)

### 5.3 Screen defects / observations

* **4 redirect stubs:** `pages/{student,faculty,parent,college-admin}/settings.html` are 12-line `<meta http-equiv="refresh">` redirects to `profile.html` with **no scripts at all** — no route guard executes on them. (`super-admin/settings.html` is a real 629-line page.)
* **Two parallel API helpers:**
  * `frontend/js/shared.js` (74 KB) defines `window.api` at line 2054, plus `requireAuth`, `getPageGuardRoles`, `guardCurrentPage`, an early IIFE route guard (lines 284–301), XSS-safe `showToast`, `getSafeRedirectUrl`. Loaded by **86** HTML files.
  * `frontend/js/api.js` (8.7 KB) — a *second* full client with dual-key localStorage, proactive 30s refresh, 401 retry, 403 `SUBSCRIPTION_REQUIRED` redirect, multi-tab sync. **Not referenced by any HTML `<script src>`**; it appears only in the precache list of `frontend/service-worker.js:18`. Effectively dead/duplicated code (**D-04**).
* **10 HTML files do not load `shared.js`:** `googleb…html`, `offline.html`, `pages/{login,register,verify}.html`, the 4 settings stubs, `pages/legal/privacy.html`. `login/register/verify` carry their own inline `API_URL` + `fetch` logic (`login.html:803-806`), i.e. a **third** API-access implementation.
* **`frontend/live/` is the real data layer:** `live-admin-pages.js` (380 KB) and `live-pages.js` (119 KB) contain the actual page behaviour; they call `window.api.request(...)` (e.g. `live-pages.js:132,184,222,286,767-931`). Static HTML shells have almost no inline logic (`student/dashboard.html`: 0 inline `<script>`, 0 `api.` mentions).
* **Socket.IO client** is loaded dynamically from the backend origin (`shared.js:1117-1131`) with a CDN fallback (`cdn.socket.io/4.8.1`); `pages/college-admin/iot-dashboard.html:322,756` loads it directly.

---

## 6. Authentication Flow

```mermaid
sequenceDiagram
    participant U as Browser
    participant FE as shared.js / api client
    participant API as Express /api/auth/*
    participant DB as MongoDB (User, OTP)

    rect rgb(240,248,255)
    Note over U,DB: Login (password)
    U->>FE: submit email + password
    FE->>API: POST /api/auth/login  (authLimiter 10/15min)
    API->>API: sanitize -> in-memory lockout check (5 fails / 15 min)
    API->>DB: User.findOne({email})
    API->>API: user.matchPassword() -> bcrypt.compare (cost 12)
    API->>API: tokenVersion check (revoked sessions rejected)
    API-->>FE: accessToken (JWT, JWT_EXPIRE default 7d) + refreshToken (30d)
    FE->>FE: localStorage erp_token/token + erp_refresh_token (dual keys)
    end

    rect rgb(245,255,240)
    Note over FE,DB: Every subsequent call
    FE->>API: Authorization: Bearer <token>
    API->>API: middleware/auth.js protect()<br/>decode -> load user -> tokenVersion compare
    API->>API: rbac.js authorize(...) / sameCollege()
    API-->>FE: 200 / 401 / 403
    end

    rect rgb(255,248,240)
    Note over FE,DB: Refresh (single-flight, one retry)
    FE->>FE: expiry within 30s buffer OR 401 received
    FE->>API: POST /api/auth/refresh-token (authLimiter)
    API->>DB: tokenVersion verification
    API-->>FE: NEW access + NEW refresh (both rotated)
    FE->>API: retry original request once
    end

    rect rgb(255,240,245)
    Note over U,DB: Logout / revocation
    U->>API: POST /api/auth/logout (protect)
    API->>DB: tokenVersion++  (authController.js:1115-1124)
    API-->>U: 200
    FE->>FE: clear localStorage (all keys)
    end
```

### 6.1 Verified mechanisms

| Concern | Implementation | Evidence |
|---|---|---|
| Password hashing | bcrypt cost **12**, pre-save hook with re-hash guard | `models/User.js:58-72` |
| Password compare | prefix-validated bcrypt compare; legacy plaintext fallback branch | `models/User.js:74-95` |
| Access token | `JWT_SECRET`, `expiresIn: JWT_EXPIRE` (default `7d`) | `config/jwt.js:51-56` |
| Refresh token | **separate** `JWT_REFRESH_SECRET`, default 30d, must differ from access secret | `config/jwt.js:36-49` |
| Production secret hygiene | boot **fails** if secret < 32 chars or matches `^(change|replace|your|secret|password|example|test|default)` | `config/jwt.js:7-19, 27-31, 46-48` |
| Dev fallbacks | hardcoded dev-only secrets when `NODE_ENV !== 'production'` | `config/jwt.js:33, 45` |
| Session revocation | `tokenVersion` embedded in JWT and compared on every request; logout/reset bump it | `middleware/auth.js:33`, `authController.js:1117-1119` |
| Token sources | `Authorization: Bearer`, `req.cookies.token`, **and `req.query.token` for GET** | `middleware/auth.js:8-14` |
| Login lockout | 5 failed attempts / 15 min — **in-memory** (per-process) | `authController.js` (login) |
| Password reset | 32-byte token, **SHA-256 hashed at rest**, 1h expiry, legacy unhashed fallback, `tokenVersion` bump | `authController.js:334-346` |
| Email OTP | 6 digits, 10 min, 5 attempts, auto-provision as `student`/`parent` only | `authController.js` (sendOTP/verifyOTP) |
| Google OIDC | `verifyIdToken`, `email_verified` required, explicit `GOOGLE_CLIENT_IDS` allow-list, role provisioning via `GOOGLE_PROVISION_ROLES` | `authController.js:20-33` |
| Phone OTP | Twilio WhatsApp | `services/twilioVerifyService.js`, `whatsappService.js` |
| Trusted device | fingerprint + expiry lookup | `authController.js:754-770` |

### 6.2 Client-side auth behaviour (`frontend/js/shared.js`)
* `requireAuth(allowedRoles)` (line 232) — token presence, expiry pre-flight with refresh, role redirect to `ROLE_DASHBOARDS` (line 224).
* `getPageGuardRoles(path)` (line 271) — directory-based role mapping.
* Early IIFE guard (lines 284–301) hides `documentElement` before redirect to prevent UI flash / DOM data leakage.

---

## 7. Role-Based Access Control

### 7.1 Roles
Canonical roles and aliases — `middleware/rbac.js:1-12`:

| Canonical | Aliases accepted |
|---|---|
| `superadmin` | `super_admin`, `superadmin` |
| `collegeAdmin` | `college_admin`, `collegeAdmin` |
| `faculty` | `faculty` |
| `student` | `student` |
| `parent` | `parent` |
| `accountant` | `accountant` |
| `librarian` | `librarian` |
| `warden` | `warden` |
| `transport` | `transport` |

`authorize(...roles)` (line 17) expands each requested role through `ROLE_ALIASES`
and matches **both** canonical and raw `req.user.role`.

### 7.2 Enforcement layers

| Layer | Mechanism | Scope |
|---|---|---|
| Route | `authorize('collegeAdmin','superadmin')` etc. | 324/525 registrations carry an explicit list |
| Router | `router.use(protect)` then `router.use(sameCollege)` | applied at file top in most routers |
| Router | `router.use(requireSubscription)` | **only gates `collegeAdmin`** — every other role (incl. `superadmin`) passes (`middleware/subscription.js:5-8`) |
| Controller | inline role checks for edge cases | e.g. `reportController.downloadIdCard` |
| Model | `sameCollege` stamps `req.collegeId`; superadmin may supply any `collegeId` | `middleware/rbac.js` (sameCollege body) |
| Frontend | directory-based page guard | `shared.js:271-301` |
| Shared helper | `utils/accessControl.js` — centralised student-visibility rules, `STAFF_ROLES`/`ADMIN_ROLES`, parent→child resolution, `NO_MATCH` sentinel | file header comment documents a historical parent-visibility bug |

### 7.3 Frontend / backend role matrix consistency
Frontend page directories expose **5** dashboard roles
(`shared.js:224-230`: superadmin, collegeAdmin, faculty, student, parent).
Backend `authorize()` additionally recognises `accountant`, `librarian`, `warden`,
`transport` — roles with **no dedicated frontend area** (they are seeded in
`backend/seeder.js:148-151`). Net effect: these 4 roles can authenticate and hit
permitted APIs but have no first-class UI.

---

## 8. Multi-Tenancy

### 8.1 Design
* Tenant key = `collegeId` on 45/49 model files (§4.2).
* Enforcement = `sameCollege` middleware (`middleware/rbac.js`), which
  * allows `superadmin` to pass with **any** requested `collegeId`,
  * rejects non-superadmin users without a `collegeId`,
  * rejects a requested `collegeId` that differs from `req.user.collegeId`,
  * stamps `req.collegeId`.
* Verified by `tests/phase2_verification.test.js` (sameCollege pass/alias/reject/mismatch/stamp cases).
* Sample query discipline: **104** occurrences of `_id: req.params…, collegeId` across controllers/modules vs **0** occurrences of unscoped `findOne({ _id: req.params… })`.

### 8.2 Routers **without** `sameCollege` (11 + mount file)

| Router | protect | Assessment |
|---|---|---|
| `routes/superAdmin.js` (37) | ✔ | Role-scoped to `superadmin` — cross-tenant by design |
| `routes/collegeAdmin.js` (11) | ✔ | Role-scoped; relies on `req.user.collegeId` inside controllers |
| `routes/auth.js` (18) | partial | Pre-authentication surface |
| `routes/ai.js` (14) | ✔ | **No DB reads** — calls `aiService` only (`ai.js` requires no model); payload may still carry user-supplied student data. *Requires verification* |
| `routes/notifications.js` (10) | ✔ | See §8.3 |
| `routes/verification.js` (7) | partial | OTP / TOTP surface |
| `routes/upload.js` (5) | ✔ | Ownership checks inline in `uploadController` |
| `routes/notificationPreferences.js` (4) | ✔ | Self-scoped (`userId: req.user._id`) |
| `routes/public.js` (3) | partial | Public landing content |
| `routes/health.js` (3) | partial | `/deep` admin-gated |
| `routes/config.js` (1) | ✘ | Public config |
| `routes/v1.js` | n/a | mount file only |
| *(plus)* `routes/reports.js` — 1 of 4 routes | ✔ | see §8.3 |

**118 of 525** registrations have no `sameCollege` attribution.

### 8.3 Specific isolation observations (location + category only)

1. **`POST /api/notifications`** — `controllers/notificationController.js:29-46`.
   `userId` is read from the request body and used as the delivery target while
   `collegeId` is stamped from the **caller**. A `collegeAdmin`/`superadmin` can
   therefore address a notification to an arbitrary user id, including one in a
   different tenant. *Category: cross-tenant write / confused-deputy. Requires verification.*
2. **`GET /api/reports/id-card/:userId?`** — `routes/reports.js:15` is the only
   route in that file with neither `sameCollege` nor `authorize`. It delegates to
   `reportController.downloadIdCard`, which performs **inline** authorization
   (self / `superadmin` / `collegeAdmin` + college comparison) instead of the
   shared middleware. *Category: inconsistent authorization pattern (defense-in-depth
   relies on a single inline check).*
3. **`DELETE /api/upload/delete`** — `controllers/uploadController.js:169-207`
   performs ownership lookup inline (`uploadedBy` comparison, privileged bypass).
   *Category: same pattern as (2).*
4. **`routes/logistics.js`** uses `req.collegeId` directly (only controller in the
   tree that does) while others use `req.user.collegeId` — two competing idioms.
5. **`GET /api/health/deep`** returns provider/uptime detail to any
   `superadmin`/`collegeAdmin` **without** college scoping — informational only.

### 8.4 Cross-platform write path
`services/crossPlatformSync.js` mirrors Mongoose writes into raw collections
(`hostel_allocations`, etc.) for a separately-deployed mobile backend. This is a
second, non-Mongoose write surface sharing the same database. *Not audited — §15.*

---

## 9. Background Jobs, Socket.IO, Webhooks, Uploads

### 9.1 Jobs — `backend/jobs/index.js` (started at `server.js:439`, stopped on shutdown)

| Job | Schedule | Source |
|---|---|---|
| Fee overdue marking | every **60 min** (`Fee.updateMany` pending/partial + past due → `overdue`) | `jobs/feeScheduler.js:25-35` |
| Quiz scheduler | interval-driven expiry/publish handling | `jobs/quizScheduler.js` |
| Daily fee reminders | `0 9 * * *` Asia/Kolkata | `services/scheduledNotificationService.js:11` |
| Weekly attendance summary | `0 8 * * 1` Asia/Kolkata | `:21` |
| Daily assignment reminders | `0 16 * * *` Asia/Kolkata | `:31` |

No queue system (no Bull/Redis) — all jobs run in-process, meaning **multi-instance
PM2 cluster deployments run them N times**. *Requires verification.*

### 9.2 Socket.IO (`server.js`)

| Aspect | Detail | Line |
|---|---|---|
| Server creation | `new Server(server, …)` with configured CORS, payload size bound | 112 |
| Client handshake auth | token verified on connection | ~330-350 |
| Room-join authorization | `user:` rooms — cannot join another user's room; `college:` rooms — college must match; `role:` rooms — role must match; unauthenticated joins rejected | 356-396 |
| Broadcast authorization | cannot emit to a room not joined | 401-413 |
| Room name sanitisation | `[^a-zA-Z0-9_\-:]` stripped | 356, 401 |
| Emission surface | `emitDataChange` / `emitNotification` / `emitDirectMessage` / `req.io` used in **29 controllers** (top: `logisticsController` 17, `superAdminController` 16, `academicsController` 9, `liveClassController` 9) | grep result |

### 9.3 Webhooks

| Direction | Endpoint | Verification |
|---|---|---|
| **Inbound** | `POST /api/razorpay/webhook` (`server.js:195-198`) | `express.raw` preserved; HMAC-SHA256 over raw body with `PLATFORM_RAZORPAY_WEBHOOK_SECRET \|\| RAZORPAY_WEBHOOK_SECRET` (`services/razorpayService.js:100,109-116`) |
| Handled events | `payment.captured`, `payment.failed`, `refund.processed` / `refund.created` | `controllers/razorpayWebhookController.js:239-257` |
| Side effects | Fee / Payment / Subscription / College state transitions + realtime emit | `razorpayWebhookController.js:1-7, 56+` |

**Outbound webhooks: none found.** No third-party webhook dispatch code exists in
the repository (only Razorpay inbound).

### 9.4 Uploads

| Aspect | Detail | Evidence |
|---|---|---|
| Endpoints | `POST /upload/{avatar,image,file,multiple}`, `DELETE /upload/delete` (5) | `routes/upload.js:20-24` |
| Extension derivation | server-side MIME→extension allow-list; client filename **never** used | `middleware/upload.js:10-14` |
| Sub-directory | fixed allow-list, blocks `subdir=../../etc` | `:15-16` |
| Magic-byte check | images/PDF content spoofing blocked | `:17-18` |
| CSV hardening | neutralises `= + - @ TAB CR` formula injection | `:19-21` |
| Serving | `/uploads` static, `dotfiles: deny`, `nosniff`, non-inline extensions forced to `attachment` + `CSP: default-src 'none'; sandbox` | `server.js:224-236` |
| Storage | `backend/uploads/` (gitignored), created by Dockerfile `RUN mkdir -p …` | `.gitignore` |

---

## 10. Integrations

| System | Purpose | Trigger | Env vars (names only) | Evidence |
|---|---|---|---|---|
| **Google Gemini** | primary LLM (free tier) | `AI_PROVIDER` unset + `GEMINI_API_KEY` set | `GEMINI_API_KEY`, `GEMINI_MODEL`, `AI_PROVIDER` | `services/aiService.js:18-24, 462-513` (`generativelanguage.googleapis.com/v1beta`, model chain `gemini-3.5-flash` → `gemini-3.7-flash` → `gemini-3.1-flash-lite`) |
| **OpenAI** | fallback LLM | `AI_PROVIDER=openai` or no Gemini key | `OPENAI_API_KEY` | `aiService.js:5-15` (`require('openai')`) |
| **Local templates** | no-key degradation | neither key set | — | `aiService.js:19` comment |
| **Razorpay** | orders, checkout, refunds, webhooks | payment flows | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `PLATFORM_RAZORPAY_WEBHOOK_SECRET`, `PAYMENT_ENCRYPTION_KEY` | `services/razorpayService.js`, `controllers/feeController.js`, `.env.example` |
| **Google Identity Services** | browser sign-in | login/register pages | `GOOGLE_CLIENT_ID(S)` | `authController.js:20-33`, `pages/login.html` (`gsi/client`) |
| **SMTP (nodemailer)** | email OTP / receipts / notices | any mail send | `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_USER`, `EMAIL_PASS`, `EMAIL_FROM` | `services/emailService.js:5-24` |
| **Twilio** | WhatsApp phone OTP | phone login | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_FROM` | `services/twilioVerifyService.js`, `whatsappService.js` |
| **Firebase Admin (FCM)** | push notifications | device registration | `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` | `services/pushNotificationService.js:1-20` |
| **VAPID web-push** | browser push key exposure | `GET /config/public` | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | `routes/config.js:24-37` |
| **Jitsi Meet** | live classes (public SFU) | live-class pages | none | `frontend/pages/*/live-class.html` (`meet.jit.si/external_api.js`), CSP `frameSrc` |
| **Chart.js / Tailwind / Socket.IO CDN** | UI + realtime client | page load | none | `<script src>` inventory, `shared.js:1121` |
| **Web Push / PWA** | offline + install | `service-worker.js` | — | `frontend/service-worker.js` |

**Not present in this repo** despite being referenced by docs: Google Workspace API,
Groq, Cloudinary, Jitsi self-hosted, a second "mobile backend" deployment (§13 D-08).

Dependency list (`package.json`): `bcryptjs, compression, cors, dotenv, express,
express-rate-limit, express-validator, firebase-admin, google-auth-library, helmet,
jsonwebtoken, mongoose, morgan, multer, node-cron, nodemailer, openai, pdf-parse,
pdfkit, razorpay, serverless-http, sharp, socket.io, twilio, uuid, xlsx`
(26 runtime deps; dev: `@playwright/test`, `nodemon`).

---

## 11. Tests

> Inventoried from source only — **not executed**.

### 11.1 Root test suite (`tests/`, 11 files) — wired into npm scripts

| File | Wired into | Style | Assertions observed |
|---|---|---|---|
| `security_verification.js` (12.6 KB) | `test`, `test:security` | plain Node + `assert` | bcrypt cost ≥10, tokenVersion in JWT, tampered-token rejection, session revocation, SHA-256 reset tokens, `$`/dot sanitisation |
| `security_hardening.test.js` (25.0 KB) | `test`, `test:security` | plain Node | `__proto__`/`constructor`/`prototype` stripping at depth, NoSQL operator stripping, MIME→extension mapping, upload subdir allow-list, path-traversal containment |
| `frontend_security.test.js` (18.5 KB) | `test`, `test:security`, `test:frontend-security` | plain Node (reads frontend sources) | `escapeHTML`, `getSafeRedirectUrl` (protocol-relative, `javascript:`/`data:`, external absolute), `isTokenExpired`, safe toast rendering |
| `phase2_verification.test.js` (7.3 KB) | `test`, `test:phase2` | plain Node | `sameCollege` pass/alias/reject-mismatch/stamp, roommate projection excludes email+phone |
| `college_lifecycle_e2e.test.js` (10.8 KB) | `test`, `test:college-e2e` | plain Node (schema-level) | College tenant field, role schemas, mobile `passwordHash`, Course/Subject relations, geofence attendance, MCQ exam schema |
| `security_e2e.test.js` (22.2 KB) | `test:security:e2e` only (**not** in `test`) | plain Node | — |

### 11.2 Test files **not** wired to any npm script (5)
`test_ai_output_style.js`, `test_chat_mobile.js`, `test_notifications.js`,
`test_profile_pages.js`, `verify_atlas_sync.js`.

### 11.3 Playwright E2E
* `playwright.config.js` — `testDir: ./tests/e2e`, workers 1, `fullyParallel: false`,
  `baseURL: E2E_BASE_URL || http://localhost:${PORT||3000}`, trace/screenshot/video on failure.
* `tests/e2e/erp-smoke.spec.js` (27.7 KB) — 5 tests observed:
  *redirects protected routes to login*, *super admin can create a college tenant*,
  *college admin can create core college records*,
  *faculty student parent and database views stay in sync*,
  *faculty builds and publishes a quiz, student takes and submits it*.
  Plus `tests/e2e/dbCleanup.js`.
* npm scripts: `test:e2e`, `test:e2e:headed`, `test:e2e:install`.

### 11.4 Test-coverage shape
The suite is **security- and schema-centric**: no unit tests for the 36
controllers, no API contract tests for the 525 registrations, no coverage
reporting (`coverage/` is gitignored but no `nyc`/`c8` dependency exists).

### 11.5 `scratch/` (15 files, tracked in git)
Ad-hoc flow scripts (`test_hr_leave_flows.js`, `test_library_flows.js`,
`test_quiz_flows.js`, `seed_smoketest.js`, `repair_passwords.js`, …). They contain
**plaintext test credentials by category** (see §14.5) and are not part of `npm test`.

---

## 12. Deployment

### 12.1 Target topologies

| Path | Config | Entry | Health check |
|---|---|---|---|
| **Render (primary)** | `render.yaml` | `node backend/server.js`, build `npm install`, plan `starter` | `/api/health` |
| **Vercel (frontend + serverless API)** | root `vercel.json` | `api/index.js` via `serverless-http`, `@vercel/node`, 1024 MB, `maxDuration: 30` | — |
| **Vercel (proxy profile)** | `frontend/vercel.json` | rewrites `/api/*`, `/uploads/*`, `/socket.io/*` → `https://vishvaerp.onrender.com` | — |
| **PM2** | `ecosystem.config.js` | cluster mode, `instances: 'max'`, 768 MB restart cap, `env_file: '.env'` | — |
| **Docker (root)** | `Dockerfile` (node:20-alpine, non-root `vishva`, copies `backend/` + `frontend/`) | `node backend/server.js` | `wget /api/health` |
| **Docker (compose)** | `docker-compose.yml` → `backend/Dockerfile` | `node server.js` (WORKDIR `/app`, backend flattened) | `wget /api/health` |
| **nginx** | `nginx.conf` | upstream `backend:5000`, TLS1.2/1.3, HSTS, security headers, HTTP→HTTPS | — |
| **Windows dev** | `START.bat` | — | — |

`render.yaml` also provisions `JWT_SECRET` / `JWT_REFRESH_SECRET` with
`generateValue: true` (with an explicit warning that they must differ) and
`SUPER_ADMIN_PASSWORD` with `generateValue: true`.

### 12.2 Vercel routing (root `vercel.json`)
`/api/(.*)` and `/uploads/(.*)` → `api/index.js`; static assets and `/pages/`,
`/live/`, `/css/`, `/js/`, `/icons/` → `frontend/**`; catch-all → `frontend/index.html`.
`api/index.js` lazily connects MongoDB per cold start (`ensureDB`) and exports
`module.exports.handler = serverless(app, { request: { timeout: 30 } })`.

### 12.3 Security headers present
* Backend: Helmet CSP/HSTS/frameAncestors/formAction (`server.js:166-193`), `x-powered-by` disabled, `trust proxy` 2 in prod.
* Frontend (Vercel): `frontend/vercel.json` sets nosniff, XFO SAMEORIGIN, Referrer-Policy, Permissions-Policy (camera/mic/geolocation `self`), HSTS, and a full CSP.
* nginx: `X-Content-Type-Options`, `X-Frame-Options`, `X-XSS-Protection`, `X-Permitted-Cross-Domain-Policies`, `Permissions-Policy`, HSTS (`nginx.conf:35+`).

### 12.4 `.env.example` contract (names only — 50 variables)
`NODE_ENV, PORT, MONGO_URI, MONGO_APP_NAME, MONGO_MAX_POOL_SIZE, MONGO_MIN_POOL_SIZE,
MONGO_CONNECT_RETRIES, MONGO_RETRY_DELAY_MS, MONGO_SERVER_SELECTION_TIMEOUT_MS,
MONGO_SOCKET_TIMEOUT_MS, MONGO_HEARTBEAT_MS, MONGO_RETRY_WRITES, MONGO_AUTO_INDEX,
JWT_SECRET, JWT_REFRESH_SECRET, JWT_EXPIRE, RATE_LIMIT_GENERAL, RATE_LIMIT_AUTH,
PUBLIC_EXPOSE_FINANCIAL_METRICS, EMAIL_HOST, EMAIL_PORT, EMAIL_USER, EMAIL_PASS,
EMAIL_FROM, AI_PROVIDER, GEMINI_API_KEY, GEMINI_MODEL, OPENAI_API_KEY,
GOOGLE_CLIENT_ID, SUPER_ADMIN_EMAIL, SUPER_ADMIN_PASSWORD, RAZORPAY_KEY_ID,
RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET, TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN,
TWILIO_WHATSAPP_FROM, FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL,
FIREBASE_PRIVATE_KEY, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, CAPACITOR_SERVER_URL,
ANDROID_KEYSTORE_PATH, ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS,
ANDROID_KEY_ALIAS_PASSWORD`

Code also references (not in `.env.example`): `FRONTEND_URL`, `RENDER_EXTERNAL_URL`,
`MONGO_URI`, `PLATFORM_RAZORPAY_WEBHOOK_SECRET`, `PAYMENT_ENCRYPTION_KEY`,
`GOOGLE_CLIENT_IDS`, `GOOGLE_ALLOWED_ORIGIN_PROBE`, `PUBLIC_DEMO_ACCOUNTS`,
`LOG_LEVEL`, `E2E_BASE_URL`, `PW_HEADLESS`, `MONGO_USERNAME`, `MONGO_PASSWORD`,
`ME_USERNAME`, `ME_PASSWORD`, `JWT_*` used by compose. **`.env.example` is incomplete
relative to the code (D-07).**

### 12.5 Repository hygiene
* `.env` present at repo root but **gitignored**; `git ls-files` shows only `.env.example` tracked. ✔
* `.gitignore` excludes `node_modules/`, `.env*`, logs, `backend/uploads/`, `dist/`, `build/`, `coverage/`, `.vercel/`, `.render/`.
* `.dockerignore` excludes `.env*`, `tests`, `docs`, `scripts`.
* Tracked-but-not-production: `scratch/` (15 files), `test-results/`, `playwright-report/` are ignored; `scratch/` is **not**.

---

## 13. Known Defects & Documentation Contradictions

> Code wins. Each item: ID · severity · evidence.

| ID | Sev | Defect | Evidence |
|---|---|---|---|
| **D-01** | **High** | `GET /sitemap.xml` serves `<repo>/sitemap.xml`, which **does not exist** (only `frontend/sitemap.xml` and `frontend/robots.txt` exist). Request → `sendFile` ENOENT. | `server.js:263-265`; filesystem search found no root `sitemap.xml` |
| **D-02** | **High** | `package.json` script `frontend:build` = `npm --prefix frontend-react run build`, but **`frontend-react/` does not exist**; likewise `server.js:58` resolves `../frontend-react/dist`. The React build path is vestigial — runtime silently falls back to `frontend/` (`server.js:60`). | `package.json` scripts; `server.js:58-61`; `Test-Path frontend-react = False` |
| **D-03** | **High** | **README claims scripts that do not exist**: `npm run android:sync`, `npm run aab:release`, `npm run ios:sync` (README:48-49) and links `STORE_PUBLISHING.md` / `APK_BUILD.md` (README:51-52) — none are in `package.json` or the repo. | `README.md:48-52` vs `package.json` script list |
| **D-04** | Medium | `frontend/js/api.js` (8.7 KB, a complete second API client) is **never loaded by any HTML page** — referenced only by the service-worker precache list. Two overlapping clients (`shared.js` `window.api` vs `api.js`) can drift. | `service-worker.js:18`; zero `<script src="…/js/api.js">` matches across 96 HTML files |
| **D-05** | Medium | **Three API-access implementations** coexist: `shared.js` `window.api`, unused `js/api.js`, and inline `fetch` + local `API_URL` in `login.html`/`register.html`/`verify.html`. | `login.html:803-806`, `shared.js:19-22`, `api.js` |
| **D-06** | Medium | **Two conflicting Vercel configs**: root `vercel.json` builds `api/index.js` as a serverless function *and* serves `frontend/**` statically; `frontend/vercel.json` instead rewrites everything to `https://vishvaerp.onrender.com`. Which one applies depends on the Vercel project root — unresolvable from source. | `vercel.json` vs `frontend/vercel.json` |
| **D-07** | Medium | `.env.example` is missing variables the code reads (`FRONTEND_URL`, `RENDER_EXTERNAL_URL`, `PLATFORM_RAZORPAY_WEBHOOK_SECRET`, `PAYMENT_ENCRYPTION_KEY`, `GOOGLE_CLIENT_IDS`, `PUBLIC_DEMO_ACCOUNTS`, `LOG_LEVEL`, …), so a fresh deploy following the example will silently take defaults. | `grep process.env.*` (86 matches) vs `.env.example` (50 names) |
| **D-08** | Medium | `docs/ACTUAL_ARCHITECTURE.md` describes a **second React Native mobile backend** (`vishva-erp-backend` on port 8000, raw MongoDB driver), Google Workspace API, and Groq. **None of these exist in this repository** (no mobile dir, no `groq`/`googleapis` dependency, `package.json` deps are web-only). | `docs/ACTUAL_ARCHITECTURE.md` vs `package.json` dependencies |
| **D-09** | Medium | `docker-compose.yml` `backend` service builds `backend/Dockerfile`, which does `COPY backend/ ./` into `/app` and runs `node server.js` — but **does not copy `frontend/` or root `robots.txt`/`sitemap.xml`**. In that image `../frontend`, `../robots.txt`, `../sitemap.xml` all resolve outside `/app`, so static serving, SPA fallback, `/robots.txt` and `/sitemap.xml` break. (Root `Dockerfile` copies `frontend/` correctly — the two images are inconsistent.) | `backend/Dockerfile` vs root `Dockerfile` |
| **D-10** | Medium | 4 settings pages are **unguarded 12-line redirect stubs** with no scripts (`student/faculty/parent/college-admin/settings.html`) — the directory-based early route guard never runs on them. | file contents (12 lines each), zero `<script src>` |
| **D-11** | Low | `npm test` omits `tests/security_e2e.test.js` (only `test:security:e2e` runs it), and 5 test files under `tests/` are wired to no script at all. | `package.json` scripts vs `tests/` listing |
| **D-12** | Low | `npm test` runs 5 plain-Node scripts chained with `&&`; there is no test runner, reporter, or coverage tool, and no controller/API tests for 525 registrations. | `package.json` `test` script |
| **D-13** | Low | `docker-compose.yml` ships **default credentials** for Mongo root, `SUPER_ADMIN_PASSWORD`, and mongo-express basic-auth (values present in the tracked file; category: default-credential fallback). | `docker-compose.yml` `environment:` blocks |
| **D-14** | Low | Background jobs run in-process; PM2 `ecosystem.config.js` sets `instances: 'max'` cluster mode, so fee/quiz/cron jobs execute once per worker unless leader election exists (none found). | `ecosystem.config.js` `instances: 'max'`, `jobs/index.js` |
| **D-15** | Low | `api/index.js` sets `process.env.NODE_ENV = process.env.NODE_ENV \|\| 'production'` *before* importing `backend/server`, and root `vercel.json` hardcodes `NODE_ENV=production` — on Vercel the production secret assertions apply, which is correct, but it also means dev-only fallbacks can never be exercised there. | `api/index.js:4`, `vercel.json` `env` |
| **D-16** | Info | Legacy `/api/*` tree is marked deprecated via headers but is the **only** tree containing `payment-config`, while `notes` exists **only** under `/api/v1` — a client migrating wholesale to v1 loses payment config, a client staying on legacy loses notes. | `server.js:280` vs `routes/v1.js:33` |

---

## 14. Security Observations

> **Reporting rule respected:** locations and categories only — no secret values.
> Severity is a *triage hint*, not a verified vulnerability; items needing runtime
> confirmation are marked *(requires verification)*.

### 14.1 Hardcoded credential / key *lookalikes* (category: embedded fallback secret)

| Location | Category |
|---|---|
| `backend/controllers/authController.js:20` | Fallback Google OAuth client-id constant (`FALLBACK_GOOGLE_CLIENT_ID`) used when no env var is set |
| `backend/config/jwt.js:33`, `:45` | Dev-only fallback JWT/refresh secrets, guarded by `NODE_ENV !== 'production'` + `assertStrongSecret` |
| `backend/utils/encryption.js` `deriveKey()` | Hardcoded fallback AES-256-GCM master key; also **derives payment-encryption keys from `JWT_SECRET`** when `PAYMENT_ENCRYPTION_KEY` is unset (key-reuse across purposes) |
| `backend/seeder.js:71, 95, 99, 100, 111, 119, 131, 139, 144, 148-151` | Seed/demo account passwords for superadmin, college admin, faculty, student, parent, accountant, librarian, warden, transport roles |
| `docker-compose.yml` (mongodb, backend, mongo-express env blocks) | Default container credentials for Mongo root, superadmin, and mongo-express basic auth |
| `scratch/*.js` (e.g. `seed_smoketest.js`, `test_*_flows.js`, `repair_passwords.js`) | Plaintext test-account passwords committed to git |
| `backend/controllers/feeController.js:486, 708` | Razorpay key-id **placeholder** fallback (`rzp_test_*` category, simulated-mode sentinel) |
| `backend/seeder.js:462`, `tests/college_lifecycle_e2e.test.js:218, 222` | Razorpay test key-id literal used as seed/assert fixture |

*No private keys, AWS keys, `sk-…` API tokens, or `BEGIN … PRIVATE KEY` blocks were
found anywhere in tracked `*.js|json|html|yml|yaml|conf|md|txt|bat` files.*

### 14.2 Authentication & session (category: authn/session)

| Observation | Location |
|---|---|
| Access token TTL **7 days**, refresh **30 days** — long-lived bearer tokens in `localStorage` (XSS-exfiltratable) | `config/jwt.js:51-56`; `shared.js`/`api.js` localStorage keys |
| Tokens accepted from **`req.query.token` on GET** — leaks via logs, Referer, browser history, proxy caches | `middleware/auth.js:12-14` |
| Login lockout state is **in-memory** → ineffective (and inconsistent) across PM2 cluster workers; no lockout persisted in DB | `authController.js` login |
| `matchPassword()` contains a legacy branch that can compare against a non-bcrypt stored value | `models/User.js:84-93` |
| Password reset accepts a **legacy unhashed** token as fallback alongside the SHA-256-hashed path | `authController.js` forgot/reset |
| Reset/OTP values echoed to the client when `NODE_ENV !== 'development'` is false (dev-only echo) | `authController.js:346, 582, 705, 1024` |
| Rate limiting: `authLimiter` 10/15 min ✔, `aiLimiter` 20/min ✔, `verifyLimiter` on OTP ✔ — but only **14/525** registrations carry a route-level limiter (the app-wide `generalLimiter` 100/15 min is the backstop) | `middleware/rateLimiter.js:8-33`, `server.js:204` |

### 14.3 Authorization & tenant isolation (category: authz / IDOR / tenancy)

| Observation | Location |
|---|---|
| Cross-tenant notification targeting via body-supplied `userId` *(requires verification)* | `controllers/notificationController.js:29-46` |
| `GET /reports/id-card/:userId?` has neither `sameCollege` nor `authorize`; relies on a single inline check | `routes/reports.js:15`, `reportController.downloadIdCard` |
| `DELETE /upload/delete` relies on inline ownership check rather than shared middleware | `uploadController.js:169-207` |
| 11 routers (118 registrations) have no `sameCollege` — `ai.js`, `notifications.js`, `notificationPreferences.js`, `upload.js`, `health.js`, `public.js`, `config.js`, `verification.js`, `auth.js`, `superAdmin.js`, `collegeAdmin.js` | §8.2 |
| `sameCollege` lets **superadmin** override to any `collegeId` — intended, but means superadmin requests are not tenant-bounded | `middleware/rbac.js` sameCollege |
| `requireSubscription` gates **only** `collegeAdmin`; all other roles bypass subscription enforcement entirely | `middleware/subscription.js:5-8` |
| Frontend role guard is directory-based and purely client-side — server must not rely on it | `shared.js:271-301` |
| 4 role aliases (`accountant`, `librarian`, `warden`, `transport`) are API-authorised but have no frontend area | `rbac.js:1-12`, `seeder.js:148-151` |

### 14.4 Injection, XSS, CSRF, SSRF (category: injection / XSS)

| Observation | Location |
|---|---|
| **Positive:** global `sanitize` strips `$` operators, `__proto__`/`constructor`/`prototype`, HTML tags, caps depth 20 / array 10 000 — applied to all routes at `server.js:202` | `middleware/sanitize.js` |
| **Positive:** upload extension derived server-side, magic bytes verified, CSV formula injection neutralised, `/uploads` served with `attachment` + sandbox CSP for non-inline types | `middleware/upload.js`, `server.js:224-236` |
| **Positive:** Razorpay webhook HMAC over preserved raw body | `server.js:195-198`, `razorpayService.js:109-116` |
| **Positive:** Socket.IO room joins are authorized per user/college/role | `server.js:356-413` |
| CSP allows `'unsafe-inline'` **and** `'unsafe-eval'` in `scriptSrc` (production) — weakens XSS containment | `server.js:170`, `frontend/vercel.json` CSP |
| `connect-src` includes `ws:`/`wss:` (any WebSocket origin) in the Vercel CSP | `frontend/vercel.json` |
| `img-src` allows any `https:` source — data-exfil channel under XSS | `server.js:174`, `frontend/vercel.json` |
| Express `json`/`urlencoded` limit 2 MB — DoS surface is bounded but generous | `server.js:200-201` |
| Webhook endpoint is unauthenticated by design and relies solely on HMAC; fallback to `keySecret` when webhook secret unset | `razorpayService.js:100, 127` |
| `GET /config/public` discloses `vapidPublicKey`, push-enabled flag, platform matrix and a **demo-accounts** boolean (gated to non-production by default) | `routes/config.js:18-38` |
| `GET /api/public/live-overview` publishes aggregate financial metrics only when `PUBLIC_EXPOSE_FINANCIAL_METRICS` is set — default-off is correct | `.env.example:31-33`, `routes/public.js:79` |
| CORS: production **requires** a configured allow-list and rejects otherwise (no silent allow-all) — correct; dev is allow-all | `server.js:75-103` |
| `trust proxy` set to `2` in production — correct for Render/Vercel chains, but means `X-Forwarded-For` is trusted from the immediate peer | `server.js:162` |

### 14.5 Secrets handling (category: secret management)

| Observation | Location |
|---|---|
| Production boot **refuses** short/placeholder `JWT_SECRET` and `JWT_REFRESH_SECRET` and requires them to differ | `config/jwt.js:7-49`, `render.yaml:17-25` |
| `.env` is gitignored and **not tracked** (only `.env.example`) | `git ls-files`, `.gitignore` |
| `render.yaml` uses `generateValue: true` for JWT secrets and superadmin password — good default | `render.yaml:17-35` |
| `PAYMENT_ENCRYPTION_KEY` falls back to `JWT_SECRET` then to a hardcoded string — payment ciphertext keyed to the auth signing secret | `utils/encryption.js deriveKey` |
| `FIREBASE_PRIVATE_KEY` is read from env with `\n` unescaping (correct pattern) | `pushNotificationService.js:8` |
| `razorpayService.js` falls back from `PLATFORM_RAZORPAY_WEBHOOK_SECRET` → `RAZORPAY_WEBHOOK_SECRET` → `keySecret` — weakens webhook auth if only the key secret is configured | `razorpayService.js:100, 127` |

### 14.6 Summary of security categories present
`secret-management` · `authn/session` · `authz/IDOR` · `multi-tenancy` ·
`injection/NoSQL` · `XSS/CSP` · `CSRF (partially mitigated by SameSite + origin
allow-list; no explicit CSRF token found — requires verification)` ·
`rate-limiting/DoS` · `upload/file-integrity` · `payment/webhook-integrity` ·
`dependency/supply-chain (CDN-pinned Tailwind/Chart.js/Socket.IO, no lockfile audit tooling)` ·
`information-disclosure` · `secrets-in-repo`.

---

## 15. Unverified Items

Everything below requires a **running system**, network access, or secrets, and was
deliberately **not** verified in this read-only pass.

1. **Runtime behaviour of all 525 endpoints** — only static guard attribution was verified; no request was sent.
2. **Cross-tenant notification targeting** (§8.3.1) — needs an authenticated two-tenant session to confirm exploitability.
3. **`GET /reports/id-card/:userId?`** — the inline check *appears* correct; a live request is needed to confirm no bypass.
4. **`ai.js` data handling** — no DB reads were found in the router, but `aiService` may persist or log prompts (its 51 KB body was only sampled).
5. **CORS/CSRF effectiveness** — no CSRF token middleware was found; whether `SameSite` cookie attributes are set was not observable (no `cookie-parser`/`res.cookie` usage confirmed in the read pass).
6. **Production secret strength** — `.env` was never opened; only the *enforcement code* was verified.
7. **Actual deployed topology** — whether the live site uses root `vercel.json` or `frontend/vercel.json` (D-06) cannot be determined from source.
8. **PM2 cluster job duplication** (D-14) — no leader-election code found, but runtime multiplicity unconfirmed.
9. **DB indexes & real query plans** — `.index(...)` declarations were inventoried from source; `MONGO_AUTO_INDEX` and actual index builds were not observed.
10. **`crossPlatformSync.js` write correctness** — raw-collection mirroring was read only in its first 30 lines.
11. **Third-party behaviour** — Gemini/OpenAI/Twilio/Razorpay/Firebase/SMTP/Google OIDC all require credentials and network.
12. **Playwright E2E suite** — `tests/e2e/erp-smoke.spec.js` was inventoried, **not executed**.
13. **`frontend/live/*.js` full behaviour** — 500 KB combined; only call sites and dispatch shape were sampled.
14. **Performance / load** — no benchmarking performed.
15. **Dependency vulnerabilities** — no `npm audit` / SCA run (would require network).
16. **`tests/security_e2e.test.js` actual assertions** — file header scan only.
17. **Mobile client** referenced by `docs/ACTUAL_ARCHITECTURE.md` and `crossPlatformSync.js` lives outside this repository and was not audited.
18. **`backend/seeder.js` seeding order / idempotency** — read for credential defaults only.

---

## Appendix A — Output artefacts

| File | Contents |
|---|---|
| `docs/WEBSITE_COMPLETE_AUDIT.md` | this document |
| `docs/WEBSITE_ENDPOINTS.csv` | 525 rows: `RouterFile, Line, Method, RouterPath, MountPrefixes, RoleAuthorize, RouteGuards` |
| `docs/WEBSITE_MODELS.csv` | 49 rows: `File, ModelName, Collection, SchemaIdx, KeyFields, UniqueConstraints, Indexes, References` |

## Appendix B — Reproduction notes

Parser sources were written **outside** the repository, in
`C:\Users\shiva\AppData\Local\Temp\opencode\`:
`parse_routes.js`, `parse_models.js`, `gen_csv.js`, `gen_models_csv.js`.
Re-running `node gen_csv.js` / `node gen_models_csv.js` regenerates both CSVs
without touching the audited repository.
