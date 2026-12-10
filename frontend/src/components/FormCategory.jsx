import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import Ic from './Ic.jsx';
import Bar from './Bar.jsx';

// "Edit Categories" pop-up for adding, editing and deleting a tournament's categories.
export default function FormCategory({ t, reload, onClose }) {
  const [f, setF] = useState({ name: '', max_registrations: 16 });
  const [edit, setEdit] = useState(null);
  const [err, setErr] = useState('');
  const box = useRef(null);
  const base = `/admin/tournaments/${t.id}/categories`;
  const run = async (fn) => { setErr(''); try { await fn(); await reload(); } catch (e) { setErr(e.message); } };

  // modal behaviour: focus inside, Tab trapped, Esc closes, background scroll locked, focus restored by the opener
  useEffect(() => {
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    box.current?.querySelector('input')?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
      if (e.key !== 'Tab') return;
      const els = [...box.current.querySelectorAll('button:not(:disabled),input,[href],[tabindex="0"]')].filter((x) => x.offsetParent !== null);
      if (!els.length) return;
      const first = els[0], last = els[els.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = prev; document.removeEventListener('keydown', onKey); };
  }, [onClose]);

  return (
    <div className="modal-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="fc-title" ref={box}>
        <div className="modal-head">
          <h2 id="fc-title">Edit Categories</h2>
          <button type="button" className="btn small modal-x" onClick={onClose} aria-label="Close"><Ic>✕</Ic></button>
        </div>
        <p className="muted small" style={{ marginBottom: 12 }}>Add or edit the categories players can register for, and how many places each one has.</p>
        {err && <div className="alert error" role="alert">{err}</div>}
        <form className="card panel row" onSubmit={(e) => { e.preventDefault(); run(async () => { await api(base, { method: 'POST', body: f }); setF({ name: '', max_registrations: 16 }); }); }}>
          <label style={{ flex: 1, minWidth: 160 }}>New category<input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Veterans" /></label>
          <label>Max registrations<input type="number" min="0" required style={{ width: 130 }} value={f.max_registrations} onChange={(e) => setF({ ...f, max_registrations: e.target.value })} /></label>
          <button className="btn primary"><Ic>＋</Ic> Add category</button>
        </form>
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Categories table">
          <table>
            <caption className="sr-only">Categories and registration limits</caption>
            <thead><tr><th scope="col">Category</th><th scope="col" style={{ width: '34%' }}>Filled</th><th scope="col">Max</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {t.categories.map((c) => {
                const pct = c.max_registrations ? Math.min(100, (c.registered / c.max_registrations) * 100) : 100;
                const full = c.registered >= c.max_registrations;
                return edit && edit.id === c.id ? (
                  <tr key={c.id}>
                    <td><input aria-label="Category name" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></td>
                    <td>{c.registered} registered</td>
                    <td><input type="number" min="0" aria-label="Max registrations" style={{ width: 90 }} value={edit.max_registrations} onChange={(e) => setEdit({ ...edit, max_registrations: e.target.value })} /></td>
                    <td></td>
                    <td><div className="actions">
                      <button className="btn small primary" onClick={() => run(async () => { await api(`${base}/${c.id}`, { method: 'PUT', body: edit }); setEdit(null); })}>Save</button>
                      <button className="btn small" onClick={() => setEdit(null)}>Cancel</button>
                    </div></td>
                  </tr>
                ) : (
                  <tr key={c.id}>
                    <td className="name">{c.name}</td>
                    <td><div className="bar-cell"><Bar pct={pct} label={`${c.name} registrations`} className={full ? 'full' : pct >= 75 ? 'warn' : ''} style={{ flex: 1 }} /><span>{c.registered}/{c.max_registrations}</span></div></td>
                    <td>{c.max_registrations}</td>
                    <td><span className={'pill ' + (full ? 'red' : 'green')}>{full ? 'Full' : 'Open'}</span></td>
                    <td><div className="actions">
                      <button className="btn small" aria-label={`Edit category ${c.name}`} onClick={() => setEdit({ ...c })}>Edit</button>
                      <button className="btn small danger" aria-label={`Delete category ${c.name}`} onClick={() => confirm('Delete category?') && run(() => api(`${base}/${c.id}`, { method: 'DELETE' }))}>Delete</button>
                    </div></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="modal-foot"><button type="button" className="btn primary" onClick={onClose}>Done</button></div>
      </div>
    </div>
  );
}
