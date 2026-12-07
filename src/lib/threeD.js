import { useCallback, useEffect, useRef, useState } from 'react';

// A card that tilts towards the pointer and lifts its content off the surface.
// Pointer position is clamped to the element's own box so the effect keeps
// working at the edges, and it resets completely on leave.
export function useTilt({ max = 7, scale = 1.015 } = {}) {
  const ref = useRef(null);
  const reduced = useRef(false);

  useEffect(() => {
    reduced.current = typeof window !== 'undefined'
      && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  }, []);

  const onPointerMove = useCallback((event) => {
    const node = ref.current;
    if (!node || reduced.current) return;
    const rect = node.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.min(Math.max((event.clientX - rect.left) / rect.width, 0), 1);
    const y = Math.min(Math.max((event.clientY - rect.top) / rect.height, 0), 1);
    node.style.setProperty('--tilt-x', `${(0.5 - y) * max * 2}deg`);
    node.style.setProperty('--tilt-y', `${(x - 0.5) * max * 2}deg`);
    // The glare follows the pointer so the light source feels physical.
    node.style.setProperty('--glare-x', `${x * 100}%`);
    node.style.setProperty('--glare-y', `${y * 100}%`);
    node.style.setProperty('--glare', '1');
    node.style.setProperty('--lift', String(scale));
  }, [max, scale]);

  const reset = useCallback(() => {
    const node = ref.current;
    if (!node) return;
    node.style.setProperty('--tilt-x', '0deg');
    node.style.setProperty('--tilt-y', '0deg');
    node.style.setProperty('--glare', '0');
    node.style.setProperty('--lift', '1');
  }, []);

  return { ref, onPointerMove, onPointerLeave: reset, onBlur: reset };
}

// Scroll position in viewport units, throttled to one read per animation frame.
export function useScrollProgress() {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return undefined;
    let frame = 0;
    const read = () => {
      frame = 0;
      const y = window.scrollY || 0;
      setProgress(y / Math.max(window.innerHeight, 1));
    };
    const onScroll = () => { if (!frame) frame = window.requestAnimationFrame(read); };
    window.addEventListener('scroll', onScroll, { passive: true });
    read();
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return progress;
}
