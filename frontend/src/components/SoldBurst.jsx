import React, { useEffect, useMemo, useRef, useState } from 'react';
import { money } from '../api.js';

const CONFETTI_BLUE = ['#7dd3fc', '#0284c7', '#fbbf24', '#f472b6', '#a78bfa', '#34d399', '#ffffff'];
const CONFETTI_OBSIDIAN = ['#D4AF37', '#8B8BFF', '#F1EEE6', '#f472b6', '#34d399', '#7dd3fc', '#ffffff'];
const CONFETTI_NIGHT = ['#C6FF3D', '#22D3EE', '#fbbf24', '#f472b6', '#a78bfa', '#E6EDF7', '#ffffff'];
const CONFETTI_FEATHER = ['#0E9F9A', '#F59E0B', '#334155', '#f472b6', '#a78bfa', '#7dd3fc', '#ffffff'];
const CONFETTI_COURT = ['#C8F04A', '#0F6B4F', '#FF6B35', '#f472b6', '#a78bfa', '#7dd3fc', '#ffffff'];

function Racket() {
  return (
    <svg viewBox="0 0 140 320" width="140" height="320" aria-hidden="true">
      <defs>
        <clipPath id="sbHead"><ellipse cx="70" cy="90" rx="50" ry="66" /></clipPath>
        <linearGradient id="sbFrame" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ffffff" /><stop offset="1" stopColor="#7dd3fc" /></linearGradient>
      </defs>
      <g clipPath="url(#sbHead)" stroke="#e6f7ff" strokeOpacity=".75" strokeWidth="1.6">
        {[30, 40, 50, 60, 70, 80, 90, 100, 110].map((x) => <line key={'v' + x} x1={x} y1="20" x2={x} y2="160" />)}
        {[30, 42, 54, 66, 78, 90, 102, 114, 126, 138].map((y) => <line key={'h' + y} x1="15" y1={y} x2="125" y2={y} />)}
      </g>
      <ellipse cx="70" cy="90" rx="52" ry="68" fill="none" stroke="url(#sbFrame)" strokeWidth="8" />
      <path d="M42 140 L70 178 L98 140" fill="none" stroke="#f0fbff" strokeWidth="6" strokeLinejoin="round" />
      <rect x="66" y="172" width="8" height="58" rx="3" fill="#e6f6ff" />
      <rect x="61" y="226" width="18" height="88" rx="9" fill="#064a73" />
      {[238, 252, 266, 280, 294].map((y) => <line key={y} x1="61" y1={y} x2="79" y2={y - 6} stroke="#38bdf8" strokeWidth="2.5" />)}
    </svg>
  );
}

function Shuttle() {
  return (
    <svg viewBox="0 0 60 84" width="60" height="84" aria-hidden="true">
      <path d="M30 56 L6 6 Q30 -4 54 6 Z" fill="#fff" stroke="#bfe7fb" strokeWidth="1.5" strokeLinejoin="round" />
      {[14, 22, 30, 38, 46].map((x) => <line key={x} x1={30 + (x - 30) * 0.25} y1="55" x2={x} y2="5" stroke="#bfe7fb" strokeWidth="1.3" />)}
      <path d="M8 14 Q30 6 52 14" fill="none" stroke="#38bdf8" strokeWidth="3" />
      <ellipse cx="30" cy="63" rx="13" ry="12" fill="#f8d9a0" stroke="#d9a74f" strokeWidth="2" />
      <ellipse cx="26" cy="60" rx="4" ry="3" fill="#fff" opacity=".55" />
    </svg>
  );
}

export default function SoldBurst({ event, color, onDone }) {
  const sparks = useMemo(() => Array.from({ length: 16 }, (_, i) => ({ a: i * 22.5 + (i % 2 ? 6 : -6), d: 70 + (i % 3) * 28 })), [event]);
  const confetti = useMemo(() => Array.from({ length: 34 }, (_, i) => ({
    l: Math.random() * 100, delay: 1.1 + Math.random() * 0.7, dur: 2 + Math.random() * 1.6,
    c: ({ court: CONFETTI_COURT, obsidian: CONFETTI_OBSIDIAN, night: CONFETTI_NIGHT, feather: CONFETTI_FEATHER }[document.documentElement.getAttribute('data-palette')] || CONFETTI_BLUE)[i % 7], r: Math.random() * 360, w: 6 + Math.random() * 7,
  })), [event]);

  const btn = useRef(null);
  const [paused, setPaused] = useState(false); // WCAG 2.2.1: auto-close pauses while the pointer is over the card

  // remember what had focus, move focus into the dialog, give it back on close
  useEffect(() => {
    const before = document.activeElement;
    btn.current?.focus();
    return () => { if (before && before.focus) before.focus(); };
  }, [event]);

  useEffect(() => {
    const key = (e) => {
      if (e.key === 'Escape') onDone();
      if (e.key === 'Tab') { e.preventDefault(); btn.current?.focus(); } // keep focus inside the dialog
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [event]);

  useEffect(() => {
    if (paused) return undefined;
    const timer = setTimeout(onDone, 9000);
    return () => clearTimeout(timer);
  }, [event, paused]);

  return (
    <div className="sb-overlay" onClick={onDone}>
      <div className="sb-stage" aria-hidden="true">
        <div className="sb-racket"><Racket /></div>
        <div className="sb-bob"><div className="sb-fly"><Shuttle /></div></div>
        <div className="sb-streak" />
        <div className="sb-impact">
          <i className="sb-ring" /><i className="sb-ring r2" />
          {sparks.map((s, i) => <b key={i} className="sb-spark" style={{ '--a': s.a + 'deg', '--d': s.d + 'px' }} />)}
        </div>
        <div className="sb-smash">SMASH!</div>
      </div>

      {confetti.map((c, i) => (
        <i key={i} aria-hidden="true" className="sb-confetti" style={{ left: c.l + '%', width: c.w, height: c.w * 0.45, background: c.c, animationDelay: c.delay + 's', animationDuration: c.dur + 's', '--r': c.r + 'deg' }} />
      ))}

      <div className="sb-card" role="dialog" aria-modal="true" aria-labelledby="sb-title" onClick={(e) => e.stopPropagation()}
        onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
        <div className="sb-head"><h2 className="sb-stamp" id="sb-title"><span className="sr-only">{event.player} </span>SOLD!</h2></div>
        <div className="sb-body">
          <div className="sb-avatar" aria-hidden="true" style={{ background: color }}>{event.player[0].toUpperCase()}</div>
          <div className="sb-player">{event.player}</div>
          <span className="sb-cat">{event.category.toLowerCase() === 'captain' ? <span aria-hidden="true">🧢 </span> : null}{event.category}</span>
          <div className="sb-label">sold to</div>
          <div className="sb-team"><span className="sb-crest" aria-hidden="true" style={{ background: color }}>{event.team[0].toUpperCase()}</span>{event.team}</div>
          <div className="sb-price"><small>for</small>{money(event.price)}</div>
          {event.auto && <div className="sb-auto">Auto-assigned at the highest captain price</div>}
          <button ref={btn} className="btn primary block" onClick={onDone}>Continue</button>
        </div>
        <div className="sb-timer" aria-hidden="true" />
      </div>
    </div>
  );
}
