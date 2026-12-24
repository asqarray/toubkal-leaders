require('./src/env').load();
const express = require('express');
const path = require('path');
const cookieSession = require('cookie-session');
const crypto = require('crypto');
const { db, getSettings, DATA_DIR } = require('./src/db');
const pricing = require('./src/pricing');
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

// Globals for every template
app.use((req, res, next) => {
  const s = getSettings();
  res.locals.s = s;
  res.locals.baseUrl = (s.base_url || process.env.BASE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
  res.locals.reqPath = req.path;
  res.locals.pricing = pricing;
  res.locals.seasons = pricing.seasonLabels(s);
  res.locals.page = {};
  res.locals.money = (n) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: s.currency || 'EUR', minimumFractionDigits: Number.isInteger(+n) ? 0 : 2, maximumFractionDigits: 2 }).format(n || 0);
  res.locals.fmtDate = (d) => d ? new Date(String(d).replace(' ', 'T')).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  res.locals.navTours = db.prepare('SELECT slug, title, category, duration_days FROM tours WHERE published = 1 ORDER BY sort, id').all();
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
app.listen(PORT, () => console.log(`ⵣ Toubkal Leaders running on http://localhost:${PORT}  (admin: /admin)`));
