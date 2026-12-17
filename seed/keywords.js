// Keyword map used by Admin → SEO and docs/keyword-analysis.md.
// demand / difficulty are relative estimates (High / Medium / Low) — validate
// with Google Search Console + Keyword Planner once the site has traffic.
// target: the page that should rank for it ("post:<slug>" or a URL).
const KEYWORDS = [
  // --- Cluster 1: Mount Toubkal (money + informational) ---
  { keyword: 'mount toubkal trek', cluster: 'Toubkal', intent: 'Commercial', demand: 'High', difficulty: 'High', priority: 1, target: '/treks' },
  { keyword: 'climb mount toubkal', cluster: 'Toubkal', intent: 'Commercial', demand: 'High', difficulty: 'High', priority: 1, target: '/tours/toubkal-ascent-2-days' },
  { keyword: 'toubkal 2 day trek', cluster: 'Toubkal', intent: 'Transactional', demand: 'Medium', difficulty: 'Medium', priority: 1, target: '/tours/toubkal-ascent-2-days' },
  { keyword: 'toubkal trek from marrakech', cluster: 'Toubkal', intent: 'Transactional', demand: 'Medium', difficulty: 'Medium', priority: 1, target: '/tours/toubkal-trek-3-days' },
  { keyword: 'mount toubkal guide', cluster: 'Toubkal', intent: 'Transactional', demand: 'Medium', difficulty: 'Medium', priority: 1, target: 'post:do-you-need-a-guide-to-climb-toubkal' },
  { keyword: 'how hard is it to climb toubkal', cluster: 'Toubkal', intent: 'Informational', demand: 'Medium', difficulty: 'Low', priority: 1, target: 'post:how-hard-is-it-to-climb-mount-toubkal' },
  { keyword: 'best time to climb toubkal', cluster: 'Toubkal', intent: 'Informational', demand: 'Medium', difficulty: 'Low', priority: 1, target: 'post:best-time-to-climb-mount-toubkal' },
  { keyword: 'toubkal winter climb', cluster: 'Toubkal', intent: 'Commercial', demand: 'Medium', difficulty: 'Low', priority: 1, target: 'post:toubkal-in-winter' },
  { keyword: 'toubkal packing list', cluster: 'Toubkal', intent: 'Informational', demand: 'Low', difficulty: 'Low', priority: 2, target: 'post:toubkal-packing-list' },
  { keyword: 'toubkal trek cost', cluster: 'Toubkal', intent: 'Commercial', demand: 'Medium', difficulty: 'Low', priority: 1, target: 'post:how-much-does-it-cost-to-climb-toubkal' },
  { keyword: 'toubkal altitude sickness', cluster: 'Toubkal', intent: 'Informational', demand: 'Low', difficulty: 'Low', priority: 2, target: 'post:altitude-sickness-on-toubkal' },
  { keyword: 'toubkal refuge', cluster: 'Toubkal', intent: 'Informational', demand: 'Medium', difficulty: 'Low', priority: 2, target: 'post:mount-toubkal-trek-complete-guide' },
  { keyword: 'toubkal height', cluster: 'Toubkal', intent: 'Informational', demand: 'Medium', difficulty: 'Low', priority: 3, target: 'post:mount-toubkal-trek-complete-guide' },
  { keyword: 'toubkal circuit trek', cluster: 'Toubkal', intent: 'Commercial', demand: 'Low', difficulty: 'Low', priority: 2, target: '/tours/toubkal-circuit-6-days' },
  { keyword: 'toubkal 2 day vs 3 day', cluster: 'Toubkal', intent: 'Commercial', demand: 'Low', difficulty: 'Low', priority: 2, target: 'post:toubkal-2-day-vs-3-day-trek' },
  // --- Cluster 2: High Atlas ---
  { keyword: 'atlas mountains trek', cluster: 'Atlas Mountains', intent: 'Commercial', demand: 'High', difficulty: 'High', priority: 1, target: '/treks' },
  { keyword: 'high atlas trekking', cluster: 'Atlas Mountains', intent: 'Commercial', demand: 'Medium', difficulty: 'Medium', priority: 1, target: '/treks' },
  { keyword: 'atlas mountains day trip from marrakech', cluster: 'Atlas Mountains', intent: 'Transactional', demand: 'High', difficulty: 'High', priority: 1, target: 'post:atlas-mountains-day-trip-from-marrakech' },
  { keyword: 'imlil morocco', cluster: 'Atlas Mountains', intent: 'Informational', demand: 'Medium', difficulty: 'Low', priority: 1, target: 'post:imlil-village-guide' },
  { keyword: 'berber villages trek', cluster: 'Atlas Mountains', intent: 'Commercial', demand: 'Low', difficulty: 'Low', priority: 2, target: '/tours/atlas-berber-villages-trek-3-days' },
  { keyword: 'mgoun trek', cluster: 'Atlas Mountains', intent: 'Commercial', demand: 'Low', difficulty: 'Low', priority: 2, target: 'post:mgoun-trek-guide' },
  // --- Cluster 3: Sahara ---
  { keyword: 'sahara desert tour from marrakech', cluster: 'Sahara', intent: 'Transactional', demand: 'High', difficulty: 'High', priority: 1, target: '/sahara-tours' },
  { keyword: '3 day desert tour from marrakech', cluster: 'Sahara', intent: 'Transactional', demand: 'High', difficulty: 'High', priority: 1, target: '/tours/marrakech-merzouga-desert-3-days' },
  { keyword: 'merzouga desert tour', cluster: 'Sahara', intent: 'Transactional', demand: 'High', difficulty: 'Medium', priority: 1, target: '/tours/marrakech-merzouga-desert-4-days' },
  { keyword: 'merzouga desert camp', cluster: 'Sahara', intent: 'Commercial', demand: 'Medium', difficulty: 'Medium', priority: 2, target: 'post:night-in-erg-chebbi-desert-camp' },
  { keyword: 'merzouga vs zagora', cluster: 'Sahara', intent: 'Informational', demand: 'Low', difficulty: 'Low', priority: 1, target: 'post:merzouga-vs-zagora' },
  { keyword: 'zagora desert tour', cluster: 'Sahara', intent: 'Transactional', demand: 'Medium', difficulty: 'Medium', priority: 2, target: '/tours/zagora-desert-2-days' },
  { keyword: 'erg chigaga tour', cluster: 'Sahara', intent: 'Transactional', demand: 'Low', difficulty: 'Low', priority: 2, target: 'post:erg-chigaga-guide' },
  { keyword: 'marrakech to fes desert tour', cluster: 'Sahara', intent: 'Transactional', demand: 'Medium', difficulty: 'Medium', priority: 1, target: '/tours/marrakech-to-fes-desert-3-days' },
  { keyword: 'what to wear in the sahara desert', cluster: 'Sahara', intent: 'Informational', demand: 'Medium', difficulty: 'Low', priority: 2, target: 'post:what-to-wear-in-the-sahara-desert' },
  { keyword: 'camel trek morocco', cluster: 'Sahara', intent: 'Commercial', demand: 'Medium', difficulty: 'Medium', priority: 2, target: '/sahara-tours' },
  // --- Cluster 4: Combined / itineraries ---
  { keyword: 'morocco trekking tours', cluster: 'Combined', intent: 'Commercial', demand: 'Medium', difficulty: 'High', priority: 1, target: '/tours' },
  { keyword: 'toubkal and sahara tour', cluster: 'Combined', intent: 'Transactional', demand: 'Low', difficulty: 'Low', priority: 1, target: '/tours/toubkal-and-sahara-7-days' },
  { keyword: 'morocco 7 day itinerary', cluster: 'Combined', intent: 'Informational', demand: 'High', difficulty: 'High', priority: 2, target: 'post:toubkal-and-sahara-in-one-week' },
  // --- Cluster 5: Amazigh culture (brand + unique authority) ---
  { keyword: 'amazigh culture', cluster: 'Amazigh Culture', intent: 'Informational', demand: 'Medium', difficulty: 'Medium', priority: 2, target: 'post:amazigh-culture-who-are-the-berbers' },
  { keyword: 'tifinagh alphabet', cluster: 'Amazigh Culture', intent: 'Informational', demand: 'Medium', difficulty: 'Low', priority: 3, target: 'post:tifinagh-alphabet-explained' },
  { keyword: 'berber food morocco', cluster: 'Amazigh Culture', intent: 'Informational', demand: 'Medium', difficulty: 'Medium', priority: 3, target: 'post:amazigh-food-guide' },
  { keyword: 'yennayer amazigh new year', cluster: 'Amazigh Culture', intent: 'Informational', demand: 'Medium', difficulty: 'Low', priority: 3, target: 'post:yennayer-amazigh-new-year' },
  // --- Cluster 6: Safety & practical ---
  { keyword: 'is morocco safe for trekking', cluster: 'Travel Tips', intent: 'Informational', demand: 'Medium', difficulty: 'Low', priority: 2, target: 'post:is-morocco-safe-for-trekking' },
  { keyword: 'solo female travel morocco', cluster: 'Travel Tips', intent: 'Informational', demand: 'High', difficulty: 'High', priority: 3, target: 'post:solo-female-trekking-morocco' },
  { keyword: 'marrakech to imlil', cluster: 'Travel Tips', intent: 'Informational', demand: 'Medium', difficulty: 'Low', priority: 2, target: 'post:how-to-get-from-marrakech-to-imlil' },
  { keyword: 'morocco in winter', cluster: 'Travel Tips', intent: 'Informational', demand: 'Medium', difficulty: 'Medium', priority: 3, target: 'post:morocco-in-winter-mountains-and-desert' },
];
module.exports = { KEYWORDS };
