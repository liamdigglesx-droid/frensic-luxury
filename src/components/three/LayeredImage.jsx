import { useTilt } from '@/lib/threeD';

/**
 * A photograph presented as an object rather than a rectangle: it tilts towards
 * the pointer, the frame sits in front of it, and a warm glare sweeps across as
 * the light would across glass. Pure CSS 3D, so it costs one composited layer
 * and no WebGL context on a guest's phone.
 */
export default function LayeredImage({
  src,
  alt = '',
  className = '',
  aspect = 'aspect-[4/3]',
  caption = null,
  depth = 26,
  children = null,
}) {
  const tilt = useTilt({ max: 7 });

  return (
    <div
      {...tilt}
      className={`frensic-motion group relative ${aspect} ${className}`}
      style={{
        perspective: '1200px',
        transformStyle: 'preserve-3d',
      }}
    >
      <div
        className="absolute inset-0 overflow-hidden"
        style={{
          transform: 'rotateX(var(--tilt-x, 0deg)) rotateY(var(--tilt-y, 0deg)) scale(var(--lift, 1))',
          transition: 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)',
          transformStyle: 'preserve-3d',
          border: '1px solid rgba(255,255,255,0.09)',
        }}
      >
        <img
          src={src}
          alt={alt}
          loading="lazy"
          className="h-full w-full object-cover"
          style={{ transform: 'scale(1.04)', transition: 'transform 900ms cubic-bezier(0.22, 1, 0.36, 1)' }}
        />
        {/* Depth: a dark vignette on the bottom edge, and the moving glare. */}
        <div className="pointer-events-none absolute inset-0" style={{ background: 'linear-gradient(to top, rgba(5,5,5,0.85), rgba(5,5,5,0.08) 55%)' }} />
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background: 'radial-gradient(circle at var(--glare-x, 50%) var(--glare-y, 0%), rgba(255,236,190,0.28), transparent 55%)',
            opacity: 'var(--glare, 0)',
            transition: 'opacity 300ms ease',
          }}
        />

        {caption && (
          <div className="absolute inset-x-0 bottom-0 p-5" style={{ transform: `translateZ(${depth}px)` }}>
            {caption}
          </div>
        )}
        {children}
      </div>

      {/* A thin gold edge that sits in front of the image, which is what sells
          the depth far more than a shadow does. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          transform: `translateZ(${depth + 6}px) rotateX(var(--tilt-x, 0deg)) rotateY(var(--tilt-y, 0deg))`,
          transition: 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)',
          border: '1px solid rgba(201,168,76,0.28)',
        }}
      />
    </div>
  );
}
