import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

export function fmtTime(iso) {
  const d = new Date(iso);
  const t = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return new Date().toDateString() === d.toDateString() ? t : d.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ', ' + t;
}

// Polls the public live endpoint. Works with or without a login (team owners use it too).
export function useLive(tournamentId, ms = 3000) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let stop = false, timer;
    const tick = async () => {
      try {
        const d = await api('/public/live' + (tournamentId ? `?tournament=${tournamentId}` : ''));
        if (!stop) { setData(d); setErr(''); }
      } catch (e) { if (!stop) setErr(e.message); }
      finally { if (!stop) timer = setTimeout(tick, document.hidden ? 10000 : ms); }
    };
    tick();
    return () => { stop = true; clearTimeout(timer); };
  }, [tournamentId, ms]);
  return { data, err };
}

const label = (m) => `${m.stage === 'final' ? 'FINAL · ' : ''}${m.format}${m.entry_no > 1 || false ? ' #' + m.entry_no : ''}`;

export function MatchCard({ m }) {
  const live = m.status === 'live', done = m.status === 'completed';
  const hint = live && m.score.current ? (m.score.hint.a === 'match' || m.score.hint.b === 'match' ? 'Match point' : m.score.hint.a || m.score.hint.b ? 'Game point' : m.score.interval ? 'Interval · change ends' : '') : '';
  return (
    <article className={'mc ' + m.status + (m.stage === 'final' ? ' final' : '')} aria-label={`${m.team_a.name} versus ${m.team_b.name}, ${m.format}`}>
      <div className="mc-meta">
        <span className={'pill ' + (live ? 'red' : done ? 'green' : 'grey')}>{live ? '● LIVE' : done ? 'Completed' : 'Upcoming'}</span>
        <b>{label(m)}</b><span>Court {m.court}</span><span>{fmtTime(m.start_at)}</span>
      </div>
      <div className="mc-sides">
        {['a', 'b'].map((side) => {
          const team = m['team_' + side], won = m.winner_team_id === team.id;
          return (
            <div className={'mc-side' + (won ? ' won' : '')} key={side}>
              <div className="mc-name"><b>{team.name}{won ? ' 🏆' : ''}</b><span>{team.players.join(' & ')}</span></div>
              <div className="mc-games" aria-label={`${team.name} games`}>
                {m.score.games.map((g, i) => <span key={i} className={'g' + (g.winner === side ? ' w' : '')}>{g[side]}</span>)}
                {live && m.score.current && <span className="g cur" aria-label="current game">{m.score.current[side]}</span>}
                {!live && !done && <span className="g none">–</span>}
              </div>
            </div>
          );
        })}
      </div>
      {(hint || (live && m.score.current) || done) && (
        <div className="mc-foot">
          {live && m.score.current && <span>Game {m.score.game_no} · games {m.score.games_a}–{m.score.games_b}</span>}
          {hint && <b className="mc-hint">{hint}</b>}
          {done && <span>Won {m.score.games_a}–{m.score.games_b} in games · margin <b>{m.margin}</b> points</span>}
        </div>
      )}
    </article>
  );
}

// Small score tiles in a sliding strip (carousel) for the live matches.
export function LiveStrip({ data }) {
  const live = (data || []).flatMap((d) => d.matches.filter((m) => m.status === 'live').map((m) => ({ m, t: d.tournament.name })));
  const ref = useRef(null), [paused, setPaused] = useState(false);
  const move = (dir) => { const el = ref.current; if (!el) return; const w = el.firstChild ? el.firstChild.getBoundingClientRect().width + 10 : 200;
    if (dir > 0 && el.scrollLeft + el.clientWidth >= el.scrollWidth - 4) el.scrollTo({ left: 0, behavior: 'smooth' });
    else el.scrollBy({ left: dir * w, behavior: 'smooth' }); };
  useEffect(() => {
    if (paused || live.length < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const i = setInterval(() => move(1), 4000); return () => clearInterval(i);
  }, [paused, live.length]);
  if (!live.length) return null;
  return (
    <section className="ls" aria-label="Live matches" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      <div className="ls-head"><span className="pill red">● LIVE</span><b>{live.length} match{live.length > 1 ? 'es' : ''} in progress</b>
        {live.length > 1 && <span className="ls-nav"><button type="button" className="btn small" onClick={() => move(-1)} aria-label="Previous live match">‹</button><button type="button" className="btn small" onClick={() => move(1)} aria-label="Next live match">›</button></span>}
      </div>
      <div className="ls-track" ref={ref} tabIndex={0} role="region" aria-label="Live score tiles">
        {live.map(({ m, t }) => {
          const c = m.score.current || { a: 0, b: 0 };
          return (
            <article className="ls-tile" key={m.id} aria-label={`${m.team_a.name} ${c.a}, ${m.team_b.name} ${c.b}, ${m.format}, court ${m.court}`}>
              <div className="ls-meta"><span>{t}</span><span>{m.format} · Court {m.court}</span></div>
              {['a', 'b'].map((s) => (
                <div className="ls-row" key={s}><span className="ls-team">{m['team_' + s].name}</span>
                  {m.sets > 1 && <span className="ls-gw" aria-hidden="true">{m.score['games_' + s]}</span>}<b className="ls-pts">{c[s]}</b></div>
              ))}
              <div className="ls-foot">{m.sets > 1 ? `Game ${m.score.game_no} of ${m.sets}` : 'Single game'}</div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

export function Standings({ rows, leagueDone }) {
  if (!rows.length) return null;
  return (
    <div className="table-wrap" tabIndex={0} role="region" aria-label="Team standings">
      <table className="standings">
        <caption className="sr-only">Team standings: 1 point for every match won, ties broken by winning margin</caption>
        <thead><tr><th scope="col">#</th><th scope="col">Team</th><th scope="col" className="num">P</th><th scope="col" className="num">W</th><th scope="col" className="num">L</th><th scope="col" className="num">Points</th><th scope="col" className="num">Win margin</th></tr></thead>
        <tbody>
          {rows.map((x) => (
            <tr key={x.team_id} className={x.rank <= 2 ? 'top' : ''}>
              <td>{x.rank}</td><td className="name">{x.team}{x.rank <= 2 && <span className={'pill ' + (leagueDone ? 'green' : 'grey')} style={{ marginLeft: 8 }}>{leagueDone ? 'Finalist' : 'Top 2'}</span>}</td>
              <td className="num">{x.played}</td><td className="num">{x.won}</td><td className="num">{x.lost}</td><td className="num"><b>{x.points}</b></td><td className="num">{x.margin}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function FinalBanner({ final }) {
  if (!final) return null;
  if (final.champion) {
    return (
      <div className="champ" role="status">
        <div className="trophy" aria-hidden="true">🏆</div>
        <div><small>Champions</small><h3>{final.champion.team}</h3><p>Runners-up: <b>{final.runner_up.team}</b></p></div>
      </div>
    );
  }
  return (
    <div className="alert" role="status">
      <span><b>Final:</b> {final.teams[0].team} vs {final.teams[1].team} — {final.completed} of {final.total} matches played
        {final.tie ? '. The final is tied on matches and margin; the super admin will declare the winner.' : ''}</span>
    </div>
  );
}

// The whole live board of one tournament.
export function Board({ d, compact }) {
  const live = d.matches.filter((m) => m.status === 'live');
  const upcoming = d.matches.filter((m) => m.status === 'scheduled').slice(0, compact ? 4 : 6);
  const recent = d.matches.filter((m) => m.status === 'completed').slice(-6).reverse();
  return (
    <div className="board">
      <FinalBanner final={d.final} />
      <h3 className="sec">Live now</h3>
      {live.length ? <div className="mc-grid" aria-live="polite">{live.map((m) => <MatchCard key={m.id} m={m} />)}</div>
        : <p className="muted">No match is being played right now.</p>}
      {upcoming.length > 0 && <><h3 className="sec">Up next</h3><div className="mc-grid">{upcoming.map((m) => <MatchCard key={m.id} m={m} />)}</div></>}
      {recent.length > 0 && <><h3 className="sec">Latest results</h3><div className="mc-grid">{recent.map((m) => <MatchCard key={m.id} m={m} />)}</div></>}
      <h3 className="sec">Team standings</h3>
      <Standings rows={d.standings} leagueDone={d.league_done} />
      <p className="muted small">1 point for every match won. Teams level on points are ranked by total winning margin (e.g. a 21–7 game win is a margin of 14). The top 2 teams play the final in every game format.</p>
    </div>
  );
}
