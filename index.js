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
    socket.broadcast.emit('callEnded');
  });

  socket.on('callUser', ({ userToCall, signalData, from, name }) => {
    io.to(userToCall).emit('callUser', { signal: signalData, from, name });
  });

  socket.on('answerCall', (data) => {
    io.to(data.to).emit('callAccepted', data.signal);
  });

  socket.on('endCall', ({ to }) => {
    if (typeof to === 'string' && to.length > 0) {
      io.to(to).emit('callEnded');
    }
  });
});

server.listen(PORT, () => console.log(`VideoMeet signaling server listening on port ${PORT}`));
