import { useState, useEffect } from 'react';
import { base44 } from '@/api/base44Client';
import { Building2, Car, Search, Download, CheckCircle2, Loader2, LogIn, LogOut, CalendarPlus } from 'lucide-react';
import BookingsExcelExport from '@/components/admin/BookingsExcelExport';
import ManualBookingDialog from '@/components/admin/ManualBookingDialog';
import { CITY_FILTERS, bookingCity, buildCityIndex, cityLabel } from '@/lib/cities';

const PAYMENT_METHODS = {
  paystack: 'Paystack',
  bank_transfer: 'Bank Transfer',
  call_to_book: 'Call to Book',
  office: 'Office / cash',
};

const GOLD = '#C9A84C';
const CARD_BG = { backgroundColor: '#0a0a0a', border: '1px solid rgba(255,255,255,0.07)' };

function StatusBadge({ status }) {
  const styles = {
    paid: { bg: 'rgba(34,197,94,0.1)', color: '#4ade80' },
    pending: { bg: 'rgba(234,179,8,0.1)', color: '#facc15' },
    failed: { bg: 'rgba(239,68,68,0.1)', color: '#f87171' },
  };
  const s = styles[status] || styles.pending;
  return (
    <span className="text-[10px] px-2 py-0.5 tracking-widest uppercase" style={{ backgroundColor: s.bg, color: s.color }}>
      {status}
    </span>
  );
}

function BookingStatusBadge({ status }) {
  const styles = {
    confirmed: { bg: 'rgba(34,197,94,0.1)', color: '#4ade80' },
    checked_in: { bg: 'rgba(96,165,250,0.1)', color: '#60a5fa' },
    completed: { bg: 'rgba(148,163,184,0.1)', color: '#94a3b8' },
    cancelled: { bg: 'rgba(239,68,68,0.1)', color: '#f87171' },
    pending: { bg: 'rgba(234,179,8,0.1)', color: '#facc15' },
  };
  const s = styles[status] || styles.pending;
  return (
    <span className="text-[10px] px-2 py-0.5 tracking-widest uppercase" style={{ backgroundColor: s.bg, color: s.color }}>
      {(status || 'pending').replaceAll('_', ' ')}
    </span>
  );
}

export default function AdminBookings() {
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');
  const [filterCity, setFilterCity] = useState('all');
  const [cityIndex, setCityIndex] = useState({});
  const [expanded, setExpanded] = useState(() => new URLSearchParams(window.location.search).get('bookingId'));
  const [confirmingId, setConfirmingId] = useState(null);
  const [manualOpen, setManualOpen] = useState(false);

  const load = () => base44.entities.Booking.list('-created_date', 500)
    .then(setBookings)
    .catch(() => setBookings([]))
    .finally(() => setLoading(false));

  useEffect(() => { load(); }, []);

  // The city lives on the apartment or the car, not on the booking, so the
  // catalogue is read once and bookings are matched back to it.
  useEffect(() => {
    base44.functions.invoke('catalogueStatus', {})
      .then(response => setCityIndex(buildCityIndex(response?.data?.items || [])))
      .catch(() => setCityIndex({}));
  }, []);

  useEffect(() => {
    if (!loading && expanded) {
      requestAnimationFrame(() => document.getElementById(`booking-${expanded}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    }
  }, [loading, expanded]);

  const handleConfirmBooking = async (bookingId) => {
    setConfirmingId(bookingId);
    try {
      await base44.entities.Booking.update(bookingId, {
        payment_status: 'paid',
        booking_status: 'confirmed',
      });

      const original = bookings.find(b => b.id === bookingId);
      setBookings(prev =>
        prev.map(b =>
          b.id === bookingId ? { ...b, payment_status: 'paid', booking_status: 'confirmed' } : b
        )
      );

      // Email the guest and the business inbox — don't block confirmation if this fails
      base44.functions.invoke('sendBookingConfirmation', {
        booking: { ...original, payment_status: 'paid', booking_status: 'confirmed' },
        notificationType: 'admin_confirmed',
      }).catch(err => console.error('Failed to send confirmation email:', err));
    } catch (err) {
      console.error('Failed to confirm booking:', err);
      alert('Could not confirm the booking. Please try again.');
    } finally {
      setConfirmingId(null);
    }
  };

  const handleHandover = async (booking, status) => {
    const label = status === 'checked_in' ? 'check this guest in' : 'check this guest out';
    if (!window.confirm(`Are you sure you want to ${label}?`)) return;
    setConfirmingId(booking.id);
    try {
      await base44.entities.Booking.update(booking.id, { booking_status: status });
      // The server stamps the real time; mirror it locally so the row updates
      // without waiting for a refresh.
      const stamp = new Date().toISOString();
      setBookings(prev => prev.map(b => b.id === booking.id
        ? {
            ...b,
            booking_status: status,
            ...(status === 'checked_in' ? { checked_in_at: stamp } : {}),
            ...(status === 'completed' ? { checked_out_at: stamp } : {}),
          }
        : b));
    } catch (err) {
      alert(err?.message || 'That booking could not be updated.');
    } finally {
      setConfirmingId(null);
    }
  };

  const filtered = bookings.filter(b => {
    const city = bookingCity(b, cityIndex);
    const matchSearch = !search ||
      (b.guest_name || '').toLowerCase().includes(search.toLowerCase()) ||
      (b.guest_email || '').toLowerCase().includes(search.toLowerCase()) ||
      (b.item_name || '').toLowerCase().includes(search.toLowerCase()) ||
      (b.start_date || '').toLowerCase().includes(search.toLowerCase()) ||
      (b.end_date || '').toLowerCase().includes(search.toLowerCase());
    const matchType = filterType === 'all' || b.booking_type === filterType;
    const matchStatus = filterStatus === 'all' || b.payment_status === filterStatus;
    const matchCity = filterCity === 'all' || city === filterCity;
    return matchSearch && matchType && matchStatus && matchCity;
  });

  const totalFiltered = filtered.reduce((s, b) => s + (b.total_amount || 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl mb-1" style={{ color: '#F9F9F9' }}>Bookings</h1>
          <p className="text-xs tracking-widest uppercase" style={{ color: '#888' }}>All reservations</p>
        </div>
        <div className="flex items-center gap-2">
          <BookingsExcelExport bookings={filtered} cityIndex={cityIndex} />
          <button
            onClick={() => setManualOpen(true)}
            className="h-10 px-4 inline-flex items-center gap-2 text-[11px] tracking-[0.16em] uppercase font-semibold"
            style={{ backgroundColor: GOLD, color: '#050505' }}
          >
            <CalendarPlus size={13} /> New booking
          </button>
        </div>
      </div>

      {/* Filters: search on its own line, then the three controls. Nothing
          shares a row with the primary actions, which is what caused the
          overlap on a laptop. */}
      <div className="space-y-3">
        <div className="relative">
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: '#666' }} />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search guest, apartment, car, phone or date…"
            aria-label="Search bookings"
            className="w-full h-10 pl-9 pr-4 text-sm bg-transparent outline-none"
            style={{ border: '1px solid rgba(255,255,255,0.1)', color: '#F9F9F9' }}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center" role="group" aria-label="City">
            {CITY_FILTERS.map(city => (
              <button
                key={city.value}
                onClick={() => setFilterCity(city.value)}
                className="h-9 px-3 text-[10px] tracking-[0.14em] uppercase -ml-px first:ml-0"
                style={{
                  color: filterCity === city.value ? '#050505' : '#999',
                  backgroundColor: filterCity === city.value ? GOLD : 'transparent',
                  border: `1px solid ${filterCity === city.value ? GOLD : 'rgba(255,255,255,0.12)'}`,
                }}
                aria-pressed={filterCity === city.value}
              >
                {city.label}
              </button>
            ))}
          </div>

          <select
            value={filterType}
            onChange={e => setFilterType(e.target.value)}
            className="h-9 px-3 text-[11px] tracking-[0.08em] uppercase outline-none"
            style={{ border: '1px solid rgba(255,255,255,0.12)', color: '#ccc', backgroundColor: '#0a0a0a' }}
            aria-label="Booking type"
          >
            <option value="all">All types</option>
            <option value="stay">Stays</option>
            <option value="drive">Car rentals</option>
          </select>

          <select
            value={filterStatus}
            onChange={e => setFilterStatus(e.target.value)}
            className="h-9 px-3 text-[11px] tracking-[0.08em] uppercase outline-none"
            style={{ border: '1px solid rgba(255,255,255,0.12)', color: '#ccc', backgroundColor: '#0a0a0a' }}
            aria-label="Payment status"
          >
            <option value="all">All payments</option>
            <option value="paid">Paid</option>
            <option value="pending">Pending</option>
            <option value="failed">Failed</option>
          </select>

          <div className="ml-auto text-[11px] tracking-[0.1em] uppercase" style={{ color: '#888' }}>
            {filtered.length} booking{filtered.length === 1 ? '' : 's'} · <span style={{ color: GOLD }}>₦{totalFiltered.toLocaleString()}</span>
          </div>
        </div>
      </div>

      {/* Table */}
      <div style={CARD_BG}>
        {loading ? (
          <div className="flex items-center justify-center h-40">
            <div className="w-6 h-6 border-2 border-transparent rounded-full animate-spin" style={{ borderTopColor: GOLD }} />
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16 text-sm" style={{ color: '#666' }}>No bookings found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
                  {['Guest', 'Item', 'Dates', 'Amount', 'Status', 'Action'].map(h => (
                    <th key={h} className="text-left px-5 py-3 text-[10px] tracking-[0.2em] uppercase" style={{ color: '#666' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.map(b => {
                  const isConfirmed = b.payment_status === 'paid' && b.booking_status === 'confirmed';
                  const isCancelled = b.booking_status === 'cancelled';
                  const isCheckedIn = b.booking_status === 'checked_in';
                  const isCompleted = b.booking_status === 'completed';
                  const isConfirming = confirmingId === b.id;
                  const city = bookingCity(b, cityIndex);

                  return (
                    <>
                      <tr
                        key={b.id}
                        id={`booking-${b.id}`}
                        className="cursor-pointer transition-all"
                        onClick={() => setExpanded(expanded === b.id ? null : b.id)}
                        style={{ borderBottom: '1px solid rgba(255,255,255,0.04)' }}
                        onMouseEnter={e => e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.02)'}
                        onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}
                      >
                        <td className="px-4 py-3 align-top">
                          <div style={{ color: '#F9F9F9' }}>{b.guest_name || '—'}</div>
                          <div className="text-xs truncate max-w-[190px]" style={{ color: '#666' }}>{b.guest_email}</div>
                          <div className="text-[10px] font-mono mt-0.5" style={{ color: '#444' }}>{b.booking_reference || b.payment_reference || '—'}</div>
                        </td>
                        <td className="px-4 py-3 align-top">
                          <div className="flex items-center gap-2" style={{ color: '#ccc' }}>
                            {b.booking_type === 'stay'
                              ? <Building2 size={13} style={{ color: GOLD, flexShrink: 0 }} />
                              : <Car size={13} style={{ color: GOLD, flexShrink: 0 }} />}
                            <span>{b.item_name || '—'}</span>
                          </div>
                          <span
                            className="inline-block mt-1 text-[9px] px-1.5 py-0.5 tracking-[0.14em] uppercase"
                            style={city
                              ? { border: '1px solid rgba(201,168,76,0.35)', color: GOLD }
                              : { border: '1px solid rgba(255,255,255,0.12)', color: '#666' }}
                          >
                            {cityLabel(city)}
                          </span>
                        </td>
                        <td className="px-4 py-3 align-top text-xs whitespace-nowrap" style={{ color: '#888' }}>
                          <div>{b.start_date} → {b.end_date}</div>
                          <div style={{ color: '#555' }}>{b.nights_or_days} {b.booking_type === 'stay' ? 'night' : 'day'}{Number(b.nights_or_days) === 1 ? '' : 's'}</div>
                        </td>
                        <td className="px-4 py-3 align-top font-medium whitespace-nowrap" style={{ color: '#F9F9F9' }}>₦{(b.total_amount || 0).toLocaleString()}</td>
                        <td className="px-4 py-3 align-top">
                          <div className="flex flex-col items-start gap-1">
                            <StatusBadge status={b.payment_status} />
                            <BookingStatusBadge status={b.booking_status} />
                          </div>
                        </td>
                        <td className="px-4 py-3 align-top" onClick={e => e.stopPropagation()}>
                          {isCheckedIn ? (
                            <button
                              onClick={() => handleHandover(b, 'completed')}
                              disabled={isConfirming}
                              className="inline-flex items-center gap-1.5 text-[10px] tracking-widest uppercase px-3 py-1.5 font-semibold transition-all disabled:opacity-60"
                              style={{ backgroundColor: GOLD, color: '#050505' }}
                            >
                              {isConfirming ? <Loader2 size={12} className="animate-spin" /> : <LogOut size={12} />} Check out
                            </button>
                          ) : isCompleted ? (
                            <span className="inline-flex items-center gap-1 text-[10px] tracking-widest uppercase" style={{ color: '#94a3b8' }}>
                              <CheckCircle2 size={13} /> Checked out
                            </span>
                          ) : isConfirmed ? (
                            <button
                              onClick={() => handleHandover(b, 'checked_in')}
                              disabled={isConfirming}
                              className="inline-flex items-center gap-1.5 text-[10px] tracking-widest uppercase px-3 py-1.5 font-semibold transition-all disabled:opacity-60"
                              style={{ border: `1px solid ${GOLD}`, color: GOLD }}
                            >
                              {isConfirming ? <Loader2 size={12} className="animate-spin" /> : <LogIn size={12} />} Check in
                            </button>
                          ) : isCancelled ? (
                            <span className="text-[10px] tracking-widest uppercase" style={{ color: '#666' }}>—</span>
                          ) : (
                            <button
                              onClick={() => handleConfirmBooking(b.id)}
                              disabled={isConfirming}
                              className="inline-flex items-center gap-1.5 text-[10px] tracking-widest uppercase px-3 py-1.5 font-semibold transition-all disabled:opacity-60"
                              style={{ backgroundColor: GOLD, color: '#050505' }}
                              onMouseEnter={e => { if (!isConfirming) e.currentTarget.style.backgroundColor = '#a8873a'; }}
                              onMouseLeave={e => { if (!isConfirming) e.currentTarget.style.backgroundColor = GOLD; }}
                            >
                              {isConfirming ? (
                                <>
                                  <Loader2 size={12} className="animate-spin" /> Confirming…
                                </>
                              ) : (
                                'Confirm Booking'
                              )}
                            </button>
                          )}
                        </td>
                      </tr>
                      {expanded === b.id && (
                        <tr key={`${b.id}-exp`}>
                          <td colSpan={6} className="px-5 py-4" style={{ backgroundColor: '#0d0d0d' }}>
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs">
                              {[
                                ['Client', `${b.guest_name || '—'}${b.guest_email ? ` · ${b.guest_email}` : ''}`],
                                ['Booked by', b.booked_by_name
                                  ? `${b.booked_by_name}${b.booked_by_role ? ` (${b.booked_by_role === 'admin' ? 'Administrator' : 'Staff'})` : ''}`
                                  : (b.booked_by_email || 'Website / guest')],
                                ['Phone', b.guest_phone],
                                ['Guests', b.guests_count],
                                ['Duration', `${b.nights_or_days} ${b.booking_type === 'stay' ? 'nights' : 'days'}`],
                                ['Chauffeur', b.chauffeur ? 'Yes' : 'No'],
                                ['Unit Price', `₦${(b.unit_price || 0).toLocaleString()}`],
                                ['Booking Ref', b.booking_reference || '—'],
                                ['Payment Ref', b.payment_reference || '—'],
                                ['Payment Method', PAYMENT_METHODS[b.payment_method] || '—'],
                                ['City', cityLabel(city)],
                                ['Transfer Status', b.transfer_status ? b.transfer_status.replaceAll('_', ' ') : '—'],
                                ['Special Requests', b.special_requests || 'None'],
                                ['Booked On', b.created_date ? new Date(b.created_date).toLocaleDateString() : '—'],
                                ['Checked In', b.checked_in_at ? new Date(b.checked_in_at).toLocaleString('en-NG') : '—'],
                                ['Checked Out', b.checked_out_at ? new Date(b.checked_out_at).toLocaleString('en-NG') : '—'],
                                ['Extras', (b.price_breakdown?.extras || []).length ? b.price_breakdown.extras.map(extra => `${extra.name}${extra.qty > 1 ? ` × ${extra.qty}` : ''}`).join(', ') : 'None'],
                              ].map(([label, val]) => (
                                <div key={label}>
                                  <div className="tracking-widest uppercase mb-1" style={{ color: '#555' }}>{label}</div>
                                  <div style={{ color: '#aaa' }}>{val}</div>
                                </div>
                              ))}
                            </div>
                            <div className="flex items-center gap-4 mt-4">
                              {b.payment_receipt_url && (
                                <a href={b.payment_receipt_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-xs uppercase tracking-widest" style={{ color: GOLD }}>
                                  <Download size={13} /> View Payment Receipt
                                </a>
                              )}
                              {!isConfirmed && !isCancelled && (
                                <button
                                  onClick={() => handleConfirmBooking(b.id)}
                                  disabled={isConfirming}
                                  className="inline-flex items-center gap-1.5 text-[10px] tracking-widest uppercase px-3 py-1.5 font-semibold transition-all disabled:opacity-60"
                                  style={{ backgroundColor: GOLD, color: '#050505' }}
                                >
                                  {isConfirming ? 'Confirming…' : 'Confirm Booking'}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ManualBookingDialog
        open={manualOpen}
        onClose={() => setManualOpen(false)}
        onCreated={() => { load(); }}
        isAdmin
      />
    </div>
  );
}
