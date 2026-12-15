import React, { useContext, useState, useEffect, useRef } from 'react';
import {
  Mic,
  MicOff,
  Videocam,
  VideocamOff,
  BlurOn,
  Close,
  ScreenShare,
  StopScreenShare,
  Link as LinkIcon,
  People,
  Settings,
  CallEnd,
} from '@material-ui/icons';
import { SocketContext } from '../Context';
import VideoEffectsControls from './VideoEffectsControls';

const MeetingControls = ({
  drawerTab,
  onToggleDrawerTab,
  onLeave,
  participantCount,
}) => {
  const {
    stream,
    audioEnabled,
    videoEnabled,
    toggleAudio,
    toggleVideo,
    backgroundBlur,
    videoFilter,
    isSharingScreen,
    startScreenShare,
    stopScreenShare,
    roomId,
    copyInviteLink,
    turnEnabled,
  } = useContext(SocketContext);

  const [effectsOpen, setEffectsOpen] = useState(false);
  const popoverWrapRef = useRef(null);

  const hasActiveEffect = backgroundBlur !== 'off' || videoFilter !== 'none';

  useEffect(() => {
    if (!effectsOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setEffectsOpen(false);
    };
    const handlePointerDown = (event) => {
      if (popoverWrapRef.current && !popoverWrapRef.current.contains(event.target)) {
        setEffectsOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [effectsOpen]);

  return (
    <footer className="vm-controls-bar" aria-label="Meeting controls">
      <div className="vm-controls-meta" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
        <span>{turnEnabled ? 'STUN + TURN relay active' : 'Peer-to-peer STUN'}</span>
      </div>

      <div className="vm-controls-group">
        <button
          type="button"
          className={`vm-ctrl-btn ${!audioEnabled ? 'vm-ctrl-btn--off' : ''}`}
          onClick={toggleAudio}
          aria-pressed={!audioEnabled}
          aria-label={audioEnabled ? 'Mute microphone' : (stream ? 'Unmute microphone' : 'Enable microphone')}
        >
          {audioEnabled ? <Mic fontSize="small" /> : <MicOff fontSize="small" />}
          <span className="vm-ctrl-label">{audioEnabled ? 'Mute' : (stream ? 'Unmute' : 'Enable mic')}</span>
        </button>

        <button
          type="button"
          className={`vm-ctrl-btn ${!videoEnabled ? 'vm-ctrl-btn--off' : ''}`}
          onClick={toggleVideo}
          aria-pressed={!videoEnabled}
          aria-label={videoEnabled ? 'Turn off camera' : (stream ? 'Turn on camera' : 'Enable camera')}
        >
          {videoEnabled ? <Videocam fontSize="small" /> : <VideocamOff fontSize="small" />}
          <span className="vm-ctrl-label">{videoEnabled ? 'Stop video' : (stream ? 'Start video' : 'Enable cam')}</span>
        </button>

        <div className="vm-effects-popover-wrap" ref={popoverWrapRef}>
          {effectsOpen && (
            <div className="vm-effects-popover" role="dialog" aria-label="Background blur and camera filters">
              <div className="vm-effects-popover-head">
                <span className="vm-section-title" style={{ margin: 0 }}>Video effects</span>
                <button
                  type="button"
                  className="vm-btn vm-btn--ghost vm-btn--icon"
                  style={{ width: 32, minHeight: 32 }}
                  onClick={() => setEffectsOpen(false)}
                  aria-label="Close video effects"
                >
                  <Close style={{ fontSize: 16 }} />
                </button>
              </div>
              <VideoEffectsControls compact />
            </div>
          )}
          <button
            type="button"
            className={`vm-ctrl-btn ${effectsOpen || hasActiveEffect ? 'vm-ctrl-btn--active' : ''}`}
            onClick={() => setEffectsOpen((prev) => !prev)}
            aria-expanded={effectsOpen}
            aria-label="Background blur and filters"
          >
            <BlurOn fontSize="small" />
            <span className="vm-ctrl-label">Effects</span>
          </button>
        </div>

        <button
          type="button"
          className={`vm-ctrl-btn ${isSharingScreen ? 'vm-ctrl-btn--active' : ''}`}
          onClick={isSharingScreen ? stopScreenShare : startScreenShare}
          aria-pressed={isSharingScreen}
          aria-label={isSharingScreen ? 'Stop screen sharing' : 'Share your screen'}
        >
          {isSharingScreen ? <StopScreenShare fontSize="small" /> : <ScreenShare fontSize="small" />}
          <span className="vm-ctrl-label">{isSharingScreen ? 'Stop share' : 'Share screen'}</span>
        </button>

        {roomId && (
          <button
            type="button"
            className="vm-ctrl-btn"
            onClick={copyInviteLink}
            aria-label="Copy room invite link"
          >
            <LinkIcon fontSize="small" />
            <span className="vm-ctrl-label">Copy invite</span>
          </button>
        )}

        <button
          type="button"
          className={`vm-ctrl-btn ${drawerTab === 'participants' ? 'vm-ctrl-btn--active' : ''}`}
          onClick={() => onToggleDrawerTab('participants')}
          aria-pressed={drawerTab === 'participants'}
          aria-label="Toggle participants panel"
        >
          <People fontSize="small" />
          <span className="vm-ctrl-label vm-tabular">People ({participantCount})</span>
        </button>

        <button
          type="button"
          className={`vm-ctrl-btn ${drawerTab === 'details' ? 'vm-ctrl-btn--active' : ''}`}
          onClick={() => onToggleDrawerTab('details')}
          aria-pressed={drawerTab === 'details'}
          aria-label="Toggle meeting details and devices"
        >
          <Settings fontSize="small" />
          <span className="vm-ctrl-label">Devices</span>
        </button>
      </div>

      <button
        type="button"
        className="vm-ctrl-btn vm-ctrl-btn--leave"
        onClick={onLeave}
        aria-label={roomId ? 'Leave meeting room' : 'End direct call'}
      >
        <CallEnd fontSize="small" />
        <span>{roomId ? 'Leave' : 'End call'}</span>
      </button>
    </footer>
  );
};

export default MeetingControls;
