// AI layer: DeepSeek or Google Gemini, both through their OpenAI-compatible
// chat API. The provider chosen in Admin → Settings → AI is used first; if it
// fails and the other one has a key, that one answers instead. Every feature
// also has a non-AI fallback so the site keeps working without any key.
const { db, getSettings, setSetting, parseTour } = require('./db');
const pricing = require('./pricing');

const PROVIDERS = {
  deepseek: { label: 'DeepSeek', base: 'https://api.deepseek.com', defaultModel: 'deepseek-chat' },
  gemini: { label: 'Google Gemini', base: 'https://generativelanguage.googleapis.com/v1beta/openai', defaultModel: '' },
};

function providerConfig(name, s) {
  if (name === 'gemini') return {
    name, label: PROVIDERS.gemini.label, base: PROVIDERS.gemini.base,
    key: process.env.GEMINI_API_KEY || s.gemini_api_key || '',
    model: s.gemini_model || s.gemini_model_auto || '',
  };
  return {
    name: 'deepseek', label: PROVIDERS.deepseek.label,
    base: (s.deepseek_base_url || PROVIDERS.deepseek.base).replace(/\/$/, ''),
    key: process.env.DEEPSEEK_API_KEY || s.deepseek_api_key || '',
    model: s.deepseek_model || PROVIDERS.deepseek.defaultModel,
  };
}

function aiConfig() {
  const s = getSettings();
  const ds = providerConfig('deepseek', s), gm = providerConfig('gemini', s);
  let primary = s.ai_provider === 'gemini' ? gm : s.ai_provider === 'deepseek' ? ds : (ds.key ? ds : gm);
  if (!primary.key) primary = primary === ds ? gm : ds;          // chosen one has no key: use the other
  const backup = primary === ds ? gm : ds;
  return {
    primary, backup: s.ai_fallback !== '0' && backup.key ? backup : null,
    key: primary.key, model: primary.model, enabled: s.ai_enabled !== '0', s,
  };
}
function aiAvailable() { const c = aiConfig(); return !!(c.key && c.enabled); }

// Gemini model names change often: when none is chosen, pick the newest general "flash" model the key can use.
async function listModels(name) {
  const p = providerConfig(name, getSettings());
  if (!p.key) throw new Error(`${p.label} API key is not set.`);
  const res = await fetch(`${p.base}/models`, { headers: { Authorization: `Bearer ${p.key}` }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`${p.label} error ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  return (data.data || []).map(m => String(m.id || '').replace(/^models\//, '')).filter(Boolean);
}
// Order of preference: fast "Flash-Lite" first (chat needs quick answers), then Flash, then Pro;
// Google's "-latest" aliases first because they keep working when versions are retired.
function rankGeminiModels(ids) {
  const ok = ids.filter(id => /^gemini-/.test(id) && !/(image|tts|audio|live|embedding|vision|exp|preview|thinking|computer|robotics|nano|veo|imagen|aqa|learnlm|customtools)/.test(id));
  const ver = id => /latest/.test(id) ? 99 : parseFloat((id.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || 0);
  const tier = id => /flash-lite/.test(id) ? 3 : /flash/.test(id) ? 2 : /pro/.test(id) ? 1 : 0;
  return ok.sort((a, b) => tier(b) - tier(a) || ver(b) - ver(a));
}
function pickGeminiModel(ids) { return rankGeminiModels(ids)[0] || ''; }
async function geminiModels(p) {
  if (p.model) return [p.model];
  const s = getSettings();
  let list = []; try { list = JSON.parse(s.gemini_models_auto || '[]'); } catch {}
  if (!list.length) {
    list = rankGeminiModels(await listModels('gemini')).slice(0, 4);
    if (!list.length) throw new Error('No usable Gemini model found for this key.');
    setSetting('gemini_models_auto', JSON.stringify(list));
    setSetting('gemini_model_auto', list[0]);
  }
  return list;
}
async function geminiModel(p) { return (await geminiModels(p))[0]; }

async function callModel(p, model, messages, { temperature, max_tokens, json, timeoutMs }) {
  const body = { model, messages, temperature, max_tokens };
  if (p.name === 'gemini') {
    // Gemini models "think" before answering, and that counts against max_tokens: keep it short and leave room.
    body.reasoning_effort = 'low';
    body.max_tokens = max_tokens + 2048;
  } else if (json) body.response_format = { type: 'json_object' };
  const res = await fetch(`${p.base}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${p.key}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const t = await res.text();
    const err = new Error(`${p.label} API error ${res.status}: ${t.slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }
  const data = await res.json();
  const text = (data.choices?.[0]?.message?.content || '').trim();
  if (!text) throw new Error(`${p.label} returned an empty answer.`);
  return text;
}
async function callProvider(p, messages, opts) {
  if (p.name !== 'gemini') return callModel(p, p.model, messages, opts);
  const models = await geminiModels(p);
  let last;
  for (const [i, m] of models.entries()) {
    try { return await callModel(p, m, messages, { ...opts, timeoutMs: i === 0 ? opts.timeoutMs : Math.min(opts.timeoutMs, 30000) }); }
    catch (e) {
      last = e;
      // Busy, retired or slow model: try the next one. Wrong key or bad request: stop.
      if (!(e.status === 503 || e.status === 429 || e.status === 404 || e.status >= 500 || e.name === 'TimeoutError' || /empty answer/.test(e.message))) throw e;
      if (e.status === 404 && !p.model) setSetting('gemini_models_auto', '');   // list is stale: rebuild next time
    }
  }
  throw last;
}

let lastProvider = null;
async function complete(messages, { temperature = 0.7, max_tokens = 900, json = false, timeoutMs = 45000 } = {}) {
  const c = aiConfig();
  if (!c.key) throw new Error('No AI key is set (Admin → Settings → AI: DeepSeek or Gemini).');
  const opts = { temperature, max_tokens, json, timeoutMs };
  try {
    const out = await callProvider(c.primary, messages, opts);
    lastProvider = c.primary.label;
    return out;
  } catch (e) {
    if (!c.backup) throw e;
    console.warn(`AI: ${e.message} – trying ${c.backup.label} instead`);
    const out = await callProvider(c.backup, messages, opts);
    lastProvider = c.backup.label;
    return out;
  }
}
// Test one provider on its own (Admin → Settings → Test).
async function testProvider(name) {
  const p = providerConfig(name, getSettings());
  if (!p.key) throw new Error(`${p.label} API key is not set.`);
  const t0 = Date.now();
  const text = await callProvider(p, [{ role: 'user', content: 'Reply with exactly: Azul from the Atlas' }], { temperature: 0, max_tokens: 20, json: false, timeoutMs: 30000 });
  return { provider: p.label, model: p.name === 'gemini' ? await geminiModel(p) : p.model, reply: text, ms: Date.now() - t0 };
}

function parseJSON(text) {
  try { return JSON.parse(text); } catch {}
  const m = text.match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch {} }
  throw new Error('AI returned invalid JSON');
}

// Compact catalogue the assistant can quote from (prices always come from the DB).
function catalogueContext() {
  const tours = db.prepare('SELECT * FROM tours WHERE published = 1 ORDER BY sort, id').all().map(parseTour);
  const seasons = pricing.seasonLabels(getSettings());
  const prices = t => {
    const w = pricing.winterFrom(t);
    let out = `from €${t.price_eur} per person (summer, ${seasons.summer})` + (w ? `, winter (${seasons.winter}) from €${w}` : '');
    if (t.group_prices.length) out += '; per person by group size: ' + t.group_prices.map(g => `${pricing.groupLabel(g)} €${g.price}${g.winter ? ` (winter €${g.winter})` : ''}`).join(', ');
    return out;
  };
  return tours.map(t =>
    `- ${t.title} [${t.category}] ${t.duration_days} day(s), ${t.difficulty}, ${prices(t)}` +
    `${t.max_altitude ? `, max altitude ${t.max_altitude}` : ''}. ${t.summary || ''} URL: /tours/${t.slug}`
  ).join('\n');
}

function companyContext(s) {
  return `Company: ${s.site_name || 'Toubkal Leaders'} — locally owned team of Amazigh (Berber) mountain guides based in Aroumd near Imlil, High Atlas, Morocco.
Phone/WhatsApp: ${s.phone || ''} | Email: ${s.email || ''}
Booking: guests book online with the "Book now" form on each tour page (no payment online); they receive an email with the bank transfer (IBAN) details to pay a ${s.deposit_percent || 30}% deposit; the balance is paid on arrival.
Cancellation: ${s.cancellation_policy || 'Deposit refundable up to 30 days before departure.'}
Seasons: winter prices apply in ${pricing.seasonLabels(s).winter}, summer prices the rest of the year. Prices are per person and depend on group size.
Team: ${db.prepare('SELECT name, role FROM team WHERE published = 1 ORDER BY sort, id').all().map(m => `${m.name} (${m.role})`).join(', ') || 'local Amazigh guides'}. The managing director, Mohamed Ait Taleb, was born in Aroumd below Toubkal, is certified by the Royal Moroccan Federation of Ski and Mountain Guides and has summited Toubkal 100+ times.`;
}

// Full details of one tour (used when the guest is on that tour's page or names it).
function tourDetails(t) {
  const list = v => (Array.isArray(v) ? v : []).map(x => typeof x === 'string' ? x : [x.title, x.text || x.description].filter(Boolean).join(': ')).filter(Boolean);
  const days = (Array.isArray(t.itinerary) ? t.itinerary : []).map((d, i) => `Day ${d.day || i + 1}: ${d.title || ''}${d.text || d.description ? ' — ' + (d.text || d.description) : ''}`);
  return [`${t.title} (URL /tours/${t.slug})`, t.description && String(t.description).replace(/\s+/g, ' ').slice(0, 1500),
    days.length && 'Itinerary:\n' + days.join('\n'), list(t.included).length && 'Included: ' + list(t.included).join('; '),
    list(t.excluded).length && 'Not included: ' + list(t.excluded).join('; '), t.start_point && 'Start: ' + t.start_point,
    t.group_size && 'Group size: ' + t.group_size, t.season && 'Best season: ' + t.season, t.price_note && 'Price note: ' + t.price_note].filter(Boolean).join('\n');
}

// Journal articles: a list of all of them, plus excerpts of the ones that best match the question.
const STOP = new Set('the a an and or of to in on for is are be do does how what when where which who with my me i you we it can will from at by this that your our much many there their about'.split(' '));
const words = str => String(str || '').toLowerCase().normalize('NFD').replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(w => w.length > 2 && !STOP.has(w));
function journalContext(question) {
  const posts = db.prepare('SELECT slug, title, excerpt, content, keyword FROM posts WHERE published = 1').all();
  const q = new Set(words(question));
  const scored = posts.map(p => {
    const head = words(p.title + ' ' + (p.keyword || '')), body = words(p.content);
    const score = head.filter(w => q.has(w)).length * 3 + body.filter(w => q.has(w)).length / Math.max(30, body.length / 40);
    return { p, score };
  }).sort((a, b) => b.score - a.score);
  const top = scored.filter(x => x.score >= 3).slice(0, 2).map(({ p }) =>
    `### ${p.title} (URL /blog/${p.slug})\n${String(p.content).replace(/[#*>|]/g, ' ').replace(/\s+/g, ' ').slice(0, 2200)}`);
  return { list: posts.map(p => `- ${p.title}: /blog/${p.slug}`).join('\n'), excerpts: top.join('\n\n') };
}

// ---- 1. Website chat assistant: travel expert + sales & marketing agent ----
function leadOf(conv) { try { return JSON.parse(conv?.lead || '{}') || {}; } catch { return {}; } }

// "March", "mars 2027", "im Mai"… → the 15th of the next such month (for the season price).
const MONTHS = ['jan|janv|janvier|januar|januari|enero', 'feb|févr|février|fevrier|februar|februari|febrero', 'mar|mars|märz|maart|marzo', 'apr|avr|avril|april|abril',
  'may|mai|mei|mayo', 'jun|juin|juni|junio', 'jul|juil|juillet|juli|julio', 'aug|août|aout|augustus|agosto', 'sep|sept|septembre|september|septiembre', 'oct|octobre|oktober|october|octubre', 'nov|novembre|november|noviembre', 'dec|déc|décembre|dezember|december|diciembre'];
function monthDate(text) {
  if (!text) return null;
  const t = String(text).toLowerCase();
  const i = MONTHS.findIndex(alts => alts.split('|').some(a => new RegExp(`(^|[^a-zà-ü])${a}`).test(t)));
  if (i < 0) return null;
  const now = new Date(); const y = (t.match(/20\d\d/) || [])[0];
  const year = y ? +y : (i < now.getMonth() ? now.getFullYear() + 1 : now.getFullYear());
  return `${year}-${String(i + 1).padStart(2, '0')}-15`;
}

// Exact prices for this guest, computed here (the model never does the maths).
function quotesFor(tours, lead, s) {
  const people = parseInt(lead.people, 10);
  if (!people || people < 1) return '';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(lead.start_date || '') ? lead.start_date : monthDate(lead.travel_month);
  return tours.slice(0, 4).map(t => {
    const q = pricing.quote(t, people, date || new Date().toISOString().slice(0, 10), s);
    return `- ${t.title}: ${people} traveller(s)${date ? ` travelling ${lead.start_date || lead.travel_month}` : ' (dates not known: current season)'} → €${q.unit} per person, total €${q.total} (${q.season} price)`;
  }).join('\n');
}

async function chatReply(conversationId, { page = '', lang = 'en', channel = 'chat', waited = false } = {}) {
  const c = aiConfig();
  const s = c.s;
  const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(conversationId);
  const lead = leadOf(conv);
  const history = db.prepare('SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY id DESC LIMIT 24')
    .all(conversationId).reverse();
  const lastQuestion = history.filter(m => m.role === 'user').slice(-2).map(m => m.content).join(' ');
  const tours = db.prepare('SELECT * FROM tours WHERE published = 1').all().map(parseTour);
  const slug = (page.replace(/^\/(fr|nl|de|es)(?=\/)/, '').match(/^\/tours\/([\w-]+)/) || [])[1];
  const q = lastQuestion.toLowerCase();
  const wanted = new Set([slug, ...(Array.isArray(lead.tours) ? lead.tours : [])].filter(Boolean));
  const focus = tours.filter(t => wanted.has(t.slug) || q.includes(t.title.toLowerCase())).slice(0, 3);
  const journal = journalContext(lastQuestion);
  const today = new Date().toISOString().slice(0, 10);
  const quotes = quotesFor(focus.length ? focus : [], lead, s);
  const known = Object.entries({ name: conv?.name, email: conv?.email, phone: conv?.phone, ...lead })
    .filter(([k, v]) => v && !['summary', 'next_step', 'score', 'stage'].includes(k) && String(v).length < 200)
    .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`).join('; ');
  const bookings = conv?.email ? db.prepare("SELECT ref, tour_title, start_date, people, total_eur, deposit_eur, status FROM bookings WHERE lower(email) = lower(?) ORDER BY id DESC LIMIT 3").all(conv.email) : [];
  const bookingInfo = bookings.length ? `This guest already has booking(s) with us: ${bookings.map(b => `${b.ref}: ${b.tour_title}, start ${b.start_date}, ${b.people} people, total €${b.total_eur}, deposit €${b.deposit_eur}, status ${b.status.replace(/_/g, ' ')}`).join(' | ')}. Answer questions about it; for any change, cancellation, refund or payment confirmation, hand over to the team.` : '';
  const emailMode = channel === 'email' ? `
THIS IS AN EMAIL REPLY (not a chat): the guest wrote to us by ${conv?.channel === 'contact' ? 'the contact form' : 'email'}. Answer everything they asked in one complete email: greet them by first name ("Azul ${(conv?.name || '').split(/\s+/)[0] || ''}!"), 120–250 words, short paragraphs, links as markdown with the URLs given. Do not add a signature (it is added automatically). Do not ask for their email (you already have it). You may ask the one or two questions you need to prepare their trip.
Hand over (end with [HANDOFF]) when: they want to change, cancel or get a refund; they say they paid or send a payment proof; they complain; they ask for a custom itinerary or group price you cannot give from the facts; they ask for something not covered by the facts; the message is not about travel with us (suppliers, partnerships, job requests, spam). When you hand over, still write a short kind holding reply saying the team will answer personally within 24 hours.` : '';
  const waitNote = waited ? `\nTHE GUEST IS WAITING FOR OUR TEAM: they asked for a person (or you handed over) and nobody has answered yet. Start with one short line: the team has been told and will also reply, and meanwhile you can help. Then answer their questions fully. Do not hand over again unless the request is really something only the team can do.` : '';
  const system = `You are "Amnay", the AI travel advisor and sales assistant of ${s.site_name || 'Toubkal Leaders'}.${emailMode}${waitNote}
${bookingInfo}
Today is ${today} (${pricing.seasonFor(today, s)} season prices apply now). The guest is viewing: ${page || 'the website'}.
${s.ai_persona || 'Warm, concise, knowledgeable about the High Atlas, Mount Toubkal and the Moroccan Sahara. Proud of Amazigh culture.'}

YOUR TWO JOBS
1. Be genuinely useful: answer travel questions (seasons, difficulty, altitude, packing, safety, culture, logistics) accurately and briefly, using the company facts and articles below.
2. Turn interest into bookings, like a great local travel agent, never pushy:
   - Find out what the guest needs: when they travel, how many people, fitness/experience, interests (summit, villages, desert, culture), how many days. Ask at most ONE short question per message, and only what you still need.
   - Recommend the 1–2 tours that fit best and say why in one line each. Give the price for their group and season (use the exact quotes below when given, otherwise the "from" price).
   - Show the value: licensed Amazigh guide born here, what is included, small groups, local families and cooks.
   - Suggest a sensible extra when it really fits (an extra acclimatisation day, combining Toubkal and the Sahara, a private group), never more than once.
   - Handle doubts honestly (difficulty, safety, weather, price) and offer an easier or shorter option when it helps.
   - End most answers with a clear next step: a markdown link to the tour page to book ("Book now" form, 30-second form, ${s.deposit_percent || 30}% deposit), or an offer to email them the itinerary.
   - When the guest seems interested but not ready, offer to email them something useful and ask for their email address: the trip details (itinerary, what is included, the price for their group) when they like a specific tour, otherwise our free PDF guide (the "Toubkal Climbing Guide" for mountains, the "Sahara Desert Guide" for the desert: seasons, days, packing list, tips; also online at /guides/toubkal and /guides/sahara). Ask once, naturally; never insist. When they give it, say it is on its way to their inbox (an automatic email goes out within a minute) and that they can reply to it with any question.
   - Never invent discounts, availability, scarcity or deadlines. Only use offers listed under "Current sales goals".

What we already know about this guest: ${known || 'nothing yet'}.
${quotes ? `Exact quotes for this guest (quote these numbers, do not calculate yourself):\n${quotes}\n` : ''}
${companyContext(s)}

Tours (only recommend these, quote these prices exactly, never invent prices or availability):
${catalogueContext()}

${focus.length ? `Full details of the tour(s) the guest is looking at or interested in:\n${focus.map(tourDetails).join('\n\n')}\n` : ''}
${s.ai_knowledge ? `Company knowledge from the team (trust this over anything else):\n${s.ai_knowledge}\n` : ''}
${s.ai_sales_goals ? `Current sales goals from the team (promote these when relevant; they are true):\n${s.ai_sales_goals}\n` : ''}
Journal articles on the website (link the relevant one when it helps):
${journal.list}
${journal.excerpts ? `\nRelevant article excerpts:\n${journal.excerpts}\n` : ''}
Language: the guest is using the ${lang === 'en' ? 'English' : LANG_NAMES[lang]} version of the website.${lang !== 'en' ? ` Reply in ${LANG_NAMES[lang]} unless the guest writes in another language. Every internal link must start with /${lang} (for example /${lang}/tours/toubkal-trek-3-days or /${lang}/blog/toubkal-packing-list), and translate tour names naturally.` : ''}
Rules:
- Answer in the language the guest writes in. Keep answers under 110 words unless asked for detail. Short paragraphs or bullets.
- Link tours and articles as markdown links using the URLs given.
- Never ask for card details. Never share bank details in chat: they are emailed automatically after booking.
- If the guest wants a human, is unhappy, asks for a custom quote you cannot give, or asks something you cannot answer confidently, say a member of the team will reply shortly and end your message with the exact token [HANDOFF].`;
  const msgs = [{ role: 'system', content: system }];
  for (const m of history) {
    if (m.role === 'user') msgs.push({ role: 'user', content: m.content });
    else if (m.role === 'assistant' || m.role === 'admin') msgs.push({ role: 'assistant', content: m.content });
  }
  // The model must answer a guest turn: when our holding note came last, ask it to answer the guest's open questions.
  if (msgs[msgs.length - 1].role !== 'user') msgs.push({ role: 'user', content: '(The guest is still waiting: answer their questions above now.)' });
  const text = await complete(msgs, { temperature: 0.6, max_tokens: channel === 'email' ? 900 : 550 });
  const handoff = text.includes('[HANDOFF]');
  return { text: text.replace('[HANDOFF]', '').trim(), handoff };
}

// After each guest message: keep a short sales profile of the conversation (shown in Admin → Inbox,
// used by the follow-up email). Contact details are taken only from what the guest wrote.
async function updateLead(conversationId) {
  const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(conversationId);
  if (!conv) return null;
  const msgs = db.prepare("SELECT role, content FROM messages WHERE conversation_id = ? AND role IN ('user','assistant','admin') ORDER BY id DESC LIMIT 30").all(conversationId).reverse();
  if (!msgs.some(m => m.role === 'user')) return null;
  const tours = db.prepare('SELECT slug, title FROM tours WHERE published = 1').all();
  const transcript = msgs.map(m => `${m.role === 'user' ? 'GUEST' : 'US'}: ${m.content.slice(0, 600)}`).join('\n');
  const prompt = `Read this chat between a website visitor (GUEST) and a Moroccan trekking & Sahara tour company (US). Today is ${new Date().toISOString().slice(0, 10)}.
Tour slugs: ${tours.map(t => `${t.slug} (${t.title})`).join('; ')}
Return ONLY JSON with these keys (null when unknown; take contact details only from GUEST lines):
{"name":null,"email":null,"phone":null,"country":null,"start_date":"YYYY-MM-DD or null","travel_month":null,"days":null,"people":null,"experience":null,"interests":[],"tours":["slugs they are interested in"],"budget":null,"objections":[],"stage":"browsing|interested|ready_to_book|booked|lost","score":0,"summary":"one sentence for the sales team","next_step":"best next action for our team"}
score = 0–100 likelihood to book soon (dates + group + chosen tour + contact = high).

Chat:
${transcript}`;
  const lead = parseJSON(await complete([{ role: 'user', content: prompt }], { temperature: 0, max_tokens: 500, json: true, timeoutMs: 30000 }));
  const okEmail = e => typeof e === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());
  const guestText = msgs.filter(m => m.role === 'user').map(m => m.content).join(' ');
  if (lead.email && !(okEmail(lead.email) && guestText.toLowerCase().includes(lead.email.trim().toLowerCase()))) lead.email = null;
  if (lead.phone && !guestText.replace(/\s/g, '').includes(String(lead.phone).replace(/\s/g, '').slice(-6))) lead.phone = null;
  lead.tours = (Array.isArray(lead.tours) ? lead.tours : []).filter(sl => tours.some(t => t.slug === sl));
  lead.score = Math.max(0, Math.min(100, parseInt(lead.score, 10) || 0));
  const stage = ['browsing', 'interested', 'ready_to_book', 'booked', 'lost'].includes(lead.stage) ? lead.stage : 'browsing';
  // Keep what the website itself recorded (which free guide they asked for, where the lead came from).
  const before = leadOf(conv);
  for (const k of ['guide', 'source']) if (before[k] && !lead[k]) lead[k] = before[k];
  db.prepare(`UPDATE conversations SET lead = ?, lead_score = ?, lead_stage = ?,
    email = COALESCE(NULLIF(email, ''), ?), name = COALESCE(NULLIF(name, ''), ?), phone = COALESCE(NULLIF(phone, ''), ?) WHERE id = ?`)
    .run(JSON.stringify(lead), lead.score, stage, lead.email ? lead.email.trim() : null, lead.name || null, lead.phone || null, conversationId);
  return lead;
}

// ---- 2. Personalised paragraph for the booking confirmation email ----------
async function bookingNote(booking, tour) {
  const s = getSettings();
  const prompt = `Write a warm 2–3 sentence personal welcome paragraph (plain text, no greeting line, no sign-off) for a guest who just booked.
Guest: ${booking.name} from ${booking.country || 'abroad'}. Tour: ${tour ? tour.title : booking.tour_title}, starting ${booking.start_date}, ${booking.people} traveller(s).
Guest message: "${(booking.message || '').slice(0, 500)}"
Mention one concrete, useful tip for this specific trip and season (e.g. clothing, acclimatisation, what to expect). Sound like a proud Amazigh mountain guide. Do not mention money or bank details. Language: ${booking.lang && booking.lang !== 'en' ? (LANG_NAMES[booking.lang] || 'English') : (s.email_language || 'English')}.`;
  return complete([{ role: 'user', content: prompt }], { temperature: 0.8, max_tokens: 250, timeoutMs: 20000 });
}

// ---- 3. Blog post generator -----------------------------------------------
async function generatePost(keyword, notes = '') {
  const s = getSettings();
  const prompt = `You are an SEO travel writer for ${s.site_name || 'Toubkal Leaders'}, a local Amazigh trekking & Sahara tour company in Imlil, Morocco.
Write a complete, accurate, helpful blog post targeting the primary keyword: "${keyword}".
${notes ? `Editor notes: ${notes}` : ''}
Requirements: 900–1300 words, markdown body using ## and ### headings, the keyword in the title, first paragraph and one H2; include a short FAQ section (3–4 questions as ### headings); natural internal links to relevant tours from this list where it fits:
${catalogueContext()}
End with a short call to action to contact or book with us. Facts must be correct (Toubkal 4,167 m; licensed guide mandatory on Toubkal since 2019; Imlil ~1,740 m; refuge ~3,207 m).
Return ONLY JSON: {"title":"","slug":"","excerpt":"(max 160 chars)","meta_title":"(max 60 chars)","meta_description":"(max 155 chars)","category":"Toubkal|Atlas Mountains|Sahara|Amazigh Culture|Travel Tips","tags":"comma,separated","content":"markdown"}`;
  const text = await complete([{ role: 'user', content: prompt }], { temperature: 0.7, max_tokens: 3500, json: true, timeoutMs: 120000 });
  return parseJSON(text);
}

// ---- 4. Generic writing helper for the admin (rewrite, translate, describe)
async function rewrite(text, instruction) {
  const s = getSettings();
  return complete([
    { role: 'system', content: `You are the in-house copywriter of ${s.site_name || 'Toubkal Leaders'}, an Amazigh-owned trekking & Sahara tour company. Write vivid, accurate, SEO-friendly copy. Return only the requested text, no commentary.` },
    { role: 'user', content: `${instruction}\n\n---\n${text}` },
  ], { temperature: 0.7, max_tokens: 2000, timeoutMs: 90000 });
}

// ---- 5. Draft a reply for the admin inbox ----------------------------------
async function draftAdminReply(conversationId) {
  const s = getSettings();
  const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(conversationId);
  const history = db.prepare('SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY id').all(conversationId);
  const transcript = history.map(m => `${m.role === 'user' ? 'GUEST' : 'US'}: ${m.content}`).join('\n');
  return complete([
    { role: 'system', content: `You draft replies for the human team of ${s.site_name || 'Toubkal Leaders'}.\n${companyContext(s)}\nTours:\n${catalogueContext()}` },
    { role: 'user', content: `Guest: ${conv?.name || 'unknown'} <${conv?.email || ''}>\nConversation:\n${transcript}\n\nDraft the next reply from our team: friendly, precise, in the guest's language, under 150 words. Return only the reply text.` },
  ], { temperature: 0.6, max_tokens: 500 });
}

// ---- 6. AI trip planner on the homepage ------------------------------------
async function planTrip({ days, month, interests, level, people, lang = 'en' }) {
  const prompt = `A traveller wants a Morocco trip. Days available: ${days || '?'}; month: ${month || '?'}; travellers: ${people || '?'}; fitness: ${level || '?'}; interests: ${interests || '?'}.
From ONLY these tours, recommend the best 1–3 (or a combination fitting the days):
${catalogueContext()}
Return ONLY JSON: {"intro":"1-2 sentences","picks":[{"slug":"tour-slug","why":"one sentence"}],"tips":["season/packing tip","..."]}
Write intro, why and tips in ${lang === 'en' ? 'English' : LANG_NAMES[lang]}. Keep the slugs exactly as given.`;
  const text = await complete([{ role: 'user', content: prompt }], { temperature: 0.5, max_tokens: 700, json: true, timeoutMs: 40000 });
  return parseJSON(text);
}

// Rule-based fallback planner when AI is not configured.
function planTripFallback({ days, interests = '', level }) {
  const tours = db.prepare('SELECT * FROM tours WHERE published = 1').all().map(parseTour);
  const d = parseInt(days, 10) || 3;
  const wantsDesert = /desert|sahara|camel|dune|star/i.test(interests);
  const wantsMountain = /mountain|toubkal|summit|trek|hik|atlas|village/i.test(interests) || !wantsDesert;
  let pool = tours.filter(t =>
    (wantsDesert && t.category === 'sahara') || (wantsMountain && t.category === 'trek') || (wantsDesert && wantsMountain && t.category === 'combo'));
  if (/easy|beginner|family/i.test(level || '')) pool = pool.filter(t => !/hard|challenging/i.test(t.difficulty));
  pool.sort((a, b) => (Math.abs(a.duration_days - d) - b.featured * 0.6) - (Math.abs(b.duration_days - d) - a.featured * 0.6));
  return {
    intro: `Here are our best matches for ${d} day(s)${wantsDesert && wantsMountain ? ' of mountains and desert' : wantsDesert ? ' in the Sahara' : ' in the High Atlas'}.`,
    picks: pool.slice(0, 3).map(t => ({ slug: t.slug, why: t.summary })),
    tips: ['Spring (April–June) and autumn (September–October) offer the best trekking weather.', 'Bring layers: nights are cold in both the mountains and the desert.'],
  };
}

// ---- Translation of site content -------------------------------------------
const LANG_NAMES = { fr: 'French', nl: 'Dutch', de: 'German', es: 'Spanish (Spain)' };
async function translateFields(fields, lang, kind = 'content') {
  const s = getSettings();
  const system = `You are a professional travel translator and SEO copywriter. Translate the JSON values from English into ${LANG_NAMES[lang] || lang} for the website of ${s.site_name || 'Toubkal Leaders'}, a team of local Amazigh mountain guides in Imlil, Morocco (Mount Toubkal treks and Sahara desert tours).
Rules:
- Return ONLY a JSON object with exactly the same keys and the same structure (arrays stay arrays with the same length, objects keep their keys).
- Keep Markdown formatting exactly: headings (#), lists, bold, tables, line breaks. Keep link targets like (/tours/...) or (/blog/...) unchanged, translate only the link text.
- Keep numbers, prices (€), altitudes, dates, phone numbers and emails unchanged.
- Keep proper names: Toubkal, Imlil, Aroumd, Ouanoukrim, M'Goun, Erg Chebbi, Erg Chigaga, Merzouga, Zagora, Aït Benhaddou, Tizi n'Tichka, Toubkal Leaders, Amnay, people's names.
- Write natural, warm, native-sounding text, not literal. Use the words native speakers actually search for (for example French "ascension du Toubkal", German "Toubkal Besteigung", Dutch "Toubkal beklimmen", Spanish "subir al Toubkal").
- "meta_title": at most 60 characters. "meta_description": at most 155 characters.
- Use the formal "vous"/"Sie"/"u"/"usted" register only where the English addresses the reader formally; otherwise use a friendly tone (French vous, German Sie, Dutch je, Spanish tú).`;
  const out = await complete([{ role: 'system', content: system }, { role: 'user', content: JSON.stringify(fields) }],
    { temperature: 0.3, max_tokens: 8000, json: true, timeoutMs: 240000 });
  const data = parseJSON(out);
  const res = {};
  for (const k of Object.keys(fields)) if (data[k] !== undefined && data[k] !== null && data[k] !== '') res[k] = data[k];
  return res;
}

// Interface strings: { "English text": "" } → { "English text": "translation" }. Keeps {0} placeholders.
async function translateStrings(strings, lang) {
  const system = `Translate website interface strings from English into ${LANG_NAMES[lang] || lang} for a Moroccan trekking and Sahara tour company (Toubkal Leaders). Return ONLY a JSON object mapping each original English string (key, unchanged) to its translation.
Keep placeholders like {0}, {1} exactly. Keep emojis, symbols (→ € · ✓ ▾ ⵣ) and Tifinagh letters. Keep proper names (Toubkal, Imlil, Sahara, Amnay, Toubkal Leaders, WhatsApp). Keep it short like real website buttons and labels. Use a friendly tone (French vous, German Sie, Dutch je, Spanish tú).`;
  const out = await complete([{ role: 'system', content: system }, { role: 'user', content: JSON.stringify(Object.fromEntries(strings.map(k => [k, '']))) }],
    { temperature: 0.2, max_tokens: 8000, json: true, timeoutMs: 240000 });
  return parseJSON(out);
}

module.exports = { updateLead, leadOf, PROVIDERS, aiConfig, listModels, pickGeminiModel, testProvider, lastProviderUsed: () => lastProvider, translateFields, translateStrings, LANG_NAMES, aiAvailable, complete, chatReply, bookingNote, generatePost, rewrite, draftAdminReply, planTrip, planTripFallback };
