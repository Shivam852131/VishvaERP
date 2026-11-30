# Vishva ERP — API Documentation & Contract Specification

## 1. Gateway & Authentication Standard
- **Web API Ingress**: `https://vishvaerp.onrender.com/api` (Proxied via Vercel Edge `/api/*`)
- **Mobile API Ingress**: `https://vishva-erp-app.onrender.com/api`
- **Auth Header**: `Authorization: Bearer <JWT_ACCESS_TOKEN>`
- **Response Structure**:
  ```json
  {
    "success": true,
    "data": {},
    "message": "Operation successful"
  }
  ```
- **Error Structure**:
  ```json
  {
    "success": false,
    "error": "Error description message"
  }
  ```

---

## 2. Core API Endpoints

### 2.1 Authentication & Profile (`/api/auth`)
| Method | Path | Roles | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/login` | Public | Authenticates credentials, returns access & refresh tokens |
| `POST` | `/api/auth/register` | Public | Student/faculty self-registration (blocks admin roles) |
| `POST` | `/api/auth/refresh` | Public | Rotates expired access token using valid refresh token |
| `POST` | `/api/auth/logout` | Authenticated | Revokes current session token |
| `GET` | `/api/auth/me` | Authenticated | Returns current authenticated user and college profile |

---

### 2.2 Academic Hierarchy & Management (`/api/academics` & `/api/academic`)
| Method | Path | Roles | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/academics/courses` | All | Lists all degree programs for authenticated college |
| `POST` | `/api/academics/courses` | Admin | Creates a degree program |
| `GET` | `/api/academics/subjects` | All | Lists all subjects / courses |
| `POST` | `/api/academics/subjects` | Admin | Adds subject to program curriculum |
| `POST` | `/api/academic/assign-faculty`| Admin | Assigns faculty to section/subject |

---

### 2.3 Attendance Engine (`/api/attendance`)
| Method | Path | Roles | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/attendance/session/start` | Faculty, Admin | Initiates geofenced attendance session |
| `POST` | `/api/attendance/mark` | Student | Marks attendance verifying GPS radius and QR token |
| `GET` | `/api/attendance/my-summary` | Student, Parent | Returns attendance percentage and session history |
| `PATCH`| `/api/attendance/correct` | Faculty, Admin | Corrects attendance status with immutable audit reason |

---

### 2.4 Hostel Management (`/api/hostel` & `/api/campus`)
| Method | Path | Roles | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/hostel/my-hostel` | Student | Returns allocated room & sanitized roommate names |
| `POST` | `/api/hostel/allocate` | Admin | Concurrency-safe atomic room & bed allocation |
| `POST` | `/api/hostel/deallocate` | Admin | Releases bed occupancy and marks allocation inactive |
| `GET` | `/api/hostel/applications` | Student, Admin | Lists hostel admission applications |
| `POST` | `/api/hostel/applications` | Student | Submits new hostel admission request |
| `PATCH`| `/api/hostel/applications/:id`| Admin | Approves/rejects hostel admission application |
| `GET` | `/api/hostel/outpass` | Student, Admin | Retrieves student outpass and leave requests |
| `POST` | `/api/hostel/outpass` | Student | Requests day/night hostel leave pass |
| `PATCH`| `/api/hostel/outpass/:id` | Admin, Warden | Approves/completes hostel outpass with timestamps |
| `GET` | `/api/hostel/mess-menu` | All | Retrieves daily breakfast/lunch/snacks/dinner menu |
| `PUT` | `/api/hostel/mess-menu` | Admin | Updates college dining schedule |

---

### 2.5 Multi-College Payments & Fees (`/api/fees` & `/api/payment-config`)
| Method | Path | Roles | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/payment-config` | Admin | Returns status of college-level Razorpay credentials |
| `POST` | `/api/payment-config` | Admin | Stores AES-256 encrypted college Razorpay API keys |
| `POST` | `/api/payment-config/test`| Admin | Verifies Razorpay credentials against Razorpay API |
| `POST` | `/api/fees/order` | Student, Parent| Generates college-specific Razorpay order ID |
| `POST` | `/api/fees/verify` | Student, Parent| Verifies HMAC-SHA256 signature and credits fee ledger |
| `POST` | `/api/razorpay/webhook` | Webhook (Razorpay)| Idempotent webhook processing for fee captures |

---

### 2.6 Live Classes (`/api/live-classes`)
| Method | Path | Roles | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/live-classes/create` | Faculty, Admin | Generates encrypted CSPRNG Jitsi meeting room |
| `GET` | `/api/live-classes/active` | Student, Faculty | Returns scheduled live sessions for enrolled subjects |
| `POST` | `/api/live-classes/:id/join` | Student, Faculty| Validates enrollment and returns meeting join metadata |
