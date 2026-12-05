# REALTIME & NOTIFICATIONS CONSOLIDATION — Central Backend

> **Status: IMPLEMENTED IN CANONICAL BACKEND** (`backend/socket/index.js`, `routes/attendanceFacade.js`, `routes/commsAndGoogle.js`, `routes/campusOpsAndroid.js` · 2026-12-05).

## Consolidated Socket.IO & Multi-Channel Flow

```mermaid
flowchart LR
    Client["Web / Android Client\nBearer JWT (no query token)"] -->|"Socket.IO Handshake\nCORS Allowlist"| Auth["userFromToken + tokenVersion\n+ active status Check"]
    Auth --> JoinAuto["Auto-Join\nuser:{id}, college:{id}, role:{role}"]
    JoinAuto --> RoomReq{"Client Room Join\nlive:{sid} / localshare:{sid} / chat"}
    RoomReq -->|"DB Membership Verified"| Allow["Emit/Receive Real-Time Events\nattendance:session:update, fees:update,\npayments:update, chat:message, notifications:update"]
    RoomReq -->|"Mismatch / Cross-Tenant"| Deny["Reject Fail-Closed"]
```

**Plain-language explanation:** Socket connections authenticate via handshake headers/auth tokens (with `tokenVersion` checked against MongoDB), auto-join only the caller's verified `user:`, `college:`, and `role:` rooms, and block cross-tenant subscription to `live:`, `localshare:`, or arbitrary rooms fail-closed.

---

## 1. Current-state comparison

| Aspect | Website Socket.IO | Android Socket.IO | Canonical |
|---|---|---|---|
| Instance | attached to HTTP server (`new Server(server, …)`) | standalone (`new Server({...})`) | attached to central HTTP server (website pattern) |
| CORS | `origin: configuredOrigins` in prod, `'*'` otherwise (`server.js:114`) | **`origin: '*'` always** (`socket.js:9`) — SEC-06 | allowlist always; `'*'` never (import website + Android's `assertProductionCorsConfigured`) |
| Handshake auth | token via `auth`/`authorization`/`query` — **query accepted** (SEC-05 class) | `handshake.auth.token` only ✅ | `auth` + `authorization` only; drop `query.token` |
| Auth depth | `verifyToken()` only — **no DB check**: revoked (`tokenVersion`) or suspended users can connect until token expiry (gap found this phase) | `userFromToken()` = verify **+ DB user + tokenVersion** ✅ (`auth.js:48-66`) | **import Android's `userFromToken`** for sockets (fail-closed) |
| Anonymous sockets | allowed in dev, rejected in prod (`server.js:137-141`) | `userId` null → no rooms, but socket stays connected (fail-open surface) | reject unauthenticated in **all** environments |
| Auto-join rooms | `user:{id}`, `role:{role}`, `college:{id}` from verified claims (`server.js:346-351`) | `roomForUser(id)` + `college:{id}` (only own) | same three room families (website naming + android behavior) |
| Room join authz | `join_room` checks: private `user:` = owner only; `college:` = own college only; `role:` = own role only; length + charset sanitization (`server.js:354-397`) ✅ **strongest pattern** | no generic join API; **`live:subscribe` unscoped**, localshare join **fail-open** (`socket.js:22-25, 42-57`) — SEC-02 | **website's `join_room` authorization is canonical**; android's live/localshare rooms get the same treatment (membership checks before join) |
| Broadcast guard | `send_message` only to rooms the socket has joined (`server.js:399-414`) ✅ | `rtc-offer` relays to arbitrary `targetStudentId` (SEC-02) | canonical: emit only into joined/authorized rooms; signaling verifies participants |
| Payload bound | `maxHttpBufferSize: 1e6`, ping timeouts (`server.js:118-122`) | defaults | keep website's bounds |
| Room naming | `user:`, `role:`, `college:`, ad-hoc chat rooms | `roomForUser()`, `college:`, `live:`, `localshare:` | union of both families; **one naming table** (§3) |

**Verdict:** website wins authorization model; Android wins handshake depth. Canonical =
website's room-authz architecture + Android's `userFromToken` + fail-closed everything.

## 2. Canonical socket contract

```
Handshake:  auth: { token } or Authorization: Bearer   (query token REMOVED)
            → verify JWT → load user → tokenVersion match → isActive/status check
            → reject otherwise (all environments)
On connect: join user:{id} · college:{id} (if set) · role:{canonicalRole}
Events in:  join_room {room}      → authorization per §1 (owner/college/role only)
            leave_room {room}
            send_message {room,data} → only if socket.rooms.has(room)
            live:subscribe {sessionId}   → participant/college membership verified
            localshare:join-room {sessionId} → session exists AND member (FAIL CLOSED)
            localshare:rtc-offer/answer → participants only
Events out: socket:ready · notification · erp:notification · erp:data-change ·
            erp:message · receive_message · live:* · localshare:* · fees:update · …
Bounds:     maxHttpBufferSize 1e6 · pingTimeout 20000 · pingInterval 25000
```

**Event-name compatibility is preserved verbatim** on both dialects (RN app and PWA
listen to their existing names — no client event renames; invariant I3).

## 3. Room naming table (single source of truth)

| Room | Who may join | Emitted by |
|---|---|---|
| `user:{userId}` | owner only | notifications, placement updates, parent service, direct messages |
| `college:{collegeId}` | members of that college only | campus sensors, notices, events, visitors, data-change |
| `role:{role}` | holders of that exact role only | data-change fan-out |
| `live:{sessionId}` | **verified participants of that live session** (website session or android `live_sessions` doc — membership check required, SEC-02 fix) | live-class typing/Q&A/polls |
| `localshare:{sessionId}` | members of active localshare session (exists + member, fail-closed) | WebRTC signaling |
| chat rooms | joined via authorized `join_room` (charset-sanitized) | `receive_message` |
| `roomForUser(userId)` (android) | alias → `user:{userId}` during transition | `fees:update` etc. |

## 4. Notification system unification

### 4.1 Channel inventory (union — nothing removed)

| Channel | Website | Android | Canonical owner |
|---|---|---|---|
| In-app + socket push | ✅ `notifications` collection + `user:` room emit (`notificationController.js:47,96`) | ✅ `notifications` collection insert (`attendance.js:35`) + read-state endpoints | **one** notification resource: create → collection + socket emit |
| Email (nodemailer) | ✅ `emailService` (receipts, parent notifications, tests) | ❌ | keep website service |
| WhatsApp (Twilio) | ✅ `whatsappService` (OTP, parent notifications) | ✅ `twilio.js` broadcast routes (4) | keep **both** flows behind one service interface |
| Twilio Verify | ✅ `twilioVerifyService` (verification module) | OTP in-memory flow | keep website's Verify; android OTP moves to DB-backed (Phase 9) |
| Push (FCM) | device tokens stored on `User.deviceTokens[]` | declared unused (Phase 2) | keep token storage; actual FCM send = owner decision (not invented here) |
| Preferences | ✅ `notificationPreferences` routes + `ParentNotificationPreference` model | read-state only | website's preference model canonical; android read-state (`read_at`) merged into notification docs |
| Broadcasts | ✅ super-admin broadcasts | ✅ WhatsApp broadcast | keep both, platform-scope guarded |

### 4.2 Canonical notification document (merge of both shapes)

```
Notification {
  _id, collegeId (tenant, required for college-scoped), userId (recipient),
  title, body, type, link?, readAt? (android read-state), read (derived),
  source (module), createdAt (Date), channelLog[] (email/whatsapp outcome, optional)
}
```

- Website fields (`title/body/type/link`) + android read-state (`read_at` → `readAt`)
  both preserved; migration converts ISO strings (Phase 5 R5).
- **SEC-01 fix is a precondition:** recipient `userId` resolved server-side within the
  caller's tenant — never from the request body (except platform/system scope).
- Device-token fan-out reads `User.deviceTokens[]` (website) — no new storage.

### 4.3 Delivery pipeline (canonical)

```
business event → notificationService.create({tenant, recipient, title, body, type})
               → persist (Mongoose)
               → socket emit to user:{id} (+ erp:notification alias)
               → channel fan-out per user preferences:
                    inApp ✅ always · email (website service) · whatsapp (service) · push (if tokens + owner enables)
               → outcome logged on channelLog (failure ≠ lost notification; retry queue Phase 18)
```

## 5. Security fixes bundled (preconditions — same wave as SEC fixes)

| Fix | Detail |
|---|---|
| SEC-02 | `live:subscribe` + localshare joins gain membership checks; localshare catch becomes **refuse**; rtc signaling verifies participants; socket security tests in Phase 19 |
| SEC-06 | socket CORS = parsed allowlist in all environments |
| SEC-01 | notification create strips client `userId` |
| found here | socket handshake uses `userFromToken` (DB + tokenVersion + status); query-token removed from socket handshake |
| found here | anonymous sockets rejected in all environments |

## 6. Scale & operations (handoff to Phase 18)

- Single `io` instance on the canonical service (website topology). PM2
  `instances:'max'` must **not** be used for the socket service without an adapter —
  cross-instance emits need `@socket.io/redis-adapter` (Phase 18 decision, not
  implemented now).
- Android's standalone socket server retires with the Android service (cutover).
- Connection metrics (connected count, auth failures) exposed via existing health route
  — additive.

## 7. Non-goals

- No new notification channels invented (no email digests, no web-push unless already
  present — website service-worker push is UNVERIFIED and not assumed).
- No event renames for either client.
- No Socket.IO major-version upgrade bundled here (dependency upgrades are SEC-04/Phase 19 scope).

## 8. Implementation Status & Remaining Owner Actions

| Area | Status | Notes |
|---|---|---|
| Socket CORS & DB handshake verification | **Implemented** | Handshake checks `CORS_ORIGINS` allowlist + user active/tokenVersion via `config/cors.js` & `socket/index.js` |
| Fail-closed room membership & LocalShare codes | **Implemented** | `LocalShareSession` uses CSPRNG 6-char codes (`LS-XXXXXX`); cross-tenant chat (`POST /api/chat/messages`) rejected (`404`) |
| Absentee & fee notifications | **Implemented** | `POST /api/admin/notifications/absentees` & `/api/attendance/notify-absentees` persist per-student `Notification` docs and emit `notifications:update` |
| Redis horizontal adapter (`@socket.io/redis-adapter`) | **Target Scaling Config (Pending Owner Provisioning)** | Needed before running multi-instance backend cluster behind load balancer (`PERFORMANCE_AND_SCALING_REPORT.md`) |

**Phase 12 Consolidated Gate:** Unified socket room naming, authentication hardening, absentee/fee/canteen/chat notifications, and WhatsApp RBAC routes integrated and verified (`waves3_4_integration.test.js`, `waves5_7_integration.test.js`).
