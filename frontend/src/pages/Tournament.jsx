import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { api, usePageTitle } from '../api.js';
import Ic from '../components/Ic.jsx';
import FormCategory from '../components/FormCategory.jsx';
import { useAuth } from '../main.jsx';
import Teams from './Teams.jsx';
import Auction from './Auction.jsx';
import Players from './Players.jsx';
import GameFormats from './GameFormats.jsx';
import TeamHome from './TeamHome.jsx';
import Fixture from './Fixture.jsx';
import Matches from './Matches.jsx';

const BASE_TABS = [['players', '🏸', 'Players'], ['teams', '👥', 'Teams'], ['formats', '📋', 'Game format'], ['auction', '🔨', 'Auction'], ['fixture', '🗓', 'Fixture']];
const MATCH_TAB = ['matches', '🏆', 'Matches'];

// Team owners get their own view of the tournament; everyone else gets the management page.
export default function Tournament() {
  const { user } = useAuth();
  return user.role === 'team' ? <TeamHome /> : <ManageTournament />;
}

function ManageTournament() {
  const { id } = useParams();
  const { user } = useAuth();
  const nav = useNavigate();
  const canManage = user.role !== 'scorer';
  const [t, setT] = useState(null);
  const [tab, setTab] = useState('players');
  const [viewSeason, setViewSeason] = useState(null); // null = the current season
  const [err, setErr] = useState('');
  const [catOpen, setCatOpen] = useState(false);
  const editBtn = useRef(null);
  const closeCat = useCallback(() => { setCatOpen(false); requestAnimationFrame(() => editBtn.current?.focus()); }, []);
  const load = useCallback(() => api(`/admin/tournaments/${id}`).then(setT).catch((e) => setErr(e.message)), [id]);
  useEffect(() => { load(); }, [load]);
  usePageTitle(t ? t.name : 'Tournament');
  // on phones the tab strip scrolls sideways: keep the active tab in view
  useEffect(() => { document.getElementById('tab-' + tab)?.scrollIntoView({ inline: 'center', block: 'nearest' }); }, [tab, t]);

  if (err && !t) return <div className="alert error" role="alert">{err} <Link to="/dashboard">Back to dashboard</Link></div>;
  if (!t) return <p className="muted" role="status">Loading…</p>;

  const toggleReg = async () => {
    setErr('');
    try { await api(`/admin/tournaments/${id}/registration`, { method: 'PATCH', body: { open: !t.registration_open } }); load(); }
    catch (e) { setErr(e.message); }
  };
  const del = async () => {
    if (!confirm(`Delete "${t.name}" and all its data? This cannot be undone.`)) return;
    await api(`/admin/tournaments/${id}`, { method: 'DELETE' });
    nav('/dashboard');
  };
  // arrow-key navigation between tabs (WAI-ARIA tabs pattern)
  const TABS = t.fixture_status === 'final' || t.seasons.some((s) => s.status === 'final') ? [...BASE_TABS, MATCH_TAB] : BASE_TABS;
  const season = viewSeason || t.current_season;
  const onTabKey = (e) => {
    const keys = TABS.map((x) => x[0]); let i = keys.indexOf(tab);
    if (e.key === 'ArrowRight') i = (i + 1) % keys.length;
    else if (e.key === 'ArrowLeft') i = (i - 1 + keys.length) % keys.length;
    else if (e.key === 'Home') i = 0;
    else if (e.key === 'End') i = keys.length - 1;
    else return;
    e.preventDefault(); setTab(keys[i]);
    requestAnimationFrame(() => document.getElementById('tab-' + keys[i])?.focus());
  };
  const registered = t.categories.reduce((a, c) => a + c.registered, 0);
  const capacity = t.categories.reduce((a, c) => a + c.max_registrations, 0);

  return (
    <>
      <div className="banner">
        <div className="row between mid">
          <Link to="/dashboard" className="small" style={{ textDecoration: 'underline' }}><Ic>←</Ic> All tournaments</Link>
          <div className="banner-actions">
            {canManage ? <>
              <button className="btn ghost" onClick={toggleReg}>{t.registration_open ? <><Ic>⏸</Ic> Close registration</> : <><Ic>▶</Ic> Open registration</>}</button>
              <button ref={editBtn} className="btn ghost" onClick={() => setCatOpen(true)} aria-haspopup="dialog" aria-label="Edit categories"><Ic>✏️</Ic> Edit</button>
              <button className="btn ghost" onClick={del} aria-label={`Delete tournament ${t.name}`}><Ic>🗑</Ic> Delete</button>
            </> : <span className="small">View only — you can score matches from the Matches tab</span>}
          </div>
        </div>
        <h1>{t.name}</h1>
        <p className="sub">{[t.venue, t.start_date && t.start_date.slice(0, 10), t.description].filter(Boolean).join(' · ') || 'No details added'}</p>
        <div className="chips">
          <div className="chip"><span className={'pill ' + (t.registration_open ? 'open' : 'light')}>Registration {t.registration_open ? 'OPEN' : 'CLOSED'}</span></div>
          <div className="chip"><b>{registered}<span style={{ opacity: .6, fontSize: '.9rem' }}> / {capacity}</span></b>Registered</div>
          <div className="chip"><b>{t.categories.length}</b>Categories</div>
          <div className="chip"><b>{Number(t.team_purse).toLocaleString('en-IN')}</b>Purse per team</div>
          {t.current_season > 1 && <div className="chip"><b>Season {t.current_season}</b>Current</div>}
          {t.previous_champion && t.previous_champion.champion && <div className="chip champ-chip"><b><Ic>🏆</Ic> {t.previous_champion.champion}</b>Season {t.previous_champion.season} champion{t.previous_champion.runner_up ? ` · runner-up ${t.previous_champion.runner_up}` : ''}</div>}
        </div>
      </div>
      {err && <div className="alert error" role="alert">{err}</div>}
      <div className="tabs" role="tablist" aria-label="Tournament sections" onKeyDown={onTabKey}>
        {TABS.map(([k, icon, label]) => (
          <button key={k} id={'tab-' + k} role="tab" aria-selected={tab === k} aria-controls={'panel-' + k} tabIndex={tab === k ? 0 : -1}
            className={tab === k ? 'active' : ''} onClick={() => setTab(k)}><Ic>{icon}</Ic> {label}</button>
        ))}
      </div>
      <div role="tabpanel" id={'panel-' + tab} aria-labelledby={'tab-' + tab} tabIndex={0}>
        <h2 className="sr-only">{TABS.find((x) => x[0] === tab)[2]}</h2>
        {tab === 'players' && <Players t={t} />}
        {tab === 'teams' && <Teams t={t} />}
        {tab === 'formats' && <GameFormats t={t} />}
        {tab === 'auction' && <Auction t={t} />}
        {tab === 'fixture' && <Fixture t={t} reload={load} season={season} onSeason={setViewSeason} />}
        {tab === 'matches' && <Matches t={t} reload={load} season={season} onSeason={setViewSeason} />}
      </div>
      {catOpen && <FormCategory t={t} reload={load} onClose={closeCat} />}
    </>
  );
}
