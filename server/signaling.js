const crypto = require('crypto');
const { Server } = require('socket.io');
const { clampNumber } = require('./config');

const MAX_SIGNAL_BYTES = 65536;
const MAX_CHAT_LENGTH = 1000;
const MAX_ROOM_CHAT_HISTORY = 100;
const RATE_WINDOW_MS = 10000;

const ALLOWED_REACTIONS = new Map([
  ['thumbs-up', '👍'],
  ['heart', '❤️'],
  ['clap', '👏'],
]);

const sanitizeReaction = (value) => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (ALLOWED_REACTIONS.has(trimmed)) {
    return { type: trimmed, emoji: ALLOWED_REACTIONS.get(trimmed) };
  }
  for (const [type, emoji] of ALLOWED_REACTIONS.entries()) {
    if (emoji === trimmed) {
      return { type, emoji };
    }
  }
  return null;
};

const ALLOWED_SOUNDBOARD_EFFECTS = new Map([
  ['applause', { effect: 'applause', label: 'Applause', emoji: '👏' }],
  ['ba-dum-tss', { effect: 'ba-dum-tss', label: 'Ba-dum-tss', emoji: '🥁' }],
  ['chime', { effect: 'chime', label: 'Celebration', emoji: '✨' }],
  ['tada', { effect: 'tada', label: 'Ta-da!', emoji: '🎉' }],
]);

const sanitizeSoundEffect = (value) => {
  if (typeof value !== 'string') return null;
  const key = value.trim().toLowerCase();
  return ALLOWED_SOUNDBOARD_EFFECTS.get(key) || null;
};

const sanitizeRoomId = (value) => {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
};

const sanitizeName = (value) => {
  if (typeof value !== 'string') return 'Guest';
  const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 60);
  return cleaned || 'Guest';
};

const sanitizeChatText = (value) => {
  if (typeof value !== 'string') return '';
  return value
    .replace(/\r\n/g, '\n')
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '')
    .trim()
    .slice(0, MAX_CHAT_LENGTH);
};

const MAX_NOTES_LENGTH = 12000;
const MAX_POLL_QUESTION_LENGTH = 200;
const MAX_POLL_OPTION_LENGTH = 80;

const sanitizeNotesText = (value) => {
  if (typeof value !== 'string') return '';
  return value
    .replace(/\r\n/g, '\n')
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '')
    .slice(0, MAX_NOTES_LENGTH);
};

const sanitizePollQuestion = (value) => {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_POLL_QUESTION_LENGTH);
};

const sanitizePollOptions = (options) => {
  if (!Array.isArray(options)) return [];
  const seen = new Set();
  const cleaned = [];
  for (const raw of options) {
    if (typeof raw !== 'string') continue;
    const text = raw.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_POLL_OPTION_LENGTH);
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(text);
    if (cleaned.length >= 5) break;
  }
  return cleaned;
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
  const roomMessages = new Map();
  const rateBuckets = new Map();
  const meetingMembers = new Map();
  const roomHosts = new Map();
  const breakoutSessions = new Map();
  const breakoutRoomsIndex = new Map();
  const roomHandQueues = new Map();
  const roomSecuritySettings = new Map();
  const roomWaitingLists = new Map();
  const roomPolls = new Map();
  const roomNotes = new Map();

  const meetingChannel = (mainRoomId) => `meeting:${mainRoomId}`;

  const getRoomSecurity = (mainRoomId) => {
    const existing = roomSecuritySettings.get(mainRoomId);
    return existing
      ? { waitingRoomEnabled: Boolean(existing.waitingRoomEnabled), locked: Boolean(existing.locked) }
      : { waitingRoomEnabled: false, locked: false };
  };

  const getWaitingList = (mainRoomId) => {
    const waiting = roomWaitingLists.get(mainRoomId);
    return waiting
      ? Array.from(waiting.values()).map((entry) => ({
        id: entry.id,
        name: entry.name,
        requestedAt: entry.requestedAt,
      }))
      : [];
  };

  const emitRoomSecurityState = (mainRoomId) => {
    if (!mainRoomId) return;
    const security = getRoomSecurity(mainRoomId);
    io.to(meetingChannel(mainRoomId)).emit('room-security-state', {
      mainRoomId,
      hostId: roomHosts.get(mainRoomId) || null,
      waitingRoomEnabled: security.waitingRoomEnabled,
      locked: security.locked,
      waitingList: getWaitingList(mainRoomId),
    });
  };

  const removeFromWaitingRoom = (targetSocket) => {
    const waitingRoomId = targetSocket?.data?.waitingRoomId;
    if (!waitingRoomId) return false;
    const waitingMap = roomWaitingLists.get(waitingRoomId);
    let removed = false;
    if (waitingMap) {
      removed = waitingMap.delete(targetSocket.id);
      if (waitingMap.size === 0) {
        roomWaitingLists.delete(waitingRoomId);
      }
    }
    delete targetSocket.data.waitingRoomId;
    if (removed) {
      emitRoomSecurityState(waitingRoomId);
    }
    return removed;
  };

  const serializePolls = (mainRoomId) => {
    const polls = roomPolls.get(mainRoomId) || [];
    return polls.map((poll) => ({
      id: poll.id,
      question: poll.question,
      createdBy: poll.createdBy,
      creatorName: poll.creatorName,
      closed: Boolean(poll.closed),
      createdAt: poll.createdAt,
      options: poll.options.map((opt) => ({
        id: opt.id,
        text: opt.text,
        votes: opt.voterIds.length,
        voterIds: [...opt.voterIds],
      })),
    }));
  };

  const emitPollsState = (mainRoomId) => {
    if (!mainRoomId) return;
    io.to(meetingChannel(mainRoomId)).emit('room-polls-state', {
      mainRoomId,
      polls: serializePolls(mainRoomId),
    });
  };

  const getNotesPayload = (mainRoomId) => {
    const existing = roomNotes.get(mainRoomId);
    return existing
      ? { ...existing }
      : { content: '', updatedBy: null, updatedAt: null };
  };

  const emitNotesState = (mainRoomId) => {
    if (!mainRoomId) return;
    io.to(meetingChannel(mainRoomId)).emit('room-notes-state', {
      mainRoomId,
      ...getNotesPayload(mainRoomId),
    });
  };

  const getHandQueue = (roomId) => {
    const queue = roomHandQueues.get(roomId);
    return queue ? queue.map((entry) => ({ ...entry })) : [];
  };

  const emitHandQueue = (roomId, lastAction = null) => {
    if (!roomId) return;
    io.to(roomId).emit('room-hand-queue', {
      roomId,
      queue: getHandQueue(roomId),
      lastAction,
    });
  };

  const removeSocketFromHandQueue = (roomId, socketId) => {
    if (!roomId || !socketId) return null;
    const queue = roomHandQueues.get(roomId);
    if (!queue || queue.length === 0) return null;
    const index = queue.findIndex((entry) => entry.id === socketId);
    if (index === -1) return null;
    const [removed] = queue.splice(index, 1);
    if (queue.length === 0) {
      roomHandQueues.delete(roomId);
    }
    return removed;
  };

  const isSocketMeetingHost = (targetSocket) => {
    const mainRoomId = targetSocket?.data?.mainRoomId;
    return Boolean(mainRoomId && roomHosts.get(mainRoomId) === targetSocket.id);
  };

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

  const buildBreakoutStatePayload = (mainRoomId) => {
    const membersMap = meetingMembers.get(mainRoomId);
    const hostId = roomHosts.get(mainRoomId) || null;
    const session = breakoutSessions.get(mainRoomId) || null;
    const participants = membersMap
      ? Array.from(membersMap.values()).map((member) => ({
        id: member.id,
        name: member.name,
        currentRoomId: member.currentRoomId,
        isHost: member.id === hostId,
      }))
      : [];

    const rooms = session
      ? session.rooms.map((room) => ({
        id: room.id,
        label: room.label,
        assignedIds: room.assignedIds.filter((id) => Boolean(membersMap && membersMap.has(id))),
        memberIds: participants
          .filter((participant) => participant.currentRoomId === room.id)
          .map((participant) => participant.id),
      }))
      : [];

    return {
      mainRoomId,
      hostId,
      active: Boolean(session),
      allowSelfSwitch: session ? Boolean(session.allowSelfSwitch) : true,
      rooms,
      participants,
    };
  };

  const emitBreakoutState = (mainRoomId) => {
    if (!mainRoomId) return;
    io.to(meetingChannel(mainRoomId)).emit('breakout-state', buildBreakoutStatePayload(mainRoomId));
  };

  const cleanupBreakoutMetadata = (mainRoomId) => {
    const session = breakoutSessions.get(mainRoomId);
    if (session) {
      session.rooms.forEach((room) => {
        breakoutRoomsIndex.delete(room.id);
        roomMessages.delete(room.id);
        roomHandQueues.delete(room.id);
        const subMembers = roomMembers.get(room.id);
        if (subMembers && subMembers.size === 0) {
          roomMembers.delete(room.id);
        }
      });
      breakoutSessions.delete(mainRoomId);
    }
  };

  const removeFromRoom = (socket, roomId, { keepMainMeeting = false } = {}) => {
    const members = roomMembers.get(roomId);
    let existed = false;
    if (members) {
      existed = members.delete(socket.id);
      socket.leave(roomId);
      const removedHand = removeSocketFromHandQueue(roomId, socket.id);
      if (existed) {
        socket.to(roomId).emit('room-user-left', { id: socket.id });
        if (removedHand && members.size > 0) {
          emitHandQueue(roomId, {
            type: 'left',
            targetId: socket.id,
            targetName: removedHand.name,
            actorId: socket.id,
            actorName: removedHand.name,
          });
        }
        logger?.info('room.left', { socketId: socket.id, roomId, remaining: members.size });
      }
      if (members.size === 0) {
        roomMembers.delete(roomId);
        roomHandQueues.delete(roomId);
        const mainRoomId = socket.data.mainRoomId;
        const preserveMainChat = keepMainMeeting && mainRoomId && roomId === mainRoomId && meetingMembers.has(mainRoomId);
        if (!preserveMainChat) {
          roomMessages.delete(roomId);
        }
      }
    }

    if (!keepMainMeeting && socket.data.mainRoomId) {
      const mainRoomId = socket.data.mainRoomId;
      socket.leave(meetingChannel(mainRoomId));
      const mMembers = meetingMembers.get(mainRoomId);
      if (mMembers) {
        mMembers.delete(socket.id);
        const session = breakoutSessions.get(mainRoomId);
        if (session) {
          session.rooms.forEach((room) => {
            room.assignedIds = room.assignedIds.filter((id) => id !== socket.id);
          });
        }
        if (mMembers.size === 0) {
          meetingMembers.delete(mainRoomId);
          roomHosts.delete(mainRoomId);
          cleanupBreakoutMetadata(mainRoomId);
          roomMessages.delete(mainRoomId);
          roomHandQueues.delete(mainRoomId);
          roomSecuritySettings.delete(mainRoomId);
          roomPolls.delete(mainRoomId);
          roomNotes.delete(mainRoomId);
          const waiting = roomWaitingLists.get(mainRoomId);
          if (waiting) {
            waiting.forEach((entry) => {
              const waitingSocket = io.sockets.sockets.get(entry.id);
              if (waitingSocket) {
                delete waitingSocket.data.waitingRoomId;
                waitingSocket.emit('room-denied', {
                  roomId: mainRoomId,
                  message: 'The meeting ended before you were admitted.',
                });
              }
            });
            roomWaitingLists.delete(mainRoomId);
          }
        } else {
          if (roomHosts.get(mainRoomId) === socket.id) {
            const nextHost = mMembers.values().next().value;
            if (nextHost) {
              roomHosts.set(mainRoomId, nextHost.id);
              logger?.info('room.host_reassigned', { mainRoomId, hostId: nextHost.id });
            }
          }
          emitBreakoutState(mainRoomId);
          emitRoomSecurityState(mainRoomId);
        }
      }
      delete socket.data.mainRoomId;
    }
  };

  const moveSocketToRoom = (targetSocket, targetRoomId, { mainRoomId, label }) => {
    if (!targetSocket || !targetRoomId || !mainRoomId) return;
    const currentRoomId = targetSocket.data.roomId;
    if (currentRoomId === targetRoomId) return;

    const currentMembers = currentRoomId && roomMembers.get(currentRoomId);
    const previousRecord = currentMembers && currentMembers.get(targetSocket.id);

    const memberRecord = {
      id: targetSocket.id,
      name: previousRecord?.name || sanitizeName(targetSocket.data.displayName),
      audioEnabled: previousRecord ? previousRecord.audioEnabled : true,
      videoEnabled: previousRecord ? previousRecord.videoEnabled : true,
      isSharingScreen: previousRecord ? previousRecord.isSharingScreen : false,
      handRaised: false,
    };

    if (currentRoomId) {
      removeFromRoom(targetSocket, currentRoomId, { keepMainMeeting: true });
    }

    const mMembers = meetingMembers.get(mainRoomId);
    if (mMembers && mMembers.has(targetSocket.id)) {
      mMembers.get(targetSocket.id).currentRoomId = targetRoomId;
    }

    targetSocket.emit('breakout-moved', {
      roomId: targetRoomId,
      mainRoomId,
      label: label || (targetRoomId === mainRoomId ? 'Main room' : targetRoomId),
      isMainRoom: targetRoomId === mainRoomId,
    });

    let targetMembers = roomMembers.get(targetRoomId);
    if (!targetMembers) {
      targetMembers = new Map();
      roomMembers.set(targetRoomId, targetMembers);
    }

    const existingUsers = Array.from(targetMembers.values()).filter((member) => member.id !== targetSocket.id);
    targetMembers.set(targetSocket.id, memberRecord);
    targetSocket.data.roomId = targetRoomId;
    targetSocket.join(targetRoomId);

    targetSocket.emit('room-users', existingUsers);
    targetSocket.emit('room-chat-history', roomMessages.get(targetRoomId) || []);
    targetSocket.emit('room-hand-queue', {
      roomId: targetRoomId,
      queue: getHandQueue(targetRoomId),
      lastAction: null,
    });
    targetSocket.to(targetRoomId).emit('room-user-joined', memberRecord);
    logger?.info('breakout.moved', { socketId: targetSocket.id, mainRoomId, targetRoomId });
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
      removeFromWaitingRoom(socket);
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

    socket.on('call-chat-send', (payload = {}) => {
      if (!checkRateLimit(socket)) return;
      const peerId = peerBySocket.get(socket.id);
      if (!peerId || !io.sockets.sockets.has(peerId)) return;
      const text = sanitizeChatText(payload?.text);
      if (!text) return;
      const message = {
        id: crypto.randomUUID(),
        senderId: socket.id,
        senderName: sanitizeName(payload?.name),
        text,
        timestamp: new Date().toISOString(),
      };
      io.to(socket.id).emit('call-chat-message', message);
      io.to(peerId).emit('call-chat-message', message);
    });

    socket.on('call-reaction', (payload = {}) => {
      if (!checkRateLimit(socket)) return;
      const peerId = peerBySocket.get(socket.id);
      if (!peerId || !io.sockets.sockets.has(peerId)) return;
      const reaction = sanitizeReaction(payload?.reaction);
      if (!reaction) return;
      const eventPayload = {
        id: crypto.randomUUID(),
        senderId: socket.id,
        senderName: sanitizeName(payload?.name),
        type: reaction.type,
        emoji: reaction.emoji,
        timestamp: new Date().toISOString(),
      };
      io.to(socket.id).emit('call-reaction', eventPayload);
      io.to(peerId).emit('call-reaction', eventPayload);
    });

    socket.on('call-soundboard', (payload = {}) => {
      if (!checkRateLimit(socket)) return;
      const peerId = peerBySocket.get(socket.id);
      if (!peerId || !io.sockets.sockets.has(peerId)) return;
      const sound = sanitizeSoundEffect(payload?.effect);
      if (!sound) return;
      const eventPayload = {
        id: crypto.randomUUID(),
        senderId: socket.id,
        senderName: sanitizeName(payload?.name),
        effect: sound.effect,
        label: sound.label,
        emoji: sound.emoji,
        timestamp: new Date().toISOString(),
      };
      io.to(socket.id).emit('call-soundboard', eventPayload);
      io.to(peerId).emit('call-soundboard', eventPayload);
    });

    socket.on('call-hand-raise', (payload = {}) => {
      if (!checkRateLimit(socket)) return;
      const peerId = peerBySocket.get(socket.id);
      if (!peerId || !io.sockets.sockets.has(peerId)) return;
      const handRaised = Boolean(payload?.raised);
      const eventPayload = {
        from: socket.id,
        name: sanitizeName(payload?.name),
        handRaised,
        raisedAt: handRaised ? new Date().toISOString() : null,
      };
      io.to(socket.id).emit('call-hand-state', eventPayload);
      io.to(peerId).emit('call-hand-state', eventPayload);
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

    const completeRoomJoin = (targetSocket, {
      roomId,
      name,
      audioEnabled = true,
      videoEnabled = true,
      isSharingScreen = false,
      waitingRoomEnabled,
      locked,
    }) => {
      let mMembers = meetingMembers.get(roomId);
      if (!mMembers) {
        mMembers = new Map();
        meetingMembers.set(roomId, mMembers);
      }

      if (!mMembers.has(targetSocket.id) && mMembers.size >= maxRoomParticipants) {
        targetSocket.emit('room-error', {
          code: 'ROOM_FULL',
          message: `This room has reached the ${maxRoomParticipants}-participant mesh limit.`,
        });
        logger?.warn('room.full', { socketId: targetSocket.id, roomId, capacity: maxRoomParticipants });
        return false;
      }

      let members = roomMembers.get(roomId);
      if (!members) {
        members = new Map();
        roomMembers.set(roomId, members);
      }

      const cleanName = sanitizeName(name);
      const memberRecord = {
        id: targetSocket.id,
        name: cleanName,
        audioEnabled: typeof audioEnabled === 'boolean' ? audioEnabled : true,
        videoEnabled: typeof videoEnabled === 'boolean' ? videoEnabled : true,
        isSharingScreen: typeof isSharingScreen === 'boolean' ? isSharingScreen : false,
        handRaised: false,
      };

      const isNewRoom = mMembers.size === 0;
      const existingUsers = Array.from(members.values()).filter((member) => member.id !== targetSocket.id);
      members.set(targetSocket.id, memberRecord);
      mMembers.set(targetSocket.id, {
        id: targetSocket.id,
        name: cleanName,
        currentRoomId: roomId,
      });

      if (!roomHosts.has(roomId) || !mMembers.has(roomHosts.get(roomId))) {
        roomHosts.set(roomId, targetSocket.id);
      }

      if (isNewRoom && (typeof waitingRoomEnabled === 'boolean' || typeof locked === 'boolean')) {
        roomSecuritySettings.set(roomId, {
          waitingRoomEnabled: Boolean(waitingRoomEnabled),
          locked: Boolean(locked),
        });
      }

      targetSocket.data.roomId = roomId;
      targetSocket.data.mainRoomId = roomId;
      targetSocket.data.displayName = cleanName;
      targetSocket.join(roomId);
      targetSocket.join(meetingChannel(roomId));

      targetSocket.emit('room-users', existingUsers);
      targetSocket.emit('room-chat-history', roomMessages.get(roomId) || []);
      targetSocket.emit('room-hand-queue', {
        roomId,
        queue: getHandQueue(roomId),
        lastAction: null,
      });
      targetSocket.emit('room-polls-state', {
        mainRoomId: roomId,
        polls: serializePolls(roomId),
      });
      targetSocket.emit('room-notes-state', {
        mainRoomId: roomId,
        ...getNotesPayload(roomId),
      });
      targetSocket.to(roomId).emit('room-user-joined', memberRecord);
      emitBreakoutState(roomId);
      emitRoomSecurityState(roomId);
      logger?.info('room.joined', { socketId: targetSocket.id, roomId, participantCount: mMembers.size });
      return true;
    };

    socket.on('room-join', (payload = {}) => {
      if (!checkRateLimit(socket)) return;
      const rawRoomId = sanitizeRoomId(payload?.roomId);
      if (!rawRoomId) {
        socket.emit('room-error', {
          code: 'INVALID_ROOM',
          message: 'Enter a valid room name using letters, numbers, hyphens, or underscores.',
        });
        return;
      }

      if (breakoutRoomsIndex.has(rawRoomId)) {
        socket.emit('room-error', {
          code: 'INVALID_ROOM',
          message: 'Join the main meeting room to enter its breakout rooms.',
        });
        return;
      }

      const roomId = rawRoomId;

      removeFromWaitingRoom(socket);
      if (socket.data.roomId && socket.data.roomId !== roomId) {
        removeFromRoom(socket, socket.data.roomId);
      }

      const existingMeeting = meetingMembers.get(roomId);
      const isAlreadyMember = Boolean(existingMeeting && existingMeeting.has(socket.id));
      const cleanName = sanitizeName(payload?.name);

      if (existingMeeting && existingMeeting.size > 0 && !isAlreadyMember) {
        const security = getRoomSecurity(roomId);
        if (security.locked) {
          socket.emit('room-error', {
            code: 'ROOM_LOCKED',
            message: 'This meeting has been locked by the host.',
          });
          return;
        }

        const hostId = roomHosts.get(roomId);
        if (security.waitingRoomEnabled && hostId !== socket.id) {
          let waiting = roomWaitingLists.get(roomId);
          if (!waiting) {
            waiting = new Map();
            roomWaitingLists.set(roomId, waiting);
          }
          waiting.set(socket.id, {
            id: socket.id,
            name: cleanName,
            requestedAt: new Date().toISOString(),
            audioEnabled: typeof payload?.audioEnabled === 'boolean' ? payload.audioEnabled : true,
            videoEnabled: typeof payload?.videoEnabled === 'boolean' ? payload.videoEnabled : true,
            isSharingScreen: typeof payload?.isSharingScreen === 'boolean' ? payload.isSharingScreen : false,
          });
          socket.data.waitingRoomId = roomId;
          const hostName = (hostId && existingMeeting.get(hostId)?.name) || 'Host';
          socket.emit('room-waiting', { roomId, hostName });
          emitRoomSecurityState(roomId);
          logger?.info('room.waiting', { socketId: socket.id, roomId });
          return;
        }
      }

      completeRoomJoin(socket, {
        roomId,
        name: cleanName,
        audioEnabled: payload?.audioEnabled,
        videoEnabled: payload?.videoEnabled,
        isSharingScreen: payload?.isSharingScreen,
        waitingRoomEnabled: payload?.waitingRoomEnabled,
        locked: payload?.locked,
      });
    });

    socket.on('room-security-update', (payload = {}) => {
      if (!checkRateLimit(socket)) return;
      const mainRoomId = socket.data.mainRoomId;
      if (!mainRoomId || !meetingMembers.has(mainRoomId)) return;

      if (!isSocketMeetingHost(socket)) {
        socket.emit('room-error', {
          code: 'HOST_ONLY',
          message: 'Only the meeting host can change room security settings.',
        });
        return;
      }

      const current = getRoomSecurity(mainRoomId);
      const next = {
        waitingRoomEnabled: typeof payload?.waitingRoomEnabled === 'boolean' ? payload.waitingRoomEnabled : current.waitingRoomEnabled,
        locked: typeof payload?.locked === 'boolean' ? payload.locked : current.locked,
      };
      roomSecuritySettings.set(mainRoomId, next);
      emitRoomSecurityState(mainRoomId);
      logger?.info('room.security_updated', { mainRoomId, ...next, hostId: socket.id });
    });

    socket.on('room-waiting-admit', (payload = {}) => {
      if (!checkRateLimit(socket)) return;
      const mainRoomId = socket.data.mainRoomId;
      if (!mainRoomId || !meetingMembers.has(mainRoomId)) return;

      if (!isSocketMeetingHost(socket)) {
        socket.emit('room-error', {
          code: 'HOST_ONLY',
          message: 'Only the meeting host can admit participants.',
        });
        return;
      }

      const waiting = roomWaitingLists.get(mainRoomId);
      if (!waiting || waiting.size === 0) return;

      const targets = payload?.all || payload?.participantId === 'all'
        ? Array.from(waiting.values())
        : (typeof payload?.participantId === 'string' && waiting.has(payload.participantId.trim())
          ? [waiting.get(payload.participantId.trim())]
          : []);

      targets.forEach((entry) => {
        const targetSocket = io.sockets.sockets.get(entry.id);
        if (!targetSocket) {
          waiting.delete(entry.id);
          return;
        }
        const mMembers = meetingMembers.get(mainRoomId);
        if (mMembers && mMembers.size >= maxRoomParticipants) {
          socket.emit('room-error', {
            code: 'ROOM_FULL',
            message: `This room has reached the ${maxRoomParticipants}-participant mesh limit.`,
          });
          return;
        }
        waiting.delete(entry.id);
        delete targetSocket.data.waitingRoomId;
        targetSocket.emit('room-admitted', { roomId: mainRoomId });
        completeRoomJoin(targetSocket, {
          roomId: mainRoomId,
          name: entry.name,
          audioEnabled: entry.audioEnabled,
          videoEnabled: entry.videoEnabled,
          isSharingScreen: entry.isSharingScreen,
        });
      });

      if (waiting.size === 0) {
        roomWaitingLists.delete(mainRoomId);
      }
      emitRoomSecurityState(mainRoomId);
    });

    socket.on('room-waiting-deny', (payload = {}) => {
      if (!checkRateLimit(socket)) return;
      const mainRoomId = socket.data.mainRoomId;
      if (!mainRoomId || !meetingMembers.has(mainRoomId)) return;

      if (!isSocketMeetingHost(socket)) {
        socket.emit('room-error', {
          code: 'HOST_ONLY',
          message: 'Only the meeting host can deny waiting participants.',
        });
        return;
      }

      const participantId = typeof payload?.participantId === 'string' ? payload.participantId.trim() : '';
      const waiting = roomWaitingLists.get(mainRoomId);
      if (!participantId || !waiting || !waiting.has(participantId)) return;

      waiting.delete(participantId);
      if (waiting.size === 0) {
        roomWaitingLists.delete(mainRoomId);
      }
      const targetSocket = io.sockets.sockets.get(participantId);
      if (targetSocket) {
        delete targetSocket.data.waitingRoomId;
        targetSocket.emit('room-denied', {
          roomId: mainRoomId,
          message: 'The host declined your request to join this meeting.',
        });
      }
      emitRoomSecurityState(mainRoomId);
    });

    socket.on('room-mute-participant', (payload = {}) => {
      if (!checkRateLimit(socket)) return;
      const mainRoomId = socket.data.mainRoomId;
      const currentRoomId = socket.data.roomId;
      if (!mainRoomId || !currentRoomId || !meetingMembers.has(mainRoomId)) return;

      if (!isSocketMeetingHost(socket)) {
        socket.emit('room-error', {
          code: 'HOST_ONLY',
          message: 'Only the meeting host can mute participants.',
        });
        return;
      }

      const actorName = meetingMembers.get(mainRoomId)?.get(socket.id)?.name || 'Host';
      const members = roomMembers.get(currentRoomId);
      if (!members) return;

      if (payload?.all || payload?.participantId === 'all') {
        members.forEach((member, memberId) => {
          if (memberId === socket.id) return;
          member.audioEnabled = false;
          const targetSocket = io.sockets.sockets.get(memberId);
          if (targetSocket) {
            targetSocket.emit('host-muted-you', { actorName });
          }
          io.to(currentRoomId).emit('room-media-state', {
            id: memberId,
            audioEnabled: false,
            videoEnabled: member.videoEnabled,
            isSharingScreen: member.isSharingScreen,
          });
        });
        return;
      }

      const targetId = typeof payload?.participantId === 'string' ? payload.participantId.trim() : '';
      if (!targetId || targetId === socket.id) return;
      const targetSocket = io.sockets.sockets.get(targetId);
      if (!targetSocket || targetSocket.data.mainRoomId !== mainRoomId) return;

      const targetRoomId = targetSocket.data.roomId || currentRoomId;
      const targetMembers = roomMembers.get(targetRoomId);
      const targetMember = targetMembers && targetMembers.get(targetId);

      targetSocket.emit('host-muted-you', { actorName });
      if (targetMember) {
        targetMember.audioEnabled = false;
        io.to(targetRoomId).emit('room-media-state', {
          id: targetId,
          audioEnabled: false,
          videoEnabled: targetMember.videoEnabled,
          isSharingScreen: targetMember.isSharingScreen,
        });
      }
    });

    socket.on('room-remove-participant', (payload = {}) => {
      if (!checkRateLimit(socket)) return;
      const mainRoomId = socket.data.mainRoomId;
      if (!mainRoomId || !meetingMembers.has(mainRoomId)) return;

      if (!isSocketMeetingHost(socket)) {
        socket.emit('room-error', {
          code: 'HOST_ONLY',
          message: 'Only the meeting host can remove participants.',
        });
        return;
      }

      const targetId = typeof payload?.participantId === 'string' ? payload.participantId.trim() : '';
      if (!targetId || targetId === socket.id) return;

      const targetSocket = io.sockets.sockets.get(targetId);
      const mMembers = meetingMembers.get(mainRoomId);
      if (!targetSocket || !mMembers || !mMembers.has(targetId)) return;

      const targetRoomId = targetSocket.data.roomId || mainRoomId;
      removeFromRoom(targetSocket, targetRoomId, { keepMainMeeting: false });
      delete targetSocket.data.roomId;
      targetSocket.emit('room-kicked', {
        roomId: mainRoomId,
        message: 'You were removed from the meeting by the host.',
      });
      logger?.info('room.participant_removed', { mainRoomId, targetId, hostId: socket.id });
    });

    socket.on('room-poll-create', (payload = {}) => {
      if (!checkRateLimit(socket)) return;
      const mainRoomId = socket.data.mainRoomId;
      const mMembers = mainRoomId && meetingMembers.get(mainRoomId);
      const creator = mMembers && mMembers.get(socket.id);
      if (!creator) return;

      const question = sanitizePollQuestion(payload?.question);
      const cleanOptions = sanitizePollOptions(payload?.options);
      if (!question || cleanOptions.length < 2) {
        socket.emit('room-error', {
          code: 'INVALID_POLL',
          message: 'Provide a poll question and at least two distinct options.',
        });
        return;
      }

      const poll = {
        id: crypto.randomUUID(),
        question,
        createdBy: socket.id,
        creatorName: creator.name,
        closed: false,
        createdAt: new Date().toISOString(),
        options: cleanOptions.map((text, idx) => ({
          id: `opt-${idx + 1}-${crypto.randomUUID().slice(0, 6)}`,
          text,
          voterIds: [],
        })),
      };

      const polls = roomPolls.get(mainRoomId) || [];
      polls.unshift(poll);
      if (polls.length > 20) polls.length = 20;
      roomPolls.set(mainRoomId, polls);
      emitPollsState(mainRoomId);
    });

    socket.on('room-poll-vote', (payload = {}) => {
      if (!checkRateLimit(socket)) return;
      const mainRoomId = socket.data.mainRoomId;
      const mMembers = mainRoomId && meetingMembers.get(mainRoomId);
      if (!mMembers || !mMembers.has(socket.id)) return;

      const pollId = typeof payload?.pollId === 'string' ? payload.pollId.trim() : '';
      const optionId = typeof payload?.optionId === 'string' ? payload.optionId.trim() : '';
      const polls = roomPolls.get(mainRoomId);
      const poll = polls && polls.find((entry) => entry.id === pollId);
      if (!poll || poll.closed) return;

      const targetOpt = poll.options.find((opt) => opt.id === optionId);
      if (!targetOpt) return;

      poll.options.forEach((opt) => {
        opt.voterIds = opt.voterIds.filter((id) => id !== socket.id);
      });
      targetOpt.voterIds.push(socket.id);
      emitPollsState(mainRoomId);
    });

    socket.on('room-poll-close', (payload = {}) => {
      if (!checkRateLimit(socket)) return;
      const mainRoomId = socket.data.mainRoomId;
      const mMembers = mainRoomId && meetingMembers.get(mainRoomId);
      if (!mMembers || !mMembers.has(socket.id)) return;

      const pollId = typeof payload?.pollId === 'string' ? payload.pollId.trim() : '';
      const polls = roomPolls.get(mainRoomId);
      const poll = polls && polls.find((entry) => entry.id === pollId);
      if (!poll) return;

      if (poll.createdBy !== socket.id && !isSocketMeetingHost(socket)) {
        socket.emit('room-error', {
          code: 'HOST_ONLY',
          message: 'Only the host or poll creator can close this poll.',
        });
        return;
      }

      poll.closed = true;
      emitPollsState(mainRoomId);
    });

    socket.on('room-notes-update', (payload = {}) => {
      if (!checkRateLimit(socket)) return;
      const mainRoomId = socket.data.mainRoomId;
      const mMembers = mainRoomId && meetingMembers.get(mainRoomId);
      const sender = mMembers && mMembers.get(socket.id);
      if (!sender) return;

      const content = sanitizeNotesText(payload?.content);
      roomNotes.set(mainRoomId, {
        content,
        updatedBy: sender.name,
        updatedAt: new Date().toISOString(),
      });
      emitNotesState(mainRoomId);
    });

    socket.on('room-update-name', (payload = {}) => {
      if (!checkRateLimit(socket)) return;
      const roomId = socket.data.roomId;
      const members = roomId && roomMembers.get(roomId);
      const existing = members && members.get(socket.id);
      if (!existing) return;
      const name = sanitizeName(payload?.name);
      existing.name = name;
      socket.data.displayName = name;
      socket.to(roomId).emit('room-user-renamed', { id: socket.id, name });

      const queue = roomHandQueues.get(roomId);
      if (queue) {
        const handEntry = queue.find((entry) => entry.id === socket.id);
        if (handEntry) {
          handEntry.name = name;
          emitHandQueue(roomId, null);
        }
      }

      const mainRoomId = socket.data.mainRoomId;
      const mMembers = mainRoomId && meetingMembers.get(mainRoomId);
      if (mMembers && mMembers.has(socket.id)) {
        mMembers.get(socket.id).name = name;
        emitBreakoutState(mainRoomId);
      }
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

    socket.on('room-chat-send', (payload = {}) => {
      if (!checkRateLimit(socket)) return;
      const roomId = socket.data.roomId;
      const members = roomId && roomMembers.get(roomId);
      const sender = members && members.get(socket.id);
      if (!sender) return;
      const text = sanitizeChatText(payload?.text);
      if (!text) return;

      const message = {
        id: crypto.randomUUID(),
        senderId: socket.id,
        senderName: sender.name,
        text,
        timestamp: new Date().toISOString(),
      };

      let history = roomMessages.get(roomId);
      if (!history) {
        history = [];
        roomMessages.set(roomId, history);
      }
      history.push(message);
      if (history.length > MAX_ROOM_CHAT_HISTORY) {
        history.splice(0, history.length - MAX_ROOM_CHAT_HISTORY);
      }

      io.to(roomId).emit('room-chat-message', message);
    });

    socket.on('room-reaction', (payload = {}) => {
      if (!checkRateLimit(socket)) return;
      const roomId = socket.data.roomId;
      const members = roomId && roomMembers.get(roomId);
      const sender = members && members.get(socket.id);
      if (!sender) return;
      const reaction = sanitizeReaction(payload?.reaction);
      if (!reaction) return;

      io.to(roomId).emit('room-reaction', {
        id: crypto.randomUUID(),
        senderId: socket.id,
        senderName: sender.name,
        type: reaction.type,
        emoji: reaction.emoji,
        timestamp: new Date().toISOString(),
      });
    });

    socket.on('room-soundboard', (payload = {}) => {
      if (!checkRateLimit(socket)) return;
      const roomId = socket.data.roomId;
      const members = roomId && roomMembers.get(roomId);
      const sender = members && members.get(socket.id);
      if (!sender) return;
      const sound = sanitizeSoundEffect(payload?.effect);
      if (!sound) return;

      io.to(roomId).emit('room-soundboard', {
        id: crypto.randomUUID(),
        senderId: socket.id,
        senderName: sender.name,
        effect: sound.effect,
        label: sound.label,
        emoji: sound.emoji,
        timestamp: new Date().toISOString(),
      });
    });

    socket.on('room-hand-raise', (payload = {}) => {
      if (!checkRateLimit(socket)) return;
      const roomId = socket.data.roomId;
      const members = roomId && roomMembers.get(roomId);
      const sender = members && members.get(socket.id);
      if (!sender) return;

      const shouldRaise = payload?.raised !== undefined ? Boolean(payload.raised) : !sender.handRaised;
      let queue = roomHandQueues.get(roomId) || [];

      if (shouldRaise) {
        const existingIndex = queue.findIndex((entry) => entry.id === socket.id);
        sender.handRaised = true;
        if (existingIndex === -1) {
          const entry = {
            id: socket.id,
            name: sender.name,
            raisedAt: new Date().toISOString(),
          };
          queue = [...queue, entry];
          roomHandQueues.set(roomId, queue);
          emitHandQueue(roomId, {
            type: 'raised',
            targetId: socket.id,
            targetName: sender.name,
            actorId: socket.id,
            actorName: sender.name,
          });
        } else {
          emitHandQueue(roomId, null);
        }
      } else {
        const removed = removeSocketFromHandQueue(roomId, socket.id);
        sender.handRaised = false;
        if (removed) {
          emitHandQueue(roomId, {
            type: 'lowered',
            targetId: socket.id,
            targetName: sender.name,
            actorId: socket.id,
            actorName: sender.name,
          });
        }
      }
    });

    socket.on('room-hand-lower', (payload = {}) => {
      if (!checkRateLimit(socket)) return;
      const roomId = socket.data.roomId;
      const members = roomId && roomMembers.get(roomId);
      const actor = members && members.get(socket.id);
      if (!actor) return;

      const targetId = typeof payload?.participantId === 'string' && payload.participantId.trim()
        ? payload.participantId.trim()
        : socket.id;

      const isHost = isSocketMeetingHost(socket);
      if (targetId !== socket.id && !isHost) {
        socket.emit('room-error', {
          code: 'HOST_ONLY',
          message: 'Only the meeting host can lower another participant’s hand.',
        });
        return;
      }

      const targetMember = members.get(targetId);
      const removed = removeSocketFromHandQueue(roomId, targetId);
      if (targetMember) {
        targetMember.handRaised = false;
      }
      if (removed) {
        emitHandQueue(roomId, {
          type: targetId === socket.id ? 'lowered' : 'lowered-by-host',
          targetId,
          targetName: removed.name || targetMember?.name || 'Participant',
          actorId: socket.id,
          actorName: actor.name,
        });
      }
    });

    socket.on('room-hand-lower-all', () => {
      if (!checkRateLimit(socket)) return;
      const roomId = socket.data.roomId;
      const members = roomId && roomMembers.get(roomId);
      const actor = members && members.get(socket.id);
      if (!actor) return;

      if (!isSocketMeetingHost(socket)) {
        socket.emit('room-error', {
          code: 'HOST_ONLY',
          message: 'Only the meeting host can lower all hands.',
        });
        return;
      }

      const currentQueue = roomHandQueues.get(roomId) || [];
      if (currentQueue.length === 0) return;

      members.forEach((member) => {
        member.handRaised = false;
      });
      roomHandQueues.delete(roomId);
      emitHandQueue(roomId, {
        type: 'lowered-all',
        actorId: socket.id,
        actorName: actor.name,
        count: currentQueue.length,
      });
    });

    socket.on('breakout-start', (payload = {}) => {
      if (!checkRateLimit(socket)) return;
      const mainRoomId = socket.data.mainRoomId;
      if (!mainRoomId || !meetingMembers.has(mainRoomId)) return;

      if (roomHosts.get(mainRoomId) !== socket.id) {
        socket.emit('room-error', {
          code: 'HOST_ONLY',
          message: 'Only the meeting host can open breakout rooms.',
        });
        return;
      }

      const mMembers = meetingMembers.get(mainRoomId);
      const allowSelfSwitch = typeof payload?.allowSelfSwitch === 'boolean' ? payload.allowSelfSwitch : true;
      const assignmentMode = payload?.assignmentMode === 'manual' ? 'manual' : 'auto';

      // If an earlier breakout session existed, clean up its sub-room index before re-creating
      const priorSession = breakoutSessions.get(mainRoomId);
      if (priorSession) {
        priorSession.rooms.forEach((r) => breakoutRoomsIndex.delete(r.id));
      }

      let rooms = [];
      if (Array.isArray(payload?.rooms) && payload.rooms.length > 0) {
        const capped = payload.rooms.slice(0, 6);
        const alreadyAssigned = new Set();
        rooms = capped.map((entry, idx) => {
          const subId = `${mainRoomId}__bo_${idx + 1}`;
          const label = sanitizeName(entry?.label || `Breakout Room ${idx + 1}`).slice(0, 40) || `Breakout Room ${idx + 1}`;
          const rawIds = Array.isArray(entry?.assignedIds) ? entry.assignedIds : [];
          const assignedIds = rawIds.filter((id) => {
            if (typeof id !== 'string' || !mMembers.has(id) || alreadyAssigned.has(id)) return false;
            alreadyAssigned.add(id);
            return true;
          });
          return { id: subId, label, assignedIds };
        });
      } else {
        const roomCount = clampNumber(payload?.roomCount, 2, 2, 6);
        rooms = Array.from({ length: roomCount }, (_, idx) => ({
          id: `${mainRoomId}__bo_${idx + 1}`,
          label: `Breakout Room ${idx + 1}`,
          assignedIds: [],
        }));

        if (assignmentMode === 'auto') {
          const includeHost = Boolean(payload?.includeHost);
          const candidates = Array.from(mMembers.keys()).filter((id) => includeHost || id !== socket.id);
          candidates.forEach((participantId, idx) => {
            rooms[idx % rooms.length].assignedIds.push(participantId);
          });
        }
      }

      const session = {
        mainRoomId,
        allowSelfSwitch,
        rooms,
        createdAt: Date.now(),
      };
      breakoutSessions.set(mainRoomId, session);
      rooms.forEach((room) => {
        breakoutRoomsIndex.set(room.id, { mainRoomId, label: room.label });
      });

      const assignedTargetBySocket = new Map();
      rooms.forEach((room) => {
        room.assignedIds.forEach((participantId) => {
          assignedTargetBySocket.set(participantId, room);
        });
      });

      Array.from(mMembers.keys()).forEach((participantId) => {
        const participantSocket = io.sockets.sockets.get(participantId);
        if (!participantSocket || participantSocket.data.mainRoomId !== mainRoomId) return;
        const targetRoom = assignedTargetBySocket.get(participantId);
        if (targetRoom) {
          moveSocketToRoom(participantSocket, targetRoom.id, { mainRoomId, label: targetRoom.label });
        } else if (participantSocket.data.roomId !== mainRoomId) {
          moveSocketToRoom(participantSocket, mainRoomId, { mainRoomId, label: 'Main room' });
        }
      });

      emitBreakoutState(mainRoomId);
      logger?.info('breakout.started', { mainRoomId, roomCount: rooms.length, hostId: socket.id });
    });

    socket.on('breakout-assign', (payload = {}) => {
      if (!checkRateLimit(socket)) return;
      const mainRoomId = socket.data.mainRoomId;
      const session = mainRoomId && breakoutSessions.get(mainRoomId);
      if (!mainRoomId || !session) return;

      if (roomHosts.get(mainRoomId) !== socket.id) {
        socket.emit('room-error', {
          code: 'HOST_ONLY',
          message: 'Only the meeting host can move participants between rooms.',
        });
        return;
      }

      const participantId = typeof payload?.participantId === 'string' ? payload.participantId.trim() : '';
      const targetRoomId = typeof payload?.targetRoomId === 'string' ? payload.targetRoomId.trim() : '';
      const mMembers = meetingMembers.get(mainRoomId);
      if (!participantId || !mMembers || !mMembers.has(participantId)) return;

      const targetSubRoom = session.rooms.find((r) => r.id === targetRoomId);
      if (targetRoomId !== mainRoomId && !targetSubRoom) return;

      session.rooms.forEach((room) => {
        room.assignedIds = room.assignedIds.filter((id) => id !== participantId);
      });
      if (targetSubRoom) {
        targetSubRoom.assignedIds.push(participantId);
      }

      const targetSocket = io.sockets.sockets.get(participantId);
      if (targetSocket && targetSocket.data.mainRoomId === mainRoomId) {
        moveSocketToRoom(targetSocket, targetRoomId, {
          mainRoomId,
          label: targetSubRoom ? targetSubRoom.label : 'Main room',
        });
      }

      emitBreakoutState(mainRoomId);
    });

    socket.on('breakout-join', (payload = {}) => {
      if (!checkRateLimit(socket)) return;
      const mainRoomId = socket.data.mainRoomId;
      const session = mainRoomId && breakoutSessions.get(mainRoomId);
      if (!mainRoomId || !session) return;

      const targetRoomId = typeof payload?.targetRoomId === 'string' ? payload.targetRoomId.trim() : '';
      const targetSubRoom = session.rooms.find((r) => r.id === targetRoomId);
      if (!targetSubRoom) return;

      const isHost = roomHosts.get(mainRoomId) === socket.id;
      const isAssignedHere = targetSubRoom.assignedIds.includes(socket.id);
      if (!isHost && !session.allowSelfSwitch && !isAssignedHere) {
        socket.emit('room-error', {
          code: 'BREAKOUT_LOCKED',
          message: 'The host has locked room switching for participants.',
        });
        return;
      }

      moveSocketToRoom(socket, targetSubRoom.id, { mainRoomId, label: targetSubRoom.label });
      emitBreakoutState(mainRoomId);
    });

    socket.on('breakout-return-main', () => {
      if (!checkRateLimit(socket)) return;
      const mainRoomId = socket.data.mainRoomId;
      if (!mainRoomId || !meetingMembers.has(mainRoomId)) return;

      const session = breakoutSessions.get(mainRoomId);
      const isHost = roomHosts.get(mainRoomId) === socket.id;
      if (!isHost && session && !session.allowSelfSwitch) {
        socket.emit('room-error', {
          code: 'BREAKOUT_LOCKED',
          message: 'Wait for the host to close breakout rooms.',
        });
        return;
      }

      moveSocketToRoom(socket, mainRoomId, { mainRoomId, label: 'Main room' });
      emitBreakoutState(mainRoomId);
    });

    socket.on('breakout-settings', (payload = {}) => {
      if (!checkRateLimit(socket)) return;
      const mainRoomId = socket.data.mainRoomId;
      const session = mainRoomId && breakoutSessions.get(mainRoomId);
      if (!mainRoomId || !session || roomHosts.get(mainRoomId) !== socket.id) return;

      if (typeof payload?.allowSelfSwitch === 'boolean') {
        session.allowSelfSwitch = payload.allowSelfSwitch;
      }
      emitBreakoutState(mainRoomId);
    });

    socket.on('breakout-broadcast', (payload = {}) => {
      if (!checkRateLimit(socket)) return;
      const mainRoomId = socket.data.mainRoomId;
      if (!mainRoomId || !breakoutSessions.has(mainRoomId)) return;
      if (roomHosts.get(mainRoomId) !== socket.id) return;

      const text = sanitizeChatText(payload?.text);
      if (!text) return;
      const mMembers = meetingMembers.get(mainRoomId);
      const senderName = mMembers?.get(socket.id)?.name || 'Host';

      io.to(meetingChannel(mainRoomId)).emit('breakout-announcement', {
        id: crypto.randomUUID(),
        senderName,
        text,
        timestamp: new Date().toISOString(),
      });
    });

    socket.on('breakout-close-all', () => {
      if (!checkRateLimit(socket)) return;
      const mainRoomId = socket.data.mainRoomId;
      if (!mainRoomId || !meetingMembers.has(mainRoomId)) return;

      if (roomHosts.get(mainRoomId) !== socket.id) {
        socket.emit('room-error', {
          code: 'HOST_ONLY',
          message: 'Only the meeting host can close breakout rooms.',
        });
        return;
      }

      const mMembers = meetingMembers.get(mainRoomId);
      Array.from(mMembers.keys()).forEach((participantId) => {
        const participantSocket = io.sockets.sockets.get(participantId);
        if (participantSocket && participantSocket.data.mainRoomId === mainRoomId && participantSocket.data.roomId !== mainRoomId) {
          moveSocketToRoom(participantSocket, mainRoomId, { mainRoomId, label: 'Main room' });
        }
      });

      cleanupBreakoutMetadata(mainRoomId);
      emitBreakoutState(mainRoomId);
      logger?.info('breakout.closed_all', { mainRoomId, hostId: socket.id });
    });

    socket.on('room-leave', (payload = {}) => {
      const requestedRoom = payload?.roomId ? sanitizeRoomId(payload.roomId) : null;
      if (socket.data.waitingRoomId && (!requestedRoom || requestedRoom === socket.data.waitingRoomId)) {
        removeFromWaitingRoom(socket);
      }
      const matchesCurrent = socket.data.roomId && (!requestedRoom || requestedRoom === socket.data.roomId || requestedRoom === socket.data.mainRoomId);
      if (matchesCurrent) {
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
      activeBreakoutMeetings: breakoutSessions.size,
      maxRoomParticipants,
    };
  };

  return { io, getMetrics };
};

module.exports = {
  ALLOWED_REACTIONS,
  ALLOWED_SOUNDBOARD_EFFECTS,
  attachSignaling,
  isValidSignal,
  sanitizeChatText,
  sanitizeName,
  sanitizeNotesText,
  sanitizePollOptions,
  sanitizePollQuestion,
  sanitizeReaction,
  sanitizeRoomId,
  sanitizeSoundEffect,
};
