import React, { useEffect, useRef } from 'react';
import {
  MicOff,
  VideocamOff,
  ScreenShare,
  Refresh,
  Fullscreen,
  FullscreenExit,
  GraphicEq,
} from '@material-ui/icons';
import HandRaiseIcon from './HandRaiseIcon';

const getInitials = (label) => {
  const cleaned = (label || 'G').trim();
  if (!cleaned) return 'G';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
};

const VideoTile = ({
  id,
  label,
  stream,
  muted = false,
  mirrored = false,
  audioEnabled = true,
  videoEnabled = true,
  isSharingScreen = false,
  connectionState = 'connected',
  isPinned = false,
  onTogglePin,
  onReconnect,
  reactions = [],
  handRaised = false,
  handQueuePosition = null,
  isSpeaking = false,
}) => {
  const videoRef = useRef(null);

  useEffect(() => {
    const el = videoRef.current;
    if (el && stream && el.srcObject !== stream) {
      el.srcObject = stream;
    }
  }, [stream, videoEnabled, isSharingScreen]);

  const hasLiveVideoTrack = Boolean(
    stream
    && stream.getVideoTracks
    && stream.getVideoTracks().some((t) => t.readyState === 'live'),
  );
  const showVideo = Boolean(stream && hasLiveVideoTrack && (videoEnabled || isSharingScreen));

  return (
    <article
      className={`vm-tile ${isPinned ? 'vm-tile--pinned' : ''} ${handRaised ? 'vm-tile--hand-raised' : ''} ${isSpeaking ? 'vm-tile--speaking' : ''}`}
      aria-label={`${label}${isSpeaking ? ', speaking' : ''}${handRaised ? ', hand raised' : ''} video tile`}
    >
      {showVideo ? (
        <video
          ref={videoRef}
          playsInline
          autoPlay
          muted={muted}
          className={`vm-tile-video ${mirrored && !isSharingScreen ? 'vm-preview-video--mirrored' : ''} ${isSharingScreen ? 'vm-tile-video--contain' : ''}`}
        />
      ) : (
        <div className="vm-tile-avatar">
          <div className="vm-avatar-circle">{getInitials(label)}</div>
          <span style={{ fontSize: 13, color: '#94a3b8' }}>
            {!stream && connectionState === 'connecting' ? 'Connecting media…' : 'Camera off'}
          </span>
        </div>
      )}

      {reactions.length > 0 && (
        <div className="vm-tile-reactions" aria-hidden="true">
          {reactions.map((item) => (
            <span
              key={item.id}
              className="vm-floating-reaction"
              style={{
                left: `${item.laneOffset}%`,
                '--vm-drift': `${item.driftPx}px`,
              }}
            >
              {item.emoji}
            </span>
          ))}
        </div>
      )}

      {handRaised && (
        <div
          className="vm-tile-hand-badge"
          role="status"
          aria-label={handQueuePosition ? `Hand raised, number ${handQueuePosition} in queue` : 'Hand raised'}
        >
          <HandRaiseIcon size={15} />
          <span className="vm-tabular">
            {handQueuePosition ? `#${handQueuePosition} · Hand raised` : 'Hand raised'}
          </span>
        </div>
      )}

      <div className="vm-tile-top">
        {onReconnect && (connectionState === 'failed' || connectionState === 'reconnecting') && (
          <button
            type="button"
            className="vm-tile-action"
            onClick={onReconnect}
            title="Reconnect peer"
            aria-label={`Reconnect ${label}`}
          >
            <Refresh fontSize="small" />
          </button>
        )}
        {onTogglePin && (
          <button
            type="button"
            className="vm-tile-action"
            onClick={() => onTogglePin(id)}
            title={isPinned ? 'Unpin tile' : 'Pin tile to spotlight'}
            aria-label={isPinned ? `Unpin ${label}` : `Pin ${label}`}
          >
            {isPinned ? <FullscreenExit fontSize="small" /> : <Fullscreen fontSize="small" />}
          </button>
        )}
      </div>

      <div className="vm-tile-scrim">
        <div className="vm-tile-name">
          <span className="vm-tile-name-text">{label}</span>
          {isSharingScreen && (
            <span className="vm-tile-indicators" title="Sharing screen">
              <ScreenShare style={{ fontSize: 15 }} />
              <span>Screen</span>
            </span>
          )}
        </div>
        <div className="vm-tile-indicators">
          {connectionState === 'connecting' && <span>Connecting…</span>}
          {connectionState === 'reconnecting' && <span className="vm-state-warn">Reconnecting…</span>}
          {connectionState === 'failed' && <span className="vm-state-error">Connection failed</span>}
          {isSpeaking && audioEnabled && (
            <span
              className="vm-tile-speaking-badge"
              title="Speaking"
              aria-label="Speaking"
            >
              <GraphicEq style={{ fontSize: 16 }} />
            </span>
          )}
          {!audioEnabled && (
            <span title="Microphone muted" aria-label="Microphone muted" style={{ display: 'inline-flex', alignItems: 'center', color: '#f87171' }}>
              <MicOff style={{ fontSize: 16 }} />
            </span>
          )}
          {!videoEnabled && !isSharingScreen && (
            <span title="Camera off" aria-label="Camera off" style={{ display: 'inline-flex', alignItems: 'center', color: '#cbd5e1' }}>
              <VideocamOff style={{ fontSize: 16 }} />
            </span>
          )}
        </div>
      </div>
    </article>
  );
};

export default VideoTile;
