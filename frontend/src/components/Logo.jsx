import React, { useId } from 'react';

// Smashverse logo: a shuttlecock in mid-smash with an orbit ring (the "verse") and a spark.
export function LogoMark({ size = 36 }) {
  const id = useId();
  return (
    <svg className="logo-svg" width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <defs><linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop offset="0" style={{ stopColor: 'var(--logo-a, #22c1f5)' }} /><stop offset="1" style={{ stopColor: 'var(--logo-b, #1e3a8a)' }} /></linearGradient></defs>
      <rect width="48" height="48" rx="12" fill={`url(#${id})`} />
      <ellipse cx="24" cy="25" rx="20" ry="7.5" transform="rotate(-28 24 25)" fill="none" stroke="#fff" strokeOpacity=".45" strokeWidth="1.6" />
      <g transform="rotate(40 24 24)">
        <path d="M19.2 33 15.6 11.5Q24 7.5 32.4 11.5L28.8 33Z" fill="#e6f7ff" />
        <path d="M21.4 32 19.6 10.3M24 32.4V9.4M26.6 32 28.4 10.3M17.4 22.5Q24 25 30.6 22.5" fill="none" stroke="#38bdf8" strokeWidth="1.2" />
        <path d="M15.6 11.5Q24 7.5 32.4 11.5" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
        <circle cx="24" cy="36" r="5.2" fill="#fff" />
      </g>
      <circle cx="38.5" cy="12.5" r="2.6" fill="#ffd54a" />
    </svg>
  );
}

export default function Logo({ size }) {
  return <><LogoMark size={size} /><span>Smash<b>verse</b></span></>;
}
