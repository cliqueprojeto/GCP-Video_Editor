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
      <linearGradient id="logo-bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#124e52" />
        <stop offset="0.52" stopColor="#0d3b46" />
        <stop offset="1" stopColor="#092634" />
      </linearGradient>
      <linearGradient id="logo-gold" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#ffd166" />
        <stop offset="1" stopColor="#e89d24" />
      </linearGradient>
    </defs>
    <rect x="40" y="40" width="944" height="944" rx="212" fill="url(#logo-bg)" />
    <rect
      x="44"
      y="44"
      width="936"
      height="936"
      rx="208"
      fill="none"
      stroke="#ffffff"
      strokeOpacity="0.1"
      strokeWidth="8"
    />
    <rect x="190" y="210" width="540" height="520" rx="64" fill="#fbf6ea" />
    <path d="M190 274 Q190 210 254 210 H666 Q730 210 730 274 V324 H190 Z" fill="#0f474d" />
    <g fill="#fbf6ea" opacity="0.9">
      <polygon points="248,210 302,210 264,324 210,324" />
      <polygon points="354,210 408,210 370,324 316,324" />
      <polygon points="460,210 514,210 476,324 422,324" />
      <polygon points="566,210 620,210 582,324 528,324" />
    </g>
    <rect x="234" y="362" width="452" height="218" rx="28" fill="#135259" />
    <path d="M234 540 L340 446 L422 512 L506 432 L686 560 V580 H234 Z" fill="#2cc2b3" opacity="0.38" />
    <circle cx="320" cy="422" r="24" fill="#ffd166" />
    <rect x="234" y="610" width="184" height="34" rx="12" fill="#0f474d" />
    <rect x="434" y="610" width="142" height="34" rx="12" fill="#2cc2b3" />
    <rect x="234" y="658" width="268" height="24" rx="10" fill="#0f474d" opacity="0.3" />
    <rect x="421" y="594" width="10" height="96" rx="5" fill="#e89d24" />
    <rect
      x="556"
      y="556"
      width="308"
      height="308"
      rx="82"
      fill="url(#logo-gold)"
      stroke="#0d3b46"
      strokeWidth="22"
    />
    <path
      d="M664 636 L786 710 L664 784 Z"
      fill="#0d3b46"
      stroke="#0d3b46"
      strokeWidth="18"
      strokeLinejoin="round"
    />
  </svg>
);
