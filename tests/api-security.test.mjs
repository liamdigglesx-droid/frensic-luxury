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
  rooms: [{ id: crypto.randomUUID(), slug: 'royal-haven', name: 'Royal Haven', price_per_night: 250000, max_guests: 6, active: true }],
  cars: [{ id: crypto.randomUUID(), slug: 'luxurious-style', name: 'Luxurious Style', price_per_day: 80000, seats: 4, chauffeur_available: true, active: true }],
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
