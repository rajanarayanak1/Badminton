import React from 'react';

// Accessible progress bar. `label` names it for screen readers; use decorative for bars that sit next to the same info as text.
export default function Bar({ pct, label, className = '', decorative = false, style }) {
  const v = Math.max(0, Math.min(100, Math.round(pct)));
  const aria = decorative ? { 'aria-hidden': true } : { role: 'progressbar', 'aria-valuenow': v, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': label };
  return <div className={'bar ' + className} style={style} {...aria}><i style={{ width: v + '%' }} /></div>;
}
