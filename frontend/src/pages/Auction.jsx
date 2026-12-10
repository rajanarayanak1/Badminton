import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api, money, streamEvents } from '../api.js';
import SoldBurst from '../components/SoldBurst.jsx';
import Bar from '../components/Bar.jsx';
import Modal from '../components/Modal.jsx';
import Ic from '../components/Ic.jsx';
import { COLORS } from './Teams.jsx';
import { useAuth } from '../main.jsx';

const STEPS = ['Captains', 'Players', 'Round 2'];
const STATUS = { not_started: ['Not started', 'amber'], active: ['Live', 'green'], completed: ['Completed', 'blue'] };

export default function Auction({ t }) {
  const ro = useAuth().user.role === 'scorer'; // scorers watch the auction but cannot run it
  const [s, setS] = useState(null);
  const [notice, setNotice] = useState('');
  const [err, setErr] = useState('');
  const [sales, setSales] = useState([]); // queue of sold events to animate
  const [full, setFull] = useState(false); // full-screen mode: everything fits one screen, no page scroll
  const root = useRef(null);
  const [ask, setAsk] = useState(null); // in-page confirmation dialog (a native confirm() would drop the browser out of full screen)
  const askOpen = useRef(false);
  askOpen.current = !!ask;
  const base = `/admin/tournaments/${t.id}/auction`;

  const load = useCallback(() => api(base).then(setS).catch((e) => setErr(e.message)), [base]);
  useEffect(() => { // live: the server pushes a ping whenever a team bids / opts out; the slow poll is only a safety net
    load(); const i = setInterval(load, 3000); const stop = streamEvents(`${base}/stream`, load);
    return () => { clearInterval(i); stop(); };
  }, [load, base]);

  const act = async (path, body) => {
    setErr(''); setNotice('');
    try {
      const d = await api(`${base}/${path}`, { method: 'POST', body });
      setNotice(d.notice || ''); setS(d);
      if (d.events && d.events.length) setSales((q) => [...q, ...d.events.map((e, i) => ({ ...e, key: Date.now() + '-' + i, color: COLORS[Math.max(0, d.teams.findIndex((x) => x.id === e.team_id)) % COLORS.length] }))]);
    }
    catch (e) { setErr(e.message); load(); }
  };
  // Full screen uses the browser Fullscreen API when available; the .az-full class alone is a complete fallback (fixed overlay).
  useEffect(() => {
    const onFs = () => { if (!document.fullscreenElement) setFull(false); };
    const onKey = (e) => { if (e.key === 'Escape' && !askOpen.current) setFull(false); }; // Esc closes an open dialog first, it only leaves full screen when nothing is open
    document.addEventListener('fullscreenchange', onFs); document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('fullscreenchange', onFs); document.removeEventListener('keydown', onKey); };
  }, []);
  useEffect(() => {
    document.body.classList.toggle('az-noscroll', full);
    return () => document.body.classList.remove('az-noscroll');
  }, [full]);
  const toggleFull = async () => {
    if (full) { setFull(false); if (navigator.keyboard && navigator.keyboard.unlock) navigator.keyboard.unlock(); if (document.fullscreenElement) { try { await document.exitFullscreen(); } catch { /* already out */ } } return; }
    setFull(true);
    try {
      if (root.current && root.current.requestFullscreen) await root.current.requestFullscreen();
      // keep a plain Esc for the page (closing dialogs) instead of letting the browser leave full screen; holding Esc still exits
      if (navigator.keyboard && navigator.keyboard.lock) navigator.keyboard.lock(['Escape']).catch(() => {});
    } catch { /* overlay mode still works */ }
  };
  if (!s) return <p className="muted" role="status">Loading…</p>;
  const leader = s.teams.find((x) => x.id === s.current_team_id);
  const [stLabel, stColor] = STATUS[s.status];
  const capPhase = s.phase === 'captains';
  const step = s.status === 'completed' ? 3 : capPhase ? 0 : s.round > 1 ? 2 : 1;
  const decided = s.sold + s.unsold + s.out, all = decided + s.pending || 1;
  const bar = (n) => (n / all) * 100;
  const rank = [...s.teams].sort((x, y) => y.purse_remaining - x.purse_remaining);
  const tcolor = (id) => COLORS[Math.max(0, s.teams.findIndex((x) => x.id === id)) % COLORS.length];
  const isCap = s.player && s.player.category_name.toLowerCase() === 'captain';
  // polite screen-reader announcement of what is on the block (updates only when the text changes)
  const live = s.status !== 'active' ? '' : !s.player ? 'No player on the block.'
    : `Now on the block: ${s.player.name}, ${s.player.gender ? s.player.gender + ', ' : ''}${s.player.category_name}. ` + (leader ? `Current bid ${money(s.current_bid)}, held by ${leader.name}.` : `No bids yet. Base price ${money(s.config.base)}.`);

  const stCls = { sold: 'pz-sold', out: 'pz-out', unsold: 'pz-unsold' };
  return (
    <div ref={root} className={'az-root' + (full ? ' az-full' : '')}>
      {sales.length > 0 && <SoldBurst key={sales[0].key} event={sales[0]} color={sales[0].color} onDone={() => setSales((q) => q.slice(1))} />}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{live}</div>
      {err && <div className="alert error" role="alert">{err}</div>}
      {notice && <div className="alert ok" role="status">{notice}</div>}

      <section className="az-ah-bar" aria-label="Auction status">
        <div className="az-ah-top">
          <div className="az-left">
            <span className={'pill ' + stColor}>{stLabel}</span>
            <ol className="az-stepper" aria-label="Auction phase">
              {STEPS.map((n, i) => (
                <li key={n} className={'az-step' + (i < step ? ' az-done' : i === step ? ' az-cur' : '')} aria-current={i === step ? 'step' : undefined}>
                  <i aria-hidden="true">{i < step ? '✓' : i + 1}</i><span>{n}{i === 0 && s.status === 'active' && capPhase ? ` (${s.captains.teams_without} team${s.captains.teams_without === 1 ? '' : 's'} need one)` : ''}</span>
                </li>
              ))}
            </ol>
          </div>
          <div className="az-btns">
            <button type="button" className="btn" aria-pressed={full} onClick={toggleFull}>{full ? <><Ic>✕</Ic> Exit full screen</> : <><Ic>⛶</Ic> Full screen</>}</button>
            {!ro && <>
            {s.status === 'not_started' && <button className="btn primary" onClick={() => act('start')}><Ic>▶</Ic> Start auction</button>}
            {s.status === 'active' && !s.player && <button className="btn" onClick={() => act('end')}>End auction</button>}
            {s.status === 'completed' && <button className="btn" onClick={() => act('resume')}>Resume</button>}
            </>}
          </div>
        </div>
        <div className="az-prog">
          <div className="az-row2"><span><b>{decided}</b> of {all} players decided</span><span>Pending {s.pending} · Sold {s.sold} · Unsold {s.unsold} · Out {s.out}</span></div>
          <div className="pz-stack" style={{ margin: 0 }} role="img" aria-label={`${decided} of ${all} players decided`}><i className="pz-s" style={{ width: bar(s.sold) + '%' }} /><i className="pz-u" style={{ width: bar(s.unsold) + '%' }} /><i className="pz-o" style={{ width: bar(s.out) + '%' }} /></div>
        </div>
        <div className="az-rules">
          <span>Base {money(s.config.base)}</span><span>+{money(s.config.step_low)} per bid</span><span>+{money(s.config.step_high)} from {money(s.config.threshold)}</span><span>1 captain per team</span>
        </div>
      </section>

      <div className="az-agrid">
        <div>
          {s.status !== 'active' ? (
            <div className="az-spot az-idle">
              <div className="az-ic" aria-hidden="true">{s.status === 'completed' ? '🏁' : '🔨'}</div>
              <h2>{s.status === 'completed' ? 'Auction completed' : 'Ready when you are'}</h2>
              <p>{s.status === 'completed' ? 'See the final squads on the Teams tab.' : 'Create at least 2 teams, then start. Captains are auctioned first, then players are picked automatically.'}</p>
              {!ro && s.status === 'not_started' && <button className="az-go" onClick={() => act('start')}><Ic>▶</Ic> Start auction</button>}
            </div>
          ) : !s.player ? (
            <div className="az-spot az-idle">
              <div className="az-ic" aria-hidden="true">🎲</div>
              <h2>No player on the block</h2>
              <p>{s.pending} player(s) waiting. Pick the next one at random to start the bidding.</p>
              {!ro && <button className="az-go" disabled={!s.pending} onClick={() => act('next')}><Ic>🎲</Ic> Pick next player</button>}
            </div>
          ) : (
            <div className="az-spot">
              <div className="az-spot-top">
                <div className="az-big-av" aria-hidden="true">{s.player.name[0].toUpperCase()}</div>
                <div>
                  <div className="az-tags">
                    {isCap && <span className="az-cap"><span aria-hidden="true">🧢</span> Captain</span>}
                    {!isCap && <span>{s.player.category_name}</span>}
                    {s.player.gender && <span>{s.player.gender}</span>}
                    <span>{s.player.unsold_count > 0 ? 'Round 2' : 'Round 1'}</span>
                  </div>
                  <div className="az-pname">{s.player.name}</div>
                  <div className="az-pmeta">{s.player.unsold_count > 0 ? 'Second chance — unsold again means out of the tournament' : 'Randomly picked · now on the block'}</div>
                </div>
              </div>
              <div className="az-bidpanel">
                <div>
                  <div className="az-lbl">{s.current_bid == null ? 'Base price' : 'Current bid'}</div>
                  <div key={s.current_bid} className="az-amt pop">{money(s.current_bid ?? s.config.base)}</div>
                  <div style={{ marginTop: 10 }}><span className="az-holder">{leader ? <><Ic>🏆</Ic> Held by <b>{leader.name}</b></> : 'No bids yet'}</span></div>
                </div>
                <div className="az-nextb">Next bid<b>{money(s.next_bid)}</b></div>
              </div>
              {!ro && <>
                <div className="az-sect">Place a bid for</div>
                <div className="az-bids">
                  {s.teams.map((m) => {
                    const lead = m.id === s.current_team_id;
                    const blocked = capPhase && isCap && m.has_captain;
                    return (
                      <button key={m.id} className={'az-bid' + (lead ? ' az-lead' : '') + (!m.can_bid && !lead ? ' az-dis' : '')} style={{ '--tc': tcolor(m.id) }} disabled={!m.can_bid} onClick={() => act('bid', { team_id: m.id })}>
                        {lead && <span className="az-rib">Leading</span>}
                        <b><span>{m.name}</span></b>
                        <small>{blocked ? `Has captain · ${m.captain_name}` : m.opted_out ? `Opted out · Purse ${money(m.purse_remaining)}` : (s.player && !m.eligible && m.required > 0) ? `Can't bid · max ${money(m.max_bid)} · Purse ${money(m.purse_remaining)}` : `Purse ${money(m.purse_remaining)} · Squad ${m.player_count}/${m.max_players}`}</small>
                        <span className="az-m" aria-hidden="true"><i style={{ width: (m.purse_remaining / m.purse_total) * 100 + '%' }} /></span>
                      </button>
                    );
                  })}
                </div>
                {isCap && capPhase && s.captains.teams_without === 2 && s.captains.pending === 2 &&
                  <p className="az-pmeta" style={{ marginTop: 12 }}>ℹ After this captain is sold, the last captain goes automatically to the remaining team at the highest captain price.</p>}
                <div className="az-actions">
                  <button className="az-sold-btn" disabled={!leader} onClick={() => act('sell')}><Ic>🔨</Ic> Sold{leader ? ` to ${leader.name}` : ''}</button>
                  <button className="az-unsold-btn" disabled={!s.can_unsold}
                    title={s.can_unsold ? '' : leader ? 'A team has already bid — the player can only be sold now' : 'Captains must be sold while a team still needs one'}
                    onClick={() => setAsk({ out: s.player.unsold_count > 0, name: s.player.name })}>
                    {s.player.unsold_count > 0 ? 'Unsold (out)' : 'Unsold'}
                  </button>
                </div>
              </>}
              {s.bids.length > 0 && <div className="az-trail">Bid trail: {s.bids.map((b, i) => <span key={i}>{b.team_name} · {money(b.amount)}</span>)}</div>}
            </div>
          )}
        </div>

        <div className="az-side">
          <div className="card">
            <div className="card-title"><h3>Teams · purse left</h3></div>
            <ol className="az-lb">
              {rank.map((m, i) => (
                <li key={m.id}>
                  <span className="az-rk" aria-hidden="true">{i + 1}</span>
                  <span className="az-nm"><span className="pz-dot" style={{ background: tcolor(m.id), margin: 0 }} />{m.name}</span>
                  <span className="az-pu">{money(m.purse_remaining)}</span>
                  <span className="az-sub">{m.player_count}/{m.max_players} players · {m.has_captain ? <><Ic>🧢</Ic> {m.captain_name}</> : 'no captain yet'}</span>
                  <Bar pct={(m.purse_remaining / m.purse_total) * 100} label={`${m.name} purse remaining`} className={m.purse_remaining / m.purse_total < 0.15 ? 'full' : m.purse_remaining / m.purse_total < 0.4 ? 'warn' : ''} />
                </li>
              ))}
            </ol>
            {!s.teams.length && <p className="muted small">No teams yet.</p>}
          </div>
          <div className="card">
            <div className="card-title"><h3>Recent results</h3></div>
            <ul className="az-tl">
              {s.recent.map((p, i) => (
                <li key={i} style={{ '--c': p.auction_status === 'sold' ? '#16a34a' : p.auction_status === 'out' ? '#dc2626' : '#d97706' }}>
                  <span className="az-t1">{p.name} <span className={'pz-st ' + (stCls[p.auction_status] || 'pz-unsold')}>{p.auction_status === 'sold' ? 'Sold' : p.auction_status === 'out' ? 'Out' : 'Unsold'}</span></span>
                  <small>{p.auction_status === 'sold' ? `${p.team_name} · ${money(p.sold_price)} · ${p.category_name}` : p.auction_status === 'out' ? `${p.category_name} · unsold twice` : `${p.category_name} · returns in round 2`}</small>
                </li>
              ))}
              {!s.recent.length && <li className="muted" style={{ '--c': 'transparent' }}>Nothing yet</li>}
            </ul>
          </div>
        </div>
      </div>
      {ask && (
        <Modal title={ask.out ? 'Unsold again — out of the tournament?' : 'Mark as unsold?'} onClose={() => setAsk(null)}>
          <p>{ask.out
            ? <><b>{ask.name}</b> was already unsold once. Unsold again means they are <b>out of the tournament</b>.</>
            : <><b>{ask.name}</b> will return for round 2 if nobody buys them now.</>}</p>
          <div className="modal-foot sc-foot">
            <button type="button" className="btn" onClick={() => setAsk(null)}>Cancel</button>
            <button type="button" className="btn danger" autoFocus onClick={() => { setAsk(null); act('unsold'); }}>{ask.out ? 'Yes, mark out' : 'Mark unsold'}</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
