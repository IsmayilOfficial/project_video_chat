import React, { useContext } from 'react';
import { Phone, PhoneDisabled } from '@material-ui/icons';
import { SocketContext } from '../Context';

const Notifications = () => {
  const { answerCall, leaveCall, call, callAccepted } = useContext(SocketContext);

  if (!call.isReceivingCall || callAccepted) return null;

  return (
    <div className="vm-incoming-card" role="alert" aria-live="assertive">
      <div>
        <div className="vm-section-title">Incoming direct call</div>
        <p className="vm-section-desc" style={{ marginBottom: 0 }}>
          {call.name || 'Someone'} is inviting you to a one-to-one video conversation.
        </p>
      </div>
      <div className="vm-row">
        <button type="button" className="vm-btn vm-btn--primary" style={{ flex: 1 }} onClick={answerCall}>
          <Phone fontSize="small" />
          <span>Answer</span>
        </button>
        <button type="button" className="vm-btn vm-btn--secondary" onClick={leaveCall} aria-label="Decline incoming call">
          <PhoneDisabled fontSize="small" />
          <span>Decline</span>
        </button>
      </div>
    </div>
  );
};

export default Notifications;
