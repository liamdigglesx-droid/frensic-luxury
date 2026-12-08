import { useEffect, useRef, useState } from 'react';
import { useScrollProgress } from '@/lib/threeD';

const GOLD = '#C9A84C';
const ease = 'cubic-bezier(0.22, 1, 0.36, 1)';

/**
 * The hero as three receding planes instead of one flat photograph.
 *
 * Each plane sits on its own Z, so the pointer (or the scroll position, on a
 * phone) genuinely moves them at different rates. Everything is CSS transforms
 * on composited layers: no WebGL, no 3D library, nothing to download.
 *
 * Layout note: the copy is centred in the space above the booking bar, not
 * pinned to the bottom of the viewport. Pinning it to the bottom pushed the
 * headline up underneath the fixed navbar on a phone, where the logo and the
 * first line overlapped.
 */
export default function HeroScene({ panels, children, position = 'center' }) {
  const scene = useRef(null);
  const [active, setActive] = useState(0);

  // The photographs cross-fade slowly enough to read as a held camera move.
  // A single photograph does not call for a timer that swaps it for itself.
  useEffect(() => {
    if (panels.length < 2) return undefined;
    const timer = window.setInterval(() => setActive(index => (index + 1) % panels.length), 5200);
    return () => window.clearInterval(timer);
  }, [panels.length]);

  // Warm the first photograph only: the rest cross-fade in behind it.
  useEffect(() => {
    if (!panels[0]) return undefined;
    const image = new window.Image();
    image.src = panels[0].src;
    return () => { image.src = ''; };
  }, [panels]);

  const scroll = useScrollProgress();

  useEffect(() => {
    const node = scene.current;
    if (!node) return undefined;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return undefined;

    let frame = 0;
    const onMove = (event) => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const x = (event.clientX / window.innerWidth - 0.5) * 2;
        const y = (event.clientY / window.innerHeight - 0.5) * 2;
        node.style.setProperty('--scene-x', x.toFixed(3));
        node.style.setProperty('--scene-y', y.toFixed(3));
      });
    };
    node.addEventListener('pointermove', onMove);
    return () => {
      node.removeEventListener('pointermove', onMove);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  // Scrolling lifts the scene away rather than revealing it behind a veil.
  const sceneStyle = {
    '--scene-x': 0,
    '--scene-y': 0,
    transform: `perspective(1400px) translate3d(0, ${Math.min(scroll, 1.4) * -14}vh, 0)`,
  };

  return (
    <div
      ref={scene}
      className="frensic-motion frensic-hero relative flex min-h-[100svh] flex-col overflow-hidden"
      style={sceneStyle}
    >
      {/* Plane 1: the photograph, furthest back and slowest. Rendered as real
          <img> plates rather than CSS backgrounds, so a slow or missing file
          degrades to whatever has already loaded instead of leaving the hero
          as an empty dark rectangle. */}
      <div
        className="absolute inset-0"
        style={{
          transform: 'translate3d(calc(var(--scene-x) * -14px), calc(var(--scene-y) * -10px), -120px) scale(1.12)',
          transition: `transform 600ms ${ease}`,
        }}
      >
        {panels.map((panel, index) => (
          <img
            key={panel.src}
            src={panel.src}
            alt=""
            aria-hidden="true"
            fetchPriority={index === 0 ? 'high' : 'low'}
            decoding="async"
            className="absolute inset-0 h-full w-full object-cover"
            style={{
              // A portrait photograph of a building is held on its facade
              // rather than cropped to whatever the middle of the frame is.
              objectPosition: position,
              opacity: index === active ? 1 : 0,
              transform: index === active ? 'scale(1)' : 'scale(1.06)',
              transition: 'opacity 1600ms ease, transform 6000ms ease',
            }}
          />
        ))}
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(to bottom, rgba(5,5,5,0.78) 0%, rgba(5,5,5,0.42) 24%, rgba(5,5,5,0.44) 58%, rgba(5,5,5,0.92) 100%)',
          }}
        />
      </div>

      {/* Plane 2: two translucent slabs that catch the light. They are the depth
          cue the eye reads first, and they frame the copy instead of decorating
          it. Wide screens only, where there is room either side of the text. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 hidden w-1/3 lg:block"
        style={{
          transform: 'translate3d(calc(var(--scene-x) * 26px), calc(var(--scene-y) * 16px), 40px) skewY(-6deg)',
          transition: `transform 700ms ${ease}`,
          background: 'linear-gradient(120deg, rgba(201,168,76,0.13), transparent 62%)',
          borderRight: '1px solid rgba(201,168,76,0.18)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 right-0 hidden w-1/4 lg:block"
        style={{
          transform: 'translate3d(calc(var(--scene-x) * 18px), calc(var(--scene-y) * 24px), 80px) skewY(5deg)',
          transition: `transform 700ms ${ease}`,
          background: 'linear-gradient(240deg, rgba(255,255,255,0.07), transparent 60%)',
          borderLeft: '1px solid rgba(255,255,255,0.10)',
        }}
      />

      {/* Plane 3: the copy, closest to the viewer. */}
      <div
        data-hero-copy
        className="frensic-hero-copy relative z-10 flex flex-1 flex-col items-center justify-center px-5 pb-5 text-center sm:px-8 sm:pb-8"
        style={{ transform: 'translate3d(calc(var(--scene-x) * 4px), calc(var(--scene-y) * 3px), 120px)' }}
      >
        {children}
      </div>

      {/* Slide controls: small, quiet, and the only chrome on the photograph.
          Wide screens only: on a phone the booking bar reaches the bottom edge,
          and the photographs advance on their own. */}
      <div className="absolute bottom-6 right-16 z-20 hidden items-center gap-3 lg:flex">
        {panels.map((panel, index) => (
          <button
            key={panel.src}
            type="button"
            aria-label={`Show ${panel.label || 'next'} photograph`}
            aria-current={index === active}
            onClick={() => setActive(index)}
            className="h-[2px] transition-all"
            style={{
              width: index === active ? 40 : 18,
              backgroundColor: index === active ? GOLD : 'rgba(255,255,255,0.28)',
            }}
          />
        ))}
      </div>
    </div>
  );
}
