import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api, money, streamEvents } from '../api.js';
import Ic from './Ic.jsx';
import Bar from './Bar.jsx';
import SoldBurst from './SoldBurst.jsx';
import useFullscreen from './useFullscreen.js';

// The team owner's live auction room: the player on the block, bid / opt out, live purses, and the same "sold" celebration as the organiser sees.
export default function TeamAuction({ tid, onChange }) {
  const [s, setS] = useState(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [sales, setSales] = useState([]); // queue of sold events to animate
  const root = useRef(null);
  const prev = useRef('');
  const seen = useRef(null); // ids of sold players already shown (the first load never animates)
  const [full, toggleFull] = useFullscreen(root);
  const base = `/team/auction?tournament=${tid}`;
  const seq = useRef(0); // only the newest answer may update the screen (a slow, older one must never overwrite a newer bid)
  const load = useCallback(() => { const n = ++seq.current; return api(base).then((d) => { if (n >= seq.current) { setS(d); setErr(''); } }).catch((e) => setErr(e.message)); }, [base]);
  useEffect(() => {
    load(); const i = setInterval(load, 3000); const stop = streamEvents(`/team/auction/stream?tournament=${tid}`, load);
    return () => { clearInterval(i); stop(); };
  }, [load, tid]);
  useEffect(() => {
    if (!s) return;
    const key = `${s.status}|${s.me.player_count}|${s.me.purse_remaining}`;
    if (prev.current && prev.current !== key && onChange) onChange();
    prev.current = key;
    // any player that has newly turned "sold" plays the sold animation
    const sold = s.recent.filter((r) => r.auction_status === 'sold');
    if (seen.current === null) { seen.current = new Set(sold.map((r) => r.id)); return; }
    const fresh = sold.filter((r) => !seen.current.has(r.id)).reverse();
    fresh.forEach((r) => seen.current.add(r.id));
    if (fresh.length) setSales((q) => [...q, ...fresh.map((r) => ({ player: r.name, category: r.category_name, team: r.team_name, price: r.sold_price, key: r.id + '-' + Date.now() }))]);
  }, [s, onChange]);

  const act = async (path) => {
    setErr(''); setMsg(''); setBusy(true);
    try { const n = ++seq.current; const d = await api(`/team/auction/${path}?tournament=${tid}`, { method: 'POST' }); if (n >= seq.current) setS(d); setMsg(d.notice || ''); }
    catch (e) { setErr(e.message); load(); }
    setBusy(false);
  };
  if (!s) return err ? <div className="alert error" role="alert">{err}</div> : null;
  if (s.status === 'completed' && !sales.length) return null;
  const me = s.me, p = s.player;
  const leader = s.teams.find((x) => x.id === s.current_team_id);
  const iLead = !!leader && leader.id === me.id;
  const active = s.status === 'active' && !!p;
  const isCap = p && p.category_name.toLowerCase() === 'captain';

  let state = '', tone = '';
  if (iLead) { state = ''; }
  else if (me.opted_out) { state = 'You opted out of this player.'; tone = 'mute'; }
  else if (me.required < 1) { state = 'Your squad is full — you are out of the bidding.'; tone = 'mute'; }
  else if (!me.eligible) { state = `You cannot bid: your purse must keep ${money(s.config.base)} for each of your other ${Math.max(0, me.required - 1)} empty spot(s). Counted as opted out.`; tone = 'warn'; }
  else if (!me.can_bid) { state = 'You cannot bid for this player right now.'; tone = 'mute'; }
  const optReason = s.current_team_id ? 'A bid has started — opting out is closed' : me.opted_out ? 'Already opted out' : !me.can_optout ? 'Not available for this player' : '';
  const pct = me.purse_total ? (me.purse_remaining / me.purse_total) * 100 : 0;
  const live = !active ? '' : `${p.name} on the block. ${s.current_bid ? `Highest bid ${s.current_bid} by ${leader ? leader.name : ''}.` : `No bids yet, base price ${s.config.base}.`}`;

  return (
    <section ref={root} className={'ta' + (full ? ' ta-full' : '')} aria-label="Live auction">
      {sales.length > 0 && <SoldBurst key={sales[0].key} event={sales[0]} color="var(--brand-600)" onDone={() => setSales((q) => q.slice(1))} />}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{live}</div>
      <div className="ta-head">
        <h2><Ic>🔨</Ic> Live auction <span className={'ta-pill' + (active ? ' on' : '')}>{active ? 'Live' : s.status === 'active' ? 'Next player…' : s.status === 'completed' ? 'Finished' : 'Not started'}</span></h2>
        <button type="button" className="btn" aria-pressed={full} onClick={toggleFull}>{full ? <><Ic>✕</Ic> Exit full screen</> : <><Ic>⛶</Ic> Full screen</>}</button>
      </div>
      {err && <div className="alert error" role="alert">{err}</div>}
      {msg && <div className="alert" role="status">{msg}</div>}

      <div className="ta-grid">
        <div className="ta-spot">
          {active ? (
            <>
              <div className="ta-who">
                <span className="ta-av" aria-hidden="true">{p.name[0].toUpperCase()}</span>
                <div>
                  <div className="ta-tags">
                    {isCap ? <span><span aria-hidden="true">🧢</span> Captain</span> : <span>{p.category_name}</span>}
                    {p.gender && <span>{p.gender}</span>}
                    <span>{p.unsold_count > 0 ? 'Round 2' : 'Round 1'}</span>
                  </div>
                  <div className="ta-name">{p.name}</div>
                </div>
              </div>
              <div className="ta-bidrow">
                <div>
                  <div className="ta-lbl">{s.current_bid == null ? 'Base price' : 'Current bid'}</div>
                  <div key={s.current_bid} className="ta-amt pop">₹{money(s.current_bid ?? s.next_bid)}</div>
                  <span className={'ta-holder' + (iLead ? ' me' : '')}>{leader ? <><Ic>🏆</Ic> {iLead ? 'You are leading' : <>Held by <b>{leader.name}</b></>}</> : 'No bids yet'}</span>
                </div>
                <div className="ta-next">Next bid<b>₹{money(s.next_bid)}</b></div>
              </div>
              <div className="ta-btns">
                <button type="button" className="ta-bidbtn" disabled={!me.can_bid || busy} onClick={() => act('bid')}><Ic>🏸</Ic> Bid ₹{money(s.next_bid)}</button>
                <button type="button" className="ta-optbtn" disabled={!me.can_optout || busy} onClick={() => act('optout')} title={optReason}>Opt out</button>
              </div>
              {state && <p className={'ta-state ' + tone}>{state}</p>}
            </>
          ) : (
            <div className="ta-idle">
              <div className="ta-ic" aria-hidden="true">{s.status === 'completed' ? '🏁' : s.status === 'active' ? '🎲' : '⏳'}</div>
              <h3>{s.status === 'completed' ? 'Auction finished' : s.status === 'active' ? 'Next player is coming up…' : 'Waiting for the auction to start'}</h3>
              <p>{s.status === 'not_started' ? 'This page updates by itself the moment the organiser starts the auction.' : s.status === 'active' ? 'The organiser is picking the next player.' : 'Check your squad below.'}</p>
            </div>
          )}
        </div>

        <aside className="ta-side">
          <section className="ta-card" aria-label="Your team">
            <h3>{me.name}</h3>
            <div className="ta-me">
              <div><span>Purse left</span><b>₹{money(me.purse_remaining)}</b></div>
              <div><span>Squad</span><b>{me.player_count} / {me.max_players}</b></div>
              <div><span>Max bid now</span><b>₹{money(me.max_bid)}</b></div>
            </div>
            <Bar pct={pct} label="Your purse remaining" className={pct < 15 ? 'full' : pct < 40 ? 'warn' : ''} />
            <p className="muted small">{me.required > 0 ? `${me.required} spot${me.required === 1 ? '' : 's'} to fill — ₹${money(s.config.base)} stays reserved for each spot after this player.` : 'Squad complete.'}</p>
          </section>
          <section className="ta-card" aria-label="Teams">
            <h3>Teams</h3>
            <ul className="ta-teams">
              {s.teams.map((t) => {
                const tag = t.id === s.current_team_id ? ['Leading', 'lead'] : !active ? null : t.opted_out ? ['Opted out', 'out'] : !t.eligible ? ['Out', 'out'] : ['In', 'in'];
                return (
                  <li key={t.id} className={t.id === me.id ? 'me' : ''}>
                    <span className="n">{t.name}{t.id === me.id ? ' (you)' : ''}</span>
                    <span className="muted small">₹{money(t.purse_remaining)} · {t.player_count}/{t.max_players}</span>
                    {tag && <span className={'ta-tag ' + tag[1]}>{tag[0]}</span>}
                  </li>
                );
              })}
            </ul>
          </section>
        </aside>
      </div>
    </section>
  );
}
