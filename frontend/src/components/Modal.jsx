import React, { useEffect, useRef } from 'react';
import Ic from './Ic.jsx';

// Generic accessible dialog: focus moves in, Tab is trapped, Esc / backdrop / ✕ close it, page scroll is locked.
export default function Modal({ title, onClose, children, wide }) {
  const box = useRef(null);
  const close = useRef(onClose); close.current = onClose; // keep the latest handler without re-running the effect (it moves focus, so re-running on every keystroke stole focus from inputs)
  useEffect(() => {
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    box.current?.querySelector('.modal-x')?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close.current(); return; }
      if (e.key !== 'Tab') return;
      const els = [...box.current.querySelectorAll('button:not(:disabled),input,select,[href],[tabindex="0"]')].filter((x) => x.offsetParent !== null);
      if (!els.length) return;
      const first = els[0], last = els[els.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = prev; document.removeEventListener('keydown', onKey); };
  }, []);
  return (
    <div className="modal-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" style={wide ? { width: 'min(900px,100%)' } : null} role="dialog" aria-modal="true" aria-labelledby="modal-title" ref={box}>
        <div className="modal-head">
          <h2 id="modal-title">{title}</h2>
          <button type="button" className="btn small modal-x" onClick={onClose} aria-label="Close"><Ic>✕</Ic></button>
        </div>
        {children}
      </div>
    </div>
  );
}
