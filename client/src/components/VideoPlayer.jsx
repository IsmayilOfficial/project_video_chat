import React, { useContext } from 'react';
import { Link as LinkIcon, Refresh, OpenInNew, Close } from '@material-ui/icons';
import { SocketContext } from '../Context';
import VideoTile from './VideoTile';

const VideoPlayer = () => {
  const {
    name,
    callAccepted,
    callEnded,
    directPeerState,
    remoteMediaState,
    previewStream,
    remoteStream,
    roomParticipants,
    roomId,
    joinedRoom,
    call,
    mediaError,
    mediaNotice,
    isEmbedded,
    dismissMediaAlert,
    audioEnabled,
    videoEnabled,
    isSharingScreen,
    pinnedId,
    setPinnedId,
    reconnectRoomPeer,
    copyInviteLink,
    acquireMedia,
  } = useContext(SocketContext);

  const tiles = [];

  tiles.push({
    id: 'local',
    label: `${name || 'You'} · You`,
    stream: previewStream,
    muted: true,
    mirrored: true,
    audioEnabled,
    videoEnabled,
    isSharingScreen,
    connectionState: 'connected',
  });

  if ((callAccepted || directPeerState === 'calling' || directPeerState === 'connecting') && !callEnded) {
    tiles.push({
      id: 'direct-remote',
      label: call.name || 'Participant',
      stream: remoteStream,
      muted: false,
      mirrored: false,
      audioEnabled: remoteMediaState.audioEnabled,
      videoEnabled: remoteMediaState.videoEnabled,
      isSharingScreen: remoteMediaState.isSharingScreen,
      connectionState: remoteStream ? 'connected' : (directPeerState === 'idle' ? 'connecting' : directPeerState),
    });
  }

  roomParticipants.forEach((participant) => {
    tiles.push({
      id: participant.id,
      label: participant.name || 'Participant',
      stream: participant.stream || null,
      muted: false,
      mirrored: false,
      audioEnabled: participant.audioEnabled !== undefined ? participant.audioEnabled : true,
      videoEnabled: participant.videoEnabled !== undefined ? participant.videoEnabled : true,
      isSharingScreen: Boolean(participant.isSharingScreen),
      connectionState: participant.connectionState || (participant.stream ? 'connected' : 'connecting'),
      onReconnect: () => reconnectRoomPeer(participant.id),
    });
  });

  const handleTogglePin = (tileId) => {
    setPinnedId((current) => (current === tileId ? null : tileId));
  };

  const activePinId = pinnedId
    || (tiles.find((t) => t.id !== 'local' && t.isSharingScreen)?.id)
    || null;
  const spotlightTile = activePinId ? tiles.find((t) => t.id === activePinId) : null;
  const otherTiles = spotlightTile ? tiles.filter((t) => t.id !== spotlightTile.id) : [];

  const gridClass = tiles.length === 1
    ? 'vm-video-grid vm-video-grid--single'
    : (tiles.length === 2 ? 'vm-video-grid vm-video-grid--duo' : 'vm-video-grid');

  return (
    <section className={`vm-stage ${spotlightTile ? 'vm-stage--spotlight' : ''}`} aria-label="Meeting video stage">
      {(mediaError || mediaNotice) && !spotlightTile && (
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
            <button type="button" className="vm-btn vm-btn--secondary" style={{ minHeight: 32, padding: '4px 10px', fontSize: 12 }} onClick={() => acquireMedia()}>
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

      {spotlightTile ? (
        <>
          <div className="vm-spotlight-main">
            <VideoTile
              {...spotlightTile}
              isPinned
              onTogglePin={handleTogglePin}
            />
          </div>
          {otherTiles.length > 0 && (
            <div className="vm-spotlight-strip">
              {otherTiles.map((tile) => (
                <VideoTile
                  key={tile.id}
                  {...tile}
                  isPinned={false}
                  onTogglePin={handleTogglePin}
                />
              ))}
            </div>
          )}
        </>
      ) : (
        <>
          <div className={gridClass}>
            {tiles.map((tile) => (
              <VideoTile
                key={tile.id}
                {...tile}
                isPinned={false}
                onTogglePin={tiles.length > 1 ? handleTogglePin : undefined}
              />
            ))}
          </div>

          {roomId && roomParticipants.length === 0 && (
            <div className="vm-alert" style={{ maxWidth: 860, width: '100%', margin: '0 auto', alignItems: 'center', background: 'var(--bg-surface)' }}>
              <div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>
                  {joinedRoom ? 'Waiting for others to join this room' : `Joining room ${roomId}…`}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  Share the invite link so participants connect automatically over peer-to-peer WebRTC.
                </div>
              </div>
              <button type="button" className="vm-btn vm-btn--secondary" onClick={copyInviteLink}>
                <LinkIcon fontSize="small" />
                <span>Copy invite link</span>
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
};

export default VideoPlayer;
