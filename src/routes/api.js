// Public JSON API: live chat widget + AI trip planner.
const express = require('express');
const { db, parseTour } = require('../db');
const ai = require('../ai');
const mailer = require('../mailer');
const { createConversation, addMessage, byToken } = require('../chat');
const i18n = require('../i18n');
const translate = require('../translate');

const router = express.Router();

// Simple per-IP rate limiter to protect the DeepSeek budget.
const hits = new Map();
function limit(max, windowMs) {
  return (req, res, next) => {
    const key = req.ip + req.path;
    const now = Date.now();
    const arr = (hits.get(key) || []).filter(t => now - t < windowMs);
    if (arr.length >= max) return res.status(429).json({ error: 'Too many requests — please wait a moment.' });
    arr.push(now); hits.set(key, arr); next();
  };
}
setInterval(() => hits.clear(), 3600e3).unref();

function publicMessages(convId, after = 0) {
  return db.prepare("SELECT id, role, content, created_at FROM messages WHERE conversation_id = ? AND id > ? AND role != 'system' ORDER BY id")
    .all(convId, after);
}

// For an external scheduler (Hostinger cron job or a Cloudflare cron) in case the app sleeps between visits.
router.get('/cron', async (req, res) => {
  const automation = require('../automation');
  if (String(req.query.key || '') !== automation.cronKey()) return res.status(403).json({ error: 'bad key' });
  res.json(await automation.runDue({ limit: 50 }));
});

router.post('/chat/start', limit(10, 3600e3), (req, res) => {
  const existing = byToken(req.body.token);
  if (existing) return res.json({ token: existing.token, messages: publicMessages(existing.id), mode: existing.mode });
  const lang = i18n.CODES.includes(req.body.lang) ? req.body.lang : 'en';
  const conv = createConversation({ name: String(req.body.name || '').slice(0, 120), email: String(req.body.email || '').slice(0, 160) });
  db.prepare('UPDATE conversations SET lang = ? WHERE id = ?').run(lang, conv.id);
  const welcome = i18n.t(lang, 'Azul! ⵣ I\'m Amnay, the Toubkal Leaders assistant. Ask me anything about climbing Toubkal, Atlas treks or Sahara tours — prices, seasons, what to pack. A human guide can also join the chat anytime.');
  addMessage(conv.id, 'assistant', welcome);
  db.prepare('UPDATE conversations SET unread = 0 WHERE id = ?').run(conv.id);
  res.json({ token: conv.token, messages: publicMessages(conv.id), mode: 'ai' });
});

router.post('/chat/message', limit(30, 600e3), async (req, res) => {
  const conv = byToken(req.body.token);
  if (!conv) return res.status(404).json({ error: 'Conversation not found' });
  const content = String(req.body.content || '').trim().slice(0, 2000);
  if (!content) return res.status(400).json({ error: 'Empty message' });
  if (req.body.email && !conv.email) {
    db.prepare('UPDATE conversations SET email = ?, name = COALESCE(name, ?) WHERE id = ?')
      .run(String(req.body.email).slice(0, 160), String(req.body.name || '').slice(0, 120) || null, conv.id);
  }
  addMessage(conv.id, 'user', content);
  const lang = i18n.CODES.includes(req.body.lang) ? req.body.lang : (conv.lang || 'en');
  require('../automation').syncConversation(conv.id);
  // Waiting for the team: Amnay steps in if nobody answers in time (Settings → Automatic replies).
  if (conv.mode === 'human') db.prepare('UPDATE conversations SET waiting_since = COALESCE(waiting_since, CURRENT_TIMESTAMP) WHERE id = ?').run(conv.id);

  const wantsHuman = /\b(human|real person|agent|operator|speak to (someone|a person)|vraie personne|un humain|parler à quelqu|echte persoon|een mens|echten menschen|einem menschen|persona real|un humano|hablar con alguien)\b/i.test(content);
  if (conv.mode === 'ai' && !wantsHuman && ai.aiAvailable()) {
    // First mention of a group size or dates: update the profile first so Amnay can quote the exact price.
    const L = ai.leadOf(conv);
    if ((!L.people || (!L.start_date && !L.travel_month)) && /\d|\b(solo|alone|couple|two|three|four|five|six|seul|deux|trois|quatre|cinq|zwei|drei|vier|fünf|twee|drie|vijf|dos|tres|cuatro|cinco|january|february|march|april|may|june|july|august|september|october|november|december|janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre|januar|februar|märz|juni|juli|oktober|dezember|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|maart|mei|augustus)\b/i.test(content)) {
      await Promise.race([ai.updateLead(conv.id).catch(() => null), new Promise(r => setTimeout(r, 8000))]);
    }
    try {
      const { text, handoff } = await ai.chatReply(conv.id, { page: String(req.body.page || '').slice(0, 200), lang: i18n.CODES.includes(req.body.lang) ? req.body.lang : (conv.lang || 'en') });
      addMessage(conv.id, 'assistant', text);
      if (handoff) {
        db.prepare("UPDATE conversations SET mode = 'human', waiting_since = CURRENT_TIMESTAMP WHERE id = ?").run(conv.id);
        mailer.notifyAdmin('A chat guest needs a human reply', `<p>Conversation #${conv.id} was handed over by the AI assistant. Open Admin → Inbox.</p>`).catch(() => {});
      } else {
        db.prepare('UPDATE conversations SET unread = 0 WHERE id = ? AND unread > 0 AND mode = ?').run(conv.id, 'ai');
      }
    } catch (e) {
      console.error('chat AI error:', e.message);
      addMessage(conv.id, 'assistant', i18n.t(lang, 'Thanks for your message! Our team has been notified and will reply here shortly. You can also reach us on WhatsApp.'));
      db.prepare("UPDATE conversations SET mode = 'human', waiting_since = CURRENT_TIMESTAMP WHERE id = ?").run(conv.id);
    }
  } else if (conv.mode === 'ai') {
    db.prepare("UPDATE conversations SET mode = 'human', waiting_since = CURRENT_TIMESTAMP WHERE id = ?").run(conv.id);
    addMessage(conv.id, 'assistant', i18n.t(lang, 'Of course — a member of our team will reply here as soon as possible (usually within a few hours). Leave your email so we can also answer you there.'));
    mailer.notifyAdmin('A chat guest is waiting for a reply', `<p>Conversation #${conv.id}: “${mailer.esc(content)}”</p>`).catch(() => {});
  }
  // Keep the sales profile up to date in the background (does not slow the reply).
  if (ai.aiAvailable()) {
    ai.updateLead(conv.id).then(() => require('../automation').syncConversation(conv.id))
      .catch(e => console.warn('lead update skipped:', e.message));
  }
  const after = parseInt(req.body.after, 10) || 0;
  const fresh = db.prepare('SELECT mode FROM conversations WHERE id = ?').get(conv.id);
  res.json({ messages: publicMessages(conv.id, after), mode: fresh.mode });
});

// Free guide requested from the welcome message: create the lead, email the guide, continue in the chat.
router.post('/lead', limit(8, 600e3), (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase().slice(0, 160);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return res.status(400).json({ error: 'email' });
  const lang = i18n.CODES.includes(req.body.lang) ? req.body.lang : 'en';
  const { GUIDES, guideFor } = require('../guides');
  const g = GUIDES[req.body.guide] || guideFor(String(req.body.page || ''));
  let conv = req.body.token ? byToken(String(req.body.token)) : null;
  if (!conv) { const c = createConversation({ email, channel: 'chat' }); conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(c.id); }
  let lead = {}; try { lead = JSON.parse(conv.lead || '{}') || {}; } catch {}
  Object.assign(lead, { guide: g.slug, source: lead.source || 'free guide', interests: [...new Set([...(lead.interests || []), g.slug === 'sahara' ? 'Sahara' : 'Toubkal'])] });
  if (!lead.summary) lead.summary = `Asked for the free ${g.short} from ${String(req.body.page || '/').slice(0, 80)}.`;
  if (!lead.next_step) lead.next_step = 'Wait for their answer in the chat; the follow-up email goes out tomorrow.';
  db.prepare(`UPDATE conversations SET email = ?, lang = ?, lead = ?, lead_score = MAX(COALESCE(lead_score, 0), 35), lead_stage = COALESCE(lead_stage, 'interested') WHERE id = ?`)
    .run(email, lang, JSON.stringify(lead), conv.id);
  const T = x => i18n.t(lang, x);
  const sahara = g.slug === 'sahara';
  if (!db.prepare('SELECT 1 FROM messages WHERE conversation_id = ?').get(conv.id)) {
    addMessage(conv.id, 'assistant', sahara ? T('Azul! 👋 I am Amnay, the AI guide of Toubkal Leaders. Dreaming of the Sahara? I can email you our free Sahara Desert Guide: which desert to choose, how many days, the best months and what to pack.')
      : T('Azul! 👋 I am Amnay, the AI guide of Toubkal Leaders. Planning to climb Toubkal? I can email you our free Toubkal Climbing Guide: the best season, 2 or 3 days, altitude tips and the full packing list.'));
  }
  addMessage(conv.id, 'user', `${T('Please send me the free guide.')} (${email})`);
  addMessage(conv.id, 'assistant', sahara ? T('Done! Your Sahara Desert Guide is on its way to your inbox (check your spam folder too). To help you plan: when would you like to go, and how many days do you have?')
    : T('Done! Your Toubkal Climbing Guide is on its way to your inbox (check your spam folder too). To help you plan: when would you like to climb, and how many of you are coming?'));
  db.prepare('UPDATE conversations SET unread = 0 WHERE id = ?').run(conv.id);
  const automation = require('../automation');
  automation.sendGuide(conv.id);
  automation.syncConversation(conv.id);
  mailer.notifyAdmin(`New lead: ${email} asked for the ${g.short}`, `<p>${mailer.esc(email)} asked for the free ${mailer.esc(g.title)} (${mailer.esc(lang.toUpperCase())}, page ${mailer.esc(String(req.body.page || '/'))}). The guide was emailed and the conversation is in Admin → Inbox.</p>`).catch(() => {});
  res.json({ ok: true, token: conv.token, messages: publicMessages(conv.id, 0) });
});

router.get('/chat/poll', limit(240, 600e3), (req, res) => {
  const conv = byToken(req.query.token);
  if (!conv) return res.status(404).json({ error: 'not found' });
  res.json({ messages: publicMessages(conv.id, parseInt(req.query.after, 10) || 0), mode: conv.mode });
});

router.post('/plan', limit(12, 3600e3), async (req, res) => {
  const input = {
    days: String(req.body.days || '').slice(0, 10), month: String(req.body.month || '').slice(0, 20),
    interests: String(req.body.interests || '').slice(0, 300), level: String(req.body.level || '').slice(0, 30),
    people: String(req.body.people || '').slice(0, 10),
    lang: i18n.CODES.includes(req.body.lang) ? req.body.lang : 'en',
  };
  let plan;
  try { plan = ai.aiAvailable() ? await ai.planTrip(input) : ai.planTripFallback(input); }
  catch (e) { console.warn('planner fallback:', e.message); plan = ai.planTripFallback(input); }
  const picks = (plan.picks || []).map(p => {
    const t = translate.localize('tour', parseTour(db.prepare('SELECT * FROM tours WHERE slug = ? AND published = 1').get(p.slug)), input.lang);
    return t && { slug: t.slug, url: i18n.prefixPath(input.lang, '/tours/' + t.slug), title: t.title, image: t.image, price: t.price_eur, days: t.duration_days, difficulty: t.difficulty, why: p.why };
  }).filter(Boolean);
  res.json({ intro: plan.intro, picks, tips: (plan.tips || []).slice(0, 4), ai: ai.aiAvailable() });
});

module.exports = router;
