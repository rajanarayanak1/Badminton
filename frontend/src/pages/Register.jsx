import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, usePageTitle } from '../api.js';
import AuthShell from '../components/AuthShell.jsx';

const EMPTY = { name: '', email: '', gender: '', category_id: '' };

export default function Register() {
  usePageTitle('Player registration');
  const [ts, setTs] = useState(null);
  const [tid, setTid] = useState('');
  const [f, setF] = useState(EMPTY);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = () => api('/public/tournaments').then((d) => { setTs(d); if (d.length && !tid) setTid(String(d[0].id)); }).catch((e) => { setErr(e.message); setTs([]); });
  useEffect(() => { load(); }, []);

  const t = ts && ts.find((x) => String(x.id) === tid);
  const submit = async (e) => {
    e.preventDefault(); setErr(''); setDone(null); setBusy(true);
    try {
      await api(`/public/tournaments/${tid}/register`, { method: 'POST', body: f });
      setDone(f.name); setF(EMPTY); load();
    } catch (e2) { setErr(e2.message); load(); }
    setBusy(false);
  };

  return (
    <AuthShell>
      <h1>Player registration</h1>
      <p className="sub">Reserve your spot in the next tournament.</p>
      {ts === null && <p className="muted" role="status">Loading…</p>}
      {ts && !ts.length && !err && <div className="alert" role="status">Registration is currently closed. Please check back later.</div>}
      {done && <div className="alert ok" role="status"><div><b>{done}</b> is registered! See you on the court.</div></div>}
      {err && <div className="alert error" role="alert">{err}</div>}
      {t && (
        <form onSubmit={submit}>
          {ts.length > 1 && (
            <label>Tournament
              <select value={tid} onChange={(e) => { setTid(e.target.value); setF({ ...f, category_id: '' }); }}>
                {ts.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
            </label>
          )}
          {ts.length === 1 && <div className="card panel" style={{ padding: '12px 16px', marginBottom: 16 }}><b>{t.name}</b>{t.venue && <div className="muted small">{t.venue}</div>}</div>}
          <label>Full name<input required autoComplete="name" placeholder="e.g. Saina Kumar" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
          <label>Email<input type="email" required autoComplete="email" placeholder="you@example.com" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
          <div className="grid2">
            <label>Gender
              <select required value={f.gender} onChange={(e) => setF({ ...f, gender: e.target.value })}>
                <option value="">Select…</option>
                <option>Male</option><option>Female</option><option>Other</option>
              </select>
            </label>
            <label>Category
              <select required value={f.category_id} onChange={(e) => setF({ ...f, category_id: e.target.value })}>
                <option value="">Select…</option>
                {t.categories.map((c) => (
                  <option key={c.id} value={c.id} disabled={c.full}>
                    {c.name} — {c.full ? 'FULL' : `${c.max_registrations - c.registered} left`}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <button className="btn primary block" disabled={busy}>{busy ? 'Registering…' : 'Register'}</button>
        </form>
      )}
      <p className="foot"><Link to="/login">Admin login →</Link></p>
    </AuthShell>
  );
}
