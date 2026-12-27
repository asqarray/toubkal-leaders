// Email automation: the emails a guest receives around a booking, in their language, sent at the right moment.
//
//   booking made ──► confirmation with IBAN (sent at once, see routes/public.js)
//        │            └─► deposit reminder        N days later if the deposit hasn't arrived      (guest)
//        │            └─► deposit overdue alert    when the deposit deadline has passed            (you)
//   deposit received ─► trip confirmed             as soon as you mark the deposit as received     (guest)
//        │            └─► pre-departure guide      N days before the start: packing, meeting point (guest)
//        │            └─► final reminder           N days before the start: contacts, balance     (guest)
//   trip finished ───► thank you + review request  N days after the last day                       (guest, can unsubscribe)
//   chat with email but no booking ─► follow-up    N hours after the last message                  (guest, can unsubscribe)
//   contact form ────► auto-reply                  at once                                         (guest)
//
// Jobs live in the email_jobs table. A timer sends due jobs every minute; /api/cron?key=… does the same for an
// external scheduler (Hostinger cron, Cloudflare cron) in case the app sleeps. Emails are built with MJML.
const pricing = require('./pricing');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { db, getSettings, setSetting, parseTour, DATA_DIR } = require('./db');
const i18n = require('./i18n');
const translate = require('./translate');
const mailer = require('./mailer');
const E = require('./emails/layout');

db.exec(`CREATE TABLE IF NOT EXISTS email_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL, booking_id INTEGER, conversation_id INTEGER,
  to_email TEXT, lang TEXT DEFAULT 'en', send_at TEXT NOT NULL,
  status TEXT DEFAULT 'scheduled', attempts INTEGER DEFAULT 0, subject TEXT, error TEXT,
  sent_at TEXT, created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS email_jobs_due ON email_jobs(status, send_at);
CREATE TABLE IF NOT EXISTS email_optout (email TEXT PRIMARY KEY, created_at TEXT DEFAULT (datetime('now')));`);

// ------------------------------------------------------------------ the automations
const AUTOMATIONS = {
  deposit_reminder: { label: 'Deposit reminder', who: 'guest', delay: 3, unit: 'days after booking', desc: 'Friendly reminder with the bank details if the deposit has not arrived yet. Not sent if no IBAN is set.' },
  deposit_overdue: { label: 'Deposit overdue alert', who: 'you', delay: 6, unit: 'days after booking', desc: 'Tells you which bookings are still waiting for their deposit, so you can call or cancel.' },
  deposit_received: { label: 'Trip confirmed', who: 'guest', delay: 0, unit: 'sent at once', fixed: true, desc: 'Sent when you change a booking to "deposit received" or "confirmed": thanks, summary, balance, what happens next.' },
  pre_departure: { label: 'Pre-departure guide', who: 'guest', delay: 14, unit: 'days before the start', desc: 'Meeting point, what is included, a packing list for the trip and season, altitude tips and links to your guides. Includes a short AI tip for the season when the AI is on.' },
  final_reminder: { label: 'Final reminder', who: 'guest', delay: 2, unit: 'days before the start', desc: 'Start date, meeting point, your WhatsApp, and the balance to bring.' },
  review_request: { label: 'Thank you + review request', who: 'guest', delay: 2, unit: 'days after the trip', marketing: true, desc: 'Thanks the guest, asks for a Google or TripAdvisor review and suggests their next trip (Sahara after a trek, Toubkal after the desert).' },
  chat_followup: { label: 'Chat follow-up', who: 'guest', delay: 24, unit: 'hours after the last chat message', marketing: true, desc: 'If a visitor left their email in the chat but did not book, the AI writes a short personal follow-up with the tours that fit. Skipped if they booked or you already replied.' },
  chat_details: { label: 'Trip details from the chat', who: 'guest', delay: 0, unit: 'sent at once', fixed: true, desc: 'When a guest gives their email in the chat, Amnay emails them at once the tour they are interested in: itinerary, what is included, the price for their group and dates, and a booking button.' },
  guide: { label: 'Free guide (lead magnet)', who: 'guest', delay: 0, unit: 'sent at once', fixed: true, desc: 'When a visitor asks for the free Toubkal or Sahara guide (welcome message or chat), it is emailed at once as a PDF with a link to the web version and the matching trips. The chat follow-up comes the next day.' },
  contact_autoreply: { label: 'Contact form auto-reply', who: 'guest', delay: 0, unit: 'sent at once', fixed: true, desc: 'Confirms the message arrived, says when you will answer, and links to WhatsApp, the tours and the travel guides.' },
};
const enabled = (s, kind) => s['auto_' + kind] !== '0';
const delayOf = (s, kind) => { const v = parseFloat(s['auto_' + kind + '_delay']); return Number.isFinite(v) && v >= 0 ? v : AUTOMATIONS[kind].delay; };

// ------------------------------------------------------------------ dates (UTC, stored like SQLite datetime())
const sql = d => d.toISOString().slice(0, 19).replace('T', ' ');
const now = () => new Date();
const addDays = (d, n) => new Date(d.getTime() + n * 864e5);
const dayAt = (ymd, hourUtc) => new Date(`${ymd}T${String(hourUtc).padStart(2, '0')}:00:00Z`);
const parseSql = s => new Date(String(s).replace(' ', 'T') + 'Z');

// ------------------------------------------------------------------ unsubscribe links
function secret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const f = path.join(DATA_DIR, '.session-secret');
  if (!fs.existsSync(f)) fs.writeFileSync(f, crypto.randomBytes(32).toString('hex'));
  return fs.readFileSync(f, 'utf8');
}
const sign = v => crypto.createHmac('sha256', secret()).update(String(v)).digest('base64url').slice(0, 22);
const unsubToken = email => sign('unsub:' + String(email).toLowerCase());
const cronKey = () => sign('cron');
const optedOut = email => !!db.prepare('SELECT 1 FROM email_optout WHERE email = ?').get(String(email || '').toLowerCase());
function optOut(email, token) {
  if (!email || token !== unsubToken(email)) return false;
  db.prepare('INSERT OR IGNORE INTO email_optout(email) VALUES(?)').run(String(email).toLowerCase());
  db.prepare("UPDATE email_jobs SET status = 'cancelled', error = 'unsubscribed' WHERE status = 'scheduled' AND lower(to_email) = ? AND kind IN ('review_request','chat_followup')").run(String(email).toLowerCase());
  return true;
}

// ------------------------------------------------------------------ scheduling
const jobsFor = (col, id) => db.prepare(`SELECT * FROM email_jobs WHERE ${col} = ?`).all(id);

/** Make the scheduled emails of a booking match its current status and dates. Safe to call any time. */
function syncBooking(bookingId) {
  const b = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);
  if (!b) return;
  const s = getSettings();
  const tour = parseTour(db.prepare('SELECT * FROM tours WHERE id = ?').get(b.tour_id)) || { duration_days: 1 };
  const t = now(), want = {};
  const created = parseSql(b.created_at || sql(t));
  const startsAt = b.start_date ? dayAt(b.start_date, 9) : null;
  const upcoming = startsAt && startsAt > t;
  const soon = d => (d > t ? d : new Date(t.getTime() + 5 * 60e3));

  if (b.status === 'awaiting_deposit' && upcoming) {
    if (enabled(s, 'deposit_reminder')) { const d = addDays(created, delayOf(s, 'deposit_reminder')); if (d < startsAt) want.deposit_reminder = soon(d); }
    if (enabled(s, 'deposit_overdue')) want.deposit_overdue = soon(addDays(created, delayOf(s, 'deposit_overdue')));
  }
  if (['deposit_received', 'confirmed'].includes(b.status) && upcoming) {
    if (enabled(s, 'pre_departure')) {
      const d = addDays(startsAt, -delayOf(s, 'pre_departure'));
      if (d > t || startsAt - t > 3 * 864e5) want.pre_departure = soon(d);   // booked late: send it now, if the trip is not in the next 3 days
    }
    if (enabled(s, 'final_reminder')) { const d = addDays(startsAt, -delayOf(s, 'final_reminder')); if (d > t || startsAt - t > 12 * 3600e3) want.final_reminder = soon(d); }
  }
  if (['deposit_received', 'confirmed', 'completed'].includes(b.status) && b.start_date && enabled(s, 'review_request')) {
    const lastDay = addDays(dayAt(b.start_date, 10), Math.max(1, tour.duration_days || 1) - 1);
    const d = addDays(lastDay, delayOf(s, 'review_request'));
    if (d > addDays(t, -14)) want.review_request = soon(d);   // don't ask about trips from long ago
  }

  const existing = jobsFor('booking_id', b.id);
  for (const j of existing) {
    if (j.status !== 'scheduled' || j.kind === 'deposit_received') continue;
    if (!want[j.kind]) db.prepare("UPDATE email_jobs SET status = 'cancelled', error = 'no longer needed' WHERE id = ?").run(j.id);
    else if (j.send_at !== sql(want[j.kind])) db.prepare('UPDATE email_jobs SET send_at = ?, to_email = ?, lang = ? WHERE id = ?').run(sql(want[j.kind]), b.email, b.lang || 'en', j.id);
  }
  for (const [kind, at] of Object.entries(want)) {
    if (existing.some(j => j.kind === kind && j.status !== 'cancelled')) continue;
    db.prepare('INSERT INTO email_jobs(kind, booking_id, to_email, lang, send_at) VALUES(?,?,?,?,?)')
      .run(kind, b.id, kind === 'deposit_overdue' ? (s.admin_notify_email || s.email) : b.email, b.lang || 'en', sql(at));
  }
}

/** Called when the admin changes a booking's status. */
function onStatusChange(booking, oldStatus, newStatus) {
  const s = getSettings();
  if (['deposit_received', 'confirmed'].includes(newStatus) && oldStatus === 'awaiting_deposit' && enabled(s, 'deposit_received')
    && !jobsFor('booking_id', booking.id).some(j => j.kind === 'deposit_received' && j.status !== 'cancelled')) {
    db.prepare('INSERT INTO email_jobs(kind, booking_id, to_email, lang, send_at) VALUES(?,?,?,?,?)')
      .run('deposit_received', booking.id, booking.email, booking.lang || 'en', sql(now()));
  }
  syncBooking(booking.id);
  runDue().catch(e => console.error('automation', e));
}

/** A visitor wrote in the chat: (re)schedule the follow-up if we know their email. */
function syncConversation(convId) {
  const c = db.prepare('SELECT * FROM conversations WHERE id = ?').get(convId);
  const s = getSettings();
  if (!c || !c.email || c.channel !== 'chat') return;
  // Guest gave their email and we know which trip interests them: send the details now (once).
  let lead = {}; try { lead = JSON.parse(c.lead || '{}') || {}; } catch {}
  if (enabled(s, 'chat_details') && (lead.tours || []).length && !db.prepare("SELECT 1 FROM email_jobs WHERE conversation_id = ? AND kind = 'chat_details'").get(c.id)) {
    db.prepare("INSERT INTO email_jobs(kind, conversation_id, to_email, lang, send_at) VALUES('chat_details',?,?,?,?)").run(c.id, c.email, c.lang || 'en', sql(now()));
    runDue().catch(e => console.error('automation', e));
  }
  // Email given in the chat but no particular trip yet: send the free guide that fits the conversation.
  if (!(lead.tours || []).length && !db.prepare("SELECT 1 FROM email_jobs WHERE conversation_id = ? AND kind IN ('guide','chat_details')").get(c.id)) {
    const text = db.prepare("SELECT group_concat(content, ' ') t FROM messages WHERE conversation_id = ?").get(c.id).t || '';
    if (!lead.guide) { lead.guide = /sahara|desert|désert|wüste|woestijn|desierto|merzouga|zagora|chigaga|dune|camel|chameau|kamel|kameel|camello/i.test(text) ? 'sahara' : 'toubkal'; db.prepare('UPDATE conversations SET lead = ? WHERE id = ?').run(JSON.stringify(lead), c.id); }
    sendGuide(c.id);
  }
  if (!enabled(s, 'chat_followup')) return;
  const at = sql(new Date(now().getTime() + delayOf(s, 'chat_followup') * 3600e3));
  const j = db.prepare("SELECT * FROM email_jobs WHERE conversation_id = ? AND kind = 'chat_followup'").get(c.id);
  if (!j) db.prepare("INSERT INTO email_jobs(kind, conversation_id, to_email, lang, send_at) VALUES('chat_followup',?,?,?,?)").run(c.id, c.email, c.lang || 'en', at);
  else if (j.status === 'scheduled') db.prepare('UPDATE email_jobs SET send_at = ?, to_email = ? WHERE id = ?').run(at, c.email, j.id);
}

/** A visitor asked for a free guide: send it now (once a day per guide and address). */
function sendGuide(convId) {
  const c = db.prepare('SELECT * FROM conversations WHERE id = ?').get(convId);
  if (!c || !c.email || !enabled(getSettings(), 'guide')) return false;
  if (db.prepare("SELECT 1 FROM email_jobs WHERE kind = 'guide' AND lower(to_email) = lower(?) AND conversation_id = ? AND created_at > datetime('now', '-1 day')").get(c.email, c.id)) return false;
  db.prepare("INSERT INTO email_jobs(kind, conversation_id, to_email, lang, send_at) VALUES('guide',?,?,?,?)").run(c.id, c.email, c.lang || 'en', sql(now()));
  runDue().catch(e => console.error('automation', e));
  return true;
}

/** Contact form sent: auto-reply now. */
function contactReceived(convId) {
  const c = db.prepare('SELECT * FROM conversations WHERE id = ?').get(convId);
  if (!c || !c.email || !enabled(getSettings(), 'contact_autoreply')) return;
  db.prepare("INSERT INTO email_jobs(kind, conversation_id, to_email, lang, send_at) VALUES('contact_autoreply',?,?,?,?)").run(c.id, c.email, c.lang || 'en', sql(now()));
  runDue().catch(e => console.error('automation', e));
}

function syncAll() {
  for (const { id } of db.prepare("SELECT id FROM bookings WHERE status != 'cancelled'").all()) syncBooking(id);
  db.prepare("UPDATE email_jobs SET status = 'cancelled', error = 'booking cancelled' WHERE status = 'scheduled' AND booking_id IN (SELECT id FROM bookings WHERE status = 'cancelled')").run();
}

// ------------------------------------------------------------------ building the emails
function ctx(lang, s) {
  lang = i18n.CODES.includes(lang) ? lang : 'en';
  const T = (tpl, vars = {}) => mailer.tt(lang, tpl, vars);
  const base = (s.base_url || process.env.BASE_URL || '').replace(/\/$/, '');
  const url = p => base + i18n.prefixPath(lang, p);
  const locale = mailer.LOCALE(lang);
  const money = n => Number.isInteger(Number(n)) ? new Intl.NumberFormat(locale, { style: 'currency', currency: s.currency || 'EUR', maximumFractionDigits: 0 }).format(n) : mailer.money(n, s.currency || 'EUR', locale);
  const date = ymd => ymd ? new Date(ymd + 'T12:00:00').toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '';
  const wa = (s.whatsapp || s.phone || '').replace(/[^\d]/g, '');
  return { lang, T, base, url, money, date, wa, esc: E.esc };
}
const firstName = n => String(n || '').trim().split(/\s+/)[0] || '';
const tourFor = (b, lang) => translate.localize('tour', parseTour(db.prepare('SELECT * FROM tours WHERE id = ?').get(b.tour_id)) || { title: b.tour_title, included: [], category: 'trek', duration_days: 1 }, lang);

function bankRows(c, s, b) {
  const { T, esc, money } = c;
  return E.rows([
    [esc(T('Account holder')), esc(s.account_holder || '—')],
    [esc(T('Bank')), esc(s.bank_name || '—')],
    ['IBAN', `<span style="font-family:Courier,monospace;letter-spacing:1px">${esc(s.iban || '—')}</span>`],
    [esc(T('SWIFT / BIC')), `<span style="font-family:Courier,monospace">${esc(s.swift || '—')}</span>`],
    [esc(T('Amount')), `<span style="color:${E.C.saffron}">${money(b.deposit_eur)}</span>`],
    [esc(T('Payment reference')), `<span style="color:${E.C.saffron}">${esc(b.ref)}</span>`],
  ], true);
}
const bookingLink = (c, b) => c.url(`/booking/${b.ref}`) + `?k=${b.view_key}`;
const signoff = (c, s) => E.text(`${c.esc(c.T('Tanmirt (thank you) and see you in the mountains,'))}<br><b>${c.esc(c.T(s.signature_name || 'The Toubkal Leaders team'))}</b>`);

// Packing lists by trip type and season (keys are translated with the rest of the site).
const PACK = {
  trek: ['Broken-in hiking boots', 'Daypack (25–35 L) and 2 litres of water', 'Warm fleece or down jacket – nights at the refuge are cold', 'Waterproof jacket', 'Sun hat, sunglasses and sunscreen', 'Headtorch for the early summit start', 'Passport (needed at the refuge)'],
  winter: ['Insulated winter boots compatible with crampons', 'Down jacket, warm gloves and a hat', 'Thermal base layers', 'Sunglasses or goggles (snow glare)', 'We provide crampons and an ice axe – tell us your shoe size'],
  sahara: ['Light, long clothing against sun and sand', 'A scarf or chèche for the wind (we show you how to tie it)', 'Warm layer for the desert night', 'Closed shoes or sandals for the dunes', 'Sunglasses, sunscreen and lip balm', 'Power bank – the camp has limited charging'],
};
function packFor(tour, b, s) {
  const winter = require('./pricing').seasonFor(b.start_date, s) === 'winter';
  if (tour.category === 'sahara') return { items: PACK.sahara, guide: '/blog/what-to-wear-in-the-sahara-desert' };
  if (/winter/.test(tour.slug || '') || (winter && tour.category === 'trek')) return { items: [...PACK.trek.filter((_, i) => i !== 0), ...PACK.winter], guide: '/blog/toubkal-in-winter' };
  if (tour.category === 'combo') return { items: [...PACK.trek, ...PACK.sahara.slice(0, 3)], guide: '/blog/toubkal-packing-list' };
  return { items: PACK.trek, guide: '/blog/toubkal-packing-list' };
}

function nextTripCard(c, tour) {
  const slug = tour.category === 'sahara' ? 'toubkal-trek-3-days' : tour.category === 'trek' ? 'marrakech-merzouga-desert-3-days' : 'atlas-berber-villages-trek-3-days';
  const t = translate.localize('tour', parseTour(db.prepare('SELECT * FROM tours WHERE slug = ? AND published = 1').get(slug)), c.lang);
  if (!t) return '';
  const img = /^https?:/.test(t.image || '') ? t.image : c.base + (t.image || '');
  return E.heading(c.T('Your next adventure')) + E.image(img, t.title, c.url('/tours/' + t.slug)) +
    E.text(`<b>${c.esc(t.title)}</b><br><span class="muted">${c.esc(c.T('From {0} pp.').replace('{0}', c.money(t.price_eur)))}</span>`) +
    E.button(c.T('See this trip'), c.url('/tours/' + t.slug));
}

// Drop a lead-in like "Sure, here is the email:" and surrounding quotes or markdown the model sometimes adds.
function cleanAi(t) {
  let x = String(t || '').trim().replace(/\*\*/g, '');
  const first = x.split('\n')[0];
  if (first.length < 90 && /[:：]\s*$/.test(first) && x.includes('\n')) x = x.slice(first.length).trim();
  x = x.replace(/^(?:[^.!?\n]{0,60}?(?:here(?:'s| is)|voici|hier ist|hier is|aquí tienes|gerne)[^:\n]{0,40}:)\s*/i, '');
  return x.replace(/^["“„«]\s*|\s*["”«»]$/g, '').trim();
}

async function aiTip(b, tour, lang) {
  const ai = require('./ai');
  if (!ai.aiAvailable()) return '';
  const prompt = `In ${ai.LANG_NAMES[lang] || 'English'}, write 2 short sentences of practical advice from a local Amazigh guide for a guest starting "${tour.title}" on ${b.start_date} with ${b.people} traveller(s): weather to expect in that month and one tip that matters for this trip. Plain text, no greeting, no prices.`;
  try { return cleanAi(await ai.complete([{ role: 'user', content: prompt + ' Output only those two sentences.' }], { temperature: 0.6, max_tokens: 160, timeoutMs: 20000 })); } catch { return ''; }
}

async function aiFollowup(conv, lang, tours) {
  const ai = require('./ai');
  if (!ai.aiAvailable()) return '';
  const lead = ai.leadOf(conv);
  const msgs = db.prepare("SELECT role, content FROM messages WHERE conversation_id = ? AND role IN ('user','assistant') ORDER BY id DESC LIMIT 12").all(conv.id).reverse();
  const transcript = msgs.map(m => `${m.role === 'user' ? 'Guest' : 'Amnay'}: ${m.content.slice(0, 400)}`).join('\n');
  const s = getSettings();
  const people = parseInt(lead.people, 10);
  const quotes = people > 0 ? tours.map(t => { const q = pricing.quote(t, people, /^\d{4}-\d{2}-\d{2}$/.test(lead.start_date || '') ? lead.start_date : new Date().toISOString().slice(0, 10), s); return `${t.title}: €${q.unit} per person, €${q.total} in total for ${people}`; }).join('; ') : '';
  const prompt = `You are Amnay, the travel advisor of Toubkal Leaders (licensed Amazigh guides from Imlil, Morocco). A visitor chatted with you yesterday but has not booked yet. Write the body of a short, warm follow-up email in ${ai.LANG_NAMES[lang] || 'English'}: 3–5 sentences, plain text, no greeting line and no sign-off.
Goal: help them decide and book, like a trusted local friend, not a pushy salesperson. Answer anything left open or any doubt they had, say in one line why ${tours.map(t => `"${t.title}"`).join(' or ')} suits them, and end with one easy next step (reply to this email, message us on WhatsApp, or book on the tour page; a ${s.deposit_percent || 30}% deposit secures the dates).
${lead.summary ? `What we know: ${lead.summary}` : ''}${lead.objections && lead.objections.length ? ` Their doubts: ${lead.objections.join(', ')}.` : ''}${quotes ? `\nExact prices you may quote: ${quotes}.` : ''}
Do not invent prices, discounts, availability or deadlines.${s.ai_sales_goals ? `\nTrue current offers you may mention if relevant: ${s.ai_sales_goals}` : ''}

Conversation:
${transcript}`;
  try { return cleanAi(await ai.complete([{ role: 'user', content: prompt + '\n\nOutput only the body text itself, with nothing before or after it.' }], { temperature: 0.6, max_tokens: 380, timeoutMs: 30000 })); } catch { return ''; }
}

/** Returns { to, subject, html } or { skip: 'reason' }. */
async function build(job) {
  const s = getSettings();
  const c = ctx(job.lang, s);
  const { T, esc } = c;
  const kind = job.kind;
  const p = html => E.text(html);

  if (job.booking_id) {
    const b = job._booking || db.prepare('SELECT * FROM bookings WHERE id = ?').get(job.booking_id);
    if (!b) return { skip: 'booking deleted' };
    const tour = tourFor(b, c.lang);
    const hello = p(`Azul ${esc(firstName(b.name))}!`);
    const balance = c.money(b.total_eur - b.deposit_eur);

    if (kind === 'deposit_reminder') {
      if (b.status !== 'awaiting_deposit') return { skip: 'deposit already received' };
      if (!s.iban) return { skip: 'no IBAN set in Admin' };
      return {
        to: b.email, subject: T('Reminder: your deposit for {tour} ({ref})', { tour: tour.title, ref: b.ref }),
        preheader: T('Your place is reserved – here are the bank details again.'),
        body: hello + p(esc(T('Just a friendly reminder: we have not received the deposit for your booking yet. Your place stays reserved while we wait for it.'))) +
          E.rows([[esc(T('Tour')), esc(tour.title)], [esc(T('Start date')), esc(c.date(b.start_date))], [esc(T('Travellers')), esc(b.people)]]) +
          E.heading(T('Deposit — bank transfer details')) + bankRows(c, s, b) +
          p(`<span class="muted">${esc(T('Already paid? Thank you! Please reply to this email with your transfer receipt so we can confirm your trip straight away.'))}</span>`) +
          E.button(T('View my booking'), bookingLink(c, b)) + signoff(c, s),
      };
    }
    if (kind === 'deposit_overdue') {
      if (b.status !== 'awaiting_deposit') return { skip: 'deposit already received' };
      const ac = ctx('en', s);
      return {
        to: s.admin_notify_email || s.email, subject: `Deposit still missing: ${b.ref} – ${b.name} – ${b.tour_title}`,
        body: p(`The deposit for <b>${esc(b.ref)}</b> has not been marked as received.`) +
          E.rows([['Guest', `${esc(b.name)} · ${esc(b.email)} · ${esc(b.phone || '')}`], ['Trip', `${esc(b.tour_title)} – ${esc(b.start_date)} – ${b.people} p.`], ['Deposit', ac.money(b.deposit_eur)], ['Booked on', esc(String(b.created_at).slice(0, 10))]]) +
          p('Call or WhatsApp the guest, or update the booking in the admin. A reminder was already sent to the guest.') +
          E.button('Open the booking', `${ac.base}/admin/bookings/${b.id}`),
      };
    }
    if (kind === 'deposit_received') {
      return {
        to: b.email, subject: T('Your trip is confirmed – {tour} ({ref})', { tour: tour.title, ref: b.ref }),
        preheader: T('We have received your deposit. See you soon!'),
        body: hello + p(T('We have received your deposit of {amount}. Your trip is {b1}confirmed{b0}!', { amount: c.money(b.deposit_eur), b1: '<b>', b0: '</b>' })) +
          E.rows([[esc(T('Booking reference')), esc(b.ref)], [esc(T('Tour')), esc(tour.title)], [esc(T('Start date')), esc(c.date(b.start_date))], [esc(T('Travellers')), esc(b.people)], [esc(T('Balance (paid on arrival)')), balance]]) +
          E.heading(T('What happens next')) +
          E.list([esc(T('{days} days before departure we send you your pre-departure guide: packing list, meeting point and your guide’s contact.', { days: delayOf(s, 'pre_departure') })),
            esc(T('The balance is paid in cash (euros or dirhams) when you arrive.')),
            esc(s.phone ? T('Questions? Just reply to this email or message us on WhatsApp at {phone}.', { phone: s.phone }) : T('Questions? Just reply to this email.'))]) +
          E.button(T('View my booking'), bookingLink(c, b)) + signoff(c, s),
      };
    }
    if (kind === 'pre_departure') {
      if (!['deposit_received', 'confirmed'].includes(b.status)) return { skip: 'booking not confirmed' };
      const pack = packFor(tour, b, s);
      const days = Math.max(0, Math.round((dayAt(b.start_date, 9) - now()) / 864e5));
      const tip = await aiTip(b, tour, c.lang);
      return {
        to: b.email, subject: T('{n} days to go: your pre-departure guide for {tour}', { n: days, tour: tour.title }),
        preheader: T('Meeting point, packing list and everything you need to know.'),
        body: hello + p(esc(T('Your adventure is getting close! Here is everything you need to prepare.'))) +
          (tip ? E.note(esc(tip)) : '') +
          E.heading(T('Meeting point')) + p(`<b>${esc(tour.start_point || 'Marrakech')}</b><br>${esc(T('We pick you up at your hotel or riad in Marrakech. If you have not told us its name yet, just reply to this email.'))}`) +
          ((tour.included || []).length ? E.heading(T('What’s included')) + E.list(tour.included.map(esc)) : '') +
          E.heading(T('What to pack')) + E.list(pack.items.map(i => esc(T(i)))) + E.button(T('Read our full packing guide'), c.url(pack.guide)) +
          (tour.category !== 'sahara' ? E.heading(T('Good to know')) + p(T('Toubkal is 4,167 m high: walk slowly, drink 3–4 litres a day and tell your guide if you feel unwell. {link}', { link: `<a href="${c.url('/blog/altitude-sickness-on-toubkal')}">${esc(T('How to avoid altitude sickness'))}</a>` })) : '') +
          p(esc(T('Please bring the balance of {amount} in cash (euros or dirhams).', { amount: balance }))) + signoff(c, s),
      };
    }
    if (kind === 'final_reminder') {
      if (!['deposit_received', 'confirmed'].includes(b.status)) return { skip: 'booking not confirmed' };
      return {
        to: b.email, subject: T('See you soon! Your {tour} starts on {date}', { tour: tour.title, date: c.date(b.start_date) }),
        preheader: T('Your contacts for the day of departure.'),
        body: hello + p(esc(T('Your trip starts very soon and our team is getting ready to welcome you.'))) +
          E.rows([[esc(T('Start date')), esc(c.date(b.start_date))], [esc(T('Meeting point')), esc(tour.start_point || 'Marrakech')], s.phone && [esc(T('Phone / WhatsApp')), esc(s.phone)], [esc(T('Balance (paid on arrival)')), balance]]) +
          E.list([esc(T('Bring your passport.')), esc(T('Check the packing list in our previous email.')), esc(T('Running late or plans changed? Message us on WhatsApp.'))]) +
          (c.wa ? E.button(T('Message us on WhatsApp'), `https://wa.me/${c.wa}`) : '') + signoff(c, s),
      };
    }
    if (kind === 'review_request') {
      if (optedOut(b.email)) return { skip: 'unsubscribed' };
      if (b.status === 'cancelled') return { skip: 'booking cancelled' };
      const btns = [s.review_url_google && E.button(T('Review us on Google'), s.review_url_google), s.tripadvisor && E.button(T('Review us on TripAdvisor'), s.tripadvisor)].filter(Boolean).join('');
      return {
        to: b.email, subject: T('Tanmirt, {name}! How was your trip?', { name: firstName(b.name) }), marketing: true,
        preheader: T('Thank you for travelling with us.'),
        body: hello + p(esc(T('Thank you for travelling with us on {tour}. We hope the mountains, the desert and our tea stay with you for a long time.', { tour: tour.title }))) +
          p(esc(T('Your review helps other travellers find honest local guides – and it means the world to our team in Imlil.'))) +
          (btns || p(esc(T('Just reply to this email and tell us how it was – we read every message.')))) +
          (s.returning_offer ? E.note(esc(s.returning_offer)) : '') + nextTripCard(c, tour) + signoff(c, s),
      };
    }
  }

  if (job.conversation_id) {
    const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(job.conversation_id);
    if (!conv) return { skip: 'conversation deleted' };
    const hello = p(`Azul${conv.name ? ' ' + esc(firstName(conv.name)) : ''}!`);
    if (kind === 'chat_details') {
      let lead = {}; try { lead = JSON.parse(conv.lead || '{}') || {}; } catch {}
      const raw = db.prepare('SELECT * FROM tours WHERE published = 1 AND slug = ?').get((lead.tours || [])[0] || '');
      if (!raw) return { skip: 'no tour chosen yet' };
      const tour = translate.localize('tour', parseTour(raw), c.lang);
      const people = parseInt(lead.people, 10);
      const date = /^\d{4}-\d{2}-\d{2}$/.test(lead.start_date || '') ? lead.start_date : null;
      const q = people > 0 ? pricing.quote(tour, people, date || sql(now()).slice(0, 10), s) : null;
      const days = (Array.isArray(tour.itinerary) ? tour.itinerary : []).map((d, i) => `<b>${esc(T('Day {n}', { n: d.day || i + 1 }))}: ${esc(d.title || '')}</b>${d.text || d.description ? '<br>' + esc(d.text || d.description) : ''}`);
      const img = tour.image ? (tour.image.startsWith('http') ? tour.image : c.base + tour.image) : null;
      return {
        to: conv.email, subject: T('Your trip details: {tour}', { tour: tour.title }),
        preheader: T('Itinerary, what is included and the price for your group.'),
        body: hello + p(esc(T('As promised in our chat, here are the details of {tour}.', { tour: tour.title }))) +
          (img ? E.image(img, tour.title, c.url('/tours/' + tour.slug)) : '') +
          E.rows([[esc(T('Duration')), esc(T('{n} days', { n: tour.duration_days }))], [esc(T('Difficulty')), esc(tour.difficulty || '')],
            q ? [esc(T('Price for your group')), `${c.money(q.unit)} ${esc(T('per person'))} · <b>${c.money(q.total)}</b> ${esc(T('for {n} travellers', { n: people }))}`] : [esc(T('Price')), esc(T('From {0} pp.').replace('{0}', c.money(tour.price_eur)))],
            date && [esc(T('Your dates')), esc(c.date(date))]].filter(Boolean)) +
          (days.length ? E.heading(T('Itinerary')) + E.list(days) : '') +
          ((tour.included || []).length ? E.heading(T('What’s included')) + E.list(tour.included.map(esc)) : '') +
          p(esc(T('To book, fill in the short form on the tour page: no payment online. You then receive our bank details to pay a {pct}% deposit, and the rest is paid on arrival.', { pct: s.deposit_percent || 30 }))) +
          E.button(T('Book this trip'), c.url('/tours/' + tour.slug) + '#book') +
          (c.wa ? p(`<a href="https://wa.me/${c.wa}">${esc(T('Questions? Message us on WhatsApp'))}</a>`) : '') + signoff(c, s),
      };
    }
    if (kind === 'guide') {
      const { GUIDES } = require('./guides');
      let lead = {}; try { lead = JSON.parse(conv.lead || '{}') || {}; } catch {}
      const g = GUIDES[lead.guide] || GUIDES.toubkal;
      const pdf = path.join(__dirname, '..', 'public', 'guides', `${g.pdf}-${c.lang}.pdf`);
      const tours = g.tours.map(sl => db.prepare('SELECT * FROM tours WHERE slug = ? AND published = 1').get(sl)).filter(Boolean).map(parseTour).map(t => translate.localize('tour', t, c.lang)).slice(0, 3);
      return {
        to: conv.email, subject: T('Your free guide: {0}', { 0: T(g.title) }), marketing: true,
        preheader: T(g.subtitle),
        attachments: fs.existsSync(pdf) ? [{ filename: `${T(g.title)}.pdf`.replace(/[\\/:*?"<>|]/g, ''), path: pdf }] : undefined,
        body: hello + p(esc(T('Here is your free guide, as promised. You will find the PDF attached to this email, and you can also read it online:'))) +
          E.button(T('Read the guide'), c.url('/guides/' + g.slug)) +
          E.heading(T('Trips that go with it')) +
          tours.map(t => E.text(`<a href="${c.url('/tours/' + t.slug)}"><b>${esc(t.title)}</b></a><br><span class="muted">${esc(T('From {0} pp.').replace('{0}', c.money(t.price_eur)))}</span>`)).join('') +
          p(esc(T('Any question about your trip? Simply reply to this email: our guides and Amnay, our AI assistant, answer you.'))) +
          (c.wa ? E.button(T('Message us on WhatsApp'), `https://wa.me/${c.wa}`) : '') + signoff(c, s),
      };
    }
    if (kind === 'contact_autoreply') {
      return {
        to: conv.email, subject: T('We have received your message'),
        preheader: T('We will answer within 24 hours.'),
        body: hello + p(esc(T('Thank you for writing to us. A member of our team will answer within 24 hours, usually much sooner.'))) +
          E.heading(T('In the meantime')) +
          E.list([`<a href="${c.url('/tours')}">${esc(T('All our treks and Sahara tours, with prices'))}</a>`, `<a href="${c.url('/blog')}">${esc(T('Our travel guides: seasons, packing, difficulty'))}</a>`]) +
          (c.wa ? E.button(T('Message us on WhatsApp'), `https://wa.me/${c.wa}`) : '') + signoff(c, s),
      };
    }
    if (kind === 'chat_followup') {
      if (optedOut(conv.email)) return { skip: 'unsubscribed' };
      if (db.prepare('SELECT 1 FROM bookings WHERE lower(email) = lower(?) OR conversation_id = ?').get(conv.email, conv.id)) return { skip: 'already booked' };
      const last = db.prepare("SELECT role FROM messages WHERE conversation_id = ? AND role IN ('user','admin') ORDER BY id DESC LIMIT 1").get(conv.id);
      if (last && last.role === 'admin') return { skip: 'you already replied' };
      if (db.prepare("SELECT COUNT(*) n FROM messages WHERE conversation_id = ? AND role = 'user'").get(conv.id).n < 1) return { skip: 'no question asked' };
      const text = db.prepare("SELECT group_concat(content, ' ') t FROM messages WHERE conversation_id = ?").get(conv.id).t || '';
      const all = db.prepare('SELECT * FROM tours WHERE published = 1 ORDER BY featured DESC, sort').all().map(parseTour);
      const leadTours = (require('./ai').leadOf(conv).tours || []);
      let picks = all.filter(t => leadTours.includes(t.slug));
      if (!picks.length) picks = all.filter(t => text.includes('/tours/' + t.slug) || text.toLowerCase().includes(t.title.toLowerCase()));
      if (!picks.length) picks = all.filter(t => (/sahara|desert|dune|camel|désert|wüste|woestijn|desierto/i.test(text) ? t.category === 'sahara' : t.category === 'trek'));
      picks = picks.slice(0, 2).map(t => translate.localize('tour', t, c.lang));
      const ai = await aiFollowup(conv, c.lang, picks);
      return {
        to: conv.email, subject: T('Following up on your chat with Amnay'), marketing: true,
        preheader: T('A few ideas for your trip to Morocco.'),
        body: hello + p(esc(ai || T('Thank you for chatting with us yesterday. If you are still planning your trip, here are journeys that could suit you – and we are happy to adapt any of them.'))) +
          picks.map(t => {
            const L = require('./ai').leadOf(conv), n = parseInt(L.people, 10);
            const q = n > 0 ? pricing.quote(t, n, /^\d{4}-\d{2}-\d{2}$/.test(L.start_date || '') ? L.start_date : sql(now()).slice(0, 10), s) : null;
            const price = q ? `${c.money(q.unit)} ${esc(T('per person'))} · ${c.money(q.total)} ${esc(T('for {n} travellers', { n }))}` : esc(T('From {0} pp.').replace('{0}', c.money(t.price_eur)));
            return E.text(`<a href="${c.url('/tours/' + t.slug)}"><b>${esc(t.title)}</b></a><br><span class="muted">${price}</span>`);
          }).join('') +
          E.button(T('Ask us anything'), c.wa ? `https://wa.me/${c.wa}` : c.url('/contact')) + signoff(c, s),
      };
    }
  }
  return { skip: 'unknown email type' };
}

async function render(job) {
  const out = await build(job);
  if (out.skip) return out;
  const s = getSettings();
  const c = ctx(job.lang, s);
  const footerNote = out.marketing
    ? `<a href="${c.url('/email/unsubscribe')}?e=${encodeURIComponent(out.to)}&t=${unsubToken(out.to)}" style="color:#b9a789">${c.esc(c.T('Unsubscribe from these emails'))}</a>`
    : '';
  const html = E.layout({ s, lang: c.lang, T: c.T, preheader: out.preheader, body: out.body, footerNote });
  return { ...out, html };
}

// ------------------------------------------------------------------ sending
let running = false;
async function runDue({ limit = 20 } = {}) {
  if (running) return { busy: true };
  running = true;
  const done = { sent: 0, skipped: 0, failed: 0 };
  try {
    const due = db.prepare("SELECT * FROM email_jobs WHERE status = 'scheduled' AND send_at <= ? ORDER BY send_at LIMIT ?").all(sql(now()), limit);
    for (const job of due) {
      if (getSettings()['auto_' + job.kind] === '0') { db.prepare("UPDATE email_jobs SET status = 'cancelled', error = 'automation turned off' WHERE id = ?").run(job.id); continue; }
      try {
        const out = await render(job);
        if (out.skip) { db.prepare("UPDATE email_jobs SET status = 'skipped', error = ? WHERE id = ?").run(out.skip, job.id); done.skipped++; continue; }
        await mailer.send({ to: out.to, subject: out.subject, html: out.html, attachments: out.attachments });
        db.prepare("UPDATE email_jobs SET status = 'sent', sent_at = datetime('now'), subject = ?, to_email = ?, error = NULL WHERE id = ?").run(out.subject, out.to, job.id);
        if (job.booking_id) { const b = db.prepare('SELECT conversation_id FROM bookings WHERE id = ?').get(job.booking_id); if (b && b.conversation_id) require('./chat').addMessage(b.conversation_id, 'system', `Automatic email sent: ${AUTOMATIONS[job.kind].label} (“${out.subject}”).`); }
        done.sent++;
      } catch (e) {
        const attempts = job.attempts + 1;
        db.prepare("UPDATE email_jobs SET attempts = ?, error = ?, status = ?, send_at = ? WHERE id = ?")
          .run(attempts, String(e.message).slice(0, 300), attempts >= 3 ? 'failed' : 'scheduled', sql(new Date(now().getTime() + 30 * 60e3)), job.id);
        done.failed++;
      }
    }
  } finally { running = false; }
  return done;
}

/** A sample email for the admin preview: uses the latest real booking/conversation when there is one. */
async function preview(kind, lang) {
  const job = { id: 0, kind, lang, attempts: 0 };
  if (['contact_autoreply', 'chat_followup', 'chat_details', 'guide'].includes(kind)) {
    const conv = db.prepare(`SELECT id FROM conversations WHERE email IS NOT NULL ${kind === 'chat_details' ? "AND lead LIKE '%\"tours\":[\"%'" : ''} ORDER BY id DESC LIMIT 1`).get();
    if (!conv) return { skip: 'No conversation with an email yet – the preview appears after the first chat or contact message.' };
    job.conversation_id = conv.id;
  } else {
    const b = db.prepare('SELECT id FROM bookings ORDER BY id DESC LIMIT 1').get();
    if (!b) return { skip: 'No booking yet – the preview appears after the first booking.' };
    job.booking_id = b.id;
  }
  // The preview builds against an in-memory copy of the booking in the state the email expects.
  if (job.booking_id) {
    const b = db.prepare('SELECT * FROM bookings WHERE id = ?').get(job.booking_id);
    job._booking = { ...b, status: ['deposit_reminder', 'deposit_overdue'].includes(kind) ? 'awaiting_deposit' : 'confirmed' };
  }
  if (kind === 'chat_followup') {
    const out = await build({ ...job }); if (!out.skip) return render(job);
    return { skip: 'Preview: the latest conversation would be skipped (' + out.skip + ').' };
  }
  return render(job);
}

function start() {
  try { syncAll(); } catch (e) { console.error('automation sync', e); }
  const tick = () => runDue().catch(e => console.error('automation', e));
  setTimeout(tick, 5000);
  setInterval(tick, 60e3).unref();
}

module.exports = { sendGuide, PACK, AUTOMATIONS, syncBooking, syncAll, onStatusChange, syncConversation, contactReceived, runDue, preview, start, optOut, unsubToken, cronKey, enabled, delayOf };
