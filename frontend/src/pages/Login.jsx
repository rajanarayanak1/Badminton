import React, { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { api, usePageTitle } from '../api.js';
import { useAuth } from '../main.jsx';
import AuthShell from '../components/AuthShell.jsx';

export default function Login() {
  const { user, login } = useAuth();
  const nav = useNavigate();
  usePageTitle('Sign in');
  const [f, setF] = useState({ username: '', password: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  if (user) return <Navigate to="/dashboard" replace />;
  const submit = async (e) => {
    e.preventDefault();
    setErr(''); setBusy(true);
    try {
      const d = await api('/auth/login', { method: 'POST', body: f });
      login(d.token, d.user);
      nav('/dashboard');
    } catch (e2) { setErr(e2.message); setBusy(false); }
  };
  return (
    <AuthShell>
      <h1>Welcome back</h1>
      <p className="sub">Sign in to manage your tournaments.</p>
      {err && <div className="alert error" role="alert">{err}</div>}
      <form onSubmit={submit}>
        <label>Username<input autoFocus autoComplete="username" placeholder="admin" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} required /></label>
        <label>Password
          <span className="pw-field">
            <input type={show ? 'text' : 'password'} autoComplete="current-password" placeholder="Your password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required />
            <button type="button" className="pw-toggle" aria-pressed={show} onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'}<span className="sr-only"> password</span></button>
          </span>
        </label>
        <button className="btn primary block" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
      <div className="auth-alt">
        <Link to="/signup"><b>New organiser?</b><span>Create an admin account →</span></Link>
        <Link to="/register"><b>Are you a player?</b><span>Register for a tournament →</span></Link>
      </div>
    </AuthShell>
  );
}
