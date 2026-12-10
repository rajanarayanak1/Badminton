import React, { useId, useState } from 'react';
import Modal from './Modal.jsx';
import Ic from './Ic.jsx';
import { api } from '../api.js';

const SETS = { lower: 'abcdefghijkmnopqrstuvwxyz', upper: 'ABCDEFGHJKLMNPQRSTUVWXYZ', digits: '23456789', symbols: '!@#$%^&*?-_+=' };
const FULL = { lower: 'abcdefghijklmnopqrstuvwxyz', upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', digits: '0123456789', symbols: SETS.symbols };
// pattern tokens: a = lowercase, A = uppercase, 9 = digit, # = symbol, anything else is kept as typed
const TOKEN = { a: 'lower', A: 'upper', 9: 'digits', '#': 'symbols' };

const rnd = (n) => { const b = new Uint32Array(1); const lim = 4294967296 - (4294967296 % n); let x; do { crypto.getRandomValues(b); x = b[0]; } while (x >= lim); return x % n; };
const pick = (str) => str[rnd(str.length)];

// Returns a password or throws an Error with a readable message.
export function generatePassword({ mode, length, sets, pattern, easy }) {
  const pool = easy ? SETS : FULL;
  if (mode === 'pattern') {
    const out = [...pattern].map((ch) => (TOKEN[ch] ? pick(pool[TOKEN[ch]]) : ch)).join('');
    if (out.length < 8) throw new Error('The pattern must produce at least 8 characters.');
    if (out.length > 128) throw new Error('The pattern is too long (max 128).');
    return out;
  }
  const on = Object.keys(sets).filter((k) => sets[k]);
  if (!on.length) throw new Error('Choose at least one kind of character.');
  const n = Number(length);
  if (!Number.isInteger(n) || n < 8 || n > 128) throw new Error('Length must be between 8 and 128.');
  const chars = on.map((k) => pick(pool[k])); // one of each chosen kind, so the rule is always met
  const all = on.map((k) => pool[k]).join('');
  while (chars.length < n) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i--) { const j = rnd(i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; }
  return chars.join('');
}

export default function ChangePassword({ onClose }) {
  const id = useId();
  const [f, setF] = useState({ current: '', password: '', confirm: '' });
  const [show, setShow] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [gen, setGen] = useState(false);
  const [g, setG] = useState({ mode: 'length', length: 14, sets: { lower: true, upper: true, digits: true, symbols: false }, pattern: 'Aaaa-9999-aaaa#', easy: true });
  const [copied, setCopied] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const make = () => {
    setErr(''); setCopied(false);
    try { const pw = generatePassword(g); setF((x) => ({ ...x, password: pw, confirm: pw })); setShow(true); }
    catch (e) { setErr(e.message); }
  };
  const copy = async () => { try { await navigator.clipboard.writeText(f.password); setCopied(true); } catch { setErr('Copy is not available in this browser — select the password and copy it manually.'); } };
  const submit = async (e) => {
    e.preventDefault(); setErr('');
    if (f.password.length < 8) return setErr('New password must be at least 8 characters.');
    if (f.password !== f.confirm) return setErr('New password and confirmation do not match.');
    setBusy(true);
    try { await api('/auth/change-password', { method: 'POST', body: { current: f.current, password: f.password } }); setDone(true); }
    catch (e2) { setErr(e2.message); }
    setBusy(false);
  };
  const type = show ? 'text' : 'password';

  return (
    <Modal title="Change password" onClose={onClose}>
      {done ? (
        <div className="modal-body">
          <div className="alert ok" role="status">Your password has been changed. Use it the next time you sign in.</div>
          <div className="modal-foot"><button type="button" className="btn primary" onClick={onClose}>Close</button></div>
        </div>
      ) : (
        <form className="modal-body" onSubmit={submit}>
          {err && <div className="alert error" role="alert">{err}</div>}
          <label>Current password<input type="password" autoComplete="current-password" required autoFocus value={f.current} onChange={set('current')} /></label>
          <label>New password<input type={type} autoComplete="new-password" required minLength={8} value={f.password} onChange={set('password')} /></label>
          <label>Confirm new password<input type={type} autoComplete="new-password" required minLength={8} value={f.confirm} onChange={set('confirm')} /></label>
          <div className="pw-tools">
            <label className="check"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show passwords</label>
            <button type="button" className="btn small" aria-expanded={gen} aria-controls={id + '-gen'} onClick={() => setGen(!gen)}><Ic>🎲</Ic> Generate password</button>
          </div>
          {gen && (
            <fieldset className="pw-gen" id={id + '-gen'}>
              <legend>Password generator</legend>
              <div className="pw-modes" role="radiogroup" aria-label="Generator mode">
                <label className="check"><input type="radio" name={id + 'm'} checked={g.mode === 'length'} onChange={() => setG({ ...g, mode: 'length' })} /> Length &amp; characters</label>
                <label className="check"><input type="radio" name={id + 'm'} checked={g.mode === 'pattern'} onChange={() => setG({ ...g, mode: 'pattern' })} /> Custom pattern</label>
              </div>
              {g.mode === 'length' ? (
                <>
                  <label>Length (8–128)<input type="number" min="8" max="128" value={g.length} onChange={(e) => setG({ ...g, length: e.target.value })} /></label>
                  <div className="pw-sets">
                    {[['lower', 'Lowercase a–z'], ['upper', 'Uppercase A–Z'], ['digits', 'Digits 0–9'], ['symbols', 'Symbols !@#$']].map(([k, t]) => (
                      <label className="check" key={k}><input type="checkbox" checked={g.sets[k]} onChange={(e) => setG({ ...g, sets: { ...g.sets, [k]: e.target.checked } })} /> {t}</label>
                    ))}
                  </div>
                </>
              ) : (
                <>
                  <label>Pattern<input value={g.pattern} maxLength={128} spellCheck="false" autoComplete="off" onChange={(e) => setG({ ...g, pattern: e.target.value })} /></label>
                  <p className="muted small"><code>a</code> lowercase · <code>A</code> uppercase · <code>9</code> digit · <code>#</code> symbol · any other character stays as typed. Example <code>Aaaa-9999-aaaa#</code> → <code>Kfmp-4827-wqzd!</code></p>
                </>
              )}
              <label className="check"><input type="checkbox" checked={g.easy} onChange={(e) => setG({ ...g, easy: e.target.checked })} /> Avoid look-alike characters (0/O, 1/l/I)</label>
              <div className="row">
                <button type="button" className="btn small primary" onClick={make}>Generate &amp; fill</button>
                {f.password && <button type="button" className="btn small" onClick={copy}>{copied ? 'Copied ✓' : 'Copy'}</button>}
              </div>
              <div className="sr-only" role="status" aria-live="polite">{copied ? 'Password copied' : ''}</div>
            </fieldset>
          )}
          <div className="modal-foot">
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button>
          </div>
        </form>
      )}
    </Modal>
  );
}
