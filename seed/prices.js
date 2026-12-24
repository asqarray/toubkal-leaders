// Prices from mount-toubkal.com (per person, by group size), matched to tours of the
// same length and route. Summer = the summer trip's page, winter = the winter trip's page.
// Tours with no matching trip on the old site keep their own prices.
const t = (min, max, price, winter = null) => ({ min, max, price, winter });
const NOTE = 'per person for groups of 7–13. Smaller groups: see the price table.';
module.exports = {
  // "Mount Toubkal 2 Day Trek" + "Toubkal Winter Climb - 2 days Trek"
  'toubkal-ascent-2-days': { price: 120, winter: 145, tiers: [t(2, 2, 142, 180), t(3, 6, 133, 165), t(7, 13, 120, 145)], note: NOTE },
  // "Toubkal 3 Day Trek Adventure" + "Toubkal Mountain Winter Climb Trek" (3 days)
  'toubkal-trek-3-days': { price: 210, winter: 240, tiers: [t(2, 2, 240, 290), t(3, 6, 230, 270), t(7, 13, 210, 240)], note: NOTE },
  // Winter-only trip: "Toubkal Mountain Winter Climb Trek" (3 days)
  'toubkal-winter-ascent-3-days': { price: 240, winter: null, tiers: [t(2, 2, 290), t(3, 6, 270), t(7, 13, 240)], note: 'per person for groups of 7–13, includes crampons & ice axe.' },
  // "4-Day Adventure: Conquer 4 Peaks in the Atlas" + "Mt Toubkal Ascent – 4 Days" (winter)
  'toubkal-ouanoukrim-4-days': { price: 290, winter: 320, tiers: [t(2, 2, 390, 385), t(3, 6, 370, 355), t(7, 13, 290, 320)], note: NOTE },
  // "3 days guided trek tour in the High Atlas Mountains"
  'atlas-berber-villages-trek-3-days': { price: 240, winter: null, tiers: [t(2, 2, 300), t(3, 6, 280), t(7, 13, 240)], note: NOTE },
  // "Toubkal Summit & Sahara Desert 6 Days" / "Berber Trails and Desert Tides – 7 Days" (same prices)
  'toubkal-and-sahara-7-days': { price: 695, winter: null, tiers: [t(2, 2, 750), t(3, 6, 715), t(7, 13, 695)], note: NOTE },
};
