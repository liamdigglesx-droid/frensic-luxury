import { Link } from 'react-router-dom';
import { BadgePercent, Building2, CalendarDays, CalendarOff, Car, ExternalLink, Pencil } from 'lucide-react';
import { Countdown, StatusDetail, StatusPill } from './LiveStatus';
import { formatLagos, formatMoney, inventoryStatus } from '@/lib/availability';

const GOLD = '#C9A84C';
const CARD = { backgroundColor: '#0a0a0a', border: '1px solid rgba(255,255,255,0.07)' };

/**
 * One apartment or vehicle, with the two facts an operator needs at a glance:
 * what state it is in, and how long until that changes.
 */
export default function InventoryCard({ item, now, onEdit, onBlock, onCalendar, onRates, onStatusChange, busy }) {
  const status = inventoryStatus(item, now);
  const isStay = item.item_type === 'stay';
  const Icon = isStay ? Building2 : Car;
  const price = formatMoney(item.price);
  const unit = isStay ? 'night' : 'day';
  const current = status.currentBooking;
  const next = status.nextBooking;

  return (
    <article className="flex flex-col" style={CARD}>
      <div className="relative" style={{ aspectRatio: '16 / 9', backgroundColor: '#111' }}>
        {item.image_url
          ? <img src={item.image_url} alt="" loading="lazy" className="w-full h-full object-cover opacity-90" />
          : <div className="w-full h-full flex items-center justify-center" style={{ color: '#333' }}><Icon size={28} /></div>}
        <div className="absolute top-3 left-3"><StatusPill status={status} /></div>
        {item.catalogue_status !== 'published' && (
          <span className="absolute top-3 right-3 text-[9px] px-2 py-1 tracking-[0.18em] uppercase" style={{ backgroundColor: 'rgba(0,0,0,0.7)', color: '#bbb', border: '1px solid rgba(255,255,255,0.15)' }}>
            {item.catalogue_status}
          </span>
        )}
      </div>

      <div className="p-5 flex-1 flex flex-col gap-4">
        <div>
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="font-serif text-lg leading-tight" style={{ color: '#F9F9F9' }}>{item.name}</h3>
            <span className="text-xs whitespace-nowrap" style={{ color: '#888' }}>{price}<span style={{ color: '#555' }}>/{unit}</span></span>
          </div>
          <p className="text-[11px] tracking-[0.16em] uppercase mt-1" style={{ color: '#666' }}>
            {item.location} · {isStay ? `${item.capacity || '—'} guests` : `${item.capacity || '—'} seats`}
            {isStay && item.check_in_time ? ` · in ${String(item.check_in_time).slice(0, 5)} / out ${String(item.check_out_time).slice(0, 5)}` : ''}
          </p>
        </div>

        <div className="space-y-2 pt-1" style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}>
          <div className="pt-3"><Countdown status={status} now={now} /></div>
          <StatusDetail status={status} />
        </div>

        {current && (
          <dl className="text-[11px] space-y-1 px-3 py-2" style={{ backgroundColor: 'rgba(239,68,68,0.05)', border: '1px solid rgba(239,68,68,0.16)' }}>
            <div className="flex justify-between gap-2"><dt style={{ color: '#666' }}>Guest</dt><dd className="text-right" style={{ color: '#ddd' }}>{current.guest || '—'}</dd></div>
            <div className="flex justify-between gap-2"><dt style={{ color: '#666' }}>Booked for</dt><dd className="text-right" style={{ color: '#ddd' }}>{formatLagos(current.startsAt)} → {formatLagos(current.endsAt)}</dd></div>
            <div className="flex justify-between gap-2"><dt style={{ color: '#666' }}>Reference</dt><dd className="text-right font-mono" style={{ color: GOLD }}>{current.reference || '—'}</dd></div>
          </dl>
        )}

        {!current && next && (
          <dl className="text-[11px] space-y-1 px-3 py-2" style={{ backgroundColor: 'rgba(201,168,76,0.05)', border: '1px solid rgba(201,168,76,0.18)' }}>
            <div className="flex justify-between gap-2"><dt style={{ color: '#666' }}>Next guest</dt><dd className="text-right" style={{ color: '#ddd' }}>{next.guest || '—'}</dd></div>
            <div className="flex justify-between gap-2"><dt style={{ color: '#666' }}>Booked for</dt><dd className="text-right" style={{ color: '#ddd' }}>{formatLagos(next.startsAt)} → {formatLagos(next.endsAt)}</dd></div>
            <div className="flex justify-between gap-2"><dt style={{ color: '#666' }}>Reference</dt><dd className="text-right font-mono" style={{ color: GOLD }}>{next.reference || '—'}</dd></div>
          </dl>
        )}

        {status.key === 'blocked' && item.block_reason && (
          <p className="text-[11px] px-3 py-2" style={{ backgroundColor: 'rgba(148,163,184,0.06)', border: '1px solid rgba(148,163,184,0.18)', color: '#aab' }}>
            Blocked: {item.block_reason}
          </p>
        )}

        <div className="mt-auto flex items-center gap-2 pt-1">
          <button onClick={() => onEdit(item)} className="flex-1 h-9 inline-flex items-center justify-center gap-2 text-[10px] tracking-[0.16em] uppercase" style={{ border: '1px solid rgba(255,255,255,0.12)', color: '#ddd' }}>
            <Pencil size={12} /> Edit
          </button>
          <button onClick={() => onCalendar(item)} className="h-9 px-3 inline-flex items-center justify-center" style={{ border: '1px solid rgba(255,255,255,0.12)', color: '#ddd' }} title="Availability calendar">
            <CalendarDays size={12} />
          </button>
          <button onClick={() => onRates(item)} className="h-9 px-3 inline-flex items-center justify-center" style={{ border: '1px solid rgba(255,255,255,0.12)', color: '#ddd' }} title="Seasonal rates">
            <BadgePercent size={12} />
          </button>
          <button onClick={() => onBlock(item)} className="h-9 px-3 inline-flex items-center justify-center" style={{ border: '1px solid rgba(255,255,255,0.12)', color: '#ddd' }} title="Block dates">
            <CalendarOff size={12} />
          </button>
          <Link to={`/${item.location}`} className="h-9 px-3 inline-flex items-center justify-center" style={{ border: '1px solid rgba(255,255,255,0.12)', color: '#ddd' }} title="View on site">
            <ExternalLink size={12} />
          </Link>
          <select
            value={item.catalogue_status || 'draft'}
            disabled={busy}
            onChange={event => onStatusChange(item, event.target.value)}
            className="h-9 px-2 text-[10px] tracking-[0.12em] uppercase outline-none disabled:opacity-50"
            style={{ border: '1px solid rgba(255,255,255,0.12)', color: '#ddd', backgroundColor: '#0a0a0a' }}
            aria-label="Listing status"
          >
            <option value="draft">Draft</option>
            <option value="published">Live</option>
            <option value="archived">Archived</option>
          </select>
        </div>
      </div>
    </article>
  );
}
