const mongoose = require('mongoose');
const { Server } = require('socket.io');
const { logger } = require('../config/logger');
const { getSocketCorsOrigin } = require('../config/cors');
const { userFromToken } = require('../middleware/auth');
const { canonicalRole, toWebsiteRole, isSuperAdmin } = require('../middleware/rbac');
const { setIO } = require('../utils/realtime');
const LiveClassSession = require('../models/LiveClassSession');

function sanitizeRoomName(roomId) {
  return String(roomId || '').replace(/[^a-zA-Z0-9_\-:]/g, '');
}

async function canAccessLiveSession(user, sessionId) {
  if (!user || !sessionId) return false;
  if (!mongoose.connection || mongoose.connection.readyState !== 1) return false;

  const userCollegeId = user.collegeId ? String(user.collegeId) : null;
  if (!isSuperAdmin(user) && !userCollegeId) return false;

  // Check Mongoose LiveClassSession first
  if (mongoose.Types.ObjectId.isValid(String(sessionId))) {
    const webSession = await LiveClassSession.findById(sessionId)
      .select('collegeId facultyId subjectId targetDepartment')
      .lean();
    if (webSession) {
      if (isSuperAdmin(user)) return true;
      return String(webSession.collegeId) === userCollegeId;
    }
  }

  // Check imported Android live_sessions collection
  try {
    const col = mongoose.connection.db.collection('live_sessions');
    const query = mongoose.Types.ObjectId.isValid(String(sessionId))
      ? { _id: new mongoose.Types.ObjectId(String(sessionId)) }
      : { roomName: String(sessionId) };
    const mobSession = await col.findOne(query, { projection: { collegeId: 1, hostId: 1, facultyId: 1 } });
    if (mobSession) {
      if (isSuperAdmin(user)) return true;
      return Boolean(mobSession.collegeId && String(mobSession.collegeId) === userCollegeId);
    }
  } catch {
    return false;
  }

  return false;
}

async function canAccessLocalShareSession(user, sessionId) {
  if (!user || !sessionId) return false;
  if (!mongoose.connection || mongoose.connection.readyState !== 1) return false;

  const userCollegeId = user.collegeId ? String(user.collegeId) : null;
  if (!isSuperAdmin(user) && !userCollegeId) return false;

  const col = mongoose.connection.db.collection('localshare_sessions');
  const session = await col.findOne(
    { sessionId: String(sessionId), status: 'active' },
    { projection: { collegeId: 1, teacherId: 1 } }
  );
  if (!session) return false;
  if (isSuperAdmin(user)) return true;
  return Boolean(session.collegeId && String(session.collegeId) === userCollegeId);
}

function createSocketServer(httpServer) {
  const io = new Server(httpServer, {
    cors: {
      origin: getSocketCorsOrigin(),
      methods: ['GET', 'POST', 'PUT', 'DELETE'],
      credentials: true,
    },
    maxHttpBufferSize: 1e6,
    pingTimeout: 20000,
    pingInterval: 25000,
  });

  setIO(io);

  // Fail-closed Socket.IO authentication in all environments (SEC-02/SEC-05/SEC-06)
  // Accepts handshake auth.token or Authorization header only — query token removed.
  io.use(async (socket, next) => {
    const authHeader = socket.handshake.headers?.authorization;
    const token = socket.handshake.auth?.token
      || (authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null);

    if (!token) {
      if (process.env.ALLOW_UNAUTH_SOCKET_DEV === 'true' && process.env.NODE_ENV !== 'production') {
        return next();
      }
      logger.warn('Socket connection rejected: no auth token supplied', { socketId: socket.id });
      return next(new Error('Authentication required'));
    }

    try {
      const user = await userFromToken(token);
      if (!user) {
        logger.warn('Socket connection rejected: user not found or token revoked', { socketId: socket.id });
        return next(new Error('Authentication failed: invalid token'));
      }
      socket.user = {
        ...user.toObject(),
        id: String(user._id),
        _id: user._id,
        canonicalRole: canonicalRole(user.role),
      };
      next();
    } catch (err) {
      logger.warn('Socket connection rejected', { socketId: socket.id, error: err.message });
      return next(new Error(err.message || 'Authentication failed: invalid token'));
    }
  });

  io.on('connection', (socket) => {
    const authUserId = socket.user ? String(socket.user.id || socket.user._id) : null;
    logger.info('Client connected', { socketId: socket.id, authenticated: Boolean(authUserId) });

    if (authUserId) {
      const canonRole = canonicalRole(socket.user.role);
      const webRole = toWebsiteRole(socket.user.role);
      socket.join(`user:${authUserId}`);
      if (canonRole) socket.join(`role:${canonRole}`);
      if (webRole && webRole !== canonRole) socket.join(`role:${webRole}`);
      if (socket.user.collegeId) socket.join(`college:${String(socket.user.collegeId)}`);
      socket.emit('socket:ready', { ok: true, userId: authUserId });
    }

    socket.on('join_room', async (roomId) => {
      if (!roomId || typeof roomId !== 'string' || roomId.length > 100) return;
      const sanitizedRoom = sanitizeRoomName(roomId);
      if (!sanitizedRoom) return;

      if (!authUserId) {
        logger.warn('Unauthenticated socket room join blocked', { socketId: socket.id, room: sanitizedRoom });
        return;
      }

      if (sanitizedRoom.startsWith('user:')) {
        const targetUser = sanitizedRoom.replace(/^user:/, '');
        if (authUserId !== targetUser) {
          logger.warn('Socket attempted to subscribe to another user room', { socketId: socket.id, target: sanitizedRoom });
          return;
        }
      } else if (sanitizedRoom.startsWith('college:')) {
        const targetCollege = sanitizedRoom.replace(/^college:/, '');
        const ownCollege = socket.user.collegeId ? String(socket.user.collegeId) : null;
        if (!isSuperAdmin(socket.user) && (!ownCollege || ownCollege !== targetCollege)) {
          logger.warn('Socket attempted to subscribe to another college room', { socketId: socket.id, room: sanitizedRoom });
          return;
        }
      } else if (sanitizedRoom.startsWith('role:')) {
        const targetRole = canonicalRole(sanitizedRoom.replace(/^role:/, ''));
        if (canonicalRole(socket.user.role) !== targetRole) {
          logger.warn('Socket attempted to subscribe to another role room', { socketId: socket.id, room: sanitizedRoom });
          return;
        }
      } else if (sanitizedRoom.startsWith('live:')) {
        const sessionId = sanitizedRoom.replace(/^live:/, '');
        const allowed = await canAccessLiveSession(socket.user, sessionId).catch(() => false);
        if (!allowed) {
          logger.warn('Socket denied live room join', { socketId: socket.id, room: sanitizedRoom });
          return;
        }
      } else if (sanitizedRoom.startsWith('localshare:')) {
        const sessionId = sanitizedRoom.replace(/^localshare:/, '');
        const allowed = await canAccessLocalShareSession(socket.user, sessionId).catch(() => false);
        if (!allowed) {
          logger.warn('Socket denied localshare room join', { socketId: socket.id, room: sanitizedRoom });
          return;
        }
      }

      socket.join(sanitizedRoom);
      logger.debug('User joined room', { socketId: socket.id, roomId: sanitizedRoom });
    });

    socket.on('leave_room', (roomId) => {
      if (!roomId || typeof roomId !== 'string') return;
      socket.leave(sanitizeRoomName(roomId));
    });

    socket.on('send_message', (data) => {
      if (!authUserId || !data || !data.roomId || typeof data.roomId !== 'string') return;
      const sanitizedRoom = sanitizeRoomName(data.roomId);
      if (!socket.rooms.has(sanitizedRoom)) {
        logger.warn('Socket attempted to broadcast to a room it has not joined', { socketId: socket.id, roomId: sanitizedRoom });
        return;
      }
      const payload = {
        ...data,
        roomId: sanitizedRoom,
        senderId: authUserId,
        timestamp: new Date().toISOString(),
      };
      io.to(sanitizedRoom).emit('receive_message', payload);
    });

    socket.on('join_user', () => {
      if (authUserId) {
        socket.join(`user:${authUserId}`);
      }
    });

    // ── Live-class events (Android compatibility — fail-closed SEC-02) ──────
    socket.on('live:subscribe', async (sessionId) => {
      if (!authUserId || !sessionId) return;
      const allowed = await canAccessLiveSession(socket.user, sessionId).catch(() => false);
      if (!allowed) {
        logger.warn('Socket denied live:subscribe', { socketId: socket.id, sessionId: String(sessionId) });
        socket.emit('live:error', { error: 'Not authorized for this live session' });
        return;
      }
      socket.join(`live:${sanitizeRoomName(sessionId)}`);
    });

    socket.on('live:unsubscribe', (sessionId) => {
      if (!sessionId) return;
      socket.leave(`live:${sanitizeRoomName(sessionId)}`);
    });

    socket.on('live:typing', (payload) => {
      if (!authUserId || !payload?.sessionId) return;
      const room = `live:${sanitizeRoomName(payload.sessionId)}`;
      if (!socket.rooms.has(room)) return;
      socket.to(room).emit('live:typing', {
        user_id: authUserId,
        user_name: socket.user.name,
        typing: Boolean(payload.typing),
      });
    });

    // ── LocalShare WebRTC Signaling (fail-closed SEC-02) ─────────────────────
    socket.on('localshare:join-room', async (sessionId) => {
      if (!authUserId || !sessionId) return;
      try {
        const allowed = await canAccessLocalShareSession(socket.user, sessionId);
        if (!allowed) {
          logger.warn('Socket denied localshare:join-room', { socketId: socket.id, sessionId: String(sessionId) });
          socket.emit('localshare:error', { error: 'Not authorized for this LocalShare session' });
          return;
        }
        const room = `localshare:${sanitizeRoomName(sessionId)}`;
        socket.join(room);
        socket.data.localshareSessionId = String(sessionId);
      } catch (err) {
        // SEC-02: NEVER fail open on DB/query errors
        logger.warn('localshare:join-room failed closed', { socketId: socket.id, error: err.message });
      }
    });

    socket.on('localshare:leave-room', (sessionId) => {
      if (!sessionId) return;
      const room = `localshare:${sanitizeRoomName(sessionId)}`;
      socket.leave(room);
      socket.to(room).emit('localshare:peer-left', {
        session_id: String(sessionId),
        peer_id: authUserId,
      });
    });

    socket.on('localshare:rtc-offer', (payload) => {
      if (!authUserId || !payload) return;
      const { sessionId, targetStudentId, offer } = payload;
      if (!sessionId || !offer) return;
      const room = `localshare:${sanitizeRoomName(sessionId)}`;
      if (!socket.rooms.has(room)) return;

      if (targetStudentId) {
        // Relay only to target if target is in the same authorized localshare room
        const targetRoom = `user:${sanitizeRoomName(targetStudentId)}`;
        io.in(room).fetchSockets().then((roomSockets) => {
          const isParticipant = roomSockets.some((s) => String(s.user?.id || s.user?._id) === String(targetStudentId));
          if (isParticipant) {
            io.to(targetRoom).emit('localshare:rtc-offer', {
              session_id: String(sessionId),
              teacher_id: authUserId,
              offer,
            });
          }
        }).catch(() => {});
      } else {
        socket.to(room).emit('localshare:rtc-offer', {
          session_id: String(sessionId),
          teacher_id: authUserId,
          offer,
        });
      }
    });

    socket.on('localshare:rtc-answer', (payload) => {
      if (!authUserId || !payload) return;
      const { sessionId, teacherId, answer } = payload;
      if (!sessionId || !answer) return;
      const room = `localshare:${sanitizeRoomName(sessionId)}`;
      if (!socket.rooms.has(room)) return;

      if (teacherId) {
        io.in(room).fetchSockets().then((roomSockets) => {
          const isParticipant = roomSockets.some((s) => String(s.user?.id || s.user?._id) === String(teacherId));
          if (isParticipant) {
            io.to(`user:${sanitizeRoomName(teacherId)}`).emit('localshare:rtc-answer', {
              session_id: String(sessionId),
              student_id: authUserId,
              answer,
            });
          }
        }).catch(() => {});
      } else {
        socket.to(room).emit('localshare:rtc-answer', {
          session_id: String(sessionId),
          student_id: authUserId,
          answer,
        });
      }
    });

    socket.on('localshare:ice-candidate', (payload) => {
      if (!authUserId || !payload) return;
      const { sessionId, targetId, candidate } = payload;
      if (!sessionId || !candidate) return;
      const room = `localshare:${sanitizeRoomName(sessionId)}`;
      if (!socket.rooms.has(room)) return;

      if (targetId) {
        io.in(room).fetchSockets().then((roomSockets) => {
          const isParticipant = roomSockets.some((s) => String(s.user?.id || s.user?._id) === String(targetId));
          if (isParticipant) {
            io.to(`user:${sanitizeRoomName(targetId)}`).emit('localshare:ice-candidate', {
              session_id: String(sessionId),
              source_id: authUserId,
              candidate,
            });
          }
        }).catch(() => {});
      } else {
        socket.to(room).emit('localshare:ice-candidate', {
          session_id: String(sessionId),
          source_id: authUserId,
          candidate,
        });
      }
    });

    socket.on('localshare:transfer-progress', (payload) => {
      if (!authUserId || !payload) return;
      const { sessionId, fileId, received, total } = payload;
      if (!sessionId) return;
      const room = `localshare:${sanitizeRoomName(sessionId)}`;
      if (!socket.rooms.has(room)) return;

      socket.to(room).emit('localshare:transfer-progress', {
        session_id: String(sessionId),
        student_id: authUserId,
        file_id: fileId,
        received,
        total,
      });
    });

    socket.on('localshare:disconnect', () => {
      const sessionId = socket.data.localshareSessionId;
      if (sessionId) {
        socket.to(`localshare:${sanitizeRoomName(sessionId)}`).emit('localshare:peer-left', {
          session_id: String(sessionId),
          peer_id: authUserId,
        });
      }
    });

    socket.on('disconnect', () => {
      const sessionId = socket.data.localshareSessionId;
      if (sessionId && authUserId) {
        io.to(`localshare:${sanitizeRoomName(sessionId)}`).emit('localshare:teacher-disconnected', {
          session_id: String(sessionId),
          teacher_id: authUserId,
        });
      }
      logger.debug('Client disconnected', { socketId: socket.id });
    });
  });

  return io;
}

module.exports = {
  createSocketServer,
  sanitizeRoomName,
  canAccessLiveSession,
  canAccessLocalShareSession,
};
