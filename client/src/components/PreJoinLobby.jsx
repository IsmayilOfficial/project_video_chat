import React, { useState, useContext } from 'react';
import {
  Mic,
  MicOff,
  Videocam,
  VideocamOff,
  MeetingRoom,
  ArrowForward,
  Assignment,
  Phone,
  Refresh,
  OpenInNew,
  Close,
} from '@material-ui/icons';
import { SocketContext } from '../Context';
import VideoTile from './VideoTile';
import Notifications from './Notifications';
import VideoEffectsControls from './VideoEffectsControls';
import AudioProcessingControls from './AudioProcessingControls';

const generateRoomCode = () => {
  const token = window.crypto && window.crypto.randomUUID
    ? window.crypto.randomUUID().replace(/-/g, '').slice(0, 12)
    : Math.random().toString(36).slice(2, 12);
  return `meet-${token}`;
};

const PreJoinLobby = () => {
  const {
    me,
    name,
    setName,
    stream,
    previewStream,
    audioEnabled,
    videoEnabled,
    toggleAudio,
    toggleVideo,
    mediaError,
    mediaNotice,
    isEmbedded,
    dismissMediaAlert,
    acquireMedia,
    audioDevices,
    videoDevices,
    selectedAudioId,
    selectedVideoId,
    switchAudioDevice,
    switchVideoDevice,
    roomId,
    joinRoom,
    callUser,
    copyCallId,
    directPeerState,
  } = useContext(SocketContext);

  const [roomInput, setRoomInput] = useState(roomId || '');
  const [idToCall, setIdToCall] = useState('');
  const [requireApproval, setRequireApproval] = useState(false);

  const handleCreateRoom = () => {
    const newId = generateRoomCode();
    setRoomInput(newId);
    joinRoom(newId, { waitingRoomEnabled: requireApproval });
  };

  return (
    <main className="vm-lobby">
      <section className="vm-lobby-stage" aria-label="Camera and microphone setup">
        <div className="vm-lobby-intro">
          <h1 className="vm-lobby-title">Clear face-to-face meetings without setup friction.</h1>
          <p className="vm-lobby-subtitle">
            Check your camera and microphone below, then create an instant room link or start a direct peer-to-peer call.
          </p>
        </div>

        <div style={{ position: 'relative' }}>
          <VideoTile
            id="lobby-preview"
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

        {(mediaError || mediaNotice) && (
          <div className={`vm-alert ${mediaError ? 'vm-alert--error' : 'vm-alert--warning'}`} role="status">
            <span>{mediaError || mediaNotice}</span>
            <div className="vm-row" style={{ flexShrink: 0, flexWrap: 'wrap' }}>
              {isEmbedded && (
                <a
                  href={window.location.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="vm-btn vm-btn--secondary"
                  style={{ minHeight: 32, padding: '4px 10px', fontSize: 12, textDecoration: 'none' }}
                >
                  <OpenInNew style={{ fontSize: 15 }} />
                  <span>Open in new tab</span>
                </a>
              )}
              <button
                type="button"
                className="vm-btn vm-btn--secondary"
                style={{ minHeight: 32, padding: '4px 10px', fontSize: 12 }}
                onClick={() => acquireMedia()}
              >
                <Refresh style={{ fontSize: 15 }} />
                <span>Retry</span>
              </button>
              <button
                type="button"
                className="vm-btn vm-btn--ghost vm-btn--icon"
                style={{ width: 32, minHeight: 32 }}
                onClick={dismissMediaAlert}
                aria-label="Dismiss notice"
              >
                <Close style={{ fontSize: 16 }} />
              </button>
            </div>
          </div>
        )}

        <VideoEffectsControls />

        {(audioDevices.length > 0 || videoDevices.length > 0) && (
          <div className="vm-device-strip">
            <div>
              <label htmlFor="lobby-mic-select" className="vm-label">Microphone</label>
              <select
                id="lobby-mic-select"
                className="vm-select"
                value={selectedAudioId}
                onChange={(e) => switchAudioDevice(e.target.value)}
              >
                {audioDevices.map((device, idx) => (
                  <option key={device.deviceId || idx} value={device.deviceId}>
                    {device.label || `Microphone ${idx + 1}`}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="lobby-cam-select" className="vm-label">Camera</label>
              <select
                id="lobby-cam-select"
                className="vm-select"
                value={selectedVideoId}
                onChange={(e) => switchVideoDevice(e.target.value)}
              >
                {videoDevices.map((device, idx) => (
                  <option key={device.deviceId || idx} value={device.deviceId}>
                    {device.label || `Camera ${idx + 1}`}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        <AudioProcessingControls />
      </section>

      <aside className="vm-panel" aria-label="Start or join a meeting">
        <Notifications />

        <div className="vm-panel-section" style={undefined}>
          <label htmlFor="lobby-name" className="vm-label">Your display name</label>
          <input
            id="lobby-name"
            className="vm-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Alex Rivera"
            maxLength={60}
          />
        </div>

        <div className="vm-panel-section">
          <h2 className="vm-section-title">Meeting room</h2>
          <p className="vm-section-desc">
            Start a new room and share the link, or enter an existing room code to join immediately.
          </p>
          <div className="vm-stack">
            <button type="button" className="vm-btn vm-btn--primary vm-btn--full" onClick={handleCreateRoom}>
              <MeetingRoom fontSize="small" />
              <span>Create instant room</span>
            </button>
            <label className="vm-checkbox-row" htmlFor="lobby-waiting-room-toggle">
              <input
                id="lobby-waiting-room-toggle"
                type="checkbox"
                checked={requireApproval}
                onChange={(e) => setRequireApproval(e.target.checked)}
              />
              <span>Require host approval (Waiting room)</span>
            </label>
            <form
              className="vm-row"
              onSubmit={(e) => {
                e.preventDefault();
                if (roomInput.trim()) joinRoom(roomInput);
              }}
            >
              <input
                className="vm-input vm-mono"
                value={roomInput}
                onChange={(e) => setRoomInput(e.target.value)}
                placeholder="Enter room code"
                aria-label="Room code"
              />
              <button type="submit" className="vm-btn vm-btn--secondary" disabled={!roomInput.trim()}>
                <span>Join</span>
                <ArrowForward fontSize="small" />
              </button>
            </form>
          </div>
        </div>

        <div className="vm-panel-section">
          <h2 className="vm-section-title">Direct 1:1 call</h2>
          <p className="vm-section-desc">
            Share your personal call ID or paste someone else’s ID to call them directly.
          </p>
          <div className="vm-stack">
            <div className="vm-id-box">
              <span className="vm-id-value" title={me || 'Connecting to signaling server'}>
                {me || 'Connecting…'}
              </span>
              <button
                type="button"
                className="vm-btn vm-btn--secondary"
                style={{ minHeight: 32, padding: '4px 10px', fontSize: 12 }}
                disabled={!me}
                onClick={copyCallId}
              >
                <Assignment style={{ fontSize: 15 }} />
                <span>Copy ID</span>
              </button>
            </div>
            <form
              className="vm-row"
              onSubmit={(e) => {
                e.preventDefault();
                if (idToCall.trim()) callUser(idToCall);
              }}
            >
              <input
                className="vm-input vm-mono"
                value={idToCall}
                onChange={(e) => setIdToCall(e.target.value)}
                placeholder="Participant call ID"
                aria-label="Participant call ID"
              />
              <button
                type="submit"
                className="vm-btn vm-btn--secondary"
                disabled={!idToCall.trim() || directPeerState === 'calling'}
              >
                <Phone fontSize="small" />
                <span>{directPeerState === 'calling' ? 'Calling…' : 'Call'}</span>
              </button>
            </form>
          </div>
        </div>
      </aside>
    </main>
  );
};

export default PreJoinLobby;
