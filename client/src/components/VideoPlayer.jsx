import React, { useContext } from 'react';
import { Typography, Paper } from '@material-ui/core';
import { makeStyles } from '@material-ui/core/styles';
import { SocketContext } from '../Context';

const useStyles = makeStyles(() => ({
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', gap: 16, width: '100%' },
  paper: { minWidth: 0, overflow: 'hidden', padding: 12, borderRadius: 18, background: '#0b1120', border: '1px solid rgba(151, 169, 207, .16)', boxShadow: 'none' },
  video: { display: 'block', width: '100%', aspectRatio: '16 / 10', objectFit: 'cover', background: '#080d18', borderRadius: 12 },
  participant: { color: '#e7ecf7', fontSize: 13, fontWeight: 700, padding: '4px 2px 10px' },
  empty: { display: 'grid', placeItems: 'center', minHeight: 260, borderRadius: 16, border: '1px dashed rgba(151, 169, 207, .25)', color: '#8491ac', textAlign: 'center', padding: 24 },
  error: { color: '#ff9eaa', fontSize: 13, lineHeight: 1.6, marginTop: 12 },
  roomLabel: { color: '#8f9bb5', fontSize: 12, marginBottom: 14 },
}));
const VideoPlayer = () => {
  const { name, callAccepted, myVideo, userVideo, callEnded, previewStream, remoteStream, roomParticipants, roomId, joinedRoom, call, mediaError } = useContext(SocketContext);
  const classes = useStyles();
  return (
    <>
      {roomId && <Typography className={classes.roomLabel}>{joinedRoom ? `Room · ${roomId} · ${roomParticipants.length + 1} participant(s)` : `Joining room · ${roomId}…`}</Typography>}
      <div className={classes.grid}>
        {previewStream && <Paper className={classes.paper}><Typography className={classes.participant}>{name || 'You'} · You</Typography><video playsInline muted ref={(element) => { if (element && element.srcObject !== previewStream) element.srcObject = previewStream; }} autoPlay className={classes.video} /></Paper>}
        {callAccepted && !callEnded && remoteStream && <Paper className={classes.paper}><Typography className={classes.participant}>{call.name || 'Participant'}</Typography><video playsInline ref={(element) => { if (element && element.srcObject !== remoteStream) element.srcObject = remoteStream; }} autoPlay className={classes.video} /></Paper>}
        {roomParticipants.map((participant) => participant.stream && <Paper className={classes.paper} key={participant.id}><Typography className={classes.participant}>{participant.name}</Typography><video playsInline ref={(element) => { if (element && element.srcObject !== participant.stream) element.srcObject = participant.stream; }} autoPlay className={classes.video} /></Paper>)}
        {!previewStream && <div className={classes.empty}><div><Typography variant="h6">Camera preview will appear here</Typography><Typography variant="body2">Allow camera and microphone access to get started.</Typography>{mediaError && <Typography className={classes.error}>{mediaError}</Typography>}</div></div>}
      </div>
      {mediaError && previewStream && <Typography className={classes.error}>{mediaError}</Typography>}
    </>
  );
};
export default VideoPlayer;
