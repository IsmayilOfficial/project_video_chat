import React, { useState, useContext } from 'react';
import {
  Close,
  Assignment,
  Link as LinkIcon,
  Mic,
  MicOff,
  Videocam,
  VideocamOff,
  ScreenShare,
  Phone,
  PhoneDisabled,
  Refresh,
} from '@material-ui/icons';
import { SocketContext } from '../Context';
import VideoEffectsControls from './VideoEffectsControls';

const connectionLabel = (state) => {
  if (state === 'connected') return 'Connected';
  if (state === 'reconnecting') return 'Reconnecting…';
  if (state === 'failed') return 'Connection issue';
  if (state === 'calling') return 'Ringing…';
  return 'Connecting…';
};

const Sidebar = ({ children, activeTab, onChangeTab, onClose }) => {
  const {
    me,
    name,
    setName,
    audioEnabled,
    videoEnabled,
    isSharingScreen,
    roomId,
    roomParticipants,
    call,
    callAccepted,
    callEnded,
    directPeerState,
    remoteMediaState,
    callUser,
    leaveCall,
    copyInviteLink,
    copyCallId,
    reconnectRoomPeer,
    audioDevices,
    videoDevices,
    selectedAudioId,
    selectedVideoId,
    switchAudioDevice,
    switchVideoDevice,
  } = useContext(SocketContext);

  const [idToCall, setIdToCall] = useState('');

  const participants = [
    {
      id: 'local',
      name: `${name || 'You'} (You)`,
      audioEnabled,
      videoEnabled,
      isSharingScreen,
      status: 'Local media ready',
    },
    ...(callAccepted && !callEnded
      ? [{
        id: 'direct-remote',
        name: call.name || 'Direct participant',
        audioEnabled: remoteMediaState.audioEnabled,
        videoEnabled: remoteMediaState.videoEnabled,
        isSharingScreen: remoteMediaState.isSharingScreen,
        status: connectionLabel(directPeerState),
      }]
      : []),
    ...roomParticipants.map((p) => ({
      id: p.id,
      name: p.name || 'Participant',
      audioEnabled: p.audioEnabled !== undefined ? p.audioEnabled : true,
      videoEnabled: p.videoEnabled !== undefined ? p.videoEnabled : true,
      isSharingScreen: Boolean(p.isSharingScreen),
      status: connectionLabel(p.connectionState || (p.stream ? 'connected' : 'connecting')),
      rawState: p.connectionState,
      onReconnect: () => reconnectRoomPeer(p.id),
    })),
  ];

  return (
    <aside className="vm-drawer" aria-label="Meeting sidebar">
      <div className="vm-drawer-header">
        <div className="vm-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'participants'}
            className={`vm-tab ${activeTab === 'participants' ? 'vm-tab--active' : ''}`}
            onClick={() => onChangeTab('participants')}
          >
            Participants ({participants.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'details'}
            className={`vm-tab ${activeTab === 'details' ? 'vm-tab--active' : ''}`}
            onClick={() => onChangeTab('details')}
          >
            Details &amp; Call
          </button>
        </div>
        <button
          type="button"
          className="vm-btn vm-btn--ghost vm-btn--icon"
          onClick={onClose}
          aria-label="Close sidebar"
        >
          <Close fontSize="small" />
        </button>
      </div>

      <div className="vm-drawer-body">
        {children}

        {activeTab === 'participants' ? (
          <>
            {roomId && (
              <div className="vm-stack">
                <div className="vm-section-title">Invite others</div>
                <div className="vm-id-box">
                  <span className="vm-id-value">{roomId}</span>
                  <button type="button" className="vm-btn vm-btn--secondary" style={{ minHeight: 32, padding: '4px 10px', fontSize: 12 }} onClick={copyInviteLink}>
                    <LinkIcon style={{ fontSize: 15 }} />
                    <span>Copy link</span>
                  </button>
                </div>
              </div>
            )}

            <div className="vm-participant-list">
              {participants.map((p) => (
                <div key={p.id} className="vm-participant-row">
                  <div className="vm-participant-info">
                    <span className="vm-participant-title">{p.name}</span>
                    <span className="vm-participant-sub">{p.status}</span>
                  </div>
                  <div className="vm-participant-icons">
                    {p.onReconnect && (p.rawState === 'failed' || p.rawState === 'reconnecting') && (
                      <button
                        type="button"
                        className="vm-btn vm-btn--ghost vm-btn--icon"
                        style={{ width: 32, minHeight: 32 }}
                        onClick={p.onReconnect}
                        title="Reconnect peer"
                        aria-label={`Reconnect ${p.name}`}
                      >
                        <Refresh style={{ fontSize: 16 }} />
                      </button>
                    )}
                    {p.isSharingScreen && <ScreenShare style={{ fontSize: 17, color: 'var(--accent)' }} titleAccess="Sharing screen" />}
                    {p.audioEnabled
                      ? <Mic style={{ fontSize: 17 }} titleAccess="Microphone on" />
                      : <MicOff style={{ fontSize: 17, color: 'var(--danger-text)' }} titleAccess="Microphone off" />}
                    {p.videoEnabled
                      ? <Videocam style={{ fontSize: 17 }} titleAccess="Camera on" />
                      : <VideocamOff style={{ fontSize: 17 }} titleAccess="Camera off" />}
                  </div>
                </div>
              ))}
            </div>
          </>
        ) : (
          <>
            <div className="vm-stack">
              <div>
                <label htmlFor="drawer-display-name" className="vm-label">Your display name</label>
                <input
                  id="drawer-display-name"
                  className="vm-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Enter your name"
                  maxLength={60}
                />
              </div>

              {audioDevices.length > 0 && (
                <div>
                  <label htmlFor="drawer-mic-select" className="vm-label">Microphone</label>
                  <select
                    id="drawer-mic-select"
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
              )}

              {videoDevices.length > 0 && (
                <div>
                  <label htmlFor="drawer-cam-select" className="vm-label">Camera</label>
                  <select
                    id="drawer-cam-select"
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
              )}
            </div>

            <div className="vm-panel-section" style={{ marginTop: 4, paddingTop: 18 }}>
              <div className="vm-section-title" style={{ marginBottom: 10 }}>Video effects</div>
              <VideoEffectsControls compact />
            </div>

            <div className="vm-panel-section" style={{ marginTop: 4, paddingTop: 18 }}>
              <div className="vm-section-title">Personal Call ID</div>
              <p className="vm-section-desc">Share this ID for direct one-to-one calls.</p>
              <div className="vm-id-box">
                <span className="vm-id-value">{me || 'Connecting…'}</span>
                <button
                  type="button"
                  className="vm-btn vm-btn--secondary"
                  style={{ minHeight: 32, padding: '4px 10px', fontSize: 12 }}
                  disabled={!me}
                  onClick={copyCallId}
                >
                  <Assignment style={{ fontSize: 15 }} />
                  <span>Copy</span>
                </button>
              </div>
            </div>

            <div className="vm-panel-section" style={{ marginTop: 4, paddingTop: 18 }}>
              <div className="vm-section-title">Direct 1:1 call</div>
              <p className="vm-section-desc">Call another participant directly by ID.</p>
              <form
                className="vm-stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (idToCall.trim()) callUser(idToCall);
                }}
              >
                <input
                  className="vm-input vm-mono"
                  value={idToCall}
                  onChange={(e) => setIdToCall(e.target.value)}
                  placeholder="Paste participant call ID"
                  aria-label="Participant call ID"
                />
                {callAccepted && !callEnded ? (
                  <button type="button" className="vm-btn vm-btn--danger vm-btn--full" onClick={leaveCall}>
                    <PhoneDisabled fontSize="small" />
                    <span>End direct call</span>
                  </button>
                ) : (
                  <button type="submit" className="vm-btn vm-btn--primary vm-btn--full" disabled={!idToCall.trim()}>
                    <Phone fontSize="small" />
                    <span>Call participant</span>
                  </button>
                )}
              </form>
            </div>
          </>
        )}
      </div>
    </aside>
  );
};

export default Sidebar;
