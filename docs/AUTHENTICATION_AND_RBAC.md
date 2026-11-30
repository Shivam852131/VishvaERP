# Vishva ERP — Authentication & RBAC Architecture

## 1. Authentication Lifecycle

```mermaid
sequenceDiagram
    autonumber
    actor Client as User / Browser / Mobile App
    participant Auth as Auth Controller
    participant DB as MongoDB Atlas (users)
    participant JWT as Crypto JWT Engine

    Client->>Auth: POST /api/auth/login { email, password }
    Auth->>DB: findOne({ email: normalizedEmail })
    DB-->>Auth: User record (bcrypt hash, tokenVersion, role)
    Auth->>Auth: bcrypt.compare(password, user.password)
    Auth->>JWT: signAccessToken(payload, JWT_SECRET, 15m)
    Auth->>JWT: signRefreshToken(payload, JWT_REFRESH_SECRET, 7d)
    Auth-->>Client: { accessToken, refreshToken, user: sanitizedProfile }
```

---

## 2. Token Security & Session Invalidation
- **Access Token Expiry**: 15 minutes.
- **Refresh Token Expiry**: 7 days.
- **Session Revocation (`tokenVersion`)**:
  - The `tokenVersion` integer is embedded in every JWT payload.
  - When a user logs out globally or changes password, their `tokenVersion` is incremented in MongoDB.
  - Any subsequent incoming request with an outdated `tokenVersion` is immediately rejected with HTTP 401 Unauthorized.
- **Password Hashing**:
  - Salted bcrypt with salt cost factor 10.
  - SHA-256 pre-hashing for high-entropy reset tokens stored in the database.

---

## 3. Role-Based Access Control (RBAC) Specification

Vishva ERP defines 5 canonical personas:
1. **Super Admin (`superadmin` / `super_admin`)**: Platform owner. Cross-college visibility, tenant provisioning, system subscriptions, global telemetry.
2. **College Admin (`collegeAdmin` / `college_admin`)**: Institutional administrator. Scoped strictly to their `collegeId`. Manages faculty, students, academic structures, fee plans, hostels, and Razorpay configuration.
3. **Faculty (`faculty`)**: Instructional staff. Manages assigned class sessions, marks attendance, hosts live classes, creates exams.
4. **Student (`student`)**: Enrolled learner. Views timetable, marks GPS attendance, attends live classes, pays fees, views hostel allocations, requests outpasses.
5. **Parent (`parent`)**: Guardian. Read-only visibility into linked ward's attendance, marks, fees, and hostel stays.

---

## 4. Middleware Perimeter Implementation

### 4.1 Token Verification (`protect` / `requireAuth`)
Extracts and validates `Authorization: Bearer <token>`, ensures expiration validity, checks `tokenVersion` against database, and binds `req.user`.

### 4.2 Role Guard (`authorize` / `requireRole`)
Accepts allowed role names, normalizes aliases (e.g. `college_admin` to `collegeAdmin`), and halts unauthorized attempts with HTTP 403 Forbidden.

### 4.3 Tenant Enforcement (`sameCollege` / `requireCollegeAccess`)
- Verifies non-superadmins have an assigned, valid `collegeId`.
- Validates URL params (`:collegeId`), request body, and query parameters against authenticated session `req.user.collegeId`.
- Injects verified `req.collegeId = req.user.collegeId`.
