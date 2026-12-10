import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import Logo from './components/Logo.jsx';
import { BrowserRouter, Routes, Route, Navigate, Link, useNavigate, useLocation } from 'react-router-dom';
import { api, getToken } from './api.js';
import Home from './pages/Home.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Tournament from './pages/Tournament.jsx';
import Register from './pages/Register.jsx';
import Accounts from './pages/Accounts.jsx';
import Signup from './pages/Signup.jsx';
import Profile from './pages/Profile.jsx';
import ChangePassword from './components/ChangePassword.jsx';
import { SettingsMenu, applyUserTheme, resetTheme } from './theme.jsx';
import './styles.css';
import './default-theme-fixes.css';
import './theme-court.css';
import './theme-night.css';
import './theme-obsidian.css';
import './theme-feather.css';

const AuthCtx = createContext(null);
// Focus is moved to <main> only after a real navigation (login or route change), never on a fresh page load,
// so the skip link stays the first Tab stop.
let focusMainNext = false;
export const useAuth = () => useContext(AuthCtx);

function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(!!getToken());
  useEffect(() => {
    if (!getToken()) return;
    api('/auth/me').then(setUser).catch(() => localStorage.removeItem('token')).finally(() => setLoading(false));
  }, []);
  // appearance follows the signed-in user: restored on sign-in / reload, reset to the default look when signed out
  useEffect(() => { if (user) applyUserTheme(user); else if (!loading) resetTheme(); }, [user, loading]);
  const login = (token, u) => { localStorage.setItem('token', token); focusMainNext = true; setUser(u); };
  const logout = () => { localStorage.removeItem('token'); setUser(null); };
  // super admin viewing an admin's account: swap back to the super admin's own session
  const exitView = async () => { const d = await api('/auth/exit-impersonation', { method: 'POST' }); login(d.token, d.user); };
  const refresh = () => api('/auth/me').then(setUser).catch(() => {});
  return <AuthCtx.Provider value={{ user, login, logout, loading, refresh, exitView }}>{children}</AuthCtx.Provider>;
}

function Protected({ children, superOnly, managerOnly }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  // move focus to the page content on navigation so keyboard / screen-reader users start at the top of the new screen
  const prevPath = useRef(loc.pathname);
  useEffect(() => {
    const changed = prevPath.current !== loc.pathname;
    prevPath.current = loc.pathname;
    if (user && (changed || focusMainNext)) { focusMainNext = false; document.getElementById('main')?.focus({ preventScroll: true }); }
  }, [loc.pathname, !!user]);
  if (loading) return <p className="center" role="status">Loading…</p>;
  if (!user) return <Navigate to="/login" replace />;
  if (superOnly && user.role !== 'super_admin') return <Navigate to="/dashboard" replace />;
  if (managerOnly && user.role !== 'super_admin' && user.role !== 'admin') return <Navigate to="/dashboard" replace />;
  return (
    <>
      <a className="skip" href="#main">Skip to main content</a>
      <Header />
      <ViewingBanner />
      <main id="main" tabIndex={-1} className="container">{children}</main>
    </>
  );
}

function ViewingBanner() {
  const { user, exitView } = useAuth();
  const nav = useNavigate();
  if (!user.impersonated_by) return null;
  const exit = async () => { await exitView(); nav('/admins'); };
  return (
    <div className="viewing-bar" role="status">
      <span>Viewing as <b>{user.name || user.username}</b> (admin) — you are signed in as super admin.</span>
      <button type="button" className="btn small" onClick={exit}>Exit to my dashboard</button>
    </div>
  );
}

// The name in the header opens this menu: Profile, Change password, Log out (plus page links on phones).
function AccountMenu({ user, name, onLogout, onExit }) {
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState(false);
  const wrap = useRef(null), btn = useRef(null);
  const loc = useLocation();
  useEffect(() => { setOpen(false); }, [loc.pathname]);
  useEffect(() => {
    if (!open) return;
    wrap.current?.querySelector('[role=menuitem]')?.focus();
    const onDoc = (e) => { if (wrap.current && !wrap.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => {
      if (e.key === 'Escape') { setOpen(false); btn.current?.focus(); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const items = [...wrap.current.querySelectorAll('[role=menuitem]')]; if (!items.length) return;
        e.preventDefault(); const i = items.indexOf(document.activeElement);
        items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
      }
    };
    document.addEventListener('mousedown', onDoc); document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);
  const role = user.role.replace('_', ' ');
  const manager = user.role === 'super_admin' || user.role === 'admin';
  const item = (ic, text, props) => <button role="menuitem" type="button" className="set-row" {...props}><span className="set-ic" aria-hidden="true">{ic}</span><span className="set-txt"><b>{text}</b></span></button>;
  return (
    <div className="settings" ref={wrap}>
      <button ref={btn} type="button" className="userchip acct-trigger" aria-haspopup="menu" aria-expanded={open} aria-label={`Account menu for ${name}`} onClick={() => setOpen(!open)}>
        <span className="avatar" aria-hidden="true">{name[0].toUpperCase()}</span>
        <span className="who">{name}{name.toLowerCase() !== role && <small>{role}</small>}</span>
        <span className="caret" aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="settings-panel" role="menu" aria-label="Account">
          <div className="acct-who"><b>{name}</b><small>{role}</small></div>
          <Link role="menuitem" to="/profile" className="set-row"><span className="set-ic" aria-hidden="true">👤</span><span className="set-txt"><b>Profile</b></span></Link>
          {!user.impersonated_by && item('🔑', 'Change password', { onClick: () => { setOpen(false); setPw(true); } })}
          <Link role="menuitem" to="/dashboard" className="set-row only-sm"><span className="set-ic" aria-hidden="true">🏠</span><span className="set-txt"><b>Dashboard</b></span></Link>
          {manager && <Link role="menuitem" to="/scorers" className="set-row only-sm"><span className="set-ic" aria-hidden="true">📋</span><span className="set-txt"><b>Scorers</b></span></Link>}
          {user.role === 'super_admin' && <Link role="menuitem" to="/admins" className="set-row only-sm"><span className="set-ic" aria-hidden="true">🛡️</span><span className="set-txt"><b>Admins</b></span></Link>}
          {user.impersonated_by ? item('↩️', 'Exit', { onClick: onExit }) : item('🚪', 'Log out', { onClick: onLogout })}
        </div>
      )}
      {pw && <ChangePassword onClose={() => { setPw(false); btn.current?.focus(); }} />}
    </div>
  );
}

function Header() {
  const { user, logout, exitView } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const name = user.name || user.username;
  return (
    <header className="topbar">
      <div className="topbar-in">
        <Link to="/dashboard" className="brand" aria-label="Smashverse"><Logo /></Link>
        <nav aria-label="Main">
          <Link to="/dashboard" aria-current={loc.pathname.startsWith('/dashboard') || loc.pathname.startsWith('/tournaments') ? 'page' : undefined} className={'only-lg navlink' + (loc.pathname.startsWith('/dashboard') || loc.pathname.startsWith('/tournaments') ? ' active' : '')}>Dashboard</Link>
          {(user.role === 'super_admin' || user.role === 'admin') && <Link to="/scorers" aria-current={loc.pathname === '/scorers' ? 'page' : undefined} className={'only-lg navlink' + (loc.pathname === '/scorers' ? ' active' : '')}>Scorers</Link>}
          {user.role === 'super_admin' && <Link to="/admins" aria-current={loc.pathname === '/admins' ? 'page' : undefined} className={'only-lg navlink' + (loc.pathname === '/admins' ? ' active' : '')}>Admins</Link>}
          <SettingsMenu user={user} />
          <AccountMenu user={user} name={name} onLogout={() => { logout(); nav('/login'); }} onExit={async () => { await exitView(); nav('/admins'); }} />
        </nav>
      </div>
    </header>
  );
}

createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <AuthProvider>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/login" element={<Login />} />
        <Route path="/profile" element={<Protected><Profile /></Protected>} />
        <Route path="/signup" element={<Signup />} />
        <Route path="/register" element={<Register />} />
        <Route path="/dashboard" element={<Protected><Dashboard /></Protected>} />
        <Route path="/tournaments/:id" element={<Protected><Tournament /></Protected>} />
        <Route path="/admins" element={<Protected superOnly><Accounts kind="admin" /></Protected>} />
        <Route path="/scorers" element={<Protected managerOnly><Accounts kind="scorer" /></Protected>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  </BrowserRouter>
);
