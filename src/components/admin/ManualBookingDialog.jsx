import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarPlus, CheckCircle2, Loader2, X } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { formatMoney } from '@/lib/availability';
import { CITIES } from '@/lib/cities';

const GOLD = '#C9A84C';
const INPUT = {
  backgroundColor: 'transparent',
  border: '1px solid rgba(255,255,255,0.12)',
  color: '#F9F9F9',
  height: 40,
  padding: '0 12px',
  fontSize: 13,
  width: '100%',
  outline: 'none',
};
const LABEL = { color: '#888', fontSize: 10, letterSpacing: '0.18em', textTransform: 'uppercase' };

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date());
const addDays = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const nightsBetween = (start, end) => (start && end ? Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000) : 0);

// The same person usually takes the next booking too, so the desk is asked for
// its name once per browser and it is filled in from then on.
const REMEMBERED_BY = 'frensic.bookedBy';
const rememberedBy = () => {
  try { return localStorage.getItem(REMEMBERED_BY) || ''; } catch { return ''; }
};
const rememberBy = name => {
  try { localStorage.setItem(REMEMBERED_BY, name); } catch { /* private mode: the field is simply empty next time */ }
};

/**
 * The button the front desk has been missing: take a booking on someone's
 * behalf.
 *
 * It asks for the same facts the website asks for, gets the price from the same
 * server-side quote, and hands the whole thing to /api/adminCreateBooking — so a
 * manual booking is not a special kind of row, it is a normal booking with a
 * human behind it.
 */
export default function ManualBookingDialog({ open, onClose, onCreated, isAdmin }) {
  const [city, setCity] = useState('abuja');
  const [type, setType] = useState('stay');
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [itemId, setItemId] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [guests, setGuests] = useState('2');
  const [chauffeur, setChauffeur] = useState(false);
  const [guest, setGuest] = useState({ name: '', email: '', phone: '', notes: '' });
  const [bookedBy, setBookedBy] = useState('');
  const [paid, setPaid] = useState(true);
  const [quote, setQuote] = useState(null);
  const [quoteError, setQuoteError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState(null);

  const reset = useCallback(() => {
    setCity('abuja');
    setType('stay');
    setItemId('');
    setStart(today());
    setEnd(addDays(today(), 2));
    setGuests('2');
    setChauffeur(false);
    setGuest({ name: '', email: '', phone: '', notes: '' });
    setBookedBy(rememberedBy());
    setPaid(true);
    setQuote(null);
    setQuoteError('');
    setError('');
    setCreated(null);
  }, []);

  useEffect(() => {
    if (!open) return;
    reset();
    let cancelled = false;
    setLoading(true);
    base44.functions.invoke('catalogueStatus', {})
      .then(response => {
        if (cancelled) return;
        setItems(Array.isArray(response?.data?.items) ? response.data.items : []);
        setLoadError('');
      })
      .catch(err => { if (!cancelled) setLoadError(err?.message || 'The catalogue could not be loaded.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [open, reset]);

  // City first, then type: the office knows which town the guest is going to
  // before it knows whether they want the apartment or the car.
  const available = useMemo(
    () => items.filter(item => item.item_type === type
      && item.catalogue_status === 'published'
      && String(item.location || '').toLowerCase() === city),
    [items, type, city],
  );

  const item = available.find(row => (row.slug || row.item_id) === itemId) || null;
  const nights = nightsBetween(start, end);
  const ready = Boolean(item && start && end && nights >= 1);

  // The price comes from the server, so a manual booking carries the same
  // seasonal rates, fees and tax as one made on the site.
  useEffect(() => {
    if (!open || !ready) { setQuote(null); setQuoteError(''); return undefined; }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const response = await base44.functions.invoke('quoteBooking', {
          booking_type: type,
          item_id: itemId,
          start_date: start,
          end_date: end,
          guests_count: Math.max(1, Number(guests) || 1),
          chauffeur: type === 'drive' && chauffeur,
        });
        if (cancelled) return;
        setQuote(response?.data?.quote || null);
        setQuoteError('');
      } catch (err) {
        if (cancelled) return;
        setQuote(null);
        setQuoteError(err?.message || 'A price for those dates could not be calculated.');
      }
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [open, ready, type, itemId, start, end, guests, chauffeur]);

  if (!open) return null;

  const submit = async event => {
    event.preventDefault();
    if (submitting) return;
    setError('');
    if (!item) { setError('Choose the apartment or car being booked.'); return; }
    if (nights < 1) { setError('The end date must be after the start date — one night is the minimum.'); return; }
    if (!guest.name.trim() || !guest.email.trim() || !guest.phone.trim()) { setError('Name, email and phone are all needed: they are what the reminder emails use.'); return; }
    if (!bookedBy.trim()) { setError('Type your name: the summary records who took this booking.'); return; }
    if (quoteError) { setError(quoteError); return; }

    setSubmitting(true);
    try {
      const response = await base44.functions.invoke('adminCreateBooking', {
        booking_type: type,
        item_id: item.slug || item.item_id,
        start_date: start,
        end_date: end,
        guests_count: Math.max(1, Number(guests) || 1),
        chauffeur: type === 'drive' && chauffeur,
        guest_name: guest.name,
        guest_email: guest.email,
        guest_phone: guest.phone,
        special_requests: guest.notes,
        booked_by_name: bookedBy.trim(),
        payment_received: isAdmin ? paid : false,
      });
      const booking = response?.data?.booking || null;
      rememberBy(bookedBy.trim());
      setCreated({ booking, emailed: Boolean(response?.data?.emailed), paid: Boolean(response?.data?.paid) });
      onCreated?.(booking);
    } catch (err) {
      setError(err?.message || 'The booking could not be created.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-4 sm:p-8" style={{ backgroundColor: 'rgba(0,0,0,0.82)' }} role="dialog" aria-modal="true" aria-label="New booking">
      <div className="w-full max-w-2xl" style={{ backgroundColor: '#0a0a0a', border: '1px solid rgba(255,255,255,0.1)' }}>
        <header className="flex items-start justify-between gap-4 p-6" style={{ borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
          <div>
            <h2 className="font-serif text-xl" style={{ color: '#F9F9F9' }}>New booking</h2>
            <p className="text-[11px] tracking-[0.18em] uppercase mt-1" style={{ color: '#777' }}>Taken on the guest&apos;s behalf</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5" style={{ color: '#888' }} aria-label="Close"><X size={18} /></button>
        </header>

        {created ? (
          <div className="p-6 space-y-4">
            <div className="flex items-start gap-3">
              <CheckCircle2 size={20} style={{ color: '#7ddc9a' }} className="mt-0.5 shrink-0" />
              <div>
                <h3 className="font-serif text-lg" style={{ color: '#F9F9F9' }}>
                  {created.paid ? 'Booked and paid' : 'Booked — payment pending'}
                </h3>
                <p className="text-xs mt-1" style={{ color: '#999' }}>
                  {created.paid
                    ? 'The apartment is now committed and the guest has been emailed a confirmation.'
                    : 'The room is held for 48 hours. Mark it paid on the bookings screen once the money arrives.'}
                  {created.paid && !created.emailed ? ' The confirmation email did not go out — check the SMTP settings in the reminder panel.' : ''}
                </p>
              </div>
            </div>
            <div className="p-4" style={{ border: '1px solid rgba(201,168,76,0.3)', backgroundColor: 'rgba(201,168,76,0.06)' }}>
              <div className="text-[10px] tracking-[0.18em] uppercase mb-1" style={{ color: '#888' }}>Reference — read this to the guest</div>
              <div className="font-mono text-xl" style={{ color: GOLD }}>{created.booking?.booking_reference || '—'}</div>
              {/* Who it is for, and who took it: the two names a walk-in booking is
                  argued about later. */}
              <dl className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-xs">
                {[
                  ['Client', created.booking?.guest_name],
                  ['Client email', created.booking?.guest_email],
                  ['Client phone', created.booking?.guest_phone],
                  ['Booked by', created.booking?.booked_by_name
                    ? `${created.booking.booked_by_name}${created.booking?.booked_by_role ? ` · ${created.booking.booked_by_role === 'admin' ? 'Administrator' : 'Staff'}` : ''}`
                    : bookedBy.trim()],
                  ['Item', created.booking?.item_name],
                  ['Dates', created.booking?.start_date && created.booking?.end_date ? `${created.booking.start_date} → ${created.booking.end_date}` : null],
                  ['Amount', created.booking?.total_amount != null ? formatMoney(created.booking.total_amount) : null],
                  ['Payment', created.paid ? 'Paid at the desk' : 'Pending — held for 48 hours'],
                ].filter(([, value]) => value).map(([label, value]) => (
                  <div key={label}>
                    <dt className="tracking-widest uppercase mb-0.5" style={{ color: '#777' }}>{label}</dt>
                    <dd style={{ color: '#ddd' }}>{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => { setCreated(null); reset(); }} className="h-10 px-4 text-[11px] tracking-[0.16em] uppercase" style={{ border: '1px solid rgba(255,255,255,0.14)', color: '#ddd' }}>
                Book another
              </button>
              <button type="button" onClick={onClose} className="h-10 px-4 text-[11px] tracking-[0.16em] uppercase font-semibold" style={{ backgroundColor: GOLD, color: '#050505' }}>
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="p-6 space-y-4">
            {(loadError || error) && (
              <p role="alert" className="flex items-start gap-2 text-xs px-3 py-2" style={{ color: '#ff9b9b', backgroundColor: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)' }}>
                <AlertTriangle size={13} className="mt-0.5 shrink-0" /> {error || loadError}
              </p>
            )}

            <div className="grid grid-cols-2 gap-2">
              {CITIES.map(option => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => { setCity(option.value); setItemId(''); }}
                  className="h-10 text-[11px] tracking-[0.16em] uppercase"
                  style={{
                    border: `1px solid ${city === option.value ? GOLD : 'rgba(255,255,255,0.12)'}`,
                    backgroundColor: city === option.value ? 'rgba(201,168,76,0.12)' : 'transparent',
                    color: city === option.value ? GOLD : '#aaa',
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2">
              {[{ value: 'stay', label: 'Apartment' }, { value: 'drive', label: 'Car' }].map(option => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => { setType(option.value); setItemId(''); setChauffeur(false); }}
                  className="h-10 text-[11px] tracking-[0.16em] uppercase"
                  style={{
                    border: `1px solid ${type === option.value ? GOLD : 'rgba(255,255,255,0.12)'}`,
                    backgroundColor: type === option.value ? 'rgba(201,168,76,0.12)' : 'transparent',
                    color: type === option.value ? GOLD : '#aaa',
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>

            <label className="block">
              <span style={LABEL} className="block mb-1.5">{type === 'stay' ? 'Apartment' : 'Vehicle'}</span>
              <select
                value={itemId}
                onChange={event => setItemId(event.target.value)}
                style={{ ...INPUT, backgroundColor: '#0a0a0a' }}
                required
              >
                <option value="">{loading ? 'Loading the catalogue…' : 'Choose one'}</option>
                {available.map(row => (
                  <option key={row.slug || row.item_id} value={row.slug || row.item_id}>
                    {row.name} — {formatMoney(row.price)}{type === 'stay' ? ' / night' : ' / day'}{row.live_status && row.live_status !== 'available' ? ` · ${row.live_status}` : ''}
                  </option>
                ))}
              </select>
              {!loading && available.length === 0 && (
                <p className="text-[11px] mt-1" style={{ color: '#777' }}>Nothing published in {city === 'uyo' ? 'Uyo' : 'Abuja'} for this type yet — publish a listing first.</p>
              )}
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span style={LABEL} className="block mb-1.5">Check-in</span>
                <input type="date" value={start} min={today()} onChange={event => { setStart(event.target.value); if (end && event.target.value >= end) setEnd(addDays(event.target.value, 1)); }} style={INPUT} required />
              </label>
              <label className="block">
                <span style={LABEL} className="block mb-1.5">Check-out</span>
                <input type="date" value={end} min={start ? addDays(start, 1) : addDays(today(), 1)} onChange={event => setEnd(event.target.value)} style={INPUT} required />
              </label>
              <label className="block">
                <span style={LABEL} className="block mb-1.5">{type === 'stay' ? 'Guests' : 'Passengers'}</span>
                <input type="number" min="1" max="20" value={guests} onChange={event => setGuests(event.target.value)} style={INPUT} />
              </label>
              <div className="flex items-end pb-2">
                {type === 'drive' ? (
                  <label className="flex items-center gap-2 text-xs cursor-pointer" style={{ color: '#ccc' }}>
                    <input type="checkbox" checked={chauffeur} onChange={event => setChauffeur(event.target.checked)} style={{ accentColor: GOLD }} />
                    With chauffeur
                  </label>
                ) : (
                  <span className="text-[11px]" style={{ color: '#666' }}>
                    {nights > 0 ? `${nights} night${nights === 1 ? '' : 's'}` : 'Choose dates'}
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span style={LABEL} className="block mb-1.5">Booked by (your name)</span>
                <input aria-label="Booked by" value={bookedBy} onChange={event => setBookedBy(event.target.value)} style={INPUT} required maxLength={120} placeholder="Who is taking this booking?" />
              </label>
              <p className="text-[11px] self-end pb-2.5" style={{ color: '#666' }}>Saved as the staff member who took it, and shown on the summary.</p>
            </div>

            <p className="text-[10px] tracking-[0.18em] uppercase pt-1" style={{ color: '#777' }}>Client</p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span style={LABEL} className="block mb-1.5">Guest name</span>
                <input aria-label="Guest name" value={guest.name} onChange={event => setGuest(current => ({ ...current, name: event.target.value }))} style={INPUT} required maxLength={120} />
              </label>
              <label className="block">
                <span style={LABEL} className="block mb-1.5">Guest phone</span>
                <input aria-label="Guest phone" value={guest.phone} onChange={event => setGuest(current => ({ ...current, phone: event.target.value }))} style={INPUT} required maxLength={30} />
              </label>
            </div>
            <label className="block">
              <span style={LABEL} className="block mb-1.5">Guest email</span>
              <input aria-label="Guest email" type="email" value={guest.email} onChange={event => setGuest(current => ({ ...current, email: event.target.value }))} style={INPUT} required maxLength={254} />
            </label>
            <label className="block">
              <span style={LABEL} className="block mb-1.5">Notes</span>
              <input aria-label="Notes" value={guest.notes} onChange={event => setGuest(current => ({ ...current, notes: event.target.value }))} placeholder="Late arrival, extra bedding, who referred them…" style={INPUT} maxLength={500} />
            </label>

            {quoteError && <p className="text-xs" style={{ color: '#f87171' }}>{quoteError}</p>}

            {quote && (
              <div className="p-4 space-y-1" style={{ border: '1px solid rgba(201,168,76,0.25)', backgroundColor: 'rgba(201,168,76,0.05)' }}>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] tracking-[0.16em] uppercase" style={{ color: GOLD }}>What the guest owes</span>
                  <span className="font-serif text-lg" style={{ color: '#F9F9F9' }}>{formatMoney(quote.total)}</span>
                </div>
                <p className="text-[11px]" style={{ color: '#888' }}>
                  {quote.nights} {type === 'stay' ? 'night' : 'day'}{quote.nights === 1 ? '' : 's'} · {quote.seasonal ? 'seasonal rates applied' : 'base rate'}
                  {quote.serviceFee ? ` · service fee ${formatMoney(quote.serviceFee)}` : ''}
                  {quote.vat ? ` · VAT ${formatMoney(quote.vat)}` : ''}
                </p>
              </div>
            )}

            <label className="flex items-start gap-3 p-3 cursor-pointer" style={{ border: '1px solid rgba(255,255,255,0.1)' }}>
              <input
                type="checkbox"
                checked={isAdmin ? paid : false}
                disabled={!isAdmin}
                onChange={event => setPaid(event.target.checked)}
                style={{ accentColor: GOLD, marginTop: 2 }}
              />
              <span>
                <span className="block text-xs" style={{ color: isAdmin ? '#ddd' : '#777' }}>Payment received at the desk</span>
                <span className="block text-[11px]" style={{ color: '#666' }}>
                  {isAdmin
                    ? 'Confirms the booking now and emails the guest. Leave it unticked to hold the room for 48 hours while the money is collected.'
                    : 'Only an administrator can record a payment. This will be saved as pending, holding the room for 48 hours.'}
                </span>
              </span>
            </label>

            <button
              type="submit"
              disabled={submitting || !ready}
              className="w-full h-11 inline-flex items-center justify-center gap-2 text-[11px] tracking-[0.18em] uppercase font-semibold disabled:opacity-50"
              style={{ backgroundColor: GOLD, color: '#050505' }}
            >
              {submitting ? <Loader2 size={13} className="animate-spin" /> : <CalendarPlus size={13} />}
              {submitting ? 'Creating the booking…' : 'Create the booking'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
