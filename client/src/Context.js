import React, { createContext, useState, useRef, useEffect, useCallback } from 'react';
import { io } from 'socket.io-client';
import Peer from 'simple-peer';
import { createVideoEffectsProcessor } from './utils/videoEffects';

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
  const [joinedRoom, setJoinedRoom] = useState(false);
  const [pinnedId, setPinnedId] = useState(null);
  const [meetingStartedAt, setMeetingStartedAt] = useState(null);
  const [toast, setToast] = useState(null);

  const [isSharingScreen, setIsSharingScreen] = useState(false);
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [videoEnabled, setVideoEnabled] = useState(true);
  const [backgroundBlur, setBackgroundBlurState] = useState(() => readStorage('videomeet:bg-blur', 'off'));
  const [videoFilter, setVideoFilterState] = useState(() => readStorage('videomeet:video-filter', 'none'));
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
  const meRef = useRef('');
  const audioEnabledRef = useRef(audioEnabled);
  const videoEnabledRef = useRef(videoEnabled);
  const sharingRef = useRef(isSharingScreen);
  const blurRef = useRef(backgroundBlur);
  const filterRef = useRef(videoFilter);
  const toastTimerRef = useRef(null);

  nameRef.current = name;
  audioEnabledRef.current = audioEnabled;
  videoEnabledRef.current = videoEnabled;
  sharingRef.current = isSharingScreen;
  blurRef.current = backgroundBlur;
  filterRef.current = videoFilter;

  const showToast = useCallback((message, type = 'info') => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ id: Date.now(), message, type });
    toastTimerRef.current = setTimeout(() => setToast(null), 3600);
  }, []);

  const setName = useCallback((nextName) => {
    setNameState(nextName);
    writeSavedName(nextName);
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

  const replaceTrackInPeers = useCallback((oldTrack, newTrack, targetStream) => {
    if (!oldTrack || !newTrack || !targetStream) return;
    if (connectionRef.current && !connectionRef.current.destroyed) {
      try { connectionRef.current.replaceTrack(oldTrack, newTrack, targetStream); } catch (e) { /* ignore */ }
    }
    Object.values(roomPeers.current).forEach((peer) => {
      if (peer && !peer.destroyed) {
        try { peer.replaceTrack(oldTrack, newTrack, targetStream); } catch (e) { /* ignore */ }
      }
    });
  }, []);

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

    const audioConstraint = audioDeviceId ? { deviceId: { exact: audioDeviceId } } : true;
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
      if (roomIdRef.current) {
        Object.values(roomPeers.current).forEach((peer) => { try { peer.destroy(); } catch (e) { /* ignore */ } });
        roomPeers.current = {};
        setRoomParticipants([]);
        setJoinedRoom(false);
        socket.emit('room-join', {
          roomId: roomIdRef.current,
          name: nameRef.current || 'Guest',
          audioEnabled: audioEnabledRef.current,
          videoEnabled: videoEnabledRef.current,
          isSharingScreen: sharingRef.current,
        });
      }
    };

    const handleSocketDisconnect = () => {
      setSocketStatus('reconnecting');
      Object.values(roomPeers.current).forEach((peer) => { try { peer.destroy(); } catch (e) { /* ignore */ } });
      roomPeers.current = {};
      setRoomParticipants([]);
      setJoinedRoom(false);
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
      if (!roomIdRef.current) setMeetingStartedAt(null);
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
      if (code === 'ROOM_FULL' || code === 'INVALID_ROOM') {
        roomIdRef.current = '';
        setJoinedRoom(false);
        setRoomId('');
        setMeetingStartedAt(null);
        window.history.replaceState({}, '', window.location.pathname);
      }
    };

    socket.on('me', handleMe);
    socket.on('connect', handleSocketConnect);
    socket.on('disconnect', handleSocketDisconnect);
    socket.on('connect_error', handleConnectError);
    socket.on('callUser', handleIncomingCall);
    socket.on('callAccepted', handleCallAccepted);
    socket.on('call-media-state', handleCallMediaState);
    socket.on('callEnded', handleCallEnded);
    socket.on('call-error', handleCallError);
    socket.on('room-users', handleRoomUsers);
    socket.on('room-user-joined', handleRoomUserJoined);
    socket.on('room-user-renamed', handleRoomUserRenamed);
    socket.on('room-media-state', handleRoomMediaState);
    socket.on('room-signal', handleRoomSignal);
    socket.on('room-user-left', handleRoomUserLeft);
    socket.on('room-error', handleRoomError);

    return () => {
      mounted = false;
      if (iceRefreshTimer) clearInterval(iceRefreshTimer);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      socket.off('me', handleMe);
      socket.off('connect', handleSocketConnect);
      socket.off('disconnect', handleSocketDisconnect);
      socket.off('connect_error', handleConnectError);
      socket.off('callUser', handleIncomingCall);
      socket.off('callAccepted', handleCallAccepted);
      socket.off('call-media-state', handleCallMediaState);
      socket.off('callEnded', handleCallEnded);
      socket.off('call-error', handleCallError);
      socket.off('room-users', handleRoomUsers);
      socket.off('room-user-joined', handleRoomUserJoined);
      socket.off('room-user-renamed', handleRoomUserRenamed);
      socket.off('room-media-state', handleRoomMediaState);
      socket.off('room-signal', handleRoomSignal);
      socket.off('room-user-left', handleRoomUserLeft);
      socket.off('room-error', handleRoomError);
      Object.keys(roomReconnectTimers.current).forEach(clearPeerTimer);
      if (connectionRef.current) connectionRef.current.destroy();
      Object.values(roomPeers.current).forEach((peer) => peer.destroy());
      if (effectsProcessorRef.current) effectsProcessorRef.current.destroy();
      if (displayStreamRef.current) displayStreamRef.current.getTracks().forEach((track) => track.stop());
      if (localStreamRef.current) localStreamRef.current.getTracks().forEach((track) => track.stop());
    };
  }, [acquireMedia, createRoomPeer, fetchIceServers, showToast]);

  useEffect(() => {
    if (mediaReady && roomId && roomId !== roomIdRef.current) {
      roomIdRef.current = roomId;
      socket.emit('room-join', {
        roomId,
        name: nameRef.current || 'Guest',
        audioEnabled: audioEnabledRef.current,
        videoEnabled: videoEnabledRef.current,
        isSharingScreen: sharingRef.current,
      });
    } else if (mediaReady && roomId && roomId === roomIdRef.current) {
      socket.emit('room-update-name', { name: name || 'Guest' });
    }
  }, [mediaReady, roomId, name]);

  const leaveRoom = useCallback(() => {
    if (roomIdRef.current) socket.emit('room-leave', { roomId: roomIdRef.current });
    Object.keys(roomReconnectTimers.current).forEach(clearPeerTimer);
    Object.values(roomPeers.current).forEach((peer) => { try { peer.destroy(); } catch (e) { /* ignore */ } });
    roomPeers.current = {};
    roomIdRef.current = '';
    setRoomParticipants([]);
    setJoinedRoom(false);
    setRoomId('');
    setPinnedId(null);
    if (!activePeerId.current) setMeetingStartedAt(null);
    window.history.replaceState({}, '', window.location.pathname);
  }, []);

  const joinRoom = useCallback((requestedRoomId) => {
    const cleanId = (requestedRoomId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    if (!cleanId) {
      setMediaError('Enter a valid room name (letters, numbers, hyphens, or underscores).');
      return;
    }
    if (roomIdRef.current === cleanId) return;
    if (roomIdRef.current && roomIdRef.current !== cleanId) leaveRoom();
    roomIdRef.current = '';
    setMediaError('');
    setRoomParticipants([]);
    setJoinedRoom(false);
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
      });
    }
  }, [leaveRoom, mediaReady]);

  const emitMediaState = (next) => {
    if (roomIdRef.current) socket.emit('room-media-state', next);
    if (activePeerId.current) socket.emit('call-media-state', next);
  };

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

  const switchAudioDevice = async (deviceId) => {
    setSelectedAudioId(deviceId);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
    try {
      const nextAudioStream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: deviceId } }, video: false });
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
        showToast('Microphone updated', 'success');
      }
    } catch (error) {
      showToast('Could not switch microphone', 'error');
    }
  };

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

  const startScreenShare = async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      setMediaError('Screen sharing is not supported by this browser. Use a recent browser over HTTPS.');
      return;
    }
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
      if (error && error.name !== 'NotAllowedError') {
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
    if (!roomIdRef.current) setMeetingStartedAt(null);
  };

  const copyInviteLink = () => {
    if (!roomId) return;
    const invite = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(roomId)}`;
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
    }}
    >
      {children}
    </SocketContext.Provider>
  );
};

export { ContextProvider, SocketContext };
