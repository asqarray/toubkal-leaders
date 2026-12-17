// First-run seeding: settings, admin user, tours, testimonials, blog posts.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { db, getSettings, setSetting, DATA_DIR } = require('../src/db');
const { TOURS, TESTIMONIALS } = require('./tours');

const DEFAULT_SETTINGS = {
  site_name: 'Toubkal Leaders',
  tagline: 'Mount Toubkal treks & Sahara tours with local Amazigh guides',
  phone: process.env.COMPANY_PHONE || '+212 600 000 000',
  whatsapp: process.env.COMPANY_WHATSAPP || '212600000000',
  email: process.env.COMPANY_EMAIL || 'info@toubkal-leaders.com',
  address: 'Imlil, Asni, Al Haouz, High Atlas, Morocco',
  admin_notify_email: process.env.ADMIN_EMAIL || '',
  signature_name: 'The Toubkal Leaders team',
  account_holder: process.env.BANK_ACCOUNT_HOLDER || '',
  bank_name: process.env.BANK_NAME || '',
  iban: process.env.BANK_IBAN || '',
  swift: process.env.BANK_SWIFT || '',
  deposit_percent: '30',
  deposit_deadline_days: '5',
  currency: 'EUR',
  cancellation_policy: 'Deposits are fully refundable up to 30 days before departure, 50% refundable up to 14 days before.',
  deepseek_api_key: process.env.DEEPSEEK_API_KEY || '',
  deepseek_model: 'deepseek-chat',
  ai_enabled: '1',
  ai_persona: 'Warm, concise and knowledgeable about the High Atlas, Mount Toubkal and the Moroccan Sahara. Proud of Amazigh culture; sprinkles in a Tamazight word now and then (Azul = hello, Tanmirt = thank you).',
  email_language: 'English',
  years_experience: '15',
  happy_travellers: '12000',
  base_url: process.env.BASE_URL || '',
};

function seedIfEmpty() {
  const s = getSettings();
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) if (!(k in s)) setSetting(k, v);

  if (!db.prepare('SELECT COUNT(*) n FROM admins').get().n) {
    const pass = process.env.ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');
    db.prepare('INSERT INTO admins(username, password_hash) VALUES(?, ?)').run(process.env.ADMIN_USERNAME || 'admin', bcrypt.hashSync(pass, 10));
    if (!process.env.ADMIN_PASSWORD) {
      const f = path.join(DATA_DIR, 'ADMIN_PASSWORD.txt');
      fs.writeFileSync(f, `username: admin\npassword: ${pass}\nChange it in Admin → Settings, then delete this file.\n`);
      console.log(`\n  ⵣ Admin account created → username: admin  password: ${pass}\n    (also saved in ${f})\n`);
    }
  }

  if (!db.prepare('SELECT COUNT(*) n FROM tours').get().n) {
    const cols = ['slug', 'title', 'category', 'duration_days', 'difficulty', 'price_eur', 'price_note', 'summary', 'description', 'highlights', 'itinerary',
      'included', 'excluded', 'image', 'max_altitude', 'start_point', 'group_size', 'season', 'featured', 'sort', 'meta_title', 'meta_description', 'keywords'];
    const ins = db.prepare(`INSERT INTO tours(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')})`);
    for (const t of TOURS) ins.run(...cols.map(c => Array.isArray(t[c]) ? JSON.stringify(t[c]) : (t[c] ?? null)));
    applyPhotos(db);
  }

  if (!db.prepare('SELECT COUNT(*) n FROM testimonials').get().n) {
    const ins = db.prepare('INSERT INTO testimonials(name, country, text, tour, sort) VALUES(?,?,?,?,?)');
    TESTIMONIALS.forEach((t, i) => ins.run(t.name, t.country, t.text, t.tour, i));
  }

  if (!db.prepare('SELECT COUNT(*) n FROM posts').get().n) {
    const posts = [...require('./posts-toubkal'), ...require('./posts-sahara'), ...require('./posts-culture')];
    const ins = db.prepare(`INSERT INTO posts(slug, title, excerpt, content, image, category, tags, keyword, meta_title, meta_description, published_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`);
    for (const p of posts) ins.run(p.slug, p.title, p.excerpt, p.content.trim(), p.image, p.category, p.tags, p.keyword, p.meta_title, p.meta_description, p.date);
  }
}

// Put the real mount-toubkal.com photos on the tours. Only replaces a tour's
// picture if it is still a built-in illustration, so admin choices are kept.
function applyPhotos(db, { force = false } = {}) {
  const PHOTOS = require('./photos');
  const upd = db.prepare('UPDATE tours SET image = ?, gallery = ? WHERE slug = ?');
  let n = 0;
  for (const [slug, p] of Object.entries(PHOTOS)) {
    const t = db.prepare('SELECT image, gallery FROM tours WHERE slug = ?').get(slug);
    if (!t) continue;
    const illustrated = !t.image || t.image.startsWith('/img/scene-');
    const noGallery = !t.gallery || t.gallery === '[]';
    if (!force && !illustrated && !noGallery) continue;
    upd.run(force || illustrated ? p.image : t.image, JSON.stringify(force || noGallery ? p.gallery : JSON.parse(t.gallery)), slug);
    n++;
  }
  return n;
}

module.exports = { seedIfEmpty, applyPhotos };
