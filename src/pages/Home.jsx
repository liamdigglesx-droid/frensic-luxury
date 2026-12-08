import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { LOCATIONS, chosenLocation, chooseLocation, clearLocation, subscribeToLocation } from '@/lib/locations';
import { GALLERY } from '@/lib/gallery';
import { useTilt } from '@/lib/threeD';
import { TYPED_LINE, useTypewriter } from '@/hooks/useTypewriter';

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
        <p className="frensic-stage-eyebrow eyebrow" style={{ color: GOLD }}>
          Luxury Apartments &amp; Automobile Rental
        </p>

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

/**
 * The greeting.
 *
 * "Welcome to Frensic" is set in white and types itself out, then erases and
 * begins again. "Luxury Apartments" is the fixed line beneath it: the word
 * Luxury is the one full-colour element on the screen, and it is kept alive by
 * a slow gold sweep and a soft bloom rather than by moving, so it reads as
 * emphasis and not as a blinking advert. The line above is given the same
 * metrics measured in caps so nothing below it jumps when the typing changes
 * its width — the block is the same size at every frame.
 */
function Greeting() {
  const { typed, caret } = useTypewriter();

  return (
    <h1
      className="frensic-greeting font-serif"
      // One steady accessible name. Without it a screen reader would hear the
      // greeting again for every letter that lands, and twice over because the
      // complete sentence is also present to reserve the width.
      aria-label="Welcome to Frensic Luxury Apartments"
      style={{
        fontSize: 'clamp(2.05rem, 7.2vw, 4.6rem)',
        fontWeight: 700,
        letterSpacing: '-0.03em',
        lineHeight: 1.04,
        transform: 'translate3d(var(--lens-x, 0px), var(--lens-y, 0px), 0)',
        transition: 'transform 420ms cubic-bezier(0.22, 1, 0.36, 1)',
      }}
    >
      {/* The white line. Its width is measured from the finished sentence, so
          the underline and the line below it never shift as letters arrive. */}
      <span className="frensic-typed-line" data-line={TYPED_LINE} aria-hidden="true">
        <span className="frensic-typed">
          {typed}
          <span className={`frensic-caret${caret ? '' : ' is-resting'}`} />
        </span>
      </span>

      <span className="frensic-luxury-line" aria-hidden="true">
        <span className="frensic-luxury">Luxury</span>{' '}
        <span className="frensic-rest">Apartments</span>
      </span>
    </h1>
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
