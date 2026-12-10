import React, { useEffect, useRef, useState } from 'react';
import { api, download, parseCsv, money } from '../api.js';
import { useAuth } from '../main.jsx';
import Ic from '../components/Ic.jsx';
import { COLORS } from './Teams.jsx';

export default function Players({ t }) {
  const { user } = useAuth();
  const canManage = user.role !== 'scorer';
  const [list, setList] = useState([]);
  const [cats, setCats] = useState(t.categories);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [f, setF] = useState({ name: '', email: '', gender: '', category_id: '' });
  const [result, setResult] = useState(null);
  const fileRef = useRef();
  const [q, setQ] = useState('');
  const [fc, setFc] = useState('');
  const [fs, setFs] = useState('');
  const [limit, setLimit] = useState(50);
  const base = `/admin/tournaments/${t.id}/players`;

  const load = () => {
    api(base).then(setList).catch((e) => setErr(e.message));
    api(`/admin/tournaments/${t.id}`).then((d) => setCats(d.categories));
  };
  useEffect(() => { load(); }, []);

  const del = async (p) => {
    if (!confirm(`Remove ${p.name}?`)) return;
    try { await api(`${base}/${p.id}`, { method: 'DELETE' }); load(); } catch (e) { setErr(e.message); }
  };
  const add = async (e) => {
    e.preventDefault(); setErr(''); setMsg('');
    try {
      await api(base, { method: 'POST', body: f });
      setMsg(`Added ${f.name}`); setF({ name: '', email: '', gender: f.gender, category_id: f.category_id }); load();
    } catch (e2) { setErr(e2.message); }
  };
  const exportCsv = async () => {
    setErr('');
    try { await download(`${base}/export`, 'players.csv'); } catch (e) { setErr(e.message); }
  };
  const template = () => {
    const blob = new Blob(['name,email,gender,category\r\nJohn Doe,john@example.com,Male,' + (cats[0]?.name || 'Pro') + '\r\n'], { type: 'text/csv' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'players_import_template.csv' });
    a.click(); URL.revokeObjectURL(a.href);
  };
  const onFile = async (e) => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    setErr(''); setMsg(''); setResult(null);
    const rows = parseCsv(await file.text());
    if (rows.length < 2) return setErr('The file has no data rows');
    const head = rows[0].map((h) => h.trim().toLowerCase());
    const idx = (k) => head.indexOf(k);
    if (['name', 'email', 'gender', 'category'].some((k) => idx(k) < 0)) return setErr('Header row must contain: name, email, gender, category');
    const data = rows.slice(1).map((r) => ({ name: r[idx('name')], email: r[idx('email')], gender: r[idx('gender')], category: r[idx('category')] }));
    try { setResult(await api(`${base}/import`, { method: 'POST', body: { rows: data } })); load(); }
    catch (e2) { setErr(e2.message); }
  };

  const count = (st) => list.filter((p) => p.auction_status === st).length;
  const needle = q.trim().toLowerCase();
  const shown = list.filter((p) => (!fc || String(p.category_id) === fc) && (!fs || p.auction_status === fs)
    && (!needle || p.name.toLowerCase().includes(needle) || (p.email || '').toLowerCase().includes(needle)));
  const filtered = !!(needle || fc || fs);
  const total = list.length || 1;
  const pct = (st) => (count(st) / total) * 100;
  const toggleStatus = (k) => { setFs(fs === k ? '' : k); setLimit(50); };
  const hue = (n) => COLORS[[...n].reduce((a, ch) => a + ch.charCodeAt(0), 0) % COLORS.length];

  const tiles = [['pending', 'Pending'], ['sold', 'Sold'], ['unsold', 'Unsold'], ['out', 'Out']];
  const catOn = (id) => fc === String(id);
  return (
    <>
      <div className="pz-head">
        <div>
          <h2>Players <span className="count-pill">{list.length}</span></h2>
          <p>Registered players and their auction status.</p>
        </div>
        <div className="pz-btns">
          <button className="btn" onClick={exportCsv}><Ic>⬇</Ic> Download CSV</button>
          {canManage && <>
            <button className="btn" onClick={() => fileRef.current.click()}><Ic>⬆</Ic> Import CSV</button>
            <input ref={fileRef} type="file" accept=".csv,text/csv" hidden aria-label="Choose a CSV file to import" onChange={onFile} />
            <button className="btn primary" aria-expanded={showAdd} aria-controls="player-form" onClick={() => setShowAdd(!showAdd)}>{showAdd ? <><Ic>✕</Ic> Close</> : <><Ic>＋</Ic> Add player</>}</button>
          </>}
        </div>
      </div>
      {err && <div className="alert error" role="alert">{err}</div>}
      {msg && <div className="alert ok" role="status">{msg}</div>}

      {showAdd && canManage && (
        <form id="player-form" className="card tm-form addteam" onSubmit={add}>
          <div className="at-head"><div><h3>Add a player</h3><p className="muted small">Register a player in this tournament. They join the auction pool.</p></div></div>
          <fieldset className="at-sec">
            <legend><span className="at-n">1</span> Player details</legend>
            <div className="form-grid">
              <label>Name<input required autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
              <label>Email<input type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
              <label>Gender
                <select required value={f.gender} onChange={(e) => setF({ ...f, gender: e.target.value })}>
                  <option value="">Select…</option>
                  <option>Male</option><option>Female</option><option>Other</option>
                </select>
              </label>
              <label>Category
                <select required value={f.category_id} onChange={(e) => setF({ ...f, category_id: e.target.value })}>
                  <option value="">Select…</option>
                  {cats.map((c) => <option key={c.id} value={c.id} disabled={c.registered >= c.max_registrations}>{c.name} ({c.registered}/{c.max_registrations})</option>)}
                </select>
              </label>
            </div>
          </fieldset>
          <div className="at-foot"><button type="button" className="btn" onClick={() => setShowAdd(false)}>Close</button><button className="btn primary"><Ic>＋</Ic> Add player</button></div>
        </form>
      )}

      {result && (
        <div className={'alert ' + (result.failed.length ? '' : 'ok')}>
          <span>Imported <b>{result.added}</b> player(s){result.failed.length ? `, ${result.failed.length} row(s) skipped:` : '.'}
          <ul className="plain">{result.failed.map((x, i) => <li key={i}>Row {x.row}{x.name ? ` (${x.name})` : ''}: {x.error}</li>)}</ul></span>
          <button className="btn small" onClick={() => setResult(null)}>Dismiss</button>
        </div>
      )}
      {canManage && (
        <details className="pl-help">
          <summary>CSV import format</summary>
          <p>Header row <code>name,email,gender,category</code>. Gender: Male, Female or Other. Category must match an existing category name. Category limits and duplicate emails are enforced.
            {' '}<button type="button" className="btn small" onClick={template}>Download template</button></p>
        </details>
      )}

      <div className="pz-tiles" role="group" aria-label="Filter by auction status">
        {tiles.map(([k, label]) => (
          <button key={k} type="button" className={'pz-tile pz-' + k + (fs === k ? ' pz-on' : '')} aria-pressed={fs === k} onClick={() => toggleStatus(k)}>
            <span>{label}</span><b>{count(k)}</b>
          </button>
        ))}
      </div>
      <div className="pz-stack" role="img" aria-label={`Auction progress: ${count('sold')} sold, ${count('unsold')} unsold, ${count('out')} out, ${count('pending')} pending`}>
        <i className="pz-s" style={{ width: pct('sold') + '%' }} /><i className="pz-u" style={{ width: pct('unsold') + '%' }} /><i className="pz-o" style={{ width: pct('out') + '%' }} />
      </div>

      <div className="pz-toolbar">
        <label className="pz-search"><span className="sr-only">Search players</span>
          <input type="search" placeholder="Search by name or email" value={q} onChange={(e) => { setQ(e.target.value); setLimit(50); }} /></label>
        <div className="pz-cats" role="group" aria-label="Filter by category">
          <button type="button" className={'pz-cat' + (!fc ? ' pz-on' : '')} aria-pressed={!fc} onClick={() => { setFc(''); setLimit(50); }}>All players<small>{list.length} total</small></button>
          {cats.map((c) => (
            <button key={c.id} type="button" className={'pz-cat' + (catOn(c.id) ? ' pz-on' : '') + (c.registered >= c.max_registrations ? ' pz-full' : '')} aria-pressed={catOn(c.id)} onClick={() => { setFc(catOn(c.id) ? '' : String(c.id)); setLimit(50); }}>
              {c.name.toLowerCase() === 'captain' && '🧢 '}{c.name}<small>{c.registered} / {c.max_registrations}</small>
              <span className="pz-m" aria-hidden="true"><i style={{ width: Math.min(100, (c.registered / (c.max_registrations || 1)) * 100) + '%' }} /></span>
            </button>
          ))}
          <span className="pz-found" role="status">{filtered ? <>Showing {shown.length} of {list.length} · <button type="button" className="pz-link" onClick={() => { setQ(''); setFc(''); setFs(''); }}>Clear filters</button></> : ''}</span>
        </div>
      </div>

      <div className="pz-table">
        <table>
          <caption className="sr-only">Registered players and their auction status</caption>
          <thead><tr><th scope="col">Player</th><th scope="col">Category</th><th scope="col">Gender</th><th scope="col">Status</th><th scope="col">Team</th><th scope="col" className="pz-num">Price</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>
            {shown.slice(0, limit).map((p) => (
              <tr key={p.id}>
                <td><div className="pz-who"><span className="pz-av" aria-hidden="true" style={{ background: hue(p.name) }}>{p.name[0].toUpperCase()}</span><div><b title={p.name}>{p.name}</b><small title={p.email}>{p.email}</small></div></div></td>
                <td><span className={'pz-tag' + (p.category_name && p.category_name.toLowerCase() === 'captain' ? ' pz-cap' : '')}>{p.category_name && p.category_name.toLowerCase() === 'captain' && '🧢 '}{p.category_name}</span></td>
                <td>{p.gender === 'Male' ? '♂ Male' : p.gender === 'Female' ? '♀ Female' : p.gender || '—'}</td>
                <td><span className={'pz-st pz-' + p.auction_status}>{p.auction_status}</span></td>
                <td>{p.team_name ? <><span className="pz-dot" style={{ background: hue(p.team_name) }} />{p.team_name}</> : '—'}</td>
                <td className="pz-num">{p.sold_price != null ? money(p.sold_price) : '—'}</td>
                <td className="pz-act">{canManage && p.auction_status !== 'sold' && <button className="pz-rm" title="Remove player" aria-label={`Remove player ${p.name}`} onClick={() => del(p)}><Ic>🗑</Ic></button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <ul className="pz-cards" aria-label="Players">
          {shown.slice(0, limit).map((p) => (
            <li key={p.id} className="pz-pc">
              <span className="pz-av" aria-hidden="true" style={{ background: hue(p.name) }}>{p.name[0].toUpperCase()}</span>
              <div className="pz-who"><div><b>{p.name}</b><small>{p.email}</small></div></div>
              <span className={'pz-st pz-' + p.auction_status}>{p.auction_status}</span>
              <div className="pz-meta">{[p.category_name, p.gender, p.team_name, p.sold_price != null ? money(p.sold_price) : null].filter(Boolean).join(' · ')}
                {canManage && p.auction_status !== 'sold' && <button className="pz-rm" aria-label={`Remove player ${p.name}`} onClick={() => del(p)}><Ic>🗑</Ic></button>}</div>
            </li>
          ))}
        </ul>
        {!shown.length && (
          <div className="pz-empty">
            <div aria-hidden="true">🏸</div>
            <h3>{filtered ? 'No players match your search or filters' : 'No players yet'}</h3>
            <p>{filtered ? 'Try a different search or clear the filters.' : 'Players appear here once they register — or add them yourself.'}</p>
            {filtered ? <button type="button" className="btn" onClick={() => { setQ(''); setFc(''); setFs(''); }}>Clear filters</button>
              : canManage && <div className="pz-btns"><button type="button" className="btn primary" onClick={() => setShowAdd(true)}><Ic>＋</Ic> Add player</button><button type="button" className="btn" onClick={() => fileRef.current.click()}><Ic>⬆</Ic> Import CSV</button></div>}
          </div>
        )}
      </div>
      {shown.length > limit && <div className="center" style={{ marginTop: 12 }}><button className="btn" onClick={() => setLimit(limit + 50)}>Show more ({shown.length - limit} left)</button></div>}
    </>
  );
}
