import React, { useContext } from 'react';
import { Link as LinkIcon, Refresh, OpenInNew, Close, ScreenShare, StopScreenShare, CallSplit, ExitToApp, Announcement } from '@material-ui/icons';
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
    stopScreenShare,
    pinnedId,
    setPinnedId,
    reconnectRoomPeer,
    copyInviteLink,
    acquireMedia,
    me,
    reactions,
    handQueue,
    activeSpeakerId,
    breakoutState,
    activeBreakoutRoom,
    breakoutAnnouncement,
    isRoomHost,
    joinBreakoutRoom,
    returnToMainRoom,
    closeAllBreakoutRooms,
    dismissBreakoutAnnouncement,
  } = useContext(SocketContext);

  const assignedBreakoutRoom = breakoutState?.active
    ? breakoutState.rooms.find((r) => r.assignedIds.includes(me))
    : null;
  const hostName = breakoutState?.participants?.find((p) => p.id === breakoutState?.hostId)?.name || 'Host';

  const tiles = [];

  const getTileReactions = (tileId) => {
    if (!reactions || reactions.length === 0) return [];
    if (tileId === 'local') return reactions.filter((r) => r.senderId === me);
    if (tileId === 'direct-remote') return reactions.filter((r) => r.senderId !== me);
    return reactions.filter((r) => r.senderId === tileId);
  };

  const getTileHandInfo = (tileId) => {
    if (!handQueue || handQueue.length === 0) {
      return { handRaised: false, handQueuePosition: null };
    }
    const idx = tileId === 'local'
      ? handQueue.findIndex((entry) => entry.id === me)
      : (tileId === 'direct-remote'
        ? handQueue.findIndex((entry) => entry.id !== me)
        : handQueue.findIndex((entry) => entry.id === tileId));
    if (idx === -1) return { handRaised: false, handQueuePosition: null };
    return { handRaised: true, handQueuePosition: idx + 1 };
  };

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
    isSpeaking: activeSpeakerId === 'local' && audioEnabled,
    reactions: getTileReactions('local'),
    ...getTileHandInfo('local'),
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
      isSpeaking: activeSpeakerId === 'direct-remote' && remoteMediaState.audioEnabled,
      reactions: getTileReactions('direct-remote'),
      ...getTileHandInfo('direct-remote'),
    });
  }

  roomParticipants.forEach((participant) => {
    const pAudio = participant.audioEnabled !== undefined ? participant.audioEnabled : true;
    tiles.push({
      id: participant.id,
      label: participant.name || 'Participant',
      stream: participant.stream || null,
      muted: false,
      mirrored: false,
      audioEnabled: pAudio,
      videoEnabled: participant.videoEnabled !== undefined ? participant.videoEnabled : true,
      isSharingScreen: Boolean(participant.isSharingScreen),
      connectionState: participant.connectionState || (participant.stream ? 'connected' : 'connecting'),
      isSpeaking: activeSpeakerId === participant.id && pAudio,
      onReconnect: () => reconnectRoomPeer(participant.id),
      reactions: getTileReactions(participant.id),
      ...getTileHandInfo(participant.id),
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
    <section className="vm-stage" aria-label="Meeting video stage">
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

      {isSharingScreen && (
        <div className="vm-alert vm-alert--info" role="status">
          <div className="vm-row" style={{ gap: 8 }}>
            <ScreenShare fontSize="small" style={{ color: 'var(--accent)', flexShrink: 0 }} />
            <span>You are sharing your screen with everyone in this meeting.</span>
          </div>
          <button
            type="button"
            className="vm-btn vm-btn--danger"
            style={{ minHeight: 32, padding: '4px 12px', fontSize: 12 }}
            onClick={stopScreenShare}
          >
            <StopScreenShare style={{ fontSize: 15 }} />
            <span>Stop sharing</span>
          </button>
        </div>
      )}

      {activeBreakoutRoom && (
        <div className="vm-alert vm-alert--info" role="status">
          <div className="vm-row" style={{ gap: 8 }}>
            <CallSplit fontSize="small" style={{ color: 'var(--accent)', flexShrink: 0 }} />
            <span>
              <strong>{activeBreakoutRoom.label}</strong>
              <span aria-hidden="true"> · </span>
              <span>Host: {isRoomHost ? 'You' : hostName}</span>
            </span>
          </div>
          <div className="vm-row" style={{ flexShrink: 0, flexWrap: 'wrap' }}>
            {(isRoomHost || breakoutState?.allowSelfSwitch) && (
              <button
                type="button"
                className="vm-btn vm-btn--secondary"
                style={{ minHeight: 32, padding: '4px 12px', fontSize: 12 }}
                onClick={returnToMainRoom}
              >
                <ExitToApp style={{ fontSize: 15 }} />
                <span>Return to main room</span>
              </button>
            )}
            {isRoomHost && (
              <button
                type="button"
                className="vm-btn vm-btn--danger"
                style={{ minHeight: 32, padding: '4px 12px', fontSize: 12 }}
                onClick={closeAllBreakoutRooms}
              >
                <Close style={{ fontSize: 15 }} />
                <span>Close all rooms</span>
              </button>
            )}
          </div>
        </div>
      )}

      {!activeBreakoutRoom && breakoutState?.active && (
        <div className="vm-alert vm-alert--info" role="status">
          <div className="vm-row" style={{ gap: 8 }}>
            <CallSplit fontSize="small" style={{ color: 'var(--accent)', flexShrink: 0 }} />
            <span>
              Breakout rooms are open · You are in the main room
            </span>
          </div>
          <div className="vm-row" style={{ flexShrink: 0, flexWrap: 'wrap' }}>
            {!isRoomHost && assignedBreakoutRoom && (
              <button
                type="button"
                className="vm-btn vm-btn--primary"
                style={{ minHeight: 32, padding: '4px 12px', fontSize: 12 }}
                onClick={() => joinBreakoutRoom(assignedBreakoutRoom.id)}
              >
                <span>Join {assignedBreakoutRoom.label}</span>
              </button>
            )}
            {isRoomHost && (
              <button
                type="button"
                className="vm-btn vm-btn--danger"
                style={{ minHeight: 32, padding: '4px 12px', fontSize: 12 }}
                onClick={closeAllBreakoutRooms}
              >
                <Close style={{ fontSize: 15 }} />
                <span>Bring everyone back</span>
              </button>
            )}
          </div>
        </div>
      )}

      {breakoutAnnouncement && (
        <div className="vm-alert vm-alert--warning" role="status" style={{ alignItems: 'center' }}>
          <div className="vm-row" style={{ gap: 8 }}>
            <Announcement fontSize="small" style={{ flexShrink: 0 }} />
            <span>
              <strong>{breakoutAnnouncement.senderName}:</strong> {breakoutAnnouncement.text}
            </span>
          </div>
          <button
            type="button"
            className="vm-btn vm-btn--ghost vm-btn--icon"
            style={{ width: 32, minHeight: 32 }}
            onClick={dismissBreakoutAnnouncement}
            aria-label="Dismiss host announcement"
          >
            <Close style={{ fontSize: 16 }} />
          </button>
        </div>
      )}

      {spotlightTile ? (
        <div className="vm-spotlight-layout">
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
        </div>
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
                  {activeBreakoutRoom
                    ? `Waiting for participants in ${activeBreakoutRoom.label}`
                    : (breakoutState?.active
                      ? 'Participants are in breakout rooms'
                      : (joinedRoom ? 'Waiting for others to join this room' : `Joining room ${roomId}…`))}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  {activeBreakoutRoom
                    ? 'Chat, video, and reactions in this sub-room stay isolated from other breakout rooms.'
                    : 'Share the invite link so participants connect automatically over peer-to-peer WebRTC.'}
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
