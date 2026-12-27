import { BUSINESS_EMAIL, brandHeader } from './mail.js';
import { escapeHtml } from './notifications.js';

// Reminders are the one part of this system that talks to guests unprompted, so
// every message is explicit about when the stay starts or ends and carries the
// reference the guest can look the booking up with.

export const REMINDER_KINDS = Object.freeze(['checkin_24h', 'checkin_2h', 'checkout']);

export const REMINDER_COLUMNS = Object.freeze({
  checkin_24h: 'reminder_checkin_24h_sent_at',
  checkin_2h: 'reminder_checkin_2h_sent_at',
  checkout: 'reminder_checkout_sent_at',
});

const LAGOS = 'Africa/Lagos';

export function lagosDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-NG', {
    timeZone: LAGOS,
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

export function lagosTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-NG', {
    timeZone: LAGOS, hour: '2-digit', minute: '2-digit', hour12: true,
  }).format(date);
}

export function nightsOf(booking) {
  if (Number.isFinite(Number(booking?.nights_or_days)) && Number(booking.nights_or_days) > 0) {
    return Number(booking.nights_or_days);
  }
  if (!booking?.starts_at || !booking?.ends_at) return null;
  const nights = Math.round((Date.parse(booking.ends_at) - Date.parse(booking.starts_at)) / 86400000);
  return Number.isFinite(nights) && nights > 0 ? nights : null;
}

export function reminderSubject(kind, booking, audience) {
  const item = booking?.item_name || 'your reservation';
  if (kind === 'checkin_24h') {
    return audience === 'guest'
      ? `Your stay at ${item} starts tomorrow`
      : `[ARRIVAL TOMORROW] ${item} — ${booking?.guest_name || booking?.guest_email || 'guest'}`;
  }
  if (kind === 'checkin_2h') {
    return audience === 'guest'
      ? `Check-in opens in 2 hours — ${item}`
      : `[CHECK-IN TODAY] ${item} — ${booking?.guest_name || 'guest'}`;
  }
  return audience === 'guest'
    ? `Check-out today — ${item}`
    : `[CHECK-OUT TODAY] ${item} — ${booking?.guest_name || 'guest'}`;
}

function row(label, value) {
  return `<tr><td style="padding:6px 16px 6px 0;color:#777;font-size:12px;text-transform:uppercase;letter-spacing:.08em;vertical-align:top">${escapeHtml(label)}</td><td style="padding:6px 0;color:#111;font-size:14px">${value}</td></tr>`;
}

export function reminderHtml(kind, booking, audience) {
  const item = escapeHtml(booking?.item_name || 'your reservation');
  const guest = escapeHtml(booking?.guest_name || booking?.guest_email || 'Guest');
  const reference = escapeHtml(booking?.booking_reference || '—');
  const checkIn = lagosDateTime(booking?.starts_at);
  const checkOut = lagosDateTime(booking?.ends_at);
  const nights = nightsOf(booking);

  const heading = kind === 'checkin_24h'
    ? (audience === 'guest' ? 'Your stay starts tomorrow' : 'Arrival tomorrow')
    : kind === 'checkin_2h'
      ? (audience === 'guest' ? 'Check-in opens in two hours' : 'Check-in is two hours away')
      : (audience === 'guest' ? 'Check-out is today' : 'Departure today');

  const lead = kind === 'checkin_24h'
    ? `This is a reminder that ${audience === 'guest' ? 'your stay' : `${guest}'s stay`} at <strong>${item}</strong> begins tomorrow.`
    : kind === 'checkin_2h'
      ? `The apartment is being prepared and check-in opens in two hours.`
      : `Check-out is due today. The apartment is released to the next guest after this time, so please have the keys returned before then.`;

  const closing = kind === 'checkout'
    ? `<p style="color:#555;font-size:14px">Thank you for staying with Frensic Luxury. We will email you a link tomorrow morning so you can rate the stay in under a minute — or reply to this email now if something needs putting right.</p>`
    : `<p style="color:#555;font-size:14px">Need to change anything? Reply to this email or call the office and quote reference <strong>${reference}</strong>.</p>`;

  return `${brandHeader()}
<div style="max-width:560px;margin:0 auto;font-family:Georgia,'Times New Roman',serif;color:#111">
  <h1 style="font-size:22px;font-weight:normal;margin:0 0 16px">${heading}</h1>
  <p style="color:#333;font-size:14px;line-height:1.6">${lead}</p>
  <table style="border-collapse:collapse;margin:20px 0;width:100%">
    ${row('Apartment', item)}
    ${row('Guest', `${guest}${booking?.guest_email ? ` &lt;${escapeHtml(booking.guest_email)}&gt;` : ''}`)}
    ${row('Check-in', `${checkIn} <span style="color:#777">(from ${lagosTime(booking?.starts_at)})</span>`)}
    ${row('Check-out', `${checkOut} <span style="color:#777">(by ${lagosTime(booking?.ends_at)})</span>`)}
    ${nights ? row('Nights', String(nights)) : ''}
    ${row('Reference', reference)}
  </table>
  ${closing}
  <p style="color:#999;font-size:11px;margin-top:28px">Frensic Luxury Apartments · Abuja &amp; Uyo, Nigeria</p>
</div>`;
}

// Who hears about a reminder: the guest, the super admin who owns the business
// account, and every administrator on the staff roster.
export async function reminderRecipients(client) {
  const seen = new Map();
  const add = email => {
    const value = String(email || '').trim().toLowerCase();
    if (value.includes('@') && value.length <= 254 && !seen.has(value)) seen.set(value, true);
  };

  add(process.env.SUPER_ADMIN_EMAIL);
  for (const email of String(process.env.ADMIN_NOTIFICATION_EMAILS || '').split(',')) add(email);
  add(BUSINESS_EMAIL);

  try {
    const { data: admins } = await client.from('profiles').select('*').eq('role', 'admin');
    if (admins?.length) {
      const { data: listing } = await client.auth.admin.listUsers({ perPage: 200 });
      const known = new Map((listing?.users || []).map(user => [user.id, user.email]));
      for (const admin of admins) add(known.get(admin.id));
    }
  } catch (error) {
    // A directory lookup must never stop the reminder the guest is waiting for.
    console.error('[reminders] admin directory', error?.message || error);
  }

  return [...seen.keys()];
}

export function reminderMarker(kind) {
  return REMINDER_COLUMNS[kind] || null;
}
