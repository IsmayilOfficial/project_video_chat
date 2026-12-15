import React, { createContext, useState, useRef, useEffect } from 'react';
import { io } from 'socket.io-client';
import Peer from 'simple-peer';

const SocketContext = createContext();
const SIGNALING_URL = process.env.REACT_APP_SIGNALING_URL || 'http://localhost:5000';
const socket = io(SIGNALING_URL);

const ContextProvider = ({ children }) => {
  const [callAccepted, setCallAccepted] = useState(false);
  const [callEnded, setCallEnded] = useState(false);
  const [stream, setStream] = useState();
  const [remoteStream, setRemoteStream] = useState();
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
  const activePeerId = useRef();

  useEffect(() => {
    if (myVideo.current && stream) myVideo.current.srcObject = stream;
  }, [stream]);

  useEffect(() => {
    if (userVideo.current && remoteStream) userVideo.current.srcObject = remoteStream;
  }, [remoteStream, callAccepted]);

  useEffect(() => {
    let mounted = true;
    const handleMe = (id) => setMe(id);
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

    socket.on('me', handleMe);
    socket.on('callUser', handleIncomingCall);
    socket.on('callAccepted', handleCallAccepted);
    socket.on('callEnded', handleCallEnded);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setMediaError('This browser does not support camera and microphone access. Please use a modern browser over HTTPS.');
    } else {
      navigator.mediaDevices.getUserMedia({ video: true, audio: true })
        .then((currentStream) => {
          if (mounted) {
            localStreamRef.current = currentStream;
            setStream(currentStream);
          } else {
            currentStream.getTracks().forEach((track) => track.stop());
          }
        })
        .catch((error) => {
          if (!mounted) return;
          const message = error && error.name === 'NotAllowedError'
            ? 'Camera and microphone permission was denied. Allow access in your browser settings and refresh.'
            : 'Unable to access your camera or microphone. Check that they are connected and not being used by another app.';
          setMediaError(message);
        });
    }

    return () => {
      mounted = false;
      socket.off('me', handleMe);
      socket.off('callUser', handleIncomingCall);
      socket.off('callAccepted', handleCallAccepted);
      socket.off('callEnded', handleCallEnded);
      if (connectionRef.current) connectionRef.current.destroy();
      if (localStreamRef.current) localStreamRef.current.getTracks().forEach((track) => track.stop());
    };
    // Socket listeners and the media request are initialized once per provider.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const attachPeerHandlers = (peer) => {
    peer.on('stream', (currentStream) => setRemoteStream(currentStream));
    peer.on('error', () => setMediaError('The peer connection encountered a problem. Check your network and try again.'));
    peer.on('close', () => setRemoteStream(null));
    connectionRef.current = peer;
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

  const answerCall = () => {
    if (!stream || !call.signal) {
      setMediaError('Your camera and microphone must be ready before answering a call.');
      return;
    }
    activePeerId.current = call.from;
    setCallAccepted(true);
    setCallEnded(false);
    setMediaError('');
    const peer = new Peer({ initiator: false, trickle: false, stream });
    peer.on('signal', (data) => socket.emit('answerCall', { signal: data, to: call.from }));
    attachPeerHandlers(peer);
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
    const peer = new Peer({ initiator: true, trickle: false, stream });
    peer.on('signal', (data) => {
      socket.emit('callUser', { userToCall: id.trim(), signalData: data, from: me, name });
    });
    attachPeerHandlers(peer);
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

  return (
    <SocketContext.Provider value={{
      call, callAccepted, myVideo, userVideo, stream, remoteStream, mediaError,
      audioEnabled, videoEnabled, toggleAudio, toggleVideo,
      name, setName, callEnded, me, callUser, leaveCall, answerCall,
    }}>
      {children}
    </SocketContext.Provider>
  );
};

export { ContextProvider, SocketContext };
