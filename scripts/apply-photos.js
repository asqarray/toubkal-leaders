// Adds the real tour photos (public/img/photos) to an existing database.
// Usage: npm run photos            (only tours still using illustrations)
//        npm run photos -- --force (overwrite every tour's main picture and gallery)
require('../src/env');
const { db } = require('../src/db');
const { applyPhotos } = require('../seed/seed');
const n = applyPhotos(db, { force: process.argv.includes('--force') });
console.log(`Updated ${n} tour(s) with real photos.`);
