/* Admin panel interactions */
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const csrf = $('meta[name=csrf]')?.content;
  const post = async (url, data) => {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-csrf-token': csrf }, body: JSON.stringify(data || {}) });
    const j = await r.json().catch(() => ({ error: 'Server error' }));
    if (!r.ok || j.error) throw new Error(j.error || 'Request failed');
    return j;
  };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---- AI rewrite buttons (data-ai = field name, data-instr = instruction)
  $$('.ai-btn[data-ai]').forEach(btn => btn.addEventListener('click', async () => {
    const form = btn.closest('form');
    const field = form.querySelector(`[name="${btn.dataset.ai}"]`);
    const title = form.querySelector('[name=title]')?.value || '';
    const ctx = `Title: ${title}\n\n${field.value || '(empty — write from scratch based on the title)'}`;
    btn.classList.add('busy'); btn.disabled = true; const label = btn.textContent; btn.textContent = '✦ Writing…';
    try {
      const { text } = await post('/admin/ai/rewrite', { text: ctx, instruction: btn.dataset.instr });
      if (confirm('Replace the current text with the AI version?\n\n' + text.slice(0, 600) + (text.length > 600 ? '…' : ''))) field.value = text.replace(/^```(?:markdown)?\n?|```$/g, '').trim();
    } catch (e) { alert(e.message); }
    btn.classList.remove('busy'); btn.disabled = false; btn.textContent = label;
  }));

  // ---- AI SEO fields for tours
  $('#ai-seo-tour')?.addEventListener('click', async e => {
    const f = e.target.closest('form'), b = e.target; b.classList.add('busy');
    try {
      const { text } = await post('/admin/ai/rewrite', {
        text: `Title: ${f.title.value}\nSummary: ${f.summary.value}\nCategory: ${f.category.value}\nDays: ${f.duration_days.value}`,
        instruction: 'Return ONLY JSON {"meta_title":"max 60 chars, include main keyword","meta_description":"max 155 chars, persuasive with call to action","keywords":"3-5 comma separated search keywords"} for this Morocco tour page.' });
      const j = JSON.parse(text.match(/\{[\s\S]*\}/)[0]);
      f.meta_title.value = j.meta_title || ''; f.meta_description.value = j.meta_description || ''; f.keywords.value = j.keywords || '';
      counters();
    } catch (err) { alert(err.message); }
    b.classList.remove('busy');
  });

  // ---- AI blog generator
  $('#gen-btn')?.addEventListener('click', async () => {
    const kw = $('#gen-kw').value.trim(); if (!kw) return alert('Enter a keyword');
    const st = $('#gen-status'), b = $('#gen-btn'); b.disabled = true;
    let secs = 0; const iv = setInterval(() => st.textContent = `✦ DeepSeek is researching and writing… ${++secs}s (usually 30–90 s)`, 1000);
    try {
      const p = await post('/admin/ai/generate-post', { keyword: kw, notes: $('#gen-notes').value });
      const f = $('#post-form');
      for (const k of ['title', 'slug', 'excerpt', 'meta_title', 'meta_description', 'tags', 'content']) if (p[k] && f[k]) f[k].value = p[k];
      f.keyword.value = kw;
      if (p.category) [...f.category.options].forEach(o => { if (o.text === p.category) o.selected = true; });
      st.textContent = '✓ Article generated. Review it, choose a picture and click Save.'; counters(); seoScore();
    } catch (e) { st.textContent = '⚠️ ' + e.message; }
    clearInterval(iv); b.disabled = false;
  });

  // ---- markdown preview
  $$('.md-preview').forEach(b => b.addEventListener('click', async () => {
    const f = b.closest('form'), out = $('#prev-' + b.dataset.for);
    if (out.innerHTML) { out.innerHTML = ''; return; }
    const r = await fetch('/admin/preview-md', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-csrf-token': csrf }, body: JSON.stringify({ md: f[b.dataset.for].value }) });
    out.innerHTML = await r.text();
  }));

  // ---- character counters & SEO score
  function counters() {
    $$('.cnt').forEach(c => {
      const field = c.closest('label').querySelector('input,textarea'), max = +c.dataset.max;
      const upd = () => { const n = field.value.length; c.textContent = `${n}/${max}`; c.style.color = n > max ? '#a8322a' : n > max * 0.7 ? '#4f6b3a' : '#7a6a5a'; };
      field.oninput = () => { upd(); seoScore(); }; upd();
    });
  }
  function seoScore() {
    const f = $('#post-form'), box = $('#seo-score'); if (!f || !box) return;
    const kw = f.keyword.value.toLowerCase().trim(), c = f.content.value, words = c.split(/\s+/).filter(Boolean).length;
    const checks = [
      [!!kw, 'Target keyword set'],
      [kw && f.title.value.toLowerCase().includes(kw.split(' ').slice(0, 2).join(' ')), 'Keyword in title'],
      [kw && c.slice(0, 600).toLowerCase().includes(kw.split(' ')[0]), 'Keyword early in content'],
      [f.meta_description.value.length >= 110 && f.meta_description.value.length <= 160, 'Meta description 110–160 chars'],
      [f.meta_title.value.length > 0 && f.meta_title.value.length <= 60, 'Meta title ≤ 60 chars'],
      [words >= 600, `Length ${words} words (aim 600+)`],
      [(c.match(/^## /gm) || []).length >= 3, 'At least 3 H2 sections'],
      [/\]\(\/tours\//.test(c), 'Links to a tour page'],
      [/\]\(\/blog\//.test(c), 'Links to another article'],
      [/faq/i.test(c), 'Has an FAQ section'],
    ];
    const score = checks.filter(x => x[0]).length;
    box.innerHTML = `<b>SEO score: ${score}/${checks.length}</b><br>` + checks.map(([ok, t]) => `<span class="${ok ? 'ok' : 'no'}">${ok ? '✓' : '✗'} ${t}</span>`).join('<br>');
  }
  counters(); seoScore();
  $('#post-form')?.addEventListener('input', seoScore);

  // ---- image picking / preview
  const prev = $('#img-prev');
  $$('[data-pick]').forEach(i => i.addEventListener('click', () => { $('#img-url').value = i.dataset.pick; prev.src = i.dataset.pick; }));
  $('#img-url')?.addEventListener('input', e => prev.src = e.target.value);
  $('#img-file')?.addEventListener('change', e => { const f = e.target.files[0]; if (f) prev.src = URL.createObjectURL(f); });

  // ---- itinerary rows
  const days = $('#days');
  const renumber = () => $$('.dayrow .n', days).forEach((n, i) => n.textContent = i + 1);
  $('#add-day')?.addEventListener('click', () => {
    const row = document.createElement('div'); row.className = 'dayrow';
    row.innerHTML = '<b>Day <span class="n"></span></b><input name="it_title" placeholder="Title"><textarea name="it_text" rows="3" placeholder="What happens this day"></textarea><button type="button" class="rm">✕</button>';
    days.appendChild(row); renumber();
  });
  days?.addEventListener('click', e => { if (e.target.classList.contains('rm')) { e.target.closest('.dayrow').remove(); renumber(); } });

  // ---- dashboard AI assistant
  $('#ai-ask')?.addEventListener('submit', async e => {
    e.preventDefault(); const out = $('#ai-out'), b = e.target.querySelector('button');
    b.disabled = true; out.textContent = '✦ Thinking…';
    try { const j = await post('/admin/ai/ask', { prompt: e.target.prompt.value }); out.innerHTML = j.html; }
    catch (err) { out.textContent = err.message; }
    b.disabled = false;
  });

  // ---- settings: test each AI, load Gemini models
  document.querySelectorAll('.test-ai').forEach(b => b.addEventListener('click', async () => {
    const o = b.parentElement.querySelector('.test-out'); o.textContent = 'Testing…';
    const key = b.closest('fieldset')?.querySelector('input[type=password]')?.value || '';
    const r = await post('/admin/settings/test-ai', { provider: b.dataset.provider, key }).catch(e => ({ ok: false, error: e.message }));
    o.textContent = r.ok ? '✅ ' + r.text + (key ? ' Key saved.' : '') : '❌ ' + r.error;
  }));
  $('#load-gemini-models')?.addEventListener('click', async e => {
    const o = e.target.parentElement.querySelector('.test-out'); o.textContent = 'Loading…';
    const key = e.target.closest('fieldset')?.querySelector('input[type=password]')?.value || '';
    const r = await post('/admin/settings/ai-models', { provider: 'gemini', key }).catch(err => ({ ok: false, error: err.message }));
    if (!r.ok) { o.textContent = '❌ ' + r.error; return; }
    $('#gemini-models').innerHTML = r.models.map(m => `<option value="${esc(m)}">`).join('');
    o.textContent = `✅ ${r.models.length} models. Suggested: ${r.suggested}. Click the Model field to choose, or leave it empty.`;
  });

  $('#check-mailbox')?.addEventListener('click', async e => {
    const o = e.target.parentElement.querySelector('.test-out'); o.textContent = 'Connecting… (save your settings first)';
    const r = await post('/admin/settings/check-mailbox', {}).catch(err => ({ ok: false, error: err.message }));
    o.textContent = r.ok ? '✅ ' + r.text : '❌ ' + r.error;
  });

  // ---- inbox conversation: live updates, reply, AI draft
  const thread = $('#thread');
  if (thread) {
    const id = thread.dataset.conv; let last = +thread.dataset.last;
    const names = { user: 'Guest', assistant: 'Amnay (AI)', admin: 'You', system: 'System' };
    const add = m => {
      if (m.id <= last) return; last = m.id;
      const d = document.createElement('div'); d.className = 'bubble ' + m.role;
      d.innerHTML = `<span class="who">${names[m.role]} · ${String(m.created_at).slice(11, 16)}</span><div>${esc(m.content)}</div>`;
      thread.appendChild(d); thread.scrollTop = thread.scrollHeight;
    };
    thread.scrollTop = thread.scrollHeight;
    setInterval(async () => { const r = await fetch(`/admin/inbox/${id}/poll?after=${last}`); if (r.ok) (await r.json()).messages.forEach(add); }, 4000);
    const form = $('#reply-form'), status = $('#reply-status');
    form.addEventListener('submit', async e => {
      e.preventDefault(); const content = form.content.value.trim(); if (!content) return;
      status.textContent = 'Sending…';
      try {
        const j = await post(`/admin/inbox/${id}/reply`, { content, email: form.email?.checked });
        form.content.value = '';
        status.textContent = j.emailed ? '✓ Sent in chat and by email' : j.emailError ? '✓ Sent in chat — email failed: ' + j.emailError : '✓ Sent in chat';
        const r = await fetch(`/admin/inbox/${id}/poll?after=${last}`); (await r.json()).messages.forEach(add);
      } catch (err) { status.textContent = '⚠️ ' + err.message; }
    });
    form.content.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) form.requestSubmit(); });
    $('#ai-draft')?.addEventListener('click', async e => {
      const b = e.target; b.classList.add('busy'); status.textContent = '✦ Drafting a reply…';
      try { const j = await post(`/admin/ai/draft-reply/${id}`); form.content.value = j.text; status.textContent = 'Draft ready — edit and send.'; }
      catch (err) { status.textContent = '⚠️ ' + err.message; }
      b.classList.remove('busy');
    });
  }

  // ---- drag & drop upload
  const dz = $('#dropzone');
  if (dz) {
    ['dragover', 'dragenter'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, () => dz.classList.remove('over')));
    dz.addEventListener('drop', e => { e.preventDefault(); dz.querySelector('input[type=file]').files = e.dataTransfer.files; dz.submit(); });
  }
})();
