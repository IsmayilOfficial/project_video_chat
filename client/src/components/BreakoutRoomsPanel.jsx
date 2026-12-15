import React, { useContext, useState, useEffect } from 'react';
import { CallSplit, ExitToApp, MeetingRoom, Send, Close } from '@material-ui/icons';
import { SocketContext } from '../Context';

const ROOM_COUNT_CHOICES = [2, 3, 4, 5, 6];

const BreakoutRoomsPanel = () => {
  const {
    me,
    name,
    mainRoomId,
    roomId,
    breakoutState,
    activeBreakoutRoom,
    isRoomHost,
    startBreakoutRooms,
    assignBreakoutParticipant,
    joinBreakoutRoom,
    returnToMainRoom,
    updateBreakoutSettings,
    broadcastBreakoutMessage,
    closeAllBreakoutRooms,
  } = useContext(SocketContext);

  const [roomCount, setRoomCount] = useState(2);
  const [assignmentMode, setAssignmentMode] = useState('auto');
  const [allowSelfSwitch, setAllowSelfSwitch] = useState(true);
  const [manualAssignments, setManualAssignments] = useState({});
  const [broadcastDraft, setBroadcastDraft] = useState('');

  const effectiveMainRoom = mainRoomId || roomId;
  const participants = breakoutState?.participants || [
    { id: me || 'local', name: name || 'You', currentRoomId: effectiveMainRoom, isHost: true },
  ];
  const hostParticipant = participants.find((p) => p.id === breakoutState?.hostId);
  const hostName = hostParticipant?.name || 'the host';
  const isActive = Boolean(breakoutState?.active);
  const rooms = breakoutState?.rooms || [];

  useEffect(() => {
    setManualAssignments((prev) => {
      const next = {};
      participants.forEach((p) => {
        const existingIdx = prev[p.id];
        if (existingIdx !== undefined && existingIdx <= roomCount) {
          next[p.id] = existingIdx;
        } else {
          next[p.id] = 0; // 0 = Main room
        }
      });
      return next;
    });
  }, [participants, roomCount]);

  const handleOpenBreakoutRooms = () => {
    if (assignmentMode === 'manual') {
      const customRooms = Array.from({ length: roomCount }, (_, idx) => {
        const roomNumber = idx + 1;
        const assignedIds = participants
          .filter((p) => manualAssignments[p.id] === roomNumber)
          .map((p) => p.id);
        return {
          label: `Breakout Room ${roomNumber}`,
          assignedIds,
        };
      });
      startBreakoutRooms({
        assignmentMode: 'manual',
        allowSelfSwitch,
        rooms: customRooms,
      });
    } else {
      startBreakoutRooms({
        roomCount,
        assignmentMode: 'auto',
        allowSelfSwitch,
      });
    }
  };

  const handleSendBroadcast = (event) => {
    event.preventDefault();
    if (broadcastBreakoutMessage(broadcastDraft)) {
      setBroadcastDraft('');
    }
  };

  const mainRoomParticipants = participants.filter((p) => p.currentRoomId === effectiveMainRoom);

  if (!isActive) {
    if (!isRoomHost) {
      return (
        <div className="vm-stack">
          <div className="vm-chat-empty" style={{ margin: 0 }}>
            <div className="vm-section-title">Breakout rooms</div>
            <p className="vm-section-desc" style={{ marginBottom: 0 }}>
              Breakout rooms are managed by {hostName}. When the host splits participants into sub-rooms, you will be moved automatically.
            </p>
          </div>
        </div>
      );
    }

    return (
      <div className="vm-stack">
        <div>
          <div className="vm-section-title">Create breakout rooms</div>
          <p className="vm-section-desc" style={{ marginBottom: 0 }}>
            Split participants into smaller sub-rooms and bring everyone back to the main room whenever you are ready.
          </p>
        </div>

        <div>
          <span className="vm-label">Number of sub-rooms</span>
          <div className="vm-seg-group" role="group" aria-label="Number of breakout rooms">
            {ROOM_COUNT_CHOICES.map((count) => (
              <button
                key={count}
                type="button"
                className={`vm-seg-btn vm-tabular ${roomCount === count ? 'vm-seg-btn--active' : ''}`}
                aria-pressed={roomCount === count}
                onClick={() => setRoomCount(count)}
              >
                {count}
              </button>
            ))}
          </div>
        </div>

        <div>
          <span className="vm-label">Participant assignment</span>
          <div className="vm-seg-group" role="group" aria-label="Assignment mode">
            <button
              type="button"
              className={`vm-seg-btn ${assignmentMode === 'auto' ? 'vm-seg-btn--active' : ''}`}
              aria-pressed={assignmentMode === 'auto'}
              onClick={() => setAssignmentMode('auto')}
            >
              Auto assign
            </button>
            <button
              type="button"
              className={`vm-seg-btn ${assignmentMode === 'manual' ? 'vm-seg-btn--active' : ''}`}
              aria-pressed={assignmentMode === 'manual'}
              onClick={() => setAssignmentMode('manual')}
            >
              Manual
            </button>
          </div>
        </div>

        {assignmentMode === 'manual' && (
          <div className="vm-participant-list">
            {participants.map((participant) => (
              <div key={participant.id} className="vm-breakout-member-row">
                <span className="vm-participant-title">
                  {participant.id === me ? `${participant.name} (You)` : participant.name}
                </span>
                <select
                  className="vm-select vm-breakout-select"
                  aria-label={`Assign ${participant.name} to room`}
                  value={manualAssignments[participant.id] ?? 0}
                  onChange={(e) => setManualAssignments((prev) => ({
                    ...prev,
                    [participant.id]: Number(e.target.value),
                  }))}
                >
                  <option value={0}>Main room</option>
                  {Array.from({ length: roomCount }, (_, idx) => (
                    <option key={idx + 1} value={idx + 1}>
                      {`Breakout Room ${idx + 1}`}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        )}

        <div className="vm-audio-pref-row">
          <div className="vm-audio-pref-text">
            <span className="vm-audio-pref-title">Self-switch rooms</span>
            <span className="vm-audio-pref-sub">Let participants move or return freely</span>
          </div>
          <div className="vm-seg-group" role="group" aria-label="Allow participants to switch rooms">
            <button
              type="button"
              className={`vm-seg-btn ${allowSelfSwitch ? 'vm-seg-btn--active' : ''}`}
              aria-pressed={allowSelfSwitch}
              onClick={() => setAllowSelfSwitch(true)}
            >
              On
            </button>
            <button
              type="button"
              className={`vm-seg-btn ${!allowSelfSwitch ? 'vm-seg-btn--active' : ''}`}
              aria-pressed={!allowSelfSwitch}
              onClick={() => setAllowSelfSwitch(false)}
            >
              Off
            </button>
          </div>
        </div>

        <button
          type="button"
          className="vm-btn vm-btn--primary vm-btn--full"
          onClick={handleOpenBreakoutRooms}
        >
          <CallSplit fontSize="small" />
          <span>Open breakout rooms</span>
        </button>
      </div>
    );
  }

  return (
    <div className="vm-stack">
      <div>
        <div className="vm-section-title">Breakout rooms active</div>
        <p className="vm-section-desc" style={{ marginBottom: 0 }}>
          <span>Currently in {activeBreakoutRoom ? activeBreakoutRoom.label : 'Main room'}</span>
          <span aria-hidden="true"> · </span>
          <span>Host: {isRoomHost ? 'You' : hostName}</span>
        </p>
      </div>

      {activeBreakoutRoom && (isRoomHost || breakoutState.allowSelfSwitch) && (
        <button
          type="button"
          className="vm-btn vm-btn--secondary vm-btn--full"
          onClick={returnToMainRoom}
        >
          <ExitToApp fontSize="small" />
          <span>Return to main room</span>
        </button>
      )}

      {isRoomHost && (
        <div className="vm-stack">
          <button
            type="button"
            className="vm-btn vm-btn--danger vm-btn--full"
            onClick={closeAllBreakoutRooms}
          >
            <Close fontSize="small" />
            <span>Close all rooms &amp; bring everyone back</span>
          </button>

          <form className="vm-row" onSubmit={handleSendBroadcast}>
            <input
              type="text"
              className="vm-input"
              value={broadcastDraft}
              onChange={(e) => setBroadcastDraft(e.target.value)}
              placeholder="Broadcast message to all rooms"
              aria-label="Broadcast announcement to all rooms"
              maxLength={300}
            />
            <button
              type="submit"
              className="vm-btn vm-btn--secondary vm-btn--icon"
              disabled={!broadcastDraft.trim()}
              aria-label="Send broadcast"
              title="Send broadcast"
            >
              <Send fontSize="small" />
            </button>
          </form>

          <div className="vm-audio-pref-row">
            <div className="vm-audio-pref-text">
              <span className="vm-audio-pref-title">Self-switch rooms</span>
              <span className="vm-audio-pref-sub">Participants can join or return on their own</span>
            </div>
            <div className="vm-seg-group" role="group" aria-label="Allow participants to switch rooms">
              <button
                type="button"
                className={`vm-seg-btn ${breakoutState.allowSelfSwitch ? 'vm-seg-btn--active' : ''}`}
                aria-pressed={breakoutState.allowSelfSwitch}
                onClick={() => updateBreakoutSettings({ allowSelfSwitch: true })}
              >
                On
              </button>
              <button
                type="button"
                className={`vm-seg-btn ${!breakoutState.allowSelfSwitch ? 'vm-seg-btn--active' : ''}`}
                aria-pressed={!breakoutState.allowSelfSwitch}
                onClick={() => updateBreakoutSettings({ allowSelfSwitch: false })}
              >
                Off
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="vm-participant-list">
        <div className="vm-breakout-room-card">
          <div className="vm-breakout-room-head">
            <div className="vm-participant-info">
              <span className="vm-participant-title">Main room</span>
              <span className="vm-participant-sub vm-tabular">
                {mainRoomParticipants.length} {mainRoomParticipants.length === 1 ? 'participant' : 'participants'}
              </span>
            </div>
            {!activeBreakoutRoom ? (
              <span className="vm-participant-sub" style={{ fontWeight: 600 }}>Current</span>
            ) : ((isRoomHost || breakoutState.allowSelfSwitch) && (
              <button
                type="button"
                className="vm-btn vm-btn--secondary"
                style={{ minHeight: 32, padding: '4px 10px', fontSize: 12 }}
                onClick={returnToMainRoom}
              >
                <MeetingRoom style={{ fontSize: 15 }} />
                <span>Join</span>
              </button>
            ))}
          </div>

          {mainRoomParticipants.length > 0 && (
            <div className="vm-breakout-members">
              {mainRoomParticipants.map((participant) => (
                <div key={participant.id} className="vm-breakout-member-row">
                  <span className="vm-participant-title">
                    {participant.id === me ? `${participant.name} (You)` : participant.name}
                    {participant.isHost ? ' · Host' : ''}
                  </span>
                  {isRoomHost && (
                    <select
                      className="vm-select vm-breakout-select"
                      aria-label={`Move ${participant.name} to another room`}
                      value={participant.currentRoomId}
                      onChange={(e) => assignBreakoutParticipant(participant.id, e.target.value)}
                    >
                      <option value={effectiveMainRoom}>Main room</option>
                      {rooms.map((room) => (
                        <option key={room.id} value={room.id}>{room.label}</option>
                      ))}
                    </select>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {rooms.map((room) => {
          const occupants = participants.filter((p) => p.currentRoomId === room.id);
          const isCurrentRoom = activeBreakoutRoom?.id === room.id;
          const isAssignedHere = room.assignedIds.includes(me);
          const canJoinRoom = !isCurrentRoom && (isRoomHost || breakoutState.allowSelfSwitch || isAssignedHere);

          return (
            <div key={room.id} className={`vm-breakout-room-card ${isCurrentRoom ? 'vm-breakout-room-card--current' : ''}`}>
              <div className="vm-breakout-room-head">
                <div className="vm-participant-info">
                  <span className="vm-participant-title">{room.label}</span>
                  <span className="vm-participant-sub vm-tabular">
                    {occupants.length} {occupants.length === 1 ? 'participant' : 'participants'}
                  </span>
                </div>
                {isCurrentRoom ? (
                  <span className="vm-participant-sub" style={{ fontWeight: 600, color: 'var(--accent-text)' }}>
                    Joined
                  </span>
                ) : (canJoinRoom && (
                  <button
                    type="button"
                    className="vm-btn vm-btn--secondary"
                    style={{ minHeight: 32, padding: '4px 10px', fontSize: 12 }}
                    onClick={() => joinBreakoutRoom(room.id)}
                  >
                    <MeetingRoom style={{ fontSize: 15 }} />
                    <span>Join</span>
                  </button>
                ))}
              </div>

              {occupants.length > 0 && (
                <div className="vm-breakout-members">
                  {occupants.map((participant) => (
                    <div key={participant.id} className="vm-breakout-member-row">
                      <span className="vm-participant-title">
                        {participant.id === me ? `${participant.name} (You)` : participant.name}
                        {participant.isHost ? ' · Host' : ''}
                      </span>
                      {isRoomHost && (
                        <select
                          className="vm-select vm-breakout-select"
                          aria-label={`Move ${participant.name} to another room`}
                          value={participant.currentRoomId}
                          onChange={(e) => assignBreakoutParticipant(participant.id, e.target.value)}
                        >
                          <option value={effectiveMainRoom}>Main room</option>
                          {rooms.map((r) => (
                            <option key={r.id} value={r.id}>{r.label}</option>
                          ))}
                        </select>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default BreakoutRoomsPanel;
