const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const { io: createClient } = require('socket.io-client');

const { buildIceServers, getCorsOptions } = require('../server/config');
const { createApp } = require('../server/app');
const { attachSignaling, sanitizeRoomId, sanitizeName } = require('../server/signaling');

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

test('sanitizeRoomId and sanitizeName normalize untrusted input', () => {
  assert.equal(sanitizeRoomId('  team_standup-01!!  '), 'team_standup-01');
  assert.equal(sanitizeRoomId('***'), '');
  assert.equal(sanitizeName('  Alex\n\t '), 'Alex');
  assert.equal(sanitizeName('   '), 'Guest');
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
