import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ChevronLeft, ChevronRight, X, Expand } from 'lucide-react';
import { useTilt } from '@/lib/threeD';

const GOLD = '#C9A84C';
const ease = [0.22, 1, 0.36, 1];

/**
 * A coverflow carousel built from the property's own photographs.
 *
 * The active plate sits forward on its own Z, its neighbours fall away on a
 * shared perspective, and the whole strip drifts under the pointer. Because
 * every plate carries the same `perspective` origin, moving between slides
 * reads as one object turning rather than a slideshow swapping images.
 *
 * Autoplay is slow, pauses on hover, on focus and while the lightbox is open,
 * and is switched off entirely for reduced-motion visitors.
 */
export default function GalleryCarousel({ shots, seconds = 6.5 }) {
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const [paused, setPaused] = useState(false);
  const reduced = useReducedMotion();
  const region = useRef(null);
  const tilt = useTilt({ max: 4, scale: 1 });

  const count = shots.length;
  const go = useCallback(direction => {
    setIndex(current => (current + direction + count) % count);
  }, [count]);

  useEffect(() => {
    if (reduced || paused || open) return undefined;
    const timer = window.setInterval(() => setIndex(current => (current + 1) % count), seconds * 1000);
    return () => window.clearInterval(timer);
  }, [reduced, paused, open, count, seconds]);

  // Arrow keys work whether the strip or the lightbox has focus.
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'ArrowLeft') go(-1);
      if (event.key === 'ArrowRight') go(1);
      if (event.key === 'Escape') setOpen(false);
    };
    const node = region.current;
    if (!node) return undefined;
    node.addEventListener('keydown', onKey);
    return () => node.removeEventListener('keydown', onKey);
  }, [go]);

  const active = shots[index];

  return (
    <div
      ref={region}
      {...tilt}
      role="group"
      aria-roledescription="carousel"
      aria-label="Photographs of the apartments"
      tabIndex={0}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="frensic-motion relative select-none"
    >
      {/* The stage. Height is driven by the viewport so a phone still shows the
          photograph larger than the chrome around it. */}
      <div
        className="relative mx-auto h-[72vw] max-h-[660px] min-h-[320px] w-full"
        style={{ perspective: '1600px', perspectiveOrigin: '50% 45%' }}
      >
        {shots.map((shot, i) => {
          // Offset from the active plate, wrapped so the strip is endless.
          let offset = i - index;
          if (offset > count / 2) offset -= count;
          if (offset < -count / 2) offset += count;
          const distance = Math.abs(offset);
          const hidden = distance > 2;

          return (
            <motion.figure
              key={shot.src}
              aria-hidden={offset !== 0}
              initial={false}
              animate={{
                x: `${offset * 52}%`,
                z: offset === 0 ? 140 : -150 * distance,
                rotateY: offset * -24,
                scale: offset === 0 ? 1 : 0.8,
                opacity: hidden ? 0 : 1,
              }}
              transition={{ duration: 0.85, ease }}
              className="absolute inset-0 m-auto h-full w-[80%] sm:w-[72%] lg:w-[64%]"
              style={{
                // Paint order decides who wins when two plates overlap. A CSS
                // filter used to dim the neighbours, but a filter flattens 3D
                // rendering: translateZ stopped mattering and the plates were
                // painted in DOM order, so the later ones covered the active
                // one. Depth is now written into the stacking order directly.
                zIndex: distance === 0 ? 30 : 20 - distance,
                pointerEvents: offset === 0 ? 'auto' : 'none',
                border: `1px solid ${offset === 0 ? 'rgba(201,168,76,0.4)' : 'rgba(255,255,255,0.07)'}`,
                boxShadow: offset === 0
                  ? '0 40px 90px rgba(0,0,0,0.75), 0 0 0 1px rgba(201,168,76,0.18)'
                  : '0 20px 50px rgba(0,0,0,0.5)',
              }}
            >
              <img
                src={shot.src}
                srcSet={`${shot.thumb} 640w, ${shot.src} 1600w`}
                sizes="(min-width: 1024px) 62vw, (min-width: 640px) 70vw, 78vw"
                alt={shot.alt}
                loading={distance < 2 ? 'eager' : 'lazy'}
                decoding="async"
                className="h-full w-full object-cover"
              />
              <div
                className="pointer-events-none absolute inset-0"
                style={{ background: 'linear-gradient(to top, rgba(5,5,5,0.82), rgba(5,5,5,0) 55%)' }}
              />
              {offset !== 0 && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0"
                  style={{ backgroundColor: 'rgba(5,5,5,0.55)' }}
                />
              )}
              {offset === 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => setOpen(true)}
                    aria-label={`Open “${shot.caption}” full screen`}
                    className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center transition-colors"
                    style={{ backgroundColor: 'rgba(5,5,5,0.6)', color: '#F9F9F9', border: '1px solid rgba(255,255,255,0.18)' }}
                  >
                    <Expand size={15} />
                  </button>
                  <figcaption className="absolute inset-x-0 bottom-0 p-5 sm:p-7">
                    <p className="eyebrow mb-2" style={{ color: GOLD }}>
                      {String(index + 1).padStart(2, '0')} / {String(count).padStart(2, '0')}
                    </p>
                    <p className="font-serif text-xl font-light sm:text-2xl" style={{ color: '#F9F9F9' }}>
                      {shot.caption}
                    </p>
                  </figcaption>
                </>
              )}
            </motion.figure>
          );
        })}
      </div>

      {/* Controls sit below the stage rather than on top of it. */}
      <div className="mt-6 flex items-center justify-between gap-4">
        <div className="flex gap-2">
          <CarouselButton label="Previous photograph" onClick={() => go(-1)}><ChevronLeft size={18} /></CarouselButton>
          <CarouselButton label="Next photograph" onClick={() => go(1)}><ChevronRight size={18} /></CarouselButton>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-1.5" role="tablist" aria-label="Choose a photograph">
          {shots.map((shot, i) => (
            <button
              key={shot.src}
              type="button"
              role="tab"
              aria-selected={i === index}
              aria-label={shot.caption}
              onClick={() => setIndex(i)}
              className="h-1 transition-all"
              style={{
                width: i === index ? 26 : 10,
                backgroundColor: i === index ? GOLD : 'rgba(255,255,255,0.22)',
              }}
            />
          ))}
        </div>
      </div>

      <AnimatePresence>
        {open && (
          <Lightbox shot={active} onClose={() => setOpen(false)} onPrev={() => go(-1)} onNext={() => go(1)} />
        )}
      </AnimatePresence>
    </div>
  );
}

function CarouselButton({ label, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="flex h-11 w-11 items-center justify-center transition-colors"
      style={{ border: '1px solid rgba(255,255,255,0.16)', color: '#F9F9F9' }}
      onMouseEnter={e => { e.currentTarget.style.borderColor = GOLD; e.currentTarget.style.color = GOLD; }}
      onMouseLeave={e => { e.currentTarget.style.borderColor = 'rgba(255,255,255,0.16)'; e.currentTarget.style.color = '#F9F9F9'; }}
    >
      {children}
    </button>
  );
}

function Lightbox({ shot, onClose, onPrev, onNext }) {
  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label={shot.caption}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.3, ease }}
      className="fixed inset-0 z-[120] flex flex-col items-center justify-center p-4 sm:p-8"
      style={{ backgroundColor: 'rgba(3,3,3,0.96)' }}
      onClick={onClose}
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close photograph"
        className="absolute right-4 top-4 flex h-11 w-11 items-center justify-center"
        style={{ border: '1px solid rgba(255,255,255,0.2)', color: '#F9F9F9' }}
      >
        <X size={18} />
      </button>

      <motion.img
        key={shot.src}
        src={shot.src}
        alt={shot.alt}
        initial={{ opacity: 0, scale: 0.97 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.4, ease }}
        onClick={event => event.stopPropagation()}
        className="max-h-[80vh] w-auto max-w-full object-contain"
      />

      <div className="mt-5 flex items-center gap-5" onClick={event => event.stopPropagation()}>
        <CarouselButton label="Previous photograph" onClick={onPrev}><ChevronLeft size={18} /></CarouselButton>
        <p className="text-sm" style={{ color: '#b8b8b8' }}>{shot.caption}</p>
        <CarouselButton label="Next photograph" onClick={onNext}><ChevronRight size={18} /></CarouselButton>
      </div>
    </motion.div>
  );
}
