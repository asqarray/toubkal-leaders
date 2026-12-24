// Content translations (tours, articles, team members) stored in the `translations` table.
// English is the source. Each translation remembers a hash of the English text it was made from,
// so we know when it is outdated. Hand-edited translations (edited = 1) are never overwritten
// automatically.
const crypto = require('crypto');
const { db, parseTour } = require('./db');
const { OTHER } = require('./i18n');

const FIELDS = {
  tour: ['title', 'summary', 'description', 'highlights', 'itinerary', 'included', 'excluded', 'price_note',
    'meta_title', 'meta_description', 'season', 'start_point', 'difficulty'],
  post: ['title', 'excerpt', 'content', 'meta_title', 'meta_description', 'tags'],
  team: ['role', 'bio'],
};
const TABLE = { tour: 'tours', post: 'posts', team: 'team' };

function sourceFields(kind, row) {
  const r = kind === 'tour' && typeof row.itinerary === 'string' ? parseTour(row) : row;
  const out = {};
  for (const f of FIELDS[kind]) {
    const v = r[f];
    if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) continue;
    out[f] = v;
  }
  return out;
}
const hash = obj => crypto.createHash('sha1').update(JSON.stringify(obj)).digest('hex').slice(0, 16);

const cache = new Map();
const key = (kind, id, lang) => `${kind}:${id}:${lang}`;
function get(kind, id, lang) {
  const k = key(kind, id, lang);
  if (!cache.has(k)) {
    const r = db.prepare('SELECT data, src_hash, edited, updated_at FROM translations WHERE kind = ? AND ref_id = ? AND lang = ?').get(kind, id, lang);
    cache.set(k, r ? { ...r, data: JSON.parse(r.data || '{}') } : null);
  }
  return cache.get(k);
}

function save(kind, id, lang, data, { srcHash = null, edited = 0 } = {}) {
  db.prepare(`INSERT INTO translations (kind, ref_id, lang, data, src_hash, edited, updated_at) VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(kind, ref_id, lang) DO UPDATE SET data = excluded.data, src_hash = excluded.src_hash, edited = excluded.edited, updated_at = excluded.updated_at`)
    .run(kind, id, lang, JSON.stringify(data), srcHash, edited ? 1 : 0);
  cache.delete(key(kind, id, lang));
}
function remove(kind, id) {
  db.prepare('DELETE FROM translations WHERE kind = ? AND ref_id = ?').run(kind, id);
  for (const l of OTHER) cache.delete(key(kind, id, l));
}

function removeLang(kind, id, lang) {
  db.prepare('DELETE FROM translations WHERE kind = ? AND ref_id = ? AND lang = ?').run(kind, id, lang);
  cache.delete(key(kind, id, lang));
}

// Merge a translation over a row (missing fields stay English).
function localize(kind, row, lang) {
  if (!row || !lang || lang === 'en') return row;
  const tr = get(kind, row.id, lang);
  if (!tr) return row;
  const out = { ...row };
  for (const [f, v] of Object.entries(tr.data)) {
    if (!FIELDS[kind].includes(f) || v === '' || v === null) continue;
    if (Array.isArray(row[f]) && !Array.isArray(v)) continue;
    out[f] = v;
  }
  out._lang = lang;
  return out;
}
const localizer = (kind, lang) => row => localize(kind, row, lang);

function status(kind, row, lang) {
  const tr = get(kind, row.id, lang);
  if (!tr || !Object.keys(tr.data).length) return 'missing';
  if (tr.edited) return tr.src_hash === hash(sourceFields(kind, row)) ? 'edited' : 'edited-outdated';
  return tr.src_hash === hash(sourceFields(kind, row)) ? 'ok' : 'outdated';
}

function allItems() {
  const items = [];
  for (const t of db.prepare('SELECT * FROM tours ORDER BY sort, id').all()) items.push({ kind: 'tour', row: parseTour(t), label: t.title });
  for (const p of db.prepare('SELECT * FROM posts ORDER BY published_at DESC').all()) items.push({ kind: 'post', row: p, label: p.title });
  for (const m of db.prepare('SELECT * FROM team ORDER BY sort, id').all()) items.push({ kind: 'team', row: m, label: m.name });
  return items;
}
function loadRow(kind, id) {
  const r = db.prepare(`SELECT * FROM ${TABLE[kind]} WHERE id = ?`).get(id);
  return kind === 'tour' ? parseTour(r) : r;
}

// Translate one item into one language with the AI and store it.
async function translateOne(kind, id, lang) {
  const ai = require('./ai');
  const row = loadRow(kind, id);
  if (!row) throw new Error('Not found');
  const src = sourceFields(kind, row);
  const data = await ai.translateFields(src, lang, kind);
  for (const [f, v] of Object.entries(src)) {          // arrays must keep their shape
    if (Array.isArray(v) && (!Array.isArray(data[f]) || data[f].length !== v.length)) delete data[f];
  }
  save(kind, id, lang, data, { srcHash: hash(src) });
  return data;
}

// Background job: translate everything that is missing or outdated (never hand-edited ones).
const job = { running: false, done: 0, total: 0, errors: [], current: '', finishedAt: null };
async function runJob({ only = null, concurrency = 3 } = {}) {
  if (job.running) return job;
  const ai = require('./ai');
  if (!ai.aiAvailable()) throw new Error('Add your DeepSeek API key in Settings → AI first.');
  const todo = [];
  for (const it of allItems()) {
    if (only && !(only.kind === it.kind && only.id === it.row.id)) continue;
    for (const lang of OTHER) {
      const st = status(it.kind, it.row, lang);
      if (st === 'missing' || st === 'outdated') todo.push({ kind: it.kind, id: it.row.id, lang, label: it.label });
    }
  }
  Object.assign(job, { running: true, done: 0, total: todo.length, errors: [], current: '', finishedAt: null });
  const worker = async () => {
    while (todo.length) {
      const t = todo.shift();
      job.current = `${t.label} (${t.lang.toUpperCase()})`;
      try { await translateOne(t.kind, t.id, t.lang); }
      catch (e) { job.errors.push(`${t.label} (${t.lang}): ${e.message}`.slice(0, 300)); }
      job.done++;
    }
  };
  Promise.all(Array.from({ length: concurrency }, worker)).finally(() => { job.running = false; job.current = ''; job.finishedAt = new Date().toISOString(); });
  return job;
}

// After an item is saved in the admin: refresh its translations in the background when AI is on.
function refreshLater(kind, id) {
  try {
    const ai = require('./ai');
    if (!ai.aiAvailable() || job.running) return;
    const row = loadRow(kind, id);
    const todo = OTHER.filter(l => ['missing', 'outdated'].includes(status(kind, row, l)));
    (async () => { for (const l of todo) { try { await translateOne(kind, id, l); } catch (e) { console.error('translate', kind, id, l, e.message); } } })();
  } catch (e) { console.error('refreshLater', e.message); }
}

// Import / export (seed files in seed/translations/*.json keyed by slug or name).
function exportAll() {
  const out = {};
  for (const it of allItems()) {
    const ref = it.kind === 'team' ? it.row.name : it.row.slug;
    for (const lang of OTHER) {
      const tr = get(it.kind, it.row.id, lang);
      if (!tr || !Object.keys(tr.data).length) continue;
      ((out[lang] ||= {})[it.kind] ||= {})[ref] = { ...tr.data, _hash: tr.src_hash };
    }
  }
  return out;
}
function importAll(byLang, { overwrite = false } = {}) {
  let n = 0;
  for (const [lang, kinds] of Object.entries(byLang)) {
    if (!OTHER.includes(lang)) continue;
    for (const [kind, items] of Object.entries(kinds)) {
      for (const [ref, data] of Object.entries(items)) {
        const row = kind === 'team' ? db.prepare('SELECT id FROM team WHERE name = ?').get(ref) : db.prepare(`SELECT id FROM ${TABLE[kind]} WHERE slug = ?`).get(ref);
        if (!row) continue;
        if (!overwrite && get(kind, row.id, lang)) continue;
        const { _hash, ...fields } = data;
        save(kind, row.id, lang, fields, { srcHash: _hash || null });
        n++;
      }
    }
  }
  return n;
}

module.exports = { FIELDS, localize, localizer, status, save, remove, removeLang, get, allItems, loadRow, translateOne, runJob, job, refreshLater, sourceFields, hash, exportAll, importAll };
