// Automatic AI replies (Admin → Settings → Automatic replies).
//   Chat:          if a guest waits for the team and nobody answers within N minutes, Amnay answers.
//   Contact form:  Amnay answers the message by email at once (or writes a draft for you).
//   Your mailbox:  emails guests send to info@… are read every 2 minutes (IMAP) and answered by Amnay
//                  (or drafted for you), in the same email thread.
// Safety: anything about payments, changes, cancellations, refunds, complaints, custom quotes or
// things the AI cannot answer from the website's facts is NOT answered: you get the conversation
// with a draft, the guest gets a short "we'll answer personally" note. Never more than 3 automatic
// emails to the same person in 24 hours. Automatic mails, newsletters and no-reply senders are ignored.
const { marked } = require('marked');
const { db, getSettings, setSetting } = require('./db');
const { addMessage, createConversation } = require('./chat');
const mailer = require('./mailer');

const cols = db.prepare('PRAGMA table_info(conversations)').all().map(c => c.name);
for (const [c, t] of [['waiting_since', 'TEXT'], ['ai_draft', 'TEXT'], ['email_subject', 'TEXT'], ['email_msgid', 'TEXT'], ['email_refs', 'TEXT'], ['ai_note', 'TEXT']]) {
  if (!cols.includes(c)) db.exec(`ALTER TABLE conversations ADD COLUMN ${c} ${t}`);
}
db.exec(`CREATE TABLE IF NOT EXISTS auto_replies (id INTEGER PRIMARY KEY, conversation_id INTEGER, to_email TEXT, channel TEXT, created_at TEXT DEFAULT (datetime('now')))`);

const MODES = ['auto', 'draft', 'off'];
const mode = (s, ch) => MODES.includes(s['autoreply_' + ch]) ? s['autoreply_' + ch] : 'auto';
const ai = () => require('./ai');
const log = (...a) => console.log('[autoreply]', ...a);

// Payment, change and complaint words in the five languages: always for a person.
const SENSITIVE = /(?:^|[^\p{L}])(refund|rembours|erstatt|terugbetal|reembols|cancel|annul|stornier|cancela|complain|plainte|réclamation|beschwer|klacht|queja|reclamaci|i (have )?paid|j'ai (payé|viré|fait le virement)|ich habe (bezahlt|überwiesen)|ik heb (betaald|overgemaakt)|he pagado|transferencia realizada|payment (proof|receipt|confirmation)|preuve de (paiement|virement)|chargeback|lawyer|avocat|anwalt|advocaat|abogado)/iu;

function recentAutoCount(email) {
  return db.prepare("SELECT COUNT(*) n FROM auto_replies WHERE lower(to_email) = lower(?) AND created_at > datetime('now', '-1 day')").get(email).n;
}

// Guess the language of an email (for links to the right pages and the standard emails).
const WORDS = {
  fr: /\b(bonjour|merci|nous|vous|est|pour|avec|une|les|des|je|voudrions|combien)\b/gi,
  de: /\b(hallo|danke|wir|sie|ist|und|mit|für|eine|der|die|das|möchten|wie viel)\b/gi,
  nl: /\b(hallo|bedankt|dank|wij|we|jullie|is|en|met|voor|een|het|graag|hoeveel)\b/gi,
  es: /\b(hola|gracias|nosotros|somos|es|y|con|para|una|los|las|queremos|cuánto)\b/gi,
  en: /\b(hello|hi|thanks|thank|we|you|is|and|with|for|the|would|how much)\b/gi,
};
function guessLang(text) {
  const t = String(text || '').slice(0, 2000);
  let best = 'en', n = 0;
  for (const [l, re] of Object.entries(WORDS)) { const c = (t.match(re) || []).length; if (c > n) { n = c; best = l; } }
  return n >= 2 ? best : 'en';
}

// Markdown → email HTML with absolute links.
function toHtml(text, s) {
  const base = (s.base_url || process.env.BASE_URL || 'https://toubkalleader.com').replace(/\/$/, '');
  const md = String(text).replace(/\]\((\/[^)]*)\)/g, (m, p) => `](${base}${p})`);
  return marked.parse(md, { breaks: true }).replace(/<a /g, '<a style="color:#b4502e;font-weight:bold" ');
}

async function sendEmailAnswer(conv, text, s) {
  const lang = conv.lang || 'en';
  const subject = conv.email_subject ? (/^re:/i.test(conv.email_subject) ? conv.email_subject : 'Re: ' + conv.email_subject)
    : mailer.tt(lang, 'Your message to {0}').replace('{0}', s.site_name || 'Toubkal Leaders');
  const sig = `<p>${mailer.esc(mailer.tt(lang, 'Tanmirt (thank you) and see you in the mountains,'))}<br><b>${mailer.esc(s.signature_name || 'The Toubkal Leaders team')}</b></p>` +
    `<p style="font-size:12px;color:#8a7a66">${mailer.esc(mailer.tt(lang, 'This answer was written by Amnay, our AI assistant, from the information on our website. A member of our team reads every conversation: simply reply to this email and we will help you personally.'))}</p>`;
  const html = mailer.shell(s, toHtml(text, s) + sig, lang);
  const refs = [conv.email_refs, conv.email_msgid].filter(Boolean).join(' ').trim() || undefined;
  await mailer.send({ to: conv.email, subject, html, text, inReplyTo: conv.email_msgid || undefined, references: refs, headers: { 'Auto-Submitted': 'auto-replied', 'X-Auto-Response-Suppress': 'All' } });
  db.prepare('INSERT INTO auto_replies(conversation_id, to_email, channel) VALUES(?,?,?)').run(conv.id, conv.email, conv.channel);
}

/**
 * Answer the latest guest message of an email/contact conversation.
 * Returns 'sent' | 'drafted' | 'skipped'.
 */
async function answerByEmail(convId, channelKey) {
  const s = getSettings();
  const m = mode(s, channelKey);
  const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(convId);
  if (!conv || !conv.email || m === 'off' || !ai().aiAvailable()) return 'skipped';
  const last = db.prepare("SELECT content FROM messages WHERE conversation_id = ? AND role = 'user' ORDER BY id DESC LIMIT 1").get(convId);
  if (!last) return 'skipped';
  let { text, handoff } = await ai().chatReply(convId, { lang: conv.lang || 'en', channel: 'email' });
  let reason = handoff ? 'the AI wants a person to answer' : '';
  if (SENSITIVE.test(last.content)) { handoff = true; reason = 'payment, change, cancellation or complaint'; }
  if (!handoff && recentAutoCount(conv.email) >= 3) { handoff = true; reason = 'already 3 automatic answers to this person today'; }
  if (handoff || m === 'draft') {
    db.prepare("UPDATE conversations SET ai_draft = ?, ai_note = ?, mode = 'human' WHERE id = ?").run(text, handoff ? reason : 'draft mode: waiting for your approval', convId);
    mailer.notifyAdmin(handoff ? `Needs you: ${conv.name || conv.email}` : `AI draft to approve: ${conv.name || conv.email}`,
      `<p>${handoff ? `Amnay did not answer automatically (${mailer.esc(reason)}).` : 'Amnay wrote a reply for you to approve.'}</p><p>“${mailer.esc(last.content.slice(0, 600))}”</p><p>Open Admin → Inbox → conversation #${convId}: the draft is ready in the reply box.</p>`).catch(() => {});
    return 'drafted';
  }
  await sendEmailAnswer(conv, text, s);
  addMessage(convId, 'assistant', text);
  db.prepare("UPDATE conversations SET ai_draft = NULL, ai_note = NULL, unread = 0 WHERE id = ?").run(convId);
  return 'sent';
}

/** Contact form: AI answer, or the standard "we received your message" email. */
async function onContact(convId) {
  const automation = require('./automation');
  let r = 'skipped';
  try { r = await answerByEmail(convId, 'contact'); } catch (e) { console.error('[autoreply] contact:', e.message); }
  if (r !== 'sent') automation.contactReceived(convId);
  log('contact', convId, r);
  return r;
}

// ---------------------------------------------------------------- chat: nobody answered in time
async function chatWaiting() {
  const s = getSettings();
  if (mode(s, 'chat') !== 'auto' || !ai().aiAvailable()) return;
  const wait = Math.max(1, parseInt(s.autoreply_chat_wait || '10', 10));
  // Guests who asked for the team (or were handed over) and got no answer from you within the wait time.
  const rows = db.prepare(`SELECT id, lang FROM conversations WHERE channel = 'chat' AND mode = 'human' AND status = 'open'
    AND waiting_since IS NOT NULL AND waiting_since < datetime('now', ?) AND waiting_since > datetime('now', '-1 day')`).all(`-${wait} minutes`);
  for (const r of rows) {
    const last = db.prepare("SELECT content FROM messages WHERE conversation_id = ? AND role = 'user' ORDER BY id DESC LIMIT 1").get(r.id);
    db.prepare('UPDATE conversations SET waiting_since = NULL WHERE id = ?').run(r.id);   // answer once per wait
    if (!last || SENSITIVE.test(last.content)) continue;
    try {
      const { text, handoff } = await ai().chatReply(r.id, { lang: r.lang || 'en', waited: true });
      addMessage(r.id, 'assistant', text);
      if (!handoff) db.prepare("UPDATE conversations SET mode = 'ai' WHERE id = ?").run(r.id);
      log('chat answered after wait', r.id, handoff ? '(still needs you)' : '');
    } catch (e) { console.error('[autoreply] chat:', e.message); }
  }
}

// ---------------------------------------------------------------- your mailbox (IMAP)
function imapConfig(s) {
  const user = s.imap_user || s.smtp_user;
  const pass = s.imap_pass || s.smtp_pass;
  const smtpHost = s.smtp_host || '';
  const host = s.imap_host || (/hostinger/i.test(smtpHost) ? 'imap.hostinger.com' : /gmail/i.test(smtpHost) ? 'imap.gmail.com' : smtpHost.replace(/^smtp\./, 'imap.'));
  return host && user && pass ? { host, port: parseInt(s.imap_port || '993', 10), secure: parseInt(s.imap_port || '993', 10) === 993, auth: { user, pass }, logger: false } : null;
}

const isAutomatic = (from, headers) => {
  const f = String(from || '').toLowerCase();
  if (/(no-?reply|mailer-daemon|postmaster|bounce|notification|newsletter|donotreply|do-not-reply)|^(news|marketing|promo|offers)@/.test(f)) return true;
  const h = k => String(headers.get(k) || '').toLowerCase();
  // mailparser groups every List-* header (List-Unsubscribe, List-Id…) under 'list'.
  return (h('auto-submitted') && h('auto-submitted') !== 'no') || /bulk|list|junk/.test(h('precedence')) || ['list', 'list-unsubscribe', 'list-id', 'x-autoreply', 'x-autorespond', 'feedback-id', 'x-campaign', 'x-mailchimp-campaign'].some(k => headers.has(k));
};

// Keep only the new part of a reply ("On … wrote:" and quoted lines removed).
function newPart(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  const out = [];
  for (const l of lines) {
    if (/^(on .+wrote:|le .+a écrit\s*:|am .+schrieb .+:|op .+schreef .+:|el .+escribió:|-{2,}\s*original message|from:\s.+@|de\s*:\s.+@|von:\s.+@|van:\s.+@|-----)/i.test(l.trim())) break;
    if (/^>/.test(l)) continue;
    out.push(l);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

let busy = false;
async function checkMailbox({ force = false } = {}) {
  const s = getSettings();
  if (busy || (!force && mode(s, 'email') === 'off')) return { skipped: true };
  const cfg = imapConfig(s);
  if (!cfg) return { error: 'Mailbox not set: add your email account in Settings → Email.' };
  busy = true;
  const { ImapFlow } = require('imapflow');
  const { simpleParser } = require('mailparser');
  const client = new ImapFlow(cfg);
  const ours = [s.email, cfg.auth.user, s.admin_notify_email].filter(Boolean).map(x => x.toLowerCase());
  const result = { read: 0, answered: 0, drafted: 0, ignored: 0 };
  try {
    await client.connect();
    const lock = await client.getMailboxLock('INBOX');
    let released = false, loggedOut = false;
    try {
      const uv = String(client.mailbox.uidValidity);
      const lastUid = parseInt(s.imap_last_uid || '0', 10) || 0;
      const todo = [];
      if (s.imap_uidvalidity !== uv) {
        // First run (or the mailbox was rebuilt): start from now; older emails are not answered.
        setSetting('imap_uidvalidity', uv); setSetting('imap_last_uid', String(Math.max(0, (client.mailbox.uidNext || 1) - 1)));
        result.started = true;
      } else if ((client.mailbox.uidNext || 1) - 1 > lastUid) {
        for await (const msg of client.fetch(`${lastUid + 1}:*`, { uid: true, source: true }, { uid: true })) {
          if (msg.uid > lastUid) todo.push({ uid: msg.uid, source: msg.source });
        }
      }
      lock.release(); released = true;
      await client.logout().catch(() => {}); loggedOut = true;
      for (const { uid, source } of todo.slice(0, 20)) {
        setSetting('imap_last_uid', String(uid));
        result.read++;
        const mail = await simpleParser(source);
        const fromAddr = (mail.from?.value?.[0]?.address || '').toLowerCase();
        const fromName = mail.from?.value?.[0]?.name || '';
        if (!fromAddr || ours.includes(fromAddr) || isAutomatic(fromAddr, mail.headers)) { result.ignored++; continue; }
        const body = newPart(mail.text || (mail.html ? mail.html.replace(/<[^>]+>/g, ' ') : ''));
        if (!body) { result.ignored++; continue; }
        // Same person writing again: continue their latest conversation (60 days), otherwise start one.
        let conv = db.prepare("SELECT * FROM conversations WHERE lower(email) = ? AND updated_at > datetime('now', '-60 days') ORDER BY updated_at DESC LIMIT 1").get(fromAddr);
        if (!conv) {
          const c = createConversation({ name: fromName || fromAddr.split('@')[0], email: fromAddr, channel: 'email' });
          conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(c.id);
        }
        const subject = String(mail.subject || '').slice(0, 200);
        if (conv.channel === 'email') db.prepare('UPDATE conversations SET lang = ? WHERE id = ?').run(guessLang(subject + ' ' + body), conv.id);
        addMessage(conv.id, 'user', (subject && !/^re:/i.test(subject) ? `[${subject}] ` : '') + body.slice(0, 5000) + (mail.attachments?.length ? `\n\n(${mail.attachments.length} attachment(s) in your mailbox)` : ''));
        const refs = [mail.headers.get('references')].flat().filter(Boolean).join(' ');
        db.prepare("UPDATE conversations SET email_subject = ?, email_msgid = ?, email_refs = ?, status = 'open' WHERE id = ?").run(subject || conv.email_subject, mail.messageId || null, refs || null, conv.id);
        if (mail.attachments?.length && /pay|paid|virement|überweis|betaal|transfer|receipt|reçu|beleg|bon|recibo/i.test(body + subject)) {
          db.prepare("UPDATE conversations SET mode = 'human', ai_note = 'payment proof attached: check and mark the booking as paid' WHERE id = ?").run(conv.id);
          mailer.notifyAdmin(`Payment proof from ${fromName || fromAddr}?`, `<p>An email with an attachment that looks like a payment proof arrived. Check it in your mailbox and mark the booking as paid in Admin → Bookings.</p>`).catch(() => {});
          result.drafted++; continue;
        }
        try {
          const r = await answerByEmail(conv.id, 'email');
          if (r === 'sent') result.answered++;
          else if (r === 'drafted') {
            result.drafted++;
            // The guest still hears from us at once (once a day at most): "we'll answer personally".
            if (recentAutoCount(fromAddr) === 0) {
              require('./automation').contactReceived(conv.id);
              db.prepare('INSERT INTO auto_replies(conversation_id, to_email, channel) VALUES(?,?,?)').run(conv.id, fromAddr, 'ack');
            }
          }
          else mailer.notifyAdmin(`New email from ${fromName || fromAddr}`, `<p>${mailer.esc(body.slice(0, 800))}</p><p>Admin → Inbox #${conv.id}</p>`).catch(() => {});
        } catch (e) { console.error('[autoreply] email answer:', e.message); }
      }
    } finally { if (!released) lock.release(); }
    if (!loggedOut) await client.logout();
  } catch (e) {
    result.error = e.responseText || e.message;
    setSetting('imap_last_error', `${new Date().toISOString().slice(0, 16).replace('T', ' ')} ${result.error}`.slice(0, 300));
    try { client.close(); } catch {}
  } finally { busy = false; }
  if (!result.error) { setSetting('imap_last_check', new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC'); setSetting('imap_last_error', ''); }
  if (result.read) log('mailbox', JSON.stringify(result));
  return result;
}

function start() {
  setInterval(() => chatWaiting().catch(e => console.error('[autoreply]', e.message)), 60e3).unref();
  setTimeout(() => checkMailbox().catch(() => {}), 20e3).unref();
  setInterval(() => checkMailbox().catch(() => {}), 120e3).unref();
}

module.exports = { guessLang, onContact, answerByEmail, chatWaiting, checkMailbox, imapConfig, newPart, isAutomatic, SENSITIVE, start, mode };
