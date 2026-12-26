import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight, Phone, MapPin, Clock, Car, Building2, BellRing, MessageSquare, CalendarClock } from 'lucide-react';
import GalleryCarousel from '@/components/three/GalleryCarousel';
import HeroScene from '@/components/three/HeroScene';
import CityBar from '@/components/CityBar';
import { GALLERY } from '@/lib/gallery';
import useCatalog from '@/hooks/useCatalog';
import { clearLocation, locationAddress, locationById, locationGallery, locationMapUrl, locationOpening, locationPhotoAlt } from '@/lib/locations';

const GOLD = '#C9A84C';
const ease = [0.22, 1, 0.36, 1];

// What Uyo will offer. The programme is the one that already runs in Abuja;
// only the rates and the photographs are outstanding.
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
    body: 'The airport, a hotel, or an address across town — tell us the flight and someone will be waiting.',
  },
  {
    icon: MessageSquare,
    title: 'One number for the stay',
    body: 'The person who answers your first question is the person who hands over the keys. No call centre in between.',
  },
];

/**
 * Uyo, built on the same mechanism as Abuja.
 *
 * The city's details come from `src/lib/locations.js`, and its inventory comes
 * from the same rooms and cars tables as Abuja, filtered by `location`. That
 * means this page needs no rewriting when Uyo opens: insert its rooms and cars,
 * fill in its rates, flip `bookable` in the city config, and the same blocks
 * below become a bookable catalog. Until then it shows the address, says what
 * is coming, and takes names.
 */
export default function Uyo() {
  return <UyoPage />;
}

/** The Uyo page, on the same mechanism as Abuja: a city bar that says where you
 *  are and offers the way back, and a hero of cross-fading photographs under a
 *  black overlay with the write-up on the front. */
function UyoPage() {
  const navigate = useNavigate();
  const switchLocation = () => {
    clearLocation();
    navigate('/', { replace: true });
  };
  const location = locationById('uyo');
  // Same hook as the Abuja page, scoped to this city. It returns nothing today,
  // because no room or car is assigned to Uyo yet.
  const { rooms, cars, error } = useCatalog('uyo');
  const hasInventory = rooms.length > 0 || cars.length > 0;
  const opening = locationOpening(location);
  // Uyo has one photograph of its own so far — the building on Nung Akpan
  // Street — so the carousel shows that alongside the Abuja interiors, each
  // captioned for where it was actually taken. Add more to the city's gallery
  // and they join the front of this list with no change here.
  const ownPhotos = locationGallery(location);
  const ownShots = ownPhotos.map((src) => {
    const { caption, alt } = locationPhotoAlt(location, src);
    return { src, thumb: src.replace(/\.jpg$/, '-sm.jpg'), alt, caption };
  });
  const shots = [...ownShots, ...GALLERY];
  // The hero runs on the same three planes as Abuja. Uyo's own building leads;
  // the interiors behind it are the Abuja apartments, which is what the page
  // says in the caption below the gallery.
  const heroPanels = [
    ...ownShots.map(shot => ({ src: shot.src, label: shot.caption })),
    { src: GALLERY[1].src, label: GALLERY[1].caption },
    { src: GALLERY[2].src, label: GALLERY[2].caption },
  ].slice(0, 3);

  return (
    <div style={{ backgroundColor: '#050505' }}>
      <CityBar location={location} isLive={false} onSwitch={switchLocation} />

      {/* The hero, on the same mechanism as Abuja: the property's photographs
          cross-fading behind a black overlay, the write-up on the front, and a
          notice in place of the search bar because Uyo cannot take a booking
          yet. The building on Nung Akpan Street is the first panel; the Abuja
          interiors follow it, captioned where it matters. */}
      <HeroScene panels={heroPanels} position="center 45%">
        <motion.div
          initial={{ opacity: 0, y: 28 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.9, ease }}
          className="w-full max-w-3xl"
        >
          <p className="eyebrow mb-4 sm:mb-5" style={{ color: GOLD }}>
            {location.region} · {opening.headline || 'Opening soon'}
          </p>
          <h1
            className="font-serif"
            style={{
              color: '#FFFFFF',
              // The full brand name is longer than the old city-specific title;
              // keep it compact enough for the hero copy and call-to-action on phones.
              fontSize: 'clamp(1.8rem, 7.5vw, 5rem)',
              fontWeight: 600,
              lineHeight: 1.02,
              letterSpacing: '-0.03em',
              textShadow: '0 3px 60px rgba(0,0,0,0.85), 0 1px 3px rgba(0,0,0,0.9)',
            }}
          >
            Frensic Luxury Apartment, Uyo
          </h1>
          <p
            className="mx-auto mt-5 max-w-xl text-[1rem] leading-relaxed sm:mt-6 sm:text-[1.05rem] [@media(max-height:640px)]:hidden"
            style={{ color: '#e2e2e2', textShadow: '0 1px 14px rgba(0,0,0,0.9)' }}
          >
            {opening.note}
          </p>
          <p
            className="mx-auto mt-4 flex items-center justify-center gap-2 text-sm [@media(max-height:640px)]:hidden"
            style={{ color: '#d8d0b8', textShadow: '0 1px 14px rgba(0,0,0,0.9)' }}
          >
            <MapPin size={13} style={{ color: GOLD, flexShrink: 0 }} />
            {locationAddress(location)}
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.9, delay: 0.25, ease }}
          className="mt-6 w-full sm:mt-10"
          style={{ transform: 'translateZ(60px)' }}
        >
          <OpeningNotice location={location} />
        </motion.div>
      </HeroScene>

      {/* The city's own details, from the one place they are kept. */}
      <section className="px-6 py-14 lg:px-16">
        <div className="mx-auto max-w-6xl">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { icon: MapPin, label: 'Where we are', value: locationAddress(location) },
              { icon: CalendarClock, label: 'First stays', value: opening.firstStays || 'To be announced' },
              { icon: Clock, label: 'Rates', value: opening.rates || 'On request' },
              { icon: Phone, label: 'Enquiries', value: location.phone.join(' · ') },
            ].map(({ icon: Icon, label, value }) => (
              <div key={label} className="flex items-start gap-3 p-5" style={{ border: '1px solid rgba(255,255,255,0.08)', backgroundColor: '#080808' }}>
                <Icon size={15} style={{ color: GOLD, flexShrink: 0, marginTop: 2 }} />
                <div>
                  <p className="eyebrow mb-1" style={{ color: '#8a8a8a' }}>{label}</p>
                  <p className="text-sm leading-relaxed" style={{ color: '#F9F9F9' }}>{value}</p>
                </div>
              </div>
            ))}
          </div>

          {/* The map is driven by the address above, so correcting the address
              in one place moves the map with it. */}
          <div className="mt-3 overflow-hidden" style={{ border: '1px solid rgba(255,255,255,0.08)' }}>
            <iframe
              title={`Map showing ${location.address.short}`}
              src={locationMapUrl(location)}
              width="100%"
              height="320"
              style={{ border: 0, filter: 'grayscale(1) invert(0.92) contrast(0.9)' }}
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
            />
          </div>

          <div className="mt-10 grid grid-cols-1 gap-8 md:grid-cols-2">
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

      {/* The city's own rooms and cars, once they exist. Same cards as Abuja,
          driven by the same hook, so nothing here has to be rebuilt later. */}
      {hasInventory && (
        <section className="px-6 pb-16 lg:px-16">
          <div className="mx-auto max-w-6xl">
            <h2 className="mb-6 font-serif font-light" style={{ color: '#F9F9F9', fontSize: 'clamp(1.6rem, 3vw, 2.3rem)' }}>
              In Uyo
            </h2>
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {[...rooms, ...cars].map(item => (
                <Link
                  key={item.id}
                  to={location.bookable ? `/book?type=${item.price_per_night ? 'stay' : 'drive'}&room=${item.id}&location=uyo` : '/contact'}
                  className="group block"
                >
                  <div className="relative aspect-[4/3] overflow-hidden">
                    <img src={item.image_url} alt={item.name} className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.04]" />
                  </div>
                  <h3 className="mt-3 font-serif text-xl font-light" style={{ color: '#F9F9F9' }}>{item.name}</h3>
                  <p className="text-sm" style={{ color: '#a8a8a8' }}>
                    {location.bookable
                      ? item.price_per_night ? `₦${item.price_per_night.toLocaleString()} per night` : `₦${item.price_per_day?.toLocaleString()} per day`
                      : 'On request'}
                  </p>
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      {error && (
        <p className="mx-auto max-w-6xl px-6 pb-6 text-sm lg:px-16" style={{ color: '#C9A84C' }}>{error}</p>
      )}

      {/* The standard. Captioned honestly: these are Abuja rooms. */}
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
              {ownPhotos.length
                ? 'The first is the building on Nung Akpan Street. The interiors are Abuja\'s until the Uyo rooms are photographed.'
                : 'Photographed in Abuja. The Uyo apartments are being furnished to the same standard.'}
            </p>
          </div>
          <GalleryCarousel shots={shots} seconds={7.5} />
        </div>
      </section>

      {/* The ask. Nothing is bookable yet, so the call to action is a conversation. */}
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
              href={`tel:${location.phone[0].replace(/\s/g, '')}`}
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

/**
 * What stands where Abuja's search bar stands. Uyo cannot take a booking, so
 * the most useful thing on the front of the hero is a number and a promise,
 * not a date picker that would refuse every date.
 */
function OpeningNotice({ location }) {
  const number = (location?.phone?.[0] || '+2348037068065');
  return (
    <div
      className="flex flex-col items-start gap-4 p-6 text-left sm:flex-row sm:items-center sm:justify-between"
      style={{ backgroundColor: 'rgba(5,5,5,0.86)', border: '1px solid rgba(201,168,76,0.28)', backdropFilter: 'blur(20px)' }}
    >
      <div>
        <p className="eyebrow mb-2" style={{ color: GOLD }}>Not taking bookings yet</p>
        <p className="text-sm leading-relaxed" style={{ color: '#c4c4c4' }}>
          The address is confirmed and the apartments are being furnished. Leave your number and we will call you before we publish dates.
        </p>
      </div>
      <a
        href={`tel:${number.replace(/\s/g, '')}`}
        className="inline-flex h-12 flex-shrink-0 items-center gap-2 px-7 text-sm font-medium"
        style={{ backgroundColor: GOLD, color: '#050505' }}
      >
        <Phone size={14} /> Call us
      </a>
    </div>
  );
}
