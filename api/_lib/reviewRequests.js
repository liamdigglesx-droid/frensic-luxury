import { brandHeader } from './mail.js';
import { escapeHtml } from './notifications.js';

// The post-stay review request, and the note to the team when the answer lands.
// Both are deliberately plain: one question, one button, and the facts the guest
// needs to recognise the stay they are being asked about.

export const REVIEW_KIND = 'review';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "20–22 December 2026" — the dates are calendar days, so no timezone games. */
export function stayRange(startDate, endDate) {
  const parse = value => {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''));
    return match ? { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) } : null;
  };
  const start = parse(startDate);
  const end = parse(endDate);
  if (!start || !end) return 'your stay';
  const month = index => MONTHS[index - 1] || '';
  if (start.year !== end.year) {
    return `${start.day} ${month(start.month)} ${start.year} – ${end.day} ${month(end.month)} ${end.year}`;
  }
  if (start.month !== end.month) {
    return `${start.day} ${month(start.month)} – ${end.day} ${month(end.month)} ${end.year}`;
  }
  return `${start.day}–${end.day} ${month(end.month)} ${end.year}`;
}

/**
 * Where the site lives. APP_URL is the documented setting; Vercel's own
 * production-domain variable is the fallback so a deployment that forgot to set
 * it still produces a link that works.
 */
export function siteBase() {
  const explicit = process.env.APP_URL || process.env.SITE_URL;
  if (explicit) return String(explicit).replace(/\/+$/, '');
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  if (vercel) return `https://${String(vercel).replace(/\/+$/, '')}`;
  return '';
}

export function reviewLink({ bookingId, token, base = siteBase() }) {
  if (!base) return '';
  return `${base}/review?b=${encodeURIComponent(bookingId)}&t=${encodeURIComponent(token)}`;
}

export function stars(rating, colour = '#C9A84C') {
  const filled = Math.max(0, Math.min(5, Math.round(Number(rating) || 0)));
  return `<span style="letter-spacing:2px;color:${colour};font-size:16px">${'★'.repeat(filled)}${'☆'.repeat(5 - filled)}</span>`;
}

export function reviewRequestSubject(booking) {
  return `How was your stay at ${booking?.item_name || 'Frensic Luxury'}?`;
}

function row(label, value) {
  return `<tr><td style="padding:6px 16px 6px 0;color:#777;font-size:12px;text-transform:uppercase;letter-spacing:.08em;vertical-align:top">${escapeHtml(label)}</td><td style="padding:6px 0;color:#111;font-size:14px">${value}</td></tr>`;
}

export function reviewRequestHtml(booking, url) {
  const item = escapeHtml(booking?.item_name || 'Frensic Luxury');
  const guest = escapeHtml(booking?.guest_name || 'there');
  const reference = escapeHtml(booking?.booking_reference || '—');
  const range = escapeHtml(stayRange(booking?.start_date, booking?.ends_at ? String(booking.ends_at).slice(0, 10) : booking?.end_date));
  const safeUrl = escapeHtml(url || '');

  const button = url
    ? `<p style="margin:26px 0"><a href="${safeUrl}" style="display:inline-block;background:#C9A84C;color:#050505;text-decoration:none;padding:14px 26px;font-size:12px;letter-spacing:.18em;text-transform:uppercase;font-weight:bold">Rate your stay</a></p>
  <p style="color:#888;font-size:11px;word-break:break-all">If the button does not open, paste this address into your browser:<br />${safeUrl}</p>`
    : `<p style="color:#333;font-size:14px">Reply to this email with a few words about your stay and we will publish it with your name.</p>`;

  return `${brandHeader()}
<div style="max-width:560px;margin:0 auto;font-family:Georgia,'Times New Roman',serif;color:#111">
  <h1 style="font-size:22px;font-weight:normal;margin:0 0 16px">How was your stay?</h1>
  <p style="color:#333;font-size:14px;line-height:1.6">Dear ${guest}, thank you for staying at <strong>${item}</strong>. We would like to know how it went — good or bad, it takes about a minute, and it is what the next guest reads before deciding.</p>
  <p style="margin:18px 0 6px">${stars(5)}</p>
  <p style="color:#555;font-size:13px;margin:0 0 4px">Tap the button below and choose from one star to five.</p>
  ${button}
  <table style="border-collapse:collapse;margin:24px 0;width:100%">
    ${row('Apartment', item)}
    ${row('Stay', range)}
    ${row('Reference', reference)}
  </table>
  <p style="color:#555;font-size:13px;line-height:1.6">Your review is read by the team before it appears on the site, and it is shown with your name — never with your email address or phone number.</p>
  <p style="color:#555;font-size:13px;line-height:1.6">If something was not right, reply to this email first and we will try to put it right.</p>
  <p style="color:#999;font-size:11px;margin-top:28px">Frensic Luxury Apartments · Abuja &amp; Uyo, Nigeria</p>
</div>`;
}

export function reviewReceivedSubject(review, booking) {
  const rating = Number(review?.rating) || 0;
  const item = booking?.item_name || 'a stay';
  const guest = review?.guest_name || booking?.guest_name || 'a guest';
  return `[REVIEW ${rating}/5] ${item} — ${guest}`;
}

export function reviewReceivedHtml(review, booking, { adminUrl } = {}) {
  const rating = Number(review?.rating) || 0;
  const item = escapeHtml(booking?.item_name || review?.guest_title || 'a stay');
  const guest = escapeHtml(review?.guest_name || 'A guest');
  const reference = escapeHtml(booking?.booking_reference || review?.booking_id || '—');
  const range = escapeHtml(stayRange(booking?.start_date, booking?.end_date));
  const headline = escapeHtml(String(review?.headline || '').slice(0, 200)) || '<span style="color:#999">No headline</span>';
  const body = escapeHtml(String(review?.body || '').slice(0, 4000)).replace(/\n/g, '<br />');
  const button = adminUrl
    ? `<p style="margin:24px 0"><a href="${escapeHtml(adminUrl)}" style="display:inline-block;background:#C9A84C;color:#050505;text-decoration:none;padding:13px 24px;font-size:12px;letter-spacing:.18em;text-transform:uppercase;font-weight:bold">Open the review queue</a></p>`
    : '';

  return `${brandHeader()}
<div style="max-width:560px;margin:0 auto;font-family:Georgia,'Times New Roman',serif;color:#111">
  <h1 style="font-size:22px;font-weight:normal;margin:0 0 8px">A guest has reviewed their stay</h1>
  <p style="margin:0 0 18px">${stars(rating, '#111')} <span style="color:#777;font-size:13px">&nbsp;${rating} of 5</span></p>
  <p style="font-family:Georgia,serif;font-size:18px;margin:0 0 10px">${headline}</p>
  <p style="color:#333;font-size:14px;line-height:1.65;margin:0 0 20px">${body}</p>
  <table style="border-collapse:collapse;margin:0 0 18px;width:100%">
    ${row('Guest', guest)}
    ${row('Apartment', item)}
    ${row('Stay', range)}
    ${row('Reference', reference)}
  </table>
  <p style="color:#555;font-size:13px">It is held for moderation and is not public yet. Approve or reject it in the review queue.</p>
  ${button}
  <p style="color:#999;font-size:11px;margin-top:28px">Frensic Luxury Apartments · Abuja &amp; Uyo, Nigeria</p>
</div>`;
}
