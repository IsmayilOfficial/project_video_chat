import React, { useState, useContext, useEffect, useRef } from 'react';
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
  Send,
  FiberManualRecord,
  Stop,
  SaveAlt,
  Lock,
  LockOpen,
  Security,
  Check,
  Block,
} from '@material-ui/icons';
import { SocketContext } from '../Context';
import VideoEffectsControls from './VideoEffectsControls';
import AudioProcessingControls from './AudioProcessingControls';
import BreakoutRoomsPanel from './BreakoutRoomsPanel';
import EngagePanel from './EngagePanel';
import HandRaiseIcon from './HandRaiseIcon';
import { formatRecordingDuration, formatFileSize } from '../utils/meetingRecorder';

const connectionLabel = (state) => {
  if (state === 'connected') return 'Connected';
  if (state === 'reconnecting') return 'Reconnecting…';
  if (state === 'failed') return 'Connection issue';
  if (state === 'calling') return 'Ringing…';
  return 'Connecting…';
};

const formatMessageTime = (isoString) => {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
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
    mainRoomId,
    breakoutState,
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
    chatMessages,
    unreadChatCount,
    sendChatMessage,
    markChatRead,
    isRecording,
    recordingSupported,
    recordings,
    startRecording,
    stopRecording,
    deleteRecording,
    handQueue,
    isRoomHost,
    lowerParticipantHand,
    lowerAllHands,
    markHandsRead,
    roomSecurity,
    polls,
    updateRoomSecurity,
    admitWaitingParticipant,
    admitAllWaiting,
    denyWaitingParticipant,
    muteParticipant,
    muteAllParticipants,
    removeParticipant,
  } = useContext(SocketContext);

  const [idToCall, setIdToCall] = useState('');
  const [chatDraft, setChatDraft] = useState('');
  const chatEndRef = useRef(null);

  useEffect(() => {
    if (activeTab === 'chat') {
      markChatRead();
      if (chatEndRef.current && typeof chatEndRef.current.scrollIntoView === 'function') {
        chatEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
      }
    } else if (activeTab === 'participants') {
      markHandsRead();
    }
  }, [activeTab, chatMessages.length, handQueue.length, markChatRead, markHandsRead]);

  const handleSendChat = (event) => {
    event.preventDefault();
    if (sendChatMessage(chatDraft)) {
      setChatDraft('');
    }
  };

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

  const waitingList = roomSecurity?.waitingList || [];
  const openPollsCount = (polls || []).filter((poll) => !poll.closed).length;
  const hostId = roomSecurity?.hostId || breakoutState?.hostId || null;

  return (
    <aside className="vm-drawer" aria-label="Meeting sidebar">
      <div className="vm-drawer-header">
        <div className="vm-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'chat'}
            className={`vm-tab ${activeTab === 'chat' ? 'vm-tab--active' : ''}`}
            onClick={() => onChangeTab('chat')}
          >
            {unreadChatCount > 0 ? `Chat (${unreadChatCount})` : 'Chat'}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'participants'}
            className={`vm-tab ${activeTab === 'participants' ? 'vm-tab--active' : ''}`}
            onClick={() => onChangeTab('participants')}
          >
            <span className="vm-tab-inline vm-tabular">
              <span>People ({participants.length})</span>
              {handQueue.length > 0 && (
                <span
                  className="vm-tab-hand-count"
                  title={`${handQueue.length} raised ${handQueue.length === 1 ? 'hand' : 'hands'}`}
                >
                  <HandRaiseIcon size={12} />
                  <span>{handQueue.length}</span>
                </span>
              )}
              {isRoomHost && waitingList.length > 0 && (
                <span
                  className="vm-tab-wait-count"
                  title={`${waitingList.length} waiting to join`}
                >
                  +{waitingList.length}
                </span>
              )}
            </span>
          </button>
          {(mainRoomId || roomId) && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'engage'}
              className={`vm-tab ${activeTab === 'engage' ? 'vm-tab--active' : ''}`}
              onClick={() => onChangeTab('engage')}
            >
              {openPollsCount > 0 ? `Polls (${openPollsCount})` : 'Polls & Notes'}
            </button>
          )}
          {(mainRoomId || roomId) && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'breakout'}
              className={`vm-tab ${activeTab === 'breakout' ? 'vm-tab--active' : ''}`}
              onClick={() => onChangeTab('breakout')}
            >
              {breakoutState?.active ? `Breakout (${breakoutState.rooms.length})` : 'Breakout'}
            </button>
          )}
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'details'}
            className={`vm-tab ${activeTab === 'details' ? 'vm-tab--active' : ''}`}
            onClick={() => onChangeTab('details')}
          >
            Devices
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

      <div className={`vm-drawer-body ${activeTab === 'chat' ? 'vm-drawer-body--chat' : ''}`}>
        {children}

        {activeTab === 'chat' ? (
          <div className="vm-chat-panel">
            <div className="vm-chat-feed" role="log" aria-live="polite" aria-label="Meeting chat messages">
              {chatMessages.length === 0 ? (
                <div className="vm-chat-empty">
                  <div className="vm-section-title">In-call chat</div>
                  <p className="vm-section-desc" style={{ marginBottom: 0 }}>
                    Messages sent here are visible to everyone currently in this meeting.
                  </p>
                </div>
              ) : (
                chatMessages.map((msg) => {
                  const isSelf = msg.senderId === me;
                  return (
                    <div key={msg.id} className={`vm-chat-msg ${isSelf ? 'vm-chat-msg--self' : ''}`}>
                      <div className="vm-chat-meta">
                        <span className="vm-chat-sender">{isSelf ? 'You' : (msg.senderName || 'Guest')}</span>
                        <span className="vm-chat-time vm-tabular">{formatMessageTime(msg.timestamp)}</span>
                      </div>
                      <div className="vm-chat-bubble">{msg.text}</div>
                    </div>
                  );
                })
              )}
              <div ref={chatEndRef} />
            </div>

            <form className="vm-chat-form" onSubmit={handleSendChat}>
              <input
                type="text"
                className="vm-input"
                value={chatDraft}
                onChange={(e) => setChatDraft(e.target.value)}
                placeholder="Send a message to everyone"
                aria-label="Chat message"
                maxLength={1000}
              />
              <button
                type="submit"
                className="vm-btn vm-btn--primary vm-btn--icon"
                disabled={!chatDraft.trim()}
                aria-label="Send message"
                title="Send message"
              >
                <Send fontSize="small" />
              </button>
            </form>
          </div>
        ) : activeTab === 'participants' ? (
          <>
            {isRoomHost && (mainRoomId || roomId) && (
              <section className="vm-security-card" aria-label="Host room security">
                <div className="vm-hand-queue-head">
                  <div className="vm-row" style={{ gap: 8 }}>
                    <Security style={{ fontSize: 16, color: 'var(--accent)' }} />
                    <span className="vm-section-title" style={{ margin: 0, fontSize: 14 }}>Room security</span>
                  </div>
                </div>
                <div className="vm-security-toggles">
                  <button
                    type="button"
                    className={`vm-btn ${roomSecurity?.waitingRoomEnabled ? 'vm-btn--primary' : 'vm-btn--secondary'}`}
                    style={{ flex: 1, minHeight: 34, padding: '4px 10px', fontSize: 12 }}
                    aria-pressed={Boolean(roomSecurity?.waitingRoomEnabled)}
                    onClick={() => updateRoomSecurity({ waitingRoomEnabled: !roomSecurity?.waitingRoomEnabled })}
                  >
                    <Security style={{ fontSize: 15 }} />
                    <span>{roomSecurity?.waitingRoomEnabled ? 'Waiting room on' : 'Waiting room off'}</span>
                  </button>
                  <button
                    type="button"
                    className={`vm-btn ${roomSecurity?.locked ? 'vm-btn--danger' : 'vm-btn--secondary'}`}
                    style={{ flex: 1, minHeight: 34, padding: '4px 10px', fontSize: 12 }}
                    aria-pressed={Boolean(roomSecurity?.locked)}
                    onClick={() => updateRoomSecurity({ locked: !roomSecurity?.locked })}
                  >
                    {roomSecurity?.locked ? <Lock style={{ fontSize: 15 }} /> : <LockOpen style={{ fontSize: 15 }} />}
                    <span>{roomSecurity?.locked ? 'Room locked' : 'Lock room'}</span>
                  </button>
                </div>
              </section>
            )}

            {isRoomHost && waitingList.length > 0 && (
              <section className="vm-waiting-panel" aria-label="Waiting room approvals">
                <div className="vm-hand-queue-head">
                  <span className="vm-section-title vm-tabular" style={{ margin: 0, fontSize: 14 }}>
                    Waiting room ({waitingList.length})
                  </span>
                  <button
                    type="button"
                    className="vm-btn vm-btn--primary"
                    style={{ minHeight: 30, padding: '4px 10px', fontSize: 12 }}
                    onClick={admitAllWaiting}
                  >
                    Admit all
                  </button>
                </div>
                <div className="vm-hand-queue-list" role="list">
                  {waitingList.map((entry) => (
                    <div key={entry.id} className="vm-hand-queue-row" role="listitem">
                      <div className="vm-participant-info" style={{ flex: 1 }}>
                        <span className="vm-participant-title">{entry.name || 'Guest'}</span>
                        <span className="vm-participant-sub">Waiting to join</span>
                      </div>
                      <div className="vm-row" style={{ gap: 6, flexShrink: 0 }}>
                        <button
                          type="button"
                          className="vm-btn vm-btn--primary"
                          style={{ minHeight: 30, padding: '4px 10px', fontSize: 12 }}
                          onClick={() => admitWaitingParticipant(entry.id)}
                          aria-label={`Admit ${entry.name || 'guest'}`}
                        >
                          <Check style={{ fontSize: 14 }} />
                          <span>Admit</span>
                        </button>
                        <button
                          type="button"
                          className="vm-btn vm-btn--secondary"
                          style={{ minHeight: 30, padding: '4px 10px', fontSize: 12 }}
                          onClick={() => denyWaitingParticipant(entry.id)}
                          aria-label={`Deny ${entry.name || 'guest'}`}
                        >
                          <span>Deny</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {(handQueue.length > 0 || isRoomHost) && (
              <section className="vm-hand-queue-panel" aria-label="Raised hands notification queue">
                <div className="vm-hand-queue-head">
                  <div className="vm-row" style={{ gap: 8, minWidth: 0 }}>
                    <HandRaiseIcon size={16} style={{ color: 'var(--warning-text)' }} />
                    <span className="vm-section-title vm-tabular" style={{ margin: 0, fontSize: 14 }}>
                      Raised hands {handQueue.length > 0 ? `(${handQueue.length})` : ''}
                    </span>
                  </div>
                  {isRoomHost && roomId && handQueue.length > 0 && (
                    <button
                      type="button"
                      className="vm-btn vm-btn--secondary"
                      style={{ minHeight: 30, padding: '4px 10px', fontSize: 12 }}
                      onClick={lowerAllHands}
                    >
                      Lower all
                    </button>
                  )}
                </div>

                {handQueue.length > 0 ? (
                  <div className="vm-hand-queue-list" role="list">
                    {handQueue.map((entry, idx) => {
                      const isSelf = entry.id === me;
                      const displayName = isSelf ? `${entry.name || name || 'You'} (You)` : (entry.name || 'Participant');
                      const canLower = isRoomHost || isSelf;
                      return (
                        <div key={entry.id} className="vm-hand-queue-row" role="listitem">
                          <div className="vm-row" style={{ gap: 10, minWidth: 0, flex: 1 }}>
                            <span className="vm-hand-queue-rank vm-tabular">#{idx + 1}</span>
                            <div className="vm-participant-info">
                              <span className="vm-participant-title">{displayName}</span>
                              <span className="vm-participant-sub vm-tabular">
                                {entry.raisedAt ? `Raised at ${formatMessageTime(entry.raisedAt)}` : 'Hand raised'}
                              </span>
                            </div>
                          </div>
                          {canLower && (
                            <button
                              type="button"
                              className="vm-btn vm-btn--secondary"
                              style={{ minHeight: 30, padding: '4px 10px', fontSize: 12 }}
                              onClick={() => lowerParticipantHand(entry.id)}
                              aria-label={`Lower ${isSelf ? 'your' : `${entry.name || 'participant'}'s`} hand`}
                            >
                              Lower
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="vm-hand-queue-empty">
                    Participants who raise their hand appear here in queue order.
                  </p>
                )}
              </section>
            )}

            {(mainRoomId || roomId) && (
              <div className="vm-stack">
                <div className="vm-section-title">Invite others</div>
                <div className="vm-id-box">
                  <span className="vm-id-value">{mainRoomId || roomId}</span>
                  <button type="button" className="vm-btn vm-btn--secondary" style={{ minHeight: 32, padding: '4px 10px', fontSize: 12 }} onClick={copyInviteLink}>
                    <LinkIcon style={{ fontSize: 15 }} />
                    <span>Copy link</span>
                  </button>
                </div>
              </div>
            )}

            <div className="vm-stack" style={{ gap: 8 }}>
              <div className="vm-row" style={{ justifyContent: 'space-between' }}>
                <span className="vm-section-title vm-tabular" style={{ margin: 0, fontSize: 14 }}>
                  In this room ({participants.length})
                </span>
                {isRoomHost && roomParticipants.length > 0 && (
                  <button
                    type="button"
                    className="vm-btn vm-btn--secondary"
                    style={{ minHeight: 30, padding: '4px 10px', fontSize: 12 }}
                    onClick={muteAllParticipants}
                  >
                    <MicOff style={{ fontSize: 14 }} />
                    <span>Mute all</span>
                  </button>
                )}
              </div>

              <div className="vm-participant-list">
                {participants.map((p) => {
                  const handIndex = p.id === 'local'
                    ? handQueue.findIndex((entry) => entry.id === me)
                    : (p.id === 'direct-remote'
                      ? handQueue.findIndex((entry) => entry.id !== me)
                      : handQueue.findIndex((entry) => entry.id === p.id));
                  const handPosition = handIndex !== -1 ? handIndex + 1 : null;
                  const isRemoteRoomPeer = Boolean(roomId && p.id !== 'local' && p.id !== 'direct-remote');
                  const isPeerHost = Boolean(
                    (p.id === 'local' && isRoomHost)
                    || (hostId && p.id === hostId),
                  );

                  return (
                    <div key={p.id} className="vm-participant-row">
                      <div className="vm-participant-info">
                        <span className="vm-participant-title">
                          {p.name}{isPeerHost ? ' · Host' : ''}
                        </span>
                        <span className="vm-participant-sub">{p.status}</span>
                      </div>
                  <div className="vm-participant-icons">
                    {handPosition && (
                      <span
                        className="vm-participant-hand vm-tabular"
                        title={`Hand raised (#${handPosition})`}
                        aria-label={`Hand raised, number ${handPosition} in queue`}
                      >
                        <HandRaiseIcon size={14} />
                        <span>#{handPosition}</span>
                      </span>
                    )}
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
                    {isRoomHost && isRemoteRoomPeer && (
                      <>
                        {p.audioEnabled && (
                          <button
                            type="button"
                            className="vm-btn vm-btn--secondary vm-btn--icon"
                            style={{ width: 30, minHeight: 30 }}
                            onClick={() => muteParticipant(p.id)}
                            title={`Mute ${p.name}`}
                            aria-label={`Mute ${p.name}`}
                          >
                            <MicOff style={{ fontSize: 15 }} />
                          </button>
                        )}
                        <button
                          type="button"
                          className="vm-btn vm-btn--ghost vm-btn--icon"
                          style={{ width: 30, minHeight: 30, color: 'var(--danger-text)' }}
                          onClick={() => removeParticipant(p.id)}
                          title={`Remove ${p.name}`}
                          aria-label={`Remove ${p.name}`}
                        >
                          <Block style={{ fontSize: 15 }} />
                        </button>
                      </>
                    )}
                  </div>
                </div>
                  );
                })}
              </div>
            </div>
          </>
        ) : activeTab === 'engage' ? (
          <EngagePanel />
        ) : activeTab === 'breakout' ? (
          <BreakoutRoomsPanel />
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
              <div className="vm-section-title" style={{ marginBottom: 10 }}>Audio processing</div>
              <AudioProcessingControls compact />
            </div>

            <div className="vm-panel-section" style={{ marginTop: 4, paddingTop: 18 }}>
              <div className="vm-section-title" style={{ marginBottom: 10 }}>Video effects</div>
              <VideoEffectsControls compact />
            </div>

            <div className="vm-panel-section" style={{ marginTop: 4, paddingTop: 18 }}>
              <div className="vm-section-title">Local recordings</div>
              <p className="vm-section-desc">
                Record the meeting video and audio directly in your browser and save as a WebM file.
              </p>
              <div className="vm-stack">
                <button
                  type="button"
                  className={`vm-btn ${isRecording ? 'vm-btn--danger' : 'vm-btn--secondary'} vm-btn--full`}
                  disabled={!recordingSupported}
                  onClick={isRecording ? stopRecording : startRecording}
                >
                  {isRecording ? <Stop fontSize="small" /> : <FiberManualRecord fontSize="small" style={{ color: 'var(--danger-text)' }} />}
                  <span>{isRecording ? 'Stop and save recording' : 'Start recording'}</span>
                </button>

                {recordings.length > 0 && (
                  <div className="vm-participant-list">
                    {recordings.map((rec) => (
                      <div key={rec.id} className="vm-recording-row">
                        <div className="vm-participant-info">
                          <span className="vm-participant-title">{rec.filename}</span>
                          <span className="vm-participant-sub vm-tabular">
                            {formatRecordingDuration(rec.durationMs)} · {formatFileSize(rec.sizeBytes)}
                          </span>
                        </div>
                        <div className="vm-participant-icons">
                          <a
                            href={rec.url}
                            download={rec.filename}
                            className="vm-btn vm-btn--secondary vm-btn--icon"
                            style={{ width: 32, minHeight: 32, textDecoration: 'none' }}
                            title={`Download ${rec.filename}`}
                            aria-label={`Download ${rec.filename}`}
                          >
                            <SaveAlt style={{ fontSize: 16 }} />
                          </a>
                          <button
                            type="button"
                            className="vm-btn vm-btn--ghost vm-btn--icon"
                            style={{ width: 32, minHeight: 32 }}
                            onClick={() => deleteRecording(rec.id)}
                            title="Remove recording"
                            aria-label={`Remove ${rec.filename}`}
                          >
                            <Close style={{ fontSize: 16 }} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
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
