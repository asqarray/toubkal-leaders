// Email: booking confirmation with IBAN deposit details, admin notifications,
// and replies from the admin inbox. If SMTP is not configured, emails are saved
// to data/outbox/ so nothing is lost and you can preview them.
const nodemailer = require('nodemailer');
const fs = require('fs');
const path = require('path');
const { getSettings, DATA_DIR } = require('./db');

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n, cur = 'EUR', locale = 'en-GB') => new Intl.NumberFormat(locale, { style: 'currency', currency: cur }).format(n || 0);

function transport(s) {
  const host = process.env.SMTP_HOST || s.smtp_host;
  if (!host) return null;
  const port = parseInt(process.env.SMTP_PORT || s.smtp_port || '587', 10);
  return nodemailer.createTransport({
    host, port,
    secure: (process.env.SMTP_SECURE || s.smtp_secure) === '1' || port === 465,
    auth: { user: process.env.SMTP_USER || s.smtp_user, pass: process.env.SMTP_PASS || s.smtp_pass },
  });
}

async function send({ to, subject, html, text, replyTo }) {
  const s = getSettings();
  const from = s.mail_from || `"${s.site_name || 'Toubkal Leaders'}" <${s.email || 'no-reply@toubkal-leaders.com'}>`;
  const t = transport(s);
  if (!t) {
    const dir = path.join(DATA_DIR, 'outbox');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${Date.now()}-${String(to).replace(/[^a-z0-9@.]/gi, '_')}.html`);
    fs.writeFileSync(file, `<!-- To: ${esc(to)} | Subject: ${esc(subject)} -->\n${html}`);
    return { saved: file, simulated: true };
  }
  return t.sendMail({ from, to, subject, html, text, replyTo: replyTo || s.email });
}

// Translate a sentence for the guest's language: "{name}" placeholders are filled after translation
// with ready-made (escaped) HTML. Keys live in locales/<lang>.json like every interface string.
const i18n = require('./i18n');
function tt(lang, template, vars = {}) {
  const tr = i18n.t(lang, template);
  return tr.replace(/\{(\w+)\}/g, (m, k) => vars[k] !== undefined ? vars[k] : m);
}
const LOCALE = lang => (i18n.LANGS[lang] || i18n.LANGS.en).locale;

// Amazigh-styled email shell (inline styles for email-client compatibility).
function shell(s, inner, lang = 'en') {
  return `<!doctype html><html lang="${lang}"><body style="margin:0;background:#f3e6cf;font-family:Georgia,'Times New Roman',serif;color:#2a1d14">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f3e6cf;padding:24px 0"><tr><td align="center">
<table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background:#fffaf1;border-radius:14px;overflow:hidden;border:1px solid #e2cfa9">
<tr><td style="background:#1e4632;padding:26px 30px;color:#f3e6cf">
  <div style="font-size:30px;color:#e9a23b;line-height:1">ⵣ</div>
  <div style="font-size:24px;letter-spacing:2px;margin-top:6px">${esc((s.site_name || 'Toubkal Leaders').toUpperCase())}</div>
  <div style="font-size:12px;letter-spacing:3px;color:#e9a23b;margin-top:4px">${esc(tt(lang, 'TREKS · SAHARA · AMAZIGH HOSPITALITY'))}</div>
</td></tr>
<tr><td style="height:10px;background:repeating-linear-gradient(90deg,#b5482c 0 14px,#e9a23b 14px 28px,#4f6b3a 28px 42px,#1e4632 42px 56px)"></td></tr>
<tr><td style="padding:30px;font-size:16px;line-height:1.6">${inner}</td></tr>
<tr><td style="background:#2a1d14;color:#e2cfa9;padding:20px 30px;font-size:13px;line-height:1.6">
  ${esc(s.site_name || 'Toubkal Leaders')} · ${esc(s.address || 'Imlil, High Atlas, Morocco')}<br>
  ${s.phone ? `${esc(tt(lang, 'Phone / WhatsApp'))}: ${esc(s.phone)} · ` : ''}${esc(s.email || '')}
</td></tr></table></td></tr></table></body></html>`;
}

function bookingEmailHtml(b, s, aiNote) {
  const cur = s.currency || 'EUR', lang = i18n.CODES.includes(b.lang) ? b.lang : 'en';
  const T = (tpl, vars) => tt(lang, tpl, vars);
  const m = n => money(n, cur, LOCALE(lang));
  const tourTitle = lang === 'en' ? b.tour_title : require('./translate').localize('tour', { id: b.tour_id, title: b.tour_title }, lang).title;
  const date = b.start_date ? new Date(b.start_date + 'T12:00:00').toLocaleDateString(LOCALE(lang), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '';
  const row = (k, v) => `<tr><td style="padding:7px 0;color:#7a5a3a;width:45%">${k}</td><td style="padding:7px 0;font-weight:bold">${v}</td></tr>`;
  const lab = k => `<span style="color:#e2cfa9">${esc(T(k))}</span>`;
  const inner = `
<p style="margin-top:0">Azul ${esc(b.name.split(' ')[0])}! <span style="color:#7a5a3a">${esc(T('(“hello” in Tamazight)'))}</span></p>
<p>${T('Thank you for booking with us. Your place is {b1}reserved{b0} and will be {b1}confirmed as soon as we receive your deposit{b0}.', { b1: '<b>', b0: '</b>' })}</p>
${aiNote ? `<p style="background:#f3e6cf;border-left:4px solid #e9a23b;padding:12px 16px;border-radius:6px;font-style:italic">${esc(aiNote)}</p>` : ''}
<h3 style="color:#b5482c;border-bottom:2px solid #e9a23b;padding-bottom:6px">${esc(T('Your booking'))}</h3>
<table width="100%" cellpadding="0" cellspacing="0" style="font-size:15px">
${row(esc(T('Booking reference')), esc(b.ref))}
${row(esc(T('Tour')), esc(tourTitle))}
${row(esc(T('Start date')), esc(date))}
${row(esc(T('Travellers')), esc(b.people))}
${b.unit_price_eur ? row(esc(b.season === 'winter' ? T('Price per person (winter season)') : b.season ? T('Price per person (summer season)') : T('Price per person')), m(b.unit_price_eur)) : ''}
${row(esc(T('Total price')), m(b.total_eur))}
${row(esc(T('Deposit to pay now ({pct}%)', { pct: esc(s.deposit_percent || 30) })), `<span style="color:#b5482c;font-size:18px">${m(b.deposit_eur)}</span>`)}
${row(esc(T('Balance (paid on arrival)')), m(b.total_eur - b.deposit_eur))}
</table>
<h3 style="color:#b5482c;border-bottom:2px solid #e9a23b;padding-bottom:6px;margin-top:28px">${esc(T('Deposit — bank transfer details'))}</h3>
<table width="100%" cellpadding="0" cellspacing="0" style="font-size:15px;background:#1e4632;color:#f3e6cf;border-radius:10px">
<tr><td style="padding:18px 20px"><table width="100%" style="color:#f3e6cf;font-size:15px">
${row(lab('Account holder'), esc(s.account_holder || '—'))}
${row(lab('Bank'), esc(s.bank_name || '—'))}
${row(lab('IBAN'), `<span style="font-family:Courier,monospace;letter-spacing:1px">${esc(s.iban || '— (set in Admin → Settings)')}</span>`)}
${row(lab('SWIFT / BIC'), `<span style="font-family:Courier,monospace">${esc(s.swift || '—')}</span>`)}
${row(lab('Amount'), `<span style="color:#e9a23b">${m(b.deposit_eur)}</span>`)}
${row(lab('Payment reference'), `<span style="color:#e9a23b">${esc(b.ref)}</span>`)}
</table></td></tr></table>
<p style="font-size:14px;color:#7a5a3a">${T('Please put the reference {ref} on the transfer and pay within {days} days. Then reply to this email with your transfer receipt.', { ref: `<b>${esc(b.ref)}</b>`, days: esc(s.deposit_deadline_days || 5) })} ${esc(T(s.cancellation_policy || ''))}</p>
${s.payment_instructions_extra ? `<p style="font-size:14px">${esc(s.payment_instructions_extra)}</p>` : ''}
<p>${s.phone ? T('Questions? Just reply to this email or message us on WhatsApp at {phone}.', { phone: esc(s.phone) }) : esc(T('Questions? Just reply to this email.'))}</p>
<p>${esc(T('Tanmirt (thank you) and see you in the mountains,'))}<br><b>${esc(s.signature_name || T('The Toubkal Leaders team'))}</b></p>`;
  return shell(s, inner, lang);
}

async function sendBookingEmail(b, aiNote) {
  const s = getSettings();
  const lang = i18n.CODES.includes(b.lang) ? b.lang : 'en';
  return send({
    to: b.email,
    subject: tt(lang, 'Booking {ref} – {tour} – deposit details', { ref: b.ref, tour: lang === 'en' ? b.tour_title : require('./translate').localize('tour', { id: b.tour_id, title: b.tour_title }, lang).title }),
    html: bookingEmailHtml(b, s, aiNote),
  });
}

async function notifyAdmin(subject, htmlInner) {
  const s = getSettings();
  const to = s.admin_notify_email || s.email;
  if (!to) return null;
  return send({ to, subject, html: shell(s, htmlInner) });
}

async function sendReply(to, name, text) {
  const s = getSettings();
  const inner = `<p style="margin-top:0">Azul ${esc(name || '')},</p>` +
    esc(text).split(/\n{2,}/).map(p => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('') +
    `<p>${esc(s.signature_name || 'The Toubkal Leaders team')}</p>`;
  return send({ to, subject: `Your message to ${s.site_name || 'Toubkal Leaders'}`, html: shell(s, inner), text });
}

module.exports = { send, sendBookingEmail, notifyAdmin, sendReply, bookingEmailHtml, esc, money };
