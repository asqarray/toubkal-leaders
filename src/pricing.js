// Season + group-size pricing, shared by the server, the AI catalogue and
// (as a copy of the same rules) the booking calculator in public/js/main.js.
//
// A tour has:
//   price_eur         per-person summer price ("from" price shown on cards)
//   price_winter_eur  per-person winter price (optional)
//   group_prices      [{ min, max, price, winter }] per-person price by group size (optional)
// Winter months come from the "winter_months" setting, e.g. "12,1,2,3".

function winterMonths(settings) {
  const list = String(settings?.winter_months || '12,1,2,3').split(/[^\d]+/).map(Number).filter(m => m >= 1 && m <= 12);
  return list.length ? list : [12, 1, 2, 3];
}

function seasonFor(dateStr, settings) {
  const m = /^\d{4}-(\d{2})-\d{2}$/.exec(String(dateStr || ''));
  if (!m) return 'summer';
  return winterMonths(settings).includes(parseInt(m[1], 10)) ? 'winter' : 'summer';
}

function tierFor(tour, people) {
  const tiers = (tour.group_prices || []).filter(t => t && t.min).sort((a, b) => a.min - b.min);
  if (!tiers.length) return null;
  // Smaller groups than the first tier (e.g. a solo traveller) pay the first tier's price.
  if (people < tiers[0].min) return tiers[0];
  return tiers.find(t => people >= t.min && (!t.max || people <= t.max)) || tiers[tiers.length - 1];
}

// Per-person price for a group of `people` in `season` ('summer' | 'winter').
function unitPrice(tour, people, season) {
  const tier = tierFor(tour, people);
  if (season === 'winter') {
    if (tier && tier.winter) return Number(tier.winter);
    if (tour.price_winter_eur) return Number(tour.price_winter_eur);
  }
  if (tier && tier.price) return Number(tier.price);
  return Number(tour.price_eur) || 0;
}

function quote(tour, people, dateStr, settings) {
  const season = seasonFor(dateStr, settings);
  const unit = unitPrice(tour, people, season);
  return { season, unit, total: Math.round(unit * people * 100) / 100 };
}

// Lowest winter price, for "Winter from €…" labels. Null when the tour has no winter price.
function winterFrom(tour) {
  const vals = [tour.price_winter_eur, ...(tour.group_prices || []).map(t => t.winter)].map(Number).filter(v => v > 0);
  return vals.length ? Math.min(...vals) : null;
}

// "2: 142 / 180" lines <-> [{min,max,price,winter}] for the admin textarea.
function parseGroupPrices(text) {
  const out = [];
  for (const line of String(text || '').split('\n')) {
    const m = /^\s*(\d+)\s*(?:(?:-|–|to)\s*(\d+)|(\+))?\s*[:=]\s*€?\s*(\d+(?:\.\d+)?)\s*(?:\/\s*€?\s*(\d+(?:\.\d+)?))?/i.exec(line);
    if (!m) continue;
    const min = parseInt(m[1], 10);
    out.push({ min, max: m[3] ? null : (m[2] ? parseInt(m[2], 10) : min), price: parseFloat(m[4]), winter: m[5] ? parseFloat(m[5]) : null });
  }
  return out.sort((a, b) => a.min - b.min);
}
function formatGroupPrices(tiers) {
  return (tiers || []).map(t => `${t.min}${t.max == null ? '+' : t.max !== t.min ? '-' + t.max : ''}: ${t.price}${t.winter ? ' / ' + t.winter : ''}`).join('\n');
}
function groupLabel(t) {
  if (t.max == null) return `${t.min}+ people`;
  if (t.max === t.min) return `${t.min} ${t.min === 1 ? 'person' : 'people'}`;
  return `${t.min}–${t.max} people`;
}

const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// "Dec–Mar" style label for the winter season, and the complement for summer.
function seasonLabels(settings, locale) {
  const w = winterMonths(settings);
  const MONTHS = locale ? Array.from({ length: 12 }, (_, i) => new Intl.DateTimeFormat(locale, { month: 'short' }).format(new Date(2026, i, 15)).replace(/\.$/, '')) : MONTHS_EN;
  const runs = list => {
    const set = new Set(list); if (!set.size) return '';
    let start = list.find(m => !set.has(m === 1 ? 12 : m - 1)) ?? list[0];
    const ordered = []; for (let i = 0, m = start; i < 12; i++, m = m % 12 + 1) if (set.has(m)) ordered.push(m);
    return ordered.length === 1 ? MONTHS[ordered[0] - 1] : `${MONTHS[ordered[0] - 1]}–${MONTHS[ordered[ordered.length - 1] - 1]}`;
  };
  const summer = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].filter(m => !w.includes(m));
  return { winter: runs(w), summer: runs(summer) };
}

module.exports = { winterMonths, seasonFor, tierFor, unitPrice, quote, winterFrom, parseGroupPrices, formatGroupPrices, groupLabel, seasonLabels };
