require('dotenv').config();

const http = require('http');
const { createLogger, getCorsOptions, buildIceServers } = require('./server/config');
const { createApp } = require('./server/app');
const { attachSignaling } = require('./server/signaling');

const logger = createLogger();
const { corsOptions, isRestricted, configuredOrigins } = getCorsOptions(process.env);
const PORT = Number(process.env.PORT) || 3000;

let signalingRef = null;
const app = createApp({
  corsOptions,
  getMetrics: () => (signalingRef ? signalingRef.getMetrics() : {}),
  env: process.env,
});

const server = http.createServer(app);
signalingRef = attachSignaling(server, { corsOptions, logger });

server.listen(PORT, '0.0.0.0', () => {
  const ice = buildIceServers(process.env);
  logger.info('server.started', {
    port: PORT,
    host: '0.0.0.0',
    corsRestricted: isRestricted,
    allowedOrigins: isRestricted ? configuredOrigins.length : 'dynamic',
    turnEnabled: ice.turnEnabled,
    iceMode: ice.mode,
  });
});

const shutdown = (signal) => {
  logger.info('server.shutting_down', { signal });
  server.close(() => {
    logger.info('server.stopped');
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
