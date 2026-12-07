// The photographs of the Abuja property.
//
// These are real pictures of the apartments, not renders or stock: the marble
// panelling, the gold curtains, the inverter room and the parking court are
// all as they are handed over. Every file lives in `public/gallery` at two
// sizes, so the wall loads 640px plates and the full-screen carousel loads the
// 1600–1800px originals.
//
// `wide` decides the plate's shape: the landscape photographs are the rooms
// seen end to end, the portrait ones are corners and details.
const base = '/gallery';

const photo = (slug, caption, alt, wide = false) => ({
  src: `${base}/${slug}.jpg`,
  thumb: `${base}/${slug}-sm.jpg`,
  caption,
  alt,
  wide,
});

export const GALLERY = [
  photo('front', 'The court at Durumi', 'The apartment building at Durumi with the parking court and carports in front of it', true),
  photo('living', 'The main living room', 'A double-height living room with mustard bouclé sofas, marble-panelled walls and a chandelier', true),
  photo('suite', 'The Luxe Manor suite', 'A king bed with gold curtains and a marble feature panel behind the headboard', true),
  photo('bedroom', 'A bedroom, made up', 'A king bed with white linen, gold curtains and a lit marble headboard panel'),
  photo('dining', 'The dining room', 'A marble dining table with six upholstered chairs and a marble feature wall'),
  photo('stairs', 'The staircase', 'A marble and black granite staircase with a glass balustrade and a hanging pendant cluster'),
  photo('kitchen', 'The kitchen', 'A fitted kitchen with pale cabinets, black worktops, a sink and a washing machine'),
  photo('bathroom', 'The guest bathroom', 'A gold vessel basin below a mirror, with a carved screen lit from behind'),
  photo('lounge-tv', 'The television wall', 'A large television mounted on a slatted wood wall with a floating media unit'),
  photo('tub-chairs', 'Sitting corner', 'Two grey velvet tub chairs on a patterned rug beside gold curtains'),
  photo('dining-above', 'Dining, from above', 'A marble dining table and orange velvet chairs seen from the stair landing', true),
  photo('bedroom-two', 'A second bedroom', 'A double bed with grey bedding, gold curtains and a black vanity mirror'),
  photo('marble-panel', 'Panelling and light', 'A dark slatted wall panel beside a gold-veined marble wall with hidden strip lighting'),
  photo('vanity-mirror', 'The dressing table', 'A tall mirror leaning against slatted wood panelling above a white dresser'),
  photo('power', 'Power that stays on', 'An inverter and two Felicity solar batteries behind a white carved screen'),
  photo('kitchen-side', 'The kitchen, second run', 'Black marble worktops and pale cabinets with a washing machine beneath'),
  photo('suite-entry', 'Entering the suite', 'A doorway opening onto a bedroom with a marble and gold feature wall'),
  photo('armchairs', 'The reading corner', 'Two patterned armchairs beside gold curtains and a marble panel'),
  photo('bedroom-three', 'The master bedroom', 'A large bed with white linen and a black mirror above the vanity'),
];

// Three plates the home page leads with: the building, the room, the detail.
export const FEATURED = ['front', 'living', 'suite'];

export const bySlug = slug => GALLERY.find(item => item.src.includes(`/${slug}.jpg`));
