import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, Loader2, Star } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import RatingInput from '@/components/reviews/RatingInput';

const GOLD = '#C9A84C';
const CARD = { backgroundColor: '#080808', border: '1px solid rgba(255,255,255,0.08)' };
const FIELD = { border: '1px solid rgba(255,255,255,0.12)', color: '#F9F9F9' };

/**
 * The page behind the link in the post-stay email.
 *
 * It has to work for someone who has just opened their mail on a phone and has
 * no account: no login, no location gate, one screen, one button. The booking id
 * and the token in the URL are the whole credential, and the server decides what
 * that pair is allowed to do.
 */
export default function LeaveReview() {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const bookingId = params.get('b') || '';
  const token = params.get('t') || '';

  const [form, setForm] = useState({ name: '', headline: '', body: '', rating: 5 });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);

  const linkComplete = Boolean(bookingId && token && token.length >= 20);

  const submit = async event => {
    event.preventDefault();
    if (submitting) return;
    if (form.body.trim().length < 5) { setError('Tell us a little about your stay — a sentence is enough.'); return; }
    setSubmitting(true);
    setError('');
    try {
      const response = await base44.functions.invoke('submitStayReview', {
        bookingId,
        token,
        rating: form.rating,
        name: form.name,
        headline: form.headline,
        body: form.body,
      });
      setDone(response?.data?.review || { rating: form.rating });
    } catch (err) {
      setError(err?.message || 'Your review could not be submitted. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!linkComplete) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center px-6 py-24" style={{ backgroundColor: '#050505' }}>
        <div className="max-w-lg w-full p-8 text-center" style={CARD}>
          <AlertTriangle size={22} style={{ color: GOLD }} className="mx-auto mb-4" />
          <h1 className="font-serif text-2xl mb-3" style={{ color: '#F9F9F9' }}>This link is incomplete</h1>
          <p className="text-sm leading-relaxed mb-6" style={{ color: '#999' }}>
            Open the review link straight from the email we sent you, or reply to that email and we will send it again.
          </p>
          <Link to="/" className="inline-flex items-center justify-center h-11 px-6 text-[11px] tracking-[0.2em] uppercase font-semibold" style={{ backgroundColor: GOLD, color: '#050505' }}>
            Back to the site
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div style={{ backgroundColor: '#050505' }}>
      <section className="py-20 px-6">
        <div className="max-w-xl mx-auto">
          <p className="text-[11px] tracking-[0.24em] uppercase mb-3" style={{ color: GOLD }}>One minute</p>
          <h1 className="font-serif font-light mb-4" style={{ color: '#F9F9F9', fontSize: 'clamp(1.9rem, 4vw, 3rem)' }}>
            How was your stay?
          </h1>
          <p className="text-sm leading-relaxed mb-8" style={{ color: '#aaa' }}>
            Thank you for staying with us. Tell us how it went — a rating and a sentence is plenty. We read every
            review before it appears on the site, so nothing you write is published without us looking at it first.
          </p>

          <AnimatePresence mode="wait">
            {done ? (
              <motion.div key="done" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="p-8" style={CARD}>
                <CheckCircle2 size={26} style={{ color: GOLD }} />
                <h2 className="font-serif text-2xl mt-4 mb-2" style={{ color: '#F9F9F9' }}>Thank you — that is saved.</h2>
                <div className="flex gap-1 mb-4">
                  {Array.from({ length: Number(done.rating) || 0 }).map((_, index) => (
                    <Star key={index} size={16} fill={GOLD} color={GOLD} />
                  ))}
                </div>
                <p className="text-sm leading-relaxed mb-6" style={{ color: '#999' }}>
                  Your review is with the team and will appear on the site once it has been read. If anything about the
                  stay still needs putting right, reply to our email and we will pick it up.
                </p>
                <Link to="/reviews" className="text-[11px] tracking-[0.2em] uppercase" style={{ color: GOLD }}>
                  Read what other guests said
                </Link>
              </motion.div>
            ) : (
              <motion.form key="form" onSubmit={submit} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="p-6 md:p-8 space-y-5" style={CARD}>
                <RatingInput value={form.rating} onChange={rating => setForm(current => ({ ...current, rating }))} />

                <label className="block">
                  <span className="block text-xs tracking-[0.15em] uppercase mb-2" style={{ color: '#aaa' }}>Your name</span>
                  <input
                    value={form.name}
                    onChange={event => setForm(current => ({ ...current, name: event.target.value }))}
                    placeholder="Leave blank to use the name on the booking"
                    maxLength={120}
                    className="w-full bg-transparent p-3 text-sm outline-none"
                    style={FIELD}
                  />
                </label>

                <label className="block">
                  <span className="block text-xs tracking-[0.15em] uppercase mb-2" style={{ color: '#aaa' }}>One line</span>
                  <input
                    value={form.headline}
                    onChange={event => setForm(current => ({ ...current, headline: event.target.value }))}
                    placeholder="Quiet, spotless, and the view at dawn"
                    maxLength={120}
                    className="w-full bg-transparent p-3 text-sm outline-none"
                    style={FIELD}
                  />
                </label>

                <label className="block">
                  <span className="block text-xs tracking-[0.15em] uppercase mb-2" style={{ color: '#aaa' }}>How was it?</span>
                  <textarea
                    required
                    rows={6}
                    value={form.body}
                    onChange={event => setForm(current => ({ ...current, body: event.target.value }))}
                    placeholder="What worked, what did not, and what you would tell the next guest."
                    maxLength={2000}
                    className="w-full bg-transparent p-3 text-sm outline-none"
                    style={FIELD}
                  />
                </label>

                {error && (
                  <p role="alert" className="flex items-start gap-2 text-sm" style={{ color: '#f87171' }}>
                    <AlertTriangle size={15} className="mt-0.5 shrink-0" /> {error}
                  </p>
                )}

                <button
                  disabled={submitting}
                  className="w-full h-12 text-xs tracking-[0.2em] uppercase font-medium disabled:opacity-60 inline-flex items-center justify-center gap-2"
                  style={{ backgroundColor: GOLD, color: '#050505' }}
                >
                  {submitting ? <><Loader2 size={14} className="animate-spin" /> Sending…</> : 'Send my review'}
                </button>

                <p className="text-[11px] leading-relaxed" style={{ color: '#666' }}>
                  Only your name and what you write here are published. Your email and the dates you stayed are never shown.
                </p>
              </motion.form>
            )}
          </AnimatePresence>
        </div>
      </section>
    </div>
  );
}
