<div align="center">

# VideoMeet

**Instant, browser-native peer-to-peer video meetings with studio effects, resilient WebRTC signaling, and zero-friction room links.**

[![Live App](https://img.shields.io/badge/Live_App-isimeet--4298.run.app-2563EB?style=for-the-badge&logo=googlecloud&logoColor=white)](https://isimeet-4298-873273885808.europe-west2.run.app/)
[![Node.js](https://img.shields.io/badge/Node.js-22_LTS-16A34A?style=for-the-badge&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![React](https://img.shields.io/badge/React-17-0EA5E9?style=for-the-badge&logo=react&logoColor=white)](https://reactjs.org/)
[![Socket.IO](https://img.shields.io/badge/Socket.IO-4-0F172A?style=for-the-badge&logo=socketdotio&logoColor=white)](https://socket.io/)
[![Tests](https://img.shields.io/badge/Automated_Tests-9_Passing-16A34A?style=for-the-badge)](#automated-testing--ci)

**[Launch Live App → https://isimeet-4298-873273885808.europe-west2.run.app/](https://isimeet-4298-873273885808.europe-west2.run.app/)**

</div>

---

## Why VideoMeet

VideoMeet delivers the clarity and control of modern enterprise conferencing directly in the browser—no desktop downloads, no account walls, and no server-side media lock-in.

- **Start or join in seconds**: Launch an instant meeting room with a shareable `?room=` invite link, or place a direct 1:1 call using a participant's personal call ID.
- **Built-in virtual background blur & camera presets**: Run `Soft` or `Strong` background blur and `Natural`, `Studio`, `Crisp`, `Mono`, or `Cinema` camera presets directly on the client canvas stream—transmitted live to every participant over WebRTC.
- **Engineered for real-world networks**: Server-managed `/api/ice-servers` configuration supports STUN defaults, static TURN, and RFC 5766 time-limited HMAC ephemeral TURN credentials (`TURN_SECRET`) without exposing secrets in browser code.
- **Resilient media & reconnect lifecycle**: Gracefully falls back from camera + microphone to mic-only, camera-only, or listen-only mode, monitors per-peer ICE connection health, and automatically recovers dropped peer connections.
- **Dark & light studio themes**: Persisted theme switching with spring micro-interactions, responsive desktop/tablet/mobile layouts, spotlight pinning, and screen sharing.

---

## Product Showcase

### Pre-Join Studio & Video Effects
Preview your camera, switch microphones or webcams, dial in virtual background blur (`Off`, `Soft`, `Strong`) and color presets (`Natural`, `Studio`, `Crisp`, `Mono`, `Cinema`), and join by room code or direct call ID.

![VideoMeet Pre-Join Studio](docs/screenshots/lobby-dark.jpg)

### Active Meeting Stage & Participant Drawer
Adaptive multi-participant video grid with automatic spotlight mode for pinned tiles and screen shares, live meeting timer, connection status indicators, in-call **Effects** popover, and slide-over **Participants & Devices** drawer.

![VideoMeet Active Meeting Stage](docs/screenshots/meeting-stage.jpg)

---

## Core Capabilities

| Area | Capabilities |
| --- | --- |
| **Meetings & Calling** | Instant room generator, shareable `?room=` URLs, multi-participant WebRTC mesh, direct 1:1 calls with Answer/Decline alerts |
| **Audio, Video & Screen** | Camera/mic toggles with user-gesture recovery, live device switching, browser screen sharing with automatic camera restoration |
| **Visual Effects** | Real-time 2D canvas `Soft` / `Strong` background blur (with `FaceDetector` portrait tracking when supported) + 5 color filter presets |
| **Network & ICE** | `/api/ice-servers` STUN/TURN endpoint, ephemeral HMAC TURN credential minting, ICE connection state tracking, automatic + manual peer reconnect |
| **Security & Hardening** | Room ID & name sanitization, configurable `MAX_ROOM_PARTICIPANTS`, cross-room signal isolation, per-socket rate limiting, CORS origin allowlist |
| **Observability** | Structured JSON server logs (`timestamp`, `level`, `message`, `meta`) and `/health` telemetry (`uptimeSeconds`, `activeRooms`, `connectedClients`, `iceMode`) |

---

## Architecture

```text
Browser (React 17 SPA — https://isimeet-4298-873273885808.europe-west2.run.app/)
  ├── GET /api/ice-servers ──▶ Express App (/server/app.js)
  │                             └── Mints STUN / ephemeral HMAC TURN credentials
  ├── WebSocket / Socket.IO ─▶ Hardened Signaling (/server/signaling.js)
  │                             └── Room validation, capacity caps, rate limits
  └── WebRTC Media & Screen ─▶ Peer-to-Peer Mesh (Simple-Peer + Canvas Effects)
```

### Repository Structure

```text
.
├── index.js                         # Server entrypoint, HTTP lifecycle & graceful shutdown
├── server/
│   ├── config.js                    # Env validation, CORS allowlist, STUN/TURN builder, JSON logger
│   ├── app.js                       # Express app (/health, /api/ice-servers, security headers, SPA fallback)
│   └── signaling.js                 # Hardened Socket.IO signaling, room isolation & rate limiting
├── client/
│   ├── public/index.html            # Metadata, Plus Jakarta Sans / DM Sans / JetBrains Mono fonts
│   ├── src/
│   │   ├── Context.js               # WebRTC mesh, ICE refresh, device switching, effects & reconnects
│   │   ├── utils/videoEffects.js    # Canvas virtual background blur & preset camera filters
│   │   ├── components/
│   │   │   ├── PreJoinLobby.jsx     # Pre-join studio, device checks, room & direct-call launcher
│   │   │   ├── VideoPlayer.jsx      # Adaptive grid & spotlight/filmstrip stage
│   │   │   ├── VideoTile.jsx        # Participant tile, avatar fallback, pin & reconnect controls
│   │   │   ├── MeetingControls.jsx  # Bottom control bar & anchored video effects popover
│   │   │   ├── VideoEffectsControls.jsx # Shared blur & filter preset controls
│   │   │   ├── Sidebar.jsx          # Participants roster, device switcher & direct 1:1 dialer
│   │   │   └── Notifications.jsx    # Incoming direct call banner (Answer / Decline)
│   │   └── styles.css               # Dark & light theme variables, spring animations & responsive rules
│   ├── .env.example                 # Frontend-only public environment variables
│   └── vercel.json                  # Standalone frontend hosting config
├── tests/
│   ├── server.test.js               # Server API, CORS, ICE/TURN, signaling, isolation & rate-limit tests
│   └── client.test.js               # Client video effects preset & fallback tests
├── docs/screenshots/                # Product UI screenshots
├── render.yaml                      # Persistent Node.js signaling service blueprint
├── Procfile                         # Process entrypoint for PaaS platforms
└── .github/workflows/ci.yml         # CI workflow: lint, automated tests & React production build
```

---

## Local Development

### Prerequisites

- **Node.js 22 LTS** and **npm**
- Modern browser with HTTPS (or `http://localhost:3000`) for camera, microphone, and screen sharing

### 1. Unified Full-Stack Mode (Port 3000)

```bash
cp .env.example .env
npm install
cd client && npm install --legacy-peer-deps && cd ..
npm run dev
```

Open `http://localhost:3000`. The Express server serves both the built React frontend and the `/api/*` + Socket.IO signaling endpoints on port `3000`.

### 2. Split Frontend & Backend Development

```bash
# Terminal 1 — Signaling Server (port 5000)
PORT=5000 npm start

# Terminal 2 — React Dev Server (port 3000)
cd client
cp .env.example .env
# Set REACT_APP_SIGNALING_URL=http://localhost:5000
npm start
```

---

## Automated Testing & CI

Run the full syntax check and automated test suite locally:

```bash
npm run lint
npm test
npm run build
```

Test coverage (`tests/server.test.js` & `tests/client.test.js`) validates:
- Input sanitization for room IDs and display names
- STUN defaults, static TURN, and RFC 5766 HMAC ephemeral TURN credential minting (confirming `TURN_SECRET` is never leaked)
- `GET /health`, `GET /api/ice-servers` (`Cache-Control: no-store`), and JSON `404` for unknown `/api/*` routes
- CORS allowlist enforcement (`CLIENT_ORIGINS`)
- Multi-participant room joins, `MAX_ROOM_PARTICIPANTS` enforcement (`ROOM_FULL`), participant renames, room switching, and cross-room signal isolation
- Live media-state broadcasting (`room-media-state`), disconnect cleanup, and per-socket rate limiting (`RATE_LIMITED`)
- Direct 1:1 call lifecycle (`callUser`, `answerCall`, `endCall`), self-call rejection, and offline target errors
- Client video effects preset definitions (`blur` radii and CSS filters)

GitHub Actions (`.github/workflows/ci.yml`) runs `npm run lint`, `npm test`, and the production `client/` build on every push and pull request.

---

## Environment Configuration

Frontend and backend configurations are strictly isolated so secrets never enter client bundles:

- **Backend (`.env.example`)**: `PORT`, `CLIENT_ORIGINS`, `MAX_ROOM_PARTICIPANTS`, `SIGNAL_RATE_LIMIT`, `STUN_URLS`, `TURN_URLS`, `TURN_SECRET`, `TURN_TTL_SECONDS`, `TURN_USERNAME`, `TURN_PASSWORD`, `LOG_LEVEL`.
- **Frontend (`client/.env.example`)**: `REACT_APP_SIGNALING_URL`, `REACT_APP_ICE_SERVERS_URL`.

---

## Production Cloud Deployment

VideoMeet is live at **[https://isimeet-4298-873273885808.europe-west2.run.app/](https://isimeet-4298-873273885808.europe-west2.run.app/)** and also ships with ready-to-deploy blueprints for split infrastructure:

1. **React Frontend (`client/`) — Vercel / Cloudflare Pages / Netlify**
   - Root directory: `client` · Build command: `npm run build` · Output: `build`
   - Set `REACT_APP_SIGNALING_URL` to your signaling server URL (`client/vercel.json` handles SPA routing).
2. **Signaling Server (`/`) — Cloud Run / Render / Fly.io / Railway**
   - Start command: `node index.js` · Health check: `GET /health`
   - Set `CLIENT_ORIGINS` to your production frontend origin(s), plus `TURN_URLS` and `TURN_SECRET` (`render.yaml` and `Procfile` included).
3. **TURN Relay — Self-hosted `coturn` or Managed TURN (Metered.ca / Cloudflare Calls / Twilio)**
   - Configure `use-auth-secret` + `static-auth-secret` in `coturn` matching `TURN_SECRET` so VideoMeet automatically issues short-lived TURN credentials via `/api/ice-servers`.
