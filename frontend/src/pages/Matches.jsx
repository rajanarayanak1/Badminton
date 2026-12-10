import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import Ic from '../components/Ic.jsx';
import Scorecard from '../components/Scorecard.jsx';
import Modal from '../components/Modal.jsx';
import { FinalBanner, Standings, fmtTime } from '../components/ScoreBoard.jsx';
import SeasonBar from '../components/SeasonBar.jsx';
import { useAuth } from '../main.jsx';

export default function Matches({ t, reload, season, onSeason }) {
  const { user } = useAuth();
  const canManage = user.role !== 'scorer';
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [starting, setStarting] = useState(null); // match waiting for the number of sets
  const [sets, setSets] = useState(1);
  const [rules, setRules] = useState({ points_to: 21, cap_at: 30, interval_at: 11 });
  const [filter, setFilter] = useState('all');
  const [open, setOpen] = useState(null); // id of the match whose scorecard is open
  const past = season < t.current_season; // an earlier season is read-only
  const base = `/admin/tournaments/${t.id}`;
  const load = useCallback(() => api(base + '/fixture' + (past ? `?season=${season}` : '')).then((x) => { setD(x); setErr(''); }).catch((e) => setErr(e.message)), [base, season, past]);
  useEffect(() => { setD(null); load(); const i = setInterval(() => { if (!document.hidden) load(); }, 4000); return () => clearInterval(i); }, [load]);

  const run = async (fn) => { setErr(''); try { await fn(); await load(); } catch (e) { setErr(e.message); } };
  // open the scorecard only after the list has been refreshed, so it starts from the live match
  const start = async (m, n) => {
    setErr(''); setStarting(null);
    try { await api(`${base}/matches/${m.id}/start`, { method: 'POST', body: { sets: n, points_to: Number(rules.points_to), cap_at: Number(rules.cap_at), interval_at: Number(rules.interval_at) } }); await load(); setOpen(m.id); } catch (e) { setErr(e.message); }
  };
  const ask = (m) => { setSets(1); setRules({ points_to: 21, cap_at: 30, interval_at: 11 }); setStarting(m); };

  if (!d) return err ? <div className="alert error" role="alert">{err}</div> : <p className="muted" role="status">Loading…</p>;
  const openMatch = d.matches.find((m) => m.id === open);
  const bar = <SeasonBar seasons={d.seasons} season={season} current={t.current_season} onChange={(n) => onSeason(n === t.current_season ? null : n)} />;
  if (!d.fixture) return <>{bar}<div className="alert" role="status">{past ? `Season ${season} had no fixture.` : `Season ${season} has no fixture yet. Create it in the Fixture tab and finalize it to start scoring.`}</div></>;
  const startSeason = () => confirm(`Start Season ${t.current_season + 1} with the same teams? No auction is needed. This season stays available to view.`)
    && run(async () => { await api(base + '/seasons', { method: 'POST' }); onSeason(null); await reload(); });
  const stages = [['league', 'League matches'], ['final', 'Final']];
  const fin = d.final;
  const all = d.matches, done = all.filter((m) => m.status === 'completed').length, liveN = all.filter((m) => m.status === 'live').length;
  const pct = all.length ? Math.round((done / all.length) * 100) : 0;

  return (
    <>
      {err && <div className="alert error" role="alert">{err}</div>}
      {bar}
      <FinalBanner final={fin} />
      {canManage && !past && fin && fin.champion && (
        <div className="card panel">
          <h3>Season {t.current_season} is finished</h3>
          <p className="muted small" style={{ margin: '4px 0 12px' }}>Start the next season with the same teams and squads — no auction. You will create and finalize a new fixture, then score it the same way. Season {t.current_season} stays available to view here and in the Fixture tab.</p>
          <button className="btn primary" onClick={startSeason}><Ic>🔁</Ic> Start Season {t.current_season + 1}</button>
        </div>
      )}

      {canManage && !past && d.league_done && !d.matches.some((m) => m.stage === 'final') && (
        <div className="card panel">
          <h3>League stage complete</h3>
          <p className="muted small" style={{ margin: '4px 0 12px' }}>The top 2 teams — <b>{d.standings[0].team}</b> and <b>{d.standings[1].team}</b> — go through. The final is played in every game format and is normally created automatically — use this button if it is missing.</p>
          <button className="btn primary" onClick={() => confirm('Create the final between the top 2 teams?') && run(() => api(base + '/fixture/final', { method: 'POST' }))}><Ic>🏆</Ic> Create final</button>
        </div>
      )}
      {canManage && !past && fin && fin.tie && (
        <div className="card panel">
          <h3>The final is tied</h3>
          <p className="muted small" style={{ margin: '4px 0 12px' }}>Both teams have the same number of wins and winning margin. Declare the champion:</p>
          <div className="tm-form-actions">{fin.teams.map((x) => <button key={x.team_id} className="btn primary" onClick={() => run(() => api(base + '/fixture/champion', { method: 'POST', body: { team_id: x.team_id } }))}>{x.team} win</button>)}</div>
        </div>
      )}
      {canManage && !past && d.matches.some((m) => m.stage === 'final' && m.status === 'scheduled') && !d.matches.some((m) => m.stage === 'final' && m.status !== 'scheduled') && (
        <p className="muted small" style={{ marginBottom: 10 }}><button className="btn small" onClick={() => confirm('Re-create the final schedule?') && run(() => api(base + '/fixture/final', { method: 'POST' }))}>Regenerate final schedule</button> possible until the first final match starts.</p>
      )}

      <section className="card mt-sum" aria-label="Match progress">
        <div className="mt-sum-top">
          <div><b className="mt-big">{done}</b><span className="muted"> of {all.length} matches played</span></div>
          <div className="mt-counts">
            {liveN > 0 && <span className="pill red">{liveN} live</span>}
            <span className="pill grey">{all.length - done - liveN} upcoming</span>
          </div>
        </div>
        <div className="bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Matches played"><i style={{ width: pct + '%' }} /></div>
      </section>

      <h3 className="fx-h">Standings</h3>
      <Standings rows={d.standings} leagueDone={d.league_done} />

      <div className="seg" role="group" aria-label="Filter matches">
        {[['all', 'All', all.length], ['live', 'Live', liveN], ['scheduled', 'Upcoming', all.length - done - liveN], ['completed', 'Completed', done]].map(([k, label, n]) => (
          <button key={k} type="button" className={filter === k ? 'on' : ''} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label} <span>{n}</span></button>
        ))}
      </div>

      {stages.map(([stage, title]) => {
        const full = d.matches.filter((m) => m.stage === stage);
        const list = full.filter((m) => filter === 'all' || m.status === filter);
        if (!full.length) return null;
        return (
          <section key={stage}>
            <h3 className="fx-h">{title} <span className="count-pill">{full.filter((m) => m.status === 'completed').length}/{full.length}</span></h3>
            {!list.length && <p className="muted small">No {filter} matches here.</p>}
            <ul className="mlist">
              {list.map((m) => {
                const sc = m.score || {};
                const winA = m.status === 'completed' && m.winner_team_id === m.team_a.id, winB = m.status === 'completed' && m.winner_team_id === m.team_b.id;
                return (
                  <li key={m.id} className={'mrow ' + m.status}>
                    <div className="mrow-when"><b>{fmtTime(m.start_at)}</b><span>Court {m.court}</span></div>
                    <div className="mrow-main">
                      <div className="mrow-fmt">{stage === 'final' ? 'Final · ' : ''}{m.format}{m.entry_no > 1 ? ` #${m.entry_no}` : ''}</div>
                      <div className="mrow-teams">
                        <span className={winA ? 'win' : ''}>{m.team_a.name}</span><i>vs</i><span className={winB ? 'win' : ''}>{m.team_b.name}</span>
                      </div>
                      <div className="mrow-players">{m.team_a.players.join(' & ')} · {m.team_b.players.join(' & ')}</div>
                    </div>
                    <div className="mrow-state">
                      {m.status === 'scheduled' && <span className="pill grey">Upcoming</span>}
                      {m.status === 'live' && <><span className="pill red">● Live</span><b className="mrow-score">{sc.current ? `${sc.current.a}–${sc.current.b}` : '0–0'}</b><span className="muted small">games {sc.games_a}–{sc.games_b}</span></>}
                      {m.status === 'completed' && <><span className="pill green">Done</span><b className="mrow-score">{sc.games.map((g) => `${g.a}–${g.b}`).join(', ')}</b><span className="muted small">margin {m.margin}</span></>}
                    </div>
                    <div className="mrow-act">
                      {!past && m.status === 'scheduled' && <button className="btn small primary" onClick={() => ask(m)} aria-label={`Start match ${m.team_a.name} versus ${m.team_b.name}`}><Ic>▶</Ic> Start</button>}
                      {!past && m.status === 'live' && <button className="btn small primary" onClick={() => setOpen(m.id)} aria-label={`Open scorecard ${m.team_a.name} versus ${m.team_b.name}`}>Scorecard</button>}
                      {m.status === 'completed' && <button className="btn small" onClick={() => setOpen(m.id)} aria-label={`View scorecard ${m.team_a.name} versus ${m.team_b.name}`}>Scorecard</button>}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      {starting && (
        <Modal title="Start match" onClose={() => setStarting(null)}>
          <form onSubmit={(e) => { e.preventDefault(); start(starting, sets); }}>
            <p><b>{starting.team_a.name}</b> <span className="muted">vs</span> <b>{starting.team_b.name}</b> · {starting.format} · Court {starting.court}</p>
            <label style={{ marginTop: 12 }}>Number of sets
              <select value={sets} onChange={(e) => setSets(Number(e.target.value))} autoFocus>
                <option value={1}>1 set (single game)</option>
                <option value={3}>3 sets (best of 3)</option>
                <option value={5}>5 sets (best of 5)</option>
              </select>
            </label>
            <fieldset className="sc-rules">
              <legend>Scoring rules</legend>
              <div className="sc-rules-grid">
                <label>Game to (points)<input type="number" min="5" max="99" required value={rules.points_to} onChange={(e) => setRules({ ...rules, points_to: e.target.value })} /></label>
                <label>Golden point (cap at)<input type="number" min="5" max="99" required value={rules.cap_at} onChange={(e) => setRules({ ...rules, cap_at: e.target.value })} /></label>
                <label>Interval at<input type="number" min="0" max="98" required value={rules.interval_at} onChange={(e) => setRules({ ...rules, interval_at: e.target.value })} /></label>
              </div>
              <p className="muted small">A game is won at {rules.points_to || '…'} by a 2-point lead; at {rules.cap_at || '…'} the next point wins outright. Players change ends at {Number(rules.interval_at) > 0 ? rules.interval_at : 'no point (interval off)'}. Use 0 to switch the interval off.</p>
            </fieldset>
            <div className="modal-foot sc-foot">
              <button type="button" className="btn" onClick={() => setStarting(null)}>Cancel</button>
              <button className="btn primary"><Ic>▶</Ic> Start match</button>
            </div>
          </form>
        </Modal>
      )}
      {openMatch && <Scorecard key={openMatch.id} base={`${base}/matches`} match={openMatch} onChange={() => load()} onClose={() => { setOpen(null); load(); }} />}
    </>
  );
}
