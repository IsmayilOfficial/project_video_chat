const PREFERRED_MIME_TYPES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
  'video/mp4',
];

export const pickSupportedMimeType = (isTypeSupportedFn) => {
  const check = typeof isTypeSupportedFn === 'function'
    ? isTypeSupportedFn
    : (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
      ? (type) => MediaRecorder.isTypeSupported(type)
      : null);

  if (!check) return '';
  for (let i = 0; i < PREFERRED_MIME_TYPES.length; i += 1) {
    if (check(PREFERRED_MIME_TYPES[i])) return PREFERRED_MIME_TYPES[i];
  }
  return '';
};

export const getFileExtensionForMime = (mimeType = '') => (
  mimeType.toLowerCase().includes('mp4') ? 'mp4' : 'webm'
);

export const buildRecordingFilename = (roomOrLabel, mimeType = 'video/webm', date = new Date()) => {
  const safeSlug = String(roomOrLabel || 'meeting')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36) || 'meeting';

  const pad = (n) => String(n).padStart(2, '0');
  const stamp = [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    '-',
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join('');

  return `videomeet-${safeSlug}-${stamp}.${getFileExtensionForMime(mimeType)}`;
};

export const formatRecordingDuration = (durationMs) => {
  const totalSeconds = Math.max(0, Math.floor((durationMs || 0) / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
};

export const formatFileSize = (bytes) => {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const drawVideoFitted = (ctx, videoEl, x, y, w, h, { contain = false, mirror = false } = {}) => {
  const vw = videoEl.videoWidth || 0;
  const vh = videoEl.videoHeight || 0;
  if (!vw || !vh) return false;

  const scale = contain ? Math.min(w / vw, h / vh) : Math.max(w / vw, h / vh);
  const drawW = vw * scale;
  const drawH = vh * scale;
  const drawX = x + (w - drawW) * 0.5;
  const drawY = y + (h - drawH) * 0.5;

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  if (mirror) {
    ctx.translate(x + w, y);
    ctx.scale(-1, 1);
    ctx.drawImage(videoEl, (w - drawW) * 0.5, (h - drawH) * 0.5, drawW, drawH);
  } else {
    ctx.drawImage(videoEl, drawX, drawY, drawW, drawH);
  }
  ctx.restore();
  return true;
};

const drawTileFallback = (ctx, x, y, w, h, label) => {
  ctx.save();
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(x, y, w, h);
  const initial = (label || 'P').trim().charAt(0).toUpperCase() || 'P';
  const radius = Math.min(w, h) * 0.14;
  ctx.beginPath();
  ctx.arc(x + w * 0.5, y + h * 0.48, radius, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(59, 130, 246, 0.22)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(147, 197, 253, 0.45)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#e2e8f0';
  ctx.font = `600 ${Math.max(16, Math.round(radius * 0.85))}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(initial, x + w * 0.5, y + h * 0.48);
  ctx.restore();
};

const drawTileLabel = (ctx, x, y, w, h, label) => {
  if (!label) return;
  ctx.save();
  const barH = 34;
  const grad = ctx.createLinearGradient(0, y + h - barH - 12, 0, y + h);
  grad.addColorStop(0, 'rgba(4, 7, 13, 0)');
  grad.addColorStop(1, 'rgba(4, 7, 13, 0.82)');
  ctx.fillStyle = grad;
  ctx.fillRect(x, y + h - barH - 12, w, barH + 12);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '600 14px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText(String(label).slice(0, 32), x + 12, y + h - 10);
  ctx.restore();
};

export const createMeetingRecorder = ({
  getParticipants,
  roomLabel,
  onStop,
  onError,
}) => {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('MediaRecorder is not supported in this browser.');
  }

  const width = 1280;
  const height = 720;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  const videoEls = new Map();
  const audioSources = new Map();
  let audioCtx = null;
  let audioDest = null;

  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass) {
      audioCtx = new AudioContextClass();
      audioDest = audioCtx.createMediaStreamDestination();
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
    }
  } catch (e) {
    audioCtx = null;
    audioDest = null;
  }

  const syncMediaElements = (entries) => {
    const activeIds = new Set(entries.map((entry) => entry.id));

    Array.from(videoEls.keys()).forEach((id) => {
      if (!activeIds.has(id)) {
        const el = videoEls.get(id);
        el.srcObject = null;
        videoEls.delete(id);
      }
    });

    Array.from(audioSources.keys()).forEach((id) => {
      if (!activeIds.has(id)) {
        const record = audioSources.get(id);
        try { record.node.disconnect(); } catch (e) { /* ignore */ }
        audioSources.delete(id);
      }
    });

    entries.forEach((entry) => {
      const videoTrack = entry.videoStream && entry.videoStream.getVideoTracks
        ? entry.videoStream.getVideoTracks()[0]
        : null;
      let el = videoEls.get(entry.id);
      if (videoTrack) {
        if (!el) {
          el = document.createElement('video');
          el.muted = true;
          el.playsInline = true;
          el.autoplay = true;
          videoEls.set(entry.id, el);
        }
        if (el.dataset.trackId !== videoTrack.id) {
          el.dataset.trackId = videoTrack.id;
          el.srcObject = new MediaStream([videoTrack]);
          el.play().catch(() => {});
        }
      } else if (el) {
        el.srcObject = null;
        videoEls.delete(entry.id);
      }

      if (audioDest && audioCtx) {
        const audioTrack = entry.audioStream && entry.audioStream.getAudioTracks
          ? entry.audioStream.getAudioTracks()[0]
          : null;
        const existing = audioSources.get(entry.id);
        if (audioTrack && (!existing || existing.trackId !== audioTrack.id)) {
          if (existing) {
            try { existing.node.disconnect(); } catch (e) { /* ignore */ }
          }
          try {
            const sourceNode = audioCtx.createMediaStreamSource(new MediaStream([audioTrack]));
            sourceNode.connect(audioDest);
            audioSources.set(entry.id, { trackId: audioTrack.id, node: sourceNode });
          } catch (e) {
            // Ignore tracks that cannot be attached to AudioContext
          }
        } else if (!audioTrack && existing) {
          try { existing.node.disconnect(); } catch (e) { /* ignore */ }
          audioSources.delete(entry.id);
        }
      }
    });
  };

  let stopped = false;
  let timerId = null;

  const drawFrame = () => {
    if (stopped || !ctx) return;
    const entries = (typeof getParticipants === 'function' ? getParticipants() : []) || [];
    syncMediaElements(entries);

    ctx.fillStyle = '#070a10';
    ctx.fillRect(0, 0, width, height);

    if (entries.length === 0) {
      drawTileFallback(ctx, 0, 0, width, height, 'Meeting');
      return;
    }

    const padding = 14;
    const gap = 12;
    const spotlight = entries.find((e) => e.isSpotlight || e.isSharingScreen);

    if (spotlight && entries.length > 1) {
      const others = entries.filter((e) => e.id !== spotlight.id);
      const stripW = 280;
      const mainX = padding;
      const mainY = padding;
      const mainW = width - padding * 2 - stripW - gap;
      const mainH = height - padding * 2;

      const mainEl = videoEls.get(spotlight.id);
      const mainVideoShown = spotlight.videoEnabled && mainEl && drawVideoFitted(ctx, mainEl, mainX, mainY, mainW, mainH, {
        contain: Boolean(spotlight.isSharingScreen),
        mirror: Boolean(spotlight.mirrored && !spotlight.isSharingScreen),
      });
      if (!mainVideoShown) drawTileFallback(ctx, mainX, mainY, mainW, mainH, spotlight.label);
      drawTileLabel(ctx, mainX, mainY, mainW, mainH, spotlight.label);

      const stripX = mainX + mainW + gap;
      const slotH = Math.min(180, (mainH - gap * Math.max(0, others.length - 1)) / Math.max(1, others.length));
      others.forEach((entry, idx) => {
        const y = padding + idx * (slotH + gap);
        if (y + slotH > height - padding + 1) return;
        const el = videoEls.get(entry.id);
        const shown = entry.videoEnabled && el && drawVideoFitted(ctx, el, stripX, y, stripW, slotH, {
          contain: Boolean(entry.isSharingScreen),
          mirror: Boolean(entry.mirrored && !entry.isSharingScreen),
        });
        if (!shown) drawTileFallback(ctx, stripX, y, stripW, slotH, entry.label);
        drawTileLabel(ctx, stripX, y, stripW, slotH, entry.label);
      });
      return;
    }

    const cols = entries.length === 1 ? 1 : (entries.length <= 4 ? 2 : 3);
    const rows = Math.ceil(entries.length / cols);
    const cellW = (width - padding * 2 - gap * (cols - 1)) / cols;
    const cellH = (height - padding * 2 - gap * (rows - 1)) / rows;

    entries.forEach((entry, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const x = padding + col * (cellW + gap);
      const y = padding + row * (cellH + gap);
      const el = videoEls.get(entry.id);
      const shown = entry.videoEnabled && el && drawVideoFitted(ctx, el, x, y, cellW, cellH, {
        contain: Boolean(entry.isSharingScreen),
        mirror: Boolean(entry.mirrored && !entry.isSharingScreen),
      });
      if (!shown) drawTileFallback(ctx, x, y, cellW, cellH, entry.label);
      drawTileLabel(ctx, x, y, cellW, cellH, entry.label);
    });
  };

  drawFrame();
  timerId = setInterval(drawFrame, 1000 / 30);

  const canvasStream = typeof canvas.captureStream === 'function' ? canvas.captureStream(30) : null;
  const combinedTracks = [];
  if (canvasStream) {
    canvasStream.getVideoTracks().forEach((track) => combinedTracks.push(track));
  }
  if (audioDest && audioDest.stream) {
    audioDest.stream.getAudioTracks().forEach((track) => combinedTracks.push(track));
  }

  if (combinedTracks.length === 0) {
    clearInterval(timerId);
    throw new Error('No video or audio tracks are available to record.');
  }

  const combinedStream = new MediaStream(combinedTracks);
  const mimeType = pickSupportedMimeType();
  const recorderOptions = mimeType ? { mimeType } : undefined;
  const mediaRecorder = new MediaRecorder(combinedStream, recorderOptions);
  const chunks = [];
  const startedAt = Date.now();

  const cleanup = () => {
    stopped = true;
    if (timerId) {
      clearInterval(timerId);
      timerId = null;
    }
    videoEls.forEach((el) => { el.srcObject = null; });
    videoEls.clear();
    audioSources.forEach((rec) => {
      try { rec.node.disconnect(); } catch (e) { /* ignore */ }
    });
    audioSources.clear();
    combinedStream.getTracks().forEach((track) => track.stop());
    if (audioCtx) {
      audioCtx.close().catch(() => {});
      audioCtx = null;
    }
  };

  mediaRecorder.ondataavailable = (event) => {
    if (event.data && event.data.size > 0) {
      chunks.push(event.data);
    }
  };

  mediaRecorder.onerror = () => {
    cleanup();
    if (typeof onError === 'function') {
      onError(new Error('Recording stopped unexpectedly due to a browser media error.'));
    }
  };

  mediaRecorder.onstop = () => {
    const durationMs = Math.max(0, Date.now() - startedAt);
    const resolvedMime = mediaRecorder.mimeType || mimeType || 'video/webm';
    cleanup();
    const blob = new Blob(chunks, { type: resolvedMime });
    const filename = buildRecordingFilename(roomLabel, resolvedMime, new Date());
    if (typeof onStop === 'function') {
      onStop({
        blob,
        filename,
        mimeType: resolvedMime,
        sizeBytes: blob.size,
        durationMs,
        createdAt: new Date().toISOString(),
      });
    }
  };

  mediaRecorder.start(1000);

  return {
    startedAt,
    mimeType: mediaRecorder.mimeType || mimeType || 'video/webm',
    stop: () => {
      if (mediaRecorder.state !== 'inactive') {
        mediaRecorder.stop();
      } else {
        cleanup();
      }
    },
  };
};
