import React from 'react';
import { Link } from 'react-router-dom';
import { usePageTitle } from '../api.js';
import { useAuth } from '../main.jsx';
import Logo from '../components/Logo.jsx';
import Ic from '../components/Ic.jsx';
import Shuttle from '../components/Shuttle.jsx';
import { Board, LiveStrip, useLive } from '../components/ScoreBoard.jsx';

// Public home page: live scores for everyone, no login needed.
export default function Home() {
  usePageTitle('Live scores');
  const { user } = useAuth();
  const { data, err } = useLive();
  const liveN = (data || []).reduce((n, d) => n + d.matches.filter((m) => m.status === 'live').length, 0);
  const doneN = (data || []).reduce((n, d) => n + d.matches.filter((m) => m.status === 'completed').length, 0);
  return (
    <>
      <a className="skip" href="#main">Skip to main content</a>
      <header className="topbar">
        <div className="topbar-in">
          <Link to="/" className="brand" aria-label="Smashverse home"><Logo /></Link>
          <nav aria-label="Main">
            <Link to="/register" className="navlink">Player registration</Link>
            {!user && <Link to="/signup" className="navlink">Admin sign up</Link>}
            {user ? <Link to="/dashboard" className="btn small ghost">Go to dashboard</Link> : <Link to="/login" className="btn small ghost">Sign in</Link>}
          </nav>
        </div>
      </header>
      <section className="hh" aria-labelledby="hh-title">
        <div className="hh-bg" aria-hidden="true">
          <svg className="hh-court" viewBox="0 0 600 340" preserveAspectRatio="xMidYMid slice">
            <g fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="40" y="40" width="520" height="260" rx="6" />
              <rect x="40" y="70" width="520" height="200" />
              <line x1="300" y1="40" x2="300" y2="300" strokeWidth="4" />
              <line x1="110" y1="40" x2="110" y2="300" /><line x1="490" y1="40" x2="490" y2="300" />
              <line x1="40" y1="170" x2="110" y2="170" /><line x1="490" y1="170" x2="560" y2="170" />
            </g>
          </svg>
          <span className="hh-drift d1"><Shuttle /></span>
          <span className="hh-drift d2"><Shuttle /></span>
          <span className="hh-drift d3"><Shuttle /></span>
        </div>
        <div className="hh-in">
          <div className="hh-copy">
            <span className="hh-eyebrow"><Ic>🏸</Ic> Live badminton tournaments</span>
            <h1 id="hh-title">Every rally. Every point. <em>Live.</em></h1>
            <p>Follow scores as they happen, check the standings and see who lifts the trophy — no login needed.</p>
            <div className="hh-cta">
              <a className="btn hh-primary" href="#scores"><Ic>▶</Ic> Watch live scores</a>
              <Link className="btn hh-ghost" to="/register">Register as a player</Link>
            </div>
            {data && (
              <dl className="hh-stats" aria-label="Tournament summary">
                <div><dt>Tournaments</dt><dd>{data.length}</dd></div>
                <div><dt>Live now</dt><dd>{liveN}</dd></div>
                <div><dt>Matches played</dt><dd>{doneN}</dd></div>
              </dl>
            )}
          </div>
          <div className="hh-art" aria-hidden="true">
            <div className="hh-rally">
              <div className="hh-net" />
              <div className="hh-x"><div className="hh-y"><Shuttle big /></div></div>
              <div className="hh-shadow" />
            </div>
          </div>
        </div>
      </section>

      <main id="main" tabIndex={-1} className="container hm">
        <nav className="hm-quick" aria-label="Quick access">
          <a href="#scores" className="hm-card"><span className="hm-ic" aria-hidden="true">📺</span><span><b>Live scores</b><small>Matches, standings and champions</small></span><i aria-hidden="true">→</i></a>
          <Link to="/register" className="hm-card"><span className="hm-ic" aria-hidden="true">📝</span><span><b>Player registration</b><small>Join an upcoming tournament</small></span><i aria-hidden="true">→</i></Link>
          {user
            ? <Link to="/dashboard" className="hm-card"><span className="hm-ic" aria-hidden="true">🏆</span><span><b>Your dashboard</b><small>Manage tournaments and teams</small></span><i aria-hidden="true">→</i></Link>
            : <Link to="/signup" className="hm-card"><span className="hm-ic" aria-hidden="true">🏆</span><span><b>Run a tournament</b><small>Create an admin account</small></span><i aria-hidden="true">→</i></Link>}
        </nav>
        <div className="page-head" id="scores">
          <div><h2 className="hm-h">Live scores</h2><p>Scores update automatically.</p></div>
        </div>
        <LiveStrip data={data} />
        {err && !data && <div className="alert error" role="alert">{err}</div>}
        {!data && !err && <p className="muted" role="status">Loading…</p>}
        {data && !data.length && (
          <div className="emptybox"><div className="big" aria-hidden="true">🏸</div><h3>No matches to show yet</h3><p>Live scores appear here as soon as a tournament fixture is published.</p></div>
        )}
        {(data || []).map((d) => (
          <section key={d.tournament.id} className="home-t" aria-label={d.tournament.name}>
            <div className="banner">
              <h2>{d.tournament.name}{d.tournament.season > 1 ? ` · Season ${d.tournament.season}` : ''}</h2>
              <p className="sub">{[d.tournament.venue, d.tournament.start_date && String(d.tournament.start_date).slice(0, 10)].filter(Boolean).join(' · ')}</p>
              {d.tournament.previous_champion && d.tournament.previous_champion.champion && (
                <div className="chips"><div className="chip champ-chip"><b><Ic>🏆</Ic> {d.tournament.previous_champion.champion}</b>Season {d.tournament.previous_champion.season} champion{d.tournament.previous_champion.runner_up ? ` · runner-up ${d.tournament.previous_champion.runner_up}` : ''}</div></div>
              )}
            </div>
            <Board d={d} />
          </section>
        ))}
      </main>
      <footer className="hm-foot"><Logo /><span>Badminton tournament manager</span></footer>
    </>
  );
}
