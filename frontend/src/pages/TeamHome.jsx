import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, money, usePageTitle } from '../api.js';
import Ic from '../components/Ic.jsx';
import LineupView from '../components/LineupView.jsx';
import FormatEditor from '../components/FormatEditor.jsx';
import { Board, useLive } from '../components/ScoreBoard.jsx';
import TeamAuction from '../components/TeamAuction.jsx';

// What a signed-in team owner sees when opening their tournament.
export default function TeamHome() {
  const { id } = useParams();
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const tid = d && d.tournament.id;
  const live = useLive(tid);
  const load = useCallback(() => api(`/team/tournament?tournament=${id}`).then(setD).catch((e) => setErr(e.message)), [id]);
  useEffect(() => { load(); }, [load]);
  usePageTitle(d ? d.team.name : 'My team');

  if (err && !d) return <div className="alert error" role="alert">{err} <Link to="/dashboard">Back</Link></div>;
  if (!d) return <p className="muted" role="status">Loading…</p>;
  const { tournament: t, team, players, formats, can_allocate } = d;
  const status = { not_started: 'Auction not started', active: 'Auction in progress', completed: 'Auction finished' }[t.auction_status || 'not_started'];

  return (
    <>
      <div className="banner">
        <Link to="/dashboard" className="small" style={{ textDecoration: 'underline' }}><Ic>←</Ic> All tournaments</Link>
        <h1>{t.name}</h1>
        <p className="sub">{[t.venue, t.start_date && t.start_date.slice(0, 10)].filter(Boolean).join(' · ') || 'Tournament'}</p>
        <div className="chips">
          <div className="chip"><b>{team.name}</b>Your team</div>
          <div className="chip"><b>{players.length} / {team.max_players}</b>Squad</div>
          <div className="chip"><b>{money(team.purse_remaining)}</b>Purse left</div>
          <div className="chip"><b>{status}</b>Status</div>
          {t.previous_champion && t.previous_champion.champion && <div className="chip champ-chip"><b><Ic>🏆</Ic> {t.previous_champion.champion}</b>Season {t.previous_champion.season} champion</div>}
        </div>
      </div>

      {t.auction_status !== 'completed' && <TeamAuction tid={t.id} onChange={load} />}

      {live.data && live.data.length > 0 && live.data.filter((x) => x.tournament.id === t.id).map((x) => (
        <section key={x.tournament.id} aria-label="Live scores">
          <h2 style={{ margin: '4px 0 12px' }}>Live scores</h2>
          <Board d={x} compact />
        </section>
      ))}

      <h2 style={{ margin: '24px 0 12px' }}>Your team members</h2>
      <div className="table-wrap" tabIndex={0} role="region" aria-label="Team members">
        <table>
          <caption className="sr-only">Players allotted to {team.name} in the auction</caption>
          <thead><tr><th scope="col">Player</th><th scope="col" className="hide-sm">Category</th><th scope="col" className="hide-sm">Gender</th><th scope="col">Bought for</th></tr></thead>
          <tbody>
            {players.map((p) => <tr key={p.id}><td className="name">{p.name}<span className="show-sm muted small">{p.category_name}{p.gender ? ' · ' + p.gender : ''}</span></td><td className="hide-sm">{p.category_name}</td><td className="hide-sm">{p.gender || '—'}</td><td>{money(p.sold_price)}</td></tr>)}
            {!players.length && <tr><td colSpan={4} className="muted">No players allotted yet — they appear here as the auction runs.</td></tr>}
          </tbody>
        </table>
      </div>

      <h2 style={{ margin: '24px 0 6px' }}>Game formats</h2>
      {!can_allocate && <div className="alert" role="status">You can allocate your team members to game formats once the auction is finished.</div>}
      {err && <div className="alert error" role="alert">{err}</div>}
      {!formats.length && <p className="muted">The organiser has not added any game formats yet.</p>}
      {can_allocate ? (
        <div className="lineups">
          {formats.map((f) => <FormatEditor key={f.id} f={f} players={players} onSaved={load} setErr={setErr} url={`/team/lineup?tournament=${id}`} />)}
        </div>
      ) : (formats.length > 0 && <LineupView formats={formats} />)}
    </>
  );
}
