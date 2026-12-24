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
  phone: process.env.COMPANY_PHONE || '+212 671 455 266',
  whatsapp: process.env.COMPANY_WHATSAPP || '212671455266',
  email: process.env.COMPANY_EMAIL || 'info@toubkal-leaders.com',
  address: 'Aroumd (Armed) 42152, Imlil, High Atlas, Morocco',
  admin_notify_email: process.env.ADMIN_EMAIL || '',
  signature_name: 'The Toubkal Leaders team',
  account_holder: process.env.BANK_ACCOUNT_HOLDER || '',
  bank_name: process.env.BANK_NAME || '',
  iban: process.env.BANK_IBAN || '',
  swift: process.env.BANK_SWIFT || '',
  deposit_percent: '30',
  deposit_deadline_days: '5',
  currency: 'EUR',
  winter_months: '12,1,2,3',
  cancellation_policy: 'Deposits are fully refundable up to 30 days before departure, 50% refundable up to 14 days before.',
  deepseek_api_key: process.env.DEEPSEEK_API_KEY || '',
  deepseek_model: 'deepseek-chat',
  ai_enabled: '1',
  ai_persona: 'Warm, concise and knowledgeable about the High Atlas, Mount Toubkal and the Moroccan Sahara. Proud of Amazigh culture; sprinkles in a Tamazight word now and then (Azul = hello, Tanmirt = thank you).',
  email_language: 'English',
  years_experience: '20',
  toubkal_summits: '100',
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
    applyPrices(db, { force: true });
    applyVideos(db);
  }

  if (!db.prepare('SELECT COUNT(*) n FROM team').get().n) applyTeam(db);

  if (!db.prepare('SELECT COUNT(*) n FROM testimonials').get().n) {
    const ins = db.prepare('INSERT INTO testimonials(name, country, text, tour, sort) VALUES(?,?,?,?,?)');
    TESTIMONIALS.forEach((t, i) => ins.run(t.name, t.country, t.text, t.tour, i));
  }

  if (!db.prepare('SELECT COUNT(*) n FROM posts').get().n) {
    const posts = [...require('./posts-toubkal'), ...require('./posts-sahara'), ...require('./posts-culture')];
    const ins = db.prepare(`INSERT INTO posts(slug, title, excerpt, content, image, category, tags, keyword, meta_title, meta_description, published_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`);
    for (const p of posts) ins.run(p.slug, p.title, p.excerpt, p.content.trim(), p.image, p.category, p.tags, p.keyword, p.meta_title, p.meta_description, p.date);
    applyPostPhotos(db);
  }
  applyTranslations(db);
}

// French, Dutch, German and Spanish versions of the seeded tours, articles and team (seed/translations.json).
function applyTranslations(db, { overwrite = false } = {}) {
  const file = require('path').join(__dirname, 'translations.json');
  if (!require('fs').existsSync(file)) return 0;
  if (!overwrite && db.prepare('SELECT COUNT(*) n FROM translations').get().n) return 0;
  return require('../src/translate').importAll(JSON.parse(require('fs').readFileSync(file, 'utf8')), { overwrite });
}

// Put the real mount-toubkal.com photos on the tours. Only replaces a tour's
// picture if it is still a built-in illustration, so admin choices are kept.
// Journal covers: replace drawn illustrations with real photos (never overrides an uploaded image).
function applyPostPhotos(db) {
  const MAP = require('./post-photos');
  const upd = db.prepare("UPDATE posts SET image = ? WHERE slug = ? AND (image IS NULL OR image = '' OR image LIKE '/img/scene-%')");
  let n = 0;
  for (const [slug, img] of Object.entries(MAP)) n += upd.run(img, slug).changes;
  return n;
}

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

// Prices from mount-toubkal.com. Without force, only tours that have no group prices yet.
function applyPrices(db, { force = false } = {}) {
  const PRICES = require('./prices');
  const upd = db.prepare("UPDATE tours SET price_eur = ?, price_winter_eur = ?, group_prices = ?, price_note = ?, group_size = '1–13' WHERE slug = ?");
  let n = 0;
  for (const [slug, p] of Object.entries(PRICES)) {
    const t = db.prepare('SELECT group_prices FROM tours WHERE slug = ?').get(slug);
    if (!t || (!force && t.group_prices && t.group_prices !== '[]')) continue;
    upd.run(p.price, p.winter, JSON.stringify(p.tiers), p.note, slug); n++;
  }
  return n;
}

function applyTeam(db) {
  const ins = db.prepare('INSERT INTO team(name, role, bio, photo, sort) VALUES(?,?,?,?,?)');
  require('./team').forEach((m, i) => ins.run(m.name, m.role, m.bio || '', m.photo || '', i + 1));
}

// YouTube videos per tour (seed/videos.js). Only fills tours that have none.
function applyVideos(db, { force = false } = {}) {
  let VIDEOS = {}; try { VIDEOS = require('./videos'); } catch { return 0; }
  let n = 0;
  for (const [slug, list] of Object.entries(VIDEOS.tours || {})) {
    const t = db.prepare('SELECT videos FROM tours WHERE slug = ?').get(slug);
    if (!t || (!force && t.videos && t.videos !== '[]')) continue;
    db.prepare('UPDATE tours SET videos = ? WHERE slug = ?').run(JSON.stringify(list), slug); n++;
  }
  const s = db.prepare("SELECT value FROM settings WHERE key = 'about_videos'").get();
  if (VIDEOS.about && (force || !s || s.value === '[]' || !s.value))
    db.prepare("INSERT INTO settings(key, value) VALUES('about_videos', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(VIDEOS.about));
  return n;
}

module.exports = { seedIfEmpty, applyTranslations, applyPhotos, applyPostPhotos, applyPrices, applyTeam, applyVideos };
