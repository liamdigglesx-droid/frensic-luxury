import { motion } from 'framer-motion';

/**
 * The masthead every public page shares.
 *
 * Before this, each page invented its own hero: some had a 7rem tracked-out
 * word in capitals, others none at all, and the type scale changed three times
 * down a single page. One header, one scale, one rhythm.
 */
export default function PageHeader({ eyebrow = null, title, intro = null, image = null, children = null, align = 'left' }) {
  return (
    <section
      className="relative flex min-h-[34vh] items-end overflow-hidden pb-10 pt-28 sm:min-h-[42vh] sm:pb-14 sm:pt-36"
      style={{
        backgroundImage: image ? `url(${image})` : undefined,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundColor: '#080808',
      }}
    >
      {image && (
        <div
          className="absolute inset-0"
          style={{ background: 'linear-gradient(to bottom, rgba(5,5,5,0.55), rgba(5,5,5,0.94))' }}
        />
      )}
      <div
        className={`relative z-10 w-full px-6 lg:px-16 ${align === 'center' ? 'text-center' : ''}`}
      >
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
          className={`mx-auto max-w-6xl ${align === 'center' ? 'max-w-3xl' : ''}`}
        >
          {eyebrow && (
            <p className="eyebrow mb-4" style={{ color: '#C9A84C' }}>{eyebrow}</p>
          )}
          <h1
            className="font-serif font-light leading-[1.08]"
            style={{ color: '#F9F9F9', fontSize: 'clamp(1.85rem, 5.4vw, 3.4rem)', letterSpacing: '-0.015em' }}
          >
            {title}
          </h1>
          {intro && (
            <p
              className={`mt-4 max-w-2xl text-[0.95rem] leading-relaxed sm:mt-5 sm:text-base ${align === 'center' ? 'mx-auto' : ''}`}
              style={{ color: '#a5a5a5' }}
            >
              {intro}
            </p>
          )}
          {children}
        </motion.div>
      </div>
    </section>
  );
}
