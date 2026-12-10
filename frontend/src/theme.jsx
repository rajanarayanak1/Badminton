import React, { useEffect, useRef, useState } from 'react';

// Appearance settings (dark mode and the colour themes) belong to the signed-in user on this browser/device.
//   - They are saved under "prefs:<user id>" and restored every time that user signs in again (also after logging out).
//   - They can only be changed from the settings menu in the signed-in header; public pages (login, register) never
//     show or store a theme — they always use the default light blue look.
//   - Only one colour theme is active at a time. Night Smash and Obsidian Gold are always dark, Feather White always light.
const PREFS = 'prefs:';
const ACTIVE = 'activeUser';
const META = { light: '#0369a1', dark: '#032f4a' };
const PALETTES = [
  { key: 'court', label: 'Court Green', icon: '🎾', hint: 'Deep court green with lime and orange accents', meta: ['#0A4A37', '#0A2B20'] },
  { key: 'night', label: 'Night Smash', icon: '🌃', hint: 'Navy night theme with lime and cyan highlights', mode: 'dark', meta: ['#0B1426'] },
  { key: 'obsidian', label: 'Obsidian Gold', icon: '🏆', hint: 'Charcoal theme with gold and periwinkle accents', mode: 'dark', meta: ['#0E0E12'] },
  { key: 'feather', label: 'Feather White', icon: '🪶', hint: 'Clean white theme with teal and amber accents', mode: 'light', meta: ['#1E293B'] },
];
const DEFAULTS = { dark: false, ...Object.fromEntries(PALETTES.map((x) => [x.key, false])) };
const activeOf = (prefs) => PALETTES.find((x) => prefs[x.key]);
const isDark = (prefs) => { const a = activeOf(prefs); return a && a.mode ? a.mode === 'dark' : !!prefs.dark; };

function apply(prefs) {
  const el = document.documentElement, a = activeOf(prefs), dark = isDark(prefs);
  el.setAttribute('data-theme', dark ? 'dark' : 'light');
  if (a) el.setAttribute('data-palette', a.key); else el.removeAttribute('data-palette');
  const meta = a ? (a.meta[dark && a.meta[1] ? 1 : 0]) : dark ? META.dark : META.light;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', meta);
}
function load(id) {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(PREFS + id) || '{}') }; } catch (e) { return { ...DEFAULTS }; }
}
// Called by the auth layer when a user signs in / is restored, and when they sign out.
export function applyUserTheme(user) {
  try { localStorage.setItem(ACTIVE, String(user.id)); } catch (e) { /* ignore */ }
  apply(load(user.id));
}
export function resetTheme() {
  try { localStorage.removeItem(ACTIVE); } catch (e) { /* ignore */ }
  apply(DEFAULTS);
}

function Switch({ checked, onChange, label, hint, icon, innerRef, disabled }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={onChange} ref={innerRef} className="set-row" disabled={disabled}>
      <span className="set-ic" aria-hidden="true">{icon}</span>
      <span className="set-txt"><b>{label}</b><small>{hint}</small></span>
      <span className="set-sw" aria-hidden="true"><i /></span>
    </button>
  );
}

const Gear = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </svg>
);

// Gear button + popover. Only rendered inside the signed-in header.
export function SettingsMenu({ user }) {
  const [open, setOpen] = useState(false);
  const [prefs, setPrefs] = useState(() => load(user.id));
  const wrap = useRef(null), btn = useRef(null), first = useRef(null);

  const update = (patch) => {
    const next = { ...prefs, ...patch };
    try { localStorage.setItem(PREFS + user.id, JSON.stringify(next)); } catch (e) { /* storage blocked: applies for this session only */ }
    apply(next); setPrefs(next);
  };

  useEffect(() => {
    if (!open) return;
    first.current?.focus();
    const onDoc = (e) => { if (wrap.current && !wrap.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') { setOpen(false); btn.current?.focus(); } };
    document.addEventListener('mousedown', onDoc); document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);

  return (
    <div className="settings" ref={wrap}>
      <button ref={btn} type="button" className="btn small ghost gear" aria-haspopup="dialog" aria-expanded={open} aria-controls="settings-panel" onClick={() => setOpen(!open)}>
        <Gear /><span className="sr-only">Settings</span>
      </button>
      {open && (
        <div id="settings-panel" className="settings-panel" role="dialog" aria-label="Appearance settings"
             onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget) && e.relatedTarget && !wrap.current.contains(e.relatedTarget)) setOpen(false); }}>
          <h2>Appearance</h2>
          <Switch innerRef={first} checked={isDark(prefs)} disabled={!!(activeOf(prefs) && activeOf(prefs).mode)} onChange={() => update({ dark: !prefs.dark })} icon={isDark(prefs) ? '🌙' : '☀️'}
            label="Dark mode" hint={activeOf(prefs)?.mode ? `${activeOf(prefs).label} is always ${activeOf(prefs).mode}` : 'Easier on the eyes in low light'} />
          {PALETTES.map((x) => (
            <Switch key={x.key} checked={!!prefs[x.key]} onChange={() => update({ ...Object.fromEntries(PALETTES.map((y) => [y.key, false])), [x.key]: !prefs[x.key] })} icon={x.icon} label={x.label} hint={x.hint} />
          ))}
          <p className="set-note">Saved for your account on this device.</p>
        </div>
      )}
    </div>
  );
}
