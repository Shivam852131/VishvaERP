# Performance & Scaling Report — Vishva ERP Central Backend

> Target objective: **Multi-college SaaS supporting 1,000+ colleges** on one central Express + Mongoose backend and shared MongoDB Atlas data layer.

---

## 1. Observed Local Staging Benchmark (`k6` @ 25 VUs)

Recorded from `vishva erp/tests/load/k6_summary.json` running against `http://127.0.0.1:5066` (`app.server` + local MongoDB `vishva_erp_staging_pilot`, `NODE_ENV=test`, 3 seeded colleges):

| Metric | Observed Value | Target Threshold | Result |
|---|---|---|---|
| Scenario | `steady_read_write_mix` (2 -> 15 -> 25 -> 0 VUs over 20.9s) | 25 VUs | Completed (`612` iterations, `29.33/s`) |
| Total HTTP requests | `3,062` (`146.72 req/s`) | — | Sustained |
| Checks passed (`health`, `fees/me`, `courses`, `skills/catalog`, `dashboard/admin`) | `3,060 / 3,060` (`100%`) | 100% | PASS |
| Failed HTTP requests (`http_req_failed`) | `0.00%` (`0` of `3,062`) | `< 2.00%` | PASS |
| Latency `min` / `median` | `1.54 ms` / `68.08 ms` | — | — |
| Latency `avg` | `79.92 ms` | — | — |
| Latency `p(90)` | `164.82 ms` | — | — |
| Latency `p(95)` | `193.83 ms` | `< 500 ms` | PASS |
| Latency `max` | `453.75 ms` | — | Within cold-warmup tolerance |

*Honest note:* Single-node localhost MongoDB reflects query/serialization cost without WAN RTT or Atlas shared-CPU contention; production M10/M30 Atlas benchmarks should be re-run in hosted staging before high-traffic onboarding.

---

## 2. Database Pool & Compound Tenant Indexing

1. **Connection Pool (`vishva erp/backend/config/db.js`):**
   - Configured via `getMongoOptions()`: `maxPoolSize = MONGO_MAX_POOL_SIZE || 20`, `minPoolSize = isProduction ? 2 : 0`, `socketTimeoutMS = 45000`, `serverSelectionTimeoutMS = 10000`, and `autoIndex = !isProduction` (disabled in production so boot never locks collections).
2. **Verified Tenant-First Indexes (`vishva erp/backend/scripts/migrations/01_indexes.js`):**
   - `users`: `{ collegeId: 1, role: 1 }`, `{ collegeId: 1, email: 1 }`
   - `courses`: `{ collegeId: 1, code: 1 }`
   - `fees`: `{ collegeId: 1, userId: 1 }`, `{ collegeId: 1, studentId: 1 }`
   - `fee_payments`: `{ collegeId: 1, createdAt: -1 }`, `{ razorpayPaymentId: 1 }`
   - `processed_payments`: `{ paymentId: 1 }` (`unique: true, sparse: true` — webhook idempotency)
   - `attendance_records`: `{ collegeId: 1, courseId: 1, date: 1, studentId: 1 }`
   - `attendance_sessions`: `{ collegeId: 1, isActive: 1, createdAt: -1 }`
   - `attendance_audit_log`: `{ recordId: 1, createdAt: -1 }`
   - `security_audit_log`: `{ collegeId: 1, createdAt: -1 }`

---

## 3. Horizontal Scaling Architecture (1,000+ Colleges)

```mermaid
flowchart TB
    LB["HTTPS Load Balancer\nSticky / Cookie or IP Hash for WS"]
    subgraph Nodes["Stateless Node.js Workers (PM2 / Render Horizontal Instances)"]
        W1["Worker 1\nmaxPoolSize=20\nnode_args=--max-old-space-size=512"]
        W2["Worker 2..N\nmaxPoolSize=20\n768M restart cap"]
    end
    Redis[("Redis Cluster\n@socket.io/redis-adapter +\nRate-Limit / Lockout Store")]
    Jobs["Scheduler Leader Lease\nMongoDB job_locks (_id: scheduler_leader, 90s TTL)"]
    Atlas[("MongoDB Atlas M30+ Replica Set\nCompound {collegeId, ...} Indexes\nRead Replicas for Heavy Analytics")]

    LB --> W1
    LB --> W2
    W1 -->|"Pub/Sub Rooms"| Redis
    W2 -->|"Pub/Sub Rooms"| Redis
    W1 -->|"acquireJobLeaderLock()"| Jobs
    W2 -->|"Standby until lease expires"| Jobs
    W1 -->|"Pooled RW Queries"| Atlas
    W2 -->|"Pooled RW Queries"| Atlas
```

**What the diagram shows in plain English:** Multiple stateless API workers sit behind a load balancer while MongoDB Atlas handles sharded/indexed per-college queries; a MongoDB lease (`job_locks`) guarantees only one worker executes cron schedules (`feeScheduler`, `quizScheduler`, `scheduledNotificationService`), and Redis synchronizes Socket.IO rooms and rate limits across workers when scaling past a single instance.

### Multi-Worker & 1,000-College Checklist

| Component | Current Consolidated State | Required Before Scaling > 1 Node / > 200 Colleges |
|---|---|---|
| Cron Jobs (`backend/jobs/index.js`) | ✅ `acquireJobLeaderLock()` against Mongo `job_locks` (`90s` lease, `45s` renew) prevents duplicate fee/quiz/notification cron execution across PM2 workers (`ecosystem.config.js` `instances: 'max'`) | Keep `RUN_JOBS=false` on dedicated stateless autoscale replicas if isolating a single worker role |
| Payment Idempotency | ✅ `ProcessedPayment` unique index + atomic `claimPayment()` + `WebhookLog` | Safe across unlimited concurrent workers |
| Socket.IO Rooms (`backend/socket/index.js`) | Single-node in-memory adapter today (`createSocketServer`) | Add `@socket.io/redis-adapter` + sticky WS routing before `instances > 1` or multi-instance Render scale-out |
| Auth Lockout / Rate Limit (`middleware/rateLimiter.js`, `authController.js`) | In-process `Map` / `MemoryStore` per worker (normalized phone keys) | Move `rate-limit-redis` + Redis lockout keys before multi-instance deployment |
| Local Disk Uploads (`/uploads`) | Ephemeral local filesystem unless external storage is attached | Migrate binary uploads/receipts to S3/R2/Cloudinary with signed/ticketed proxy downloads before horizontal containers |
| MongoDB Atlas Sizing | Local dev pool tested (`maxPoolSize: 20` per worker) | Provision M10 (pilot <= 100 colleges) -> M30+ with dedicated analytics read-preference replica & `maxPoolSize * total_workers < 80%` Atlas connection limit |
