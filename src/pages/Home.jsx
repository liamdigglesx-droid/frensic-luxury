import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { LOCATIONS, chosenLocation, chooseLocation, clearLocation, subscribeToLocation } from '@/lib/locations';
import { GALLERY } from '@/lib/gallery';
import { useTilt } from '@/lib/threeD';
import { useTypewriter } from '@/hooks/useTypewriter';

const GOLD = '#C9A84C';
const ease = [0.22, 1, 0.36, 1];

// The photographs that cross-fade behind the welcome, in the order they appear.
// The property itself, photographed as it is handed over.
const BACKDROP = [
  { src: GALLERY[0].src, caption: 'The court at Durumi' },
  { src: GALLERY[1].src, caption: 'The main living room' },
  { src: GALLERY[4].src, caption: 'The dining room' },
  { src: GALLERY[5].src, caption: 'The staircase' },
  { src: GALLERY[2].src, caption: 'The Luxe Manor suite' },
];

const HOLD_MS = 6500;

/**
 * The home page is the welcome.
 *
 * Before anything else: the name, then the choice. Photographs of the property
 * cross-fade behind a black overlay, so the first thing a visitor sees is where
 * they would be staying rather than a slogan. Choosing a city takes them to that
 * city's services; the choice is remembered for the session and can be changed
 * from the same screen on return.
 */
export default function Home() {
  const navigate = useNavigate();
  const lensRef = useRef(null);
  const [index, setIndex] = useState(0);
  // A returning visitor who already chose still sees this screen, with their
  // city marked, rather than being bounced straight past it.
  const [remembered, setRemembered] = useState(() => chosenLocation());
  const [pending, setPending] = useState(null);

  useEffect(() => subscribeToLocation(() => setRemembered(chosenLocation())), []);

  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return undefined;
    const timer = window.setInterval(() => setIndex(current => (current + 1) % BACKDROP.length), HOLD_MS);
    return () => window.clearInterval(timer);
  }, []);

  // The pointer moves the copy by a few pixels at most, never the page. It is
  // cleared on leave so nothing stays nudged off-centre, and it is skipped
  // entirely for a visitor who has asked for less motion.
  const follow = (event) => {
    const node = lensRef.current;
    if (!node) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return;
    const rect = node.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width - 0.5) * 12;
    const y = ((event.clientY - rect.top) / rect.height - 0.5) * 8;
    node.style.setProperty('--lens-x', `${x.toFixed(1)}px`);
    node.style.setProperty('--lens-y', `${y.toFixed(1)}px`);
  };

  const release = () => {
    const node = lensRef.current;
    if (!node) return;
    node.style.setProperty('--lens-x', '0px');
    node.style.setProperty('--lens-y', '0px');
  };

  const choose = (location) => {
    const chosen = chooseLocation(location.id);
    setPending(chosen.id);
    // Let the card show it was chosen before the page changes.
    window.setTimeout(() => navigate(`/${chosen.id}`), 380);
  };

  return (
    <div className="frensic-stage relative flex flex-col overflow-hidden" style={{ backgroundColor: '#050505' }}>
      <Backdrop index={index} />

      <div
        ref={lensRef}
        onPointerMove={follow}
        onPointerLeave={release}
        className="frensic-stage-copy relative z-10 flex flex-1 flex-col items-center justify-center px-5 text-center sm:px-8"
      >
        {/* The stage is exactly one screen, so its spacing is set here in rem
            rather than with Tailwind's mt-* ladder: a phone that cannot fit the
            whole gesture should lose a line of prose, not the choice cards. */}
        <Greeting />

        <p className="frensic-stage-lede" style={{ color: '#dedede', textShadow: '0 1px 14px rgba(0,0,0,0.95)' }}>
          Serviced apartments and chauffeur-driven cars. Choose where you are looking.
        </p>

        <div className="frensic-stage-choice">
          <div className="frensic-stage-rule">
            <span className="frensic-stage-rule-line" />
            <span className="eyebrow" style={{ color: '#e4e4e4' }}>Choose your location</span>
            <span className="frensic-stage-rule-line" />
          </div>

          <div className="frensic-choice-grid" style={{ perspective: '1100px' }}>
            {LOCATIONS.map(location => (
              <LocationCard
                key={location.id}
                location={location}
                remembered={remembered?.id === location.id}
                pending={pending === location.id}
                onPick={choose}
              />
            ))}
          </div>
        </div>

        <p className="frensic-stage-call" style={{ color: '#9a9a9a' }}>
          Prefer to speak to someone?{' '}
          <a href="tel:+2348037068065" style={{ color: GOLD }}>+234 803 706 8065</a>
        </p>
      </div>

      <BackdropControls index={index} onSelect={setIndex} />
    </div>
  );
}

// The greeting, line by line, as it is written on the screen. It types in this
// order and erases in reverse: eyebrow, then the name, then the two words that
// say what it is. The first string is set in caps by CSS, so the typed text and
// the rendered text are the same characters.
const GREETING = [
  'Luxury Apartments & Automobile Rental',
  'Welcome to Frensic',
  'Luxury Apartments',
];

/**
 * The greeting, typed.
 *
 * All three lines write themselves in one continuous pass — "Welcome to
 * Frensic" finishes before "Luxury Apartments" begins — and then the block
 * erases from the last letter back, and starts again.
 *
 * The lines are in normal flow, so each one occupies its own line box and they
 * cannot collide: the headline previously sat on top of its own second line
 * because that line had been collapsed to reserve width. Width is not reserved
 * here because nothing below the greeting depends on its final width.
 *
 * "Luxury" is the emphasised word: a rich two-tone gold with a soft bloom, not
 * a gradient sweep. The sweep spent most of its cycle at the dark end of the
 * ramp, which read as a brown smudge rather than as gold.
 */
function Greeting() {
  const { visible, active, cursor } = useTypewriter(GREETING);
  const [eyebrow, name, what] = visible;

  return (
    <h1
      className="frensic-greeting"
      // One steady accessible name: a screen reader should hear the greeting
      // once, not once per letter.
      aria-label="Welcome to Frensic Luxury Apartments"
      style={{ transform: 'translate3d(var(--lens-x, 0px), var(--lens-y, 0px), 0)' }}
    >
      {/* The eyebrow. It is not a heading of its own: it is the first line of
          the greeting and types as part of it. */}
      <span className="frensic-greeting-eyebrow" aria-hidden="true">
        {eyebrow}
        <Cursor on={cursor && active === 0} light />
      </span>

      <span className="frensic-greeting-name" aria-hidden="true">
        {name}
        <Cursor on={cursor && active === 1} />
      </span>

      <span className="frensic-greeting-what" aria-hidden="true">
        <span className="frensic-luxury">
          {what.slice(0, Math.min(what.length, 6))}
        </span>
        {what.length > 6 && <span className="frensic-rest">{what.slice(6)}</span>}
        <Cursor on={cursor && active === 2} />
      </span>
    </h1>
  );
}

// The block cursor. It sits inline after the last character written, with no
// margin, so the words do not shuffle sideways as it appears and disappears.
function Cursor({ on, light = false }) {
  return (
    <span
      className={`frensic-cursor${on ? '' : ' is-off'}${light ? ' is-light' : ''}`}
      aria-hidden="true"
    />
  );
}

/**
 * The photographs, cross-fading on a black overlay.
 *
 * Each plate is a real <img>, so a file that fails simply leaves the previous
 * photograph in place instead of flashing an empty frame. The overlay is heaviest
 * where the copy sits and lightest at the edges, so the room reads through while
 * the words stay legible.
 */
function Backdrop({ index }) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {BACKDROP.map((shot, i) => (
        <img
          key={shot.src}
          src={shot.src}
          alt=""
          fetchPriority={i === 0 ? 'high' : 'low'}
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover"
          style={{
            opacity: i === index ? 1 : 0,
            // A slow push in and out: depth without any lateral travel.
            transform: i === index ? 'scale(1.06)' : 'scale(1.02)',
            transition: 'opacity 1800ms ease, transform 9000ms ease',
          }}
        />
      ))}
      {/* The black overlay: a vignette rather than a flat wash, so the room is
          visible at the edges and the middle carries the greeting. */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse at 50% 42%, rgba(5,5,5,0.90) 0%, rgba(5,5,5,0.78) 42%, rgba(5,5,5,0.62) 72%, rgba(5,5,5,0.92) 100%)',
        }}
      />
      <div
        className="absolute inset-0"
        style={{ background: 'linear-gradient(to bottom, rgba(5,5,5,0.86) 0%, rgba(5,5,5,0.1) 26%, rgba(5,5,5,0.2) 70%, rgba(5,5,5,0.96) 100%)' }}
      />
      <span className="sr-only">Photographs of the Frensic apartments: {BACKDROP.map(shot => shot.caption).join(', ')}</span>
    </div>
  );
}

// Small bars at the foot of the screen: which photograph is showing, and the
// way to step through them. They are the only chrome on an otherwise full-bleed
// picture.
function BackdropControls({ index, onSelect }) {
  return (
    <div className="relative z-10 flex items-center justify-center gap-2 pb-7">
      {BACKDROP.map((shot, i) => (
        <button
          key={shot.src}
          type="button"
          aria-label={`Show ${shot.caption}`}
          aria-current={i === index}
          onClick={() => onSelect(i)}
          className="h-[2px] transition-all"
          style={{ width: i === index ? 34 : 12, backgroundColor: i === index ? GOLD : 'rgba(255,255,255,0.32)' }}
        />
      ))}
    </div>
  );
}

function LocationCard({ location, remembered, pending, onPick }) {
  const tilt = useTilt({ max: 8, scale: 1.025 });
  // "Available" means we can show real services; "bookable" means we can take a
  // reservation. Uyo is the first without being the second.
  const isLive = location.available && location.bookable;

  return (
    <button
      {...tilt}
      type="button"
      onClick={() => onPick(location)}
      aria-label={`Choose ${location.name}`}
      className="frensic-motion group relative flex flex-col items-start gap-3 px-6 py-6 text-left sm:px-7 sm:py-7"
      style={{
        backgroundColor: pending || remembered ? 'rgba(201,168,76,0.14)' : 'rgba(5,5,5,0.66)',
        border: `1px solid ${pending || remembered ? GOLD : 'rgba(255,255,255,0.16)'}`,
        backdropFilter: 'blur(14px)',
        transformStyle: 'preserve-3d',
        transform: 'rotateX(var(--tilt-x, 0deg)) rotateY(var(--tilt-y, 0deg)) scale(var(--lift, 1))',
        transition: 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1), border-color 300ms ease, background-color 300ms ease',
      }}
    >
      <div
        className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
        style={{ background: 'radial-gradient(circle at var(--glare-x, 50%) var(--glare-y, 50%), rgba(201,168,76,0.18), transparent 62%)' }}
      />
      <span className="flex w-full items-center justify-between gap-2">
        <span className="eyebrow" style={{ color: GOLD }}>{location.region}</span>
        {isLive
          ? <ArrowRight size={16} className="transition-transform duration-300 group-hover:translate-x-1" style={{ color: GOLD }} />
          : <span className="eyebrow" style={{ color: '#bdbdbd' }}>Opening soon</span>}

      </span>

      <span className="font-serif text-3xl font-light" style={{ color: '#F9F9F9' }}>{location.name}</span>
      <span className="text-sm leading-relaxed" style={{ color: '#b4b4b4' }}>{location.tagline}</span>

      {remembered && (
        <span className="eyebrow mt-1" style={{ color: '#d9d9d9' }}>Your last choice</span>
      )}
    </button>
  );
}

// Used by the city pages to send a visitor back here.
export { clearLocation, ease };
