require('./src/env').load();
const express = require('express');
const path = require('path');
const cookieSession = require('cookie-session');
const crypto = require('crypto');
const { db, getSettings, DATA_DIR } = require('./src/db');
const pricing = require('./src/pricing');
const i18n = require('./src/i18n');
const translate = require('./src/translate');
const fs = require('fs');
require('./seed/seed').seedIfEmpty();

const app = express();
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.set('trust proxy', 1);
app.disable('x-powered-by');

// Session secret persists across restarts (or set SESSION_SECRET).
const secretFile = path.join(DATA_DIR, '.session-secret');
if (!process.env.SESSION_SECRET && !fs.existsSync(secretFile)) fs.writeFileSync(secretFile, crypto.randomBytes(32).toString('hex'));
const SESSION_SECRET = process.env.SESSION_SECRET || fs.readFileSync(secretFile, 'utf8');

app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.set('X-Frame-Options', 'SAMEORIGIN');
  next();
});
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '7d' }));
app.use('/uploads', express.static(process.env.UPLOADS_DIR || path.join(__dirname, 'uploads'), { maxAge: '30d' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));
app.use(express.json({ limit: '1mb' }));
app.use(cookieSession({ name: 'tl_sess', secret: SESSION_SECRET, httpOnly: true, sameSite: 'lax', maxAge: 7 * 24 * 3600e3,
  secure: process.env.NODE_ENV === 'production' }));

// Language prefix (/fr, /nl, /de, /es): sets req.lang and translates the rendered pages.
app.use(i18n.middleware);

// Globals for every template
const OG_IMAGES = new Set(fs.existsSync(path.join(__dirname, 'public/img/og')) ? fs.readdirSync(path.join(__dirname, 'public/img/og')) : []);
app.use((req, res, next) => {
  const s = getSettings();
  res.locals.s = s;
  res.locals.baseUrl = (s.base_url || process.env.BASE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
  res.locals.reqPath = req.path;
  // Welcome message with the free guide that fits the page (Settings → Automatic replies).
  res.locals.welcomeGuide = s.welcome_enabled !== '0' && !/^\/(booking|contact|guides|admin|email)/.test(req.path) ? require('./src/guides').guideFor(req.path) : null;
  res.locals.pricing = pricing;
  res.locals.seasons = pricing.seasonLabels(s);  // month names are translated with the rest of the page text
  res.locals.page = {};
  // Social sharing image: a 1200×630 JPG from /img/og when one exists, else the image itself (never an SVG).
  res.locals.ogImage = (src) => {
    const m = /^\/img\/(?:photos|team)\/([\w-]+)\.\w+$/.exec(src || '');
    if (m && OG_IMAGES.has(m[1] + '.jpg')) return '/img/og/' + m[1] + '.jpg';
    return src && !/\.svg$/.test(src) ? src : '/img/og/default.jpg';
  };
  res.locals.money = (n) => new Intl.NumberFormat(i18n.LANGS[req.lang].locale, { style: 'currency', currency: s.currency || 'EUR', minimumFractionDigits: Number.isInteger(+n) ? 0 : 2, maximumFractionDigits: 2 }).format(n || 0);
  res.locals.fmtDate = (d) => d ? new Date(String(d).replace(' ', 'T')).toLocaleDateString(i18n.LANGS[req.lang].locale, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  res.locals.navTours = db.prepare('SELECT id, slug, title, category, duration_days FROM tours WHERE published = 1 ORDER BY sort, id').all()
    .map(t => req.lang === 'en' ? t : { ...t, title: translate.localize('tour', t, req.lang).title });
  next();
});

// SEO: one canonical address. Old mount-toubkal.com paths → new pages (301), no trailing slashes,
// and, with FORCE_CANONICAL_HOST=1, visits on another hostname (www, the old domain) go to the main domain.
const REDIRECTS = require('./seed/redirects');
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const base = res.locals.baseUrl, query = req.url.slice(req.path.length);
  let p = req.path.length > 1 ? req.path.replace(/\/+$/, '') : req.path;
  const target = REDIRECTS[p.toLowerCase()];
  if (target && target !== p) return res.redirect(301, base + target);
  const mainHost = (base.match(/^https?:\/\/([^/]+)/) || [])[1];
  const wrongHost = process.env.FORCE_CANONICAL_HOST === '1' && mainHost && req.get('host') !== mainHost && !req.path.startsWith('/api');
  if (p !== req.path || wrongHost) return res.redirect(301, (wrongHost ? base : '') + p + query);
  next();
});

app.use('/api', require('./src/routes/api'));
app.use('/admin', require('./src/routes/admin'));
app.use('/', require('./src/routes/public'));

app.use((req, res) => res.status(404).render('message', { title: 'Lost in the Atlas?', text: 'This trail doesn\'t exist. Let us guide you back.', back: '/', page: { title: 'Page not found', noindex: true } }));
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).render('message', { title: 'Something went wrong', text: 'Please try again, or contact us directly on WhatsApp.', back: '/', page: { title: 'Error', noindex: true } });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`ⵣ Toubkal Leaders running on http://localhost:${PORT}  (admin: /admin)`);
  require('./src/automation').start();
  require('./src/content').start();
  require('./src/autoreply').start();
});
