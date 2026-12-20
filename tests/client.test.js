const test = require('node:test');
const assert = require('node:assert/strict');

test('videoEffects exports complete background blur and camera filter presets', async () => {
  const {
    BACKGROUND_BLUR_OPTIONS,
    VIDEO_FILTER_OPTIONS,
    getBlurOption,
    getFilterOption,
  } = await import('../client/src/utils/videoEffects.js');

  assert.deepEqual(
    BACKGROUND_BLUR_OPTIONS.map((opt) => opt.id),
    ['off', 'soft', 'strong'],
  );
  assert.equal(getBlurOption('off').blurPx, 0);
  assert.equal(getBlurOption('soft').blurPx > 0, true);
  assert.equal(getBlurOption('strong').blurPx > getBlurOption('soft').blurPx, true);
  assert.equal(getBlurOption('unknown').id, 'off');

  assert.deepEqual(
    VIDEO_FILTER_OPTIONS.map((opt) => opt.id),
    ['none', 'studio', 'crisp', 'mono', 'cinematic'],
  );
  assert.equal(getFilterOption('none').cssFilter, 'none');
  assert.equal(getFilterOption('mono').cssFilter.includes('grayscale'), true);
  assert.equal(getFilterOption('nonexistent').id, 'none');
});

test('meetingRecorder selects supported MIME codecs, builds safe filenames, and formats duration/size', async () => {
  const {
    pickSupportedMimeType,
    getFileExtensionForMime,
    buildRecordingFilename,
    formatRecordingDuration,
    formatFileSize,
  } = await import('../client/src/utils/meetingRecorder.js');

  assert.equal(
    pickSupportedMimeType((mime) => mime === 'video/webm;codecs=vp8,opus' || mime === 'video/webm'),
    'video/webm;codecs=vp8,opus',
  );
  assert.equal(pickSupportedMimeType(() => false), '');
  assert.equal(getFileExtensionForMime('video/webm;codecs=vp9,opus'), 'webm');
  assert.equal(getFileExtensionForMime('video/mp4'), 'mp4');

  const sampleDate = new Date(2026, 11, 15, 8, 5, 9);
  assert.equal(
    buildRecordingFilename('Design Sync!! #1', 'video/webm;codecs=vp8,opus', sampleDate),
    'videomeet-design-sync-1-20261215-080509.webm',
  );
  assert.equal(
    buildRecordingFilename('***', 'video/mp4', sampleDate),
    'videomeet-meeting-20261215-080509.mp4',
  );

  assert.equal(formatRecordingDuration(0), '00:00');
  assert.equal(formatRecordingDuration(65000), '01:05');
  assert.equal(formatRecordingDuration(3661000), '1:01:01');

  assert.equal(formatFileSize(0), '0 KB');
  assert.equal(formatFileSize(512), '1 KB');
  assert.equal(formatFileSize(2 * 1024 * 1024 + 512 * 1024), '2.5 MB');
});

test('audioProcessing builds constraints and safely applies track settings', async () => {
  const {
    NOISE_SUPPRESSION_STORAGE_KEY,
    ECHO_CANCELLATION_STORAGE_KEY,
    readBooleanPref,
    writeBooleanPref,
    buildAudioConstraints,
    applyAudioConstraintsToTrack,
  } = await import('../client/src/utils/audioProcessing.js');

  assert.equal(NOISE_SUPPRESSION_STORAGE_KEY, 'videomeet:noise-suppression');
  assert.equal(ECHO_CANCELLATION_STORAGE_KEY, 'videomeet:echo-cancellation');

  assert.deepEqual(
    buildAudioConstraints({ deviceId: 'mic-1', noiseSuppression: false, echoCancellation: true }),
    {
      deviceId: { exact: 'mic-1' },
      noiseSuppression: false,
      echoCancellation: true,
    },
  );

  assert.deepEqual(
    buildAudioConstraints({ noiseSuppression: true, echoCancellation: false }),
    {
      noiseSuppression: true,
      echoCancellation: false,
    },
  );

  let applied = null;
  const okTrack = {
    applyConstraints: async (constraints) => {
      applied = constraints;
    },
  };
  assert.equal(
    await applyAudioConstraintsToTrack(okTrack, { noiseSuppression: false, echoCancellation: true }),
    true,
  );
  assert.deepEqual(applied, { noiseSuppression: false, echoCancellation: true });

  const failingTrack = {
    applyConstraints: async () => {
      throw new Error('Constraint not supported');
    },
  };
  assert.equal(
    await applyAudioConstraintsToTrack(failingTrack, { noiseSuppression: true, echoCancellation: false }),
    false,
  );
  assert.equal(
    await applyAudioConstraintsToTrack(null, { noiseSuppression: true, echoCancellation: true }),
    false,
  );

  assert.equal(readBooleanPref(NOISE_SUPPRESSION_STORAGE_KEY, true), true);
  assert.equal(readBooleanPref(ECHO_CANCELLATION_STORAGE_KEY, false), false);
  assert.doesNotThrow(() => writeBooleanPref(NOISE_SUPPRESSION_STORAGE_KEY, false));
});

test('soundboard exports effects catalog and handles unavailable AudioContext safely', async () => {
  const {
    SOUNDBOARD_MUTED_STORAGE_KEY,
    SOUNDBOARD_EFFECTS,
    getSoundEffectMeta,
    playSoundEffect,
  } = await import('../client/src/utils/soundboard.js');

  assert.equal(SOUNDBOARD_MUTED_STORAGE_KEY, 'videomeet:soundboard-muted');
  assert.deepEqual(
    SOUNDBOARD_EFFECTS.map((item) => item.id),
    ['applause', 'ba-dum-tss', 'chime', 'tada'],
  );
  assert.equal(getSoundEffectMeta('applause')?.label, 'Applause');
  assert.equal(getSoundEffectMeta('ba-dum-tss')?.label, 'Ba-dum-tss');
  assert.equal(getSoundEffectMeta('chime')?.label, 'Celebration');
  assert.equal(getSoundEffectMeta('unknown'), null);
  assert.equal(playSoundEffect('applause'), false);
  assert.equal(playSoundEffect('unknown'), false);
});

test('activeSpeaker computes RMS volume levels and switches speakers with hysteresis', async () => {
  const {
    SPEAKING_THRESHOLD,
    SPEAKER_HOLD_MS,
    computeRmsLevel,
    pickActiveSpeaker,
  } = await import('../client/src/utils/activeSpeaker.js');

  assert.equal(computeRmsLevel([]), 0);
  assert.equal(computeRmsLevel([0, 0, 0, 0]), 0);
  assert.ok(Math.abs(computeRmsLevel([0.5, -0.5, 0.5, -0.5]) - 0.5) < 1e-6);

  // Silence below threshold produces null speaker
  const quiet = pickActiveSpeaker({ local: 0.005, peer1: 0.01 }, { now: 1000 });
  assert.equal(quiet.speakerId, null);

  // Loudest above threshold wins
  const first = pickActiveSpeaker({ local: 0.04, peer1: 0.12 }, { now: 2000 });
  assert.equal(first.speakerId, 'peer1');
  assert.equal(first.lastSpokeAt, 2000);

  // Hysteresis holds current speaker briefly even during short pauses
  const held = pickActiveSpeaker(
    { local: 0.005, peer1: 0.005 },
    { previousSpeakerId: 'peer1', lastSpokeAt: 2000, now: 2000 + SPEAKER_HOLD_MS - 100 },
  );
  assert.equal(held.speakerId, 'peer1');

  // After hold expires, silence clears speaker
  const cleared = pickActiveSpeaker(
    { local: 0.005, peer1: 0.005 },
    { previousSpeakerId: 'peer1', lastSpokeAt: 2000, now: 2000 + SPEAKER_HOLD_MS + 50 },
  );
  assert.equal(cleared.speakerId, null);

  // Current speaker still above 85% threshold keeps floor briefly against slightly louder interruption
  const keepFloor = pickActiveSpeaker(
    { local: 0.08, peer1: SPEAKING_THRESHOLD * 0.9 },
    { previousSpeakerId: 'peer1', lastSpokeAt: 2000, now: 2500 },
  );
  assert.equal(keepFloor.speakerId, 'peer1');
});

