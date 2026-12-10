import { useEffect } from 'react';

// Sets the browser tab / screen-reader page title for the current screen.
export function usePageTitle(title) {
  useEffect(() => { document.title = title + ' · Smashverse'; }, [title]);
}

export const getToken = () => localStorage.getItem('token');

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch('/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(getToken() ? { Authorization: 'Bearer ' + getToken() } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && getToken()) {
    localStorage.removeItem('token');
    window.location.href = '/login';
  }
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}
export const money = (n) => (n == null ? '—' : Number(n).toLocaleString('en-IN'));

// Download a file from an authenticated endpoint (a plain <a href> can't send the token).
export async function download(path, fallbackName) {
  const res = await fetch('/api' + path, { headers: { Authorization: 'Bearer ' + getToken() } });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Download failed');
  const m = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '');
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: m ? m[1] : fallbackName });
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

// Minimal RFC-4180 CSV parser (quotes, escaped quotes, CRLF, BOM).
export function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

// Live updates: server-sent events over fetch (an EventSource cannot send the login token). onEvent fires whenever the server says
// "something changed". It reconnects by itself and also if the connection goes silent (the server sends a heartbeat every 10 s), and it
// asks for a fresh read when the tab returns / the window changes size or full-screen state, so a stalled stream can never leave a screen stale.
export function streamEvents(path, onEvent) {
  let stop = false, ctl = null, last = Date.now();
  const kick = () => { if (!stop) onEvent(); };
  const onVis = () => { if (!document.hidden) kick(); };
  document.addEventListener('visibilitychange', onVis);
  document.addEventListener('fullscreenchange', kick);
  window.addEventListener('focus', kick);
  const dog = setInterval(() => { if (ctl && Date.now() - last > 25000) ctl.abort(); }, 5000); // silent for too long -> reconnect
  (async () => {
    while (!stop) {
      ctl = new AbortController(); last = Date.now();
      try {
        const res = await fetch('/api' + path, { headers: { Authorization: 'Bearer ' + getToken() }, signal: ctl.signal, cache: 'no-store' });
        if (!res.ok || !res.body) throw new Error('stream');
        kick(); // (re)connected: read the current state in case something happened meanwhile
        const reader = res.body.getReader(); const dec = new TextDecoder();
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          last = Date.now();
          if (dec.decode(value, { stream: true }).includes('data:')) onEvent();
        }
      } catch { /* retry below */ }
      if (!stop) await new Promise((r) => setTimeout(r, 1500));
    }
  })();
  return () => {
    stop = true; clearInterval(dog); if (ctl) ctl.abort();
    document.removeEventListener('visibilitychange', onVis); document.removeEventListener('fullscreenchange', kick); window.removeEventListener('focus', kick);
  };
}
