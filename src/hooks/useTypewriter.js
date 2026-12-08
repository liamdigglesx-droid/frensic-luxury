import { useEffect, useState } from 'react';

// How long the whole block takes to write itself, in milliseconds. The per
// letter delay is derived from this, so a longer greeting types faster per
// character rather than taking longer to appear.
const TYPE_TOTAL_MS = 4200;
const ERASE_MS_PER_CHAR = 12;
const HOLD_MS = 3000;
const REST_MS = 700;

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
 * Writes a block of text in reading order, holds it, erases it back to nothing,
 * and begins again.
 *
 * The lines are treated as one continuous sentence for the purposes of the
 * cursor: a single position walks from the first character of the first line to
 * the last character of the last one, and every line is rendered as the slice of
 * itself that has been reached. That is what keeps the block in step — the
 * eyebrow cannot finish before the headline has started, and the erase rewinds
 * from the bottom up because the position simply decreases.
 *
 * Returns the visible slice of every line, which line the cursor is in, and
 * whether the cursor should be showing.
 */
export function useTypewriter(lines) {
  const reduced = usePrefersReducedMotion();
  const total = lines.reduce((sum, line) => sum + line.length, 0);
  const [position, setPosition] = useState(0);
  const [phase, setPhase] = useState('typing');
  // In a background tab the timers park: a hidden page has no business waking
  // up thirty times a second to write words nobody is reading.
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const sync = () => setPaused(document.visibilityState === 'hidden');
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => document.removeEventListener('visibilitychange', sync);
  }, []);

  useEffect(() => {
    if (reduced || paused) return undefined;

    const typeMs = Math.max(18, Math.min(45, Math.round(TYPE_TOTAL_MS / Math.max(total, 1))));
    const delay = phase === 'typing' ? typeMs
      : phase === 'erase' ? ERASE_MS_PER_CHAR
        : phase === 'hold' ? HOLD_MS
          : REST_MS;

    const id = window.setTimeout(() => {
      if (phase === 'typing') {
        if (position >= total) { setPhase('hold'); return; }
        setPosition(current => Math.min(current + 1, total));
      } else if (phase === 'hold') {
        setPhase('erase');
      } else if (phase === 'erase') {
        if (position <= 0) { setPhase('rest'); return; }
        setPosition(current => Math.max(current - 1, 0));
      } else {
        setPhase('typing');
      }
    }, delay);

    return () => window.clearTimeout(id);
    // `position` belongs here: every step that only moves the cursor has to
    // re-arm the timer through this array, or the block advances once and stops.
  }, [phase, position, total, reduced, paused]);

  const visible = [];
  let cursor = position;
  let active = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const shown = Math.max(0, Math.min(cursor, lines[i].length));
    visible.push(lines[i].slice(0, shown));
    if (shown > 0 && cursor > 0) active = i;
    cursor -= lines[i].length;
  }

  if (reduced) {
    return { visible: lines.slice(), active: lines.length - 1, cursor: false, phase: 'hold' };
  }

  return {
    visible,
    active,
    // The cursor is part of the act of writing, so it is hidden while the block
    // is being held complete: a finished sentence should look finished.
    cursor: phase === 'typing' || phase === 'erase',
    phase,
  };
}
