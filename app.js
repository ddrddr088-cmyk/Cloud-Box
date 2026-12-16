'use strict';
(() => {
  const $ = (s) => document.querySelector(s);
  const state = { files: [], filter: 'all', q: '', sort: 'date', view: localStorage.getItem('cb_view') || 'grid', used: 0, maxMB: 200, shareId: null };

  const ICON = {
    dl: '<svg viewBox="0 0 24 24"><path d="M12 4v12m0 0 5-5m-5 5-5-5M5 20h14"/></svg>',
    eye: '<svg viewBox="0 0 24 24"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    share: '<svg viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1"/></svg>',
    star: '<svg viewBox="0 0 24 24"><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/></svg>',
    edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"/></svg>',
    del: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
  };
  const html = (s) => { const t = document.createElement('template'); t.innerHTML = s.trim(); return t.content.firstChild; };

  // ---------- أدوات ----------
  function fmtSize(b) {
    if (b < 1024) return b + ' B';
    const u = ['KB', 'MB', 'GB', 'TB']; let i = -1;
    do { b /= 1024; i++; } while (b >= 1024 && i < u.length - 1);
    return b.toFixed(b >= 100 ? 0 : 1) + ' ' + u[i];
  }
  function fmtDate(iso) {
    const d = new Date(iso), diff = (Date.now() - d) / 1000;
    if (diff < 60) return 'الآن';
    if (diff < 3600) return `قبل ${Math.floor(diff / 60)} د`;
    if (diff < 86400) return `قبل ${Math.floor(diff / 3600)} س`;
    return d.toLocaleDateString('ar-EG', { year: 'numeric', month: 'short', day: 'numeric' });
  }
  function ext(name) { const m = /\.([^.]+)$/.exec(name); return m ? m[1].toLowerCase() : ''; }
  const DOC = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv', 'md', 'rtf', 'odt'];
  const ARC = ['zip', 'rar', '7z', 'tar', 'gz', 'bz2'];
  function category(f) {
    if (f.type.startsWith('image/')) return 'image';
    if (f.type.startsWith('video/')) return 'video';
    if (f.type.startsWith('audio/')) return 'audio';
    const e = ext(f.name);
    if (ARC.includes(e)) return 'archive';
    if (DOC.includes(e) || f.type.startsWith('text/') || f.type === 'application/pdf') return 'doc';
    return 'other';
  }
  const COLORS = { image: '#0ea5e9', video: '#e11d48', audio: '#a855f7', doc: '#4f46e5', archive: '#f59e0b', other: '#64748b' };
  const PREV = /^(image\/(png|jpe?g|gif|webp|bmp|avif)|application\/pdf|text\/plain|audio\/|video\/(mp4|webm|ogg))/;

  function toast(msg, bad) {
    const t = document.createElement('div');
    t.className = 'toast' + (bad ? ' bad' : '');
    t.textContent = msg;
    $('#toasts').append(t);
    setTimeout(() => t.remove(), 3200);
  }
  async function api(url, opts = {}) {
    const r = await fetch(url, { credentials: 'same-origin', ...opts, headers: { ...(opts.body && !(opts.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}) } });
    if (r.status === 401) { showLogin(); throw new Error('unauth'); }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || 'حدث خطأ');
    return data;
  }

  // ---------- الدخول ----------
  function showLogin() { $('#app').classList.add('hidden'); $('#login').classList.remove('hidden'); }
  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('#loginErr').textContent = '';
    try {
      await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ password: $('#loginPass').value }) });
      $('#loginPass').value = '';
      boot();
    } catch (err) { $('#loginErr').textContent = err.message; }
  });
  $('#logoutBtn').addEventListener('click', async () => { await fetch('/api/auth/logout', { method: 'POST' }); location.reload(); });

  // ---------- التحميل ----------
  async function boot() {
    const st = await fetch('/api/auth/status').then((r) => r.json());
    if (st.required && !st.authed) return showLogin();
    $('#login').classList.add('hidden');
    $('#app').classList.remove('hidden');
    $('#logoutBtn').hidden = !st.required;
    await load();
  }
  async function load() {
    try {
      const d = await api('/api/files');
      state.files = d.files; state.used = d.used; state.maxMB = d.maxFileMB;
      $('#maxMB').textContent = d.maxFileMB;
      render();
    } catch (e) { if (e.message !== 'unauth') toast(e.message, true); }
  }

  // ---------- العرض ----------
  const TITLES = { all: 'كل الملفات', starred: 'المفضلة', shared: 'الملفات المشاركة', image: 'الصور', video: 'الفيديو', audio: 'الصوتيات', doc: 'المستندات', archive: 'الأرشيف' };
  function visible() {
    let list = state.files.filter((f) => {
      if (state.q && !f.name.toLowerCase().includes(state.q)) return false;
      if (state.filter === 'all') return true;
      if (state.filter === 'starred') return f.starred;
      if (state.filter === 'shared') return f.shared;
      return category(f) === state.filter;
    });
    const s = state.sort;
    list.sort((a, b) =>
      s === 'name' ? a.name.localeCompare(b.name, 'ar') :
      s === 'size' ? b.size - a.size :
      s === 'downloads' ? b.downloads - a.downloads :
      new Date(b.uploadedAt) - new Date(a.uploadedAt));
    return list;
  }
  function render() {
    const list = visible();
    const box = $('#files');
    box.className = 'files ' + state.view;
    box.replaceChildren(...list.map(card));
    $('#empty').classList.toggle('hidden', list.length > 0);
    $('#title').textContent = TITLES[state.filter];
    $('#resultCount').textContent = list.length ? `${list.length} عنصر` : '';
    $('#usedText').textContent = fmtSize(state.used);
    $('#countText').textContent = `${state.files.length} ملف`;
    const pct = Math.min(100, (state.used / (1024 ** 3)) * 100); // مقياس مرئي نسبةً إلى 1 جيجابايت
    $('#usedBar').style.width = Math.max(state.used ? 3 : 0, pct) + '%';
    $('#viewGrid').classList.toggle('active', state.view === 'grid');
    $('#viewList').classList.toggle('active', state.view === 'list');
  }
  function card(f) {
    const cat = category(f);
    const el = html('<div class="card"><div class="thumb"></div><div class="meta"><div class="name"></div><div class="sub"></div></div><div class="actions"></div></div>');
    const thumb = el.querySelector('.thumb');
    if (cat === 'image' && PREV.test(f.type)) {
      const img = document.createElement('img');
      img.loading = 'lazy'; img.alt = ''; img.src = `/api/files/${f.id}/preview`;
      thumb.append(img);
    } else {
      const b = document.createElement('div');
      b.className = 'badge'; b.style.setProperty('--c', COLORS[cat]);
      b.textContent = (ext(f.name) || 'FILE').slice(0, 4).toUpperCase();
      thumb.append(b);
    }
    const name = el.querySelector('.name');
    name.textContent = f.name; name.title = f.name;
    const sub = el.querySelector('.sub');
    if (f.shared) { const d = document.createElement('span'); d.className = 'shared-dot'; d.textContent = 'مشارك'; el.append(d); }
    [fmtSize(f.size), fmtDate(f.uploadedAt), f.downloads ? `${f.downloads} تنزيل` : ''].filter(Boolean).forEach((t) => {
      const s = document.createElement('span'); s.textContent = t; sub.append(s);
    });
    const open = () => openPreview(f);
    thumb.addEventListener('click', open); name.addEventListener('click', open);

    const act = el.querySelector('.actions');
    const btn = (icon, title, fn, cls = '') => {
      const b = document.createElement('button');
      b.innerHTML = icon; b.title = title; b.setAttribute('aria-label', title); if (cls) b.className = cls;
      b.addEventListener('click', fn); act.append(b); return b;
    };
    btn(ICON.dl, 'تنزيل', () => download(f));
    btn(ICON.eye, 'معاينة', open);
    btn(ICON.share, 'مشاركة', () => openShare(f));
    btn(ICON.star, 'تمييز', () => patch(f, { starred: !f.starred }), f.starred ? 'star-on' : '');
    const sp = document.createElement('span'); sp.className = 'sp'; act.append(sp);
    btn(ICON.edit, 'إعادة تسمية', () => rename(f));
    btn(ICON.del, 'حذف', () => remove(f), 'del');
    return el;
  }

  // ---------- العمليات ----------
  function download(f) {
    const a = document.createElement('a');
    a.href = `/api/files/${f.id}/download`; a.download = f.name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(load, 1500);
  }
  async function patch(f, body) {
    try { Object.assign(f, await api(`/api/files/${f.id}`, { method: 'PATCH', body: JSON.stringify(body) })); render(); }
    catch (e) { toast(e.message, true); }
  }
  function rename(f) {
    const n = prompt('الاسم الجديد:', f.name);
    if (n && n.trim() && n !== f.name) patch(f, { name: n.trim() }).then(() => toast('تمت إعادة التسمية'));
  }
  async function remove(f) {
    if (!confirm(`حذف «${f.name}» نهائياً؟`)) return;
    try {
      await api(`/api/files/${f.id}`, { method: 'DELETE' });
      state.files = state.files.filter((x) => x.id !== f.id);
      state.used -= f.size; render(); toast('تم الحذف');
    } catch (e) { toast(e.message, true); }
  }

  // ---------- المعاينة ----------
  function openPreview(f) {
    $('#pvName').textContent = f.name;
    const dl = $('#pvDownload'); dl.href = `/api/files/${f.id}/download`; dl.setAttribute('download', f.name);
    const body = $('#pvBody'); body.replaceChildren();
    const src = `/api/files/${f.id}/preview`;
    let el;
    if (f.type.startsWith('image/') && PREV.test(f.type)) { el = document.createElement('img'); el.alt = f.name; el.src = src; }
    else if (f.type.startsWith('video/') && PREV.test(f.type)) { el = document.createElement('video'); el.controls = true; el.src = src; }
    else if (f.type.startsWith('audio/')) { el = document.createElement('audio'); el.controls = true; el.src = src; }
    else if (f.type === 'application/pdf' || f.type === 'text/plain') { el = document.createElement('iframe'); el.src = src; }
    else { el = document.createElement('div'); el.className = 'pv-none'; el.textContent = 'لا تتوفر معاينة لهذا النوع. يمكنك تنزيل الملف.'; }
    body.append(el);
    $('#preview').classList.remove('hidden');
  }
  function closePreview() { $('#preview').classList.add('hidden'); $('#pvBody').replaceChildren(); }
  $('#pvClose').addEventListener('click', closePreview);
  $('#preview').addEventListener('click', (e) => { if (e.target.id === 'preview') closePreview(); });

  // ---------- المشاركة ----------
  async function openShare(f) {
    try {
      const r = await api(`/api/files/${f.id}/share`, { method: 'POST', body: JSON.stringify({ enable: true }) });
      Object.assign(f, r); state.shareId = f.id; render();
      $('#shName').textContent = f.name;
      $('#shLink').value = `${location.origin}/s/${r.shareToken}`;
      $('#shareModal').classList.remove('hidden');
    } catch (e) { toast(e.message, true); }
  }
  $('#shCopy').addEventListener('click', async () => {
    const v = $('#shLink').value;
    try { await navigator.clipboard.writeText(v); } catch (_) { $('#shLink').select(); document.execCommand('copy'); }
    toast('تم نسخ الرابط');
  });
  $('#shStop').addEventListener('click', async () => {
    const f = state.files.find((x) => x.id === state.shareId); if (!f) return;
    try {
      Object.assign(f, await api(`/api/files/${f.id}/share`, { method: 'POST', body: JSON.stringify({ enable: false }) }));
      $('#shareModal').classList.add('hidden'); render(); toast('تم إيقاف المشاركة');
    } catch (e) { toast(e.message, true); }
  });
  $('#shClose').addEventListener('click', () => $('#shareModal').classList.add('hidden'));
  $('#shareModal').addEventListener('click', (e) => { if (e.target.id === 'shareModal') e.currentTarget.classList.add('hidden'); });

  // ---------- الرفع ----------
  function uploadFiles(fileList) {
    const files = [...fileList]; if (!files.length) return;
    const tooBig = files.filter((f) => f.size > state.maxMB * 1024 * 1024);
    tooBig.forEach((f) => toast(`«${f.name}» أكبر من ${state.maxMB} ميجابايت`, true));
    files.filter((f) => f.size <= state.maxMB * 1024 * 1024).forEach(uploadOne);
  }
  function uploadOne(file) {
    const row = html('<div class="up"><div class="up-top"><span></span><span>0%</span></div><div class="bar"><i></i></div></div>');
    row.querySelector('span').textContent = file.name;
    const pctEl = row.querySelectorAll('span')[1], bar = row.querySelector('i');
    $('#uploads').append(row);
    const fd = new FormData(); fd.append('files', file);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/files');
    xhr.upload.onprogress = (e) => {
      if (!e.lengthComputable) return;
      const p = Math.round((e.loaded / e.total) * 100);
      pctEl.textContent = p + '%'; bar.style.width = p + '%';
    };
    xhr.onload = () => {
      let data = {}; try { data = JSON.parse(xhr.responseText); } catch (_) {}
      if (xhr.status === 401) { showLogin(); return; }
      if (xhr.status >= 200 && xhr.status < 300) {
        pctEl.textContent = '✓'; bar.style.width = '100%';
        (data.files || []).forEach((f) => { state.files.unshift(f); state.used += f.size; });
        render(); toast(`تم رفع «${file.name}»`);
        setTimeout(() => row.remove(), 1500);
      } else {
        row.classList.add('err-s'); pctEl.textContent = data.error || 'فشل الرفع';
        setTimeout(() => row.remove(), 5000);
      }
    };
    xhr.onerror = () => { row.classList.add('err-s'); pctEl.textContent = 'خطأ في الاتصال'; setTimeout(() => row.remove(), 5000); };
    xhr.send(fd);
  }
  const dz = $('#dropzone');
  dz.addEventListener('click', () => $('#fileInput').click());
  $('#uploadBtn').addEventListener('click', () => $('#fileInput').click());
  $('#fileInput').addEventListener('change', (e) => { uploadFiles(e.target.files); e.target.value = ''; });
  let depth = 0;
  window.addEventListener('dragenter', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { depth++; dz.classList.add('over'); } });
  window.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) dz.classList.remove('over'); });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => { e.preventDefault(); depth = 0; dz.classList.remove('over'); if (e.dataTransfer.files.length) uploadFiles(e.dataTransfer.files); });

  // ---------- عناصر التحكم ----------
  $('#nav').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    state.filter = b.dataset.filter;
    document.querySelectorAll('#nav button').forEach((x) => x.classList.toggle('active', x === b));
    $('#sidebar').classList.remove('open'); render();
  });
  $('#search').addEventListener('input', (e) => { state.q = e.target.value.trim().toLowerCase(); render(); });
  $('#sort').addEventListener('change', (e) => { state.sort = e.target.value; render(); });
  $('#viewGrid').addEventListener('click', () => { state.view = 'grid'; localStorage.setItem('cb_view', 'grid'); render(); });
  $('#viewList').addEventListener('click', () => { state.view = 'list'; localStorage.setItem('cb_view', 'list'); render(); });
  $('#menuBtn').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closePreview(); $('#shareModal').classList.add('hidden'); } });

  // الوضع الداكن
  const saved = localStorage.getItem('cb_theme');
  const dark = saved ? saved === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('#themeBtn').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next; localStorage.setItem('cb_theme', next);
  });

  boot();
})();
