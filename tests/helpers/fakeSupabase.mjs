import crypto from 'node:crypto';

export function createFakeClient(store) {
  const matches = (row, filters) => filters.every(([op, key, value]) => {
    if (op === 'eq') return row[key] === value;
    if (op === 'is') return value === null ? row[key] == null : row[key] === value;
    if (op === 'lt') return row[key] < value;
    if (op === 'gt') return row[key] > value;
    if (op === 'neq') return row[key] !== value;
    return true;
  });
  function from(table) {
    store[table] ||= [];
    const state = { filters: [], action: 'select', order: null, range: null };
    const execute = async () => {
      let rows = store[table].filter(row => matches(row, state.filters));
      if (state.action === 'insert') {
        const inserted = state.records.map(record => ({ id: record.id || crypto.randomUUID(), created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...record }));
        store[table].push(...inserted);
        rows = inserted;
      } else if (state.action === 'update') {
        rows = rows.map(row => Object.assign(row, state.changes, { updated_at: new Date().toISOString() }));
      } else if (state.action === 'delete') {
        const ids = new Set(rows.map(row => row.id));
        store[table] = store[table].filter(row => !ids.has(row.id));
      }
      if (state.order) rows = [...rows].sort((a, b) => String(a[state.order.field] ?? '').localeCompare(String(b[state.order.field] ?? '')) * (state.order.ascending ? 1 : -1));
      if (state.range) rows = rows.slice(state.range[0], state.range[1] + 1);
      return { data: rows, error: null };
    };
    const q = {
      select() { return q; },
      insert(records) { state.action = 'insert'; state.records = Array.isArray(records) ? records : [records]; return q; },
      update(changes) { state.action = 'update'; state.changes = changes; return q; },
      delete() { state.action = 'delete'; return q; },
      eq(key, value) { state.filters.push(['eq', key, value]); return q; },
      is(key, value) { state.filters.push(['is', key, value]); return q; },
      lt(key, value) { state.filters.push(['lt', key, value]); return q; },
      gt(key, value) { state.filters.push(['gt', key, value]); return q; },
      neq(key, value) { state.filters.push(['neq', key, value]); return q; },
      order(field, options = {}) { state.order = { field, ascending: options.ascending !== false }; return q; },
      range(fromIndex, toIndex) { state.range = [fromIndex, toIndex]; return q; },
      limit() { return q; },
      async single() { const { data } = await execute(); return data.length === 1 ? { data: data[0], error: null } : { data: null, error: { code: 'PGRST116', message: 'not found' } }; },
      async maybeSingle() { const { data } = await execute(); return { data: data[0] || null, error: null }; },
      then(resolve, reject) { return execute().then(resolve, reject); },
    };
    return q;
  }
  return {
    from,
    auth: {
      async getUser(token) {
        const user = store.usersByToken?.[token];
        return { data: { user: user || null }, error: user ? null : new Error('invalid token') };
      },
      admin: { async listUsers() { return { data: { users: store.authUsers || [] }, error: null }; } },
    },
    storage: {
      from() {
        return {
          async createSignedUrl(path) { return { data: { signedUrl: `https://example.test/${path}` } }; },
          async createSignedUploadUrl(path) { return { data: { path, token: 'fake-upload-token' } }; },
          async list(folder, { search }) { return { data: (store.files || []).filter(file => file.folder === folder && file.name === search), error: null }; },
        };
      },
    },
    async rpc(name, args) {
      if (name === 'consume_rate_limit') return { data: true, error: null };
      if (name === 'record_analytics_view') {
        store.analytics_sessions ||= [];
        store.analytics_sessions.push({ id: crypto.randomUUID(), created_at: new Date().toISOString(), day: new Date().toISOString().slice(0, 10), ...args });
        return { data: null, error: null };
      }
      if (name === 'analytics_summary') {
        const rows = store.analytics_sessions || [];
        const daily = Object.values(rows.reduce((acc, row) => {
          acc[row.day] ||= { day: row.day, views: 0, visitors: new Set() };
          acc[row.day].views += 1;
          acc[row.day].visitors.add(row.p_visitor_hash);
          return acc;
        }, {})).map(row => ({ day: row.day, views: row.views, visitors: row.visitors.size }));
        return {
          data: {
            days: args?.p_days ?? 30,
            views: rows.length,
            visitors: new Set(rows.map(row => row.p_visitor_hash)).size,
            today_views: rows.length,
            today_visitors: new Set(rows.map(row => row.p_visitor_hash)).size,
            mobile_share: rows.length ? Math.round((rows.filter(row => row.p_device === 'mobile').length / rows.length) * 100) : 0,
            daily,
            devices: [{ device: 'mobile', views: rows.filter(row => row.p_device === 'mobile').length }, { device: 'desktop', views: rows.filter(row => row.p_device === 'desktop').length }],
            referrers: [{ referrer: 'direct', views: rows.length }],
            top_pages: [{ path: '/', views: rows.length }],
          },
          error: null,
        };
      }
      if (name === 'booking_stats') return { data: { totalRevenue: 0, paidCount: 0, pendingCount: 0, stayCount: 0, driveCount: 0, monthly: [] }, error: null };
      // Mirrors public.catalogue_live_status closely enough for route-level
      // tests. The real derivation is covered against Postgres in
      // database.test.mjs; here it only has to answer the same shape.
      if (name === 'catalogue_live_status') {
        const at = args?.p_now ? new Date(args.p_now).getTime() : Date.now();
        const today = new Date(at).toISOString().slice(0, 10);
        const live = (store.bookings || []).filter(row => row.booking_status !== 'cancelled' && (
          row.payment_status === 'paid'
          || (row.payment_status === 'pending' && row.hold_expires_at && Date.parse(row.hold_expires_at) > at && row.transfer_status !== 'expired')
        ));
        const catalogue = [
          ...(store.rooms || []).map(row => ({ row, item_type: 'stay', price: row.price_per_night, capacity: row.max_guests })),
          ...(store.cars || []).map(row => ({ row, item_type: 'drive', price: row.price_per_day, capacity: row.seats })),
        ];
        const items = catalogue
          .filter(({ row }) => !args?.p_location || row.location === args.p_location)
          .map(({ row, item_type, price, capacity }) => {
            const mine = live.filter(booking => booking.item_id === row.slug || booking.item_id === row.id);
            const current = mine.find(booking => Date.parse(booking.starts_at) <= at && Date.parse(booking.ends_at) > at) || null;
            const next = mine.filter(booking => Date.parse(booking.starts_at) > at)
              .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))[0] || null;
            const block = (store.catalogue_blocks || []).find(entry => entry.item_id === row.slug && entry.starts_on <= today && entry.ends_on >= today);
            const live_status = row.status !== 'published' || row.active !== true
              ? 'inactive'
              : block ? 'blocked' : current ? 'occupied' : next ? 'booked' : 'available';
            return {
              item_type, item_id: row.id, slug: row.slug, name: row.name, location: row.location,
              catalogue_status: row.status || 'published', price, image_url: row.image_url, capacity,
              check_in_time: row.check_in_time || '14:00', check_out_time: row.check_out_time || '11:00',
              live_status,
              available_at: current ? current.ends_at : block ? `${block.ends_on}T13:00:00.000Z` : null,
              current_booking_id: current?.id || null, current_reference: current?.booking_reference || null,
              current_guest: current?.guest_name || null, current_email: current?.guest_email || null,
              current_starts_at: current?.starts_at || null, current_ends_at: current?.ends_at || null,
              current_checked_in_at: current?.checked_in_at || null,
              next_booking_id: next?.id || null, next_reference: next?.booking_reference || null,
              next_guest: next?.guest_name || null, next_starts_at: next?.starts_at || null,
              next_ends_at: next?.ends_at || null,
              block_reason: block?.reason || null, block_ends_on: block?.ends_on || null,
            };
          });
        return { data: items, error: null };
      }
      // Mirrors public.booking_review_requests_due: a paid stay that ended
      // between 30 hours and 21 days ago, never asked, never answered.
      if (name === 'booking_review_requests_due') {
        const at = args?.p_now ? Date.parse(args.p_now) : Date.now();
        const rows = (store.bookings || []).filter(booking => booking.payment_status === 'paid'
          && booking.booking_status !== 'cancelled'
          && booking.guest_email
          && booking.ends_at
          && !booking.reminder_review_sent_at
          && Date.parse(booking.ends_at) <= at - 30 * 3600_000
          && Date.parse(booking.ends_at) > at - 21 * 86400_000
          && !(store.reviews || []).some(review => review.booking_id === booking.id));
        return {
          data: rows.map(booking => ({
            booking_id: booking.id,
            due_at: booking.ends_at,
            guest_email: booking.guest_email,
            guest_name: booking.guest_name,
            item_name: booking.item_name,
            booking_reference: booking.booking_reference,
          })),
          error: null,
        };
      }
      if (name === 'booking_reminders_due') {
        const at = args?.p_now ? new Date(args.p_now).getTime() : Date.now();
        const rows = [];
        for (const booking of store.bookings || []) {
          if (booking.payment_status !== 'paid') continue;
          const starts = Date.parse(booking.starts_at || 0);
          const ends = Date.parse(booking.ends_at || 0);
          if (!booking.reminder_checkin_24h_sent_at && starts > at && starts <= at + 24 * 3600_000) {
            rows.push({ booking_id: booking.id, reminder_kind: 'checkin_24h', due_at: booking.starts_at, guest_email: booking.guest_email, guest_name: booking.guest_name, item_name: booking.item_name, booking_reference: booking.booking_reference });
          }
          if (!booking.reminder_checkin_2h_sent_at && starts > at && starts <= at + 2 * 3600_000) {
            rows.push({ booking_id: booking.id, reminder_kind: 'checkin_2h', due_at: booking.starts_at, guest_email: booking.guest_email, guest_name: booking.guest_name, item_name: booking.item_name, booking_reference: booking.booking_reference });
          }
          if (!booking.reminder_checkout_sent_at && ends <= at && ends > at - 7 * 86400_000 && ['confirmed', 'checked_in'].includes(booking.booking_status)) {
            rows.push({ booking_id: booking.id, reminder_kind: 'checkout', due_at: booking.ends_at, guest_email: booking.guest_email, guest_name: booking.guest_name, item_name: booking.item_name, booking_reference: booking.booking_reference });
          }
        }
        return { data: rows, error: null };
      }
      return { data: null, error: null };
    },
  };
}

export function mockResponse() {
  return { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}
