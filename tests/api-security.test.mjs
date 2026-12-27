import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { registerHooks } from 'node:module';
import { createFakeClient, mockResponse } from './helpers/fakeSupabase.mjs';

process.env.SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'fake-service-key';
process.env.PAYSTACK_SECRET_KEY = 'fake-paystack-secret';
process.env.APP_URL = 'https://example.test';
process.env.GOOGLE_CLIENT_ID = 'fake-google-client';
process.env.GOOGLE_CLIENT_SECRET = 'fake-google-secret';
process.env.GOOGLE_REFRESH_TOKEN = 'fake-google-refresh';
process.env.SMTP_HOST = 'smtp.example.test';
process.env.SMTP_PORT = '465';
process.env.SMTP_USER = 'info@example.test';
process.env.SMTP_PASS = 'fake-smtp-password';
process.env.SLACK_BOT_TOKEN = 'fake-slack';
process.env.SLACK_CHANNEL_ID = 'fake-channel';

const store = {
  // Mirrors the columns the inventory migration adds: an item is sellable only
  // when it is both active and published, and every booking has a minimum.
  rooms: [{
    id: crypto.randomUUID(), slug: 'royal-haven', name: 'Royal Haven', price_per_night: 250000,
    max_guests: 6, active: true, status: 'published', location: 'abuja',
    min_nights: 1, booking_horizon_days: 365, check_in_time: '14:00', check_out_time: '11:00',
  }],
  cars: [{
    id: crypto.randomUUID(), slug: 'luxurious-style', name: 'Luxurious Style', price_per_day: 80000,
    seats: 4, chauffeur_available: true, active: true, status: 'published', location: 'abuja',
    min_days: 1, booking_horizon_days: 365, chauffeur_fee: 30000, pickup_time: '09:00', return_time: '09:00',
  }],
  bookings: [], reviews: [], profiles: [
    { id: 'staff-user', role: 'staff', full_name: 'Staff' },
    { id: 'guest-user', role: 'user', full_name: 'Guest' },
  ],
  admin_credentials: [],
  usersByToken: {
    'staff-token': { id: 'staff-user', email: 'staff@example.com', email_confirmed_at: '2026-01-01' },
    'guest-token': { id: 'guest-user', email: 'guest@example.com', email_confirmed_at: '2026-01-01' },
  },
};
globalThis.__fakeClient = createFakeClient(store);
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@supabase/supabase-js') return { url: 'fake:supabase-js', shortCircuit: true };
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === 'fake:supabase-js') return { format: 'module', source: 'export const createClient = () => globalThis.__fakeClient;', shortCircuit: true };
    return nextLoad(url, context);
  },
});

const external = { gmail: [], calendar: [], slack: [] };
const { setMailTransportFactory } = await import('../api/_lib/mail.js');
setMailTransportFactory(() => ({
  sendMail: async message => {
    external.gmail.push(message);
    return { messageId: `smtp-${external.gmail.length}` };
  },
}));
let paystackTransaction = null;
globalThis.fetch = async (url, options = {}) => {
  const target = String(url);
  if (target.includes('oauth2.googleapis.com/token')) return { ok: true, json: async () => ({ access_token: 'fake-google-token' }) };
  if (target.includes('api.paystack.co/transaction/verify/')) return { ok: true, json: async () => ({ status: true, data: paystackTransaction }) };
  if (target.includes('gmail.googleapis.com')) { external.gmail.push(JSON.parse(options.body)); return { ok: true, json: async () => ({}) }; }
  if (target.includes('googleapis.com/calendar')) { external.calendar.push(JSON.parse(options.body)); return { ok: true, json: async () => ({ id: `event-${external.calendar.length}` }) }; }
  if (target.includes('slack.com/api/chat.postMessage')) { external.slack.push(JSON.parse(options.body)); return { ok: true, json: async () => ({ ok: true }) }; }
  throw new Error(`Unexpected external request: ${target}`);
};

const { default: dataHandler } = await import('../api/_lib/routes/data.js');
const { default: analyticsHandler } = await import('../api/_lib/routes/analytics.js');
const { redactChanges } = await import('../api/_lib/audit.js');
const { describeDevice, normalisePath, referrerHost, visitorHash } = await import('../api/_lib/analytics.js');
const { default: lookupHandler, normalizeReference } = await import('../api/_lib/routes/lookupBooking.js');
const { default: createBooking } = await import('../api/_lib/routes/createBooking.js');
const { default: verifyPayment } = await import('../api/_lib/routes/verifyPayment.js');
const { default: webhook } = await import('../api/_lib/routes/paystackWebhook.js');
const { default: calendarHandler } = await import('../api/_lib/routes/addBookingToCalendar.js');
const { default: availabilityHandler } = await import('../api/_lib/routes/checkAvailability.js');
const { default: prepareReceipt } = await import('../api/_lib/routes/prepareReceiptUpload.js');
const { default: submitReceipt } = await import('../api/_lib/routes/submitReceipt.js');
const { default: adminHandler } = await import('../api/_lib/routes/verifyAdminCredentials.js');
const { verifyAdminToken, CURRENT_PASSWORD_ITERATIONS } = await import('../api/_lib/admin.js');
const { sendBookingEmail, addBookingCalendarEvent, sendPaidSlack } = await import('../api/_lib/notifications.js');

// Dates are derived from today so the "start date cannot be in the past"
// guard never turns this suite red purely because the calendar advanced.
const daysFromToday = days => {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
const windowDates = (from, to) => ({ start_date: daysFromToday(from), end_date: daysFromToday(to) });

const validBooking = {
  booking_type: 'stay', item_id: 'royal-haven', ...windowDates(30, 32),
  guest_name: 'Synthetic Guest', guest_email: 'guest@example.com', guest_phone: '08000000000', guests_count: 2,
  payment_method: 'paystack', total_amount: 0, unit_price: 0,
};
const req = (body, headers = {}) => ({ method: 'POST', headers, body, socket: { remoteAddress: '127.0.0.1' } });

test('anonymous callers cannot read private bookings by email or mark them paid', async () => {
  let res = mockResponse();
  await dataHandler(req({ entity: 'Booking', action: 'filter', query: { guest_email: 'guest@example.com' } }), res);
  assert.equal(res.statusCode, 403);
  res = mockResponse();
  await dataHandler(req({ entity: 'Booking', action: 'update', id: 'any-id', data: { payment_status: 'paid' } }), res);
  assert.equal(res.statusCode, 403);
});

test('booking creation recalculates price server-side and issues a capability token', async () => {
  const res = mockResponse();
  await createBooking(req(validBooking), res);
  assert.equal(res.statusCode, 201);
  assert.equal(res.body.total_amount, 500000);
  assert.equal(res.body.unit_price, 250000);
  assert.ok(res.body.guest_access_token);
  assert.equal(res.body.guest_access_hash, undefined);
  assert.ok(res.body.payment_reference.startsWith('FRENSIC_'));
});

test('car rentals can be created as call-to-book without Paystack', async () => {
  const res = mockResponse();
  await createBooking(req({
    ...validBooking,
    booking_type: 'drive', item_id: 'luxurious-style', payment_method: 'call_to_book',
    ...windowDates(40, 42), guests_count: 2,
  }), res);
  assert.equal(res.statusCode, 201, JSON.stringify(res.body));
  assert.equal(res.body.payment_method, 'call_to_book');
  assert.equal(res.body.payment_reference, null);
  assert.equal(res.body.hold_expires_at, null);
  assert.equal(res.body.total_amount, 160000);
  assert.ok(res.body.guest_access_token);
  const stay = mockResponse();
  await createBooking(req({ ...validBooking, payment_method: 'call_to_book', ...windowDates(50, 52) }), stay);
  assert.equal(stay.statusCode, 400);
});

test('verified guests can read only their own bookings', async () => {
  let res = mockResponse();
  await dataHandler(req({ entity: 'Booking', action: 'filter', query: { guest_email: 'guest@example.com' } }, { authorization: 'Bearer guest-token' }), res);
  assert.equal(res.statusCode, 200);
  assert.ok(res.body.length >= 1);
  res = mockResponse();
  await dataHandler(req({ entity: 'Booking', action: 'filter', query: { guest_email: 'someone-else@example.com' } }, { authorization: 'Bearer guest-token' }), res);
  assert.equal(res.statusCode, 403);
});

test('overlapping active reservations are rejected', async () => {
  const res = mockResponse();
  await createBooking(req({ ...validBooking, guest_email: 'other@example.com' }), res);
  assert.equal(res.statusCode, 409);
  const availability = mockResponse();
  await availabilityHandler(req({ booking_type: 'stay', item_id: 'royal-haven', ...windowDates(31, 33) }), availability);
  assert.equal(availability.body.available, false);
});

test('payment verification requires booking access, exact amount, and is idempotent', async () => {
  const created = mockResponse();
  await createBooking(req({ ...validBooking, ...windowDates(60, 62), guest_name: '<img src=x onerror=alert(1)>' }), created);
  const booking = created.body;
  let res = mockResponse();
  await verifyPayment(req({ bookingId: booking.id }), res);
  assert.equal(res.statusCode, 403);
  paystackTransaction = { status: 'success', reference: booking.payment_reference, amount: 1, currency: 'NGN', customer: { email: booking.guest_email } };
  res = mockResponse();
  await verifyPayment(req({ bookingId: booking.id }, { 'x-booking-token': booking.guest_access_token }), res);
  assert.equal(res.statusCode, 400);
  paystackTransaction.amount = 50000000;
  res = mockResponse();
  await verifyPayment(req({ bookingId: booking.id }, { 'x-booking-token': booking.guest_access_token }), res);
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.equal(res.body.booking.payment_status, 'paid');
  const calendarCount = external.calendar.length;
  const gmailCount = external.gmail.length;
  res = mockResponse();
  await verifyPayment(req({ bookingId: booking.id }, { 'x-booking-token': booking.guest_access_token }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(external.calendar.length, calendarCount);
  assert.equal(external.gmail.length, gmailCount);
  const raw = external.gmail.map(message => String(message.html || '')).join('\n');
  assert.ok(raw.includes('&lt;img'));
  assert.ok(!raw.includes('<img src=x'));
  assert.ok(raw.includes('602d336b8_Untitleddesign1.png'));
});

test('Paystack webhook requires a valid signature and confirms payment', async () => {
  const created = mockResponse();
  await createBooking(req({ ...validBooking, ...windowDates(70, 72) }), created);
  const booking = created.body;
  const raw = Buffer.from(JSON.stringify({ event: 'charge.success', data: { reference: booking.payment_reference } }));
  const invalid = mockResponse();
  await webhook({ method: 'POST', headers: { 'x-paystack-signature': 'bad' }, [Symbol.asyncIterator]: () => Readable.from([raw])[Symbol.asyncIterator]() }, invalid);
  assert.equal(invalid.statusCode, 401);
  paystackTransaction = { status: 'success', reference: booking.payment_reference, amount: 50000000, currency: 'NGN', customer: { email: booking.guest_email } };
  const signature = crypto.createHmac('sha512', process.env.PAYSTACK_SECRET_KEY).update(raw).digest('hex');
  const valid = mockResponse();
  await webhook({ method: 'POST', headers: { 'x-paystack-signature': signature }, [Symbol.asyncIterator]: () => Readable.from([raw])[Symbol.asyncIterator]() }, valid);
  assert.equal(valid.statusCode, 200, JSON.stringify(valid.body));
  assert.equal(store.bookings.find(row => row.id === booking.id).payment_status, 'paid');
});

test('calendar notifications require staff and do not duplicate events', async () => {
  const booking = store.bookings.find(row => row.payment_status === 'paid');
  let res = mockResponse();
  await calendarHandler(req({ booking: { id: booking.id } }), res);
  assert.equal(res.statusCode, 403);
  const before = external.calendar.length;
  res = mockResponse();
  await calendarHandler(req({ booking: { id: booking.id } }, { authorization: 'Bearer staff-token' }), res);
  assert.equal(res.statusCode, 200);
  res = mockResponse();
  await calendarHandler(req({ booking: { id: booking.id } }, { authorization: 'Bearer staff-token' }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(external.calendar.length, before);
});

test('booking emails are sent through domain SMTP with a monitored reply address', async () => {
  const { sendMail } = await import('../api/_lib/mail.js');
  const before = external.gmail.length;
  await sendMail({ to: 'guest@example.com', subject: 'Booking Confirmed — Royal Haven', html: '<p>Details</p>' });
  assert.equal(external.gmail.length, before + 1);
  const message = external.gmail.at(-1);
  assert.equal(message.to, 'guest@example.com');
  assert.equal(message.subject, 'Booking Confirmed — Royal Haven');
  assert.ok(message.from.includes('Frensic Luxury Apartments'));
  assert.ok(message.from.includes('info@example.test'));
  assert.equal(message.replyTo, 'frensicluxuryapartment@gmail.com');
  await assert.rejects(() => sendMail({ to: '', subject: 'x', html: 'x' }), error => error.status === 400);
});

test('SMTP failures surface as a delivery error without leaking transport details', async () => {
  const { sendMail, setMailTransportFactory } = await import('../api/_lib/mail.js');
  setMailTransportFactory(() => ({ sendMail: async () => { throw Object.assign(new Error('535 auth rejected'), { code: 'EAUTH' }); } }));
  try {
    await assert.rejects(
      () => sendMail({ to: 'guest@example.com', subject: 'x', html: 'x' }),
      error => error.status === 502 && error.code === 'email_failed' && !/535|EAUTH/.test(error.message),
    );
  } finally {
    setMailTransportFactory(() => ({ sendMail: async message => { external.gmail.push(message); return { messageId: 'restored' }; } }));
  }
});

test('guests retrieve a booking with its reference and email, without an emailed code', async () => {
  const created = mockResponse();
  await createBooking(req({ ...validBooking, ...windowDates(90, 92), guest_email: 'lookup@example.com' }), created);
  const booking = created.body;
  const reference = booking.booking_reference;
  assert.match(reference, /^FL-[0-9A-F]{8}$/);

  // Typed sloppily, still accepted.
  let res = mockResponse();
  await lookupHandler(req({ reference: reference.toLowerCase().replace('fl-', 'fl '), email: 'Lookup@Example.com' }), res);
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.equal(res.body.booking.id, booking.id);
  assert.equal(res.body.booking.guest_access_hash, undefined);
  assert.equal(res.body.booking.guest_access_token, undefined);

  // Wrong email and unknown reference are indistinguishable, so the response
  // never confirms that a reference exists.
  const wrongEmail = mockResponse();
  await lookupHandler(req({ reference, email: 'someone-else@example.com' }), wrongEmail);
  assert.equal(wrongEmail.statusCode, 404);
  const unknown = mockResponse();
  await lookupHandler(req({ reference: 'FL-00000000', email: 'lookup@example.com' }), unknown);
  assert.equal(unknown.statusCode, 404);
  assert.equal(wrongEmail.body.error, unknown.body.error);

  // Input validation.
  const bad = mockResponse();
  await lookupHandler(req({ reference: 'x', email: 'lookup@example.com' }), bad);
  assert.equal(bad.statusCode, 400);
  const noEmail = mockResponse();
  await lookupHandler(req({ reference, email: 'not-an-email' }), noEmail);
  assert.equal(noEmail.statusCode, 400);

  assert.equal(normalizeReference('fl 6d029a2d'), 'FL-6D029A2D');
  assert.equal(normalizeReference('6D029A2D'), 'FL-6D029A2D');
});

test('the booking reference reaches the guest email and staff tools', async () => {
  const { sendBookingEmail } = await import('../api/_lib/notifications.js');
  const sent = mockResponse();
  await createBooking(req({ ...validBooking, ...windowDates(100, 102), guest_email: 'staff-tools@example.com' }), sent);
  const booking = sent.body;
  const stored = store.bookings.find(row => row.id === booking.id);
  assert.equal(stored.booking_reference, booking.booking_reference);

  const client = {
    storage: { from: () => ({ createSignedUrl: async () => ({ data: { signedUrl: 'https://example.test/r.pdf' } }) }) },
    from: () => ({ update: () => ({ eq: () => ({ is: async () => ({ error: null }) }) }) }),
  };
  const before = external.gmail.length;
  await sendBookingEmail(client, stored);
  const guestMail = external.gmail.slice(before).find(message => message.to === 'staff-tools@example.com');
  assert.ok(guestMail, 'the guest receives the confirmation');
  assert.ok(guestMail.html.includes(booking.booking_reference));
  assert.ok(guestMail.html.includes('Look the reservation up at any time'));

  // Staff can read the reference, correct it, and export it.
  const listed = mockResponse();
  await dataHandler(req({ entity: 'Booking', action: 'list' }, { authorization: 'Bearer staff-token' }), listed);
  const listedBooking = listed.body.find(row => row.id === booking.id);
  assert.equal(listedBooking.booking_reference, booking.booking_reference);
  const updated = mockResponse();
  await dataHandler(req({ entity: 'Booking', action: 'update', id: booking.id, data: { booking_reference: 'FL-AAAABBBB' } }, { authorization: 'Bearer staff-token' }), updated);
  assert.equal(updated.statusCode, 200);
  assert.equal(store.bookings.find(row => row.id === booking.id).booking_reference, 'FL-AAAABBBB');
});

test('public reviews are moderated before publication', async () => {
  const created = mockResponse();
  await dataHandler(req({ entity: 'Review', action: 'create', data: { guest_name: 'Guest', body: 'Nice', rating: 5, status: 'approved' } }), created);
  assert.equal(created.statusCode, 200);
  assert.equal(created.body.status, 'pending');
  const listed = mockResponse();
  await dataHandler(req({ entity: 'Review', action: 'list' }), listed);
  assert.deepEqual(listed.body, []);
});


test('staff cannot change catalog pricing', async () => {
  const res = mockResponse();
  await dataHandler(req({ entity: 'Room', action: 'update', id: store.rooms[0].id, data: { price_per_night: 1 } }, { authorization: 'Bearer staff-token' }), res);
  assert.equal(res.statusCode, 403);
});


test('bank-transfer receipts require booking access, a prepared path, and a completed upload', async () => {
  const created = mockResponse();
  await createBooking(req({ ...validBooking, payment_method: 'bank_transfer', ...windowDates(80, 82) }), created);
  assert.equal(created.statusCode, 201);
  const booking = created.body;
  let res = mockResponse();
  await prepareReceipt(req({ bookingId: booking.id, fileName: 'receipt.pdf', contentType: 'application/pdf', size: 100 }), res);
  assert.equal(res.statusCode, 403);
  res = mockResponse();
  await prepareReceipt(req({ bookingId: booking.id, fileName: 'receipt.pdf', contentType: 'application/pdf', size: 100 }, { 'x-booking-token': booking.guest_access_token }), res);
  assert.equal(res.statusCode, 200);
  const prepared = res.body;
  res = mockResponse();
  await submitReceipt(req({ bookingId: booking.id, path: 'receipts/other/file.pdf' }, { 'x-booking-token': booking.guest_access_token }), res);
  assert.equal(res.statusCode, 400);
  res = mockResponse();
  await submitReceipt(req({ bookingId: booking.id, path: prepared.path }, { 'x-booking-token': booking.guest_access_token }), res);
  assert.equal(res.statusCode, 400);
  store.files = [{ folder: prepared.path.split('/').slice(0, -1).join('/'), name: prepared.path.split('/').at(-1), metadata: { size: 100 } }];
  res = mockResponse();
  await submitReceipt(req({ bookingId: booking.id, path: prepared.path }, { 'x-booking-token': booking.guest_access_token }), res);
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.equal(res.body.booking.transfer_status, 'receipt_submitted');
});

test('single-function router preserves URLs, rejects unknown routes, and parses bounded JSON', async () => {
  const { default: handler, config } = await import('../api/index.js');
  assert.equal(config.api.bodyParser, false);
  const rawReq = (action, body, method = 'POST') => {
    const raw = Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    return { method, query: { __frensic_route: action }, headers: {}, socket: { remoteAddress: '127.0.0.1' }, [Symbol.asyncIterator]: () => Readable.from([raw])[Symbol.asyncIterator]() };
  };
  let res = mockResponse();
  await handler(rawReq('data', { entity: 'Booking', action: 'update', id: 'any-id', data: { payment_status: 'paid' } }), res);
  assert.equal(res.statusCode, 403);
  res = mockResponse();
  await handler(rawReq('missing', {}), res);
  assert.equal(res.statusCode, 404);
  res = mockResponse();
  await handler(rawReq('data', {}, 'GET'), res);
  assert.equal(res.statusCode, 405);
  res = mockResponse();
  await handler(rawReq('data', '{bad json'), res);
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.code, 'invalid_json');
  res = mockResponse();
  await handler(rawReq('data', []), res);
  assert.equal(res.statusCode, 400);
  res = mockResponse();
  await handler(rawReq('data', 'x'.repeat(1024 * 1024 + 1)), res);
  assert.equal(res.statusCode, 413);
  res = mockResponse();
  await handler({ ...rawReq('paystackWebhook', { event: 'charge.success' }), headers: { 'x-paystack-signature': 'bad' } }, res);
  assert.equal(res.statusCode, 401);
});

test('visitor analytics is counted without cookies, IPs, or full addresses', async () => {
  store.analytics_sessions = [];
  let res = mockResponse();
  await analyticsHandler(req({ action: 'notify', path: '/rooms?utm_source=newsletter&token=secret', referrer: 'https://www.google.com/search?q=frensic+abuja' }), res);
  assert.equal(res.statusCode, 200);
  const stored = store.analytics_sessions.at(-1);
  // A query string would leak search terms and tokens, so only the path is kept.
  assert.equal(stored.p_path, '/rooms');
  // Only the referring host is stored, never the search query.
  assert.equal(stored.p_referrer_host, 'www.google.com');
  assert.match(stored.p_visitor_hash, /^[0-9a-f]{32}$/);
  assert.equal(stored.p_visitor_hash.includes('127.0.0.1'), false);

  // Staff screens are not guest traffic.
  res = mockResponse();
  await analyticsHandler(req({ action: 'notify', path: '/dashboard/admin' }), res);
  assert.equal(store.analytics_sessions.at(-1).p_path, '/internal');

  // The salt is per day, so yesterday's hash cannot be matched to today's.
  const request = { headers: { 'x-forwarded-for': '203.0.113.9' }, socket: {} };
  assert.notEqual(visitorHash(request, '2026-12-01'), visitorHash(request, '2026-12-02'));
  assert.equal(visitorHash(request, '2026-12-01'), visitorHash(request, '2026-12-01'));

  assert.deepEqual(describeDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1'), { device: 'mobile', browser: 'Safari', os: 'iOS' });
  assert.equal(describeDevice('Mozilla/5.0 (Windows NT 10.0) Chrome/120').device, 'desktop');
  assert.equal(describeDevice('Mozilla/5.0 (iPad; CPU OS 17_0) Safari/604.1').device, 'tablet');
  assert.equal(referrerHost('not a url'), null);
  assert.equal(normalisePath('relative'), '/');
});

test('only an administrator can read analytics or the audit log', async () => {
  const previous = { username: process.env.ADMIN_USERNAME, password: process.env.ADMIN_PASSWORD };
  process.env.ADMIN_USERNAME = 'test-admin';
  process.env.ADMIN_PASSWORD = 'fake-bootstrap-password';
  store.admin_credentials = [];
  try {
    // Anonymous callers get nothing at all.
    let res = mockResponse();
    await analyticsHandler(req({ action: 'summary', days: 30 }), res);
    assert.equal(res.statusCode, 403);
    res = mockResponse();
    await analyticsHandler(req({ action: 'audit' }), res);
    assert.equal(res.statusCode, 403);

    // A staff session, which is enough for bookings, is not enough here.
    res = mockResponse();
    await analyticsHandler(req({ action: 'summary' }, { authorization: 'Bearer staff-token' }), res);
    assert.equal(res.statusCode, 403);

    const login = mockResponse();
    await adminHandler(req({ username: 'test-admin', password: process.env.ADMIN_PASSWORD }), login);
    assert.equal(login.statusCode, 200);
    const headers = { 'x-admin-token': login.body.sessionToken };
    res = mockResponse();
    await analyticsHandler(req({ action: 'summary', days: 7 }, headers), res);
    assert.equal(res.statusCode, 200);
    assert.equal(typeof res.body.analytics.views, 'number');
    assert.ok(Array.isArray(res.body.recentAudit));

    res = mockResponse();
    await analyticsHandler(req({ action: 'audit', limit: 5 }, headers), res);
    assert.equal(res.statusCode, 200);
    assert.ok(Array.isArray(res.body.entries));

    // An unknown action is rejected rather than silently treated as a read.
    res = mockResponse();
    await analyticsHandler(req({ action: 'drop-everything' }, headers), res);
    assert.equal(res.statusCode, 400);
  } finally {
    store.admin_credentials = [];
    for (const [key, value] of Object.entries({ ADMIN_USERNAME: previous.username, ADMIN_PASSWORD: previous.password })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

test('staff edits and admin actions are written to an audit trail that redacts secrets', async () => {
  store.audit_logs = [];
  const created = mockResponse();
  await createBooking(req({ ...validBooking, ...windowDates(120, 122), guest_email: 'audit@example.com' }), created);
  const booking = created.body;

  const res = mockResponse();
  await dataHandler(req({ entity: 'Booking', action: 'update', id: booking.id, // Card payments must be verified by Paystack, so staff may only change the
  // booking status here; the point of the test is the audit entry.
  data: { booking_status: 'confirmed', guest_access_hash: 'should-not-appear' } }, { authorization: 'Bearer staff-token' }), res);
  assert.equal(res.statusCode, 200);

  const entry = store.audit_logs.at(-1);
  assert.equal(entry.actor_kind, 'staff');
  assert.equal(entry.actor_id, 'staff-user');
  assert.equal(entry.actor_role, 'staff');
  assert.equal(entry.action, 'update');
  assert.equal(entry.entity, 'Booking');
  assert.equal(entry.entity_id, booking.id);
  assert.match(entry.summary, /booking|Royal|Audit/i);
  // The hash never reaches the log: it is not a staff-editable field, so it is
  // dropped before the record is written at all.
  assert.equal(JSON.stringify(entry.changes).includes('should-not-appear'), false);
  assert.equal(entry.changes.guest_access_hash, undefined);
  assert.equal(entry.changes.booking_status, 'confirmed');
  assert.ok(entry.ip, 'the request IP is recorded for accountability');
  // Anything secret that does reach the log is redacted, not stored.
  assert.deepEqual(redactChanges({ newPassword: 'hunter2', booking_status: 'confirmed' }), { newPassword: '[redacted]', booking_status: 'confirmed' });

  // The append-only rule is enforced by the database, not by convention.
  const migrations = await import('node:fs').then(fs => fs.readFileSync('supabase/migrations/20261207150000_visitor_analytics_and_audit_log.sql', 'utf8'));
  assert.match(migrations, /create trigger audit_logs_no_update before update or delete/);
  assert.match(migrations, /No public audit access/);
});

test('admin bootstrap enforces the password policy and replaces plaintext with a salted hash', async () => {
  const previous = { username: process.env.ADMIN_USERNAME, password: process.env.ADMIN_PASSWORD };
  process.env.ADMIN_USERNAME = 'test-admin';
  process.env.ADMIN_PASSWORD = 'fake-bootstrap-password';
  store.admin_credentials = [];
  try {
    let res = mockResponse();
    await adminHandler(req({ username: 'test-admin', password: 'wrong-password' }), res);
    assert.equal(res.statusCode, 401);
    res = mockResponse();
    await adminHandler(req({ username: 'test-admin', password: process.env.ADMIN_PASSWORD }), res);
    assert.equal(res.statusCode, 200);
    assert.equal(await verifyAdminToken(res.body.sessionToken), true);
    res = mockResponse();
    await adminHandler(req({ action: 'changePassword', currentPassword: process.env.ADMIN_PASSWORD, newPassword: 'too-short' }), res);
    assert.equal(res.statusCode, 400);
    assert.equal(store.admin_credentials.length, 0);
    res = mockResponse();
    await adminHandler(req({ action: 'changePassword', currentPassword: process.env.ADMIN_PASSWORD, newPassword: 'fake-replacement-password' }), res);
    assert.equal(res.statusCode, 200);
    assert.equal(store.admin_credentials.length, 1);
    const credential = store.admin_credentials[0];
    assert.equal(credential.iterations, CURRENT_PASSWORD_ITERATIONS);
    assert.ok(credential.salt);
    assert.ok(credential.password_hash);
    assert.notEqual(credential.password_hash, 'fake-replacement-password');
    assert.equal(await verifyAdminToken(res.body.sessionToken), true);
    res = mockResponse();
    await adminHandler(req({ username: 'test-admin', password: process.env.ADMIN_PASSWORD }), res);
    assert.equal(res.statusCode, 401);
    res = mockResponse();
    await adminHandler(req({ username: 'test-admin', password: 'fake-replacement-password' }), res);
    assert.equal(res.statusCode, 200);
  } finally {
    store.admin_credentials = [];
    for (const [key, value] of Object.entries({ ADMIN_USERNAME: previous.username, ADMIN_PASSWORD: previous.password })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

test('unconfigured integrations fail explicitly without requests and optional Slack is skipped', async () => {
  const names = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REFRESH_TOKEN', 'SLACK_BOT_TOKEN', 'SLACK_CHANNEL_ID', 'SMTP_HOST', 'SMTP_USER', 'SMTP_PASS'];
  const smtp = Object.fromEntries(['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS'].map(name => [name, process.env[name]]));
  const previous = Object.fromEntries(names.map(name => [name, process.env[name]]));
  names.forEach(name => delete process.env[name]);
  const booking = { ...store.bookings.find(row => row.payment_status === 'paid'), confirmation_sent_at: null, calendar_event_id: null, slack_notified_at: null };
  const client = globalThis.__fakeClient;
  const requests = external.gmail.length + external.calendar.length + external.slack.length;
  try {
    // Mail no longer depends on Google OAuth: it fails on its own SMTP guard.
    await assert.rejects(() => sendBookingEmail(client, booking), error => error.status === 503 && error.code === 'email_unconfigured');
    await assert.rejects(() => addBookingCalendarEvent(client, booking), error => error.status === 503 && error.code === 'google_unconfigured');
    assert.deepEqual(await sendPaidSlack(client, booking), { skipped: true, reason: 'unconfigured' });
    await assert.rejects(() => sendPaidSlack(client, booking, { test: true }), error => error.status === 503 && error.code === 'slack_unconfigured');
    assert.equal(external.gmail.length + external.calendar.length + external.slack.length, requests);
    assert.equal(booking.slack_notified_at, null);
  } finally {
    for (const name of names) {
      if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name];
    }
    for (const [name, value] of Object.entries(smtp)) process.env[name] = value;
  }
});

// ---------------------------------------------------------------------------
// Inventory management: the live board, allowlisted writes and the reminder
// sweep.
// ---------------------------------------------------------------------------

// A token for the single bootstrap administrator. The credential row is cleared
// first because an earlier test changes the stored password; these tests only
// need to prove that "administrator" and "staff" are different privileges.
async function withAdmin(run) {
  const { createAdminToken } = await import('../api/_lib/admin.js');
  const previous = process.env.ADMIN_PASSWORD;
  store.admin_credentials = [];
  process.env.ADMIN_PASSWORD = 'fake-bootstrap-password';
  try {
    return await run({ 'x-admin-token': createAdminToken('fake-bootstrap-password') });
  } finally {
    if (previous === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = previous;
  }
}

test('the live board is staff-only and reports a state for every item', async () => {
  const { default: catalogueStatus } = await import('../api/_lib/routes/catalogueStatus.js');

  const anonymous = mockResponse();
  await catalogueStatus(req({}), anonymous);
  assert.equal(anonymous.statusCode, 403, 'guests never see the estate board');

  const listed = mockResponse();
  await catalogueStatus(req({ location: 'abuja' }, { authorization: 'Bearer staff-token' }), listed);
  assert.equal(listed.statusCode, 200);
  assert.ok(Array.isArray(listed.body.items));
  assert.ok(listed.body.items.length >= 2, 'rooms and cars are both reported');
  for (const item of listed.body.items) {
    assert.ok(['available', 'booked', 'occupied', 'blocked', 'inactive'].includes(item.live_status), item.live_status);
    assert.ok(item.item_type === 'stay' || item.item_type === 'drive');
  }
  assert.ok(listed.body.generatedAt, 'the client needs a server timestamp to anchor its countdown');

  const unknown = mockResponse();
  await catalogueStatus(req({ location: 'lagos' }, { authorization: 'Bearer staff-token' }), unknown);
  assert.equal(unknown.statusCode, 400);
});

test('staff may block dates but only administrators may change the commercial offer', async () => {
  const { default: saveCatalogue } = await import('../api/_lib/routes/saveCatalogue.js');
  const room = store.rooms[0];

  const pricing = mockResponse();
  await saveCatalogue(req({ action: 'save', item_type: 'stay', id: room.id, data: { price_per_night: 1 } }, { authorization: 'Bearer staff-token' }), pricing);
  assert.equal(pricing.statusCode, 403, 'staff cannot reprice the catalogue');

  const creating = mockResponse();
  await saveCatalogue(req({ action: 'save', item_type: 'stay', data: { name: 'Staff Suite', price_per_night: 100000 } }, { authorization: 'Bearer staff-token' }), creating);
  assert.equal(creating.statusCode, 403, 'staff cannot add inventory');

  // Operational work, on the other hand, belongs to whoever is on shift.
  const blocked = mockResponse();
  await saveCatalogue(req({ action: 'block', item_type: 'stay', item_id: 'royal-haven', starts_on: '2032-01-01', ends_on: '2032-01-02', reason: 'Servicing' }, { authorization: 'Bearer staff-token' }), blocked);
  assert.equal(blocked.statusCode, 200, JSON.stringify(blocked.body));
  assert.equal(blocked.body.block.reason, 'Servicing');
  assert.equal(store.catalogue_blocks.at(-1).item_id, 'royal-haven');

  const removed = mockResponse();
  await saveCatalogue(req({ action: 'unblock', id: blocked.body.block.id }, { authorization: 'Bearer staff-token' }), removed);
  assert.equal(removed.statusCode, 200);
});

test('administrators write inventory through an allowlist that drops unknown columns', async () => {
  const { default: saveCatalogue } = await import('../api/_lib/routes/saveCatalogue.js');
  const room = store.rooms[0];

  await withAdmin(async headers => {
    const saved = mockResponse();
    await saveCatalogue(req({
      action: 'save',
      item_type: 'stay',
      id: room.id,
      data: {
        name: 'Royal Haven',
        price_per_night: 300000,
        // None of these belong to the inventory form. They must not be written.
        guest_access_hash: 'attacker-controlled',
        total_amount: 1,
        payment_status: 'paid',
        booking_status: 'confirmed',
      },
    }, headers), saved);
    assert.equal(saved.statusCode, 200, JSON.stringify(saved.body));
    assert.equal(Number(store.rooms[0].price_per_night), 300000);
    assert.equal(store.rooms[0].guest_access_hash, undefined);
    assert.equal(store.rooms[0].total_amount, undefined);
    assert.equal(store.rooms[0].payment_status, undefined);

    // A new listing starts as a draft and is therefore invisible on the site.
    const created = mockResponse();
    await saveCatalogue(req({ action: 'save', item_type: 'stay', data: { name: 'Test Suite', price_per_night: 100000, location: 'uyo' } }, headers), created);
    assert.equal(created.statusCode, 200, JSON.stringify(created.body));
    assert.equal(created.body.item.status, 'draft');
    assert.equal(created.body.item.active, false);
    assert.equal(created.body.item.slug, 'test-suite');

    // Publishing flips both the lifecycle and the public read switch.
    const published = mockResponse();
    await saveCatalogue(req({ action: 'status', item_type: 'stay', id: created.body.item.id, status: 'published' }, headers), published);
    assert.equal(published.statusCode, 200);
    assert.equal(published.body.item.status, 'published');
    assert.equal(published.body.item.active, true);

    // An item with reservations is archived, never deleted.
    const refused = mockResponse();
    await saveCatalogue(req({ action: 'delete', item_type: 'stay', id: room.id }, headers), refused);
    assert.equal(refused.statusCode, 409);
    assert.match(refused.body.error, /archive/i);
    assert.ok(store.rooms.some(row => row.id === room.id), 'the apartment survives');

    // A draft with no history can be removed outright.
    const deleted = mockResponse();
    await saveCatalogue(req({ action: 'delete', item_type: 'stay', id: created.body.item.id }, headers), deleted);
    assert.equal(deleted.statusCode, 200);
    assert.ok(!store.rooms.some(row => row.id === created.body.item.id));
  });
});

test('the generic data route can no longer write inventory around the allowlist', async () => {
  await withAdmin(async headers => {
    const res = mockResponse();
    await dataHandler(req({ entity: 'Room', action: 'update', id: store.rooms[0].id, data: { price_per_night: 1 } }, headers), res);
    assert.equal(res.statusCode, 400);
    assert.match(res.body.error, /inventory/i);

    const created = mockResponse();
    await dataHandler(req({ entity: 'Car', action: 'create', data: { name: 'Smuggled', price_per_day: 1 } }, headers), created);
    assert.equal(created.statusCode, 400);
  });
});

test('reminders need a secret or an administrator, and each one is sent exactly once', async () => {
  const { default: sendBookingReminders } = await import('../api/_lib/routes/sendBookingReminders.js');
  const previous = {
    secret: process.env.CRON_SECRET,
    superAdmin: process.env.SUPER_ADMIN_EMAIL,
  };
  process.env.CRON_SECRET = 'top-secret-value';
  process.env.SUPER_ADMIN_EMAIL = 'owner@example.com';
  store.admin_credentials = [];
  store.profiles.push({ id: 'admin-user', role: 'admin', full_name: 'Admin' });
  store.authUsers = [{ id: 'admin-user', email: 'admin@example.com' }];

  const soon = new Date(Date.now() + 3 * 3600_000).toISOString();
  const later = new Date(Date.now() + 2 * 86400_000).toISOString();
  const arrival = {
    id: crypto.randomUUID(), booking_type: 'stay', item_id: 'royal-haven', item_name: 'Royal Haven',
    guest_email: 'reminder@example.com', guest_name: 'Reminder Guest', guest_phone: '08000000000',
    payment_status: 'paid', booking_status: 'confirmed', nights_or_days: 2,
    starts_at: soon, ends_at: later, booking_reference: 'FL-REM00001',
  };
  store.bookings.push(arrival);

  try {
    const anonymous = mockResponse();
    await sendBookingReminders(req({}), anonymous);
    assert.equal(anonymous.statusCode, 403, 'guests cannot trigger the sweep');

    const wrongSecret = mockResponse();
    await sendBookingReminders({ method: 'GET', headers: { 'x-reminder-secret': 'guess' }, query: {} }, wrongSecret);
    assert.equal(wrongSecret.statusCode, 403);

    // The Vercel cron header alone is not proof once a secret exists.
    const spoofed = mockResponse();
    await sendBookingReminders({ method: 'GET', headers: { 'x-vercel-cron': '1' }, query: {} }, spoofed);
    assert.equal(spoofed.statusCode, 403, 'the cron header is not an authorization bypass');

    external.gmail.length = 0;
    const first = mockResponse();
    await sendBookingReminders({ method: 'GET', headers: { 'x-reminder-secret': 'top-secret-value' }, query: {} }, first);
    assert.equal(first.statusCode, 200, JSON.stringify(first.body));
    assert.equal(first.body.sent, 1);

    const recipients = external.gmail.map(message => message.to);
    assert.ok(recipients.includes('reminder@example.com'), 'the guest is told');
    assert.ok(recipients.includes('owner@example.com'), 'the super admin is told');
    assert.ok(recipients.includes('admin@example.com'), 'administrators on the roster are told');
    const guestMail = external.gmail.find(message => message.to === 'reminder@example.com');
    assert.match(guestMail.subject, /starts tomorrow|check-in/i);
    assert.match(guestMail.html, /FL-REM00001/, 'the guest can look the booking up');

    // Running again must not repeat the same email.
    external.gmail.length = 0;
    const second = mockResponse();
    await sendBookingReminders({ method: 'GET', headers: { 'x-reminder-secret': 'top-secret-value' }, query: {} }, second);
    assert.equal(second.body.sent, 0);
    assert.equal(external.gmail.length, 0);
    assert.ok(store.bookings.find(row => row.id === arrival.id).reminder_checkin_24h_sent_at);

    // A stay whose checkout has passed is finished by the same sweep, so the
    // apartment's countdown cannot run past its own end.
    const finished = {
      id: crypto.randomUUID(), booking_type: 'stay', item_id: 'royal-haven', item_name: 'Royal Haven',
      guest_email: 'departed@example.com', guest_name: 'Departed Guest', payment_status: 'paid',
      booking_status: 'confirmed', nights_or_days: 2, booking_reference: 'FL-REM00002',
      starts_at: new Date(Date.now() - 2 * 86400_000).toISOString(),
      ends_at: new Date(Date.now() - 3600_000).toISOString(),
      reminder_checkin_24h_sent_at: new Date().toISOString(),
      reminder_checkin_2h_sent_at: new Date().toISOString(),
    };
    store.bookings.push(finished);
    external.gmail.length = 0;
    const checkout = mockResponse();
    await sendBookingReminders({ method: 'GET', headers: { 'x-reminder-secret': 'top-secret-value' }, query: {} }, checkout);
    assert.equal(checkout.body.completed, 1);
    assert.equal(store.bookings.find(row => row.id === finished.id).booking_status, 'completed');
    assert.ok(external.gmail.some(message => /check-out/i.test(message.subject)));

    // Settings without SMTP must fail loudly rather than silently do nothing.
    const hidPassword = process.env.SMTP_PASS;
    delete process.env.SMTP_PASS;
    const unconfigured = mockResponse();
    await sendBookingReminders({ method: 'GET', headers: { 'x-reminder-secret': 'top-secret-value' }, query: {} }, unconfigured);
    process.env.SMTP_PASS = hidPassword;
    assert.equal(unconfigured.statusCode, 503);
    assert.equal(unconfigured.body.code, 'email_unconfigured');
  } finally {
    for (const [key, value] of Object.entries({ CRON_SECRET: previous.secret, SUPER_ADMIN_EMAIL: previous.superAdmin })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

// ---------------------------------------------------------------------------
// Pricing, photographs, the month calendar and the counter handover.
// ---------------------------------------------------------------------------

const extraId = () => crypto.randomUUID();

test('the public quote prices seasonal nights, extras, fees and tax on the server', async () => {
  const { default: quoteHandler } = await import('../api/_lib/routes/quoteBooking.js');
  const room = store.rooms[0];
  room.price_per_night = 250000;
  room.cleaning_fee = 0;
  room.service_fee_pct = 0;
  room.vat_pct = 0;
  room.min_nights = 1;
  store.catalogue_rates = [];
  store.catalogue_extras = [];

  const plain = mockResponse();
  await quoteHandler(req({ booking_type: 'stay', item_id: 'royal-haven', ...windowDates(30, 32), guests_count: 2 }), plain);
  assert.equal(plain.statusCode, 200, JSON.stringify(plain.body));
  assert.equal(plain.body.quote.nights, 2, 'the 30th to the 32nd is two nights');
  assert.equal(plain.body.quote.subtotal, 500000);
  assert.equal(plain.body.quote.total, 500000, 'no fees configured means no fees charged');
  assert.equal(plain.body.quote.seasonal, false);
  assert.deepEqual(plain.body.extras, [], 'nothing on offer yet');

  // A seasonal row wins over the base rate; when two overlap, the later start
  // wins so a Christmas week beats a whole-month rate.
  store.catalogue_rates = [
    { id: extraId(), item_type: 'stay', item_id: 'royal-haven', starts_on: daysFromToday(30), ends_on: daysFromToday(32), rate: 300000, label: 'December' },
    { id: extraId(), item_type: 'stay', item_id: 'royal-haven', starts_on: daysFromToday(31), ends_on: daysFromToday(32), rate: 400000, label: 'Christmas week' },
  ];
  const seasonal = mockResponse();
  await quoteHandler(req({ booking_type: 'stay', item_id: 'royal-haven', ...windowDates(30, 32), guests_count: 2 }), seasonal);
  assert.equal(seasonal.statusCode, 200, JSON.stringify(seasonal.body));
  assert.equal(seasonal.body.quote.seasonal, true);
  assert.equal(seasonal.body.quote.nightlyTotal, 700000, '300,000 then 400,000');
  assert.equal(seasonal.body.quote.nightly[1].label, 'Christmas week');

  // Extras are priced from the catalogue, capped at the item's own maximum, and
  // only offered when they apply to this kind of booking.
  const pickup = extraId();
  const carSeat = extraId();
  store.catalogue_extras = [
    { id: pickup, name: 'Airport pickup', price: 10000, unit: 'per_night', applies_to: 'both', max_qty: 2, active: true, display_order: 1 },
    { id: carSeat, name: 'Child seat', price: 5000, unit: 'per_booking', applies_to: 'drive', max_qty: 1, active: true, display_order: 2 },
    { id: extraId(), name: 'Retired transfer', price: 9999, unit: 'per_booking', applies_to: 'both', max_qty: 1, active: false, display_order: 3 },
  ];
  room.service_fee_pct = 5;
  room.vat_pct = 7.5;

  const priced = mockResponse();
  await quoteHandler(req({
    booking_type: 'stay', item_id: 'royal-haven', ...windowDates(30, 32), guests_count: 2,
    extras: [{ id: pickup, qty: 5 }],
  }), priced);
  assert.equal(priced.statusCode, 200, JSON.stringify(priced.body));
  const quote = priced.body.quote;
  // Two nights at 300,000 and 400,000, the pickup capped at two units and
  // charged for both nights.
  assert.equal(quote.extras.length, 1);
  assert.equal(quote.extras[0].qty, 2, 'the requested five are capped at the maximum of two');
  assert.equal(quote.extras[0].total, 40000);
  assert.equal(quote.subtotal, 740000);
  assert.equal(quote.serviceFee, 37000, 'the service fee is charged on the subtotal');
  assert.equal(quote.vat, 58275, 'VAT is charged on the subtotal plus the service fee');
  assert.equal(quote.total, 835275);
  assert.equal(Math.round(quote.total * 100), Math.round(quote.subtotal * 100) + Math.round(quote.serviceFee * 100) + Math.round(quote.vat * 100), 'the kobo add up');
  assert.deepEqual(priced.body.extras.map(extra => extra.name), ['Airport pickup'], 'car extras are not offered on a stay');

  const wrongItem = mockResponse();
  await quoteHandler(req({ booking_type: 'stay', item_id: 'royal-haven', ...windowDates(30, 32), extras: [{ id: carSeat }] }), wrongItem);
  assert.equal(wrongItem.statusCode, 400, 'a car-only extra cannot be bought for an apartment');

  const unknown = mockResponse();
  await quoteHandler(req({ booking_type: 'stay', item_id: 'royal-haven', ...windowDates(30, 32), extras: [{ id: extraId() }] }), unknown);
  assert.equal(unknown.statusCode, 400);

  const oneNight = mockResponse();
  await quoteHandler(req({ booking_type: 'stay', item_id: 'royal-haven', ...windowDates(30, 31) }), oneNight);
  assert.equal(oneNight.statusCode, 200);
  assert.equal(oneNight.body.quote.nights, 1, 'one night is the 24-hour billing unit');

  const backwards = mockResponse();
  await quoteHandler(req({ booking_type: 'stay', item_id: 'royal-haven', ...windowDates(32, 30) }), backwards);
  assert.equal(backwards.statusCode, 400);

  const noPrice = mockResponse();
  room.price_per_night = 0;
  await quoteHandler(req({ booking_type: 'stay', item_id: 'royal-haven', ...windowDates(30, 32) }), noPrice);
  room.price_per_night = 250000;
  assert.equal(noPrice.statusCode, 503);

  room.service_fee_pct = 0;
  room.vat_pct = 0;
  store.catalogue_rates = [];
  store.catalogue_extras = [];
});

test('a booking records the same breakdown the guest was quoted', async () => {
  const room = store.rooms[0];
  room.price_per_night = 250000;
  room.cleaning_fee = 50000;
  room.service_fee_pct = 2.5;
  room.vat_pct = 7.5;
  store.catalogue_extras = [
    { id: extraId(), name: 'Airport pickup', price: 20000, unit: 'per_booking', applies_to: 'both', max_qty: 1, active: true, display_order: 1 },
  ];
  const pickupId = store.catalogue_extras[0].id;

  const created = mockResponse();
  await createBooking(req({
    ...validBooking, ...windowDates(200, 202), guest_email: 'priced@example.com',
    extras: [{ id: pickupId, qty: 1 }],
  }), created);
  assert.equal(created.statusCode, 201, JSON.stringify(created.body));
  // 2 × 250,000 + 50,000 cleaning + 20,000 pickup = 570,000; 2.5% = 14,250;
  // 7.5% of 584,250 = 43,818.75.
  assert.equal(created.body.total_amount, 628068.75);
  assert.equal(created.body.price_breakdown.extras[0].name, 'Airport pickup');
  assert.equal(created.body.price_breakdown.vat, 43818.75);
  const stored = store.bookings.find(row => row.id === created.body.id);
  assert.ok(stored.price_breakdown, 'the breakdown is kept with the booking');
  assert.equal(store.booking_extras.filter(row => row.booking_id === created.body.id).length, 1);

  room.cleaning_fee = 0;
  room.service_fee_pct = 0;
  room.vat_pct = 0;
  store.catalogue_extras = [];
});

test('photograph uploads are staff-only and restricted to real image types and sizes', async () => {
  const { default: catalogueMedia } = await import('../api/_lib/routes/catalogueMedia.js');
  const room = store.rooms[0];

  const anonymous = mockResponse();
  await catalogueMedia(req({ item_type: 'stay', item_id: room.id, content_type: 'image/jpeg', size: 1000 }), anonymous);
  assert.equal(anonymous.statusCode, 403);

  const guest = mockResponse();
  await catalogueMedia(req({ item_type: 'stay', item_id: room.id, content_type: 'image/jpeg', size: 1000 }, { authorization: 'Bearer guest-token' }), guest);
  assert.equal(guest.statusCode, 403);

  const allowed = mockResponse();
  await catalogueMedia(req({ item_type: 'stay', item_id: room.id, content_type: 'image/webp', size: 2_000_000 }, { authorization: 'Bearer staff-token' }), allowed);
  assert.equal(allowed.statusCode, 200, JSON.stringify(allowed.body));
  assert.equal(allowed.body.bucket, 'catalogue-media');
  assert.ok(allowed.body.path.startsWith(`catalogue/apartments/${room.id}/`));
  assert.ok(allowed.body.path.endsWith('.webp'));
  assert.ok(allowed.body.token);
  assert.match(allowed.body.publicUrl, /catalogue-media/);

  const svg = mockResponse();
  await catalogueMedia(req({ item_type: 'stay', item_id: room.id, content_type: 'image/svg+xml', size: 1000 }, { authorization: 'Bearer staff-token' }), svg);
  assert.equal(svg.statusCode, 400, 'SVG carries script, so it is not an uploadable photograph');

  const tooBig = mockResponse();
  await catalogueMedia(req({ item_type: 'stay', item_id: room.id, content_type: 'image/jpeg', size: 11 * 1024 * 1024 }, { authorization: 'Bearer staff-token' }), tooBig);
  assert.equal(tooBig.statusCode, 400);

  const unsaved = mockResponse();
  await catalogueMedia(req({ item_type: 'stay', item_id: 'royal-haven', content_type: 'image/jpeg', size: 1000 }, { authorization: 'Bearer staff-token' }), unsaved);
  assert.equal(unsaved.statusCode, 400);
  assert.match(unsaved.body.error, /save the listing/i);

  const missing = mockResponse();
  await catalogueMedia(req({ item_type: 'stay', item_id: crypto.randomUUID(), content_type: 'image/jpeg', size: 1000 }, { authorization: 'Bearer staff-token' }), missing);
  assert.equal(missing.statusCode, 404);
});

test('the month calendar shows one item’s reservations and blackouts to staff only', async () => {
  const { default: catalogueCalendar } = await import('../api/_lib/routes/catalogueCalendar.js');
  const bookingId = crypto.randomUUID();
  store.bookings.push({
    id: bookingId, booking_type: 'stay', item_id: 'royal-haven', item_name: 'Royal Haven',
    guest_name: 'Calendar Guest', guest_email: 'calendar@example.com', guest_phone: '08000000000',
    start_date: daysFromToday(10), end_date: daysFromToday(12), nights_or_days: 2,
    payment_status: 'paid', booking_status: 'confirmed', booking_reference: 'FL-CAL00001', total_amount: 500000,
  });

  const anonymous = mockResponse();
  await catalogueCalendar(req({ item_type: 'stay', item_id: 'royal-haven', from: daysFromToday(0), to: daysFromToday(31) }), anonymous);
  assert.equal(anonymous.statusCode, 403);

  const staff = mockResponse();
  await catalogueCalendar(req({ item_type: 'stay', item_id: 'royal-haven', from: daysFromToday(0), to: daysFromToday(31) }, { authorization: 'Bearer staff-token' }), staff);
  assert.equal(staff.statusCode, 200, JSON.stringify(staff.body));
  assert.equal(staff.body.item.name, 'Royal Haven');
  assert.equal(staff.body.item.checkInTime, '14:00');
  const shown = staff.body.bookings.find(row => row.id === bookingId);
  assert.ok(shown, 'the reservation is on the calendar');
  assert.equal(shown.guestName, 'Calendar Guest');
  assert.equal(shown.reference, 'FL-CAL00001');
  assert.ok(Array.isArray(staff.body.blocks));

  const wrongMonth = mockResponse();
  await catalogueCalendar(req({ item_type: 'stay', item_id: 'royal-haven', from: daysFromToday(300), to: daysFromToday(330) }, { authorization: 'Bearer staff-token' }), wrongMonth);
  assert.equal(wrongMonth.statusCode, 200);
  assert.equal(wrongMonth.body.bookings.length, 0, 'a month without the booking shows nothing');

  const tooLong = mockResponse();
  await catalogueCalendar(req({ item_type: 'stay', item_id: 'royal-haven', from: daysFromToday(0), to: daysFromToday(120) }, { authorization: 'Bearer staff-token' }), tooLong);
  assert.equal(tooLong.statusCode, 400);

  const unknown = mockResponse();
  await catalogueCalendar(req({ item_type: 'stay', item_id: 'no-such-room', from: daysFromToday(0), to: daysFromToday(31) }, { authorization: 'Bearer staff-token' }), unknown);
  assert.equal(unknown.statusCode, 404);
});

test('administrators set seasonal rates and extras; retiring an extra keeps old bookings honest', async () => {
  const { default: saveCatalogue } = await import('../api/_lib/routes/saveCatalogue.js');
  const room = store.rooms[0];

  // Operational staff cannot touch the commercial offer, including rates.
  const staffRate = mockResponse();
  await saveCatalogue(req({ action: 'rate', item_type: 'stay', item_id: 'royal-haven', starts_on: '2032-12-20', ends_on: '2032-12-27', rate: 900000 }, { authorization: 'Bearer staff-token' }), staffRate);
  assert.equal(staffRate.statusCode, 403);

  await withAdmin(async headers => {
    const saved = mockResponse();
    await saveCatalogue(req({ action: 'rate', item_type: 'stay', item_id: room.id, starts_on: '2032-12-20', ends_on: '2032-12-27', rate: 900000, label: 'Christmas' }, headers), saved);
    assert.equal(saved.statusCode, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.rate.item_id, 'royal-haven', 'rates are stored against the canonical slug');
    assert.equal(Number(saved.body.rate.rate), 900000);

    const backwards = mockResponse();
    await saveCatalogue(req({ action: 'rate', item_type: 'stay', item_id: room.id, starts_on: '2032-12-27', ends_on: '2032-12-20', rate: 1 }, headers), backwards);
    assert.equal(backwards.statusCode, 400);

    const free = mockResponse();
    await saveCatalogue(req({ action: 'rate', item_type: 'stay', item_id: room.id, starts_on: '2032-12-20', ends_on: '2032-12-27', rate: 0 }, headers), free);
    assert.equal(free.statusCode, 400);

    const removed = mockResponse();
    await saveCatalogue(req({ action: 'deleteRate', id: saved.body.rate.id }, headers), removed);
    assert.equal(removed.statusCode, 200);
    assert.equal(store.catalogue_rates.some(row => row.id === saved.body.rate.id), false);

    const extra = mockResponse();
    await saveCatalogue(req({ action: 'extra', name: 'Airport pickup', price: 25000, unit: 'per_booking', applies_to: 'both', max_qty: 2 }, headers), extra);
    assert.equal(extra.statusCode, 200, JSON.stringify(extra.body));
    assert.equal(extra.body.extra.name, 'Airport pickup');
    assert.equal(extra.body.extra.active, true);

    const nameless = mockResponse();
    await saveCatalogue(req({ action: 'extra', price: 1000 }, headers), nameless);
    assert.equal(nameless.statusCode, 400);

    const listed = mockResponse();
    await saveCatalogue(req({ action: 'extras' }, headers), listed);
    assert.equal(listed.statusCode, 200);
    assert.ok(listed.body.extras.some(row => row.id === extra.body.extra.id));

    // Retiring, not deleting: a booking may already point at this id.
    const retired = mockResponse();
    await saveCatalogue(req({ action: 'deleteExtra', id: extra.body.extra.id }, headers), retired);
    assert.equal(retired.statusCode, 200);
    assert.equal(retired.body.extra.active, false);
    assert.ok(store.catalogue_extras.some(row => row.id === extra.body.extra.id), 'the row survives');
  });

  const staffExtra = mockResponse();
  await saveCatalogue(req({ action: 'extra', name: 'Smuggled extra', price: 1 }, { authorization: 'Bearer staff-token' }), staffExtra);
  assert.equal(staffExtra.statusCode, 403);
});

test('check-in and check-out are stamped by the server, not the browser', async () => {
  const bookingId = crypto.randomUUID();
  store.bookings.push({
    id: bookingId, booking_type: 'stay', item_id: 'royal-haven', item_name: 'Royal Haven',
    guest_name: 'Counter Guest', guest_email: 'counter@example.com', guest_phone: '08000000000',
    start_date: daysFromToday(0), end_date: daysFromToday(2), nights_or_days: 2,
    payment_status: 'paid', booking_status: 'confirmed', booking_reference: 'FL-CHK00001', total_amount: 500000,
  });

  let res = mockResponse();
  await dataHandler(req({
    entity: 'Booking', action: 'update', id: bookingId,
    data: { booking_status: 'checked_in', checked_in_at: '1999-01-01T00:00:00.000Z' },
  }, { authorization: 'Bearer staff-token' }), res);
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  const checkedIn = store.bookings.find(row => row.id === bookingId);
  assert.equal(checkedIn.booking_status, 'checked_in');
  assert.notEqual(checkedIn.checked_in_at, '1999-01-01T00:00:00.000Z', 'the browser cannot backdate a handover');
  assert.ok(Date.parse(checkedIn.checked_in_at) > Date.now() - 60_000);

  res = mockResponse();
  await dataHandler(req({ entity: 'Booking', action: 'update', id: bookingId, data: { booking_status: 'completed' } }, { authorization: 'Bearer staff-token' }), res);
  assert.equal(res.statusCode, 200);
  const checkedOut = store.bookings.find(row => row.id === bookingId);
  assert.equal(checkedOut.booking_status, 'completed');
  assert.ok(checkedOut.checked_out_at, 'checkout is stamped too');
  assert.equal(checkedOut.checked_in_at, checkedIn.checked_in_at, 'the first stamp is kept');

  res = mockResponse();
  await dataHandler(req({ entity: 'Booking', action: 'update', id: bookingId, data: { booking_status: 'cancelled' } }, { authorization: 'Bearer staff-token' }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(store.bookings.find(row => row.id === bookingId).hold_expires_at, null, 'a cancellation releases any hold');
});

// ---------------------------------------------------------------------------
// The post-stay review request, and the answer coming back.
// ---------------------------------------------------------------------------

test('a guest is asked how their stay was, and the team hears the answer', async () => {
  const { default: sendBookingReminders } = await import('../api/_lib/routes/sendBookingReminders.js');
  const { default: submitStayReview } = await import('../api/_lib/routes/submitStayReview.js');
  const previous = {
    secret: process.env.CRON_SECRET,
    superAdmin: process.env.SUPER_ADMIN_EMAIL,
    appUrl: process.env.APP_URL,
  };
  process.env.CRON_SECRET = 'top-secret-value';
  process.env.SUPER_ADMIN_EMAIL = 'owner@example.com';
  process.env.APP_URL = 'https://example.test';
  store.admin_credentials = [];
  store.profiles.push({ id: 'admin-user', role: 'admin', full_name: 'Admin' });
  store.authUsers = [{ id: 'admin-user', email: 'admin@example.com' }];
  store.reviews = [];

  const stay = {
    id: crypto.randomUUID(), booking_type: 'stay', item_id: 'royal-haven', item_name: 'Royal Haven',
    guest_email: 'reviewer@example.com', guest_name: 'Ada Obi', guest_phone: '08000000000',
    start_date: daysFromToday(-4), end_date: daysFromToday(-2), nights_or_days: 2,
    payment_status: 'paid', booking_status: 'completed', booking_reference: 'FL-REV00001',
    starts_at: new Date(Date.now() - 4 * 86400_000).toISOString(),
    ends_at: new Date(Date.now() - 2 * 86400_000).toISOString(),
    reminder_checkin_24h_sent_at: new Date().toISOString(),
    reminder_checkin_2h_sent_at: new Date().toISOString(),
    reminder_checkout_sent_at: new Date().toISOString(),
    total_amount: 500000,
  };
  // A stay that has not finished yet must never be asked about.
  const early = {
    ...stay, id: crypto.randomUUID(), guest_email: 'still-here@example.com',
    booking_reference: 'FL-REV00002', booking_status: 'checked_in',
    ends_at: new Date(Date.now() + 2 * 86400_000).toISOString(),
    start_date: daysFromToday(-1), end_date: daysFromToday(2),
  };
  store.bookings.push(stay, early);

  try {
    external.gmail.length = 0;
    const first = mockResponse();
    await sendBookingReminders({ method: 'GET', headers: { 'x-reminder-secret': 'top-secret-value' }, query: {} }, first);
    assert.equal(first.statusCode, 200, JSON.stringify(first.body));
    assert.equal(first.body.reviewRequests, 1, 'exactly the finished stay is asked about');

    const request = external.gmail.find(message => message.to === 'reviewer@example.com');
    assert.ok(request, 'the guest is emailed');
    assert.match(request.subject, /how was your stay at royal haven/i);
    assert.match(request.html, /Rate your stay/);
    assert.ok(!external.gmail.some(message => message.to === 'still-here@example.com'), 'a stay that is still running is not asked about');

    // The link carries a booking id and a one-use token, and the token is only
    // ever stored as a hash.
    const link = /review\?b=([0-9a-f-]+)&(?:amp;)?t=([A-Za-z0-9_-]+)/.exec(request.html);
    assert.ok(link, `the email contains the review link: ${String(request.html).match(/review[^"<]{0,120}/)?.[0]}`);
    const [, bookingId, token] = link;
    assert.equal(bookingId, stay.id);
    const stored = store.bookings.find(row => row.id === stay.id);
    assert.equal(stored.review_token_hash.length, 64, 'a sha-256 digest is stored');
    assert.ok(!JSON.stringify(store.bookings).includes(token), 'the raw token never reaches the database');
    assert.ok(stored.reminder_review_sent_at);

    // Running the sweep again does not ask twice.
    external.gmail.length = 0;
    const second = mockResponse();
    await sendBookingReminders({ method: 'GET', headers: { 'x-reminder-secret': 'top-secret-value' }, query: {} }, second);
    assert.equal(second.body.reviewRequests, 0);
    assert.equal(external.gmail.length, 0);

    // A wrong token is refused and tells the guest nothing about the booking.
    const forged = mockResponse();
    await submitStayReview(req({ bookingId: stay.id, token: 'x'.repeat(43), rating: 1, body: 'Not the real link at all.' }), forged);
    assert.equal(forged.statusCode, 403);

    const missing = mockResponse();
    await submitStayReview(req({ bookingId: stay.id, token, rating: 9, body: 'Nice enough place to stay.' }), missing);
    assert.equal(missing.statusCode, 400, 'the rating must be one to five');

    const short = mockResponse();
    await submitStayReview(req({ bookingId: stay.id, token, rating: 5, body: 'ok' }), short);
    assert.equal(short.statusCode, 400, 'an empty review is not a review');

    // A stay that has not ended cannot be reviewed yet.
    const notYet = mockResponse();
    await submitStayReview(req({ bookingId: early.id, token, rating: 5, body: 'The apartment was lovely.' }), notYet);
    assert.equal(notYet.statusCode, 403, 'a token for one booking does not open another');

    external.gmail.length = 0;
    const accepted = mockResponse();
    await submitStayReview(req({ bookingId: stay.id, token, rating: 4, headline: 'Quiet and spotless', body: 'The apartment was spotless and the view at dawn was worth the early flight.' }), accepted);
    assert.equal(accepted.statusCode, 201, JSON.stringify(accepted.body));
    assert.equal(accepted.body.review.rating, 4);
    assert.equal(accepted.body.review.status, 'pending', 'reviews are moderated before they are published');
    assert.ok(accepted.body.notified >= 2, 'the super admin and the roster administrators both hear about it');

    const storedReview = store.reviews.find(row => row.booking_id === stay.id);
    assert.ok(storedReview, 'the review is attached to the stay');
    assert.equal(storedReview.guest_name, 'Ada Obi', 'the name on the booking is used when the guest leaves it blank');
    assert.equal(storedReview.service_type, 'stay');

    const toOwner = external.gmail.find(message => message.to === 'owner@example.com');
    assert.ok(toOwner, 'the owner is told');
    assert.match(toOwner.subject, /REVIEW 4\/5/);
    assert.match(toOwner.html, /Quiet and spotless/);
    const toAdmin = external.gmail.find(message => message.to === 'admin@example.com');
    assert.ok(toAdmin, 'the administrators on the roster are told');
    assert.match(toAdmin.html, /FL-REV00001/, 'the team can find the booking');

    // One review per stay, however many times the link is opened.
    const again = mockResponse();
    await submitStayReview(req({ bookingId: stay.id, token, rating: 5, body: 'Actually I meant to say five stars.' }), again);
    assert.equal(again.statusCode, 409);
    assert.equal(store.reviews.filter(row => row.booking_id === stay.id).length, 1);

    // And an asked, answered stay drops out of the queue.
    external.gmail.length = 0;
    const settled = mockResponse();
    await sendBookingReminders({ method: 'GET', headers: { 'x-reminder-secret': 'top-secret-value' }, query: {} }, settled);
    assert.equal(settled.body.reviewRequests, 0);
  } finally {
    for (const [key, value] of Object.entries({ CRON_SECRET: previous.secret, SUPER_ADMIN_EMAIL: previous.superAdmin, APP_URL: previous.appUrl })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('the review queue is staff-only and can be dry-run before anything is sent', async () => {
  const { default: sendBookingReminders } = await import('../api/_lib/routes/sendBookingReminders.js');
  const previous = { secret: process.env.CRON_SECRET, appUrl: process.env.APP_URL };
  process.env.CRON_SECRET = 'top-secret-value';
  process.env.APP_URL = 'https://example.test';

  const finished = {
    id: crypto.randomUUID(), booking_type: 'stay', item_id: 'royal-haven', item_name: 'Royal Haven',
    guest_email: 'dryrun@example.com', guest_name: 'Dry Run', guest_phone: '08000000000',
    start_date: daysFromToday(-4), end_date: daysFromToday(-2), nights_or_days: 2,
    payment_status: 'paid', booking_status: 'completed', booking_reference: 'FL-REV00003',
    ends_at: new Date(Date.now() - 2 * 86400_000).toISOString(),
    total_amount: 500000,
  };
  store.bookings.push(finished);

  try {
    const anonymous = mockResponse();
    await sendBookingReminders(req({}), anonymous);
    assert.equal(anonymous.statusCode, 403, 'guests cannot read the queue');

    const admin = mockResponse();
    await withAdmin(headers => sendBookingReminders(req({ dryRun: true }, headers), admin));
    assert.equal(admin.statusCode, 200);
    const queued = admin.body.due.find(item => item.bookingId === finished.id && item.kind === 'review');
    assert.ok(queued, 'the finished stay is listed as a review request');
    assert.equal(external.gmail.filter(message => message.to === 'dryrun@example.com').length, 0, 'a dry run sends nothing');

    // Asking for one kind only leaves the other queues alone.
    const onlyReviews = mockResponse();
    await sendBookingReminders({ method: 'POST', headers: { 'x-reminder-secret': 'top-secret-value' }, query: {}, body: { kinds: ['review'], dryRun: true } }, onlyReviews);
    assert.ok(onlyReviews.body.due.every(item => item.kind === 'review'), 'kinds filter the queue');
  } finally {
    for (const [key, value] of Object.entries({ CRON_SECRET: previous.secret, APP_URL: previous.appUrl })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

// ---------------------------------------------------------------------------
// The office booking a stay on a guest's behalf.
// ---------------------------------------------------------------------------

test('staff can book a room for a customer, but only an administrator can take the money', async () => {
  const { default: adminCreateBooking } = await import('../api/_lib/routes/adminCreateBooking.js');
  store.catalogue_rates = [];
  store.catalogue_extras = [];
  const room = store.rooms[0];
  room.price_per_night = 250000;
  room.cleaning_fee = 0;
  room.service_fee_pct = 0;
  room.vat_pct = 0;
  room.min_nights = 1;

  const manual = (extra = {}, headers = {}) => req({
    booking_type: 'stay',
    item_id: 'royal-haven',
    ...windowDates(300, 302),
    guests_count: 2,
    guest_name: 'Walk-in Guest',
    guest_email: 'desk@example.com',
    guest_phone: '08011112222',
    special_requests: 'Arriving late',
    ...extra,
  }, headers);

  const anonymous = mockResponse();
  await adminCreateBooking(manual(), anonymous);
  assert.equal(anonymous.statusCode, 403, 'a guest cannot write a booking through the office route');

  const guest = mockResponse();
  await adminCreateBooking(manual({}, { authorization: 'Bearer guest-token' }), guest);
  assert.equal(guest.statusCode, 403);

  // Front-desk staff can take the booking, but not claim money was received.
  const staffPaid = mockResponse();
  await adminCreateBooking(manual({ payment_received: true }), staffPaid);
  assert.equal(staffPaid.statusCode, 403, 'taking money is an administrator decision');

  external.gmail.length = 0;
  const staffHeld = mockResponse();
  await adminCreateBooking(manual({ ...windowDates(310, 312) }), staffHeld);
  assert.equal(staffHeld.statusCode, 403, 'the staff case needs a staff token, not anonymity');

  const withStaff = mockResponse();
  await adminCreateBooking(manual({ ...windowDates(310, 312), booked_by_name: 'Ada Obi — front desk' }, { authorization: 'Bearer staff-token' }), withStaff);
  assert.equal(withStaff.statusCode, 201, JSON.stringify(withStaff.body));
  assert.equal(withStaff.body.paid, false);
  assert.equal(withStaff.body.booking.payment_method, 'office', 'the booking is labelled as one the office took');
  assert.equal(withStaff.body.booking.payment_status, 'pending');
  assert.equal(withStaff.body.booking.booking_status, 'pending');
  // The summary has to name both people: the client it is for, and the member
  // of staff who took it.
  assert.equal(withStaff.body.booking.booked_by_name, 'Ada Obi — front desk', 'the person who took the booking is on the record');
  assert.equal(withStaff.body.booking.booked_by_role, 'staff');
  assert.equal(withStaff.body.booking.guest_name, 'Walk-in Guest', 'the client they booked for');
  assert.equal(withStaff.body.booking.total_amount, 500000, 'the server priced it, not the browser');
  assert.ok(withStaff.body.booking.booking_reference?.startsWith('FL-'));
  assert.ok(Date.parse(withStaff.body.holdExpiresAt) > Date.now() + 47 * 3600_000, 'the room is held, not given away');
  assert.equal(external.gmail.filter(message => message.to === 'desk@example.com').length, 0, 'an unpaid booking is not confirmed to the guest');

  // An administrator who has the money confirms it there and then.
  external.gmail.length = 0;
  const paid = mockResponse();
  await withAdmin(headers => adminCreateBooking(manual({ ...windowDates(320, 322), payment_received: true }, headers), paid));
  assert.equal(paid.statusCode, 201, JSON.stringify(paid.body));
  assert.equal(paid.body.booking.booked_by_name, 'Admin', 'an unnamed administrator is still recorded');
  assert.equal(paid.body.paid, true);
  assert.equal(paid.body.booking.payment_status, 'paid');
  assert.equal(paid.body.booking.booking_status, 'confirmed');
  assert.equal(paid.body.booking.hold_expires_at, null);
  const stored = store.bookings.find(row => row.id === paid.body.booking.id);
  assert.equal(stored.payment_verified_by, 'admin');
  assert.ok(stored.payment_verified_at);
  assert.ok(external.gmail.some(message => message.to === 'desk@example.com'), 'the guest is sent the confirmation');

  // The room is now committed: the same dates cannot be sold again, through
  // this route or the public one.
  const clash = mockResponse();
  await withAdmin(headers => adminCreateBooking(manual({ ...windowDates(320, 322), guest_email: 'someone-else@example.com', payment_received: true }, headers), clash));
  assert.equal(clash.statusCode, 409);

  // A blackout date is refused too, because the same availability check runs.
  store.catalogue_blocks.push({ id: crypto.randomUUID(), item_type: 'stay', item_id: 'royal-haven', starts_on: daysFromToday(330), ends_on: daysFromToday(332), reason: 'Maintenance' });
  const blocked = mockResponse();
  await withAdmin(headers => adminCreateBooking(manual({ ...windowDates(330, 332) }, headers), blocked));
  assert.equal(blocked.statusCode, 409);
  store.catalogue_blocks = store.catalogue_blocks.filter(block => block.reason !== 'Maintenance');

  // Nonsense is refused before anything is written.
  const noEmail = mockResponse();
  await withAdmin(headers => adminCreateBooking(manual({ ...windowDates(340, 342), guest_email: 'not-an-email' }, headers), noEmail));
  assert.equal(noEmail.statusCode, 400);

  const backwards = mockResponse();
  await withAdmin(headers => adminCreateBooking(manual({ ...windowDates(342, 340) }, headers), backwards));
  assert.equal(backwards.statusCode, 400);

  const unpublished = mockResponse();
  await withAdmin(async headers => {
    const previousStatus = store.rooms[0].status;
    store.rooms[0].status = 'draft';
    await adminCreateBooking(manual({ ...windowDates(350, 352) }, headers), unpublished);
    store.rooms[0].status = previousStatus;
  });
  assert.equal(unpublished.statusCode, 400, 'a draft apartment cannot be booked, even by the office');
});

test('a manual booking carries the same seasonal price as one made online', async () => {
  const { default: adminCreateBooking } = await import('../api/_lib/routes/adminCreateBooking.js');
  const room = store.rooms[0];
  room.price_per_night = 250000;
  room.cleaning_fee = 0;
  room.service_fee_pct = 5;
  room.vat_pct = 0;
  store.catalogue_rates = [
    { id: crypto.randomUUID(), item_type: 'stay', item_id: 'royal-haven', starts_on: daysFromToday(250), ends_on: daysFromToday(252), rate: 400000, label: 'Christmas' },
  ];

  const res = mockResponse();
  await withAdmin(headers => adminCreateBooking(req({
    booking_type: 'stay',
    item_id: 'royal-haven',
    ...windowDates(250, 252),
    guests_count: 2,
    guest_name: 'Holiday Guest',
    guest_email: 'holiday@example.com',
    guest_phone: '08099998888',
    payment_received: true,
  }, headers), res));

  assert.equal(res.statusCode, 201, JSON.stringify(res.body));
  // Two seasonal nights at 400,000 = 800,000; 5% service fee = 40,000.
  assert.equal(res.body.booking.total_amount, 840000);
  assert.equal(res.body.booking.price_breakdown.seasonal, true);
  assert.equal(res.body.booking.price_breakdown.lineItems[0].amount, 800000);

  room.service_fee_pct = 0;
  store.catalogue_rates = [];
});
