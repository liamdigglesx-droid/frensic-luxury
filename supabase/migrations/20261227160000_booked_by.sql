-- Who took the booking.
--
-- The client is the guest (guest_name, guest_email, guest_phone). This is the
-- member of staff behind the desk, on the phone or on WhatsApp who wrote the
-- booking down. A website booking has nobody here; an office booking does, and
-- that is the detail an owner needs months later when a walk-in asks who
-- promised them what, or when two people take money for the same room.
alter table public.bookings
  add column if not exists booked_by_name text,
  add column if not exists booked_by_email text,
  add column if not exists booked_by_id uuid references public.profiles(id) on delete set null,
  add column if not exists booked_by_role text;

comment on column public.bookings.booked_by_name is 'Person who took the booking (front desk / admin). The client is in guest_name.';
comment on column public.bookings.booked_by_email is 'Staff email that took the booking, when a staff account was signed in.';
comment on column public.bookings.booked_by_role is 'How the booking was taken: admin, staff, or guest (the website).';
