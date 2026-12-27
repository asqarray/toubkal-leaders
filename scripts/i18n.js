#!/usr/bin/env node
// Build the interface dictionaries (locales/fr.json, nl.json, de.json, es.json).
//
//   npm run i18n                 collect strings from the running site and translate the missing ones with AI
//   npm run i18n -- --content    also translate tours, articles and team members that are missing or outdated
//   npm run i18n -- --export     write content translations to seed/translations.json (used by fresh installs)
//
// The site must be running (default http://localhost:3000, or set SITE=http://…), and a DeepSeek key must be set
// (Admin → Settings → AI, or DEEPSEEK_API_KEY).
require('../src/env').load();
const fs = require('fs');
const path = require('path');
const { marked } = require('marked');
const { db, parseTour } = require('../src/db');
const i18n = require('../src/i18n');
const ai = require('../src/ai');
const translate = require('../src/translate');

const SITE = (process.env.SITE || 'http://localhost:3000').replace(/\/$/, '');
const args = process.argv.slice(2);
const ROOT = path.join(__dirname, '..');

async function get(u) { const r = await fetch(SITE + u); return r.text(); }

// Strings that come from content (translated separately), so they don't belong in the dictionary.
function contentStrings() {
  const set = new Set();
  const add = v => {
    if (v == null) return;
    if (Array.isArray(v)) return v.forEach(x => (typeof x === 'object' ? Object.values(x).forEach(add) : add(x)));
    const t = String(v).replace(/[ \t\r\n]+/g, ' ').trim(); if (t) set.add(i18n.normalize(t).key);
  };
  const addMd = md => i18n.extractStrings(marked.parse(md || '')).forEach(add);
  for (const t of db.prepare('SELECT * FROM tours').all().map(parseTour)) {
    ['title', 'summary', 'highlights', 'itinerary', 'included', 'excluded', 'price_note', 'meta_title', 'meta_description', 'start_point', 'season'].forEach(f => add(t[f]));
    addMd(t.description); (t.videos || []).forEach(v => add(v.title));
    t.itinerary.forEach(d => addMd(d.text));
  }
  for (const p of db.prepare('SELECT * FROM posts').all()) {
    ['title', 'excerpt', 'meta_title', 'meta_description', 'tags'].forEach(f => add(p[f])); addMd(p.content);
    [...String(p.content).matchAll(/^#+ (.+)$/gm)].forEach(m => add(m[1]));
  }
  for (const m of db.prepare('SELECT * FROM team').all()) { add(m.name); add(m.role); add(m.bio); }
  for (const r of db.prepare('SELECT * FROM testimonials').all()) Object.values(r).forEach(v => typeof v === 'string' && add(v));
  try { JSON.parse(db.prepare("SELECT value FROM settings WHERE key = 'about_videos'").get()?.value || '[]').forEach(v => add(v.title)); } catch {}
  return set;
}

// Strings written in the code (page titles, emails, chat, scripts) rather than visible in a page.
function codeStrings() {
  const out = new Set(i18n.JS_KEYS);
  const files = ['src/routes/public.js', 'src/routes/api.js', 'src/mailer.js', 'src/automation.js', 'src/autoreply.js', 'src/emails/layout.js', 'views/partials/head.ejs', 'server.js'];
  const pats = [/\b(?:title|description|intro|h1):\s*'((?:[^'\\]|\\.){4,})'/g, /\b(?:t|T|lab|res\.locals\.t)\('((?:[^'\\]|\\.){2,})'/g,
    /\btt\(lang, '((?:[^'\\]|\\.){2,})'/g, /\bi18n\.t\((?:lang|input\.lang), '((?:[^'\\]|\\.){2,})'/g];
  for (const f of files) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    for (const re of pats) for (const m of src.matchAll(re)) if (!m[1].includes('${')) out.add(m[1].replace(/\\'/g, "'"));
  }
  const s = Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map(r => [r.key, r.value]));
  if (s.cancellation_policy) out.add(s.cancellation_policy);
  out.add('From {0} pp.');
  for (const list of Object.values(require('../src/automation').PACK)) list.forEach(k => out.add(k));
  ['You are unsubscribed', 'This link is not valid', 'You will not receive review requests or follow-up emails from us any more. Emails about a trip you book are still sent.', 'Please use the link from the latest email, or contact us.', 'Unsubscribed', 'Link not valid'].forEach(k => out.add(k)); out.add('Play video'); out.add('by {name}');
  ['Booking {ref} — {tour}, {date}, {people}.', '{n} travellers', '{n} traveller', 'We have emailed you the details at {email} (check your spam folder too).',
   'Price per person (winter season):', 'Price per person (summer season):', 'Booking {ref}'].forEach(k => out.add(k));
  return [...out];
}

async function collect() {
  const sm = await get('/sitemap.xml');
  const urls = [...new Set([...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1].replace(/^https?:\/\/[^/]+/, '')).filter(u => !/^\/(fr|nl|de|es)(\/|$)/.test(u)))];
  const booking = db.prepare('SELECT ref, view_key FROM bookings ORDER BY id DESC LIMIT 1').get();
  urls.push('/contact?sent=1', '/blog?q=zzzz', '/blog?category=Sahara', '/this-page-does-not-exist');
  if (booking) urls.push(`/booking/${booking.ref}?k=${booking.view_key}`);
  const found = new Map();
  for (const u of urls) for (const t of i18n.extractStrings(await get(u))) { const k = i18n.normalize(t).key; found.set(k, (found.get(k) || 0) + 1); }
  for (const t of codeStrings()) found.set(i18n.normalize(t).key, 99);
  // Only skip long content sentences: short labels ("Duration", "{0} days") are also used by the interface.
  // Language names in the switcher always stay in their own language.
  for (const L of Object.values(i18n.LANGS)) { found.delete(L.name); found.delete(L.short); }
  const content = new Set([...contentStrings()].filter(k => k.split(' ').length >= 7));
  const MONTH = /\{\d+\} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \{\d+\}/;
  const keys = [...found.keys()].filter(k => !content.has(k) && !MONTH.test(k) && !/ – photo \{\d+\}$/.test(k) && !(/ From \{\d+\} pp\.$/.test(k) && k !== 'From {0} pp.') && /\p{L}{2}/u.test(k) && !/^https?:|@|^\/[\w-]|^[\p{Lu}\s·&]+$/u.test(k.replace(/\{\d+\}/g, '')) && k.length < 600);
  // Brand-like uppercase strings (e.g. "TOUBKAL LEADERS") are skipped above; keep known uppercase labels:
  for (const k of ['TREKS · SAHARA · AMAZIGH HOSPITALITY']) keys.push(k);
  return [...new Set(keys)].sort();
}

async function translateMissing(keys) {
  for (const lang of i18n.OTHER) {
    const file = path.join(i18n.LOCALES_DIR, lang + '.json');
    const dict = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
    const missing = keys.filter(k => !dict[k]);
    console.log(`${lang}: ${keys.length} strings, ${missing.length} to translate`);
    for (let i = 0; i < missing.length; i += 60) {
      const batch = missing.slice(i, i + 60);
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const res = await ai.translateStrings(batch, lang);
          for (const k of batch) {
            const v = res[k];
            const ph = s => (String(s).match(/\{\w+\}/g) || []).sort().join();
            if (typeof v === 'string' && v.trim() && ph(v) === ph(k)) dict[k] = v.trim();
          }
          break;
        } catch (e) { console.warn(`  batch ${i} attempt ${attempt}: ${e.message}`); }
      }
      process.stdout.write(`  ${Math.min(i + 60, missing.length)}/${missing.length}\r`);
      fs.mkdirSync(i18n.LOCALES_DIR, { recursive: true });
      fs.writeFileSync(file, JSON.stringify(Object.fromEntries(Object.entries(dict).sort(([a], [b]) => a.localeCompare(b))), null, 1) + '\n');
    }
    console.log(`  ${lang} done: ${Object.keys(dict).length} entries`);
  }
}

(async () => {
  if (!args.includes('--export-only')) {
    if (!ai.aiAvailable()) { console.error('Set a DeepSeek API key first (Admin → Settings → AI or DEEPSEEK_API_KEY).'); process.exit(1); }
    const keys = await collect();
    fs.writeFileSync(path.join(i18n.LOCALES_DIR, '_strings.txt'), keys.join('\n') + '\n');
    await translateMissing(keys);
  }
  if (args.includes('--content')) {
    await translate.runJob({ concurrency: 4 });
    while (translate.job.running) { process.stdout.write(`  content ${translate.job.done}/${translate.job.total} ${translate.job.current.padEnd(60).slice(0, 60)}\r`); await new Promise(r => setTimeout(r, 2000)); }
    console.log(`\ncontent: ${translate.job.done} translated, ${translate.job.errors.length} errors`);
    translate.job.errors.forEach(e => console.log('  ', e));
  }
  if (args.includes('--export') || args.includes('--export-only')) {
    fs.writeFileSync(path.join(ROOT, 'seed', 'translations.json'), JSON.stringify(translate.exportAll(), null, 1) + '\n');
    console.log('wrote seed/translations.json');
  }
})();
