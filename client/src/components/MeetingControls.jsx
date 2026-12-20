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
  ChatBubbleOutline,
  People,
  Settings,
  CallEnd,
  FiberManualRecord,
  Stop,
  EmojiEmotions,
  GraphicEq,
  CallSplit,
  MusicNote,
  VolumeUp,
  VolumeOff,
  MoreHoriz,
  Poll as PollIcon,
} from '@material-ui/icons';
import { SocketContext } from '../Context';
import VideoEffectsControls from './VideoEffectsControls';
import AudioProcessingControls from './AudioProcessingControls';
import HandRaiseIcon from './HandRaiseIcon';
import { formatRecordingDuration } from '../utils/meetingRecorder';
import { SOUNDBOARD_EFFECTS } from '../utils/soundboard';

const REACTION_OPTIONS = [
  { id: 'thumbs-up', emoji: '👍', label: 'Thumbs up' },
  { id: 'heart', emoji: '❤️', label: 'Heart' },
  { id: 'clap', emoji: '👏', label: 'Clap' },
];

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
    mainRoomId,
    breakoutState,
    roomSecurity,
    polls,
    copyInviteLink,
    turnEnabled,
    unreadChatCount,
    isRecording,
    recordingStartedAt,
    recordingSupported,
    startRecording,
    stopRecording,
    sendReaction,
    soundboardMuted,
    lastSoundEvent,
    toggleSoundboardMuted,
    sendSoundEffect,
    handQueue,
    handRaised,
    unreadHandCount,
    isRoomHost,
    toggleHandRaise,
  } = useContext(SocketContext);

  const [effectsOpen, setEffectsOpen] = useState(false);
  const [reactionsOpen, setReactionsOpen] = useState(false);
  const [audioPrefsOpen, setAudioPrefsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [moreView, setMoreView] = useState('menu');
  const [nowMs, setNowMs] = useState(Date.now());
  const popoverWrapRef = useRef(null);
  const reactionsWrapRef = useRef(null);
  const audioPrefsWrapRef = useRef(null);
  const moreWrapRef = useRef(null);

  const hasActiveEffect = backgroundBlur !== 'off' || videoFilter !== 'none';
  const waitingCount = isRoomHost ? (roomSecurity?.waitingList?.length || 0) : 0;
  const openPollsCount = (polls || []).filter((poll) => !poll.closed).length;
  const peopleAttentionCount = waitingCount > 0 ? waitingCount : handQueue.length;
  const moreHasActiveTab = drawerTab === 'engage' || drawerTab === 'breakout' || drawerTab === 'details' || breakoutState?.active;

  useEffect(() => {
    if (!isRecording) return undefined;
    setNowMs(Date.now());
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isRecording]);

  useEffect(() => {
    if (!effectsOpen && !reactionsOpen && !audioPrefsOpen && !moreOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setEffectsOpen(false);
        setReactionsOpen(false);
        setAudioPrefsOpen(false);
        setMoreOpen(false);
        setMoreView('menu');
      }
    };
    const handlePointerDown = (event) => {
      if (effectsOpen && popoverWrapRef.current && !popoverWrapRef.current.contains(event.target)) {
        setEffectsOpen(false);
      }
      if (reactionsOpen && reactionsWrapRef.current && !reactionsWrapRef.current.contains(event.target)) {
        setReactionsOpen(false);
      }
      if (audioPrefsOpen && audioPrefsWrapRef.current && !audioPrefsWrapRef.current.contains(event.target)) {
        setAudioPrefsOpen(false);
      }
      if (moreOpen && moreWrapRef.current && !moreWrapRef.current.contains(event.target)) {
        setMoreOpen(false);
        setMoreView('menu');
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [effectsOpen, reactionsOpen, audioPrefsOpen, moreOpen]);

  const closeAllPopovers = () => {
    setEffectsOpen(false);
    setReactionsOpen(false);
    setAudioPrefsOpen(false);
    setMoreOpen(false);
    setMoreView('menu');
  };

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

        <div className="vm-effects-popover-wrap" ref={audioPrefsWrapRef}>
          {audioPrefsOpen && (
            <div className="vm-effects-popover" role="dialog" aria-label="Audio noise suppression and echo cancellation">
              <div className="vm-effects-popover-head">
                <span className="vm-section-title" style={{ margin: 0 }}>Audio settings</span>
                <button
                  type="button"
                  className="vm-btn vm-btn--ghost vm-btn--icon"
                  style={{ width: 32, minHeight: 32 }}
                  onClick={() => setAudioPrefsOpen(false)}
                  aria-label="Close audio settings"
                >
                  <Close style={{ fontSize: 16 }} />
                </button>
              </div>
              <AudioProcessingControls compact />
            </div>
          )}
          <button
            type="button"
            className={`vm-ctrl-btn ${audioPrefsOpen ? 'vm-ctrl-btn--active' : ''}`}
            onClick={() => {
              setEffectsOpen(false);
              setReactionsOpen(false);
              setMoreOpen(false);
              setAudioPrefsOpen((prev) => !prev);
            }}
            aria-expanded={audioPrefsOpen}
            aria-label="Audio noise suppression and echo cancellation"
          >
            <GraphicEq fontSize="small" />
            <span className="vm-ctrl-label">Audio</span>
          </button>
        </div>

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
            onClick={() => {
              setAudioPrefsOpen(false);
              setReactionsOpen(false);
              setMoreOpen(false);
              setEffectsOpen((prev) => !prev);
            }}
            aria-expanded={effectsOpen}
            aria-label="Background blur and filters"
          >
            <BlurOn fontSize="small" />
            <span className="vm-ctrl-label">Effects</span>
          </button>
        </div>

        <div className="vm-effects-popover-wrap" ref={reactionsWrapRef}>
          {reactionsOpen && (
            <div className="vm-reactions-popover" role="dialog" aria-label="Send reaction">
              <div className="vm-reactions-row">
                {REACTION_OPTIONS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="vm-reaction-btn"
                    onClick={() => sendReaction(item.id)}
                    aria-label={`Send ${item.label} reaction`}
                    title={item.label}
                  >
                    <span aria-hidden="true">{item.emoji}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          <button
            type="button"
            className={`vm-ctrl-btn ${reactionsOpen ? 'vm-ctrl-btn--active' : ''}`}
            onClick={() => {
              setAudioPrefsOpen(false);
              setEffectsOpen(false);
              setMoreOpen(false);
              setReactionsOpen((prev) => !prev);
            }}
            aria-expanded={reactionsOpen}
            aria-label="Send meeting reaction"
          >
            <EmojiEmotions fontSize="small" />
            <span className="vm-ctrl-label">React</span>
          </button>
        </div>

        <button
          type="button"
          className={`vm-ctrl-btn ${handRaised ? 'vm-ctrl-btn--hand' : ''}`}
          onClick={toggleHandRaise}
          aria-pressed={handRaised}
          aria-label={handRaised ? 'Lower your hand' : 'Raise your hand'}
        >
          <HandRaiseIcon size={18} />
          <span className="vm-ctrl-label">{handRaised ? 'Lower hand' : 'Raise hand'}</span>
        </button>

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

        <button
          type="button"
          className={`vm-ctrl-btn ${drawerTab === 'chat' ? 'vm-ctrl-btn--active' : ''}`}
          onClick={() => {
            closeAllPopovers();
            onToggleDrawerTab('chat');
          }}
          aria-pressed={drawerTab === 'chat'}
          aria-label={unreadChatCount > 0 ? `Toggle meeting chat, ${unreadChatCount} unread` : 'Toggle meeting chat'}
        >
          <ChatBubbleOutline fontSize="small" />
          <span className="vm-ctrl-label vm-tabular">
            {unreadChatCount > 0 ? `Chat (${unreadChatCount})` : 'Chat'}
          </span>
        </button>

        <button
          type="button"
          className={`vm-ctrl-btn ${drawerTab === 'participants' ? 'vm-ctrl-btn--active' : ((waitingCount > 0 || (handQueue.length > 0 && (isRoomHost || unreadHandCount > 0))) ? 'vm-ctrl-btn--hand-alert' : '')}`}
          onClick={() => {
            closeAllPopovers();
            onToggleDrawerTab('participants');
          }}
          aria-pressed={drawerTab === 'participants'}
          aria-label={
            waitingCount > 0
              ? `Toggle participants panel, ${waitingCount} waiting`
              : (handQueue.length > 0 ? `Toggle participants panel, ${handQueue.length} raised ${handQueue.length === 1 ? 'hand' : 'hands'}` : 'Toggle participants panel')
          }
        >
          <People fontSize="small" />
          <span className="vm-ctrl-label vm-tabular">People ({participantCount})</span>
          {peopleAttentionCount > 0 && (
            <span className="vm-ctrl-hand-count vm-tabular" aria-hidden="true">
              {waitingCount > 0 ? (
                <span>+{waitingCount}</span>
              ) : (
                <>
                  <HandRaiseIcon size={12} />
                  <span>{handQueue.length}</span>
                </>
              )}
            </span>
          )}
        </button>

        <div className="vm-effects-popover-wrap" ref={moreWrapRef}>
          {moreOpen && (
            <div
              className={moreView === 'soundboard' ? 'vm-soundboard-popover' : 'vm-more-popover'}
              role="dialog"
              aria-label={moreView === 'soundboard' ? 'Meeting soundboard' : 'More meeting tools'}
            >
              {moreView === 'soundboard' ? (
                <>
                  <div className="vm-effects-popover-head">
                    <div className="vm-row" style={{ gap: 8 }}>
                      <button
                        type="button"
                        className="vm-btn vm-btn--secondary"
                        style={{ minHeight: 28, padding: '2px 8px', fontSize: 12 }}
                        onClick={() => setMoreView('menu')}
                      >
                        Back
                      </button>
                      <span className="vm-section-title" style={{ margin: 0 }}>Soundboard</span>
                    </div>
                    <div className="vm-row" style={{ gap: 6 }}>
                      <button
                        type="button"
                        className={`vm-btn ${soundboardMuted ? 'vm-btn--danger' : 'vm-btn--secondary'}`}
                        style={{ minHeight: 30, padding: '4px 10px', fontSize: 12 }}
                        onClick={toggleSoundboardMuted}
                        aria-pressed={soundboardMuted}
                        aria-label={soundboardMuted ? 'Unmute soundboard audio' : 'Mute soundboard audio'}
                      >
                        {soundboardMuted ? <VolumeOff style={{ fontSize: 15 }} /> : <VolumeUp style={{ fontSize: 15 }} />}
                        <span>{soundboardMuted ? 'Muted' : 'Audio on'}</span>
                      </button>
                      <button
                        type="button"
                        className="vm-btn vm-btn--ghost vm-btn--icon"
                        style={{ width: 32, minHeight: 32 }}
                        onClick={() => {
                          setMoreOpen(false);
                          setMoreView('menu');
                        }}
                        aria-label="Close soundboard"
                      >
                        <Close style={{ fontSize: 16 }} />
                      </button>
                    </div>
                  </div>

                  <div className="vm-soundboard-grid">
                    {SOUNDBOARD_EFFECTS.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className="vm-soundboard-btn"
                        onClick={() => sendSoundEffect(item.id)}
                        aria-label={`Play ${item.label} sound effect`}
                        title={item.description}
                      >
                        <span className="vm-soundboard-emoji" aria-hidden="true">{item.emoji}</span>
                        <span className="vm-soundboard-label">{item.label}</span>
                      </button>
                    ))}
                  </div>

                  <div className="vm-soundboard-foot">
                    {lastSoundEvent
                      ? `Last played: ${lastSoundEvent.label} by ${lastSoundEvent.senderName || 'Guest'}`
                      : 'Plays audio effects for everyone in this room'}
                  </div>
                </>
              ) : (
                <>
                  <div className="vm-effects-popover-head">
                    <span className="vm-section-title" style={{ margin: 0 }}>Meeting tools</span>
                    <button
                      type="button"
                      className="vm-btn vm-btn--ghost vm-btn--icon"
                      style={{ width: 30, minHeight: 30 }}
                      onClick={() => setMoreOpen(false)}
                      aria-label="Close meeting tools menu"
                    >
                      <Close style={{ fontSize: 16 }} />
                    </button>
                  </div>
                  <div className="vm-more-list">
                    {(mainRoomId || roomId) && (
                      <button
                        type="button"
                        className={`vm-more-item ${drawerTab === 'engage' ? 'vm-more-item--active' : ''}`}
                        onClick={() => {
                          onToggleDrawerTab('engage');
                          setMoreOpen(false);
                        }}
                      >
                        <PollIcon fontSize="small" />
                        <span>Polls & Notes</span>
                        {openPollsCount > 0 && <span className="vm-more-count vm-tabular">{openPollsCount}</span>}
                      </button>
                    )}

                    <button
                      type="button"
                      className="vm-more-item"
                      onClick={() => setMoreView('soundboard')}
                    >
                      <MusicNote fontSize="small" />
                      <span>Soundboard</span>
                    </button>

                    <button
                      type="button"
                      className={`vm-more-item ${isRecording ? 'vm-more-item--danger' : ''}`}
                      disabled={!recordingSupported}
                      onClick={() => {
                        if (isRecording) {
                          stopRecording();
                        } else {
                          startRecording();
                        }
                        setMoreOpen(false);
                      }}
                    >
                      {isRecording ? <Stop fontSize="small" /> : <FiberManualRecord fontSize="small" style={{ color: 'var(--danger-text)' }} />}
                      <span className="vm-tabular">
                        {isRecording ? `Stop recording (${formatRecordingDuration(nowMs - recordingStartedAt)})` : 'Record meeting'}
                      </span>
                    </button>

                    {(mainRoomId || roomId) && (
                      <button
                        type="button"
                        className={`vm-more-item ${drawerTab === 'breakout' || breakoutState?.active ? 'vm-more-item--active' : ''}`}
                        onClick={() => {
                          onToggleDrawerTab('breakout');
                          setMoreOpen(false);
                        }}
                      >
                        <CallSplit fontSize="small" />
                        <span>Breakout rooms</span>
                        {breakoutState?.active && <span className="vm-more-count vm-tabular">{breakoutState.rooms.length}</span>}
                      </button>
                    )}

                    {roomId && (
                      <button
                        type="button"
                        className="vm-more-item"
                        onClick={() => {
                          copyInviteLink();
                          setMoreOpen(false);
                        }}
                      >
                        <LinkIcon fontSize="small" />
                        <span>Copy invite link</span>
                      </button>
                    )}

                    <button
                      type="button"
                      className={`vm-more-item ${drawerTab === 'details' ? 'vm-more-item--active' : ''}`}
                      onClick={() => {
                        onToggleDrawerTab('details');
                        setMoreOpen(false);
                      }}
                    >
                      <Settings fontSize="small" />
                      <span>Devices & call info</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
          <button
            type="button"
            className={`vm-ctrl-btn ${isRecording ? 'vm-ctrl-btn--recording' : (moreOpen || moreHasActiveTab ? 'vm-ctrl-btn--active' : '')}`}
            onClick={() => {
              setAudioPrefsOpen(false);
              setEffectsOpen(false);
              setReactionsOpen(false);
              setMoreView('menu');
              setMoreOpen((prev) => !prev);
            }}
            aria-expanded={moreOpen}
            aria-label="More meeting tools"
          >
            <MoreHoriz fontSize="small" />
            <span className="vm-ctrl-label vm-tabular">
              {isRecording ? `Rec (${formatRecordingDuration(nowMs - recordingStartedAt)})` : 'More'}
            </span>
          </button>
        </div>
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
