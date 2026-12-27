// Makes the PDF version of the free guides in every language from the guide pages:
//   node scripts/make-guides.js            (the site must run on http://localhost:3000, or set SITE=…)
// Needs Playwright with Chromium on your computer (not on the server). Output: public/guides/<name>-<lang>.pdf
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');
const { GUIDES } = require('../src/guides');
const SITE = (process.env.SITE || 'http://localhost:3000').replace(/\/$/, '');
const OUT = path.join(__dirname, '..', 'public', 'guides');
const LANGS = ['en', 'fr', 'nl', 'de', 'es'];

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1100, height: 1400 } });
  for (const g of Object.values(GUIDES)) for (const lang of LANGS) {
    await page.goto(`${SITE}${lang === 'en' ? '' : '/' + lang}/guides/${g.slug}`, { waitUntil: 'networkidle' });
    await page.evaluate(async () => {
      document.querySelectorAll('img[loading=lazy]').forEach(i => { i.loading = 'eager'; });
      await Promise.all([...document.images].map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; })));
      document.getElementById('loader')?.remove();
      // Smaller photos for a light PDF (email attachment): redraw each picture as a compressed JPEG.
      const shrink = (src, maxW) => new Promise(res => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => {
        const k = Math.min(1, maxW / im.naturalWidth), c = document.createElement('canvas'); c.width = im.naturalWidth * k; c.height = im.naturalHeight * k;
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); res(c.toDataURL('image/jpeg', 0.72)); }; im.onerror = () => res(src); im.src = src; });
      for (const i of document.querySelectorAll('.guide-tour img')) i.src = await shrink(i.src, 220);
      const hero = document.querySelector('.guide-hero');
      const bg = hero && getComputedStyle(hero).backgroundImage.match(/url\("?(.*?)"?\)/);
      if (bg) hero.style.backgroundImage = `url(${await shrink(bg[1], 1200)})`;
    });
    const file = path.join(OUT, `${g.pdf}-${lang}.pdf`);
    await page.pdf({ path: file, format: 'A4', printBackground: true, margin: { top: '12mm', bottom: '14mm', left: '0', right: '0' },
      displayHeaderFooter: true, headerTemplate: '<span></span>',
      footerTemplate: `<div style="font-size:8px;width:100%;text-align:center;color:#8a7a66">toubkalleader.com · <span class="pageNumber"></span>/<span class="totalPages"></span></div>` });
    console.log(path.basename(file), Math.round(fs.statSync(file).size / 1024) + ' KB');
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
