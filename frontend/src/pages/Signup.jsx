import React, { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { api, usePageTitle } from '../api.js';
import { useAuth } from '../main.jsx';
import AuthShell from '../components/AuthShell.jsx';

// Public admin registration: organisers create their own account and manage their own tournaments.
export default function Signup() {
  const { user, login } = useAuth();
  const nav = useNavigate();
  usePageTitle('Create admin account');
  const [f, setF] = useState({ name: '', username: '', email: '', password: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to="/dashboard" replace />;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    setErr(''); setBusy(true);
    try {
      const d = await api('/public/admin-signup', { method: 'POST', body: f });
      login(d.token, d.user);
      nav('/dashboard');
    } catch (e2) { setErr(e2.message); setBusy(false); }
  };
  return (
    <AuthShell>
      <h1>Create your admin account</h1>
      <p className="sub">Sign up to create and manage your own tournaments.</p>
      {err && <div className="alert error" role="alert">{err}</div>}
      <form onSubmit={submit}>
        <label>Full name<input autoFocus autoComplete="name" required maxLength={80} value={f.name} onChange={set('name')} /></label>
        <label>Username<input autoComplete="username" required minLength={3} maxLength={30} pattern="[A-Za-z0-9._\-]+" title="Letters, numbers, dot, underscore or hyphen" value={f.username} onChange={set('username')} /></label>
        <label>Email<input type="email" autoComplete="email" required value={f.email} onChange={set('email')} /></label>
        <label>Password (min 8 characters)<input type="password" autoComplete="new-password" required minLength={8} value={f.password} onChange={set('password')} /></label>
        <button className="btn primary block" disabled={busy}>{busy ? 'Creating account…' : 'Create account'}</button>
      </form>
      <p className="foot">Already have an account? <Link to="/login">Sign in →</Link></p>
    </AuthShell>
  );
}
