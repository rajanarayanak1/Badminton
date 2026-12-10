import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, usePageTitle } from '../api.js';
import Ic from '../components/Ic.jsx';
import { useAuth } from '../main.jsx';

const AUCTION = { not_started: ['Auction not started', 'light'], active: ['Auction live', 'light'], completed: ['Auction completed', 'light'] };

export default function Dashboard() {
  usePageTitle('Dashboard');
  const nav = useNavigate();
  const { user } = useAuth();
  const isTeam = user.role === 'team';
  const isScorer = user.role === 'scorer';
  const isSuper = user.role === 'super_admin';
  const [list, setList] = useState(null);
  const [show, setShow] = useState(false);
  const [f, setF] = useState({ name: '', venue: '', start_date: '', description: '' });
  const [err, setErr] = useState('');
  useEffect(() => { api(isTeam ? '/team/tournaments' : '/admin/tournaments').then(setList).catch((e) => { setErr(e.message); setList([]); }); }, []);

  const create = async (e) => {
    e.preventDefault();
    setErr('');
    try {
      const t = await api('/admin/tournaments', { method: 'POST', body: f });
      nav(`/tournaments/${t.id}`); // straight to the tournament page
    } catch (e2) { setErr(e2.message); }
  };

  const l = list || [];
  const stats = [
    ['🏆', l.length, 'Tournaments'],
    ['📝', l.filter((t) => t.registration_open).length, 'Open for registration'],
    ['🏸', l.reduce((a, t) => a + t.player_count, 0), 'Players registered'],
    ['👥', l.reduce((a, t) => a + t.team_count, 0), 'Teams'],
  ];

  return (
    <>
      <div className="page-head">
        <div><h1>Dashboard</h1><p>{isTeam ? 'Your tournament and team.' : isScorer ? 'Tournaments you can score. Everything is read-only except live scoring.' : isSuper ? 'All tournaments created by every admin and by you.' : 'Create and manage your badminton tournaments.'}</p></div>
        {!isTeam && !isScorer && <button className="btn primary" onClick={() => setShow(!show)}>{show ? <><Ic>✕</Ic> Cancel</> : <><Ic>＋</Ic> Create tournament</>}</button>}
      </div>
      {err && <div className="alert error" role="alert">{err}</div>}

      {show && !isTeam && !isScorer && (
        <form className="card panel" onSubmit={create}>
          <div className="card-title"><h2 className="h3">New tournament</h2></div>
          <div className="grid2">
            <label>Tournament name *<input autoFocus required placeholder="e.g. Summer Open 2026" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
            <label>Venue<input placeholder="e.g. City Sports Arena" value={f.venue} onChange={(e) => setF({ ...f, venue: e.target.value })} /></label>
            <label>Start date<input type="date" value={f.start_date} onChange={(e) => setF({ ...f, start_date: e.target.value })} /></label>
            <label>Description<input placeholder="Optional" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
          </div>
          <button className="btn primary">Create &amp; open →</button>
        </form>
      )}

      {!isTeam && <div className="stats">
        {stats.map(([ic, n, label]) => (
          <div className="stat" key={label}><div className="ic" aria-hidden="true">{ic}</div><div><b>{n}</b><span>{label}</span></div></div>
        ))}
      </div>}

      <h2 style={{ marginBottom: 14 }}>{isTeam ? 'Your tournament' : isSuper ? 'All tournaments' : 'Your tournaments'}</h2>
      <div className="cards">
        {l.map((t) => (
          <Link key={t.id} to={`/tournaments/${t.id}`} className="card tcard">
            <div className="cover">
              {isTeam ? <span className="pill open">{t.team_name}</span> : (
                <span className={'pill ' + (t.registration_open ? 'open' : 'light')}>
                  Registration {t.registration_open ? 'open' : 'closed'}
                </span>)}
              <span className="pill light">{AUCTION[t.auction_status || 'not_started'][0]}</span>
            </div>
            <div className="body">
              <h3>{t.name}</h3>
              <p className="muted small">{t.venue || 'Venue not set'}{t.start_date ? ' · ' + t.start_date.slice(0, 10) : ''}</p>
              {isSuper && t.owner_name && <p className="small"><span className="pill light">By {t.owner_name}{t.owner_role === 'super_admin' ? ' (you)' : ''}</span></p>}
              <div className="meta"><div><b>{t.player_count}</b>Players</div><div><b>{t.team_count}</b>Teams</div></div>
              <span className="go" aria-hidden="true">{isTeam ? 'Open →' : isScorer ? 'Open →' : 'Manage →'}</span>
            </div>
          </Link>
        ))}
        {list && !l.length && (
          <div className="emptybox"><div className="big" aria-hidden="true">🏆</div><h3>No tournaments yet</h3><p>{isScorer ? 'Tournaments appear here once the admin who added you creates one.' : 'Create your first tournament to start taking registrations.'}</p></div>
        )}
      </div>
    </>
  );
}
