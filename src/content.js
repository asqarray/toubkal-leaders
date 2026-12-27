// Content studio: AI content automation built on the website's own content.
//   - Social posts (Instagram + Facebook) about a tour, a journal article or Amazigh culture,
//     with captions in English and French, hashtags, the photo to use and a tracked link.
//   - Blog drafts for the next keyword gap of the SEO plan (saved unpublished, for review).
//   - Autopilot: every week it prepares next week's posts (and optionally a blog draft) and emails you to review.
// Nothing is published on its own: you approve, copy the caption and post it (or publish the draft).
const { db, getSettings, setSetting, parseTour, slugify } = require('./db');
const pricing = require('./pricing');

db.exec(`CREATE TABLE IF NOT EXISTS content_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,                 -- social | blog
  topic TEXT,                         -- tour | post | culture | season
  ref TEXT,                           -- tour or post slug
  title TEXT,
  caption_en TEXT, caption_fr TEXT, hashtags TEXT,
  image TEXT, link TEXT, post_id INTEGER,
  scheduled_for TEXT,                 -- YYYY-MM-DD
  status TEXT DEFAULT 'draft',        -- draft | approved | posted
  created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')))`);

const CULTURE = [
  'Azul and the Tamazight language: how to say hello and thank you (Tanmirt)',
  'The ⵣ (yaz) symbol on the Amazigh flag and what it means',
  'Mint tea in a Berber home: the ritual and its meaning',
  'Life in Imlil and Aroumd: walnut trees, terraces and village life',
  'Our mule drivers and mountain cooks: the people behind every trek',
  'Tagine cooked at 3,000 m: food on the trail',
  'Yennayer, the Amazigh New Year (12–14 January)',
  'Amazigh carpets and their symbols',
  'Why a licensed local guide is required on Toubkal, and why it matters',
  'Leave no trace in the High Atlas: how we keep the mountains clean',
];

const base = s => (s.base_url || process.env.BASE_URL || 'https://toubkalleader.com').replace(/\/$/, '');
const utm = (url, medium = 'social') => url + (url.includes('?') ? '&' : '?') + `utm_source=instagram_facebook&utm_medium=${medium}&utm_campaign=content_studio`;
const iso = d => d.toISOString().slice(0, 10);

function tours() { return db.prepare('SELECT * FROM tours WHERE published = 1 ORDER BY sort, id').all().map(parseTour); }
function lastUsed(topic, ref) {
  const r = db.prepare('SELECT MAX(created_at) t FROM content_items WHERE topic = ? AND ref = ?').get(topic, ref);
  return r.t || '0000';
}

// The tour to feature next: in season first, then the one featured longest ago.
function nextTour(s) {
  const winter = pricing.seasonFor(iso(new Date(Date.now() + 10 * 864e5)), s) === 'winter';
  const m = new Date().getMonth() + 1;
  const desertSeason = [10, 11, 12, 1, 2, 3, 4].includes(m);
  const score = t => {
    let x = 0;
    if (/winter/.test(t.slug)) x += winter ? 3 : -5;
    if (t.category === 'sahara') x += desertSeason ? 2 : -1;
    if (t.featured) x += 1;
    return x;
  };
  return tours().sort((a, b) => lastUsed('tour', a.slug).localeCompare(lastUsed('tour', b.slug)) || score(b) - score(a))[0];
}
function nextPost() {
  const posts = db.prepare('SELECT slug, title, excerpt, image, category, keyword FROM posts WHERE published = 1').all();
  return posts.sort((a, b) => lastUsed('post', a.slug).localeCompare(lastUsed('post', b.slug)))[0];
}
function nextCulture() {
  return CULTURE.slice().sort((a, b) => lastUsed('culture', a).localeCompare(lastUsed('culture', b)))[0];
}

async function writeSocial({ topic, subject, facts, s }) {
  const ai = require('./ai');
  const prompt = `You are the social media manager of ${s.site_name || 'Toubkal Leaders'}: licensed Amazigh mountain guides from Imlil, Morocco (Toubkal treks and Sahara tours). Voice: warm, proud, local, honest; a Tamazight word now and then (Azul = hello, Tanmirt = thank you). Audience: travellers from Europe and North America planning Morocco.
Write ONE Instagram/Facebook post about: ${subject}
Facts you may use (do not invent other facts, prices, offers or dates):
${facts}
Plain text only (no markdown, no asterisks). Caption: a strong first line (hook, under 90 characters), then 3–6 short lines, emojis used sparingly, and a clear call to action (link in bio / book at ${base(s).replace(/^https?:\/\//, '')} / WhatsApp ${s.phone || ''}). Under 900 characters.
Return ONLY JSON: {"title":"short internal title","caption_en":"…","caption_fr":"the same post written naturally in French","hashtags":"12–15 relevant hashtags in one line, mixing big (#morocco) and niche (#imlil), always #toubkalleaders"}`;
  const out = await ai.complete([{ role: 'user', content: prompt }], { temperature: 0.8, max_tokens: 1200, json: true, timeoutMs: 60000 });
  const j = JSON.parse((out.match(/\{[\s\S]*\}/) || ['{}'])[0]);
  if (!j.caption_en) throw new Error('The AI did not return a caption.');
  // Instagram and Facebook show markdown literally: drop **bold** / *italic* markers.
  for (const k of ['caption_en', 'caption_fr']) j[k] = String(j[k] || '').replace(/\*\*?([^*\n]+)\*\*?/g, '$1').replace(/^#+\s*/gm, '');
  return j;
}

/** Create one social post. topic: tour | post | culture (default: next in rotation). */
async function socialPost({ topic = 'tour', ref = null, date = null } = {}) {
  const s = getSettings();
  let subject, facts, image, link, refKey;
  if (topic === 'tour') {
    const t = ref ? tours().find(x => x.slug === ref) : nextTour(s);
    if (!t) throw new Error('No tour found.');
    const w = pricing.winterFrom(t);
    subject = `the tour "${t.title}"`;
    facts = [`${t.title}: ${t.duration_days} day(s), ${t.difficulty}${t.max_altitude ? ', max altitude ' + t.max_altitude : ''}.`, t.summary,
      `Price from €${t.price_eur} per person${w ? ` (winter from €${w})` : ''}; prices depend on group size and season.`,
      (t.highlights || []).length && 'Highlights: ' + t.highlights.join('; '), (t.included || []).length && 'Included: ' + t.included.slice(0, 6).join('; ')].filter(Boolean).join('\n');
    image = t.image; link = `/tours/${t.slug}`; refKey = t.slug;
  } else if (topic === 'post') {
    const p = ref ? db.prepare('SELECT slug, title, excerpt, image, content FROM posts WHERE slug = ?').get(ref) : nextPost();
    if (!p) throw new Error('No article found.');
    const full = db.prepare('SELECT content FROM posts WHERE slug = ?').get(p.slug);
    subject = `useful travel advice from our article "${p.title}" (give 3–5 concrete tips from it, then invite people to read the full guide)`;
    facts = `${p.title}. ${p.excerpt || ''}\n${String(full.content || '').replace(/[#*>|]/g, ' ').replace(/\s+/g, ' ').slice(0, 2500)}`;
    image = p.image; link = `/blog/${p.slug}`; refKey = p.slug;
  } else {
    const c = ref || nextCulture();
    subject = `Amazigh culture: ${c}`;
    facts = `${c}. Company: Amazigh guides born in Aroumd/Imlil below Toubkal. ${s.ai_knowledge || ''}`.slice(0, 2500);
    const photos = db.prepare("SELECT image FROM tours WHERE published = 1 AND category = 'trek' AND image != ''").all().map(r => r.image);
    image = photos[Math.floor(Math.random() * photos.length)] || '/img/og-default.jpg'; link = '/about'; refKey = c;
  }
  const j = await writeSocial({ topic, subject, facts, s });
  const info = db.prepare(`INSERT INTO content_items(kind, topic, ref, title, caption_en, caption_fr, hashtags, image, link, scheduled_for)
    VALUES('social',?,?,?,?,?,?,?,?,?)`).run(topic, refKey, j.title || subject, j.caption_en, j.caption_fr || '', j.hashtags || '', image, utm(base(s) + link), date);
  return db.prepare('SELECT * FROM content_items WHERE id = ?').get(info.lastInsertRowid);
}

// Next Tuesday, Thursday and Sunday (the posting plan in social/CAPTIONS.md).
function nextWeekDates(from = new Date()) {
  const out = [];
  for (let i = 1; out.length < 3 && i < 15; i++) {
    const d = new Date(from.getTime() + i * 864e5);
    if ([2, 4, 0].includes(d.getDay())) out.push(iso(d));
  }
  return out;
}

/** Plan a week: a tour, a useful article and a culture post. */
async function planWeek() {
  const [d1, d2, d3] = nextWeekDates();
  const made = [];
  for (const [topic, date] of [['tour', d1], ['post', d2], ['culture', d3]]) made.push(await socialPost({ topic, date }));
  return made;
}

/** Blog draft for the highest-priority keyword that has no article yet. */
async function blogDraft(keyword = null) {
  const ai = require('./ai');
  const { KEYWORDS } = require('../seed/keywords');
  const posts = db.prepare('SELECT title, keyword FROM posts').all();
  const covered = k => posts.some(p => (p.keyword || '').toLowerCase() === k || p.title.toLowerCase().includes(k));
  const kw = keyword || (KEYWORDS.filter(k => !covered(k.keyword.toLowerCase())).sort((a, b) => a.priority - b.priority)[0] || {}).keyword;
  if (!kw) throw new Error('Every keyword in the SEO plan already has an article. Type a keyword to write about.');
  const g = await ai.generatePost(kw);
  const cat = g.category || 'Travel Tips';
  const img = (db.prepare("SELECT image FROM posts WHERE category = ? AND image != '' ORDER BY RANDOM() LIMIT 1").get(cat) || db.prepare("SELECT image FROM tours WHERE image != '' ORDER BY RANDOM() LIMIT 1").get() || {}).image || '';
  let slug = slugify(g.slug || g.title || kw);
  while (db.prepare('SELECT 1 FROM posts WHERE slug = ?').get(slug)) slug += '-2';
  const id = Number(db.prepare(`INSERT INTO posts(title, slug, excerpt, content, image, category, tags, keyword, meta_title, meta_description, published, published_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,0,?)`).run(g.title || kw, slug, g.excerpt || '', g.content || '', img, cat, g.tags || '', kw, g.meta_title || '', g.meta_description || '', iso(new Date())).lastInsertRowid);
  const s = getSettings();
  db.prepare(`INSERT INTO content_items(kind, topic, ref, title, image, link, post_id, scheduled_for) VALUES('blog','keyword',?,?,?,?,?,?)`)
    .run(kw, g.title || kw, img, base(s) + '/blog/' + slug, id, iso(new Date()));
  return { id, slug, title: g.title, keyword: kw };
}

/** Autopilot: called every hour; runs once a week on the chosen day. */
let busy = false;
async function tick() {
  const s = getSettings();
  if (busy || s.content_autopilot !== '1') return;
  const ai = require('./ai');
  if (!ai.aiAvailable()) return;
  const day = parseInt(s.content_autopilot_day || '1', 10);       // 1 = Monday
  const today = iso(new Date());
  if (new Date().getDay() !== day || s.content_last_run === today) return;
  busy = true;
  try {
    setSetting('content_last_run', today);
    const made = await planWeek();
    let draft = null;
    if (s.content_autoblog === '1') draft = await blogDraft().catch(e => { console.warn('content: blog draft skipped:', e.message); return null; });
    const mailer = require('./mailer');
    await mailer.notifyAdmin('Your content for next week is ready to review',
      `<p>The content studio prepared ${made.length} social posts${draft ? ` and a blog draft (“${mailer.esc(draft.title)}”)` : ''}.</p><p>Review, edit and approve them in Admin → Content studio.</p>`).catch(() => {});
  } catch (e) { console.error('content autopilot:', e.message); }
  finally { busy = false; }
}
function start() {
  setTimeout(() => tick().catch(() => {}), 30e3).unref();
  setInterval(() => tick().catch(() => {}), 3600e3).unref();
}

module.exports = { socialPost, planWeek, blogDraft, tick, start, nextWeekDates, CULTURE };
