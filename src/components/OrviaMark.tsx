import React from 'react';

export const OrviaMark: React.FC<{ className?: string }> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
    <rect width="64" height="64" rx="18" className="fill-teal-700 dark:fill-teal-600" />
    <path
      d="M32 14c-10.3 0-18.7 7.6-18.7 17.1 0 4.5 1.9 8.6 5 11.7L16.1 49.5c-.3.9.5 1.7 1.4 1.4l7.2-2.7c2.3.8 4.7 1.3 7.3 1.3 10.3 0 18.7-7.7 18.7-17.2C50.7 21.6 42.3 14 32 14Z"
      fill="white"
    />
    <rect x="26.5" y="28.5" width="11" height="8.5" rx="2.2" className="fill-teal-700 dark:fill-teal-600" />
    <path
      d="M29 28.5v-2.2a3 3 0 0 1 6 0v2.2"
      className="stroke-teal-700 dark:stroke-teal-600"
      strokeWidth="2.4"
      strokeLinecap="round"
    />
    <circle cx="32" cy="32.7" r="1.2" fill="white" />
  </svg>
);
