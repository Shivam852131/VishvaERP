# Vishva ERP — Hostel Management System Specification

## Current Status
- **Web Backend (`vishva erp`)**: Basic `Hostel` and `Room` Mongoose models with room occupancy tracking. Lacks individual bed entities, application forms, outpass workflows, deposit management, and has a room allocation concurrency race condition.
- **Mobile Backend (`vishva erp app`)**: Routes in `routes/campus.js` with `hostels` and `hostel_allocations`. The `/hostels/:id/allocate` route contains a bug where `req.user._id` (the admin) is assigned as the student.

## Target Domain & Entity Model

```mermaid
erDiagram
    Hostel ||--o{ Building : contains
    Building ||--o{ Floor : has
    Floor ||--o{ Room : has
    Room ||--o{ Bed : has
    HostelApplication }|--|| Student : submits
    HostelApplication }|--|| Hostel : requests
    HostelStay }|--|| Bed : occupies
    HostelStay }|--|| Student : allocates
    HostelStay ||--o{ LeaveOutpass : requests
    HostelStay ||--o{ VisitorLog : hosts
    HostelFeePlan ||--o{ HostelCharge : bills
```

### 1. Structure and Inventory
- **Hostel**: `{ collegeId, name, type (boys/girls/coed), blockCode, totalRooms, wardenId, amenities, curfewTime, isActive }`
- **Room**: `{ collegeId, hostelId, roomNumber, floor, roomType (single, double, triple, dorm), capacity, feePerTerm, status }`
- **Bed**: `{ collegeId, roomId, hostelId, bedNumber, status (available, occupied, maintenance, blocked) }`

### 2. Resident Lifecycle & Safe Allocation
- **Application Workflow**: Student applies $\rightarrow$ College Admin reviews $\rightarrow$ Approved / Waitlisted $\rightarrow$ Bed Allocation.
- **Atomic Concurrency Protection**:
  ```javascript
  // Safe atomic conditional allocation
  const result = await db.collection('beds').findOneAndUpdate(
    { _id: bedId, status: 'available', collegeId },
    { $set: { status: 'occupied', currentStudentId: studentId, allocatedAt: new Date() } },
    { returnDocument: 'after' }
  );
  if (!result) throw new Error('Bed is no longer available or was concurrently allocated.');
  ```
- **Outpass & Gatepass**: Student applies for outpass with reason and expected return time $\rightarrow$ Warden approves $\rightarrow$ Gate security scans QR on exit and entry $\rightarrow$ Overdue return escalations.
- **Fee Integration**: Student hostel charges flow into college fee ledger via `payment_configs`.
