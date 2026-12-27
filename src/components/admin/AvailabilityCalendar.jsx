import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarOff, ChevronLeft, ChevronRight, Loader2, X } from 'lucide-react';
import { base44 } from '@/api/base44Client';

const GOLD = '#C9A84C';
const DAY = 86_400_000;
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const iso = date => new Date(date).toISOString().slice(0, 10);
const startOfMonth = date => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
const monthLabel = date => new Intl.DateTimeFormat('en-NG', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date);

// A Monday-first grid that always shows six whole weeks, so the calendar does
// not jump in height as months change.
function buildGrid(monthStart) {
  const weekday = (monthStart.getUTCDay() + 6) % 7;
  const gridStart = new Date(monthStart.getTime() - weekday * DAY);
  return Array.from({ length: 42 }, (_, index) => new Date(gridStart.getTime() + index * DAY));
}

export default function AvailabilityCalendar({ open, item, itemType, onClose, onBlockRange, onOpenBooking }) {
  const [cursor, setCursor] = useState(() => startOfMonth(new Date()));
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [anchor, setAnchor] = useState(null);
  const [hover, setHover] = useState(null);
  const [selected, setSelected] = useState(null);

  const itemId = item?.slug || item?.item_id || item?.id || null;

  const grid = useMemo(() => buildGrid(cursor), [cursor]);
  const from = iso(grid[0]);
  const to = iso(new Date(grid[41].getTime() + DAY));

  const load = useCallback(async () => {
    if (!open || !itemId) return;
    setLoading(true);
    setError('');
    try {
      const response = await base44.functions.invoke('catalogueCalendar', {
        item_type: itemType,
        item_id: itemId,
        from,
        to,
      });
      setData(response?.data || null);
    } catch (err) {
      setError(err?.message || 'The calendar could not be loaded.');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [open, itemId, itemType, from, to]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = event => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // Releasing the mouse anywhere ends a drag, even outside the grid.
  useEffect(() => {
    if (!anchor) return undefined;
    const finish = () => {
      if (anchor && hover) {
        const [start, end] = anchor <= hover ? [anchor, hover] : [hover, anchor];
        onBlockRange?.({ from: start, to: end });
      }
      setAnchor(null);
      setHover(null);
    };
    window.addEventListener('mouseup', finish);
    return () => window.removeEventListener('mouseup', finish);
  }, [anchor, hover, onBlockRange]);

  if (!open || !item) return null;

  const today = iso(new Date());
  const bookings = (data?.bookings || []).filter(row => row.bookingStatus !== 'cancelled');
  const blocks = data?.blocks || [];

  const bookingOn = day => bookings.find(row => String(row.startDate) <= day && day < String(row.endDate));
  const blockOn = day => blocks.find(row => String(row.startsOn) <= day && String(row.endsOn) >= day);

  const rangeStart = anchor && hover ? (anchor <= hover ? anchor : hover) : anchor;
  const rangeEnd = anchor && hover ? (anchor <= hover ? hover : anchor) : anchor;
  const inRange = day => Boolean(rangeStart && rangeEnd && day >= rangeStart && day <= rangeEnd);

  const conflictsInRange = () => {
    if (!rangeStart || !rangeEnd) return 0;
    let count = 0;
    for (let time = Date.parse(`${rangeStart}T00:00:00Z`); time <= Date.parse(`${rangeEnd}T00:00:00Z`); time += DAY) {
      const day = iso(time);
      if (bookingOn(day)) count += 1;
    }
    return count;
  };

  function dayStyle(day) {
    const booking = bookingOn(day);
    const block = blockOn(day);
    const past = day < today;
    const free = !booking && !block && !past;
    if (inRange(day)) return { backgroundColor: 'rgba(201,168,76,0.22)', color: '#F9F9F9', border: '1px solid rgba(201,168,76,0.5)' };
    if (block) return { backgroundColor: 'rgba(148,163,184,0.18)', color: '#c7d2e0', border: '1px solid rgba(148,163,184,0.3)' };
    if (booking) {
      const confirmed = booking.paymentStatus === 'paid';
      return {
        backgroundColor: confirmed ? 'rgba(201,168,76,0.85)' : 'rgba(201,168,76,0.18)',
        color: confirmed ? '#0a0a0a' : GOLD,
        border: `1px solid ${confirmed ? GOLD : 'rgba(201,168,76,0.4)'}`,
      };
    }
    if (past) return { backgroundColor: 'transparent', color: '#3a3a3a', border: '1px solid rgba(255,255,255,0.03)' };
    void free;
    return { backgroundColor: 'transparent', color: '#9a9a9a', border: '1px solid rgba(255,255,255,0.06)', cursor: 'crosshair' };
  }

  const monthTotal = bookings.filter(row => String(row.startDate) < to && String(row.endDate) > from).length;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-4 sm:p-8" style={{ backgroundColor: 'rgba(0,0,0,0.8)' }} role="dialog" aria-modal="true">
      <div className="w-full max-w-3xl" style={{ backgroundColor: '#0a0a0a', border: '1px solid rgba(255,255,255,0.1)' }}>
        <header className="flex items-start justify-between gap-4 p-6" style={{ borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
          <div>
            <h2 className="font-serif text-xl" style={{ color: '#F9F9F9' }}>Availability</h2>
            <p className="text-[11px] tracking-[0.18em] uppercase mt-1" style={{ color: '#777' }}>
              {item.name}{itemId ? '' : ' · save the listing first'}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5" style={{ color: '#888' }} aria-label="Close"><X size={18} /></button>
        </header>

        <div className="flex items-center justify-between gap-3 px-6 pt-5">
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => setCursor(new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() - 1, 1)))} className="p-2" style={{ color: '#999', border: '1px solid rgba(255,255,255,0.1)' }} aria-label="Previous month">
              <ChevronLeft size={14} />
            </button>
            <button type="button" onClick={() => setCursor(new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1)))} className="p-2" style={{ color: '#999', border: '1px solid rgba(255,255,255,0.1)' }} aria-label="Next month">
              <ChevronRight size={14} />
            </button>
            <button type="button" onClick={() => setCursor(startOfMonth(new Date()))} className="h-8 px-3 text-[10px] tracking-[0.16em] uppercase" style={{ color: '#bbb', border: '1px solid rgba(255,255,255,0.1)' }}>
              Today
            </button>
          </div>
          <div className="font-serif text-lg" style={{ color: '#F9F9F9' }}>{monthLabel(cursor)}</div>
          <div className="text-[10px] tracking-[0.16em] uppercase" style={{ color: '#666' }}>
            {loading ? 'Loading…' : `${monthTotal} reservation${monthTotal === 1 ? '' : 's'}`}
          </div>
        </div>

        <div className="p-6 space-y-4">
          {error && (
            <p className="text-xs flex items-start gap-2" style={{ color: '#ff9b9b' }}>
              <AlertTriangle size={13} className="mt-0.5" /> {error}
            </p>
          )}

          <div className="grid grid-cols-7 gap-1">
            {WEEKDAYS.map(day => (
              <div key={day} className="text-center text-[9px] tracking-[0.16em] uppercase pb-1" style={{ color: '#555' }}>{day}</div>
            ))}
            {grid.map(day => {
              const key = iso(day);
              const booking = bookingOn(key);
              const block = blockOn(key);
              const outside = day.getUTCMonth() !== cursor.getUTCMonth();
              const isFirstOfBooking = booking && String(booking.startDate) === key;
              return (
                <button
                  key={key}
                  type="button"
                  onMouseDown={() => {
                    if (booking) { setSelected(booking); return; }
                    if (block) { setSelected({ ...block, isBlock: true }); return; }
                    if (key >= today) { setAnchor(key); setHover(key); setSelected(null); }
                  }}
                  onMouseEnter={() => { if (anchor) setHover(key); }}
                  className="relative flex flex-col items-start justify-start p-1.5 text-[11px] transition-colors"
                  style={{ minHeight: 62, opacity: outside ? 0.35 : 1, ...dayStyle(key) }}
                  aria-label={`${key}${booking ? ` booked by ${booking.guestName || 'a guest'}` : block ? ' blocked' : ''}`}
                >
                  <span className="font-mono">{Number(key.slice(8, 10))}</span>
                  {isFirstOfBooking && (
                    <span className="mt-auto truncate w-full text-[9px] leading-tight" style={{ color: booking.paymentStatus === 'paid' ? '#0a0a0a' : GOLD }}>
                      {booking.guestName?.split(' ')[0] || 'Guest'}
                    </span>
                  )}
                  {block && String(block.startsOn) === key && (
                    <span className="mt-auto truncate w-full text-[9px] leading-tight" style={{ color: '#c7d2e0' }}>{block.reason}</span>
                  )}
                  {key === today && (
                    <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full" style={{ backgroundColor: GOLD }} />
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-4 text-[10px]" style={{ color: '#777' }}>
            <span className="flex items-center gap-1.5"><span className="w-3 h-3" style={{ backgroundColor: 'rgba(201,168,76,0.85)' }} /> Confirmed</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-3" style={{ backgroundColor: 'rgba(201,168,76,0.18)', border: '1px solid rgba(201,168,76,0.4)' }} /> Pending hold</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-3" style={{ backgroundColor: 'rgba(148,163,184,0.18)', border: '1px solid rgba(148,163,184,0.3)' }} /> Blocked</span>
            <span className="flex items-center gap-1.5"><CalendarOff size={11} /> Drag across free days to block them</span>
          </div>

          {anchor && (
            <div className="flex items-center justify-between gap-3 p-3 text-[11px]" style={{ border: '1px solid rgba(201,168,76,0.3)', backgroundColor: 'rgba(201,168,76,0.06)', color: '#ddd' }}>
              <span>
                {rangeStart} → {rangeEnd}
                {conflictsInRange() > 0 && <strong style={{ color: '#f87171' }}> · {conflictsInRange()} booked night{conflictsInRange() === 1 ? '' : 's'} inside this range</strong>}
              </span>
              <span style={{ color: '#888' }}>Release to block · Esc to cancel</span>
            </div>
          )}

          {selected && (
            <div className="p-4 space-y-1" style={{ border: '1px solid rgba(255,255,255,0.08)', backgroundColor: '#0d0d0d' }}>
              {selected.isBlock ? (
                <>
                  <div className="text-[10px] tracking-[0.18em] uppercase" style={{ color: '#94a3b8' }}>Blocked</div>
                  <div className="text-sm" style={{ color: '#ddd' }}>{selected.startsOn} → {selected.endsOn}</div>
                  <div className="text-xs" style={{ color: '#888' }}>{selected.reason || 'No reason given'}</div>
                </>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[10px] tracking-[0.18em] uppercase" style={{ color: GOLD }}>{selected.paymentStatus} · {String(selected.bookingStatus).replaceAll('_', ' ')}</div>
                    <button type="button" onClick={() => onOpenBooking?.(selected)} className="text-[10px] tracking-[0.16em] uppercase" style={{ color: GOLD }}>Open booking</button>
                  </div>
                  <div className="text-sm" style={{ color: '#F9F9F9' }}>{selected.guestName || 'Guest'} <span className="text-xs" style={{ color: '#777' }}>{selected.guestEmail}</span></div>
                  <div className="text-xs" style={{ color: '#999' }}>{selected.startDate} → {selected.endDate} · ₦{Number(selected.totalAmount || 0).toLocaleString('en-NG')}</div>
                  <div className="text-[11px] font-mono" style={{ color: '#666' }}>{selected.reference || '—'}</div>
                </>
              )}
            </div>
          )}

          {loading && (
            <p className="text-[11px] flex items-center gap-2" style={{ color: '#888' }}>
              <Loader2 size={12} className="animate-spin" /> Reading the calendar…
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
