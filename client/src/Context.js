import React, { createContext, useState, useRef, useEffect, useCallback } from 'react';
import { io } from 'socket.io-client';
import Peer from 'simple-peer';
import { createVideoEffectsProcessor } from './utils/videoEffects';
import { createMeetingRecorder } from './utils/meetingRecorder';
import {
  NOISE_SUPPRESSION_STORAGE_KEY,
  ECHO_CANCELLATION_STORAGE_KEY,
  readBooleanPref,
  writeBooleanPref,
  buildAudioConstraints,
  applyAudioConstraintsToTrack,
} from './utils/audioProcessing';
import {
  SOUNDBOARD_MUTED_STORAGE_KEY,
  playSoundEffect,
} from './utils/soundboard';
import { createActiveSpeakerMonitor } from './utils/activeSpeaker';

const SocketContext = createContext();

const DEFAULT_ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

const SIGNALING_URL = process.env.REACT_APP_SIGNALING_URL || window.location.origin;
const ICE_SERVERS_URL = process.env.REACT_APP_ICE_SERVERS_URL || `${SIGNALING_URL.replace(/\/$/, '')}/api/ice-servers`;

const socket = io(SIGNALING_URL, {
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 8000,
  transports: ['websocket', 'polling'],
});

const readSavedName = () => {
  try {
    return window.localStorage.getItem('videomeet:name') || '';
  } catch (error) {
    return '';
  }
};

const writeSavedName = (value) => {
  try {
    window.localStorage.setItem('videomeet:name', value);
  } catch (error) {
    // Ignore storage quota / privacy mode errors
  }
};

const readStorage = (key, fallback) => {
  try {
    return window.localStorage.getItem(key) || fallback;
  } catch (error) {
    return fallback;
  }
};

const writeStorage = (key, value) => {
  try {
    window.localStorage.setItem(key, value);
  } catch (error) {
    // Ignore storage quota / privacy mode errors
  }
};

const ContextProvider = ({ children }) => {
  const initialRoom = new URLSearchParams(window.location.search).get('room') || '';

  const [socketStatus, setSocketStatus] = useState(socket.connected ? 'connected' : 'connecting');
  const [turnEnabled, setTurnEnabled] = useState(false);
  const [callAccepted, setCallAccepted] = useState(false);
  const [callEnded, setCallEnded] = useState(false);
  const [directPeerState, setDirectPeerState] = useState('idle');
  const [remoteMediaState, setRemoteMediaState] = useState({
    audioEnabled: true,
    videoEnabled: true,
    isSharingScreen: false,
  });

  const [stream, setStream] = useState(null);
  const [previewStream, setPreviewStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [mediaReady, setMediaReady] = useState(false);
  const [mediaError, setMediaError] = useState('');
  const [mediaNotice, setMediaNotice] = useState('');
  const [isEmbedded] = useState(() => {
    try {
      return window.self !== window.top;
    } catch (e) {
      return true;
    }
  });

  const [audioDevices, setAudioDevices] = useState([]);
  const [videoDevices, setVideoDevices] = useState([]);
  const [selectedAudioId, setSelectedAudioId] = useState('');
  const [selectedVideoId, setSelectedVideoId] = useState('');

  const [roomParticipants, setRoomParticipants] = useState([]);
  const [roomId, setRoomId] = useState(initialRoom);
  const [mainRoomId, setMainRoomId] = useState(initialRoom);
  const [breakoutState, setBreakoutState] = useState(null);
  const [activeBreakoutRoom, setActiveBreakoutRoom] = useState(null);
  const [breakoutAnnouncement, setBreakoutAnnouncement] = useState(null);
  const [joinedRoom, setJoinedRoom] = useState(false);
  const [pinnedId, setPinnedId] = useState(null);
  const [meetingStartedAt, setMeetingStartedAt] = useState(null);
  const [toast, setToast] = useState(null);
  const [chatMessages, setChatMessages] = useState([]);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingStartedAt, setRecordingStartedAt] = useState(null);
  const [recordings, setRecordings] = useState([]);
  const [recordingSupported] = useState(() => typeof MediaRecorder !== 'undefined');
  const [reactions, setReactions] = useState([]);
  const [handQueue, setHandQueue] = useState([]);
  const [unreadHandCount, setUnreadHandCount] = useState(0);
  const [waitingRoomState, setWaitingRoomState] = useState(null);
  const [roomSecurity, setRoomSecurity] = useState({
    hostId: null,
    waitingRoomEnabled: false,
    locked: false,
    waitingList: [],
  });
  const [polls, setPolls] = useState([]);
  const [notesState, setNotesState] = useState({
    content: '',
    updatedBy: null,
    updatedAt: null,
  });
  const [activeSpeakerId, setActiveSpeakerId] = useState(null);

  const [isSharingScreen, setIsSharingScreen] = useState(false);
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [videoEnabled, setVideoEnabled] = useState(true);
  const [backgroundBlur, setBackgroundBlurState] = useState(() => readStorage('videomeet:bg-blur', 'off'));
  const [videoFilter, setVideoFilterState] = useState(() => readStorage('videomeet:video-filter', 'none'));
  const [noiseSuppression, setNoiseSuppressionState] = useState(() => readBooleanPref(NOISE_SUPPRESSION_STORAGE_KEY, true));
  const [echoCancellation, setEchoCancellationState] = useState(() => readBooleanPref(ECHO_CANCELLATION_STORAGE_KEY, true));
  const [soundboardMuted, setSoundboardMutedState] = useState(() => readBooleanPref(SOUNDBOARD_MUTED_STORAGE_KEY, false));
  const [lastSoundEvent, setLastSoundEvent] = useState(null);
  const [name, setNameState] = useState(readSavedName);
  const [call, setCall] = useState({});
  const [me, setMe] = useState('');

  const myVideo = useRef();
  const userVideo = useRef();
  const connectionRef = useRef(null);
  const localStreamRef = useRef(null);
  const processedStreamRef = useRef(null);
  const effectsProcessorRef = useRef(null);
  const activeVideoTrackRef = useRef(null);
  const displayStreamRef = useRef(null);
  const activePeerId = useRef(null);
  const iceServersRef = useRef(DEFAULT_ICE_SERVERS);
  const nameRef = useRef(name);
  const roomPeers = useRef({});
  const roomReconnectTimers = useRef({});
  const roomReconnectCounts = useRef({});
  const roomIdRef = useRef('');
  const mainRoomIdRef = useRef(initialRoom);
  const activeBreakoutRoomRef = useRef(null);
  const meRef = useRef('');
  const audioEnabledRef = useRef(audioEnabled);
  const videoEnabledRef = useRef(videoEnabled);
  const sharingRef = useRef(isSharingScreen);
  const blurRef = useRef(backgroundBlur);
  const filterRef = useRef(videoFilter);
  const noiseSuppressionRef = useRef(noiseSuppression);
  const echoCancellationRef = useRef(echoCancellation);
  const soundboardMutedRef = useRef(soundboardMuted);
  const toastTimerRef = useRef(null);
  const isChatOpenRef = useRef(false);
  const isParticipantsOpenRef = useRef(false);
  const seenMessageIdsRef = useRef(new Set());
  const seenReactionIdsRef = useRef(new Set());
  const seenSoundIdsRef = useRef(new Set());
  const reactionTimersRef = useRef(new Map());
  const recorderRef = useRef(null);
  const recordingsRef = useRef([]);
  const previewStreamRef = useRef(null);
  const remoteStreamRef = useRef(null);
  const roomParticipantsRef = useRef([]);
  const remoteMediaStateRef = useRef(remoteMediaState);
  const pinnedIdRef = useRef(null);
  const callRef = useRef({});
  const callActiveRef = useRef(false);
  const stopScreenShareRef = useRef(() => {});
  const handQueueRef = useRef([]);
  const isRoomHostRef = useRef(false);
  const pendingJoinOptionsRef = useRef({ waitingRoomEnabled: false });
  const prevWaitingIdsRef = useRef(new Set());
  const speakerMonitorRef = useRef(null);

  nameRef.current = name;
  audioEnabledRef.current = audioEnabled;
  videoEnabledRef.current = videoEnabled;
  sharingRef.current = isSharingScreen;
  blurRef.current = backgroundBlur;
  filterRef.current = videoFilter;
  noiseSuppressionRef.current = noiseSuppression;
  echoCancellationRef.current = echoCancellation;
  soundboardMutedRef.current = soundboardMuted;
  recordingsRef.current = recordings;
  previewStreamRef.current = previewStream;
  remoteStreamRef.current = remoteStream;
  roomParticipantsRef.current = roomParticipants;
  remoteMediaStateRef.current = remoteMediaState;
  pinnedIdRef.current = pinnedId;
  callRef.current = call;
  callActiveRef.current = Boolean((callAccepted || directPeerState === 'calling' || directPeerState === 'connecting') && !callEnded);
  handQueueRef.current = handQueue;
  isRoomHostRef.current = Boolean(((roomSecurity && roomSecurity.hostId) || (breakoutState && breakoutState.hostId)) === me && me);

  const showToast = useCallback((message, type = 'info') => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ id: Date.now(), message, type });
    toastTimerRef.current = setTimeout(() => setToast(null), 3600);
  }, []);

  const setName = useCallback((nextName) => {
    setNameState(nextName);
    writeSavedName(nextName);
  }, []);

  const clearChat = useCallback(() => {
    seenMessageIdsRef.current.clear();
    setChatMessages([]);
    setUnreadChatCount(0);
  }, []);

  const clearReactions = useCallback(() => {
    reactionTimersRef.current.forEach((timerId) => clearTimeout(timerId));
    reactionTimersRef.current.clear();
    seenReactionIdsRef.current.clear();
    setReactions([]);
  }, []);

  const setChatOpen = useCallback((isOpen) => {
    isChatOpenRef.current = Boolean(isOpen);
    if (isOpen) setUnreadChatCount(0);
  }, []);

  const markChatRead = useCallback(() => {
    setUnreadChatCount(0);
  }, []);

  const clearHandQueue = useCallback(() => {
    handQueueRef.current = [];
    setHandQueue([]);
    setUnreadHandCount(0);
  }, []);

  const setParticipantsOpen = useCallback((isOpen) => {
    isParticipantsOpenRef.current = Boolean(isOpen);
    if (isOpen) setUnreadHandCount(0);
  }, []);

  const markHandsRead = useCallback(() => {
    setUnreadHandCount(0);
  }, []);

  const stopRecording = useCallback(() => {
    if (recorderRef.current) {
      recorderRef.current.stop();
    }
  }, []);

  const startRecording = useCallback(() => {
    if (recorderRef.current) return;
    if (typeof MediaRecorder === 'undefined') {
      const msg = 'Browser recording (MediaRecorder) is not supported in this browser.';
      setMediaError(msg);
      showToast('Recording unsupported in this browser', 'error');
      return;
    }

    const triggerBlobDownload = (url, filename) => {
      try {
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = filename;
        anchor.style.display = 'none';
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
      } catch (e) {
        // Fallback link remains available inside the drawer Recordings list
      }
    };

    const getParticipants = () => {
      const entries = [
        {
          id: 'local',
          label: nameRef.current ? `${nameRef.current} (You)` : 'You',
          videoStream: previewStreamRef.current,
          audioStream: localStreamRef.current,
          videoEnabled: videoEnabledRef.current || sharingRef.current,
          isSharingScreen: sharingRef.current,
          isSpotlight: pinnedIdRef.current === 'local',
          mirrored: true,
        },
      ];

      if (callActiveRef.current) {
        entries.push({
          id: 'direct-remote',
          label: callRef.current?.name || 'Participant',
          videoStream: remoteStreamRef.current,
          audioStream: remoteStreamRef.current,
          videoEnabled: remoteMediaStateRef.current.videoEnabled,
          isSharingScreen: remoteMediaStateRef.current.isSharingScreen,
          isSpotlight: pinnedIdRef.current === 'direct-remote' || remoteMediaStateRef.current.isSharingScreen,
          mirrored: false,
        });
      }

      roomParticipantsRef.current.forEach((participant) => {
        entries.push({
          id: participant.id,
          label: participant.name || 'Participant',
          videoStream: participant.stream || null,
          audioStream: participant.stream || null,
          videoEnabled: participant.videoEnabled !== undefined ? participant.videoEnabled : true,
          isSharingScreen: Boolean(participant.isSharingScreen),
          isSpotlight: pinnedIdRef.current === participant.id || Boolean(participant.isSharingScreen),
          mirrored: false,
        });
      });

      return entries;
    };

    try {
      const recorder = createMeetingRecorder({
        getParticipants,
        roomLabel: roomIdRef.current || callRef.current?.name || 'meeting',
        onStop: ({ blob, filename, mimeType, sizeBytes, durationMs, createdAt }) => {
          recorderRef.current = null;
          setIsRecording(false);
          setRecordingStartedAt(null);
          if (blob && blob.size > 0) {
            const url = URL.createObjectURL(blob);
            const item = {
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              url,
              filename,
              mimeType,
              sizeBytes,
              durationMs,
              createdAt,
            };
            setRecordings((prev) => [item, ...prev]);
            triggerBlobDownload(url, filename);
            showToast(`Recording saved (${filename})`, 'success');
          }
        },
        onError: (err) => {
          recorderRef.current = null;
          setIsRecording(false);
          setRecordingStartedAt(null);
          setMediaError(err?.message || 'Unable to complete meeting recording.');
          showToast('Recording stopped due to an error', 'error');
        },
      });
      recorderRef.current = recorder;
      setIsRecording(true);
      setRecordingStartedAt(recorder.startedAt);
      showToast('Recording started', 'info');
    } catch (error) {
      setMediaError(error?.message || 'Unable to start browser recording.');
      showToast('Could not start recording', 'error');
    }
  }, [showToast]);

  const deleteRecording = useCallback((recordingId) => {
    setRecordings((prev) => {
      const target = prev.find((item) => item.id === recordingId);
      if (target && target.url) {
        try { URL.revokeObjectURL(target.url); } catch (e) { /* ignore */ }
      }
      return prev.filter((item) => item.id !== recordingId);
    });
  }, []);

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      setAudioDevices(devices.filter((d) => d.kind === 'audioinput'));
      setVideoDevices(devices.filter((d) => d.kind === 'videoinput'));
    } catch (error) {
      // Ignore device enumeration errors on restricted browsers
    }
  }, []);

  const getOutgoingStream = useCallback(() => {
    const localStream = localStreamRef.current;
    const audioTracks = localStream ? localStream.getAudioTracks() : [];
    const screenTrack = displayStreamRef.current && displayStreamRef.current.getVideoTracks()[0];
    if (screenTrack) {
      return new MediaStream([...audioTracks, screenTrack]);
    }
    const processedTrack = processedStreamRef.current && processedStreamRef.current.getVideoTracks()[0];
    if (processedTrack) {
      return new MediaStream([...audioTracks, processedTrack]);
    }
    return localStream || null;
  }, []);

  const fetchIceServers = useCallback(async () => {
    try {
      const response = await fetch(ICE_SERVERS_URL, { cache: 'no-store' });
      if (!response.ok) return null;
      const data = await response.json();
      if (Array.isArray(data.iceServers) && data.iceServers.length > 0) {
        iceServersRef.current = data.iceServers;
        setTurnEnabled(Boolean(data.turnEnabled));
      }
      return data;
    } catch (error) {
      return null;
    }
  }, []);

  const applyTrackReplacement = useCallback((peer, oldTrack, newTrack, targetStream) => {
    if (!peer || peer.destroyed || !newTrack || !targetStream) return;
    const senders = peer._pc && typeof peer._pc.getSenders === 'function' ? peer._pc.getSenders() : [];
    const hasSender = oldTrack && senders.some((sender) => sender.track === oldTrack);
    if (hasSender) {
      try {
        peer.replaceTrack(oldTrack, newTrack, targetStream);
        return;
      } catch (e) {
        // Fall back to addTrack below
      }
    }
    try {
      peer.addTrack(newTrack, targetStream);
    } catch (e) {
      // Ignore if peer cannot accept track yet
    }
  }, []);

  const replaceTrackInPeers = useCallback((oldTrack, newTrack, targetStream) => {
    if (!newTrack || !targetStream) return;
    if (connectionRef.current && !connectionRef.current.destroyed) {
      applyTrackReplacement(connectionRef.current, oldTrack, newTrack, targetStream);
    }
    Object.values(roomPeers.current).forEach((peer) => {
      if (peer && !peer.destroyed) {
        applyTrackReplacement(peer, oldTrack, newTrack, targetStream);
      }
    });
  }, [applyTrackReplacement]);

  const syncVideoEffects = useCallback((nextBlur, nextFilter, sourceStreamOverride = null) => {
    const rawStream = sourceStreamOverride || localStreamRef.current;
    const rawCameraTrack = rawStream && rawStream.getVideoTracks()[0];
    const needsEffects = (nextBlur !== 'off' || nextFilter !== 'none') && Boolean(rawCameraTrack);

    if (needsEffects) {
      if (effectsProcessorRef.current) {
        effectsProcessorRef.current.updateOptions({ blur: nextBlur, filter: nextFilter });
        if (sourceStreamOverride) {
          effectsProcessorRef.current.updateSourceStream(rawStream);
        }
        const procTrack = effectsProcessorRef.current.videoTrack;
        const rebuilt = new MediaStream([
          ...(rawStream.getAudioTracks() || []),
          ...(procTrack ? [procTrack] : []),
        ]);
        processedStreamRef.current = rebuilt;
        if (!displayStreamRef.current && procTrack) {
          if (activeVideoTrackRef.current && activeVideoTrackRef.current !== procTrack) {
            replaceTrackInPeers(activeVideoTrackRef.current, procTrack, rebuilt);
          }
          activeVideoTrackRef.current = procTrack;
          setPreviewStream(rebuilt);
        }
      } else {
        const processor = createVideoEffectsProcessor(rawStream, { blur: nextBlur, filter: nextFilter });
        effectsProcessorRef.current = processor;
        const procTrack = processor.videoTrack;
        const rebuilt = new MediaStream([
          ...(rawStream.getAudioTracks() || []),
          ...(procTrack ? [procTrack] : []),
        ]);
        processedStreamRef.current = rebuilt;
        if (!displayStreamRef.current && procTrack) {
          if (activeVideoTrackRef.current && activeVideoTrackRef.current !== procTrack) {
            replaceTrackInPeers(activeVideoTrackRef.current, procTrack, rebuilt);
          }
          activeVideoTrackRef.current = procTrack;
          setPreviewStream(rebuilt);
        }
      }
    } else if (effectsProcessorRef.current) {
      if (!displayStreamRef.current && rawCameraTrack && activeVideoTrackRef.current && activeVideoTrackRef.current !== rawCameraTrack) {
        replaceTrackInPeers(activeVideoTrackRef.current, rawCameraTrack, rawStream);
      }
      if (!displayStreamRef.current) {
        activeVideoTrackRef.current = rawCameraTrack || null;
        setPreviewStream(rawStream || null);
      }
      effectsProcessorRef.current.destroy();
      effectsProcessorRef.current = null;
      processedStreamRef.current = null;
    } else if (!displayStreamRef.current) {
      activeVideoTrackRef.current = rawCameraTrack || null;
      setPreviewStream(rawStream || null);
    }
  }, [replaceTrackInPeers]);

  const setBackgroundBlur = useCallback((nextBlur) => {
    setBackgroundBlurState(nextBlur);
    blurRef.current = nextBlur;
    writeStorage('videomeet:bg-blur', nextBlur);
    syncVideoEffects(nextBlur, filterRef.current);
  }, [syncVideoEffects]);

  const setVideoFilter = useCallback((nextFilter) => {
    setVideoFilterState(nextFilter);
    filterRef.current = nextFilter;
    writeStorage('videomeet:video-filter', nextFilter);
    syncVideoEffects(blurRef.current, nextFilter);
  }, [syncVideoEffects]);

  const attachTrackToActivePeers = useCallback((track, ownerStream) => {
    if (!track || !ownerStream) return;
    if (connectionRef.current && !connectionRef.current.destroyed) {
      try { connectionRef.current.addTrack(track, ownerStream); } catch (e) { /* ignore */ }
    }
    Object.values(roomPeers.current).forEach((peer) => {
      if (peer && !peer.destroyed) {
        try { peer.addTrack(track, ownerStream); } catch (e) { /* ignore */ }
      }
    });
  }, []);

  const dismissMediaAlert = useCallback(() => {
    setMediaError('');
    setMediaNotice('');
  }, []);

  const acquireMedia = useCallback(async (audioDeviceId = '', videoDeviceId = '', mode = 'both') => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setMediaNotice('Camera and microphone require HTTPS or a modern browser. Continuing in listen-only mode.');
      setAudioEnabled(false);
      setVideoEnabled(false);
      setMediaReady(true);
      return null;
    }

    setMediaError('');
    setMediaNotice('');

    const audioConstraint = buildAudioConstraints({
      deviceId: audioDeviceId,
      noiseSuppression: noiseSuppressionRef.current,
      echoCancellation: echoCancellationRef.current,
    });
    const videoConstraint = videoDeviceId
      ? { deviceId: { exact: videoDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
      : { width: { ideal: 1280 }, height: { ideal: 720 } };

    let acquired = null;
    let lastError = null;

    if (mode === 'both') {
      try {
        acquired = await navigator.mediaDevices.getUserMedia({ video: videoConstraint, audio: audioConstraint });
      } catch (err) {
        lastError = err;
      }
    }

    if (!acquired && (mode === 'both' || mode === 'audio')) {
      try {
        acquired = await navigator.mediaDevices.getUserMedia({ video: false, audio: audioConstraint });
        if (mode === 'both') {
          setMediaNotice('Camera unavailable or blocked — connected with microphone only.');
        }
      } catch (err) {
        lastError = err;
      }
    }

    if (!acquired && (mode === 'both' || mode === 'video')) {
      try {
        acquired = await navigator.mediaDevices.getUserMedia({ video: videoConstraint, audio: false });
        if (mode === 'both') {
          setMediaNotice('Microphone unavailable or blocked — connected with camera only.');
        }
      } catch (err) {
        lastError = err;
      }
    }

    if (acquired) {
      const existingTracks = localStreamRef.current ? localStreamRef.current.getTracks() : [];
      const newTracks = acquired.getTracks();

      let mergedStream = acquired;
      if (mode !== 'both' && localStreamRef.current) {
        const merged = new MediaStream(existingTracks);
        newTracks.forEach((track) => {
          const sameKind = merged.getTracks().filter((t) => t.kind === track.kind);
          sameKind.forEach((oldTrack) => {
            merged.removeTrack(oldTrack);
            oldTrack.stop();
          });
          merged.addTrack(track);
          attachTrackToActivePeers(track, merged);
        });
        mergedStream = merged;
      } else {
        existingTracks.forEach((t) => t.stop());
      }

      localStreamRef.current = mergedStream;
      setStream(mergedStream);

      const vTrack = mergedStream.getVideoTracks()[0];
      const aTrack = mergedStream.getAudioTracks()[0];
      setVideoEnabled(Boolean(vTrack && vTrack.enabled));
      setAudioEnabled(Boolean(aTrack && aTrack.enabled));
      if (vTrack && !activeVideoTrackRef.current && !displayStreamRef.current) {
        activeVideoTrackRef.current = vTrack;
      }
      if (!displayStreamRef.current) {
        syncVideoEffects(blurRef.current, filterRef.current, mergedStream);
      }
      if (vTrack && vTrack.getSettings().deviceId) setSelectedVideoId(vTrack.getSettings().deviceId);
      if (aTrack && aTrack.getSettings().deviceId) setSelectedAudioId(aTrack.getSettings().deviceId);
      await refreshDevices();
    } else {
      setVideoEnabled(false);
      setAudioEnabled(false);
      const isDenied = lastError && (lastError.name === 'NotAllowedError' || lastError.name === 'SecurityError');
      const policyBlocked = Boolean(
        document.featurePolicy
        && typeof document.featurePolicy.allowsFeature === 'function'
        && (!document.featurePolicy.allowsFeature('camera') || !document.featurePolicy.allowsFeature('microphone')),
      );

      if (isEmbedded && (isDenied || policyBlocked)) {
        setMediaNotice(
          'Camera and microphone are blocked inside this embedded preview frame. Open VideoMeet in a new tab to use your camera and mic, or continue in listen-only mode.',
        );
      } else if (isDenied) {
        setMediaNotice(
          'Camera and microphone permission was denied. Allow access in your browser site settings and click Retry, or continue in listen-only mode.',
        );
      } else {
        setMediaNotice(
          'No camera or microphone detected. You can continue in listen-only mode or share your screen.',
        );
      }
    }

    setMediaReady(true);
    return acquired;
  }, [attachTrackToActivePeers, isEmbedded, refreshDevices, syncVideoEffects]);

  const clearPeerTimer = (participantId) => {
    if (roomReconnectTimers.current[participantId]) {
      clearTimeout(roomReconnectTimers.current[participantId]);
      delete roomReconnectTimers.current[participantId];
    }
  };

  const attachPeerMonitoring = useCallback((peer, onStateChange, onAutoReconnect) => {
    const pc = peer._pc;
    if (!pc) return;
    const handleState = () => {
      const state = pc.iceConnectionState || pc.connectionState;
      if (state === 'connected' || state === 'completed') {
        onStateChange('connected');
      } else if (state === 'checking' || state === 'new') {
        onStateChange('connecting');
      } else if (state === 'disconnected') {
        onStateChange('reconnecting');
        if (onAutoReconnect) onAutoReconnect(3500);
      } else if (state === 'failed') {
        onStateChange('failed');
        if (onAutoReconnect) onAutoReconnect(500);
      }
    };
    pc.addEventListener('iceconnectionstatechange', handleState);
    pc.addEventListener('connectionstatechange', handleState);
  }, []);

  const createRoomPeer = useCallback((participantId, initiator, participantMeta = {}) => {
    if (!participantId) return null;
    if (roomPeers.current[participantId]) return roomPeers.current[participantId];

    const outgoing = getOutgoingStream();
    const peerOptions = {
      initiator,
      trickle: true,
      config: { iceServers: iceServersRef.current },
      ...(outgoing ? { stream: outgoing } : {}),
    };

    const peer = new Peer(peerOptions);

    const updateParticipant = (patch) => {
      setRoomParticipants((current) => {
        const exists = current.some((p) => p.id === participantId);
        if (!exists) {
          return [...current, {
            id: participantId,
            name: participantMeta.name || 'Participant',
            audioEnabled: participantMeta.audioEnabled !== undefined ? participantMeta.audioEnabled : true,
            videoEnabled: participantMeta.videoEnabled !== undefined ? participantMeta.videoEnabled : true,
            isSharingScreen: Boolean(participantMeta.isSharingScreen),
            connectionState: 'connecting',
            ...patch,
          }];
        }
        return current.map((p) => (p.id === participantId ? { ...p, ...patch } : p));
      });
    };

    peer.on('signal', (signal) => {
      socket.emit('room-signal', {
        roomId: roomIdRef.current,
        to: participantId,
        signal,
        name: nameRef.current || 'Guest',
      });
    });

    peer.on('stream', (remote) => {
      clearPeerTimer(participantId);
      roomReconnectCounts.current[participantId] = 0;
      updateParticipant({ stream: remote, connectionState: 'connected' });
    });

    peer.on('track', (track, remote) => {
      clearPeerTimer(participantId);
      roomReconnectCounts.current[participantId] = 0;
      const tracks = remote && typeof remote.getTracks === 'function' ? remote.getTracks() : [track];
      const nextStream = new MediaStream(tracks.includes(track) ? tracks : [...tracks, track]);
      updateParticipant({ stream: nextStream, connectionState: 'connected' });
    });

    peer.on('connect', () => {
      clearPeerTimer(participantId);
      roomReconnectCounts.current[participantId] = 0;
      updateParticipant({ connectionState: 'connected' });
    });

    peer.on('close', () => {
      clearPeerTimer(participantId);
      delete roomPeers.current[participantId];
    });

    peer.on('error', () => {
      updateParticipant({ connectionState: 'failed' });
    });

    attachPeerMonitoring(
      peer,
      (connectionState) => updateParticipant({ connectionState }),
      (delayMs) => {
        clearPeerTimer(participantId);
        const attempts = roomReconnectCounts.current[participantId] || 0;
        if (attempts >= 2) return;
        roomReconnectTimers.current[participantId] = setTimeout(() => {
          if (!roomIdRef.current || !roomPeers.current[participantId]) return;
          const pc = roomPeers.current[participantId]._pc;
          if (pc && (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed')) return;
          roomReconnectCounts.current[participantId] = attempts + 1;
          const shouldInitiate = meRef.current && meRef.current < participantId;
          try { roomPeers.current[participantId].destroy(); } catch (e) { /* ignore */ }
          delete roomPeers.current[participantId];
          createRoomPeer(participantId, Boolean(shouldInitiate), participantMeta);
        }, delayMs);
      },
    );

    roomPeers.current[participantId] = peer;
    updateParticipant({ connectionState: 'connecting' });
    return peer;
  }, [attachPeerMonitoring, getOutgoingStream]);

  const reconnectRoomPeer = useCallback((participantId) => {
    const existing = roomPeers.current[participantId];
    const meta = roomParticipants.find((p) => p.id === participantId) || {};
    clearPeerTimer(participantId);
    if (existing) {
      try { existing.destroy(); } catch (e) { /* ignore */ }
      delete roomPeers.current[participantId];
    }
    roomReconnectCounts.current[participantId] = 0;
    const shouldInitiate = meRef.current ? meRef.current < participantId : true;
    createRoomPeer(participantId, shouldInitiate, meta);
    showToast(`Reconnecting to ${meta.name || 'participant'}…`, 'info');
  }, [createRoomPeer, roomParticipants, showToast]);

  useEffect(() => {
    if (myVideo.current && stream) myVideo.current.srcObject = stream;
  }, [stream]);

  useEffect(() => {
    if (userVideo.current && remoteStream) userVideo.current.srcObject = remoteStream;
  }, [remoteStream, callAccepted]);

  useEffect(() => {
    let mounted = true;
    let iceRefreshTimer = null;

    const initIce = async () => {
      const data = await fetchIceServers();
      if (mounted && data && data.ttlSeconds) {
        const refreshMs = Math.max(data.ttlSeconds * 0.75 * 1000, 60000);
        iceRefreshTimer = setInterval(fetchIceServers, refreshMs);
      }
    };
    initIce();
    acquireMedia();

    const handleMe = (id) => {
      meRef.current = id;
      setMe(id);
    };

    const handleSocketConnect = () => {
      setSocketStatus('connected');
      const targetMainRoom = mainRoomIdRef.current || roomIdRef.current;
      if (targetMainRoom) {
        Object.values(roomPeers.current).forEach((peer) => { try { peer.destroy(); } catch (e) { /* ignore */ } });
        roomPeers.current = {};
        roomIdRef.current = targetMainRoom;
        setRoomId(targetMainRoom);
        setActiveBreakoutRoom(null);
        activeBreakoutRoomRef.current = null;
        setRoomParticipants([]);
        setJoinedRoom(false);
        socket.emit('room-join', {
          roomId: targetMainRoom,
          name: nameRef.current || 'Guest',
          audioEnabled: audioEnabledRef.current,
          videoEnabled: videoEnabledRef.current,
          isSharingScreen: sharingRef.current,
          waitingRoomEnabled: Boolean(pendingJoinOptionsRef.current?.waitingRoomEnabled),
        });
      }
    };

    const handleSocketDisconnect = () => {
      setSocketStatus('reconnecting');
      Object.values(roomPeers.current).forEach((peer) => { try { peer.destroy(); } catch (e) { /* ignore */ } });
      roomPeers.current = {};
      setRoomParticipants([]);
      setJoinedRoom(false);
      setActiveSpeakerId(null);
      clearHandQueue();
    };

    const handleConnectError = () => {
      setSocketStatus('reconnecting');
    };

    const handleIncomingCall = ({ from, name: callerName, signal }) => {
      setCall({ isReceivingCall: true, from, name: callerName, signal });
      showToast(`${callerName || 'Someone'} is calling you`, 'info');
    };

    const handleCallAccepted = (signal) => {
      if (!connectionRef.current) return;
      setCallAccepted(true);
      setDirectPeerState('connecting');
      setMeetingStartedAt((prev) => prev || Date.now());
      connectionRef.current.signal(signal);
    };

    const handleCallMediaState = ({ audioEnabled: remoteAudio, videoEnabled: remoteVideo, isSharingScreen: remoteScreen }) => {
      setRemoteMediaState((prev) => ({
        audioEnabled: remoteAudio !== undefined ? remoteAudio : prev.audioEnabled,
        videoEnabled: remoteVideo !== undefined ? remoteVideo : prev.videoEnabled,
        isSharingScreen: remoteScreen !== undefined ? remoteScreen : prev.isSharingScreen,
      }));
    };

    const handleCallEnded = () => {
      if (connectionRef.current) {
        try { connectionRef.current.destroy(); } catch (e) { /* ignore */ }
      }
      connectionRef.current = null;
      activePeerId.current = null;
      setCallAccepted(false);
      setCallEnded(true);
      setDirectPeerState('idle');
      setRemoteStream(null);
      setRemoteMediaState({ audioEnabled: true, videoEnabled: true, isSharingScreen: false });
      setCall({});
      setPinnedId((prev) => (prev === 'direct-remote' ? null : prev));
      if (!roomIdRef.current) {
        setMeetingStartedAt(null);
        clearChat();
        clearReactions();
        clearHandQueue();
        if (recorderRef.current) recorderRef.current.stop();
        if (displayStreamRef.current) stopScreenShareRef.current();
      }
      showToast('Call ended', 'info');
    };

    const handleCallError = ({ message }) => {
      setDirectPeerState('idle');
      setMediaError(message || 'Unable to complete the call.');
      showToast(message || 'Call failed', 'error');
      if (connectionRef.current) {
        try { connectionRef.current.destroy(); } catch (e) { /* ignore */ }
        connectionRef.current = null;
      }
      activePeerId.current = null;
    };

    const handleRoomUsers = (users) => {
      if (!mounted) return;
      (users || []).forEach((participant) => {
        createRoomPeer(participant.id, true, participant);
      });
      setJoinedRoom(true);
      setMeetingStartedAt((prev) => prev || Date.now());
    };

    const handleRoomUserJoined = (participant) => {
      if (!participant || !participant.id) return;
      setRoomParticipants((current) => (
        current.some((p) => p.id === participant.id)
          ? current
          : [...current, {
            id: participant.id,
            name: participant.name || 'Participant',
            audioEnabled: participant.audioEnabled !== undefined ? participant.audioEnabled : true,
            videoEnabled: participant.videoEnabled !== undefined ? participant.videoEnabled : true,
            isSharingScreen: Boolean(participant.isSharingScreen),
            connectionState: 'connecting',
          }]
      ));
      showToast(`${participant.name || 'Participant'} joined the room`, 'info');
    };

    const handleRoomUserRenamed = ({ id, name: participantName }) => {
      setRoomParticipants((current) => current.map((p) => (
        p.id === id ? { ...p, name: participantName || 'Participant' } : p
      )));
    };

    const handleRoomMediaState = ({ id, audioEnabled: a, videoEnabled: v, isSharingScreen: s }) => {
      setRoomParticipants((current) => current.map((p) => (
        p.id === id
          ? {
            ...p,
            audioEnabled: a !== undefined ? a : p.audioEnabled,
            videoEnabled: v !== undefined ? v : p.videoEnabled,
            isSharingScreen: s !== undefined ? s : p.isSharingScreen,
          }
          : p
      )));
    };

    const handleRoomSignal = ({ from, signal, name: participantName, audioEnabled: a, videoEnabled: v, isSharingScreen: s }) => {
      if (!from || !signal) return;
      let peer = roomPeers.current[from];
      if (!peer) {
        peer = createRoomPeer(from, false, {
          name: participantName,
          audioEnabled: a,
          videoEnabled: v,
          isSharingScreen: s,
        });
      }
      if (peer && !peer.destroyed) {
        try {
          peer.signal(signal);
        } catch (err) {
          // Ignore stale signal if peer already closed
        }
      }
    };

    const handleRoomUserLeft = ({ id }) => {
      clearPeerTimer(id);
      const peer = roomPeers.current[id];
      if (peer) {
        try { peer.destroy(); } catch (e) { /* ignore */ }
      }
      delete roomPeers.current[id];
      setPinnedId((prev) => (prev === id ? null : prev));
      setRoomParticipants((current) => {
        const target = current.find((p) => p.id === id);
        if (target) showToast(`${target.name || 'Participant'} left the room`, 'info');
        return current.filter((p) => p.id !== id);
      });
    };

    const handleRoomError = ({ code, message }) => {
      setMediaError(message || 'Room error occurred.');
      showToast(message || 'Room error', 'error');
      if (code === 'ROOM_FULL' || code === 'INVALID_ROOM' || code === 'ROOM_LOCKED') {
        roomIdRef.current = '';
        mainRoomIdRef.current = '';
        setJoinedRoom(false);
        setWaitingRoomState(null);
        setRoomId('');
        setMainRoomId('');
        setPolls([]);
        setNotesState({ content: '', updatedBy: null, updatedAt: null });
        setRoomSecurity({ hostId: null, waitingRoomEnabled: false, locked: false, waitingList: [] });
        prevWaitingIdsRef.current = new Set();
        if (!activePeerId.current) {
          setMeetingStartedAt(null);
          clearChat();
          clearReactions();
          clearHandQueue();
        }
        window.history.replaceState({}, '', window.location.pathname);
      }
    };

    const handleRoomChatHistory = (history) => {
      if (!Array.isArray(history)) return;
      const seen = new Set();
      const unique = [];
      history.forEach((msg) => {
        if (msg && msg.id && !seen.has(msg.id)) {
          seen.add(msg.id);
          unique.push(msg);
        }
      });
      seenMessageIdsRef.current = seen;
      setChatMessages(unique.slice(-200));
    };

    const handleChatMessage = (message) => {
      if (!message || !message.id) return;
      if (seenMessageIdsRef.current.has(message.id)) return;
      seenMessageIdsRef.current.add(message.id);
      setChatMessages((current) => [...current, message].slice(-200));
      if (message.senderId !== meRef.current && !isChatOpenRef.current) {
        setUnreadChatCount((count) => count + 1);
      }
    };

    const handleReactionEvent = (reaction) => {
      if (!reaction || !reaction.id || !reaction.emoji) return;
      if (seenReactionIdsRef.current.has(reaction.id)) return;
      seenReactionIdsRef.current.add(reaction.id);

      const laneOffset = 18 + Math.round(Math.random() * 64);
      const driftPx = Math.round((Math.random() - 0.5) * 44);
      const entry = {
        ...reaction,
        laneOffset,
        driftPx,
      };

      setReactions((current) => [...current.slice(-29), entry]);

      const timerId = setTimeout(() => {
        reactionTimersRef.current.delete(reaction.id);
        setReactions((current) => current.filter((item) => item.id !== reaction.id));
      }, 2200);
      reactionTimersRef.current.set(reaction.id, timerId);
    };

    const handleBreakoutState = (nextState) => {
      if (!mounted) return;
      if (nextState && nextState.hostId) {
        isRoomHostRef.current = nextState.hostId === meRef.current;
      }
      setBreakoutState(nextState || null);
    };

    const handleBreakoutMoved = ({ roomId: nextRoomId, mainRoomId: nextMainRoomId, label, isMainRoom }) => {
      if (!mounted || !nextRoomId) return;
      Object.keys(roomReconnectTimers.current).forEach(clearPeerTimer);
      Object.values(roomPeers.current).forEach((peer) => { try { peer.destroy(); } catch (e) { /* ignore */ } });
      roomPeers.current = {};
      roomReconnectCounts.current = {};
      roomIdRef.current = nextRoomId;
      if (nextMainRoomId) {
        mainRoomIdRef.current = nextMainRoomId;
        setMainRoomId(nextMainRoomId);
      }
      setRoomId(nextRoomId);
      setRoomParticipants([]);
      setPinnedId(null);
      clearChat();
      clearReactions();
      clearHandQueue();

      if (isMainRoom) {
        setActiveBreakoutRoom(null);
        activeBreakoutRoomRef.current = null;
        showToast('Returned to main room', 'info');
      } else {
        const info = { id: nextRoomId, label: label || 'Breakout Room' };
        setActiveBreakoutRoom(info);
        activeBreakoutRoomRef.current = info;
        showToast(`Joined ${info.label}`, 'info');
      }
    };

    const handleBreakoutAnnouncement = (announcement) => {
      if (!mounted || !announcement || !announcement.text) return;
      setBreakoutAnnouncement(announcement);
      showToast(`${announcement.senderName || 'Host'}: ${announcement.text}`, 'info');
    };

    const handleSoundboardEvent = (soundEvent) => {
      if (!mounted || !soundEvent || !soundEvent.id || !soundEvent.effect) return;
      if (seenSoundIdsRef.current.has(soundEvent.id)) return;
      seenSoundIdsRef.current.add(soundEvent.id);
      setLastSoundEvent(soundEvent);
      if (!soundboardMutedRef.current) {
        playSoundEffect(soundEvent.effect);
      }
      const actor = soundEvent.senderId === meRef.current ? 'You' : (soundEvent.senderName || 'Participant');
      showToast(`${soundEvent.emoji || ''} ${soundEvent.label} (${actor})`.trim(), 'info');
    };

    const handleRoomHandQueue = ({ roomId: queueRoomId, queue, lastAction }) => {
      if (!mounted) return;
      if (queueRoomId && roomIdRef.current && queueRoomId !== roomIdRef.current) return;
      const normalized = Array.isArray(queue) ? queue : [];
      handQueueRef.current = normalized;
      setHandQueue(normalized);

      if (normalized.length === 0 || isParticipantsOpenRef.current) {
        setUnreadHandCount(0);
      }

      if (lastAction?.type === 'raised' && lastAction.targetId !== meRef.current) {
        if (isRoomHostRef.current) {
          if (!isParticipantsOpenRef.current) {
            setUnreadHandCount((count) => count + 1);
          }
          showToast(`${lastAction.targetName || 'Participant'} raised a hand`, 'info');
        }
      } else if (lastAction?.type === 'lowered-by-host' && lastAction.targetId === meRef.current) {
        showToast(`${lastAction.actorName || 'Host'} lowered your hand`, 'info');
      } else if (lastAction?.type === 'lowered-all' && lastAction.actorId !== meRef.current) {
        showToast(`${lastAction.actorName || 'Host'} lowered all hands`, 'info');
      }
    };

    const handleCallHandState = ({ from, name: senderName, handRaised: nextRaised, raisedAt }) => {
      if (!mounted || !from) return;
      setHandQueue((current) => {
        const filtered = current.filter((entry) => entry.id !== from);
        if (!nextRaised) {
          handQueueRef.current = filtered;
          return filtered;
        }
        const entry = {
          id: from,
          name: senderName || (from === meRef.current ? (nameRef.current || 'You') : 'Participant'),
          raisedAt: raisedAt || new Date().toISOString(),
        };
        const updated = [...filtered, entry].sort((a, b) => (a.raisedAt || '').localeCompare(b.raisedAt || ''));
        handQueueRef.current = updated;
        return updated;
      });

      if (nextRaised && from !== meRef.current) {
        if (!isParticipantsOpenRef.current) {
          setUnreadHandCount((count) => count + 1);
        }
        showToast(`${senderName || 'Participant'} raised a hand`, 'info');
      }
    };

    const handleRoomWaiting = ({ roomId: waitRoomId, hostName }) => {
      if (!mounted) return;
      setJoinedRoom(false);
      setWaitingRoomState({
        roomId: waitRoomId || mainRoomIdRef.current || roomIdRef.current,
        hostName: hostName || 'Host',
      });
    };

    const handleRoomAdmitted = () => {
      if (!mounted) return;
      setWaitingRoomState(null);
      showToast('You were admitted to the meeting', 'success');
    };

    const handleRoomDenied = ({ message }) => {
      if (!mounted) return;
      const reason = message || 'The host declined your request to join this meeting.';
      roomIdRef.current = '';
      mainRoomIdRef.current = '';
      setWaitingRoomState(null);
      setJoinedRoom(false);
      setRoomId('');
      setMainRoomId('');
      setMediaError(reason);
      showToast(reason, 'error');
      window.history.replaceState({}, '', window.location.pathname);
    };

    const handleRoomKicked = ({ message }) => {
      if (!mounted) return;
      const reason = message || 'You were removed from the meeting by the host.';
      Object.keys(roomReconnectTimers.current).forEach(clearPeerTimer);
      Object.values(roomPeers.current).forEach((peer) => { try { peer.destroy(); } catch (e) { /* ignore */ } });
      roomPeers.current = {};
      roomReconnectCounts.current = {};
      roomIdRef.current = '';
      mainRoomIdRef.current = '';
      activeBreakoutRoomRef.current = null;
      prevWaitingIdsRef.current = new Set();
      setWaitingRoomState(null);
      setJoinedRoom(false);
      setRoomId('');
      setMainRoomId('');
      setRoomParticipants([]);
      setBreakoutState(null);
      setActiveBreakoutRoom(null);
      setBreakoutAnnouncement(null);
      setPinnedId(null);
      setPolls([]);
      setNotesState({ content: '', updatedBy: null, updatedAt: null });
      setRoomSecurity({ hostId: null, waitingRoomEnabled: false, locked: false, waitingList: [] });
      if (!activePeerId.current) {
        setMeetingStartedAt(null);
        clearChat();
        clearReactions();
        clearHandQueue();
        if (recorderRef.current) recorderRef.current.stop();
        if (displayStreamRef.current) stopScreenShareRef.current();
      } else {
        clearHandQueue();
      }
      setMediaError(reason);
      showToast(reason, 'error');
      window.history.replaceState({}, '', window.location.pathname);
    };

    const handleRoomSecurityState = (nextSecurity) => {
      if (!mounted || !nextSecurity) return;
      const waitingList = Array.isArray(nextSecurity.waitingList) ? nextSecurity.waitingList : [];
      const hostId = nextSecurity.hostId || null;
      const amHost = Boolean(hostId && hostId === meRef.current);
      if (hostId) {
        isRoomHostRef.current = amHost;
      }

      if (amHost) {
        const previousIds = prevWaitingIdsRef.current;
        const newlyWaiting = waitingList.filter((entry) => entry && entry.id && !previousIds.has(entry.id));
        if (newlyWaiting.length > 0) {
          const newest = newlyWaiting[newlyWaiting.length - 1];
          showToast(`${newest.name || 'Someone'} is waiting to join`, 'info');
        }
      }
      prevWaitingIdsRef.current = new Set(waitingList.map((entry) => entry.id));

      setRoomSecurity({
        hostId,
        waitingRoomEnabled: Boolean(nextSecurity.waitingRoomEnabled),
        locked: Boolean(nextSecurity.locked),
        waitingList,
      });
    };

    const handleHostMutedYou = ({ actorName }) => {
      if (!mounted) return;
      const track = localStreamRef.current && localStreamRef.current.getAudioTracks()[0];
      if (track) {
        track.enabled = false;
      }
      audioEnabledRef.current = false;
      setAudioEnabled(false);
      showToast(`${actorName || 'Host'} muted your microphone`, 'info');
    };

    const handleRoomPollsState = (payload) => {
      if (!mounted || !payload) return;
      setPolls(Array.isArray(payload.polls) ? payload.polls : []);
    };

    const handleRoomNotesState = (payload) => {
      if (!mounted || !payload) return;
      setNotesState({
        content: typeof payload.content === 'string' ? payload.content : '',
        updatedBy: payload.updatedBy || null,
        updatedAt: payload.updatedAt || null,
      });
    };

    socket.on('me', handleMe);
    socket.on('connect', handleSocketConnect);
    socket.on('disconnect', handleSocketDisconnect);
    socket.on('connect_error', handleConnectError);
    socket.on('callUser', handleIncomingCall);
    socket.on('callAccepted', handleCallAccepted);
    socket.on('call-media-state', handleCallMediaState);
    socket.on('call-chat-message', handleChatMessage);
    socket.on('call-reaction', handleReactionEvent);
    socket.on('call-soundboard', handleSoundboardEvent);
    socket.on('call-hand-state', handleCallHandState);
    socket.on('callEnded', handleCallEnded);
    socket.on('call-error', handleCallError);
    socket.on('room-users', handleRoomUsers);
    socket.on('room-user-joined', handleRoomUserJoined);
    socket.on('room-user-renamed', handleRoomUserRenamed);
    socket.on('room-media-state', handleRoomMediaState);
    socket.on('room-chat-history', handleRoomChatHistory);
    socket.on('room-chat-message', handleChatMessage);
    socket.on('room-reaction', handleReactionEvent);
    socket.on('room-soundboard', handleSoundboardEvent);
    socket.on('room-hand-queue', handleRoomHandQueue);
    socket.on('room-signal', handleRoomSignal);
    socket.on('room-user-left', handleRoomUserLeft);
    socket.on('room-error', handleRoomError);
    socket.on('room-waiting', handleRoomWaiting);
    socket.on('room-admitted', handleRoomAdmitted);
    socket.on('room-denied', handleRoomDenied);
    socket.on('room-kicked', handleRoomKicked);
    socket.on('room-security-state', handleRoomSecurityState);
    socket.on('host-muted-you', handleHostMutedYou);
    socket.on('room-polls-state', handleRoomPollsState);
    socket.on('room-notes-state', handleRoomNotesState);
    socket.on('breakout-state', handleBreakoutState);
    socket.on('breakout-moved', handleBreakoutMoved);
    socket.on('breakout-announcement', handleBreakoutAnnouncement);

    return () => {
      mounted = false;
      if (iceRefreshTimer) clearInterval(iceRefreshTimer);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      reactionTimersRef.current.forEach((timerId) => clearTimeout(timerId));
      reactionTimersRef.current.clear();
      socket.off('me', handleMe);
      socket.off('connect', handleSocketConnect);
      socket.off('disconnect', handleSocketDisconnect);
      socket.off('connect_error', handleConnectError);
      socket.off('callUser', handleIncomingCall);
      socket.off('callAccepted', handleCallAccepted);
      socket.off('call-media-state', handleCallMediaState);
      socket.off('call-chat-message', handleChatMessage);
      socket.off('call-reaction', handleReactionEvent);
      socket.off('call-soundboard', handleSoundboardEvent);
      socket.off('call-hand-state', handleCallHandState);
      socket.off('callEnded', handleCallEnded);
      socket.off('call-error', handleCallError);
      socket.off('room-users', handleRoomUsers);
      socket.off('room-user-joined', handleRoomUserJoined);
      socket.off('room-user-renamed', handleRoomUserRenamed);
      socket.off('room-media-state', handleRoomMediaState);
      socket.off('room-chat-history', handleRoomChatHistory);
      socket.off('room-chat-message', handleChatMessage);
      socket.off('room-reaction', handleReactionEvent);
      socket.off('room-soundboard', handleSoundboardEvent);
      socket.off('room-hand-queue', handleRoomHandQueue);
      socket.off('room-signal', handleRoomSignal);
      socket.off('room-user-left', handleRoomUserLeft);
      socket.off('room-error', handleRoomError);
      socket.off('room-waiting', handleRoomWaiting);
      socket.off('room-admitted', handleRoomAdmitted);
      socket.off('room-denied', handleRoomDenied);
      socket.off('room-kicked', handleRoomKicked);
      socket.off('room-security-state', handleRoomSecurityState);
      socket.off('host-muted-you', handleHostMutedYou);
      socket.off('room-polls-state', handleRoomPollsState);
      socket.off('room-notes-state', handleRoomNotesState);
      socket.off('breakout-state', handleBreakoutState);
      socket.off('breakout-moved', handleBreakoutMoved);
      socket.off('breakout-announcement', handleBreakoutAnnouncement);
      Object.keys(roomReconnectTimers.current).forEach(clearPeerTimer);
      if (recorderRef.current) recorderRef.current.stop();
      recordingsRef.current.forEach((item) => {
        if (item.url) {
          try { URL.revokeObjectURL(item.url); } catch (e) { /* ignore */ }
        }
      });
      if (connectionRef.current) connectionRef.current.destroy();
      Object.values(roomPeers.current).forEach((peer) => peer.destroy());
      if (effectsProcessorRef.current) effectsProcessorRef.current.destroy();
      if (displayStreamRef.current) displayStreamRef.current.getTracks().forEach((track) => track.stop());
      if (localStreamRef.current) localStreamRef.current.getTracks().forEach((track) => track.stop());
    };
  }, [acquireMedia, clearChat, clearHandQueue, clearReactions, createRoomPeer, fetchIceServers, showToast]);

  useEffect(() => {
    const monitor = createActiveSpeakerMonitor({
      onSpeakerChange: (nextSpeakerId) => {
        setActiveSpeakerId(nextSpeakerId);
      },
    });
    speakerMonitorRef.current = monitor;
    return () => {
      speakerMonitorRef.current = null;
      monitor.destroy();
    };
  }, []);

  useEffect(() => {
    if (!speakerMonitorRef.current) return;
    const sources = [];
    if (audioEnabled && stream) {
      sources.push({ id: 'local', stream });
    }
    if ((callAccepted || directPeerState === 'connecting') && !callEnded && remoteStream && remoteMediaState.audioEnabled) {
      sources.push({ id: 'direct-remote', stream: remoteStream });
    }
    roomParticipants.forEach((participant) => {
      if (participant && participant.id && participant.stream && participant.audioEnabled !== false) {
        sources.push({ id: participant.id, stream: participant.stream });
      }
    });
    speakerMonitorRef.current.setStreams(sources);
  }, [audioEnabled, stream, callAccepted, directPeerState, callEnded, remoteStream, remoteMediaState.audioEnabled, roomParticipants]);

  useEffect(() => {
    if (mediaReady && roomId && roomId !== roomIdRef.current) {
      roomIdRef.current = roomId;
      socket.emit('room-join', {
        roomId,
        name: nameRef.current || 'Guest',
        audioEnabled: audioEnabledRef.current,
        videoEnabled: videoEnabledRef.current,
        isSharingScreen: sharingRef.current,
        waitingRoomEnabled: Boolean(pendingJoinOptionsRef.current?.waitingRoomEnabled),
      });
    } else if (mediaReady && roomId && roomId === roomIdRef.current) {
      socket.emit('room-update-name', { name: name || 'Guest' });
    }
  }, [mediaReady, roomId, name]);

  const leaveRoom = useCallback(() => {
    if (roomIdRef.current || mainRoomIdRef.current) {
      socket.emit('room-leave', { roomId: roomIdRef.current || mainRoomIdRef.current });
    }
    Object.keys(roomReconnectTimers.current).forEach(clearPeerTimer);
    Object.values(roomPeers.current).forEach((peer) => { try { peer.destroy(); } catch (e) { /* ignore */ } });
    roomPeers.current = {};
    roomIdRef.current = '';
    mainRoomIdRef.current = '';
    activeBreakoutRoomRef.current = null;
    pendingJoinOptionsRef.current = { waitingRoomEnabled: false };
    prevWaitingIdsRef.current = new Set();
    setRoomParticipants([]);
    setJoinedRoom(false);
    setWaitingRoomState(null);
    setRoomId('');
    setMainRoomId('');
    setBreakoutState(null);
    setActiveBreakoutRoom(null);
    setBreakoutAnnouncement(null);
    setPinnedId(null);
    setPolls([]);
    setNotesState({ content: '', updatedBy: null, updatedAt: null });
    setRoomSecurity({ hostId: null, waitingRoomEnabled: false, locked: false, waitingList: [] });
    if (!activePeerId.current) {
      setMeetingStartedAt(null);
      setActiveSpeakerId(null);
      clearChat();
      clearReactions();
      clearHandQueue();
      if (recorderRef.current) recorderRef.current.stop();
      if (displayStreamRef.current) stopScreenShareRef.current();
    } else {
      clearHandQueue();
    }
    window.history.replaceState({}, '', window.location.pathname);
  }, [clearChat, clearHandQueue, clearReactions]);

  const joinRoom = useCallback((requestedRoomId, options = {}) => {
    const cleanId = (requestedRoomId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    if (!cleanId) {
      setMediaError('Enter a valid room name (letters, numbers, hyphens, or underscores).');
      return;
    }
    if (mainRoomIdRef.current === cleanId && roomIdRef.current) return;
    if (roomIdRef.current && roomIdRef.current !== cleanId) leaveRoom();
    const joinOptions = {
      waitingRoomEnabled: Boolean(options?.waitingRoomEnabled),
    };
    pendingJoinOptionsRef.current = joinOptions;
    prevWaitingIdsRef.current = new Set();
    roomIdRef.current = '';
    mainRoomIdRef.current = cleanId;
    activeBreakoutRoomRef.current = null;
    setMediaError('');
    setRoomParticipants([]);
    setJoinedRoom(false);
    setWaitingRoomState(null);
    setBreakoutState(null);
    setActiveBreakoutRoom(null);
    setBreakoutAnnouncement(null);
    setPolls([]);
    setNotesState({ content: '', updatedBy: null, updatedAt: null });
    setRoomSecurity({ hostId: null, waitingRoomEnabled: joinOptions.waitingRoomEnabled, locked: false, waitingList: [] });
    setMainRoomId(cleanId);
    setRoomId(cleanId);
    window.history.replaceState({}, '', `${window.location.pathname}?room=${encodeURIComponent(cleanId)}`);
    if (mediaReady) {
      roomIdRef.current = cleanId;
      socket.emit('room-join', {
        roomId: cleanId,
        name: nameRef.current || 'Guest',
        audioEnabled: audioEnabledRef.current,
        videoEnabled: videoEnabledRef.current,
        isSharingScreen: sharingRef.current,
        waitingRoomEnabled: joinOptions.waitingRoomEnabled,
      });
    }
  }, [leaveRoom, mediaReady]);

  const startBreakoutRooms = useCallback((options = {}) => {
    if (!mainRoomIdRef.current) return;
    socket.emit('breakout-start', options);
  }, []);

  const assignBreakoutParticipant = useCallback((participantId, targetRoomId) => {
    if (!participantId || !targetRoomId) return;
    socket.emit('breakout-assign', { participantId, targetRoomId });
  }, []);

  const joinBreakoutRoom = useCallback((targetRoomId) => {
    if (!targetRoomId) return;
    socket.emit('breakout-join', { targetRoomId });
  }, []);

  const returnToMainRoom = useCallback(() => {
    socket.emit('breakout-return-main');
  }, []);

  const updateBreakoutSettings = useCallback((settings = {}) => {
    socket.emit('breakout-settings', settings);
  }, []);

  const broadcastBreakoutMessage = useCallback((text) => {
    const trimmed = (text || '').trim();
    if (!trimmed) return false;
    socket.emit('breakout-broadcast', { text: trimmed });
    return true;
  }, []);

  const closeAllBreakoutRooms = useCallback(() => {
    socket.emit('breakout-close-all');
  }, []);

  const dismissBreakoutAnnouncement = useCallback(() => {
    setBreakoutAnnouncement(null);
  }, []);

  const emitMediaState = (next) => {
    if (roomIdRef.current) socket.emit('room-media-state', next);
    if (activePeerId.current) socket.emit('call-media-state', next);
  };

  const sendChatMessage = useCallback((text) => {
    const trimmed = (text || '').trim();
    if (!trimmed) return false;
    if (roomIdRef.current) {
      socket.emit('room-chat-send', { text: trimmed });
      return true;
    }
    if (activePeerId.current) {
      socket.emit('call-chat-send', { text: trimmed, name: nameRef.current || 'Guest' });
      return true;
    }
    return false;
  }, []);

  const sendReaction = useCallback((reaction) => {
    if (!reaction) return false;
    if (roomIdRef.current) {
      socket.emit('room-reaction', { reaction });
      return true;
    }
    if (activePeerId.current) {
      socket.emit('call-reaction', { reaction, name: nameRef.current || 'Guest' });
      return true;
    }
    return false;
  }, []);

  const toggleSoundboardMuted = useCallback(() => {
    const nextMuted = !soundboardMutedRef.current;
    soundboardMutedRef.current = nextMuted;
    setSoundboardMutedState(nextMuted);
    writeBooleanPref(SOUNDBOARD_MUTED_STORAGE_KEY, nextMuted);
    showToast(nextMuted ? 'Soundboard audio muted' : 'Soundboard audio enabled', 'info');
  }, [showToast]);

  const sendSoundEffect = useCallback((effectId) => {
    if (!effectId) return false;
    if (roomIdRef.current) {
      socket.emit('room-soundboard', { effect: effectId });
      return true;
    }
    if (activePeerId.current) {
      socket.emit('call-soundboard', { effect: effectId, name: nameRef.current || 'Guest' });
      return true;
    }
    return false;
  }, []);

  const toggleHandRaise = useCallback(() => {
    const currentlyRaised = Boolean(meRef.current && handQueueRef.current.some((entry) => entry.id === meRef.current));
    const nextRaised = !currentlyRaised;
    if (roomIdRef.current) {
      socket.emit('room-hand-raise', { raised: nextRaised });
      return true;
    }
    if (activePeerId.current) {
      socket.emit('call-hand-raise', { raised: nextRaised, name: nameRef.current || 'Guest' });
      return true;
    }
    return false;
  }, []);

  const lowerParticipantHand = useCallback((participantId) => {
    if (!participantId) return false;
    if (roomIdRef.current) {
      if (participantId === meRef.current) {
        socket.emit('room-hand-raise', { raised: false });
      } else {
        socket.emit('room-hand-lower', { participantId });
      }
      return true;
    }
    if (activePeerId.current && participantId === meRef.current) {
      socket.emit('call-hand-raise', { raised: false, name: nameRef.current || 'Guest' });
      return true;
    }
    return false;
  }, []);

  const lowerAllHands = useCallback(() => {
    if (!roomIdRef.current) return false;
    socket.emit('room-hand-lower-all');
    return true;
  }, []);

  const updateRoomSecurity = useCallback((settings = {}) => {
    if (!mainRoomIdRef.current) return false;
    socket.emit('room-security-update', settings);
    return true;
  }, []);

  const admitWaitingParticipant = useCallback((participantId) => {
    if (!mainRoomIdRef.current || !participantId) return false;
    socket.emit('room-waiting-admit', { participantId });
    return true;
  }, []);

  const admitAllWaiting = useCallback(() => {
    if (!mainRoomIdRef.current) return false;
    socket.emit('room-waiting-admit', { all: true });
    return true;
  }, []);

  const denyWaitingParticipant = useCallback((participantId) => {
    if (!mainRoomIdRef.current || !participantId) return false;
    socket.emit('room-waiting-deny', { participantId });
    return true;
  }, []);

  const muteParticipant = useCallback((participantId) => {
    if (!roomIdRef.current || !participantId) return false;
    socket.emit('room-mute-participant', { participantId });
    return true;
  }, []);

  const muteAllParticipants = useCallback(() => {
    if (!roomIdRef.current) return false;
    socket.emit('room-mute-participant', { all: true });
    return true;
  }, []);

  const removeParticipant = useCallback((participantId) => {
    if (!mainRoomIdRef.current || !participantId) return false;
    socket.emit('room-remove-participant', { participantId });
    return true;
  }, []);

  const createPoll = useCallback((question, options) => {
    if (!mainRoomIdRef.current) return false;
    socket.emit('room-poll-create', { question, options });
    return true;
  }, []);

  const votePoll = useCallback((pollId, optionId) => {
    if (!mainRoomIdRef.current || !pollId || !optionId) return false;
    socket.emit('room-poll-vote', { pollId, optionId });
    return true;
  }, []);

  const closePoll = useCallback((pollId) => {
    if (!mainRoomIdRef.current || !pollId) return false;
    socket.emit('room-poll-close', { pollId });
    return true;
  }, []);

  const updateSharedNotes = useCallback((content) => {
    if (!mainRoomIdRef.current) return false;
    socket.emit('room-notes-update', { content });
    return true;
  }, []);

  const toggleAudio = async () => {
    const track = localStreamRef.current && localStreamRef.current.getAudioTracks()[0];
    if (!track) {
      const acquired = await acquireMedia(selectedAudioId, selectedVideoId, 'audio');
      if (acquired) emitMediaState({ audioEnabled: true });
      return;
    }
    track.enabled = !track.enabled;
    setAudioEnabled(track.enabled);
    emitMediaState({ audioEnabled: track.enabled });
  };

  const toggleVideo = async () => {
    const track = localStreamRef.current && localStreamRef.current.getVideoTracks()[0];
    if (!track) {
      const acquired = await acquireMedia(selectedAudioId, selectedVideoId, 'video');
      if (acquired) emitMediaState({ videoEnabled: true });
      return;
    }
    track.enabled = !track.enabled;
    setVideoEnabled(track.enabled);
    emitMediaState({ videoEnabled: track.enabled });
  };

  const switchAudioDevice = async (deviceId, processingOverride = null) => {
    setSelectedAudioId(deviceId);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return false;
    const prefs = processingOverride || {
      noiseSuppression: noiseSuppressionRef.current,
      echoCancellation: echoCancellationRef.current,
    };
    try {
      const nextAudioStream = await navigator.mediaDevices.getUserMedia({
        audio: buildAudioConstraints({
          deviceId,
          noiseSuppression: prefs.noiseSuppression,
          echoCancellation: prefs.echoCancellation,
        }),
        video: false,
      });
      const newTrack = nextAudioStream.getAudioTracks()[0];
      const oldTrack = localStreamRef.current && localStreamRef.current.getAudioTracks()[0];
      if (newTrack && localStreamRef.current) {
        newTrack.enabled = audioEnabledRef.current;
        if (oldTrack) {
          replaceTrackInPeers(oldTrack, newTrack, localStreamRef.current);
          localStreamRef.current.removeTrack(oldTrack);
          oldTrack.stop();
        }
        localStreamRef.current.addTrack(newTrack);
        const refreshed = new MediaStream(localStreamRef.current.getTracks());
        localStreamRef.current = refreshed;
        setStream(refreshed);
        if (!processingOverride) showToast('Microphone updated', 'success');
      }
      return true;
    } catch (error) {
      if (!processingOverride) showToast('Could not switch microphone', 'error');
      return false;
    }
  };

  const applyAudioProcessing = useCallback(async (nextPrefs, label) => {
    const updated = {
      noiseSuppression: nextPrefs.noiseSuppression !== undefined ? Boolean(nextPrefs.noiseSuppression) : noiseSuppressionRef.current,
      echoCancellation: nextPrefs.echoCancellation !== undefined ? Boolean(nextPrefs.echoCancellation) : echoCancellationRef.current,
    };
    setNoiseSuppressionState(updated.noiseSuppression);
    setEchoCancellationState(updated.echoCancellation);
    noiseSuppressionRef.current = updated.noiseSuppression;
    echoCancellationRef.current = updated.echoCancellation;
    writeBooleanPref(NOISE_SUPPRESSION_STORAGE_KEY, updated.noiseSuppression);
    writeBooleanPref(ECHO_CANCELLATION_STORAGE_KEY, updated.echoCancellation);

    const audioTrack = localStreamRef.current && localStreamRef.current.getAudioTracks()[0];
    if (audioTrack) {
      const applied = await applyAudioConstraintsToTrack(audioTrack, updated);
      if (!applied && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        await switchAudioDevice(selectedAudioId, updated);
      }
    }
    showToast(label, 'success');
  }, [selectedAudioId, showToast]);

  const toggleNoiseSuppression = useCallback(() => {
    const nextValue = !noiseSuppressionRef.current;
    applyAudioProcessing(
      { noiseSuppression: nextValue },
      nextValue ? 'Noise suppression enabled' : 'Noise suppression disabled',
    );
  }, [applyAudioProcessing]);

  const toggleEchoCancellation = useCallback(() => {
    const nextValue = !echoCancellationRef.current;
    applyAudioProcessing(
      { echoCancellation: nextValue },
      nextValue ? 'Echo cancellation enabled' : 'Echo cancellation disabled',
    );
  }, [applyAudioProcessing]);

  const switchVideoDevice = async (deviceId) => {
    setSelectedVideoId(deviceId);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
    try {
      const nextVideoStream = await navigator.mediaDevices.getUserMedia({
        video: { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      const newTrack = nextVideoStream.getVideoTracks()[0];
      const oldTrack = localStreamRef.current && localStreamRef.current.getVideoTracks()[0];
      if (newTrack && localStreamRef.current) {
        newTrack.enabled = videoEnabledRef.current;
        if (oldTrack && !displayStreamRef.current && !effectsProcessorRef.current) {
          replaceTrackInPeers(oldTrack, newTrack, localStreamRef.current);
        }
        if (oldTrack) {
          localStreamRef.current.removeTrack(oldTrack);
          oldTrack.stop();
        }
        localStreamRef.current.addTrack(newTrack);
        const refreshed = new MediaStream(localStreamRef.current.getTracks());
        localStreamRef.current = refreshed;
        setStream(refreshed);
        if (effectsProcessorRef.current) {
          effectsProcessorRef.current.updateSourceStream(refreshed);
        } else if (!displayStreamRef.current) {
          activeVideoTrackRef.current = newTrack;
          setPreviewStream(refreshed);
        }
        showToast('Camera updated', 'success');
      }
    } catch (error) {
      showToast('Could not switch camera', 'error');
    }
  };

  const stopScreenShare = useCallback(() => {
    const displayTrack = displayStreamRef.current && displayStreamRef.current.getVideoTracks()[0];
    const processedTrack = processedStreamRef.current && processedStreamRef.current.getVideoTracks()[0];
    const cameraTrack = localStreamRef.current && localStreamRef.current.getVideoTracks()[0];
    const restoreTrack = processedTrack || cameraTrack;
    const restoreStream = processedTrack ? processedStreamRef.current : localStreamRef.current;

    if (displayTrack && restoreTrack && restoreStream) {
      replaceTrackInPeers(displayTrack, restoreTrack, restoreStream);
      activeVideoTrackRef.current = restoreTrack;
    } else if (displayTrack && displayStreamRef.current) {
      if (connectionRef.current && !connectionRef.current.destroyed) {
        try { connectionRef.current.removeTrack(displayTrack, displayStreamRef.current); } catch (e) { /* ignore */ }
      }
      Object.values(roomPeers.current).forEach((peer) => {
        if (peer && !peer.destroyed) {
          try { peer.removeTrack(displayTrack, displayStreamRef.current); } catch (e) { /* ignore */ }
        }
      });
      activeVideoTrackRef.current = null;
    }
    if (displayStreamRef.current) displayStreamRef.current.getTracks().forEach((track) => track.stop());
    displayStreamRef.current = null;
    setPreviewStream(restoreStream || localStreamRef.current);
    setIsSharingScreen(false);
    setPinnedId((prev) => (prev === 'local' ? null : prev));
    emitMediaState({ isSharingScreen: false });
  }, [replaceTrackInPeers]);

  stopScreenShareRef.current = stopScreenShare;

  const startScreenShare = async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      setMediaError('Screen sharing is not supported by this browser. Use a recent desktop browser over HTTPS.');
      showToast('Screen sharing unavailable in this browser', 'error');
      return;
    }
    if (displayStreamRef.current) {
      stopScreenShare();
      return;
    }
    const requestStartedAt = Date.now();
    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const displayTrack = displayStream.getVideoTracks()[0];
      const currentSentTrack = activeVideoTrackRef.current
        || (processedStreamRef.current && processedStreamRef.current.getVideoTracks()[0])
        || (localStreamRef.current && localStreamRef.current.getVideoTracks()[0]);

      if (!displayTrack) {
        displayStream.getTracks().forEach((track) => track.stop());
        return;
      }

      if (currentSentTrack) {
        replaceTrackInPeers(currentSentTrack, displayTrack, displayStream);
      } else {
        if (connectionRef.current && !connectionRef.current.destroyed) {
          try { connectionRef.current.addTrack(displayTrack, displayStream); } catch (e) { /* ignore */ }
        }
        Object.values(roomPeers.current).forEach((peer) => {
          if (peer && !peer.destroyed) {
            try { peer.addTrack(displayTrack, displayStream); } catch (e) { /* ignore */ }
          }
        });
      }

      activeVideoTrackRef.current = displayTrack;
      displayStreamRef.current = displayStream;
      setPreviewStream(displayStream);
      displayTrack.onended = stopScreenShare;
      setIsSharingScreen(true);
      setMediaError('');
      emitMediaState({ isSharingScreen: true });
      showToast('Screen sharing started', 'success');
    } catch (error) {
      const elapsed = Date.now() - requestStartedAt;
      const policyBlocked = Boolean(
        document.featurePolicy
        && typeof document.featurePolicy.allowsFeature === 'function'
        && !document.featurePolicy.allowsFeature('display-capture'),
      );
      if (isEmbedded && (policyBlocked || error?.name === 'SecurityError' || (error?.name === 'NotAllowedError' && elapsed < 250))) {
        setMediaNotice('Screen sharing is blocked inside this embedded preview frame. Open VideoMeet in a new tab to share your screen.');
        showToast('Open in a new tab to share your screen', 'info');
      } else if (error && error.name !== 'NotAllowedError') {
        setMediaError('Unable to start screen sharing. Check browser permissions and try again.');
      }
    }
  };

  const answerCall = () => {
    if (!call.signal) {
      setMediaError('No incoming call signal available.');
      return;
    }
    activePeerId.current = call.from;
    setCallAccepted(true);
    setCallEnded(false);
    setDirectPeerState('connecting');
    setMeetingStartedAt((prev) => prev || Date.now());
    setMediaError('');

    const outgoing = getOutgoingStream();
    const peer = new Peer({
      initiator: false,
      trickle: true,
      config: { iceServers: iceServersRef.current },
      ...(outgoing ? { stream: outgoing } : {}),
    });

    peer.on('signal', (data) => socket.emit('answerCall', { signal: data, to: call.from }));
    peer.on('stream', (remote) => {
      setRemoteStream(remote);
      setDirectPeerState('connected');
    });
    peer.on('track', (track, remote) => {
      const tracks = remote && typeof remote.getTracks === 'function' ? remote.getTracks() : [track];
      setRemoteStream(new MediaStream(tracks.includes(track) ? tracks : [...tracks, track]));
      setDirectPeerState('connected');
    });
    peer.on('connect', () => setDirectPeerState('connected'));
    peer.on('error', () => {
      setDirectPeerState('failed');
      setMediaError('The peer connection encountered a problem. Check your network and try again.');
    });
    attachPeerMonitoring(peer, setDirectPeerState);
    connectionRef.current = peer;
    peer.signal(call.signal);
    socket.emit('call-media-state', {
      audioEnabled: audioEnabledRef.current,
      videoEnabled: videoEnabledRef.current,
      isSharingScreen: sharingRef.current,
    });
  };

  const callUser = (id) => {
    if (!id || !id.trim()) {
      setMediaError('Enter the other participant’s call ID.');
      return;
    }
    const targetId = id.trim();
    if (targetId === meRef.current) {
      setMediaError('You cannot call your own call ID.');
      return;
    }
    activePeerId.current = targetId;
    setCallAccepted(false);
    setCallEnded(false);
    setDirectPeerState('calling');
    setRemoteStream(null);
    setMediaError('');

    const outgoing = getOutgoingStream();
    const peer = new Peer({
      initiator: true,
      trickle: true,
      config: { iceServers: iceServersRef.current },
      ...(outgoing ? { stream: outgoing } : {}),
    });

    peer.on('signal', (data) => socket.emit('callUser', { userToCall: targetId, signalData: data, name: nameRef.current || 'Guest' }));
    peer.on('stream', (remote) => {
      setRemoteStream(remote);
      setDirectPeerState('connected');
    });
    peer.on('track', (track, remote) => {
      const tracks = remote && typeof remote.getTracks === 'function' ? remote.getTracks() : [track];
      setRemoteStream(new MediaStream(tracks.includes(track) ? tracks : [...tracks, track]));
      setDirectPeerState('connected');
    });
    peer.on('connect', () => setDirectPeerState('connected'));
    peer.on('error', () => {
      setDirectPeerState('failed');
      setMediaError('The peer connection encountered a problem. Check your network and try again.');
    });
    attachPeerMonitoring(peer, setDirectPeerState);
    connectionRef.current = peer;
  };

  const leaveCall = () => {
    if (activePeerId.current) socket.emit('endCall', { to: activePeerId.current });
    if (connectionRef.current) {
      try { connectionRef.current.destroy(); } catch (e) { /* ignore */ }
    }
    connectionRef.current = null;
    activePeerId.current = null;
    setCallAccepted(false);
    setCallEnded(true);
    setDirectPeerState('idle');
    setRemoteStream(null);
    setRemoteMediaState({ audioEnabled: true, videoEnabled: true, isSharingScreen: false });
    setCall({});
    setPinnedId((prev) => (prev === 'direct-remote' ? null : prev));
    if (!roomIdRef.current) {
      setMeetingStartedAt(null);
      clearChat();
      clearReactions();
      clearHandQueue();
      if (recorderRef.current) recorderRef.current.stop();
      if (displayStreamRef.current) stopScreenShareRef.current();
    }
  };

  const copyInviteLink = () => {
    const targetRoom = mainRoomId || roomId;
    if (!targetRoom) return;
    const invite = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(targetRoom)}`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(invite)
        .then(() => showToast('Invite link copied to clipboard', 'success'))
        .catch(() => setMediaError('Could not copy the invite link. Copy it from the browser address bar.'));
    }
  };

  const copyCallId = () => {
    if (!me) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(me)
        .then(() => showToast('Call ID copied to clipboard', 'success'))
        .catch(() => setMediaError('Could not copy your call ID.'));
    }
  };

  return (
    <SocketContext.Provider value={{
      socketStatus,
      turnEnabled,
      call,
      callAccepted,
      callEnded,
      directPeerState,
      remoteMediaState,
      myVideo,
      userVideo,
      stream,
      previewStream,
      remoteStream,
      mediaReady,
      mediaError,
      mediaNotice,
      isEmbedded,
      dismissMediaAlert,
      audioDevices,
      videoDevices,
      selectedAudioId,
      selectedVideoId,
      acquireMedia,
      switchAudioDevice,
      switchVideoDevice,
      roomParticipants,
      roomId,
      mainRoomId,
      breakoutState,
      activeBreakoutRoom,
      breakoutAnnouncement,
      isRoomHost: Boolean((((roomSecurity && roomSecurity.hostId) || (breakoutState && breakoutState.hostId)) === me) && me),
      waitingRoomState,
      roomSecurity,
      polls,
      notesState,
      activeSpeakerId,
      updateRoomSecurity,
      admitWaitingParticipant,
      admitAllWaiting,
      denyWaitingParticipant,
      muteParticipant,
      muteAllParticipants,
      removeParticipant,
      createPoll,
      votePoll,
      closePoll,
      updateSharedNotes,
      startBreakoutRooms,
      assignBreakoutParticipant,
      joinBreakoutRoom,
      returnToMainRoom,
      updateBreakoutSettings,
      broadcastBreakoutMessage,
      closeAllBreakoutRooms,
      dismissBreakoutAnnouncement,
      joinedRoom,
      joinRoom,
      leaveRoom,
      reconnectRoomPeer,
      pinnedId,
      setPinnedId,
      meetingStartedAt,
      toast,
      showToast,
      copyInviteLink,
      copyCallId,
      isSharingScreen,
      startScreenShare,
      stopScreenShare,
      audioEnabled,
      videoEnabled,
      toggleAudio,
      toggleVideo,
      backgroundBlur,
      setBackgroundBlur,
      videoFilter,
      setVideoFilter,
      name,
      setName,
      me,
      callUser,
      leaveCall,
      answerCall,
      chatMessages,
      unreadChatCount,
      sendChatMessage,
      setChatOpen,
      markChatRead,
      isRecording,
      recordingStartedAt,
      recordingSupported,
      recordings,
      startRecording,
      stopRecording,
      deleteRecording,
      reactions,
      sendReaction,
      soundboardMuted,
      lastSoundEvent,
      toggleSoundboardMuted,
      sendSoundEffect,
      handQueue,
      handRaised: Boolean(me && handQueue.some((entry) => entry.id === me)),
      unreadHandCount,
      toggleHandRaise,
      lowerParticipantHand,
      lowerAllHands,
      setParticipantsOpen,
      markHandsRead,
      noiseSuppression,
      echoCancellation,
      toggleNoiseSuppression,
      toggleEchoCancellation,
    }}
    >
      {children}
    </SocketContext.Provider>
  );
};

export { ContextProvider, SocketContext };
