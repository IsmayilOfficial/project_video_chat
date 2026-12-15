import React, { useContext } from 'react';
import { SocketContext } from '../Context';

const AudioProcessingControls = ({ compact = false }) => {
  const {
    noiseSuppression,
    echoCancellation,
    toggleNoiseSuppression,
    toggleEchoCancellation,
  } = useContext(SocketContext);

  return (
    <div className={`vm-audio-prefs ${compact ? 'vm-audio-prefs--compact' : ''}`}>
      <div className="vm-audio-pref-row">
        <div className="vm-audio-pref-text">
          <span className="vm-audio-pref-title">Noise suppression</span>
          <span className="vm-audio-pref-sub">Filter background hum and room noise</span>
        </div>
        <div className="vm-seg-group" role="group" aria-label="Noise suppression">
          <button
            type="button"
            className={`vm-seg-btn ${noiseSuppression ? 'vm-seg-btn--active' : ''}`}
            aria-pressed={noiseSuppression}
            onClick={() => { if (!noiseSuppression) toggleNoiseSuppression(); }}
          >
            On
          </button>
          <button
            type="button"
            className={`vm-seg-btn ${!noiseSuppression ? 'vm-seg-btn--active' : ''}`}
            aria-pressed={!noiseSuppression}
            onClick={() => { if (noiseSuppression) toggleNoiseSuppression(); }}
          >
            Off
          </button>
        </div>
      </div>

      <div className="vm-audio-pref-row">
        <div className="vm-audio-pref-text">
          <span className="vm-audio-pref-title">Echo cancellation</span>
          <span className="vm-audio-pref-sub">Reduce speaker feedback during calls</span>
        </div>
        <div className="vm-seg-group" role="group" aria-label="Echo cancellation">
          <button
            type="button"
            className={`vm-seg-btn ${echoCancellation ? 'vm-seg-btn--active' : ''}`}
            aria-pressed={echoCancellation}
            onClick={() => { if (!echoCancellation) toggleEchoCancellation(); }}
          >
            On
          </button>
          <button
            type="button"
            className={`vm-seg-btn ${!echoCancellation ? 'vm-seg-btn--active' : ''}`}
            aria-pressed={!echoCancellation}
            onClick={() => { if (echoCancellation) toggleEchoCancellation(); }}
          >
            Off
          </button>
        </div>
      </div>
    </div>
  );
};

export default AudioProcessingControls;
