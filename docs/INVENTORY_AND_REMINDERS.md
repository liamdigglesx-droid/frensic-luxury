# Inventory, live availability and reminders

This is the operator's guide to the apartments/cars management system and the
booking reminder engine. It documents what ships, how to turn it on, and how the
timer is derived.

---

## What an operator can now do without SQL

| Screen | Route | What it does |
|---|---|---|
| Apartments | `/dashboard/admin/apartments` | Live board: available / booked / unavailable / blocked, with a ticking countdown, the guest, the reference and the booking window. Create, edit, block dates, publish, archive. |
| Cars | `/dashboard/admin/cars` | The same board for the fleet, plus plate, make/model, odometer, insurance and service dates. |
| Dashboard | `/dashboard/admin` | New **Reminders** panel: how many messages are due, what they are, and a "Send now" button. |

Both boards share one component, one status engine and one form. Royal Haven is
one apartment: one row in `rooms` is one bookable unit. A second identical unit
is a second row.

### Lifecycle

`status` is `draft` → `published` → `archived`. The public site reads a row only
when `active = true AND status = 'published'`, so archiving removes a listing
immediately without deleting its history. An item with any reservation can be
archived but never deleted.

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

Three moments, sent to the **guest**, the **super admin** and every
**administrator** on the staff roster:

| Kind | Fires | Subject (guest) |
|---|---|---|
| `checkin_24h` | Arrival within 24 hours | Your stay at … starts tomorrow |
| `checkin_2h` | Arrival within 2 hours | Check-in opens in 2 hours |
| `checkout` | Check-out time has passed | Check-out today |

Each kind has its own `…_sent_at` column on the booking, so a sweep can run as
often as you like without sending the same email twice. The checkout sweep also
marks the booking `completed` and records `checked_out_at`, which is what stops
an apartment's "Unavailable" countdown running past its own end.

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

   `20261227120000_inventory_management_and_reminders.sql` adds the columns,
   the booking window trigger, the blackout table, the live-status function and
   the reminder queue. It is safe to re-run.

2. **Set the environment variables** (see `.env.example`):

   ```
   SUPER_ADMIN_EMAIL=...
   ADMIN_NOTIFICATION_EMAILS=...   # optional, comma separated
   CRON_SECRET=...                 # long random string
   ```

   Reminders need the existing `SMTP_*` settings. Without them the sweep returns
   `503 email_unconfigured` rather than pretending to send.

3. **Deploy**, then open `/dashboard/admin/apartments`.

---

## API surface

| Route | Access | Purpose |
|---|---|---|
| `catalogueStatus` | staff | Live board: every apartment and car with its state, countdown target and upcoming blocks |
| `saveCatalogue` | admin for pricing/publishing/deleting, staff for blocks | Create, edit, publish, archive, delete, block, unblock, housekeeping |
| `sendBookingReminders` | cron secret or admin | Sweep the reminder queue; `{ dryRun: true }` reports what would go out |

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
- Every catalogue change is written to the audit log with a readable summary.

---

## Next

Documented in `docs/ADMIN_INVENTORY_MANAGEMENT_PLAN.md`. The highest-value
follow-ups from here:

1. Photo upload to a `catalogue-media` bucket (today the forms take URLs).
2. A month calendar per item, with drag-to-block and click-to-open-booking.
3. Seasonal rates, fees and extras on the public quote.
4. Check-in / check-out buttons on the bookings screen (the columns exist and
   the reminders already use them).
