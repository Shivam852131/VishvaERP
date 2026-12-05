# SCALING & OPERATIONS PLAN — Central Backend

**Phase 18 deliverable** · Generated: 2026-12-04 · Status: **IMPLEMENTED (`job_locks` leader lease) & MEASURED** (see [PERFORMANCE_AND_SCALING_REPORT.md](PERFORMANCE_AND_SCALING_REPORT.md) for `k6` benchmark and horizontal Redis/Atlas checklist).

Grounding: `ecosystem.config.js` (PM2 **cluster** `instances:'max'`, 768 MB cap),
website in-memory lockout (`authController.js:36-38`), android in-memory OTP store,
single-instance Socket.IO on both sides, Android Render `free` plan /
website Render `starter` + 1 GB uploads disk.

---

## 1. The core problem: cluster mode vs in-memory state

PM2 `exec_mode: 'cluster'` with `instances:'max'` runs N copies of the server. **Any
in-process state then multiplies or fragments:**

| State | Today (under `instances:'max'`) | Impact | Fix (this phase's design) |
|---|---|---|---|
| Cron jobs (late-fees, quizzes, notifications) | **run N times concurrently** (D-14) | duplicate fee penalties / duplicate notifications / quiz double-processing | **singleton guard**: leader lock (DB-based `_id:'job-leader'` findOneAndUpdate lease) or PM2 `instances: 1` for the job owner; jobs module always acquires lock before run |
| Login lockout `Map` | N separate maps (5 attempts × N workers) | lockout effectively ×N weaker; resets inconsistently | shared store (§3) |
| OTP store (android side; website uses DB ✅) | in-process | lost on restart; per-worker | website's DB-backed `OTP` model is canonical (Phase 9) |
| Rate limiter buckets (express-rate-limit default MemoryStore) | N buckets per key | limits ×N weaker under cluster | shared store (§3) or accept documented degradation until Redis (§3) |
| Socket.IO rooms | **N disconnected socket maps** — `io.to(room)` reaches only same-worker sockets without adapter + sticky sessions | realtime fan-out silently partial | either (a) single instance (default at pilot), or (b) sticky sessions + `@socket.io/redis-adapter` (§4) |
| `collegeRazorpayClients` cache, module-level maps | per-worker, benign | minor memory duplication | acceptable |
| `crossPlatformSync` hooks | per-write, stateless | fine | acceptable |

**Rule for the canonical service:** *no security- or correctness-relevant state lives
in process memory* unless the process is provably single-instance. Everything else goes
to Mongo (already available) or Redis (introduced only when §3/§4 justify it).

## 2. Scaling stages (explicit, evidence-triggered)

| Stage | Trigger (measured, Phase 17 §2) | Change | Rollback |
|---|---|---|---|
| **S0** pilot: 1 instance (Render starter), pool 20 | default | none | — |
| **S1** vertical: starter → pro (more CPU/mem) | p95 targets missed but CPU/mem >70% | plan change | plan change |
| **S2** cron separation: job runner as its own single instance (same service, `RUN_JOBS=true` flag; web instances `RUN_JOBS=false`) | before any web scale-out | env split | flag revert |
| **S3** shared store (Redis) for lockout + rate limits + job lease | second web instance needed **or** lockout/rate-limit correctness requirement (SEC-13) | add Redis (small instance), switch stores behind interface | env switch back to memory stores (single-instance only) |
| **S4** web scale-out (2+ instances): sticky sessions + `@socket.io/redis-adapter` + shared stores mandatory | sustained CPU >70% or p95 misses at S1 | cluster config + adapter | scale to 1 |
| **S5** read scaling: second Mongo node / Atlas tier bump, readPreference for report workloads | explain() shows DB-bound p95 | Atlas config (owner) | config revert |
| **S6** background work queue for exports/emails (>2 s observed) | profiling evidence | queue + worker | inline fallback |

**Never skip prerequisites:** S4 without S3+adapter = broken sockets and weak security
limits (the exact failure class in §1). The staging rehearsal (Phase 15 P3) must
exercise the target stage, not just S0.

## 3. Shared store decision (SEC-13)

- **Default (pilot):** single instance → memory stores are *correct*, just
  restart-volatile. Accepted risk documented: restart clears lockouts/OTP/rate buckets.
- **Required shared store contents before scale-out:** login lockout, OTP (replacing
  android's memory store), rate-limit buckets, cron leader lease, (optional) socket
  session cache.
- **Choice: Redis** (managed, small) — not Mongo — for rate-limit/lease workloads
  (TTL-native, atomic `INCR`/`EXPIRE`); Mongo stays for durable auth state (OTP records
  with expiry, `tokenVersion`).
- Interface-factored (`store/lockout.js`, `store/rateLimit.js`) so S0 runs memory and
  S3 flips by env — no logic fork.

## 4. Realtime scale-out (design, execute only at S4)

1. Sticky sessions (Render/PM2 sticky or cookie-based) — required for socket.io without
   fallback transport assumptions.
2. `@socket.io/redis-adapter(pub/sub)` — cross-instance `io.to(room)` correctness.
3. Room membership remains JWT-derived (Phase 12) — no shared memory needed for authz.
4. Connection metrics per instance exposed at `/health` (counts, auth failures) for
   capacity observation.
5. Backpressure: `maxHttpBufferSize` 1 MB kept; per-socket emit rate limit (documented
   constant) added if profiling shows abuse potential.
6. **Android standby service** retires at cutover — its free-plan instance and pools
   leave the Atlas connection budget (§5).

## 5. Capacity & connection budget (T1 dual-service window)

```
Atlas connection budget = canonical pool (20) + minPool (2) + android standby (100)
                        + Atlas overhead (~2-5) + migration script sessions (transient)
                        ≈ 130 connections during T1
```
- Owner confirms Atlas tier max connections ≥ 2× this (headroom rule) before T1 (G1
  follow-up).
- After cutover: ≈ 25 connections (android retired) — no tier change needed.
- Uploads disk: 1 GB Render disk — monitor during P1 (exports/receipts); Cloudinary
  remains available for android-origin paths.

## 6. Observability (minimum viable ops)

| Signal | Source | Alert threshold (initial, tune with baseline) |
|---|---|---|
| Health | `/api/health` + `/health` (both spellings) | 2 consecutive failures |
| Error rate | structured logs (website `requestLogger` + android pino pattern import) | 5xx > 1% / 5 min |
| Latency | Phase 17 load baselines + per-request log timing | p95 > 2× baseline |
| Auth anomalies | log markers: tokenVersion rejections, socket auth failures, lockout trips | burst > 20/min |
| Tenant denials | `FORBIDDEN_TENANT` / socket room-join rejections | burst (reconnaissance signal) |
| Payment integrity | `claimPayment` duplicate rate, webhook signature failures, settlement mismatch | any mismatch = page |
| Migration/reconciliation | Phase 14 §7 divergence report (daily during T1) | non-zero = block next wave |
| Dependency advisories | CI `npm audit` (Phase 20) | new critical/high vs Phase 4 baseline |
| Job health | cron leader lock + job completion markers | job miss > 1 cycle |

Logging: keep website `requestLogger` + import android pino **redaction** rules
(no tokens/secrets in logs — SEC-class); correlation id (Phase 10 `requestId`) in every
log line.

## 7. Backup & DR (operational, owner-executed)

- Atlas continuous backup / snapshot policy: **owner confirms** (not verifiable from
  repos) — required before G1 sign-off.
- Pre-migration `mongodump` + restore drill with measured RTO (Phase 14 S1/G6).
- Uploads disk: 1 GB — document what is *not* in Mongo (uploaded files); backup policy
  for `/app/backend/uploads` (Render disk snapshots or Cloudinary sync) = owner action.
- Runbooks referencing backups: Phase 21 cutover/rollback.

## 8. What stays deliberately unscaled

- **No microservices split** — one canonical service is the architecture (Phase 7).
- **No Kafka/queue framework** — S6 adds a queue only if measurements demand it.
- **No multi-region** — single region with Render/Atlas defaults; latency targets are
  regional.
- **No read-replica routing** before S5 evidence.

## 9. UNVERIFIED

- Whether production currently runs PM2 cluster (render.yaml says `node backend/server.js`
  — PM2 config may be unused in Render; **the cluster-vs-memory analysis applies if/when
  PM2 cluster is used**; Render single-process = memory stores correct). Owner must
  confirm actual process model (D-14's real-world impact depends on it).
- Atlas tier, connection limits, backup policy (owner).
- Current restart frequency and its impact on in-memory state (SEC-13 severity).
- Load characteristics feeding S1–S6 triggers (Phase 17 pending).

**Phase 18 gate:** ✅ in-memory-state hazard table (cluster-aware) · 6 scaling stages with
evidence triggers + rollback · shared-store decision (Redis at S3, interface-factored) ·
realtime scale-out design · T1 connection budget math · observability/alert list ·
backup/DR owner actions · deliberate non-goals.
