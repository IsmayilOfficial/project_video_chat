import React, { useState, useContext } from 'react';
import { Button, TextField, Grid, Typography, Container, Paper } from '@material-ui/core';
import { CopyToClipboard } from 'react-copy-to-clipboard';
import { Assignment, Phone, PhoneDisabled, Mic, MicOff, Videocam, VideocamOff } from '@material-ui/icons';
import { makeStyles } from '@material-ui/core/styles';
import { SocketContext } from '../Context';

const useStyles = makeStyles(() => ({
  container: { width: '100%', margin: 0, padding: 0, minWidth: 0 },
  paper: { padding: 22, borderRadius: 24, background: 'rgba(18, 25, 43, .78)', border: '1px solid rgba(151, 169, 207, .15)', boxShadow: '0 22px 70px rgba(0, 0, 0, .22)', color: '#f8fafc' },
  section: { padding: '2px 0 20px', '& + &': { borderTop: '1px solid rgba(151, 169, 207, .13)', paddingTop: 20 } },
  heading: { color: '#f3f6ff', fontSize: 15, fontWeight: 700, marginBottom: 5 },
  helper: { color: '#8f9bb5', fontSize: 12, marginBottom: 15, lineHeight: 1.5 },
  field: { marginBottom: 13, '& .MuiInputBase-root': { color: '#f8fafc', background: 'rgba(6, 12, 25, .55)', borderRadius: 10 }, '& .MuiInputLabel-root': { color: '#8f9bb5' }, '& .MuiOutlinedInput-notchedOutline': { borderColor: 'rgba(151, 169, 207, .24)' }, '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: 'rgba(151, 169, 207, .5)' } },
  button: { minHeight: 44, borderRadius: 11, textTransform: 'none', fontWeight: 700, boxShadow: 'none' },
  primary: { background: 'linear-gradient(100deg, #7357f5, #4b83f5)', color: '#fff', '&:hover': { background: 'linear-gradient(100deg, #684be9, #4076e8)', boxShadow: 'none' } },
  secondary: { background: '#e65d78', color: '#fff', '&:hover': { background: '#d94c68' } },
  deviceRow: { display: 'flex', gap: 10 },
  deviceButton: { flex: 1, minWidth: 0, minHeight: 42, borderRadius: 10, color: '#dbe4f8', background: 'rgba(90, 107, 145, .2)', textTransform: 'none', fontSize: 12, fontWeight: 700, boxShadow: 'none', '&:hover': { background: 'rgba(105, 123, 165, .3)', boxShadow: 'none' }, '&.Mui-disabled': { color: '#64708a', background: 'rgba(90, 107, 145, .08)' } },
}));
const Sidebar = ({ children }) => {
  const { me, callAccepted, name, setName, callEnded, leaveCall, callUser, stream, audioEnabled, videoEnabled, toggleAudio, toggleVideo } = useContext(SocketContext);
  const [idToCall, setIdToCall] = useState('');
  const classes = useStyles();
  return (
    <Container className={classes.container}>
      <Paper elevation={0} className={classes.paper}>
        <form onSubmit={(event) => event.preventDefault()} autoComplete="off">
          <Grid container>
            <Grid item xs={12} className={classes.section}>
              <Typography className={classes.heading}>Your profile</Typography>
              <Typography className={classes.helper}>Choose the name other people will see.</Typography>
              <TextField className={classes.field} label="Your name" value={name} onChange={(e) => setName(e.target.value)} fullWidth variant="outlined" size="small" />
              <CopyToClipboard text={me || ''}><Button className={classes.button} variant="contained" fullWidth startIcon={<Assignment />}>Copy your call ID</Button></CopyToClipboard>
            </Grid>
            <Grid item xs={12} className={classes.section}>
              <Typography className={classes.heading}>Audio & video</Typography>
              <Typography className={classes.helper}>Turn your microphone or camera on and off at any time.</Typography>
              <div className={classes.deviceRow}>
                <Button className={classes.deviceButton} variant="contained" disabled={!stream} onClick={toggleAudio} startIcon={audioEnabled ? <Mic /> : <MicOff />}>{audioEnabled ? 'Mic on' : 'Mic off'}</Button>
                <Button className={classes.deviceButton} variant="contained" disabled={!stream} onClick={toggleVideo} startIcon={videoEnabled ? <Videocam /> : <VideocamOff />}>{videoEnabled ? 'Camera on' : 'Camera off'}</Button>
              </div>
            </Grid>
            <Grid item xs={12} className={classes.section}>
              <Typography className={classes.heading}>Start a conversation</Typography>
              <Typography className={classes.helper}>Paste the call ID shared by the person you want to reach.</Typography>
              <TextField className={classes.field} label="Participant call ID" value={idToCall} onChange={(e) => setIdToCall(e.target.value)} fullWidth variant="outlined" size="small" />
              {callAccepted && !callEnded
                ? <Button className={classes.button} variant="contained" fullWidth startIcon={<PhoneDisabled />} onClick={leaveCall} classes={{ contained: classes.secondary }}>End call</Button>
                : <Button className={classes.button} variant="contained" fullWidth startIcon={<Phone />} onClick={() => callUser(idToCall)} classes={{ contained: classes.primary }} disabled={!idToCall.trim()}>Call participant</Button>}
            </Grid>
          </Grid>
        </form>
        {children}
      </Paper>
    </Container>
  );
};
export default Sidebar;
