import React, { useEffect, useRef, useState } from 'react';

// "⋯" overflow menu: Enter opens, arrows move, Esc / outside click closes and returns focus. Children are <button role="menuitem"> elements.
export default function ActionMenu({ label, children }) {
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
      <button ref={btn} type="button" className="btn tm2-more-btn" aria-haspopup="menu" aria-expanded={open} aria-label={label} onClick={() => setOpen(!open)}>⋯</button>
      {open && <div className="tm2-menu" role="menu" aria-label={label} onClick={() => setOpen(false)}>{children}</div>}
    </div>
  );
}
