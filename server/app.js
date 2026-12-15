const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const { buildIceServers } = require('./config');

const createApp = ({
  corsOptions,
  getMetrics = () => ({ connectedClients: 0, activeRooms: 0, totalRoomParticipants: 0, maxRoomParticipants: 8 }),
  env = process.env,
  clientBuildPath = path.join(__dirname, '..', 'client', 'build'),
} = {}) => {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(cors(corsOptions));

  app.get('/health', (req, res) => {
    const ice = buildIceServers(env);
    const metrics = getMetrics();
    res.status(200).json({
      status: 'ok',
      service: 'videomeet-signaling',
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
      turnConfigured: ice.turnEnabled,
      iceMode: ice.mode,
      ...metrics,
    });
  });

  app.get('/api/ice-servers', (req, res) => {
    const ice = buildIceServers(env);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      iceServers: ice.iceServers,
      ttlSeconds: ice.ttlSeconds,
      turnEnabled: ice.turnEnabled,
    });
  });

  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  const indexHtmlPath = path.join(clientBuildPath, 'index.html');
  if (fs.existsSync(indexHtmlPath)) {
    app.use(express.static(clientBuildPath));
    app.get('*', (req, res) => {
      res.sendFile(indexHtmlPath);
    });
  } else {
    app.get('/', (req, res) => {
      res.status(200).json({
        service: 'videomeet-signaling',
        status: 'running',
        message: 'Signaling server is running. Build client/ to serve the web UI from this server.',
      });
    });
  }

  app.use((err, req, res, next) => {
    if (err && err.message === 'Origin not allowed by CORS') {
      res.status(403).json({ error: 'Origin not allowed' });
      return;
    }
    next(err);
  });

  return app;
};

module.exports = { createApp };
