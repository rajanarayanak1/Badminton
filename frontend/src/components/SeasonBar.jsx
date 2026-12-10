import React from 'react';

// Season picker for the Fixture and Matches tabs. Only shown once a tournament has more than one season.
export default function SeasonBar({ seasons, season, current, onChange }) {
  if (!seasons || seasons.length < 2) return null;
  return (
    <div className="season-bar">
      <label>Season
        <select value={season} onChange={(e) => onChange(Number(e.target.value))}>
          {seasons.slice().reverse().map((s) => <option key={s.season} value={s.season}>Season {s.season}{s.season === current ? ' (current)' : ' (past)'}</option>)}
        </select>
      </label>
      {season < current && <span className="season-note">Read-only — past season</span>}
    </div>
  );
}
