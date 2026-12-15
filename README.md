# VideoMeet

A lightweight real-time video calling app built with React, WebRTC, Socket.IO, and Simple-Peer. VideoMeet keeps the original peer-to-peer calling flow while giving the app a cleaner, responsive meeting-room interface.

## Features
- Peer-to-peer audio and video calls powered by WebRTC.
- Socket.IO signaling for discovering and connecting participants.
- Personal call ID that can be copied and shared.
- Incoming call notifications and one-click answering.
- In-call microphone and camera toggles.
- Browser-native screen sharing during direct calls and room meetings.
- Shareable room links with multi-participant mesh video rooms.
- Responsive meeting interface for desktop and mobile.
- Separate React client and Node.js signaling server.
- GitHub Actions checks for server syntax and a React production build.

## Project structure
- client/ — React application and UI components
- client/src/Context.js — Socket.IO and WebRTC call state
- index.js — Express and Socket.IO signaling server
- Procfile — deployment process definition

## Requirements
- Node.js 22 LTS and npm
- A modern browser with camera and microphone permissions
- HTTPS in deployed environments (camera and microphone require a secure context)

## Run locally

Start the signaling server from the repository root:
```bash
cp .env.example .env
npm install
npm run dev
```

In a second terminal, start the React client:
```bash
cd client
npm install
npm start
```

The client runs at http://localhost:3000 and the signaling server listens on port 5000.

Copy client/.env.example to client/.env and set REACT_APP_SIGNALING_URL=http://localhost:5000 for local development. For deployment, set REACT_APP_SIGNALING_URL to your server URL and configure CLIENT_ORIGINS on the server with a comma-separated list of allowed frontend origins (for example, https://your-app.example.com). Do not use a wildcard origin in production.

## Make a call
1. Open the app in two or more browser sessions.
2. Create a room or enter an existing room name. Share the room invite URL with participants.
3. Allow camera and microphone access.
4. Enter a display name. Room participants will connect automatically.
5. Use **Share your screen** to present your screen; stop sharing from the same control.

For a private one-to-one call without a room, use your personal call ID and the direct-call controls.

## Architecture notes
- Room meetings use a peer-to-peer mesh: each participant establishes a separate WebRTC connection with the other participants. Bandwidth and CPU usage grow as the room gets larger; this is best suited to small groups.
- Room links act as bearer invitations: anyone who has the link can join. Use the generated random room IDs for private meetings and do not treat room names as authentication.
- The signaling server coordinates connection setup; media is exchanged peer-to-peer. The server exposes /health for deployment health checks and scopes call-ended notifications to the paired participant.
- Do not expose a production signaling server with unrestricted origins. Configure allowed client origins before public deployment.

## Technology
| Layer | Technology |
| --- | --- |
| Client | React 17, Material-UI 4 |
| Media | WebRTC, Simple-Peer |
| Signaling | Socket.IO 4 |
| Server | Node.js, Express |

## Roadmap
- [x] Environment-based signaling URL and CORS configuration
- [x] Robust media permission and connection error states
- [x] Call lifecycle cleanup without page reloads
- [x] Microphone and camera controls
- [x] Screen sharing
- [x] Room links and small-group mesh calls
- [x] GitHub Actions build and server syntax workflow

## License
See the repository license and dependency notices before redistribution.
