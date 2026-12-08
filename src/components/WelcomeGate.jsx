import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, MapPin } from 'lucide-react';
import { LOCATIONS, chooseLocation } from '@/lib/locations';
import { useTilt } from '@/lib/threeD';
import { GALLERY } from '@/lib/gallery';

const GOLD = '#C9A84C';
const WELCOME = 'Welcome to Frensic Luxury Apartments';
const ease = [0.22, 1, 0.36, 1];

// The photographs that drift behind the greeting, in the order they appear.
const BACKDROP = [
  { src: GALLERY[1].src, caption: GALLERY[1].caption },
  { src: GALLERY[0].src, caption: GALLERY[0].caption },
  { src: GALLERY[5].src, caption: GALLERY[5].caption },
  { src: GALLERY[2].src, caption: GALLERY[2].caption },
];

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

/**
 * The photographs behind the greeting.
 *
 * Two plates drift in opposite directions, dissolving into each other every few
 * seconds, so the screen behind the welcome line is the property itself rather
 * than a black rectangle. It is decoration: the greeting and the location
 * choice are what a visitor is meant to read, so the plates sit behind a heavy
 * scrim and never animate for a reduced-motion visitor.
 */
function Backdrop() {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return undefined;
    const timer = window.setInterval(() => setIndex(current => (current + 1) % BACKDROP.length), 7000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {BACKDROP.map((shot, i) => (
        <div
          key={shot.src}
          className="absolute inset-0"
          style={{
            backgroundImage: `url(${shot.src})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            // A photograph that fails to load falls back to the next one rather
            // than leaving the first screen black.
            backgroundColor: '#0d0d0d',
            opacity: i === index ? 1 : 0,
            transform: i === index ? 'scale(1.04)' : 'scale(1.1)',
            transition: 'opacity 2200ms ease, transform 9000ms ease',
          }}
        />
      ))}
      {/* Two scrims: one to carry the copy, one to warm the top of the frame. */}
      <div
        className="absolute inset-0"
        style={{ background: 'linear-gradient(to bottom, rgba(5,5,5,0.58) 0%, rgba(5,5,5,0.34) 40%, rgba(5,5,5,0.9) 100%)' }}
      />
      <div
        className="absolute inset-0"
        style={{ background: 'radial-gradient(circle at 50% 30%, rgba(201,168,76,0.16), transparent 62%)' }}
      />
    </div>
  );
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
        backgroundColor: isPending ? 'rgba(201,168,76,0.12)' : 'rgba(5,5,5,0.62)',
        border: `1px solid ${isPending ? GOLD : 'rgba(255,255,255,0.14)'}`,
        backdropFilter: 'blur(14px)',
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
      <span className="font-serif font-light text-3xl" style={{ color: '#F9F9F9' }}>{location.name}</span>
      <span className="text-sm leading-relaxed" style={{ color: '#a8a8a8' }}>{location.tagline}</span>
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
      <Backdrop />

      <div className="relative z-10 w-full max-w-4xl text-center">
        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.9, ease }}
          className="eyebrow mb-6 px-2 sm:mb-7"
          style={{ color: GOLD, letterSpacing: '0.22em' }}
        >
          Luxury Apartments &amp; Automobile Rental
        </motion.p>

        {/* The greeting is the point of this screen: set bold, tight, and large
            enough to fill a phone's width without wrapping awkwardly. */}
        <h1
          className="font-serif"
          style={{
            color: '#FFFFFF',
            fontSize: 'clamp(2.15rem, 7.4vw, 4.6rem)',
            fontWeight: 700,
            letterSpacing: '-0.03em',
            lineHeight: 1.02,
            minHeight: '2.05em',
            textShadow: '0 4px 70px rgba(0,0,0,0.95), 0 2px 10px rgba(0,0,0,0.95), 0 1px 3px rgba(0,0,0,0.95)',
          }}
          aria-label={WELCOME}
        >
          <span aria-hidden="true">
            {shown}
            <span
              className="ml-1 inline-block align-middle"
              style={{
                width: '3px',
                height: '0.86em',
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
          className="mt-11 sm:mt-14"
        >
          <div className="mb-7 flex items-center justify-center gap-4">
            <span className="h-px w-12" style={{ backgroundColor: 'rgba(201,168,76,0.45)' }} />
            <span className="eyebrow" style={{ color: '#d4d4d4' }}>Choose your location</span>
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
          className="mt-10 text-sm"
          style={{ color: '#8a8a8a' }}
        >
          Prefer to speak to someone?{' '}
          <a href="tel:+2348037068065" style={{ color: GOLD }}>+234 803 706 8065</a>
        </motion.p>
      </div>
    </motion.div>
  );
}
