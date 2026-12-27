import { ArrowRight, Clock, Timer } from 'lucide-react';
import { STATUS_META, formatCountdown, formatCountdownLong, formatLagos, millisecondsUntil } from '@/lib/availability';

const TONES = {
  emerald: { fg: '#4ade80', bg: 'rgba(34,197,94,0.10)', border: 'rgba(34,197,94,0.28)' },
  gold: { fg: '#C9A84C', bg: 'rgba(201,168,76,0.10)', border: 'rgba(201,168,76,0.30)' },
  red: { fg: '#f87171', bg: 'rgba(239,68,68,0.10)', border: 'rgba(239,68,68,0.28)' },
  slate: { fg: '#94a3b8', bg: 'rgba(148,163,184,0.10)', border: 'rgba(148,163,184,0.26)' },
  muted: { fg: '#777', bg: 'rgba(255,255,255,0.04)', border: 'rgba(255,255,255,0.10)' },
};

export function toneOf(tone) {
  return TONES[tone] || TONES.muted;
}

export function StatusPill({ status, className = '' }) {
  const tone = toneOf(status?.tone);
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-[10px] px-2.5 py-1 tracking-[0.18em] uppercase ${className}`}
      style={{ backgroundColor: tone.bg, color: tone.fg, border: `1px solid ${tone.border}` }}
    >
      <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: tone.fg }} />
      {status?.label || STATUS_META.available.label}
    </span>
  );
}

/**
 * The timer the client asked for: counts from now to the next thing that
 * happens to this apartment. It renders "—" rather than a lie when there is
 * nothing scheduled.
 */
export function Countdown({ status, now, compact = false }) {
  if (!status?.countdownTo) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs" style={{ color: '#666' }}>
        <Clock size={12} /> No timer running
      </span>
    );
  }
  const ms = millisecondsUntil(status.countdownTo, now);
  const overdue = ms != null && ms <= 0;
  const tone = toneOf(status.tone);
  return (
    <span className="inline-flex items-center gap-2" title={`${status.countdownLabel} ${formatLagos(status.countdownTo)}`}>
      <Timer size={13} style={{ color: tone.fg }} />
      <span className={`font-mono tabular-nums ${compact ? 'text-xs' : 'text-sm'}`} style={{ color: tone.fg }}>
        {overdue ? (status.key === 'occupied' ? 'releasing…' : 'due now') : formatCountdown(ms)}
      </span>
      {!compact && status.countdownLabel && (
        <span className="text-[11px]" style={{ color: '#777' }}>{status.countdownLabel}</span>
      )}
    </span>
  );
}

/** The human sentence under the timer: who is where, until when. */
export function StatusDetail({ status }) {
  if (!status?.detail) return null;
  return <p className="text-xs leading-relaxed" style={{ color: '#8a8a8a' }}>{status.detail}</p>;
}

export function NextTransition({ status, now }) {
  if (!status?.countdownTo) return null;
  const ms = millisecondsUntil(status.countdownTo, now);
  if (ms == null) return null;
  return (
    <div className="flex items-center gap-2 text-[11px]" style={{ color: '#666' }}>
      <ArrowRight size={11} />
      <span>{formatLagos(status.countdownTo)}</span>
      <span style={{ color: '#444' }}>·</span>
      <span>{ms <= 0 ? 'now' : formatCountdownLong(ms)}</span>
    </div>
  );
}
