import React, { useContext } from 'react';
import { SocketContext } from '../Context';
import { BACKGROUND_BLUR_OPTIONS, VIDEO_FILTER_OPTIONS } from '../utils/videoEffects';

const VideoEffectsControls = ({ compact = false }) => {
  const {
    backgroundBlur,
    setBackgroundBlur,
    videoFilter,
    setVideoFilter,
    isSharingScreen,
  } = useContext(SocketContext);

  return (
    <div className={`vm-effects ${compact ? 'vm-effects--compact' : ''}`}>
      <div className="vm-effects-group">
        <span className="vm-label" style={{ marginBottom: 6 }}>Background blur</span>
        <div className="vm-seg-group" role="group" aria-label="Background blur">
          {BACKGROUND_BLUR_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              className={`vm-seg-btn ${backgroundBlur === option.id ? 'vm-seg-btn--active' : ''}`}
              aria-pressed={backgroundBlur === option.id}
              onClick={() => setBackgroundBlur(option.id)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div className="vm-effects-group">
        <span className="vm-label" style={{ marginBottom: 6 }}>Camera filter</span>
        <div className="vm-seg-group vm-seg-group--wrap" role="group" aria-label="Preset video filter">
          {VIDEO_FILTER_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              className={`vm-seg-btn ${videoFilter === option.id ? 'vm-seg-btn--active' : ''}`}
              aria-pressed={videoFilter === option.id}
              onClick={() => setVideoFilter(option.id)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {isSharingScreen && (
        <p className="vm-section-desc" style={{ margin: 0 }}>
          Effects are paused while screen sharing and resume when your camera returns.
        </p>
      )}
    </div>
  );
};

export default VideoEffectsControls;
