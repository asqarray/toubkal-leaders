// Brings an existing database up to date with what was taken from mount-toubkal.com:
// contact details, team, prices, photos and YouTube videos.
// Usage: npm run import-old-site            (fills only what is still empty or a placeholder)
//        npm run import-old-site -- --force (overwrites prices, photos and videos)
require('../src/env');
const { db, getSettings, setSetting } = require('../src/db');
const { applyTranslations, applyPhotos, applyPostPhotos, applyPrices, applyTeam, applyVideos } = require('../seed/seed');
const force = process.argv.includes('--force');

const s = getSettings();
const placeholders = { phone: ['+212 600 000 000', ''], whatsapp: ['212600000000', ''], address: ['Imlil, Asni, Al Haouz, High Atlas, Morocco', ''] };
const real = { phone: '+212 671 455 266', whatsapp: '212671455266', address: 'Aroumd (Armed) 42152, Imlil, High Atlas, Morocco' };
for (const [k, list] of Object.entries(placeholders)) if (force || list.includes(s[k] ?? '')) setSetting(k, real[k]);
if (!s.winter_months) setSetting('winter_months', '12,1,2,3');
if (!s.toubkal_summits) setSetting('toubkal_summits', '100');
if (s.years_experience === '15') setSetting('years_experience', '20');

const team = db.prepare('SELECT COUNT(*) n FROM team').get().n ? 0 : (applyTeam(db), 1);
console.log(`Contact details checked. Team ${team ? 'added' : 'already present'}.`);
console.log(`Prices: ${applyPrices(db, { force })} tour(s) updated.`);
console.log(`Photos: ${applyPhotos(db, { force })} tour(s) updated.`);
console.log(`Journal covers: ${applyPostPhotos(db)} article(s) updated.`);
console.log(`Translations: ${applyTranslations(db)} imported.`);
console.log(`Videos: ${applyVideos(db, { force })} tour(s) updated.`);
