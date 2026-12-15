# VideoMeet client

This directory contains the React 17 frontend for VideoMeet.

## Development

From this directory, install dependencies and start the development server:

```bash
npm install
cp .env.example .env
npm start
```

The app runs at http://localhost:3000. The environment file should point to the Socket.IO signaling server:

```env
REACT_APP_SIGNALING_URL=http://localhost:5000
```

For production, set REACT_APP_SIGNALING_URL to the deployed signaling server URL before building the client.

See the repository root README for full-stack setup, architecture, and deployment notes.
