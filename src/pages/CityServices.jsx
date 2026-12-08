import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Star, Plus, Minus, ArrowRight, Phone, MapPin } from 'lucide-react';
import BookingEngine from '@/components/BookingEngine';
import { TESTIMONIALS, FAQS } from '@/lib/constants';
import useCatalog from '@/hooks/useCatalog';
import HeroScene from '@/components/three/HeroScene';
import LayeredImage from '@/components/three/LayeredImage';
import { ImageMarquee, PhotoWall } from '@/components/three/PhotoWall';
import GalleryCarousel from '@/components/three/GalleryCarousel';
import { GALLERY } from '@/lib/gallery';
import { clearLocation, locationAddress, locationById, locationGallery, locationLandmark, locationMapUrl, locationPhotoAlt } from '@/lib/locations';
import { useTilt } from '@/lib/threeD';

// The interiors that belong to the Abuja property, kept apart from any city's
// own photographs so a page can say which is which.
const ABUJA_INTERIORS = GALLERY.slice(1);

// The hero photographs, in the order they cross-fade behind the copy. A city
// that supplies its own photographs in `location.gallery` uses those instead,
// so Uyo's pictures drop in without touching this file.
const ABUJA_HERO_PANELS = [
  { src: '/gallery/front.jpg', label: 'the building' },
  { src: '/gallery/living.jpg', label: 'the living room' },
  { src: '/gallery/dining.jpg', label: 'the dining room' },
];

// The wall runs in four columns, each travelling at its own rate as the section
// passes. Columns alternate landscape and portrait plates so the shapes vary
// rather than stacking four tall frames in a row.
const WALL = [
  [GALLERY[1], GALLERY[7]],   // living room, bathroom
  [GALLERY[2], GALLERY[3]],   // suite, bedroom
  [GALLERY[4], GALLERY[6]],   // dining, panelling
  [GALLERY[9], GALLERY[11]],  // sitting corner, second bedroom
];

/**
 * The services page for one city.
 *
 * The same page serves Abuja and Uyo; what differs is the content it is given.
 * Abuja has the real apartments, the real fleet, the real rates and the real
 * photographs. Uyo has its address, but its rooms, cars and pictures are not in
 * yet, so it gets the layout, the address and an honest note rather than
 * invented prices. The moment Uyo's rows exist in the catalog and its city
 * config says `bookable`, this page becomes a bookable Uyo catalog with no
 * further edits here.
 */
export default function CityServices({ location: locationId = 'abuja' }) {
  // The catalog is scoped to the city: same hook, same tables as Abuja.
  const { rooms: ROOMS } = useCatalog(locationId);
  const [activeFaq, setActiveFaq] = useState(null);
  const navigate = useNavigate();
  const location = locationById(locationId);
  // The city's own photographs, each described by the city config. Uyo has the
  // building so far; Abuja's own gallery is the shared nineteen.
  const ownShots = locationGallery(location).map((src) => {
    const { caption, alt } = locationPhotoAlt(location, src);
    return { src, thumb: src.replace(/\.jpg$/, '-sm.jpg'), caption, alt };
  });
  const isLive = Boolean(location?.available);
  const bookable = Boolean(location?.bookable);

  if (!location) return null;

  const switchLocation = () => {
    clearLocation();
    navigate('/', { replace: true });
  };

  return (
    <div style={{ backgroundColor: '#050505' }}>
      <CityBar location={location} isLive={isLive} onSwitch={switchLocation} />
      <HomePage
        heroPanels={ownShots.length ? ownShots.slice(0, 3).map(shot => ({ src: shot.src, label: shot.caption })) : ABUJA_HERO_PANELS}
        gallery={ownShots}
        hasOwnPhotos={ownShots.length > 0}
        rooms={ROOMS}
        activeFaq={activeFaq}
        setActiveFaq={setActiveFaq}
        location={location}
        bookable={bookable}
      />
    </div>
  );
}

// A thin bar above the hero: which city you are looking at, and the way back to
// the other one. Without it, a visitor who picked the wrong city has no route
// out except the browser's back button.
function CityBar({ location, isLive, onSwitch }) {
  // The bar is fixed at the very top of the window, so everything else that is
  // fixed has to start below it. It publishes its own height and the navbar,
  // the mobile menu and the hero all read it: previously the navbar sat at
  // top-0 underneath this bar and its logo was clipped by it.
  useEffect(() => {
    document.documentElement.style.setProperty('--city-bar-height', '2.75rem');
    // removeProperty returns the old value, and a cleanup function must return
    // nothing.
    return () => { document.documentElement.style.removeProperty('--city-bar-height'); };
  }, []);

  return (
    <div
      className="frensic-city-bar fixed inset-x-0 top-0 z-[60] flex items-center justify-between gap-3 px-4 py-2 text-xs sm:px-6"
      style={{ backgroundColor: 'rgba(5,5,5,0.92)', borderBottom: '1px solid rgba(255,255,255,0.07)', backdropFilter: 'blur(12px)' }}
    >
      <span className="flex items-center gap-2" style={{ color: '#b8b8b8' }}>
        <MapPin size={12} style={{ color: '#C9A84C' }} />
        Viewing <strong style={{ color: '#F9F9F9', fontWeight: 600 }}>{location.name}</strong>
        {!isLive && <span style={{ color: '#C9A84C' }}>· opening soon</span>}
      </span>
      <button type="button" onClick={onSwitch} className="underline decoration-dotted underline-offset-4" style={{ color: '#C9A84C' }}>
        Change location
      </button>
    </div>
  );
}

export { HomePage };

function HomePage({ rooms: ROOMS, activeFaq, setActiveFaq, location, bookable, heroPanels, gallery, hasOwnPhotos }) {
  // With a city's own photographs the wall updates itself; otherwise it is the
  // Abuja plates, and every caption below says so rather than implying
  // otherwise.
  const wall = hasOwnPhotos
    ? [[gallery[0], gallery[1]], [gallery[2], gallery[3]], [gallery[4], gallery[5]], [gallery[6], gallery[7]]]
        .map(column => column.filter(Boolean))
        .filter(column => column.length)
    : WALL;
  const closing = (hasOwnPhotos ? gallery : [GALLERY[3], GALLERY[5], GALLERY[6], GALLERY[11]]).slice(0, 4);
  return (
    <div style={{ backgroundColor: '#050505' }}>

      {/* Hero: three receding planes rather than a flat banner. The photograph
          sits furthest back, two light-catching slabs sit between it and the
          copy, and everything tracks the pointer at its own rate. */}
      <HeroScene panels={heroPanels}>
        <motion.div
          initial={{ opacity: 0, y: 28 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
          className="w-full max-w-3xl"
        >
          <p className="eyebrow mb-4 sm:mb-5" style={{ color: '#C9A84C' }}>{location.name} · Apartments &amp; Cars</p>
          {/* The greeting is the first thing anyone reads, so it is set bold and
              large rather than as a light caption. Fraunces at 600 with its
              optical-size axis is what makes it read as a sign rather than a
              template headline. */}
          <h1
            className="font-serif"
            style={{
              color: '#FFFFFF',
              fontSize: 'clamp(2.35rem, 9.2vw, 6rem)',
              fontWeight: 600,
              lineHeight: 1.02,
              letterSpacing: '-0.03em',
              textShadow: '0 3px 60px rgba(0,0,0,0.85), 0 1px 3px rgba(0,0,0,0.9)',
            }}
          >
            A quiet address
            <br />
            in a loud city,
            <br />
            <span style={{ fontStyle: 'italic', fontWeight: 700, color: '#D9B75E' }}>and a car waiting</span>
            <br />
            downstairs.
          </h1>
          <p
            className="mx-auto mt-5 max-w-xl text-[1rem] leading-relaxed sm:mt-6 sm:text-[1.05rem] [@media(max-height:640px)]:hidden"
            style={{ color: '#e2e2e2', textShadow: '0 1px 14px rgba(0,0,0,0.9)' }}
          >
            {bookable
              ? 'Three furnished apartments and a small fleet of chauffeur-driven cars, kept to the standard we would want ourselves.'
              : 'Furnished apartments and a fleet of chauffeur-driven cars, opening in Uyo. The dates and rates are not confirmed yet, so nothing here is bookable — speak to us and we will call you first.'}
          </p>
          <p
            className="mx-auto mt-4 flex items-center justify-center gap-2 text-sm [@media(max-height:640px)]:hidden"
            style={{ color: '#d8d0b8', textShadow: '0 1px 14px rgba(0,0,0,0.9)' }}
          >
            <MapPin size={13} style={{ color: '#C9A84C', flexShrink: 0 }} />
            {locationAddress(location)}
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.9, delay: 0.25, ease: [0.22, 1, 0.36, 1] }}
          className="mt-6 w-full sm:mt-10"
          style={{ transform: 'translateZ(60px)' }}
        >
          {bookable ? <BookingEngine /> : <UyoNotice location={location} />}
        </motion.div>
      </HeroScene>

      {/* Apartments. Each card is a layered object: the photograph tilts on its
          own plane, the label sits in front of it, and the price block is a
          separate surface. Where a city cannot take bookings yet the prices are
          hidden rather than quoted: an unconfirmed rate in front of a guest is
          worse than no rate at all. */}
      <section className="px-6 py-24 lg:px-16" style={{ borderTop: '1px solid rgba(255,255,255,0.05)' }}>
        <div className="mx-auto max-w-7xl">
          <div className="mb-14 flex flex-wrap items-end justify-between gap-6">
            <div>
              <p className="eyebrow mb-3" style={{ color: '#C9A84C' }}>The Apartments</p>
              <h2 className="font-serif font-light" style={{ color: '#F9F9F9', fontSize: 'clamp(1.9rem, 3.6vw, 3.1rem)', maxWidth: '18ch' }}>
                Three residences, one standard
              </h2>
            </div>
            <p className="max-w-sm text-sm leading-relaxed" style={{ color: '#9a9a9a' }}>
              Each is fully furnished and serviced daily. Choose by size rather than by tier; the finish is the same throughout.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-8 md:grid-cols-3">
            {ROOMS.map((room, i) => (
              <motion.div
                key={room.id}
                initial={{ opacity: 0, y: 26 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: '-60px' }}
                transition={{ duration: 0.7, delay: i * 0.12, ease: [0.22, 1, 0.36, 1] }}
                className="group flex flex-col"
              >
                <LayeredImage
                  src={room.image_url}
                  alt={`${room.name} interior`}
                  caption={
                    <div className="flex items-end justify-between gap-3">
                      <div>
                        <p className="eyebrow mb-1" style={{ color: '#C9A84C' }}>{room.tagline}</p>
                        <p className="font-serif text-2xl font-light" style={{ color: '#F9F9F9' }}>{room.name}</p>
                      </div>
                      <p className="text-xs" style={{ color: '#c9c9c9' }}>{room.bedrooms} bed · sleeps {room.max_guests}</p>
                    </div>
                  }
                />
                <div className="mt-5 flex flex-1 flex-col">
                  <p className="line-clamp-2 text-sm leading-relaxed" style={{ color: '#9a9a9a' }}>{room.description}</p>
                  <div className="mt-5 flex items-center justify-between pt-4" style={{ borderTop: '1px solid rgba(255,255,255,0.07)' }}>
                    <div>
                      <p className="eyebrow mb-1" style={{ color: '#7a7a7a' }}>{bookable ? 'Per night' : 'Rates'}</p>
                      <p className="font-serif text-xl" style={{ color: '#F9F9F9' }}>
                        {bookable ? `₦${room.price_per_night.toLocaleString()}` : 'On request'}
                      </p>
                    </div>
                    <Link
                      to={bookable ? `/book?type=stay&room=${room.id}` : '/contact'}
                      className="inline-flex h-10 items-center gap-2 px-5 text-sm transition-colors"
                      style={{ border: '1px solid rgba(201,168,76,0.35)', color: '#C9A84C' }}
                      onMouseEnter={e => { e.currentTarget.style.backgroundColor = '#C9A84C'; e.currentTarget.style.color = '#050505'; }}
                      onMouseLeave={e => { e.currentTarget.style.backgroundColor = 'transparent'; e.currentTarget.style.color = '#C9A84C'; }}
                    >
                      {bookable ? 'Reserve' : 'Enquire'} <ArrowRight size={14} />
                    </Link>
                  </div>
                </div>
              </motion.div>
            ))}
          </div>

          <div className="mt-14">
            <Link
              to="/rooms"
              className="inline-flex h-12 items-center gap-2 px-8 text-sm transition-colors"
              style={{ border: '1px solid rgba(255,255,255,0.14)', color: '#F9F9F9' }}
              onMouseEnter={e => { e.currentTarget.style.borderColor = '#C9A84C'; e.currentTarget.style.color = '#C9A84C'; }}
              onMouseLeave={e => { e.currentTarget.style.borderColor = 'rgba(255,255,255,0.14)'; e.currentTarget.style.color = '#F9F9F9'; }}
            >
              See all apartments <ArrowRight size={14} />
            </Link>
          </div>
        </div>
      </section>

      {/* The strip. It runs edge to edge, paused on hover, and it is the one
          part of the page that keeps moving while you read the rest. */}
      <section aria-label="Photographs of the apartments and the fleet" className="pb-24">
        <ImageMarquee images={GALLERY.slice(0, 10)} seconds={64} />
      </section>

      {/* Who we are. The photograph is layered the same way as the apartment
          cards so the page feels like one construction, not a template. */}
      <section className="mx-6 mb-24 lg:mx-16">
        <div className="grid grid-cols-1 md:grid-cols-2">
          <LayeredImage
            src="/gallery/dining.jpg"
            alt="The dining room of a Frensic apartment: a marble table, six chairs and a marble feature wall"
            aspect="aspect-[4/3] md:aspect-auto md:min-h-[480px]"
            depth={20}
          />
          <div className="flex flex-col justify-center px-8 py-14 md:px-14" style={{ backgroundColor: '#0b0b0b' }}>
            <p className="eyebrow mb-4" style={{ color: '#C9A84C' }}>Who We Are</p>
            <h2 className="mb-6 font-serif font-light text-3xl leading-tight" style={{ color: '#F9F9F9' }}>
              Run by people who live here, not by a call centre.
            </h2>
            <p className="mb-8 text-sm leading-relaxed" style={{ color: '#9a9a9a' }}>
              Frensic is a small Abuja hospitality company. We keep a handful of apartments and cars, and we look after both ourselves: the same people who answer your first question hand over the keys.
            </p>
            <ul className="mb-9 space-y-3">
              {[
                'Furnished apartments, serviced daily',
                'Chauffeur-driven cars, fuel and driver included',
                'One number for the whole stay',
              ].map(item => (
                <li key={item} className="flex items-center gap-3 text-sm" style={{ color: '#c4c4c4' }}>
                  <span className="h-1 w-1 rounded-full" style={{ backgroundColor: '#C9A84C' }} />
                  {item}
                </li>
              ))}
            </ul>
            <Link
              to="/about"
              className="inline-flex h-12 w-fit items-center gap-2 px-8 text-sm font-medium transition-colors"
              style={{ backgroundColor: '#C9A84C', color: '#050505' }}
              onMouseEnter={e => { e.currentTarget.style.backgroundColor = '#b8963f'; }}
              onMouseLeave={e => { e.currentTarget.style.backgroundColor = '#C9A84C'; }}
            >
              More about us <ArrowRight size={14} />
            </Link>
          </div>
        </div>
      </section>

      {/* The gallery. A coverflow carousel of the property's own photographs,
          with a wall of the rest beneath it: the carousel is what you look at,
          the wall is what you browse. */}
      <section className="px-6 pb-24 lg:px-16" aria-labelledby="gallery-heading">
        <div className="mx-auto max-w-7xl">
          <div className="mb-10 flex flex-wrap items-end justify-between gap-6">
            <div>
              <p className="eyebrow mb-3" style={{ color: '#C9A84C' }}>The Place</p>
              <h2 id="gallery-heading" className="font-serif font-light" style={{ color: '#F9F9F9', fontSize: 'clamp(1.8rem, 3.4vw, 2.8rem)' }}>
                What it looks like when you arrive
              </h2>
            </div>
            <p className="max-w-sm text-sm leading-relaxed" style={{ color: '#9a9a9a' }}>
              {hasOwnPhotos
                ? gallery.length === 1
                  ? 'The building itself, photographed on the street. The interiors that follow are the Abuja apartments, shown for the standard the Uyo rooms are being finished to.'
                  : `Photographs of the ${location.name} property, nothing staged and nothing borrowed from another hotel.`
                : 'Nineteen photographs of the apartments in Durumi, taken as they are handed over. Nothing here is a render, and nothing is borrowed from another hotel.'}
            </p>
          </div>

          <GalleryCarousel shots={hasOwnPhotos ? [...gallery, ...ABUJA_INTERIORS] : gallery} seconds={6.5} />

          <div className="mt-16">
            <PhotoWall columns={wall} />
          </div>

          <div className="mt-10 flex flex-wrap items-center gap-4">
            <Link
              to="/rooms"
              className="inline-flex h-12 items-center gap-2 px-8 text-sm transition-colors"
              style={{ border: '1px solid rgba(255,255,255,0.14)', color: '#F9F9F9' }}
              onMouseEnter={e => { e.currentTarget.style.borderColor = '#C9A84C'; e.currentTarget.style.color = '#C9A84C'; }}
              onMouseLeave={e => { e.currentTarget.style.borderColor = 'rgba(255,255,255,0.14)'; e.currentTarget.style.color = '#F9F9F9'; }}
            >
              See the apartments <ArrowRight size={14} />
            </Link>
            <Link
              to="/cars"
              className="inline-flex h-12 items-center gap-2 px-8 text-sm transition-colors"
              style={{ color: '#C9A84C' }}
            >
              And the cars <ArrowRight size={14} />
            </Link>
          </div>
        </div>
      </section>

      {/* Guest words. The quote card lifts off the page rather than sliding in
          flat, which is the one place on the page a card should feel physical. */}
      <section className="px-6 py-24 lg:px-16">
        <div className="mx-auto max-w-7xl">
          <div className="mb-14 grid grid-cols-1 items-end gap-8 md:grid-cols-2">
            <div>
              <p className="eyebrow mb-3" style={{ color: '#C9A84C' }}>In Their Words</p>
              <h2 className="font-serif font-light" style={{ color: '#F9F9F9', fontSize: 'clamp(1.9rem, 3.2vw, 2.9rem)', maxWidth: '20ch' }}>
                What guests say once they have stayed
              </h2>
            </div>
            <p className="max-w-md text-sm leading-relaxed" style={{ color: '#9a9a9a' }}>
              Every review here is from a completed stay and is read by us before it appears. We publish the reserved ones too.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {TESTIMONIALS.slice(0, 2).map((t, i) => (
              <TestimonialCard key={t.id} testimonial={t} index={i} />
            ))}
          </div>

          <div className="mt-10 flex flex-wrap items-center gap-4">
            <Link
              to="/reviews"
              className="inline-flex h-12 items-center gap-2 px-8 text-sm transition-colors"
              style={{ border: '1px solid rgba(255,255,255,0.14)', color: '#F9F9F9' }}
              onMouseEnter={e => { e.currentTarget.style.borderColor = '#C9A84C'; e.currentTarget.style.color = '#C9A84C'; }}
              onMouseLeave={e => { e.currentTarget.style.borderColor = 'rgba(255,255,255,0.14)'; e.currentTarget.style.color = '#F9F9F9'; }}
            >
              Read all reviews <ArrowRight size={14} />
            </Link>
            <a
              href={`tel:${(location?.phone?.[0] || '+2348037068065').replace(/\s/g, '')}`}
              className="inline-flex h-12 items-center gap-2 px-8 text-sm transition-colors"
              style={{ color: '#C9A84C' }}
            >
              <Phone size={14} /> +234 803 706 8065
            </a>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="px-6 py-24 lg:px-16" style={{ borderTop: '1px solid rgba(255,255,255,0.05)' }}>
        <div className="mx-auto grid max-w-6xl grid-cols-1 gap-12 md:grid-cols-[0.8fr_1.2fr]">
          <div>
            <p className="eyebrow mb-3" style={{ color: '#C9A84C' }}>Questions</p>
            <h2 className="font-serif font-light" style={{ color: '#F9F9F9', fontSize: 'clamp(1.8rem, 3.2vw, 2.6rem)' }}>
              Before you book
            </h2>
            <p className="mt-4 text-sm leading-relaxed" style={{ color: '#9a9a9a' }}>
              If your question is not here, call us. Someone answers, and it is someone who knows the apartments.
            </p>
          </div>

          <div>
            {FAQS.map((faq, i) => {
              const open = activeFaq === i;
              return (
                <div key={faq.q} style={{ borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
                  <button
                    type="button"
                    aria-expanded={open}
                    className="flex w-full items-center justify-between gap-4 py-5 text-left"
                    onClick={() => setActiveFaq(open ? null : i)}
                  >
                    <span className="text-base" style={{ color: '#F9F9F9' }}>{faq.q}</span>
                    {open
                      ? <Minus size={16} className="flex-shrink-0" style={{ color: '#C9A84C' }} />
                      : <Plus size={16} className="flex-shrink-0" style={{ color: '#8a8a8a' }} />}
                  </button>
                  {open && (
                    <p className="pb-5 text-sm leading-relaxed" style={{ color: '#9a9a9a' }}>{faq.a}</p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Find us. Address, landmark, telephone and a map that is generated from
          the same address string, so there is one place to correct it. */}
      <section className="px-6 pb-20 lg:px-16" aria-labelledby="find-us">
        <div className="mx-auto max-w-7xl">
          <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="eyebrow mb-3" style={{ color: '#C9A84C' }}>Find us</p>
              <h2 id="find-us" className="font-serif font-light" style={{ color: '#F9F9F9', fontSize: 'clamp(1.7rem, 3.2vw, 2.5rem)' }}>
                {location.name}, street by street
              </h2>
            </div>
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location.mapQuery)}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 text-sm underline decoration-dotted underline-offset-4"
              style={{ color: '#C9A84C' }}
            >
              Open in Google Maps <ArrowRight size={13} />
            </a>
          </div>
          <div className="frensic-find-grid grid grid-cols-1 gap-3 lg:grid-cols-5">
            <div className="flex flex-col gap-3 lg:col-span-2">
              <div className="p-6" style={{ border: '1px solid rgba(255,255,255,0.08)', backgroundColor: '#080808' }}>
                <p className="eyebrow mb-3" style={{ color: '#8a8a8a' }}>Address</p>
                <p className="text-sm leading-relaxed" style={{ color: '#F9F9F9' }}>{location.address.full}</p>
                <p className="mt-3 text-sm leading-relaxed" style={{ color: '#9a9a9a' }}>{locationLandmark(location)}</p>
              </div>
              <div className="p-6" style={{ border: '1px solid rgba(255,255,255,0.08)', backgroundColor: '#080808' }}>
                <p className="eyebrow mb-3" style={{ color: '#8a8a8a' }}>Telephone</p>
                <div className="flex flex-col gap-1">
                  {location.phone.map(number => (
                    <a key={number} href={`tel:${number.replace(/\s/g, '')}`} className="text-sm" style={{ color: '#F9F9F9' }}>
                      {number}
                    </a>
                  ))}
                </div>
                <p className="mt-3 text-sm leading-relaxed" style={{ color: '#9a9a9a' }}>{location.hours}</p>
              </div>
            </div>
            <div className="overflow-hidden lg:col-span-3" style={{ border: '1px solid rgba(255,255,255,0.08)', minHeight: 300 }}>
              <iframe
                title={`Map showing ${location.name}`}
                src={locationMapUrl(location)}
                width="100%"
                height="100%"
                style={{ border: 0, minHeight: 300, filter: 'grayscale(1) invert(0.92) contrast(0.9)' }}
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Closing strip. The last four photographs, each lifting out of the row
          on hover: the final small piece of depth before the footer. */}
      <div className="frensic-closing-grid grid grid-cols-2 gap-1 px-1 pb-1 md:grid-cols-4">
        {closing.map(shot => (
          <Link key={shot.src} to="/rooms" className="group relative aspect-square overflow-hidden">
            <img
              src={shot.thumb}
              alt={shot.alt}
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.06]"
            />
            <span
              className="absolute inset-x-0 bottom-0 p-3 text-xs opacity-0 transition-opacity duration-300 group-hover:opacity-100"
              style={{ background: 'linear-gradient(to top, rgba(5,5,5,0.9), transparent)', color: '#e2e2e2' }}
            >
              {shot.caption}
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}

// Shown instead of the search bar where a city cannot take bookings yet.
function UyoNotice({ location }) {
  return (
    <div
      className="flex flex-col items-start gap-4 p-6 text-left sm:flex-row sm:items-center sm:justify-between"
      style={{ backgroundColor: 'rgba(5,5,5,0.86)', border: '1px solid rgba(201,168,76,0.28)', backdropFilter: 'blur(20px)' }}
    >
      <div>
        <p className="eyebrow mb-2" style={{ color: '#C9A84C' }}>Not taking bookings yet</p>
        <p className="text-sm leading-relaxed" style={{ color: '#c4c4c4' }}>
          We are furnishing the Uyo apartments now. Leave your number and we will call you before we publish dates.
        </p>
      </div>
      <a
        href={`tel:${(location?.phone?.[0] || '+2348037068065').replace(/\s/g, '')}`}
        className="inline-flex h-12 flex-shrink-0 items-center gap-2 px-7 text-sm font-medium"
        style={{ backgroundColor: '#C9A84C', color: '#050505' }}
      >
        <Phone size={14} /> Call us
      </a>
    </div>
  );
}

function TestimonialCard({ testimonial, index }) {
  const tilt = useTilt({ max: 6, scale: 1.012 });
  return (
    <motion.div
      {...tilt}
      initial={{ opacity: 0, y: 22 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-60px' }}
      transition={{ duration: 0.7, delay: index * 0.1, ease: [0.22, 1, 0.36, 1] }}
      className="frensic-motion relative p-8"
      style={{
        backgroundColor: '#0a0a0a',
        border: '1px solid rgba(255,255,255,0.07)',
        transformStyle: 'preserve-3d',
        transform: 'rotateX(var(--tilt-x, 0deg)) rotateY(var(--tilt-y, 0deg)) scale(var(--lift, 1))',
        transition: 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1)',
      }}
    >
      <div className="mb-5 flex items-center gap-4">
        <img src={testimonial.avatar_url} alt="" className="h-12 w-12 rounded-full object-cover" />
        <div>
          <p className="font-serif text-lg" style={{ color: '#C9A84C' }}>{testimonial.headline}</p>
          <p className="text-xs" style={{ color: '#8a8a8a' }}>{testimonial.guest_name} · {testimonial.guest_title}</p>
        </div>
      </div>
      <p className="text-sm leading-relaxed" style={{ color: '#b8b8b8' }}>&ldquo;{testimonial.body}&rdquo;</p>
      <div className="mt-6 flex gap-1" style={{ borderTop: '1px solid rgba(255,255,255,0.06)', paddingTop: '1rem' }}>
        {Array.from({ length: testimonial.rating }).map((_, i) => (
          <Star key={i} size={12} fill="#C9A84C" color="#C9A84C" />
        ))}
      </div>
    </motion.div>
  );
}
