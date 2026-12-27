-- A booking the office writes itself: a walk-in, a phone call, a guest the owner
-- is comping. It is not a Paystack payment and it is not a bank transfer, so it
-- needs its own payment method rather than being mislabelled as one of those.
--
-- The reports and the booking screen read this column, so the label has to be
-- honest: "office" means staff recorded it, and nothing was collected online.

begin;

alter table public.bookings drop constraint if exists bookings_payment_method_check;
alter table public.bookings
  add constraint bookings_payment_method_check
  check (payment_method is null or payment_method in ('paystack', 'bank_transfer', 'call_to_book', 'office'));

comment on column public.bookings.payment_method is
  'How the booking was taken: paystack (card), bank_transfer, call_to_book (car rentals) or office (recorded by staff).';

commit;
