// Standard badminton scoring (BWF rally-point system):
//  - a game is played to 21; a side must lead by 2 points, up to a cap of 30 (at 29-29 the next point wins);
//  - a match is the best of N games (N = number of sets chosen when the match starts: 1, 3 or 5; default 1);
//  - there is an interval when the first side reaches 11 points in a game.
const TARGET = 21, CAP = 30, INTERVAL = 11;

// Per-match rules chosen when the match starts: game to `points_to`, golden point at `cap_at`, interval at `interval_at` (0 = none).
const rulesOf = (r = {}) => ({ target: Number(r.points_to) || TARGET, cap: Number(r.cap_at) || CAP, interval: r.interval_at === undefined || r.interval_at === null ? INTERVAL : Number(r.interval_at) });
const gameDone = (a, b, R = rulesOf()) => (Math.max(a, b) >= R.target && Math.abs(a - b) >= 2) || Math.max(a, b) >= R.cap;

// Replays the list of points (each 'a' or 'b') and returns the full match state.
function replay(events, sets = 1, rules) {
  const R = rulesOf(rules);
  const GAMES_TO_WIN = Math.ceil((Number(sets) || 1) / 2);
  const games = [];
  let cur = { a: 0, b: 0 }, ga = 0, gb = 0, winner = null, last = null, interval = false, gameJustWon = null;
  for (const s of events) {
    if (winner) break; // points after the match was decided are ignored
    interval = false; gameJustWon = null; last = s;
    const prevMax = Math.max(cur.a, cur.b);
    cur[s]++;
    if (R.interval > 0 && !gameDone(cur.a, cur.b, R) && cur[s] === R.interval && prevMax < R.interval) interval = true;
    if (gameDone(cur.a, cur.b, R)) {
      const w = cur.a > cur.b ? 'a' : 'b';
      games.push({ a: cur.a, b: cur.b, winner: w });
      if (w === 'a') ga++; else gb++;
      gameJustWon = w;
      cur = { a: 0, b: 0 };
      if (ga === GAMES_TO_WIN || gb === GAMES_TO_WIN) winner = ga === GAMES_TO_WIN ? 'a' : 'b';
    }
  }
  const current = winner ? null : { ...cur };
  const total = (k) => games.reduce((t, g) => t + g[k], 0) + (current ? current[k] : 0);
  // "next point would win the game / the match" hints for the scorer
  const hint = {};
  if (current) {
    for (const s of ['a', 'b']) {
      const next = { ...current, [s]: current[s] + 1 };
      if (gameDone(next.a, next.b, R)) hint[s] = (s === 'a' ? ga : gb) + 1 === GAMES_TO_WIN ? 'match' : 'game';
    }
  }
  return {
    games, current, game_no: winner ? games.length : games.length + 1, games_a: ga, games_b: gb, winner,
    points_a: total('a'), points_b: total('b'), interval, game_just_won: gameJustWon, hint, points_played: events.length, last,
  };
}
module.exports = { replay, gameDone, rulesOf, TARGET, CAP, INTERVAL };
