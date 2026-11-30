# Vishva ERP — Database Schema & Data Dictionary

## 1. Overview & Dual Topology
Vishva ERP operates on MongoDB Atlas with two distinct schema models across its backend services:
1. **Web Backend (Mongoose ODM)**: Models defined in `vishva erp/backend/models/`. Enforces validation, middleware hooks, and relational population.
2. **Mobile Backend (Raw MongoDB Driver)**: Collections indexed in `vishva erp app/backend/src/db.js` with Zod validation in `src/routes/`.

```mermaid
erDiagram
    COLLEGE ||--o{ USER : enrolls
    COLLEGE ||--o{ ACADEMIC_PROGRAM : owns
    COLLEGE ||--o{ HOSTEL : maintains
    COLLEGE ||--o{ PAYMENT_CONFIG : configures
    USER ||--o{ ATTENDANCE : marks
    USER ||--o{ HOSTEL_ALLOCATION : occupies
    USER ||--o{ FEE_RECORD : owes
```

---

## 2. Core Collections & Schema Definitions

### 2.1 Multi-Tenant & Identity
- **`colleges`**:
  - `_id`: ObjectId
  - `name`: String
  - `code`: String (Unique, e.g. "VIS01")
  - `domain`: String
  - `subscription`: Object `{ plan: 'trial'|'pro'|'enterprise', status: 'active'|'expired', validUntil: Date }`
  - `settings`: Object `{ geofenceRadius: Number, attendanceMode: String }`
  - `createdAt`, `updatedAt`: Date

- **`users`**:
  - `_id`: ObjectId
  - `collegeId`: ObjectId (Ref: `colleges`, Index)
  - `name`: String
  - `email`: String (Unique Index)
  - `phone`: String (Sparse Index)
  - `password`: String (Salted Bcrypt hash, cost 10)
  - `role`: Enum `['superadmin', 'collegeAdmin', 'faculty', 'student', 'parent']`
  - `studentId` / `rollNo`: String
  - `tokenVersion`: Number (For global session revocation)
  - `isActive`: Boolean

---

### 2.2 Academic Hierarchy & Student Records
> [!NOTE]
> **Semantic Divergence**: In Web, `courses` = Degree Programs, `subjects` = Individual Courses. In Mobile, `programs` = Degree Programs, `courses` = Individual Courses.

- **`programs` / `courses` (Degree Programs)**:
  - `_id`: ObjectId
  - `collegeId`: ObjectId
  - `name`: String (e.g., "Computer Science & Engineering")
  - `code`: String (e.g., "CSE")
  - `durationYears`: Number
  - `totalSemesters`: Number

- **`subjects` (Individual Courses)**:
  - `_id`: ObjectId
  - `collegeId`: ObjectId
  - `programId` / `courseId`: ObjectId
  - `name`: String (e.g., "Data Structures")
  - `code`: String (e.g., "CS201")
  - `credits`: Number
  - `semester`: Number

---

### 2.3 Attendance & Live Classes
- **`attendance_sessions` / `attendances`**:
  - `_id`: ObjectId
  - `collegeId`: ObjectId (Index)
  - `subjectId`: ObjectId (Index)
  - `facultyId`: ObjectId
  - `date`: Date (Compound index with subjectId)
  - `location`: `{ latitude: Number, longitude: Number, radius: Number }`
  - `records`: Array of `{ studentId: ObjectId, status: 'present'|'absent'|'late', verifiedBy: 'gps'|'qr'|'manual', distance: Number, markedAt: Date }`

- **`liveclasssessions`**:
  - `_id`: ObjectId
  - `collegeId`: ObjectId
  - `facultyId`: ObjectId
  - `subjectId`: ObjectId
  - `roomName`: String (CSPRNG randomized)
  - `status`: Enum `['scheduled', 'active', 'ended']`
  - `provider`: Enum `['jitsi', 'google_meet']`

---

### 2.4 Hostel Management & Logistics
- **`hostels`**:
  - `_id`: ObjectId
  - `collegeId`: ObjectId (Index)
  - `name`: String
  - `type`: Enum `['Boys', 'Girls', 'Co-Ed']`
  - `total_rooms` / `capacity`: Number
  - `occupied`: Number
  - `amenities`: Array of String

- **`rooms`**:
  - `_id`: ObjectId
  - `collegeId`: ObjectId
  - `hostelId`: ObjectId (Index)
  - `roomNumber`: String (Compound unique with hostelId)
  - `capacity`: Number
  - `occupants`: Array of ObjectId (Ref: `users`)
  - `status`: Enum `['available', 'occupied', 'maintenance']`

- **`hostel_applications`**:
  - `_id`: ObjectId
  - `collegeId`: ObjectId
  - `studentId`: ObjectId
  - `hostelId`: ObjectId
  - `preference`: `{ roomType: String }`
  - `status`: Enum `['pending', 'approved', 'rejected', 'waitlisted']`

- **`hostel_outpasses`**:
  - `_id`: ObjectId
  - `collegeId`: ObjectId
  - `studentId`: ObjectId
  - `hostelId`: ObjectId
  - `leaveType`: Enum `['day_outpass', 'night_outpass', 'vacation']`
  - `outTime`: Date
  - `expectedReturnTime`: Date
  - `actualReturnTime`: Date
  - `status`: Enum `['pending', 'approved', 'rejected', 'completed']`

- **`mess_menus`**:
  - `_id`: ObjectId
  - `collegeId`: ObjectId (Unique)
  - `schedule`: Object `{ breakfast: {...}, lunch: {...}, snacks: {...}, dinner: {...} }`
  - `updatedBy`: ObjectId

---

### 2.5 Payments & Financial Ledger
- **`payment_configs`**:
  - `_id`: ObjectId
  - `collegeId`: ObjectId (Unique Index)
  - `keyId`: String
  - `keySecret`: String (AES-256-GCM encrypted `iv:tag:ciphertext`)
  - `webhookSecret`: String (AES-256-GCM encrypted)
  - `status`: Enum `['active', 'disabled']`

- **`fees` / `fee_payments`**:
  - `_id`: ObjectId
  - `collegeId`: ObjectId (Index)
  - `studentId`: ObjectId (Index)
  - `amount`: Number
  - `paidAmount`: Number
  - `feeType`: String (Tuition, Hostel, Exam, Transport)
  - `status`: Enum `['pending', 'partial', 'paid']`
  - `razorpayOrderId`: String (Index)
  - `razorpayPaymentId`: String (Index)
