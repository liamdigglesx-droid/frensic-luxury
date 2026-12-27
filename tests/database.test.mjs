import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const migrations = [
  'supabase/migrations/20260714000000_initial_schema.sql',
  'supabase/migrations/20260714010000_add_bank_transfer_receipts.sql',
  'supabase/migrations/20260715000000_complete_platform_migration.sql',
  'supabase/migrations/20261106175315_frensic_existing_platform_requests.sql',
  'supabase/migrations/20261106190000_security_and_booking_integrity.sql',
  'supabase/migrations/20261108154336_car_rental_call_to_book.sql',
  'supabase/migrations/20261207141657_guest_booking_reference_lookup.sql',
  'supabase/migrations/20261207150000_visitor_analytics_and_audit_log.sql',
  'supabase/migrations/20261208120000_city_location_on_catalog.sql',
  'supabase/migrations/20261227120000_inventory_management_and_reminders.sql',
  'supabase/migrations/20261227130000_catalogue_media_rates_extras.sql',
  'supabase/migrations/20261227140000_guest_review_requests.sql',
];

async function database({ beforeSecurity } = {}) {
  const db = new PGlite();
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz, raw_user_meta_data jsonb default '{}', created_at timestamptz default now());
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
    create function auth.role() returns text language sql stable as $$ select coalesce(auth.jwt() ->> 'role', 'anon') $$;
    create schema storage;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, metadata jsonb, created_at timestamptz default now());
  `);
  for (const file of migrations) {
    if (file.includes('20261106190000') && beforeSecurity) await beforeSecurity(db);
    const sql = readFileSync(file, 'utf8').replace('create extension if not exists pgcrypto;', '-- pgcrypto is provided by Supabase; PGlite has core gen_random_uuid().');
    await db.exec(sql);
  }
  await db.exec(`
    grant usage on schema public, auth, storage to anon, authenticated, service_role;
    grant all on all tables in schema public, storage to anon, authenticated, service_role;
    grant all on all sequences in schema public to anon, authenticated, service_role;
    insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
      ('00000000-0000-0000-0000-000000000001', 'admin@example.com', now(), '{"full_name":"Admin"}'),
      ('00000000-0000-0000-0000-000000000002', 'staff@example.com', now(), '{"full_name":"Staff"}'),
      ('00000000-0000-0000-0000-000000000003', 'guest@example.com', now(), '{"full_name":"Guest"}');
    select set_config('request.jwt.claims', '{"role":"service_role"}', false);
    update public.profiles set role='admin' where id='00000000-0000-0000-0000-000000000001';
    update public.profiles set role='staff' where id='00000000-0000-0000-0000-000000000002';
  `);
  return db;
}
const claims = (sub, role, email) => `select set_config('request.jwt.claims', '${JSON.stringify({ sub, role, email })}', false); set role ${role};`;
test('migrations apply and enforce reservation overlaps', async () => {
  const db = await database();
  await db.exec(claims('00000000-0000-0000-0000-000000000001', 'service_role', 'admin@example.com'));
  await db.exec(`insert into public.bookings (booking_type,item_id,item_name,start_date,end_date,guest_email,total_amount,payment_status) values ('stay','royal-haven','Royal Haven','2026-12-01','2026-12-03','guest@example.com',500000,'paid');`);
  await assert.rejects(
    db.exec(`insert into public.bookings (booking_type,item_id,item_name,start_date,end_date,guest_email,total_amount,payment_status) values ('stay','royal-haven','Royal Haven','2026-12-02','2026-12-04','other@example.com',500000,'paid');`),
    /conflict/i,
  );
  await db.exec(`insert into public.bookings (booking_type,item_id,item_name,start_date,end_date,guest_email,total_amount,payment_status,hold_expires_at) values ('stay','royal-haven','Royal Haven','2026-12-02','2026-12-04','other@example.com',500000,'pending',now() - interval '1 minute');`);
  const rows = await db.query(`select count(*)::int as count from public.bookings where item_id='royal-haven'`);
  assert.equal(rows.rows[0].count, 2);
  await db.close();
});

test('call-to-book car rentals are allowed by the payment method constraint', async () => {
  const db = await database();
  await db.exec(claims('00000000-0000-0000-0000-000000000001', 'service_role', 'admin@example.com'));
  await db.exec(`insert into public.bookings (booking_type,item_id,item_name,start_date,end_date,guest_email,total_amount,payment_status,payment_method) values ('drive','luxurious-style','Luxurious Style','2032-01-10','2032-01-12','guest@example.com',160000,'pending','call_to_book');`);
  const row = await db.query(`select payment_method, payment_reference, hold_expires_at from public.bookings where payment_method='call_to_book'`);
  assert.equal(row.rows[0].payment_method, 'call_to_book');
  assert.equal(row.rows[0].payment_reference, null);
  assert.equal(row.rows[0].hold_expires_at, null);
  await assert.rejects(
    db.exec(`insert into public.bookings (booking_type,item_id,item_name,start_date,end_date,guest_email,total_amount,payment_status,payment_method) values ('drive','luxurious-style','Luxurious Style','2032-02-10','2032-02-12','guest@example.com',160000,'pending','cash');`),
    /check constraint/i,
  );
  await db.close();
});

test('active checkout holds block overlapping bookings until they expire', async () => {
  const db = await database();
  await db.exec(claims('00000000-0000-0000-0000-000000000001', 'service_role', 'admin@example.com'));
  await db.exec(`insert into public.bookings (booking_type,item_id,item_name,start_date,end_date,guest_email,total_amount,payment_status,payment_method,hold_expires_at) values ('stay','royal-haven','Royal Haven','2026-12-01','2026-12-03','guest@example.com',500000,'pending','paystack',now() + interval '20 minutes');`);
  await assert.rejects(db.exec(`insert into public.bookings (booking_type,item_id,item_name,start_date,end_date,guest_email,total_amount,payment_status) values ('stay','royal-haven','Royal Haven','2026-12-02','2026-12-04','other@example.com',500000,'paid');`), /conflict/i);
  await db.exec(`update public.bookings set hold_expires_at = now() - interval '1 minute' where payment_status='pending';`);
  await db.exec(`insert into public.bookings (booking_type,item_id,item_name,start_date,end_date,guest_email,total_amount,payment_status) values ('stay','royal-haven','Royal Haven','2026-12-02','2026-12-04','other@example.com',500000,'paid');`);
  await db.close();
});

test('staff cannot escalate their own role, administrators can', async () => {
  const db = await database();
  await db.exec(claims('00000000-0000-0000-0000-000000000002', 'authenticated', 'staff@example.com'));
  await assert.rejects(db.exec(`update public.profiles set role='admin' where id='00000000-0000-0000-0000-000000000002';`), /administrators/i);
  await db.exec(claims('00000000-0000-0000-0000-000000000001', 'authenticated', 'admin@example.com'));
  await db.exec(`update public.profiles set role='admin' where id='00000000-0000-0000-0000-000000000002';`);
  const result = await db.query(`select role from public.profiles where id='00000000-0000-0000-0000-000000000002'`);
  assert.equal(result.rows[0].role, 'admin');
  await db.close();
});

test('RLS hides pending reviews and exposes only a guest’s own bookings', async () => {
  const db = await database();
  await db.exec(claims('00000000-0000-0000-0000-000000000001', 'service_role', 'admin@example.com'));
  await db.exec(`
    insert into public.reviews (guest_name,body,rating,status) values ('A','pending',5,'pending'),('B','approved',5,'approved');
    insert into public.bookings (booking_type,item_id,item_name,start_date,end_date,guest_email,total_amount,payment_status) values
      ('stay','royal-haven','Royal Haven','2026-12-01','2026-12-02','guest@example.com',250000,'paid'),
      ('stay','luxe-manor','Luxe Manor','2026-12-01','2026-12-02','other@example.com',400000,'paid');
  `);
  await db.exec(claims(null, 'anon', null));
  const reviews = await db.query(`select body from public.reviews`);
  assert.deepEqual(reviews.rows.map(row => row.body), ['approved']);
  await db.exec(claims('00000000-0000-0000-0000-000000000003', 'authenticated', 'guest@example.com'));
  const bookings = await db.query(`select guest_email from public.bookings`);
  assert.deepEqual(bookings.rows.map(row => row.guest_email), ['guest@example.com']);
  await assert.rejects(db.exec(`insert into public.bookings (booking_type,item_id,start_date,end_date,guest_email,total_amount,payment_status) values ('stay','royal-haven','2027-01-01','2027-01-02','guest@example.com',1,'pending');`), /row-level security/i);
  await db.close();
});

test('database rate limit is atomic and resets after the window', async () => {
  const db = await database();
  await db.exec(claims(null, 'service_role', null));
  const call = () => db.query(`select public.consume_rate_limit('test-key', 2, 60) as allowed`);
  assert.equal((await call()).rows[0].allowed, true);
  assert.equal((await call()).rows[0].allowed, true);
  assert.equal((await call()).rows[0].allowed, false);
  await db.exec(`update public.api_rate_limits set window_start = now() - interval '61 seconds' where key='test-key';`);
  assert.equal((await call()).rows[0].allowed, true);
  await db.close();
});

test('security migration preserves live catalog prices and canonicalizes legacy reservations', async () => {
  const roomId = '10000000-0000-0000-0000-000000000001';
  const carId = '10000000-0000-0000-0000-000000000002';
  const db = await database({ beforeSecurity: async client => {
    await client.exec(`
      insert into public.rooms (id,name,legacy_id,price_per_night,max_guests) values ('${roomId}','Royal Haven','legacy-room',999000,6);
      insert into public.cars (id,name,legacy_id,price_per_day,seats) values ('${carId}','Luxurious Style','legacy-car',123000,4);
      insert into public.bookings (booking_type,item_id,item_name,start_date,end_date,guest_email,total_amount,payment_status,booking_status)
      values ('stay','${roomId}','Royal Haven','2030-01-10','2030-01-12','guest@example.com',1998000,'paid','confirmed');
    `);
  } });
  const room = await db.query(`select slug, price_per_night from public.rooms where id='${roomId}'`);
  assert.equal(room.rows[0].slug, 'royal-haven');
  assert.equal(Number(room.rows[0].price_per_night), 999000);
  const car = await db.query(`select slug, price_per_day from public.cars where id='${carId}'`);
  assert.equal(car.rows[0].slug, 'luxurious-style');
  assert.equal(Number(car.rows[0].price_per_day), 123000);
  const booking = await db.query(`select item_id from public.bookings where item_name='Royal Haven' and payment_status='paid'`);
  assert.equal(booking.rows[0].item_id, 'royal-haven');
  await db.exec(claims(null, 'service_role', null));
  await assert.rejects(db.exec(`insert into public.bookings (booking_type,item_id,item_name,start_date,end_date,guest_email,total_amount,payment_status) values ('stay','royal-haven','Royal Haven','2030-01-11','2030-01-13','other@example.com',1,'paid');`), /conflict/i);
  assert.equal((await db.query('select count(*)::int as count from public.rooms')).rows[0].count, 3);
  assert.equal((await db.query('select count(*)::int as count from public.cars')).rows[0].count, 7);
  await db.close();
});

test('recovered platform RPCs and privileged statistics are not executable by anonymous callers', async () => {
  const db = await database();
  const result = await db.query(`
    select has_function_privilege('anon', 'public.frensic_request_booking(uuid,date,date,integer,text)', 'EXECUTE') as booking_rpc,
           has_function_privilege('anon', 'public.frensic_send_contact(text,text,text,text)', 'EXECUTE') as contact_rpc,
           has_function_privilege('anon', 'public.booking_stats(integer)', 'EXECUTE') as stats_rpc,
           has_function_privilege('anon', 'public.consume_rate_limit(text,integer,integer)', 'EXECUTE') as rate_rpc,
           has_function_privilege('authenticated', 'public.frensic_request_booking(uuid,date,date,integer,text)', 'EXECUTE') as authenticated_booking_rpc;
  `);
  assert.deepEqual(result.rows[0], { booking_rpc: false, contact_rpc: false, stats_rpc: false, rate_rpc: false, authenticated_booking_rpc: true });
  await db.close();
});

test('recovered booking RPC uses canonical slugs, active catalog rows, and checkout holds', async () => {
  const db = await database();
  const roomId = (await db.query(`select id from public.rooms where slug='royal-haven'`)).rows[0].id;
  await db.exec(claims('00000000-0000-0000-0000-000000000003', 'authenticated', 'guest@example.com'));
  const created = await db.query(`select public.frensic_request_booking('${roomId}'::uuid, date '2031-01-10', date '2031-01-12', 2, 'legacy request') as booking_id`);
  const bookingId = created.rows[0].booking_id;
  const booking = await db.query(`select item_id, payment_status, hold_expires_at > now() as active_hold from public.bookings where id='${bookingId}'`);
  assert.deepEqual(booking.rows[0], { item_id: 'royal-haven', payment_status: 'pending', active_hold: true });
  await db.exec(claims('00000000-0000-0000-0000-000000000001', 'service_role', 'admin@example.com'));
  await assert.rejects(
    db.exec(`insert into public.bookings (booking_type,item_id,item_name,start_date,end_date,guest_email,total_amount,payment_status) values ('stay','royal-haven','Royal Haven','2031-01-11','2031-01-13','other@example.com',1,'paid');`),
    /conflict/i,
  );
  await db.exec(`update public.rooms set active=false where id='${roomId}'`);
  await db.exec(claims('00000000-0000-0000-0000-000000000003', 'authenticated', 'guest@example.com'));
  await assert.rejects(
    db.query(`select public.frensic_request_booking('${roomId}'::uuid, date '2031-02-01', date '2031-02-02', 2, '')`),
    /unavailable/i,
  );
  await db.close();
});


test('analytics and audit records are private, summarised, and append-only', async () => {
  const db = await database();
  await db.exec(claims('00000000-0000-0000-0000-000000000001', 'service_role', 'admin@example.com'));
  await db.exec(`
    select public.record_analytics_view('hash-one', '/', 'google.com', 'mobile', 'Chrome', 'Android', 'NG');
    select public.record_analytics_view('hash-one', '/rooms', null, 'mobile', 'Chrome', 'Android', 'NG');
    select public.record_analytics_view('hash-two', '/', 'google.com', 'desktop', 'Safari', 'macOS', 'NG');
  `);
  const summary = await db.query(`select public.analytics_summary(30) as data`);
  const data = summary.rows[0].data;
  assert.equal(data.views, 3);
  assert.equal(data.visitors, 2);
  assert.equal(data.mobile_share, 67);
  assert.equal(data.referrers.find(row => row.referrer === 'google.com').views, 2);
  assert.equal(data.referrers.find(row => row.referrer === 'direct').views, 1);

  // A bad device value is normalised instead of breaking the insert.
  await db.exec(`select public.record_analytics_view('hash-three', '/cars', null, 'toaster', null, null, null);`);
  const device = await db.query(`select device from public.analytics_sessions where visitor_hash='hash-three'`);
  assert.equal(device.rows[0].device, 'unknown');

  // The trail is append-only, even for the service role itself.
  await db.exec(`insert into public.audit_logs (actor_kind, action, entity, summary) values ('admin', 'update', 'Booking', 'Guest: Ada');`);
  await assert.rejects(db.exec(`update public.audit_logs set summary = 'rewritten';`), /cannot be changed or deleted/i);
  await assert.rejects(db.exec(`delete from public.audit_logs;`), /cannot be changed or deleted/i);
  const rows = await db.query(`select count(*)::int as count from public.audit_logs`);
  assert.equal(rows.rows[0].count, 1);
  await db.close();
});

// ---------------------------------------------------------------------------
// Inventory management: booking windows, live availability, blackouts and the
// reminder queue.
// ---------------------------------------------------------------------------

const landed = (iso) => `'${iso}'::timestamptz`;

test('a booking is stamped with the apartment’s real check-in and check-out times', async () => {
  const db = await database();
  await db.exec(claims('00000000-0000-0000-0000-000000000001', 'service_role', 'admin@example.com'));
  await db.exec(`insert into public.bookings (booking_type,item_id,item_name,start_date,end_date,guest_email,total_amount,payment_status,booking_status,nights_or_days)
    values ('stay','royal-haven','Royal Haven','2030-01-10','2030-01-12','guest@example.com',500000,'paid','confirmed',2);`);
  const row = (await db.query(`select starts_at, ends_at from public.bookings limit 1`)).rows[0];
  // 14:00 check-in and 11:00 check-out in Lagos (UTC+1), stored as instants.
  assert.equal(new Date(row.starts_at).toISOString(), '2030-01-10T13:00:00.000Z');
  assert.equal(new Date(row.ends_at).toISOString(), '2030-01-12T10:00:00.000Z');

  // A vehicle uses its own pickup and return times, not the apartment's.
  await db.exec(`insert into public.bookings (booking_type,item_id,item_name,start_date,end_date,guest_email,total_amount,payment_status,nights_or_days)
    values ('drive','luxurious-style','Luxurious Style','2030-01-10','2030-01-12','guest@example.com',160000,'paid',2);`);
  const car = (await db.query(`select starts_at, ends_at from public.bookings where booking_type='drive'`)).rows[0];
  assert.equal(new Date(car.starts_at).toISOString(), '2030-01-10T08:00:00.000Z');
  assert.equal(new Date(car.ends_at).toISOString(), '2030-01-12T08:00:00.000Z');
  await db.close();
});

test('the live board walks an apartment from available to booked to occupied and back', async () => {
  const db = await database();
  await db.exec(claims('00000000-0000-0000-0000-000000000001', 'service_role', 'admin@example.com'));

  const statusAt = async iso => (await db.query(
    `select live_status, available_at, current_guest, current_starts_at, next_starts_at
       from public.catalogue_live_status('abuja', ${landed(iso)}) where slug='royal-haven'`
  )).rows[0];

  const empty = await statusAt('2030-01-05T00:00:00Z');
  assert.equal(empty.live_status, 'available', 'nothing on the calendar at all');

  await db.exec(`insert into public.bookings (booking_type,item_id,item_name,start_date,end_date,guest_email,guest_name,total_amount,payment_status,booking_status,nights_or_days,booking_reference)
    values ('stay','royal-haven','Royal Haven','2030-01-10','2030-01-12','guest@example.com','Ada Obi',500000,'paid','confirmed',2,'FL-1234ABCD');`);

  const reserved = await statusAt('2030-01-05T00:00:00Z');
  assert.equal(reserved.live_status, 'booked', 'a future reservation still reads as booked, with its date');

  const booked = await statusAt('2030-01-10T12:00:00Z');
  assert.equal(booked.live_status, 'booked', 'reserved but the guest has not arrived');
  assert.equal(new Date(booked.next_starts_at).toISOString(), '2030-01-10T13:00:00.000Z');

  const occupied = await statusAt('2030-01-11T00:00:00Z');
  assert.equal(occupied.live_status, 'occupied', 'the guest is in residence');
  assert.equal(occupied.current_guest, 'Ada Obi');
  assert.equal(new Date(occupied.available_at).toISOString(), '2030-01-12T10:00:00.000Z', 'the timer targets check-out');

  const after = await statusAt('2030-01-12T11:00:00Z');
  assert.equal(after.live_status, 'available', 'the room is free again');
  await db.close();
});

test('a cancelled booking or an expired hold never makes an apartment unavailable', async () => {
  const db = await database();
  await db.exec(claims('00000000-0000-0000-0000-000000000001', 'service_role', 'admin@example.com'));
  await db.exec(`
    insert into public.bookings (booking_type,item_id,item_name,start_date,end_date,guest_email,total_amount,payment_status,booking_status,nights_or_days)
    values ('stay','royal-haven','Royal Haven','2030-01-10','2030-01-12','guest@example.com',500000,'paid','cancelled',2);
    insert into public.bookings (booking_type,item_id,item_name,start_date,end_date,guest_email,total_amount,payment_status,booking_status,nights_or_days,hold_expires_at)
    values ('stay','royal-haven','Royal Haven','2030-01-10','2030-01-12','other@example.com',500000,'pending','pending',2, now() - interval '5 minutes');
  `);
  const row = (await db.query(`select live_status from public.catalogue_live_status('abuja', ${landed('2030-01-11T00:00:00Z')}) where slug='royal-haven'`)).rows[0];
  assert.equal(row.live_status, 'available');
  await db.close();
});

test('blackout dates block the apartment and say when it comes back', async () => {
  const db = await database();
  await db.exec(claims('00000000-0000-0000-0000-000000000001', 'service_role', 'admin@example.com'));
  await db.exec(`insert into public.catalogue_blocks (item_type,item_id,starts_on,ends_on,reason)
    values ('stay','royal-haven','2030-02-01','2030-02-03','Deep cleaning');`);
  const row = (await db.query(
    `select live_status, available_at, block_reason from public.catalogue_live_status('abuja', ${landed('2030-02-02T12:00:00Z')}) where slug='royal-haven'`
  )).rows[0];
  assert.equal(row.live_status, 'blocked');
  assert.equal(row.block_reason, 'Deep cleaning');
  // Available again the day after the block ends, at check-in time.
  assert.equal(new Date(row.available_at).toISOString(), '2030-02-04T13:00:00.000Z');
  await db.close();
});

test('a stay shorter than one night cannot be recorded', async () => {
  const db = await database();
  await db.exec(claims('00000000-0000-0000-0000-000000000001', 'service_role', 'admin@example.com'));
  await assert.rejects(
    db.exec(`insert into public.bookings (booking_type,item_id,item_name,start_date,end_date,guest_email,total_amount,payment_status,nights_or_days)
      values ('stay','royal-haven','Royal Haven','2030-01-10','2030-01-11','guest@example.com',500000,'paid',0);`),
    /minimum_one_night/,
  );
  // One night — the 24-hour minimum — is still fine.
  await db.exec(`insert into public.bookings (booking_type,item_id,item_name,start_date,end_date,guest_email,total_amount,payment_status,nights_or_days)
    values ('stay','royal-haven','Royal Haven','2030-03-10','2030-03-11','guest@example.com',250000,'paid',1);`);
  assert.equal((await db.query(`select count(*)::int as count from public.bookings`)).rows[0].count, 1);
  await db.close();
});

test('draft and archived apartments are invisible to the public, visible to staff', async () => {
  const db = await database();
  await db.exec(claims('00000000-0000-0000-0000-000000000001', 'service_role', 'admin@example.com'));
  await db.exec(`update public.rooms set status='draft' where slug='royal-haven'; update public.rooms set status='archived' where slug='luxe-manor';`);

  await db.exec(claims(null, 'anon', null));
  const publicRows = await db.query(`select slug from public.rooms order by slug`);
  assert.deepEqual(publicRows.rows.map(row => row.slug), ['majestic-deluxe'], 'only the published apartment is public');

  await db.exec(claims('00000000-0000-0000-0000-000000000001', 'authenticated', 'admin@example.com'));
  const staffRows = await db.query(`select slug from public.rooms order by slug`);
  assert.equal(staffRows.rows.length, 3, 'staff still see the whole catalogue');
  await db.close();
});

test('the legacy booking RPC refuses a draft apartment and a sub-minimum stay', async () => {
  const db = await database();
  const roomId = (await db.query(`select id from public.rooms where slug='royal-haven'`)).rows[0].id;
  await db.exec(claims('00000000-0000-0000-0000-000000000003', 'authenticated', 'guest@example.com'));
  await db.exec(claims('00000000-0000-0000-0000-000000000001', 'service_role', 'admin@example.com'));
  await db.exec(`update public.rooms set min_nights = 3 where id='${roomId}'`);
  await db.exec(claims('00000000-0000-0000-0000-000000000003', 'authenticated', 'guest@example.com'));
  await assert.rejects(
    db.query(`select public.frensic_request_booking('${roomId}'::uuid, date '2031-01-10', date '2031-01-12', 2, '')`),
    /minimum stay of 3 nights/i,
  );
  await db.exec(claims('00000000-0000-0000-0000-000000000001', 'service_role', 'admin@example.com'));
  await db.exec(`update public.rooms set min_nights = 1, status='draft' where id='${roomId}'`);
  await db.exec(claims('00000000-0000-0000-0000-000000000003', 'authenticated', 'guest@example.com'));
  await assert.rejects(
    db.query(`select public.frensic_request_booking('${roomId}'::uuid, date '2031-02-10', date '2031-02-12', 2, '')`),
    /unavailable/i,
  );
  await db.close();
});

test('reminders become due inside their windows and are never queued twice', async () => {
  const db = await database();
  await db.exec(claims('00000000-0000-0000-0000-000000000001', 'service_role', 'admin@example.com'));
  await db.exec(`insert into public.bookings (booking_type,item_id,item_name,start_date,end_date,guest_email,guest_name,total_amount,payment_status,booking_status,nights_or_days,booking_reference)
    values ('stay','royal-haven','Royal Haven','2030-05-10','2030-05-12','guest@example.com','Ada',500000,'paid','confirmed',2,'FL-AAAA1111');`);

  const due = async iso => (await db.query(`select reminder_kind from public.booking_reminders_due(${landed(iso)}) order by reminder_kind`)).rows.map(row => row.reminder_kind);

  assert.deepEqual(await due('2030-05-05T00:00:00Z'), [], 'too early for any reminder');
  assert.deepEqual(await due('2030-05-09T20:00:00Z'), ['checkin_24h'], 'arrival is inside 24 hours');
  assert.deepEqual(await due('2030-05-10T12:00:00Z'), ['checkin_24h', 'checkin_2h'], 'arrival is inside two hours');

  await db.exec(`update public.bookings set reminder_checkin_24h_sent_at = now()`);
  assert.deepEqual(await due('2030-05-10T12:00:00Z'), ['checkin_2h'], 'a sent reminder is not queued again');
  // Check-in has passed by now, so a missed arrival nudge is dropped rather
  // than sent late; only the departure matters.
  assert.deepEqual(await due('2030-05-12T10:30:00Z'), ['checkout'], 'departure is due once the window closes');
  await db.close();
});

test('the reminder sweep is not executable by anonymous or signed-in guests', async () => {
  const db = await database();
  const result = await db.query(`
    select has_function_privilege('anon', 'public.booking_reminders_due(timestamptz)', 'EXECUTE') as anon_due,
           has_function_privilege('authenticated', 'public.booking_reminders_due(timestamptz)', 'EXECUTE') as auth_due,
           has_function_privilege('service_role', 'public.booking_reminders_due(timestamptz)', 'EXECUTE') as service_due,
           has_function_privilege('anon', 'public.catalogue_live_status(text,timestamptz)', 'EXECUTE') as anon_status,
           has_function_privilege('authenticated', 'public.catalogue_live_status(text,timestamptz)', 'EXECUTE') as auth_status;
  `);
  assert.deepEqual(result.rows[0], {
    anon_due: false, auth_due: false, service_due: true, anon_status: false, auth_status: true,
  });
  await db.close();
});

test('seasonal rates, extras and the tax columns are constrained and private', async () => {
  const db = await database();
  await db.exec(claims('00000000-0000-0000-0000-000000000001', 'service_role', 'admin@example.com'));
  const roomId = (await db.query(`select id from public.rooms where slug='royal-haven'`)).rows[0].id;

  // A percentage outside 0–100 is a data-entry slip, not a price.
  await assert.rejects(db.exec(`update public.rooms set service_fee_pct = 101 where id='${roomId}'`), /service_fee|vat|check/i);
  await assert.rejects(db.exec(`update public.rooms set vat_pct = -1 where id='${roomId}'`), /service_fee|vat|check/i);
  await db.exec(`update public.rooms set service_fee_pct = 5, vat_pct = 7.5 where id='${roomId}'`);
  const stored = (await db.query(`select service_fee_pct, vat_pct from public.rooms where id='${roomId}'`)).rows[0];
  assert.equal(Number(stored.service_fee_pct), 5);
  assert.equal(Number(stored.vat_pct), 7.5);

  // A rate has to be positive and to end on or after it starts.
  await assert.rejects(
    db.exec(`insert into public.catalogue_rates (item_type,item_id,starts_on,ends_on,rate) values ('stay','royal-haven','2031-12-20','2031-12-27',0)`),
    /rate|check/i,
  );
  await assert.rejects(
    db.exec(`insert into public.catalogue_rates (item_type,item_id,starts_on,ends_on,rate) values ('stay','royal-haven','2031-12-27','2031-12-20',100)`),
    /rate|check|range/i,
  );
  await db.exec(`insert into public.catalogue_rates (item_type,item_id,starts_on,ends_on,rate,label) values ('stay','royal-haven','2031-12-20','2031-12-27',900000,'Christmas')`);

  // Extras are readable by the public only while they are on offer.
  await db.exec(`insert into public.catalogue_extras (name,price,unit,applies_to,max_qty,active,display_order) values ('Airport pickup',25000,'per_booking','both',2,true,1), ('Retired thing',1000,'per_booking','both',1,false,2)`);
  await db.exec(claims('00000000-0000-0000-0000-000000000002', 'anon', null));
  const publicExtras = await db.query(`select name from public.catalogue_extras order by name`);
  assert.deepEqual(publicExtras.rows.map(row => row.name), ['Airport pickup'], 'a retired extra is not offered');
  const publicRates = await db.query(`select count(*)::int as n from public.catalogue_rates`);
  assert.equal(publicRates.rows[0].n, 0, 'the public can never read the rate card');

  await db.exec(claims('00000000-0000-0000-0000-000000000001', 'service_role', 'admin@example.com'));
  const staffRates = await db.query(`select count(*)::int as n from public.catalogue_rates`);
  assert.equal(staffRates.rows[0].n, 1);

  // A booking keeps its own copy of what was sold, and the copy goes with it.
  await db.exec(`insert into public.bookings (booking_type,item_id,item_name,start_date,end_date,guest_email,guest_name,total_amount,payment_status,booking_status,nights_or_days,booking_reference,price_breakdown)
    values ('stay','royal-haven','Royal Haven','2031-12-21','2031-12-23','guest@example.com','Ada',500000,'paid','confirmed',2,'FL-RATE0001','{"total":500000}'::jsonb)`);
  const bookingId = (await db.query(`select id from public.bookings where booking_reference='FL-RATE0001'`)).rows[0].id;
  await db.exec(`insert into public.booking_extras (booking_id,name,unit,qty,unit_price,total) values ('${bookingId}','Airport pickup','per_booking',1,25000,25000)`);
  assert.equal((await db.query(`select count(*)::int as n from public.booking_extras`)).rows[0].n, 1);
  await db.exec(`delete from public.bookings where id='${bookingId}'`);
  assert.equal((await db.query(`select count(*)::int as n from public.booking_extras`)).rows[0].n, 0, 'booking extras cascade with the booking');

  // The photograph bucket is public to read and staff-only to write.
  const buckets = await db.query(`select id, public from storage.buckets where id = 'catalogue-media'`);
  assert.equal(buckets.rows.length, 1, 'the media bucket exists');
  assert.equal(buckets.rows[0].public, true);
  await db.close();
});

test('the review queue asks once, and only after a paid stay has ended', async () => {
  const db = await database();
  await db.exec(claims('00000000-0000-0000-0000-000000000001', 'service_role', 'admin@example.com'));

  const stay = async (reference, { start, end, payment = 'paid', status = 'completed', asked = null, email = 'guest@example.com' }) => {
    await db.exec(`insert into public.bookings
      (booking_type, item_id, item_name, start_date, end_date, guest_email, guest_name, total_amount, payment_status, booking_status, nights_or_days, booking_reference, reminder_review_sent_at)
      values ('stay','royal-haven','Royal Haven','${start}','${end}','${email}','Ada Obi',500000,'${payment}','${status}',2,'${reference}',${asked ? `'${asked}'` : 'null'})`);
  };
  const due = async iso => (await db.query(`select booking_reference from public.booking_review_requests_due('${iso}'::timestamptz)`))
    .rows.map(row => row.booking_reference).sort();

  await stay('FL-RVW00001', { start: '2030-06-10', end: '2030-06-12' });
  // Checkout is 11:00 Lagos, which is 10:00 UTC in June.
  assert.deepEqual(await due('2030-06-12T12:00:00Z'), [], 'two hours after checkout is too soon to ask');
  assert.deepEqual(await due('2030-06-13T06:00:00Z'), [], 'the departure email goes out first; the ask waits a sweep');
  assert.deepEqual(await due('2030-06-13T20:00:00Z'), ['FL-RVW00001'], 'the morning after the departure email the guest is asked');
  assert.deepEqual(await due('2030-07-10T17:00:00Z'), [], 'a month later the question is no longer useful');

  // Unpaid, cancelled, already asked and still-running stays are never queued.
  await stay('FL-RVW00002', { start: '2030-08-10', end: '2030-08-12', payment: 'pending' });
  await stay('FL-RVW00003', { start: '2030-09-10', end: '2030-09-12', status: 'cancelled' });
  await stay('FL-RVW00004', { start: '2030-10-10', end: '2030-10-12', asked: '2030-10-13T07:00:00Z' });
  await stay('FL-RVW00005', { start: '2030-11-10', end: '2030-11-12', status: 'checked_in' });
  assert.deepEqual(await due('2030-10-13T09:00:00Z'), [], 'nothing outstanding is asked twice');
  assert.deepEqual(await due('2030-11-09T09:00:00Z'), [], 'a stay that has not ended is not asked about');
  assert.deepEqual(await due('2030-11-14T09:00:00Z'), ['FL-RVW00005']);

  // An answered stay leaves the queue for good, and one stay gets one review.
  const main = (await db.query(`select id, item_name from public.bookings where booking_reference = 'FL-RVW00001'`)).rows[0];
  await db.exec(`insert into public.reviews (guest_name, body, rating, booking_id, status)
    values ('Ada Obi','Quiet, spotless, and the view at dawn.','5','${main.id}','pending')`);
  assert.deepEqual(await due('2030-06-13T20:00:00Z'), [], 'an answered stay is not asked again');
  await assert.rejects(
    db.exec(`insert into public.reviews (guest_name, body, rating, booking_id) values ('Ada Obi','Second review.','4','${main.id}')`),
    /duplicate key|unique/i,
  );

  // The queue is the sweep's job, not the public's.
  const perms = await db.query(`
    select has_function_privilege('anon', 'public.booking_review_requests_due(timestamptz)', 'EXECUTE') as anon,
           has_function_privilege('authenticated', 'public.booking_review_requests_due(timestamptz)', 'EXECUTE') as signed_in,
           has_function_privilege('service_role', 'public.booking_review_requests_due(timestamptz)', 'EXECUTE') as service;
  `);
  assert.deepEqual(perms.rows[0], { anon: false, signed_in: false, service: true });

  // The token is a secret: it is stored as a hash, and never handed to a reader.
  await db.exec(`update public.bookings set review_token_hash = repeat('a', 64) where booking_reference = 'FL-RVW00001'`);
  await db.exec(claims('00000000-0000-0000-0000-000000000002', 'anon', null));
  const publicRows = await db.query(`select count(*)::int as n from public.bookings`);
  assert.equal(publicRows.rows[0].n, 0, 'the public cannot read bookings directly');
  await db.close();
});
