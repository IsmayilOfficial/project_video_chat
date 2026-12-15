import React, { useContext } from 'react';
import { Typography, Paper } from '@material-ui/core';
import { makeStyles } from '@material-ui/core/styles';
import { SocketContext } from '../Context';

const useStyles = makeStyles(() => ({
  gridContainer: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', gap: 16, width: '100%' },
  paper: { minWidth: 0, overflow: 'hidden', padding: 12, borderRadius: 18, background: '#0b1120', border: '1px solid rgba(151, 169, 207, .16)', boxShadow: 'none' },
  video: { display: 'block', width: '100%', aspectRatio: '16 / 10', objectFit: 'cover', background: '#080d18', borderRadius: 12 },
  participant: { color: '#e7ecf7', fontSize: 13, fontWeight: 700, padding: '4px 2px 10px' },
  empty: { display: 'grid', placeItems: 'center', minHeight: 260, borderRadius: 16, border: '1px dashed rgba(151, 169, 207, .25)', color: '#8491ac', textAlign: 'center', padding: 24 },
  error: { color: '#ff9eaa', fontSize: 13, lineHeight: 1.6, marginTop: 12 },
}));
const VideoPlayer = () => {
  const { name, callAccepted, myVideo, userVideo, callEnded, stream, call, mediaError } = useContext(SocketContext);
  const classes = useStyles();
  return (
    <div className={classes.gridContainer}>
      {stream && <Paper className={classes.paper}><Typography className={classes.participant}>{name || 'You'} · You</Typography><video playsInline muted ref={myVideo} autoPlay className={classes.video} /></Paper>}
      {callAccepted && !callEnded && <Paper className={classes.paper}><Typography className={classes.participant}>{call.name || 'Participant'}</Typography><video playsInline ref={userVideo} autoPlay className={classes.video} /></Paper>}
      {!stream && <div className={classes.empty}><div><Typography variant="h6">Camera preview will appear here</Typography><Typography variant="body2">Allow camera and microphone access to get started.</Typography>{mediaError && <Typography className={classes.error}>{mediaError}</Typography>}</div></div>}
      {stream && mediaError && <Typography className={classes.error}>{mediaError}</Typography>}
    </div>
  );
};
export default VideoPlayer;
