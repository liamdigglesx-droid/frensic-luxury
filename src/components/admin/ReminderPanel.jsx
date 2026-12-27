import { useCallback, useEffect, useState } from 'react';
import { BellRing, CheckCircle2, Loader2, Send } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { formatLagos } from '@/lib/availability';

const GOLD = '#C9A84C';
const CARD = { backgroundColor: '#0a0a0a', border: '1px solid rgba(255,255,255,0.07)' };

const KIND_LABEL = {
  checkin_24h: 'Arrival tomorrow',
  checkin_2h: 'Check-in in 2 hours',
  checkout: 'Check-out due',
  review: 'Review request',
};

/**
 * The reminder queue, visible and runnable by hand.
 *
 * The scheduler sends these on its own, but an operator should never have to
 * wonder whether an email went out — and after a deployment there is always one
 * morning where "send them now" is exactly what is needed.
 */
export default function ReminderPanel() {
  const [due, setDue] = useState([]);
  const [state, setState] = useState('loading');
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await base44.functions.invoke('sendBookingReminders', { dryRun: true });
      const payload = response?.data || {};
      setDue(Array.isArray(payload.due) ? payload.due : []);
      setError(payload.emailConfigured === false ? 'Email is not configured on the server, so reminders cannot be delivered yet.' : '');
      setState('ready');
    } catch (err) {
      setError(err?.message || 'The reminder queue is unavailable.');
      setState('ready');
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const send = async () => {
    setSending(true);
    setError('');
    setResult(null);
    try {
      const response = await base44.functions.invoke('sendBookingReminders', {});
      setResult(response?.data || {});
      await load();
    } catch (err) {
      setError(err?.message || 'The reminders could not be sent.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="p-6" style={CARD}>
      <div className="flex items-start justify-between gap-4 mb-4">
        <div className="flex items-center gap-2">
          <BellRing size={15} style={{ color: GOLD }} />
          <div>
            <div className="text-[10px] tracking-[0.2em] uppercase" style={{ color: '#888' }}>Reminders</div>
            <h2 className="font-serif text-lg" style={{ color: '#F9F9F9' }}>
              {state === 'loading' ? 'Checking the queue…' : due.length === 0 ? 'Nothing due right now' : `${due.length} reminder${due.length === 1 ? '' : 's'} due`}
            </h2>
          </div>
        </div>
        <button
          onClick={send}
          disabled={sending || state === 'loading'}
          className="h-9 px-3 inline-flex items-center gap-2 text-[10px] tracking-[0.16em] uppercase font-semibold disabled:opacity-50"
          style={{ backgroundColor: GOLD, color: '#050505' }}
        >
          {sending ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />}
          {sending ? 'Sending…' : 'Send now'}
        </button>
      </div>

      <p className="text-[11px] mb-3" style={{ color: '#666' }}>
        Guests, the super admin and every administrator are emailed automatically when an arrival is within 24 hours or 2 hours, and at check-out. The morning after departure the guest is asked how the stay was, and the team is emailed the moment they answer.
      </p>

      {error && <p className="text-[11px] mb-3" style={{ color: '#ff9b9b' }}>{error}</p>}

      {result && (
        <p className="text-[11px] mb-3 flex items-center gap-2" style={{ color: '#8ee0a3' }}>
          <CheckCircle2 size={12} />
          Sent {result.sent || 0}, skipped {result.skipped || 0}, failed {result.failed || 0}
          {result.completed ? ` · ${result.completed} stay${result.completed === 1 ? '' : 's'} marked complete` : ''}
          {result.reviewRequests ? ` · ${result.reviewRequests} review request${result.reviewRequests === 1 ? '' : 's'}` : ''}
        </p>
      )}

      {due.length > 0 && (
        <ul className="space-y-2">
          {due.slice(0, 5).map(item => (
            <li key={`${item.bookingId}-${item.kind}`} className="flex items-center justify-between gap-3 py-2" style={{ borderTop: '1px solid rgba(255,255,255,0.05)' }}>
              <div className="min-w-0">
                <div className="text-xs truncate" style={{ color: '#ddd' }}>{item.itemName} · {item.guestName || item.guestEmail}</div>
                <div className="text-[10px] tracking-[0.14em] uppercase" style={{ color: '#666' }}>{KIND_LABEL[item.kind] || item.kind}</div>
              </div>
              <span className="text-[10px] whitespace-nowrap" style={{ color: '#777' }}>{formatLagos(item.dueAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
