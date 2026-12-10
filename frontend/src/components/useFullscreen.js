import { useEffect, useState } from 'react';

// Full-screen mode for a panel: the browser Fullscreen API when available; the `full` class alone (a fixed overlay) is a complete fallback.
// Esc leaves it; the page itself does not scroll while it is on.
export default function useFullscreen(ref) {
  const [full, setFull] = useState(false);
  useEffect(() => {
    const onFs = () => { if (!document.fullscreenElement) setFull(false); };
    const onKey = (e) => { if (e.key === 'Escape') setFull(false); };
    document.addEventListener('fullscreenchange', onFs); document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('fullscreenchange', onFs); document.removeEventListener('keydown', onKey); };
  }, []);
  useEffect(() => {
    document.body.classList.toggle('az-noscroll', full);
    return () => document.body.classList.remove('az-noscroll');
  }, [full]);
  const toggle = async () => {
    if (full) {
      setFull(false);
      if (navigator.keyboard && navigator.keyboard.unlock) navigator.keyboard.unlock();
      if (document.fullscreenElement) { try { await document.exitFullscreen(); } catch { /* already out */ } }
      return;
    }
    setFull(true);
    try {
      if (ref.current && ref.current.requestFullscreen) await ref.current.requestFullscreen();
      if (navigator.keyboard && navigator.keyboard.lock) navigator.keyboard.lock(['Escape']).catch(() => {});
    } catch { /* overlay mode still works */ }
  };
  return [full, toggle];
}
