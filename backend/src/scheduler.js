// Places matches into (time slot, court) positions.
//
// Rules (all hard):
//   1. No player plays back-to-back: after a match a player always sits out at least one slot.
//   2. No player is on two courts in the same slot (two categories at once).
//   3. Courts are filled as much as possible; a court (or, if nobody can play, a whole slot) stays empty only when
//      no remaining match can legally go there.
// Rule 3 is pursued by finding the schedule with the fewest slots (every slot saved is a slot of idle courts saved),
// then the fewest completely empty slots, then the fewest part-empty slots. A randomised greedy search is repeated
// for a short time and the best result kept, so every call can give a different (equally valid) fixture.
const PACK_TRIES = 8; // packings tried per slot
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// `prev0`: players who played in the slot just before slot 0 (so a final can follow the league without a gap).
function attempt(matches, courts, prev0) {
  const noise = Math.random() * 4, wLeft = 0.5 + Math.random() * 1.5; // a different "style" on every attempt
  const remaining = shuffle(matches.slice());
  const left = new Map();
  for (const m of remaining) for (const p of m.players) left.set(p, (left.get(p) || 0) + 1);
  const out = [];
  let prev = new Set(prev0 || []), slot = 0;
  while (remaining.length) {
    // Rule 4: in every slot use as many courts as possible. Among the matches whose players are all rested, several
    // randomised "busiest players first" packings are tried and the one that occupies the most courts is played.
    const eligible = [];
    for (let i = 0; i < remaining.length; i++) if (!remaining[i].players.some((p) => prev.has(p))) eligible.push(i);
    let pick = [], pickScore = -Infinity;
    const tries = eligible.length <= courts ? 1 : PACK_TRIES;
    for (let t = 0; t < tries; t++) {
      const ranked = eligible.map((i) => ({ i, sc: wLeft * remaining[i].players.reduce((s, p) => s + left.get(p), 0) + Math.random() * noise * (t ? 1 : 0.3) }))
        .sort((x, y) => y.sc - x.sc);
      const used = new Set(), set = []; let sc = 0;
      for (const r of ranked) {
        if (set.length >= courts) break;
        if (remaining[r.i].players.some((p) => used.has(p))) continue;
        remaining[r.i].players.forEach((p) => used.add(p)); set.push(r.i); sc += r.sc;
      }
      if (set.length > pick.length || (set.length === pick.length && sc > pickScore)) { pick = set; pickScore = sc; }
    }
    const cur = new Set();
    pick.sort((x, y) => y - x); // splice from the back so indexes stay valid
    const chosen = pick.map((i) => remaining[i]);
    for (const i of pick) remaining.splice(i, 1);
    chosen.forEach((m, k) => { m.players.forEach((p) => { cur.add(p); left.set(p, left.get(p) - 1); }); out.push({ key: m.key, slot, court: k + 1 }); });
    prev = cur; slot++;
  }
  return out;
}

// Pull matches out of the last slot into earlier slots that have a free court and break no rule,
// so the schedule ends sooner and fewer courts stand idle.
function compact(out, matches, courts, prev0) {
  if (!out.length) return out;
  const byKey = new Map(matches.map((m) => [m.key, m]));
  const grid = new Map();
  for (const o of out) { if (!grid.has(o.slot)) grid.set(o.slot, []); grid.get(o.slot).push(o); }
  const playersIn = (s, skip) => {
    const set = new Set(); if (s === -1) { (prev0 || []).forEach((p) => set.add(p)); return set; }
    for (const o of grid.get(s) || []) if (o !== skip) byKey.get(o.key).players.forEach((p) => set.add(p)); return set;
  };
  const fits = (m, s, self) => {
    if ((grid.get(s) || []).filter((o) => o !== self).length >= courts) return false;
    for (const d of [-1, 0, 1]) { const set = playersIn(s + d, self); if (m.players.some((p) => set.has(p))) return false; }
    return true;
  };
  let last = Math.max(...out.map((o) => o.slot));
  while (last > 0) {
    for (const o of (grid.get(last) || []).slice()) {
      const m = byKey.get(o.key);
      for (let s = 0; s < last - 1; s++) if (fits(m, s, o)) { grid.get(last).splice(grid.get(last).indexOf(o), 1); o.slot = s; (grid.get(s) || grid.set(s, []).get(s)).push(o); break; }
    }
    if ((grid.get(last) || []).length) break;
    grid.delete(last); last--;
  }
  for (const [, list] of grid) list.forEach((o, i) => { o.court = i + 1; });
  return out;
}

function stats(out, matches, courts) {
  const slots = out.length ? Math.max(...out.map((o) => o.slot)) + 1 : 0;
  const cnt = new Array(slots).fill(0); out.forEach((o) => cnt[o.slot]++);
  return {
    out, slots, idle: slots * courts - matches.length,
    emptySlots: cnt.filter((c) => c === 0).length,                 // time slots where every court is empty
    gaps: cnt.slice(0, -1).filter((c) => c < courts).length,       // part-empty slots before the last one
  };
}

// Lower bound on the number of slots: courts hold n/courts matches per slot, and a player with k matches
// needs at least 2k-1 slots (one rest slot between consecutive matches).
function lowerBound(matches, courts) {
  const per = new Map(); for (const m of matches) for (const p of m.players) per.set(p, (per.get(p) || 0) + 1);
  const k = per.size ? Math.max(...per.values()) : 0;
  return Math.max(Math.ceil(matches.length / courts), k ? 2 * k - 1 : 0);
}

const better = (a, b) => !b || a.slots < b.slots
  || (a.slots === b.slots && (a.emptySlots < b.emptySlots || (a.emptySlots === b.emptySlots && a.gaps < b.gaps)));

function schedule(matches, courts, opts = {}) {
  const ms = opts.ms || 2000, prev0 = opts.prev || [];
  if (!matches.length) return { out: [], slots: 0, idle: 0, emptySlots: 0, gaps: 0, bound: 0 };
  const bound = lowerBound(matches, courts);
  const t0 = Date.now(); let best = null;
  do {
    const r = stats(compact(attempt(matches, courts, prev0), matches, courts, prev0), matches, courts);
    if (better(r, best)) best = r;
    if (best.slots === bound && best.emptySlots === 0 && best.gaps === 0) break;
  } while (Date.now() - t0 < ms);
  best.bound = bound;
  return best;
}

// Independent check used by the tests: same-slot clashes, back-to-back plays, courts overflow, empty slots.
function violations(matches, assigned, courts, prev0 = []) {
  const byKey = new Map(matches.map((m) => [m.key, m]));
  const slotsOf = new Map(); const perSlot = new Map(); const same = []; let b2b = 0;
  for (const a of assigned) {
    perSlot.set(a.slot, (perSlot.get(a.slot) || 0) + 1);
    for (const p of byKey.get(a.key).players) { if (!slotsOf.has(p)) slotsOf.set(p, []); slotsOf.get(p).push(a.slot); }
  }
  for (const [p, s] of slotsOf) {
    s.sort((x, y) => x - y);
    for (let i = 1; i < s.length; i++) { if (s[i] === s[i - 1]) same.push({ player: p, slot: s[i] }); else if (s[i] - s[i - 1] === 1) b2b++; }
    if (prev0.includes(p) && s[0] === 0) b2b++;
  }
  const last = Math.max(...perSlot.keys());
  let empty = 0; for (let s = 0; s <= last; s++) if (!perSlot.get(s)) empty++;
  const over = courts ? [...perSlot.values()].filter((c) => c > courts).length : 0;
  return { same, b2b, empty, over, perSlot, bad: same };
}
module.exports = { schedule, violations };
