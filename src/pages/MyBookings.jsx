import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Clock, CheckCircle, Loader2, ShieldCheck } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';

function BookingCard({ booking }) {
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="p-6" style={{ backgroundColor: '#0a0a0a', border: '1px solid rgba(255,255,255,0.07)' }}>
      <div className="flex flex-wrap items-start justify-between gap-4 mb-5">
        <div>
          <div className="font-serif text-xl" style={{ color: '#F9F9F9' }}>{booking.item_name}</div>
          <div className="text-xs tracking-widest uppercase mt-1" style={{ color: '#C9A84C' }}>{booking.booking_type === 'stay' ? 'Apartment Stay' : 'Car Rental'}</div>
        </div>
        <span className="px-3 py-1 text-[10px] tracking-widest uppercase" style={{ backgroundColor: 'rgba(34,197,94,0.12)', color: '#4ade80' }}>{booking.booking_status || 'confirmed'}</span>
      </div>
      <div className="space-y-3">
        {[
          ['Dates', `${booking.start_date} → ${booking.end_date}`],
          ['Guest', booking.guest_name],
          ['Total', `₦${Number(booking.total_amount || 0).toLocaleString()}`],
          ['Booking reference', booking.booking_reference],
          ['Payment reference', booking.payment_reference || (booking.payment_method === 'call_to_book' ? 'Call to book' : booking.payment_method === 'bank_transfer' ? 'Bank transfer' : '—')],
        ].filter(([, value]) => value).map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4 py-2" style={{ borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
            <span className="text-xs tracking-widest uppercase" style={{ color: '#666' }}>{label}</span>
            <span className="text-xs text-right max-w-[60%]" style={{ color: '#F9F9F9' }}>{value}</span>
          </div>
        ))}
      </div>
    </motion.div>
  );
}

export default function MyBookings() {
  const { user, logout } = useAuth();
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(false);
  const [email, setEmail] = useState('');
  const [reference, setReference] = useState('');
  const [sending, setSending] = useState(false);
  const [tab, setTab] = useState('upcoming');
  const [error, setError] = useState('');
  // A signed-in guest keeps the historical email-scoped view; everyone else
  // uses the reference lookup. Either way the list is now reachable without a
  // verification email, which depended on Supabase Auth templates we do not
  // control from this repository.
  const verifiedEmail = user?.email || '';
  const [lookupOpen, setLookupOpen] = useState(!user?.email);

  useEffect(() => {
    if (!verifiedEmail) return;
    let active = true;
    setLoading(true); setError('');
    base44.entities.Booking.filter({ guest_email: verifiedEmail })
      .then(rows => { if (active) setBookings(rows); })
      .catch(err => { if (active) { setBookings([]); setError(err.message || 'Bookings could not be loaded.'); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [verifiedEmail]);

  const lookupEmail = email.trim().toLowerCase();

  // Reference + booking email replaces the email-OTP gate. The reference is the
  // secret, so a guest can always reach their own reservation without waiting on
  // a verification email, and staff can read it out over the phone.
  const lookupBooking = async event => {
    event.preventDefault();
    setSending(true); setError('');
    try {
      const response = await fetch('/api/lookupBooking', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reference: reference.trim(), email: lookupEmail }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'No booking matches that reference and email.');
      setBookings([data.booking]);
      setLookupOpen(false);
      setTab('pending');
    } catch (err) { setBookings([]); setError(err.message || 'Booking could not be found.'); }
    finally { setSending(false); }
  };

  const today = new Date();
  // A guest must be able to see every reservation they made, not only the paid
  // ones: card checkout is unconfigured, and call-to-book and bank-transfer
  // reservations are confirmed by staff later. Hiding them reads as data loss.
  const paid = bookings.filter(b => b.payment_status === 'paid');
  const upcoming = paid.filter(b => new Date(b.end_date) >= today);
  const past = paid.filter(b => new Date(b.end_date) < today);
  const pending = bookings.filter(b => b.payment_status !== 'paid');
  const displayed = tab === 'upcoming' ? upcoming : tab === 'pending' ? pending : past;

  return (
    <div style={{ backgroundColor: '#050505', minHeight: '100vh' }}>
      <section className="relative h-64 flex items-end pb-12" style={{ backgroundImage: 'url(https://images.unsplash.com/photo-1566073771259-6a8506099945?w=1600)', backgroundSize: 'cover', backgroundPosition: 'center' }}>
        <div className="absolute inset-0" style={{ background: 'linear-gradient(to bottom, rgba(5,5,5,0.3), rgba(5,5,5,0.85))' }} />
        <div className="relative z-10 px-6 lg:px-16 w-full">
          <div className="text-xs tracking-[0.35em] uppercase mb-2" style={{ color: '#C9A84C' }}>Home / My Bookings</div>
          <h1 className="font-serif font-light text-5xl" style={{ color: '#F9F9F9' }}>My Bookings</h1>
        </div>
      </section>
      <section className="py-16 px-6 lg:px-16">
        <div className="max-w-4xl mx-auto">
          {lookupOpen ? (
            <div className="max-w-md mx-auto text-center">
              <div className="w-16 h-16 flex items-center justify-center mx-auto mb-6" style={{ backgroundColor: 'rgba(201,168,76,0.1)', border: '1px solid rgba(201,168,76,0.2)' }}><ShieldCheck size={24} style={{ color: '#C9A84C' }} /></div>
              <h2 className="font-serif text-2xl mb-3" style={{ color: '#F9F9F9' }}>Find Your Reservation</h2>
              <p className="text-sm mb-8 leading-relaxed" style={{ color: '#aaaaaa' }}>Enter the booking reference from your confirmation along with the email address you booked with. Both are required, so your reservation stays private.</p>
              <form onSubmit={lookupBooking} className="space-y-4">
                <input aria-label="Booking reference" required autoComplete="off" placeholder="FL-6D029A2D" value={reference} onChange={e => setReference(e.target.value.toUpperCase())} className="w-full h-12 px-4 text-center tracking-[0.15em] text-sm bg-transparent outline-none" style={{ border: '1px solid rgba(255,255,255,0.1)', color: '#F9F9F9' }} />
                <input aria-label="Booking email" type="email" required autoComplete="email" placeholder="your@email.com" value={email} onChange={e => setEmail(e.target.value)} className="w-full h-12 px-4 text-sm bg-transparent outline-none" style={{ border: '1px solid rgba(255,255,255,0.1)', color: '#F9F9F9' }} />
                <button disabled={sending || !reference.trim() || !lookupEmail} className="w-full h-12 text-xs tracking-[0.2em] uppercase font-medium disabled:opacity-50" style={{ backgroundColor: '#C9A84C', color: '#050505' }}>{sending ? 'Searching…' : 'View My Booking'}</button>
              </form>
              <p className="text-xs leading-relaxed mt-6" style={{ color: '#777777' }}>Do not have the reference? Call us on <a href="tel:+2348037068065" style={{ color: '#C9A84C' }}>+234 803 706 8065</a> or email <a href="mailto:info@frensicluxuryapartment.com.ng" style={{ color: '#C9A84C' }}>info@frensicluxuryapartment.com.ng</a>.</p>
              {error && <p role="alert" className="text-sm mt-5 text-destructive">{error}</p>}
            </div>
          ) : loading ? (
            <div className="flex items-center justify-center py-24"><Loader2 size={32} className="animate-spin" style={{ color: '#C9A84C' }} /></div>
          ) : (
            <>
              {error && <p role="alert" className="text-sm mb-6 text-destructive">{error}</p>}
              <div className="flex items-center justify-between mb-8 flex-wrap gap-4">
                <div><p className="text-xs tracking-[0.15em] uppercase mb-1" style={{ color: '#aaaaaa' }}>{verifiedEmail ? 'Bookings for' : 'Reservation found for'}</p><p className="font-serif text-lg" style={{ color: '#F9F9F9' }}>{verifiedEmail || lookupEmail}</p></div>
                <button onClick={() => { if (verifiedEmail) logout(false); else { setBookings([]); setLookupOpen(true); setError(''); } }} className="text-xs tracking-[0.2em] uppercase" style={{ color: '#aaaaaa' }}>{verifiedEmail ? 'Sign out' : 'Look up another booking'}</button>
              </div>
              <div className="grid grid-cols-3 gap-4 mb-8">
                {[{ label: 'Total Bookings', value: bookings.length }, { label: 'Upcoming', value: upcoming.length }, { label: 'Pending', value: pending.length }].map(({ label, value }) => (
                  <div key={label} className="p-5 text-center" style={{ backgroundColor: '#0a0a0a', border: '1px solid rgba(255,255,255,0.07)' }}><div className="font-serif text-3xl mb-2" style={{ color: '#C9A84C' }}>{value}</div><div className="text-[10px] tracking-[0.2em] uppercase" style={{ color: '#aaaaaa' }}>{label}</div></div>
                ))}
              </div>
              {pending.length > 0 && (
                <div className="mb-8 p-5" style={{ backgroundColor: 'rgba(201,168,76,0.06)', border: '1px solid rgba(201,168,76,0.25)' }}>
                  <p className="text-xs tracking-[0.15em] uppercase mb-2" style={{ color: '#C9A84C' }}>Awaiting confirmation</p>
                  <p className="text-sm leading-relaxed" style={{ color: '#aaaaaa' }}>Your reservation is held while we confirm payment or your call-to-book request. It will appear under Upcoming once confirmed. Any paid booking is always shown here.</p>
                </div>
              )}
              <div className="flex mb-8" style={{ borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
                {[{ key: 'upcoming', label: `Upcoming (${upcoming.length})` }, { key: 'pending', label: `Pending (${pending.length})` }, { key: 'past', label: `Past (${past.length})` }].map(({ key, label }) => (
                  <button key={key} onClick={() => setTab(key)} className="px-6 py-3 text-xs tracking-[0.15em] uppercase" style={{ color: tab === key ? '#F9F9F9' : '#888888', borderBottom: tab === key ? '2px solid #C9A84C' : '2px solid transparent' }}>{label}</button>
                ))}
              </div>
              {displayed.length === 0 ? (
                <div className="text-center py-20"><div className="w-12 h-12 flex items-center justify-center mx-auto mb-4" style={{ backgroundColor: '#0a0a0a', border: '1px solid rgba(255,255,255,0.07)' }}>{tab === 'upcoming' ? <Clock size={20} style={{ color: '#C9A84C' }} /> : <CheckCircle size={20} style={{ color: '#C9A84C' }} />}</div><p className="text-sm" style={{ color: '#aaaaaa' }}>{tab === 'upcoming' ? 'No upcoming bookings.' : tab === 'pending' ? 'No bookings awaiting confirmation.' : 'No past bookings yet.'}</p></div>
              ) : <div className="space-y-4">{displayed.map(booking => <BookingCard key={booking.id} booking={booking} />)}</div>}
            </>
          )}
        </div>
      </section>
    </div>
  );
}
