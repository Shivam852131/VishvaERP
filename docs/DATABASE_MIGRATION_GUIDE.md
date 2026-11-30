# Vishva ERP — Database Migration & Schema Compatibility Guide

## 1. Non-Destructive Migration Principles
Per Master Prompt Section 2 (Principles 3 & 7):
- **Preserve Working Behavior**: No blanket rewrites or disruptive table merges.
- **No Destructive Migrations**: Every migration script must be idempotent, backwards-compatible, and accompanied by a rollback plan.
- **Tenant Scope Integrity**: Every document must maintain an immutable `collegeId` reference.

---

## 2. Managing Semantic Asymmetry (Web vs. Mobile)

| Concept | Web Backend Collection | Mobile Backend Collection | Bridging Strategy |
| :--- | :--- | :--- | :--- |
| **Degree Program** (e.g. B.Tech) | `courses` | `programs` | Keep collections distinct. Synchronize using change streams or maintain explicit projection mapper. |
| **Individual Subject** (e.g. CS101) | `subjects` | `courses` | Keep collections distinct. When sharing databases, prefix collections or query through domain adapters. |
| **Hostel Stay** | `rooms.occupants` | `hostel_allocations` | Extended `HostelApplication` and `Bed` models in Web to match mobile lifecycle states. |

```mermaid
flowchart LR
    subgraph Web_Domain["Web Backend (Mongoose)"]
        WC[courses - Programs]
        WS[subjects - Courses]
        WR[rooms.occupants]
    end

    subgraph Mobile_Domain["Mobile Backend (Native)"]
        MP[programs - Programs]
        MC[courses - Courses]
        MA[hostel_allocations]
    end

    WC -.->|Semantic Equivalent| MP
    WS -.->|Semantic Equivalent| MC
    WR -.->|Lifecycle Synced| MA
```

---

## 3. Idempotent Index Creation Script
To ensure Atlas query performance without downtime, indexes are applied using background / sparse declarations:
```javascript
// Example idempotent index creation pattern
async function applyIndexes(db) {
  // Ensure collegeId index on users
  await db.collection('users').createIndex(
    { collegeId: 1, role: 1 },
    { background: true, name: 'idx_users_college_role' }
  );

  // Ensure unique payment config per college
  await db.collection('payment_configs').createIndex(
    { collegeId: 1 },
    { unique: true, background: true, name: 'uniq_college_payment_config' }
  );

  // Compound room index
  await db.collection('rooms').createIndex(
    { hostelId: 1, roomNumber: 1 },
    { unique: true, background: true, name: 'uniq_hostel_room' }
  );
}
```

---

## 4. Rollback & Fail-Safe Procedures
1. **Pre-Migration Snapshot**: Always take a manual point-in-time snapshot on MongoDB Atlas prior to schema or index mutations.
2. **Dual-Read / Dual-Write**: Introduce new schema fields (such as `isCustom` in mess menus) as optional fields with safe defaults.
3. **Rollback Step**: If a script encounters errors, restore document state using the snapshot or run the corresponding down script (`$unset`).
