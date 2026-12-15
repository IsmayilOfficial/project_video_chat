# VideoMeet client

React 17 frontend for VideoMeet.

## Development

From this directory:

```bash
npm install
cp .env.example .env
npm start
```

The app runs at http://localhost:3000. Set the signaling server URL in `.env`:

```env
REACT_APP_SIGNALING_URL=http://localhost:5000
```

## Meeting features

- Create or join a room by name.
- Share the room URL; invitees join the same meeting.
- Peer-to-peer video tiles for each room participant.
- Microphone and camera toggles.
- Browser screen sharing, with automatic restoration of the camera when sharing stops.
- Existing direct calls by personal call ID remain available.

Room calls use a peer-to-peer mesh. Keep rooms small because each participant sends a separate media stream to every other participant.

See the root README for full-stack setup, signaling configuration, and deployment notes.
