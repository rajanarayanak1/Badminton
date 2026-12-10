import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import Ic from '../components/Ic.jsx';
import { useAuth } from '../main.jsx';
import { fmtTime } from '../components/ScoreBoard.jsx';
import SeasonBar from '../components/SeasonBar.jsx';

const pad = (n) => String(n).padStart(2, '0');
const toLocalInput = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const defaultStart = (t) => {
  const d = t.start_date ? new Date(String(t.start_date).slice(0, 10) + 'T09:00') : new Date(Date.now() + 86400000);
  if (!t.start_date) d.setHours(9, 0, 0, 0);
  return toLocalInput(d);
};

export default function Fixture({ t, reload, season, onSeason }) {
  const { user } = useAuth();
  const canManage = user.role !== 'scorer';
  const [d, setD] = useState(null);
  const [f, setF] = useState({ courts: 2, match_minutes: 20, start: defaultStart(t) });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [finalAt, setFinalAt] = useState('');
  const past = season < t.current_season; // an earlier season is read-only
  const base = `/admin/tournaments/${t.id}/fixture`;
  const load = useCallback(() => api(base + (past ? `?season=${season}` : '')).then((x) => {
    setD(x);
    if (x.fixture && !past) setFinalAt(toLocalInput(new Date(x.fixture.final_start_at || (x.final_plan && x.final_plan.default_start_at) || x.fixture.start_at)));
    if (x.fixture && !past) setF({ courts: x.fixture.courts, match_minutes: x.fixture.match_minutes, start: toLocalInput(new Date(x.fixture.start_at)) });
  }).catch((e) => setErr(e.message)), [base, season, past]);
  useEffect(() => { setD(null); load(); }, [load]);

  const run = async (fn) => { setErr(''); setBusy(true); try { await fn(); await load(); await reload(); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  const generate = () => run(() => api(base + '/generate', { method: 'POST', body: { courts: Number(f.courts), match_minutes: Number(f.match_minutes), start_at: new Date(f.start).toISOString() } }));
  const saveFinalAt = (reset) => run(() => api(base + '/final-schedule', { method: 'POST', body: { start_at: reset ? null : new Date(finalAt).toISOString() } }));
  const finalize = () => {
    if (!confirm('Finalize this fixture? After this it can no longer be regenerated, team line-ups are locked, and the Matches tab opens for scoring.')) return;
    run(() => api(base + '/finalize', { method: 'POST' }));
  };

  if (!d) return err ? <div className="alert error" role="alert">{err}</div> : <p className="muted" role="status">Loading…</p>;
  const fx = d.fixture, final = fx && fx.status === 'final';
  const league = d.matches.filter((m) => m.stage === 'league');
  const slots = league.length ? Math.max(...league.map((m) => m.slot)) + 1 : 0;
  const ends = league.length && fx ? new Date(new Date(fx.start_at).getTime() + slots * fx.match_minutes * 60000) : null;
  const use = slots && fx ? Math.round((league.length / (slots * fx.courts)) * 100) : 0;
  const idleCourts = slots && fx ? slots * fx.courts - league.length : 0;
  const finals = d.matches.filter((m) => m.stage === 'final');
  const plan = d.final_plan && d.final_plan.plan;
  const finalStarted = finals.some((m) => m.status !== 'scheduled');
  // final rows: real matches once created, otherwise the provisional placeholders
  const finalRows = [];
  if (fx) {
    const items = finals.length ? finals.map((m) => ({ ...m, real: true })) : (plan || []);
    const slotsF = [...new Set(items.map((m) => m.slot))].sort((a, b) => a - b);
    for (const sl of slotsF) {
      const inSlot = items.filter((m) => m.slot === sl);
      finalRows.push({ s: sl, at: new Date(inSlot[0].start_at), cells: Array.from({ length: fx.courts }, (_, c) => inSlot.find((m) => m.court === c + 1) || null) });
    }
  }
  const notReady = d.readiness.teams.filter((x) => x.allocated === 0);

  const grid = [];
  if (fx) for (let s = 0; s < slots; s++) grid.push({ s, at: new Date(new Date(fx.start_at).getTime() + s * fx.match_minutes * 60000), cells: Array.from({ length: fx.courts }, (_, c) => league.find((m) => m.slot === s && m.court === c + 1) || null) });

  const Slot = ({ row, rows, stage }) => (
    <li className="fxs-row">
      <div className="fxs-time"><b>{fmtTime(row.at)}</b><span>Slot {row.s + 1}</span></div>
      <div className="fxs-courts" style={{ '--courts': fx.courts }}>
        {row.cells.map((m, c) => m ? (
          <div key={c} className={'mcell' + (stage === 'final' ? ' final' : '') + (m.real === false ? ' plan' : '')}>
            <div className="mcell-top"><span className="court-tag">Court {c + 1}</span><span className="fmt-tag">{stage === 'final' ? 'Final · ' : ''}{m.format}{m.entry_no > 1 ? ' #' + m.entry_no : ''}</span></div>
            {m.team_a ? (
              <>
                <div className="mcell-team">{m.team_a.name}</div>
                <div className="mcell-vs">vs</div>
                <div className="mcell-team">{m.team_b.name}</div>
                <div className="mcell-players">{m.team_a.players.join(' & ')} · {m.team_b.players.join(' & ')}</div>
              </>
            ) : (
              <>
                <div className="mcell-team">1st of the league</div>
                <div className="mcell-vs">vs</div>
                <div className="mcell-team">2nd of the league</div>
                <div className="mcell-players">Teams decided when the league ends</div>
              </>
            )}
          </div>
        ) : <div key={c} className="mcell empty"><span className="court-tag">Court {c + 1}</span><span>Free</span></div>)}
      </div>
    </li>
  );
  const planRows = finalRows.map((r) => ({ ...r, cells: r.cells.map((m) => (m && !m.real ? { ...m, real: false } : m)) }));

  return (
    <>
      {err && <div className="alert error" role="alert">{err}</div>}
      <SeasonBar seasons={d.seasons} season={season} current={t.current_season} onChange={(n) => onSeason(n === t.current_season ? null : n)} />
      {past && !fx && <div className="alert" role="status">Season {season} had no fixture.</div>}
      {!past && t.current_season > 1 && !fx && <div className="alert" role="status"><b>Season {t.current_season}</b> — the teams, squads and line-ups carry over, no auction is needed. Adjust the line-ups in the Teams tab if you like, then generate the fixture.</div>}

      {fx && (
        <section className="card fx-sum" aria-label="Fixture summary">
          <div className="fx-sum-head">
            <div>
              <span className={'pill ' + (final ? 'green' : 'amber')}>{final ? 'Finalized' : 'Draft'}</span>
              <h3>{league.length} league matches</h3>
              <p className="muted small">{final ? 'Locked — open the Matches tab to start and score matches.' : 'Regenerate as often as you like. Once finalized, matches can be started and scored.'}</p>
            </div>
            <div className="fx-when"><span>League runs</span><b>{fmtTime(fx.start_at)} → {ends ? fmtTime(ends) : '—'}</b></div>
          </div>
          <dl className="fx-stats">
            <div><dt>Courts</dt><dd>{fx.courts}</dd></div>
            <div><dt>Time slots</dt><dd>{slots} <small>× {fx.match_minutes} min</small></dd></div>
            <div><dt>Court usage</dt><dd>{use}%</dd></div>
            <div><dt>Idle court slots</dt><dd>{idleCourts}</dd></div>
          </dl>
          <div className="bar" role="progressbar" aria-valuenow={use} aria-valuemin={0} aria-valuemax={100} aria-label="Court utilisation"><i style={{ width: use + '%' }} /></div>
          {fx.empty_slots > 0 && <p className="muted small" style={{ marginTop: 8 }}>{fx.empty_slots} time slot{fx.empty_slots > 1 ? 's have' : ' has'} no match — no legal pairing was available.</p>}
        </section>
      )}

      {!final && !past && (
        <form className="card panel tm-form fx-setup" onSubmit={(e) => { e.preventDefault(); generate(); }}>
          <h3>{fx ? 'Regenerate fixture' : 'Create fixture'}</h3>
          <p className="muted small" style={{ marginBottom: 12 }}>Every team plays every other team in every game format. No player gets back-to-back matches or is on two courts at once, and courts are filled as much as legally possible.</p>
          {canManage ? (
            <>
              <div className="form-grid three">
                <label>Courts available<input type="number" min="1" max="30" required value={f.courts} onChange={(e) => setF({ ...f, courts: e.target.value })} /></label>
                <label>Minutes per match<input type="number" min="5" max="180" required value={f.match_minutes} onChange={(e) => setF({ ...f, match_minutes: e.target.value })} /></label>
                <label>First match starts<input type="datetime-local" required value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></label>
              </div>
              <div className="tm-form-actions">
                <button className="btn primary" disabled={busy}><Ic>🔀</Ic> {fx ? 'Regenerate fixture' : 'Generate fixture'}</button>
                {fx && <button type="button" className="btn sell-ok" disabled={busy} onClick={finalize}><Ic>✓</Ic> Finalize fixture</button>}
              </div>
            </>
          ) : <p className="muted">Only the super admin can generate and finalize the fixture.</p>}
        </form>
      )}

      {(!fx || !final) && !past && (
        <section className="card fx-ready">
          <h3>Line-ups ready for the fixture</h3>
          {d.readiness.formats === 0 && <div className="alert" role="status">Add game formats in the Game format tab first.</div>}
          <ul className="ready-list">
            {d.readiness.teams.map((x) => (
              <li key={x.id} className={x.allocated ? 'ok' : 'todo'}>
                <span className="ready-ic" aria-hidden="true">{x.allocated ? '✓' : '!'}</span>
                <span className="ready-name">{x.name}</span>
                <span className="ready-val">{x.allocated} / {d.readiness.expected_entries} <span className="sr-only">entries allocated</span></span>
              </li>
            ))}
          </ul>
          {notReady.length > 0 && <p className="muted small" style={{ marginTop: 8 }}>{notReady.map((x) => x.name).join(', ')} {notReady.length > 1 ? 'have' : 'has'} no allocation yet, so {notReady.length > 1 ? 'they' : 'it'} will get no matches. Allocate players in the Teams tab or ask the team owners.</p>}
        </section>
      )}

      {fx && (
        <>
          <h3 className="fx-h">Schedule <span className="count-pill">{league.length}</span></h3>
          <ol className="fxs" aria-label="League schedule by time slot">
            {grid.map((row) => <Slot key={row.s} row={row} stage="league" />)}
          </ol>

          {finalRows.length > 0 && (
            <>
              <h3 className="fx-h">Final schedule{!finals.length && <span className="season-note"> — provisional</span>}</h3>
              <p className="muted small" style={{ marginBottom: 10 }}>
                {finals.length
                  ? 'The final between the top two teams of the league.'
                  : 'The final is played between the top two teams in every game format. These slots are reserved; when the last league match finishes the final is created automatically with the finalists and their players.'}
              </p>
              {canManage && !finalStarted && !past && (
                <form className="card panel tm-form" onSubmit={(e) => { e.preventDefault(); saveFinalAt(false); }}>
                  <div className="row fx-final">
                    <label style={{ margin: 0 }}>Final starts<input type="datetime-local" required value={finalAt} onChange={(e) => setFinalAt(e.target.value)} /></label>
                    <button className="btn primary" disabled={busy}><Ic>🗓</Ic> Save final time</button>
                    {fx.final_start_at && <button type="button" className="btn" disabled={busy} onClick={() => saveFinalAt(true)}>Straight after the league</button>}
                  </div>
                </form>
              )}
              <ol className="fxs" aria-label="Final schedule by time slot">
                {planRows.map((row) => <Slot key={row.s} row={row} stage="final" />)}
              </ol>
            </>
          )}
        </>
      )}
    </>
  );
}
