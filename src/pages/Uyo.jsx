import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight, Phone, MapPin, Clock, Car, Building2, BellRing, MessageSquare } from 'lucide-react';
import GalleryCarousel from '@/components/three/GalleryCarousel';
import { GALLERY } from '@/lib/gallery';
import { chosenLocation } from '@/lib/locations';

const GOLD = '#C9A84C';
const ease = [0.22, 1, 0.36, 1];

// What Uyo will offer. The apartment and car programme is the same one that
// runs in Abuja; only the address and the rates are unconfirmed, so this page
// describes the service without quoting a price it cannot stand behind.
const SERVICES = [
  {
    icon: Building2,
    title: 'Serviced apartments',
    body: 'Furnished apartments with daily servicing, WiFi, air conditioning and parking — the same standard the Abuja apartments are kept to.',
  },
  {
    icon: Car,
    title: 'Chauffeur-driven cars',
    body: 'Cars with a driver, fuel included, for airport runs, meetings and events. The fleet you see on the Abuja pages is the fleet that will serve Uyo.',
  },
  {
    icon: BellRing,
    title: 'Airport pick-ups',
    body: 'Victoria Island, the airport, or a hotel — tell us the flight and someone will be waiting.',
  },
  {
    icon: MessageSquare,
    title: 'One number for the stay',
    body: 'The person who answers your first question is the person who hands over the keys. No call centre in between.',
  },
];

export default function Uyo() {
  const location = chosenLocation();

  return (
    <div style={{ backgroundColor: '#050505' }}>
      {/* Masthead. The photographs are of the Abuja property, and the copy says
          so: showing them as Uyo would be passing off one city's rooms as
          another's. */}
      <section
        className="relative flex min-h-[46vh] items-end overflow-hidden pb-12 pt-32"
        style={{ backgroundImage: 'url(/gallery/front.jpg)', backgroundSize: 'cover', backgroundPosition: 'center' }}
      >
        <div
          className="absolute inset-0"
          style={{ background: 'linear-gradient(to bottom, rgba(5,5,5,0.72) 0%, rgba(5,5,5,0.55) 40%, rgba(5,5,5,0.96) 100%)' }}
        />
        <div className="relative z-10 mx-auto w-full max-w-6xl px-6 lg:px-16">
          <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, ease }}>
            <p className="eyebrow mb-3" style={{ color: GOLD }}>{location?.region || 'Akwa Ibom State'} · Opening soon</p>
            <h1
              className="font-serif font-light"
              style={{ color: '#FFFFFF', fontSize: 'clamp(2rem, 5.4vw, 3.6rem)', letterSpacing: '-0.02em', lineHeight: 1.05 }}
            >
              Frensic Uyo
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed" style={{ color: '#c4c4c4' }}>
              Our second home. The apartments are being furnished and the cars are on order — the address, the rates and the photographs will be published here as soon as they are confirmed. Until then, we are taking names.
            </p>
          </motion.div>
        </div>
      </section>

      <section className="px-6 py-16 lg:px-16">
        <div className="mx-auto max-w-6xl">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[
              { icon: MapPin, label: 'Address', value: 'To be confirmed' },
              { icon: Clock, label: 'First stays', value: 'Dates to be announced' },
              { icon: Phone, label: 'Enquiries', value: '+234 803 706 8065' },
            ].map(({ icon: Icon, label, value }) => (
              <div key={label} className="flex items-start gap-3 p-5" style={{ border: '1px solid rgba(255,255,255,0.08)', backgroundColor: '#080808' }}>
                <Icon size={15} style={{ color: GOLD, marginTop: 2 }} />
                <div>
                  <p className="eyebrow mb-1" style={{ color: '#8a8a8a' }}>{label}</p>
                  <p className="text-sm" style={{ color: '#F9F9F9' }}>{value}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-16 grid grid-cols-1 gap-8 md:grid-cols-2">
            {SERVICES.map(({ icon: Icon, title, body }, i) => (
              <motion.div
                key={title}
                initial={{ opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: '-60px' }}
                transition={{ duration: 0.6, delay: i * 0.08, ease }}
                className="flex gap-4 p-6"
                style={{ border: '1px solid rgba(255,255,255,0.07)', backgroundColor: '#080808' }}
              >
                <Icon size={18} style={{ color: GOLD, flexShrink: 0, marginTop: 3 }} />
                <div>
                  <h2 className="mb-2 font-serif text-xl font-light" style={{ color: '#F9F9F9' }}>{title}</h2>
                  <p className="text-sm leading-relaxed" style={{ color: '#a8a8a8' }}>{body}</p>
                </div>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* The look of the thing. Captioned honestly: this is what a Frensic
          apartment is kept to, photographed in Abuja. */}
      <section className="px-6 pb-16 lg:px-16" aria-labelledby="uyo-look">
        <div className="mx-auto max-w-6xl">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="eyebrow mb-3" style={{ color: GOLD }}>The standard</p>
              <h2 id="uyo-look" className="font-serif font-light" style={{ color: '#F9F9F9', fontSize: 'clamp(1.7rem, 3.2vw, 2.5rem)' }}>
                What a Frensic apartment is kept to
              </h2>
            </div>
            <p className="max-w-xs text-sm leading-relaxed" style={{ color: '#9a9a9a' }}>
              Photographed in Abuja. The Uyo apartments are being furnished to the same standard.
            </p>
          </div>
          <GalleryCarousel shots={GALLERY} seconds={7.5} />
        </div>
      </section>

      {/* The ask. Nobody can book yet, so the call to action is a conversation. */}
      <section className="px-6 pb-24 lg:px-16">
        <div className="mx-auto max-w-6xl p-8 md:p-12" style={{ backgroundColor: '#0b0b0b', border: '1px solid rgba(201,168,76,0.22)' }}>
          <h2 className="mb-4 font-serif font-light" style={{ color: '#F9F9F9', fontSize: 'clamp(1.6rem, 3vw, 2.2rem)' }}>
            Be first to hear when Uyo opens
          </h2>
          <p className="mb-8 max-w-xl text-sm leading-relaxed" style={{ color: '#a8a8a8' }}>
            Leave your details with us and we will call you before we publish dates — early guests get first pick of the apartments and the cars. There is nothing to pay, and nothing is reserved until you confirm.
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <a
              href="tel:+2348037068065"
              className="inline-flex h-12 items-center gap-2 px-8 text-sm font-medium transition-colors"
              style={{ backgroundColor: GOLD, color: '#050505' }}
            >
              <Phone size={14} /> Call us
            </a>
            <Link
              to="/contact"
              className="inline-flex h-12 items-center gap-2 px-8 text-sm transition-colors"
              style={{ border: '1px solid rgba(255,255,255,0.16)', color: '#F9F9F9' }}
            >
              Send a message <ArrowRight size={14} />
            </Link>
            <Link to="/" className="text-sm underline decoration-dotted underline-offset-4" style={{ color: '#9a9a9a' }}>
              Looking for Abuja instead?
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
