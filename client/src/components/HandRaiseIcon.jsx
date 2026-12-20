import React from 'react';

const HandRaiseIcon = ({ size = 18, className = '', style = {} }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
    className={className}
    style={{ flexShrink: 0, display: 'inline-block', ...style }}
  >
    <path d="M18.5 7.5c-.83 0-1.5.67-1.5 1.5v3h-1V4.5c0-.83-.67-1.5-1.5-1.5S13 3.67 13 4.5V11h-1V2.5c0-.83-.67-1.5-1.5-1.5S9 1.67 9 2.5V11H8V4.5C8 3.67 7.33 3 6.5 3S5 3.67 5 4.5v10.17l-1.7-1.7a1.49 1.49 0 0 0-2.12 0 1.49 1.49 0 0 0 0 2.12l4.89 4.89c.94.94 2.21 1.47 3.54 1.47H14.5c3.04 0 5.5-2.46 5.5-5.5V9c0-.83-.67-1.5-1.5-1.5Z" />
  </svg>
);

export default HandRaiseIcon;
