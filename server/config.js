const crypto = require('crypto');

const DEFAULT_STUN_URLS = [
  'stun:stun.l.google.com:19302',
  'stun:stun1.l.google.com:19302',
];

const parseCsv = (value) => {
  if (typeof value !== 'string') return [];
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
};

const clampNumber = (value, fallback, min, max) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(Math.floor(parsed), min), max);
};

const createLogger = (level = process.env.LOG_LEVEL || 'info') => {
  const levels = { error: 0, warn: 1, info: 2, debug: 3 };
  const threshold = levels[level] !== undefined ? levels[level] : levels.info;

  const emit = (severity, message, meta) => {
    if (levels[severity] > threshold) return;
    const entry = {
      timestamp: new Date().toISOString(),
      level: severity,
      message,
      ...(meta && Object.keys(meta).length > 0 ? { meta } : {}),
    };
    const line = JSON.stringify(entry);
    if (severity === 'error') {
      console.error(line);
    } else if (severity === 'warn') {
      console.warn(line);
    } else {
      console.log(line);
    }
  };

  return {
    error: (msg, meta) => emit('error', msg, meta),
    warn: (msg, meta) => emit('warn', msg, meta),
    info: (msg, meta) => emit('info', msg, meta),
    debug: (msg, meta) => emit('debug', msg, meta),
  };
};

const getCorsOptions = (env = process.env) => {
  const configuredOrigins = parseCsv(env.CLIENT_ORIGINS);
  if (configuredOrigins.length > 0) {
    const allowedSet = new Set(configuredOrigins);
    return {
      configuredOrigins,
      isRestricted: true,
      corsOptions: {
        origin: (origin, callback) => {
          if (!origin || allowedSet.has(origin)) {
            callback(null, true);
          } else {
            callback(new Error('Origin not allowed by CORS'));
          }
        },
        methods: ['GET', 'POST'],
      },
    };
  }

  return {
    configuredOrigins: [],
    isRestricted: false,
    corsOptions: {
      origin: (origin, callback) => callback(null, true),
      methods: ['GET', 'POST'],
    },
  };
};

const buildIceServers = (env = process.env, nowSeconds = Math.floor(Date.now() / 1000)) => {
  const rawStun = env.STUN_URLS;
  const stunUrls = rawStun === 'none'
    ? []
    : (parseCsv(rawStun).length > 0 ? parseCsv(rawStun) : DEFAULT_STUN_URLS);

  const iceServers = stunUrls.map((url) => ({ urls: url }));
  const turnUrls = parseCsv(env.TURN_URLS);
  const ttlSeconds = clampNumber(env.TURN_TTL_SECONDS, 3600, 60, 86400);

  if (turnUrls.length === 0) {
    return {
      iceServers,
      ttlSeconds,
      turnEnabled: false,
      mode: 'stun-only',
    };
  }

  if (env.TURN_SECRET) {
    const expiry = nowSeconds + ttlSeconds;
    const username = `${expiry}:videomeet`;
    const credential = crypto
      .createHmac('sha1', env.TURN_SECRET)
      .update(username)
      .digest('base64');

    iceServers.push({
      urls: turnUrls,
      username,
      credential,
    });

    return {
      iceServers,
      ttlSeconds,
      turnEnabled: true,
      mode: 'ephemeral-hmac',
    };
  }

  if (env.TURN_USERNAME && env.TURN_PASSWORD) {
    iceServers.push({
      urls: turnUrls,
      username: env.TURN_USERNAME,
      credential: env.TURN_PASSWORD,
    });

    return {
      iceServers,
      ttlSeconds,
      turnEnabled: true,
      mode: 'static',
    };
  }

  iceServers.push({ urls: turnUrls });
  return {
    iceServers,
    ttlSeconds,
    turnEnabled: true,
    mode: 'open',
  };
};

module.exports = {
  DEFAULT_STUN_URLS,
  buildIceServers,
  clampNumber,
  createLogger,
  getCorsOptions,
  parseCsv,
};
