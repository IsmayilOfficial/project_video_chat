# VideoMeet 2.0

A production-ready peer-to-peer video conferencing platform built with React, WebRTC, Simple-Peer, Socket.IO, and Node.js. VideoMeet combines instant room links, direct 1:1 calling, screen sharing, device switching, dark/light themes, server-managed STUN/TURN credentials, and resilient signaling.

## Key Capabilities

- **Pre-Join Studio & Active Meeting Stage**: Preview camera and microphone, switch audio/video input devices, and transition into a responsive full-viewport meeting layout.
- **Dark & Light Themes**: Semantic design tokens persisted in `localStorage` with automatic system-preference detection.
- **Dynamic Video Grid & Spotlight Mode**: Adaptive participant tiles with initials fallback when cameras are off, mute/camera/screen indicators, pin-to-spotlight, and automatic spotlighting during screen shares.
- **Resilient Media & WebRTC Reconnect**: Graceful fallback from camera+mic to mic-only or listen-only mode, per-peer ICE connection monitoring (`Connecting`, `Connected`, `Reconnecting`, `Connection failed`), and automatic + manual peer reconnection.
- **Server-Managed STUN/TURN (`/api/ice-servers`)**: Supports default STUN, static TURN credentials, and RFC 5766 time-limited HMAC ephemeral TURN credentials (`TURN_SECRET`) without exposing private secrets to the browser.
- **Hardened Signaling Server**: Strict room ID & name sanitization, configurable mesh capacity limits (`MAX_ROOM_PARTICIPANTS`), cross-room signal isolation, per-socket rate limiting, structured JSON logging, and `/health` metrics.

## Architecture

```text
Browser (React SPA)
  ├── GET /api/ice-servers ──▶ Express Signaling Server (/server/app.js)
  ├── WebSocket / Socket.IO ─▶ Hardened Signaling (/server/signaling.js)
  └── WebRTC Media / Data ───▶ Peer-to-Peer Mesh (via STUN / TURN relay)
```

- `index.js` — Server entrypoint with graceful `SIGINT`/`SIGTERM` shutdown.
- `server/config.js` — Environment parsing, CORS allowlist, STUN/TURN ICE builder, structured JSON logger.
- `server/app.js` — Express application (`/health`, `/api/ice-servers`, security headers, optional static `client/build` hosting).
- `server/signaling.js` — Socket.IO event handlers, room capacity enforcement, media-state broadcasting, and rate limiting.
- `client/` — React 17 frontend (`Context.js`, `App.js`, `PreJoinLobby.jsx`, `VideoPlayer.jsx`, `VideoTile.jsx`, `MeetingControls.jsx`, `Sidebar.jsx`, `Notifications.jsx`).
- `tests/server.test.js` — Automated unit and integration tests using `node:test`.

## Environment Configuration

Frontend and backend configurations are strictly separated:

- **Backend (`.env.example`)**: `PORT`, `CLIENT_ORIGINS`, `MAX_ROOM_PARTICIPANTS`, `SIGNAL_RATE_LIMIT`, `STUN_URLS`, `TURN_URLS`, `TURN_SECRET`, `TURN_TTL_SECONDS`, `TURN_USERNAME`, `TURN_PASSWORD`, `LOG_LEVEL`.
- **Frontend (`client/.env.example`)**: `REACT_APP_SIGNALING_URL`, `REACT_APP_ICE_SERVERS_URL`.

Never place `TURN_SECRET` or `TURN_PASSWORD` inside `client/.env*` or any `REACT_APP_*` variable.

## Local Development & Verification

### 1. Run automated server tests & syntax checks

```bash
npm install
npm run lint
npm test
```

### 2. Run unified full-stack server (port 3000)

```bash
cd client && npm install --legacy-peer-deps && cd ..
npm run dev
```

### 3. Run frontend and backend separately (local dev)

```bash
# Terminal 1 (Signaling server)
cp .env.example .env
PORT=5000 npm start

# Terminal 2 (React dev server)
cd client
cp .env.example .env
# Set REACT_APP_SIGNALING_URL=http://localhost:5000
npm start
```

## Persistent Cloud Deployment Guide

### 1. React Frontend (`client/`) — Recommended: Vercel or Cloudflare Pages

- **Root Directory**: `client`
- **Build Command**: `npm run build`
- **Output Directory**: `build`
- **Environment Variable**:
  - `REACT_APP_SIGNALING_URL=https://your-signaling-server.onrender.com`
- `client/vercel.json` is pre-configured with SPA rewrites.

### 2. Node.js Socket.IO Signaling Server (`/`) — Recommended: Render, Fly.io, or Railway

WebSockets require a persistent long-lived Node.js process (avoid serverless functions for Socket.IO).

- **Build Command**: `npm install`
- **Start Command**: `node index.js`
- **Health Check Path**: `/health`
- **Environment Variables**:
  - `NODE_ENV=production`
  - `CLIENT_ORIGINS=https://your-frontend-domain.vercel.app`
  - `MAX_ROOM_PARTICIPANTS=8`
  - `STUN_URLS=stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302`
  - `TURN_URLS=turn:your-turn-host:3478,turns:your-turn-host:5349`
  - `TURN_SECRET=<your-coturn-static-auth-secret>`
- `render.yaml` and `Procfile` are included in the repository root.

### 3. TURN Relay Infrastructure — Recommended: Self-hosted Coturn or Managed TURN

For reliable connections across symmetric NATs and corporate firewalls:
- **Managed**: Metered.ca TURN, Cloudflare Calls TURN, or Twilio Network Traversal.
- **Self-hosted (`coturn` on a small VPS with public IP)**: Enable `use-auth-secret` and `static-auth-secret=<TURN_SECRET>` in `/etc/turnserver.conf`, and set the matching `TURN_SECRET` and `TURN_URLS` on the signaling server. VideoMeet automatically mints short-lived HMAC credentials via `GET /api/ice-servers`.
