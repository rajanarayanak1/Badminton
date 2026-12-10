import React from 'react';

// Read-only view of a team's game-format allocations.
export default function LineupView({ formats }) {
  if (!formats.length) return <p className="muted">No game formats have been added to this tournament yet.</p>;
  return (
    <div className="lineups">
      {formats.map((f) => (
        <section key={f.id} className="lineup-card" aria-label={f.name}>
          <h3>{f.name} <span className="muted small">· {f.team_size === 1 ? 'Singles' : f.team_size === 2 ? 'Doubles' : f.team_size + ' players'}{f.gender !== 'Any' ? ' · ' + f.gender : ''}</span></h3>
          {f.lineup.length ? (
            <ol className="plain">
              {f.lineup.map((e) => (
                <li key={e.entry_no}><span className="muted small">{f.entries > 1 ? `Entry ${e.entry_no}` : 'Selected'}</span><b>{e.players.map((p) => p.name).join(' & ')}</b></li>
              ))}
            </ol>
          ) : <p className="muted small">Not allocated yet</p>}
        </section>
      ))}
    </div>
  );
}
