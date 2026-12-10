import React, { useEffect, useState } from 'react';
import { api, usePageTitle } from '../api.js';
import Ic from '../components/Ic.jsx';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../main.jsx';

const EMPTY = { name: '', username: '', email: '', password: '' };

// Shared account manager. kind="admin" (super admin only) or kind="scorer" (admins + super admin).
export default function Accounts({ kind }) {
  const { user, login } = useAuth();
  const nav = useNavigate();
  const isAdmins = kind === 'admin';
  const isSuper = user.role === 'super_admin';
  const label = isAdmins ? 'admin' : 'scorer';
  const url = isAdmins ? '/admin/admins' : '/admin/scorers';
  usePageTitle(isAdmins ? 'Admins' : 'Scorers');
  const [list, setList] = useState(null);
  const [f, setF] = useState(EMPTY);
  const [show, setShow] = useState(false);
  const [edit, setEdit] = useState(null); // { id, name, username, email, password }
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const load = () => api(url).then(setList).catch((e) => { setErr(e.message); setList([]); });
  useEffect(() => { load(); }, [kind]);
  const run = async (fn, ok) => {
    setErr(''); setMsg('');
    try { await fn(); if (ok) setMsg(ok); await load(); return true; } catch (e) { setErr(e.message); return false; }
  };
  const add = async (e) => {
    e.preventDefault();
    if (await run(() => api(url, { method: 'POST', body: f }), `${label[0].toUpperCase() + label.slice(1)} added.`)) { setF(EMPTY); setShow(false); }
  };
  const save = async (e) => {
    e.preventDefault();
    const body = { name: edit.name, username: edit.username, email: edit.email };
    if (edit.password) body.password = edit.password;
    if (await run(() => api(`${url}/${edit.id}`, { method: 'PUT', body }), 'Changes saved.')) setEdit(null);
  };
  const toggle = (u) => run(() => api(`${url}/${u.id}`, { method: 'PUT', body: { disabled: !u.disabled } }), u.disabled ? `${u.name} enabled.` : `${u.name} disabled — they are signed out immediately.`);
  const unlock = (u) => run(() => api(`${url}/${u.id}/unlock`, { method: 'POST' }), `${u.name} unlocked.`);
  const viewAs = async (u) => {
    setErr(''); setMsg('');
    try { const d = await api(`${url}/${u.id}/impersonate`, { method: 'POST' }); login(d.token, d.user); nav('/dashboard'); }
    catch (e) { setErr(e.message); }
  };
  const del = (u) => confirm(`Delete ${label} "${u.name}"?${isAdmins ? ' Their scorers are deleted too.' : ''} This cannot be undone.`) && run(() => api(`${url}/${u.id}`, { method: 'DELETE' }), `${u.name} deleted.`);
  const field = (st, setSt, k, text, props = {}) => <label>{text}<input value={st[k]} onChange={(e) => setSt({ ...st, [k]: e.target.value })} {...props} /></label>;
  const cols = isAdmins ? 8 : 4;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{isAdmins ? 'Admins' : 'Scorers'}</h1>
          <p>{isAdmins
            ? 'Admins who registered themselves and admins you added. Both work the same: each manages only their own tournaments.'
            : isSuper
              ? 'Scorers you added. They can start matches and enter live scores — nothing else — and only in the tournaments you created. Each admin manages their own scorers.'
              : 'Scorers can start matches and enter live scores for your tournaments — everything else is read-only for them.'}</p>
        </div>
        <button className="btn primary" aria-expanded={show} aria-controls="acct-form" onClick={() => { setShow(!show); setEdit(null); }}>{show ? <><Ic>✕</Ic> Cancel</> : <><Ic>＋</Ic> Add {label}</>}</button>
      </div>
      {err && <div className="alert error" role="alert">{err}</div>}
      {msg && <div className="alert ok" role="status">{msg}</div>}

      {show && (
        <form id="acct-form" className="card panel" onSubmit={add}>
          <div className="card-title"><h2 className="h3">Add {isAdmins ? 'an' : 'a'} {label}</h2></div>
          <div className="grid2">
            {field(f, setF, 'name', 'Name', { required: true, autoFocus: true, maxLength: 80 })}
            {field(f, setF, 'username', 'Username', { required: true, minLength: 3, maxLength: 30, pattern: '[A-Za-z0-9._\\-]+', title: 'Letters, numbers, dot, underscore or hyphen', autoComplete: 'off' })}
            {field(f, setF, 'email', 'Email', { type: 'email', required: true, autoComplete: 'off' })}
            {field(f, setF, 'password', 'Password (min 8 characters)', { type: 'password', required: true, minLength: 8, autoComplete: 'new-password' })}
          </div>
          <button className="btn primary">Add {label}</button>
        </form>
      )}

      {edit && (
        <form className="card panel" onSubmit={save} aria-label={`Edit ${label}`}>
          <div className="card-title"><h2 className="h3">Edit {label}</h2></div>
          <div className="grid2">
            {field(edit, setEdit, 'name', 'Name', { required: true, autoFocus: true, maxLength: 80 })}
            {field(edit, setEdit, 'username', 'Username', { required: true, minLength: 3, maxLength: 30, pattern: '[A-Za-z0-9._\\-]+', autoComplete: 'off' })}
            {field(edit, setEdit, 'email', 'Email', { type: 'email', required: true, autoComplete: 'off' })}
            {field(edit, setEdit, 'password', 'New password (leave blank to keep)', { type: 'password', minLength: 8, autoComplete: 'new-password' })}
          </div>
          <div className="row"><button className="btn primary">Save changes</button><button type="button" className="btn" onClick={() => setEdit(null)}>Cancel</button></div>
        </form>
      )}

      <div className="table-wrap" tabIndex={0} role="region" aria-label={isAdmins ? 'Admins' : 'Scorers'}>
        <table className="table-cards acct-table">
          <caption className="sr-only">{isAdmins ? 'Admins' : 'Scorers'}</caption>
          <thead><tr>
            <th scope="col">Name</th><th scope="col">Email</th>
            {isAdmins && <th scope="col">Source</th>}
            {isAdmins && <><th scope="col" className="num">Tournaments</th><th scope="col" className="num">Scorers</th></>}
            <th scope="col">Status</th><th scope="col"><span className="sr-only">Actions</span></th>
          </tr></thead>
          <tbody>
            {(list || []).map((u) => (
              <tr key={u.id}>
                <td className="name" data-label="Name">{u.name}<small className="un">@{u.username}</small></td>
                <td className="em" data-label="Email" title={u.email || ''}>{u.email || '—'}</td>
                {isAdmins && <td data-label="Source"><span className={'pill ' + (u.source === 'self' ? 'blue' : 'green')}>{u.source === 'self' ? 'Self-registered' : 'Added by you'}</span></td>}
                {isAdmins && <><td className="num" data-label="Tournaments">{u.tournament_count}</td><td className="num" data-label="Scorers">{u.scorer_count}</td></>}
                <td data-label="Status"><span className={'pill ' + (u.disabled || u.locked ? 'light' : 'open')}>{u.disabled ? 'Disabled' : u.locked ? 'Locked' : 'Active'}</span></td>
                <td className="act" data-label="Actions">
                  <div className="actions">
                    {isAdmins && <button className="btn small primary" disabled={u.disabled} title={u.disabled ? 'Enable the account first' : ''} aria-label={`Log in as ${u.name}`} onClick={() => viewAs(u)}><Ic>👁</Ic> Log in as</button>}
                    <button className="btn small" aria-label={`Edit ${u.name}`} onClick={() => { setEdit({ id: u.id, name: u.name, username: u.username, email: u.email || '', password: '' }); setShow(false); }}>Edit</button>
                    {u.locked && <button className="btn small primary" aria-label={`Unlock ${u.name}`} onClick={() => unlock(u)}><Ic>🔓</Ic> Unlock</button>}
                    <button className="btn small" aria-label={`${u.disabled ? 'Enable' : 'Disable'} ${u.name}`} onClick={() => toggle(u)}>{u.disabled ? 'Enable' : 'Disable'}</button>
                    <button className="btn small danger" aria-label={`Delete ${u.name}`} title={`Delete ${label}`} onClick={() => del(u)}><Ic>🗑</Ic></button>
                  </div>
                </td>
              </tr>
            ))}
            {list && !list.length && <tr><td colSpan={cols} className="muted">{isAdmins ? 'No admins yet. Admins who sign up from the home page appear here.' : 'No scorers yet. Add one so someone can enter live scores.'}</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
