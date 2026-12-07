import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, MapPin } from 'lucide-react';
import { LOCATIONS, chooseLocation } from '@/lib/locations';

const GOLD = '#C9A84C';
const WELCOME = 'Welcome to Frensic Luxury Apartments';

const ease = [0.22, 1, 0.36, 1];

// Types the welcome line, holds it, then erases it, so the eye lands on the
// location choice. Reduced-motion visitors get the finished line immediately
// instead of a blinking cursor.
function useTypedHeadline(text, { typeMs = 62, eraseMs = 26, holdMs = 2600, gapMs = 650 } = {}) {
  const [shown, setShown] = useState('');
  const [phase, setPhase] = useState('typing');
  const reduced = useRef(false);

  useEffect(() => {
    reduced.current = typeof window !== 'undefined'
      && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  }, []);

  useEffect(() => {
    if (reduced.current) { setShown(text); setPhase('done'); return undefined; }
    let timer;
    if (phase === 'typing') {
      if (shown.length === text.length) {
        timer = window.setTimeout(() => setPhase('erasing'), holdMs);
      } else {
        timer = window.setTimeout(() => setShown(text.slice(0, shown.length + 1)), typeMs);
      }
    } else if (phase === 'erasing') {
      if (shown.length === 0) {
        timer = window.setTimeout(() => setPhase('typing'), gapMs);
      } else {
        timer = window.setTimeout(() => setShown(text.slice(0, shown.length - 1)), eraseMs);
      }
    }
    return () => window.clearTimeout(timer);
  }, [shown, phase, text, typeMs, eraseMs, holdMs, gapMs]);

  return { shown, typing: phase !== 'done' };
}

export default function WelcomeGate({ onChoose }) {
  const { shown, typing } = useTypedHeadline(WELCOME);
  const [pending, setPending] = useState(null);

  const pick = (location) => {
    const chosen = chooseLocation(location.id);
    if (!chosen) return;
    setPending(chosen.id);
    const done = () => onChoose?.(chosen);
    // Let the card show it was chosen before the gate dissolves.
    window.setTimeout(done, 420);
  };

  return (
    <motion.div
      className="frensic-gate fixed inset-0 z-[100] flex flex-col items-center justify-center px-6 overflow-hidden"
      style={{ backgroundColor: '#050505' }}
      initial={{ opacity: 1 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.6, ease }}
    >
      {/* A single warm light behind the mark: no photographs, no distractions. */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background: 'radial-gradient(circle at 50% 38%, rgba(201,168,76,0.16), transparent 58%)',
        }}
      />
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.12]"
        style={{
          backgroundImage: 'linear-gradient(rgba(255,255,255,0.35) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.35) 1px, transparent 1px)',
          backgroundSize: '72px 72px',
          maskImage: 'radial-gradient(circle at 50% 40%, black, transparent 72%)',
          WebkitMaskImage: 'radial-gradient(circle at 50% 40%, black, transparent 72%)',
        }}
      />

      <div className="relative z-10 w-full max-w-3xl text-center">
        <motion.p
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, ease }}
          className="text-[10px] sm:text-xs tracking-[0.42em] uppercase mb-8"
          style={{ color: GOLD }}
        >
          Luxury Apartments &amp; Automobile Rental
        </motion.p>

        <h1
          className="font-serif font-light leading-[1.12]"
          style={{ color: '#F9F9F9', fontSize: 'clamp(1.9rem, 5.2vw, 3.9rem)', minHeight: '2.4em' }}
          aria-label={WELCOME}
        >
          <span aria-hidden="true">
            {shown}
            <span
              className="inline-block align-middle ml-1"
              style={{
                width: '2px',
                height: '0.95em',
                backgroundColor: GOLD,
                animation: typing ? 'frensicCaret 1s steps(1) infinite' : 'none',
                opacity: typing ? 1 : 0,
              }}
            />
          </span>
        </h1>

        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: 1.1, ease }}
          className="mt-14"
        >
          <div className="flex items-center justify-center gap-3 mb-7">
            <span className="h-px w-10" style={{ backgroundColor: 'rgba(201,168,76,0.5)' }} />
            <span className="text-[10px] sm:text-xs tracking-[0.38em] uppercase" style={{ color: '#bdbdbd' }}>
              Choose your location
            </span>
            <span className="h-px w-10" style={{ backgroundColor: 'rgba(201,168,76,0.5)' }} />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {LOCATIONS.map((location, index) => {
              const isPending = pending === location.id;
              return (
                <motion.button
                  key={location.id}
                  type="button"
                  onClick={() => location.available && pick(location)}
                  disabled={!location.available}
                  aria-label={`Choose ${location.name}`}
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.6, delay: 1.3 + index * 0.12, ease }}
                  whileHover={location.available ? { y: -4 } : undefined}
                  className="group relative flex flex-col items-start gap-2 px-6 py-6 text-left transition-colors disabled:cursor-not-allowed"
                  style={{
                    backgroundColor: isPending ? 'rgba(201,168,76,0.14)' : 'rgba(255,255,255,0.03)',
                    border: `1px solid ${isPending ? GOLD : 'rgba(255,255,255,0.12)'}`,
                    opacity: location.available ? 1 : 0.55,
                  }}
                >
                  <div className="flex w-full items-center justify-between">
                    <span className="flex items-center gap-2 text-[10px] tracking-[0.3em] uppercase" style={{ color: GOLD }}>
                      <MapPin size={12} /> {location.region}
                    </span>
                    {location.available
                      ? <ArrowRight size={16} className="transition-transform group-hover:translate-x-1" style={{ color: GOLD }} />
                      : <span className="text-[9px] tracking-[0.25em] uppercase" style={{ color: '#9a9a9a' }}>Soon</span>}
                  </div>
                  <span className="font-serif text-2xl" style={{ color: '#F9F9F9' }}>{location.name}</span>
                  <span className="text-xs leading-relaxed" style={{ color: '#9c9c9c' }}>{location.tagline}</span>
                </motion.button>
              );
            })}
          </div>
        </motion.div>

        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.9, delay: 1.9 }}
          className="mt-12 text-[11px] tracking-[0.18em]"
          style={{ color: '#6f6f6f' }}
        >
          Reserve by phone: <a href="tel:+2348037068065" style={{ color: GOLD }}>+234 803 706 8065</a>
        </motion.p>
      </div>
    </motion.div>
  );
}
