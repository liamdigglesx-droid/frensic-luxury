import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, MapPin, Phone } from 'lucide-react';
import { LOCATIONS, chooseLocation, locationOpening } from '@/lib/locations';

/**
 * The one recovery screen used when a visitor tries to reach inventory or
 * booking without making a location choice. It offers the choice inline so the
 * gate never becomes a dead end, and can return the visitor to the page they
 * originally requested after they choose.
 */
export function LocationRequired({ compact = false, returnTo = undefined, onChosen = (..._args) => {}, message = undefined } = {}) {
  const navigate = useNavigate();
  const Heading = compact ? 'h2' : 'h1';

  const choose = (id) => {
    const location = chooseLocation(id);
    if (!location) return;
    onChosen?.(location);
    navigate(returnTo || `/${location.id}`, { replace: true });
  };

  return (
    <section
      role="alert"
      aria-labelledby={compact ? 'location-required-compact' : 'location-required-title'}
      className={compact
        ? 'w-full p-5 text-left sm:p-6'
        : 'mx-auto flex min-h-[70svh] w-full max-w-3xl flex-col items-center justify-center px-6 py-24 text-center'}
      style={{
        backgroundColor: compact ? 'rgba(5,5,5,0.86)' : 'transparent',
        border: compact ? '1px solid rgba(201,168,76,0.28)' : 'none',
      }}
    >
      <MapPin size={compact ? 18 : 24} style={{ color: '#C9A84C', marginBottom: compact ? 12 : 18 }} />
      <p className="eyebrow mb-3" style={{ color: '#C9A84C' }}>Location required</p>
      <Heading
        id={compact ? 'location-required-compact' : 'location-required-title'}
        className="mb-4 font-serif font-light"
        style={{ color: '#F9F9F9', fontSize: compact ? '1.65rem' : 'clamp(2rem, 6vw, 3.5rem)' }}
      >
        Pick a location first
      </Heading>
      <p className="max-w-xl text-sm leading-relaxed" style={{ color: '#b8b8b8' }}>
        {message || 'Please choose a location first to see rooms or cars, check availability, or book.'}
      </p>
      <div className={`mt-6 flex flex-col gap-3 ${compact ? 'sm:flex-row' : 'sm:flex-row sm:justify-center'}`}>
        {LOCATIONS.map(location => (
          <button
            key={location.id}
            type="button"
            onClick={() => choose(location.id)}
            className="inline-flex h-12 items-center justify-center gap-2 px-6 text-xs font-semibold uppercase tracking-[0.14em] transition-colors"
            style={{ backgroundColor: '#C9A84C', color: '#050505' }}
            aria-label={`Choose ${location.name}`}
          >
            Choose {location.name} <ArrowRight size={14} />
          </button>
        ))}
      </div>
      <Link
        to="/"
        className="mt-5 text-xs underline decoration-dotted underline-offset-4"
        style={{ color: '#9a9a9a' }}
      >
        Back to the location chooser
      </Link>
    </section>
  );
}

/** Uyo and any future opening-soon city use the same non-booking notice. */
export function LocationOpeningNotice({ location }) {
  if (!location) return null;
  const opening = locationOpening(location);
  const number = location.phone?.[0] || '+234 803 706 8065';

  return (
    <div
      role="status"
      className="flex w-full flex-col items-start gap-4 p-6 text-left sm:flex-row sm:items-center sm:justify-between"
      style={{ backgroundColor: 'rgba(5,5,5,0.86)', border: '1px solid rgba(201,168,76,0.28)', backdropFilter: 'blur(20px)' }}
    >
      <div>
        <p className="eyebrow mb-2" style={{ color: '#C9A84C' }}>Not taking bookings yet</p>
        <p className="max-w-2xl text-sm leading-relaxed" style={{ color: '#c4c4c4' }}>
          {opening.note || `${location.name} is opening soon. Please call us before making a reservation.`}
        </p>
      </div>
      <a
        href={`tel:${number.replace(/\s/g, '')}`}
        className="inline-flex h-12 flex-shrink-0 items-center gap-2 px-7 text-sm font-medium"
        style={{ backgroundColor: '#C9A84C', color: '#050505' }}
      >
        <Phone size={14} /> Call us
      </a>
    </div>
  );
}
