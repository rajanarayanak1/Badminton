import React, { useEffect, useMemo, useState } from 'react';
import { api, usePageTitle } from '../api.js';
import Ic from '../components/Ic.jsx';
import Modal from '../components/Modal.jsx';
import ActionMenu from '../components/ActionMenu.jsx';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../main.jsx';

const EMPTY = { name: '', username: '', email: '', password: '' };
const FILTERS = [['all', 'All'], ['active', 'Active'], ['disabled', 'Disabled'], ['locked', 'Locked']];
const statusOf = (u) => (u.disabled ? 'disabled' : u.locked ? 'locked' : 'active');
const STATUS_TEXT = { active: 'Active', disabled: 'Disabled', locked: 'Locked' };
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

// Shared account manager. kind="admin" (super admin only) or kind="scorer" (admins + super admin).
export default function Accounts({ kind }) {
  const { user, login } = useAuth();
  const nav = useNavigate();
  const isAdmins = kind === 'admin';
  const isSuper = user.role === 'super_admin';
  const label = isAdmins ? 'admin' : 'scorer';
  const Label = label[0].toUpperCase() + label.slice(1);
  const url = isAdmins ? '/admin/admins' : '/admin/scorers';
  usePageTitle(isAdmins ? 'Admins' : 'Scorers');
  const [list, setList] = useState(null);
  const [form, setForm] = useState(null);   // null | { id?: number, ...fields } — add (no id) or edit
  const [ask, setAsk] = useState(null);     // delete confirmation
  const [q, setQ] = useState('');
  const [flt, setFlt] = useState('all');
  const [sort, setSort] = useState({ key: 'name', dir: 1 });
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [ferr, setFerr] = useState('');
  const load = () => api(url).then(setList).catch((e) => { setErr(e.message); setList([]); });
  useEffect(() => { load(); }, [kind]);
  const run = async (fn, ok) => {
    setErr(''); setMsg('');
    try { await fn(); if (ok) setMsg(ok); await load(); return true; } catch (e) { setErr(e.message); return false; }
  };
  const submit = async (e) => {
    e.preventDefault(); setFerr('');
    const editing = !!form.id;
    const body = { name: form.name, username: form.username, email: form.email };
    if (!editing || form.password) body.password = form.password;
    try {
      await api(editing ? `${url}/${form.id}` : url, { method: editing ? 'PUT' : 'POST', body });
      setMsg(editing ? 'Changes saved.' : `${Label} added.`); setForm(null); await load();
    } catch (x) { setFerr(x.message); }
  };
  const toggle = (u) => run(() => api(`${url}/${u.id}`, { method: 'PUT', body: { disabled: !u.disabled } }), u.disabled ? `${u.name} enabled.` : `${u.name} disabled — they are signed out immediately.`);
  const unlock = (u) => run(() => api(`${url}/${u.id}/unlock`, { method: 'POST' }), `${u.name} unlocked.`);
  const viewAs = async (u) => {
    setErr(''); setMsg('');
    try { const d = await api(`${url}/${u.id}/impersonate`, { method: 'POST' }); login(d.token, d.user); nav('/dashboard'); }
    catch (e) { setErr(e.message); }
  };
  const del = async () => { const u = ask; setAsk(null); await run(() => api(`${url}/${u.id}`, { method: 'DELETE' }), `${u.name} deleted.`); };
  const openForm = (u) => { setFerr(''); setForm(u ? { id: u.id, name: u.name, username: u.username, email: u.email || '', password: '' } : { ...EMPTY }); };
  const field = (k, text, props = {}) => <label>{text}<input value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} {...props} /></label>;

  const all = list || [];
  const counts = useMemo(() => ({
    all: all.length, active: all.filter((u) => statusOf(u) === 'active').length,
    disabled: all.filter((u) => u.disabled).length, locked: all.filter((u) => !u.disabled && u.locked).length,
  }), [list]);
  const KEYS = {
    name: (u) => (u.name || '').toLowerCase(), email: (u) => (u.email || '').toLowerCase(), source: (u) => u.source || '',
    tournaments: (u) => u.tournament_count || 0, scorers: (u) => u.scorer_count || 0, joined: (u) => u.created_at || '', status: (u) => statusOf(u),
  };
  const filtered = all.filter((u) => (flt === 'all' || statusOf(u) === flt) &&
    (!q.trim() || [u.name, u.username, u.email].some((x) => (x || '').toLowerCase().includes(q.trim().toLowerCase()))));
  const sorted = [...filtered].sort((a, b) => { const x = KEYS[sort.key](a), y = KEYS[sort.key](b); return (x < y ? -1 : x > y ? 1 : 0) * sort.dir || a.id - b.id; });
  const pages = Math.max(1, Math.ceil(sorted.length / size));
  const cur = Math.min(page, pages);
  const shown = sorted.slice((cur - 1) * size, cur * size);
  const setSortKey = (k) => { setSort((o) => (o.key === k ? { key: k, dir: -o.dir } : { key: k, dir: 1 })); setPage(1); };
  const pageNums = () => { const set = new Set([1, pages, cur - 1, cur, cur + 1].filter((n) => n >= 1 && n <= pages)); const a = [...set].sort((x, y) => x - y); const out = []; a.forEach((n, i) => { if (i && n - a[i - 1] > 1) out.push('…' + n); out.push(n); }); return out; };
  const Th = ({ k, children, num }) => (
    <th scope="col" className={num ? 'num' : ''} aria-sort={sort.key === k ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="ac-sort" onClick={() => setSortKey(k)}>{children}<span aria-hidden="true">{sort.key === k ? (sort.dir === 1 ? '▲' : '▼') : '↕'}</span></button>
    </th>
  );
  const tournaments = all.reduce((a, u) => a + (u.tournament_count || 0), 0);
  const scorers = all.reduce((a, u) => a + (u.scorer_count || 0), 0);
  const tiles = isAdmins
    ? [['🛡️', counts.all, 'Admins'], ['✅', counts.active, 'Active'], ['🏆', tournaments, 'Tournaments'], ['📋', scorers, 'Scorers']]
    : [['📋', counts.all, 'Scorers'], ['✅', counts.active, 'Active'], ['🚫', counts.disabled, 'Disabled'], ['🔒', counts.locked, 'Locked']];

  return (
    <>
      <div className="ac-head">
        <div>
          <h1>{isAdmins ? 'Admins' : 'Scorers'} <span className="count-pill">{counts.all}</span></h1>
          <p>{isAdmins
            ? 'Admins who registered themselves and admins you added. Both work the same: each manages only their own tournaments.'
            : isSuper
              ? 'Scorers you added. They can start matches and enter live scores — nothing else — and only in the tournaments you created. Each admin manages their own scorers.'
              : 'Scorers can start matches and enter live scores for your tournaments — everything else is read-only for them.'}</p>
        </div>
        <button type="button" className="btn primary" onClick={() => openForm(null)}><Ic>＋</Ic> Add {label}</button>
      </div>
      {err && <div className="alert error" role="alert">{err}</div>}
      {msg && <div className="alert ok" role="status">{msg}</div>}

      <div className="ac-sum">
        {tiles.map(([i, v, l]) => <div className="ac-stat" key={l}><i aria-hidden="true">{i}</i><div><b>{v}</b><span>{l}</span></div></div>)}
      </div>

      {all.length > 0 && (
        <div className="ac-tools">
          <label className="ac-search"><span className="sr-only">Search {label}s</span>
            <input type="search" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder={`Search by name, username or email`} />
          </label>
          <div className="ac-seg" role="group" aria-label="Filter by status">
            {FILTERS.map(([k, t]) => <button key={k} type="button" aria-pressed={flt === k} className={flt === k ? 'on' : ''} onClick={() => { setFlt(k); setPage(1); }}>{t} <span>{counts[k]}</span></button>)}
          </div>
        </div>
      )}

      {list === null && <p className="muted" role="status">Loading…</p>}
      {list && !all.length && (
        <div className="ac-empty">
          <div aria-hidden="true">{isAdmins ? '🛡️' : '📋'}</div>
          <b>No {label}s yet</b>
          <p>{isAdmins ? 'Admins who sign up from the home page appear here, or add one yourself.' : 'Add one so someone can enter live scores.'}</p>
          <button type="button" className="btn primary" onClick={() => openForm(null)}><Ic>＋</Ic> Add {label}</button>
        </div>
      )}
      {all.length > 0 && !filtered.length && <div className="ac-empty"><b>No {label}s match</b><p>Try a different search or filter.</p><button type="button" className="btn" onClick={() => { setQ(''); setFlt('all'); setPage(1); }}>Clear filters</button></div>}

      {filtered.length > 0 && (
        <div className="ac-tablecard">
          <table className="ac-table">
            <caption className="sr-only">{isAdmins ? 'Admins' : 'Scorers'}, page {cur} of {pages}</caption>
            <thead><tr>
              <Th k="name">Name</Th><Th k="email">Email</Th>
              {isAdmins && <><Th k="tournaments" num>Tournaments</Th><Th k="scorers" num>Scorers</Th></>}
              <Th k="status">Status</Th>
              <th scope="col"><span className="sr-only">Actions</span></th>
            </tr></thead>
            <tbody>
              {shown.map((u) => {
                const st = statusOf(u);
                return (
                  <tr key={u.id} className={st}>
                    <td data-label="Name"><div className="ac-who"><span className="ac-av" aria-hidden="true">{(u.name || '?')[0].toUpperCase()}</span><div><b>{u.name}</b><span className="ac-un">@{u.username}</span></div></div></td>
                    <td data-label="Email" className="ac-em">{u.email || '—'}{isAdmins && <span className="ac-src">{u.source === 'self' ? 'Self-registered' : 'Added by you'}</span>}</td>
                    {isAdmins && <><td className="num" data-label="Tournaments">{u.tournament_count}</td><td className="num" data-label="Scorers">{u.scorer_count}</td></>}
                    <td data-label="Status"><span className={'ac-st ' + st}>{STATUS_TEXT[st]}</span></td>
                    <td className="ac-act" data-label="Actions">
                      <div className="ac-btns">
                        {isAdmins && <button type="button" className="btn small primary" disabled={u.disabled} title={u.disabled ? 'Enable the account first' : ''} aria-label={`Log in as ${u.name}`} onClick={() => viewAs(u)}><Ic>👁</Ic> Log in as</button>}
                        <button type="button" className="btn small" aria-label={`Edit ${u.name}`} onClick={() => openForm(u)}><Ic>✏️</Ic> Edit</button>
                        <ActionMenu label={`More actions for ${u.name}`}>
                          {u.locked && <button role="menuitem" type="button" onClick={() => unlock(u)}><span aria-hidden="true">🔓</span> Unlock account</button>}
                          <button role="menuitem" type="button" onClick={() => toggle(u)}><span aria-hidden="true">{u.disabled ? '✅' : '🚫'}</span> {u.disabled ? 'Enable account' : 'Disable account'}</button>
                          <button role="menuitem" type="button" className="d" onClick={() => setAsk(u)}><span aria-hidden="true">🗑</span> Delete {label}</button>
                        </ActionMenu>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <nav className="ac-pager" aria-label="Pagination">
            <span className="ac-range" role="status">Showing <b>{(cur - 1) * size + 1}–{Math.min(cur * size, sorted.length)}</b> of <b>{sorted.length}</b></span>
            <label className="ac-size">Rows per page
              <select value={size} onChange={(e) => { setSize(Number(e.target.value)); setPage(1); }}>{[10, 25, 50].map((n) => <option key={n} value={n}>{n}</option>)}</select>
            </label>
            <div className="ac-pages">
              <button type="button" className="btn small" disabled={cur <= 1} onClick={() => setPage(cur - 1)} aria-label="Previous page">‹ Prev</button>
              {pageNums().map((n) => (typeof n === 'string'
                ? <span key={n} className="ac-gap" aria-hidden="true">…</span>
                : <button key={n} type="button" className={'btn small ac-pg' + (n === cur ? ' on' : '')} aria-current={n === cur ? 'page' : undefined} aria-label={`Page ${n}`} onClick={() => setPage(n)}>{n}</button>))}
              <button type="button" className="btn small" disabled={cur >= pages} onClick={() => setPage(cur + 1)} aria-label="Next page">Next ›</button>
            </div>
          </nav>
        </div>
      )}

      {form && (
        <Modal title={form.id ? `Edit ${label}` : `Add ${isAdmins ? 'an' : 'a'} ${label}`} onClose={() => setForm(null)}>
          <form onSubmit={submit} className="ac-form" aria-label={form.id ? `Edit ${label}` : `Add ${label}`}>
            {ferr && <div className="alert error" role="alert">{ferr}</div>}
            <fieldset className="ac-sec"><legend>Profile</legend>
              <div className="ac-g2">
                {field('name', 'Name', { required: true, autoFocus: true, maxLength: 80 })}
                {field('email', 'Email', { type: 'email', required: true, autoComplete: 'off' })}
              </div>
            </fieldset>
            <fieldset className="ac-sec"><legend>Sign-in</legend>
              <div className="ac-g2">
                {field('username', 'Username', { required: true, minLength: 3, maxLength: 30, pattern: '[A-Za-z0-9._\\-]+', title: 'Letters, numbers, dot, underscore or hyphen', autoComplete: 'off' })}
                {field('password', form.id ? 'New password (leave blank to keep)' : 'Password (min 8 characters)', { type: 'password', required: !form.id, minLength: 8, autoComplete: 'new-password' })}
              </div>
            </fieldset>
            <div className="modal-foot sc-foot">
              <button type="button" className="btn" onClick={() => setForm(null)}>Cancel</button>
              <button className="btn primary">{form.id ? 'Save changes' : `Add ${label}`}</button>
            </div>
          </form>
        </Modal>
      )}
      {ask && (
        <Modal title={`Delete ${label}?`} onClose={() => setAsk(null)}>
          <p><b>{ask.name}</b> (@{ask.username}) will be deleted.{isAdmins ? ' Their scorers are deleted too.' : ''} This cannot be undone.</p>
          <div className="modal-foot sc-foot">
            <button type="button" className="btn" onClick={() => setAsk(null)}>Cancel</button>
            <button type="button" className="btn danger" autoFocus onClick={del}>Delete {label}</button>
          </div>
        </Modal>
      )}
    </>
  );
}
