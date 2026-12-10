import React, { useEffect, useRef, useState } from 'react';
import { api, money } from '../api.js';
import Bar from '../components/Bar.jsx';
import Ic from '../components/Ic.jsx';
import Modal from '../components/Modal.jsx';
import LineupView from '../components/LineupView.jsx';
import FormatEditor from '../components/FormatEditor.jsx';
import { useAuth } from '../main.jsx';
import SearchSelect from '../components/SearchSelect.jsx';

export const COLORS = ['#0284c7', '#4f46e5', '#0d9488', '#d97706', '#dc2626', '#7c3aed', '#db2777', '#0891b2'];

export default function Teams({ t }) {
  const { user } = useAuth();
  const canManage = user.role !== 'scorer';
  const [teams, setTeams] = useState(null);
  const EMPTY = { name: '', max_players: 8, username: '', email: '' };
  const [f, setF] = useState(EMPTY);
  const [existing, setExisting] = useState(false); // "Add existing team": reuse a team login from another tournament
  const [accts, setAccts] = useState(null);
  const [pick, setPick] = useState(null);
  const [notice, setNotice] = useState(null);
  const [detail, setDetail] = useState(null);
  const [show, setShow] = useState(null);
  const [edit, setEdit] = useState(null);
  const [err, setErr] = useState('');
  const base = `/admin/tournaments/${t.id}/teams`;
  const load = () => api(base).then(setTeams).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  const run = async (fn) => { setErr(''); try { await fn(); load(); } catch (e) { setErr(e.message); } };
  // shows how the team's credentials were delivered (or the password itself when email could not be sent)
  const report = (res, team) => {
    if (!res || res.emailed === undefined) return;
    setNotice(res.emailed ? { ok: true, text: `Login details were emailed to ${team.email}.` }
      : { ok: false, text: `${res.email_error} Share these details with the team manually:`, username: team.username, password: res.password });
  };

  const list = teams || [];
  const formOpen = show ?? (teams !== null && !teams.length);
  useEffect(() => {
    if (existing && accts === null) api(`/admin/team-accounts?tournament=${t.id}`).then(setAccts).catch((e) => { setErr(e.message); setAccts([]); });
  }, [existing]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggleExisting = (on) => { setExisting(on); setPick(null); setErr(''); setF({ ...EMPTY, max_players: f.max_players }); };
  const choose = (o) => { setPick(o); if (o) setF((x) => ({ ...x, name: o.team_name || x.name })); };
  const submitExisting = (e) => {
    e.preventDefault();
    if (!pick) return setErr('Choose an existing team first.');
    run(async () => {
      await api(base, { method: 'POST', body: { existing_user_id: pick.value, name: f.name, max_players: f.max_players } });
      setNotice({ ok: true, text: `${f.name} was added using the existing login "${pick.username}". The team signs in with its current password.` });
      setF({ ...EMPTY, max_players: f.max_players }); setPick(null); setAccts(null); setExisting(false); setShow(false);
    });
  };
  const submit = (e) => { e.preventDefault(); run(async () => { const res = await api(base, { method: 'POST', body: f }); report(res, { ...res, email: f.email, username: f.username }); setF({ ...EMPTY, max_players: f.max_players }); setShow(false); }); };

  return (
    <>
      <div className="tm2-head">
        <div>
          <h2>Teams <span className="count-pill">{list.length}</span></h2>
          <p>Each team gets a purse of <b>{money(t.team_purse)}</b>. Create at least 2 teams to start the auction.</p>
        </div>
        {canManage && <button className="btn primary" aria-expanded={formOpen} aria-controls="team-form" onClick={() => setShow(!formOpen)}>{formOpen ? <><Ic>✕</Ic> Close</> : <><Ic>＋</Ic> Add team</>}</button>}
      </div>
      {list.length > 0 && (
        <div className="tm2-sum" role="group" aria-label="Teams summary">
          <div className="tm2-stat"><i aria-hidden="true">👥</i><div><b>{list.length}</b><span>Teams</span></div></div>
          <div className="tm2-stat"><i aria-hidden="true">🏸</i><div><b>{list.reduce((n, m) => n + m.player_count, 0)} / {list.reduce((n, m) => n + m.max_players, 0)}</b><span>Players sold</span></div></div>
          <div className="tm2-stat"><i aria-hidden="true">💰</i><div><b>{money(list.reduce((n, m) => n + m.purse_remaining, 0))}</b><span>Purse left</span></div></div>
          <div className="tm2-stat"><i aria-hidden="true">✅</i><div><b>{list.filter((m) => m.player_count >= m.max_players).length} / {list.length}</b><span>Squads full</span></div></div>
        </div>
      )}
      {err && <div className="alert error" role="alert">{err}</div>}
      {formOpen && canManage && (
        <form id="team-form" className="card tm-form addteam" onSubmit={existing ? submitExisting : submit}>
          <div className="at-head">
            <div>
              <h3>Add a team</h3>
              <p className="muted small">{existing ? 'Bring a team that already plays in another tournament.' : 'Create a brand-new team and its owner login.'}</p>
            </div>
            <div className="seg at-mode" role="group" aria-label="Team type">
              <button type="button" className={!existing ? 'on' : ''} aria-pressed={!existing} onClick={() => existing && toggleExisting(false)}><Ic>✨</Ic> New team</button>
              <button type="button" className={existing ? 'on' : ''} aria-pressed={existing} onClick={() => !existing && toggleExisting(true)}><Ic>🔁</Ic> Existing team</button>
            </div>
          </div>

          {existing && (
            <fieldset className="at-sec">
              <legend><span className="at-n">1</span> Choose the team</legend>
              <SearchSelect label="Existing team (username)" placeholder={accts === null ? 'Loading teams…' : 'Search by username or team name'}
                options={(accts || []).map((a) => ({ value: a.id, label: a.username, hint: `${a.team_name}${a.tournaments && a.tournaments.length ? ' · ' + a.tournaments.join(', ') : ''}`, team_name: a.team_name, username: a.username }))}
                value={pick ? pick.value : null} onChange={choose} empty={accts === null ? 'Loading…' : 'No other teams available'} autoFocus />
            </fieldset>
          )}

          <fieldset className="at-sec">
            <legend><span className="at-n">{existing ? 2 : 1}</span> Team details</legend>
            <div className="form-grid">
              <label>Team name{existing && ' (for this tournament)'}<input required autoFocus={!existing} placeholder="e.g. Smashers" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
              <label>Max players in team<input type="number" min="1" required value={f.max_players} onChange={(e) => setF({ ...f, max_players: e.target.value })} /></label>
            </div>
          </fieldset>

          {!existing && (
            <fieldset className="at-sec">
              <legend><span className="at-n">2</span> Owner login</legend>
              <div className="form-grid">
                <label>Team username<input required autoComplete="off" minLength={3} placeholder="e.g. smashers" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} /></label>
                <label>Team email<input type="email" required autoComplete="off" placeholder="owner@example.com" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
              </div>
            </fieldset>
          )}

          <p className="at-note"><span aria-hidden="true">ℹ</span> {existing
            ? 'The team keeps its username and password. You can give it a different name in this tournament; its squad starts empty and is built in this tournament’s auction.'
            : 'A random password is generated and emailed to the team email. The team signs in with the username and that password.'}</p>
          <div className="at-foot">
            <button type="button" className="btn" onClick={() => setShow(false)}>Cancel</button>
            <button className="btn primary"><Ic>＋</Ic> {existing ? 'Add team' : 'Create team'}</button>
          </div>
        </form>
      )}
      {notice && (
        <div className={'alert ' + (notice.ok ? 'ok' : '')} role="status">
          <span>{notice.text}{!notice.ok && <> <b>Username:</b> <code>{notice.username}</code> <b>Password:</b> <code>{notice.password}</code> (shown only once)</>}</span>
          <button className="btn small" onClick={() => setNotice(null)}>Dismiss</button>
        </div>
      )}
      <div className="tm2-grid">
        {list.map((m, i) => {
          const pct = (m.purse_remaining / m.purse_total) * 100;
          const full = m.player_count >= m.max_players;
          const color = COLORS[i % COLORS.length];
          const captain = m.players.find((p) => (p.category_name || '').toLowerCase() === 'captain');
          const buys = [...m.players].sort((x, y) => (y.sold_price || 0) - (x.sold_price || 0));
          return (
            <article key={m.id} className={'tm2-card' + (m.locked ? ' locked' : '')} aria-label={m.name} onClick={(e) => { if (!e.target.closest('button,input,a,label,[role=menu]')) setDetail({ ...m, color }); }}>
              {edit && edit.id === m.id ? (
                <form className="tm2-edit" onSubmit={(e) => { e.preventDefault(); run(async () => { const res = await api(`${base}/${m.id}`, { method: 'PUT', body: edit }); report(res, { ...res, email: edit.email, username: edit.username }); setEdit(null); }); }}>
                  <h3><span className="tm2-crest tm2-crest-sm" aria-hidden="true">{m.name[0].toUpperCase()}</span> Edit team</h3>
                  <fieldset className="tm2-sec"><legend>Team</legend>
                    <div className="tm2-g2">
                      <label>Team name<input required value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></label>
                      <label>Max players<input type="number" min="1" required value={edit.max_players} onChange={(e) => setEdit({ ...edit, max_players: e.target.value })} /></label>
                    </div>
                  </fieldset>
                  <fieldset className="tm2-sec"><legend>Owner login</legend>
                    <div className="tm2-g2">
                      <label>Username<input required value={edit.username || ''} readOnly={m.shared} aria-readonly={m.shared} onChange={(e) => setEdit({ ...edit, username: e.target.value })} /></label>
                      <label>Email<input type="email" required value={edit.email || ''} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></label>
                    </div>
                    {m.shared && <p className="tm2-note">🔗 This login is shared with other tournaments, so the username can't be changed here.</p>}
                  </fieldset>
                  <div className="tm2-edit-foot"><button type="button" className="btn" onClick={() => setEdit(null)}>Cancel</button><button className="btn primary">Save changes</button></div>
                </form>
              ) : (
                <>
                  <header className="tm2-top">
                    <div className="tm2-crest" aria-hidden="true">{m.name[0].toUpperCase()}</div>
                    <div className="tm2-id">
                      <h3 title={m.name}>{m.name}</h3>
                      <div className="tm2-badges">
                        <span className={'tm2-b' + (full ? ' ok' : '')}>{full ? 'Squad full' : `${m.max_players - m.player_count} open`}</span>
                        {captain ? <span className="tm2-b cap"><span aria-hidden="true">🧢</span> {captain.name}</span> : <span className="tm2-b warn">No captain yet</span>}
                        {m.locked && <span className="tm2-b lock"><span aria-hidden="true">🔒</span> Locked</span>}
                        {m.shared && <span className="tm2-b"><span aria-hidden="true">🔗</span> Shared login</span>}
                      </div>
                    </div>
                  </header>
                  <div className="tm2-body">
                    <div>
                      <div className="tm2-row"><span>Squad</span><b>{m.player_count} / {m.max_players} players</b></div>
                      <div className="tm2-seg" role="img" aria-label={`Squad ${m.player_count} of ${m.max_players}`}>{Array.from({ length: m.max_players }, (_, k) => <i key={k} className={k < m.player_count ? 'f' : ''} />)}</div>
                    </div>
                    <div>
                      <div className="tm2-row"><span>Purse left</span><b>{money(m.purse_remaining)} <small>of {money(m.purse_total)}</small></b></div>
                      <Bar pct={pct} label={`${m.name} purse remaining`} className={pct < 15 ? 'full' : pct < 40 ? 'warn' : ''} />
                    </div>
                    <div>
                      <div className="tm2-row"><span>Top buys</span></div>
                      <ul className="tm2-buys">
                        {buys.slice(0, 3).map((p) => <li key={p.id}><span className="n"><span className="tm2-av" aria-hidden="true">{p.name[0].toUpperCase()}</span><span>{p.name} <small>· {p.category_name}</small></span></span><b>{money(p.sold_price)}</b></li>)}
                        {m.players.length > 3 && <li className="tm2-more">+ {m.players.length - 3} more — see details</li>}
                        {!m.players.length && <li className="tm2-more">No players bought yet</li>}
                      </ul>
                    </div>
                    {m.username ? (
                      <div className="tm2-login"><span title={`${m.username} · ${m.email}`}>Login <b>{m.username}</b> · {m.email}</span><CopyBtn text={m.username} label={`Copy username of ${m.name}`} /></div>
                    ) : <div className="tm2-login none">No login yet — use Edit to add a username and email</div>}
                  </div>
                  <footer className="tm2-foot">
                    <button className="btn primary" aria-label={`View details of team ${m.name}`} onClick={() => setDetail({ ...m, color })}>View details</button>
                    {canManage && <button className="btn" aria-label={`Edit team ${m.name}`} onClick={() => setEdit({ ...m })}><Ic>✏️</Ic> Edit</button>}
                    {canManage && (
                      <TeamMenu name={m.name}>
                        {m.locked && <button role="menuitem" type="button" onClick={() => run(async () => { await api(`${base}/${m.id}/unlock`, { method: 'POST' }); setNotice({ ok: true, text: `${m.name} unlocked.` }); })}><span aria-hidden="true">🔓</span> Unlock team</button>}
                        {m.username && <button role="menuitem" type="button" onClick={() => confirm(`Generate a new password for ${m.name} and email it to ${m.email}?`) && run(async () => report(await api(`${base}/${m.id}/reset-password`, { method: 'POST' }), m))}><span aria-hidden="true">🔑</span> Reset password</button>}
                        <button role="menuitem" type="button" className="d" onClick={() => confirm('Delete team?') && run(() => api(`${base}/${m.id}`, { method: 'DELETE' }))}><span aria-hidden="true">🗑</span> Delete team</button>
                      </TeamMenu>
                    )}
                  </footer>
                </>
              )}
            </article>
          );
        })}
        {teams && !teams.length && <div className="emptybox"><div className="big" aria-hidden="true">👥</div><h3>No teams yet</h3><p>Create at least 2 teams to start the auction.</p></div>}
      </div>
      {detail && <TeamDetail t={t} team={detail} onClose={() => setDetail(null)} />}
    </>
  );
}


function CopyBtn({ text, label }) {
  const [done, setDone] = useState(false);
  return <button type="button" className="tm2-copy" aria-label={label} onClick={async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); } catch { /* clipboard blocked */ } }}>{done ? 'Copied' : 'Copy'}</button>;
}

// "⋯" overflow menu of a team card: closes on Esc / outside click, arrow keys move between items, focus returns to the button.
function TeamMenu({ name, children }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef(null), btn = useRef(null);
  useEffect(() => {
    if (!open) return;
    wrap.current?.querySelector('[role=menuitem]')?.focus();
    const onDoc = (e) => { if (wrap.current && !wrap.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => {
      if (e.key === 'Escape') { setOpen(false); btn.current?.focus(); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const items = [...wrap.current.querySelectorAll('[role=menuitem]')]; if (!items.length) return;
        e.preventDefault(); const i = items.indexOf(document.activeElement);
        items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
      }
    };
    document.addEventListener('mousedown', onDoc); document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);
  return (
    <div className="tm2-menuwrap" ref={wrap}>
      <button ref={btn} type="button" className="btn tm2-more-btn" aria-haspopup="menu" aria-expanded={open} aria-label={`More actions for team ${name}`} onClick={() => setOpen(!open)}>⋯</button>
      {open && <div className="tm2-menu" role="menu" aria-label={`Actions for ${name}`} onClick={() => setOpen(false)}>{children}</div>}
    </div>
  );
}

// Super admin / admin view of one team: squad plus the allocations the team owner made per game format.
function TeamDetail({ t, team, onClose }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const { user } = useAuth();
  const canManage = user.role !== 'scorer';
  const [editing, setEditing] = useState(false);
  const url = `/admin/tournaments/${t.id}/teams/${team.id}/lineup`;
  const load = () => api(url).then(setD).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, [t.id, team.id]);
  const [tab, setTab] = useState('squad');
  const total = d ? d.team.purse_total : 0;
  const spent = d ? d.team.purse_total - d.team.purse_remaining : 0;
  return (
    <Modal title={team.name} onClose={onClose} wide>
      {err && <div className="alert error" role="alert">{err}</div>}
      {!d && !err && <p className="muted" role="status">Loading…</p>}
      {d && (
        <div className="tm2-detail">
          <div className="tm2-dh">
            <div className="tm2-crest tm2-crest-lg" aria-hidden="true">{team.name[0].toUpperCase()}</div>
            <div>
              <div className="tm2-badges">
                {d.players.some((p) => (p.category_name || '').toLowerCase() === 'captain') && <span className="tm2-b cap"><span aria-hidden="true">🧢</span> {d.players.find((p) => (p.category_name || '').toLowerCase() === 'captain').name}</span>}
                <span className="tm2-b">{Math.max(0, d.team.max_players - d.players.length)} open</span>
              </div>
              <p className="muted small" style={{ marginTop: 6 }}>{d.team.username ? <>Login <b>{d.team.username}</b> · {d.team.email}</> : 'No login set'}</p>
            </div>
          </div>
          <div className="tm2-dstats">
            <div><span>Squad</span><b>{d.players.length} / {d.team.max_players}</b>
              <div className="tm2-seg" aria-hidden="true">{Array.from({ length: d.team.max_players }, (_, k) => <i key={k} className={k < d.players.length ? 'f' : ''} />)}</div></div>
            <div><span>Purse left</span><b>{money(d.team.purse_remaining)}</b><Bar pct={(d.team.purse_remaining / (total || 1)) * 100} label="Purse remaining" className={d.team.purse_remaining / (total || 1) < 0.15 ? 'full' : d.team.purse_remaining / (total || 1) < 0.4 ? 'warn' : ''} /></div>
            <div><span>Spent</span><b>{money(spent)}</b><small className="muted">{d.players.length ? `avg ${money(Math.round(spent / d.players.length))} per player` : 'nothing bought yet'}</small></div>
          </div>
          <div className="tm2-tabs" role="tablist" aria-label="Team details">
            <button type="button" role="tab" id="td-squad" aria-selected={tab === 'squad'} aria-controls="td-p-squad" className={tab === 'squad' ? 'on' : ''} onClick={() => setTab('squad')}>Squad ({d.players.length})</button>
            <button type="button" role="tab" id="td-alloc" aria-selected={tab === 'alloc'} aria-controls="td-p-alloc" className={tab === 'alloc' ? 'on' : ''} onClick={() => setTab('alloc')}>Game format allocation</button>
          </div>
          {tab === 'squad' ? (
            <div id="td-p-squad" role="tabpanel" aria-labelledby="td-squad">
              <ul className="tm2-members">
                {d.players.map((p) => (
                  <li key={p.id} className="tm2-m">
                    <span className="tm2-av tm2-av-lg" aria-hidden="true">{p.name[0].toUpperCase()}</span>
                    <div><b>{p.name}</b>{p.gender && <small>{p.gender}</small>}</div>
                    <span className={'tm2-b tg' + ((p.category_name || '').toLowerCase() === 'captain' ? ' cap' : '')}>{(p.category_name || '').toLowerCase() === 'captain' && <span aria-hidden="true">🧢 </span>}{p.category_name}</span>
                    <b className="p">{money(p.sold_price)}</b>
                  </li>
                ))}
                {!d.players.length && <li className="muted tm2-m">No players bought yet</li>}
              </ul>
            </div>
          ) : (
            <div id="td-p-alloc" role="tabpanel" aria-labelledby="td-alloc">
              {editing ? (
                <>
                  <p className="muted small" style={{ marginBottom: 10 }}>Editing on behalf of the team owner. Save each game format, then press Done.</p>
                  {!d.players.length && <p className="muted">This team has no players yet.</p>}
                  {!d.formats.length && <p className="muted">No game formats have been added to this tournament yet.</p>}
                  <div className="lineups">{d.formats.map((f) => <FormatEditor key={f.id} f={f} players={d.players} onSaved={load} setErr={setErr} url={url} />)}</div>
                </>
              ) : <LineupView formats={d.formats} />}
              {canManage && (
                <div className="modal-foot">
                  {editing
                    ? <button type="button" className="btn primary" onClick={() => { setEditing(false); setErr(''); load(); }}><Ic>✓</Ic> Done</button>
                    : <button type="button" className="btn" aria-label={`Edit game format allocation of ${team.name}`} onClick={() => setEditing(true)}><Ic>✏️</Ic> Edit allocation</button>}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
