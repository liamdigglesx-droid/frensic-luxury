import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Building2, Car, User, Mail, Phone, MessageSquare,
  ChevronRight, ChevronLeft, Check, Lock, Loader2
} from 'lucide-react';
import useCatalog from '@/hooks/useCatalog';
import { isSupabaseConfigured } from '@/lib/supabase';
import { base44 } from '@/api/base44Client';
import { initPaystack } from '@/lib/paystack';
import AvailabilityBadge from '@/components/AvailabilityBadge';
import BankTransferDialog from '@/components/BankTransferDialog';
import CarRentalCallDialog from '@/components/CarRentalCallDialog';
import { CAR_BOOKING_PHONE_DISPLAY, CAR_BOOKING_PHONE_TEL } from '@/lib/contact';
import useChosenLocation from '@/hooks/useChosenLocation';
import { LocationOpeningNotice, LocationRequired } from '@/components/LocationAccess';

export default function Book() {
  const navigate = useNavigate();
  const site = useChosenLocation();
  const urlParams = new URLSearchParams(window.location.search);
  const [step, setStep] = useState(1); // 1=Type+Item, 2=Dates, 3=Details, 4=Confirm
  const [type, setType] = useState(urlParams.get('type') === 'drive' ? 'drive' : 'stay');
  const [selectedRoom, setSelectedRoom] = useState(urlParams.get('room') || '');
  const [selectedCar, setSelectedCar] = useState(urlParams.get('car') || '');
  const [startDate, setStartDate] = useState(urlParams.get('start') || '');
  const [endDate, setEndDate] = useState(urlParams.get('end') || '');
  const [guests, setGuests] = useState(Number(urlParams.get('guests')) || 2);
  const [chauffeur, setChauffeur] = useState(false);
  const [chosenExtras, setChosenExtras] = useState({});
  const [quote, setQuote] = useState(null);
  const [quoteError, setQuoteError] = useState('');
  const [extrasCatalogue, setExtrasCatalogue] = useState([]);
  const [guestInfo, setGuestInfo] = useState({ name: '', email: '', phone: '', requests: '' });
  const [loading, setLoading] = useState(false);
  const [paymentError, setPaymentError] = useState('');
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferBooking, setTransferBooking] = useState(null);
  const [transferLoading, setTransferLoading] = useState(false);
  const [callOpen, setCallOpen] = useState(false);
  const [callBooking, setCallBooking] = useState(null);
  const [callLoading, setCallLoading] = useState(false);
  const [availabilityChecking, setAvailabilityChecking] = useState(false);
  const [availabilityError, setAvailabilityError] = useState('');
  const { rooms: ROOMS, cars: CARS, error: catalogError } = useCatalog(site?.bookable ? site.id : null);
  const today = new Date().toISOString().split('T')[0];
  const selectedItem = type === 'stay'
    ? ROOMS.find(r => r.id === selectedRoom) || (selectedRoom ? null : ROOMS[0])
    : CARS.find(c => c.id === selectedCar) || (selectedCar ? null : CARS[0]);
  const nights = startDate && endDate
    ? Math.max(1, Math.ceil((Number(new Date(endDate)) - Number(new Date(startDate))) / 86400000))
    : 1;
  const unitPrice = type === 'stay' ? selectedItem?.price_per_night : selectedItem?.price_per_day;
  // The fee is whatever the office set for this vehicle; the constant is only
  // the fallback for a car that predates the pricing form, so the guest is never
  // quoted one figure and charged another.
  const chauffeurRate = Number(selectedItem?.chauffeur_fee) > 0 ? Number(selectedItem.chauffeur_fee) : 30000;
  const chauffeurFee = chauffeur ? chauffeurRate * nights : 0;
  const minimumNights = Math.max(1, Number(type === 'stay' ? selectedItem?.min_nights : selectedItem?.min_days) || 1);
  // The server owns the price: seasonal rates, cleaning and delivery fees, the
  // service fee and VAT are all resolved there. The local sum is only the bridge
  // shown for the instant between choosing dates and the quote arriving.
  const localSubtotal = (unitPrice || 0) * nights + chauffeurFee;
  const quoteMatches = Boolean(quote && quote.startDate === startDate && quote.endDate === endDate);
  const total = quoteMatches ? quote.total : localSubtotal;
  const selectedExtras = Object.entries(chosenExtras)
    .map(([id, qty]) => ({ id, qty: Number(qty) || 0 }))
    .filter(entry => entry.qty > 0);
  const priceRows = quoteMatches
    ? [
        ...quote.lineItems,
        ...(Number(quote.serviceFee) > 0 ? [{ label: `Service fee (${quote.serviceFeePct}%)`, amount: quote.serviceFee }] : []),
        ...(Number(quote.vat) > 0 ? [{ label: `VAT (${quote.vatPct}%)`, amount: quote.vat }] : []),
      ]
    : [
        { label: `${nights} ${type === 'stay' ? 'nights' : 'days'} × ₦${Number(unitPrice || 0).toLocaleString('en-NG')}`, amount: (unitPrice || 0) * nights },
        ...(chauffeurFee > 0 ? [{ label: 'Chauffeur Service', amount: chauffeurFee }] : []),
      ];
  useEffect(() => {
    if (!isSupabaseConfigured || !selectedItem || !startDate || !endDate) {
      setQuote(null);
      setQuoteError('');
      return undefined;
    }
    if (!(new Date(endDate) > new Date(startDate))) {
      setQuote(null);
      setQuoteError('');
      return undefined;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const { data } = await base44.functions.invoke('quoteBooking', {
          booking_type: type,
          item_id: selectedItem.id,
          start_date: startDate,
          end_date: endDate,
          guests_count: guests,
          chauffeur,
          extras: Object.entries(chosenExtras).map(([id, qty]) => ({ id, qty: Number(qty) || 0 })).filter(entry => entry.qty > 0),
        });
        if (cancelled) return;
        setQuote(data?.quote || null);
        setExtrasCatalogue(Array.isArray(data?.extras) ? data.extras : []);
        setQuoteError('');
      } catch (err) {
        if (cancelled) return;
        setQuote(null);
        setQuoteError(err?.message || 'A price for these dates could not be calculated.');
      }
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [type, selectedItem, startDate, endDate, guests, chauffeur, chosenExtras]);

  const canProceedStep1 = Boolean(site?.bookable && selectedItem && (type === 'stay' ? selectedRoom : selectedCar));
  // The shortest bookable period is one night (24 hours), or the item's own
  // minimum when the office has set a longer one.
  const canProceedStep2 = Boolean(selectedItem && startDate && endDate && new Date(endDate) > new Date(startDate) && nights >= minimumNights);
  const canProceedStep3 = guestInfo.name && guestInfo.email && guestInfo.phone;
  const createPendingBooking = (paymentMethod, additionalData = {}) => {
    if (!site?.bookable) throw new Error('Pick a location first before booking.');
    if (!selectedItem) throw new Error('Choose a room or vehicle before booking.');
    return base44.entities.Booking.create({
      booking_type: type,
      item_id: selectedItem.id,
      item_name: selectedItem.name,
      start_date: startDate,
      end_date: endDate,
      guest_name: guestInfo.name,
      guest_email: guestInfo.email,
      guest_phone: guestInfo.phone,
      guests_count: guests,
      chauffeur,
      extras: selectedExtras,
      special_requests: guestInfo.requests,
      nights_or_days: nights,
      unit_price: unitPrice,
      total_amount: total,
      payment_status: 'pending',
      payment_method: paymentMethod,
      ...(paymentMethod === 'bank_transfer' ? { transfer_status: 'awaiting_payment' } : {}),
      ...additionalData,
    });
  };
  const handleDatesNext = async () => {
    if (!site?.bookable) {
      setAvailabilityError('Pick a location first before checking availability.');
      return;
    }
    if (!canProceedStep2 || availabilityChecking) return;
    if (quoteError) { setAvailabilityError(quoteError); return; }
    setAvailabilityError('');
    if (!isSupabaseConfigured) { setStep(3); return; }
    setAvailabilityChecking(true);
    try {
      const { data } = await base44.functions.invoke('checkAvailability', {
        booking_type: type, item_id: selectedItem.id, start_date: startDate, end_date: endDate, guests_count: guests, location: site.id,
      });
      if (!data.available) throw new Error('Those dates are already reserved. Please choose different dates.');
      setStep(3);
    } catch (err) {
      setAvailabilityError(err.message || 'Availability could not be checked. Please try again.');
    } finally { setAvailabilityChecking(false); }
  };
  const handlePayment = async () => {
    if (!canProceedStep3 || loading || !isSupabaseConfigured) return;
    setLoading(true);
    setPaymentError('');
    let booking;
    try {
      booking = await createPendingBooking('paystack');
    } catch (err) {
      setLoading(false);
      setPaymentError(err.message || 'Could not create booking. Please try again.');
      return;
    }
    try {
      await initPaystack({
        email: booking.guest_email,
        amount: booking.total_amount,
        ref: booking.payment_reference,
        metadata: { booking_id: booking.id },
        onSuccess: async () => {
          try {
            await base44.functions.invoke('verifyPayment', { bookingId: booking.id });
            setStep(5);
          } catch (err) {
            setPaymentError(err.message || 'Payment succeeded, but confirmation is pending. Please contact support with your payment reference.');
          } finally { setLoading(false); }
        },
        onClose: () => setLoading(false),
      });
    } catch {
      setLoading(false);
      setPaymentError('Payment gateway could not open. Check your connection and try again.');
    }
  };
  const handleCallToBook = async () => {
    if (callLoading || !isSupabaseConfigured) return;
    setCallLoading(true);
    setPaymentError('');
    try {
      const booking = callBooking || await createPendingBooking('call_to_book');
      setCallBooking(booking);
      setCallOpen(true);
    } catch (err) {
      setPaymentError(err.message || 'Could not start your car booking. Please try again.');
    } finally { setCallLoading(false); }
  };
  const handleBankTransfer = async () => {
    if (transferLoading || !isSupabaseConfigured) return;
    setTransferLoading(true);
    setPaymentError('');
    try {
      const booking = transferBooking || await createPendingBooking('bank_transfer');
      setTransferBooking(booking);
      setTransferOpen(true);
    } catch (err) {
      setPaymentError(err.message || 'Could not start a transfer booking. Please try again.');
    } finally { setTransferLoading(false); }
  };

  if (!site) return <LocationRequired returnTo="/book" />;
  if (!site.bookable) {
    return (
      <div className="mx-auto flex min-h-[70svh] max-w-4xl flex-col justify-center px-6 py-24">
        <LocationOpeningNotice location={site} />
      </div>
    );
  }

  const stepLabels = ['Select', 'Dates', 'Details', 'Confirm'];
  return (
    <div style={{ backgroundColor: '#050505', minHeight: '100vh' }}>
      {/* Hero */}
      <section
        className="relative h-64 flex items-end pb-12"
        style={{
          backgroundImage: `url(${site.gallery?.[0] || '/gallery/living.jpg'})`,
          backgroundSize: 'cover', backgroundPosition: 'center',
        }}
      >
        <div className="absolute inset-0" style={{ background: 'linear-gradient(to bottom, rgba(5,5,5,0.3), rgba(5,5,5,0.85))' }} />
        <div className="relative z-10 px-6 lg:px-16 w-full">
          <h1 className="font-serif font-light text-5xl" style={{ color: '#F9F9F9' }}>Book Now <span className="text-2xl" style={{ color: '#C9A84C' }}>· {site.name}</span></h1>
        </div>
      </section>
      {/* Stepper + Form */}
      <section className="py-16 px-6 lg:px-16">
        <div className="max-w-5xl mx-auto">
          {/* Step Indicator */}
          {step <= 4 && (
            <div className="flex items-center justify-center mb-12 gap-0">
              {stepLabels.map((label, i) => (
                <div key={i} className="flex items-center">
                  <div className="flex flex-col items-center">
                    <div
                      className="w-10 h-10 flex items-center justify-center text-xs font-medium transition-all"
                      style={{
                        backgroundColor: step > i + 1 ? '#C9A84C' : step === i + 1 ? '#C9A84C' : 'transparent',
                        border: `1px solid ${step >= i + 1 ? '#C9A84C' : 'rgba(255,255,255,0.15)'}`,
                        color: step >= i + 1 ? '#F9F9F9' : '#888888',
                      }}
                    >
                      {step > i + 1 ? <Check size={14} /> : i + 1}
                    </div>
                    <div className="text-[10px] tracking-widest uppercase mt-2" style={{ color: step === i + 1 ? '#F9F9F9' : '#888888' }}>
                      {label}
                    </div>
                  </div>
                  {i < 3 && (
                    <div className="w-16 md:w-24 h-px mx-2 mb-5" style={{ backgroundColor: step > i + 1 ? '#C9A84C' : 'rgba(255,255,255,0.1)' }} />
                  )}
                </div>
              ))}
            </div>
          )}
          <AnimatePresence mode="wait">
            {/* STEP 1: Type & Item Selection */}
            {step === 1 && (
              <motion.div key="step1" initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -30 }} transition={{ duration: 0.35 }}>
                <h2 className="font-serif text-3xl mb-8 text-center" style={{ color: '#F9F9F9' }}>What are you booking?</h2>
                {/* Type Toggle */}
                <div className="flex gap-4 mb-10 justify-center">
                  {[{ key: 'stay', label: 'Apartment Stay', icon: Building2 }, { key: 'drive', label: 'Car Rental', icon: Car }].map(({ key, label, icon: Icon }) => (
                    <button
                      key={key}
                      onClick={() => setType(key)}
                      className="flex-1 max-w-xs flex flex-col items-center gap-3 py-6 px-8 transition-all"
                      style={{
                        border: `1px solid ${type === key ? '#C9A84C' : 'rgba(255,255,255,0.1)'}`,
                        backgroundColor: type === key ? 'rgba(201,168,76,0.1)' : 'transparent',
                      }}
                    >
                      <Icon size={24} style={{ color: type === key ? '#C9A84C' : '#888888' }} />
                      <span className="text-sm tracking-widest uppercase" style={{ color: type === key ? '#F9F9F9' : '#888888' }}>{label}</span>
                    </button>
                  ))}
                </div>
                {/* Item Selection */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-10">
                  {(type === 'stay' ? ROOMS : CARS).map(item => (
                    <button
                      key={item.id}
                      onClick={() => type === 'stay' ? setSelectedRoom(item.id) : setSelectedCar(item.id)}
                      className="text-left overflow-hidden transition-all group"
                      style={{
                        border: `1px solid ${(type === 'stay' ? selectedRoom : selectedCar) === item.id ? '#C9A84C' : 'rgba(255,255,255,0.08)'}`,
                        backgroundColor: (type === 'stay' ? selectedRoom : selectedCar) === item.id ? 'rgba(201,168,76,0.07)' : '#080808',
                      }}
                    >
                      <div className="aspect-video overflow-hidden relative">
                        <img src={item.image_url} alt={item.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                        <div className="absolute bottom-2 left-2">
                          <AvailabilityBadge itemId={item.id} bookingType={type} />
                        </div>
                      </div>
                      <div className="p-4">
                        <div className="font-serif text-base mb-1" style={{ color: '#F9F9F9' }}>{item.name}</div>
                        <div className="text-xs" style={{ color: '#aaaaaa' }}>
                          {type === 'stay' ? `₦${item.price_per_night.toLocaleString()} / night` : `₦${item.price_per_day.toLocaleString()} / day`}
                        </div>
                      </div>
                      {(type === 'stay' ? selectedRoom : selectedCar) === item.id && (
                        <div className="absolute top-3 right-3 w-6 h-6 flex items-center justify-center" style={{ backgroundColor: '#C9A84C' }}>
                          <Check size={12} color="#fff" />
                        </div>
                      )}
                    </button>
                  ))}
                </div>
                <div className="flex justify-end">
                  <button
                    onClick={() => canProceedStep1 && setStep(2)}
                    disabled={!canProceedStep1}
                    className="flex items-center gap-2 px-10 h-13 text-xs tracking-[0.2em] uppercase font-medium transition-all"
                    style={{ height: '52px', backgroundColor: canProceedStep1 ? '#C9A84C' : '#333', color: canProceedStep1 ? '#F9F9F9' : '#666' }}
                  >
                    Continue <ChevronRight size={16} />
                  </button>
                </div>
              </motion.div>
            )}
            {/* STEP 2: Dates */}
            {step === 2 && (
              <motion.div key="step2" initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -30 }} transition={{ duration: 0.35 }}>
                <h2 className="font-serif text-3xl mb-8 text-center" style={{ color: '#F9F9F9' }}>Select Your Dates</h2>
                <div className="max-w-2xl mx-auto">
                  <div className="p-8 mb-8" style={{ backgroundColor: '#0a0a0a', border: '1px solid rgba(255,255,255,0.07)' }}>
                    <div className="flex items-center gap-4 mb-6">
                      <img src={selectedItem?.image_url} alt={selectedItem?.name} className="w-16 h-16 object-cover" />
                      <div>
                        <div className="font-serif text-xl" style={{ color: '#F9F9F9' }}>{selectedItem?.name}</div>
                        <div className="text-xs mt-1" style={{ color: '#aaaaaa' }}>
                          {type === 'stay' ? `₦${selectedItem?.price_per_night?.toLocaleString()} / night` : `₦${selectedItem?.price_per_day?.toLocaleString()} / day`}
                        </div>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                      <div>
                        <label className="block text-xs tracking-[0.15em] uppercase mb-2" style={{ color: '#aaaaaa' }}>
                          {type === 'stay' ? 'Check-In Date' : 'Pick-Up Date'}
                        </label>
                        <input
                          type="date"
                          min={today}
                          value={startDate}
                          onChange={e => {
                            setStartDate(e.target.value);
                            if (endDate && e.target.value >= endDate) setEndDate('');
                          }}
                          className="w-full h-12 px-4 text-sm outline-none"
                          style={{
                            border: '1px solid rgba(255,255,255,0.1)',
                            color: '#F9F9F9',
                            backgroundColor: '#0d0d0d',
                            colorScheme: 'dark',
                          }}
                          onFocus={e => { e.currentTarget.style.borderColor = '#C9A84C'; }}
                          onBlur={e => { e.currentTarget.style.borderColor = 'rgba(255,255,255,0.1)'; }}
                        />
                      </div>
                      <div>
                        <label className="block text-xs tracking-[0.15em] uppercase mb-2" style={{ color: '#aaaaaa' }}>
                          {type === 'stay' ? 'Check-Out Date' : 'Return Date'}
                        </label>
                        <input
                          type="date"
                          min={startDate ? (() => { const d = new Date(startDate); d.setDate(d.getDate() + 1); return d.toISOString().split('T')[0]; })() : today}
                          value={endDate}
                          onChange={e => setEndDate(e.target.value)}
                          className="w-full h-12 px-4 text-sm outline-none"
                          style={{
                            border: '1px solid rgba(255,255,255,0.1)',
                            color: '#F9F9F9',
                            backgroundColor: '#0d0d0d',
                            colorScheme: 'dark',
                          }}
                          onFocus={e => { e.currentTarget.style.borderColor = '#C9A84C'; }}
                          onBlur={e => { e.currentTarget.style.borderColor = 'rgba(255,255,255,0.1)'; }}
                        />
                      </div>
                    </div>
                    <div className="mt-5">
                      <label className="block text-xs tracking-[0.15em] uppercase mb-2" style={{ color: '#aaaaaa' }}>
                        {type === 'stay' ? 'Number of Guests' : 'Number of Passengers'}
                      </label>
                      <div className="flex items-center gap-4">
                        <button onClick={() => setGuests(Math.max(1, guests - 1))} className="w-10 h-10 flex items-center justify-center text-xl" style={{ border: '1px solid rgba(255,255,255,0.1)', color: '#C9A84C' }}>−</button>
                        <span className="text-lg font-medium w-8 text-center" style={{ color: '#F9F9F9' }}>{guests}</span>
                        <button onClick={() => setGuests(Math.min(10, guests + 1))} className="w-10 h-10 flex items-center justify-center text-xl" style={{ border: '1px solid rgba(255,255,255,0.1)', color: '#C9A84C' }}>+</button>
                      </div>
                    </div>
                    {type === 'drive' && (
                      <label className="flex items-center gap-3 mt-5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={chauffeur}
                          onChange={e => setChauffeur(e.target.checked)}
                          className="w-4 h-4 accent-yellow-500"
                        />
                        <span className="text-sm" style={{ color: '#aaaaaa' }}>Add Chauffeur Service (+₦{chauffeurRate.toLocaleString()}/day)</span>
                      </label>
                    )}
                  </div>
                  {extrasCatalogue.length > 0 && (
                    <div className="mb-6">
                      <div className="text-xs tracking-widest uppercase mb-3" style={{ color: '#C9A84C' }}>{type === 'stay' ? 'Add to your stay' : 'Add to your drive'}</div>
                      <div className="space-y-2">
                        {extrasCatalogue.map(extra => {
                          const qty = Number(chosenExtras[extra.id]) || 0;
                          const suffix = extra.unit === 'per_night' ? (type === 'stay' ? ' / night' : ' / day') : '';
                          return (
                            <div key={extra.id} className="flex items-center justify-between gap-3 px-4 py-3" style={{ border: `1px solid ${qty > 0 ? 'rgba(201,168,76,0.4)' : 'rgba(255,255,255,0.08)'}` }}>
                              <div className="min-w-0">
                                <div className="text-sm" style={{ color: '#F9F9F9' }}>{extra.name}</div>
                                <div className="text-[11px]" style={{ color: '#888' }}>
                                  ₦{Number(extra.price || 0).toLocaleString('en-NG')}{suffix}{extra.description ? ` · ${extra.description}` : ''}
                                </div>
                              </div>
                              <div className="flex items-center gap-2 flex-shrink-0">
                                <button
                                  type="button"
                                  onClick={() => setChosenExtras(current => {
                                    const next = Math.max(0, (Number(current[extra.id]) || 0) - 1);
                                    const copy = { ...current };
                                    if (next === 0) delete copy[extra.id]; else copy[extra.id] = next;
                                    return copy;
                                  })}
                                  className="w-8 h-8 disabled:opacity-30"
                                  style={{ border: '1px solid rgba(255,255,255,0.12)', color: '#ccc' }}
                                  disabled={qty === 0}
                                  aria-label={`Fewer ${extra.name}`}
                                >−</button>
                                <span className="w-6 text-center text-sm" style={{ color: qty > 0 ? '#C9A84C' : '#666' }}>{qty}</span>
                                <button
                                  type="button"
                                  onClick={() => setChosenExtras(current => ({ ...current, [extra.id]: Math.min(Number(extra.maxQty) || 1, (Number(current[extra.id]) || 0) + 1) }))}
                                  className="w-8 h-8 disabled:opacity-30"
                                  style={{ border: '1px solid rgba(255,255,255,0.12)', color: '#ccc' }}
                                  disabled={qty >= (Number(extra.maxQty) || 1)}
                                  aria-label={`More ${extra.name}`}
                                >+</button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  {quoteError && startDate && endDate && canProceedStep2 && (
                    <p className="text-xs mb-6" style={{ color: '#f87171' }}>{quoteError}</p>
                  )}
                  {startDate && endDate && nights < minimumNights && (
                    <p className="text-xs mb-6" style={{ color: '#f87171' }}>
                      This option needs at least {minimumNights} {type === 'stay' ? 'nights' : 'days'} — one night is 24 hours.
                    </p>
                  )}
                  {startDate && endDate && canProceedStep2 && (
                    <div className="p-5 mb-8" style={{ backgroundColor: 'rgba(201,168,76,0.07)', border: '1px solid rgba(201,168,76,0.2)' }}>
                      <div className="text-xs tracking-widest uppercase mb-3" style={{ color: '#C9A84C' }}>Booking Summary</div>
                      <div className="flex justify-between text-sm mb-2" style={{ color: '#aaaaaa' }}>
                        <span>{selectedItem?.name}</span>
                        <span>{nights} {type === 'stay' ? 'nights' : 'days'}</span>
                      </div>
                      {priceRows.map(row => (
                        <div key={`${row.label}-${row.amount}`} className="flex justify-between text-sm mb-2" style={{ color: '#aaaaaa' }}>
                          <span>{row.label}</span>
                          <span>₦{Number(row.amount || 0).toLocaleString('en-NG')}</span>
                        </div>
                      ))}
                      <div className="flex justify-between font-serif text-lg mt-3 pt-3" style={{ borderTop: '1px solid rgba(201,168,76,0.2)', color: '#F9F9F9' }}>
                        <span>Total</span>
                        <span>₦{total.toLocaleString()}</span>
                      </div>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <button
                      onClick={() => setStep(1)}
                      className="flex items-center gap-2 px-8 h-12 text-xs tracking-[0.2em] uppercase transition-all"
                      style={{ border: '1px solid rgba(255,255,255,0.1)', color: '#888888' }}
                    >
                      <ChevronLeft size={16} /> Back
                    </button>
                    <button
                      onClick={handleDatesNext}
                      disabled={!canProceedStep2 || availabilityChecking}
                      className="flex items-center gap-2 px-10 h-12 text-xs tracking-[0.2em] uppercase font-medium transition-all"
                      style={{ height: '52px', backgroundColor: canProceedStep2 ? '#C9A84C' : '#333', color: canProceedStep2 ? '#F9F9F9' : '#666' }}
                    >
                      {availabilityChecking ? 'Checking…' : 'Continue'} <ChevronRight size={16} />
                    </button>
                  </div>
                  {availabilityError && <p role="alert" className="mt-4 text-sm text-destructive">{availabilityError}</p>}
                </div>
              </motion.div>
            )}
            {/* STEP 3: Guest Details */}
            {step === 3 && (
              <motion.div key="step3" initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -30 }} transition={{ duration: 0.35 }}>
                <h2 className="font-serif text-3xl mb-8 text-center" style={{ color: '#F9F9F9' }}>Your Details</h2>
                <div className="max-w-2xl mx-auto">
                  <div className="space-y-5 mb-8">
                    {[
                      { field: 'name', label: 'Full Name', icon: User, type: 'text', required: true },
                      { field: 'email', label: 'Email Address', icon: Mail, type: 'email', required: true },
                      { field: 'phone', label: 'Phone Number', icon: Phone, type: 'tel', required: true },
                    ].map(({ field, label, icon: Icon, type: t, required }) => (
                      <div key={field}>
                        <label className="block text-xs tracking-[0.15em] uppercase mb-2" style={{ color: '#aaaaaa' }}>{label}</label>
                        <div className="relative">
                          <Icon size={14} className="absolute left-4 top-1/2 -translate-y-1/2" style={{ color: '#aaaaaa' }} />
                          <input
                            type={t}
                            required={required}
                            value={guestInfo[field]}
                            onChange={e => setGuestInfo({ ...guestInfo, [field]: e.target.value })}
                            className="w-full h-12 pl-10 pr-4 text-sm bg-transparent outline-none"
                            style={{ border: '1px solid rgba(255,255,255,0.1)', color: '#F9F9F9' }}
                            onFocus={e => { e.currentTarget.style.borderColor = '#C9A84C'; }}
                            onBlur={e => { e.currentTarget.style.borderColor = 'rgba(255,255,255,0.1)'; }}
                          />
                        </div>
                      </div>
                    ))}
                    <div>
                      <label className="block text-xs tracking-[0.15em] uppercase mb-2" style={{ color: '#aaaaaa' }}>Special Requests (Optional)</label>
                      <div className="relative">
                        <MessageSquare size={14} className="absolute left-4 top-4" style={{ color: '#aaaaaa' }} />
                        <textarea
                          rows={3}
                          value={guestInfo.requests}
                          onChange={e => setGuestInfo({ ...guestInfo, requests: e.target.value })}
                          className="w-full pl-10 pr-4 py-3 text-sm bg-transparent outline-none resize-none"
                          style={{ border: '1px solid rgba(255,255,255,0.1)', color: '#F9F9F9' }}
                          onFocus={e => { e.target.style.borderColor = '#C9A84C'; }}
                          onBlur={e => { e.target.style.borderColor = 'rgba(255,255,255,0.1)'; }}
                        />
                      </div>
                    </div>
                  </div>
                  <div className="flex justify-between">
                    <button onClick={() => setStep(2)} className="flex items-center gap-2 px-8 h-12 text-xs tracking-[0.2em] uppercase transition-all" style={{ border: '1px solid rgba(255,255,255,0.1)', color: '#888888' }}>
                      <ChevronLeft size={16} /> Back
                    </button>
                    <button
                      onClick={() => canProceedStep3 && setStep(4)}
                      disabled={!canProceedStep3}
                      className="flex items-center gap-2 px-10 h-12 text-xs tracking-[0.2em] uppercase font-medium transition-all"
                      style={{ height: '52px', backgroundColor: canProceedStep3 ? '#C9A84C' : '#333', color: canProceedStep3 ? '#F9F9F9' : '#666' }}
                    >
                      Review Booking <ChevronRight size={16} />
                    </button>
                  </div>
                </div>
              </motion.div>
            )}
            {/* STEP 4: Confirm & Pay */}
            {step === 4 && (
              <motion.div key="step4" initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -30 }} transition={{ duration: 0.35 }}>
                <h2 className="font-serif text-3xl mb-8 text-center" style={{ color: '#F9F9F9' }}>{type === 'drive' ? 'Confirm & Call' : 'Confirm & Pay'}</h2>
                <div className="max-w-2xl mx-auto">
                  {/* Summary Card */}
                  <div className="p-8 mb-6" style={{ backgroundColor: '#0a0a0a', border: '1px solid rgba(255,255,255,0.07)' }}>
                    <div className="flex items-center gap-4 pb-5 mb-5" style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                      <img src={selectedItem?.image_url} alt={selectedItem?.name} className="w-20 h-20 object-cover" />
                      <div>
                        <div className="font-serif text-xl mb-1" style={{ color: '#F9F9F9' }}>{selectedItem?.name}</div>
                        <div className="text-xs tracking-widest uppercase" style={{ color: '#C9A84C' }}>
                          {type === 'stay' ? 'Apartment Stay' : 'Car Rental'}
                        </div>
                      </div>
                    </div>
                    {[
                      { label: type === 'stay' ? 'Check-In' : 'Pick-Up', value: startDate },
                      { label: type === 'stay' ? 'Check-Out' : 'Return', value: endDate },
                      { label: 'Duration', value: `${nights} ${type === 'stay' ? 'nights' : 'days'}` },
                      { label: 'Guests', value: guests },
                      { label: 'Name', value: guestInfo.name },
                      { label: 'Email', value: guestInfo.email },
                      { label: 'Phone', value: guestInfo.phone },
                    ].map(({ label, value }) => (
                      <div key={label} className="flex justify-between py-2.5" style={{ borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
                        <span className="text-xs tracking-widest uppercase" style={{ color: '#aaaaaa' }}>{label}</span>
                        <span className="text-sm" style={{ color: '#F9F9F9' }}>{value}</span>
                      </div>
                    ))}
                    <div className="mt-4 pt-4" style={{ borderTop: '1px solid rgba(255,255,255,0.08)' }}>
                      {priceRows.map(row => (
                        <div key={`${row.label}-${row.amount}`} className="flex justify-between text-sm mb-2" style={{ color: '#aaaaaa' }}>
                          <span>{row.label}</span>
                          <span>₦{Number(row.amount || 0).toLocaleString('en-NG')}</span>
                        </div>
                      ))}
                      <div className="flex justify-between font-serif text-2xl mt-3 pt-3" style={{ borderTop: '1px solid rgba(255,255,255,0.08)', color: '#F9F9F9' }}>
                        <span>Total</span>
                        <span>₦{total.toLocaleString()}</span>
                      </div>
                    </div>
                  </div>
                  {type === 'drive' && (
                    <div className="flex items-center gap-3 p-5 mb-6" style={{ backgroundColor: 'rgba(201,168,76,0.07)', border: '1px solid rgba(201,168,76,0.2)' }}>
                      <Phone size={18} style={{ color: '#C9A84C', flexShrink: 0 }} />
                      <div>
                        <p className="text-sm mb-1" style={{ color: '#F9F9F9' }}>
                          Please call <a href={`tel:${CAR_BOOKING_PHONE_TEL}`} className="underline" style={{ color: '#C9A84C', fontWeight: 500 }}>{CAR_BOOKING_PHONE_DISPLAY}</a> to proceed with your car booking.
                        </p>
                        <p className="text-xs" style={{ color: '#aaaaaa' }}>
                          Our team will confirm availability and complete your reservation.
                        </p>
                      </div>
                    </div>
                  )}
                  {type === 'stay' && (
                    <div className="flex items-center gap-2 text-xs mb-6" style={{ color: '#aaaaaa' }}>
                      <Lock size={12} style={{ color: '#C9A84C' }} />
                      Secured by Paystack — Your payment is 256-bit SSL encrypted
                    </div>
                  )}
                  {!isSupabaseConfigured && <p role="alert" className="text-sm mb-5 text-destructive">Online booking is not configured. Please contact us to reserve.</p>}
                  {catalogError && <p role="alert" className="text-sm mb-5 text-destructive">{catalogError}</p>}
                  {paymentError && (
                    <p className="text-sm mb-5" role="alert" style={{ color: '#f87171' }}>{paymentError}</p>
                  )}
                  <div className="flex flex-col sm:flex-row gap-4">
                    <button onClick={() => setStep(3)} className="flex items-center justify-center gap-2 px-8 h-12 text-xs tracking-[0.2em] uppercase transition-all" style={{ border: '1px solid rgba(255,255,255,0.1)', color: '#888888' }}>
                      <ChevronLeft size={16} /> Back
                    </button>
                    {type === 'drive' ? (
                      <button
                        onClick={handleCallToBook}
                        disabled={callLoading || !isSupabaseConfigured}
                        className="flex-1 flex items-center justify-center gap-2 h-14 text-sm tracking-[0.2em] uppercase font-medium transition-all"
                        style={{ backgroundColor: '#C9A84C', color: '#F9F9F9' }}
                        onMouseEnter={e => { e.currentTarget.style.backgroundColor = '#a8873a'; }}
                        onMouseLeave={e => { e.currentTarget.style.backgroundColor = '#C9A84C'; }}
                      >
                        {callLoading ? (
                          <><Loader2 size={18} className="animate-spin" /> Preparing...</>
                        ) : (
                          <><Phone size={16} /> Proceed by Call</>
                        )}
                      </button>
                    ) : (
                      <>
                        <button
                          onClick={handleBankTransfer}
                          disabled={transferLoading || !isSupabaseConfigured}
                          className="flex-1 flex items-center justify-center gap-2 h-14 px-5 text-xs tracking-[0.15em] uppercase font-medium transition-all"
                          style={{ border: '1px solid #C9A84C', color: '#C9A84C' }}
                        >
                          {transferLoading ? <Loader2 size={18} className="animate-spin" /> : 'Pay by Bank Transfer'}
                        </button>
                        <button
                          onClick={handlePayment}
                          disabled={loading || !isSupabaseConfigured}
                          className="flex-1 flex items-center justify-center gap-2 h-14 text-sm tracking-[0.2em] uppercase font-medium transition-all"
                          style={{ backgroundColor: '#C9A84C', color: '#F9F9F9' }}
                          onMouseEnter={e => { e.currentTarget.style.backgroundColor = '#a8873a'; }}
                          onMouseLeave={e => { e.currentTarget.style.backgroundColor = '#C9A84C'; }}
                        >
                          {loading ? (
                            <><Loader2 size={18} className="animate-spin" /> Processing...</>
                          ) : (
                            <><Lock size={16} /> Pay ₦{total.toLocaleString()}</>
                          )}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </motion.div>
            )}
            {/* STEP 5: Success */}
            {step === 5 && (
              <motion.div
                key="step5"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.5 }}
                className="text-center py-16"
              >
                <div
                  className="w-20 h-20 flex items-center justify-center mx-auto mb-8"
                  style={{ backgroundColor: 'rgba(201,168,76,0.1)', border: '1px solid rgba(201,168,76,0.4)' }}
                >
                  <Check size={36} style={{ color: '#C9A84C' }} />
                </div>
                <h2 className="font-serif text-4xl mb-4" style={{ color: '#F9F9F9' }}>Booking Confirmed!</h2>
                <p className="text-sm leading-relaxed max-w-md mx-auto mb-3" style={{ color: '#aaaaaa' }}>
                  Your booking for <strong style={{ color: '#F9F9F9' }}>{selectedItem?.name}</strong> has been confirmed and payment processed.
                </p>
                <p className="text-sm mb-10" style={{ color: '#aaaaaa' }}>
                  A confirmation will be sent to <strong style={{ color: '#F9F9F9' }}>{guestInfo.email}</strong>
                </p>
                {type === 'drive' && (
                  <div className="flex items-center gap-3 p-5 mb-8 max-w-md mx-auto text-left" style={{ backgroundColor: 'rgba(201,168,76,0.07)', border: '1px solid rgba(201,168,76,0.2)' }}>
                    <Phone size={18} style={{ color: '#C9A84C', flexShrink: 0 }} />
                    <p className="text-sm" style={{ color: '#aaaaaa' }}>
                      Call <a href={`tel:${CAR_BOOKING_PHONE_TEL}`} className="underline" style={{ color: '#C9A84C', fontWeight: 500 }}>{CAR_BOOKING_PHONE_DISPLAY}</a> to finalize your car booking and confirm pickup details.
                    </p>
                  </div>
                )}
                <div className="flex flex-col sm:flex-row gap-4 justify-center">
                  <button
                    onClick={() => navigate('/')}
                    className="px-10 h-12 text-xs tracking-[0.2em] uppercase transition-all"
                    style={{ border: '1px solid rgba(255,255,255,0.15)', color: '#F9F9F9' }}
                    onMouseEnter={e => { e.currentTarget.style.borderColor = '#C9A84C'; e.currentTarget.style.color = '#C9A84C'; }}
                    onMouseLeave={e => { e.currentTarget.style.borderColor = 'rgba(255,255,255,0.15)'; e.currentTarget.style.color = '#F9F9F9'; }}
                  >
                    Back to Home
                  </button>
                  <button
                    onClick={() => navigate('/contact')}
                    className="px-10 h-12 text-xs tracking-[0.2em] uppercase font-medium transition-all"
                    style={{ backgroundColor: '#C9A84C', color: '#F9F9F9' }}
                  >
                    Contact Support
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </section>
      <BankTransferDialog
        open={transferOpen}
        onOpenChange={setTransferOpen}
        booking={transferBooking}
        total={total}
      />
      <CarRentalCallDialog
        open={callOpen}
        onOpenChange={setCallOpen}
        onReturnHome={() => navigate('/')}
      />
      {/* Support Section */}
      {step <= 4 && (
        <section className="py-16 px-6 lg:px-16" style={{ borderTop: '1px solid rgba(255,255,255,0.05)' }}>
          <div className="max-w-5xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-12 items-center">
            <div>
              <p className="eyebrow mb-3" style={{ color: '#C9A84C' }}>Need help with this booking?</p>
              <h2 className="font-serif font-light text-3xl mb-4" style={{ color: '#F9F9F9' }}>Let our team help you</h2>
              <p className="text-sm leading-relaxed mb-6" style={{ color: '#aaaaaa' }}>
                From selecting the perfect luxury vehicle to arranging your ideal stay, our experienced team is here to make every step effortless.
              </p>
              <div className="space-y-3 mb-6">
                {[
                  ['Monday – Tuesday', '8am – 10pm'],
                  ['Wednesday – Friday', '8am – 11pm'],
                  ['Weekend', '6am – 11pm'],
                ].map(([day, time]) => (
                  <div key={day} className="flex justify-between py-2" style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                    <span className="text-sm" style={{ color: '#C9A84C' }}>{day}</span>
                    <span className="text-sm" style={{ color: '#F9F9F9' }}>{time}</span>
                  </div>
                ))}
              </div>
              <a
                href="tel:+2347046007419"
                className="inline-flex items-center gap-2 px-8 h-12 text-xs tracking-[0.2em] uppercase font-medium transition-all"
                style={{ backgroundColor: '#C9A84C', color: '#F9F9F9' }}
                onMouseEnter={e => { e.currentTarget.style.backgroundColor = '#a8873a'; }}
                onMouseLeave={e => { e.currentTarget.style.backgroundColor = '#C9A84C'; }}
              >
                <Phone size={14} />
                Call: +234 704 600 7419
              </a>
            </div>
            <div
              className="aspect-[4/3] overflow-hidden"
              style={{
                backgroundImage: 'url(https://media.base44.com/images/public/6a5537674461cdc7bdad66cf/b6f1629da_generated_95d6086b.png)',
                backgroundSize: 'cover', backgroundPosition: 'center',
              }}
            />
          </div>
        </section>
      )}
    </div>
  );
}
