# Admin: Apartments & Cars Management System — Feature Proposal

> Status: **approved and started.** Royal Haven confirmed as one apartment.
> Shipped so far — see `docs/INVENTORY_AND_REMINDERS.md`:
>
> - Catalogue lifecycle, create/edit forms, duplicate-safe slugs, publish/archive
> - Live availability board with countdown timers for apartments and cars
> - Blackout dates, enforced in the booking engine
> - 24-hour (one night) minimum stay, enforced in four places
> - Reminder engine: guest + super admin + administrators, at 24h, 2h and check-out
> - Allowlisted catalogue API with audit trail; the generic data route now refuses inventory writes
> - Photo upload to the `catalogue-media` bucket via signed URLs (B1–B8)
> - A month calendar per item with drag-to-block and click-to-open-booking (D1)
> - Seasonal rates, service fee, VAT and extras, priced by one shared engine and
>   shown on the public quote (C3–C10)
> - Check-in / check-out on the bookings screen, stamped by the server (D5)
> - Post-stay review requests: a one-click /review link from the daily sweep, one
>   review per stay, and the team emailed the moment a guest answers
>   (`docs/INVENTORY_AND_REMINDERS.md`)
>
> Still open from this list: fleet documents (E2–E5), guests (G) and reporting (H).

---

## 1. Where the system stands today

**Admin panel routes (existing):**

| Route | What it does |
|---|---|
| `/dashboard/admin` | Dashboard: revenue, booking split, monthly volume, recent bookings, 7-day visitors, audit feed |
| `/dashboard/admin/bookings` | Read-only table + a single "Confirm Booking" button. Search, type/status filter, Excel export |
| `/dashboard/admin/messages` | Contact messages |
| `/dashboard/admin/reviews` | Approve / reject / delete reviews |
| `/dashboard/admin/notifications` | Notification log |
| `/dashboard/admin/staff` | Invite staff, role directory |
| `/dashboard/admin/analytics` | Visitor analytics |
| `/dashboard/admin/audit` | Audit trail |
| `/dashboard/admin/change-password` | Admin password form |

**The apartments and cars, in full:** there is **no admin screen for them.** Not a thin one — none.

- Zero references to `entities.Room` or `entities.Car` exist in `src/pages/admin/` or `src/components/admin/`.
- Inventory is created by hand-editing SQL migrations and seed inserts (`20261106190000_security_and_booking_integrity.sql` inserts the whole fleet with `on conflict (slug) do nothing`).
- The API (`api/_lib/routes/data.js`) already accepts admin `create`/`update`/`delete` for `Room` and `Car`, but nothing in the browser ever calls it.
- To change a price, add a photo, or hide a car today: open the Supabase dashboard and write SQL.
- `Book.jsx` hardcodes the chauffeur fee (`30000 * nights`), and `api/_lib/bookings.js` hardcodes it again as `CHAUFFEUR_FEE_PER_DAY`. Two sources of truth, neither editable by you.
- Photos are URLs pasted from `media.base44.com` / `unsplash.com`. The only storage bucket is `payment-receipts`, so you cannot upload a car photo.
- Every apartment and car is exactly **one unit**. There's no count, no unit number, no per-unit status.
- Bookings can only move `pending → confirmed`. No cancel, no check-in/out, no reschedule, no refund record.

**Net effect:** the public site sells a catalogue that only a developer can change. That is the thing to fix.

---

## 2. What "fully functional" should mean

Six capabilities. Anything less and you'll still be calling someone to change a price.

1. **You can create, edit, price, photograph, publish and retire inventory** without touching SQL.
2. **The public site immediately reflects it** — same rows, no seed-file drift, no cached constants.
3. **Availability is visible and controllable** — a calendar, blackout dates, and a booking that can't double-book.
4. **Each asset has a commercial history** — revenue, occupancy, utilisation, next service.
5. **Money is configurable** — fees, taxes, extras, seasonal rates, promo codes, chauffeur rates — not constants in code.
6. **The booking lifecycle is complete** — confirm, cancel with reason, reschedule, check-in, check-out, refund.

---

## 3. Feature list

Priority key: **P1** = core, must ship for the system to be "functional"; **P2** = makes it a real business tool; **P3** = nice to have, later.

### A. Inventory management (apartments + cars)

- [ ] **A1 · P1** — New nav group **"Catalogue"** in the admin sidebar with *Apartments*, *Cars*, *Availability*, and *Extras*.
- [ ] **A2 · P1** — **Apartments list** (`/dashboard/admin/apartments`): photo thumb, name, city, nightly rate, status, bookings count, next free date, occupancy %. Sortable columns.
- [ ] **A3 · P1** — **Cars list** (`/dashboard/admin/cars`): photo thumb, name, style, city, daily rate, status, seats, next free date, utilisation %.
- [ ] **A4 · P1** — **Create / edit apartment** in a sectioned form: *Basics · Pricing · Capacity & layout · Amenities · Media · Availability rules · SEO*.
- [ ] **A5 · P1** — **Create / edit car** in a sectioned form: *Basics · Pricing · Specs · Features · Media · Documents · Availability rules*.
- [ ] **A6 · P1** — **Draft / Published / Archived** lifecycle replacing the boolean `active`. Drafts are invisible on the public site and previewable by you only.
- [ ] **A7 · P1** — **Soft delete + restore.** An item with any booking can never be hard-deleted — it archives instead. Explicit "Delete permanently" only for zero-booking items, behind a typed confirmation.
- [ ] **A8 · P1** — **Duplicate / clone** an apartment or car, including photos. This is how you create the 4th identical unit in 3 seconds.
- [ ] **A9 · P1** — **Drag-and-drop display order** for each city's listing, replacing manual `display_order` numbers.
- [ ] **A10 · P1** — **Featured / homepage toggle** with a visible slot limit per city.
- [ ] **A11 · P1** — **City assignment** with an "All cities" view. (Today `data.js` forces `location: 'abuja'` on every catalogue read, so admin literally cannot list Uyo.)
- [ ] **A12 · P1** — **Search + filter + sort + pagination**: city, status, price range, capacity, availability in a date range. Server-side, not the current 500-row cap.
- [ ] **A13 · P1** — **Slug field**: auto-generated from the name, uniqueness-checked, editable. Changing a slug warns that existing links break.
- [ ] **A14 · P1** — **"View on site"** link per item, plus a **draft preview** (signed, expiring link) so you can check a listing before publishing.
- [ ] **A15 · P1** — **Unsaved-changes guard** on navigation, and optimistic-lock on `updated_at` so two admins can't silently overwrite each other.
- [ ] **A16 · P2** — **Bulk actions**: publish, archive, change city, apply a % price change, export CSV/XLSX.
- [ ] **A17 · P2** — **Catalogue health panel**: items missing photos, missing descriptions, zero bookings in 90 days, suspicious prices, expiring vehicle documents.
- [ ] **A18 · P3** — Version history per item (who changed the price, when, from what to what) rendered from the existing audit log.

### B. Media & photos

- [ ] **B1 · P1** — New Supabase Storage bucket **`catalogue-media`** with RLS (public read for published items, admin write).
- [ ] **B2 · P1** — **Drag-and-drop uploader** with per-file progress, retry, and instant preview.
- [ ] **B3 · P1** — **Cover image picker** + **reorderable gallery** per apartment and per car.
- [ ] **B4 · P1** — **Upload-or-paste-URL toggle**, so the existing external images keep working.
- [ ] **B5 · P1** — Upload validation: MIME whitelist (jpg/png/webp), size ceiling, aspect-ratio guidance warning ("this is 4:3, the site crops 16:9").
- [ ] **B6 · P2** — **Alt text per image** (real accessibility and Google Images value for a luxury rental site).
- [ ] **B7 · P2** — Automatic **thumbnails** (480px) generated on upload so the admin list doesn't pull 4 MB originals.
- [ ] **B8 · P3** — AI-assisted image suggestion/crop (only if you want it; adds cost and a dependency).

### C. Pricing engine

This is the part that turns the admin panel from a CMS into a revenue tool.

- [ ] **C1 · P1** — **Base rate** per apartment (nightly) and car (daily), with the public site quoting from the database — never from constants.
- [ ] **C2 · P1** — **Weekly and monthly rates** with automatic best-price selection for long stays.
- [ ] **C3 · P1** — **Seasonal / date-range rate overrides** per item (e.g. *Dec 20 – Jan 5 = ₦450,000/night*), managed on a small price calendar.
- [ ] **C4 · P1** — **Chauffeur fee per vehicle** (per-day or flat) replacing the two hardcoded `30000`s.
- [ ] **C5 · P1** — **Fees & taxes**: cleaning fee, security deposit, service fee %, VAT 7.5% — each individually on/off and item- or city-level.
- [ ] **C6 · P1** — **Minimum nights / minimum days**, **minimum notice** (can't book 2 hours out), **booking horizon** (max 90/365 days ahead) — per item.
- [ ] **C7 · P2** — **Extras / add-ons catalogue**: airport pickup, extra driver, child seat, late checkout, private chef, celebration package. Each with price + unit (`per booking` / `per night` / `per day`) and applicability (`stay` / `drive` / `both`).
- [ ] **C8 · P2** — **Extras selectable on the public booking page**, appearing as separate line items on the booking and in the admin detail view.
- [ ] **C9 · P2** — **Promo / discount codes**: percent or fixed, date window, max redemptions, minimum spend, restricted to a city or item. Redemption counter and per-booking audit.
- [ ] **C10 · P2** — **Deposit vs balance**: take 30% now, balance on arrival, tracked as two amounts on one booking.
- [ ] **C11 · P3** — Dynamic surge pricing (weekend uplift %), dynamic-length discounts.

### D. Availability & operations

- [ ] **D1 · P1** — **Availability calendar** per apartment and per car: bookings, live holds, and blackouts in one month grid. Click a day to act.
- [ ] **D2 · P1** — **Blackout / block dates** with a reason (maintenance, owner use, off-fleet). New `catalogue_blocks` table respected by the booking engine *and* the public availability badge.
- [ ] **D3 · P1** — **Fleet-wide availability checker**: "who is free in Abuja, 12–15 Jan?" across all apartments or all cars at once.
- [ ] **D4 · P1** — **Status per asset**: apartments `available / occupied / housekeeping / maintenance`; cars `available / on rent / servicing / off fleet`. Editable inline from the list.
- [ ] **D5 · P2** — **Check-in / check-out console**: today's arrivals and departures with a one-click state change and an optional inspection checklist.
- [ ] **D6 · P2** — **Cancel a booking with a reason** (guest request, no-show, payment failed, overbooked) — recorded, logged, and emailed.
- [ ] **D7 · P2** — **Reschedule a booking**: pick new dates, system re-checks availability and repricing, shows the delta before you commit.
- [ ] **D8 · P2** — **Extend / shorten a stay** with the same delta preview.
- [ ] **D9 · P2** — **Internal notes / timeline per booking** (staff-only comments: "guest arriving late", "called about parking").
- [ ] **D10 · P2** — **Refund records**: amount, reason, method, reference, who approved. Not just a status flip.
- [ ] **D11 · P2** — **Receipt review queue**: pending bank transfers grouped for fast approve/reject, with the receipt image inline.
- [ ] **D12 · P3** — Housekeeping task board per apartment (clean / inspect / restock) with assigned staff.

### E. Car-specific depth

- [ ] **E1 · P1** — Vehicle profile fields: **make, model, year, plate number, colour, VIN, fuel type, odometer (km), luggage capacity**.
- [ ] **E2 · P1** — **Documents with expiry dates**: insurance, roadworthiness, registration, tracking device. Dashboard warning at 30 days, red at 7.
- [ ] **E3 · P2** — **Service & maintenance log** per vehicle: date, odometer, vendor, cost, notes, next-due date. Reminders on the dashboard.
- [ ] **E4 · P2** — **Driver roster**: name, phone, licence number, licence expiry, photo, active flag.
- [ ] **E5 · P2** — **Assign a driver to a booking**, with the driver's own conflicts surfaced (a driver can't be on two rentals at once).
- [ ] **E6 · P3** — Fuel / expense log and cost-per-km reporting.
- [ ] **E7 · P3** — Pickup & return location per booking (airport, office, hotel) plus a delivery fee zone.

### F. Apartment-specific depth

- [ ] **F1 · P1** — Unit fields: **address, unit number, floor, bedrooms, bathrooms, beds breakdown (1 king + 2 queens), size, max guests, check-in/out times**.
- [ ] **F2 · P1** — **Amenities as a curated master list with icons** (WiFi, pool, gym, generator, borehole, parking, lift, security, Netflix…) instead of a free-text array. Same list drives the public filters.
- [ ] **F3 · P2** — **Inventory count** — see the decision in §7; this is the one structural question that changes the schema.
- [ ] **F4 · P3** — Per-apartment house rules, cancellation policy, and deposit terms shown on the public listing.

### G. Guests / light CRM

- [ ] **G1 · P1** — **Guests list** auto-derived from bookings: name, email, phone, bookings count, lifetime value, last stay, city.
- [ ] **G2 · P1** — **Guest detail page**: full booking history, spend, notes.
- [ ] **G3 · P2** — Guest flags: **VIP**, **repeat**, **blacklisted** (with a reason, surfaced when their email books again).
- [ ] **G4 · P2** — **Manual booking creation** from admin for phone/walk-in guests, bypassing the public flow but still respecting availability.
- [ ] **G5 · P3** — CSV export of the guest book.

### H. Reporting & dashboard

- [ ] **H1 · P1** — Dashboard rewrite: **occupancy rate per apartment**, **fleet utilisation**, **revenue per asset**, ADR and RevPAR.
- [ ] **H2 · P1** — **"Today" strip**: arrivals, departures, overdue returns, runs starting, holds expiring in the next 2 hours.
- [ ] **H3 · P1** — **Per-asset performance page**: revenue, nights sold, occupancy %, average rate, booking list, 12-month chart.
- [ ] **H4 · P2** — **Date-range reports** with export: revenue by asset / city / month, occupancy, cancellation rate, top guests.
- [ ] **H5 · P2** — **Printable invoice / receipt PDF** for a booking.
- [ ] **H6 · P3** — Payout/reconciliation view (Paystack fees, net revenue, bank transfers awaiting confirmation).

### I. Plumbing required to make all of the above real

None of section A–H works as a façade. These are the prerequisites, and doing them badly is how these systems rot.

- [ ] **I1 · P1** — **Migration** adding the new `rooms` / `cars` columns and the new tables (full list in §4).
- [ ] **I2 · P1** — **Dedicated admin catalogue API routes** (`catalogueCreate`, `catalogueUpdate`, `catalogueDelete`, `catalogueMedia`, `catalogueAvailability`) instead of tunnelling everything through the generic `data` route.
- [ ] **I3 · P1** — **Explicit field allowlists** on every write. Right now `data.js` does `toDb(data)` for Room/Car with **no allowlist**, so any column can be written. That gets locked down.
- [ ] **I4 · P1** — **Audit every catalogue change** with a readable summary ("Apartment: Royal Haven · price ₦250,000 → ₦280,000"). Today `summariseUpdate` only understands Booking and Review.
- [ ] **I5 · P1** — **RLS update**: public reads only published rows; blocks, overrides, extras and active promos readable where needed; nothing else exposed.
- [ ] **I6 · P1** — **Shared pricing module** used by both the public booking flow and the admin quote preview, so the number the guest sees is the number the admin configured.
- [ ] **I7 · P1** — **Kill the seed fallback drift.** `src/lib/constants.js` still ships hardcoded ROOMS/CARS that `useCatalog` falls back to. Once you publish from admin, a stale seed can show an archived item at an old price. Recommend removing the fallback (or gating it to a dev-only flag).
- [ ] **I8 · P1** — **Tests**: extend `tests/database.test.mjs` (migration correctness on pglite), `tests/api-security.test.mjs` (catalogue write permissions, allowlists, staff vs admin), `tests/frontend.test.mjs` (admin screens, pricing math, guards).
- [ ] **I9 · P1** — **Role split**: `staff` can *view* catalogue, edit availability and blackouts; only `admin` can change pricing, publish, or delete. Today both roles are near-identical.
- [ ] **I10 · P2** — **Realtime refresh** so a booking made by a guest appears on your calendar without a page reload.
- [ ] **I11 · P2** — **Server-side pagination/search** for bookings (currently 500 rows in the browser) and guests.
- [ ] **I12 · P2** — Consistent money handling: naira in `numeric(14,2)` end to end, one formatter, no float drift in totals.

---

## 4. Data model changes

**Extend `rooms`:** `status` (draft/published/archived), `slug` (exists), `address`, `unit_number`, `floor`, `bathrooms`, `beds` (jsonb), `check_in_time`, `check_out_time`, `min_nights`, `max_nights`, `notice_hours`, `booking_horizon_days`, `cleaning_fee`, `security_deposit`, `service_fee_pct`, `vat_pct`, `week_rate`, `month_rate`, `units_available` (if F3 is approved), `housekeeping_status`, `seo_title`, `seo_description`, `published_at`, `archived_at`.

**Extend `cars`:** `status`, `make`, `model`, `year`, `plate_number`, `colour`, `vin`, `fuel_type`, `odometer_km`, `luggage_capacity`, `min_days`, `max_days`, `notice_hours`, `delivery_fee`, `chauffeur_fee`, `chauffeur_fee_unit`, `driver_included`, `operational_status`, `weekly_rate`, `monthly_rate`, `seo_title`, `seo_description`, `published_at`, `archived_at`.

**New tables:**

| Table | Purpose |
|---|---|
| `catalogue_blocks` | Blackout dates: `item_type`, `item_id`, `starts_on`, `ends_on`, `reason`, `created_by` |
| `catalogue_rates` | Seasonal overrides: `item_type`, `item_id`, `starts_on`, `ends_on`, `rate`, `label` |
| `catalogue_extras` | Add-ons: `name`, `description`, `price`, `unit`, `applies_to`, `active`, `max_qty` |
| `booking_extras` | Selected extras with price snapshot: `booking_id`, `extra_id`, `name`, `qty`, `unit_price`, `total` |
| `promo_codes` | `code`, `kind`, `value`, `starts_at`, `ends_at`, `max_uses`, `used_count`, `min_amount`, `applies_to`, `active` |
| `promo_redemptions` | `promo_id`, `booking_id`, `amount_discounted` |
| `vehicle_documents` | `car_id`, `doc_type`, `number`, `expires_on`, `file_path` |
| `vehicle_service_logs` | `car_id`, `serviced_on`, `odometer_km`, `cost`, `vendor`, `notes`, `next_due_on` |
| `drivers` | `full_name`, `phone`, `licence_no`, `licence_expires_on`, `photo_url`, `active` |
| `driver_assignments` | `booking_id`, `driver_id`, `fee` |
| `guests` | Materialised per-email profile: `email`, `full_name`, `phone`, `notes`, `vip`, `blacklisted` |
| `guest_notes` | Timestamped notes per guest |
| `booking_notes` | Staff-only timeline entries per booking |
| `refunds` | `booking_id`, `amount`, `reason`, `method`, `reference`, `created_by` |

Plus one storage bucket (`catalogue-media`) and its RLS policies.

---

## 5. Proposed build order

Each phase is independently shippable and leaves the app working.

**Phase 1 — "You can run the catalogue"** *(the core ask)*
I1, I2, I3, I4, I5, I9 → A1–A15, B1–B5, D1, D2, D3 → tests.
*Outcome:* you add an apartment, upload photos, set a price, publish it, and block a weekend. No SQL, no developer. Public site follows immediately.

**Phase 2 — "Complete the booking lifecycle"**
D4–D11, A16 → confirm / cancel / reschedule / check-in / refund, receipt queue, calendar actions. Replaces the single "Confirm Booking" button.

**Phase 3 — "Money is configurable"**
C1–C10 → seasonal rates, weekly/monthly, fees, taxes, extras, promo codes, chauffeur pricing. Requires the public `Book.jsx` to consume the new quote engine (I6) and the seed fallback removed (I7).

**Phase 4 — "Fleet operations"**
E1–E7, F1, F2, F4 → vehicle docs and expiry alerts, service log, drivers, apartment detail depth.

**Phase 5 — "Business intelligence"**
G1–G5, H1–H6 → guests, per-asset performance, reports, invoices.

**My recommendation:** approve **Phase 1 + Phase 2** together as the "fully functional" milestone — that's the point where you can genuinely operate the business from the panel. Phases 3–5 are how it becomes competitive, and they're better reviewed once you've used Phase 1 for a week.

---

## 6. What I will not break

- The public booking flow keeps working at every commit; new pricing is additive and behind the same quote function.
- `bookings` rows and `item_id` slug references are preserved; no destructive migration.
- Existing tests must stay green (`npm run check`), plus new tests for each phase.
- No secrets in the client; all writes continue through `api/` with staff/admin verification.
- No new npm dependencies unless a feature genuinely needs one (image cropping is the only candidate — everything else is covered by what's installed: Radix, react-hook-form, recharts, framer-motion).

---

## 7. Decisions I need from you before I start

1. **One unit, or many?** Is "Royal Haven" *one apartment* (calendar blocks it entirely when booked) or *an apartment type with N identical units* (book 3 of 8 available)? This single answer changes the schema and the availability engine, and it's expensive to change later. My read of your business: **one unit per row, add more rows for more units** — cheaper and clearer. Confirm or overrule.
2. **Who edits what?** Should staff be able to change prices, or only availability? I've proposed admin-only pricing.
3. **Photo hosting.** Upload to Supabase Storage (new bucket, my recommendation), or keep pasting external URLs only?
4. **Phase 1 + 2 together, or Phase 1 first?** I recommend together; say the word if you'd rather see the catalogue screens before I touch the booking lifecycle.
5. **Uyo inventory.** Do you have real Uyo apartments/cars and prices to enter, or should I build the screens and leave the city empty for now?

---

## 8. If you say "go" today

I will build **Phase 1**: the migration, the catalogue API with allowlists and audit, the `catalogue-media` bucket, and the four admin screens (Apartments list + form, Cars list + form, Availability calendar, Extras), wired to the public site — with tests, and `npm run check` green.

Rough size: **~15–20 new files**, **1 migration**, **5 API routes**, **3 new admin nav entries**, **~2,500–3,500 lines**. It's the largest single change to this repo so far, which is why I'd rather you approve the scope than discover it mid-build.
