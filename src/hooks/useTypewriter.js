import { useEffect, useState } from 'react';

// The line that types itself, letter by letter, and then erases again.
export const TYPED_LINE = 'Welcome to Frensic';

const TYPE_MS = 88;
const ERASE_MS = 38;
const HOLD_FULL_MS = 3400;
const HOLD_EMPTY_MS = 820;

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!motion) return undefined;
    const sync = () => setReduced(Boolean(motion.matches));
    sync();
    motion.addEventListener?.('change', sync);
    return () => motion.removeEventListener?.('change', sync);
  }, []);
  return reduced;
}

/**
 * Types the greeting, holds it, erases it, and starts again.
 *
 * A single timer advances one state machine step at a time, so nothing here can
 * leave two timers running against each other. The line starts complete rather
 * than empty: a visitor arriving at the page already sees the greeting, and the
 * loop begins by erasing it — no first paint of a blank headline.
 *
 * While the tab is hidden the loop parks itself, so a background page is not
 * waking up a hundred times for words nobody is reading.
 */
export function useTypewriter(text = TYPED_LINE) {
  const reduced = usePrefersReducedMotion();
  const [count, setCount] = useState(text.length);
  const [phase, setPhase] = useState('hold');
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const sync = () => setPaused(document.visibilityState === 'hidden');
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => document.removeEventListener('visibilitychange', sync);
  }, []);

  useEffect(() => {
    if (reduced || paused) return undefined;
    const delay = phase === 'typing' ? TYPE_MS
      : phase === 'hold' ? HOLD_FULL_MS
        : phase === 'erasing' ? ERASE_MS
          : HOLD_EMPTY_MS;

    const id = window.setTimeout(() => {
      if (phase === 'typing') {
        setCount(current => {
          if (current >= text.length) { setPhase('hold'); return current; }
          return current + 1;
        });
      } else if (phase === 'hold') {
        setPhase('erasing');
      } else if (phase === 'erasing') {
        setCount(current => {
          if (current <= 0) { setPhase('rest'); return 0; }
          return current - 1;
        });
      } else {
        setPhase('typing');
      }
    }, delay);

    return () => window.clearTimeout(id);
    // `count` belongs here: a step that only changes the number of visible
    // letters — every erase step does — re-arms the timer through this array,
    // and leaving it out stopped the erase after a single letter.
  }, [phase, count, text, reduced, paused]);

  if (reduced) return { typed: text, phase: 'hold', caret: false };

  return {
    typed: text.slice(0, count),
    phase,
    // The caret belongs to the act of writing. Once the line is finished and
    // held, it goes away, so the completed greeting is what the eye rests on.
    caret: phase !== 'hold',
  };
}
