// Email design built with MJML (https://mjml.io, github.com/mjmlio/mjml): it compiles to the table-based HTML that
// Gmail, Outlook, Apple Mail and phone mail apps all display correctly. Every email of the site uses this layout.
const mjml2html = require('mjml');

const C = { green: '#1e4632', saffron: '#e9a23b', terra: '#b5482c', olive: '#4f6b3a', sand: '#f3e6cf', paper: '#fffaf1', ink: '#2a1d14', muted: '#7a5a3a', line: '#e2cfa9' };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cache = new Map();

/**
 * Wrap the body of an email in the Toubkal Leaders design.
 *   s        site settings          lang      'en' | 'fr' | …
 *   body     MJML sections or plain HTML (plain HTML is put in one text block)
 *   T        translator for the guest's language
 *   preheader  the grey preview line mail apps show under the subject
 *   footerNote optional HTML (e.g. the unsubscribe link)
 */
function layout({ s, lang = 'en', body, T = x => x, preheader = '', footerNote = '' }) {
  const site = s.site_name || 'Toubkal Leaders';
  const base = (s.base_url || process.env.BASE_URL || '').replace(/\/$/, '');
  const isMjml = /^\s*<mj-/.test(body);
  const mj = `<mjml lang="${esc(lang)}">
<mj-head>
  <mj-title>${esc(site)}</mj-title>
  ${preheader ? `<mj-preview>${esc(preheader)}</mj-preview>` : ''}
  <mj-attributes>
    <mj-all font-family="Georgia, 'Times New Roman', serif" />
    <mj-text font-size="16px" line-height="1.6" color="${C.ink}" padding="6px 28px" />
    <mj-button background-color="${C.saffron}" color="${C.ink}" font-weight="bold" border-radius="999px" font-size="16px" inner-padding="14px 28px" />
    <mj-section padding="0" />
  </mj-attributes>
  <mj-style inline="inline">a { color: ${C.terra}; } .muted { color: ${C.muted}; font-size: 14px; } h2 { color: ${C.terra}; font-size: 20px; margin: 18px 0 6px; border-bottom: 2px solid ${C.saffron}; padding-bottom: 6px; font-weight: normal; }</mj-style>
</mj-head>
<mj-body background-color="${C.sand}" width="600px">
  <mj-section padding="20px 0 0"><mj-column></mj-column></mj-section>
  <mj-wrapper padding="0" border-radius="14px" background-color="${C.paper}" css-class="card">
    <mj-section background-color="${C.green}" padding="22px 0 18px" border-radius="14px 14px 0 0">
      <mj-column>
        <mj-text color="${C.saffron}" font-size="30px" line-height="1" padding="0 28px">ⵣ</mj-text>
        <mj-text color="${C.sand}" font-size="23px" letter-spacing="2px" padding="6px 28px 0">${esc(site.toUpperCase())}</mj-text>
        <mj-text color="${C.saffron}" font-size="11px" letter-spacing="3px" padding="2px 28px 0">${esc(T('TREKS · SAHARA · AMAZIGH HOSPITALITY'))}</mj-text>
      </mj-column>
    </mj-section>
    <mj-section padding="0" background-url="${base}/img/email-band.png" background-repeat="repeat" background-size="auto 10px" background-color="${C.saffron}"><mj-column>
      <mj-spacer height="10px" />
    </mj-column></mj-section>
    <mj-section padding="16px 0 22px"><mj-column>
      ${isMjml ? body : `<mj-text>${body}</mj-text>`}
    </mj-column></mj-section>
    <mj-section background-color="${C.ink}" padding="16px 0" border-radius="0 0 14px 14px">
      <mj-column>
        <mj-text color="${C.line}" font-size="13px" line-height="1.6">
          ${esc(site)} · ${esc(s.address || 'Imlil, High Atlas, Morocco')}<br>
          ${s.phone ? `${esc(T('Phone / WhatsApp'))}: ${esc(s.phone)} · ` : ''}${esc(s.email || '')}${base ? ` · <a href="${base}${lang === 'en' ? '' : '/' + lang}" style="color:${C.saffron}">${esc(base.replace(/^https?:\/\//, ''))}</a>` : ''}
          ${footerNote ? `<br><span style="color:#b9a789">${footerNote}</span>` : ''}
        </mj-text>
      </mj-column>
    </mj-section>
  </mj-wrapper>
  <mj-section padding="0 0 20px"><mj-column></mj-column></mj-section>
</mj-body>
</mjml>`;
  const key = mj;
  if (cache.has(key)) return cache.get(key);
  const out = mjml2html(mj, { validationLevel: 'soft', keepComments: false }).html;
  if (cache.size > 200) cache.clear();
  cache.set(key, out);
  return out;
}

// Building blocks for email bodies (all return MJML).
const text = html => `<mj-text>${html}</mj-text>`;
const heading = t => `<mj-text><h2>${esc(t)}</h2></mj-text>`;
const button = (label, url) => `<mj-button href="${esc(url)}">${esc(label)}</mj-button>`;
const note = html => `<mj-text><div style="background:${C.sand};border-left:4px solid ${C.saffron};padding:12px 16px;border-radius:6px;font-style:italic">${html}</div></mj-text>`;
const rows = (pairs, dark = false) => `<mj-table font-size="15px" padding="4px 28px" color="${dark ? C.sand : C.ink}" ${dark ? `container-background-color="${C.green}"` : ''}>
${pairs.filter(Boolean).map(([k, v]) => `<tr><td style="padding:7px ${dark ? '16px' : '0'};color:${dark ? C.line : C.muted};width:45%;vertical-align:top">${k}</td><td style="padding:7px ${dark ? '16px' : '0'};font-weight:bold">${v}</td></tr>`).join('\n')}
</mj-table>`;
const list = items => `<mj-text><ul style="margin:0;padding-left:20px">${items.map(i => `<li style="margin:4px 0">${i}</li>`).join('')}</ul></mj-text>`;
// A plain <img> at 100% width scales down on phones (mj-image keeps a fixed 600px cell in some clients).
const image = (src, alt, href) => {
  const img = `<img src="${esc(src)}" alt="${esc(alt)}" width="544" style="display:block;width:100%;max-width:544px;height:auto;border:0;border-radius:10px">`;
  return `<mj-text padding="10px 28px">${href ? `<a href="${esc(href)}">${img}</a>` : img}</mj-text>`;
};

module.exports = { layout, text, heading, button, note, rows, list, image, esc, C };
