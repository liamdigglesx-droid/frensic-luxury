import { useEffect, useRef, useState } from 'react';
import { useScrollProgress } from '@/lib/threeD';

const GOLD = '#C9A84C';

/**
 * The hero as three receding planes instead of one flat photograph.
 *
 * Each plane sits on its own Z, so the pointer (or the scroll position, on a
 * phone) genuinely moves them at different rates. Everything is CSS transforms
 * on composited layers: no WebGL, no 3D library, nothing to download.
 */
export default function HeroScene({ panels, children }) {
  const scene = useRef(null);
  const [active, setActive] = useState(0);

  // The photographs cross-fade slowly enough to read as a held camera move.
  useEffect(() => {
    const timer = window.setInterval(() => setActive(index => (index + 1) % panels.length), 5200);
    return () => window.clearInterval(timer);
  }, [panels.length]);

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
    <div ref={scene} className="frensic-motion relative min-h-screen overflow-hidden" style={sceneStyle}>
      {/* Plane 1: the photograph, furthest back and slowest. */}
      <div
        className="absolute inset-0"
        style={{
          transform: 'translate3d(calc(var(--scene-x) * -14px), calc(var(--scene-y) * -10px), -120px) scale(1.12)',
          transition: 'transform 600ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        {panels.map((panel, index) => (
          <div
            key={panel.src}
            className="absolute inset-0"
            style={{
              backgroundImage: `url(${panel.src})`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
              opacity: index === active ? 1 : 0,
              transform: index === active ? 'scale(1)' : 'scale(1.06)',
              transition: 'opacity 1600ms ease, transform 6000ms ease',
            }}
          />
        ))}
        <div className="absolute inset-0" style={{ background: 'linear-gradient(to bottom, rgba(5,5,5,0.62) 0%, rgba(5,5,5,0.45) 42%, rgba(5,5,5,0.94) 100%)' }} />
      </div>

      {/* Plane 2: two translucent slabs that catch the light. They are the depth
          cue the eye reads first, and they frame the copy instead of decorating
          it. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 w-1/3 hidden lg:block"
        style={{
          transform: 'translate3d(calc(var(--scene-x) * 26px), calc(var(--scene-y) * 16px), 40px) skewY(-6deg)',
          transition: 'transform 700ms cubic-bezier(0.22, 1, 0.36, 1)',
          background: 'linear-gradient(120deg, rgba(201,168,76,0.13), transparent 62%)',
          borderRight: '1px solid rgba(201,168,76,0.18)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 right-0 w-1/4 hidden lg:block"
        style={{
          transform: 'translate3d(calc(var(--scene-x) * 18px), calc(var(--scene-y) * 24px), 80px) skewY(5deg)',
          transition: 'transform 700ms cubic-bezier(0.22, 1, 0.36, 1)',
          background: 'linear-gradient(240deg, rgba(255,255,255,0.07), transparent 60%)',
          borderLeft: '1px solid rgba(255,255,255,0.10)',
        }}
      />

      {/* Plane 3: the copy, closest to the viewer. */}
      <div
        className="relative z-10 flex min-h-screen flex-col items-center justify-end px-6 pb-20 lg:px-16 lg:pb-28 text-center"
        style={{ transform: 'translate3d(calc(var(--scene-x) * 8px), calc(var(--scene-y) * 5px), 120px)' }}
      >
        {children}
      </div>

      {/* Slide controls: small, quiet, and the only chrome on the photograph. */}
      <div className="absolute bottom-8 right-6 lg:right-16 z-20 flex items-center gap-3">
        {panels.map((panel, index) => (
          <button
            key={panel.src}
            type="button"
            aria-label={`Show ${panel.label || 'next'} photograph`}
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
