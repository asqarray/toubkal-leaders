// Social media package generator: renders every Instagram / Facebook visual from HTML templates
// in the Toubkal Leaders identity, at the exact pixel sizes each platform expects.
//   node social/_build/make.js            (needs Playwright; photos come from public/img)
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(__dirname, '..');
const HTML = path.join(__dirname, 'html');
const img = p => 'file://' + path.join(ROOT, 'public', p);
const fontsCss = fs.readFileSync(path.join(__dirname, 'fonts', 'fonts.css'), 'utf8').replace(/url\(([^)]+)\)/g, (m, f) => `url(file://${path.join(__dirname, 'fonts', f)})`);
const SITE = 'toubkalleader.com';

const LOGO = `<svg viewBox="0 0 64 64" class="logo"><path d="M32 2 L62 32 L32 62 L2 32 Z" fill="#1e4632"/><path d="M32 7 L57 32 L32 57 L7 32 Z" fill="none" stroke="#e9a23b" stroke-width="2"/><path d="M22 16 Q32 24 42 16 M32 20 V44 M22 48 Q32 40 42 48" stroke="#e9a23b" stroke-width="4" fill="none" stroke-linecap="round"/></svg>`;
const BAND = img('img/band.svg');
const TILE = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120"><g fill="none" stroke="#e9a23b" stroke-width="1.4" opacity=".22"><path d="M60 8 L112 60 L60 112 L8 60 Z"/><path d="M60 30 L90 60 L60 90 L30 60 Z"/><path d="M60 50 L70 60 L60 70 L50 60 Z" fill="#e9a23b"/></g></svg>')}`;
const TILE_TERRA = TILE.replace(/%23e9a23b/g, '%23b5482c');

const CSS = `${fontsCss}
:root { --green:#1e4632; --green2:#2d6a4a; --night:#0f2419; --saffron:#e9a23b; --saffron2:#f6c77a; --terra:#b5482c; --henna:#7a2e1f; --sand:#f3e6cf; --paper:#fffaf1; --olive:#4f6b3a; --ink:#2a1d14; --muted:#7a5a3a; }
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: var(--w); height: var(--h); overflow: hidden; }
body { font-family: 'Nunito Sans', sans-serif; color: var(--paper); background: var(--green); position: relative; -webkit-font-smoothing: antialiased; }
.head { font-family: 'Marcellus', serif; font-weight: 400; line-height: 1.05; letter-spacing: .005em; }
.tif { font-family: 'Noto Sans Tifinagh', sans-serif; }
.photo { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.shade { position: absolute; inset: 0; background: linear-gradient(180deg, rgba(15,36,25,.6) 0%, rgba(15,36,25,0) 20%, rgba(15,36,25,.05) 34%, rgba(15,36,25,.7) 52%, rgba(15,36,25,.92) 70%, rgba(15,36,25,.97) 100%); }
.shade.top { background: linear-gradient(180deg, rgba(15,36,25,.9) 0%, rgba(15,36,25,.55) 34%, rgba(15,36,25,0) 60%, rgba(15,36,25,.25) 100%); }
.band { position: absolute; left: 0; right: 0; height: 42px; background: url(${BAND}) repeat-x; background-size: auto 42px; }
.brand { position: absolute; display: flex; align-items: center; gap: 18px; }
.brand .logo { width: 70px; height: 70px; filter: drop-shadow(0 4px 10px rgba(0,0,0,.35)); }
.brand .wm { font-family: 'Marcellus', serif; font-size: 34px; letter-spacing: 4px; line-height: 1; }
.brand .wm small { display: block; font-family: 'Nunito Sans'; font-size: 15px; letter-spacing: 5px; color: var(--saffron); margin-top: 7px; font-weight: 800; }
.eyebrow { text-shadow: 0 2px 12px rgba(0,0,0,.45); font-weight: 900; letter-spacing: 6px; text-transform: uppercase; color: var(--saffron); font-size: 26px; }
.pill { display: inline-flex; align-items: center; gap: 12px; background: var(--saffron); color: var(--ink); font-weight: 900; border-radius: 999px; padding: 16px 30px; font-size: 30px; }
.pill.ghost { background: rgba(255,250,241,.12); color: var(--paper); border: 2px solid rgba(255,250,241,.5); }
.meta { display: flex; gap: 14px; flex-wrap: wrap; }
.meta span { background: rgba(255,250,241,.14); border: 1px solid rgba(255,250,241,.35); border-radius: 999px; padding: 10px 22px; font-weight: 800; font-size: 24px; backdrop-filter: blur(4px); }
.site { position: absolute; font-weight: 800; letter-spacing: 3px; font-size: 22px; color: var(--sand); }
.yaz { font-family: 'Noto Sans Tifinagh'; color: var(--saffron); }
`;

const page = (w, h, body, extraCss = '') => `<!doctype html><html><head><meta charset="utf-8"><style>${CSS} :root{--w:${w}px;--h:${h}px} ${extraCss}</style></head><body>${body}</body></html>`;

// ------------------------------------------------------------------ templates
// Full-bleed photo with title at the bottom: tours and destinations.
function photoPost({ photo, pos = 'center', eyebrow, title, sub, meta = [], price, cta = 'Book at ' + SITE, tif = 'ⵣ' }) {
  return page(1080, 1350, `
  <img class="photo" src="${img(photo)}" style="object-position:${pos}">
  <div class="shade"></div>
  <div class="brand" style="left:60px;top:56px">${LOGO}<div class="wm">TOUBKAL LEADERS<small>TREKS · SAHARA</small></div></div>
  <div style="position:absolute;right:60px;top:52px;font-size:64px" class="yaz">${tif}</div>
  <div style="position:absolute;left:60px;right:60px;bottom:120px">
    <div class="eyebrow">${eyebrow}</div>
    <h1 class="head" style="font-size:${title.length > 26 ? 84 : 100}px;margin:18px 0 20px">${title}</h1>
    ${sub ? `<p style="font-size:31px;line-height:1.4;color:#f3e6cf;max-width:900px;margin-bottom:28px">${sub}</p>` : ''}
    <div class="meta" style="margin-bottom:30px">${meta.map(m => `<span>${m}</span>`).join('')}</div>
    <div style="display:flex;gap:18px;align-items:center">${price ? `<span class="pill">${price}</span>` : ''}<span class="pill ghost">${cta}</span></div>
  </div>
  <div class="band" style="bottom:0"></div>`);
}

// Sand card with the photo in an Amazigh arch: culture, team, values.
function archPost({ photo, pos = 'center', eyebrow, title, text, tif = 'ⵣ', footer = SITE }) {
  return page(1080, 1350, `
  <div style="position:absolute;inset:0;background:var(--sand) url('${TILE_TERRA}');background-size:150px"></div>
  <div class="band" style="top:0"></div>
  <div style="position:absolute;left:140px;right:140px;top:110px;height:640px;border-radius:400px 400px 22px 22px;overflow:hidden;border:10px solid var(--paper);box-shadow:0 30px 60px -25px rgba(42,29,20,.55)">
    <img class="photo" src="${img(photo)}" style="object-position:${pos}"></div>
  <div style="position:absolute;left:50%;top:700px;transform:translateX(-50%);width:110px;height:110px;background:var(--green);border-radius:50%;display:grid;place-items:center;border:6px solid var(--sand)"><span class="yaz" style="font-size:56px">${tif}</span></div>
  <div style="position:absolute;left:90px;right:90px;top:840px;text-align:center;color:var(--ink)">
    <div class="eyebrow" style="color:var(--terra)">${eyebrow}</div>
    <h1 class="head" style="font-size:70px;margin:14px 0 18px;color:var(--green)">${title}</h1>
    <p style="font-size:29px;line-height:1.45;color:var(--muted)">${text}</p>
  </div>
  <div class="site" style="left:0;right:0;bottom:40px;text-align:center;color:var(--green)">${footer.toUpperCase()}</div>`);
}

// Green list card with the carpet pattern: tips and carousels.
function listPost({ eyebrow, title, items, page: pg, total, foot = 'Save this post for your trip ✦', w = 1080, h = 1350 }) {
  return page(w, h, `
  <div style="position:absolute;inset:0;background:var(--green) url('${TILE}');background-size:150px"></div>
  <div class="band" style="top:0"></div>
  <div style="position:absolute;left:80px;right:80px;top:42px;bottom:170px;display:flex;flex-direction:column;justify-content:center">
    <div class="eyebrow" style="font-size:30px">${eyebrow}</div>
    <h1 class="head" style="font-size:96px;margin:18px 0 50px">${title}</h1>
    <ul style="list-style:none;display:grid;gap:24px">${items.map(i => `<li style="display:flex;gap:26px;align-items:flex-start;font-size:40px;line-height:1.3;background:rgba(255,250,241,.07);border:1px solid rgba(233,162,59,.35);border-radius:22px;padding:28px 32px"><span class="yaz" style="font-size:40px;line-height:1.3">ⵣ</span><span>${i}</span></li>`).join('')}</ul>
  </div>
  <div style="position:absolute;left:80px;right:80px;bottom:70px;display:flex;justify-content:space-between;align-items:center">
    <div class="brand" style="position:static">${LOGO.replace('class="logo"', 'class="logo" style="width:56px;height:56px"')}<div class="wm" style="font-size:26px">TOUBKAL LEADERS<small style="font-size:13px">${foot}</small></div></div>
    ${pg ? `<div style="font-weight:900;font-size:26px;color:var(--saffron)">${pg} / ${total}</div>` : ''}
  </div>`);
}

// Carousel cover: photo with a big title.
function coverPost({ photo, pos, eyebrow, title, swipe = 'Swipe →' }) {
  return page(1080, 1350, `
  <img class="photo" src="${img(photo)}" style="object-position:${pos}"><div class="shade top"></div>
  <div style="position:absolute;left:70px;right:70px;top:90px">
    <div class="eyebrow">${eyebrow}</div>
    <h1 class="head" style="font-size:112px;margin-top:20px">${title}</h1></div>
  <div style="position:absolute;left:70px;bottom:110px" class="pill">${swipe}</div>
  <div class="brand" style="right:70px;bottom:100px">${LOGO}</div>
  <div class="band" style="bottom:0"></div>`);
}

// Seasons chart.
function seasonPost() {
  const months = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
  const trek = [1, 1, 2, 3, 3, 2, 2, 2, 3, 3, 2, 1];   // 1 winter climb, 2 good, 3 best
  const desert = [2, 3, 3, 3, 2, 1, 0, 0, 2, 3, 3, 2];
  const cell = (v, kind) => {
    const c = kind === 'trek' ? ['#9db3c7', '#9db3c7', '#8fb06a', '#e9a23b'][v] : ['#5a3a2a', '#8a5a3a', '#c98a4a', '#e9a23b'][v];
    return `<td><div style="height:96px;border-radius:14px;background:${c};opacity:${v === 0 ? .35 : 1}"></div></td>`;
  };
  return page(1080, 1350, `
  <div style="position:absolute;inset:0;background:var(--green) url('${TILE}');background-size:150px"></div>
  <div class="band" style="top:0"></div>
  <div style="position:absolute;left:70px;right:70px;top:110px">
    <div class="eyebrow">Plan your trip</div>
    <h1 class="head" style="font-size:88px;margin:14px 0 56px">When to go:<br>mountains &amp; desert</h1>
    <table style="width:100%;border-spacing:8px 14px;font-weight:900;font-size:30px;color:var(--sand)">
      <tr><td></td>${months.map(m => `<td style="text-align:center">${m}</td>`).join('')}</tr>
      <tr><td style="width:180px;font-size:27px">⛰ Toubkal</td>${trek.map(v => cell(v, 'trek')).join('')}</tr>
      <tr><td style="font-size:27px">☀ Sahara</td>${desert.map(v => cell(v, 'desert')).join('')}</tr>
    </table>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:30px 34px;margin-top:56px;font-size:31px;line-height:1.35">
      <div><b style="color:var(--saffron)">■ Best</b> — Toubkal Apr–May &amp; Sep–Oct, Sahara Oct–Apr</div>
      <div><b style="color:#8fb06a">■ Good</b> — summer treks start early to beat the heat</div>
      <div><b style="color:#9db3c7">■ Winter climb</b> — Dec–Mar with crampons, ice axe &amp; winter guide</div>
      <div><b style="color:#8a5a3a">■ Hot</b> — Sahara Jun–Aug: short, early tours only</div>
    </div>
  </div>
  <div style="position:absolute;left:70px;right:70px;bottom:70px;display:flex;justify-content:space-between;align-items:center">
    <div class="brand" style="position:static">${LOGO.replace('class="logo"', 'class="logo" style="width:56px;height:56px"')}<div class="wm" style="font-size:26px">TOUBKAL LEADERS<small style="font-size:13px">${SITE.toUpperCase()}</small></div></div>
    <span class="pill" style="font-size:24px;padding:12px 24px">Save for later ✦</span></div>`);
}

// Stories (1080×1920). Top 250 px and bottom 340 px stay free for Instagram's interface.
function story({ photo, pos = 'center', eyebrow, title, sub, sticker = 'Link sticker here', price }) {
  return page(1080, 1920, `
  <img class="photo" src="${img(photo)}" style="object-position:${pos}"><div class="shade"></div>
  <div class="brand" style="left:70px;top:270px">${LOGO}<div class="wm">TOUBKAL LEADERS<small>TREKS · SAHARA</small></div></div>
  <div style="position:absolute;left:70px;right:70px;bottom:440px">
    <div class="eyebrow">${eyebrow}</div>
    <h1 class="head" style="font-size:108px;margin:18px 0 22px">${title}</h1>
    ${sub ? `<p style="font-size:36px;line-height:1.4;color:#f3e6cf;margin-bottom:30px">${sub}</p>` : ''}
    ${price ? `<span class="pill" style="font-size:34px">${price}</span>` : ''}
  </div>
  <div class="band" style="bottom:0"></div>`);
}
function storyCard({ bg = 'green', eyebrow, title, steps, foot }) {
  const dark = bg === 'green';
  return page(1080, 1920, `
  <div style="position:absolute;inset:0;background:${dark ? 'var(--green)' : 'var(--sand)'} url('${dark ? TILE : TILE_TERRA}');background-size:160px"></div>
  <div class="band" style="top:0"></div><div class="band" style="bottom:0"></div>
  <div style="position:absolute;left:80px;right:80px;top:250px;bottom:340px;display:flex;flex-direction:column;justify-content:center;color:${dark ? 'var(--paper)' : 'var(--ink)'}">
    <div class="yaz" style="font-size:110px;line-height:1">ⵣ</div>
    <div class="eyebrow" style="margin-top:26px;color:${dark ? 'var(--saffron)' : 'var(--terra)'}">${eyebrow}</div>
    <h1 class="head" style="font-size:110px;margin:20px 0 64px;color:${dark ? 'var(--paper)' : 'var(--green)'}">${title}</h1>
    <div style="display:grid;gap:40px">${steps.map((s, i) => `<div style="display:flex;gap:30px;align-items:center;font-size:44px;line-height:1.3"><span style="flex:none;width:92px;height:92px;border-radius:50%;background:var(--saffron);color:var(--ink);display:grid;place-items:center;font-weight:900;font-size:44px">${i + 1}</span><span>${s}</span></div>`).join('')}</div>
    <p style="margin-top:70px;font-size:38px;font-weight:800;color:${dark ? 'var(--saffron2)' : 'var(--terra)'}">${foot}</p>
  </div>`);
}

// Highlight covers: icon in the centre circle (Instagram shows a circle of the middle).
function highlight(icon, label, bg) {
  return page(1080, 1920, `
  <div style="position:absolute;inset:0;background:${bg} url('${TILE}');background-size:160px"></div>
  <div style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:620px;height:620px;border-radius:50%;background:var(--paper);display:grid;place-items:center;box-shadow:0 0 0 16px var(--saffron)">
    <div style="text-align:center;color:var(--green)"><div style="font-size:230px;line-height:1">${icon}</div><div class="head" style="font-size:56px;margin-top:6px">${label}</div></div></div>`);
}

function profile() {
  return page(1080, 1080, `
  <div style="position:absolute;inset:0;background:var(--green) url('${TILE}');background-size:150px"></div>
  <div style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);text-align:center">
    ${LOGO.replace('class="logo"', 'style="width:560px;height:560px;filter:drop-shadow(0 20px 40px rgba(0,0,0,.35))"')}
  </div>`);
}

function fbCover() {
  return page(1640, 624, `
  <img src="${img('img/photos/toubkal-ouanoukrim-4-days-1.webp')}" style="position:absolute;left:0;top:0;width:50%;height:100%;object-fit:cover;object-position:50% 40%">
  <img src="${img('img/photos/marrakech-merzouga-desert-3-days-1.webp')}" style="position:absolute;right:0;top:0;width:50%;height:100%;object-fit:cover;object-position:50% 60%">
  <div style="position:absolute;inset:0;background:linear-gradient(90deg,rgba(15,36,25,.25),rgba(15,36,25,.82) 38%,rgba(15,36,25,.82) 62%,rgba(15,36,25,.25))"></div>
  <div style="position:absolute;left:50%;top:50%;transform:translate(-50%,-52%);text-align:center;width:900px">
    ${LOGO.replace('class="logo"', 'style="width:110px;height:110px"')}
    <div class="head" style="font-size:72px;letter-spacing:6px;margin-top:14px">TOUBKAL LEADERS</div>
    <div class="eyebrow" style="font-size:22px;margin-top:12px">Toubkal treks · Sahara tours · Amazigh guides from Imlil</div>
    <div style="margin-top:22px;font-size:24px;font-weight:800;color:var(--sand);letter-spacing:2px">${SITE} · WhatsApp +212 671 455 266</div>
  </div>
  <div class="band" style="bottom:0;height:30px;background-size:auto 30px"></div>`);
}

function brandSheet() {
  const sw = (c, n, hex) => `<div style="text-align:center"><div style="width:170px;height:170px;border-radius:26px;background:${c};border:3px solid rgba(42,29,20,.12)"></div><b style="display:block;margin-top:12px;font-size:24px">${n}</b><span style="font-size:20px;color:var(--muted)">${hex}</span></div>`;
  return page(1600, 1100, `
  <div style="position:absolute;inset:0;background:var(--paper)"></div><div class="band" style="top:0"></div>
  <div style="position:absolute;left:80px;right:80px;top:90px;color:var(--ink)">
    <div style="display:flex;align-items:center;gap:26px">${LOGO.replace('class="logo"', 'style="width:120px;height:120px"')}<div><div class="head" style="font-size:66px;color:var(--green);letter-spacing:4px">TOUBKAL LEADERS</div><div class="eyebrow" style="color:var(--terra);font-size:22px">Brand identity for social media</div></div></div>
    <div style="display:flex;gap:30px;margin-top:56px">${sw('#1e4632', 'Atlas green', '#1E4632')}${sw('#e9a23b', 'Saffron', '#E9A23B')}${sw('#b5482c', 'Terracotta', '#B5482C')}${sw('#4f6b3a', 'Olive', '#4F6B3A')}${sw('#f3e6cf', 'Sand', '#F3E6CF')}${sw('#2a1d14', 'Ink', '#2A1D14')}</div>
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:40px;margin-top:56px">
      <div><div class="eyebrow" style="color:var(--terra);font-size:18px">Headlines</div><div class="head" style="font-size:58px;color:var(--green);margin-top:8px">Marcellus</div><div style="font-size:20px;color:var(--muted)">Titles, tour names, big words</div></div>
      <div><div class="eyebrow" style="color:var(--terra);font-size:18px">Text</div><div style="font-size:50px;font-weight:900;color:var(--green);margin-top:8px">Nunito Sans</div><div style="font-size:20px;color:var(--muted)">Details, prices, captions on images</div></div>
      <div><div class="eyebrow" style="color:var(--terra);font-size:18px">Tifinagh</div><div class="tif" style="font-size:58px;color:var(--green);margin-top:8px">ⵣ ⴰⵣⵓⵍ</div><div style="font-size:20px;color:var(--muted)">ⵣ symbol, Azul (hello) — accents only</div></div>
    </div>
    <div style="margin-top:50px;display:flex;gap:40px;align-items:center"><div style="flex:1;height:42px;background:url(${BAND}) repeat-x;background-size:auto 42px;border-radius:6px"></div><div style="font-size:21px;color:var(--muted);max-width:620px">Rug band and carpet diamonds from Amazigh weaving. Real photos only; warm, honest, local voice: <b>Azul</b> (hello), <b>Tanmirt</b> (thank you).</div></div>
  </div>`);
}

// ------------------------------------------------------------------ the package
const P = 'img/photos/';
const jobs = [
  // Instagram + Facebook feed posts (4:5, 1080×1350)
  ['feed/01-welcome.png', photoPost({ photo: P + 'toubkal-trek-3-days-1.webp', pos: '50% 40%', eyebrow: 'Azul · Welcome', title: 'Walk with the people of Toubkal', sub: 'Licensed Amazigh guides born in Imlil, at the foot of North Africa’s highest peak.', meta: ['⛰ Toubkal treks', '☀ Sahara tours', '🌍 EN · FR · NL · DE · ES'], cta: SITE })],
  ['feed/02-toubkal-2-days.png', photoPost({ photo: P + 'toubkal-ascent-2-days-6.webp', pos: '60% 50%', eyebrow: 'Mount Toubkal · 4,167 m', title: 'Toubkal Climb in 2 Days', sub: 'Summit North Africa’s highest peak from Marrakech, with a night at the refuge.', meta: ['2 days', 'Challenging', 'Night at the refuge'], price: 'From €120 pp' })],
  ['feed/03-toubkal-3-days.png', photoPost({ photo: P + 'toubkal-trek-3-days-2.webp', pos: '50% 50%', eyebrow: 'Our most popular trek', title: 'Toubkal Trek in 3 Days', sub: 'Better acclimatisation, a sunrise summit and Berber villages on the way.', meta: ['3 days', 'Moderate – challenging', 'Mule for your bags'], price: 'From €210 pp' })],
  ['feed/04-winter-ascent.png', photoPost({ photo: P + 'toubkal-ouanoukrim-4-days-1.webp', pos: '45% 50%', eyebrow: 'December – March', title: 'Winter Toubkal Ascent', sub: 'Snow, crampons and a winter-trained guide. The Atlas at its most beautiful.', meta: ['3 days', 'Crampons & ice axe included', 'Max 8 people'], price: 'From €240 pp', tif: '❄' })],
  ['feed/05-merzouga.png', photoPost({ photo: P + 'marrakech-merzouga-desert-3-days-1.webp', pos: '40% 50%', eyebrow: 'Sahara · Erg Chebbi', title: 'Camels, Dunes & Desert Camp', sub: 'Marrakech to Merzouga through kasbahs and gorges. Sunset camel ride, drums by the fire.', meta: ['3 or 4 days', 'Hotel pick-up', 'Private tent in camp'], cta: 'Prices at ' + SITE, tif: '☀' })],
  ['feed/06-erg-chigaga.png', photoPost({ photo: P + 'erg-chigaga-desert-4-days-6.webp', pos: '50% 50%', eyebrow: 'The wild Sahara', title: 'Erg Chigaga: the quiet dunes', sub: 'Far from the crowds, where the road ends and the real desert begins.', meta: ['4 days', '4×4 off-road', 'Fewer tourists'], cta: 'Prices at ' + SITE, tif: '☀' })],
  ['feed/07-mountains-and-sahara.png', photoPost({ photo: P + 'toubkal-and-sahara-7-days-7.webp', pos: '50% 40%', eyebrow: 'One week · Two worlds', title: 'Toubkal & the Sahara in 7 Days', sub: 'Stand on the roof of North Africa, then sleep under the desert stars.', meta: ['7 days', 'Summit + dunes', 'Door to door'], price: 'From €695 pp' })],
  ['feed/08-berber-villages.png', photoPost({ photo: P + 'atlas-berber-villages-trek-3-days-1.webp', pos: '40% 50%', eyebrow: 'Imlil valley', title: 'Berber Villages Trek', sub: 'Terraced fields, walnut trees and mint tea with the families of the valley.', meta: ['3 days', 'Easy – moderate', 'Homestay nights'], price: 'From €240 pp' })],
  ['feed/09-meet-the-guides.png', archPost({ photo: 'img/team/team-group.webp', pos: '50% 35%', eyebrow: 'Meet your guides', title: 'Born beneath Toubkal', text: 'Our licensed mountain guides grew up in Imlil. They have reached the summit hundreds of times, and they are trained in first aid and winter skills.' })],
  ['feed/10-azul.png', archPost({ photo: P + 'marrakech-merzouga-desert-4-days-2.webp', pos: '50% 40%', eyebrow: 'Amazigh culture', title: 'ⴰⵣⵓⵍ · Azul', text: 'Azul means “hello” in Tamazight, the language of the Amazigh people. And ⵣ, the symbol on our flag, means a free person. Come and say Azul to the mountains.', tif: 'ⵣ' })],
  ['feed/11-when-to-go.png', seasonPost()],
  ['feed/12-why-local-guides.png', archPost({ photo: P + 'toubkal-ascent-2-days-5.webp', pos: '50% 50%', eyebrow: 'Why travel with locals', title: 'Our home, your adventure', text: 'A guide, a cook and a muleteer from the valley, a night with an Amazigh family and tea on the trail. When you travel with us, you travel with our village.' })],
  ['feed/13-under-the-stars.png', photoPost({ photo: P + 'erg-chigaga-desert-4-days-4.webp', pos: '50% 50%', eyebrow: 'A night in the Sahara', title: 'A sky full of stars', sub: 'No lights, no noise: just the Milky Way above your tent.', meta: ['Desert camp', 'Drums by the fire', 'Sunrise on the dunes'], cta: SITE, tif: '✦' })],
  // Carousel: packing list (cover + 4 slides)
  ['carousel-packing-list/1-cover.png', coverPost({ photo: P + 'toubkal-winter-ascent-3-days-3.webp', pos: '50% 50%', eyebrow: 'Toubkal packing list', title: 'What to pack for Toubkal' })],
  ['carousel-packing-list/2-wear.png', listPost({ eyebrow: 'Clothing', title: 'Wear layers', items: ['Broken-in hiking boots', 'Breathable T-shirt + warm fleece', 'Down jacket – the refuge is cold at night', 'Waterproof jacket', 'Sun hat and a warm hat'], page: 2, total: 5 })],
  ['carousel-packing-list/3-daypack.png', listPost({ eyebrow: 'In your daypack', title: 'You carry only this', items: ['25–35 L daypack', '2 litres of water + purifying tablets', 'Sunglasses and sunscreen', 'Headtorch for the summit start', 'Snacks – we bring the lunch'], page: 3, total: 5 })],
  ['carousel-packing-list/4-mule.png', listPost({ eyebrow: 'Carried by our mule', title: 'Your main bag', items: ['Max 10 kg per person', 'Sleeping bag liner', 'Spare clothes and socks', 'Passport – needed at the refuge', 'Flip-flops for the refuge'], page: 4, total: 5 })],
  ['carousel-packing-list/5-winter.png', listPost({ eyebrow: 'December – March', title: 'Winter extras', items: ['Insulated boots that fit crampons', 'Thermal base layers', 'Warm gloves + spare pair', 'Goggles for snow glare', 'Crampons & ice axe: we provide them'], page: 5, total: 5, foot: 'Full list at ' + SITE })],
  // Stories (9:16)
  ['stories/01-toubkal.png', story({ photo: P + 'toubkal-trek-3-days-1.webp', pos: '50% 50%', eyebrow: 'Mount Toubkal · 4,167 m', title: 'The roof of North Africa', sub: '2, 3 or 4 days from Marrakech with Amazigh guides.', price: 'From €120 pp' })],
  ['stories/02-winter.png', story({ photo: P + 'toubkal-winter-ascent-3-days-2.webp', pos: '50% 50%', eyebrow: 'Winter season is open', title: 'Toubkal in the snow', sub: 'Crampons, ice axe and a winter guide included.', price: 'From €240 pp' })],
  ['stories/03-sahara.png', story({ photo: P + 'marrakech-merzouga-desert-3-days-4.webp', pos: '50% 50%', eyebrow: 'Sahara tours', title: 'Sunset on the dunes', sub: 'Merzouga, Zagora and Erg Chigaga from Marrakech.' })],
  ['stories/04-stars.png', story({ photo: P + 'erg-chigaga-desert-4-days-4.webp', pos: '50% 50%', eyebrow: 'Tonight in the desert', title: 'Sleep under the stars', sub: 'Our desert camps have no light pollution. Just you and the Milky Way.' })],
  ['stories/05-how-to-book.png', storyCard({ eyebrow: 'Booking is simple', title: 'How to book in 3 steps', steps: ['Choose your trip and date on ' + SITE, 'Get your booking email with the bank details', 'Pay a 30% deposit, the rest on arrival'], foot: 'Questions? WhatsApp +212 671 455 266' })],
  ['stories/06-ask-amnay.png', storyCard({ bg: 'sand', eyebrow: 'Ask our AI guide', title: 'Meet Amnay ✦', steps: ['Open the chat on ' + SITE, 'Ask anything: prices, seasons, difficulty', 'Talk to a real guide any time'], foot: 'In English, Français, Nederlands, Deutsch and Español' })],
  // Highlight covers
  ['highlights/treks.png', highlight('⛰', 'Treks', 'var(--green)')],
  ['highlights/sahara.png', highlight('☀', 'Sahara', 'var(--terra)')],
  ['highlights/winter.png', highlight('❄', 'Winter', 'var(--green)')],
  ['highlights/guides.png', highlight('ⵣ', 'Guides', 'var(--olive)')],
  ['highlights/reviews.png', highlight('★', 'Reviews', 'var(--terra)')],
  ['highlights/book.png', highlight('✦', 'Book', 'var(--green)')],
  // Profile, Facebook cover, brand sheet
  ['profile/profile-picture.png', profile()],
  ['facebook/cover-1640x624.png', fbCover()],
  ['brand/brand-identity.png', brandSheet()],
];

(async () => {
  fs.mkdirSync(HTML, { recursive: true });
  const browser = await chromium.launch();
  const only = process.argv[2];
  for (const [file, html] of jobs) {
    if (only && !file.includes(only)) continue;
    const w = +html.match(/--w:(\d+)px/)[1], h = +html.match(/--h:(\d+)px/)[1];
    const htmlFile = path.join(HTML, file.replace(/[\/]/g, '__').replace('.png', '.html'));
    fs.writeFileSync(htmlFile, html);
    const p = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    await p.goto('file://' + htmlFile, { waitUntil: 'load' });
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(150);
    const out = path.join(OUT, file);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    await p.screenshot({ path: out });
    await p.close();
    console.log('✓', file, `${w}×${h}`);
  }
  await browser.close();
})();
