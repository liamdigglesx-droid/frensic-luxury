# Vercel + Supabase setup

## 1. Supabase credentials

In Supabase Dashboard → Project Settings → API, copy:

| Value | Variable | Exposure |
|---|---|---|
| Project URL | `VITE_SUPABASE_URL` and `SUPABASE_URL` | public / server |
| anon/publishable key | `VITE_SUPABASE_PUBLISHABLE_KEY` | public browser |
| service_role/secret key | `SUPABASE_SERVICE_ROLE_KEY` or `SUPABASE_SECRET_KEY` | **server only** |

Never create `VITE_SUPABASE_SERVICE_ROLE_KEY`. Anything prefixed with `VITE_` is bundled into browser JavaScript.

## 2. Vercel environment variables

Project Settings → Environment Variables. Add for Production and Preview (and Development if using `vercel dev`):

Public:

```text
VITE_SUPABASE_URL=https://YOUR-PROJECT-ID.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=...
VITE_PAYSTACK_PUBLIC_KEY=pk_live_... or pk_test_...
```

Server-only (mark sensitive where available):

```text
SUPABASE_URL=https://YOUR-PROJECT-ID.supabase.co
SUPABASE_SERVICE_ROLE_KEY=...
# Supported alternative instead of SUPABASE_SERVICE_ROLE_KEY:
# SUPABASE_SECRET_KEY=...
PAYSTACK_SECRET_KEY=sk_live_... or sk_test_...
APP_URL=https://YOUR-PRODUCTION-DOMAIN
ADMIN_USERNAME=admin
ADMIN_PASSWORD=long-random-password
SMTP_HOST=mail.YOUR-PRODUCTION-DOMAIN
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=info@YOUR-PRODUCTION-DOMAIN
SMTP_PASS=...
EMAIL_FROM=info@YOUR-PRODUCTION-DOMAIN   # defaults to SMTP_USER
EMAIL_REPLY_TO=frensicluxuryapartment@gmail.com   # defaults to the business inbox
GOOGLE_CLIENT_ID=...       # Calendar only; email no longer uses Google OAuth
GOOGLE_CLIENT_SECRET=...
GOOGLE_REFRESH_TOKEN=...
SLACK_BOT_TOKEN=...        # optional
SLACK_CHANNEL_ID=...       # optional
```

Redeploy after changing environment variables. Preview deployments need their own public Supabase URL/key and server-side Supabase/Paystack values; production-only variables are not inherited by previews.

The API uses one serverless entry (`api/index.js`) and a Vercel rewrite to preserve `/api/<action>` URLs. This keeps the deployment within the Hobby plan function limit. The webhook still receives raw bytes for signature verification; other actions receive bounded parsed JSON.

## 3. Database migrations

From a linked Supabase CLI:

```bash
supabase link --project-ref YOUR_PROJECT_REF
supabase db push --include-all
```

Or run the manual **Deploy Supabase Migrations** GitHub workflow with repository secrets:

- `SUPABASE_ACCESS_TOKEN`
- `SUPABASE_DB_PASSWORD`
- `SUPABASE_PROJECT_REF`

Apply all five migrations in filename order to a fresh environment. Migration `20261106175315_frensic_existing_platform_requests.sql` was recovered from the connected project and is already recorded there. The new `20261106190000_security_and_booking_integrity.sql` adds the security/integrity objects required by the current API, preserves existing catalog values, and normalizes legacy reservation ids. It has already been applied to the user-approved shared project; do not rerun it there. Rehearse future schema changes on an isolated database before applying them to shared data.

## 4. Supabase Auth

Authentication → URL Configuration:

- Site URL: `https://YOUR-PRODUCTION-DOMAIN`
- Redirect URLs:
  - `https://YOUR-PRODUCTION-DOMAIN/login`
  - `https://YOUR-PRODUCTION-DOMAIN/reset-password`
  - `https://YOUR-PRODUCTION-DOMAIN/my-bookings`

Enable the email provider and any OAuth providers you intend to use. Guest booking lookup uses email OTP; password reset uses Supabase recovery links.

For guest OTP delivery, configure custom SMTP under Authentication → Emails. The built-in Supabase sender is restricted to project/team addresses and is not suitable for arbitrary guests. After SMTP is working, review Authentication → Rate Limits; the current shared project still reports the built-in limit of 2 emails/hour.

This project's mail is hosted on Whogohost cPanel, so the same mailbox serves both senders:

```text
Host:     mail.YOUR-PRODUCTION-DOMAIN   (resolves to the cPanel server)
Port:     465 (implicit TLS) — use 587/STARTTLS if 465 is refused
Username: the full mailbox address
From:     must equal the authenticated mailbox
```

Use the same values for the Supabase SMTP form and for the `SMTP_*` server variables above. Publish DKIM in **cPanel → Email Deliverability** and add a `_dmarc` TXT record (`p=none` to start); the domain already publishes SPF covering the cPanel host, so SPF needs no change.

The My Bookings form accepts 6–10 digits, so the shared project's current eight-digit OTP length is supported. You may keep that length or choose six digits in the dashboard; no length change is required for the form. Include `{{ .Token }}` in both the **Magic Link** and **Confirm signup** templates. A first-time lookup with email confirmation enabled can send the Confirm signup template, so updating only Magic Link is insufficient.

Branded templates that include the site logo and the verification code are prepared in this repository. Paste each file's full contents into the matching Supabase template:

| File | Supabase template | Default subject |
| --- | --- | --- |
| `supabase/email-templates/magic-link.html` | Magic Link | `Your Frensic Luxury verification code` |
| `supabase/email-templates/confirm-signup.html` | Confirm signup | `Confirm your Frensic Luxury email` |
| `supabase/email-templates/reset-password.html` | Reset password | `Reset your Frensic Luxury password` |
| `supabase/email-templates/reauthentication.html` | Reauthentication | `{{ .Token }} is your verification code` |
| `supabase/email-templates/change-email.html` | Change email address | `Confirm your new Frensic Luxury email` |
| `supabase/email-templates/invite.html` | Invite | `You've been invited to Frensic Luxury` |

The logo uses the same public asset as the website navbar/footer; some email clients may require the recipient to allow images. Every template keeps the `{{ .ConfirmationURL }}` button, and the five token-bearing templates print `{{ .Token }}` so the guest can type a code instead of following a link.

Guest lookup is an OTP sign-in: `supabase.auth.signInWithOtp` sends **Magic Link** to a confirmed address and **Confirm signup** to a first-time address. `verifyGuestOtp` in `src/lib/authValidation.js` therefore tries `type: 'email'` and falls back to `type: 'signup'` only on rejection, so a code from either template is accepted.

These SMTP/template/OTP settings are shared by the connected Supabase project. Coordinate changes with the production owner before applying them; they are not Preview-scoped.

## 5. Paystack

Car rentals use a call-to-book dialog (`+234 803 706 8065`) and do not open Paystack. Paystack is still used for apartment-stay card checkout.

- Use matching test/live public and secret keys.
- Set webhook URL to `https://YOUR-PRODUCTION-DOMAIN/api/paystackWebhook`.
- The webhook must receive the raw request body; the Vercel function disables body parsing for signature verification.
- Client success alone never marks a booking paid. The server verifies amount, currency, reference, and customer email.
- If the staging Preview has Vercel Deployment Protection, create a temporary **Protection Bypass for Automation** secret and append it to the test webhook URL as `?x-vercel-protection-bypass=<secret>`. Use the header form for automated requests. The bypass applies project-wide, so revoke it after staging; never commit it or paste it into chat.

## 6. Email, Google Calendar, and Slack

Booking confirmations, receipt notices, and staff copies are sent over domain SMTP (`api/_lib/mail.js`, via `nodemailer`) using the `SMTP_*` variables. Guest replies go to `EMAIL_REPLY_TO`, which defaults to the business inbox. Missing SMTP configuration fails these sends with `503 email_unconfigured`; `notifyPaidBooking` logs and continues so a mail outage never blocks a payment.

Google OAuth is now needed only for **Calendar** events. Create a client and refresh token with `calendar.events` and store them as server variables. Calendar failures surface as `503 google_unconfigured`. Slack remains optional; without it, staff notifications are skipped.

## 7. Protected-preview smoke checks

For a deployed Preview, create a temporary Vercel **Protection Bypass for Automation** secret. On your own machine, create an ignored `.env.staging` file (the repository already ignores `.env.*`):

```dotenv
STAGING_URL=https://YOUR-PREVIEW-ORIGIN
VERCEL_AUTOMATION_BYPASS_SECRET=your-temporary-bypass-secret
# Optional: include one admin login check. Never use the password-change form on the shared database during staging.
ADMIN_USERNAME=your-admin-username
ADMIN_PASSWORD=your-admin-password
```

Then run:

```bash
node --env-file=.env.staging scripts/staging-smoke.mjs
```

The runner sends the bypass as a header, never in a URL, and prints only check names/status codes. It checks SPA HTML responses, catalog reads, anonymous booking/statistics denial, review moderation, JSON routing errors, availability, webhook signature rejection, and optional admin login. It does not create bookings, charge cards, send email, or change passwords. API rate-limit counters may be incremented. Exit code `0` means all included checks passed, `1` means a check failed, and `2` means access/configuration is blocked. A skipped admin check is not a pass. Revoke the project-wide bypass secret after testing and delete the local env file.

This runner does not replace browser console checks or the live Paystack charge, receipt upload, SMTP/OTP delivery, Gmail/Calendar/Slack delivery, and notification-idempotency checks below.

## 8. Verify before pointing the domain

- `npm run check`
- `npm audit --audit-level=high`
- Vercel preview boots without console errors.
- Create a test booking; confirm price is calculated server-side.
- For a car rental, confirm the call dialog appears, the booking is saved as `call_to_book`, and “I have made the call” shows the thank-you message before returning home.
- Complete a Paystack test payment for an apartment stay; confirm paid status, email, calendar event, and webhook idempotency.
- Submit a bank-transfer receipt; confirm hold expiry and staff receipt access.
- Log in as admin/staff; confirm staff cannot promote themselves and reviews require moderation.
