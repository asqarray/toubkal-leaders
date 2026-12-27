const express = require('express');
const crypto = require('crypto');
const pricing = require('../pricing');
const { marked } = require('marked');
const { db, parseTour, getSettings } = require('../db');
const ai = require('../ai');
const mailer = require('../mailer');
const { createConversation, addMessage } = require('../chat');

const i18n = require('../i18n');
const tr = require('../translate');
const automation = require('../automation');
const router = express.Router();
const CATEGORY_PAGES = {
  trek: { title: 'Mount Toubkal & High Atlas Treks', h1: 'High Atlas Treks', path: '/treks',
    intro: 'Summit North Africa\'s highest peak with Amazigh guides who grew up beneath it: from the classic 2-day Toubkal climb to week-long circuits.' },
  sahara: { title: 'Sahara Desert Tours from Marrakech', h1: 'Sahara Desert Tours', path: '/sahara-tours',
    intro: 'Cross the Atlas, follow the road of a thousand kasbahs and sleep under the stars of Erg Chebbi, Erg Chigaga or Zagora.' },
  combo: { title: 'Mountains & Sahara Combined Tours', h1: 'Mountains & Sahara', path: '/mountains-and-sahara',
    intro: 'The best of Morocco in one journey: the summit of Toubkal and the golden dunes of the Sahara.' },
};

function renderMd(md) { return marked.parse(md || ''); }

function relatedPosts(text, limit = 3, excludeId = 0, lang = 'en') {
  const words = String(text).toLowerCase().match(/toubkal|sahara|merzouga|desert|atlas|imlil|amazigh|berber|mgoun|zagora|chigaga|winter|camel/g) || [];
  const all = db.prepare('SELECT id, slug, title, excerpt, image, category, keyword, published_at FROM posts WHERE published = 1 AND id != ? ORDER BY published_at DESC').all(excludeId);
  const scored = all.map(p => {
    const hay = `${p.title} ${p.keyword} ${p.category}`.toLowerCase();
    return { p, score: words.reduce((n, w) => n + (hay.includes(w) ? 1 : 0), 0) };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map(x => tr.localize('post', x.p, lang));
}

// ---------------------------------------------------------------- home
router.get('/', (req, res) => {
  const featured = db.prepare('SELECT * FROM tours WHERE published = 1 AND featured = 1 ORDER BY sort, id LIMIT 6').all().map(parseTour).map(tr.localizer('tour', req.lang));
  const treks = db.prepare("SELECT * FROM tours WHERE published = 1 AND category = 'trek' ORDER BY sort, id LIMIT 3").all().map(parseTour).map(tr.localizer('tour', req.lang));
  const sahara = db.prepare("SELECT * FROM tours WHERE published = 1 AND category = 'sahara' ORDER BY sort, id LIMIT 3").all().map(parseTour).map(tr.localizer('tour', req.lang));
  const posts = db.prepare('SELECT * FROM posts WHERE published = 1 ORDER BY published_at DESC LIMIT 3').all().map(tr.localizer('post', req.lang));
  const testimonials = db.prepare('SELECT * FROM testimonials WHERE published = 1 ORDER BY sort, id LIMIT 6').all();
  res.render('home', { featured, treks, sahara, posts, testimonials, page: { canonical: '/', preload: '/img/photos/toubkal-trek-3-days-1.webp',
    description: 'Climb Mount Toubkal (4,167 m) and sleep under Sahara stars with local Amazigh guides from Imlil. 2–7 day treks and desert tours, honest prices, small groups.' } });
});

// ---------------------------------------------------------------- tours
function listTours(category) {
  return (req, res) => {
    const tours = category
      ? db.prepare('SELECT * FROM tours WHERE published = 1 AND category = ? ORDER BY sort, id').all(category).map(parseTour).map(tr.localizer('tour', req.lang))
      : db.prepare('SELECT * FROM tours WHERE published = 1 ORDER BY sort, id').all().map(parseTour).map(tr.localizer('tour', req.lang));
    const meta = CATEGORY_PAGES[category] || { title: 'All Treks & Sahara Tours in Morocco', h1: 'All our journeys', path: '/tours',
      intro: 'Every trek and desert tour we run — led by local Amazigh guides, priced honestly, built around you.' };
    res.render('tours', { tours, meta, category, page: { title: meta.title, description: meta.intro, canonical: meta.path } });
  };
}
router.get('/tours', listTours(null));
router.get('/treks', listTours('trek'));
router.get('/sahara-tours', listTours('sahara'));
router.get('/mountains-and-sahara', listTours('combo'));

// Add "From €X." to a tour's search description when there's room: prices in snippets raise clicks.
function withPrice(desc, tour, t = x => x, money = n => '€' + n) {
  const d = String(desc || '').trim();
  if (/€/.test(d) || !tour.price_eur) return d;  // already mentions a price
  const extra = ' ' + t('From {0} pp.').replace('{0}', money(Math.round(tour.price_eur)));
  return d.length + extra.length <= 160 ? d.replace(/\.?$/, '.') + extra : d;
}

router.get('/tours/:slug', (req, res, next) => {
  const tour = tr.localize('tour', parseTour(db.prepare('SELECT * FROM tours WHERE slug = ? AND published = 1').get(req.params.slug)), req.lang);
  if (!tour) return next();
  const related = db.prepare('SELECT * FROM tours WHERE published = 1 AND category = ? AND id != ? ORDER BY sort LIMIT 3')
    .all(tour.category, tour.id).map(parseTour).map(tr.localizer('tour', req.lang));
  res.render('tour', {
    tour, related, descriptionHtml: renderMd(tour.description),
    posts: relatedPosts(`${tour.slug} ${tour.category}`, 3, 0, req.lang),
    page: { title: tour.meta_title || tour.title, description: withPrice(tour.meta_description || tour.summary, tour, res.locals.t, res.locals.money),
      image: tour.image, canonical: `/tours/${tour.slug}`, keywords: tour.keywords },
  });
});

// ---------------------------------------------------------------- booking
const bookingLimiter = new Map();
router.post('/book', async (req, res, next) => {
  try {
    const b = req.body;
    // honeypot + basic throttling against spam
    if (b.website) return res.redirect('/');
    const ip = req.ip;
    const now = Date.now();
    const hits = (bookingLimiter.get(ip) || []).filter(t => now - t < 3600e3);
    if (hits.length >= 8) return res.status(429).send('Too many booking attempts, please contact us directly.');
    bookingLimiter.set(ip, [...hits, now]);

    const tour = parseTour(db.prepare('SELECT * FROM tours WHERE id = ? AND published = 1').get(parseInt(b.tour_id, 10)));
    if (!tour) return next();
    const people = Math.min(Math.max(parseInt(b.people, 10) || 1, 1), 30);
    const name = String(b.name || '').trim().slice(0, 120);
    const email = String(b.email || '').trim().slice(0, 160);
    const date = String(b.start_date || '').slice(0, 10);
    if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).render('message', { title: 'Please check your details', text: 'Name, a valid email and a start date are required.', back: `/tours/${tour.slug}#book` });
    }
    const s = getSettings();
    const pct = Math.min(Math.max(parseFloat(s.deposit_percent || '30'), 0), 100);
    const { season, unit, total } = pricing.quote(tour, people, date, s);
    const deposit = Math.round(total * pct) / 100;
    const ref = 'TL-' + crypto.randomBytes(3).toString('hex').toUpperCase();
    const viewKey = crypto.randomBytes(12).toString('base64url');

    const conv = createConversation({ name, email, channel: 'booking' });
    addMessage(conv.id, 'user', `New booking ${ref}: ${tour.title} on ${date} for ${people} traveller(s).\n${b.message ? 'Message: ' + b.message : ''}`);

    const r = db.prepare(`INSERT INTO bookings(ref, view_key, tour_id, tour_title, start_date, people, name, email, phone, country, message, total_eur, deposit_eur, conversation_id, season, unit_price_eur, lang)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(ref, viewKey, tour.id, tour.title, date, people, name, email,
      String(b.phone || '').slice(0, 40), String(b.country || '').slice(0, 60), String(b.message || '').slice(0, 2000), total, deposit, conv.id, season, unit, req.lang);
    const booking = db.prepare('SELECT * FROM bookings WHERE id = ?').get(Number(r.lastInsertRowid));
    automation.syncBooking(booking.id);

    // Respond fast; email + AI personalisation run right after.
    res.redirect(`/booking/${ref}?k=${viewKey}`);
    processBookingEmail(booking, tour).catch(err => console.error('booking email', err));
  } catch (e) { next(e); }
});

async function processBookingEmail(booking, tour) {
  let note = '';
  if (ai.aiAvailable()) {
    try { note = await ai.bookingNote(booking, tour); } catch (e) { console.warn('AI note skipped:', e.message); }
  }
  try {
    await mailer.sendBookingEmail(booking, note);
    db.prepare('UPDATE bookings SET email_sent = 1, email_error = NULL, ai_note = ? WHERE id = ?').run(note, booking.id);
    addMessage(booking.conversation_id, 'system', `Deposit email with bank details sent to ${booking.email}.`);
  } catch (e) {
    db.prepare('UPDATE bookings SET email_sent = 0, email_error = ?, ai_note = ? WHERE id = ?').run(e.message, note, booking.id);
  }
  mailer.notifyAdmin(`New booking ${booking.ref} – ${booking.tour_title}`,
    `<p><b>${mailer.esc(booking.name)}</b> (${mailer.esc(booking.email)}, ${mailer.esc(booking.phone)}) booked <b>${mailer.esc(booking.tour_title)}</b> on ${mailer.esc(booking.start_date)} for ${booking.people} traveller(s).</p>
     <p>Total ${mailer.money(booking.total_eur)} · Deposit ${mailer.money(booking.deposit_eur)}</p><p>${mailer.esc(booking.message)}</p>`).catch(() => {});
}
router.processBookingEmail = processBookingEmail;

router.get('/booking/:ref', (req, res, next) => {
  const booking = db.prepare('SELECT * FROM bookings WHERE ref = ? AND view_key = ?').get(req.params.ref, String(req.query.k || ''));
  if (!booking) return next();
  const tourTitle = tr.localize('tour', { id: booking.tour_id, title: booking.tour_title }, req.lang).title;
  res.render('booking', { booking, tourTitle, page: { title: res.locals.t('Booking {ref}').replace('{ref}', booking.ref), noindex: true } });
});

// ---------------------------------------------------------------- blog
router.get('/blog', (req, res) => {
  const cat = req.query.category ? String(req.query.category) : null;
  const q = req.query.q ? String(req.query.q).slice(0, 80) : '';
  let posts = db.prepare('SELECT * FROM posts WHERE published = 1 ORDER BY published_at DESC').all().map(tr.localizer('post', req.lang));
  if (cat) posts = posts.filter(p => p.category === cat);
  if (q) posts = posts.filter(p => `${p.title} ${p.excerpt} ${p.tags}`.toLowerCase().includes(q.toLowerCase()));
  const categories = db.prepare('SELECT category, COUNT(*) n FROM posts WHERE published = 1 GROUP BY category ORDER BY n DESC').all();
  res.render('blog', { posts, categories, cat, q,
    page: { title: cat ? `${res.locals.t(cat)} – ${res.locals.t('Travel Journal')}` : 'Travel Journal: Toubkal, Atlas & Sahara Guides', canonical: '/blog' + (cat ? `?category=${encodeURIComponent(cat)}` : ''),
      description: 'Expert guides to climbing Mount Toubkal, trekking the High Atlas, Sahara desert tours and Amazigh culture — written by local guides.' } });
});

router.get('/blog/:slug', (req, res, next) => {
  const post = tr.localize('post', db.prepare('SELECT * FROM posts WHERE slug = ? AND published = 1').get(req.params.slug), req.lang);
  if (!post) return next();
  const html = renderMd(post.content);
  const toc = [...String(post.content).matchAll(/^## (.+)$/gm)].map(m => m[1]);
  const words = String(post.content).split(/\s+/).length;
  const tours = db.prepare('SELECT * FROM tours WHERE published = 1').all().map(parseTour).map(tr.localizer('tour', req.lang));
  const kw = `${post.slug} ${post.keyword} ${post.category}`.toLowerCase();
  const suggested = tours.map(t => {
    let sc = 0;
    if (/toubkal|atlas|imlil|mgoun|trek|summit|altitude|pack/.test(kw) && t.category === 'trek') sc += 2;
    if (/sahara|desert|merzouga|zagora|chigaga|camel|dune/.test(kw) && t.category === 'sahara') sc += 2;
    if (t.category === 'combo') sc += 1;
    if (t.featured) sc += 1;
    return { t, sc };
  }).sort((a, b) => b.sc - a.sc).slice(0, 2).map(x => x.t);
  res.render('post', { post, html, toc, readMins: Math.max(2, Math.round(words / 220)), suggested,
    related: relatedPosts(kw, 3, post.id, req.lang),
    page: { title: post.meta_title || post.title, description: post.meta_description || post.excerpt, image: post.image, type: 'article', published: post.published_at,
      canonical: `/blog/${post.slug}`, keywords: post.tags } });
});

// ---------------------------------------------------------------- free guides (lead magnet)
router.get('/guides/:slug', (req, res, next) => {
  const { GUIDES } = require('../guides');
  const guide = GUIDES[req.params.slug];
  if (!guide) return next();
  const tours = guide.tours.map(slug => db.prepare('SELECT * FROM tours WHERE slug = ? AND published = 1').get(slug)).filter(Boolean).map(parseTour).map(tr.localizer('tour', req.lang));
  res.render('guide', { guide, tours, pdfUrl: `/guides/${guide.pdf}-${req.lang}.pdf`,
    page: { title: guide.title, description: guide.subtitle, image: guide.image, canonical: `/guides/${guide.slug}` } });
});

// ---------------------------------------------------------------- static pages
router.get('/about', (req, res) => {
  const team = db.prepare('SELECT * FROM team WHERE published = 1 ORDER BY sort, id').all().map(tr.localizer('team', req.lang));
  let videos = []; try { videos = JSON.parse(getSettings().about_videos || '[]'); } catch {}
  res.render('about', { team, videos, page: { title: 'About us – Amazigh mountain guides from Imlil', canonical: '/about', image: '/img/team/team-group.webp',
    description: 'Meet Toubkal Leaders: a family team of licensed Amazigh guides born below Mount Toubkal, guiding treks and Sahara tours for over 20 years.' } });
});
router.get('/contact', (req, res) => res.render('contact', { sent: req.query.sent, page: { title: 'Contact us – plan your Toubkal or Sahara trip', canonical: '/contact',
    description: 'Ask a local guide about climbing Toubkal, Atlas treks or Sahara tours. Call or WhatsApp +212 671 455 266, or send us a message.' } }));
router.post('/contact', (req, res) => {
  const { name, email, subject, message, website } = req.body;
  if (website) return res.redirect('/contact?sent=1');
  if (!name || !email || !message) return res.redirect('/contact');
  const conv = createConversation({ name: String(name).slice(0, 120), email: String(email).slice(0, 160), channel: 'contact' });
  addMessage(conv.id, 'user', `${subject ? `[${String(subject).slice(0, 150)}] ` : ''}${String(message).slice(0, 5000)}`);
  db.prepare("UPDATE conversations SET mode = 'human', lang = ? WHERE id = ?").run(req.lang, conv.id);
  require('../autoreply').onContact(conv.id).catch(e => console.error('contact autoreply', e.message));
  mailer.notifyAdmin(`New message from ${name}`, `<p><b>${mailer.esc(name)}</b> &lt;${mailer.esc(email)}&gt;</p><p>${mailer.esc(message)}</p>`).catch(() => {});
  res.redirect('/contact?sent=1');
});

// ---------------------------------------------------------------- SEO
// Unsubscribe link in the review / follow-up emails (booking emails are always sent).
router.get('/email/unsubscribe', (req, res) => {
  const ok = automation.optOut(String(req.query.e || ''), String(req.query.t || ''));
  res.status(ok ? 200 : 400).render('message', { page: { title: ok ? 'Unsubscribed' : 'Link not valid', noindex: true },
    title: ok ? 'You are unsubscribed' : 'This link is not valid', back: '/',
    text: ok ? 'You will not receive review requests or follow-up emails from us any more. Emails about a trip you book are still sent.' : 'Please use the link from the latest email, or contact us.' });
});

router.get('/robots.txt', (req, res) => {
  res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /booking/\nDisallow: /api/\nDisallow: /*?q=\nSitemap: ${res.locals.baseUrl}/sitemap.xml\n`);
});
router.get('/sitemap.xml', (req, res) => {
  const base = res.locals.baseUrl;
  const esc = v => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const tours = db.prepare('SELECT * FROM tours WHERE published = 1 ORDER BY sort, id').all().map(parseTour).map(tr.localizer('tour', req.lang));
  const posts = db.prepare('SELECT slug, title, image, updated_at, published_at FROM posts WHERE published = 1 ORDER BY published_at DESC').all();
  const latest = [...tours, ...posts].map(x => String(x.updated_at || x.published_at || '')).sort().pop() || '';
  const urls = ['/', '/tours', '/treks', '/sahara-tours', '/mountains-and-sahara', '/blog', '/about', '/contact', '/guides/toubkal', '/guides/sahara']
    .map(u => ({ loc: base + u, mod: latest, imgs: u === '/' ? ['/img/og/default.jpg'] : u === '/about' ? ['/img/team/team-group.webp'] : [] }));
  for (const t of tours) urls.push({ loc: `${base}/tours/${t.slug}`, mod: t.updated_at, imgs: [t.image, ...t.gallery].filter(i => i && !/\.svg$/.test(i)).slice(0, 10), title: t.title });
  for (const p of posts) urls.push({ loc: `${base}/blog/${p.slug}`, mod: p.updated_at || p.published_at, imgs: p.image && !/\.svg$/.test(p.image) ? [p.image] : [], title: p.title });
  // Every page in every language, each listing its alternates (hreflang) for Google.
  const inLang = (loc, c) => c === 'en' ? loc : base + '/' + c + (loc === base + '/' ? '' : loc.slice(base.length));
  const out = [];
  for (const u of urls) {
    const alts = i18n.CODES.map(c => `<xhtml:link rel="alternate" hreflang="${c}" href="${esc(inLang(u.loc, c))}"/>`).join('') + `<xhtml:link rel="alternate" hreflang="x-default" href="${esc(u.loc)}"/>`;
    for (const c of i18n.CODES)
      out.push(`<url><loc>${esc(inLang(u.loc, c))}</loc>${u.mod ? `<lastmod>${String(u.mod).slice(0, 10)}</lastmod>` : ''}${alts}${u.imgs.map(i => `<image:image><image:loc>${esc(base + i)}</image:loc></image:image>`).join('')}</url>`);
  }
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${out.join('\n')}\n</urlset>`);
});

// RSS feed of the journal (helps discovery and lets readers subscribe).
router.get('/rss.xml', (req, res) => {
  const base = res.locals.baseUrl, s = res.locals.s;
  const esc = v => String(v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const posts = db.prepare('SELECT * FROM posts WHERE published = 1 ORDER BY published_at DESC LIMIT 30').all();
  res.type('application/rss+xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>${esc(s.site_name || 'Toubkal Leaders')} – Journal</title><link>${base}/blog</link><description>Guides to Mount Toubkal, the High Atlas and the Sahara by local Amazigh guides.</description><language>en</language>\n${posts.map(p =>
    `<item><title>${esc(p.title)}</title><link>${base}/blog/${p.slug}</link><guid>${base}/blog/${p.slug}</guid>${p.published_at ? `<pubDate>${new Date(String(p.published_at).replace(' ', 'T') + (String(p.published_at).includes('Z') ? '' : 'Z')).toUTCString()}</pubDate>` : ''}<description>${esc(p.excerpt)}</description></item>`).join('\n')}\n</channel></rss>`);
});

module.exports = router;
