// Admin panel: content, prices, pictures, bookings, inbox and settings — with AI helpers.
const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const { marked } = require('marked');
const { db, parseTour, getSettings, setSetting, slugify, JSON_FIELDS } = require('../db');
const pricing = require('../pricing');
const ai = require('../ai');
const translate = require('../translate');
const mailer = require('../mailer');
const { addMessage } = require('../chat');
const { KEYWORDS } = require('../../seed/keywords');

const router = express.Router();
const UPLOAD_DIR = process.env.UPLOADS_DIR || path.join(__dirname, '..', '..', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, '');
      cb(null, `${Date.now()}-${slugify(path.basename(file.originalname, ext)).slice(0, 40)}${ext}`);
    },
  }),
  limits: { fileSize: 12 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, /^image\/(jpeg|png|webp|gif|avif|svg\+xml)$/.test(file.mimetype)),
});

// ---------------------------------------------------------------- auth + csrf
router.use((req, res, next) => {
  if (!req.session.csrf) req.session.csrf = crypto.randomBytes(16).toString('hex');
  res.locals.csrf = req.session.csrf;
  res.locals.admin = req.session.admin || null;
  res.locals.aiOn = ai.aiAvailable();
  res.locals.path = req.path;
  if (req.method === 'POST') {
    const token = req.body?._csrf || req.get('x-csrf-token') || req.query._csrf;
    if (token !== req.session.csrf) return res.status(403).send('Invalid form token — reload the page and try again.');
  }
  next();
});

router.get('/login', (req, res) => res.render('admin/login', { error: null }));
const loginAttempts = new Map();
router.post('/login', (req, res) => {
  const ip = req.ip;
  const rec = loginAttempts.get(ip) || { n: 0, t: Date.now() };
  if (Date.now() - rec.t > 15 * 60e3) { rec.n = 0; rec.t = Date.now(); }
  if (rec.n >= 10) return res.status(429).render('admin/login', { error: 'Too many attempts. Try again in 15 minutes.' });
  const user = db.prepare('SELECT * FROM admins WHERE username = ?').get(String(req.body.username || ''));
  if (!user || !bcrypt.compareSync(String(req.body.password || ''), user.password_hash)) {
    rec.n++; loginAttempts.set(ip, rec);
    return res.status(401).render('admin/login', { error: 'Wrong username or password.' });
  }
  loginAttempts.delete(ip);
  req.session.admin = { id: user.id, username: user.username };
  res.redirect('/admin');
});
router.post('/logout', (req, res) => { req.session = null; res.redirect('/admin/login'); });

router.use((req, res, next) => {
  if (!req.session.admin) return res.redirect('/admin/login');
  res.locals.unread = db.prepare("SELECT COUNT(*) n FROM conversations WHERE unread > 0 AND status = 'open'").get().n;
  res.locals.pendingBookings = db.prepare("SELECT COUNT(*) n FROM bookings WHERE status = 'awaiting_deposit'").get().n;
  next();
});

// ---------------------------------------------------------------- dashboard
router.get('/', (req, res) => {
  const stats = {
    tours: db.prepare('SELECT COUNT(*) n FROM tours').get().n,
    posts: db.prepare('SELECT COUNT(*) n FROM posts').get().n,
    bookings: db.prepare('SELECT COUNT(*) n FROM bookings').get().n,
    revenue: db.prepare("SELECT COALESCE(SUM(total_eur),0) n FROM bookings WHERE status IN ('deposit_received','confirmed','completed')").get().n,
    deposits: db.prepare("SELECT COALESCE(SUM(deposit_eur),0) n FROM bookings WHERE status = 'awaiting_deposit'").get().n,
    chats: db.prepare('SELECT COUNT(*) n FROM conversations').get().n,
  };
  const bookings = db.prepare('SELECT * FROM bookings ORDER BY id DESC LIMIT 6').all();
  const convs = db.prepare("SELECT c.*, (SELECT content FROM messages m WHERE m.conversation_id = c.id AND m.role='user' ORDER BY id DESC LIMIT 1) last FROM conversations c WHERE status='open' ORDER BY updated_at DESC LIMIT 6").all();
  const s = getSettings();
  const bankMsg = req.query.bank || '', bankValue = req.query.v || '';
  const checklist = [
    { ok: !!s.iban, label: 'Bank IBAN set (needed for deposit emails)', href: '/admin/settings#bank' },
    { ok: !!s.smtp_host || !!process.env.SMTP_HOST, label: 'Email (SMTP) configured', href: '/admin/settings#email' },
    { ok: ai.aiAvailable(), label: 'DeepSeek AI key added', href: '/admin/settings#ai' },
    { ok: !!s.phone, label: 'Phone / WhatsApp number', href: '/admin/settings#company' },
    { ok: db.prepare("SELECT COUNT(*) n FROM tours WHERE image LIKE '/uploads/%'").get().n > 0, label: 'Upload your own tour photos', href: '/admin/tours' },
  ];
  res.render('admin/dashboard', { stats, bookings, convs, checklist, s, bankMsg, bankValue });
});

// ---------------------------------------------------------------- tours
router.get('/tours', (req, res) => {
  const tours = db.prepare('SELECT * FROM tours ORDER BY category, sort, id').all();
  res.render('admin/tours', { tours, saved: req.query.saved });
});
router.post('/tours/prices', (req, res) => {
  const upd = db.prepare('UPDATE tours SET price_eur = ?, old_price_eur = ?, price_winter_eur = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?');
  const num = v => (v === '' || v == null ? null : parseFloat(v));
  for (const [k, v] of Object.entries(req.body)) {
    const m = k.match(/^price_(\d+)$/);
    if (m) upd.run(parseFloat(v) || 0, num(req.body[`old_${m[1]}`]), num(req.body[`winter_${m[1]}`]), parseInt(m[1], 10));
  }
  res.redirect('/admin/tours?saved=1');
});
router.get('/tours/new', (req, res) => res.render('admin/tour-edit', { tour: parseTour({ id: null, category: 'trek', published: 1 }), media: libraryList() }));
router.get('/tours/:id', (req, res, next) => {
  const tour = parseTour(db.prepare('SELECT * FROM tours WHERE id = ?').get(req.params.id));
  if (!tour) return next();
  res.render('admin/tour-edit', { tour, media: libraryList(), saved: req.query.saved });
});
// "link | title | creator" lines -> [{id,title,creator}]
function youtubeId(u) {
  const m = /(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})/.exec(u) || /^([\w-]{11})$/.exec(u.trim());
  return m ? m[1] : null;
}
function parseVideos(text) {
  // The first part is the link and the last part the creator; everything between is the title (titles may contain "|").
  return String(text || '').split('\n').map(l => l.split('|').map(x => x.trim())).map(parts => {
    const u = parts[0] || '', creator = parts.length > 2 ? parts[parts.length - 1] : '', title = parts.slice(1, parts.length > 2 ? -1 : undefined).join(' | ');
    return { id: youtubeId(u), title: title.slice(0, 160), creator: creator.slice(0, 80) };
  }).filter(v => v.id);
}
router.parseVideos = parseVideos;
router.post('/tours/save', upload.fields([{ name: 'image_file', maxCount: 1 }, { name: 'gallery_files', maxCount: 12 }]), (req, res) => {
  const b = req.body;
  const lines = v => String(v || '').split('\n').map(x => x.trim()).filter(Boolean);
  const itinerary = [];
  const titles = [].concat(b.it_title || []), texts = [].concat(b.it_text || []);
  titles.forEach((t, i) => { if (t.trim() || (texts[i] || '').trim()) itinerary.push({ title: t.trim(), text: (texts[i] || '').trim() }); });
  let image = b.image || '';
  if (req.files?.image_file?.[0]) image = registerUpload(req.files.image_file[0]);
  let gallery = lines(b.gallery);
  for (const f of req.files?.gallery_files || []) gallery.push(registerUpload(f));
  const data = {
    title: b.title, slug: slugify(b.slug || b.title), category: b.category, duration_days: parseInt(b.duration_days, 10) || 1,
    difficulty: b.difficulty, price_eur: parseFloat(b.price_eur) || 0, old_price_eur: b.old_price_eur ? parseFloat(b.old_price_eur) : null,
    price_winter_eur: b.price_winter_eur ? parseFloat(b.price_winter_eur) : null,
    group_prices: JSON.stringify(pricing.parseGroupPrices(b.group_prices)), videos: JSON.stringify(parseVideos(b.videos)),
    price_note: b.price_note, summary: b.summary, description: b.description,
    highlights: JSON.stringify(lines(b.highlights)), itinerary: JSON.stringify(itinerary),
    included: JSON.stringify(lines(b.included)), excluded: JSON.stringify(lines(b.excluded)),
    image, gallery: JSON.stringify(gallery), max_altitude: b.max_altitude, start_point: b.start_point,
    group_size: b.group_size, season: b.season, featured: b.featured ? 1 : 0, published: b.published ? 1 : 0,
    sort: parseInt(b.sort, 10) || 0, meta_title: b.meta_title, meta_description: b.meta_description, keywords: b.keywords,
  };
  const cols = Object.keys(data);
  let id = parseInt(b.id, 10);
  try {
    if (id) {
      db.prepare(`UPDATE tours SET ${cols.map(c => `${c} = ?`).join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(...cols.map(c => data[c] ?? null), id);
    } else {
      id = Number(db.prepare(`INSERT INTO tours(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')})`).run(...cols.map(c => data[c] ?? null)).lastInsertRowid);
    }
  } catch (e) {
    if (/UNIQUE/.test(e.message)) return res.status(400).send('Another tour already uses this URL slug. Go back and change it.');
    throw e;
  }
  translate.refreshLater('tour', id);
  res.redirect(`/admin/tours/${id}?saved=1`);
});
router.post('/tours/:id/duplicate', (req, res) => {
  const t = db.prepare('SELECT * FROM tours WHERE id = ?').get(req.params.id);
  if (!t) return res.redirect('/admin/tours');
  delete t.id; delete t.created_at; delete t.updated_at;
  t.slug = `${t.slug}-copy-${Date.now() % 10000}`; t.title += ' (copy)'; t.published = 0;
  const cols = Object.keys(t);
  const id = db.prepare(`INSERT INTO tours(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')})`).run(...cols.map(c => t[c])).lastInsertRowid;
  res.redirect(`/admin/tours/${id}`);
});
router.post('/tours/:id/delete', (req, res) => { db.prepare('DELETE FROM tours WHERE id = ?').run(req.params.id); translate.remove('tour', Number(req.params.id)); res.redirect('/admin/tours'); });

// ---------------------------------------------------------------- blog
router.get('/posts', (req, res) => {
  const posts = db.prepare('SELECT id, slug, title, category, keyword, published, published_at, length(content) len FROM posts ORDER BY published_at DESC').all();
  res.render('admin/posts', { posts });
});
router.get('/posts/new', (req, res) => res.render('admin/post-edit', { post: { id: null, published: 1, category: 'Toubkal', keyword: req.query.keyword || '' }, media: libraryList() }));
router.get('/posts/:id', (req, res, next) => {
  const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
  if (!post) return next();
  res.render('admin/post-edit', { post, media: libraryList(), saved: req.query.saved });
});
router.post('/posts/save', upload.single('image_file'), (req, res) => {
  const b = req.body;
  const image = req.file ? registerUpload(req.file) : b.image;
  const data = { title: b.title, slug: slugify(b.slug || b.title), excerpt: b.excerpt, content: b.content, image,
    category: b.category, tags: b.tags, keyword: b.keyword, meta_title: b.meta_title, meta_description: b.meta_description,
    published: b.published ? 1 : 0, published_at: b.published_at || new Date().toISOString().slice(0, 10) };
  const cols = Object.keys(data);
  let id = parseInt(b.id, 10);
  try {
    if (id) db.prepare(`UPDATE posts SET ${cols.map(c => `${c} = ?`).join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(...cols.map(c => data[c] ?? null), id);
    else id = Number(db.prepare(`INSERT INTO posts(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')})`).run(...cols.map(c => data[c] ?? null)).lastInsertRowid);
  } catch (e) {
    if (/UNIQUE/.test(e.message)) return res.status(400).send('Another post already uses this URL slug. Go back and change it.');
    throw e;
  }
  translate.refreshLater('post', id);
  res.redirect(`/admin/posts/${id}?saved=1`);
});
router.post('/posts/:id/delete', (req, res) => { db.prepare('DELETE FROM posts WHERE id = ?').run(req.params.id); translate.remove('post', Number(req.params.id)); res.redirect('/admin/posts'); });

// ---------------------------------------------------------------- keywords / SEO
router.get('/seo', (req, res) => {
  const posts = db.prepare('SELECT id, title, slug, keyword, content, meta_description FROM posts').all();
  const tours = db.prepare('SELECT id, title, slug, keywords FROM tours').all();
  const rows = KEYWORDS.map(k => {
    const kw = k.keyword.toLowerCase();
    const post = posts.find(p => (p.keyword || '').toLowerCase() === kw) ||
      posts.find(p => p.title.toLowerCase().includes(kw));
    const tour = tours.find(t => (t.keywords || '').toLowerCase().includes(kw));
    return { ...k, post, tour };
  });
  const issues = posts.filter(p => !p.meta_description || (p.content || '').length < 2500)
    .map(p => ({ ...p, why: !p.meta_description ? 'missing meta description' : 'thin content (< ~450 words)' }));
  res.render('admin/seo', { rows, issues });
});

// ---------------------------------------------------------------- bookings
const STATUSES = ['awaiting_deposit', 'deposit_received', 'confirmed', 'completed', 'cancelled'];
router.get('/bookings', (req, res) => {
  const st = STATUSES.includes(req.query.status) ? req.query.status : null;
  const bookings = st ? db.prepare('SELECT * FROM bookings WHERE status = ? ORDER BY id DESC').all(st)
    : db.prepare('SELECT * FROM bookings ORDER BY id DESC').all();
  res.render('admin/bookings', { bookings, STATUSES, st });
});
router.get('/bookings/:id', (req, res, next) => {
  const booking = db.prepare('SELECT * FROM bookings WHERE id = ?').get(req.params.id);
  if (!booking) return next();
  const jobs = db.prepare('SELECT * FROM email_jobs WHERE booking_id = ? ORDER BY send_at').all(booking.id);
  res.render('admin/booking', { booking, STATUSES, jobs, AUTOMATIONS: require('../automation').AUTOMATIONS, emailPreview: mailer.bookingEmailHtml(booking, getSettings(), booking.ai_note), msg: req.query.msg });
});
router.post('/bookings/:id', (req, res) => {
  const b = req.body;
  const booking = db.prepare('SELECT * FROM bookings WHERE id = ?').get(req.params.id);
  if (!booking) return res.redirect('/admin/bookings');
  const status = STATUSES.includes(b.status) ? b.status : booking.status;
  db.prepare('UPDATE bookings SET status = ?, admin_notes = ?, start_date = ?, people = ?, total_eur = ?, deposit_eur = ? WHERE id = ?')
    .run(status, b.admin_notes || '', b.start_date || booking.start_date, parseInt(b.people, 10) || booking.people,
      parseFloat(b.total_eur) || booking.total_eur, parseFloat(b.deposit_eur) || booking.deposit_eur, booking.id);
  if (status !== booking.status && booking.conversation_id) addMessage(booking.conversation_id, 'system', `Status changed to ${status}.`);
  const automation = require('../automation');
  if (status !== booking.status) automation.onStatusChange(booking, booking.status, status); else automation.syncBooking(booking.id);
  const autoConfirm = automation.enabled(getSettings(), 'deposit_received') && booking.status === 'awaiting_deposit';
  if (b.notify && status !== booking.status && !(autoConfirm && ['deposit_received', 'confirmed'].includes(status))) {
    const texts = {
      deposit_received: `We have received your deposit for ${booking.tour_title} (${booking.ref}). Your trip is confirmed — we will send final details a few days before departure.`,
      confirmed: `Your booking ${booking.ref} for ${booking.tour_title} on ${booking.start_date} is confirmed. We can't wait to welcome you!`,
      cancelled: `Your booking ${booking.ref} for ${booking.tour_title} has been cancelled. If this is unexpected please reply to this email.`,
    };
    if (texts[status]) mailer.sendReply(booking.email, booking.name, texts[status]).catch(e => console.error(e));
  }
  res.redirect(`/admin/bookings/${booking.id}?msg=saved`);
});
router.post('/bookings/:id/resend', async (req, res) => {
  const booking = db.prepare('SELECT * FROM bookings WHERE id = ?').get(req.params.id);
  if (!booking) return res.redirect('/admin/bookings');
  const tour = parseTour(db.prepare('SELECT * FROM tours WHERE id = ?').get(booking.tour_id));
  await require('./public').processBookingEmail(booking, tour);
  const after = db.prepare('SELECT email_sent, email_error FROM bookings WHERE id = ?').get(booking.id);
  res.redirect(`/admin/bookings/${booking.id}?msg=${after.email_sent ? 'sent' : 'error'}`);
});
router.post('/bookings/:id/delete', (req, res) => { db.prepare('DELETE FROM bookings WHERE id = ?').run(req.params.id); res.redirect('/admin/bookings'); });

// ---------------------------------------------------------------- inbox
router.get('/inbox', (req, res) => {
  const filter = req.query.f || 'open';
  const convs = db.prepare(`SELECT c.*, (SELECT content FROM messages m WHERE m.conversation_id = c.id AND m.role != 'system' ORDER BY id DESC LIMIT 1) last,
    (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) n FROM conversations c WHERE status = ?
    ORDER BY ${filter === 'leads' ? 'COALESCE(lead_score, -1) DESC,' : 'unread > 0 DESC,'} updated_at DESC LIMIT 200`)
    .all(filter === 'closed' ? 'closed' : 'open').filter(c => (c.n > 1 || c.channel !== 'chat') && (filter !== 'leads' || c.lead_score != null));
  res.render('admin/inbox', { convs, filter });
});
router.get('/inbox/:id', (req, res, next) => {
  const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(req.params.id);
  if (!conv) return next();
  db.prepare('UPDATE conversations SET unread = 0 WHERE id = ?').run(conv.id);
  const messages = db.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY id').all(conv.id);
  const booking = db.prepare('SELECT * FROM bookings WHERE conversation_id = ?').get(conv.id);
  res.render('admin/conversation', { conv, messages, booking });
});
router.get('/inbox/:id/poll', (req, res) => {
  const msgs = db.prepare('SELECT * FROM messages WHERE conversation_id = ? AND id > ? ORDER BY id').all(req.params.id, parseInt(req.query.after, 10) || 0);
  if (msgs.length) db.prepare('UPDATE conversations SET unread = 0 WHERE id = ?').run(req.params.id);
  res.json({ messages: msgs });
});
router.post('/inbox/:id/reply', async (req, res) => {
  const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(req.params.id);
  if (!conv) return res.status(404).json({ error: 'not found' });
  const text = String(req.body.content || '').trim();
  if (!text) return res.status(400).json({ error: 'empty' });
  addMessage(conv.id, 'admin', text);
  db.prepare("UPDATE conversations SET mode = 'human', unread = 0, ai_draft = NULL, ai_note = NULL, waiting_since = NULL WHERE id = ?").run(conv.id);
  let emailed = false, emailError = null;
  if (req.body.email && conv.email) {
    try { await mailer.sendReply(conv.email, conv.name, text, { subject: conv.email_subject, msgid: conv.email_msgid, refs: conv.email_refs }); emailed = true; } catch (e) { emailError = e.message; }
  }
  res.json({ ok: true, emailed, emailError });
});
router.post('/inbox/:id/mode', (req, res) => {
  const mode = req.body.mode === 'ai' ? 'ai' : 'human';
  db.prepare('UPDATE conversations SET mode = ? WHERE id = ?').run(mode, req.params.id);
  res.redirect(`/admin/inbox/${req.params.id}`);
});
router.post('/inbox/:id/status', (req, res) => {
  db.prepare('UPDATE conversations SET status = ?, unread = 0 WHERE id = ?').run(req.body.status === 'closed' ? 'closed' : 'open', req.params.id);
  res.redirect('/admin/inbox');
});
router.post('/inbox/:id/delete', (req, res) => { db.prepare('DELETE FROM conversations WHERE id = ?').run(req.params.id); res.redirect('/admin/inbox'); });

// ---------------------------------------------------------------- media
function registerUpload(file) {
  const url = `/uploads/${file.filename}`;
  db.prepare('INSERT INTO media(url, original_name) VALUES(?, ?)').run(url, file.originalname);
  return url;
}
function mediaList() { return db.prepare('SELECT * FROM media ORDER BY id DESC LIMIT 200').all(); }
// Uploads plus the bundled tour photos, for the "Pick from library" pickers.
function libraryList() {
  const dir = path.join(__dirname, '..', '..', 'public', 'img', 'photos');
  const photos = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => /\.(jpe?g|png|webp)$/.test(f)).map(f => ({ url: `/img/photos/${f}` })) : [];
  return [...mediaList(), ...photos];
}
router.get('/media', (req, res) => {
  const imgDir = path.join(__dirname, '..', '..', 'public', 'img'), isImg = f => /\.(svg|jpe?g|png|webp)$/.test(f);
  const builtIn = [...(fs.existsSync(path.join(imgDir, 'photos')) ? fs.readdirSync(path.join(imgDir, 'photos')) : []).filter(isImg).map(f => `/img/photos/${f}`), ...fs.readdirSync(imgDir).filter(isImg).map(f => `/img/${f}`)];
  res.render('admin/media', { media: mediaList(), builtIn });
});
router.post('/media', upload.array('files', 30), (req, res) => {
  for (const f of req.files || []) registerUpload(f);
  res.redirect('/admin/media');
});
router.post('/media/:id/delete', (req, res) => {
  const m = db.prepare('SELECT * FROM media WHERE id = ?').get(req.params.id);
  if (m) {
    const file = path.join(UPLOAD_DIR, path.basename(m.url));
    if (fs.existsSync(file)) fs.unlinkSync(file);
    db.prepare('DELETE FROM media WHERE id = ?').run(m.id);
  }
  res.redirect('/admin/media');
});

// ---------------------------------------------------------------- team
router.get('/team', (req, res) => res.render('admin/team', { items: db.prepare('SELECT * FROM team ORDER BY sort, id').all() }));
router.post('/team', upload.single('photo_file'), (req, res) => {
  const b = req.body;
  const photo = req.file ? registerUpload(req.file) : (b.photo || '');
  if (b.delete) { db.prepare('DELETE FROM team WHERE id = ?').run(b.delete); translate.remove('team', Number(b.delete)); }
  else if (b.id) { db.prepare('UPDATE team SET name=?, role=?, bio=?, photo=?, sort=?, published=? WHERE id=?')
    .run(b.name, b.role, b.bio, photo, parseInt(b.sort, 10) || 0, b.published ? 1 : 0, b.id); translate.refreshLater('team', Number(b.id)); }
  else if (b.name) translate.refreshLater('team', Number(db.prepare('INSERT INTO team(name, role, bio, photo, sort) VALUES(?,?,?,?,?)').run(b.name, b.role, b.bio, photo, parseInt(b.sort, 10) || 0).lastInsertRowid));
  res.redirect('/admin/team');
});

// ---------------------------------------------------------------- translations
const LANG_LIST = require('../i18n').OTHER;
router.get('/translations', (req, res) => {
  const items = translate.allItems().map(it => ({ ...it, st: Object.fromEntries(LANG_LIST.map(l => [l, translate.status(it.kind, it.row, l)])) }));
  const counts = {}; for (const it of items) for (const st of Object.values(it.st)) counts[st] = (counts[st] || 0) + 1;
  res.render('admin/translations', { items, langs: LANG_LIST, counts, job: translate.job, aiOn: ai.aiAvailable(), msg: req.query.msg });
});
router.get('/translations/status', (req, res) => res.json(translate.job));
router.post('/translations/run', async (req, res) => {
  try { await translate.runJob(); res.redirect('/admin/translations'); }
  catch (e) { res.redirect('/admin/translations?msg=' + encodeURIComponent(e.message)); }
});
const KINDS = ['tour', 'post', 'team'];
const asText = v => Array.isArray(v) ? (v.every(x => typeof x === 'string') ? v.join('\n') : JSON.stringify(v, null, 2)) : (v ?? '');
router.get('/translations/:kind/:id/:lang', (req, res, next) => {
  const { kind, lang } = req.params, id = Number(req.params.id);
  if (!KINDS.includes(kind) || !LANG_LIST.includes(lang)) return next();
  const row = translate.loadRow(kind, id); if (!row) return next();
  const src = translate.sourceFields(kind, row), tr = translate.get(kind, id, lang);
  res.render('admin/translation-edit', { kind, id, lang, row, fields: Object.keys(src), src, data: tr ? tr.data : {}, asText,
    status: translate.status(kind, row, lang), aiOn: ai.aiAvailable(), saved: req.query.saved, err: req.query.err });
});
router.post('/translations/:kind/:id/:lang', async (req, res, next) => {
  const { kind, lang } = req.params, id = Number(req.params.id);
  if (!KINDS.includes(kind) || !LANG_LIST.includes(lang)) return next();
  const back = `/admin/translations/${kind}/${id}/${lang}`;
  const row = translate.loadRow(kind, id); if (!row) return next();
  const src = translate.sourceFields(kind, row);
  if (req.body.action === 'ai') {
    try { await translate.translateOne(kind, id, lang); return res.redirect(back + '?saved=ai'); }
    catch (e) { return res.redirect(back + '?err=' + encodeURIComponent(e.message.slice(0, 200))); }
  }
  if (req.body.action === 'delete') { translate.removeLang(kind, id, lang); return res.redirect('/admin/translations'); }
  const data = {};
  for (const f of Object.keys(src)) {
    const v = String(req.body['f_' + f] ?? '').replace(/\r\n/g, '\n');
    if (!v.trim()) continue;
    if (Array.isArray(src[f])) {
      if (src[f].every(x => typeof x === 'string')) data[f] = v.split('\n').map(x => x.trim()).filter(Boolean);
      else { try { const j = JSON.parse(v); if (Array.isArray(j)) data[f] = j; } catch { return res.redirect(back + '?err=' + encodeURIComponent(`"${f}" is not valid JSON. Keep the [ { "title": …, "text": … } ] structure.`)); } }
    } else data[f] = v;
  }
  translate.save(kind, id, lang, data, { srcHash: translate.hash(src), edited: 1 });
  res.redirect(back + '?saved=1');
});

// ---------------------------------------------------------------- testimonials
router.get('/testimonials', (req, res) => res.render('admin/testimonials', { items: db.prepare('SELECT * FROM testimonials ORDER BY sort, id').all() }));
router.post('/testimonials', (req, res) => {
  const b = req.body;
  if (b.delete) db.prepare('DELETE FROM testimonials WHERE id = ?').run(b.delete);
  else if (b.id) db.prepare('UPDATE testimonials SET name=?, country=?, text=?, rating=?, tour=?, published=? WHERE id=?')
    .run(b.name, b.country, b.text, parseInt(b.rating, 10) || 5, b.tour, b.published ? 1 : 0, b.id);
  else if (b.name && b.text) db.prepare('INSERT INTO testimonials(name, country, text, rating, tour) VALUES(?,?,?,?,?)')
    .run(b.name, b.country, b.text, parseInt(b.rating, 10) || 5, b.tour);
  res.redirect('/admin/testimonials');
});

// ---------------------------------------------------------------- settings
const SECRET_KEYS = ['smtp_pass', 'deepseek_api_key', 'gemini_api_key', 'imap_pass'];
router.get('/settings', (req, res) => {
  const s = getSettings();
  for (const k of SECRET_KEYS) if (s[k]) s[k + '_set'] = true;
  res.render('admin/settings', { s, msg: req.query.msg });
});
router.post('/settings', (req, res) => {
  const allowed = ['site_name', 'tagline', 'phone', 'whatsapp', 'email', 'address', 'admin_notify_email', 'mail_from', 'signature_name',
    'account_holder', 'bank_name', 'iban', 'swift', 'deposit_percent', 'deposit_deadline_days', 'currency', 'cancellation_policy', 'payment_instructions_extra',
    'smtp_host', 'smtp_port', 'smtp_user', 'smtp_secure', 'deepseek_model', 'deepseek_base_url', 'ai_provider', 'gemini_model', 'ai_persona', 'ai_sales_goals', 'ai_knowledge', 'google_site_verification', 'bing_site_verification', 'email_language',
    'instagram', 'facebook', 'tripadvisor', 'youtube', 'tiktok', 'google_analytics_id', 'base_url', 'years_experience', 'toubkal_summits', 'winter_months',
    'welcome_delay', 'autoreply_chat', 'autoreply_chat_wait', 'autoreply_contact', 'autoreply_email', 'imap_host', 'imap_port', 'imap_user'];
  for (const k of allowed) if (k in req.body) setSetting(k, String(req.body[k]).trim());
  if (req.body.iban) { const chk = ibanCheck(req.body.iban); if (chk.ok) setSetting('iban', formatIban(chk.iban)); }
  setSetting('ai_enabled', req.body.ai_enabled ? '1' : '0');
  setSetting('ai_fallback', req.body.ai_fallback ? '1' : '0');
  setSetting('welcome_enabled', req.body.welcome_enabled ? '1' : '0');
  for (const k of SECRET_KEYS) if (req.body[k]) setSetting(k, ['smtp_pass', 'imap_pass'].includes(k) ? String(req.body[k]).trim() : String(req.body[k]).replace(/^[\s"'`]+|[\s"'`]+$/g, '').replace(/\s+/g, ''));
  if (req.body.clear_deepseek) setSetting('deepseek_api_key', '');
  if (req.body.clear_gemini) setSetting('gemini_api_key', '');
  if (req.body.gemini_api_key || req.body.clear_gemini || 'gemini_model' in req.body) { setSetting('gemini_model_auto', ''); setSetting('gemini_models_auto', ''); }
  res.redirect('/admin/settings?msg=saved');
});
// ---------------------------------------------------------------- content studio
router.get('/content', (req, res) => {
  const items = db.prepare("SELECT * FROM content_items ORDER BY CASE status WHEN 'draft' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, CASE WHEN status = 'posted' THEN 0 ELSE 1 END, COALESCE(scheduled_for, '9999') ASC, id DESC LIMIT 120").all();
  const drafts = db.prepare('SELECT id, title, slug, keyword FROM posts WHERE published = 0 ORDER BY id DESC').all();
  const tours = db.prepare('SELECT slug, title FROM tours WHERE published = 1 ORDER BY sort, id').all();
  const posts = db.prepare('SELECT slug, title FROM posts WHERE published = 1 ORDER BY title').all();
  res.render('admin/content', { items, drafts, tours, posts, CULTURE: require('../content').CULTURE, weekDates: require('../content').nextWeekDates(), s: getSettings(), aiOn: ai.aiAvailable(), msg: req.query.msg });
});
const contentAction = fn => async (req, res) => {
  if (!ai.aiAvailable()) return res.redirect('/admin/content?msg=' + encodeURIComponent('Add a DeepSeek or Gemini key in Settings → AI first.'));
  try { const m = await fn(req); res.redirect('/admin/content?msg=' + encodeURIComponent(m)); }
  catch (e) { res.redirect('/admin/content?msg=' + encodeURIComponent('AI error: ' + e.message)); }
};
router.post('/content/plan', contentAction(async () => { const m = await require('../content').planWeek(); return `${m.length} posts planned for next week. Review them below.`; }));
router.post('/content/social', contentAction(async req => {
  const topic = ['tour', 'post', 'culture'].includes(req.body.topic) ? req.body.topic : 'tour';
  await require('../content').socialPost({ topic, ref: req.body.ref || null, date: req.body.date || null });
  return 'Post created. Review it below.';
}));
router.post('/content/blog', contentAction(async req => {
  const d = await require('../content').blogDraft(String(req.body.keyword || '').trim() || null);
  return `Blog draft written for “${d.keyword}”: “${d.title}”. Open it in Blog to check, add your experience and publish.`;
}));
router.post('/content/settings', (req, res) => {
  setSetting('content_autopilot', req.body.content_autopilot ? '1' : '0');
  setSetting('content_autoblog', req.body.content_autoblog ? '1' : '0');
  setSetting('content_autopilot_day', String(Math.min(6, Math.max(0, parseInt(req.body.content_autopilot_day, 10) || 1))));
  res.redirect('/admin/content?msg=saved');
});
router.post('/content/:id', (req, res) => {
  const b = req.body;
  if (b.action === 'delete') db.prepare('DELETE FROM content_items WHERE id = ?').run(req.params.id);
  else {
    const status = ['draft', 'approved', 'posted'].includes(b.status) ? b.status : 'draft';
    db.prepare("UPDATE content_items SET caption_en = ?, caption_fr = ?, hashtags = ?, scheduled_for = ?, status = ?, updated_at = datetime('now') WHERE id = ?")
      .run(b.caption_en || '', b.caption_fr || '', b.hashtags || '', b.scheduled_for || null, status, req.params.id);
  }
  res.redirect('/admin/content#c' + req.params.id);
});

// ---------------------------------------------------------------- email automations
router.get('/automations', (req, res) => {
  const automation = require('../automation');
  const s = getSettings();
  const stats = Object.fromEntries(db.prepare("SELECT kind, SUM(status='sent') sent, SUM(status='scheduled') scheduled FROM email_jobs GROUP BY kind").all().map(r => [r.kind, r]));
  const upcoming = db.prepare(`SELECT j.*, b.ref, b.name bname, c.name cname FROM email_jobs j LEFT JOIN bookings b ON b.id = j.booking_id LEFT JOIN conversations c ON c.id = j.conversation_id
    WHERE j.status = 'scheduled' ORDER BY j.send_at LIMIT 50`).all();
  const recent = db.prepare(`SELECT j.*, b.ref, b.name bname, c.name cname FROM email_jobs j LEFT JOIN bookings b ON b.id = j.booking_id LEFT JOIN conversations c ON c.id = j.conversation_id
    WHERE j.status != 'scheduled' ORDER BY COALESCE(j.sent_at, j.send_at) DESC LIMIT 40`).all();
  const optouts = db.prepare('SELECT COUNT(*) n FROM email_optout').get().n;
  res.render('admin/automations', { A: automation.AUTOMATIONS, s, stats, upcoming, recent, optouts, enabled: automation.enabled, delayOf: automation.delayOf,
    cronUrl: `${res.locals.baseUrl}/api/cron?key=${automation.cronKey()}`, smtpOn: !!(s.smtp_host || process.env.SMTP_HOST), msg: req.query.msg });
});
router.post('/automations', (req, res) => {
  const automation = require('../automation');
  for (const k of Object.keys(automation.AUTOMATIONS)) {
    setSetting('auto_' + k, req.body['on_' + k] ? '1' : '0');
    if (('delay_' + k) in req.body) { const v = parseFloat(req.body['delay_' + k]); if (Number.isFinite(v) && v >= 0 && v <= 365) setSetting('auto_' + k + '_delay', String(v)); }
  }
  for (const k of ['review_url_google', 'tripadvisor', 'returning_offer']) if (k in req.body) setSetting(k, String(req.body[k]).trim().slice(0, 400));
  automation.syncAll();
  res.redirect('/admin/automations?msg=saved');
});
router.get('/automations/preview/:kind', async (req, res) => {
  const automation = require('../automation');
  if (!automation.AUTOMATIONS[req.params.kind]) return res.status(404).send('Unknown');
  const lang = require('../i18n').CODES.includes(req.query.lang) ? req.query.lang : 'en';
  const out = await automation.preview(req.params.kind, lang);
  if (out.skip) return res.type('html').send(`<p style="font:16px system-ui;padding:30px;color:#7a5a3a">${mailer.esc(out.skip)}</p>`);
  res.type('html').send(`<div style="font:14px system-ui;background:#2a1d14;color:#f3e6cf;padding:10px 16px">To: ${mailer.esc(out.to)}<br>Subject: <b>${mailer.esc(out.subject)}</b></div>` + out.html);
});
router.post('/automations/jobs/:id/:action', async (req, res) => {
  const automation = require('../automation');
  const job = db.prepare('SELECT * FROM email_jobs WHERE id = ?').get(req.params.id);
  if (job && job.status === 'scheduled') {
    if (req.params.action === 'cancel') db.prepare("UPDATE email_jobs SET status = 'cancelled', error = 'cancelled by admin' WHERE id = ?").run(job.id);
    if (req.params.action === 'send') { db.prepare("UPDATE email_jobs SET send_at = datetime('now', '-1 second') WHERE id = ?").run(job.id); await automation.runDue(); }
  }
  const back = (req.get('referer') || '').match(/\/admin\/bookings\/\d+/);
  res.redirect(back ? back[0] + '#emails' : '/admin/automations?msg=' + req.params.action);
});

// Bank details for the deposit email, editable from the dashboard. The IBAN is checked (ISO 13616 mod-97) before saving.
function ibanCheck(raw) {
  const iban = String(raw || '').replace(/[\s-]+/g, '').toUpperCase();
  if (!iban) return { iban: '', ok: true };
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return { iban, ok: false };
  const digits = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, c => String(c.charCodeAt(0) - 55));
  let rem = 0; for (const ch of digits) rem = (rem * 10 + Number(ch)) % 97;
  return { iban, ok: rem === 1 };
}
const formatIban = iban => iban.replace(/(.{4})/g, '$1 ').trim();
router.post('/bank', (req, res) => {
  const b = req.body, chk = ibanCheck(b.iban);
  if (!chk.ok && !b.force) return res.redirect('/admin?bank=invalid&v=' + encodeURIComponent(String(b.iban || '').slice(0, 60)) + '#bank');
  setSetting('iban', chk.iban ? formatIban(chk.iban) : '');
  for (const k of ['account_holder', 'bank_name', 'swift', 'deposit_percent', 'deposit_deadline_days'])
    if (k in b) setSetting(k, String(b[k]).trim().slice(0, 120));
  res.redirect('/admin?bank=saved#bank');
});

router.post('/settings/password', (req, res) => {
  const user = db.prepare('SELECT * FROM admins WHERE id = ?').get(req.session.admin.id);
  if (!bcrypt.compareSync(String(req.body.current || ''), user.password_hash)) return res.redirect('/admin/settings?msg=badpass');
  if (String(req.body.next || '').length < 8) return res.redirect('/admin/settings?msg=shortpass');
  db.prepare('UPDATE admins SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(req.body.next, 10), user.id);
  res.redirect('/admin/settings?msg=passok');
});
router.post('/settings/test-email', async (req, res) => {
  const s = getSettings();
  try {
    const r = await mailer.send({ to: s.admin_notify_email || s.email, subject: 'Test email from Toubkal Leaders', html: '<p>Your email settings work. ⵣ</p>' });
    res.redirect(`/admin/settings?msg=${r.simulated ? 'simulated' : 'mailok'}`);
  } catch (e) { res.redirect('/admin/settings?msg=' + encodeURIComponent('Email error: ' + e.message)); }
});
// A key typed in the form but not saved yet: save it before testing (keys are trimmed of spaces and quotes).
function saveTypedKey(body) {
  const name = body.provider === 'gemini' ? 'gemini' : body.provider === 'deepseek' ? 'deepseek' : null;
  const key = String(body.key || '').replace(/^[\s"'`]+|[\s"'`]+$/g, '').replace(/\s+/g, '');
  if (!name || !key) return;
  setSetting(name + '_api_key', key);
  if (name === 'gemini') { setSetting('gemini_model_auto', ''); setSetting('gemini_models_auto', ''); }
}
router.post('/settings/test-ai', async (req, res) => {
  saveTypedKey(req.body);
  const which = ['deepseek', 'gemini'].includes(req.body.provider) ? req.body.provider : null;
  try {
    if (which) { const r = await ai.testProvider(which); return res.json({ ok: true, text: `${r.provider} (${r.model}) answered in ${(r.ms / 1000).toFixed(1)} s: “${r.reply}”` }); }
    const t = await ai.complete([{ role: 'user', content: 'Reply with: Azul! AI connected.' }], { max_tokens: 20 });
    res.json({ ok: true, text: `${ai.lastProviderUsed()}: ${t}` });
  } catch (e) { res.json({ ok: false, error: e.message }); }
});
router.post('/settings/check-mailbox', async (req, res) => {
  const r = await require('../autoreply').checkMailbox({ force: true }).catch(e => ({ error: e.message }));
  if (r.error) return res.json({ ok: false, error: r.error });
  res.json({ ok: true, text: r.started ? 'Connected. From now on, new emails are read every 2 minutes.' : `Connected. ${r.read} new email(s): ${r.answered} answered, ${r.drafted} waiting for you, ${r.ignored} ignored (automatic or newsletters).` });
});
router.post('/settings/ai-models', async (req, res) => {
  saveTypedKey(req.body);
  try {
    const name = req.body.provider === 'gemini' ? 'gemini' : 'deepseek';
    const ids = await ai.listModels(name);
    const models = name === 'gemini' ? ids.filter(id => /^gemini-/.test(id) && !/(image|tts|audio|live|embedding|veo|imagen|aqa)/.test(id)) : ids;
    res.json({ ok: true, models, suggested: name === 'gemini' ? ai.pickGeminiModel(ids) : 'deepseek-chat' });
  } catch (e) { res.json({ ok: false, error: e.message }); }
});

// ---------------------------------------------------------------- AI endpoints (JSON)
function aiGuard(res) {
  if (!ai.aiAvailable()) { res.status(400).json({ error: 'Add a DeepSeek or Gemini API key in Admin → Settings → AI first.' }); return false; }
  return true;
}
router.post('/ai/rewrite', async (req, res) => {
  if (!aiGuard(res)) return;
  try { res.json({ text: await ai.rewrite(String(req.body.text || ''), String(req.body.instruction || 'Improve this text.')) }); }
  catch (e) { res.status(500).json({ error: e.message }); }
});
router.post('/ai/generate-post', async (req, res) => {
  if (!aiGuard(res)) return;
  try { res.json(await ai.generatePost(String(req.body.keyword || ''), String(req.body.notes || ''))); }
  catch (e) { res.status(500).json({ error: e.message }); }
});
router.post('/ai/draft-reply/:id', async (req, res) => {
  if (!aiGuard(res)) return;
  try { res.json({ text: await ai.draftAdminReply(parseInt(req.params.id, 10)) }); }
  catch (e) { res.status(500).json({ error: e.message }); }
});
router.post('/ai/ask', async (req, res) => {
  if (!aiGuard(res)) return;
  try {
    const stats = db.prepare("SELECT tour_title, COUNT(*) n, SUM(total_eur) total FROM bookings GROUP BY tour_title ORDER BY n DESC LIMIT 10").all();
    const text = await ai.rewrite(`Business data (bookings by tour): ${JSON.stringify(stats)}\n\nRequest: ${String(req.body.prompt || '')}`,
      'You are the business & marketing assistant of this tour company. Answer the request helpfully (social posts, emails, pricing ideas, itinerary ideas, translations...). Use markdown.');
    res.json({ text, html: marked.parse(text) });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
router.get('/preview-md', (req, res) => res.send(marked.parse(String(req.query.md || ''))));
router.post('/preview-md', (req, res) => res.send(marked.parse(String(req.body.md || ''))));

module.exports = router;
