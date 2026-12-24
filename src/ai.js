// DeepSeek AI integration (OpenAI-compatible API). Every function has a non-AI
// fallback so the site keeps working if the key is missing or the API is down.
const { db, getSettings, parseTour } = require('./db');
const pricing = require('./pricing');

function aiConfig() {
  const s = getSettings();
  return {
    key: process.env.DEEPSEEK_API_KEY || s.deepseek_api_key || '',
    model: s.deepseek_model || 'deepseek-chat',
    base: (s.deepseek_base_url || 'https://api.deepseek.com').replace(/\/$/, ''),
    enabled: s.ai_enabled !== '0',
    s,
  };
}
function aiAvailable() { const c = aiConfig(); return !!(c.key && c.enabled); }

async function complete(messages, { temperature = 0.7, max_tokens = 900, json = false, timeoutMs = 45000 } = {}) {
  const c = aiConfig();
  if (!c.key) throw new Error('DeepSeek API key is not set (Admin → Settings → AI).');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const body = { model: c.model, messages, temperature, max_tokens };
    if (json) body.response_format = { type: 'json_object' };
    const res = await fetch(`${c.base}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${c.key}` },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      const t = await res.text();
      throw new Error(`DeepSeek API error ${res.status}: ${t.slice(0, 300)}`);
    }
    const data = await res.json();
    return (data.choices?.[0]?.message?.content || '').trim();
  } finally { clearTimeout(timer); }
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
Booking: guests book online; they receive an email with the bank transfer (IBAN) details to pay a ${s.deposit_percent || 30}% deposit; the balance is paid in cash on arrival.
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

// ---- 1. Website chat assistant ---------------------------------------------
async function chatReply(conversationId, { page = '', lang = 'en' } = {}) {
  const c = aiConfig();
  const s = c.s;
  const history = db.prepare('SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY id DESC LIMIT 20')
    .all(conversationId).reverse();
  const lastQuestion = history.filter(m => m.role === 'user').slice(-2).map(m => m.content).join(' ');
  const tours = db.prepare('SELECT * FROM tours WHERE published = 1').all().map(parseTour);
  const slug = (page.replace(/^\/(fr|nl|de|es)(?=\/)/, '').match(/^\/tours\/([\w-]+)/) || [])[1];
  const q = lastQuestion.toLowerCase();
  const focus = tours.filter(t => t.slug === slug || q.includes(t.title.toLowerCase())).slice(0, 2);
  const journal = journalContext(lastQuestion);
  const today = new Date();
  const system = `You are "Amnay", the friendly AI travel assistant of ${s.site_name || 'Toubkal Leaders'}.
Today is ${today.toISOString().slice(0, 10)} (${pricing.seasonFor(today.toISOString().slice(0, 10), s)} season prices apply now). The guest is viewing: ${page || 'the website'}.
${s.ai_persona || 'Warm, concise, knowledgeable about the High Atlas, Mount Toubkal and the Moroccan Sahara. Proud of Amazigh culture.'}
${companyContext(s)}

Tours (only recommend these, quote these prices exactly, never invent prices or availability):
${catalogueContext()}

${focus.length ? `Full details of the tour(s) the guest is looking at:\n${focus.map(tourDetails).join('\n\n')}\n` : ''}
${s.ai_knowledge ? `Company knowledge from the team (trust this over anything else):\n${s.ai_knowledge}\n` : ''}
Journal articles on the website (link the relevant one when it helps):
${journal.list}
${journal.excerpts ? `\nRelevant article excerpts:\n${journal.excerpts}\n` : ''}
Language: the guest is using the ${lang === 'en' ? 'English' : LANG_NAMES[lang]} version of the website.${lang !== 'en' ? ` Reply in ${LANG_NAMES[lang]} unless the guest writes in another language. Every internal link must start with /${lang} (for example /${lang}/tours/toubkal-trek-3-days or /${lang}/blog/toubkal-packing-list), and translate tour names naturally.` : ''}
Rules:
- Answer in the language the guest writes in. Keep answers under 120 words unless asked for detail.
- Use short paragraphs or bullet points. Link tours as markdown links using the URL given.
- To book, guide them to the "Book now" form on the tour page. Never ask for card details.
- If the guest wants a human, is unhappy, or asks something you cannot answer confidently, say a member of the team will reply shortly and end your message with the exact token [HANDOFF].
- Never share bank details in chat; they are sent automatically by email after booking.`;
  const msgs = [{ role: 'system', content: system }];
  for (const m of history) {
    if (m.role === 'user') msgs.push({ role: 'user', content: m.content });
    else if (m.role === 'assistant' || m.role === 'admin') msgs.push({ role: 'assistant', content: m.content });
  }
  const text = await complete(msgs, { temperature: 0.6, max_tokens: 500 });
  const handoff = text.includes('[HANDOFF]');
  return { text: text.replace('[HANDOFF]', '').trim(), handoff };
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

module.exports = { translateFields, translateStrings, LANG_NAMES, aiAvailable, complete, chatReply, bookingNote, generatePost, rewrite, draftAdminReply, planTrip, planTripFallback };
