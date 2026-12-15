const { Server } = require('socket.io');
const { clampNumber } = require('./config');

const MAX_SIGNAL_BYTES = 65536;
const RATE_WINDOW_MS = 10000;

const sanitizeRoomId = (value) => {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
};

const sanitizeName = (value) => {
  if (typeof value !== 'string') return 'Guest';
  const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 60);
  return cleaned || 'Guest';
};

const isValidSignal = (signal) => {
  if (!signal || typeof signal !== 'object' || Array.isArray(signal)) return false;
  try {
    return Buffer.byteLength(JSON.stringify(signal), 'utf8') <= MAX_SIGNAL_BYTES;
  } catch (error) {
    return false;
  }
};

const attachSignaling = (httpServer, {
  corsOptions,
  logger,
  maxRoomParticipants = clampNumber(process.env.MAX_ROOM_PARTICIPANTS, 8, 2, 20),
  rateLimitMaxEvents = clampNumber(process.env.SIGNAL_RATE_LIMIT, 120, 10, 1000),
} = {}) => {
  const io = new Server(httpServer, {
    cors: corsOptions,
    maxHttpBufferSize: 1e5,
    pingTimeout: 20000,
    pingInterval: 10000,
  });

  const peerBySocket = new Map();
  const roomMembers = new Map();
  const rateBuckets = new Map();

  const checkRateLimit = (socket) => {
    const now = Date.now();
    const bucket = rateBuckets.get(socket.id) || [];
    const recent = bucket.filter((ts) => now - ts < RATE_WINDOW_MS);
    if (recent.length >= rateLimitMaxEvents) {
      rateBuckets.set(socket.id, recent);
      socket.emit('room-error', {
        code: 'RATE_LIMITED',
        message: 'Too many signaling requests. Please wait a moment and try again.',
      });
      return false;
    }
    recent.push(now);
    rateBuckets.set(socket.id, recent);
    return true;
  };

  const removeFromRoom = (socket, roomId) => {
    const members = roomMembers.get(roomId);
    if (!members) return;
    const existed = members.delete(socket.id);
    socket.leave(roomId);
    if (existed) {
      socket.to(roomId).emit('room-user-left', { id: socket.id });
      logger?.info('room.left', { socketId: socket.id, roomId, remaining: members.size });
    }
    if (members.size === 0) {
      roomMembers.delete(roomId);
    }
  };

  io.on('connection', (socket) => {
    logger?.info('socket.connected', { socketId: socket.id });
    socket.emit('me', socket.id);

    socket.on('disconnect', (reason) => {
      rateBuckets.delete(socket.id);
      const peerId = peerBySocket.get(socket.id);
      if (peerId) {
        io.to(peerId).emit('callEnded');
        peerBySocket.delete(peerId);
      }
      peerBySocket.delete(socket.id);
      if (socket.data.roomId) {
        removeFromRoom(socket, socket.data.roomId);
        delete socket.data.roomId;
      }
      logger?.info('socket.disconnected', { socketId: socket.id, reason });
    });

    socket.on('callUser', (payload = {}) => {
      if (!checkRateLimit(socket)) return;
      const { userToCall, signalData, name } = payload || {};
      if (typeof userToCall !== 'string' || !userToCall.trim() || !isValidSignal(signalData)) {
        socket.emit('call-error', {
          code: 'INVALID_CALL_REQUEST',
          message: 'Provide a valid participant call ID.',
        });
        return;
      }
      const targetId = userToCall.trim();
      if (targetId === socket.id) {
        socket.emit('call-error', {
          code: 'SELF_CALL',
          message: 'You cannot call your own call ID.',
        });
        return;
      }
      if (!io.sockets.sockets.has(targetId)) {
        socket.emit('call-error', {
          code: 'TARGET_UNAVAILABLE',
          message: 'That participant ID is offline or no longer connected.',
        });
        return;
      }
      peerBySocket.set(socket.id, targetId);
      peerBySocket.set(targetId, socket.id);
      io.to(targetId).emit('callUser', {
        signal: signalData,
        from: socket.id,
        name: sanitizeName(name),
      });
      logger?.info('call.initiated', { from: socket.id, to: targetId });
    });

    socket.on('answerCall', (data = {}) => {
      if (!checkRateLimit(socket)) return;
      if (!data || typeof data.to !== 'string' || !isValidSignal(data.signal)) return;
      const targetId = data.to.trim();
      if (!io.sockets.sockets.has(targetId)) {
        socket.emit('call-error', {
          code: 'TARGET_UNAVAILABLE',
          message: 'The caller disconnected before you could answer.',
        });
        return;
      }
      peerBySocket.set(socket.id, targetId);
      peerBySocket.set(targetId, socket.id);
      io.to(targetId).emit('callAccepted', data.signal);
      logger?.info('call.answered', { from: socket.id, to: targetId });
    });

    socket.on('call-media-state', (payload = {}) => {
      if (!checkRateLimit(socket)) return;
      const peerId = peerBySocket.get(socket.id);
      if (!peerId) return;
      io.to(peerId).emit('call-media-state', {
        from: socket.id,
        audioEnabled: typeof payload.audioEnabled === 'boolean' ? payload.audioEnabled : undefined,
        videoEnabled: typeof payload.videoEnabled === 'boolean' ? payload.videoEnabled : undefined,
        isSharingScreen: typeof payload.isSharingScreen === 'boolean' ? payload.isSharingScreen : undefined,
      });
    });

    socket.on('endCall', (payload = {}) => {
      const targetId = typeof payload?.to === 'string' && payload.to.trim()
        ? payload.to.trim()
        : peerBySocket.get(socket.id);
      if (!targetId) return;
      io.to(targetId).emit('callEnded');
      if (peerBySocket.get(targetId) === socket.id) {
        peerBySocket.delete(targetId);
      }
      peerBySocket.delete(socket.id);
      logger?.info('call.ended', { by: socket.id, peer: targetId });
    });

    socket.on('room-join', (payload = {}) => {
      if (!checkRateLimit(socket)) return;
      const roomId = sanitizeRoomId(payload?.roomId);
      if (!roomId) {
        socket.emit('room-error', {
          code: 'INVALID_ROOM',
          message: 'Enter a valid room name using letters, numbers, hyphens, or underscores.',
        });
        return;
      }

      if (socket.data.roomId && socket.data.roomId !== roomId) {
        removeFromRoom(socket, socket.data.roomId);
      }

      let members = roomMembers.get(roomId);
      if (!members) {
        members = new Map();
        roomMembers.set(roomId, members);
      }

      if (!members.has(socket.id) && members.size >= maxRoomParticipants) {
        socket.emit('room-error', {
          code: 'ROOM_FULL',
          message: `This room has reached the ${maxRoomParticipants}-participant mesh limit.`,
        });
        logger?.warn('room.full', { socketId: socket.id, roomId, capacity: maxRoomParticipants });
        return;
      }

      const memberRecord = {
        id: socket.id,
        name: sanitizeName(payload?.name),
        audioEnabled: typeof payload?.audioEnabled === 'boolean' ? payload.audioEnabled : true,
        videoEnabled: typeof payload?.videoEnabled === 'boolean' ? payload.videoEnabled : true,
        isSharingScreen: typeof payload?.isSharingScreen === 'boolean' ? payload.isSharingScreen : false,
      };

      const existingUsers = Array.from(members.values()).filter((member) => member.id !== socket.id);
      members.set(socket.id, memberRecord);
      socket.data.roomId = roomId;
      socket.join(roomId);

      socket.emit('room-users', existingUsers);
      socket.to(roomId).emit('room-user-joined', memberRecord);
      logger?.info('room.joined', { socketId: socket.id, roomId, participantCount: members.size });
    });

    socket.on('room-update-name', (payload = {}) => {
      if (!checkRateLimit(socket)) return;
      const roomId = socket.data.roomId;
      const members = roomId && roomMembers.get(roomId);
      const existing = members && members.get(socket.id);
      if (!existing) return;
      const name = sanitizeName(payload?.name);
      existing.name = name;
      socket.to(roomId).emit('room-user-renamed', { id: socket.id, name });
    });

    socket.on('room-media-state', (payload = {}) => {
      if (!checkRateLimit(socket)) return;
      const roomId = socket.data.roomId;
      const members = roomId && roomMembers.get(roomId);
      const existing = members && members.get(socket.id);
      if (!existing) return;

      if (typeof payload?.audioEnabled === 'boolean') existing.audioEnabled = payload.audioEnabled;
      if (typeof payload?.videoEnabled === 'boolean') existing.videoEnabled = payload.videoEnabled;
      if (typeof payload?.isSharingScreen === 'boolean') existing.isSharingScreen = payload.isSharingScreen;

      socket.to(roomId).emit('room-media-state', {
        id: socket.id,
        audioEnabled: existing.audioEnabled,
        videoEnabled: existing.videoEnabled,
        isSharingScreen: existing.isSharingScreen,
      });
    });

    socket.on('room-signal', (payload = {}) => {
      if (!checkRateLimit(socket)) return;
      const roomId = socket.data.roomId;
      const to = typeof payload?.to === 'string' ? payload.to.trim() : '';
      if (!roomId || sanitizeRoomId(payload?.roomId) !== roomId || !to || !isValidSignal(payload?.signal)) {
        return;
      }
      const members = roomMembers.get(roomId);
      if (!members || !members.has(to) || !members.has(socket.id)) return;
      const sender = members.get(socket.id);
      io.to(to).emit('room-signal', {
        from: socket.id,
        signal: payload.signal,
        name: sender.name,
        audioEnabled: sender.audioEnabled,
        videoEnabled: sender.videoEnabled,
        isSharingScreen: sender.isSharingScreen,
      });
    });

    socket.on('room-leave', (payload = {}) => {
      const requestedRoom = payload?.roomId ? sanitizeRoomId(payload.roomId) : null;
      if (socket.data.roomId && (!requestedRoom || requestedRoom === socket.data.roomId)) {
        removeFromRoom(socket, socket.data.roomId);
        delete socket.data.roomId;
      }
    });
  });

  const getMetrics = () => {
    let totalRoomParticipants = 0;
    roomMembers.forEach((members) => {
      totalRoomParticipants += members.size;
    });
    return {
      connectedClients: io.engine.clientsCount,
      activeRooms: roomMembers.size,
      totalRoomParticipants,
      maxRoomParticipants,
    };
  };

  return { io, getMetrics };
};

module.exports = {
  attachSignaling,
  isValidSignal,
  sanitizeName,
  sanitizeRoomId,
};
