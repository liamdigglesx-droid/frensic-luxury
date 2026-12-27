# Inventory, live availability and reminders

This is the operator's guide to the apartments/cars management system: the live
board, the photographs, the month calendar, seasonal pricing, extras, the
counter handover and the booking reminder engine. It documents what ships, how to
turn it on, and how the timer and the price are derived.

---

## What an operator can now do without SQL

| Screen | Route | What it does |
|---|---|---|
| Apartments | `/dashboard/admin/apartments` | Live board: available / booked / unavailable / blocked, with a ticking countdown, the guest, the reference and the booking window. Create, edit, block dates, publish, archive. |
| Cars | `/dashboard/admin/cars` | The same board for the fleet, plus plate, make/model, odometer, insurance and service dates. |
| Reviews | `/dashboard/admin/reviews` | Approve, reject or delete a review. Reviews that came from a stay are marked **Verified stay** with the apartment's name. |
| Extras | `/dashboard/admin/extras` | Add-ons sold with a booking (airport pickup, late checkout, child seat): price, whether it is charged per booking / per night / per day, who it applies to, how many, and whether it is on offer. |
| Bookings | `/dashboard/admin/bookings` | Search and filter, confirm, **check in**, **check out**. The handover times are stamped by the server. |
| Dashboard | `/dashboard/admin` | New **Reminders** panel: how many messages are due, what they are, and a "Send now" button. |

Every card on the apartments and cars boards carries four actions: **Edit**,
**calendar** (month view), **rates** (seasonal pricing) and **block dates**.

Both boards share one component, one status engine and one form. Royal Haven is
one apartment: one row in `rooms` is one bookable unit. A second identical unit
is a second row.

### Lifecycle

`status` is `draft` → `published` → `archived`. The public site reads a row only
when `active = true AND status = 'published'`, so archiving removes a listing
immediately without deleting its history. An item with any reservation can be
archived but never deleted.

### Photographs

A listing takes real photographs, not URLs. In the edit form, drag images onto
the uploader or click to choose — JPEG, PNG, WebP or AVIF, up to 10MB each.

- The browser asks the API for a one-use signed upload URL, PUTs the file
  straight to the `catalogue-media` bucket and puts the resulting public URL on
  the listing. The browser never holds a service key.
- The first photograph becomes the cover; each image can be made the cover,
  reordered or removed. Nothing is written to the listing until you press save.
- Save the listing before uploading: a new listing has no id yet, so the
  uploader tells you to save first. The URL fields stay underneath as a fallback
  for pasting an existing image.

### The month calendar

The calendar icon on any card opens one month for that item.

- Gold = a confirmed reservation, outlined gold = a pending hold, slate =
  a blackout. Today is marked with a dot.
- Hover a reservation to see the guest, the dates, the amount and the reference,
  and jump to the booking.
- **Drag across free days** to block them: the block dialog opens with both
  dates filled in, so you still record a reason. Days that are already booked are
  counted in the bar above and never blocked silently.
- The calendar reads one or two months at a time, straight from the bookings
  table, so it cannot drift from the board.

### Seasonal rates, fees and extras

The rates icon opens the rate card for one item.

- A rate row is a date range plus a nightly rate and a reason ("Christmas week").
  A seasonal row always wins over the base rate; when two overlap, **the later
  start wins**, so a narrow holiday week beats a broad month without any ordering
  rules to remember.
- Service fee % and VAT % live on the item, in the pricing section of the edit
  form. The order is fixed: nightly + cleaning/delivery + chauffeur + extras =
  subtotal; service fee on the subtotal; VAT on the subtotal *and* the service
  fee.
- Extras are managed once, on `/dashboard/admin/extras`, and offered to guests on
  the booking page. Prices always come from the catalogue, never from the
  request, and the quantity is capped at the extra's own maximum. Retiring an
  extra hides it from the site without touching bookings that already include it.
- Every amount is computed in kobo and rounded once, so the figure a guest sees,
  the figure Paystack is asked for, and the figure recorded on the booking are
  the same number. The booking keeps its own copy of the breakdown
  (`bookings.price_breakdown`) and of each extra sold (`booking_extras`).

### Check-in and check-out

On the bookings screen, a confirmed booking shows **Check in**; once checked in
it shows **Check out**. Both ask before acting.

- The server stamps `checked_in_at` / `checked_out_at`; the browser cannot send
  them, and the first stamp is never overwritten.
- Checking out completes the booking, which releases the apartment on the board.
- Cancelling a booking releases any payment hold at the same time.

---

## How the timer works

A booking is a window, not a pair of dates:

```
starts_at = start_date + rooms.check_in_time   (default 14:00, Africa/Lagos)
ends_at   = end_date   + rooms.check_out_time  (default 11:00, Africa/Lagos)
```

Both are stamped by a database trigger, so the browser cannot choose them. Cars
use `pickup_time` / `return_time` instead (default 09:00).

`public.catalogue_live_status()` then answers, per item:

| State | Meaning | Countdown target | Shown as |
|---|---|---|---|
| `available` | No future reservation | — | Available |
| `booked` | A reservation exists; the guest has not arrived | `starts_at` | **Booked**, with date and time |
| `occupied` | `starts_at <= now < ends_at` | `ends_at` | **Unavailable**, counting to the moment it frees up |
| `blocked` | A blackout covers today | end of the block | Blocked, with the reason |
| `inactive` | Draft or archived | — | Draft / Archived |

Only a **paid** booking, or a bank-transfer **hold that has not expired**, can
make an item booked or occupied. Cancelled bookings and expired holds never do.

The server sends its own timestamp with every board response; the browser only
does arithmetic between that anchor and "now". Two admins therefore see the same
countdown, and a laptop with a skewed clock cannot invent a different state.

### The minimum stay

One night — the 24-hour billing block — is the smallest bookable period. This is
enforced in four places: a database check constraint, the legacy booking RPC, the
API quote (`api/_lib/bookings.js`) and the public booking form. An apartment can
require more (`min_nights`), never less.

Note that a 14:00 → 11:00 night is 21 clock hours: the *night* is the 24-hour
unit that is billed and reported, and the clock times are when the apartment
changes hands.

---

## Reminders

Four moments. The three arrivals and departures go to the **guest**, the
**super admin** and every **administrator** on the staff roster:

| Kind | Fires | Subject (guest) | Who gets it |
|---|---|---|---|
| `checkin_24h` | Arrival within 24 hours | Your stay at … starts tomorrow | guest + team |
| `checkin_2h` | Arrival within 2 hours | Check-in opens in 2 hours | guest + team |
| `checkout` | Check-out time has passed | Check-out today | guest + team |
| `review` | 30 hours to 21 days after check-out | How was your stay at …? | guest only |

Each kind has its own `…_sent_at` column on the booking, so a sweep can run as
often as you like without sending the same email twice. The checkout sweep also
marks the booking `completed` and records `checked_out_at`, which is what stops
an apartment's "Unavailable" countdown running past its own end.

### Review requests, and what the guest does with them

The morning after a guest checks out, the same sweep emails them one question:
*how was your stay?* The email carries a single gold **Rate your stay** button.
A stay is only asked about once, and only when it was paid for, is not cancelled,
has not already been answered, and ended between thirty hours and three weeks
ago. Thirty hours is deliberate: the sweep has already sent "check-out is today"
on its first pass after departure, and a guest should not get both in one
morning.

- The link (`/review?b=<booking>&t=<token>`) needs no account and no location:
  the guest opens it on their phone and is done in under a minute.
- The token is 32 random bytes. Only its SHA-256 is stored on the booking, so the
  link cannot be guessed from a booking reference and the database never holds
  the secret that is sitting in someone's inbox.
- One review per stay, enforced by a unique index — a forwarded link or a double
  tap is answered with "we already have your review".
- The guest's answer is saved as `pending`, attached to the booking, and the
  **super admin and every administrator are emailed immediately** with the
  rating, the headline, the text and the booking reference. A one-star review
  that sits unseen for a week is worse than no review at all.
- Nothing is published until someone approves it on
  `/dashboard/admin/reviews`, where reviews that came from a stay are marked
  **Verified stay** with the apartment's name.

The Review panel on the dashboard lists outstanding review requests alongside the
arrival and departure reminders, and **Send now** runs all four queues by hand.

### Who is "super admin"?

The single account behind the `/admin` password (`admin_credentials`) is the
super admin, and `SUPER_ADMIN_EMAIL` points at its inbox. Registered
`profiles.role = 'admin'` users are administrators and are read from the
database. `ADMIN_NOTIFICATION_EMAILS` covers anyone without an account.

### Scheduling

`vercel.json` registers a **daily** sweep at 06:00 UTC (07:00 Lagos). Vercel's
Hobby plan does not allow hourly crons; a daily run still delivers every
reminder whose window has been entered, which is why the windows are ranges, not
exact instants.

For tighter timing — and a real 2-hour nudge — call the route hourly from any
scheduler:

```bash
curl -X POST https://YOUR-DOMAIN/api/sendBookingReminders \
  -H "x-reminder-secret: $CRON_SECRET"
```

Vercel Cron sends `Authorization: Bearer $CRON_SECRET` automatically once that
variable is set. Without a secret, only administrators can trigger the sweep by
hand, from the dashboard.

---

## Turning it on

1. **Apply the migration** (required before deploying this code):

   ```bash
   npm run supabase:migrate
   ```

   Two migrations must be applied, in order:

   - `20261227120000_inventory_management_and_reminders.sql` adds the columns,
     the booking window trigger, the blackout table, the live-status function and
     the reminder queue.
   - `20261227130000_catalogue_media_rates_extras.sql` adds the
     `catalogue-media` bucket with its storage policies, the service-fee and VAT
     columns, `catalogue_rates`, `catalogue_extras`, `booking_extras` and
     `bookings.price_breakdown`.
   - `20261227140000_guest_review_requests.sql` adds the review-request trail
     (`reminder_review_sent_at`, `review_token_hash`), links a review to the stay
     it came from (`reviews.booking_id`), and the
     `booking_review_requests_due()` queue.

   All three are safe to re-run. They have been applied to the production
   project (`jhgaoemlwjradmufigyh`) and recorded in
   `supabase_migrations.schema_migrations`.

2. **Set the environment variables** (see `.env.example`):

   ```
   SUPER_ADMIN_EMAIL=...
   ADMIN_NOTIFICATION_EMAILS=...   # optional, comma separated
   CRON_SECRET=...                 # long random string
   ```

   Reminders need the existing `SMTP_*` settings. Without them the sweep returns
   `503 email_unconfigured` rather than pretending to send.

   **Review links need `APP_URL`** — it is the address the button points at. If
   it is missing the code falls back to Vercel's own
   `VERCEL_PROJECT_PRODUCTION_URL`; if neither resolves, the review request is
   counted as failed and retried next sweep rather than emailed with a dead
   button.

3. **Deploy**, then open `/dashboard/admin/apartments`.

---

## API surface

| Route | Access | Purpose |
|---|---|---|
| `catalogueStatus` | staff | Live board: every apartment and car with its state, countdown target, upcoming blocks and the current rate card |
| `catalogueCalendar` | staff | One item's month: its reservations and blackouts, up to 62 days |
| `catalogueMedia` | staff | A signed upload URL for one photograph on one listing |
| `quoteBooking` | public | The priced quote for a set of dates, plus the extras on offer; rate-limited |
| `saveCatalogue` | admin for pricing, rates, extras, publishing and deleting; staff for blocks | Create, edit, publish, archive, delete, block, unblock, housekeeping, rate, deleteRate, extra, deleteExtra, extras |
| `sendBookingReminders` | cron secret or admin | Sweep all four queues; `{ dryRun: true }` reports what would go out, `{ kinds: ['review'] }` narrows it |
| `submitStayReview` | public, bearer of the emailed token | Save a post-stay review as `pending` and email the team |

Every write goes through an explicit field allowlist (`api/_lib/catalogue.js`).
The generic `data` route now refuses inventory writes outright, so there is no
second path that skips validation.

---

## Rules the system now enforces

- An apartment with reservations is archived, never deleted.
- Drafts and archived items are invisible to the public, including through the
  booking endpoint and the legacy RPC.
- A blackout date range cannot be booked through the public flow or the admin
  RPC, and shows as `blocked` on the board.
- The chauffeur fee is read from the vehicle (`chauffeur_fee`), on both the
  admin board and the public booking total. The old hardcoded ₦30,000 is only a
  fallback for vehicles that have no configured fee.
- A photograph can only be uploaded for a listing that is already saved, only in
  a real image format, and only up to 10MB.
- A guest is never charged a figure the server did not compute: the booking
  endpoint reprices the dates itself and ignores the amount in the request.
- Check-in and check-out times are server stamps; the browser cannot supply or
  backdate them.
- A review link is a capability: a wrong or stale token gets the same refusal as
  a booking that was never asked, and a stay that has not ended cannot be
  reviewed yet.
- One stay, one review; the guest's name and words are published, their email and
  dates are not.
- Every catalogue change, rate change and extra change is written to the audit
  log with a readable summary.

---

## Next

Documented in `docs/ADMIN_INVENTORY_MANAGEMENT_PLAN.md`. The highest-value
follow-ups from here:

1. Fleet documents (insurance, roadworthiness, service) with expiry warnings.
2. A guest record: repeat bookings, notes, and a per-guest history.
3. Reporting: occupancy and revenue per item, not just per month.
4. Handover emails at check-in and check-out (the stamps exist today; the
   notification templates do not).
5. A photography gallery on the public listing that uses every uploaded image,
   not just the cover.
6. A weekly digest of guest ratings, and an average-rating figure per apartment
   on the board.
