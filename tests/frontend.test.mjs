import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { JSDOM, VirtualConsole } from 'jsdom';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = {
  'import.meta.env': JSON.stringify({
    VITE_SUPABASE_URL: 'https://example.invalid', VITE_SUPABASE_PUBLISHABLE_KEY: 'public-anon-key', VITE_SUPABASE_ANON_KEY: 'public-anon-key',
    VITE_PAYSTACK_PUBLIC_KEY: 'pk_test_fake', VITE_BASE44_APP_ID: '', VITE_BASE44_FUNCTIONS_VERSION: '', VITE_BASE44_APP_BASE_URL: '',
    MODE: 'test', DEV: false, PROD: true,
  }),
};

async function bundle(entry, plugins = [], source) {
  const result = await build({
    entryPoints: source ? undefined : [path.join(root, entry)],
    stdin: source ? { contents: source, resolveDir: root, loader: 'jsx' } : undefined,
    bundle: true, write: false, format: 'iife', platform: 'browser',
    jsx: 'automatic', alias: { '@': path.join(root, 'src') }, define: env,
    loader: { '.css': 'empty', '.png': 'dataurl', '.jpg': 'dataurl', '.svg': 'dataurl' }, plugins,
  });
  return result.outputFiles[0].text;
}

function dom(externalCalls = null) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => errors.push(error));
  const window = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: 'https://example.test/', pretendToBeVisual: true, runScripts: 'outside-only', virtualConsole,
  }).window;
  window.fetch = async (url, options = {}) => {
    if (!externalCalls) throw new Error('offline test');
    externalCalls.push({ url: String(url), body: options.body });
    return { ok: true, status: 200, json: async () => ({ booking: { id: 'b1', booking_reference: 'FL-6D029A2D', booking_type: 'stay', payment_status: 'pending', item_name: 'Royal Haven', start_date: '2026-12-20', end_date: '2026-12-22', total_amount: 500000, guest_email: 'guest@example.com' } }) };
  };
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  window.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
  window.scrollTo = () => {};
  return { window, errors };
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

test('application boots, gates an unchosen catalog, and routes after a location choice', async () => {
  const { window, errors } = dom();
  window.eval(await bundle('src/main.jsx'));
  await wait(250);
  assert.ok(window.document.querySelector('#root').children.length > 0);
  assert.ok(!errors.some(error => /ReferenceError|v is not defined/.test(String(error))));

  for (const path of ['/rooms', '/cars', '/book', '/abuja', '/uyo']) {
    window.history.pushState({}, '', path);
    window.dispatchEvent(new window.PopStateEvent('popstate'));
    await wait(220);
    assert.match(window.document.body.textContent, /Pick a location first/, `${path} asks for a location`);
    assert.doesNotMatch(window.document.body.textContent, /Royal Haven|Luxe Manor|Luxurious Style|Premium Style/, `${path} leaks no inventory`);
  }

  // Choosing from the gate returns to the requested catalog with Abuja's own
  // inventory, rather than exposing the old unscoped default.
  window.history.pushState({}, '', '/rooms');
  window.dispatchEvent(new window.PopStateEvent('popstate'));
  await wait(220);
  window.document.querySelector('[aria-label="Choose Abuja"]').click();
  await wait(600);
  assert.equal(window.sessionStorage.getItem('frensic_location'), 'abuja');
  assert.match(window.document.body.textContent, /Royal Haven|Luxe Manor/);

  window.history.pushState({}, '', '/book');
  window.dispatchEvent(new window.PopStateEvent('popstate'));
  await wait(250);
  assert.match(window.document.body.textContent, /Apartment|Car|Book/i);
  window.close();
});

test('return URLs cannot redirect off-origin and guest tokens stay session-scoped', async () => {
  const { window } = dom();
  globalThis.window = window;
  globalThis.sessionStorage = window.sessionStorage;
  const { safeReturnTo } = await import('../src/lib/authReturnTo.js');
  const { rememberGuestBooking, guestBookingToken } = await import('../src/lib/guestBookings.js');
  window.history.pushState({}, '', '/login?next=%2F%2Fevil.example%2Fphish');
  assert.equal(safeReturnTo('/staff'), '/staff');
  window.history.pushState({}, '', '/login?next=%2Fstaff%3Ftab%3Dbookings');
  assert.equal(safeReturnTo('/'), '/staff?tab=bookings');
  rememberGuestBooking({ id: 'booking-1', guest_access_token: 'secret-token' });
  assert.equal(guestBookingToken('booking-1'), 'secret-token');
  assert.equal(guestBookingToken('missing'), null);
  window.close();
});

test('Paystack checkout uses the official SDK and kobo amounts', async () => {
  const plugin = {
    name: 'mock-paystack', setup(build) {
      build.onResolve({ filter: /^@paystack\/inline-js$/ }, () => ({ path: 'paystack', namespace: 'mock' }));
      build.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({ contents: `export default class PaystackPop { newTransaction(options) { globalThis.__paystackOptions = options; options.onSuccess({ reference: options.reference }); } }`, loader: 'js' }));
    },
  };
  const result = await build({
    stdin: { contents: `import { initPaystack } from './src/lib/paystack.js'; globalThis.initPaystack = initPaystack;`, resolveDir: root, loader: 'js' },
    bundle: true, write: false, format: 'iife', platform: 'browser', define: env, plugins: [plugin],
  });
  const { window } = dom();
  window.eval(result.outputFiles[0].text);
  const resultPromise = new Promise((resolve, reject) => window.initPaystack({ email: 'guest@example.com', amount: 500000, ref: 'FRENSIC_TEST', onSuccess: resolve, onClose: () => reject(new Error('cancelled')) }));
  assert.equal((await resultPromise).reference, 'FRENSIC_TEST');
  assert.equal(window.__paystackOptions.amount, 50000000);
  assert.equal(window.__paystackOptions.reference, 'FRENSIC_TEST');
  window.close();
});

function authFormMocks() {
  const modules = {
    '@/api/base44Client': `export const base44 = {
      functions: { async invoke(...args) { globalThis.__adminCalls.push(args); return { data: { sessionToken: 'fake-session' } }; } },
      entities: { Booking: { async filter() { return []; } } },
    };`,
    '@/lib/AuthContext': `export const useAuth = () => ({ user: null, logout() {} });`,
    '@supabase/supabase-js': `export const createClient = () => ({
      auth: {
        async signInWithOtp(options) { globalThis.__otpCalls.push(['send', options]); return { error: null }; },
        async verifyOtp(options) { globalThis.__otpCalls.push(['verify', options]); return { error: null }; },
      },
    });`,
  };
  return {
    name: 'auth-form-mocks', setup(build) {
      build.onResolve({ filter: /^(@\/api\/base44Client|@\/lib\/AuthContext|@supabase\/supabase-js)$/ }, args => ({ path: args.path, namespace: 'auth-mock' }));
      build.onLoad({ filter: /.*/, namespace: 'auth-mock' }, args => ({ contents: modules[args.path], loader: 'js' }));
    },
  };
}

function setInput(window, input, value) {
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value);
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
}

async function mountForm(window, component, exportName) {
  const source = `import React from 'react'; import { createRoot } from 'react-dom/client'; import Component from './${component}';
    const root = createRoot(document.getElementById('root')); root.render(React.createElement(Component, { onSuccess() { globalThis.__formSuccess = true; } })); globalThis.__unmount = () => root.unmount();`;
  window.__adminCalls = [];
  window.__otpCalls = [];
  window.eval(await bundle(null, [authFormMocks()], source));
  await wait(100);
  assert.ok(window.document.querySelector('form'), `${exportName} renders`);
}

test('admin password form matches the API minimum before submitting a replacement', async () => {
  const { window, errors } = dom();
  await mountForm(window, 'src/components/admin/AdminPasswordForm.jsx', 'AdminPasswordForm');
  const document = window.document;
  const submit = () => document.querySelector('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  setInput(window, document.querySelector('#admin-currentPassword'), 'fake-current-password');
  setInput(window, document.querySelector('#admin-newPassword'), '12345678901');
  setInput(window, document.querySelector('#admin-confirmPassword'), '12345678901');
  submit(); await wait(50);
  assert.equal(window.__adminCalls.length, 0);
  assert.match(document.querySelector('[role="alert"]').textContent, /at least 12/);
  setInput(window, document.querySelector('#admin-newPassword'), '123456789012');
  setInput(window, document.querySelector('#admin-confirmPassword'), '123456789012');
  submit(); await wait(50);
  assert.equal(window.__adminCalls.length, 1);
  assert.equal(window.__adminCalls[0][1].newPassword, '123456789012');
  assert.equal(window.__formSuccess, true);
  assert.deepEqual(errors, []);
  window.__unmount(); window.close();
});

test('booking lookup uses the reference and email, and preserves the OTP helpers', async () => {
  const { normalizeEmailOtp, isEmailOtp } = await import('../src/lib/authValidation.js');
  assert.equal(normalizeEmailOtp('0123 4567'), '01234567');
  assert.equal(isEmailOtp('123456'), true);
  assert.equal(isEmailOtp('12345'), false);

  const calls = [];
  const { window, errors } = dom(calls);
  await mountForm(window, 'src/pages/MyBookings.jsx', 'MyBookings');
  const document = window.document;
  const form = document.querySelector('form');
  // Guests are no longer asked for an emailed code: the form takes a reference.
  assert.equal(document.querySelector('[aria-label="Email verification code"]'), null);
  assert.ok(document.querySelector('[aria-label="Booking reference"]'));
  setInput(window, document.querySelector('[aria-label="Booking reference"]'), 'fl 6d029a2d');
  setInput(window, document.querySelector('[aria-label="Booking email"]'), 'Guest@Example.com');
  form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await wait(80);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/api\/lookupBooking$/);
  assert.deepEqual(JSON.parse(calls[0].body), { reference: 'FL 6D029A2D', email: 'guest@example.com' });
  assert.deepEqual(errors, []);
  window.__unmount(); window.close();
});

test('one type system is used everywhere, with no leftover families', async () => {
  const fs = await import('node:fs/promises');
  const css = await fs.readFile('src/index.css', 'utf8');
  // Exactly two families are loaded: the display serif and the body sans.
  const loaded = [...css.matchAll(/family=([A-Za-z+]+):/g)].map(match => match[1].replaceAll('+', ' '));
  assert.deepEqual(loaded.sort(), ['Fraunces', 'Manrope']);
  assert.match(css, /--font-heading: 'Fraunces'/);
  assert.match(css, /--font-body: 'Manrope'/);
  // The old override forced every caption to 14px, which is what made the
  // layouts look auto-generated. Type now keeps its intended scale.
  assert.equal(/font-size: 14px !important/.test(css), false);

  const tailwind = await fs.readFile('tailwind.config.js', 'utf8');
  assert.equal(/Cormorant|'Inter'/.test(tailwind), false, 'tailwind must not fall back to the previous families');

  // Nothing may reach for a platform font directly.
  const walk = async dir => {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const files = [];
    for (const entry of entries) {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) files.push(...await walk(path));
      else if (/\.(jsx?|css)$/.test(entry.name)) files.push(path);
    }
    return files;
  };
  const sources = await walk('src');
  const offenders = [];
  for (const file of sources) {
    const text = await fs.readFile(file, 'utf8');
    if (/Cormorant|'Inter,|fontFamily: 'Inter/.test(text)) offenders.push(file);
  }
  assert.deepEqual(offenders, []);
});

test('every public page shares one masthead component', async () => {
  const fs = await import('node:fs/promises');
  for (const page of ['Rooms', 'Cars', 'Reviews', 'Contact', 'About']) {
    const source = await fs.readFile(`src/pages/${page}.jsx`, 'utf8');
    assert.match(source, /PageHeader|font-serif font-light/, `${page} uses the shared type scale`);
    // The duplicated "Home / X" breadcrumb styled as a hero is gone.
    assert.equal(/Home \/ [A-Z]/.test(source), false, `${page} has no invented breadcrumb`);
  }
});

test('the 3D layers tilt towards the pointer and reset when it leaves', async () => {
  const source = `import React from 'react';
    import { createRoot } from 'react-dom/client';
    import { useTilt } from './src/lib/threeD.js';
    function Probe() {
      const tilt = useTilt({ max: 8, scale: 1.02 });
      return React.createElement('div', { ...tilt, id: 'card', style: { width: 200, height: 100 } }, 'card');
    }
    const root = createRoot(document.getElementById('root'));
    root.render(React.createElement(Probe));
    globalThis.__unmount = () => root.unmount();`;
  const { window } = dom([]);
  window.eval(await bundle(null, [], source));
  await wait(120);
  const card = window.document.querySelector('#card');
  assert.ok(card, 'the card renders');
  // jsdom has no layout, so give the element a real box to measure.
  card.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100, x: 0, y: 0 });

  card.dispatchEvent(new window.MouseEvent('pointermove', { clientX: 200, clientY: 0, bubbles: true }));
  await wait(20);
  const tiltY = card.style.getPropertyValue('--tilt-y');
  const tiltX = card.style.getPropertyValue('--tilt-x');
  assert.notEqual(tiltY, '', 'pointer movement sets a Y rotation');
  assert.ok(parseFloat(tiltY) > 0, 'moving right tilts towards the pointer');
  assert.ok(parseFloat(tiltX) > 0, 'moving up tilts the top towards the viewer');
  assert.equal(card.style.getPropertyValue('--glare'), '1');

  // jsdom has no PointerEvent, and React routes enter/leave through its own
  // synthetic plugin, so the reset is exercised through the blur path the hook
  // wires to the same handler.
  card.dispatchEvent(new window.FocusEvent('focusout', { bubbles: true }));
  await wait(20);
  assert.equal(card.style.getPropertyValue('--tilt-y'), '0deg');
  assert.equal(card.style.getPropertyValue('--tilt-x'), '0deg');
  assert.equal(card.style.getPropertyValue('--lift'), '1');
  window.close();
});

test('the home page is illustrated with the property\'s own photographs', async () => {
  const fs = await import('node:fs/promises');
  const home = await fs.readFile('src/pages/Home.jsx', 'utf8');
  const city = await fs.readFile('src/pages/CityServices.jsx', 'utf8');
  const bar = await fs.readFile('src/components/CityBar.jsx', 'utf8');
  const uyoPageForBar = await fs.readFile('src/pages/Uyo.jsx', 'utf8');
  const gallery = await fs.readFile('src/lib/gallery.js', 'utf8');

  // The photographs are the real ones, served from the site, not stock links.
  assert.match(home, /import \{ GALLERY \} from '@\/lib\/gallery'/);
  assert.match(city, /<GalleryCarousel shots=\{hasOwnPhotos \?/, 'the carousel is on the services page');
  assert.match(city, /<ImageMarquee images=\{GALLERY\.slice/, 'the strip uses the same photographs');
  assert.match(city, /<PhotoWall columns=\{wall\}/, 'the wall is still there');
  assert.equal(/media\.base44\.com|images\.unsplash\.com/.test(home + city), false, 'no borrowed imagery');

  // Every plate needs a real description: a wall of empty alts is how a
  // gallery reads as decoration rather than as the place itself.
  const entries = [...gallery.matchAll(/photo\('([^']+)', '([^']+)', '([^']+)'/g)]
    .map(([, slug, , alt]) => ({ slug, alt }));
  assert.ok(entries.length >= 18, `expected the full set of photographs, found ${entries.length}`);
  assert.deepEqual(entries.filter(({ alt }) => alt.length < 20).map(({ slug }) => slug), [], 'every photograph has a real description');

  // The files the gallery names must exist, at both sizes.
  for (const { slug } of entries) {
    for (const suffix of ['', '-sm']) {
      await fs.access(`public/gallery/${slug}${suffix}.jpg`).catch(() => {
        throw new Error(`missing photograph: public/gallery/${slug}${suffix}.jpg`);
      });
    }
  }
});

test('the carousel is a carousel: it advances, it stops, it can be driven', async () => {
  const fs = await import('node:fs/promises');
  const source = await fs.readFile('src/components/three/GalleryCarousel.jsx', 'utf8');

  // It turns on its own, but never while someone is looking at a photograph.
  assert.match(source, /window\.setInterval/);
  assert.match(source, /if \(reduced \|\| paused \|\| open\) return undefined/);
  assert.match(source, /onMouseEnter=\{\(\) => setPaused\(true\)\}/);
  // It can be driven with the keyboard.
  assert.match(source, /event\.key === 'ArrowLeft'/);
  assert.match(source, /event\.key === 'ArrowRight'/);
  // And it opens the photograph full screen.
  assert.match(source, /setOpen\(true\)/);
  assert.match(source, /role="dialog"/);

  // The stage is a real 3D strip: plates move on Z and rotate in space.
  assert.match(source, /perspective: '1600px'/);
  assert.match(source, /rotateY: offset \* -24/);
  // A CSS filter flattens 3D rendering, which is what made the active plate
  // sit behind its neighbours: translateZ stopped mattering and the plates were
  // painted in DOM order. Depth must be expressed as stacking order instead.
  assert.equal(/filter: offset === 0/.test(source), false, 'no filter on the plates');
  assert.match(source, /zIndex: distance === 0 \? 30 : 20 - distance/);
  // The welcome screen carries the property behind it, not a black rectangle.
  const home = await fs.readFile('src/pages/Home.jsx', 'utf8');
  assert.match(home, /function Backdrop\(/, 'the home page has a photographic backdrop');
  assert.match(home, /const GREETING = \[/, 'the greeting is the text that types itself');
  const css = await fs.readFile('src/index.css', 'utf8');
  assert.match(css, /\.frensic-greeting-name[\s\S]{0,400}font-weight: 700/, 'the greeting is set bold');
  assert.match(home, /GALLERY\[0\]\.src/, 'the backdrop uses the property\'s own photographs');
  // The wrapped offset keeps the strip endless in both directions.
  assert.match(source, /if \(offset > count \/ 2\) offset -= count/);
});

test('the phone layout keeps the hero clear of the fixed navbar and the booking bar on screen', async () => {
  const fs = await import('node:fs/promises');
  const hero = await fs.readFile('src/components/three/HeroScene.jsx', 'utf8');
  // The copy used to be pinned to the bottom of the viewport (justify-end),
  // which pushed the headline up underneath the fixed navbar on a phone.
  assert.equal(/items-center justify-end/.test(hero), false, 'hero copy must not be bottom-pinned');
  assert.match(hero, /justify-center px-5/);
  // The copy's top padding is no longer a Tailwind class: it is one rule that
  // adds the city bar and the navbar, so neither can overlap it.
  assert.match(hero, /className="frensic-hero-copy/);
  assert.equal(/pt-20|pt-32/.test(hero), false, 'the fixed top padding is gone');
  assert.match(hero, /min-h-\[100svh\]/);
  // The photograph controls were drawn over the booking button.
  assert.equal(/bottom-4 left-1\/2/.test(hero), false, 'slide controls stay off the phone layout');

  const engine = await fs.readFile('src/components/BookingEngine.jsx', 'utf8');
  // Stacking all four fields into one column made the search bar taller than
  // the screen. Dates now share a row on a phone.
  assert.match(engine, /grid grid-cols-2 gap-0 sm:grid-cols-4/);
  assert.equal(/grid grid-cols-1 sm:grid-cols-4/.test(engine), false);
  // The primary action spans the full width and is a comfortable tap target.
  assert.match(engine, /col-span-2 flex min-h-\[3\.5rem\]/);

  const nav = await fs.readFile('src/components/Navbar.jsx', 'utf8');
  assert.match(nav, /h-12 w-auto object-contain lg:h-\[5\.45rem\]/, 'the mark is smaller on a phone');
  assert.match(nav, /h-20 items-center justify-between px-5/, 'a shorter bar leaves the hero more room');
  // A scrim keeps the mark legible over the photograph before the bar fills in.
  assert.match(nav, /linear-gradient\(to bottom, rgba\(5,5,5,0\.72\)/);
});

test('the home page is the welcome: photographs, the greeting, and a choice of city', async () => {
  const source = `import React from 'react'; import { createRoot } from 'react-dom/client';
    import { MemoryRouter } from 'react-router-dom';
    import Home from './src/pages/Home.jsx';
    const root = createRoot(document.getElementById('root'));
    root.render(React.createElement(MemoryRouter, null, React.createElement(Home)));`;
  const { window, errors } = dom([]);
  window.eval(await bundle(null, [], source));
  await wait(300);
  const document = window.document;
  const text = document.body.textContent;

  // The greeting, in full. The h1 carries it as one accessible name, because the
  // white line is typed letter by letter underneath.
  assert.equal(document.querySelector('h1').getAttribute('aria-label'), 'Welcome to Frensic Luxury Apartments');
  assert.equal(document.querySelector('h1').getAttribute('aria-label'), 'Welcome to Frensic Luxury Apartments');
  assert.match(text, /Choose your location/i);

  // Both cities are offered and both are choosable: Uyo opens its own services
  // page, it simply cannot take a booking yet.
  const abuja = document.querySelector('[aria-label="Choose Abuja"]');
  const uyo = document.querySelector('[aria-label="Choose Uyo"]');
  assert.ok(abuja, 'Abuja can be chosen');
  assert.ok(uyo, 'Uyo can be chosen');
  assert.equal(uyo.disabled, false, 'Uyo is selectable so its services can be seen');

  // The photographs are behind the greeting on a black overlay, not a flat wash.
  const images = [...document.querySelectorAll('img')].map(img => img.getAttribute('src'));
  assert.ok(images.some(src => /\/gallery\/.*\.jpg/.test(src)), 'the backdrop uses the property\'s photographs');
  assert.match(document.body.innerHTML, /rgba\(5,5,5,0\.90\)/, 'the overlay is a scrim over the pictures');

  abuja.click();
  await wait(600);
  assert.equal(window.sessionStorage.getItem('frensic_location'), 'abuja', 'the choice is remembered');

  assert.deepEqual(errors.filter(error => !/Could not parse CSS|not implemented|not wrapped in act/i.test(String(error))), []);
  window.close();
});

test('each city shows its own services, and only a bookable city quotes prices', async () => {
  const fs = await import('node:fs/promises');
  const app = await fs.readFile('src/App.jsx', 'utf8');
  assert.match(app, /<Route path="\/abuja" element=\{<Abuja location="abuja" \/>\} \/>/);
  assert.match(app, /<Route path="\/uyo" element=\{<Uyo \/>\} \/>/);
  const layout = await fs.readFile('src/components/Layout.jsx', 'utf8');
  assert.match(layout, /<LocationGate>[\s\S]*<Outlet \/>[\s\S]*<\/LocationGate>/, 'the public outlet is protected by one shared gate');

  const { LOCATIONS } = await import('../src/lib/locations.js');
  const abuja = LOCATIONS.find(item => item.id === 'abuja');
  const uyo = LOCATIONS.find(item => item.id === 'uyo');
  assert.equal(abuja.bookable, true);
  assert.equal(uyo.available, true, 'Uyo can be viewed');
  assert.equal(uyo.bookable, false, 'Uyo cannot take bookings before its address and rates are confirmed');

  // The shared city page must gate every price and every booking link.
  const city = await fs.readFile('src/pages/CityServices.jsx', 'utf8');
  const bar = await fs.readFile('src/components/CityBar.jsx', 'utf8');
  const uyoPageForBar = await fs.readFile('src/pages/Uyo.jsx', 'utf8');
  assert.match(city, /bookable \? `₦\$\{room\.price_per_night\.toLocaleString\(\)\}` : 'On request'/, 'unbookable cities do not quote a rate');
  assert.match(city, /bookable \? `\/book\?type=stay&room=\$\{room\.id\}` : '\/contact'/, 'unbookable cities send enquiries to Contact');
  assert.match(city, /\{bookable \? <BookingEngine location=\{location\} \/> : <UyoNotice location=\{location\} \/>\}/, 'no date search where dates are unconfirmed');

  // Uyo's own page must show the confirmed street address, and must not invent
  // a rate or a date.
  const uyoPage = await fs.readFile('src/pages/Uyo.jsx', 'utf8');
  assert.equal(/To be confirmed/.test(uyoPage), false, 'the address is confirmed now, so nothing says "to be confirmed"');
  assert.match(uyoPage, /locationAddress\(location\)/, 'the address comes from the city config, not a literal');
  assert.match(uyoPage, /locationMapUrl\(location\)/, 'and the map is generated from it');
  assert.match(uyoPage, /useCatalog\('uyo'\)/, 'Uyo reads the same catalog as Abuja, scoped to its own city');
  assert.equal(/₦\s?\d{3}/.test(uyoPage), false, 'Uyo quotes no price');
  assert.match(uyoPage, /Photographed in Abuja/, 'the photographs are not passed off as Uyo');
  // "Home" in the footer and navbar returns to the choice.
  const nav = await fs.readFile('src/components/Navbar.jsx', 'utf8');
  assert.match(nav, /\{ label: 'Home', path: '\/' \}/);
});

test('the location gate can never trap a visitor when storage is unavailable', async () => {
  // Private mode, an embedded webview and blocked cookies all leave
  // sessionStorage throwing. The gate used to read the choice only from
  // storage, so it stayed open forever and the home page never appeared.
  const { window } = dom([]);
  const original = window.sessionStorage;
  Object.defineProperty(window, 'sessionStorage', {
    configurable: true,
    get() { throw new Error('SecurityError: storage is disabled'); },
  });
  globalThis.window = window;
  globalThis.sessionStorage = undefined;

  const module = await import(`../src/lib/locations.js?storage-off=${Date.now()}`);
  assert.equal(module.chosenLocation(), null, 'no choice is remembered yet');
  const chosen = module.chooseLocation('abuja');
  assert.equal(chosen?.name, 'Abuja', 'the choice still succeeds');
  assert.equal(module.chosenLocation()?.name, 'Abuja', 'and is remembered in memory for the session');

  Object.defineProperty(window, 'sessionStorage', { configurable: true, value: original });
  window.close();
});

test('a remembered location is honoured, and an unknown one is refused', async () => {
  const { window } = dom([]);
  globalThis.window = window;
  globalThis.sessionStorage = window.sessionStorage;
  const { chooseLocation, chosenLocation, clearLocation, LOCATIONS } = await import('../src/lib/locations.js');
  window.sessionStorage.setItem('frensic_location', 'abuja');
  assert.equal(chosenLocation()?.name, 'Abuja');
  clearLocation();
  assert.equal(chosenLocation(), null);
  // Uyo can now be chosen so its services can be seen, but it cannot be booked.
  const uyo = LOCATIONS.find(location => location.id === 'uyo');
  assert.equal(uyo.available, true);
  assert.equal(uyo.bookable, false);
  assert.equal(chooseLocation('uyo')?.name, 'Uyo');
  assert.equal(chosenLocation()?.name, 'Uyo');
  assert.equal(chooseLocation('nowhere'), null, 'an unknown city is still refused');
  assert.equal(chooseLocation('abuja')?.name, 'Abuja');
  assert.equal(chosenLocation()?.name, 'Abuja');
  window.close();
});

test('car rental call dialog shows the booking number, thank-you message, and returns home', async () => {
  const { window, errors } = dom();
  let returned = 0;
  window.__returnHome = () => { returned += 1; };
  const source = `import React from 'react'; import { createRoot } from 'react-dom/client'; import Component from './src/components/CarRentalCallDialog.jsx';
    const root = createRoot(document.getElementById('root'));
    root.render(React.createElement(Component, { open: true, onOpenChange() {}, onReturnHome() { globalThis.__returnHome(); }, returnHomeDelay: 20 }));
    globalThis.__unmount = () => root.unmount();`;
  window.eval(await bundle(null, [], source));
  await wait(100);
  const document = window.document;
  assert.match(document.body.textContent, /Call this number to proceed with your booking/);
  assert.ok(document.querySelector('a[href="tel:+2348037068065"]'));
  const confirm = [...document.querySelectorAll('button')].find(button => /I have made the call/i.test(button.textContent));
  assert.ok(confirm);
  confirm.click();
  await wait(80);
  assert.match(document.body.textContent, /Thank you for choosing Frensic Luxury Apartments/);
  const logo = document.querySelector('img[alt="Frensic Luxury Apartment"]');
  assert.ok(logo);
  assert.equal(logo.getAttribute('src'), 'https://media.base44.com/images/public/6a5537674461cdc7bdad66cf/602d336b8_Untitleddesign1.png');
  assert.equal(returned, 1);
  assert.deepEqual(errors, []);
  window.__unmount(); window.close();
});

test('guest OTP verification falls back from magic link to signup type on rejection only', async () => {
  const { verifyGuestOtp } = await import('../src/lib/authValidation.js');
  const calls = [];
  const accepting = type => ({
    auth: {
      async verifyOtp({ email, token, type: requested }) {
        calls.push(requested);
        return requested === type
          ? { data: { session: { access_token: 'token' } }, error: null }
          : { data: {}, error: new Error('Token has expired or is invalid') };
      },
    },
  });
  calls.length = 0;
  const primary = await verifyGuestOtp(accepting('email'), { email: 'guest@example.com', code: '12345678' });
  assert.equal(primary.type, 'email');
  assert.deepEqual(calls, ['email']);
  calls.length = 0;
  const fallback = await verifyGuestOtp(accepting('signup'), { email: 'guest@example.com', code: '12345678' });
  assert.equal(fallback.type, 'signup');
  assert.deepEqual(calls, ['email', 'signup']);
  calls.length = 0;
  await assert.rejects(
    () => verifyGuestOtp(accepting('magiclink'), { email: 'guest@example.com', code: '12345678' }),
    /expired or is invalid/,
  );
  assert.deepEqual(calls, ['email', 'signup']);
});

test('Supabase email templates carry the verification code, logo, and link', async () => {
  const fs = await import('node:fs/promises');
  const path = await import('node:path');
  const tokenTemplates = ['magic-link.html', 'confirm-signup.html', 'reset-password.html', 'reauthentication.html', 'change-email.html'];
  for (const name of tokenTemplates) {
    const html = await fs.readFile(path.join(process.cwd(), 'supabase/email-templates', name), 'utf8');
    assert.match(html, /\{\{ \.Token \}\}/, `${name} must render the code`);
    assert.match(html, /602d336b8_Untitleddesign1\.png/, `${name} must carry the site logo`);
    assert.doesNotMatch(html, /<script/i, `${name} must not contain scripts`);
  }
  for (const name of ['magic-link.html', 'confirm-signup.html', 'reset-password.html', 'change-email.html', 'invite.html']) {
    const html = await fs.readFile(path.join(process.cwd(), 'supabase/email-templates', name), 'utf8');
    assert.match(html, /href="\{\{ \.ConfirmationURL \}\}"/, `${name} must keep the confirmation link`);
  }
});

test('My Bookings surfaces pending reservations instead of hiding them', async () => {
  const fs = await import('node:fs/promises');
  const source = await fs.readFile('src/pages/MyBookings.jsx', 'utf8');
  // Regression guard: filtering the list to paid bookings hid every
  // call-to-book and bank-transfer reservation from its own guest.
  assert.match(source, /const pending = bookings\.filter\(b => b\.payment_status !== 'paid'\)/);
  assert.match(source, /Pending \(\$\{pending\.length\}\)/);
  assert.match(source, /label: 'Total Bookings', value: bookings\.length/);
});

test('each city keeps its own address, and the map is generated from it', async () => {
  const { LOCATIONS, locationById, locationAddress, locationMapUrl } = await import('../src/lib/locations.js');

  const uyo = locationById('uyo');
  const abuja = locationById('abuja');
  assert.equal(locationById('nowhere'), null, 'an unknown city is null, not a crash');

  // The address the owner gave us, kept verbatim.
  assert.match(uyo.address.full, /^Nung Akpan Street, off Abak Road flyover/);
  assert.match(uyo.address.full, /adjacent Church of Christ, Abak Road, Uyo, Akwa Ibom State/);
  assert.match(abuja.address.full, /^Durumi, Abuja/);
  assert.match(locationAddress(uyo), /Uyo/);
  assert.match(locationAddress(abuja), /Abuja/);
  assert.notEqual(locationAddress(uyo), locationAddress(abuja), 'cities must not share an address');

  // Abuja stays the bookable city; Uyo is viewable but not yet bookable.
  assert.equal(abuja.bookable, true);
  assert.equal(uyo.bookable, false);
  assert.ok(uyo.phone.length >= 1, 'Uyo has a number to call');
  assert.ok(uyo.opening && uyo.opening.headline, 'Uyo says plainly what it is waiting for');

  // Coordinates were never invented, so both maps fall back to the address query.
  for (const city of [uyo, abuja]) {
    assert.equal(city.coordinates, null, `${city.name} coordinates must not be guessed`);
    const url = locationMapUrl(city);
    assert.match(url, /^https:\/\/www\.google\.com\/maps\?q=/);
    assert.match(url, /output=embed/);
    assert.ok(url.includes(encodeURIComponent(city.mapQuery)), `${city.name}'s map must encode its own address`);
  }
  assert.ok(locationMapUrl(uyo).includes('Uyo'));
  assert.equal(locationMapUrl(uyo).includes('Durumi'), false, 'the Uyo map must not point at Abuja');

  // Every city needs the fields the pages render.
  for (const city of LOCATIONS) {
    for (const field of ['short', 'full', 'street', 'area', 'city', 'state', 'landmark']) {
      assert.equal(typeof city.address[field], 'string', `${city.id}.address.${field}`);
      assert.ok(city.address[field].length > 0, `${city.id}.address.${field} must not be empty`);
    }
    assert.ok(Array.isArray(city.phone) && city.phone.length > 0, `${city.id}.phone`);
    assert.match(city.email, /@/, `${city.id}.email`);
    assert.match(city.hours, /\w/, `${city.id}.hours`);
    assert.match(city.mapQuery, /\w/, `${city.id}.mapQuery`);
  }
});

test('the catalog is read per city, never across cities', async () => {
  const fs = await import('node:fs/promises');

  // The bundled seed carries its city, so a fallback cannot leak Abuja's rooms
  // into a city that has none.
  const { ROOMS, CARS } = await import('../src/lib/constants.js');
  assert.ok(ROOMS.length > 0 && CARS.length > 0);
  assert.equal([...ROOMS, ...CARS].every(row => row.location === 'abuja'), true, 'every seed row names its city');

  const hook = await fs.readFile('src/hooks/useCatalog.js', 'utf8');
  assert.match(hook, /export default function useCatalog\(locationId\)/, 'the hook takes an explicit city');
  assert.equal(/locationId = 'abuja'/.test(hook), false, 'there is no implicit Abuja default');
  assert.match(hook, /row\.location \|\| 'abuja'\) === locationId/, 'seeds are filtered by city');
  assert.match(hook, /base44\.entities\.Room\.filter\(\{ location: key \}/, 'rooms are filtered by city');
  assert.match(hook, /base44\.entities\.Car\.filter\(\{ location: key \}/, 'cars are filtered by city');
  assert.match(hook, /rooms: roomRows\.length \? roomRows\.map\(row => normalize\(row, 'stay'\)\) : \[\]/, 'an empty city stays empty');
  assert.match(hook, /\}, \[key\]\)/, 'changing the city refetches');

  // The page must actually pass the city through, or it would always be Abuja.
  const city = await fs.readFile('src/pages/CityServices.jsx', 'utf8');
  const bar = await fs.readFile('src/components/CityBar.jsx', 'utf8');
  const uyoPageForBar = await fs.readFile('src/pages/Uyo.jsx', 'utf8');
  assert.match(city, /useCatalog\(locationId\)/);
  assert.equal(/useCatalog\(\)/.test(city), false, 'no page may read an unscoped catalog anymore');

  // The server-side filter must scope the query too, for direct API reads.
  const api = await fs.readFile('api/_lib/routes/data.js', 'utf8');
  assert.match(api, /filters = \{ \.\.\.filters, location: String\(filters\.location \|\| 'abuja'\) \}/);
});

test('both cities render an address and a map, and Uyo opens the moment its data lands', async () => {
  const fs = await import('node:fs/promises');
  const city = await fs.readFile('src/pages/CityServices.jsx', 'utf8');
  const bar = await fs.readFile('src/components/CityBar.jsx', 'utf8');
  const uyoPageForBar = await fs.readFile('src/pages/Uyo.jsx', 'utf8');

  // One "Find us" block, rendered from the city config for whichever city it is.
  assert.match(city, /locationAddress\(location\)/);
  assert.match(city, /locationLandmark\(location\)/);
  assert.match(city, /locationMapUrl\(location\)/);
  assert.match(city, /location\.phone\.map\(/);

  // The hard-coded Abuja address and the hard-coded map must be gone from the
  // pages that carried them, or a Uyo visitor would be sent to Durumi.
  for (const file of ['src/pages/Contact.jsx', 'src/components/Footer.jsx', 'src/pages/Privacy.jsx']) {
    const source = await fs.readFile(file, 'utf8');
    assert.equal(/maps\.google\.com\/maps\/embed\?pb=/.test(source), false, `${file} must use the city map`);
  }
  const contact = await fs.readFile('src/pages/Contact.jsx', 'utf8');
  assert.match(contact, /locationMapUrl\(office\)/);
  assert.match(contact, /locationAddress\(office\)/);
  const footer = await fs.readFile('src/components/Footer.jsx', 'utf8');
  assert.match(footer, /LOCATIONS\.map\(/, 'the footer lists every city address, not one hard-coded line');
  const privacy = await fs.readFile('src/pages/Privacy.jsx', 'utf8');
  assert.match(privacy, /Nung Akpan Street/, 'the registered address in the policy includes Uyo');

  // Switching a city on is data only: no component changes.
  const locations = await fs.readFile('src/lib/locations.js', 'utf8');
  assert.match(locations, /bookable: false/, 'Uyo is prepared but not live');
  assert.match(locations, /TO SWITCH UYO ON/, 'the switch-on procedure is written down where the flag lives');
});

test('the catalog tables carry a city, backfilled and indexed', async () => {
  const fs = await import('node:fs/promises');
  const sql = await fs.readFile('supabase/migrations/20261208120000_city_location_on_catalog.sql', 'utf8');
  for (const table of ['rooms', 'cars']) {
    assert.ok(new RegExp(`alter table public\\.${table}[\\s\\S]{0,120}location`).test(sql), `${table} gains a location`);
    assert.ok(new RegExp(`create index if not exists ${table}_location_idx`).test(sql), `${table} is indexed by city`);
  }
  assert.match(sql, /default 'abuja'/, 'existing rows are Abuja');
  assert.match(sql, /update public\.rooms set location = 'abuja' where location is null/, 'and are backfilled');
  assert.match(sql, /update public\.cars set location = 'abuja' where location is null/);
  assert.match(sql, /check \(location in \('abuja', 'uyo'\)\)/, 'only configured cities can be stored');
});

test('a city that supplies its own photographs shows them, and says which city they are of', async () => {
  const fs = await import('node:fs/promises');
  const { locationById, locationGallery, locationPhotoAlt } = await import('../src/lib/locations.js');

  // Uyo leads with the building on its own street; Abuja keeps the shared set.
  const uyoGallery = locationGallery(locationById('uyo'));
  assert.deepEqual(uyoGallery, ['/gallery/uyo-front.jpg']);
  assert.deepEqual(locationGallery(locationById('abuja')), [], 'Abuja uses the shared gallery, not a per-city one');
  const described = locationPhotoAlt(locationById('uyo'), '/gallery/uyo-front.jpg');
  assert.match(described.caption, /Nung Akpan Street/);
  assert.match(described.alt, /Uyo/);
  // An undescribed photograph still gets a true description rather than an empty alt.
  const fallback = locationPhotoAlt(locationById('uyo'), '/gallery/unknown.jpg');
  assert.ok(fallback.alt.length > 0 && fallback.caption.length > 0);

  const city = await fs.readFile('src/pages/CityServices.jsx', 'utf8');
  const bar = await fs.readFile('src/components/CityBar.jsx', 'utf8');
  const uyoPageForBar = await fs.readFile('src/pages/Uyo.jsx', 'utf8');
  assert.match(city, /const ownShots = locationGallery\(location\)/, 'the page reads the city gallery through the shared helper');
  assert.match(city, /hasOwnPhotos=\{ownShots\.length > 0\}/);
  assert.match(city, /<GalleryCarousel shots=\{hasOwnPhotos \?/, 'the carousel is the city\'s gallery when it has one');
  assert.match(city, /Photographs of the \$\{location\.name\} property/, 'the caption names the city that supplied them');

  const uyo = await fs.readFile('src/pages/Uyo.jsx', 'utf8');
  assert.match(uyo, /shots=\{shots\}/);
  // The caption now separates them: the city's own building, then the Abuja
  // interiors, named as such rather than blended into one claim.
  assert.match(uyo, /The first is the building on Nung Akpan Street/);
  assert.match(uyo, /The interiors are Abuja\\'s until the Uyo rooms are photographed/);
});

test('the whole welcome greeting types itself in order, and erases in reverse', async () => {
  const source = `import React from 'react'; import { createRoot } from 'react-dom/client';
    import { MemoryRouter } from 'react-router-dom';
    import Home from './src/pages/Home.jsx';
    const root = createRoot(document.getElementById('root'));
    root.render(React.createElement(MemoryRouter, null, React.createElement(Home)));`;
  const { window, errors } = dom([]);
  window.eval(await bundle(null, [], source));
  await wait(200);
  const document = window.document;

  const spans = () => [...document.querySelectorAll('.frensic-greeting > span')];
  assert.equal(spans().length, 3, 'the eyebrow, the name and what it is are all typed');
  assert.match(spans()[0].className, /frensic-greeting-eyebrow/);
  assert.match(spans()[1].className, /frensic-greeting-name/);
  assert.match(spans()[2].className, /frensic-greeting-what/);

  // Nothing is positioned over anything else. The previous build collapsed the
  // first line to reserve its width, which drew the second line on top of it.
  assert.equal(document.querySelectorAll('.frensic-greeting [style*="position: absolute"]').length, 0,
    'every greeting line is in normal flow');
  assert.equal(document.querySelectorAll('.frensic-greeting > span').length, 3);

  const h1 = document.querySelector('h1');
  assert.equal(h1.getAttribute('aria-label'), 'Welcome to Frensic Luxury Apartments', 'one steady accessible name');
  // The greeting exists once in the document. (It is typed, so at this moment it
  // may be a prefix of itself; what must never happen is a second copy.)
  assert.ok((document.body.textContent.match(/Welcome to Frensic/g) || []).length <= 1, 'the greeting is written once');
  assert.equal(document.querySelectorAll('.frensic-greeting').length, 1);

  // The eyebrow types first, then the name, then the last line: at no point does
  // a later line start before an earlier one has finished.
  const lengths = [];
  for (let i = 0; i < 46; i++) {
    await wait(200);
    // The cursor is a span of its own inside each line, so measure text only.
    lengths.push(spans().map(span => span.textContent.replace(/\u200b/g, '').trimEnd().length));
  }
  const homeSource = await (await import('node:fs/promises')).readFile('src/pages/Home.jsx', 'utf8');
  const [eyebrow, name, what] = homeSource
    .slice(homeSource.indexOf('const GREETING = ['))
    .slice(0, 220)
    .match(/'([^']*)'/g).map(match => match.slice(1, -1));
  const [eyebrowLen, nameLen, whatLen] = [eyebrow, name, what].map(text => text.length);
  const inOrder = lengths.every(([a, b, c]) => !(a < eyebrowLen && (b > 0 || c > 0)) && !(b < nameLen && c > 0));
  assert.ok(inOrder, 'the lines are written in reading order');
  const progress = lengths.map(([a, b, c]) => a + b + c);
  assert.ok(Math.max(...progress) >= eyebrowLen + nameLen + whatLen, 'the whole block is written out');
  assert.ok(progress.some((n, i) => i > 0 && n < progress[i - 1]), 'and then erased');
  assert.equal(errors.length, 0);
  window.close();
});

test('Luxury is emphasised with a fixed metal, not a sweep that goes dark', async () => {
  const fs = await import('node:fs/promises');
  const css = await fs.readFile('src/index.css', 'utf8');
  const home = await fs.readFile('src/pages/Home.jsx', 'utf8');

  // The word is split into a gold part and a white part for whichever letters
  // are showing, so "Apartments" stays white as it types.
  assert.match(home, /className="frensic-luxury"/);
  assert.match(home, /className="frensic-rest"/);

  const rule = css.slice(css.indexOf('.frensic-luxury {'), css.indexOf('.frensic-rest'));
  // A fixed gradient, clipped to the glyphs.
  assert.match(rule, /linear-gradient\(178deg/);
  assert.match(rule, /-webkit-background-clip: text/);
  assert.match(rule, /-webkit-text-fill-color: transparent/);
  // No looping sweep, and no animated background-position: that is what left the
  // word sitting at the dark end of its own ramp most of the time.
  assert.equal(/background-position/.test(rule), false, 'the gold does not slide across the word');
  assert.equal(/animation: frensicGoldSweep/.test(css), false, 'the sweep is gone');
  // The only motion is a bloom on the glyphs, and it never changes their colour.
  assert.match(rule, /animation: frensicGoldBloom/);
  const bloom = css.slice(css.indexOf('@keyframes frensicGoldBloom'), css.indexOf('/* The cursor.'));
  assert.match(bloom, /drop-shadow/);
  assert.equal(/color:|background/.test(bloom), false, 'the bloom must not recolour the letters');

  // The gold at the top of each glyph is genuinely gold, not a honey brown.
  assert.match(rule, /#F5E3A6/);
});

test('the welcome holds still: no sideways drift, no scroll, and no motion when asked', async () => {
  const fs = await import('node:fs/promises');
  const css = await fs.readFile('src/index.css', 'utf8');
  const home = await fs.readFile('src/pages/Home.jsx', 'utf8');
  const hook = await fs.readFile('src/hooks/useTypewriter.js', 'utf8');

  assert.match(css, /\.frensic-stage \{[\s\S]{0,200}height: 100svh/);
  assert.match(css, /\.frensic-stage \{[\s\S]{0,260}overflow: hidden/);
  assert.match(css, /overscroll-behavior: none/);
  assert.equal(/translate3d\(-2%/.test(css), false, 'the backdrop no longer travels across the screen');
  assert.equal(/frensicDrift/.test(home), false);
  const lens = home.match(/const x = \(\(event\.clientX - rect\.left\) \/ rect\.width - 0\.5\) \* (\d+)/);
  assert.ok(lens, 'the pointer lens is bounded');
  assert.ok(Number(lens[1]) <= 16, 'the copy may not be dragged across the page');

  // The cursor is inline and marginless: it cannot shift the words as it blinks.
  const cursor = css.slice(css.indexOf('.frensic-cursor {'), css.indexOf('@keyframes frensicCursor'));
  assert.match(cursor, /display: inline-block/);
  assert.equal(/margin-left/.test(cursor), false);

  assert.match(css, /prefers-reduced-motion[\s\S]{0,1200}\.frensic-luxury \{[\s\S]{0,120}animation: none/);

  // The typewriter parks in a hidden tab, shows everything when motion is
  // reduced, and re-arms its timer on every step.
  assert.match(hook, /visibilitychange/);
  assert.match(hook, /prefers-reduced-motion/);
  assert.match(hook, /if \(reduced\) \{[\s\S]{0,120}visible: lines\.slice\(\)/);
  assert.match(hook, /\[phase, position, total, reduced, paused\]/, 'every step re-arms its own timer');
});

test('the city bar, the navbar and the hero stack without overlapping', async () => {
  const fs = await import('node:fs/promises');
  const css = await fs.readFile('src/index.css', 'utf8');
  const nav = await fs.readFile('src/components/Navbar.jsx', 'utf8');
  const city = await fs.readFile('src/pages/CityServices.jsx', 'utf8');
  const bar = await fs.readFile('src/components/CityBar.jsx', 'utf8');
  const uyoPageForBar = await fs.readFile('src/pages/Uyo.jsx', 'utf8');
  const hero = await fs.readFile('src/components/three/HeroScene.jsx', 'utf8');

  // Two fixed bars cannot share top-0: the bar was covering the nav's wordmark.
  assert.equal(/:root \{[\s\S]{0,200}--city-bar-height: 0px/.test(css), true);
  assert.match(css, /--hero-top-space: calc\(var\(--city-bar-height\) \+ var\(--navbar-height\)/);
  assert.match(css, /--navbar-height: 5rem/);
  assert.match(css, /@media \(min-width: 1024px\) \{\s*:root \{ --navbar-height: 6rem; \}/);

  // The bar publishes its own height and tidies up after itself.
  assert.match(bar, /document\.documentElement\.style\.setProperty\('--city-bar-height', '2\.75rem'\)/);
  assert.match(bar, /removeProperty\('--city-bar-height'\)/);
  // Both city pages carry the bar: the way back cannot depend on which one you
  // happened to land on.
  assert.match(city, /<CityBar location=\{location\}/);
  assert.match(uyoPageForBar, /<CityBar location=\{location\}/);
  assert.match(css, /\.frensic-city-bar \{[\s\S]{0,80}min-height: 2\.75rem/);

  // The navbar starts below it, and no longer claims top-0.
  assert.match(nav, /top: 'var\(--city-bar-height, 0px\)'/);
  assert.equal(/className="fixed top-0 left-0 right-0 z-50/.test(nav), false, 'the navbar is no longer pinned to the very top');

  // The hero copy clears both, with a floor so it never butts against the mark.
  assert.match(css, /\.frensic-hero-copy \{[\s\S]{0,200}padding-top: max\(var\(--hero-top-space\), 7\.5rem\)/);
  assert.match(css, /@media \(max-width: 639px\) \{[\s\S]{0,160}\.frensic-hero-copy \{[\s\S]{0,120}padding-top: max\(var\(--hero-top-space\), 8rem\)/);
  assert.match(hero, /className="frensic-hero-copy/);

  // The full-screen mobile menu also starts below both.
  assert.match(css, /\.frensic-mobile-menu \{[\s\S]{0,160}padding-top: calc\(var\(--city-bar-height\) \+ var\(--navbar-height\)\)/);
  assert.match(nav, /className="frensic-mobile-menu fixed inset-0 z-40 flex flex-col"/);
  assert.equal(/className="fixed inset-0 z-40 flex flex-col pt-20"/.test(nav), false, 'the menu no longer guesses its offset');
});

test('the phone view is locked to the screen, on both axes', async () => {
  const fs = await import('node:fs/promises');
  const html = await fs.readFile('index.html', 'utf8');
  const css = await fs.readFile('src/index.css', 'utf8');
  const layout = await fs.readFile('src/components/Layout.jsx', 'utf8');
  const hero = await fs.readFile('src/components/three/HeroScene.jsx', 'utf8');

  // Zoom is locked: a phone cannot be double-tapped into a scale at which part
  // of the page sits off screen and the rest is drawn into a narrow strip.
  assert.match(html, /content="width=device-width, initial-scale=1\.0, maximum-scale=1\.0, user-scalable=no/);
  // The dark background reaches under a notch rather than leaving a band.
  assert.match(html, /viewport-fit=cover/);

  // One overflowing element is enough to make the document scroll sideways and
  // be zoomed out to fit it. The frame clips that, everywhere it can start.
  assert.match(css, /html,\s*\nbody,\s*\n#root \{[\s\S]{0,140}overflow-x: clip/);
  assert.match(css, /\.frensic-page \{[\s\S]{0,140}overflow-x: clip/);
  assert.match(layout, /public-site frensic-page min-h-screen/);
  assert.match(hero, /frensic-hero/);
  assert.match(css, /\.frensic-hero \{[\s\S]{0,120}max-width: 100%/);

  // No fixed pixel width for the page: a hard-coded width is what makes a phone
  // shrink everything to fit it.
  assert.equal(/(^|\n)\s*(#root|\.frensic-page|\.public-site)[^{]*\{[^}]*width:\s*\d{3}px/.test(css), false);

  // Grids that would otherwise demand more width than the screen.
  assert.match(css, /@media \(max-width: 26rem\) \{[\s\S]{0,120}\.frensic-closing-grid \{ grid-template-columns: 1fr; \}/);
  assert.match(css, /@media \(max-width: 26rem\) \{[\s\S]{0,300}\.frensic-booking-grid/);

  // And nothing is clipped away vertically: the hero gives up decoration, not
  // the booking button, as the screen gets shorter.
  assert.match(css, /@media \(max-width: 639px\) and \(max-height: 820px\)/);
  assert.match(css, /@media \(max-width: 639px\) and \(max-height: 700px\)[\s\S]{0,160}\.frensic-hero-copy > p \{ display: none; \}/);
  assert.equal(/\.frensic-hero-copy[^{]*\{[^}]*overflow:\s*hidden/.test(css), false, 'the hero copy is never clipped');

  // The booking bar still spans the full width of a phone instead of shrinking
  // to a column: its fields may reflow but its container may not narrow.
  const engine = await fs.readFile('src/components/BookingEngine.jsx', 'utf8');
  assert.match(engine, /frensic-booking-grid grid grid-cols-2 gap-0 sm:grid-cols-4/);
  assert.equal(/max-w-\[\d+px\]/.test(engine), false);
});

test("Uyo's own photograph is the building, and neither page passes it off as Abuja", async () => {
  const fs = await import('node:fs/promises');
  const { locationById, locationPhotoAlt } = await import('../src/lib/locations.js');

  // The file exists, at both sizes the gallery and the wall ask for.
  for (const file of ['public/gallery/uyo-front.jpg', 'public/gallery/uyo-front-sm.jpg']) {
    const stats = await fs.stat(file);
    assert.ok(stats.size > 20000, `${file} is a real photograph, not a placeholder`);
  }

  const uyoPage = await fs.readFile('src/pages/Uyo.jsx', 'utf8');
  const city = await fs.readFile('src/pages/CityServices.jsx', 'utf8');
  const bar = await fs.readFile('src/components/CityBar.jsx', 'utf8');
  const uyoPageForBar = await fs.readFile('src/pages/Uyo.jsx', 'utf8');

  // The hero is the city's own building, run through the same mechanism as
  // Abuja's, with the facade held in frame rather than cropped to its middle.
  assert.match(uyoPage, /<HeroScene panels=\{heroPanels\} position="center 45%">/);
  assert.match(uyoPage, /ownShots\.map\(shot => \(\{ src: shot\.src, label: shot\.caption \}\)\)/);
  // The section after the hero sits in normal flow, below a full-height hero
  // that already clears the two fixed bars for it.
  assert.equal(/paddingTop: 'var\(--hero-top-space/.test(uyoPage), false, 'the hero does the clearing, not a hand-set offset');
  // Its caption names the street it stands on.
  assert.match(uyoPage, /building on Nung Akpan Street/);
  // It no longer claims the galleries are all Uyo's.
  assert.equal(/'Photographed in Uyo\.'/.test(uyoPage), false, 'the interiors are Abuja\'s and the copy says so');

  // The shared city page leads with the city's own photograph, and appends the
  // Abuja interiors rather than replacing them with a carousel of one.
  assert.match(city, /const ownShots = locationGallery\(location\)/);
  assert.match(city, /heroPanels=\{ownShots\.length \?/);
  assert.match(city, /shots=\{hasOwnPhotos \? \[\.\.\.gallery, \.\.\.ABUJA_INTERIORS\] : gallery\}/);
  assert.match(city, /const ABUJA_INTERIORS = GALLERY\.slice\(1\)/);
  assert.match(city, /interiors that follow are the Abuja apartments/);

  // And the thumb is the -sm variant, which is what the wall loads.
  assert.match(city, /thumb: src\.replace\(\/\\\.jpg\$\/, '-sm\.jpg'\)/);
  assert.ok(locationPhotoAlt(locationById('uyo'), '/gallery/uyo-front.jpg').alt.includes('four-storey'));
});

test('change location works from every city page, and on a phone', async () => {
  const fs = await import('node:fs/promises');
  const nav = await fs.readFile('src/components/Navbar.jsx', 'utf8');
  const uyo = await fs.readFile('src/pages/Uyo.jsx', 'utf8');
  const city = await fs.readFile('src/pages/CityServices.jsx', 'utf8');

  // One action, defined once: forget the choice, then walk back to the welcome
  // along the router. A hard reload re-fetches the bundle first, which is why
  // the click used to look like it had done nothing.
  assert.match(nav, /const changeLocation = \(\) => \{\s*clearLocation\(\);\s*setMenuOpen\(false\);\s*navigate\('\/', \{ replace: true \}\);/);
  assert.equal(/window\.location\.href = '\/'/.test(nav), false, 'changing city no longer reloads the page');

  // Both of the navbar's routes use it.
  const handedToTheAction = nav.match(/onClick=\{changeLocation\}/g) || [];
  assert.equal(handedToTheAction.length >= 2, true, 'the badge and the mobile menu share the one action');

  // The badge is no longer desktop-only: on a handset the city, and the way out
  // of it, used to be hidden behind the hamburger alone.
  const badge = nav.slice(nav.indexOf('aria-label={`Change location.'));
  assert.equal(/className="hidden md:flex items-center gap-2/.test(nav), false, 'the location badge is no longer hidden on phones');
  assert.match(nav, /<span className="sm:hidden">Change<\/span>/);

  // Both city pages carry a bar with the same control, so the way back never
  // depends on which page you landed on.
  for (const page of [city, uyo]) {
    assert.match(page, /<CityBar location=\{location\}/);
    assert.match(page, /clearLocation\(\);\s*navigate\('\/', \{ replace: true \}\);/);
  }

  // And the welcome screen is what forgetting the choice leads to.
  const home = await fs.readFile('src/pages/Home.jsx', 'utf8');
  assert.match(home, /Choose your location/);
});

test("Uyo's hero carries the same effects as Abuja's: dark overlay, copy on the front", async () => {
  const fs = await import('node:fs/promises');
  const uyo = await fs.readFile('src/pages/Uyo.jsx', 'utf8');
  const city = await fs.readFile('src/pages/CityServices.jsx', 'utf8');
  const hero = await fs.readFile('src/components/three/HeroScene.jsx', 'utf8');

  // Both cities render the same scene component, so the effects cannot drift
  // apart again: cross-fading photographs, a black gradient over them, and the
  // copy set on the front.
  assert.match(city, /<HeroScene panels=\{heroPanels\}>/);
  assert.match(uyo, /<HeroScene panels=\{heroPanels\} position="center 45%">/);
  assert.match(hero, /rgba\(5,5,5,0\.78\) 0%, rgba\(5,5,5,0\.42\) 24%, rgba\(5,5,5,0\.44\) 58%, rgba\(5,5,5,0\.92\) 100%/);

  // The write-up sits over the photograph rather than beside it, protected by a
  // shadow so it stays readable against a bright sky.
  assert.match(uyo, /textShadow: '0 3px 60px rgba\(0,0,0,0\.85\), 0 1px 3px rgba\(0,0,0,0\.9\)'/);
  assert.match(uyo, /Frensic Luxury Apartment, Uyo/);
  assert.doesNotMatch(uyo, /Frensic Uyo/);
  // The eyebrow names the state from the one place locations are kept, so the
  // page cannot drift from the address it prints.
  assert.match(uyo, /\{location\.region\} · \{opening\.headline/);
  const { locationById } = await import('../src/lib/locations.js');
  assert.match(locationById('uyo').region, /Akwa Ibom/);

  // What cannot happen in Uyo is booking, so the notice replaces Abuja's search
  // bar instead of being bolted on beside it.
  assert.match(uyo, /<OpeningNotice location=\{location\} \/>/);
  assert.match(uyo, /Not taking bookings yet/);
  assert.equal(/Check Availability/.test(uyo), false, 'a date picker that refuses every date is not on the Uyo hero');

  // A single photograph is left alone rather than cross-faded with itself.
  assert.match(hero, /if \(panels\.length < 2\) return undefined;/);
  // Portrait photographs are held on their facade.
  assert.match(hero, /objectPosition: position,/);
  assert.match(hero, /position = 'center'/);
});

test('the shared availability console and catalog follow the chosen location', async () => {
  const { window, errors } = dom();
  const clickButton = (label) => {
    const button = [...window.document.querySelectorAll('button')].find(item => item.textContent.includes(label));
    assert.ok(button, `expected a button containing ${label}`);
    button.click();
  };

  try {
    window.eval(await bundle('src/main.jsx'));
    await wait(300);

    // The console is available from the welcome view, but it cannot expose a
    // date form before a location has been chosen.
    clickButton('Check Availability');
    await wait(180);
    assert.match(window.document.body.textContent, /Pick a location first/);
    assert.equal(window.document.querySelectorAll('input[type="date"]').length, 0);

    clickButton('Choose Uyo');
    await wait(700);
    assert.equal(window.location.pathname, '/uyo');
    assert.equal(window.sessionStorage.getItem('frensic_location'), 'uyo');
    assert.match(window.document.body.textContent, /Frensic Luxury Apartment, Uyo/);
    assert.doesNotMatch(window.document.body.textContent, /Frensic Uyo/);
    assert.match(window.document.body.textContent, /Not taking bookings yet/);

    // The same console explains Uyo's opening state instead of offering a
    // booking form or Abuja's dates.
    clickButton('Check Availability');
    await wait(180);
    assert.match(window.document.body.textContent, /Not taking bookings yet/);
    assert.equal(window.document.querySelectorAll('input[type="date"]').length, 0);
    const close = [...window.document.querySelectorAll('button')].find(button => button.textContent.includes('Close'));
    assert.ok(close, 'the console can be closed');
    close.click();
    await wait(250);

    // A direct booking URL is also closed while Uyo is opening soon.
    window.history.pushState({}, '', '/book');
    window.dispatchEvent(new window.PopStateEvent('popstate'));
    await wait(300);
    assert.match(window.document.body.textContent, /Not taking bookings yet/);
    assert.doesNotMatch(window.document.body.textContent, /What are you booking\?/);

    // Uyo's Rooms view is empty, not a relabelled Abuja catalog.
    window.history.pushState({}, '', '/rooms');
    window.dispatchEvent(new window.PopStateEvent('popstate'));
    await wait(450);
    assert.match(window.document.body.textContent, /Uyo · Stays/);
    assert.doesNotMatch(window.document.body.textContent, /Royal Haven|Luxe Manor/);

    // Clearing the choice immediately locks Cars again.
    const change = window.document.querySelector('[aria-label^="Change location"]');
    assert.ok(change, 'the chosen city has a change-location control');
    change.click();
    await wait(400);
    assert.equal(window.sessionStorage.getItem('frensic_location'), null);
    window.history.pushState({}, '', '/cars');
    window.dispatchEvent(new window.PopStateEvent('popstate'));
    await wait(300);
    assert.match(window.document.body.textContent, /Pick a location first/);
    assert.doesNotMatch(window.document.body.textContent, /Luxurious Style|Premium Style/);

    assert.deepEqual(errors.filter(error => !/Could not parse CSS|not implemented|not wrapped in act|network socket disconnected/i.test(String(error))), []);
  } finally {
    window.close();
  }
});

test('Abuja uses the centered shared availability dialog and booking panel', async () => {
  const { window, errors } = dom();
  try {
    window.history.replaceState({}, '', '/abuja');
    window.sessionStorage.setItem('frensic_location', 'abuja');
    window.eval(await bundle('src/main.jsx'));
    await wait(350);

    const navbarButton = [...window.document.querySelectorAll('nav button')]
      .find(button => button.textContent.includes('Check Availability'));
    assert.ok(navbarButton, 'Abuja has the shared navbar availability control');
    navbarButton.click();
    await wait(180);

    const dialogs = window.document.querySelectorAll('[role="dialog"]');
    assert.equal(dialogs.length, 1, 'Abuja opens one shared availability console');
    const dialog = dialogs[0];
    assert.match(dialog.textContent, /Availability · Abuja/);
    assert.equal(dialog.style.inset, '0');
    assert.equal(dialog.style.margin, 'auto');
    assert.equal(dialog.style.transform, 'none');
    assert.equal(dialog.style.animation, 'none');

    const heroPanel = window.document.querySelector('[data-hero-copy] .max-w-4xl');
    assert.ok(heroPanel, 'Abuja keeps its booking panel in the hero');
    assert.match(heroPanel.className, /mx-auto/, 'the hero booking panel is centered');
    assert.deepEqual(errors.filter(error => !/Could not parse CSS|not implemented|not wrapped in act|network socket disconnected/i.test(String(error))), []);
  } finally {
    window.close();
  }
});

// ---------------------------------------------------------------------------
// The live availability board: countdown maths, status wording and wiring.
// ---------------------------------------------------------------------------

test('the countdown is honest about time, including when it has run out', async () => {
  const { formatCountdown, formatCountdownLong, millisecondsUntil } = await import('../src/lib/availability.js');
  assert.equal(formatCountdown(0), 'now');
  assert.equal(formatCountdown(-1000), 'now', 'a passed deadline never shows negative time');
  assert.equal(formatCountdown(null), '—');
  assert.equal(formatCountdown(2 * 86400_000 + 4 * 3600_000 + 12 * 60_000), '2d 4h 12m');
  assert.equal(formatCountdown(5 * 3600_000 + 12 * 60_000 + 3000), '5h 12m 3s');
  assert.equal(formatCountdown(9 * 60_000 + 1500), '9m 1s');
  assert.equal(formatCountdownLong(86400_000), '1 day');
  assert.equal(formatCountdownLong(2 * 86400_000 + 3600_000), '2 days 1 hour');
  assert.equal(millisecondsUntil(null), null);
  assert.equal(millisecondsUntil('not-a-date'), null);
  assert.equal(millisecondsUntil('2030-01-01T00:00:00Z', Date.parse('2029-12-31T00:00:00Z')), 86400_000);
});

test('each live state says what it means and points the timer at the right moment', async () => {
  const { inventoryStatus, summariseLiveStatus } = await import('../src/lib/availability.js');
  const now = Date.parse('2030-01-10T12:00:00Z');
  const base = { item_type: 'stay', name: 'Royal Haven', catalogue_status: 'published' };

  const free = inventoryStatus({ ...base, live_status: 'available' }, now);
  assert.equal(free.label, 'Available');
  assert.equal(free.countdownTo, null, 'nothing to count down to when it is free');
  assert.equal(free.isSellable, true);

  const booked = inventoryStatus({
    ...base,
    live_status: 'booked',
    next_booking_id: 'b1', next_reference: 'FL-1', next_guest: 'Ada',
    next_starts_at: '2030-01-10T13:00:00Z', next_ends_at: '2030-01-12T10:00:00Z',
  }, now);
  assert.equal(booked.label, 'Booked', 'the admin is told it is booked');
  assert.equal(booked.countdownTo, '2030-01-10T13:00:00Z', 'counting down to check-in');
  assert.match(booked.detail, /Check-in/);
  assert.match(booked.detail, /Ada/);
  assert.equal(booked.nextBooking.reference, 'FL-1');

  const occupied = inventoryStatus({
    ...base,
    live_status: 'occupied',
    current_booking_id: 'b2', current_reference: 'FL-2', current_guest: 'Bola',
    current_starts_at: '2030-01-09T13:00:00Z', current_ends_at: '2030-01-12T10:00:00Z',
    available_at: '2030-01-12T10:00:00Z',
  }, now);
  assert.equal(occupied.label, 'Unavailable', 'an occupied room reads as unavailable');
  assert.equal(occupied.countdownTo, '2030-01-12T10:00:00Z', 'counting down to the moment it frees up');
  assert.equal(occupied.countdownLabel, 'until it is free');
  assert.equal(occupied.isSellable, false);
  assert.match(occupied.detail, /Bola/);

  const blocked = inventoryStatus({ ...base, live_status: 'blocked', block_reason: 'Deep cleaning', available_at: '2030-01-14T13:00:00Z' }, now);
  assert.equal(blocked.label, 'Blocked');
  assert.match(blocked.detail, /Deep cleaning/);

  assert.equal(inventoryStatus({ ...base, live_status: 'inactive', catalogue_status: 'draft' }, now).label, 'Draft');
  assert.equal(inventoryStatus({ ...base, live_status: 'inactive', catalogue_status: 'archived' }, now).label, 'Archived');
  assert.equal(inventoryStatus(null, now).label, 'Unknown');

  const summary = summariseLiveStatus([
    { item_type: 'stay', live_status: 'occupied' },
    { item_type: 'stay', live_status: 'booked' },
    { item_type: 'drive', live_status: 'available' },
    { item_type: 'drive', live_status: 'available' },
  ]);
  assert.equal(summary.occupied, 1);
  assert.equal(summary.booked, 1);
  assert.equal(summary.available, 2);
  assert.equal(summary.stays.booked, 1);
  assert.equal(summary.drives.available, 2);
  assert.equal(summary.total, 4);
});

test('the apartment and car boards are reachable from the admin panel', async () => {
  const { readFileSync } = await import('node:fs');
  const layout = readFileSync(path.join(root, 'src/components/AdminLayout.jsx'), 'utf8');
  assert.match(layout, /label: 'Catalogue'/, 'inventory gets its own group');
  assert.match(layout, /path: '\/dashboard\/admin\/apartments'/);
  assert.match(layout, /path: '\/dashboard\/admin\/cars'/);

  const app = readFileSync(path.join(root, 'src/App.jsx'), 'utf8');
  for (const route of ['/dashboard/admin/apartments', '/dashboard/admin/cars']) {
    assert.ok(app.includes(`path="${route}"`), `${route} is routed`);
  }

  const reminders = readFileSync(path.join(root, 'api/index.js'), 'utf8');
  assert.match(reminders, /sendBookingReminders/, 'the reminder sweep is dispatched by the API');
  assert.match(reminders, /catalogueStatus/);
  assert.match(reminders, /saveCatalogue/);

  const vercel = JSON.parse(readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  assert.ok(Array.isArray(vercel.crons) && vercel.crons.some(entry => entry.path === '/api/sendBookingReminders'), 'a scheduler is configured to run the sweep');

  // The board must not render a timer from a client-supplied clock anchor.
  const board = readFileSync(path.join(root, 'src/components/admin/InventoryBoard.jsx'), 'utf8');
  assert.match(board, /useLiveStatus/, 'the board reads live status rather than a static list');
  assert.doesNotMatch(board, /entities\.Room/, 'inventory is not read through the generic entity client');
});

test('the apartments board renders the live state and the timer for each room', async () => {
  const { window, errors } = dom();
  const now = Date.now();
  const payload = {
    generatedAt: new Date(now).toISOString(),
    items: [
      {
        item_type: 'stay', item_id: 'room-1', slug: 'royal-haven', name: 'Royal Haven', location: 'abuja',
        catalogue_status: 'published', price: 250000, image_url: null, capacity: 6,
        check_in_time: '14:00:00', check_out_time: '11:00:00',
        live_status: 'occupied', available_at: new Date(now + 5 * 3600_000).toISOString(),
        current_booking_id: 'b1', current_reference: 'FL-AAAABBBB', current_guest: 'Ada Obi',
        current_starts_at: new Date(now - 19 * 3600_000).toISOString(),
        current_ends_at: new Date(now + 5 * 3600_000).toISOString(),
      },
      {
        item_type: 'stay', item_id: 'room-2', slug: 'luxe-manor', name: 'The Luxe Manor', location: 'abuja',
        catalogue_status: 'published', price: 400000, image_url: null, capacity: 10,
        check_in_time: '14:00:00', check_out_time: '11:00:00',
        live_status: 'booked', next_booking_id: 'b2', next_reference: 'FL-CCCCDDDD', next_guest: 'Bola Ade',
        next_starts_at: new Date(now + 22 * 3600_000).toISOString(),
        next_ends_at: new Date(now + 70 * 3600_000).toISOString(),
      },
    ],
    blocks: [],
  };
  window.fetch = async () => ({ ok: true, status: 200, text: async () => JSON.stringify(payload) });

  const source = `
    import { createRoot } from 'react-dom/client';
    import { BrowserRouter } from 'react-router-dom';
    import AdminApartments from '@/pages/admin/AdminApartments';
    createRoot(document.getElementById('root')).render(<BrowserRouter><AdminApartments /></BrowserRouter>);
  `;
  try {
    window.eval(await bundle(null, [], source));
    await wait(400);
  } catch (error) {
    window.close();
    throw error;
  }

  const text = window.document.body.textContent;
  // The board polls while mounted; closing the window stops every timer so the
  // test process can exit.
  window.close();
  assert.match(text, /Royal Haven/, 'the apartment is listed');
  assert.match(text, /The Luxe Manor/);
  assert.match(text, /Unavailable/, 'an occupied apartment reads as unavailable');
  assert.match(text, /Booked/, 'a reserved apartment reads as booked');
  assert.match(text, /until it is free/, 'the occupied timer counts down to the release');
  assert.match(text, /until check-in/, 'the booked timer counts down to arrival');
  assert.match(text, /FL-AAAABBBB/, 'the booking reference is visible to the admin');
  assert.match(text, /\d+[dhms]/, 'a real countdown is rendered, not a placeholder');
  assert.match(text, /Available/, 'the summary strip is present');
  assert.ok(!errors.some(error => /is not a function|Cannot read/.test(String(error))), String(errors[0] || ''));
});

test('the extras screen lists what is on offer, retires it, and offers it again', async () => {
  const { window, errors } = dom();
  const extras = [
    { id: 'e1', name: 'Airport pickup', price: 25000, unit: 'per_booking', applies_to: 'both', max_qty: 2, active: true, display_order: 1 },
    { id: 'e2', name: 'Late checkout', price: 15000, unit: 'per_booking', applies_to: 'stay', max_qty: 1, active: false, display_order: 2 },
  ];
  window.fetch = async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ extras }) });

  const source = `
    import { createRoot } from 'react-dom/client';
    import { BrowserRouter } from 'react-router-dom';
    import AdminExtras from '@/pages/admin/AdminExtras';
    createRoot(document.getElementById('root')).render(<BrowserRouter><AdminExtras /></BrowserRouter>);
  `;
  try {
    window.eval(await bundle(null, [], source));
    await wait(400);
  } catch (error) {
    window.close();
    throw error;
  }

  const text = window.document.body.textContent;
  window.close();
  assert.match(text, /Airport pickup/, 'a live extra is listed with its price');
  assert.match(text, /25,000/, 'the price is formatted for the operator');
  assert.match(text, /Late checkout/, 'a retired extra is still visible');
  assert.match(text, /Restore/, 'a retired extra can be offered again');
  assert.match(text, /Max quantity|Charged|Available for/, 'the form explains how an extra is priced');
  assert.ok(!errors.some(error => /is not a function|Cannot read/.test(String(error))), String(errors[0] || ''));
});

test('photographs, the month calendar and the quote are wired to the server, not computed locally', async () => {
  const read = file => readFileSync(path.join(root, file), 'utf8');

  // Photographs go through a signed upload, never a pasted service key.
  const uploader = read('src/components/admin/ImageUploader.jsx');
  assert.match(uploader, /catalogueMedia/, 'the uploader asks the API for a signed URL');
  assert.match(uploader, /uploadToSignedUrl/, 'the file is PUT straight to storage');
  assert.match(uploader, /10MB|10 \* 1024 \* 1024/, 'the size limit is stated');
  assert.doesNotMatch(uploader, /SERVICE_ROLE|serviceRole/, 'the browser never holds a service key');

  // The calendar reads one month at a time and hands a drag to the block dialog.
  const calendar = read('src/components/admin/AvailabilityCalendar.jsx');
  assert.match(calendar, /catalogueCalendar/);
  assert.match(calendar, /onBlockRange/);
  const board = read('src/components/admin/InventoryBoard.jsx');
  assert.match(board, /AvailabilityCalendar/, 'the board can open a month');
  assert.match(board, /RatesDialog/, 'the board can open the rate card');
  assert.match(board, /initialRange/, 'a drag prefills the block dialog');

  // The guest page asks the server for a price instead of multiplying in the browser.
  const book = read('src/pages/Book.jsx');
  assert.match(book, /quoteBooking/, 'the booking page is priced by the server');
  assert.doesNotMatch(book, /const total = subtotal \+ chauffeurFee/, 'the local sum is gone');

  // The counter handover stamps times on the server.
  const bookings = read('src/pages/admin/AdminBookings.jsx');
  assert.match(bookings, /checked_in/, 'staff can check a guest in');
  assert.match(bookings, /'completed'/, 'staff can check a guest out');
});

test('a guest who follows the emailed link can rate the stay without an account', async () => {
  const calls = [];
  const { window, errors } = dom(calls);
  window.history.replaceState({}, '', '/review?b=11111111-1111-4111-8111-111111111111&t=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  window.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), body: options.body });
    return { ok: true, status: 201, text: async () => JSON.stringify({ review: { id: 'r1', rating: 4, status: 'pending' } }) };
  };

  const source = `
    import { createRoot } from 'react-dom/client';
    import { BrowserRouter } from 'react-router-dom';
    import LeaveReview from '@/pages/LeaveReview';
    const root = createRoot(document.getElementById('root'));
    root.render(<BrowserRouter><LeaveReview /></BrowserRouter>);
    globalThis.__unmount = () => root.unmount();
  `;
  try {
    window.eval(await bundle(null, [], source));
    await wait(300);
  } catch (error) {
    window.close();
    throw error;
  }

  const document = window.document;
  assert.ok(document.querySelector('form'), 'the rating form is shown straight away');
  assert.match(document.body.textContent, /How was your stay\?/);

  // Four stars, then a sentence: nothing else is asked of the guest.
  const stars = document.querySelectorAll('[role="radio"]');
  assert.equal(stars.length, 5, 'a five-star control');
  stars[3].click();
  const textarea = document.querySelector('textarea');
  Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(textarea, 'Quiet, spotless, and the view at dawn.');
  textarea.dispatchEvent(new window.Event('input', { bubbles: true }));
  await wait(50);
  document.querySelector('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await wait(200);

  assert.equal(calls.length, 1, 'one request, to the review endpoint');
  assert.match(calls[0].url, /\/api\/submitStayReview$/);
  const body = JSON.parse(calls[0].body);
  assert.equal(body.bookingId, '11111111-1111-4111-8111-111111111111');
  assert.equal(body.token, 'a'.repeat(43), 'the token from the link is what authorises the write');
  assert.equal(body.rating, 4);
  assert.match(body.body, /Quiet, spotless/);
  assert.match(document.body.textContent, /Thank you/, 'the guest sees confirmation');
  assert.ok(!errors.some(error => /is not a function|Cannot read/.test(String(error))), String(errors[0] || ''));
  window.__unmount();
  window.close();
});

test('the review request and its answer are wired end to end', async () => {
  const read = file => readFileSync(path.join(root, file), 'utf8');

  const migration = read('supabase/migrations/20261227140000_guest_review_requests.sql');
  assert.match(migration, /reminder_review_sent_at/, 'a stay is asked once');
  assert.match(migration, /review_token_hash/, 'only the token hash is stored');
  assert.match(migration, /booking_review_requests_due/, 'the queue lives in the database');
  assert.match(migration, /unique index/i, 'one review per stay');

  const sweep = read('api/_lib/routes/sendBookingReminders.js');
  assert.match(sweep, /booking_review_requests_due/);
  assert.match(sweep, /reviewRequestHtml/, 'the ask goes out from the existing daily sweep');
  assert.match(sweep, /review_token_hash/, 'the token is written before the email');

  const submit = read('api/_lib/routes/submitStayReview.js');
  assert.match(submit, /hashGuestToken/, 'the link token is verified against its hash');
  assert.match(submit, /reminderRecipients/, 'the team is emailed when a guest answers');
  assert.match(submit, /status: 'pending'/, 'an answer is moderated before it is published');

  const app = read('src/App.jsx');
  assert.match(app, /path="\/review"/, 'the emailed link has a page');

  const dashboard = read('src/components/admin/ReminderPanel.jsx');
  assert.match(dashboard, /review: 'Review request'/, 'operators can see the review queue');
});

test('an administrator can book a room for a customer from the panel', async () => {
  const calls = [];
  const { window, errors } = dom(calls);
  window.fetch = async (url, options = {}) => {
    const target = String(url);
    const body = options.body ? JSON.parse(options.body) : {};
    calls.push({ url: target, body });
    const reply = data => ({ ok: true, status: 200, text: async () => JSON.stringify(data) });
    if (target.includes('/api/catalogueStatus')) {
      return reply({
        items: [
          { item_type: 'stay', item_id: 'r1', slug: 'royal-haven', name: 'Royal Haven', price: 250000, catalogue_status: 'published', live_status: 'available', location: 'abuja' },
          { item_type: 'drive', item_id: 'c1', slug: 'luxurious-style', name: 'Luxurious Style', price: 80000, catalogue_status: 'published', live_status: 'available', location: 'abuja' },
        ],
      });
    }
    if (target.includes('/api/quoteBooking')) return reply({ quote: { total: 500000, subtotal: 500000, nights: 2, seasonal: false, serviceFee: 0, vat: 0 } });
    if (target.includes('/api/adminCreateBooking')) {
      return reply({
        booking: {
          id: 'b1', booking_reference: 'FL-AB12CD34', item_name: 'Royal Haven',
          start_date: body.start_date, end_date: body.end_date, total_amount: 500000, payment_method: 'office', payment_status: 'paid',
          guest_name: body.guest_name, guest_email: body.guest_email, guest_phone: body.guest_phone,
          booked_by_name: body.booked_by_name, booked_by_role: 'staff',
        },
        paid: true, emailed: true,
      });
    }
    return reply({});
  };

  const source = `
    import { createRoot } from 'react-dom/client';
    import ManualBookingDialog from '@/components/admin/ManualBookingDialog';
    const root = createRoot(document.getElementById('root'));
    root.render(<ManualBookingDialog open onClose={() => {}} onCreated={() => { globalThis.__created = true; }} isAdmin />);
    globalThis.__unmount = () => root.unmount();
  `;
  try {
    window.eval(await bundle(null, [], source));
    await wait(350);
  } catch (error) {
    window.close();
    throw error;
  }

  const document = window.document;
  const select = document.querySelector('select');
  assert.ok(select, 'the catalogue is offered');
  assert.equal(select.options.length, 2, 'only the published Abuja apartment plus the placeholder');

  // The office picks the town first: Uyo must not offer an Abuja listing.
  const clickCity = async label => {
    const button = [...document.querySelectorAll('button')].find(node => node.textContent.trim() === label);
    assert.ok(button, `the ${label} toggle is offered`);
    button.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    await wait(150);
  };

  await clickCity('Uyo');
  assert.equal(document.querySelector('select').options.length, 1, 'Uyo offers only its own listings, and it has none');
  assert.match(document.body.textContent, /Nothing published in Uyo/);

  await clickCity('Abuja');
  const abuja = document.querySelector('select');
  assert.equal(abuja.options.length, 2, 'Abuja comes back with its own apartment');

  Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set.call(abuja, 'royal-haven');
  abuja.dispatchEvent(new window.Event('change', { bubbles: true }));
  await wait(400);

  assert.match(document.body.textContent, /500,000/, 'the server quote is shown before anything is written');

  setInput(window, document.querySelector('[aria-label="Booked by"]'), 'Ada Obi');
  setInput(window, document.querySelector('[aria-label="Guest name"]'), 'Walk-in Guest');
  setInput(window, document.querySelector('[aria-label="Guest phone"]'), '08011112222');
  setInput(window, document.querySelector('[aria-label="Guest email"]'), 'desk@example.com');
  await wait(50);

  document.querySelector('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await wait(250);

  const created = calls.filter(call => call.url.includes('/api/adminCreateBooking'));
  assert.equal(created.length, 1, 'one booking request');
  assert.equal(created[0].body.item_id, 'royal-haven');
  assert.equal(created[0].body.guest_name, 'Walk-in Guest');
  assert.equal(created[0].body.guest_email, 'desk@example.com');
  assert.equal(created[0].body.payment_received, true, 'the desk received the money');
  assert.equal(created[0].body.booking_type, 'stay');
  assert.equal(created[0].body.booked_by_name, 'Ada Obi', 'the person who took the booking travels with it');
  assert.equal(window.__created, true, 'the bookings screen is told to refresh');
  assert.match(document.body.textContent, /FL-AB12CD34/, 'the reference is shown for the operator to read out');
  assert.match(document.body.textContent, /Booked and paid/);
  // The summary names the client and the staff member who took it.
  assert.match(document.body.textContent, /Client/);
  assert.match(document.body.textContent, /Walk-in Guest/);
  assert.match(document.body.textContent, /Booked by/);
  assert.match(document.body.textContent, /Ada Obi/);
  assert.ok(!errors.some(error => /is not a function|Cannot read/.test(String(error))), String(errors[0] || ''));
  window.__unmount();
  window.close();
});

test('the manual booking button is wired to the office booking route', async () => {
  const read = file => readFileSync(path.join(root, file), 'utf8');

  const screen = read('src/pages/admin/AdminBookings.jsx');
  assert.match(screen, /ManualBookingDialog/, 'the bookings screen hosts the dialog');
  assert.match(screen, /New booking/, 'there is a button for it');
  assert.match(screen, /office: 'Office \/ cash'/, 'a desk booking is labelled honestly in the details');

  const dialog = read('src/components/admin/ManualBookingDialog.jsx');
  assert.match(dialog, /adminCreateBooking/, 'the dialog writes through the staff-only route');
  assert.match(dialog, /quoteBooking/, 'the price comes from the server, not the form');
  assert.match(dialog, /payment_received/, 'the operator decides whether the money was taken');
  assert.match(dialog, /booked_by_name/, 'the person who took the booking is recorded, not just the client');
  assert.match(dialog, /aria-label="Booked by"/, 'the desk is asked for its name');
  assert.match(screen, /Booked by/, 'the bookings summary shows who took it');

  const route = read('api/_lib/routes/adminCreateBooking.js');
  assert.match(route, /actor\.privileged/, 'only staff can use it');
  assert.match(route, /actor\.isAdmin/, 'recording a payment needs an administrator');
  assert.match(route, /createBookingRecord/, 'it reuses the public booking path rather than a second one');
  assert.match(route, /sendBookingEmail/, 'a paid booking is confirmed to the guest');
});
