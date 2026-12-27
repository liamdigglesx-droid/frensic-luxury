import { ApiError } from './http.js';

// Inventory writes get an explicit allowlist. The generic data route used to
// pass whatever the browser sent straight into an UPDATE, which meant a typo or
// a malicious payload could touch a column that no form ever showed. These are
// the only fields the inventory endpoint will ever write.

export const ROOM_FIELDS = Object.freeze([
  'name', 'tagline', 'description', 'price_per_night', 'bedrooms', 'bathrooms',
  'beds', 'size_sqm', 'max_guests', 'amenities', 'image_url', 'gallery',
  'featured', 'display_order', 'location', 'slug', 'active', 'status',
  'address', 'unit_number', 'floor', 'check_in_time', 'check_out_time',
  'min_nights', 'notice_hours', 'booking_horizon_days', 'cleaning_fee',
  'security_deposit', 'housekeeping_status', 'service_fee_pct', 'vat_pct',
]);

export const CAR_FIELDS = Object.freeze([
  'name', 'style', 'description', 'price_per_day', 'horsepower', 'top_speed',
  'seats', 'transmission', 'features', 'image_url', 'gallery',
  'chauffeur_available', 'display_order', 'location', 'slug', 'active', 'status',
  'make', 'model', 'year', 'plate_number', 'colour', 'odometer_km', 'fuel_type',
  'pickup_time', 'return_time', 'min_days', 'notice_hours',
  'booking_horizon_days', 'chauffeur_fee', 'delivery_fee',
  'insurance_expires_on', 'service_due_on', 'operational_status',
  'service_fee_pct', 'vat_pct',
]);

export const STATUSES = Object.freeze(['draft', 'published', 'archived']);
export const CITIES = Object.freeze(['abuja', 'uyo']);
const HOUSEKEEPING = ['ready', 'cleaning', 'inspection', 'maintenance'];
const OPERATIONAL = ['available', 'on_rent', 'servicing', 'off_fleet'];
const TIME = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const tableFor = itemType => {
  if (itemType === 'stay') return 'rooms';
  if (itemType === 'drive') return 'cars';
  throw new ApiError(400, 'Choose apartments or cars.');
};

export const typeForTable = table => (table === 'rooms' ? 'stay' : 'drive');

export function slugify(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

const text = (value, max) => {
  if (value == null) return null;
  const trimmed = String(value).trim();
  if (trimmed.length > max) throw new ApiError(400, `That description is longer than ${max} characters.`);
  return trimmed || null;
};

function money(field, value, { required = false } = {}) {
  if (value == null || value === '') {
    if (required) throw new ApiError(400, `${field} is required.`);
    return null;
  }
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw new ApiError(400, `${field} must be a positive amount.`);
  if (required && number <= 0) throw new ApiError(400, `${field} must be greater than zero.`);
  return Math.round(number * 100) / 100;
}

function integer(field, value, { min = 0, max = 1000000 } = {}) {
  if (value == null || value === '') return null;
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    throw new ApiError(400, `${field} must be a whole number between ${min} and ${max}.`);
  }
  return number;
}

function percent(field, value) {
  if (value == null || value === '') return 0;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 100) {
    throw new ApiError(400, `${field} must be a percentage between 0 and 100.`);
  }
  return Math.round(number * 100) / 100;
}

function clock(field, value) {
  if (value == null || value === '') return null;
  const raw = String(value).trim();
  if (!TIME.test(raw)) throw new ApiError(400, `${field} must be a 24-hour time such as 14:00.`);
  return raw.length === 5 ? `${raw}:00` : raw;
}

function dateOnly(field, value) {
  if (value == null || value === '') return null;
  if (!DATE.test(String(value))) throw new ApiError(400, `${field} must be a date such as 2027-01-31.`);
  return String(value);
}

function stringList(field, value) {
  if (value == null) return undefined;
  if (!Array.isArray(value)) throw new ApiError(400, `${field} must be a list.`);
  return value.map(item => String(item).trim()).filter(Boolean).slice(0, 60).map(item => item.slice(0, 120));
}

// Only the keys that were actually supplied end up in the write, so a PATCH-style
// edit of one field never blanks the rest of the record.
function cherryPick(payload, allowed) {
  return Object.fromEntries(Object.entries(payload || {}).filter(([key]) => allowed.includes(key)));
}

function sharedCatalogueFields(input) {
  const out = {};
  if ('location' in input) {
    const city = String(input.location || '').toLowerCase();
    if (!CITIES.includes(city)) throw new ApiError(400, 'Choose Abuja or Uyo.');
    out.location = city;
  }
  if ('status' in input) {
    if (!STATUSES.includes(input.status)) throw new ApiError(400, 'Choose a valid status.');
    out.status = input.status;
  }
  if ('display_order' in input) out.display_order = integer('display order', input.display_order, { min: 0, max: 10000 }) ?? 0;
  if ('featured' in input) out.featured = Boolean(input.featured);
  if ('notice_hours' in input) out.notice_hours = integer('notice period', input.notice_hours, { min: 0, max: 8760 }) ?? 0;
  if ('booking_horizon_days' in input) out.booking_horizon_days = integer('booking horizon', input.booking_horizon_days, { min: 1, max: 730 }) ?? 365;
  if ('gallery' in input) out.gallery = stringList('gallery', input.gallery) ?? [];
  if ('image_url' in input) out.image_url = text(input.image_url, 1000);
  return out;
}

export function normaliseRoom(input) {
  const data = cherryPick(input, ROOM_FIELDS);
  const out = sharedCatalogueFields(data);
  if ('name' in data) {
    const name = text(data.name, 120);
    if (!name) throw new ApiError(400, 'An apartment needs a name.');
    out.name = name;
  }
  if ('tagline' in data) out.tagline = text(data.tagline, 120);
  if ('description' in data) out.description = text(data.description, 4000);
  if ('price_per_night' in data) out.price_per_night = money('Nightly rate', data.price_per_night, { required: true });
  if ('cleaning_fee' in data) out.cleaning_fee = money('Cleaning fee', data.cleaning_fee) ?? 0;
  if ('security_deposit' in data) out.security_deposit = money('Security deposit', data.security_deposit) ?? 0;
  if ('bedrooms' in data) out.bedrooms = integer('Bedrooms', data.bedrooms, { min: 0, max: 50 });
  if ('bathrooms' in data) out.bathrooms = integer('Bathrooms', data.bathrooms, { min: 0, max: 50 });
  if ('size_sqm' in data) out.size_sqm = integer('Size (sqm)', data.size_sqm, { min: 0, max: 100000 });
  if ('max_guests' in data) out.max_guests = integer('Maximum guests', data.max_guests, { min: 1, max: 50 });
  if ('amenities' in data) out.amenities = stringList('amenities', data.amenities) ?? [];
  if ('address' in data) out.address = text(data.address, 300);
  if ('unit_number' in data) out.unit_number = text(data.unit_number, 60);
  if ('floor' in data) out.floor = text(data.floor, 60);
  if ('check_in_time' in data) out.check_in_time = clock('Check-in time', data.check_in_time);
  if ('check_out_time' in data) out.check_out_time = clock('Check-out time', data.check_out_time);
  if ('min_nights' in data) {
    // Clearing the field means the 24-hour minimum, never "no minimum".
    out.min_nights = integer('Minimum nights', data.min_nights, { min: 1, max: 365 }) ?? 1;
  }
  if ('service_fee_pct' in data) out.service_fee_pct = percent('Service fee', data.service_fee_pct);
  if ('vat_pct' in data) out.vat_pct = percent('VAT', data.vat_pct);
  if ('housekeeping_status' in data) {
    if (!HOUSEKEEPING.includes(data.housekeeping_status)) throw new ApiError(400, 'Choose a valid housekeeping status.');
    out.housekeeping_status = data.housekeeping_status;
  }
  if ('beds' in data) {
    const beds = data.beds;
    if (beds && typeof beds === 'object' && !Array.isArray(beds)) {
      out.beds = Object.fromEntries(Object.entries(beds)
        .map(([key, value]) => [String(key).slice(0, 40), integer('Bed count', value, { min: 0, max: 50 }) ?? 0])
        .slice(0, 20));
    } else if (beds != null) {
      throw new ApiError(400, 'Beds must be a list of sizes and counts.');
    }
  }
  if ('slug' in data && data.slug) {
    const slug = slugify(data.slug);
    if (!slug || !SLUG.test(slug)) throw new ApiError(400, 'That web address is not valid.');
    out.slug = slug;
  }
  return out;
}

export function normaliseCar(input) {
  const data = cherryPick(input, CAR_FIELDS);
  const out = sharedCatalogueFields(data);
  if ('name' in data) {
    const name = text(data.name, 120);
    if (!name) throw new ApiError(400, 'A vehicle needs a name.');
    out.name = name;
  }
  if ('style' in data) out.style = text(data.style, 120);
  if ('description' in data) out.description = text(data.description, 4000);
  if ('price_per_day' in data) out.price_per_day = money('Daily rate', data.price_per_day, { required: true });
  if ('chauffeur_fee' in data) out.chauffeur_fee = money('Chauffeur fee', data.chauffeur_fee) ?? 0;
  if ('delivery_fee' in data) out.delivery_fee = money('Delivery fee', data.delivery_fee) ?? 0;
  if ('horsepower' in data) out.horsepower = integer('Horsepower', data.horsepower, { min: 0, max: 2000 });
  if ('seats' in data) out.seats = integer('Seats', data.seats, { min: 1, max: 60 });
  if ('odometer_km' in data) out.odometer_km = integer('Odometer', data.odometer_km, { min: 0, max: 2000000 });
  if ('year' in data) out.year = integer('Year', data.year, { min: 1950, max: new Date().getFullYear() + 1 });
  if ('top_speed' in data) out.top_speed = text(data.top_speed, 40);
  if ('transmission' in data) out.transmission = text(data.transmission, 40);
  if ('make' in data) out.make = text(data.make, 60);
  if ('model' in data) out.model = text(data.model, 60);
  if ('plate_number' in data) out.plate_number = text(data.plate_number, 30);
  if ('colour' in data) out.colour = text(data.colour, 40);
  if ('fuel_type' in data) out.fuel_type = text(data.fuel_type, 40);
  if ('features' in data) out.features = stringList('features', data.features) ?? [];
  if ('chauffeur_available' in data) out.chauffeur_available = Boolean(data.chauffeur_available);
  if ('pickup_time' in data) out.pickup_time = clock('Pickup time', data.pickup_time);
  if ('return_time' in data) out.return_time = clock('Return time', data.return_time);
  if ('min_days' in data) {
    out.min_days = integer('Minimum days', data.min_days, { min: 1, max: 365 }) ?? 1;
  }
  if ('service_fee_pct' in data) out.service_fee_pct = percent('Service fee', data.service_fee_pct);
  if ('vat_pct' in data) out.vat_pct = percent('VAT', data.vat_pct);
  if ('insurance_expires_on' in data) out.insurance_expires_on = dateOnly('Insurance expiry', data.insurance_expires_on);
  if ('service_due_on' in data) out.service_due_on = dateOnly('Service due date', data.service_due_on);
  if ('operational_status' in data) {
    if (!OPERATIONAL.includes(data.operational_status)) throw new ApiError(400, 'Choose a valid vehicle status.');
    out.operational_status = data.operational_status;
  }
  if ('slug' in data && data.slug) {
    const slug = slugify(data.slug);
    if (!slug || !SLUG.test(slug)) throw new ApiError(400, 'That web address is not valid.');
    out.slug = slug;
  }
  return out;
}

export function normaliseForType(itemType, input) {
  return itemType === 'stay' ? normaliseRoom(input) : normaliseCar(input);
}

// Publishing is the one place that keeps `active` (the RLS switch) and `status`
// (the lifecycle) in agreement.
export function withPublicationState(data) {
  if (!('status' in data)) return data;
  return { ...data, active: data.status === 'published' };
}

export function blockWindow(input) {
  const startsOn = dateOnly('Start date', input.starts_on);
  const endsOn = dateOnly('End date', input.ends_on) || startsOn;
  if (!startsOn) throw new ApiError(400, 'Choose the first blocked date.');
  if (endsOn < startsOn) throw new ApiError(400, 'The block must end on or after it starts.');
  return {
    item_type: input.item_type,
    item_id: String(input.item_id || '').trim(),
    starts_on: startsOn,
    ends_on: endsOn,
    reason: text(input.reason, 300) || 'Blocked',
  };
}

export async function uniqueSlug(client, table, desired, { id } = {}) {
  const base = slugify(desired);
  if (!base) throw new ApiError(400, 'Enter a name to build the web address from.');
  for (let attempt = 1; attempt <= 50; attempt += 1) {
    const candidate = attempt === 1 ? base : `${base}-${attempt}`;
    const { data, error } = await client.from(table).select('id').eq('slug', candidate).limit(1);
    if (error) throw new ApiError(503, 'The catalogue is temporarily unavailable.');
    const clash = (data || []).find(row => row.id !== id);
    if (!clash) return candidate;
  }
  return `${base}-${Date.now().toString(36)}`;
}

export function summariseCatalogueChange(itemType, action, row) {
  const label = itemType === 'stay' ? 'Apartment' : 'Vehicle';
  if (action === 'create') return `Created ${label.toLowerCase()}: ${row?.name || 'untitled'}`;
  if (action === 'status') return `${label}: ${row?.name || 'item'} is now ${row?.status || 'updated'}`;
  if (action === 'block') return `${label}: ${row?.item_name || 'item'} blocked`;
  if (action === 'unblock') return `${label}: block removed`;
  if (action === 'delete') return `${label} deleted: ${row?.name || 'untitled'}`;
  return `${label} updated: ${row?.name || 'untitled'}`;
}
