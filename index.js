const express = require('express');
const http = require('http');
const cors = require('cors');

const app = express();
const server = http.createServer(app);
const configuredOrigins = process.env.CLIENT_ORIGINS
  ? process.env.CLIENT_ORIGINS.split(',').map((origin) => origin.trim()).filter(Boolean)
  : ['http://localhost:3000'];

const corsOptions = { origin: configuredOrigins, methods: ['GET', 'POST'] };
const io = require('socket.io')(server, { cors: corsOptions });
const peerBySocket = new Map();

app.use(cors(corsOptions));

const PORT = process.env.PORT || 5000;

app.get('/', (req, res) => {
  res.send('VideoMeet signaling server is running.');
});

app.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok', service: 'videomeet-signaling' });
});

io.on('connection', (socket) => {
  socket.emit('me', socket.id);

  socket.on('disconnect', () => {
    const peerId = peerBySocket.get(socket.id);
    if (peerId) {
      io.to(peerId).emit('callEnded');
      peerBySocket.delete(peerId);
    }
    peerBySocket.delete(socket.id);
  });

  socket.on('callUser', (payload = {}) => {
    const { userToCall, signalData, name } = payload;
    if (typeof userToCall !== 'string' || !userToCall || !signalData) return;
    peerBySocket.set(socket.id, userToCall);
    peerBySocket.set(userToCall, socket.id);
    io.to(userToCall).emit('callUser', { signal: signalData, from: socket.id, name: typeof name === 'string' ? name : '' });
  });

  socket.on('answerCall', (data) => {
    if (data && typeof data.to === 'string' && data.signal) {
      io.to(data.to).emit('callAccepted', data.signal);
    }
  });

  socket.on('endCall', (payload = {}) => {
    const { to } = payload;
    if (typeof to !== 'string' || !to) return;
    io.to(to).emit('callEnded');
    peerBySocket.delete(socket.id);
    peerBySocket.delete(to);
  });
});

server.listen(PORT, () => console.log(`VideoMeet signaling server listening on port ${PORT}`));
