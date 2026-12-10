import React from 'react';
import { Link } from 'react-router-dom';
import Logo from './Logo.jsx';
import Shuttle from './Shuttle.jsx';

export default function AuthShell({ children }) {
  return (
    <div className="split">
      <aside className="hero ah">
        <div className="ah-bg" aria-hidden="true">
          <span className="hh-drift d1"><Shuttle /></span>
          <span className="hh-drift d2"><Shuttle /></span>
          <span className="hh-drift d3"><Shuttle /></span>
        </div>
        <Link to="/" className="brand" aria-label="Smashverse home"><Logo size={40} /></Link>
        <div>
          <span className="hh-eyebrow">Tournament manager</span>
          <h2>Run your tournament <em>like a pro.</em></h2>
          <p>Registrations, teams, a live player auction and live scores — all in one place.</p>
          <ul>
            <li><span aria-hidden="true">📝</span> Open registrations with per-category limits</li>
            <li><span aria-hidden="true">👥</span> Build teams with fixed squad sizes and purses</li>
            <li><span aria-hidden="true">🔨</span> Run a live auction with random player picks</li>
            <li><span aria-hidden="true">📺</span> Schedule fixtures and score matches live</li>
          </ul>
        </div>
        <div className="hh-rally ah-rally" aria-hidden="true">
          <div className="hh-net" />
          <div className="hh-x"><div className="hh-y"><Shuttle /></div></div>
          <div className="hh-shadow" />
        </div>
      </aside>
      <main id="main" className="split-form">
        <div className="auth-card">
          <div className="mobile-brand"><Link to="/" className="brand" aria-label="Smashverse home"><Logo /></Link></div>
          {children}
          <p className="back-home"><Link to="/">← Back to home · live scores</Link></p>
        </div>
      </main>
    </div>
  );
}
