// Generates the default illustrated scenes in public/img (run: npm run art).
const fs = require('fs');
const path = require('path');
const OUT = path.join(__dirname, '..', 'public', 'img');
fs.mkdirSync(OUT, { recursive: true });
const W = 1600, H = 1000;

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function ridgePoints(seed, baseY, amp, peaks = 1, peakX = 0.5, rough = 0.5) {
  const r = rng(seed); const n = 65; const pts = [];
  for (let i = 0; i <= n; i++) {
    const x = (i / n) * W;
    const t = i / n;
    let y = baseY;
    // main peak(s)
    for (let p = 0; p < peaks; p++) {
      const px = peaks === 1 ? peakX : (p + 0.5) / peaks + (r() - 0.5) * 0.1;
      y -= amp * Math.exp(-Math.pow((t - px) / 0.17, 2)) * (p === 0 ? 1 : 0.75);
    }
    y -= amp * 0.25 * Math.sin(t * 9 + seed);
    y += (r() - 0.5) * amp * 0.18 * rough;
    pts.push([x, y]);
  }
  return pts;
}
const ptsToPath = pts => `M0 ${H} L` + pts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(' L') + ` L${W} ${H} Z`;

function mountain(seed, baseY, amp, color, opts = {}) {
  const pts = ridgePoints(seed, baseY, amp, opts.peaks || 1, opts.peakX ?? 0.5, opts.rough ?? 0.6);
  const id = `m${seed}`;
  let snow = '';
  if (opts.snowline) {
    const r = rng(seed + 7);
    const jag = [];
    for (let i = 0; i <= 40; i++) jag.push(`${(i / 40) * W} ${opts.snowline + (r() - 0.3) * 40 + (i % 2 ? 25 : 0)}`);
    snow = `<clipPath id="${id}c"><path d="${ptsToPath(pts)}"/></clipPath>
      <path clip-path="url(#${id}c)" fill="${opts.snowColor || '#f8f4ee'}" d="M0 0 L${W} 0 L${jag.reverse().join(' L')} Z"/>`;
  }
  // light side shading
  const shade = opts.shade ? `<path d="${ptsToPath(pts)}" fill="url(#shade)" opacity="${opts.shade}"/>` : '';
  return `<path d="${ptsToPath(pts)}" fill="${color}"/>${shade}${snow}`;
}

function dune(seed, baseY, amp, color, opts = {}) {
  const r = rng(seed);
  let d = `M0 ${H} L0 ${baseY}`;
  let x = 0;
  while (x < W) {
    const w = 260 + r() * 420;
    const peak = baseY - amp * (0.5 + r() * 0.6);
    d += ` Q${x + w * 0.55} ${peak} ${x + w} ${baseY + (r() - 0.5) * amp * 0.4}`;
    x += w;
  }
  d += ` L${W} ${H} Z`;
  const ridge = opts.ridge ? `<path d="${d}" fill="none" stroke="${opts.ridge}" stroke-width="3" opacity=".35"/>` : '';
  return `<path d="${d}" fill="${color}"/>${ridge}`;
}

function sky(stops) {
  return `<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient>`;
}
const sun = (cx, cy, r, c, glow = 0.35) => `<circle cx="${cx}" cy="${cy}" r="${r * 3}" fill="${c}" opacity="${glow * 0.3}"/><circle cx="${cx}" cy="${cy}" r="${r * 1.7}" fill="${c}" opacity="${glow * 0.5}"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="${c}"/>`;
function stars(seed, n, maxY = 600) {
  const r = rng(seed); let s = '';
  for (let i = 0; i < n; i++) s += `<circle cx="${(r() * W).toFixed(0)}" cy="${(r() * maxY).toFixed(0)}" r="${(r() * 1.8 + 0.3).toFixed(1)}" fill="#fff" opacity="${(r() * 0.7 + 0.3).toFixed(2)}"/>`;
  return s;
}
function milkyway() {
  return `<ellipse cx="900" cy="260" rx="900" ry="90" transform="rotate(-18 900 260)" fill="url(#mw)" opacity=".55"/>`;
}
const camelPath = 'M8 22 L14 17 L19 19 L21 29 Q25 37 32 35 Q38 19 48 17 Q58 19 62 33 Q70 33 74 39 L75 47 L73 70 L70 70 L70 51 L67 51 L65 70 L62 70 L61 50 L41 50 L39 70 L36 70 L36 52 L33 52 L31 70 L28 70 L28 46 Q22 42 20 36 L16 26 L10 26 Z';
function caravan(x, y, scale, color, n = 4) {
  let s = '';
  for (let i = 0; i < n; i++) s += `<path d="${camelPath}" fill="${color}" transform="translate(${x + i * 95 * scale} ${y + i * 6 * scale}) scale(${scale})"/>`;
  // walker
  s += `<g fill="${color}" transform="translate(${x - 30 * scale} ${y + 22 * scale}) scale(${scale})"><circle cx="8" cy="6" r="5"/><path d="M3 12 L13 12 L15 40 L11 40 L9 26 L7 40 L3 40 Z"/></g>`;
  return s;
}
function palm(x, y, s, c) {
  let fr = '';
  for (let a = -160; a <= -20; a += 28) fr += `<path d="M0 0 Q${Math.cos(a * Math.PI / 180) * 40} ${Math.sin(a * Math.PI / 180) * 40 - 10} ${Math.cos(a * Math.PI / 180) * 75} ${Math.sin(a * Math.PI / 180) * 30 + 25}" stroke="${c}" stroke-width="9" fill="none" stroke-linecap="round"/>`;
  return `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-4 0 Q6 90 -2 180 L10 180 Q16 90 5 0 Z" fill="${c}"/>${fr}</g>`;
}
function kasbah(x, y, s, c, light) {
  const tower = (tx, h, w = 60) => `<path d="M${tx} ${y} L${tx + 4} ${y - h} L${tx + w - 4} ${y - h} L${tx + w} ${y} Z" fill="${c}"/>` +
    [0, 1, 2, 3].map(i => `<rect x="${tx + 4 + i * (w - 8) / 4 + 2}" y="${y - h - 12}" width="${(w - 8) / 8}" height="12" fill="${c}"/>`).join('') +
    `<rect x="${tx + w / 2 - 5}" y="${y - h + 30}" width="10" height="16" fill="${light}"/><path d="M${tx + 12} ${y - h + 70} l8 -8 l8 8 l8 -8 l8 8" stroke="${light}" stroke-width="3" fill="none"/>`;
  return `<g transform="translate(${x} 0) scale(${s} 1)">${tower(0, 220)}<rect x="55" y="${y - 140}" width="170" height="140" fill="${c}"/>${tower(220, 260, 70)}${tower(120, 180, 55)}
    <rect x="80" y="${y - 100}" width="14" height="22" fill="${light}"/><rect x="180" y="${y - 90}" width="14" height="22" fill="${light}"/></g>`;
}
function houses(seed, x0, y0, n, c, light) {
  const r = rng(seed); let s = '';
  for (let i = 0; i < n; i++) {
    const w = 60 + r() * 70, h = 45 + r() * 45;
    const x = x0 + (i % 7) * 85 + r() * 20, y = y0 - Math.floor(i / 7) * 52 + (i % 7) * 6;
    s += `<rect x="${x}" y="${y - h}" width="${w}" height="${h}" fill="${c}"/><rect x="${x}" y="${y - h}" width="${w}" height="6" fill="${light}" opacity=".35"/>`;
    s += `<rect x="${x + w * 0.3}" y="${y - h * 0.65}" width="9" height="12" fill="#2a1d14" opacity=".7"/>`;
    if (r() > 0.5) s += `<rect x="${x + w * 0.65}" y="${y - h * 0.65}" width="9" height="12" fill="#2a1d14" opacity=".7"/>`;
  }
  return s;
}
function trees(seed, n, y0, spread, c) {
  const r = rng(seed); let s = '';
  for (let i = 0; i < n; i++) { const x = r() * W, y = y0 + r() * spread, rad = 18 + r() * 26; s += `<circle cx="${x}" cy="${y}" r="${rad}" fill="${c}"/><circle cx="${x - rad * .4}" cy="${y - rad * .3}" r="${rad * .6}" fill="${c}"/>`; }
  return s;
}
function cedars(seed, n, y0, c) {
  const r = rng(seed); let s = '';
  for (let i = 0; i < n; i++) { const x = r() * W, y = y0 + r() * 120, h = 70 + r() * 90; s += `<path d="M${x} ${y - h} L${x - h * .35} ${y} L${x + h * .35} ${y} Z" fill="${c}"/><path d="M${x} ${y - h * 1.15} L${x - h * .25} ${y - h * .45} L${x + h * .25} ${y - h * .45} Z" fill="${c}"/>`; }
  return s;
}
function tents(x, y, c, light) {
  let s = '';
  [[0, 1], [150, .8], [270, .9], [400, .7]].forEach(([dx, k]) => {
    s += `<path d="M${x + dx} ${y} L${x + dx + 60 * k} ${y - 55 * k} L${x + dx + 130 * k} ${y} Z" fill="${c}"/><path d="M${x + dx + 52 * k} ${y} L${x + dx + 60 * k} ${y - 30 * k} L${x + dx + 70 * k} ${y} Z" fill="${light}"/>`;
  });
  s += `<circle cx="${x + 220}" cy="${y + 30}" r="40" fill="#ffb347" opacity=".25"/><path d="M${x + 205} ${y + 35} Q${x + 220} ${y} ${x + 235} ${y + 35} Z" fill="#ffb347"/>`;
  return s;
}

function svg(defsExtra, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice">
<defs>${defsExtra}
<linearGradient id="shade" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity=".18"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".25"/></linearGradient>
<radialGradient id="mw"><stop offset="0" stop-color="#c9b8ff"/><stop offset="1" stop-color="#c9b8ff" stop-opacity="0"/></radialGradient>
</defs>
<rect width="${W}" height="${H}" fill="url(#sky)"/>
${body}
</svg>`;
}

const scenes = {
  'scene-toubkal': svg(sky([[0, '#1d2b5a'], [0.45, '#b5482c'], [0.75, '#e9a23b'], [1, '#f3d6a0']]),
    sun(1180, 430, 55, '#ffd27a', 0.6) +
    mountain(11, 560, 380, '#4a3a6b', { peakX: 0.42, snowline: 330, snowColor: '#f7e6d6', shade: 1 }) +
    mountain(12, 700, 260, '#3a2a4f', { peakX: 0.75, snowline: 520, snowColor: '#e8cfc4', shade: 1 }) +
    mountain(13, 820, 140, '#2a1d38', { peaks: 3 }) + mountain(14, 930, 70, '#1a1226', { peaks: 4 })),
  'scene-winter': svg(sky([[0, '#0f1530'], [0.6, '#2c4a8a'], [1, '#9fc0e8']]),
    stars(3, 120, 400) + `<circle cx="1250" cy="180" r="48" fill="#f3e6cf"/><circle cx="1268" cy="168" r="44" fill="#152248"/>` +
    mountain(21, 620, 420, '#c7d6ee', { peakX: 0.45, snowline: 560, snowColor: '#ffffff', shade: 1 }) +
    mountain(22, 760, 250, '#8ea6cf', { peakX: 0.2, snowline: 700, snowColor: '#eef4ff', shade: 1 }) +
    mountain(23, 880, 120, '#3a5486', { peaks: 3 }) + mountain(24, 960, 60, '#1d2b5a', { peaks: 5 })),
  'scene-atlas-valley': svg(sky([[0, '#7fb2d9'], [0.6, '#cfe3e8'], [1, '#f3e6cf']]),
    sun(300, 200, 45, '#fff4c9', 0.5) +
    mountain(31, 520, 330, '#8a7ba6', { peakX: 0.6, snowline: 280, shade: 1 }) +
    mountain(32, 650, 220, '#7c6a52', { peakX: 0.25, shade: 1 }) +
    mountain(33, 760, 140, '#5c6b3a', { peaks: 2 }) +
    houses(5, 560, 760, 14, '#a86a45', '#f3e6cf') + trees(34, 26, 780, 120, '#3f5a2c') +
    mountain(35, 940, 60, '#2f4222', { peaks: 6 })),
  'scene-village': svg(sky([[0, '#e9a23b'], [0.5, '#f3c98b'], [1, '#f3e6cf']]),
    sun(1250, 300, 60, '#fff1c1', 0.5) +
    mountain(41, 560, 300, '#b07a59', { peakX: 0.3, snowline: 300, snowColor: '#fbefe0', shade: 1 }) +
    mountain(42, 720, 200, '#8f5a3c', { peakX: 0.8, shade: 1 }) +
    houses(9, 250, 800, 21, '#b5482c', '#f3e6cf') + houses(10, 800, 870, 14, '#9c4a2c', '#f3e6cf') +
    trees(43, 22, 860, 110, '#4f6b3a') + mountain(44, 980, 40, '#3b2a1f', { peaks: 7 })),
  'scene-mgoun': svg(sky([[0, '#2a1d38'], [0.5, '#7a2e1f'], [1, '#e9a23b']]),
    sun(380, 460, 50, '#ffcf70', 0.6) +
    mountain(51, 600, 330, '#8f3d26', { peaks: 2, snowline: 380, snowColor: '#f0d2b8', shade: 1 }) +
    mountain(52, 760, 220, '#6e2c1c', { peakX: 0.7, shade: 1 }) +
    mountain(53, 870, 120, '#4a1d14', { peaks: 3 }) + mountain(54, 960, 60, '#2a100b', { peaks: 5 })),
  'scene-lake': svg(sky([[0, '#4f86b8'], [0.6, '#c9e0ea'], [1, '#f3e6cf']]),
    mountain(61, 540, 340, '#7a6b8f', { peakX: 0.5, snowline: 300, shade: 1 }) +
    mountain(62, 680, 220, '#6b5a45', { peakX: 0.15, shade: 1 }) + mountain(63, 700, 200, '#5d4c3a', { peakX: 0.85, shade: 1 }) +
    `<ellipse cx="800" cy="790" rx="560" ry="90" fill="#2f8fa3"/><ellipse cx="800" cy="780" rx="480" ry="60" fill="#56b6c4" opacity=".6"/>` +
    mountain(64, 960, 90, '#4f6b3a', { peaks: 4 })),
  'scene-dunes': svg(sky([[0, '#f0b35a'], [0.6, '#f6d39a'], [1, '#fbe9c6']]),
    sun(1150, 300, 70, '#fff3d2', 0.7) +
    dune(71, 640, 160, '#e8a25a', { ridge: '#fff' }) + dune(72, 740, 170, '#d98a3f', { ridge: '#fff' }) +
    dune(73, 860, 160, '#c4702e', { ridge: '#fff' }) + dune(74, 960, 90, '#a65a22')),
  'scene-camels': svg(sky([[0, '#5b2a4a'], [0.45, '#b5482c'], [0.8, '#e9a23b'], [1, '#f6c77a']]),
    sun(800, 600, 80, '#ffd88a', 0.7) +
    dune(81, 650, 120, '#c26a35') + dune(82, 760, 150, '#a4542a') +
    caravan(560, 600, 1.15, '#3a1a12', 4) + dune(83, 900, 120, '#7a3a1d') + dune(84, 980, 60, '#4a210f')),
  'scene-camp': svg(sky([[0, '#070b1d'], [0.6, '#1d2b5a'], [1, '#3b3a6b']]),
    milkyway() + stars(8, 260, 650) +
    dune(91, 700, 140, '#2b2546') + dune(92, 820, 120, '#3a2c3f') +
    tents(520, 850, '#1a1020', '#ffb347') + dune(93, 960, 60, '#22182a')),
  'scene-kasbah': svg(sky([[0, '#e07a3a'], [0.6, '#f3b36a'], [1, '#f8dcae']]),
    sun(1250, 330, 60, '#fff0c8', 0.5) +
    mountain(101, 650, 220, '#b8875a', { peaks: 2, shade: 1 }) +
    kasbah(560, 860, 1.6, '#9a4a26', '#3b1a0d') + palm(330, 700, 1.1, '#3f4a22') + palm(1180, 720, 1, '#3f4a22') + palm(1330, 740, 0.9, '#33401c') +
    `<rect x="0" y="860" width="${W}" height="140" fill="#7a3a1d"/>` + trees(102, 18, 880, 60, '#4f6b3a')),
  'scene-cedar': svg(sky([[0, '#6fa3c7'], [0.7, '#d2e6e4'], [1, '#eef1e4']]),
    mountain(111, 600, 260, '#8b9bb5', { peaks: 2, snowline: 420, shade: 1 }) +
    mountain(112, 760, 160, '#5d7a5a', { peaks: 3 }) + cedars(113, 34, 760, '#2f4a32') + cedars(114, 30, 860, '#20361f') +
    `<rect x="0" y="960" width="${W}" height="40" fill="#1a2b18"/>`),
};

// Transparent parallax layers for the homepage hero
const layer = body => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMax slice">${body}</svg>`;
Object.assign(scenes, {
  'hero-m1': layer(mountain(201, 600, 420, '#5a4a7d', { peakX: 0.62, snowline: 330, snowColor: '#fbeee3', shade: 1 })),
  'hero-m2': layer(mountain(202, 730, 260, '#3e2f5c', { peakX: 0.22, snowline: 560, snowColor: '#e8d3cf', shade: 1 })),
  'hero-m3': layer(mountain(203, 840, 150, '#2a1f40', { peaks: 3 }) + houses(204, 1000, 880, 9, '#4a2c3a', '#e9a23b')),
  'hero-m4': layer(mountain(205, 950, 70, '#170f24', { peaks: 5 })),
  'hero-d1': layer(dune(301, 660, 150, '#d98a3f', { ridge: '#ffe2b0' })),
  'hero-d2': layer(dune(302, 770, 170, '#b8612c', { ridge: '#ffd29a' }) + caravan(900, 690, 1, '#3a1a12', 4)),
  'hero-d3': layer(dune(303, 890, 140, '#8a3f1c', { ridge: '#f0a060' })),
  'hero-d4': layer(dune(304, 975, 60, '#4a210f')),
});
for (const [name, content] of Object.entries(scenes)) fs.writeFileSync(path.join(OUT, `${name}.svg`), content);
console.log('Generated', Object.keys(scenes).length, 'scenes in', OUT);
