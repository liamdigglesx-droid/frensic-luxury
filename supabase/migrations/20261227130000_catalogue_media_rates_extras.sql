-- Photography, seasonal rates, add-ons and a stored price breakdown.
--
-- Three gaps this closes:
--
--   1. Listings could only point at an image hosted somewhere else. There was
--      no way to upload a photograph of the apartment you own.
--   2. Every night of the year cost the same. Christmas was priced like a
--      Tuesday, and the office had to edit the base rate and remember to put it
--      back.
--   3. Extras (airport pickup, late checkout, a chef) could not be sold, and the
--      guest never saw how the total was built.
--
-- The rates are deliberately a list of date ranges rather than a rate calendar:
-- a row is "these nights cost this much, for this reason", which is what an
-- operator actually knows when they set it.

begin;

-- --------------------------------------------------------------- photography --

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'catalogue-media',
  'catalogue-media',
  true,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- A public bucket still needs explicit policies for the dashboard to write.
drop policy if exists "Public reads catalogue media" on storage.objects;
create policy "Public reads catalogue media" on storage.objects for select to anon, authenticated
  using (bucket_id = 'catalogue-media');

drop policy if exists "Staff upload catalogue media" on storage.objects;
create policy "Staff upload catalogue media" on storage.objects for insert to authenticated
  with check (bucket_id = 'catalogue-media' and public.is_staff());

drop policy if exists "Staff update catalogue media" on storage.objects;
create policy "Staff update catalogue media" on storage.objects for update to authenticated
  using (bucket_id = 'catalogue-media' and public.is_staff())
  with check (bucket_id = 'catalogue-media' and public.is_staff());

drop policy if exists "Admins delete catalogue media" on storage.objects;
create policy "Admins delete catalogue media" on storage.objects for delete to authenticated
  using (bucket_id = 'catalogue-media' and public.is_admin());

-- ---------------------------------------------------------------- the money --

alter table public.rooms
  add column if not exists service_fee_pct numeric(5, 2) not null default 0,
  add column if not exists vat_pct numeric(5, 2) not null default 0;

alter table public.cars
  add column if not exists service_fee_pct numeric(5, 2) not null default 0,
  add column if not exists vat_pct numeric(5, 2) not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'rooms_service_fee_pct_check') then
    alter table public.rooms add constraint rooms_service_fee_pct_check
      check (service_fee_pct >= 0 and service_fee_pct <= 100);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'rooms_vat_pct_check') then
    alter table public.rooms add constraint rooms_vat_pct_check
      check (vat_pct >= 0 and vat_pct <= 100);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'cars_service_fee_pct_check') then
    alter table public.cars add constraint cars_service_fee_pct_check
      check (service_fee_pct >= 0 and service_fee_pct <= 100);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'cars_vat_pct_check') then
    alter table public.cars add constraint cars_vat_pct_check
      check (vat_pct >= 0 and vat_pct <= 100);
  end if;
end $$;

-- Seasonal rates. `item_id` matches the same identity the booking uses: the
-- canonical slug, falling back to the row id for anything unslugged.
create table if not exists public.catalogue_rates (
  id uuid primary key default gen_random_uuid(),
  item_type text not null check (item_type in ('stay', 'drive')),
  item_id text not null,
  starts_on date not null,
  ends_on date not null,
  rate numeric(14, 2) not null check (rate > 0),
  label text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on >= starts_on)
);

alter table public.catalogue_rates enable row level security;
drop policy if exists "Admins manage catalogue rates" on public.catalogue_rates;
create policy "Admins manage catalogue rates" on public.catalogue_rates for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create index if not exists catalogue_rates_lookup_idx
  on public.catalogue_rates(item_type, item_id, starts_on, ends_on);

drop trigger if exists catalogue_rates_set_updated_at on public.catalogue_rates;
create trigger catalogue_rates_set_updated_at before update on public.catalogue_rates
  for each row execute function public.set_updated_at();

-- Add-ons. Global catalogue, so one "Airport pickup" price is kept in one place.
create table if not exists public.catalogue_extras (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  price numeric(14, 2) not null default 0 check (price >= 0),
  unit text not null default 'per_booking' check (unit in ('per_booking', 'per_night', 'per_day')),
  applies_to text not null default 'both' check (applies_to in ('stay', 'drive', 'both')),
  max_qty integer not null default 1 check (max_qty between 1 and 20),
  active boolean not null default true,
  display_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.catalogue_extras enable row level security;
drop policy if exists "Public reads active extras" on public.catalogue_extras;
create policy "Public reads active extras" on public.catalogue_extras for select to anon, authenticated
  using (active = true);
drop policy if exists "Admins manage catalogue extras" on public.catalogue_extras;
create policy "Admins manage catalogue extras" on public.catalogue_extras for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop trigger if exists catalogue_extras_set_updated_at on public.catalogue_extras;
create trigger catalogue_extras_set_updated_at before update on public.catalogue_extras
  for each row execute function public.set_updated_at();

-- What was actually sold, with the price at the time of sale. A later change to
-- an extra must never rewrite the total on an old booking.
create table if not exists public.booking_extras (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  extra_id uuid,
  name text not null,
  unit text not null default 'per_booking',
  qty integer not null default 1 check (qty >= 1),
  unit_price numeric(14, 2) not null default 0,
  total numeric(14, 2) not null default 0,
  created_at timestamptz not null default now()
);

alter table public.booking_extras enable row level security;
drop policy if exists "Staff read booking extras" on public.booking_extras;
create policy "Staff read booking extras" on public.booking_extras for select to authenticated
  using (public.is_staff());
drop policy if exists "Guests read own booking extras" on public.booking_extras;
create policy "Guests read own booking extras" on public.booking_extras for select to authenticated
  using (exists (
    select 1 from public.bookings b
    where b.id = booking_extras.booking_id and lower(b.guest_email) = lower(auth.jwt() ->> 'email')
  ));

create index if not exists booking_extras_booking_idx on public.booking_extras(booking_id);

-- How the total was reached, kept on the booking so a receipt can explain it.
alter table public.bookings add column if not exists price_breakdown jsonb;

comment on column public.catalogue_rates.rate is
  'Nightly (stay) or daily (drive) rate for every night in the range.';
comment on column public.bookings.price_breakdown is
  'The line items behind total_amount at the moment of booking.';

commit;
