import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, MapPin } from 'lucide-react';
import { LOCATIONS, chooseLocation } from '@/lib/locations';
import { useTilt } from '@/lib/threeD';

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

function LocationCard({ location, index, pending, onPick }) {
  const tilt = useTilt({ max: 9, scale: 1.03 });
  const isPending = pending === location.id;
  const disabled = !location.available;

  return (
    <motion.button
      {...(disabled ? {} : tilt)}
      type="button"
      onClick={() => !disabled && onPick(location)}
      disabled={disabled}
      aria-label={`Choose ${location.name}`}
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.7, delay: 1.25 + index * 0.14, ease }}
      className="frensic-motion group relative flex flex-col items-start gap-3 px-7 py-7 text-left disabled:cursor-not-allowed"
      style={{
        backgroundColor: isPending ? 'rgba(201,168,76,0.12)' : 'rgba(255,255,255,0.028)',
        border: `1px solid ${isPending ? GOLD : 'rgba(255,255,255,0.10)'}`,
        transformStyle: 'preserve-3d',
        transform: 'rotateX(var(--tilt-x, 0deg)) rotateY(var(--tilt-y, 0deg)) scale(var(--lift, 1))',
        transition: 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1), border-color 300ms ease, background-color 300ms ease',
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <div
        className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
        style={{ background: 'radial-gradient(circle at var(--glare-x, 50%) var(--glare-y, 50%), rgba(201,168,76,0.16), transparent 62%)' }}
      />
      <span className="flex w-full items-center justify-between">
        <span className="eyebrow flex items-center gap-2" style={{ color: GOLD }}>
          <MapPin size={12} /> {location.region}
        </span>
        {disabled
          ? <span className="eyebrow" style={{ color: '#8a8a8a' }}>Opening soon</span>
          : <ArrowRight size={16} className="transition-transform duration-300 group-hover:translate-x-1" style={{ color: GOLD }} />}
      </span>
      <span className="font-serif text-3xl font-light" style={{ color: '#F9F9F9' }}>{location.name}</span>
      <span className="text-sm leading-relaxed" style={{ color: '#9a9a9a' }}>{location.tagline}</span>
    </motion.button>
  );
}

export default function WelcomeGate({ onChoose }) {
  const { shown, typing } = useTypedHeadline(WELCOME);
  const [pending, setPending] = useState(null);

  const pick = (location) => {
    const chosen = chooseLocation(location.id);
    if (!chosen) return;
    setPending(chosen.id);
    // Let the card show it was chosen before the gate dissolves.
    window.setTimeout(() => onChoose?.(chosen), 420);
  };

  return (
    <motion.div
      className="frensic-gate fixed inset-0 z-[100] flex flex-col items-center justify-center overflow-hidden px-6"
      style={{ backgroundColor: '#050505' }}
      initial={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.6, ease }}
    >
      {/* A single warm light behind the mark, drifting slowly: no photographs,
          no clutter, but not a dead black rectangle either. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: 'radial-gradient(circle at 50% 34%, rgba(201,168,76,0.17), transparent 58%)',
          animation: 'frensicDrift 22s ease-in-out infinite',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.10]"
        style={{
          backgroundImage: 'linear-gradient(rgba(255,255,255,0.4) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.4) 1px, transparent 1px)',
          backgroundSize: '76px 76px',
          maskImage: 'radial-gradient(circle at 50% 40%, black, transparent 70%)',
          WebkitMaskImage: 'radial-gradient(circle at 50% 40%, black, transparent 70%)',
        }}
      />

      <div className="relative z-10 w-full max-w-3xl text-center">
        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.9, ease }}
          className="eyebrow mb-7 px-2 sm:mb-9"
          style={{ color: GOLD, letterSpacing: '0.22em' }}
        >
          Luxury Apartments &amp; Automobile Rental
        </motion.p>

        <h1
          className="font-serif font-light"
          style={{
            color: '#F9F9F9',
            fontSize: 'clamp(1.9rem, 5.1vw, 3.8rem)',
            minHeight: '2.5em',
            letterSpacing: '-0.015em',
            lineHeight: 1.14,
          }}
          aria-label={WELCOME}
        >
          <span aria-hidden="true">
            {shown}
            <span
              className="ml-1 inline-block align-middle"
              style={{
                width: '2px',
                height: '0.92em',
                backgroundColor: GOLD,
                animation: typing ? 'frensicCaret 1s steps(1) infinite' : 'none',
                opacity: typing ? 1 : 0,
              }}
            />
          </span>
        </h1>

        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: 1.05, ease }}
          className="mt-14"
        >
          <div className="mb-8 flex items-center justify-center gap-4">
            <span className="h-px w-12" style={{ backgroundColor: 'rgba(201,168,76,0.45)' }} />
            <span className="eyebrow" style={{ color: '#c4c4c4' }}>Choose your location</span>
            <span className="h-px w-12" style={{ backgroundColor: 'rgba(201,168,76,0.45)' }} />
          </div>

          <div className="grid gap-4 sm:grid-cols-2" style={{ perspective: '1000px' }}>
            {LOCATIONS.map((location, index) => (
              <LocationCard
                key={location.id}
                location={location}
                index={index}
                pending={pending}
                onPick={pick}
              />
            ))}
          </div>
        </motion.div>

        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.9, delay: 1.8 }}
          className="mt-12 text-sm"
          style={{ color: '#707070' }}
        >
          Prefer to speak to someone?{' '}
          <a href="tel:+2348037068065" style={{ color: GOLD }}>+234 803 706 8065</a>
        </motion.p>
      </div>
    </motion.div>
  );
}
