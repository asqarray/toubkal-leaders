// Free guides offered to visitors in exchange for their email (lead magnet).
// Each guide is a web page (/guides/<slug>, translated like every page) and a PDF per language
// (public/guides/<file>-<lang>.pdf, made by `npm run guides` from the pages).
const GUIDES = {
  toubkal: {
    slug: 'toubkal',
    title: 'The Toubkal Climbing Guide',
    short: 'Toubkal guide',
    subtitle: 'Seasons, difficulty, the best itinerary, altitude, packing list and practical tips, from the Amazigh guides of Imlil.',
    image: '/img/photos/toubkal-trek-3-days-7.webp',
    pdf: 'toubkal-climbing-guide',
    tours: ['toubkal-ascent-2-days', 'toubkal-trek-3-days', 'toubkal-ouanoukrim-4-days', 'toubkal-winter-ascent-3-days'],
    pitch: 'best season, 2 or 3 days, altitude tips and the full packing list',
  },
  sahara: {
    slug: 'sahara',
    title: 'The Sahara Desert Guide',
    short: 'Sahara guide',
    subtitle: 'Merzouga, Zagora or Erg Chigaga, how many days, the best months, the desert camp and what to wear.',
    image: '/img/photos/marrakech-merzouga-desert-3-days-1.webp',
    pdf: 'sahara-desert-guide',
    tours: ['zagora-desert-2-days', 'marrakech-merzouga-desert-3-days', 'marrakech-merzouga-desert-4-days', 'erg-chigaga-desert-4-days'],
    pitch: 'which desert to choose, how many days, the best months and what to pack',
  },
};

/** The guide that fits a page: Sahara pages and articles → Sahara guide, everything else → Toubkal guide. */
function guideFor(path = '') {
  const p = String(path).replace(/^\/(fr|nl|de|es)(?=\/|$)/, '');
  return /sahara|desert|merzouga|zagora|chigaga|dune|camel/.test(p) ? GUIDES.sahara : GUIDES.toubkal;
}

module.exports = { GUIDES, guideFor };
