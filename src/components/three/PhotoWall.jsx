import { useRef } from 'react';
import { motion, useScroll, useTransform, useReducedMotion } from 'framer-motion';
import { useTilt } from '@/lib/threeD';

const GOLD = '#C9A84C';
const ease = [0.22, 1, 0.36, 1];

/**
 * A moving strip of photographs.
 *
 * The row is rendered twice and slid by exactly half its own width, so the
 * second copy takes the first one's place without a seam. Pointing at it stops
 * the drift (the photograph you want to look at should not walk away), and the
 * duplicated half is hidden from assistive technology. Nothing is rendered at
 * all for a visitor who has asked for reduced motion: they get one static row
 * instead of a marquee.
 */
export function ImageMarquee({ images, seconds = 48, reversed = false }) {
  const reduced = useReducedMotion();
  const row = [...images, ...images];

  return (
    <div className="frensic-motion group relative overflow-hidden" style={{ backgroundColor: '#080808' }}>
      {/* The edges fade rather than cutting off mid-photograph. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 z-10 w-12 sm:w-24"
        style={{ background: 'linear-gradient(to right, #050505, transparent)' }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 right-0 z-10 w-12 sm:w-24"
        style={{ background: 'linear-gradient(to left, #050505, transparent)' }}
      />

      {reduced ? (
        <div className="flex gap-3 overflow-x-auto px-6 py-6">
          {images.map(image => (
            <Plate key={image.src} image={image} className="w-64 flex-shrink-0" />
          ))}
        </div>
      ) : (
        <div
          className="flex w-max gap-3 py-6 group-hover:[animation-play-state:paused]"
          style={{
            animation: `frensicMarquee ${seconds}s linear infinite${reversed ? ' reverse' : ''}`,
            willChange: 'transform',
          }}
        >
          {row.map((image, index) => (
            <Plate
              key={`${image.src}-${index}`}
              image={image}
              aria-hidden={index >= images.length ? 'true' : undefined}
              className="w-[62vw] flex-shrink-0 sm:w-[38vw] lg:w-[26vw]"
            />
          ))}
        </div>
      )}
    </div>
  );
}

function Plate({ image, className = '', ...rest }) {
  return (
    <figure className={`relative overflow-hidden ${className}`} {...rest}>
      <img
        src={image.src}
        alt={image.alt}
        loading="lazy"
        decoding="async"
        className="aspect-[4/5] w-full object-cover transition-transform duration-[1200ms] ease-out hover:scale-[1.05]"
      />
      <figcaption
        className="absolute inset-x-0 bottom-0 px-4 pb-4 pt-10 text-xs"
        style={{ background: 'linear-gradient(to top, rgba(5,5,5,0.9), transparent)', color: '#e2e2e2' }}
      >
        {image.caption}
      </figcaption>
    </figure>
  );
}

/**
 * A wall of photographs that responds to where you are on the page.
 *
 * Each column travels at a slightly different speed as the wall passes through
 * the viewport, and each frame tilts towards the pointer on its own. This is
 * the effect the home page was missing: still photographs arranged as a flat
 * grid read as a gallery export, whereas a wall that shifts under the scroll
 * reads as something built for the page.
 */
export function PhotoWall({ columns, className = '' }) {
  const ref = useRef(null);
  const reduced = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start end', 'end start'] });

  // Small, opposed travel: enough to feel the wall move, not enough to make
  // anyone seasick while reading the rest of the page.
  const near = useTransform(scrollYProgress, [0, 1], [0, -34]);
  const mid = useTransform(scrollYProgress, [0, 1], [0, 22]);
  const far = useTransform(scrollYProgress, [0, 1], [0, -52]);
  const travel = [near, mid, far, near];

  return (
    <div ref={ref} className={`grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-4 ${className}`}>
      {columns.map((column, columnIndex) => (
        <motion.div
          key={columnIndex}
          className={`flex flex-col gap-2 sm:gap-3 ${columnIndex % 2 === 1 ? 'md:pt-10' : ''}`}
          style={reduced ? undefined : { y: travel[columnIndex % travel.length] }}
        >
          {column.map(image => (
            <PhotoFrame key={image.src} image={image} />
          ))}
        </motion.div>
      ))}
    </div>
  );
}

function PhotoFrame({ image }) {
  const tilt = useTilt({ max: 5, scale: 1.02 });

  return (
    <motion.figure
      {...tilt}
      initial={{ opacity: 0, scale: 0.96 }}
      whileInView={{ opacity: 1, scale: 1 }}
      viewport={{ once: true, margin: '-40px' }}
      transition={{ duration: 0.8, ease }}
      className="frensic-motion relative overflow-hidden"
      style={{
        transformStyle: 'preserve-3d',
        transform: 'rotateX(var(--tilt-x, 0deg)) rotateY(var(--tilt-y, 0deg)) scale(var(--lift, 1))',
        transition: 'transform 300ms cubic-bezier(0.22, 1, 0.36, 1)',
        border: '1px solid rgba(255,255,255,0.08)',
      }}
    >
      <img
        src={image.src}
        alt={image.alt}
        loading="lazy"
        decoding="async"
        className={`w-full object-cover ${image.tall ? 'aspect-[3/4]' : 'aspect-[4/3]'}`}
      />
      <div
        className="pointer-events-none absolute inset-0"
        style={{ background: 'linear-gradient(to top, rgba(5,5,5,0.55), transparent 60%)' }}
      />
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(circle at var(--glare-x, 50%) var(--glare-y, 0%), rgba(255,236,190,0.22), transparent 55%)`,
          opacity: 'var(--glare, 0)',
          transition: 'opacity 300ms ease',
        }}
      />
      {image.caption && (
        <figcaption className="absolute inset-x-0 bottom-0 p-4" style={{ transform: 'translateZ(18px)' }}>
          <span className="eyebrow" style={{ color: GOLD }}>{image.caption}</span>
        </figcaption>
      )}
    </motion.figure>
  );
}
