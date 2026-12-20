import React, { useContext } from 'react';
import {
  Mic,
  MicOff,
  Videocam,
  VideocamOff,
  Security,
  ExitToApp,
} from '@material-ui/icons';
import { SocketContext } from '../Context';
import VideoTile from './VideoTile';

const WaitingRoomView = () => {
  const {
    name,
    stream,
    previewStream,
    audioEnabled,
    videoEnabled,
    toggleAudio,
    toggleVideo,
    waitingRoomState,
    leaveRoom,
    mediaError,
  } = useContext(SocketContext);

  const targetRoomId = waitingRoomState?.roomId || '';
  const hostName = waitingRoomState?.hostName || 'the host';

  return (
    <main className="vm-waiting-screen" aria-label="Meeting waiting room">
      <div className="vm-waiting-grid">
        <section className="vm-lobby-stage" aria-label="Camera and microphone preview">
          <div style={{ position: 'relative' }}>
            <VideoTile
              id="waiting-preview"
              label={name || 'You'}
              stream={previewStream}
              muted
              mirrored
              audioEnabled={audioEnabled}
              videoEnabled={videoEnabled}
              connectionState="connected"
            />
            <div className="vm-preview-controls">
              <button
                type="button"
                className={`vm-ctrl-btn ${!audioEnabled ? 'vm-ctrl-btn--off' : ''}`}
                onClick={toggleAudio}
                aria-label={audioEnabled ? 'Mute microphone' : (stream ? 'Unmute microphone' : 'Enable microphone')}
              >
                {audioEnabled ? <Mic fontSize="small" /> : <MicOff fontSize="small" />}
                <span>{audioEnabled ? 'Mic on' : (stream ? 'Mic off' : 'Enable mic')}</span>
              </button>
              <button
                type="button"
                className={`vm-ctrl-btn ${!videoEnabled ? 'vm-ctrl-btn--off' : ''}`}
                onClick={toggleVideo}
                aria-label={videoEnabled ? 'Turn off camera' : (stream ? 'Turn on camera' : 'Enable camera')}
              >
                {videoEnabled ? <Videocam fontSize="small" /> : <VideocamOff fontSize="small" />}
                <span>{videoEnabled ? 'Cam on' : (stream ? 'Cam off' : 'Enable cam')}</span>
              </button>
            </div>
          </div>
        </section>

        <section className="vm-panel vm-waiting-card" aria-live="polite">
          <div className="vm-waiting-badge">
            <Security fontSize="small" style={{ color: 'var(--accent)' }} />
            <span>Waiting room</span>
          </div>
          <h1 className="vm-waiting-title">Waiting for {hostName} to let you in…</h1>
          <p className="vm-section-desc" style={{ marginBottom: 16 }}>
            Room <span className="vm-mono" style={{ color: 'var(--text-primary)' }}>{targetRoomId}</span> requires host approval before joining. You will enter automatically once admitted.
          </p>
          {mediaError && (
            <div className="vm-alert vm-alert--error" role="status" style={{ marginBottom: 14 }}>
              <span>{mediaError}</span>
            </div>
          )}
          <button
            type="button"
            className="vm-btn vm-btn--secondary vm-btn--full"
            onClick={leaveRoom}
          >
            <ExitToApp fontSize="small" />
            <span>Leave waiting room</span>
          </button>
        </section>
      </div>
    </main>
  );
};

export default WaitingRoomView;
