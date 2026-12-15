export const BACKGROUND_BLUR_OPTIONS = [
  { id: 'off', label: 'Off', blurPx: 0 },
  { id: 'soft', label: 'Soft', blurPx: 10 },
  { id: 'strong', label: 'Strong', blurPx: 20 },
];

export const VIDEO_FILTER_OPTIONS = [
  { id: 'none', label: 'Natural', cssFilter: 'none' },
  { id: 'studio', label: 'Studio', cssFilter: 'brightness(1.06) contrast(1.06) saturate(1.12) sepia(0.08)' },
  { id: 'crisp', label: 'Crisp', cssFilter: 'brightness(1.04) contrast(1.08) saturate(0.95) hue-rotate(-6deg)' },
  { id: 'mono', label: 'Mono', cssFilter: 'grayscale(1) contrast(1.14) brightness(1.03)' },
  { id: 'cinematic', label: 'Cinema', cssFilter: 'contrast(1.16) saturate(1.08) brightness(0.96) sepia(0.14)' },
];

export const getBlurOption = (id) => (
  BACKGROUND_BLUR_OPTIONS.find((opt) => opt.id === id) || BACKGROUND_BLUR_OPTIONS[0]
);

export const getFilterOption = (id) => (
  VIDEO_FILTER_OPTIONS.find((opt) => opt.id === id) || VIDEO_FILTER_OPTIONS[0]
);

export const createVideoEffectsProcessor = (sourceStream, initialOptions = {}) => {
  let options = {
    blur: initialOptions.blur || 'off',
    filter: initialOptions.filter || 'none',
  };

  const sourceVideo = document.createElement('video');
  sourceVideo.muted = true;
  sourceVideo.playsInline = true;
  sourceVideo.autoplay = true;

  const setVideoSource = (stream) => {
    const videoTracks = stream && stream.getVideoTracks ? stream.getVideoTracks() : [];
    sourceVideo.srcObject = videoTracks.length > 0 ? new MediaStream([videoTracks[0]]) : null;
    sourceVideo.play().catch(() => {});
  };
  setVideoSource(sourceStream);

  const outputCanvas = document.createElement('canvas');
  const firstTrack = sourceStream && sourceStream.getVideoTracks && sourceStream.getVideoTracks()[0];
  const initialSettings = firstTrack && firstTrack.getSettings ? firstTrack.getSettings() : {};
  outputCanvas.width = initialSettings.width || 640;
  outputCanvas.height = initialSettings.height || 400;

  const outCtx = outputCanvas.getContext('2d');
  const blurCanvas = document.createElement('canvas');
  const blurCtx = blurCanvas.getContext('2d');
  const fgCanvas = document.createElement('canvas');
  const fgCtx = fgCanvas.getContext('2d');

  let destroyed = false;
  let rafId = null;
  let timerId = null;

  // Portrait oval state (normalized 0..1) — smoothed over time, optionally guided by FaceDetector
  const portrait = { cx: 0.5, cy: 0.45, rx: 0.27, ry: 0.42 };
  const targetPortrait = { cx: 0.5, cy: 0.45, rx: 0.27, ry: 0.42 };
  let lastDetectAt = 0;
  let detecting = false;

  const faceDetector = typeof window !== 'undefined' && typeof window.FaceDetector === 'function'
    ? new window.FaceDetector({ fastMode: true, maxDetectedFaces: 1 })
    : null;

  const syncDimensions = () => {
    const w = sourceVideo.videoWidth || outputCanvas.width || 640;
    const h = sourceVideo.videoHeight || outputCanvas.height || 400;
    if (outputCanvas.width !== w || outputCanvas.height !== h) {
      outputCanvas.width = w;
      outputCanvas.height = h;
      blurCanvas.width = w;
      blurCanvas.height = h;
      fgCanvas.width = w;
      fgCanvas.height = h;
    } else if (blurCanvas.width !== w || fgCanvas.width !== w) {
      blurCanvas.width = w;
      blurCanvas.height = h;
      fgCanvas.width = w;
      fgCanvas.height = h;
    }
    return { w, h };
  };

  const maybeDetectFace = (now) => {
    if (!faceDetector || detecting || now - lastDetectAt < 180) return;
    if (sourceVideo.readyState < 2) return;
    lastDetectAt = now;
    detecting = true;
    faceDetector.detect(sourceVideo)
      .then((faces) => {
        if (destroyed || !faces || faces.length === 0) return;
        const box = faces[0].boundingBox;
        const vw = sourceVideo.videoWidth || 1;
        const vh = sourceVideo.videoHeight || 1;
        const centerX = (box.x + box.width * 0.5) / vw;
        const centerY = (box.y + box.height * 0.85) / vh;
        const radX = Math.min(Math.max((box.width * 1.45) / vw, 0.22), 0.40);
        const radY = Math.min(Math.max((box.height * 2.2) / vh, 0.34), 0.55);
        targetPortrait.cx = Math.min(Math.max(centerX, 0.25), 0.75);
        targetPortrait.cy = Math.min(Math.max(centerY, 0.30), 0.70);
        targetPortrait.rx = radX;
        targetPortrait.ry = radY;
      })
      .catch(() => {})
      .finally(() => {
        detecting = false;
      });
  };

  const renderFrame = () => {
    if (destroyed) return;
    const { w, h } = syncDimensions();

    if (sourceVideo.readyState < 2) return;

    const blurCfg = getBlurOption(options.blur);
    const filterCfg = getFilterOption(options.filter);
    const activeFilter = filterCfg.cssFilter !== 'none' ? filterCfg.cssFilter : '';

    if (blurCfg.blurPx > 0) {
      maybeDetectFace(performance.now());
      portrait.cx += (targetPortrait.cx - portrait.cx) * 0.14;
      portrait.cy += (targetPortrait.cy - portrait.cy) * 0.14;
      portrait.rx += (targetPortrait.rx - portrait.rx) * 0.14;
      portrait.ry += (targetPortrait.ry - portrait.ry) * 0.14;

      // 1. Blurred background layer (extended edges via slight scale to avoid transparent blur fringe)
      blurCtx.save();
      blurCtx.clearRect(0, 0, w, h);
      blurCtx.filter = `${activeFilter ? `${activeFilter} ` : ''}blur(${blurCfg.blurPx}px)`.trim();
      const pad = blurCfg.blurPx * 1.4;
      blurCtx.drawImage(sourceVideo, -pad, -pad, w + pad * 2, h + pad * 2);
      blurCtx.restore();

      outCtx.save();
      outCtx.clearRect(0, 0, w, h);
      outCtx.drawImage(blurCanvas, 0, 0, w, h);

      // 2. Sharp / filtered foreground subject matte
      fgCtx.save();
      fgCtx.clearRect(0, 0, w, h);
      fgCtx.filter = activeFilter || 'none';
      fgCtx.drawImage(sourceVideo, 0, 0, w, h);
      fgCtx.filter = 'none';
      fgCtx.globalCompositeOperation = 'destination-in';

      const cxPx = portrait.cx * w;
      const cyPx = portrait.cy * h;
      const rxPx = portrait.rx * w;
      const ryPx = portrait.ry * h;

      fgCtx.save();
      fgCtx.translate(cxPx, cyPx);
      fgCtx.scale(1, ryPx / rxPx);
      const grad = fgCtx.createRadialGradient(0, 0, rxPx * 0.42, 0, 0, rxPx);
      grad.addColorStop(0, 'rgba(0, 0, 0, 1)');
      grad.addColorStop(0.65, 'rgba(0, 0, 0, 0.92)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      fgCtx.fillStyle = grad;
      fgCtx.beginPath();
      fgCtx.arc(0, 0, rxPx, 0, Math.PI * 2);
      fgCtx.fill();
      fgCtx.restore();
      fgCtx.restore();

      // 3. Composite foreground portrait over blurred background
      outCtx.drawImage(fgCanvas, 0, 0, w, h);
      outCtx.restore();
    } else {
      outCtx.save();
      outCtx.clearRect(0, 0, w, h);
      outCtx.filter = activeFilter || 'none';
      outCtx.drawImage(sourceVideo, 0, 0, w, h);
      outCtx.restore();
    }
  };

  const loop = () => {
    if (destroyed) return;
    renderFrame();
    rafId = window.requestAnimationFrame(loop);
  };

  if (typeof window.requestAnimationFrame === 'function') {
    rafId = window.requestAnimationFrame(loop);
  }
  // Background-tab fallback so remote peers keep receiving frames when tab is unfocused
  timerId = window.setInterval(() => {
    if (!destroyed && typeof document !== 'undefined' && document.hidden) {
      renderFrame();
    }
  }, 66);

  const capturedStream = outputCanvas.captureStream ? outputCanvas.captureStream(30) : new MediaStream();
  const videoTrack = capturedStream.getVideoTracks()[0] || null;

  return {
    stream: capturedStream,
    videoTrack,
    updateOptions: (next) => {
      options = { ...options, ...next };
    },
    updateSourceStream: (nextStream) => {
      setVideoSource(nextStream);
    },
    destroy: () => {
      destroyed = true;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (timerId !== null) window.clearInterval(timerId);
      capturedStream.getTracks().forEach((t) => t.stop());
      sourceVideo.srcObject = null;
    },
  };
};
