import React, { useState } from 'react';
import { api } from '../api.js';

// Line-up editor for one game format. `url` is the endpoint that saves it (team owner or super admin).
export default function FormatEditor({ f, players, onSaved, setErr, url }) {
  const init = () => Array.from({ length: f.entries }, (_, i) => {
    const e = f.lineup.find((x) => x.entry_no === i + 1);
    return Array.from({ length: f.team_size }, (_, s) => (e && e.players[s] ? String(e.players[s].id) : ''));
  });
  const [rows, setRows] = useState(init);
  const [busy, setBusy] = useState(false);
  const [ok, setOk] = useState('');
  const taken = new Set(rows.flat().filter(Boolean));
  const allowed = (p, slot) => {
    if (f.gender === 'Male') return p.gender === 'Male';
    if (f.gender === 'Female') return p.gender === 'Female';
    if (f.gender === 'Mixed') return p.gender === (slot === 0 ? 'Male' : 'Female');
    return true;
  };
  const set = (i, s, v) => { setOk(''); setRows(rows.map((r, ri) => (ri === i ? r.map((x, si) => (si === s ? v : x)) : r))); };
  const save = async () => {
    setErr(''); setOk(''); setBusy(true);
    try {
      await api(url, { method: 'PUT', body: { format_id: f.id, entries: rows.map((r) => r.map(Number)).filter((r) => r.some(Boolean)).map((r) => r.filter(Boolean)) } });
      setOk('Saved'); onSaved();
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const slotLabel = (s) => (f.gender === 'Mixed' ? (s === 0 ? 'Man' : 'Woman') : f.team_size === 1 ? 'Player' : `Player ${s + 1}`);

  return (
    <section className="lineup-card" aria-label={f.name}>
      <h3>{f.name} <span className="muted small">· {f.team_size === 1 ? 'Singles' : f.team_size === 2 ? 'Doubles' : f.team_size + ' players'}{f.gender !== 'Any' ? ' · ' + f.gender : ''}</span></h3>
      {rows.map((r, i) => (
        <fieldset className="entry" key={i}>
          <legend className="entry-title">{f.entries > 1 ? `Entry ${i + 1}` : f.team_size === 1 ? 'Select player' : 'Select pair'}</legend>
          <div className="entry-grid" style={{ '--n': f.team_size }}>
            {r.map((v, s) => (
              <label key={s}>{slotLabel(s)}{f.entries > 1 ? <span className="sr-only"> for entry {i + 1}</span> : null}
                <select value={v} onChange={(e) => set(i, s, e.target.value)}>
                  <option value="">Select…</option>
                  {players.filter((p) => allowed(p, s) && (!taken.has(String(p.id)) || String(p.id) === v)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <div className="row mid"><button className="btn primary small" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save line-up'}</button>{ok && <span role="status" className="muted small">✓ {ok}</span>}</div>
    </section>
  );
}
