import React, { useEffect, useState } from 'react';
import { api, usePageTitle } from '../api.js';
import { useAuth } from '../main.jsx';
import ChangePassword from '../components/ChangePassword.jsx';

const ROLE = { super_admin: 'Super admin', admin: 'Admin', scorer: 'Scorer', team: 'Team' };

export default function Profile() {
  usePageTitle('My profile');
  const { user, refresh } = useAuth();
  const [p, setP] = useState(null);
  const [f, setF] = useState({ name: '', email: '' });
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [pw, setPw] = useState(false);
  const isTeam = user.role === 'team';
  const viewing = !!user.impersonated_by;
  useEffect(() => { api('/auth/profile').then((d) => { setP(d); setF({ name: d.name || '', email: d.email || '' }); }).catch((e) => setErr(e.message)); }, []);
  const save = async (e) => {
    e.preventDefault(); setErr(''); setMsg(''); setBusy(true);
    try {
      const d = await api('/auth/profile', { method: 'PUT', body: f });
      setP(d); setF({ name: d.name || '', email: d.email || '' }); setMsg('Profile updated.'); refresh();
    } catch (e2) { setErr(e2.message); }
    setBusy(false);
  };
  if (!p) return err ? <div className="alert error" role="alert">{err}</div> : <p className="muted" role="status">Loading…</p>;
  return (
    <>
      <div className="page-head"><div><h1>My profile</h1><p>Your account details. Your username can't be changed.</p></div></div>
      {err && <div className="alert error" role="alert">{err}</div>}
      {msg && <div className="alert ok" role="status">{msg}</div>}
      <form className="card panel" onSubmit={save}>
        <fieldset disabled={viewing} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <div className="grid2">
          <label>{isTeam ? 'Team name' : 'Name'}<input required value={f.name} maxLength={80} readOnly={isTeam} aria-readonly={isTeam} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
          <label>Username<input value={p.username} readOnly aria-readonly="true" /></label>
          <label>Email{isTeam && ' (team contact)'}<input type="email" required={isTeam} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
          <label>Role<input value={ROLE[p.role] || p.role} readOnly aria-readonly="true" /></label>
          {p.role === 'scorer' && <label>Added by<input value={p.owner_name || '—'} readOnly aria-readonly="true" /></label>}
          {isTeam && <label>Tournament<input value={p.tournament_name || '—'} readOnly aria-readonly="true" /></label>}
          <label>Member since<input value={p.created_at ? new Date(p.created_at).toLocaleDateString() : '—'} readOnly aria-readonly="true" /></label>
        </div>
        </fieldset>
        {isTeam && <p className="muted small">The team name is set by the tournament organiser. You can update the contact email.</p>}
        <div className="row">{viewing ? <p className="muted small">Profile and password changes are disabled while you view this account as super admin.</p> : <><button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button><button type="button" className="btn" onClick={() => setPw(true)}>Change password</button></>}</div>
      </form>
      {pw && <ChangePassword onClose={() => setPw(false)} />}
    </>
  );
}
