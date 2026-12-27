import { useEffect, useMemo, useState } from 'react';
import { Loader2, Save, X } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import ImageUploader from './ImageUploader';

const GOLD = '#C9A84C';
const INPUT = {
  backgroundColor: 'transparent',
  border: '1px solid rgba(255,255,255,0.12)',
  color: '#F9F9F9',
  height: 40,
  padding: '0 12px',
  fontSize: 13,
  width: '100%',
  outline: 'none',
};
const LABEL = { color: '#888', fontSize: 10, letterSpacing: '0.18em', textTransform: 'uppercase' };

const CITIES = [
  { value: 'abuja', label: 'Abuja' },
  { value: 'uyo', label: 'Uyo' },
];
const STATUSES = [
  { value: 'draft', label: 'Draft — hidden' },
  { value: 'published', label: 'Published — live' },
  { value: 'archived', label: 'Archived — retired' },
];
const HOUSEKEEPING = [
  { value: 'ready', label: 'Ready' },
  { value: 'cleaning', label: 'Cleaning' },
  { value: 'inspection', label: 'Inspection' },
  { value: 'maintenance', label: 'Maintenance' },
];
const OPERATIONAL = [
  { value: 'available', label: 'Available' },
  { value: 'on_rent', label: 'On rent' },
  { value: 'servicing', label: 'Servicing' },
  { value: 'off_fleet', label: 'Off fleet' },
];

// The whole form is described here rather than hand-written twice, so the
// apartment and vehicle panels cannot drift apart in layout or habits.
const APARTMENT_SECTIONS = [
  {
    title: 'The apartment',
    note: 'What the guest sees first.',
    fields: [
      { key: 'name', label: 'Name', type: 'text', required: true, span: 2, placeholder: 'Royal Haven' },
      { key: 'tagline', label: 'Tagline', type: 'text', placeholder: 'Family Suite' },
      { key: 'location', label: 'City', type: 'select', options: CITIES },
      { key: 'description', label: 'Description', type: 'textarea', span: 2, rows: 4 },
      { key: 'address', label: 'Address', type: 'text', span: 2 },
      { key: 'unit_number', label: 'Unit number', type: 'text' },
      { key: 'floor', label: 'Floor', type: 'text' },
    ],
  },
  {
    title: 'Space',
    note: 'Used by the booking form to refuse oversized parties.',
    fields: [
      { key: 'bedrooms', label: 'Bedrooms', type: 'number', min: 0, max: 50 },
      { key: 'bathrooms', label: 'Bathrooms', type: 'number', min: 0, max: 50 },
      { key: 'size_sqm', label: 'Size (sqm)', type: 'number', min: 0 },
      { key: 'max_guests', label: 'Maximum guests', type: 'number', min: 1, max: 50 },
      { key: 'beds', label: 'Beds', type: 'beds', span: 2, placeholder: 'king:1, queen:2', help: 'size:count, comma separated' },
    ],
  },
  {
    title: 'Price and terms',
    note: 'A night is the 24-hour block, whatever the clock times are.',
    fields: [
      { key: 'price_per_night', label: 'Nightly rate (₦)', type: 'money', required: true },
      { key: 'cleaning_fee', label: 'Cleaning fee (₦)', type: 'money' },
      { key: 'security_deposit', label: 'Security deposit (₦)', type: 'money' },
      { key: 'service_fee_pct', label: 'Service fee (%)', type: 'number', min: 0, max: 100 },
      { key: 'vat_pct', label: 'VAT (%)', type: 'number', min: 0, max: 100, help: '7.5 is the Nigerian rate' },
      { key: 'min_nights', label: 'Minimum nights', type: 'number', min: 1, max: 365, help: '1 = the 24-hour minimum' },
      { key: 'check_in_time', label: 'Check-in time', type: 'time', help: 'Africa/Lagos' },
      { key: 'check_out_time', label: 'Check-out time', type: 'time' },
      { key: 'notice_hours', label: 'Notice needed (hours)', type: 'number', min: 0, max: 8760 },
      { key: 'booking_horizon_days', label: 'Bookable how far ahead (days)', type: 'number', min: 1, max: 730 },
    ],
  },
  {
    title: 'Listing',
    note: 'The web address is generated from the name if you leave it blank.',
    fields: [
      { key: 'status', label: 'Status', type: 'select', options: STATUSES },
      { key: 'housekeeping_status', label: 'Housekeeping', type: 'select', options: HOUSEKEEPING },
      { key: 'slug', label: 'Web address', type: 'text', placeholder: 'royal-haven' },
      { key: 'display_order', label: 'Display order', type: 'number', min: 0, max: 10000 },
      { key: 'featured', label: 'Feature on the home page', type: 'checkbox' },
    ],
  },
  {
    title: 'Photography',
    note: 'One image per line. The first is the cover.',
    fields: [
      { key: 'image_url', label: 'Cover image URL', type: 'text', span: 2 },
      { key: 'gallery', label: 'Gallery URLs', type: 'list', span: 2, rows: 3 },
      { key: 'amenities', label: 'Amenities', type: 'list', span: 2, rows: 2, placeholder: 'High-Speed WiFi, Smart TV, Swimming Pool' },
    ],
  },
];

const CAR_SECTIONS = [
  {
    title: 'The vehicle',
    note: 'What the guest sees first.',
    fields: [
      { key: 'name', label: 'Name', type: 'text', required: true, span: 2, placeholder: 'Luxurious Style' },
      { key: 'style', label: 'Style', type: 'text', placeholder: 'Sports Coupe' },
      { key: 'location', label: 'City', type: 'select', options: CITIES },
      { key: 'description', label: 'Description', type: 'textarea', span: 2, rows: 4 },
      { key: 'make', label: 'Make', type: 'text' },
      { key: 'model', label: 'Model', type: 'text' },
      { key: 'year', label: 'Year', type: 'number', min: 1950, max: 2100 },
      { key: 'plate_number', label: 'Plate number', type: 'text' },
      { key: 'colour', label: 'Colour', type: 'text' },
      { key: 'odometer_km', label: 'Odometer (km)', type: 'number', min: 0 },
      { key: 'fuel_type', label: 'Fuel', type: 'text', placeholder: 'Petrol' },
      { key: 'transmission', label: 'Transmission', type: 'text', placeholder: 'Automatic' },
      { key: 'seats', label: 'Seats', type: 'number', min: 1, max: 60 },
      { key: 'horsepower', label: 'Horsepower', type: 'number', min: 0, max: 2000 },
      { key: 'top_speed', label: 'Top speed', type: 'text', placeholder: '280 km/h' },
    ],
  },
  {
    title: 'Price and terms',
    note: 'A day is the 24-hour rental block.',
    fields: [
      { key: 'price_per_day', label: 'Daily rate (₦)', type: 'money', required: true },
      { key: 'chauffeur_fee', label: 'Chauffeur fee per day (₦)', type: 'money' },
      { key: 'delivery_fee', label: 'Delivery fee (₦)', type: 'money' },
      { key: 'service_fee_pct', label: 'Service fee (%)', type: 'number', min: 0, max: 100 },
      { key: 'vat_pct', label: 'VAT (%)', type: 'number', min: 0, max: 100 },
      { key: 'min_days', label: 'Minimum days', type: 'number', min: 1, max: 365, help: '1 = the 24-hour minimum' },
      { key: 'pickup_time', label: 'Pickup time', type: 'time' },
      { key: 'return_time', label: 'Return time', type: 'time' },
      { key: 'notice_hours', label: 'Notice needed (hours)', type: 'number', min: 0, max: 8760 },
      { key: 'booking_horizon_days', label: 'Bookable how far ahead (days)', type: 'number', min: 1, max: 730 },
    ],
  },
  {
    title: 'Listing',
    fields: [
      { key: 'status', label: 'Status', type: 'select', options: STATUSES },
      { key: 'operational_status', label: 'Fleet status', type: 'select', options: OPERATIONAL },
      { key: 'chauffeur_available', label: 'Chauffeur available', type: 'checkbox' },
      { key: 'slug', label: 'Web address', type: 'text', placeholder: 'luxurious-style' },
      { key: 'display_order', label: 'Display order', type: 'number', min: 0, max: 10000 },
      { key: 'insurance_expires_on', label: 'Insurance expires', type: 'date' },
      { key: 'service_due_on', label: 'Service due', type: 'date' },
    ],
  },
  {
    title: 'Photography',
    note: 'One image per line. The first is the cover.',
    fields: [
      { key: 'image_url', label: 'Cover image URL', type: 'text', span: 2 },
      { key: 'gallery', label: 'Gallery URLs', type: 'list', span: 2, rows: 3 },
      { key: 'features', label: 'Features', type: 'list', span: 2, rows: 2, placeholder: 'Chauffeur Available, GPS Navigation' },
    ],
  },
];

const sectionsFor = itemType => (itemType === 'stay' ? APARTMENT_SECTIONS : CAR_SECTIONS);
const fieldsFor = itemType => sectionsFor(itemType).flatMap(section => section.fields);

// Sensible starting points for a brand new record, so the form is never saved
// with a blank minimum stay or a zero fee where the database expects a number.
const DEFAULTS = {
  min_nights: '1',
  min_days: '1',
  booking_horizon_days: '365',
  notice_hours: '0',
  cleaning_fee: '0',
  security_deposit: '0',
  service_fee_pct: '0',
  vat_pct: '0',
  chauffeur_fee: '30000',
  delivery_fee: '0',
  display_order: '0',
  check_in_time: '14:00',
  check_out_time: '11:00',
  pickup_time: '09:00',
  return_time: '09:00',
};

const toText = value => {
  if (value == null) return '';
  if (Array.isArray(value)) return value.join(', ');
  if (typeof value === 'object') return Object.entries(value).map(([key, count]) => `${key}:${count}`).join(', ');
  if (typeof value === 'boolean') return value;
  return String(value).slice(0, 4000);
};

function initialValues(itemType, item) {
  const values = {};
  for (const field of fieldsFor(itemType)) {
    // The API renames display_order to `order` on the way out, so accept both
    // rather than silently resetting the sort position on every edit.
    const raw = field.key === 'display_order' ? (item?.display_order ?? item?.order) : item?.[field.key];
    if (field.type === 'checkbox') values[field.key] = Boolean(raw ?? (field.key === 'chauffeur_available' ? true : false));
    else if (field.type === 'list') values[field.key] = Array.isArray(raw) ? raw.join('\n') : toText(raw);
    else if (field.type === 'select') values[field.key] = raw || (field.key === 'location' ? 'abuja' : field.key === 'status' ? 'draft' : field.options?.[0]?.value || '');
    else if (field.type === 'time') values[field.key] = String(raw || (itemType === 'stay' ? (field.key === 'check_in_time' ? '14:00' : '11:00') : '09:00')).slice(0, 5);
    else if (field.type === 'beds') values[field.key] = toText(raw);
    else if (raw == null) values[field.key] = item ? '' : (DEFAULTS[field.key] ?? '');
    else values[field.key] = toText(raw);
  }
  if (item) values.slug = item.slug || '';
  return values;
}

function toPayload(itemType, values) {
  const payload = {};
  for (const field of fieldsFor(itemType)) {
    const raw = values[field.key];
    if (field.type === 'checkbox') { payload[field.key] = Boolean(raw); continue; }
    if (field.type === 'list') {
      payload[field.key] = String(raw || '').split(/[\n,]/).map(part => part.trim()).filter(Boolean);
      continue;
    }
    if (field.type === 'beds') {
      const beds = {};
      for (const part of String(raw || '').split(',')) {
        const [size, count] = part.split(':');
        if (size?.trim() && count?.trim()) beds[size.trim().toLowerCase()] = Number(count.trim()) || 0;
      }
      payload[field.key] = beds;
      continue;
    }
    if (field.type === 'number' || field.type === 'money') {
      payload[field.key] = raw === '' || raw == null ? null : Number(raw);
      continue;
    }
    if (raw === '' || raw == null) { payload[field.key] = field.type === 'text' || field.type === 'textarea' ? null : undefined; continue; }
    payload[field.key] = raw;
  }
  // Undefined means "not in this form", which the API would reject.
  return Object.fromEntries(Object.entries(payload).filter(([, value]) => value !== undefined));
}

export default function InventoryDialog({ open, itemType, item, onClose, onSaved }) {
  const sections = useMemo(() => sectionsFor(itemType), [itemType]);
  const [values, setValues] = useState(() => initialValues(itemType, item));
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const isEdit = Boolean(item?.item_id || item?.id);
  const recordId = item?.item_id || item?.id || null;

  // The board carries only what it needs to draw a card. Editing needs the whole
  // record, so the full row is fetched before the form opens — otherwise saving
  // would write blanks over fields the card never showed.
  useEffect(() => {
    let active = true;
    if (!open) return undefined;
    setError('');
    setSaving(false);
    if (!recordId) {
      setValues(initialValues(itemType, item));
      return undefined;
    }
    setLoading(true);
    const entity = itemType === 'stay' ? 'Room' : 'Car';
    base44.entities[entity].get(recordId)
      .then(row => { if (active) setValues(initialValues(itemType, row || item)); })
      .catch(() => {
        if (!active) return;
        setError('That listing could not be loaded. Close this window and try again.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open, itemType, item, recordId]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = event => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const label = itemType === 'stay' ? 'apartment' : 'vehicle';

  const submit = async event => {
    event.preventDefault();
    setError('');
    const name = String(values.name || '').trim();
    if (!name) { setError('Give the listing a name.'); return; }
    const priceKey = itemType === 'stay' ? 'price_per_night' : 'price_per_day';
    if (!Number(values[priceKey])) { setError(`Enter the ${itemType === 'stay' ? 'nightly' : 'daily'} rate.`); return; }
    setSaving(true);
    try {
      const response = await base44.functions.invoke('saveCatalogue', {
        action: 'save',
        item_type: itemType,
        id: recordId || undefined,
        data: toPayload(itemType, values),
      });
      onSaved?.(response?.data?.item || null);
      onClose();
    } catch (err) {
      setError(err?.message || 'The listing could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  const set = (key, value) => setValues(current => ({ ...current, [key]: value }));

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-4 sm:p-8" style={{ backgroundColor: 'rgba(0,0,0,0.78)' }} role="dialog" aria-modal="true">
      <form onSubmit={submit} className="w-full max-w-3xl" style={{ backgroundColor: '#0a0a0a', border: '1px solid rgba(255,255,255,0.1)' }}>
        <header className="flex items-start justify-between gap-4 p-6" style={{ borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
          <div>
            <h2 className="font-serif text-2xl" style={{ color: '#F9F9F9' }}>{isEdit ? `Edit ${label}` : `New ${label}`}</h2>
            <p className="text-[11px] tracking-[0.18em] uppercase mt-1" style={{ color: '#777' }}>
              {isEdit ? item?.name : 'Saved as a draft until you publish it'}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 transition-colors" style={{ color: '#888' }} aria-label="Close">
            <X size={18} />
          </button>
        </header>

        <div className="p-6 space-y-8">
          {loading && (
            <p className="text-xs flex items-center gap-2" style={{ color: '#888' }}>
              <Loader2 size={13} className="animate-spin" /> Loading the current record…
            </p>
          )}
          {error && (
            <p role="alert" className="text-xs px-3 py-2" style={{ color: '#ff9b9b', backgroundColor: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)' }}>
              {error}
            </p>
          )}

          {!loading && sections.map(section => (
            <section key={section.title} className="space-y-3">
              <div>
                <h3 className="text-[11px] tracking-[0.22em] uppercase" style={{ color: GOLD }}>{section.title}</h3>
                {section.note && <p className="text-[11px] mt-1" style={{ color: '#666' }}>{section.note}</p>}
              </div>
              {section.title === 'Photography' && (
                <ImageUploader
                  itemType={itemType}
                  itemId={recordId}
                  cover={values.image_url || ''}
                  gallery={String(values.gallery || '').split(/[\n,]/).map(part => part.trim()).filter(Boolean)}
                  onChange={({ image_url, gallery }) => setValues(current => ({
                    ...current,
                    image_url: image_url || '',
                    gallery: (gallery || []).join('\n'),
                  }))}
                />
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {section.fields.map(field => (
                  <div key={field.key} className={field.span === 2 ? 'sm:col-span-2' : ''}>
                    <label style={LABEL} htmlFor={`field-${field.key}`} className="block mb-1.5">
                      {field.label}{field.required ? ' *' : ''}
                    </label>
                    <FieldControl field={field} value={values[field.key]} onChange={value => set(field.key, value)} />
                    {field.help && <p className="text-[10px] mt-1" style={{ color: '#555' }}>{field.help}</p>}
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>

        <footer className="flex items-center justify-between gap-3 p-6" style={{ borderTop: '1px solid rgba(255,255,255,0.08)' }}>
          <p className="text-[11px]" style={{ color: '#666' }}>Every change is written to the audit log.</p>
          <div className="flex items-center gap-3">
            <button type="button" onClick={onClose} className="h-10 px-4 text-[11px] tracking-[0.18em] uppercase" style={{ color: '#888', border: '1px solid rgba(255,255,255,0.12)' }}>
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-10 px-5 inline-flex items-center gap-2 text-[11px] tracking-[0.18em] uppercase font-semibold disabled:opacity-60"
              style={{ backgroundColor: GOLD, color: '#050505' }}
            >
              {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
              {saving ? 'Saving…' : isEdit ? 'Save changes' : `Create ${label}`}
            </button>
          </div>
        </footer>
      </form>
    </div>
  );
}

function FieldControl({ field, value, onChange }) {
  const common = { id: `field-${field.key}`, style: INPUT, value: value ?? '', onChange: event => onChange(event.target.value) };
  if (field.type === 'textarea' || field.type === 'list') {
    return <textarea {...common} rows={field.rows || 3} placeholder={field.placeholder} />;
  }
  if (field.type === 'select') {
    return (
      <select {...common} style={{ ...INPUT, backgroundColor: '#0a0a0a' }}>
        {field.options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    );
  }
  if (field.type === 'checkbox') {
    return (
      <label className="flex items-center gap-2 h-10 text-xs cursor-pointer" style={{ color: '#ccc' }}>
        <input type="checkbox" checked={Boolean(value)} onChange={event => onChange(event.target.checked)} className="w-4 h-4" style={{ accentColor: GOLD }} />
        {field.label}
      </label>
    );
  }
  if (field.type === 'time') return <input {...common} type="time" />;
  if (field.type === 'date') return <input {...common} type="date" />;
  if (field.type === 'number' || field.type === 'money') {
    return <input {...common} type="number" min={field.min} max={field.max} step={field.type === 'money' ? '0.01' : '1'} placeholder={field.placeholder} />;
  }
  if (field.type === 'beds') return <input {...common} type="text" placeholder={field.placeholder} />;
  return <input {...common} type="text" placeholder={field.placeholder} />;
}
