import React, { useEffect, useId, useMemo, useRef, useState } from 'react';

// Searchable dropdown (combobox): type to filter, ↑/↓ + Enter or click to choose, Esc to close.
// options: [{ value, label, hint? }]. onChange receives the chosen option (or null when the text is edited).
export default function SearchSelect({ label, options, value, onChange, placeholder = 'Search…', empty = 'No matches', autoFocus }) {
  const id = useId();
  const chosen = options.find((o) => o.value === value) || null;
  const [text, setText] = useState(chosen ? chosen.label : '');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const wrap = useRef(null);
  useEffect(() => { setText(chosen ? chosen.label : ''); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useMemo(() => {
    const q = text.trim().toLowerCase();
    return !q || (chosen && chosen.label === text) ? options : options.filter((o) => (o.label + ' ' + (o.hint || '')).toLowerCase().includes(q));
  }, [options, text, chosen]);
  useEffect(() => { setActive(0); }, [text, open]);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e) => { if (wrap.current && !wrap.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);
  const pick = (o) => { onChange(o); setText(o.label); setOpen(false); };
  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, shown.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter' && open && shown[active]) { e.preventDefault(); pick(shown[active]); }
    else if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); }
  };
  return (
    <div className="ss" ref={wrap}>
      <label htmlFor={id}>{label}</label>
      <input id={id} role="combobox" aria-expanded={open} aria-controls={id + '-list'} aria-autocomplete="list" autoComplete="off" autoFocus={autoFocus}
        aria-activedescendant={open && shown[active] ? `${id}-o${active}` : undefined}
        placeholder={placeholder} value={text}
        onChange={(e) => { setText(e.target.value); setOpen(true); if (chosen) onChange(null); }}
        onFocus={() => setOpen(true)} onKeyDown={onKey} />
      {open && (
        <ul className="ss-list" role="listbox" id={id + '-list'} aria-label={label}>
          {shown.length ? shown.map((o, i) => (
            <li key={o.value} id={`${id}-o${i}`} role="option" aria-selected={o.value === value} className={'ss-opt' + (i === active ? ' on' : '')}
              onMouseDown={(e) => { e.preventDefault(); pick(o); }} onMouseEnter={() => setActive(i)}>
              <b>{o.label}</b>{o.hint && <small>{o.hint}</small>}
            </li>
          )) : <li className="ss-empty" role="option" aria-disabled="true" aria-selected="false">{empty}</li>}
        </ul>
      )}
      <div className="sr-only" role="status" aria-live="polite">{open ? `${shown.length} result${shown.length === 1 ? '' : 's'}` : ''}</div>
    </div>
  );
}
