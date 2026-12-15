import React, { useContext } from 'react';
import { Button, Typography } from '@material-ui/core';
import { makeStyles } from '@material-ui/core/styles';
import { SocketContext } from '../Context';

const useStyles = makeStyles(() => ({
  incoming: { marginTop: 18, padding: 16, borderRadius: 15, background: 'rgba(115, 87, 245, .12)', border: '1px solid rgba(130, 111, 255, .3)' },
  title: { color: '#f3f6ff', fontSize: 14, fontWeight: 700, marginBottom: 5 },
  message: { color: '#aab5ce', fontSize: 12, marginBottom: 13 },
  button: { borderRadius: 10, textTransform: 'none', fontWeight: 700, background: '#7357f5', boxShadow: 'none', '&:hover': { background: '#684be9', boxShadow: 'none' } },
}));
const Notifications = () => {
  const { answerCall, call, callAccepted } = useContext(SocketContext);
  const classes = useStyles();
  return <>{call.isReceivingCall && !callAccepted && <div className={classes.incoming}><Typography className={classes.title}>Incoming call</Typography><Typography className={classes.message}>{call.name || 'Someone'} is inviting you to a conversation.</Typography><Button variant="contained" color="primary" fullWidth className={classes.button} onClick={answerCall}>Answer call</Button></div>}</>;
};
export default Notifications;
