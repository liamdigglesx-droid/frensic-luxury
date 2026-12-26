import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarDays, Users, Car, Building2, ChevronRight } from 'lucide-react';
import useChosenLocation from '@/hooks/useChosenLocation';
import { LocationOpeningNotice, LocationRequired } from './LocationAccess';

export default function BookingEngine({ location: locationProp = undefined, onLocationChosen = (..._args) => {}, returnTo = undefined } = {}) {
  const navigate = useNavigate();
  const chosen = useChosenLocation();
  // An explicit null is meaningful: the console must not fall back to a
  // previously remembered city when the visitor has cleared their choice.
  const location = locationProp === undefined ? chosen : locationProp;
  const [mode, setMode] = useState('stay');
  const [checkIn, setCheckIn] = useState('');
  const [checkOut, setCheckOut] = useState('');
  const [guests, setGuests] = useState(2);
  const [error, setError] = useState('');

  const today = new Date().toISOString().split('T')[0];

  const handleSearch = () => {
    if (!location) {
      setError('Pick a location first to check availability.');
      return;
    }
    if (!location.bookable) {
      setError(`${location.name} is not taking bookings yet.`);
      return;
    }
    setError('');
    const params = new URLSearchParams({
      type: mode,
      start: checkIn,
      end: checkOut,
      guests: String(guests),
      location: location.id,
    });
    navigate(`/book?${params.toString()}`);
  };

  const inputStyle = {
    color: '#F9F9F9',
    colorScheme: 'dark',
    backgroundColor: 'transparent',
    border: 'none',
    outline: 'none',
    width: '100%',
    cursor: 'pointer',
    fontSize: '0.875rem',
    fontWeight: '500',
    minWidth: 0,
  };

  // Do not even render the date controls until a city has been chosen. This
  // is a second line of defence for the console itself, in addition to the
  // route guard around the catalog and booking pages.
  if (!location) {
    return <LocationRequired compact returnTo={returnTo} onChosen={onLocationChosen} />;
  }
  if (!location.bookable) return <LocationOpeningNotice location={location} />;

  return (
    <div
      className="mx-auto w-full max-w-4xl"
      style={{
        backgroundColor: 'rgba(5,5,5,0.85)',
        backdropFilter: 'blur(24px)',
        border: '1px solid rgba(255,255,255,0.1)',
      }}
    >
      {/* Toggle Tabs */}
      <div className="flex" style={{ borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
        {[
          { key: 'stay', label: 'Stay', icon: Building2 },
          { key: 'drive', label: 'Drive', icon: Car },
        ].map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            onClick={() => setMode(key)}
            className="flex-1 flex items-center justify-center gap-2 py-4 text-xs tracking-[0.2em] uppercase font-medium transition-all duration-300"
            style={{
              color: mode === key ? '#F9F9F9' : '#888888',
              borderBottom: mode === key ? '2px solid #C9A84C' : '2px solid transparent',
            }}
          >
            <Icon size={14} />
            {label}
          </button>
        ))}
      </div>

      {/* Inputs: two dates side by side on a phone, so the whole search bar
          fits above the fold instead of stacking into a column taller than the
          screen. */}
      <div className="frensic-booking-grid grid grid-cols-2 gap-0 sm:grid-cols-4">

        {/* Check-In */}
        <div
          className="flex min-w-0 flex-col gap-1 p-4 sm:p-5"
          style={{ borderRight: '1px solid rgba(255,255,255,0.06)', borderBottom: '1px solid rgba(255,255,255,0.06)' }}
        >
          <div className="flex items-center gap-2 mb-1">
            <CalendarDays size={12} style={{ color: '#C9A84C' }} />
            <span className="text-[10px] tracking-[0.2em] uppercase" style={{ color: '#aaaaaa' }}>
              {mode === 'stay' ? 'Check In' : 'Pick Up'}
            </span>
          </div>
          <input
            type="date"
            min={today}
            value={checkIn}
            onChange={e => {
              setCheckIn(e.target.value);
              if (checkOut && e.target.value >= checkOut) setCheckOut('');
            }}
            style={inputStyle}
          />
        </div>

        {/* Check-Out */}
        <div
          className="flex min-w-0 flex-col gap-1 p-4 sm:p-5"
          style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}
        >
          <div className="flex items-center gap-2 mb-1">
            <CalendarDays size={12} style={{ color: '#C9A84C' }} />
            <span className="text-[10px] tracking-[0.2em] uppercase" style={{ color: '#aaaaaa' }}>
              {mode === 'stay' ? 'Check Out' : 'Return'}
            </span>
          </div>
          <input
            type="date"
            min={checkIn ? (() => { const d = new Date(checkIn); d.setDate(d.getDate() + 1); return d.toISOString().split('T')[0]; })() : today}
            value={checkOut}
            onChange={e => setCheckOut(e.target.value)}
            style={inputStyle}
          />
        </div>

        {/* Guests */}
        <div
          className="col-span-2 flex min-w-0 flex-col gap-1 p-4 sm:col-span-1 sm:p-5"
          style={{ borderRight: '1px solid rgba(255,255,255,0.06)', borderBottom: '1px solid rgba(255,255,255,0.06)' }}
        >
          <div className="flex items-center gap-2 mb-1">
            <Users size={12} style={{ color: '#C9A84C' }} />
            <span className="text-[10px] tracking-[0.2em] uppercase" style={{ color: '#aaaaaa' }}>
              {mode === 'stay' ? 'Guests' : 'Passengers'}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="One fewer guest"
              onClick={() => setGuests(Math.max(1, guests - 1))}
              className="flex h-9 w-9 items-center justify-center text-base leading-none sm:h-7 sm:w-7"
              style={{ color: '#C9A84C', border: '1px solid rgba(201,168,76,0.3)' }}
            >
              −
            </button>
            <span className="text-sm font-medium" style={{ color: '#F9F9F9' }}>{guests}</span>
            <button
              type="button"
              aria-label="One more guest"
              onClick={() => setGuests(Math.min(10, guests + 1))}
              className="flex h-9 w-9 items-center justify-center text-base leading-none sm:h-7 sm:w-7"
              style={{ color: '#C9A84C', border: '1px solid rgba(201,168,76,0.3)' }}
            >
              +
            </button>
          </div>
        </div>

        {/* CTA */}
        <button
          type="button"
          onClick={handleSearch}
          className="group col-span-2 flex min-h-[3.5rem] items-center justify-center gap-2 px-4 text-xs font-semibold uppercase tracking-[0.15em] transition-all duration-200 sm:col-span-1 sm:min-h-0 sm:p-5"
          style={{ backgroundColor: '#C9A84C', color: '#050505' }}
          onMouseEnter={e => { e.currentTarget.style.backgroundColor = '#a8873a'; }}
          onMouseLeave={e => { e.currentTarget.style.backgroundColor = '#C9A84C'; }}
        >
          Check Availability
          <ChevronRight size={14} className="group-hover:translate-x-1 transition-transform" />
        </button>
      </div>
      {error && <p role="alert" className="p-4 text-sm" style={{ color: '#f87171' }}>{error}</p>}
    </div>
  );
}