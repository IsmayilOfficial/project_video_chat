import React from 'react';
import { Typography } from '@material-ui/core';
import { makeStyles } from '@material-ui/core/styles';
import VideoPlayer from './components/VideoPlayer';
import Sidebar from './components/Sidebar';
import Notifications from './components/Notifications';

const useStyles = makeStyles(() => ({
  app: { minHeight: '100vh', width: '100%', padding: '48px 24px 64px', boxSizing: 'border-box', color: '#f8fafc' },
  shell: { width: '100%', maxWidth: 1180, margin: '0 auto' },
  header: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 20, marginBottom: 34 },
  brand: { display: 'flex', alignItems: 'center', gap: 14 },
  mark: { width: 46, height: 46, borderRadius: 15, display: 'grid', placeItems: 'center', color: '#fff', fontSize: 22, fontWeight: 800, background: 'linear-gradient(135deg, #7c5cff, #35c6f4)', boxShadow: '0 8px 30px rgba(83, 112, 255, .3)' },
  eyebrow: { color: '#9ca9c4', fontSize: 11, fontWeight: 700, letterSpacing: '0.18em', textTransform: 'uppercase', marginBottom: 4 },
  title: { color: '#f8fafc', fontWeight: 800, letterSpacing: '-0.04em', lineHeight: 1 },
  status: { border: '1px solid rgba(112, 226, 187, .25)', background: 'rgba(31, 181, 132, .1)', color: '#70e2bb', borderRadius: 999, padding: '9px 14px', fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap' },
  intro: { color: '#a8b3ca', maxWidth: 650, fontSize: 15, lineHeight: 1.7, marginBottom: 26 },
  workspace: { display: 'grid', gridTemplateColumns: 'minmax(0, 1.55fr) minmax(320px, .85fr)', alignItems: 'start', gap: 24, '@media (max-width: 900px)': { gridTemplateColumns: '1fr' } },
  videoPanel: { minWidth: 0, border: '1px solid rgba(151, 169, 207, .15)', background: 'rgba(18, 25, 43, .78)', borderRadius: 24, padding: 22, boxShadow: '0 22px 70px rgba(0, 0, 0, .22)' },
  panelHeading: { color: '#f8fafc', fontWeight: 700, marginBottom: 5 },
  panelSubheading: { color: '#8f9bb5', fontSize: 13, marginBottom: 18 },
}));
const App = () => {
  const classes = useStyles();
  return (
    <main className={classes.app}>
      <div className={classes.shell}>
        <header className={classes.header}>
          <div className={classes.brand}>
            <div className={classes.mark}>V</div>
            <div><Typography className={classes.eyebrow}>Connect clearly</Typography><Typography variant="h4" className={classes.title}>VideoMeet</Typography></div>
          </div>
          <div className={classes.status}>● Secure peer connection</div>
        </header>
        <Typography className={classes.intro}>Create a room, invite your team with one link, and meet face to face. You can also make a direct one-to-one call using a participant ID.</Typography>
        <div className={classes.workspace}>
          <section className={classes.videoPanel}>
            <Typography variant="h6" className={classes.panelHeading}>Your meeting</Typography>
            <Typography className={classes.panelSubheading}>Your camera and the other participant appear here.</Typography>
            <VideoPlayer />
          </section>
          <Sidebar><Notifications /></Sidebar>
        </div>
      </div>
    </main>
  );
};
export default App;
