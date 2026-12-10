import React, { useRef, useState } from 'react';
import { api } from '../api.js';
import Modal from './Modal.jsx';
import Ic from './Ic.jsx';

// Live score card for one match (standard badminton rules, handled by the server):
// games to 21, win by 2 up to a 30-point cap, best of N sets chosen at the start, interval at 11.
export default function Scorecard({ base, match, onChange, onClose }) {
  const [m, setM] = useState(match);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  // Requests are queued so rapid taps are never dropped and always reach the server in order.
  const queue = useRef(Promise.resolve());
  const pending = useRef(0);
  const act = (path, body) => {
    setErr(''); pending.current++; setBusy(true);
    queue.current = queue.current.then(async () => {
      try { const r = await api(`${base}/${m.id}/${path}`, { method: 'POST', body }); setM(r); onChange(r); }
      catch (e) { setErr(e.message); }
      finally { if (--pending.current === 0) setBusy(false); }
    });
    return queue.current;
  };
  const s = m.score, live = m.status === 'live', done = m.status === 'completed';
  const note = done ? `Match complete. ${m.winner_team_id === m.team_a.id ? m.team_a.name : m.team_b.name} win ${s.games_a > s.games_b ? s.games_a : s.games_b}–${s.games_a > s.games_b ? s.games_b : s.games_a}, margin ${m.margin} points.`
    : s.interval ? 'Interval — players change ends.'
    : s.hint.a === 'match' || s.hint.b === 'match' ? `Match point for ${s.hint.a === 'match' ? m.team_a.name : m.team_b.name}`
    : s.hint.a || s.hint.b ? `Game point for ${s.hint.a ? m.team_a.name : m.team_b.name}` : '';
  const sideBox = (side) => {
    const team = m['team_' + side], won = m.winner_team_id === team.id;
    return (
      <div className={'sc-side' + (won ? ' won' : '')}>
        <div className="sc-team"><b>{team.name}{won ? ' 🏆' : ''}</b><span>{team.players.join(' & ')}</span></div>
        <div className="sc-points" aria-hidden="true">{s.current ? s.current[side] : s['games_' + side]}</div>
        <div className="sc-gw">Games won: <b>{s['games_' + side]}</b></div>
        <button type="button" className="btn primary sc-plus" disabled={!live} onClick={() => act('point', { side })} aria-label={`Point to ${team.name}`}>+1<span>{team.name}</span></button>
      </div>
    );
  };
  return (
    <Modal title={`${m.stage === 'final' ? 'Final · ' : ''}${m.format} · Court ${m.court}`} onClose={onClose} wide>
      {err && <div className="alert error" role="alert">{err}</div>}
      <div className="sc-status" role="status" aria-live="polite">
        <span className="sr-only">{`${m.team_a.name} ${s.current ? s.current.a : s.games_a}, ${m.team_b.name} ${s.current ? s.current.b : s.games_b}. `}</span>
        {s.current ? <b>Game {s.game_no}</b> : <b>Final result</b>}{note && <span className="sc-note">{note}</span>}
      </div>
      <div className="sc-board">{sideBox('a')}<div className="sc-vs" aria-hidden="true">vs</div>{sideBox('b')}</div>
      {s.games.length > 0 && (
        <div className="sc-games"><span className="muted small">Completed games</span>
          {s.games.map((g, i) => <span key={i} className="pill grey">Game {i + 1}: {g.a}–{g.b}</span>)}</div>
      )}
      <p className="muted small" style={{ marginTop: 10 }}>Rally scoring, games to {m.points_to ?? 21} (win by 2, golden point at {m.cap_at ?? 30}), {m.sets === 1 ? 'single game' : `best of ${m.sets} games`}, {(m.interval_at ?? 11) > 0 ? `interval at ${m.interval_at ?? 11}` : 'no interval'}.</p>
      <div className="modal-foot sc-foot">
        <button type="button" className="btn" disabled={busy || m.status === 'scheduled' || s.points_played === 0} onClick={() => act('undo')}><Ic>↩</Ic> Undo last point</button>
        <button type="button" className="btn danger" disabled={busy || m.status === 'scheduled'} onClick={() => confirm('Reset this match? All points are deleted and the match goes back to scheduled.') && act('reset')}>Reset match</button>
        <button type="button" className="btn primary" onClick={onClose}>{done ? 'Close' : 'Close scorecard'}</button>
      </div>
    </Modal>
  );
}
