import React, { useState, useEffect, useContext } from 'react';
import { Brightness4, Brightness7, Link as LinkIcon, FiberManualRecord } from '@material-ui/icons';
import { SocketContext } from './Context';
import PreJoinLobby from './components/PreJoinLobby';
import VideoPlayer from './components/VideoPlayer';
import Sidebar from './components/Sidebar';
import MeetingControls from './components/MeetingControls';
import Notifications from './components/Notifications';
import WaitingRoomView from './components/WaitingRoomView';

const getInitialTheme = () => {
  try {
    const attr = document.documentElement.getAttribute('data-theme');
    if (attr === 'light' || attr === 'dark') return attr;
    const saved = window.localStorage.getItem('videomeet:theme');
    if (saved === 'light' || saved === 'dark') return saved;
  } catch (e) {
    // Ignore storage access errors
  }
  return 'dark';
};

const formatElapsed = (startedAt, nowMs) => {
  if (!startedAt) return '00:00';
  const totalSeconds = Math.max(0, Math.floor((nowMs - startedAt) / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
};

const App = () => {
  const {
    socketStatus,
    roomId,
    mainRoomId,
    activeBreakoutRoom,
    joinedRoom,
    waitingRoomState,
    roomParticipants,
    leaveRoom,
    call,
    callAccepted,
    callEnded,
    directPeerState,
    leaveCall,
    meetingStartedAt,
    copyInviteLink,
    toast,
    setChatOpen,
    setParticipantsOpen,
    isRecording,
    recordingStartedAt,
  } = useContext(SocketContext);

  const [theme, setTheme] = useState(getInitialTheme);
  const [drawerTab, setDrawerTab] = useState(null);
  const [nowMs, setNowMs] = useState(Date.now());

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', theme === 'light' ? '#f8fafc' : '#0b0f17');
    try {
      window.localStorage.setItem('videomeet:theme', theme);
    } catch (e) {
      // Ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    if (!meetingStartedAt && !recordingStartedAt) return undefined;
    setNowMs(Date.now());
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [meetingStartedAt, recordingStartedAt]);

  useEffect(() => {
    setChatOpen(drawerTab === 'chat');
    setParticipantsOpen(drawerTab === 'participants');
  }, [drawerTab, setChatOpen, setParticipantsOpen]);

  const inWaitingRoom = Boolean(waitingRoomState && !joinedRoom);

  const inMeeting = Boolean(
    !inWaitingRoom
    && (
      roomId
      || joinedRoom
      || (callAccepted && !callEnded)
      || directPeerState === 'calling'
      || directPeerState === 'connecting'
    ),
  );

  const participantCount = 1
    + roomParticipants.length
    + (callAccepted && !callEnded ? 1 : 0);

  const handleToggleTheme = () => {
    setTheme((current) => (current === 'dark' ? 'light' : 'dark'));
  };

  const handleToggleDrawerTab = (tab) => {
    setDrawerTab((current) => (current === tab ? null : tab));
  };

  const handleLeave = () => {
    if (roomId) leaveRoom();
    if (callAccepted || directPeerState === 'calling' || directPeerState === 'connecting') leaveCall();
    setDrawerTab(null);
  };

  const signalingDotClass = socketStatus === 'connected'
    ? 'vm-status-dot--connected'
    : (socketStatus === 'reconnecting' ? 'vm-status-dot--reconnecting' : 'vm-status-dot--failed');

  const signalingText = socketStatus === 'connected'
    ? 'Signaling ready'
    : (socketStatus === 'reconnecting' ? 'Reconnecting…' : 'Connecting…');

  return (
    <div className={`vm-app ${inMeeting ? 'vm-app--meeting' : ''}`}>
      <header className="vm-header">
        <a
          href={window.location.pathname}
          className="vm-brand"
          onClick={(e) => {
            if (inMeeting) e.preventDefault();
          }}
        >
          <span className="vm-brand-mark" aria-hidden="true">V</span>
          <span className="vm-brand-name">VideoMeet</span>
        </a>

        <div className="vm-header-meta">
          {inWaitingRoom ? (
            <>
              <span className="vm-header-meta-text vm-mono">{waitingRoomState.roomId}</span>
              <span aria-hidden="true">·</span>
              <span>Waiting for host approval</span>
            </>
          ) : inMeeting ? (
            <>
              <span className="vm-header-meta-text vm-mono">
                {(mainRoomId || roomId) ? (mainRoomId || roomId) : (call.name ? `Call · ${call.name}` : 'Direct call')}
              </span>
              {activeBreakoutRoom && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{activeBreakoutRoom.label}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="vm-tabular">{participantCount} {participantCount === 1 ? 'participant' : 'participants'}</span>
              {meetingStartedAt && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="vm-mono vm-tabular">{formatElapsed(meetingStartedAt, nowMs)}</span>
                </>
              )}
              {isRecording && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="vm-rec-inline vm-mono vm-tabular" role="status">
                    <FiberManualRecord style={{ fontSize: 10 }} aria-hidden="true" />
                    <span>Rec {formatElapsed(recordingStartedAt, nowMs)}</span>
                  </span>
                </>
              )}
            </>
          ) : (
            <span className="vm-status-inline">
              <span className={`vm-status-dot ${signalingDotClass}`} aria-hidden="true" />
              <span>{signalingText}</span>
            </span>
          )}
        </div>

        <div className="vm-header-actions">
          {inMeeting && roomId && (
            <button
              type="button"
              className="vm-btn vm-btn--secondary"
              onClick={copyInviteLink}
              aria-label="Copy room invite link"
            >
              <LinkIcon fontSize="small" />
              <span>Copy invite</span>
            </button>
          )}
          <button
            type="button"
            className="vm-btn vm-btn--secondary vm-btn--icon"
            onClick={handleToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          >
            {theme === 'dark' ? <Brightness7 fontSize="small" /> : <Brightness4 fontSize="small" />}
          </button>
        </div>
      </header>

      {toast && (
        <div className="vm-toast" role="status" aria-live="polite">
          {toast.message}
        </div>
      )}

      {inWaitingRoom ? (
        <WaitingRoomView />
      ) : inMeeting ? (
        <>
          <div className="vm-meeting-body">
            <VideoPlayer />
            {drawerTab && (
              <Sidebar
                activeTab={drawerTab}
                onChangeTab={setDrawerTab}
                onClose={() => setDrawerTab(null)}
              >
                <Notifications />
              </Sidebar>
            )}
          </div>

          {!drawerTab && call.isReceivingCall && !callAccepted && (
            <div style={{ position: 'fixed', bottom: 84, right: 24, zIndex: 50, width: 320, maxWidth: 'calc(100vw - 32px)' }}>
              <Notifications />
            </div>
          )}

          <MeetingControls
            drawerTab={drawerTab}
            onToggleDrawerTab={handleToggleDrawerTab}
            onLeave={handleLeave}
            participantCount={participantCount}
          />
        </>
      ) : (
        <PreJoinLobby />
      )}
    </div>
  );
};

export default App;
