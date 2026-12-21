// Sign-in, database and Claude for the stand-alone site.
(() => {
  const C = window.SITE || {}, gate = document.getElementById('gate'), msg = t => { document.getElementById('gm').textContent = t };
  const configured = /^https:\/\//.test(C.url || '') && !/PASTE/.test(C.key || 'PASTE');
  const sb = configured ? supabase.createClient(C.url.trim().replace(/\/(rest\/v1\/?)?$/, ''), C.key.trim()) : null;
  let letIn; const inside = new Promise(r => letIn = r);

  const enter = async () => {
    const { data, error } = await sb.rpc('is_member');
    if (error) { msg('The database did not answer. Check that the setup steps are finished, then reload.'); return false }
    if (data !== true) { msg('This email is not on the team list yet. Ask your administrator to add it.'); await sb.auth.signOut(); return false }
    const adm = await sb.rpc('is_admin'); document.body.classList.toggle('viewer', adm.data !== true);
    gate.hidden = true; document.getElementById('acct').hidden = false; letIn(); return true;
  };
  if (!sb) msg('Not connected yet: fill in config.js and upload the site again.');
  else {
    sb.auth.getSession().then(({ data }) => { if (data.session) enter() });
    sb.auth.onAuthStateChange(e => { if (e === 'SIGNED_OUT' && gate.hidden) location.reload() });
  }
  document.getElementById('gf').onsubmit = async e => {
    e.preventDefault(); if (!sb) return; const b = document.getElementById('gb'); b.disabled = true; msg('');
    const { error } = await sb.auth.signInWithPassword({ email: document.getElementById('ge').value.trim(), password: document.getElementById('gp').value });
    document.getElementById('gp').value = '';
    if (error) msg(error.status === 400 ? 'Wrong email or password.' : 'Could not sign in. Try again in a minute.'); else await enter();
    b.disabled = false;
  };
  document.getElementById('so').onclick = () => sb.auth.signOut();
  const pd = document.getElementById('pd');
  document.getElementById('cp').onclick = () => { document.getElementById('pm').textContent = ''; pd.showModal() };
  document.getElementById('pc').onclick = () => pd.close();
  document.getElementById('pf').onsubmit = async e => {
    e.preventDefault(); const i = document.getElementById('np');
    const { error } = await sb.auth.updateUser({ password: i.value });
    document.getElementById('pm').textContent = error ? error.message : 'Password changed.'; if (!error) i.value = '';
  };

  // Same calls the app already uses
  const code = e => ({ code: e?.code === '42501' ? 'invalid_argument' : e?.code === '23514' ? 'invalid_argument' : 'unavailable', message: e?.message || '' });
  let next, timer, last = '';
  const load = async () => {
    const all = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from('suppliers').select('id,data').order('id').range(from, from + 999);
      if (error) throw error; all.push(...data); if (data.length < 1000) break;
    }
    const now = JSON.stringify(all); if (now === last) return; last = now;
    next?.({ metadata: { fromCache: false }, empty: !all.length, docs: all.map(r => ({ id: r.id, data: () => r.data })) });
  };
  const soon = () => { clearTimeout(timer); timer = setTimeout(() => load().catch(() => {}), 250) };
  const ref = id => ({
    id,
    async set(d) { const { error } = await sb.from('suppliers').upsert({ id, data: d }); if (error) throw code(error); await load().catch(() => {}) },
    async delete() { const { error } = await sb.from('suppliers').delete().eq('id', id); if (error) throw code(error); await load().catch(() => {}) },
  });
  const db = {
    doc: p => ref(p.split('/').slice(1).join('/')),
    collection: () => ({
      doc: () => ref(crypto.randomUUID()),
      onSnapshot(ok, fail) {
        next = ok; load().catch(e => fail?.(code(e)));
        sb.channel('suppliers').on('postgres_changes', { event: '*', schema: 'public', table: 'suppliers' }, soon).subscribe();
        document.addEventListener('visibilitychange', () => { if (!document.hidden) soon() });
        setInterval(() => { if (!document.hidden) soon() }, 60000);
      },
    }),
  };

  const jpeg = async blob => {
    const b = await createImageBitmap(blob).catch(() => { throw { code: 'image_rejected' } }), k = Math.min(1, 1568 / Math.max(b.width, b.height));
    const c = document.createElement('canvas'); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k);
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(b, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', .88).split(',')[1];
  };
  const sample = {
    limits: async () => ({ images: { maxCount: 1 } }),
    async json(prompt, o = {}) {
      const stop = () => { if (o.signal?.aborted) throw { code: 'cancelled' } }; stop();
      const body = { prompt, tier: o.modelTier || 'default' }; if (o.images?.[0]) body.image = await jpeg(o.images[0]);
      const { data, error } = await sb.functions.invoke('claude', { body, signal: o.signal });
      stop();
      if (error) { let r = {}; try { r = await error.context.json() } catch {} throw { code: r.code || 'upstream_error' } }
      const t = String(data?.text || '').trim();
      for (const s of [t, (t.match(/```(?:json)?\s*([\s\S]*?)```/) || [])[1], (t.match(/[\[{][\s\S]*[\]}]/) || [])[0]]) if (s) try { return JSON.parse(s) } catch {}
      throw { code: 'invalid_json' };
    },
  };
  const downloads = { async save({ filename, data }) { const a = document.createElement('a'); a.href = URL.createObjectURL(data); a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000) } };
  // Claude switches on by itself once its key is saved in Supabase
  const ready = inside.then(() => fetch(sb.functionsUrl ? String(sb.functionsUrl).replace(/\/$/, '') + '/claude' : C.url + '/functions/v1/claude')).then(r => r.ok ? r.json() : {}).then(r => r.ready === true, () => false);
  window.claude = { use: n => n === 'sample' ? ready.then(y => y ? sample : null) : inside.then(() => ({ db, downloads })[n] || null) };
})();

// bird-home: the logo takes you back to the start and follows on the left on wide screens
(() => {
  const bird = document.querySelector('.bird'), top = document.querySelector('.top'); if (!bird || !top) return;
  bird.setAttribute('role', 'link'); bird.tabIndex = 0; bird.setAttribute('aria-label', 'Back to start');
  const go = () => { document.getElementById('clr')?.click(); window.scrollTo({ top: 0, behavior: 'smooth' }) };
  bird.addEventListener('click', go);
  bird.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go() } });
  const upd = () => { const r = bird.getBoundingClientRect(); bird.classList.toggle('dark', getComputedStyle(bird).position === 'fixed' && r.top + r.height / 2 > top.getBoundingClientRect().bottom) };
  const home = document.createElement('button'); home.id = 'home'; home.type = 'button'; home.setAttribute('aria-label', 'Back to start');
  home.innerHTML = bird.outerHTML.replace(/class="bird"/, '').replace(/ role="[^"]*"| tabindex="[^"]*"| aria-label="[^"]*"/g, '') ; home.querySelector('svg')?.setAttribute('aria-hidden', 'true');
  home.addEventListener('click', go); document.body.appendChild(home);
  const upd2 = () => home.classList.toggle('on', top.getBoundingClientRect().bottom < 0);
  addEventListener('scroll', () => { upd(); upd2() }, { passive: true }); addEventListener('resize', upd); upd(); upd2();
})();

// auto-update: when the app or tab comes back, load a newer version of the site if there is one
(() => {
  const hash = t => { let h = 0; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return h };
  let mine = null, busy = false;
  const page = () => fetch(location.pathname, { cache: 'no-store' }).then(r => r.ok ? r.text() : null).catch(() => null);
  page().then(t => { if (t) mine = hash(t) });
  const check = async () => {
    if (busy || mine === null || document.visibilityState !== 'visible') return;
    if (document.querySelector('dialog[open]')) return;
    busy = true; const t = await page(); busy = false;
    if (t && hash(t) !== mine && !document.querySelector('dialog[open]')) location.reload();
  };
  document.addEventListener('visibilitychange', check); addEventListener('focus', check); addEventListener('pageshow', check);
  setInterval(check, 10 * 60 * 1000);
})();
