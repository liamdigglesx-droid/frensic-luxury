import { motion, useInView } from 'framer-motion';
import { useRef, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Shield, Award, Users, Clock, ArrowRight } from 'lucide-react';
import LayeredImage from '@/components/three/LayeredImage';

const stats = [
  { label: 'Happy Guests', value: 500, suffix: '+' },
  { label: 'Luxury Vehicles', value: 20, suffix: '+' },
  { label: 'Suites Available', value: 3, suffix: '' },
  { label: 'Years of Service', value: 5, suffix: '+' },
];

function CountUp({ target, suffix, duration = 4000 }) {
  const [count, setCount] = useState(0);
  const ref = useRef(null);
  const inView = useInView(ref, { once: true });

  useEffect(() => {
    if (!inView) return;
    let start = 0;
    const step = Math.ceil(target / (duration / 16));
    const timer = setInterval(() => {
      start += step;
      if (start >= target) { setCount(target); clearInterval(timer); }
      else setCount(start);
    }, 16);
    return () => clearInterval(timer);
  }, [inView, target, duration]);

  return <span ref={ref}>{count}{suffix}</span>;
}

const values = [
  { icon: Shield, title: 'Insured, serviced cars', desc: 'Every vehicle is fully insured and serviced on a fixed schedule, not when something breaks.' },
  { icon: Award, title: 'The apartment you saw', desc: 'The photographs are of the suites you get. There is no "or similar" in the confirmation.' },
  { icon: Users, title: 'A person, not a queue', desc: 'One number reaches the team that runs the apartments. No ticket numbers.' },
  { icon: Clock, title: 'Answered at any hour', desc: 'Late flight, early check-in, a change of plan at midnight: call and someone will answer.' },
];

export default function About() {
  return (
    <div style={{ backgroundColor: '#050505' }}>
      {/* Hero */}
      <section
        className="relative h-80 md:h-96 flex items-end pb-12"
        style={{
          backgroundImage: 'url(https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?w=1600)',
          backgroundSize: 'cover', backgroundPosition: 'center',
        }}
      >
        <div className="absolute inset-0" style={{ background: 'linear-gradient(to bottom, rgba(5,5,5,0.3), rgba(5,5,5,0.85))' }} />
        <div className="relative z-10 w-full px-6 text-center lg:px-16">
          <p className="eyebrow mb-3" style={{ color: '#C9A84C' }}>Abuja, Nigeria</p>
          <h1 className="font-serif font-light" style={{ color: '#F9F9F9', fontSize: 'clamp(2.2rem, 5vw, 3.6rem)' }}>About Frensic</h1>
        </div>
      </section>

      {/* Main Content */}
      <section className="py-24 px-6 lg:px-16">
        <div className="max-w-4xl mx-auto text-center">
          <p className="mb-6 text-lg leading-relaxed" style={{ color: '#D6D6D6' }}>
            Frensic Luxury is a small Abuja company that keeps furnished apartments and a fleet of chauffeur-driven cars. We started because we kept meeting guests who had been promised luxury and handed a hotel room with a broken lift.
          </p>
          <p className="mb-6 text-base leading-relaxed" style={{ color: '#9a9a9a' }}>
            So we do fewer things. Three apartments, each furnished properly and cleaned daily. A handful of cars, each serviced, insured, and driven by someone we know. One telephone number that reaches a person who can actually solve the problem.
          </p>
          <p className="mb-8 text-base leading-relaxed" style={{ color: '#9a9a9a' }}>
            That is the whole offer. No tiers of service, no upsells at check-in, no call centre in another time zone.
          </p>
          <p className="font-serif text-xl italic" style={{ color: '#F9F9F9' }}>
            You arrive; it is already right.
          </p>
        </div>
      </section>

      {/* Stats */}
      <section className="py-16 px-6 lg:px-16" style={{ borderTop: '1px solid rgba(255,255,255,0.05)', borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
        <div className="max-w-7xl mx-auto grid grid-cols-2 md:grid-cols-4 gap-0">
          {stats.map((s, i) => (
            <motion.div
              key={s.label}
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.6, delay: i * 0.1 }}
              className="text-center py-8 px-4"
              style={{ borderRight: i < 3 ? '1px solid rgba(255,255,255,0.06)' : 'none' }}
            >
              <div className="font-serif text-4xl md:text-5xl mb-2" style={{ color: '#C9A84C' }}><CountUp target={s.value} suffix={s.suffix} /></div>
              <div className="text-xs tracking-[0.2em] uppercase" style={{ color: '#aaaaaa' }}>{s.label}</div>
            </motion.div>
          ))}
        </div>
      </section>

      {/* Mission */}
      <section className="py-24 px-6 lg:px-16">
        <div className="max-w-7xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-16 items-center">
          <div>
            <p className="eyebrow mb-4" style={{ color: '#C9A84C' }}>How we work</p>
            <h2 className="mb-6 font-serif font-light text-4xl" style={{ color: '#F9F9F9' }}>
              Fewer promises, kept properly
            </h2>
            <p className="mb-4 text-sm leading-relaxed" style={{ color: '#9a9a9a' }}>
              We would rather turn a booking away than put a guest in an apartment we would not stay in ourselves. That decision explains most of what follows: the size of the fleet, the number of suites, and why we still answer the phone ourselves.
            </p>
            <p className="text-sm leading-relaxed" style={{ color: '#9a9a9a' }}>
              Bookings, pricing, and payment all run through this site, so what you are quoted is what you pay. Everything else runs through people.
            </p>
            <Link
              to="/contact"
              className="mt-8 inline-flex h-12 items-center gap-2 px-8 text-sm transition-colors"
              style={{ border: '1px solid rgba(201,168,76,0.4)', color: '#C9A84C' }}
              onMouseEnter={e => { e.currentTarget.style.backgroundColor = '#C9A84C'; e.currentTarget.style.color = '#050505'; }}
              onMouseLeave={e => { e.currentTarget.style.backgroundColor = 'transparent'; e.currentTarget.style.color = '#C9A84C'; }}
            >
              Talk to us <ArrowRight size={14} />
            </Link>
          </div>
          <LayeredImage
            src="https://images.unsplash.com/photo-1600607687920-4e2a09cf159d?w=1200"
            alt="A furnished Frensic apartment"
            aspect="aspect-[4/3]"
            depth={22}
          />
        </div>
      </section>

      {/* Values */}
      <section className="py-20 px-6 lg:px-16" style={{ backgroundColor: '#080808' }}>
        <div className="max-w-7xl mx-auto">
          <div className="mb-14">
            <p className="eyebrow mb-3" style={{ color: '#C9A84C' }}>The details</p>
            <h2 className="font-serif font-light text-4xl" style={{ color: '#F9F9F9' }}>What you can hold us to</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-0">
            {values.map(({ icon: Icon, title, desc }, i) => (
              <motion.div
                key={title}
                initial={{ opacity: 0, y: 30 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.6, delay: i * 0.1 }}
                className="p-8"
                style={{ borderRight: i < 3 ? '1px solid rgba(255,255,255,0.06)' : 'none', borderTop: '1px solid rgba(255,255,255,0.06)' }}
              >
                <div className="w-10 h-10 flex items-center justify-center mb-5" style={{ border: '1px solid rgba(201,168,76,0.3)', color: '#C9A84C' }}>
                  <Icon size={18} />
                </div>
                <h3 className="font-serif text-lg mb-3" style={{ color: '#F9F9F9' }}>{title}</h3>
                <p className="text-sm leading-relaxed" style={{ color: '#aaaaaa' }}>{desc}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-20 px-6 lg:px-16 text-center" style={{ borderTop: '1px solid rgba(255,255,255,0.05)' }}>
        <div className="max-w-2xl mx-auto">
          <h2 className="font-serif font-light text-4xl mb-4" style={{ color: '#F9F9F9' }}>Come and stay</h2>
          <p className="mx-auto mb-8 max-w-lg text-sm leading-relaxed" style={{ color: '#9a9a9a' }}>
            Check availability for your dates, or ask us a question first. Either is fine.
          </p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center">
            <Link
              to="/book"
              className="px-10 h-13 flex items-center justify-center text-xs tracking-[0.2em] uppercase font-medium transition-all"
              style={{ backgroundColor: '#C9A84C', color: '#F9F9F9', height: '52px' }}
              onMouseEnter={e => { e.currentTarget.style.backgroundColor = '#a8873a'; }}
              onMouseLeave={e => { e.currentTarget.style.backgroundColor = '#C9A84C'; }}
            >
              Book Now
            </Link>
            <Link
              to="/contact"
              className="px-10 flex items-center justify-center text-xs tracking-[0.2em] uppercase font-medium transition-all"
              style={{ border: '1px solid rgba(255,255,255,0.2)', color: '#F9F9F9', height: '52px' }}
              onMouseEnter={e => { e.currentTarget.style.borderColor = '#C9A84C'; e.currentTarget.style.color = '#C9A84C'; }}
              onMouseLeave={e => { e.currentTarget.style.borderColor = 'rgba(255,255,255,0.2)'; e.currentTarget.style.color = '#F9F9F9'; }}
            >
              Contact Us
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}