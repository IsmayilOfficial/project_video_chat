export const SOUNDBOARD_MUTED_STORAGE_KEY = 'videomeet:soundboard-muted';

export const SOUNDBOARD_EFFECTS = [
  { id: 'applause', label: 'Applause', emoji: '👏', description: 'Warm room applause' },
  { id: 'ba-dum-tss', label: 'Ba-dum-tss', emoji: '🥁', description: 'Rimshot punchline' },
  { id: 'chime', label: 'Celebration', emoji: '✨', description: 'Sparkling celebration chimes' },
  { id: 'tada', label: 'Ta-da!', emoji: '🎉', description: 'Upbeat fanfare chord' },
];

export const getSoundEffectMeta = (effectId) => (
  SOUNDBOARD_EFFECTS.find((item) => item.id === effectId) || null
);

let sharedAudioCtx = null;

const getAudioContext = () => {
  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === 'suspended' && typeof sharedAudioCtx.resume === 'function') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
};

const createNoiseBuffer = (ctx, durationSec) => {
  const frameCount = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, frameCount, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < frameCount; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
};

const playApplause = (ctx, masterGain) => {
  const now = ctx.currentTime;
  const noiseBuffer = createNoiseBuffer(ctx, 1.8);
  const clapCount = 16;

  for (let i = 0; i < clapCount; i += 1) {
    const startOffset = (i * 0.085) + (Math.random() * 0.04);
    const burstStart = now + startOffset;
    const burstDuration = 0.14 + Math.random() * 0.12;

    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(950 + Math.random() * 1300, burstStart);
    filter.Q.setValueAtTime(1.1 + Math.random() * 0.9, burstStart);

    const envelope = ctx.createGain();
    const fadeFactor = i < 3 ? 0.65 : (i > clapCount - 5 ? 0.5 : 0.95);
    const peak = (0.08 + Math.random() * 0.05) * fadeFactor;
    envelope.gain.setValueAtTime(0.0001, burstStart);
    envelope.gain.exponentialRampToValueAtTime(peak, burstStart + 0.015);
    envelope.gain.exponentialRampToValueAtTime(0.0001, burstStart + burstDuration);

    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(masterGain);

    source.start(burstStart);
    source.stop(burstStart + burstDuration + 0.02);
  }
};

const playBaDumTss = (ctx, masterGain) => {
  const now = ctx.currentTime;

  const scheduleTom = (startTime, startFreq, endFreq, duration) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(startFreq, startTime);
    osc.frequency.exponentialRampToValueAtTime(endFreq, startTime + duration);

    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.exponentialRampToValueAtTime(0.45, startTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  };

  scheduleTom(now, 175, 92, 0.13);
  scheduleTom(now + 0.17, 138, 68, 0.16);

  // Snare snap on "dum"
  const snareBuffer = createNoiseBuffer(ctx, 0.12);
  const snareSource = ctx.createBufferSource();
  snareSource.buffer = snareBuffer;
  const snareFilter = ctx.createBiquadFilter();
  snareFilter.type = 'bandpass';
  snareFilter.frequency.setValueAtTime(1800, now + 0.17);
  const snareGain = ctx.createGain();
  snareGain.gain.setValueAtTime(0.22, now + 0.17);
  snareGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
  snareSource.connect(snareFilter);
  snareFilter.connect(snareGain);
  snareGain.connect(masterGain);
  snareSource.start(now + 0.17);
  snareSource.stop(now + 0.29);

  // Cymbal "tss"
  const cymbalStart = now + 0.36;
  const cymbalBuffer = createNoiseBuffer(ctx, 0.65);
  const cymbalSource = ctx.createBufferSource();
  cymbalSource.buffer = cymbalBuffer;
  const cymbalFilter = ctx.createBiquadFilter();
  cymbalFilter.type = 'highpass';
  cymbalFilter.frequency.setValueAtTime(5200, cymbalStart);
  const cymbalGain = ctx.createGain();
  cymbalGain.gain.setValueAtTime(0.001, cymbalStart);
  cymbalGain.gain.exponentialRampToValueAtTime(0.32, cymbalStart + 0.012);
  cymbalGain.gain.exponentialRampToValueAtTime(0.0001, cymbalStart + 0.58);

  cymbalSource.connect(cymbalFilter);
  cymbalFilter.connect(cymbalGain);
  cymbalGain.connect(masterGain);
  cymbalSource.start(cymbalStart);
  cymbalSource.stop(cymbalStart + 0.6);
};

const playCelebrationChimes = (ctx, masterGain) => {
  const now = ctx.currentTime;
  const notes = [523.25, 659.25, 783.99, 987.77, 1046.5, 1318.51];

  notes.forEach((freq, idx) => {
    const start = now + idx * 0.085;
    const duration = 0.72;

    const osc = ctx.createOscillator();
    const overtone = ctx.createOscillator();
    const gain = ctx.createGain();
    const overtoneGain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, start);

    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(freq * 2, start);

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.24, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    overtoneGain.gain.setValueAtTime(0.06, start);
    overtoneGain.gain.exponentialRampToValueAtTime(0.0001, start + 0.25);

    osc.connect(gain);
    overtone.connect(overtoneGain);
    overtoneGain.connect(gain);
    gain.connect(masterGain);

    osc.start(start);
    overtone.start(start);
    osc.stop(start + duration + 0.02);
    overtone.stop(start + 0.28);
  });
};

const playTada = (ctx, masterGain) => {
  const now = ctx.currentTime;

  const scheduleVoice = (freq, start, duration, peakGain) => {
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, start);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2200, start);

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(peakGain, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(masterGain);

    osc.start(start);
    osc.stop(start + duration + 0.02);
  };

  // Pickup note
  scheduleVoice(392.0, now, 0.14, 0.14);
  // Bright major chord
  [523.25, 659.25, 783.99, 1046.5].forEach((freq) => {
    scheduleVoice(freq, now + 0.16, 0.72, 0.11);
  });
};

export const playSoundEffect = (effectId) => {
  const meta = getSoundEffectMeta(effectId);
  if (!meta) return false;
  const ctx = getAudioContext();
  if (!ctx) return false;

  const masterGain = ctx.createGain();
  masterGain.gain.setValueAtTime(0.75, ctx.currentTime);
  masterGain.connect(ctx.destination);

  if (meta.id === 'applause') {
    playApplause(ctx, masterGain);
  } else if (meta.id === 'ba-dum-tss') {
    playBaDumTss(ctx, masterGain);
  } else if (meta.id === 'chime') {
    playCelebrationChimes(ctx, masterGain);
  } else if (meta.id === 'tada') {
    playTada(ctx, masterGain);
  }

  return true;
};
