-- Apartments and cars become managed inventory, with real check-in/check-out
-- windows and a reminder trail.
--
-- Two ideas drive this migration:
--
--   1. A booking is not a pair of dates, it is a window in time. Check-in is
--      14:00 on the start date and check-out is 11:00 on the end date (both
--      editable per apartment and per car). Everything the admin panel shows —
--      "Booked", "Unavailable", the countdown — is derived from that window,
--      not from guessing at midnight.
--
--   2. The catalogue has a lifecycle. `status` is draft/published/archived and
--      the legacy `active` flag stays as the public-read switch that RLS
--      already uses. An item is publicly visible only when both agree, so no
--      existing row changes behaviour and a legacy `active = false` still wins.
--
-- The one-night minimum (the client's "24 hours is the least booking") is
-- expressed as `min_nights >= 1`: a night is the 24-hour billing block, even
-- though the clock time between 14:00 and 11:00 is shorter. Charging, overlap
-- detection and reporting all count nights, so a night must be the unit.

begin;

-- ---------------------------------------------------------------- apartments --

alter table public.rooms
  add column if not exists status text not null default 'published',
  add column if not exists address text,
  add column if not exists unit_number text,
  add column if not exists floor text,
  add column if not exists bathrooms integer,
  add column if not exists beds jsonb not null default '{}'::jsonb,
  add column if not exists check_in_time time not null default '14:00',
  add column if not exists check_out_time time not null default '11:00',
  add column if not exists min_nights integer not null default 1,
  add column if not exists notice_hours integer not null default 0,
  add column if not exists booking_horizon_days integer not null default 365,
  add column if not exists cleaning_fee numeric(14, 2) not null default 0,
  add column if not exists security_deposit numeric(14, 2) not null default 0,
  add column if not exists housekeeping_status text not null default 'ready',
  add column if not exists published_at timestamptz,
  add column if not exists archived_at timestamptz;

-- --------------------------------------------------------------------- cars --

alter table public.cars
  add column if not exists status text not null default 'published',
  add column if not exists make text,
  add column if not exists model text,
  add column if not exists year integer,
  add column if not exists plate_number text,
  add column if not exists colour text,
  add column if not exists odometer_km integer,
  add column if not exists fuel_type text,
  add column if not exists pickup_time time not null default '09:00',
  add column if not exists return_time time not null default '09:00',
  add column if not exists min_days integer not null default 1,
  add column if not exists notice_hours integer not null default 0,
  add column if not exists booking_horizon_days integer not null default 365,
  add column if not exists chauffeur_fee numeric(14, 2) not null default 30000,
  add column if not exists delivery_fee numeric(14, 2) not null default 0,
  add column if not exists insurance_expires_on date,
  add column if not exists service_due_on date,
  add column if not exists operational_status text not null default 'available',
  add column if not exists published_at timestamptz,
  add column if not exists archived_at timestamptz;

-- Constraints are added through pg_constraint checks so the migration can be
-- replayed against a database that already has some of them.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'rooms_status_check') then
    alter table public.rooms add constraint rooms_status_check
      check (status in ('draft', 'published', 'archived'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'cars_status_check') then
    alter table public.cars add constraint cars_status_check
      check (status in ('draft', 'published', 'archived'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'rooms_min_nights_check') then
    alter table public.rooms add constraint rooms_min_nights_check check (min_nights >= 1);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'cars_min_days_check') then
    alter table public.cars add constraint cars_min_days_check check (min_days >= 1);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'rooms_housekeeping_status_check') then
    alter table public.rooms add constraint rooms_housekeeping_status_check
      check (housekeeping_status in ('ready', 'cleaning', 'inspection', 'maintenance'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'cars_operational_status_check') then
    alter table public.cars add constraint cars_operational_status_check
      check (operational_status in ('available', 'on_rent', 'servicing', 'off_fleet'));
  end if;
end $$;

comment on column public.rooms.status is
  'Catalogue lifecycle: draft is admin-only, published is public, archived is retired but preserved.';
comment on column public.rooms.check_in_time is
  'Local (Africa/Lagos) time a stay may begin on its start date.';
comment on column public.rooms.check_out_time is
  'Local (Africa/Lagos) time a stay must end on its end date.';
comment on column public.rooms.min_nights is
  'Minimum bookable nights. 1 night is the 24-hour minimum stay.';

-- The public read switch. `active` remains authoritative for RLS, so an item is
-- visible only when it is both active and published.
drop policy if exists "Public reads active rooms" on public.rooms;
create policy "Public reads published rooms" on public.rooms for select to anon, authenticated
  using (active = true and status = 'published');
drop policy if exists "Public reads active cars" on public.cars;
create policy "Public reads published cars" on public.cars for select to anon, authenticated
  using (active = true and status = 'published');

create index if not exists rooms_status_idx on public.rooms(location, status, display_order);
create index if not exists cars_status_idx on public.cars(location, status, display_order);

-- ------------------------------------------------------------- booking clock --

alter table public.bookings
  add column if not exists starts_at timestamptz,
  add column if not exists ends_at timestamptz,
  add column if not exists checked_in_at timestamptz,
  add column if not exists checked_out_at timestamptz,
  add column if not exists reminder_checkin_24h_sent_at timestamptz,
  add column if not exists reminder_checkin_2h_sent_at timestamptz,
  add column if not exists reminder_checkout_sent_at timestamptz;

-- The window is derived, never trusted from the client, so a booking can never
-- be moved to a time the apartment is not open for.
create or replace function public.stamp_booking_window()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  ci time;
  co time;
begin
  if new.booking_type = 'stay' then
    select coalesce(check_in_time, '14:00'), coalesce(check_out_time, '11:00')
      into ci, co
      from public.rooms
     where slug = new.item_id or id::text = new.item_id or legacy_id = new.item_id
     limit 1;
  else
    select coalesce(pickup_time, '09:00'), coalesce(return_time, '09:00')
      into ci, co
      from public.cars
     where slug = new.item_id or id::text = new.item_id or legacy_id = new.item_id
     limit 1;
  end if;

  ci := coalesce(ci, case when new.booking_type = 'stay' then '14:00' else '09:00' end::time);
  co := coalesce(co, case when new.booking_type = 'stay' then '11:00' else '09:00' end::time);

  new.starts_at := (new.start_date + ci) at time zone 'Africa/Lagos';
  new.ends_at := (new.end_date + co) at time zone 'Africa/Lagos';
  return new;
end;
$$;

drop trigger if exists bookings_stamp_window on public.bookings;
create trigger bookings_stamp_window
  before insert or update of start_date, end_date, item_id, booking_type on public.bookings
  for each row execute function public.stamp_booking_window();

-- Backfill the rows that predate the trigger. This deliberately does not touch
-- start_date/end_date, so neither the window trigger nor the availability
-- trigger re-fires.
update public.bookings b
   set starts_at = ((b.start_date + coalesce(r.check_in_time, '14:00')) at time zone 'Africa/Lagos'),
       ends_at = ((b.end_date + coalesce(r.check_out_time, '11:00')) at time zone 'Africa/Lagos')
  from public.rooms r
 where b.starts_at is null
   and b.booking_type = 'stay'
   and (r.slug = b.item_id or r.id::text = b.item_id or r.legacy_id = b.item_id);

update public.bookings b
   set starts_at = ((b.start_date + coalesce(c.pickup_time, '09:00')) at time zone 'Africa/Lagos'),
       ends_at = ((b.end_date + coalesce(c.return_time, '09:00')) at time zone 'Africa/Lagos')
  from public.cars c
 where b.starts_at is null
   and b.booking_type = 'drive'
   and (c.slug = b.item_id or c.id::text = b.item_id or c.legacy_id = b.item_id);

-- Anything left over (a booking whose item was deleted) still needs a window so
-- the countdown and the reminder sweep can work with it.
update public.bookings
   set starts_at = coalesce(starts_at, ((start_date + case when booking_type = 'stay' then '14:00' else '09:00' end::time) at time zone 'Africa/Lagos')),
       ends_at = coalesce(ends_at, ((end_date + case when booking_type = 'stay' then '11:00' else '09:00' end::time) at time zone 'Africa/Lagos'))
 where starts_at is null or ends_at is null;

-- A booking is at least one night. Old rows are exempt (NOT VALID) so the
-- migration cannot fail on historical data, but every new or edited booking is
-- checked.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'bookings_minimum_one_night') then
    alter table public.bookings add constraint bookings_minimum_one_night
      check (nights_or_days is null or nights_or_days >= 1) not valid;
  end if;
end $$;

create index if not exists bookings_starts_at_idx on public.bookings(starts_at);
create index if not exists bookings_ends_at_idx on public.bookings(ends_at);
create index if not exists bookings_reminder_sweep_idx
  on public.bookings(booking_status, payment_status, starts_at, ends_at);

-- ------------------------------------------------------------ blocked dates --

create table if not exists public.catalogue_blocks (
  id uuid primary key default gen_random_uuid(),
  item_type text not null check (item_type in ('stay', 'drive')),
  item_id text not null,
  starts_on date not null,
  ends_on date not null,
  reason text,
  created_by text,
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on)
);

alter table public.catalogue_blocks enable row level security;

drop policy if exists "Staff manage catalogue blocks" on public.catalogue_blocks;
create policy "Staff manage catalogue blocks" on public.catalogue_blocks for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

create index if not exists catalogue_blocks_lookup_idx
  on public.catalogue_blocks(item_type, item_id, starts_on, ends_on);

-- --------------------------------------------------------- live availability --
--
-- One function answers the question the admin panel actually asks: right now,
-- is this apartment free, booked, or occupied, and at what exact time does that
-- change? Doing it in SQL keeps the list, the calendar and the API honest with
-- each other, and keeps the countdown consistent for every viewer.
--
-- A "live" reservation is a paid booking or a bank-transfer hold that has not
-- expired. Cancelled bookings never block; unpaid holds past their expiry never
-- block.

create or replace function public.catalogue_live_status(
  p_location text default null,
  p_now timestamptz default now()
)
returns table (
  item_type text,
  item_id uuid,
  slug text,
  name text,
  location text,
  catalogue_status text,
  price numeric,
  image_url text,
  capacity integer,
  check_in_time time,
  check_out_time time,
  live_status text,
  available_at timestamptz,
  current_booking_id uuid,
  current_reference text,
  current_guest text,
  current_email text,
  current_starts_at timestamptz,
  current_ends_at timestamptz,
  current_checked_in_at timestamptz,
  next_booking_id uuid,
  next_reference text,
  next_guest text,
  next_starts_at timestamptz,
  next_ends_at timestamptz,
  block_reason text,
  block_ends_on date
)
language sql stable security definer set search_path = '' as $$
with items as (
  select 'stay'::text as item_type, r.id, r.slug, r.name, r.location, r.status,
         r.price_per_night::numeric as price, r.image_url, r.max_guests as capacity,
         r.check_in_time, r.check_out_time, r.active, r.legacy_id
    from public.rooms r
   where p_location is null or r.location = p_location
  union all
  select 'drive'::text, c.id, c.slug, c.name, c.location, c.status,
         c.price_per_day::numeric, c.image_url, c.seats, c.pickup_time, c.return_time,
         c.active, c.legacy_id
    from public.cars c
   where p_location is null or c.location = p_location
),
live as (
  select b.*
    from public.bookings b
   where b.booking_status <> 'cancelled'
     and (
       b.payment_status = 'paid'
       or (
         b.payment_status = 'pending'
         and b.hold_expires_at is not null
         and b.hold_expires_at > p_now
         and coalesce(b.transfer_status, '') <> 'expired'
       )
     )
)
select
  i.item_type,
  i.id,
  i.slug,
  i.name,
  i.location,
  i.status,
  i.price,
  i.image_url,
  i.capacity,
  i.check_in_time,
  i.check_out_time,
  case
    when i.status <> 'published' or i.active is not true then 'inactive'
    when blk.id is not null then 'blocked'
    when cur.id is not null then 'occupied'
    when nxt.id is not null then 'booked'
    else 'available'
  end as live_status,
  case
    when i.status <> 'published' or i.active is not true then null
    when blk.id is not null then ((blk.ends_on + 1) + i.check_in_time) at time zone 'Africa/Lagos'
    when cur.id is not null then cur.ends_at
    else null
  end as available_at,
  cur.id,
  cur.booking_reference,
  cur.guest_name,
  cur.guest_email,
  cur.starts_at,
  cur.ends_at,
  cur.checked_in_at,
  nxt.id,
  nxt.booking_reference,
  nxt.guest_name,
  nxt.starts_at,
  nxt.ends_at,
  blk.reason,
  blk.ends_on
from items i
left join lateral (
  select b.*
    from live b
   where b.item_id in (i.slug, i.id::text, coalesce(i.legacy_id, ''))
     and coalesce(b.starts_at, b.start_date::timestamptz) <= p_now
     and coalesce(b.ends_at, b.end_date::timestamptz) > p_now
   order by coalesce(b.starts_at, b.start_date::timestamptz) desc
   limit 1
) cur on true
left join lateral (
  select b.*
    from live b
   where b.item_id in (i.slug, i.id::text, coalesce(i.legacy_id, ''))
     and coalesce(b.starts_at, b.start_date::timestamptz) > p_now
   order by coalesce(b.starts_at, b.start_date::timestamptz) asc
   limit 1
) nxt on true
left join lateral (
  select bl.*
    from public.catalogue_blocks bl
   where bl.item_type = i.item_type
     and bl.item_id in (coalesce(i.slug, ''), i.id::text)
     and bl.starts_on <= (p_now at time zone 'Africa/Lagos')::date
     and bl.ends_on >= (p_now at time zone 'Africa/Lagos')::date
   order by bl.ends_on desc
   limit 1
) blk on true
order by i.item_type, i.name;
$$;

revoke all on function public.catalogue_live_status(text, timestamptz) from public, anon;
grant execute on function public.catalogue_live_status(text, timestamptz) to authenticated, service_role;

-- The booking RPC learns about drafts, archived items and the minimum stay, so
-- a retired apartment cannot be booked through the legacy path.
create or replace function public.frensic_request_booking(p_apartment_id uuid, p_checkin date, p_checkout date, p_guests integer, p_notes text default '')
returns uuid language plpgsql security definer set search_path = '' as $$
declare r public.rooms%rowtype; booking_id uuid; u uuid := auth.uid(); claims jsonb := auth.jwt(); email text := claims->>'email';
begin
  if u is null or coalesce(email,'') = '' or not exists (select 1 from auth.users where id = u and email_confirmed_at is not null) then
    raise exception 'Sign in with a verified email to continue';
  end if;
  if p_checkin is null or p_checkout is null or p_checkin < (now() at time zone 'Africa/Lagos')::date or p_checkout <= p_checkin or p_checkout - p_checkin > 90 then
    raise exception 'Choose valid dates for a stay of up to 90 nights';
  end if;
  if p_checkout - p_checkin < 1 then
    raise exception 'The shortest stay is one night (24 hours)';
  end if;
  if length(coalesce(p_notes,'')) > 2000 then raise exception 'Notes are too long'; end if;
  perform pg_advisory_xact_lock(hashtextextended(u::text, 0));
  if (select count(*) from public.bookings b where lower(b.guest_email) = lower(email) and b.created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Too many requests. Please try again later';
  end if;
  select * into r from public.rooms where id = p_apartment_id and active = true and status = 'published';
  if not found or r.price_per_night is null or r.price_per_night <= 0 then raise exception 'This apartment is unavailable'; end if;
  if p_checkout - p_checkin < greatest(coalesce(r.min_nights, 1), 1) then
    raise exception 'This apartment requires a minimum stay of % nights', greatest(coalesce(r.min_nights, 1), 1);
  end if;
  if p_guests is null or p_guests < 1 or p_guests > least(coalesce(r.max_guests, 6), 20) then raise exception 'Invalid guest count'; end if;
  insert into public.bookings(booking_type,item_id,item_name,start_date,end_date,guest_name,guest_email,guests_count,special_requests,nights_or_days,unit_price,total_amount,payment_status,booking_status,hold_expires_at)
  values ('stay',coalesce(r.slug, r.id::text),r.name,p_checkin,p_checkout,left(coalesce(nullif(claims->'user_metadata'->>'full_name',''), 'Guest'),200),email,p_guests,coalesce(p_notes,''),p_checkout-p_checkin,r.price_per_night,r.price_per_night * (p_checkout-p_checkin),'pending','pending',now() + interval '20 minutes')
  returning id into booking_id;
  return booking_id;
end $$;
revoke all on function public.frensic_request_booking(uuid,date,date,integer,text) from public, anon;
grant execute on function public.frensic_request_booking(uuid,date,date,integer,text) to authenticated;

-- The admin dashboard's "today" strip needs the same reminder windows the cron
-- sweep uses, exposed as a count so the panel can show "3 reminders queued".
create or replace function public.booking_reminders_due(p_now timestamptz default now())
returns table (
  booking_id uuid,
  reminder_kind text,
  due_at timestamptz,
  guest_email text,
  guest_name text,
  item_name text,
  booking_reference text
)
language sql stable security definer set search_path = '' as $$
  select b.id, 'checkin_24h'::text, b.starts_at, b.guest_email, b.guest_name, b.item_name, b.booking_reference
    from public.bookings b
   where b.booking_status in ('pending', 'confirmed')
     and b.payment_status = 'paid'
     and b.reminder_checkin_24h_sent_at is null
     and b.starts_at > p_now
     and b.starts_at <= p_now + interval '24 hours'
  union all
  select b.id, 'checkin_2h'::text, b.starts_at, b.guest_email, b.guest_name, b.item_name, b.booking_reference
    from public.bookings b
   where b.booking_status in ('pending', 'confirmed')
     and b.payment_status = 'paid'
     and b.reminder_checkin_2h_sent_at is null
     and b.starts_at > p_now
     and b.starts_at <= p_now + interval '2 hours'
  union all
  select b.id, 'checkout'::text, b.ends_at, b.guest_email, b.guest_name, b.item_name, b.booking_reference
    from public.bookings b
   where b.booking_status in ('confirmed', 'checked_in')
     and b.payment_status = 'paid'
     and b.reminder_checkout_sent_at is null
     and b.ends_at <= p_now
     and b.ends_at > p_now - interval '7 days';
$$;

revoke all on function public.booking_reminders_due(timestamptz) from public, anon, authenticated;
grant execute on function public.booking_reminders_due(timestamptz) to service_role;

comment on function public.catalogue_live_status(text, timestamptz) is
  'Per-item live availability: available, booked (with next check-in), occupied (with release time), blocked, inactive.';

commit;
