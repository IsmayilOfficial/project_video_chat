export const NOISE_SUPPRESSION_STORAGE_KEY = 'videomeet:noise-suppression';
export const ECHO_CANCELLATION_STORAGE_KEY = 'videomeet:echo-cancellation';

export const readBooleanPref = (key, fallback = true) => {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return fallback;
  } catch (error) {
    return fallback;
  }
};

export const writeBooleanPref = (key, value) => {
  try {
    window.localStorage.setItem(key, value ? 'true' : 'false');
  } catch (error) {
    // Ignore storage quota / privacy mode errors
  }
};

export const buildAudioConstraints = ({
  deviceId = '',
  noiseSuppression = true,
  echoCancellation = true,
} = {}) => ({
  ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
  noiseSuppression: Boolean(noiseSuppression),
  echoCancellation: Boolean(echoCancellation),
});

export const applyAudioConstraintsToTrack = async (track, { noiseSuppression, echoCancellation }) => {
  if (!track || typeof track.applyConstraints !== 'function') {
    return false;
  }
  try {
    await track.applyConstraints({
      noiseSuppression: Boolean(noiseSuppression),
      echoCancellation: Boolean(echoCancellation),
    });
    return true;
  } catch (error) {
    return false;
  }
};
