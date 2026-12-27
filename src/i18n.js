// Multilingual site: English at /, other languages under /fr, /nl, /de, /es.
//
// - Interface text: templates render in English, then for other languages every text node and a few
//   attributes are looked up in locales/<lang>.json. Numbers are placeholders ({0}, {1}…), so
//   "From €120 / person" and "From €240 / person" share one entry.
// - Content (tours, articles, team): stored translations from the `translations` table (src/translate.js).
// - Internal links are given the language prefix automatically.
const fs = require('fs');
const path = require('path');

const LANGS = {
  en: { name: 'English', short: 'EN', locale: 'en-GB', og: 'en_GB' },
  fr: { name: 'Français', short: 'FR', locale: 'fr-FR', og: 'fr_FR' },
  nl: { name: 'Nederlands', short: 'NL', locale: 'nl-NL', og: 'nl_NL' },
  de: { name: 'Deutsch', short: 'DE', locale: 'de-DE', og: 'de_DE' },
  es: { name: 'Español', short: 'ES', locale: 'es-ES', og: 'es_ES' },
};
const CODES = Object.keys(LANGS);
const OTHER = CODES.filter(c => c !== 'en');
const LOCALES_DIR = path.join(__dirname, '..', 'locales');

const dicts = {};
function loadDicts() {
  for (const c of OTHER) {
    const f = path.join(LOCALES_DIR, c + '.json');
    dicts[c] = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {};
  }
}
loadDicts();

const ENT = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&#34;': '"', '&nbsp;': ' ' };
const decode = s => s.replace(/&(amp|lt|gt|quot|#39|#34|nbsp);/g, m => ENT[m]);
const encode = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// "From €1,240 / person" → { key: "From €{0} / person", nums: ["1,240"] }
// Numbers and money amounts (€120, 1,240, 120 €, 1 240 €) count as one placeholder each.
const NUM = /(?:€\s?)?\d+(?:[.,:\u00a0\u202f]\d+)*(?:[\u00a0 ]?€)?/g;
function normalize(text) {
  const nums = [];
  // Existing {placeholders} (from code templates) are kept as they are.
  const key = text.replace(/[ \t\r\n]+/g, ' ').trim()
    .replace(new RegExp('\\{\\w+\\}|' + NUM.source, 'g'), m => m[0] === '{' ? m : `{${nums.push(m) - 1}}`);
  return { key, nums };
}
const fill = (tpl, nums) => tpl.replace(/\{(\d+)\}/g, (m, i) => nums[i] ?? m);

// Translate one interface string (plain text). Unknown strings come back unchanged.
function t(lang, text) {
  if (!text || lang === 'en' || !dicts[lang]) return text;
  const { key, nums } = normalize(String(text));
  const hit = dicts[lang][key];
  return hit ? fill(hit, nums) : text;
}

// Walk the translatable strings of rendered HTML. fn(rawText) returns a replacement or null.
const META_OK = /<meta (?:name="(?:description|twitter:title|twitter:description)"|property="og:(?:title|description|image:alt)") $/;
function walkHtml(html, fn) {
  // Leave <script>, <style>, <pre> and the text inside <textarea> alone (the <textarea> tag's placeholder is translated).
  return html.split(/(<(?:script|style|pre)\b[\s\S]*?<\/(?:script|style|pre)>|(?<=<textarea\b[^>]*>)[\s\S]*?(?=<\/textarea>))/i).map((part, i) => {
    if (i % 2) return part;
    return part
      .replace(/>([^<>]+)</g, (m, txt) => { const r = fn(txt); return r == null ? m : '>' + r + '<'; })
      .replace(/\b(placeholder|title|aria-label|alt|content)="([^"]*)"/g, (m, attr, val, off, all) => {
        if (attr === 'content' && !META_OK.test(all.slice(Math.max(0, off - 60), off))) return m;
        const r = fn(val); return r == null ? m : `${attr}="${r.trim()}"`;
      });
  }).join('');
}
// All interface strings in a page (decoded, trimmed), for building the dictionaries.
function extractStrings(html) {
  const out = [];
  walkHtml(html, raw => { const t = decode(raw).replace(/[ \t\r\n]+/g, ' ').trim(); if (/\p{L}/u.test(t)) out.push(t); return null; });
  return out;
}

// Translate rendered HTML: text nodes and placeholder/title/aria-label/alt attributes.
// <script>, <style>, <textarea> and <pre> blocks are left alone.
function translateHtml(html, lang) {
  if (lang === 'en' || !dicts[lang]) return html;
  const d = dicts[lang];
  const tr = raw => {
    const text = decode(raw);
    if (!/\p{L}/u.test(text)) return null;
    const { key, nums } = normalize(text);
    const hit = d[key];
    if (!hit) return null;
    const lead = raw.match(/^\s*/)[0], trail = raw.match(/\s*$/)[0];
    return lead + encode(fill(hit, nums)) + trail;
  };
  return walkHtml(html, tr);
}

// Add the language prefix to internal links and form actions.
const NO_PREFIX = /^\/(?:admin|api|img|css|js|uploads|favicon|rss\.xml|sitemap\.xml|robots\.txt|fr|nl|de|es)(?:[/?#.]|$)/;
const prefixPath = (lang, p) => (lang === 'en' || !p || !p.startsWith('/') || p.startsWith('//') || NO_PREFIX.test(p)) ? p : `/${lang}${p === '/' ? '' : p}`;
function rewriteLinks(html, lang) {
  if (lang === 'en') return html;
  return html.replace(/\b(href|action)="(\/[^"]*)"/g, (m, attr, url) => `${attr}="${prefixPath(lang, url)}"`);
}

// Express middleware: detect /xx prefix, strip it so the normal routes match, and post-process output.
function middleware(req, res, next) {
  const m = /^\/(fr|nl|de|es)(\/|$)/.exec(req.path);
  const lang = m ? m[1] : 'en';
  if (m) {
    if (req.path === `/${lang}/`) return res.redirect(301, `/${lang}` + req.url.slice(req.path.length));
    req.url = req.url.slice(3) || '/';
    if (!req.url.startsWith('/')) req.url = '/' + req.url;
  } else if (/^\/en(\/|$)/.test(req.path)) {
    return res.redirect(301, req.url.slice(3) || '/');
  }
  req.lang = lang;
  res.locals.lang = lang;
  res.locals.LANGS = LANGS;
  res.locals.langInfo = LANGS[lang];
  res.locals.t = text => t(lang, text);
  res.locals.L = p => prefixPath(lang, p);
  res.locals.jsI18n = () => JSON.stringify(jsDict(lang)).replace(/</g, '\\u003c');
  if (lang !== 'en') {
    const redirect = res.redirect.bind(res);
    res.redirect = (a, b) => typeof a === 'number' ? redirect(a, prefixPath(lang, b)) : redirect(prefixPath(lang, a));
    const render = res.render.bind(res);
    res.render = (view, opts, cb) => render(view, opts, (err, html) => {
      if (err) return cb ? cb(err) : req.next(err);
      html = rewriteLinks(translateHtml(html, lang), lang);
      return cb ? cb(null, html) : res.send(html);
    });
  }
  next();
}

// Strings used by public/js/main.js (sent to the browser as window.I18N on non-English pages).
const JS_KEYS = ['Please check your email address.', 'the Atlas', 'the Sahara', 'the dunes', 'Amnay is planning your journey', 'from €{0}', '{0} day(s)',
  'Sorry, the planner is resting. Please try the chat or contact us.', 'Per person (winter price)', 'Per person (summer price)',
  'Per person', 'Reserving…', 'Copied ✓', 'Guide · human', 'Amnay · AI', 'My email is {0}',
  'Easy', 'Easy – Moderate', 'Moderate', 'Moderate – Challenging', 'Challenging', 'Challenging (winter)'];
const jsDict = lang => lang === 'en' || !dicts[lang] ? {} : Object.fromEntries(JS_KEYS.filter(k => dicts[lang][k]).map(k => [k, dicts[lang][k]]));

module.exports = { JS_KEYS, jsDict, extractStrings, walkHtml, decode, encode, LANGS, CODES, OTHER, t, translateHtml, rewriteLinks, prefixPath, middleware, normalize, loadDicts, dicts, LOCALES_DIR };
