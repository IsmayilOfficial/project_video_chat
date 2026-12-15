import React, { createContext, useState, useRef, useEffect } from 'react';
import { io } from 'socket.io-client';
import Peer from 'simple-peer';

const SocketContext = createContext();
const SIGNALING_URL = process.env.REACT_APP_SIGNALING_URL || 'http://localhost:5000';
const socket = io(SIGNALING_URL);

const ContextProvider = ({ children }) => {
  const initialRoom = new URLSearchParams(window.location.search).get('room') || '';
  const [callAccepted, setCallAccepted] = useState(false);
  const [callEnded, setCallEnded] = useState(false);
  const [stream, setStream] = useState();
  const [previewStream, setPreviewStream] = useState();
  const [remoteStream, setRemoteStream] = useState();
  const [roomParticipants, setRoomParticipants] = useState([]);
  const [roomId, setRoomId] = useState(initialRoom);
  const [joinedRoom, setJoinedRoom] = useState(false);
  const [isSharingScreen, setIsSharingScreen] = useState(false);
  const [mediaError, setMediaError] = useState('');
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [videoEnabled, setVideoEnabled] = useState(true);
  const [name, setName] = useState('');
  const [call, setCall] = useState({});
  const [me, setMe] = useState('');

  const myVideo = useRef();
  const userVideo = useRef();
  const connectionRef = useRef();
  const localStreamRef = useRef();
  const displayStreamRef = useRef();
  const activePeerId = useRef();
  const nameRef = useRef(name);
  nameRef.current = name;
  const roomPeers = useRef({});
  const roomIdRef = useRef('');

  useEffect(() => {
    if (myVideo.current && stream) myVideo.current.srcObject = stream;
  }, [stream]);

  useEffect(() => {
    if (userVideo.current && remoteStream) userVideo.current.srcObject = remoteStream;
  }, [remoteStream, callAccepted]);

  useEffect(() => {
    let mounted = true;
    const handleMe = (id) => setMe(id);
    const handleSocketConnect = () => {
      if (roomIdRef.current) {
        Object.values(roomPeers.current).forEach((peer) => peer.destroy());
        roomPeers.current = {};
        setRoomParticipants([]);
        setJoinedRoom(false);
        socket.emit('room-join', { roomId: roomIdRef.current, name: nameRef.current || 'Guest' });
      }
    };
    const handleSocketDisconnect = () => {
      Object.values(roomPeers.current).forEach((peer) => peer.destroy());
      roomPeers.current = {};
      setRoomParticipants([]);
      setJoinedRoom(false);
    };
    const handleIncomingCall = ({ from, name: callerName, signal }) => {
      setCall({ isReceivingCall: true, from, name: callerName, signal });
    };
    const handleCallAccepted = (signal) => {
      if (!connectionRef.current) return;
      setCallAccepted(true);
      connectionRef.current.signal(signal);
    };
    const handleCallEnded = () => {
      if (connectionRef.current) connectionRef.current.destroy();
      connectionRef.current = null;
      activePeerId.current = null;
      setCallAccepted(false);
      setCallEnded(true);
      setRemoteStream(null);
      setCall({});
    };
    const handleRoomUsers = (users) => {
      if (!mounted) return;
      (users || []).forEach((participant) => createRoomPeer(participant.id, true, participant.name));
      setJoinedRoom(true);
    };
    const handleRoomUserRenamed = ({ id, name: participantName }) => {
      setRoomParticipants((current) => current.map((participant) => participant.id === id ? { ...participant, name: participantName || 'Participant' } : participant));
    };
    const handleRoomUserJoined = ({ id, name: participantName }) => {
      setRoomParticipants((current) => current.some((p) => p.id === id) ? current : [...current, { id, name: participantName || 'Participant' }]);
    };
    const handleRoomSignal = ({ from, signal, name: participantName }) => {
      if (!from || !signal) return;
      let peer = roomPeers.current[from];
      if (!peer) peer = createRoomPeer(from, false, participantName);
      if (peer) peer.signal(signal);
    };
    const handleRoomUserLeft = ({ id }) => {
      const peer = roomPeers.current[id];
      if (peer) peer.destroy();
      delete roomPeers.current[id];
      setRoomParticipants((current) => current.filter((p) => p.id !== id));
    };

    socket.on('me', handleMe);
    socket.on('connect', handleSocketConnect);
    socket.on('disconnect', handleSocketDisconnect);
    socket.on('callUser', handleIncomingCall);
    socket.on('callAccepted', handleCallAccepted);
    socket.on('callEnded', handleCallEnded);
    socket.on('room-users', handleRoomUsers);
    socket.on('room-user-joined', handleRoomUserJoined);
    socket.on('room-user-renamed', handleRoomUserRenamed);
    socket.on('room-signal', handleRoomSignal);
    socket.on('room-user-left', handleRoomUserLeft);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setMediaError('Camera and microphone access requires a modern browser and a secure connection (HTTPS).');
    } else {
      navigator.mediaDevices.getUserMedia({ video: true, audio: true })
        .then((currentStream) => {
          if (mounted) {
            localStreamRef.current = currentStream;
            setStream(currentStream);
            setPreviewStream(currentStream);
          } else currentStream.getTracks().forEach((track) => track.stop());
        })
        .catch((error) => {
          if (!mounted) return;
          setMediaError(error && error.name === 'NotAllowedError'
            ? 'Camera and microphone permission was denied. Allow access in your browser settings and refresh.'
            : 'Unable to access your camera or microphone. Check that they are connected and not being used by another app.');
        });
    }

    return () => {
      mounted = false;
      socket.off('me', handleMe);
      socket.off('connect', handleSocketConnect);
      socket.off('disconnect', handleSocketDisconnect);
      socket.off('callUser', handleIncomingCall);
      socket.off('callAccepted', handleCallAccepted);
      socket.off('callEnded', handleCallEnded);
      socket.off('room-users', handleRoomUsers);
      socket.off('room-user-joined', handleRoomUserJoined);
      socket.off('room-user-renamed', handleRoomUserRenamed);
      socket.off('room-signal', handleRoomSignal);
      socket.off('room-user-left', handleRoomUserLeft);
      if (connectionRef.current) connectionRef.current.destroy();
      Object.values(roomPeers.current).forEach((peer) => peer.destroy());
      if (displayStreamRef.current) displayStreamRef.current.getTracks().forEach((track) => track.stop());
      if (localStreamRef.current) localStreamRef.current.getTracks().forEach((track) => track.stop());
    };
    // Socket listeners and media acquisition are initialized once per provider.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (stream && roomId && roomId !== roomIdRef.current) {
      roomIdRef.current = roomId;
      socket.emit('room-join', { roomId, name: name || 'Guest' });
    } else if (stream && roomId && roomId === roomIdRef.current) {
      socket.emit('room-update-name', { name: name || 'Guest' });
    }
  }, [stream, roomId, name]);

  const getOutgoingStream = () => {
    const localStream = localStreamRef.current;
    const screenTrack = displayStreamRef.current && displayStreamRef.current.getVideoTracks()[0];
    if (!localStream || !screenTrack) return localStream;
    return new MediaStream([...localStream.getAudioTracks(), screenTrack]);
  };

  const createRoomPeer = (participantId, initiator, participantName) => {
    const localStream = getOutgoingStream();
    if (!localStream || !participantId || roomPeers.current[participantId]) return roomPeers.current[participantId];
    const peer = new Peer({ initiator, trickle: false, stream: localStream });
    peer.on('signal', (signal) => socket.emit('room-signal', {
      roomId: roomIdRef.current, to: participantId, signal, name: nameRef.current || 'Guest',
    }));
    peer.on('stream', (remote) => {
      setRoomParticipants((current) => {
        const existing = current.find((p) => p.id === participantId);
        if (existing) return current.map((p) => p.id === participantId ? { ...p, stream: remote } : p);
        return [...current, { id: participantId, name: participantName || 'Participant', stream: remote }];
      });
    });
    peer.on('close', () => setRoomParticipants((current) => current.filter((p) => p.id !== participantId)));
    peer.on('error', () => setMediaError('A room participant connection failed. Check the network and try rejoining.'));
    roomPeers.current[participantId] = peer;
    setRoomParticipants((current) => current.some((p) => p.id === participantId) ? current : [...current, { id: participantId, name: participantName || 'Participant' }]);
    return peer;
  };

  const joinRoom = (requestedRoomId) => {
    const cleanId = (requestedRoomId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    if (!cleanId) {
      setMediaError('Enter a valid room name to join.');
      return;
    }
    if (roomIdRef.current === cleanId) return;
    if (roomIdRef.current && roomIdRef.current !== cleanId) leaveRoom();
    roomIdRef.current = '';
    setRoomParticipants([]);
    setJoinedRoom(false);
    setRoomId(cleanId);
    window.history.replaceState({}, '', `${window.location.pathname}?room=${encodeURIComponent(cleanId)}`);
    if (stream) {
      roomIdRef.current = cleanId;
      socket.emit('room-join', { roomId: cleanId, name: name || 'Guest' });
    }
  };

  const leaveRoom = () => {
    if (roomIdRef.current) socket.emit('room-leave', { roomId: roomIdRef.current });
    Object.values(roomPeers.current).forEach((peer) => peer.destroy());
    roomPeers.current = {};
    roomIdRef.current = '';
    setRoomParticipants([]);
    setJoinedRoom(false);
    setRoomId('');
    window.history.replaceState({}, '', window.location.pathname);
  };

  const toggleAudio = () => {
    const track = stream && stream.getAudioTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    setAudioEnabled(track.enabled);
  };

  const toggleVideo = () => {
    const track = stream && stream.getVideoTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    setVideoEnabled(track.enabled);
  };

  const stopScreenShare = () => {
    const displayTrack = displayStreamRef.current && displayStreamRef.current.getVideoTracks()[0];
    const cameraTrack = stream && stream.getVideoTracks()[0];
    if (displayTrack && cameraTrack) {
      if (connectionRef.current) connectionRef.current.replaceTrack(displayTrack, cameraTrack, stream);
      Object.values(roomPeers.current).forEach((peer) => {
        try { peer.replaceTrack(displayTrack, cameraTrack, stream); } catch (error) { /* peer may already be closing */ }
      });
    }
    if (displayStreamRef.current) displayStreamRef.current.getTracks().forEach((track) => track.stop());
    displayStreamRef.current = null;
    setPreviewStream(stream);
    setIsSharingScreen(false);
  };

  const startScreenShare = async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      setMediaError('Screen sharing is not supported by this browser. Use a recent browser over HTTPS.');
      return;
    }
    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const displayTrack = displayStream.getVideoTracks()[0];
      const cameraTrack = stream && stream.getVideoTracks()[0];
      if (!displayTrack || !cameraTrack) {
        displayStream.getTracks().forEach((track) => track.stop());
        setMediaError('Your camera must be available before sharing your screen.');
        return;
      }
      if (connectionRef.current) connectionRef.current.replaceTrack(cameraTrack, displayTrack, stream);
      Object.values(roomPeers.current).forEach((peer) => {
        try { peer.replaceTrack(cameraTrack, displayTrack, stream); } catch (error) { /* peer may still be negotiating */ }
      });
      displayStreamRef.current = displayStream;
      setPreviewStream(displayStream);
      displayTrack.onended = stopScreenShare;
      setIsSharingScreen(true);
      setMediaError('');
    } catch (error) {
      if (error && error.name !== 'NotAllowedError') setMediaError('Unable to start screen sharing. Check browser permissions and try again.');
    }
  };

  const answerCall = () => {
    if (!stream || !call.signal) {
      setMediaError('Your camera and microphone must be ready before answering a call.');
      return;
    }
    activePeerId.current = call.from;
    setCallAccepted(true);
    setCallEnded(false);
    setMediaError('');
    const peer = new Peer({ initiator: false, trickle: false, stream: getOutgoingStream() });
    peer.on('signal', (data) => socket.emit('answerCall', { signal: data, to: call.from }));
    peer.on('stream', setRemoteStream);
    peer.on('error', () => setMediaError('The peer connection encountered a problem. Check your network and try again.'));
    connectionRef.current = peer;
    peer.signal(call.signal);
  };

  const callUser = (id) => {
    if (!stream || !id || !id.trim()) {
      setMediaError(!stream ? 'Allow camera and microphone access before starting a call.' : 'Enter the other participant’s call ID.');
      return;
    }
    activePeerId.current = id.trim();
    setCallAccepted(false);
    setCallEnded(false);
    setRemoteStream(null);
    setMediaError('');
    const peer = new Peer({ initiator: true, trickle: false, stream: getOutgoingStream() });
    peer.on('signal', (data) => socket.emit('callUser', { userToCall: id.trim(), signalData: data, name }));
    peer.on('stream', setRemoteStream);
    peer.on('error', () => setMediaError('The peer connection encountered a problem. Check your network and try again.'));
    connectionRef.current = peer;
  };

  const leaveCall = () => {
    if (activePeerId.current) socket.emit('endCall', { to: activePeerId.current });
    if (connectionRef.current) connectionRef.current.destroy();
    connectionRef.current = null;
    activePeerId.current = null;
    setCallAccepted(false);
    setCallEnded(true);
    setRemoteStream(null);
    setCall({});
  };

  const copyInviteLink = () => {
    const invite = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(roomId)}`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(invite).catch(() => setMediaError('Could not copy the invite link. Copy it from the browser address bar.'));
    }
  };

  return (
    <SocketContext.Provider value={{
      call, callAccepted, myVideo, userVideo, stream, previewStream, remoteStream, roomParticipants,
      roomId, joinedRoom, joinRoom, leaveRoom, copyInviteLink, isSharingScreen,
      startScreenShare, stopScreenShare, mediaError, audioEnabled, videoEnabled,
      toggleAudio, toggleVideo, name, setName, callEnded, me, callUser, leaveCall, answerCall,
    }}>
      {children}
    </SocketContext.Provider>
  );
};

export { ContextProvider, SocketContext };
