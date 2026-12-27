-- Ask every guest how their stay was, and attach the answer to the stay it came
-- from.
--
-- The request goes out from the same daily sweep that already sends the arrival
-- and departure reminders, so there is one scheduler and one place that can be
-- re-run by hand. A reply arrives through a one-click link carrying a random
-- token; only the hash of that token is stored, so the link cannot be guessed
-- and the database never holds the secret that is sitting in someone's inbox.

begin;

alter table public.bookings add column if not exists reminder_review_sent_at timestamptz;
alter table public.bookings add column if not exists review_token_hash text;

alter table public.reviews add column if not exists booking_id uuid references public.bookings(id) on delete set null;

-- One review per stay. A guest who clicks the link twice, or forwards it to a
-- friend, cannot leave two reviews for the same booking.
create unique index if not exists reviews_booking_id_key on public.reviews (booking_id) where booking_id is not null;

create index if not exists bookings_review_due_idx on public.bookings (ends_at) where reminder_review_sent_at is null;

comment on column public.bookings.reminder_review_sent_at is
  'When the post-stay review request was emailed. Null means the guest has not been asked yet.';
comment on column public.bookings.review_token_hash is
  'SHA-256 of the review token in the last request email. The token itself is never stored.';
comment on column public.reviews.booking_id is
  'The stay this review came from, when the guest was asked by email. Null for reviews written on the site.';

-- A stay is worth asking about once the guest has actually left. Thirty hours,
-- not six, because the daily sweep already emails "check-out is today" on the
-- first pass after departure: asking the same guest the same question in the
-- same sweep reads like a machine. With a 07:00 sweep, thirty hours means the
-- review request lands the morning after that departure email, and three weeks
-- is the point past which the question stops being useful. Unpaid, cancelled and
-- already-answered stays are never queued.
create or replace function public.booking_review_requests_due(p_now timestamptz default now())
returns table (
  booking_id uuid,
  due_at timestamptz,
  guest_email text,
  guest_name text,
  item_name text,
  booking_reference text
)
language sql stable security definer set search_path = '' as $$
  select b.id, b.ends_at, b.guest_email, b.guest_name, b.item_name, b.booking_reference
    from public.bookings b
   where b.payment_status = 'paid'
     and b.booking_status <> 'cancelled'
     and b.guest_email is not null
     and b.ends_at is not null
     and b.reminder_review_sent_at is null
     and b.ends_at <= p_now - interval '30 hours'
     and b.ends_at > p_now - interval '21 days'
     and not exists (
       select 1 from public.reviews r where r.booking_id = b.id
     )
   order by b.ends_at;
$$;

revoke all on function public.booking_review_requests_due(timestamptz) from public, anon, authenticated;
grant execute on function public.booking_review_requests_due(timestamptz) to service_role;

comment on function public.booking_review_requests_due(timestamptz) is
  'Paid stays that ended between 30 hours and 21 days ago and have not been asked for a review yet.';

commit;
