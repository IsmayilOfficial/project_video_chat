require('dotenv').config();

const express = require('express');
const http = require('http');
const path = require('path');
const cors = require('cors');

const app = express();
const server = http.createServer(app);
const configuredOrigins = process.env.CLIENT_ORIGINS
  ? process.env.CLIENT_ORIGINS.split(',').map((origin) => origin.trim()).filter(Boolean)
  : null;

const corsOptions = {
  origin: configuredOrigins && configuredOrigins.length > 0
    ? configuredOrigins
    : (origin, callback) => callback(null, true),
  methods: ['GET', 'POST'],
};
const io = require('socket.io')(server, { cors: corsOptions });
const peerBySocket = new Map();
const roomMembers = new Map();

app.use(cors(corsOptions));
const PORT = Number(process.env.PORT) || 3000;
const clientBuildPath = path.join(__dirname, 'client', 'build');

app.get('/health', (req, res) => res.status(200).json({ status: 'ok', service: 'videomeet-signaling' }));
app.use(express.static(clientBuildPath));

const removeFromRoom = (socket, roomId) => {
  const members = roomMembers.get(roomId);
  if (!members) return;
  members.delete(socket.id);
  socket.leave(roomId);
  socket.to(roomId).emit('room-user-left', { id: socket.id });
  if (members.size === 0) roomMembers.delete(roomId);
};

io.on('connection', (socket) => {
  socket.emit('me', socket.id);

  socket.on('disconnect', () => {
    const peerId = peerBySocket.get(socket.id);
    if (peerId) {
      io.to(peerId).emit('callEnded');
      peerBySocket.delete(peerId);
    }
    peerBySocket.delete(socket.id);
    if (socket.data.roomId) removeFromRoom(socket, socket.data.roomId);
  });

  socket.on('callUser', (payload = {}) => {
    const { userToCall, signalData, name } = payload;
    if (typeof userToCall !== 'string' || !userToCall || !signalData) return;
    peerBySocket.set(socket.id, userToCall);
    peerBySocket.set(userToCall, socket.id);
    io.to(userToCall).emit('callUser', { signal: signalData, from: socket.id, name: typeof name === 'string' ? name : '' });
  });

  socket.on('answerCall', (data) => {
    if (data && typeof data.to === 'string' && data.signal) io.to(data.to).emit('callAccepted', data.signal);
  });

  socket.on('endCall', (payload = {}) => {
    const { to } = payload;
    if (typeof to !== 'string' || !to) return;
    io.to(to).emit('callEnded');
    peerBySocket.delete(socket.id);
    peerBySocket.delete(to);
  });

  socket.on('room-join', (payload = {}) => {
    const roomId = typeof payload.roomId === 'string' ? payload.roomId.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) : '';
    if (!roomId) return;
    if (socket.data.roomId && socket.data.roomId !== roomId) removeFromRoom(socket, socket.data.roomId);
    let members = roomMembers.get(roomId);
    if (!members) {
      members = new Map();
      roomMembers.set(roomId, members);
    }
    const existingUsers = Array.from(members.entries()).filter(([id]) => id !== socket.id).map(([id, userName]) => ({ id, name: userName }));
    members.set(socket.id, typeof payload.name === 'string' ? payload.name.slice(0, 60) : 'Guest');
    socket.data.roomId = roomId;
    socket.join(roomId);
    socket.emit('room-users', existingUsers);
    socket.to(roomId).emit('room-user-joined', { id: socket.id, name: members.get(socket.id) });
  });

  socket.on('room-update-name', (payload = {}) => {
    const roomId = socket.data.roomId;
    const members = roomId && roomMembers.get(roomId);
    if (!members || !members.has(socket.id)) return;
    const name = typeof payload.name === 'string' ? payload.name.slice(0, 60) : 'Guest';
    members.set(socket.id, name);
    socket.to(roomId).emit('room-user-renamed', { id: socket.id, name });
  });

  socket.on('room-signal', (payload = {}) => {
    const roomId = socket.data.roomId;
    const to = payload.to;
    if (!roomId || payload.roomId !== roomId || typeof to !== 'string' || !payload.signal) return;
    const members = roomMembers.get(roomId);
    if (!members || !members.has(to) || !members.has(socket.id)) return;
    io.to(to).emit('room-signal', { from: socket.id, signal: payload.signal, name: members.get(socket.id) });
  });

  socket.on('room-leave', (payload = {}) => {
    if (socket.data.roomId && (!payload.roomId || payload.roomId === socket.data.roomId)) {
      removeFromRoom(socket, socket.data.roomId);
      delete socket.data.roomId;
    }
  });
});

app.get('*', (req, res) => {
  res.sendFile(path.join(clientBuildPath, 'index.html'));
});

server.listen(PORT, '0.0.0.0', () => console.log(`VideoMeet server listening on port ${PORT}`));
