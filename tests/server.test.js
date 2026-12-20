const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const { io: createClient } = require('socket.io-client');

const { buildIceServers, getCorsOptions } = require('../server/config');
const { createApp } = require('../server/app');
const {
  attachSignaling,
  sanitizeRoomId,
  sanitizeName,
  sanitizeChatText,
  sanitizeNotesText,
  sanitizePollOptions,
  sanitizePollQuestion,
  sanitizeReaction,
  sanitizeSoundEffect,
} = require('../server/signaling');

const waitForEvent = (emitter, event, timeoutMs = 4000) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`Timed out waiting for event "${event}"`)), timeoutMs);
  emitter.once(event, (payload) => {
    clearTimeout(timer);
    resolve(payload);
  });
});

const startTestServer = async (options = {}) => {
  const { corsOptions } = getCorsOptions({});
  let signaling = null;
  const app = createApp({
    corsOptions,
    getMetrics: () => (signaling ? signaling.getMetrics() : {}),
    env: options.env || {},
    clientBuildPath: '/nonexistent-build-dir',
  });
  const server = http.createServer(app);
  signaling = attachSignaling(server, {
    corsOptions,
    maxRoomParticipants: options.maxRoomParticipants || 4,
    rateLimitMaxEvents: options.rateLimitMaxEvents || 100,
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const clients = [];
  const connectClient = async () => {
    const client = createClient(baseUrl, {
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
    });
    clients.push(client);
    const id = await waitForEvent(client, 'me');
    return { client, id };
  };

  const close = async () => {
    clients.forEach((c) => c.disconnect());
    await new Promise((resolve) => server.close(resolve));
  };

  return { baseUrl, connectClient, close, getMetrics: signaling.getMetrics };
};

test('sanitizeRoomId, sanitizeName, and sanitizeChatText normalize untrusted input', () => {
  assert.equal(sanitizeRoomId('  team_standup-01!!  '), 'team_standup-01');
  assert.equal(sanitizeRoomId('***'), '');
  assert.equal(sanitizeName('  Alex\n\t '), 'Alex');
  assert.equal(sanitizeName('   '), 'Guest');
  assert.equal(sanitizeChatText('  Hello\r\nworld\u0007  '), 'Hello\nworld');
  assert.equal(sanitizeChatText('   \t\u0000  '), '');
  assert.equal(sanitizeChatText('a'.repeat(1200)).length, 1000);
});

test('buildIceServers supports default STUN, static TURN, and ephemeral HMAC TURN without exposing TURN_SECRET', () => {
  const stunOnly = buildIceServers({});
  assert.equal(stunOnly.turnEnabled, false);
  assert.equal(stunOnly.mode, 'stun-only');
  assert.equal(stunOnly.iceServers.length, 2);

  const staticTurn = buildIceServers({
    TURN_URLS: 'turn:turn.example.com:3478',
    TURN_USERNAME: 'alice',
    TURN_PASSWORD: 'secret-password',
  });
  assert.equal(staticTurn.turnEnabled, true);
  assert.equal(staticTurn.mode, 'static');
  assert.equal(staticTurn.iceServers[2].username, 'alice');

  const secret = 'super-private-turn-secret';
  const hmacTurn = buildIceServers({
    TURN_URLS: 'turn:turn.example.com:3478,turns:turn.example.com:5349',
    TURN_SECRET: secret,
    TURN_TTL_SECONDS: '1800',
  }, 1700000000);

  assert.equal(hmacTurn.turnEnabled, true);
  assert.equal(hmacTurn.mode, 'ephemeral-hmac');
  const turnEntry = hmacTurn.iceServers[2];
  assert.equal(turnEntry.username, '1700001800:videomeet');
  const expectedCred = crypto.createHmac('sha1', secret).update(turnEntry.username).digest('base64');
  assert.equal(turnEntry.credential, expectedCred);
  assert.equal(JSON.stringify(hmacTurn).includes(secret), false);
});

test('GET /health and GET /api/ice-servers return valid status and ICE payloads', async () => {
  const srv = await startTestServer({
    env: {
      TURN_URLS: 'turn:relay.example.com:3478',
      TURN_SECRET: 'never-expose-me',
    },
  });

  try {
    const healthRes = await fetch(`${srv.baseUrl}/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.status, 'ok');
    assert.equal(healthJson.turnConfigured, true);
    assert.equal(healthJson.iceMode, 'ephemeral-hmac');

    const iceRes = await fetch(`${srv.baseUrl}/api/ice-servers`);
    assert.equal(iceRes.status, 200);
    assert.equal(iceRes.headers.get('cache-control'), 'no-store');
    const iceJson = await iceRes.json();
    assert.equal(iceJson.turnEnabled, true);
    assert.equal(Array.isArray(iceJson.iceServers), true);
    assert.equal(JSON.stringify(iceJson).includes('never-expose-me'), false);
  } finally {
    await srv.close();
  }
});

test('room signaling isolates rooms, validates capacity, syncs media state, and cleans up on leave', async () => {
  const srv = await startTestServer({ maxRoomParticipants: 2 });

  try {
    const a = await srv.connectClient();
    const b = await srv.connectClient();
    const c = await srv.connectClient();

    const invalidPromise = waitForEvent(a.client, 'room-error');
    a.client.emit('room-join', { roomId: '!!!' });
    const invalidErr = await invalidPromise;
    assert.equal(invalidErr.code, 'INVALID_ROOM');

    const aUsersPromise = waitForEvent(a.client, 'room-users');
    a.client.emit('room-join', { roomId: 'design-sync', name: 'Alice', audioEnabled: true, videoEnabled: false });
    const aUsers = await aUsersPromise;
    assert.deepEqual(aUsers, []);

    const joinedNotification = waitForEvent(a.client, 'room-user-joined');
    const bUsersPromise = waitForEvent(b.client, 'room-users');
    b.client.emit('room-join', { roomId: 'design-sync', name: 'Bob' });
    const bUsers = await bUsersPromise;
    const joined = await joinedNotification;
    assert.equal(bUsers.length, 1);
    assert.equal(bUsers[0].id, a.id);
    assert.equal(bUsers[0].videoEnabled, false);
    assert.equal(joined.id, b.id);

    const fullPromise = waitForEvent(c.client, 'room-error');
    c.client.emit('room-join', { roomId: 'design-sync', name: 'Charlie' });
    const fullErr = await fullPromise;
    assert.equal(fullErr.code, 'ROOM_FULL');

    const mediaStatePromise = waitForEvent(b.client, 'room-media-state');
    a.client.emit('room-media-state', { audioEnabled: false, isSharingScreen: true });
    const mediaState = await mediaStatePromise;
    assert.equal(mediaState.id, a.id);
    assert.equal(mediaState.audioEnabled, false);
    assert.equal(mediaState.isSharingScreen, true);

    const signalPromise = waitForEvent(b.client, 'room-signal');
    a.client.emit('room-signal', { roomId: 'design-sync', to: b.id, signal: { type: 'offer', sdp: 'v=0' } });
    const forwarded = await signalPromise;
    assert.equal(forwarded.from, a.id);
    assert.equal(forwarded.signal.type, 'offer');

    const leftPromise = waitForEvent(a.client, 'room-user-left');
    b.client.emit('room-leave', { roomId: 'design-sync' });
    const left = await leftPromise;
    assert.equal(left.id, b.id);

    a.client.emit('room-leave', { roomId: 'design-sync' });
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(srv.getMetrics().activeRooms, 0);
  } finally {
    await srv.close();
  }
});

test('direct 1:1 call signaling handles full lifecycle and offline targets', async () => {
  const srv = await startTestServer();

  try {
    const caller = await srv.connectClient();
    const callee = await srv.connectClient();

    const offlineErrPromise = waitForEvent(caller.client, 'call-error');
    caller.client.emit('callUser', { userToCall: 'nonexistent-id', signalData: { type: 'offer' }, name: 'Caller' });
    const offlineErr = await offlineErrPromise;
    assert.equal(offlineErr.code, 'TARGET_UNAVAILABLE');

    const incomingPromise = waitForEvent(callee.client, 'callUser');
    caller.client.emit('callUser', { userToCall: callee.id, signalData: { type: 'offer', sdp: 'abc' }, name: 'Caller' });
    const incoming = await incomingPromise;
    assert.equal(incoming.from, caller.id);
    assert.equal(incoming.name, 'Caller');

    const acceptedPromise = waitForEvent(caller.client, 'callAccepted');
    callee.client.emit('answerCall', { to: caller.id, signal: { type: 'answer', sdp: 'xyz' } });
    const accepted = await acceptedPromise;
    assert.equal(accepted.type, 'answer');

    const endedPromise = waitForEvent(callee.client, 'callEnded');
    caller.client.emit('endCall', { to: callee.id });
    await endedPromise;
  } finally {
    await srv.close();
  }
});

test('signaling rate limiter flags excessive bursts', async () => {
  const srv = await startTestServer({ rateLimitMaxEvents: 10 });

  try {
    const clientWrap = await srv.connectClient();
    const rateLimitPromise = waitForEvent(clientWrap.client, 'room-error');
    for (let i = 0; i < 12; i += 1) {
      clientWrap.client.emit('room-update-name', { name: `User-${i}` });
    }
    const err = await rateLimitPromise;
    assert.equal(err.code, 'RATE_LIMITED');
  } finally {
    await srv.close();
  }
});

test('CORS allowlist blocks unauthorized origins and allows configured origins', async () => {
  const { corsOptions } = getCorsOptions({ CLIENT_ORIGINS: 'https://isimeet-4298-873273885808.europe-west2.run.app' });
  const app = createApp({ corsOptions, clientBuildPath: '/nonexistent-build-dir' });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const allowedRes = await fetch(`${baseUrl}/health`, {
      headers: { Origin: 'https://isimeet-4298-873273885808.europe-west2.run.app' },
    });
    assert.equal(allowedRes.status, 200);
    assert.equal(
      allowedRes.headers.get('access-control-allow-origin'),
      'https://isimeet-4298-873273885808.europe-west2.run.app',
    );

    const blockedRes = await fetch(`${baseUrl}/health`, {
      headers: { Origin: 'https://evil.example.com' },
    });
    assert.equal(blockedRes.status, 403);

    const missingApiRes = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(missingApiRes.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('room switching, participant renaming, cross-room signal isolation, and self-call rejection work reliably', async () => {
  const srv = await startTestServer();

  try {
    const a = await srv.connectClient();
    const b = await srv.connectClient();
    const outsider = await srv.connectClient();

    const selfErrPromise = waitForEvent(a.client, 'call-error');
    a.client.emit('callUser', { userToCall: a.id, signalData: { type: 'offer' }, name: 'Alice' });
    const selfErr = await selfErrPromise;
    assert.equal(selfErr.code, 'SELF_CALL');

    const aJoin = waitForEvent(a.client, 'room-users');
    a.client.emit('room-join', { roomId: 'room-alpha', name: 'Alice' });
    await aJoin;

    const bJoin = waitForEvent(b.client, 'room-users');
    b.client.emit('room-join', { roomId: 'room-alpha', name: 'Bob' });
    await bJoin;

    const cJoin = waitForEvent(outsider.client, 'room-users');
    outsider.client.emit('room-join', { roomId: 'room-beta', name: 'Outsider' });
    await cJoin;

    const renamedPromise = waitForEvent(b.client, 'room-user-renamed');
    a.client.emit('room-update-name', { name: 'Alice Cooper' });
    const renamed = await renamedPromise;
    assert.equal(renamed.id, a.id);
    assert.equal(renamed.name, 'Alice Cooper');

    // Cross-room signaling from room-beta to room-alpha must be ignored
    let leakedSignal = false;
    a.client.once('room-signal', () => { leakedSignal = true; });
    outsider.client.emit('room-signal', { roomId: 'room-alpha', to: a.id, signal: { type: 'offer' } });
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(leakedSignal, false);

    // Switching rooms notifies previous room
    const leftAlphaPromise = waitForEvent(b.client, 'room-user-left');
    a.client.emit('room-join', { roomId: 'room-beta', name: 'Alice Cooper' });
    const leftAlpha = await leftAlphaPromise;
    assert.equal(leftAlpha.id, a.id);
  } finally {
    await srv.close();
  }
});

test('room chat broadcasts messages, serves history to late joiners, enforces isolation, and clears when room empties', async () => {
  const srv = await startTestServer();

  try {
    const alice = await srv.connectClient();
    const bob = await srv.connectClient();
    const charlie = await srv.connectClient();
    const outsider = await srv.connectClient();

    const aJoin = waitForEvent(alice.client, 'room-chat-history');
    alice.client.emit('room-join', { roomId: 'chat-room', name: 'Alice' });
    const aHistory = await aJoin;
    assert.deepEqual(aHistory, []);

    const bJoin = waitForEvent(bob.client, 'room-chat-history');
    bob.client.emit('room-join', { roomId: 'chat-room', name: 'Bob' });
    await bJoin;

    const oJoin = waitForEvent(outsider.client, 'room-chat-history');
    outsider.client.emit('room-join', { roomId: 'other-room', name: 'Outsider' });
    await oJoin;

    let leakedToOutsider = false;
    outsider.client.on('room-chat-message', () => { leakedToOutsider = true; });

    // Whitespace-only message must be ignored
    let receivedEmpty = false;
    bob.client.once('room-chat-message', () => { receivedEmpty = true; });
    alice.client.emit('room-chat-send', { text: '   \n  ' });
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(receivedEmpty, false);

    // Valid room chat message reaches both sender and peers with server metadata
    const aMsgPromise = waitForEvent(alice.client, 'room-chat-message');
    const bMsgPromise = waitForEvent(bob.client, 'room-chat-message');
    alice.client.emit('room-chat-send', { text: 'Hello team!' });
    const [aMsg, bMsg] = await Promise.all([aMsgPromise, bMsgPromise]);

    assert.equal(aMsg.id, bMsg.id);
    assert.equal(typeof aMsg.id, 'string');
    assert.equal(aMsg.senderId, alice.id);
    assert.equal(aMsg.senderName, 'Alice');
    assert.equal(aMsg.text, 'Hello team!');
    assert.equal(Number.isNaN(Date.parse(aMsg.timestamp)), false);

    // Late joiner receives room chat history
    const cHistoryPromise = waitForEvent(charlie.client, 'room-chat-history');
    charlie.client.emit('room-join', { roomId: 'chat-room', name: 'Charlie' });
    const cHistory = await cHistoryPromise;
    assert.equal(cHistory.length, 1);
    assert.equal(cHistory[0].id, aMsg.id);
    assert.equal(cHistory[0].text, 'Hello team!');

    await new Promise((r) => setTimeout(r, 50));
    assert.equal(leakedToOutsider, false);

    // Emptying the room clears persisted chat history
    alice.client.emit('room-leave', { roomId: 'chat-room' });
    bob.client.emit('room-leave', { roomId: 'chat-room' });
    charlie.client.emit('room-leave', { roomId: 'chat-room' });
    await new Promise((r) => setTimeout(r, 50));

    const freshHistoryPromise = waitForEvent(alice.client, 'room-chat-history');
    alice.client.emit('room-join', { roomId: 'chat-room', name: 'Alice' });
    const freshHistory = await freshHistoryPromise;
    assert.deepEqual(freshHistory, []);
  } finally {
    await srv.close();
  }
});

test('direct 1:1 call chat delivers messages to both active peers only', async () => {
  const srv = await startTestServer();

  try {
    const caller = await srv.connectClient();
    const callee = await srv.connectClient();
    const bystander = await srv.connectClient();

    let leakedToBystander = false;
    bystander.client.on('call-chat-message', () => { leakedToBystander = true; });

    // Unpaired socket message is ignored
    let unpairedSent = false;
    caller.client.once('call-chat-message', () => { unpairedSent = true; });
    caller.client.emit('call-chat-send', { text: 'Not connected yet', name: 'Caller' });
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(unpairedSent, false);

    const incomingPromise = waitForEvent(callee.client, 'callUser');
    caller.client.emit('callUser', { userToCall: callee.id, signalData: { type: 'offer' }, name: 'Caller' });
    await incomingPromise;

    const acceptedPromise = waitForEvent(caller.client, 'callAccepted');
    callee.client.emit('answerCall', { to: caller.id, signal: { type: 'answer' } });
    await acceptedPromise;

    const callerMsgPromise = waitForEvent(caller.client, 'call-chat-message');
    const calleeMsgPromise = waitForEvent(callee.client, 'call-chat-message');
    caller.client.emit('call-chat-send', { text: 'Can you hear me?', name: 'Caller' });
    const [callerMsg, calleeMsg] = await Promise.all([callerMsgPromise, calleeMsgPromise]);

    assert.equal(callerMsg.id, calleeMsg.id);
    assert.equal(callerMsg.senderId, caller.id);
    assert.equal(callerMsg.senderName, 'Caller');
    assert.equal(callerMsg.text, 'Can you hear me?');

    await new Promise((r) => setTimeout(r, 50));
    assert.equal(leakedToBystander, false);
  } finally {
    await srv.close();
  }
});

test('sanitizeReaction validates supported reactions and rejects invalid payloads', () => {
  assert.deepEqual(sanitizeReaction('thumbs-up'), { type: 'thumbs-up', emoji: '👍' });
  assert.deepEqual(sanitizeReaction('❤️'), { type: 'heart', emoji: '❤️' });
  assert.deepEqual(sanitizeReaction('  clap '), { type: 'clap', emoji: '👏' });
  assert.equal(sanitizeReaction('<script>alert(1)</script>'), null);
  assert.equal(sanitizeReaction(''), null);
  assert.equal(sanitizeReaction(null), null);
});

test('room and direct call reactions broadcast validated events in real time with isolation', async () => {
  const srv = await startTestServer();

  try {
    const alice = await srv.connectClient();
    const bob = await srv.connectClient();
    const outsider = await srv.connectClient();

    await Promise.all([
      waitForEvent(alice.client, 'room-users'),
      alice.client.emit('room-join', { roomId: 'react-room', name: 'Alice' }),
    ]);
    await Promise.all([
      waitForEvent(bob.client, 'room-users'),
      bob.client.emit('room-join', { roomId: 'react-room', name: 'Bob' }),
    ]);
    await Promise.all([
      waitForEvent(outsider.client, 'room-users'),
      outsider.client.emit('room-join', { roomId: 'other-react-room', name: 'Outsider' }),
    ]);

    let leakedRoomReaction = false;
    outsider.client.on('room-reaction', () => { leakedRoomReaction = true; });

    // Invalid reaction is dropped
    let invalidReceived = false;
    bob.client.once('room-reaction', () => { invalidReceived = true; });
    alice.client.emit('room-reaction', { reaction: 'invalid-emoji' });
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(invalidReceived, false);

    // Valid room reaction delivers to all members in the room
    const aReactPromise = waitForEvent(alice.client, 'room-reaction');
    const bReactPromise = waitForEvent(bob.client, 'room-reaction');
    alice.client.emit('room-reaction', { reaction: 'thumbs-up' });
    const [aReact, bReact] = await Promise.all([aReactPromise, bReactPromise]);

    assert.equal(aReact.id, bReact.id);
    assert.equal(aReact.senderId, alice.id);
    assert.equal(aReact.senderName, 'Alice');
    assert.equal(aReact.type, 'thumbs-up');
    assert.equal(aReact.emoji, '👍');

    await new Promise((r) => setTimeout(r, 50));
    assert.equal(leakedRoomReaction, false);

    // Direct 1:1 call reaction
    const caller = await srv.connectClient();
    const callee = await srv.connectClient();
    const incomingPromise = waitForEvent(callee.client, 'callUser');
    caller.client.emit('callUser', { userToCall: callee.id, signalData: { type: 'offer' }, name: 'Caller' });
    await incomingPromise;

    const acceptedPromise = waitForEvent(caller.client, 'callAccepted');
    callee.client.emit('answerCall', { to: caller.id, signal: { type: 'answer' } });
    await acceptedPromise;

    const callerReactPromise = waitForEvent(caller.client, 'call-reaction');
    const calleeReactPromise = waitForEvent(callee.client, 'call-reaction');
    callee.client.emit('call-reaction', { reaction: 'clap', name: 'Callee' });
    const [callerReact, calleeReact] = await Promise.all([callerReactPromise, calleeReactPromise]);

    assert.equal(callerReact.id, calleeReact.id);
    assert.equal(callerReact.senderId, callee.id);
    assert.equal(callerReact.type, 'clap');
    assert.equal(callerReact.emoji, '👏');
  } finally {
    await srv.close();
  }
});

test('breakout rooms split participants, isolate sub-room signaling/chat, enforce host permissions, and return everyone to main room', async () => {
  const srv = await startTestServer({ maxRoomParticipants: 6 });

  try {
    const host = await srv.connectClient();
    const bob = await srv.connectClient();
    const carol = await srv.connectClient();

    const hostStatePromise = waitForEvent(host.client, 'breakout-state');
    host.client.emit('room-join', { roomId: 'sprint-retro', name: 'Host Alice' });
    const initialHostState = await hostStatePromise;
    assert.equal(initialHostState.hostId, host.id);
    assert.equal(initialHostState.active, false);

    await Promise.all([
      waitForEvent(bob.client, 'room-users'),
      bob.client.emit('room-join', { roomId: 'sprint-retro', name: 'Bob' }),
    ]);
    await Promise.all([
      waitForEvent(carol.client, 'room-users'),
      carol.client.emit('room-join', { roomId: 'sprint-retro', name: 'Carol' }),
    ]);

    // Non-host cannot start breakout rooms
    const hostOnlyErrPromise = waitForEvent(bob.client, 'room-error');
    bob.client.emit('breakout-start', { roomCount: 2 });
    const hostOnlyErr = await hostOnlyErrPromise;
    assert.equal(hostOnlyErr.code, 'HOST_ONLY');

    // Host splits Bob -> Breakout Room 1 and Carol -> Breakout Room 2
    const bobMovedPromise = waitForEvent(bob.client, 'breakout-moved');
    const carolMovedPromise = waitForEvent(carol.client, 'breakout-moved');
    const hostBreakoutStatePromise = waitForEvent(host.client, 'breakout-state');
    host.client.emit('breakout-start', {
      roomCount: 2,
      assignmentMode: 'auto',
      allowSelfSwitch: false,
    });
    const [bobMoved, carolMoved, activeState] = await Promise.all([
      bobMovedPromise,
      carolMovedPromise,
      hostBreakoutStatePromise,
    ]);

    assert.equal(bobMoved.mainRoomId, 'sprint-retro');
    assert.equal(bobMoved.isMainRoom, false);
    assert.equal(bobMoved.roomId, 'sprint-retro__bo_1');
    assert.equal(carolMoved.roomId, 'sprint-retro__bo_2');
    assert.equal(activeState.active, true);
    assert.equal(activeState.allowSelfSwitch, false);
    assert.equal(activeState.rooms.length, 2);

    // Direct room-join into a sub-room ID is rejected
    const outsider = await srv.connectClient();
    const subRoomErrPromise = waitForEvent(outsider.client, 'room-error');
    outsider.client.emit('room-join', { roomId: 'sprint-retro__bo_1', name: 'Outsider' });
    const subRoomErr = await subRoomErrPromise;
    assert.equal(subRoomErr.code, 'INVALID_ROOM');

    // Chat inside Breakout Room 1 does not leak to Breakout Room 2
    let carolSawBobChat = false;
    carol.client.on('room-chat-message', () => { carolSawBobChat = true; });
    const bobChatPromise = waitForEvent(bob.client, 'room-chat-message');
    bob.client.emit('room-chat-send', { text: 'Room 1 only' });
    const bobChat = await bobChatPromise;
    assert.equal(bobChat.text, 'Room 1 only');
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(carolSawBobChat, false);

    // Locked self-switch prevents Bob from returning to main room on his own
    const lockedErrPromise = waitForEvent(bob.client, 'room-error');
    bob.client.emit('breakout-return-main');
    const lockedErr = await lockedErrPromise;
    assert.equal(lockedErr.code, 'BREAKOUT_LOCKED');

    // Host broadcasts announcement across all rooms
    const bobAnnPromise = waitForEvent(bob.client, 'breakout-announcement');
    const carolAnnPromise = waitForEvent(carol.client, 'breakout-announcement');
    host.client.emit('breakout-broadcast', { text: '1 minute left!' });
    const [bobAnn, carolAnn] = await Promise.all([bobAnnPromise, carolAnnPromise]);
    assert.equal(bobAnn.text, '1 minute left!');
    assert.equal(carolAnn.text, '1 minute left!');

    // Host assigns Carol into Breakout Room 1 alongside Bob
    const carolReassignedPromise = waitForEvent(carol.client, 'breakout-moved');
    const bobSeesCarolPromise = waitForEvent(bob.client, 'room-user-joined');
    const hostAssignedStatePromise = waitForEvent(host.client, 'breakout-state');
    host.client.emit('breakout-assign', { participantId: carol.id, targetRoomId: 'sprint-retro__bo_1' });
    const [carolReassigned, bobSeesCarol, assignedState] = await Promise.all([
      carolReassignedPromise,
      bobSeesCarolPromise,
      hostAssignedStatePromise,
    ]);
    assert.equal(carolReassigned.roomId, 'sprint-retro__bo_1');
    assert.equal(bobSeesCarol.id, carol.id);
    assert.deepEqual(assignedState.rooms[0].memberIds.sort(), [bob.id, carol.id].sort());

    // Host closes all breakout rooms -> everyone returns to main room
    const bobReturnPromise = waitForEvent(bob.client, 'breakout-moved');
    const carolReturnPromise = waitForEvent(carol.client, 'breakout-moved');
    const closedStatePromise = waitForEvent(host.client, 'breakout-state');
    host.client.emit('breakout-close-all');
    const [bobReturn, carolReturn, closedState] = await Promise.all([
      bobReturnPromise,
      carolReturnPromise,
      closedStatePromise,
    ]);
    assert.equal(bobReturn.roomId, 'sprint-retro');
    assert.equal(bobReturn.isMainRoom, true);
    assert.equal(carolReturn.roomId, 'sprint-retro');
    assert.equal(carolReturn.isMainRoom, true);
    assert.equal(closedState.active, false);
    assert.deepEqual(closedState.rooms, []);

    // If host leaves, host role transfers automatically to next participant
    const promotedPromise = waitForEvent(bob.client, 'breakout-state');
    host.client.emit('room-leave', { roomId: 'sprint-retro' });
    const promotedState = await promotedPromise;
    assert.equal(promotedState.hostId, bob.id);
  } finally {
    await srv.close();
  }
});

test('sanitizeSoundEffect and room/1:1 soundboard signaling validate effects and preserve room isolation', async () => {
  assert.deepEqual(sanitizeSoundEffect('applause'), { effect: 'applause', label: 'Applause', emoji: '👏' });
  assert.deepEqual(sanitizeSoundEffect('  Ba-Dum-Tss '), { effect: 'ba-dum-tss', label: 'Ba-dum-tss', emoji: '🥁' });
  assert.deepEqual(sanitizeSoundEffect('chime'), { effect: 'chime', label: 'Celebration', emoji: '✨' });
  assert.equal(sanitizeSoundEffect('invalid-sound'), null);
  assert.equal(sanitizeSoundEffect(null), null);

  const srv = await startTestServer();

  try {
    const alice = await srv.connectClient();
    const bob = await srv.connectClient();
    const outsider = await srv.connectClient();

    await Promise.all([
      waitForEvent(alice.client, 'room-users'),
      alice.client.emit('room-join', { roomId: 'sound-room', name: 'Alice' }),
    ]);
    await Promise.all([
      waitForEvent(bob.client, 'room-users'),
      bob.client.emit('room-join', { roomId: 'sound-room', name: 'Bob' }),
    ]);
    await Promise.all([
      waitForEvent(outsider.client, 'room-users'),
      outsider.client.emit('room-join', { roomId: 'other-sound-room', name: 'Outsider' }),
    ]);

    let leakedToOutsider = false;
    outsider.client.on('room-soundboard', () => { leakedToOutsider = true; });

    // Unknown effect is dropped
    let invalidPlayed = false;
    bob.client.once('room-soundboard', () => { invalidPlayed = true; });
    alice.client.emit('room-soundboard', { effect: 'bad-effect' });
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(invalidPlayed, false);

    // Valid room soundboard event broadcasts to members in the room
    const aSoundPromise = waitForEvent(alice.client, 'room-soundboard');
    const bSoundPromise = waitForEvent(bob.client, 'room-soundboard');
    alice.client.emit('room-soundboard', { effect: 'chime' });
    const [aSound, bSound] = await Promise.all([aSoundPromise, bSoundPromise]);

    assert.equal(aSound.id, bSound.id);
    assert.equal(aSound.senderId, alice.id);
    assert.equal(aSound.senderName, 'Alice');
    assert.equal(aSound.effect, 'chime');
    assert.equal(aSound.label, 'Celebration');

    await new Promise((r) => setTimeout(r, 50));
    assert.equal(leakedToOutsider, false);

    // Direct 1:1 soundboard event
    const caller = await srv.connectClient();
    const callee = await srv.connectClient();
    const incomingPromise = waitForEvent(callee.client, 'callUser');
    caller.client.emit('callUser', { userToCall: callee.id, signalData: { type: 'offer' }, name: 'Caller' });
    await incomingPromise;

    const acceptedPromise = waitForEvent(caller.client, 'callAccepted');
    callee.client.emit('answerCall', { to: caller.id, signal: { type: 'answer' } });
    await acceptedPromise;

    const callerSoundPromise = waitForEvent(caller.client, 'call-soundboard');
    const calleeSoundPromise = waitForEvent(callee.client, 'call-soundboard');
    callee.client.emit('call-soundboard', { effect: 'ba-dum-tss', name: 'Callee' });
    const [callerSound, calleeSound] = await Promise.all([callerSoundPromise, calleeSoundPromise]);

    assert.equal(callerSound.id, calleeSound.id);
    assert.equal(callerSound.senderId, callee.id);
    assert.equal(callerSound.effect, 'ba-dum-tss');
    assert.equal(callerSound.label, 'Ba-dum-tss');
  } finally {
    await srv.close();
  }
});

test('hand-raise manages FIFO queue, host-only lower controls, late-joiner sync, breakout/leave cleanup, and 1:1 call state', async () => {
  const srv = await startTestServer({ maxRoomParticipants: 5 });

  const waitForQueueMatch = (emitter, predicate, timeoutMs = 4000) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      emitter.off('room-hand-queue', handler);
      reject(new Error('Timed out waiting for matching room-hand-queue event'));
    }, timeoutMs);
    const handler = (payload) => {
      if (predicate(payload)) {
        clearTimeout(timer);
        emitter.off('room-hand-queue', handler);
        resolve(payload);
      }
    };
    emitter.on('room-hand-queue', handler);
  });

  try {
    const host = await srv.connectClient();
    const bob = await srv.connectClient();
    const carol = await srv.connectClient();
    const lateJoiner = await srv.connectClient();

    const hostInitialQueuePromise = waitForEvent(host.client, 'room-hand-queue');
    host.client.emit('room-join', { roomId: 'hand-room', name: 'Host' });
    const hostInitialQueue = await hostInitialQueuePromise;
    assert.deepEqual(hostInitialQueue.queue, []);

    await Promise.all([
      waitForEvent(bob.client, 'room-users'),
      bob.client.emit('room-join', { roomId: 'hand-room', name: 'Bob' }),
    ]);
    await Promise.all([
      waitForEvent(carol.client, 'room-users'),
      carol.client.emit('room-join', { roomId: 'hand-room', name: 'Carol' }),
    ]);

    // Bob raises first, Carol raises second -> FIFO queue [Bob, Carol]
    const hostBobQueuePromise = waitForQueueMatch(host.client, (p) => p.queue.length === 1);
    bob.client.emit('room-hand-raise', { raised: true });
    const afterBobQueue = await hostBobQueuePromise;
    assert.equal(afterBobQueue.queue[0].id, bob.id);
    assert.equal(afterBobQueue.lastAction.type, 'raised');

    const hostCarolQueuePromise = waitForQueueMatch(host.client, (p) => p.queue.length === 2);
    carol.client.emit('room-hand-raise', { raised: true });
    const afterCarolQueue = await hostCarolQueuePromise;
    assert.deepEqual(afterCarolQueue.queue.map((e) => e.id), [bob.id, carol.id]);

    // Idempotent re-raise keeps Bob at #1
    const hostReraisePromise = waitForQueueMatch(host.client, (p) => p.queue.length === 2 && p.lastAction === null);
    bob.client.emit('room-hand-raise', { raised: true });
    const afterReraise = await hostReraisePromise;
    assert.deepEqual(afterReraise.queue.map((e) => e.id), [bob.id, carol.id]);

    // Rename updates queued name
    const renamedQueuePromise = waitForQueueMatch(host.client, (p) => p.queue[0]?.name === 'Bobby');
    bob.client.emit('room-update-name', { name: 'Bobby' });
    const renamedQueue = await renamedQueuePromise;
    assert.equal(renamedQueue.queue[0].name, 'Bobby');

    // Late joiner receives active hand queue
    const lateQueuePromise = waitForEvent(lateJoiner.client, 'room-hand-queue');
    lateJoiner.client.emit('room-join', { roomId: 'hand-room', name: 'Dan' });
    const lateQueue = await lateQueuePromise;
    assert.deepEqual(lateQueue.queue.map((e) => e.id), [bob.id, carol.id]);

    // Non-host cannot lower someone else's hand
    const nonHostErrPromise = waitForEvent(carol.client, 'room-error');
    carol.client.emit('room-hand-lower', { participantId: bob.id });
    const nonHostErr = await nonHostErrPromise;
    assert.equal(nonHostErr.code, 'HOST_ONLY');

    // Host lowers Bob's hand specifically -> Carol moves to #1
    const loweredByHostPromise = waitForQueueMatch(bob.client, (p) => p.lastAction?.type === 'lowered-by-host');
    host.client.emit('room-hand-lower', { participantId: bob.id });
    const afterLowerBob = await loweredByHostPromise;
    assert.deepEqual(afterLowerBob.queue.map((e) => e.id), [carol.id]);
    assert.equal(afterLowerBob.lastAction.targetId, bob.id);

    // Bob raises again, then Host lowers all hands
    const bobRaiseHostPromise = waitForQueueMatch(host.client, (p) => p.queue.length === 2);
    bob.client.emit('room-hand-raise', { raised: true });
    await bobRaiseHostPromise;

    const lowerAllPromise = waitForQueueMatch(carol.client, (p) => p.lastAction?.type === 'lowered-all');
    host.client.emit('room-hand-lower-all');
    const afterLowerAll = await lowerAllPromise;
    assert.deepEqual(afterLowerAll.queue, []);

    // Leaving room removes raised hand automatically
    const raiseBeforeLeave = waitForQueueMatch(host.client, (p) => p.queue.length === 1 && p.queue[0].id === lateJoiner.id);
    lateJoiner.client.emit('room-hand-raise', { raised: true });
    await raiseBeforeLeave;

    const afterLeavePromise = waitForQueueMatch(host.client, (p) => p.lastAction?.type === 'left' && p.queue.length === 0);
    lateJoiner.client.emit('room-leave', { roomId: 'hand-room' });
    const afterLeave = await afterLeavePromise;
    assert.deepEqual(afterLeave.queue, []);

    // Moving into a breakout room clears main-room hand and gives clean sub-room queue
    const bobRaiseBeforeBreakout = waitForEvent(host.client, 'room-hand-queue');
    bob.client.emit('room-hand-raise', { raised: true });
    await bobRaiseBeforeBreakout;

    const bobMovedPromise = waitForEvent(bob.client, 'breakout-moved');
    const hostBreakoutHandClearPromise = waitForEvent(host.client, 'room-hand-queue');
    host.client.emit('breakout-start', { roomCount: 2, assignmentMode: 'auto' });
    const [bobMoved, hostAfterBreakout] = await Promise.all([
      bobMovedPromise,
      hostBreakoutHandClearPromise,
    ]);
    assert.equal(bobMoved.isMainRoom, false);
    assert.deepEqual(hostAfterBreakout.queue, []);

    // Direct 1:1 call hand raise
    const caller = await srv.connectClient();
    const callee = await srv.connectClient();
    const incomingPromise = waitForEvent(callee.client, 'callUser');
    caller.client.emit('callUser', { userToCall: callee.id, signalData: { type: 'offer' }, name: 'Caller' });
    await incomingPromise;

    const acceptedPromise = waitForEvent(caller.client, 'callAccepted');
    callee.client.emit('answerCall', { to: caller.id, signal: { type: 'answer' } });
    await acceptedPromise;

    const callerHandPromise = waitForEvent(caller.client, 'call-hand-state');
    const calleeHandPromise = waitForEvent(callee.client, 'call-hand-state');
    callee.client.emit('call-hand-raise', { raised: true, name: 'Callee' });
    const [callerHand, calleeHand] = await Promise.all([callerHandPromise, calleeHandPromise]);
    assert.equal(callerHand.from, callee.id);
    assert.equal(callerHand.handRaised, true);
    assert.equal(calleeHand.handRaised, true);
  } finally {
    await srv.close();
  }
});

test('room security enforces waiting room admission/denial, room lock, host mute/mute-all, and participant removal', async () => {
  const srv = await startTestServer({ maxRoomParticipants: 5 });

  const waitForMatch = (emitter, event, predicate, timeoutMs = 4000) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      emitter.off(event, handler);
      reject(new Error(`Timed out waiting for "${event}"`));
    }, timeoutMs);
    const handler = (payload) => {
      if (predicate(payload)) {
        clearTimeout(timer);
        emitter.off(event, handler);
        resolve(payload);
      }
    };
    emitter.on(event, handler);
  });

  try {
    const host = await srv.connectClient();
    const alice = await srv.connectClient();
    const bob = await srv.connectClient();
    const lockedGuest = await srv.connectClient();

    // Host starts room with Waiting Room enabled
    const hostSecPromise = waitForEvent(host.client, 'room-security-state');
    host.client.emit('room-join', {
      roomId: 'sec-room',
      name: 'Host',
      waitingRoomEnabled: true,
    });
    const hostSec = await hostSecPromise;
    assert.equal(hostSec.hostId, host.id);
    assert.equal(hostSec.waitingRoomEnabled, true);
    assert.equal(hostSec.locked, false);
    assert.deepEqual(hostSec.waitingList, []);

    // Alice joins -> enters waiting room; Host sees Alice in waitingList
    const aliceWaitPromise = waitForEvent(alice.client, 'room-waiting');
    const hostSeesAlicePromise = waitForMatch(
      host.client,
      'room-security-state',
      (p) => p.waitingList.length === 1 && p.waitingList[0].id === alice.id,
    );
    alice.client.emit('room-join', { roomId: 'sec-room', name: 'Alice', audioEnabled: true });
    const [aliceWait, hostSeesAlice] = await Promise.all([aliceWaitPromise, hostSeesAlicePromise]);
    assert.equal(aliceWait.roomId, 'sec-room');
    assert.equal(hostSeesAlice.waitingList[0].name, 'Alice');

    // Bob joins -> enters waiting room too
    const bobWaitPromise = waitForEvent(bob.client, 'room-waiting');
    const hostSeesBobPromise = waitForMatch(
      host.client,
      'room-security-state',
      (p) => p.waitingList.length === 2,
    );
    bob.client.emit('room-join', { roomId: 'sec-room', name: 'Bob' });
    await Promise.all([bobWaitPromise, hostSeesBobPromise]);

    // Host denies Bob
    const bobDeniedPromise = waitForEvent(bob.client, 'room-denied');
    const hostAfterDenyPromise = waitForMatch(
      host.client,
      'room-security-state',
      (p) => p.waitingList.length === 1 && p.waitingList[0].id === alice.id,
    );
    host.client.emit('room-waiting-deny', { participantId: bob.id });
    const [bobDenied] = await Promise.all([bobDeniedPromise, hostAfterDenyPromise]);
    assert.equal(bobDenied.roomId, 'sec-room');

    // Host admits Alice -> Alice enters meeting
    const aliceAdmittedPromise = waitForEvent(alice.client, 'room-admitted');
    const aliceUsersPromise = waitForEvent(alice.client, 'room-users');
    const hostSeesJoinPromise = waitForEvent(host.client, 'room-user-joined');
    host.client.emit('room-waiting-admit', { participantId: alice.id });
    const [aliceAdmitted, aliceUsers, hostSeesJoin] = await Promise.all([
      aliceAdmittedPromise,
      aliceUsersPromise,
      hostSeesJoinPromise,
    ]);
    assert.equal(aliceAdmitted.roomId, 'sec-room');
    assert.equal(aliceUsers.length, 1);
    assert.equal(hostSeesJoin.id, alice.id);

    // Non-host Alice cannot change security settings
    const nonHostErrPromise = waitForEvent(alice.client, 'room-error');
    alice.client.emit('room-security-update', { locked: true });
    const nonHostErr = await nonHostErrPromise;
    assert.equal(nonHostErr.code, 'HOST_ONLY');

    // Host locks room -> lockedGuest receives ROOM_LOCKED
    const hostLockPromise = waitForMatch(host.client, 'room-security-state', (p) => p.locked === true);
    host.client.emit('room-security-update', { locked: true });
    await hostLockPromise;

    const lockedErrPromise = waitForEvent(lockedGuest.client, 'room-error');
    lockedGuest.client.emit('room-join', { roomId: 'sec-room', name: 'Intruder' });
    const lockedErr = await lockedErrPromise;
    assert.equal(lockedErr.code, 'ROOM_LOCKED');

    // Host mutes Alice -> Alice receives host-muted-you and media state updates
    const aliceMutedPromise = waitForEvent(alice.client, 'host-muted-you');
    const hostMediaUpdatePromise = waitForMatch(
      host.client,
      'room-media-state',
      (p) => p.id === alice.id && p.audioEnabled === false,
    );
    host.client.emit('room-mute-participant', { participantId: alice.id });
    const [aliceMuted] = await Promise.all([aliceMutedPromise, hostMediaUpdatePromise]);
    assert.equal(aliceMuted.actorName, 'Host');

    // Host removes Alice -> Alice receives room-kicked and Host receives room-user-left
    const aliceKickedPromise = waitForEvent(alice.client, 'room-kicked');
    const hostLeftPromise = waitForEvent(host.client, 'room-user-left');
    host.client.emit('room-remove-participant', { participantId: alice.id });
    const [aliceKicked, hostLeft] = await Promise.all([aliceKickedPromise, hostLeftPromise]);
    assert.equal(aliceKicked.roomId, 'sec-room');
    assert.equal(hostLeft.id, alice.id);
  } finally {
    await srv.close();
  }
});

test('live polls and collaborative shared notes validate inputs, broadcast live updates, and sync to late joiners', async () => {
  assert.equal(sanitizeNotesText('  Hello\r\nWorld\u0000  '), '  Hello\nWorld  ');
  assert.equal(sanitizePollQuestion('   Best day?  '), 'Best day?');
  assert.deepEqual(
    sanitizePollOptions([' Mon ', 'Tue', 'mon', '', 'Wed', 'Thu', 'Fri', 'Sat']),
    ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
  );

  const srv = await startTestServer({ maxRoomParticipants: 4 });

  try {
    const host = await srv.connectClient();
    const alice = await srv.connectClient();
    const late = await srv.connectClient();

    await Promise.all([
      waitForEvent(host.client, 'room-users'),
      host.client.emit('room-join', { roomId: 'collab-room', name: 'Host' }),
    ]);
    await Promise.all([
      waitForEvent(alice.client, 'room-users'),
      alice.client.emit('room-join', { roomId: 'collab-room', name: 'Alice' }),
    ]);

    // Invalid poll (< 2 distinct options) emits INVALID_POLL
    const invalidPollPromise = waitForEvent(host.client, 'room-error');
    host.client.emit('room-poll-create', { question: 'Lunch?', options: ['Pizza', 'pizza'] });
    const invalidPollErr = await invalidPollPromise;
    assert.equal(invalidPollErr.code, 'INVALID_POLL');

    // Host creates a valid poll -> Alice and Host both receive polls state
    const hostPollPromise = waitForEvent(host.client, 'room-polls-state');
    const alicePollPromise = waitForEvent(alice.client, 'room-polls-state');
    host.client.emit('room-poll-create', { question: 'Sprint demo day?', options: ['Thursday', 'Friday'] });
    const [hostPolls, alicePolls] = await Promise.all([hostPollPromise, alicePollPromise]);
    assert.equal(hostPolls.polls.length, 1);
    assert.equal(alicePolls.polls[0].question, 'Sprint demo day?');
    const poll = hostPolls.polls[0];

    // Alice votes Friday, then switches vote to Thursday -> unique vote tracked
    const vote1Promise = waitForEvent(host.client, 'room-polls-state');
    alice.client.emit('room-poll-vote', { pollId: poll.id, optionId: poll.options[1].id });
    const afterVote1 = await vote1Promise;
    assert.equal(afterVote1.polls[0].options[1].votes, 1);

    const vote2Promise = waitForEvent(host.client, 'room-polls-state');
    alice.client.emit('room-poll-vote', { pollId: poll.id, optionId: poll.options[0].id });
    const afterVote2 = await vote2Promise;
    assert.equal(afterVote2.polls[0].options[0].votes, 1);
    assert.equal(afterVote2.polls[0].options[1].votes, 0);

    // Collaborative shared notes update broadcasts with author attribution
    const aliceNotesPromise = waitForEvent(alice.client, 'room-notes-state');
    const hostNotesPromise = waitForEvent(host.client, 'room-notes-state');
    host.client.emit('room-notes-update', { content: '- Finalize release checklist' });
    const [aliceNotes, hostNotes] = await Promise.all([aliceNotesPromise, hostNotesPromise]);
    assert.equal(aliceNotes.content, '- Finalize release checklist');
    assert.equal(hostNotes.updatedBy, 'Host');

    // Host closes poll -> later votes ignored
    const closedPromise = waitForEvent(alice.client, 'room-polls-state');
    host.client.emit('room-poll-close', { pollId: poll.id });
    const afterClose = await closedPromise;
    assert.equal(afterClose.polls[0].closed, true);

    // Late joiner receives both existing polls and shared notes automatically
    const latePollsPromise = waitForEvent(late.client, 'room-polls-state');
    const lateNotesPromise = waitForEvent(late.client, 'room-notes-state');
    late.client.emit('room-join', { roomId: 'collab-room', name: 'Late' });
    const [latePolls, lateNotes] = await Promise.all([latePollsPromise, lateNotesPromise]);
    assert.equal(latePolls.polls.length, 1);
    assert.equal(lateNotes.content, '- Finalize release checklist');
  } finally {
    await srv.close();
  }
});


