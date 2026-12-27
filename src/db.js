// Database layer — uses Node's built-in SQLite (no native compilation needed).
process.removeAllListeners('warning'); // silence the "SQLite is experimental" notice
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'toubkal-leaders.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS admins (
  id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS tours (
  id INTEGER PRIMARY KEY, slug TEXT UNIQUE NOT NULL, title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'trek', duration_days INTEGER DEFAULT 1,
  difficulty TEXT DEFAULT 'Moderate', price_eur REAL DEFAULT 0, old_price_eur REAL,
  price_note TEXT, summary TEXT, description TEXT, highlights TEXT DEFAULT '[]',
  itinerary TEXT DEFAULT '[]', included TEXT DEFAULT '[]', excluded TEXT DEFAULT '[]',
  image TEXT, gallery TEXT DEFAULT '[]', max_altitude TEXT, start_point TEXT,
  group_size TEXT, season TEXT, featured INTEGER DEFAULT 0, published INTEGER DEFAULT 1,
  sort INTEGER DEFAULT 0, meta_title TEXT, meta_description TEXT, keywords TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY, slug TEXT UNIQUE NOT NULL, title TEXT NOT NULL, excerpt TEXT,
  content TEXT, image TEXT, category TEXT DEFAULT 'Guides', tags TEXT, keyword TEXT,
  meta_title TEXT, meta_description TEXT, published INTEGER DEFAULT 1,
  published_at TEXT DEFAULT CURRENT_TIMESTAMP, created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY, ref TEXT UNIQUE NOT NULL, view_key TEXT NOT NULL,
  tour_id INTEGER, tour_title TEXT, start_date TEXT, people INTEGER DEFAULT 1,
  name TEXT, email TEXT, phone TEXT, country TEXT, message TEXT,
  total_eur REAL, deposit_eur REAL, status TEXT DEFAULT 'awaiting_deposit',
  email_sent INTEGER DEFAULT 0, email_error TEXT, ai_note TEXT, conversation_id INTEGER,
  admin_notes TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS conversations (
  id INTEGER PRIMARY KEY, token TEXT UNIQUE NOT NULL, name TEXT, email TEXT,
  channel TEXT DEFAULT 'chat', mode TEXT DEFAULT 'ai', status TEXT DEFAULT 'open',
  unread INTEGER DEFAULT 0, summary TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY, conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS media (
  id INTEGER PRIMARY KEY, url TEXT NOT NULL, original_name TEXT, alt TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS testimonials (
  id INTEGER PRIMARY KEY, name TEXT, country TEXT, text TEXT, rating INTEGER DEFAULT 5,
  tour TEXT, published INTEGER DEFAULT 1, sort INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS team (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, role TEXT, bio TEXT, photo TEXT,
  published INTEGER DEFAULT 1, sort INTEGER DEFAULT 0);
`);

// ---- migrations: add columns to databases created by older versions --------
// Translations of tours, articles and team members (one row per item and language).
db.exec(`CREATE TABLE IF NOT EXISTS translations (
  kind TEXT NOT NULL, ref_id INTEGER NOT NULL, lang TEXT NOT NULL, data TEXT NOT NULL DEFAULT '{}',
  src_hash TEXT, edited INTEGER DEFAULT 0, updated_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (kind, ref_id, lang))`);

function addColumn(table, col, def) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
  if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
}
addColumn('bookings', 'lang', "TEXT DEFAULT 'en'");          // language the guest booked in
addColumn('conversations', 'lang', "TEXT DEFAULT 'en'");
addColumn('tours', 'price_winter_eur', 'REAL');          // per-person price in the winter season
addColumn('tours', 'group_prices', "TEXT DEFAULT '[]'"); // [{min,max,price,winter}] per person by group size
addColumn('tours', 'videos', "TEXT DEFAULT '[]'");       // [{id,title,creator}] YouTube videos
addColumn('bookings', 'season', 'TEXT');
addColumn('conversations', 'phone', 'TEXT');
addColumn('conversations', 'lead', 'TEXT');              // JSON the AI keeps up to date: dates, group, interests, stage…
addColumn('conversations', 'lead_score', 'INTEGER');     // 0–100, how likely to book
addColumn('conversations', 'lead_stage', 'TEXT');        // browsing | interested | ready_to_book | booked | lost
for (const c of ['waiting_since', 'ai_draft', 'email_subject', 'email_msgid', 'email_refs', 'ai_note']) addColumn('conversations', c, 'TEXT');
addColumn('bookings', 'unit_price_eur', 'REAL');

const JSON_FIELDS = ['highlights', 'itinerary', 'included', 'excluded', 'gallery', 'group_prices', 'videos'];
function parseTour(t) {
  if (!t) return t;
  const out = { ...t };
  for (const f of JSON_FIELDS) {
    try { out[f] = JSON.parse(t[f] || '[]'); } catch { out[f] = []; }
  }
  return out;
}

// ---- settings helpers -------------------------------------------------------
function getSettings() {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const s = {};
  for (const r of rows) s[r.key] = r.value;
  return s;
}
function setSetting(key, value) {
  db.prepare('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, value == null ? '' : String(value));
}

function slugify(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90);
}

module.exports = { db, parseTour, getSettings, setSetting, slugify, DATA_DIR, JSON_FIELDS };
