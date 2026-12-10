import React from 'react';

export default function Shuttle({ big }) {
  return (
    <svg viewBox="0 0 40 48" width={big ? 56 : 28} height={big ? 67 : 34} focusable="false" aria-hidden="true">
      <g fill="#fff"><path d="M20 4 L8 30 Q20 36 32 30 Z" opacity=".95" /></g>
      <g stroke="#0369a1" strokeWidth="1.2" fill="none" opacity=".55"><path d="M20 4 V33 M14 16 L16 33 M26 16 L24 33" /></g>
      <circle cx="20" cy="40" r="7" fill="#f59e0b" /><circle cx="18" cy="38" r="2" fill="#fde68a" />
    </svg>
  );
}
