/* Toubkal Leaders — front-end interactions & animations */
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---- loader
  addEventListener('load', () => setTimeout(() => $('#loader')?.classList.add('done'), 350));
  setTimeout(() => $('#loader')?.classList.add('done'), 2500);

  // ---- header & burger
  const header = $('.site-header');
  const onScroll = () => header && header.classList.toggle('scrolled', scrollY > 40);
  addEventListener('scroll', onScroll, { passive: true }); onScroll();
  $('.burger')?.addEventListener('click', () => $('.menu').classList.toggle('open'));

  // ---- languages: interface strings for scripts, switcher, and a one-time suggestion
  const LANG = document.documentElement.lang || 'en';
  const I18N = window.I18N || {};
  // T('Per person') or T('{0} travellers', 4): numbers become {0}, {1}… like on the server.
  window.T = (text, ...nums) => { const tpl = I18N[text] || text; return tpl.replace(/\{(\d+)\}/g, (m, i) => nums[i] ?? m); };
  const sw = $('.lang-switch');
  sw?.querySelector('.lang-btn').addEventListener('click', e => { e.stopPropagation(); sw.classList.toggle('open'); });
  document.addEventListener('click', () => sw?.classList.remove('open'));
  $$('.lang-menu a').forEach(a => a.addEventListener('click', () => { try { localStorage.setItem('tl_lang', a.dataset.lang); } catch {} }));
  try {
    const want = (navigator.languages || [navigator.language]).map(l => String(l).slice(0, 2).toLowerCase()).find(l => ['fr', 'nl', 'de', 'es', 'en'].includes(l));
    const link = want && want !== LANG && $(`.lang-menu a[data-lang="${want}"]`);
    if (link && !localStorage.getItem('tl_lang') && !sessionStorage.getItem('tl_lang_hide')) {
      const SUG = { fr: ['Ce site existe en français', 'Voir en français'], nl: ['Deze site is er ook in het Nederlands', 'Bekijk in het Nederlands'],
        de: ['Diese Seite gibt es auch auf Deutsch', 'Auf Deutsch ansehen'], es: ['Este sitio también está en español', 'Ver en español'], en: ['This site is available in English', 'View in English'] }[want];
      const bar = document.createElement('div'); bar.className = 'lang-suggest'; bar.setAttribute('lang', want);
      const msg = document.createElement('span'); msg.textContent = SUG[0];
      const go = document.createElement('a'); go.textContent = SUG[1]; go.href = link.href;
      go.addEventListener('click', () => localStorage.setItem('tl_lang', want));
      const close = document.createElement('button'); close.type = 'button'; close.setAttribute('aria-label', 'Close'); close.textContent = '×';
      close.addEventListener('click', () => { sessionStorage.setItem('tl_lang_hide', '1'); bar.hidden = true; });
      bar.append(msg, go, close);
      setTimeout(() => document.body.appendChild(bar), 1500);
    }
  } catch {}

  // ---- reveal on scroll + counters + journey path
  $$('.stagger').forEach(g => [...g.children].forEach((c, i) => c.style.setProperty('--i', i)));
  const io = new IntersectionObserver(entries => entries.forEach(e => {
    if (!e.isIntersecting) return;
    e.target.classList.add('in');
    if (e.target.dataset.count) countUp(e.target);
    io.unobserve(e.target);
  }), { threshold: .15, rootMargin: '0px 0px -40px 0px' });
  $$('.reveal, [data-count], .journey, .altitude').forEach(el => io.observe(el));
  function countUp(el) {
    const end = parseFloat(el.dataset.count), suf = el.dataset.suffix || '', dur = 1800, t0 = performance.now();
    const fmt = n => Math.round(n).toLocaleString(LANG === 'en' ? 'en-US' : LANG);
    const tick = t => { const p = Math.min((t - t0) / dur, 1); el.textContent = fmt(end * (1 - Math.pow(1 - p, 3))) + suf; if (p < 1) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }

  // ---- hero: two worlds, parallax, word swap, floating Tifinagh letters
  const hero = $('.hero');
  if (hero) {
    const worlds = $$('.world', hero), btns = $$('.switch button', hero), swap = $('.swap', hero);
    const words = { mountains: ['Toubkal', T('the Atlas'), '4,167 m'], desert: [T('the Sahara'), 'Erg Chebbi', T('the dunes')] };
    const texts = { mountains: $('[data-world-text="mountains"]', hero), desert: $('[data-world-text="desert"]', hero) };
    let current = 'mountains', wi = 0, timer;
    const show = w => {
      current = w;
      worlds.forEach(el => el.classList.toggle('off', el.dataset.world !== w));
      btns.forEach(b => b.classList.toggle('on', b.dataset.world === w));
      Object.entries(texts).forEach(([k, el]) => el && (el.hidden = k !== w));
      wi = 0; typeWord(words[w][0]);
    };
    function typeWord(word) {
      if (!swap) return;
      if (reduce) { swap.textContent = word; return; }
      let i = 0; swap.textContent = '';
      const iv = setInterval(() => { swap.textContent = word.slice(0, ++i); if (i >= word.length) clearInterval(iv); }, 70);
    }
    btns.forEach(b => b.addEventListener('click', () => { show(b.dataset.world); clearInterval(timer); }));
    setInterval(() => { wi = (wi + 1) % 3; typeWord(words[current][wi]); }, 3200);
    timer = setInterval(() => show(current === 'mountains' ? 'desert' : 'mountains'), 12000);
    show('mountains');
    if (!reduce) {
      const layers = $$('.layer', hero);
      let mx = 0, my = 0, sy = 0;
      hero.addEventListener('mousemove', e => { mx = e.clientX / innerWidth - .5; my = e.clientY / innerHeight - .5; });
      addEventListener('scroll', () => { sy = scrollY; }, { passive: true });
      const loop = () => {
        layers.forEach(l => { const d = parseFloat(l.dataset.depth || 0); l.style.transform = `translate3d(${-mx * d * 40}px, ${sy * d * .35 - my * d * 14}px, 0)`; });
        requestAnimationFrame(loop);
      };
      loop();
      const lettersBox = $('.letters', hero);
      const alphabet = 'ⴰⴱⴳⴷⴹⴻⴼⴽⵀⵃⵄⵅⵇⵉⵊⵍⵎⵏⵓⵔⵕⵖⵙⵚⵛⵜⵟⵡⵢⵣⵥ';
      for (let i = 0; i < 18; i++) {
        const s = document.createElement('span');
        s.textContent = alphabet[Math.floor(Math.random() * alphabet.length)];
        s.style.left = Math.random() * 100 + '%'; s.style.fontSize = 18 + Math.random() * 46 + 'px';
        s.style.animationDuration = 18 + Math.random() * 26 + 's'; s.style.animationDelay = -Math.random() * 40 + 's';
        lettersBox?.appendChild(s);
      }
    }
  }

  // ---- AI trip planner
  const planForm = $('#planner-form');
  if (planForm) planForm.addEventListener('submit', async e => {
    e.preventDefault();
    const out = $('#plan-result'), btn = planForm.querySelector('button[type=submit]');
    const fd = new FormData(planForm);
    const interests = fd.getAll('interest').join(', ') + (fd.get('extra') ? ', ' + fd.get('extra') : '');
    btn.disabled = true;
    out.innerHTML = `<p>${esc(T('Amnay is planning your journey'))} <span class="typing"><i></i><i></i><i></i></span></p>`;
    try {
      const r = await fetch('/api/plan', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ days: fd.get('days'), month: fd.get('month'), people: fd.get('people'), level: fd.get('level'), interests, lang: LANG }) });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Error');
      out.innerHTML = `<p style="font-size:1.1rem">${esc(data.intro || '')}</p>` + data.picks.map(p => `
        <a class="pick" href="${esc(p.url || '/tours/' + encodeURIComponent(p.slug))}"><img src="${esc(p.image)}" alt=""><div><h4>${esc(p.title)}</h4>
        <p>${esc(p.why || '')}</p><p><b style="color:var(--terra)">${esc(T('from €{0}', p.price))}</b> · ${esc(T('{0} day(s)', p.days))} · ${esc(T(p.difficulty || ''))}</p></div></a>`).join('') +
        (data.tips?.length ? `<ul class="tips">${data.tips.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : '');
    } catch (err) { out.innerHTML = `<p>${esc(T('Sorry, the planner is resting. Please try the chat or contact us.'))}</p>`; }
    btn.disabled = false;
  });

  // ---- booking price calculator
  const bf = $('#book-form');
  if (bf) {
    // Same rules as src/pricing.js: group-size tier, then winter price if the start date is in a winter month.
    const price = parseFloat(bf.dataset.price), winterPrice = parseFloat(bf.dataset.winterPrice) || 0;
    const pct = parseFloat(bf.dataset.deposit), cur = bf.dataset.currency || 'EUR';
    let tiers = []; try { tiers = JSON.parse(bf.dataset.tiers || '[]').filter(t => t && t.min).sort((a, b) => a.min - b.min); } catch {}
    const winterMonths = (bf.dataset.winterMonths || '12,1,2,3').split(',').map(Number);
    const fmt = n => new Intl.NumberFormat({ en: 'en-GB', fr: 'fr-FR', nl: 'nl-NL', de: 'de-DE', es: 'es-ES' }[LANG] || 'en-GB', { style: 'currency', currency: cur, minimumFractionDigits: Number.isInteger(n) ? 0 : 2 }).format(n);
    const unitFor = (n, winter) => {
      let tier = null;
      if (tiers.length) tier = n < tiers[0].min ? tiers[0] : (tiers.find(t => n >= t.min && (!t.max || n <= t.max)) || tiers[tiers.length - 1]);
      if (winter) { if (tier && tier.winter) return +tier.winter; if (winterPrice) return winterPrice; }
      return tier && tier.price ? +tier.price : price;
    };
    const calc = () => {
      const n = Math.max(1, parseInt(bf.people.value, 10) || 1);
      const m = /^\d{4}-(\d{2})/.exec(bf.start_date.value || '');
      const winter = m ? winterMonths.includes(parseInt(m[1], 10)) : false;
      const unit = unitFor(n, winter), total = Math.round(unit * n * 100) / 100;
      $('#t-unit-label').textContent = m ? (winter ? T('Per person (winter price)') : T('Per person (summer price)')) : T('Per person');
      $('#t-unit').textContent = fmt(unit);
      $('#t-total').textContent = fmt(total); $('#t-dep').textContent = fmt(Math.round(total * pct) / 100);
    };
    bf.people.addEventListener('input', calc); bf.start_date.addEventListener('input', calc); bf.start_date.addEventListener('change', calc); calc();
    const d = bf.start_date; const t = new Date(); t.setDate(t.getDate() + 2); d.min = t.toISOString().slice(0, 10);
    bf.addEventListener('submit', () => { const b = bf.querySelector('button[type=submit]'); b.disabled = true; b.textContent = T('Reserving…'); });
  }

  // ---- YouTube facades: swap the thumbnail for the player on click
  document.addEventListener('click', e => {
    const b = e.target.closest('.yt[data-yt]'); if (!b) return;
    const id = b.dataset.yt; if (!/^[\w-]{11}$/.test(id)) return;
    const f = document.createElement('iframe');
    f.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`;
    f.title = b.getAttribute('aria-label') || 'YouTube video';
    f.allow = 'accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen';
    f.allowFullscreen = true; b.replaceWith(f);
  });

  // ---- copy buttons
  $$('[data-copy]').forEach(b => b.addEventListener('click', () => {
    navigator.clipboard?.writeText(b.dataset.copy); const t = b.textContent; b.textContent = T('Copied ✓'); setTimeout(() => b.textContent = t, 1500);
  }));

  // ---- blog: reading progress & TOC highlight
  const prog = $('.progress');
  if (prog) addEventListener('scroll', () => {
    const h = document.documentElement; prog.style.width = (h.scrollTop / (h.scrollHeight - h.clientHeight)) * 100 + '%';
  }, { passive: true });
  const tocLinks = $$('.toc a');
  if (tocLinks.length) {
    const heads = $$('.prose h2');
    heads.forEach((h, i) => h.id = h.id || 'h-' + i);
    tocLinks.forEach((a, i) => heads[i] && (a.href = '#' + heads[i].id));
    const tio = new IntersectionObserver(es => es.forEach(e => {
      if (e.isIntersecting) tocLinks.forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + e.target.id));
    }), { rootMargin: '-20% 0px -70% 0px' });
    heads.forEach(h => tio.observe(h));
  }

  // ---- helpers
  function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function md(s) {
    let h = esc(s);
    h = h.replace(/\[([^\]]+)\]\(((?:\/|https?:\/\/)[^\s)]+)\)/g, (m, t, u) => `<a href="${u}"${u.startsWith('http') ? ' target="_blank" rel="noopener"' : ''}>${t}</a>`);
    h = h.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|\s)\*([^*\n]+)\*/g, '$1<i>$2</i>');
    const lines = h.split('\n'); let out = '', inList = false;
    for (const l of lines) {
      const m = l.match(/^\s*(?:[-•*]|\d+\.)\s+(.*)/);
      if (m) { if (!inList) { out += '<ul>'; inList = true; } out += `<li>${m[1]}</li>`; continue; }
      if (inList) { out += '</ul>'; inList = false; }
      if (l.trim()) out += `<p>${l}</p>`;
    }
    return out + (inList ? '</ul>' : '');
  }
  window.TL = { esc, md };

  // ---- chat widget
  const chat = $('#chat'), launch = $('#chat-launch');
  if (!chat) return;
  const msgs = $('.msgs', chat), form = $('form', chat), input = $('textarea', chat);
  let token = localStorage.getItem('tl_chat'), lastId = 0, polling, started = false;
  const render = list => list.forEach(m => {
    if (m.id <= lastId) return; lastId = m.id;
    const d = document.createElement('div'); d.className = 'msg ' + m.role;
    d.innerHTML = (m.role === 'admin' ? `<span class="who">${esc(T('Guide · human'))}</span>` : m.role === 'assistant' ? `<span class="who">${esc(T('Amnay · AI'))}</span>` : '') + md(m.content);
    msgs.appendChild(d);
    msgs.scrollTop = msgs.scrollHeight;
  });
  async function start() {
    if (started) return; started = true;
    const r = await fetch('/api/chat/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, lang: LANG }) });
    const data = await r.json();
    if (data.token) { token = data.token; localStorage.setItem('tl_chat', token); render(data.messages || []); }
    clearInterval(polling);
    polling = setInterval(poll, 5000);
  }
  async function poll() {
    if (!token || !chat.classList.contains('open')) return;
    try { const r = await fetch(`/api/chat/poll?token=${encodeURIComponent(token)}&after=${lastId}`); if (r.ok) render((await r.json()).messages); } catch {}
  }
  const open = () => { chat.classList.add('open'); launch.style.display = 'none'; start(); setTimeout(() => input.focus(), 300); };
  launch.addEventListener('click', open);
  $$('[data-open-chat]').forEach(b => b.addEventListener('click', e => { e.preventDefault(); open(); }));
  $('.close', chat).addEventListener('click', () => { chat.classList.remove('open'); launch.style.display = ''; });
  async function send(text) {
    if (!text.trim()) return;
    await start();
    const tmp = document.createElement('div'); tmp.className = 'msg user'; tmp.innerHTML = md(text); msgs.appendChild(tmp);
    const typing = document.createElement('div'); typing.className = 'msg assistant'; typing.innerHTML = '<span class="typing"><i></i><i></i><i></i></span>';
    msgs.appendChild(typing); msgs.scrollTop = msgs.scrollHeight;
    try {
      const email = $('.email-bar input', chat)?.value;
      const r = await fetch('/api/chat/message', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, content: text, after: lastId, email, page: location.pathname, lang: LANG }) });
      const data = await r.json();
      tmp.remove(); typing.remove();
      if (!r.ok) { const e = document.createElement('div'); e.className = 'msg assistant'; e.textContent = data.error || 'Error'; msgs.appendChild(e); return; }
      render(data.messages || []);
      if (data.mode === 'human') $('.email-bar', chat).hidden = false;
    } catch { typing.remove(); }
  }
  form.addEventListener('submit', e => { e.preventDefault(); const t = input.value; input.value = ''; send(t); });
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
  $$('.quick button', chat).forEach(b => b.addEventListener('click', () => send(b.textContent)));
  $('.email-bar button', chat)?.addEventListener('click', () => { const v = $('.email-bar input', chat).value; if (v) { send(T('My email is {0}').replace('{0}', v)); $('.email-bar', chat).hidden = true; } });
  if (token && sessionStorage.getItem('tl_chat_open')) open();

  // ---- welcome message: Amnay greets the visitor and offers the free guide (once; not again for 3 days if closed)
  const wel = $('#welcome');
  if (wel) {
    const closedAt = +localStorage.getItem('tl_welcome_closed') || 0;
    const skip = localStorage.getItem('tl_lead') || Date.now() - closedAt < 3 * 864e5 || sessionStorage.getItem('tl_chat_open');
    const hide = () => { wel.classList.remove('show'); setTimeout(() => { wel.hidden = true; }, 400); };
    let shown = false;
    const show = () => {
      if (shown || skip || chat.classList.contains('open')) return;
      shown = true; wel.hidden = false; requestAnimationFrame(() => wel.classList.add('show'));
    };
    if (!skip) {
      const delay = Math.max(2, +wel.dataset.delay || 8) * 1000, t0 = Date.now();
      setTimeout(show, delay);
      addEventListener('scroll', () => {
        const pct = scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight);
        if (pct > 0.45 && Date.now() - t0 > 3000) show();
      }, { passive: true });
    }
    $('.w-close', wel).addEventListener('click', () => { localStorage.setItem('tl_welcome_closed', Date.now()); hide(); });
    launch.addEventListener('click', hide);
    $('.w-chat', wel).addEventListener('click', hide);
    $('.w-form', wel).addEventListener('submit', async e => {
      e.preventDefault();
      const f = e.target, btn = $('button', f), email = f.email.value.trim();
      btn.disabled = true;
      try {
        const r = await fetch('/api/lead', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, guide: wel.dataset.guide, lang: LANG, page: location.pathname, token }) });
        const data = await r.json();
        if (!r.ok) { f.email.setCustomValidity(T('Please check your email address.')); f.email.reportValidity(); f.email.setCustomValidity(''); btn.disabled = false; return; }
        localStorage.setItem('tl_lead', '1');
        token = data.token; localStorage.setItem('tl_chat', token); started = false; lastId = 0; msgs.innerHTML = '';
        f.hidden = true; $('.w-small', wel).hidden = true; $('.w-done', wel).hidden = false;
        if (window.gtag) gtag('event', 'generate_lead', { method: 'free_guide', guide: wel.dataset.guide });
        setTimeout(() => { hide(); open(); }, 1800);
      } catch { btn.disabled = false; }
    });
  }
  addEventListener('beforeunload', () => chat.classList.contains('open') ? sessionStorage.setItem('tl_chat_open', 1) : sessionStorage.removeItem('tl_chat_open'));
})();
