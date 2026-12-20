export const SPEAKING_THRESHOLD = 0.025;
export const SPEAKER_HOLD_MS = 1100;

export const computeRmsLevel = (samples) => {
  if (!samples || samples.length === 0) return 0;
  let sumSquares = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const val = samples[i];
    sumSquares += val * val;
  }
  return Math.sqrt(sumSquares / samples.length);
};

export const pickActiveSpeaker = (
  levelsById,
  {
    previousSpeakerId = null,
    lastSpokeAt = 0,
    threshold = SPEAKING_THRESHOLD,
    holdMs = SPEAKER_HOLD_MS,
    now = Date.now(),
  } = {},
) => {
  if (!levelsById || typeof levelsById !== 'object') {
    return { speakerId: null, lastSpokeAt: 0 };
  }

  let loudestId = null;
  let loudestLevel = 0;

  Object.entries(levelsById).forEach(([id, level]) => {
    if (typeof level === 'number' && level >= threshold && level > loudestLevel) {
      loudestId = id;
      loudestLevel = level;
    }
  });

  if (loudestId) {
    if (
      previousSpeakerId
      && previousSpeakerId !== loudestId
      && typeof levelsById[previousSpeakerId] === 'number'
      && levelsById[previousSpeakerId] >= threshold * 0.85
      && now - lastSpokeAt < holdMs
    ) {
      return { speakerId: previousSpeakerId, lastSpokeAt: now };
    }
    return { speakerId: loudestId, lastSpokeAt: now };
  }

  if (previousSpeakerId && Object.prototype.hasOwnProperty.call(levelsById, previousSpeakerId) && now - lastSpokeAt < holdMs) {
    return { speakerId: previousSpeakerId, lastSpokeAt };
  }

  return { speakerId: null, lastSpokeAt: 0 };
};

export const createActiveSpeakerMonitor = ({
  onSpeakerChange,
  pollIntervalMs = 180,
  threshold = SPEAKING_THRESHOLD,
  holdMs = SPEAKER_HOLD_MS,
} = {}) => {
  const AudioCtx = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
  if (!AudioCtx) {
    return {
      setStreams: () => {},
      destroy: () => {},
    };
  }

  let audioCtx = null;
  let destroyed = false;
  let currentSpeakerId = null;
  let lastSpokeAt = 0;
  const analyzers = new Map();

  const ensureContext = () => {
    if (!audioCtx && !destroyed) {
      try {
        audioCtx = new AudioCtx();
      } catch (e) {
        audioCtx = null;
      }
    }
    if (audioCtx && audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  };

  const cleanupEntry = (id) => {
    const entry = analyzers.get(id);
    if (!entry) return;
    try { entry.source.disconnect(); } catch (e) { /* ignore */ }
    try { entry.analyser.disconnect(); } catch (e) { /* ignore */ }
    analyzers.delete(id);
  };

  const setStreams = (streams = []) => {
    if (destroyed) return;
    const desiredIds = new Set();

    streams.forEach(({ id, stream }) => {
      if (!id || !stream || typeof stream.getAudioTracks !== 'function') return;
      const track = stream.getAudioTracks()[0];
      if (!track || track.readyState !== 'live' || !track.enabled) return;

      desiredIds.add(id);
      const existing = analyzers.get(id);
      if (existing && existing.trackId === track.id) return;

      if (existing) cleanupEntry(id);

      const ctx = ensureContext();
      if (!ctx) return;

      try {
        const audioOnlyStream = new MediaStream([track]);
        const source = ctx.createMediaStreamSource(audioOnlyStream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.4;
        source.connect(analyser);
        analyzers.set(id, {
          trackId: track.id,
          source,
          analyser,
          buffer: new Float32Array(analyser.fftSize),
        });
      } catch (e) {
        // Ignore browser media-source errors
      }
    });

    Array.from(analyzers.keys()).forEach((id) => {
      if (!desiredIds.has(id)) cleanupEntry(id);
    });

    if (analyzers.size === 0 && currentSpeakerId !== null) {
      currentSpeakerId = null;
      lastSpokeAt = 0;
      if (onSpeakerChange) onSpeakerChange(null);
    }
  };

  const timer = setInterval(() => {
    if (destroyed || analyzers.size === 0) return;
    const levelsById = {};
    analyzers.forEach((entry, id) => {
      if (typeof entry.analyser.getFloatTimeDomainData === 'function') {
        entry.analyser.getFloatTimeDomainData(entry.buffer);
        levelsById[id] = computeRmsLevel(entry.buffer);
      } else {
        const bytes = new Uint8Array(entry.analyser.fftSize);
        entry.analyser.getByteTimeDomainData(bytes);
        const floats = new Float32Array(bytes.length);
        for (let i = 0; i < bytes.length; i += 1) {
          floats[i] = (bytes[i] - 128) / 128;
        }
        levelsById[id] = computeRmsLevel(floats);
      }
    });

    const next = pickActiveSpeaker(levelsById, {
      previousSpeakerId: currentSpeakerId,
      lastSpokeAt,
      threshold,
      holdMs,
      now: Date.now(),
    });
    lastSpokeAt = next.lastSpokeAt;
    if (next.speakerId !== currentSpeakerId) {
      currentSpeakerId = next.speakerId;
      if (onSpeakerChange) onSpeakerChange(currentSpeakerId);
    }
  }, pollIntervalMs);

  const destroy = () => {
    destroyed = true;
    clearInterval(timer);
    Array.from(analyzers.keys()).forEach(cleanupEntry);
    if (audioCtx && typeof audioCtx.close === 'function') {
      audioCtx.close().catch(() => {});
    }
    audioCtx = null;
  };

  return { setStreams, destroy };
};
