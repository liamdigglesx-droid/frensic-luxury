// Live availability, expressed as pure functions.
//
// The server says *what* the state is and *when* it changes; the browser only
// does arithmetic. That split matters: two admins looking at the same booking
// see the same countdown, and the countdown cannot drift because someone's
// laptop clock is a few minutes off.

export const STATUS_META = Object.freeze({
  available: { label: 'Available', tone: 'emerald', hint: 'Free to book now' },
  booked: { label: 'Booked', tone: 'gold', hint: 'Reserved, not yet arrived' },
  occupied: { label: 'Unavailable', tone: 'red', hint: 'Guest is in residence' },
  blocked: { label: 'Blocked', tone: 'slate', hint: 'Held for maintenance or private use' },
  inactive: { label: 'Off site', tone: 'muted', hint: 'Draft or archived' },
});

const MINUTE = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

export function millisecondsUntil(target, now = Date.now()) {
  if (!target) return null;
  const time = Date.parse(target);
  if (Number.isNaN(time)) return null;
  return time - now;
}

// "2d 4h 12m" while there is time to plan, and seconds once it is close enough
// that a minute feels like a long time.
export function formatCountdown(ms) {
  if (ms == null || !Number.isFinite(ms)) return '—';
  if (ms <= 0) return 'now';
  const days = Math.floor(ms / DAY);
  const hours = Math.floor((ms % DAY) / HOUR);
  const minutes = Math.floor((ms % HOUR) / MINUTE);
  const seconds = Math.floor((ms % MINUTE) / 1000);
  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
  return `${minutes}m ${seconds}s`;
}

export function formatCountdownLong(ms) {
  if (ms == null || !Number.isFinite(ms)) return '—';
  if (ms <= 0) return 'due now';
  const days = Math.floor(ms / DAY);
  const hours = Math.floor((ms % DAY) / HOUR);
  const minutes = Math.floor((ms % HOUR) / MINUTE);
  const parts = [];
  if (days) parts.push(`${days} day${days === 1 ? '' : 's'}`);
  if (hours) parts.push(`${hours} hour${hours === 1 ? '' : 's'}`);
  if (!days) parts.push(`${minutes} minute${minutes === 1 ? '' : 's'}`);
  return parts.join(' ');
}

export function formatLagos(value, options = {}) {
  if (!value) return '—';
  const date = typeof value === 'number' ? new Date(value) : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-NG', {
    timeZone: 'Africa/Lagos',
    day: '2-digit',
    month: 'short',
    year: options.withYear ? 'numeric' : undefined,
    hour: options.timeOnly ? undefined : '2-digit',
    minute: '2-digit',
    hour12: true,
    ...options,
  }).format(date);
}

export function formatLagosDay(value) {
  return formatLagos(value, { hour: undefined, minute: undefined, weekday: 'short', day: '2-digit', month: 'short' });
}

export function formatMoney(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return '—';
  return `₦${amount.toLocaleString('en-NG', { maximumFractionDigits: 0 })}`;
}

/**
 * Turn one row of `catalogue_live_status` into exactly what the panel shows.
 * Every branch answers the same two questions: is it sellable right now, and if
 * not, how long until it is.
 */
export function inventoryStatus(item, now = Date.now()) {
  if (!item) return { key: 'inactive', label: 'Unknown', tone: 'muted', countdownTo: null, countdownLabel: '', detail: '' };

  const state = String(item.live_status || 'available');
  const meta = STATUS_META[state] || STATUS_META.available;
  const isStay = item.item_type === 'stay';
  const noun = isStay ? 'Check-in' : 'Pickup';

  if (state === 'occupied') {
    return {
      key: state,
      label: meta.label,
      tone: meta.tone,
      countdownTo: item.available_at || null,
      countdownLabel: 'until it is free',
      detail: `${item.current_guest || 'Guest'} is in residence · free ${item.available_at ? formatLagos(item.available_at) : 'soon'}`,
      currentBooking: item.current_booking_id
        ? {
          id: item.current_booking_id,
          reference: item.current_reference,
          guest: item.current_guest,
          email: item.current_email,
          startsAt: item.current_starts_at,
          endsAt: item.current_ends_at,
          checkedInAt: item.current_checked_in_at,
        }
        : null,
      isSellable: false,
    };
  }

  if (state === 'booked') {
    return {
      key: state,
      label: meta.label,
      tone: meta.tone,
      countdownTo: item.next_starts_at || null,
      countdownLabel: `until ${noun.toLowerCase()}`,
      detail: item.next_starts_at
        ? `${noun} ${formatLagos(item.next_starts_at)}${item.next_guest ? ` · ${item.next_guest}` : ''}`
        : 'Reserved',
      currentBooking: null,
      nextBooking: item.next_booking_id
        ? {
          id: item.next_booking_id,
          reference: item.next_reference,
          guest: item.next_guest,
          startsAt: item.next_starts_at,
          endsAt: item.next_ends_at,
        }
        : null,
      // A booked apartment is still free until check-in, so it can take a
      // booking that ends before the next arrival — the calendar decides that,
      // not this badge.
      isSellable: true,
    };
  }

  if (state === 'blocked') {
    return {
      key: state,
      label: meta.label,
      tone: meta.tone,
      countdownTo: item.available_at || null,
      countdownLabel: 'until the block ends',
      detail: `${item.block_reason || 'Blocked'}${item.available_at ? ` · back ${formatLagos(item.available_at)}` : ''}`,
      currentBooking: null,
      isSellable: false,
    };
  }

  if (state === 'inactive') {
    const label = item.catalogue_status === 'draft' ? 'Draft' : item.catalogue_status === 'archived' ? 'Archived' : 'Off site';
    return {
      key: 'inactive',
      label,
      tone: 'muted',
      countdownTo: null,
      countdownLabel: '',
      detail: label === 'Draft' ? 'Not visible on the website' : label === 'Archived' ? 'Retired from the website' : 'Hidden from the website',
      currentBooking: null,
      isSellable: false,
    };
  }

  return {
    key: 'available',
    label: meta.label,
    tone: meta.tone,
    countdownTo: null,
    countdownLabel: '',
    detail: item.available_at ? `Free from ${formatLagos(item.available_at)}` : 'No upcoming reservation',
    currentBooking: null,
    isSellable: true,
  };
}

// The dashboard summary: how the whole estate looks in one line.
export function summariseLiveStatus(items) {
  const summary = { available: 0, booked: 0, occupied: 0, blocked: 0, inactive: 0, total: 0, stays: { available: 0, booked: 0, occupied: 0, blocked: 0, inactive: 0 }, drives: { available: 0, booked: 0, occupied: 0, blocked: 0, inactive: 0 } };
  for (const item of items || []) {
    const key = String(item.live_status || 'available');
    if (!(key in summary)) continue;
    summary[key] += 1;
    summary.total += 1;
    const bucket = item.item_type === 'stay' ? summary.stays : summary.drives;
    if (bucket && key in bucket) bucket[key] += 1;
  }
  return summary;
}

// Staff need to know when the next thing happens, not just what is happening.
export function nextTransition(item, now = Date.now()) {
  const status = inventoryStatus(item, now);
  if (!status.countdownTo) return null;
  const ms = millisecondsUntil(status.countdownTo, now);
  if (ms == null || ms < 0) return null;
  return { at: status.countdownTo, ms, label: status.countdownLabel, kind: status.key };
}

export function nightsBetween(startDate, endDate) {
  if (!startDate || !endDate) return 0;
  const nights = Math.round((Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / DAY);
  return Number.isFinite(nights) ? nights : 0;
}
