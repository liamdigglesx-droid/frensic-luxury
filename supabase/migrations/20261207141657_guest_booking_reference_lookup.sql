-- Applied to the shared project as 20261207141657_guest_booking_reference_lookup.
--
-- Guests can retrieve a reservation with its reference plus the booking email,
-- which does not depend on Supabase Auth email delivery. The reference is a
-- short, random, human-readable code that staff can also quote over the phone.

create or replace function public.generate_booking_reference()
returns text language sql volatile set search_path = '' as $$
  select 'FL-' || upper(substr(md5(gen_random_uuid()::text), 1, 8));
$$;

alter table public.bookings add column if not exists booking_reference text;

-- Backfill existing rows deterministically from the primary key so every
-- historical reservation becomes reachable. md5 keeps each value unique.
update public.bookings
   set booking_reference = 'FL-' || upper(substr(md5(id::text), 1, 8))
 where booking_reference is null;

alter table public.bookings
  alter column booking_reference set default public.generate_booking_reference();

alter table public.bookings
  alter column booking_reference set not null;

create unique index if not exists bookings_booking_reference_key
  on public.bookings (booking_reference);

comment on column public.bookings.booking_reference is
  'Guest-facing lookup code. Shareable; never replaces payment_reference.';
