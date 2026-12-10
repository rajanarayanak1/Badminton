import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import Ic from '../components/Ic.jsx';
import { useAuth } from '../main.jsx';

const PRESETS = {
  "Men's Singles": { team_size: 1, gender: 'Male' }, "Women's Singles": { team_size: 1, gender: 'Female' },
  "Men's Doubles": { team_size: 2, gender: 'Male' }, "Women's Doubles": { team_size: 2, gender: 'Female' }, 'Mixed Doubles': { team_size: 2, gender: 'Mixed' },
};
const EMPTY = { name: '', team_size: 1, entries: 1, gender: 'Any' };
const kind = (n) => (n === 1 ? 'Singles' : n === 2 ? 'Doubles' : n + ' players');
const COL = ['#0284c7', '#4f46e5', '#0d9488', '#d97706', '#db2777', '#7c3aed', '#dc2626', '#0891b2'];
const SIZES = [[1, 'Singles'], [2, 'Doubles'], [3, '3'], [4, '4']];

function Seg({ label, value, options, onChange }) {
  return (
    <div className="gf-fld" role="group" aria-label={label}>
      <span>{label}</span>
      <div className="gf-seg">
        {options.map(([v, text]) => <button key={v} type="button" aria-pressed={value === v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>{text}</button>)}
      </div>
    </div>
  );
}
function Step({ label, value, onChange }) {
  const n = Number(value) || 1;
  const set = (v) => onChange(Math.min(20, Math.max(1, v)));
  return (
    <div className="gf-fld" role="group" aria-label={label}>
      <span>{label}</span>
      <div className="gf-step">
        <button type="button" aria-label="Decrease entries" disabled={n <= 1} onClick={() => set(n - 1)}>−</button>
        <b aria-live="polite">{n}</b>
        <button type="button" aria-label="Increase entries" disabled={n >= 20} onClick={() => set(n + 1)}>＋</button>
      </div>
    </div>
  );
}
const Players = ({ n }) => <span className="gf-ic-in" aria-hidden="true">{Array.from({ length: Math.min(n, 4) }, (_, i) => <em key={i} />)}</span>;

export default function GameFormats({ t }) {
  const { user } = useAuth();
  const canManage = user.role !== 'scorer';
  const [list, setList] = useState(null);
  const [f, setF] = useState(EMPTY);
  const [edit, setEdit] = useState(null);
  const [err, setErr] = useState('');
  const base = `/admin/tournaments/${t.id}/formats`;
  const load = () => api(base).then(setList).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  const run = async (fn) => { setErr(''); try { await fn(); load(); } catch (e) { setErr(e.message); } };
  const setName = (st, setSt) => (e) => { const name = e.target.value; setSt({ ...st, name, ...(PRESETS[name] || {}) }); };
  const setSize = (st, setSt) => (v) => setSt({ ...st, team_size: v, gender: st.gender === 'Mixed' && v !== 2 ? 'Any' : st.gender });
  const genders = (st) => [['Any', 'Any'], ['Male', 'Male'], ['Female', 'Female'], ...(Number(st.team_size) === 2 ? [['Mixed', 'Mixed']] : [])];
  const items = list || [];
  const singles = items.filter((x) => x.team_size === 1).length;
  const entriesTotal = items.reduce((a, x) => a + Number(x.entries), 0);

  const fields = (st, setSt, prefix) => (
    <>
      <label className="gf-fld">Game format
        <input required list="format-presets" value={st.name} onChange={setName(st, setSt)} placeholder="e.g. Men's Singles" aria-label={prefix + 'Game format name'} />
      </label>
      <Seg label="Players per entry" value={Number(st.team_size)} options={SIZES} onChange={setSize(st, setSt)} />
      <Seg label="Gender" value={st.gender} options={genders(st)} onChange={(v) => setSt({ ...st, gender: v })} />
      <Step label="Entries per team" value={st.entries} onChange={(v) => setSt({ ...st, entries: v })} />
    </>
  );

  return (
    <>
      <div className="gf-head"><div>
        <h2>Game formats <span className="count-pill">{items.length}</span></h2>
        <p>After the auction, each team owner picks players from their squad for every format below. “Entries per team” is how many singles players or pairs a team fields.</p>
      </div></div>
      {err && <div className="alert error" role="alert">{err}</div>}
      <datalist id="format-presets">{Object.keys(PRESETS).map((n) => <option key={n} value={n} />)}</datalist>

      <div className="gf-sum">
        {[['📋', items.length, 'Formats'], ['🏸', singles, 'Singles'], ['👯', items.length - singles, 'Doubles & more'], ['🎯', entriesTotal, 'Entries per team']].map(([i, v, l]) => (
          <div className="gf-stat" key={l}><i aria-hidden="true">{i}</i><div><b>{v}</b><span>{l}</span></div></div>
        ))}
      </div>

      {canManage ? (
        <section className="gf-add" aria-label="Add a game format">
          <h3>Add a game format</h3>
          <p className="sub">Pick a preset to fill the form, or type your own name.</p>
          <div className="gf-presets">
            {Object.keys(PRESETS).map((n) => (
              <button key={n} type="button" className={'gf-chip' + (f.name === n ? ' on' : '') + (items.some((x) => x.name === n) ? ' used' : '')} aria-pressed={f.name === n}
                onClick={() => setF({ ...f, name: n, ...PRESETS[n] })}>{n}</button>
            ))}
          </div>
          <form className="gf-form" onSubmit={(e) => { e.preventDefault(); run(async () => { await api(base, { method: 'POST', body: f }); setF(EMPTY); }); }}>
            {fields(f, setF, 'New ')}
            <button className="btn primary"><Ic>＋</Ic> Add format</button>
          </form>
        </section>
      ) : <p className="muted small" style={{ marginBottom: 12 }}>Game formats are read-only for scorers.</p>}

      {list && !list.length && <div className="gf-empty" role="status"><b>No game formats yet</b><p>{canManage ? 'Tap a preset above, e.g. Men’s Singles, to add your first one.' : 'The organiser has not added any yet.'}</p></div>}
      <div className="gf-grid">
        {items.map((x, i) => {
          const style = { '--gc': COL[i % COL.length] };
          if (edit && edit.id === x.id) {
            return (
              <article key={x.id} className="gf-card" style={style} aria-label={`Editing ${x.name}`}>
                <form className="gf-edit" onSubmit={(e) => { e.preventDefault(); run(async () => { await api(`${base}/${x.id}`, { method: 'PUT', body: edit }); setEdit(null); }); }}>
                  <h3>Edit game format</h3>
                  {fields(edit, setEdit, 'Edit ')}
                  <div className="gf-note"><span aria-hidden="true">⚠️</span><span>Changing the players per entry or gender clears line-ups already chosen for this format.</span></div>
                  <div className="gf-edit-foot"><button type="button" className="btn" onClick={() => setEdit(null)}>Cancel</button><button className="btn primary">Save changes</button></div>
                </form>
              </article>
            );
          }
          const e = Number(x.entries), s = x.team_size;
          return (
            <article key={x.id} className="gf-card" style={style} aria-label={x.name}>
              <div className="gf-top">
                <div className="gf-ic"><Players n={s} /></div>
                <div><h3>{x.name}</h3><div className="gf-tags"><span className="gf-tag">{kind(s)}</span><span className="gf-tag g">{x.gender === 'Any' ? 'Any gender' : x.gender}</span></div></div>
              </div>
              <div className="gf-body">
                <div className="gf-ent"><span>Entries per team</span><b>{e}</b></div>
                <div className="gf-slots" aria-hidden="true">{Array.from({ length: Math.min(e, 20) }, (_, k) => <i key={k} />)}</div>
                <p className="gf-hint">Each team fields {e} {s === 1 ? 'player' : s === 2 ? 'pair' : 'group'}{e > 1 ? 's' : ''} · {s * e} squad member{s * e > 1 ? 's' : ''} needed</p>
              </div>
              {canManage && <div className="gf-foot">
                <button className="btn" aria-label={`Edit ${x.name}`} onClick={() => setEdit({ ...x })}>✏️ Edit</button>
                <button className="btn danger" aria-label={`Delete ${x.name}`} onClick={() => confirm(`Delete "${x.name}"? Line-ups chosen for it are removed too.`) && run(() => api(`${base}/${x.id}`, { method: 'DELETE' }))}>🗑 Delete</button>
              </div>}
            </article>
          );
        })}
      </div>
    </>
  );
}
