import crypto from 'node:crypto';
import { ApiError } from './http.js';
import { hashGuestToken, publicBooking } from './supabase.js';
import { buildQuote } from './pricing.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const HOLD_MINUTES = 20;
export const CHAUFFEUR_FEE_PER_DAY = 30000;

// Guest-facing lookup code. Random, so it cannot be derived from the booking,
// and short enough for staff to read out over the phone.
export function generateBookingReference() {
  return `FL-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

export function businessToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date());
}

export function nightsBetween(startDate, endDate) {
  return Math.round((Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86400000);
}

export function validateBookingInput(body = {}) {
  const bookingType = body.booking_type;
  const paymentMethod = body.payment_method || 'paystack';
  const itemId = String(body.item_id || '').trim();
  const startDate = body.start_date;
  const endDate = body.end_date;
  const guestEmail = String(body.guest_email || '').trim().toLowerCase();
  const guestName = String(body.guest_name || '').trim();
  const guestPhone = String(body.guest_phone || '').trim();
  const guestsCount = Number(body.guests_count);
  if (!['stay', 'drive'].includes(bookingType)) throw new ApiError(400, 'Choose a valid booking type.');
  // 'office' is a booking the team recorded themselves — cash at the desk, a
  // transfer already in the account, or a decision the owner made on the phone.
  if (!['paystack', 'bank_transfer', 'call_to_book', 'office'].includes(paymentMethod)) throw new ApiError(400, 'Choose a valid payment method.');
  if (paymentMethod === 'call_to_book' && bookingType !== 'drive') throw new ApiError(400, 'Call to book is only available for car rentals.');
  if (!itemId || itemId.length > 100) throw new ApiError(400, 'Choose a valid room or vehicle.');
  if (!DATE.test(startDate || '') || !DATE.test(endDate || '')) throw new ApiError(400, 'Enter valid dates.');
  const nights = nightsBetween(startDate, endDate);
  if (!Number.isFinite(nights) || nights < 1 || nights > 365) throw new ApiError(400, 'End date must be after start date, within one year.');
  if (startDate < businessToday()) throw new ApiError(400, 'Start date cannot be in the past.');
  if (!Number.isInteger(guestsCount) || guestsCount < 1 || guestsCount > 20) throw new ApiError(400, 'Enter a valid guest count.');
  if (!guestName || guestName.length > 120) throw new ApiError(400, 'Enter your full name.');
  if (!EMAIL.test(guestEmail) || guestEmail.length > 254) throw new ApiError(400, 'Enter a valid email address.');
  if (!guestPhone || guestPhone.length > 30) throw new ApiError(400, 'Enter a valid phone number.');
  const specialRequests = String(body.special_requests || '').slice(0, 2000);
  const chauffeur = bookingType === 'drive' && body.chauffeur === true;
  // Extras are identified by id and quantity; their prices always come from the
  // catalogue, never from the request.
  const extras = body.extras == null ? [] : (Array.isArray(body.extras) ? body.extras : null);
  if (extras === null) throw new ApiError(400, 'Extras must be a list.');
  if (extras.length > 10) throw new ApiError(400, 'That is too many extras.');
  return { bookingType, paymentMethod, itemId, startDate, endDate, nights, guestEmail, guestName, guestPhone, guestsCount, specialRequests, chauffeur, extras };
}

export async function findCatalogItem(client, bookingType, itemId) {
  const table = bookingType === 'stay' ? 'rooms' : 'cars';
  // A draft or archived item is not sellable, no matter how old the link is.
  const published = row => client.from(table).select('*').eq(row.column, row.value).eq('active', true).eq('status', 'published').maybeSingle();
  let result = await published({ column: 'slug', value: itemId });
  if (!result.data && UUID.test(itemId)) result = await published({ column: 'id', value: itemId });
  if (!result.data) result = await published({ column: 'legacy_id', value: itemId });
  if (result.error) throw new ApiError(503, 'Catalog is temporarily unavailable.');
  if (!result.data) throw new ApiError(400, 'The selected room or vehicle is unavailable.');
  return result.data;
}

export async function quoteBooking(client, item, input) {
  const unitPrice = Number(input.bookingType === 'stay' ? item.price_per_night : item.price_per_day);
  if (!Number.isFinite(unitPrice) || unitPrice <= 0) throw new ApiError(503, 'Catalog pricing is unavailable.');
  const capacity = Number(input.bookingType === 'stay' ? item.max_guests : item.seats);
  if (Number.isFinite(capacity) && capacity > 0 && input.guestsCount > capacity) throw new ApiError(400, `This option accepts at most ${capacity} guests.`);
  if (input.chauffeur && item.chauffeur_available === false) throw new ApiError(400, 'Chauffeur service is unavailable for this vehicle.');
  // The shortest bookable stay is one night, or the item's own minimum if that
  // is longer. One night is the 24-hour block, whatever the clock times are.
  const minimum = Math.max(1, Number(input.bookingType === 'stay' ? item.min_nights : item.min_days) || 1);
  if (input.nights < minimum) {
    throw new ApiError(400, `This ${input.bookingType === 'stay' ? 'apartment' : 'vehicle'} requires a minimum of ${minimum} ${input.bookingType === 'stay' ? 'night' : 'day'}${minimum === 1 ? '' : 's'}.`);
  }
  const horizon = Number(item.booking_horizon_days);
  if (Number.isFinite(horizon) && horizon > 0) {
    const ahead = Math.round((Date.parse(`${input.startDate}T00:00:00Z`) - Date.parse(`${businessToday()}T00:00:00Z`)) / 86400000);
    if (ahead > horizon) throw new ApiError(400, `This option can be booked up to ${horizon} days ahead.`);
  }
  const notice = Number(item.notice_hours);
  if (Number.isFinite(notice) && notice > 0) {
    const earliest = Date.now() + notice * 3600000;
    if (Date.parse(`${input.startDate}T14:00:00+01:00`) < earliest) {
      throw new ApiError(400, `This option needs at least ${notice} hours' notice.`);
    }
  }
  // Seasonal rates, fees, taxes and extras all come from the shared engine, so
  // the recorded total is the one the guest was quoted.
  const quote = await buildQuote(client, {
    item,
    itemType: input.bookingType,
    startDate: input.startDate,
    endDate: input.endDate,
    chauffeur: input.chauffeur,
    extras: input.extras,
    chauffeurFallback: CHAUFFEUR_FEE_PER_DAY,
  });
  return { unitPrice: quote.baseRate, totalAmount: quote.total, quote };
}

export function isActiveHold(row, now = Date.now()) {
  if (row.booking_status === 'cancelled') return false;
  if (row.payment_status === 'paid') return true;
  return row.payment_status === 'pending'
    && row.transfer_status !== 'expired'
    && row.hold_expires_at != null
    && Date.parse(row.hold_expires_at) > now;
}

// A blackout the owner set in the admin panel is as real as a reservation: the
// apartment is in maintenance, the car is off the road, or the family is using
// it. Blocks are inclusive of both dates, and checked after reservations so the
// caller can say which one blocked the request.
export async function checkAvailability(client, { itemId, itemType, startDate, endDate, excludeBookingId }) {
  const { data, error } = await client.from('bookings')
    .select('id,item_id,start_date,end_date,payment_status,transfer_status,booking_status,hold_expires_at')
    .eq('item_id', itemId).lt('start_date', endDate).gt('end_date', startDate).limit(500);
  if (error) throw new ApiError(503, 'Availability is temporarily unavailable.');
  const conflict = (data || []).some(row => row.id !== excludeBookingId && isActiveHold(row));
  if (conflict) return { available: false, reason: 'reserved' };

  const blocks = await client.from('catalogue_blocks').select('*').eq('item_id', itemId).limit(200);
  if (blocks.error) {
    // A deployment that predates the blocks table must not stop bookings.
    return { available: true, reason: null };
  }
  const blocked = (blocks.data || []).some(block => {
    if (itemType && block.item_type && block.item_type !== itemType) return false;
    return String(block.starts_on) < String(endDate) && String(block.ends_on) >= String(startDate);
  });
  if (blocked) {
    const blocking = (blocks.data || []).find(block => String(block.starts_on) < String(endDate) && String(block.ends_on) >= String(startDate));
    return { available: false, reason: 'blocked', block: blocking || null };
  }
  return { available: true, reason: null };
}

export async function createBookingRecord(client, body) {
  const input = validateBookingInput(body);
  const item = await findCatalogItem(client, input.bookingType, input.itemId);
  const canonicalItemId = item.slug || item.legacy_id || item.id;
  const availability = await checkAvailability(client, { itemId: canonicalItemId, itemType: input.bookingType, startDate: input.startDate, endDate: input.endDate });
  if (!availability.available) {
    throw new ApiError(409, availability.reason === 'blocked'
      ? 'Those dates are closed for this option. Please choose different dates.'
      : 'Those dates are no longer available. Please choose different dates.', 'dates_unavailable');
  }
  const { unitPrice, totalAmount, quote } = await quoteBooking(client, item, input);
  const guestToken = crypto.randomBytes(32).toString('base64url');
  const record = {
    booking_type: input.bookingType,
    item_id: canonicalItemId,
    item_name: item.name,
    start_date: input.startDate,
    end_date: input.endDate,
    guest_name: input.guestName,
    guest_email: input.guestEmail,
    guest_phone: input.guestPhone,
    guests_count: input.guestsCount,
    chauffeur: input.chauffeur,
    special_requests: input.specialRequests,
    nights_or_days: input.nights,
    unit_price: unitPrice,
    total_amount: totalAmount,
    payment_status: 'pending',
    payment_method: input.paymentMethod,
    payment_reference: input.paymentMethod === 'paystack' ? `FRENSIC_${crypto.randomUUID().replaceAll('-', '').toUpperCase()}` : null,
    // Payments and the lookup reference are different things: a call-to-book
    // car has no payment_reference but every booking is still retrievable.
    booking_reference: generateBookingReference(),
    transfer_status: input.paymentMethod === 'bank_transfer' ? 'awaiting_payment' : null,
    // Call-to-book requests are confirmed manually by staff, so they do not create a short checkout hold.
    hold_expires_at: input.paymentMethod === 'call_to_book' ? null : new Date(Date.now() + HOLD_MINUTES * 60000).toISOString(),
    guest_access_hash: hashGuestToken(guestToken),
    // The receipt explains itself: what was charged, and why.
    price_breakdown: quote,
  };
  const { data, error } = await client.from('bookings').insert(record).select().single();
  if (error) {
    if (['23505', '23P01'].includes(error.code)) throw new ApiError(409, 'Those dates are no longer available. Please choose different dates.', 'dates_unavailable');
    throw new ApiError(503, 'Booking could not be created. Please try again.');
  }

  if (quote.extras?.length) {
    // The sale is already recorded; a failure here must not fail the booking,
    // but it must be visible in the log.
    const { error: extrasError } = await client.from('booking_extras').insert(quote.extras.map(extra => ({
      booking_id: data.id,
      extra_id: extra.id,
      name: extra.name,
      unit: extra.unit,
      qty: extra.qty,
      unit_price: extra.unitPrice,
      total: extra.total,
    })));
    if (extrasError) console.error('[booking-extras]', extrasError.message);
  }

  return { ...publicBooking(data), guest_access_token: guestToken };
}

export async function markBookingPaid(client, transaction) {
  const reference = transaction.reference;
  const { data: booking, error } = await client.from('bookings').select('*').eq('payment_reference', reference).single();
  if (error || !booking) throw new ApiError(404, 'Booking not found for this payment reference.', 'booking_not_found');
  if (booking.payment_status === 'paid') return { booking, alreadyPaid: true, conflict: false };
  const expectedAmount = Math.round(Number(booking.total_amount) * 100);
  if (
    transaction.status !== 'success' || Number(transaction.amount) !== expectedAmount ||
    transaction.currency !== 'NGN' ||
    String(transaction.customer?.email || '').toLowerCase() !== booking.guest_email.toLowerCase()
  ) throw new ApiError(400, 'Payment details do not match this booking.', 'payment_mismatch');

  const update = {
    payment_status: 'paid', booking_status: 'confirmed', hold_expires_at: null,
    payment_verified_at: new Date().toISOString(), payment_verified_by: 'paystack',
  };
  let result = await client.from('bookings').update(update).eq('id', booking.id).eq('payment_status', 'pending').select();
  if (result.error && ['23505', '23P01'].includes(result.error.code)) {
    result = await client.from('bookings').update({ ...update, booking_status: 'cancelled' }).eq('id', booking.id).eq('payment_status', 'pending').select();
    if (result.data?.[0]) return { booking: result.data[0], alreadyPaid: false, conflict: true };
  }
  if (result.error) throw new ApiError(503, 'Payment was received but booking confirmation is pending. Please contact support.', 'confirmation_pending');
  if (!result.data?.[0]) {
    const { data: current } = await client.from('bookings').select('*').eq('id', booking.id).single();
    if (current?.payment_status === 'paid') return { booking: current, alreadyPaid: true, conflict: current.booking_status === 'cancelled' };
    throw new ApiError(409, 'Booking state changed. Please contact support.', 'booking_state_changed');
  }
  return { booking: result.data[0], alreadyPaid: false, conflict: false };
}
