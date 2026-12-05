import React from 'react';

interface LogoProps {
  size?: number;
  className?: string;
}

export const Logo: React.FC<LogoProps> = ({ size = 34, className = '' }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 1024 1024"
    width={size}
    height={size}
    className={`gcp-logo ${className}`}
    aria-label="GCP-Video Editor"
  >
    <defs>
      <linearGradient id="logo-carbon" x1="0.1" y1="0" x2="0.9" y2="1">
        <stop offset="0" stopColor="#272e3a" />
        <stop offset="0.48" stopColor="#151921" />
        <stop offset="1" stopColor="#0b0e13" />
      </linearGradient>
      <linearGradient id="logo-cinema" x1="0" y1="0" x2="0.95" y2="1">
        <stop offset="0" stopColor="#1d4ed8" />
        <stop offset="0.52" stopColor="#0f766e" />
        <stop offset="1" stopColor="#d97706" />
      </linearGradient>
      <linearGradient id="logo-crimson" x1="0.1" y1="0" x2="0.9" y2="1">
        <stop offset="0" stopColor="#fb3b52" />
        <stop offset="0.55" stopColor="#e11d48" />
        <stop offset="1" stopColor="#9f1239" />
      </linearGradient>
    </defs>
    <rect x="40" y="40" width="944" height="944" rx="216" fill="url(#logo-carbon)" />
    <rect x="46" y="46" width="932" height="932" rx="210" fill="none" stroke="#ffffff" strokeOpacity="0.20" strokeWidth="10" />
    <rect x="148" y="172" width="664" height="584" rx="72" fill="#1c222d" stroke="#ffffff" strokeOpacity="0.14" strokeWidth="8" />
    <rect x="224" y="218" width="542" height="312" rx="40" fill="url(#logo-cinema)" />
    <circle cx="352" cy="316" r="36" fill="#fef08a" />
    <path d="M224 466 L362 356 L470 434 L594 330 L766 462 V490 Q766 530 726 530 H264 Q224 530 224 490 Z" fill="#090d16" opacity="0.86" />
    <rect x="224" y="566" width="234" height="54" rx="18" fill="#0ea5e9" />
    <rect x="476" y="566" width="224" height="54" rx="18" fill="#f59e0b" />
    <rect x="224" y="638" width="388" height="44" rx="15" fill="#ffffff" opacity="0.12" />
    <rect x="462" y="544" width="12" height="156" rx="6" fill="#fde68a" />
    <rect x="564" y="564" width="320" height="320" rx="92" fill="url(#logo-crimson)" stroke="#ffffff" strokeOpacity="0.30" strokeWidth="10" />
    <path d="M684 646 L802 724 L684 802 Z" fill="#ffffff" stroke="#ffffff" strokeWidth="20" strokeLinejoin="round" />
  </svg>
);
