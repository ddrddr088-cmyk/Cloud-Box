'use strict';
(() => {
  const { h, ICON, fmtSize, fmtDate, kindOf, categoryOf, CAT_COLOR, ext, toast } = U;
  const $ = (s) => document.querySelector(s);
  const MB = 1024 * 1024;
  const S = {
    files: [], folders: [], used: 0, quota: 1, maxMB: 200,
    view: localStorage.getItem('cb_view') || 'grid', filter: 'all', folderId: null, q: '', sort: 'date',
    sel: new Set(), last: null, collapsed: new Set(JSON.parse(localStorage.getItem('cb_collapsed') || '[]')),
  };
  const FOLDER_COLORS = { indigo: '#6366f1', violet: '#8b5cf6', pink: '#ec4899', red: '#ef4444', orange: '#f97316', amber: '#f59e0b', green: '#22c55e', teal: '#14b8a6', sky: '#0ea5e9', slate: '#64748b' };
  const colorOf = (fo) => FOLDER_COLORS[fo.color] || FOLDER_COLORS.indigo;

  // ---------- API ----------
  async function api(url, opts = {}) {
    const init = { credentials: 'same-origin', ...opts, headers: {} };
    if (opts.body && !(opts.body instanceof FormData)) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(opts.body); }
    const r = await fetch(url, init);
    if (r.status === 401) { showLogin(); throw new Error('unauth'); }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || 'حدث خطأ');
    return data;
  }
  const fail = (e) => { if (e.message !== 'unauth') toast(e.message, true); };

  // ---------- الدخول ----------
  function showLogin() { $('#app').classList.add('hidden'); $('#login').classList.remove('hidden'); }
  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault(); $('#loginErr').textContent = '';
    try { await api('/api/auth/login', { method: 'POST', body: { password: $('#loginPass').value } }); $('#loginPass').value = ''; boot(); }
    catch (err) { $('#loginErr').textContent = err.message; }
  });
  $('#logoutBtn').addEventListener('click', async () => { await fetch('/api/auth/logout', { method: 'POST' }); location.reload(); });

  async function boot() {
    const st = await fetch('/api/auth/status').then((r) => r.json());
    if (st.required && !st.authed) return showLogin();
    $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
    $('#logoutBtn').hidden = !st.required;
    await load();
  }
  async function load() {
    try {
      const d = await api('/api/state');
      Object.assign(S, { files: d.files, folders: d.folders, used: d.used, quota: d.quota, maxMB: d.maxFileMB });
      $('#maxMB').textContent = d.maxFileMB;
      readHash(); render();
    } catch (e) { fail(e); }
  }

  // ---------- المسارات ----------
  const fById = (id) => S.folders.find((x) => x.id === id);
  const kids = (pid) => S.folders.filter((x) => x.parentId === (pid || null));
  function pathOf(id) { const out = []; let c = fById(id); while (c) { out.unshift(c); c = fById(c.parentId); } return out; }
  function descIds(id) { const out = [id]; for (let i = 0; i < out.length; i++) S.folders.filter((x) => x.parentId === out[i]).forEach((x) => out.push(x.id)); return out; }
  const live = (f) => !f.deletedAt;
  const countIn = (id) => S.files.filter((f) => live(f) && f.folderId === id).length + kids(id).length;

  function readHash() {
    const m = /^#\/f\/(.+)$/.exec(location.hash);
    S.folderId = m && fById(m[1]) ? m[1] : null;
  }
  function nav(folderId) {
    S.filter = 'all'; S.q = ''; $('#search').value = ''; S.sel.clear();
    const nh = folderId ? '#/f/' + folderId : '#/';
    if (location.hash === nh) { S.folderId = folderId || null; render(); } else location.hash = nh;
    $('#sidebar').classList.remove('open'); $('#scrim').classList.remove('show');
  }
  window.addEventListener('hashchange', () => { readHash(); S.sel.clear(); render(); });

  // ---------- البيانات المعروضة ----------
  function visibleFolders() {
    if (S.filter !== 'all') return [];
    const list = S.q ? S.folders.filter((x) => x.name.toLowerCase().includes(S.q)) : kids(S.folderId);
    return list.slice().sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  }
  function visibleFiles() {
    let list = S.files.filter((f) => (S.filter === 'trash' ? f.deletedAt : live(f)));
    const fl = S.filter;
    if (fl === 'all') { if (!S.q) list = list.filter((f) => (f.folderId || null) === S.folderId); }
    else if (fl === 'starred') list = list.filter((f) => f.starred);
    else if (fl === 'shared') list = list.filter((f) => f.shared);
    else if (['image', 'video', 'audio', 'doc', 'code', 'archive'].includes(fl)) list = list.filter((f) => categoryOf(f) === fl);
    if (S.q) list = list.filter((f) => f.name.toLowerCase().includes(S.q));
    const s = S.sort;
    list.sort((a, b) => (s === 'name' ? a.name.localeCompare(b.name, 'ar') : s === 'size' ? b.size - a.size : s === 'downloads' ? b.downloads - a.downloads : new Date(b.uploadedAt) - new Date(a.uploadedAt)));
    if (fl === 'recent') list = list.sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt)).slice(0, 40);
    return list;
  }

  // ---------- القوائم المنبثقة والنوافذ ----------
  let openMenu = null;
  function closeMenu() { if (openMenu) { openMenu.remove(); openMenu = null; } }
  document.addEventListener('click', closeMenu);
  function showMenu(anchor, items) {
    closeMenu();
    const m = h('div', { class: 'menu', role: 'menu' }, items.filter(Boolean).map((it) => it === '-' ? h('hr') :
      h('button', { class: it.danger ? 'danger' : '', html: (it.icon || '') + '<span></span>', onclick: (e) => { e.stopPropagation(); closeMenu(); it.fn(); } })));
    items.filter((x) => x && x !== '-').forEach((it, i) => { m.querySelectorAll('button')[i].lastChild.textContent = it.label; });
    document.body.append(m); openMenu = m;
    const r = anchor.getBoundingClientRect(), mw = m.offsetWidth, mh = m.offsetHeight;
    let left = r.left; if (left + mw > innerWidth - 8) left = innerWidth - mw - 8; if (left < 8) left = 8;
    let top = r.bottom + 4; if (top + mh > innerHeight - 8) top = Math.max(8, r.top - mh - 4);
    m.style.left = left + 'px'; m.style.top = top + 'px';
  }

  function modal({ title, body, buttons = [], wide }) {
    return new Promise((resolve) => {
      const overlay = h('div', { class: 'modal' });
      const done = (v) => { overlay.remove(); document.removeEventListener('keydown', key, true); resolve(v); };
      const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(undefined); } };
      document.addEventListener('keydown', key, true);
      const foot = buttons.length ? h('div', { class: 'modal-foot' }, buttons.map((b) => h('button', {
        class: 'btn ' + (b.cls || 'ghost'), text: b.text,
        onclick: () => { if (b.validate && !b.validate()) return; done(typeof b.value === 'function' ? b.value() : b.value); },
      }))) : null;
      const box = h('div', { class: 'modal-box ' + (wide ? '' : 'small') },
        h('div', { class: 'modal-head' }, h('b', { text: title }), h('button', { class: 'icon-btn', 'aria-label': 'إغلاق', html: ICON.close, onclick: () => done(undefined) })),
        h('div', { class: 'modal-body' }, body), foot);
      overlay.append(box);
      overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) done(undefined); });
      document.body.append(overlay);
      const inp = box.querySelector('input'); if (inp) { inp.focus(); inp.select(); }
    });
  }
  const confirmDlg = (title, text, okText = 'تأكيد', danger = false) =>
    modal({ title, body: h('p', { class: 'dlg-text', text }), buttons: [{ text: 'إلغاء', value: false }, { text: okText, cls: danger ? 'danger-s' : 'primary', value: true }] }).then(Boolean);
  async function textDlg(title, label, value) {
    const inp = h('input', { class: 'field', value, placeholder: label, maxlength: 255 });
    const wrap = h('div', {}, h('label', { class: 'lbl', text: label }), inp);
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') wrap.closest('.modal-box').querySelector('.primary').click(); });
    return modal({ title, body: wrap, buttons: [{ text: 'إلغاء', value: undefined }, { text: 'حفظ', cls: 'primary', validate: () => inp.value.trim(), value: () => inp.value.trim() }] });
  }
  async function folderDlg(title, init = {}) {
    const inp = h('input', { class: 'field', value: init.name || '', placeholder: 'مثال: ملفات مشروع الموقع', maxlength: 100 });
    let color = init.color || 'indigo';
    const sw = h('div', { class: 'swatches' });
    Object.entries(FOLDER_COLORS).forEach(([k, v]) => {
      const b = h('button', { type: 'button', class: 'sw' + (k === color ? ' on' : ''), title: k, 'aria-label': k, style: { background: v } });
      b.addEventListener('click', () => { color = k; sw.querySelectorAll('.sw').forEach((x) => x.classList.toggle('on', x === b)); });
      sw.append(b);
    });
    const body = h('div', {}, h('label', { class: 'lbl', text: 'اسم المشروع / المجلد' }), inp, h('label', { class: 'lbl', text: 'اللون' }), sw);
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') body.closest('.modal-box').querySelector('.primary').click(); });
    return modal({ title, body, buttons: [{ text: 'إلغاء', value: undefined }, { text: 'حفظ', cls: 'primary', validate: () => inp.value.trim(), value: () => ({ name: inp.value.trim(), color }) }] });
  }
  async function pickFolder(title, exclude = []) {
    let chosen = S.folderId; const list = h('div', { class: 'picker' });
    const draw = () => {
      list.replaceChildren();
      list.append(h('button', { class: 'pk' + (chosen === null ? ' on' : ''), html: ICON.folder, onclick: () => { chosen = null; draw(); } }, h('span', { text: 'الرئيسية (بدون مجلد)' })));
      const walk = (pid, d) => kids(pid).sort((a, b) => a.name.localeCompare(b.name, 'ar')).forEach((fo) => {
        if (exclude.includes(fo.id)) return;
        const b = h('button', { class: 'pk' + (chosen === fo.id ? ' on' : ''), style: { paddingInlineStart: 12 + d * 18 + 'px' }, onclick: () => { chosen = fo.id; draw(); } },
          h('span', { class: 'pk-i', html: ICON.folder, style: { color: colorOf(fo) } }), h('span', { text: fo.name }));
        list.append(b); walk(fo.id, d + 1);
      });
      walk(null, 1);
    };
    draw();
    const r = await modal({ title, body: list, buttons: [{ text: 'إلغاء', value: undefined }, { text: 'نقل إلى هنا', cls: 'primary', value: () => ({ id: chosen }) }] });
    return r;
  }

  // ---------- الرسم ----------
  const TITLES = { all: 'كل الملفات', recent: 'الأحدث', starred: 'المفضلة', shared: 'الملفات المشاركة', image: 'الصور', video: 'الفيديو', audio: 'الصوتيات', doc: 'المستندات', code: 'الأكواد', archive: 'الأرشيف', trash: 'سلة المحذوفات' };

  function render() {
    const folders = visibleFolders(), files = visibleFiles();
    // العنوان والمسار
    const here = S.filter === 'all' && !S.q ? fById(S.folderId) : null;
    $('#title').textContent = S.q ? 'نتائج البحث' : here ? `ملفات «${here.name}»` : TITLES[S.filter];
    $('#resultCount').textContent = files.length ? `${files.length} ملف` : '';
    renderCrumbs();
    renderTree();
    // المجلدات
    $('#foldersSec').classList.toggle('hidden', !folders.length);
    $('#folderCount').textContent = folders.length ? `${folders.length} مجلد` : '';
    $('#folders').replaceChildren(...folders.map(folderCard));
    // الملفات
    const box = $('#files'); box.className = 'files ' + S.view + (S.sel.size ? ' sel-mode' : '');
    box.replaceChildren(...files.map((f) => fileCard(f, files)));
    // الفراغ
    const empty = $('#empty'), none = !files.length && !folders.length;
    empty.classList.toggle('hidden', !none);
    if (none) empty.replaceChildren(...emptyState());
    $('#dropzone').classList.toggle('hidden', S.filter === 'trash');
    $('#emptyTrashBtn').hidden = !(S.filter === 'trash' && files.length);
    // الشريط الجانبي
    document.querySelectorAll('.nav button').forEach((b) => b.classList.toggle('active', b.dataset.filter === S.filter));
    const tc = S.files.filter((f) => f.deletedAt).length; $('#trashCount').textContent = tc || '';
    renderUsage();
    $('#viewGrid').classList.toggle('active', S.view === 'grid'); $('#viewList').classList.toggle('active', S.view === 'list');
    renderBulk(files);
  }
  function emptyState() {
    const msg = S.q ? 'لا توجد نتائج مطابقة' : S.filter === 'trash' ? 'السلة فارغة' : S.filter === 'all' ? (S.folderId ? 'هذا المجلد فارغ' : 'ابدأ برفع ملفاتك أو أنشئ مشروعاً') : 'لا توجد ملفات هنا';
    const out = [h('div', { html: ICON.folder }), h('p', { text: msg })];
    if (S.filter === 'all' && !S.q) out.push(h('div', { class: 'row center' },
      h('button', { class: 'btn primary', html: ICON.upload + ' رفع ملفات', onclick: () => $('#fileInput').click() }),
      h('button', { class: 'btn ghost', html: ICON.folderPlus + ' مجلد جديد', onclick: () => createFolder(S.folderId) })));
    return out;
  }
  function renderCrumbs() {
    const c = $('#crumbs'); c.replaceChildren();
    if (S.filter !== 'all' || S.q) { c.classList.add('hidden'); return; }
    c.classList.remove('hidden');
    const items = [{ id: null, name: 'الرئيسية' }, ...pathOf(S.folderId)];
    items.forEach((it, i) => {
      const last = i === items.length - 1;
      const b = h('button', { class: 'crumb' + (last ? ' cur' : ''), text: it.name, onclick: () => nav(it.id) });
      dropTarget(b, () => it.id);
      c.append(b); if (!last) c.append(h('span', { class: 'sepi', text: '‹' }));
    });
    if (S.folderId) c.append(h('button', { class: 'crumb-act', html: ICON.folderPlus + '<span>مجلد فرعي</span>', onclick: () => createFolder(S.folderId) }));
  }
  function renderTree() {
    const t = $('#tree'); t.replaceChildren();
    const walk = (pid, depth) => kids(pid).sort((a, b) => a.name.localeCompare(b.name, 'ar')).forEach((fo) => {
      const has = kids(fo.id).length > 0, open = !S.collapsed.has(fo.id);
      const row = h('div', { class: 'tr' + (S.filter === 'all' && S.folderId === fo.id && !S.q ? ' active' : ''), style: { paddingInlineStart: 6 + depth * 14 + 'px' } },
        h('button', { class: 'tr-t' + (has ? '' : ' none') + (open ? ' open' : ''), 'aria-label': 'توسيع', html: '<svg viewBox="0 0 24 24"><path d="m15 6-6 6 6 6"/></svg>', onclick: (e) => { e.stopPropagation(); open ? S.collapsed.add(fo.id) : S.collapsed.delete(fo.id); localStorage.setItem('cb_collapsed', JSON.stringify([...S.collapsed])); renderTree(); } }),
        h('button', { class: 'tr-n', onclick: () => nav(fo.id) }, h('span', { class: 'tr-i', html: ICON.folder, style: { color: colorOf(fo) } }), h('span', { class: 'tr-l', text: fo.name }), h('em', { text: countIn(fo.id) || '' })));
      dropTarget(row, () => fo.id);
      t.append(row);
      if (has && open) walk(fo.id, depth + 1);
    });
    walk(null, 0);
    if (!S.folders.length) t.append(h('p', { class: 'tree-empty', text: 'لا توجد مشاريع بعد. أنشئ أول مشروع لتنظيم ملفاتك.' }));
  }
  function renderUsage() {
    $('#usedText').textContent = `${fmtSize(S.used)} / ${fmtSize(S.quota)}`;
    $('#countText').textContent = `${S.files.filter(live).length} ملف · ${S.folders.length} مجلد`;
    const by = {}; S.files.forEach((f) => { const c = categoryOf(f); by[c] = (by[c] || 0) + f.size; });
    const st = $('#stack'); st.replaceChildren();
    Object.entries(by).sort((a, b) => b[1] - a[1]).forEach(([c, sz]) => {
      const seg = h('i', { title: `${fmtSize(sz)}` }); seg.style.width = Math.max(1.5, (sz / S.quota) * 100) + '%'; seg.style.background = CAT_COLOR[c]; st.append(seg);
    });
  }

  // ---------- بطاقة المجلد ----------
  function folderCard(fo) {
    const n = countIn(fo.id);
    const card = h('div', { class: 'fcard', tabindex: 0, style: { '--fc': colorOf(fo) } },
      h('div', { class: 'fi', html: '<svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>' }),
      h('div', { class: 'fm' }, h('b', { text: fo.name, title: fo.name }), h('small', { text: n ? `${n} عنصر` : 'فارغ' })),
      h('button', { class: 'icon-btn fmore', 'aria-label': 'خيارات', html: ICON.more, onclick: (e) => { e.stopPropagation(); showMenu(e.currentTarget, folderMenu(fo)); } }));
    card.addEventListener('click', () => nav(fo.id));
    card.addEventListener('keydown', (e) => { if (e.key === 'Enter') nav(fo.id); });
    card.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); showMenu(card, folderMenu(fo)); });
    dropTarget(card, () => fo.id);
    return card;
  }
  const folderMenu = (fo) => [
    { icon: ICON.folder, label: 'فتح', fn: () => nav(fo.id) },
    { icon: ICON.folderPlus, label: 'مجلد فرعي جديد', fn: () => createFolder(fo.id) },
    { icon: ICON.edit, label: 'تغيير الاسم واللون', fn: () => editFolder(fo) },
    { icon: ICON.move, label: 'نقل المجلد', fn: () => moveFolder(fo) },
    { icon: ICON.zip, label: 'تنزيل كملف ZIP', fn: () => dl(`/api/folders/${fo.id}/zip`, fo.name + '.zip') },
    '-',
    { icon: ICON.del, label: 'حذف المجلد', danger: true, fn: () => deleteFolder(fo) },
  ];

  // ---------- بطاقة الملف ----------
  function fileCard(f, list) {
    const cat = categoryOf(f), inTrash = !!f.deletedAt, selected = S.sel.has(f.id), k = kindOf(f);
    const card = h('div', { class: 'card file' + (selected ? ' selected' : ''), draggable: !inTrash, 'data-id': f.id });
    const check = h('button', { class: 'check', 'aria-label': 'تحديد', html: ICON.check, onclick: (e) => { e.stopPropagation(); toggleSel(f.id, e, list); } });
    const thumb = h('div', { class: 'thumb' });
    if ((k.kind === 'image' || k.kind === 'svg') && !inTrash) thumb.append(h('img', { loading: 'lazy', alt: '', src: `/api/files/${f.id}/preview` }));
    else thumb.append(h('div', { class: 'badge', style: { '--c': CAT_COLOR[cat] }, text: (k.ext || 'FILE').slice(0, 4).toUpperCase() }));
    const name = h('div', { class: 'name', text: f.name, title: f.name });
    const sub = h('div', { class: 'sub' }, [fmtSize(f.size), fmtDate(inTrash ? f.deletedAt : f.uploadedAt), !inTrash && f.downloads ? `${f.downloads} تنزيل` : ''].filter(Boolean).map((t) => h('span', { text: t })));
    const meta = h('div', { class: 'meta' }, name, sub);
    const act = h('div', { class: 'actions' });
    const btn = (icon, title, fn, cls = '') => act.append(h('button', { class: cls, title, 'aria-label': title, html: icon, onclick: (e) => { e.stopPropagation(); fn(e); } }));
    if (inTrash) {
      btn(ICON.restore, 'استعادة', () => bulk([f.id], 'restore'));
      act.append(h('span', { class: 'sp' }));
      btn(ICON.del, 'حذف نهائي', () => purge([f.id]), 'del');
    } else {
      btn(ICON.dl, 'تنزيل', () => download(f));
      btn(ICON.eye, 'معاينة', () => preview(f, list));
      btn(ICON.share, 'مشاركة', () => share(f));
      btn(ICON.star, f.starred ? 'إزالة التمييز' : 'تمييز', () => toggleStar(f), f.starred ? 'star-on' : '');
      act.append(h('span', { class: 'sp' }));
      btn(ICON.more, 'المزيد', (e) => showMenu(e.currentTarget, fileMenu(f)));
    }
    if (f.shared && !inTrash) card.append(h('span', { class: 'shared-dot', text: 'مشارك' }));
    card.append(check, thumb, meta, act);
    const open = () => { if (S.sel.size) toggleSel(f.id, null, list); else preview(f, list); };
    thumb.addEventListener('click', open); name.addEventListener('click', open);
    card.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!inTrash) showMenu(card, fileMenu(f)); });
    card.addEventListener('dragstart', (e) => {
      const ids = S.sel.has(f.id) ? [...S.sel] : [f.id];
      e.dataTransfer.setData('application/x-cb-ids', JSON.stringify(ids)); e.dataTransfer.effectAllowed = 'move';
      document.body.classList.add('dragging-files');
    });
    card.addEventListener('dragend', () => document.body.classList.remove('dragging-files'));
    return card;
  }
  const fileMenu = (f) => [
    { icon: ICON.eye, label: 'معاينة', fn: () => preview(f, visibleFiles()) },
    { icon: ICON.dl, label: 'تنزيل', fn: () => download(f) },
    { icon: ICON.share, label: 'مشاركة برابط', fn: () => share(f) },
    '-',
    { icon: ICON.move, label: 'نقل إلى مجلد…', fn: () => moveFiles([f.id]) },
    { icon: ICON.edit, label: 'إعادة تسمية', fn: () => rename(f) },
    '-',
    { icon: ICON.del, label: 'نقل إلى السلة', danger: true, fn: () => bulk([f.id], 'delete') },
  ];

  // ---------- التحديد المتعدد ----------
  function toggleSel(id, e, list) {
    if (e && e.shiftKey && S.last && list) {
      const a = list.findIndex((x) => x.id === S.last), b = list.findIndex((x) => x.id === id);
      if (a > -1 && b > -1) list.slice(Math.min(a, b), Math.max(a, b) + 1).forEach((x) => S.sel.add(x.id));
    } else { S.sel.has(id) ? S.sel.delete(id) : S.sel.add(id); }
    S.last = id; render();
  }
  function renderBulk(files) {
    const b = $('#bulk'); const n = S.sel.size;
    b.classList.toggle('hidden', !n); if (!n) return;
    const ids = [...S.sel], trash = S.filter === 'trash';
    const bt = (icon, text, fn, cls = '') => h('button', { class: 'btn ghost sm ' + cls, html: icon + '<span>' + text + '</span>', onclick: fn });
    b.replaceChildren(
      h('button', { class: 'icon-btn', 'aria-label': 'إلغاء التحديد', html: ICON.close, onclick: () => { S.sel.clear(); render(); } }),
      h('b', { text: `تم تحديد ${n}` }),
      bt(ICON.check, 'تحديد الكل', () => { files.forEach((f) => S.sel.add(f.id)); render(); }),
      h('span', { class: 'sp' }),
      ...(trash ? [bt(ICON.restore, 'استعادة', () => bulk(ids, 'restore')), bt(ICON.del, 'حذف نهائي', () => purge(ids), 'danger-t')] : [
        bt(ICON.zip, 'تنزيل ZIP', () => dl('/api/zip?ids=' + ids.join(','), 'ملفات.zip')),
        bt(ICON.move, 'نقل', () => moveFiles(ids)),
        bt(ICON.star, 'تمييز', () => bulk(ids, 'star')),
        bt(ICON.del, 'حذف', () => bulk(ids, 'delete'), 'danger-t')]));
  }

  // ---------- العمليات ----------
  function dl(url, name) { const a = h('a', { href: url, download: name || '' }); document.body.append(a); a.click(); a.remove(); }
  function download(f) { dl(`/api/files/${f.id}/download`, f.name); setTimeout(() => { f.downloads++; render(); }, 600); }
  async function toggleStar(f) {
    try { Object.assign(f, await api(`/api/files/${f.id}`, { method: 'PATCH', body: { starred: !f.starred } })); render(); Viewer.refresh(); } catch (e) { fail(e); }
  }
  async function rename(f) {
    const n = await textDlg('إعادة تسمية الملف', 'الاسم الجديد', f.name);
    if (!n || n === f.name) return;
    try { Object.assign(f, await api(`/api/files/${f.id}`, { method: 'PATCH', body: { name: n } })); render(); toast('تمت إعادة التسمية'); } catch (e) { fail(e); }
  }
  async function bulk(ids, action, folderId) {
    try {
      await api('/api/files/bulk', { method: 'POST', body: { ids, action, folderId } });
      const now = new Date().toISOString();
      S.files.forEach((f) => {
        if (!ids.includes(f.id)) return;
        if (action === 'delete') f.deletedAt = now; else if (action === 'restore') { f.deletedAt = null; if (f.folderId && !fById(f.folderId)) f.folderId = null; }
        else if (action === 'move') f.folderId = folderId || null; else if (action === 'star') f.starred = true;
      });
      if (action === 'purge') S.files = S.files.filter((f) => !ids.includes(f.id));
      ids.forEach((i) => S.sel.delete(i)); render();
      toast({ delete: 'نُقل إلى السلة', restore: 'تمت الاستعادة', move: 'تم النقل', star: 'تم التمييز', purge: 'تم الحذف نهائياً' }[action]);
    } catch (e) { fail(e); }
  }
  async function purge(ids) {
    if (await confirmDlg('حذف نهائي', `سيتم حذف ${ids.length} ملف نهائياً ولا يمكن استرجاعه.`, 'حذف نهائي', true)) {
      S.used -= S.files.filter((f) => ids.includes(f.id)).reduce((s, f) => s + f.size, 0); bulk(ids, 'purge');
    }
  }
  async function moveFiles(ids) {
    const r = await pickFolder('نقل إلى…');
    if (r) bulk(ids, 'move', r.id);
  }
  $('#emptyTrashBtn').addEventListener('click', async () => {
    if (!(await confirmDlg('إفراغ السلة', 'سيتم حذف كل ما في السلة نهائياً.', 'إفراغ', true))) return;
    try { await api('/api/trash/empty', { method: 'POST' }); await load(); toast('تم إفراغ السلة'); } catch (e) { fail(e); }
  });

  async function createFolder(parentId) {
    const r = await folderDlg('مشروع / مجلد جديد');
    if (!r) return;
    try {
      const fo = await api('/api/folders', { method: 'POST', body: { ...r, parentId: parentId || null } });
      S.folders.push(fo); if (parentId) S.collapsed.delete(parentId); render(); toast(`تم إنشاء «${fo.name}»`);
    } catch (e) { fail(e); }
  }
  async function editFolder(fo) {
    const r = await folderDlg('تعديل المجلد', fo);
    if (!r) return;
    try { Object.assign(fo, await api(`/api/folders/${fo.id}`, { method: 'PATCH', body: r })); render(); } catch (e) { fail(e); }
  }
  async function moveFolder(fo) {
    const r = await pickFolder(`نقل «${fo.name}» إلى…`, descIds(fo.id));
    if (!r) return;
    try { Object.assign(fo, await api(`/api/folders/${fo.id}`, { method: 'PATCH', body: { parentId: r.id } })); render(); toast('تم نقل المجلد'); } catch (e) { fail(e); }
  }
  async function deleteFolder(fo) {
    const ids = descIds(fo.id), n = S.files.filter((f) => live(f) && ids.includes(f.folderId)).length;
    if (!(await confirmDlg('حذف المجلد', `سيتم حذف «${fo.name}»${ids.length > 1 ? ' ومجلداته الفرعية' : ''}، ونقل ${n} ملف إلى السلة.`, 'حذف', true))) return;
    try {
      await api(`/api/folders/${fo.id}`, { method: 'DELETE' });
      const wasInside = ids.includes(S.folderId); await load();
      if (wasInside) nav(null); toast('تم حذف المجلد');
    } catch (e) { fail(e); }
  }
  $('#newFolderBtn').addEventListener('click', () => createFolder(S.filter === 'all' ? S.folderId : null));

  // ---------- المعاينة والمشاركة ----------
  function preview(f, list) {
    const l = list.filter((x) => !x.deletedAt || S.filter === 'trash'), i = l.findIndex((x) => x.id === f.id);
    Viewer.open(l, Math.max(0, i), { download, share, star: toggleStar }, () => render());
  }
  async function share(f) {
    try {
      Object.assign(f, await api(`/api/files/${f.id}/share`, { method: 'POST', body: { enable: true } })); render();
      const input = h('input', { class: 'field ltr', readonly: true, value: `${location.origin}/s/${f.shareToken}` });
      const body = h('div', {}, h('p', { class: 'muted', text: f.name }), h('div', { class: 'copy-row' }, input,
        h('button', { class: 'btn primary sm', text: 'نسخ', onclick: async () => { try { await navigator.clipboard.writeText(input.value); } catch (_) { input.select(); document.execCommand('copy'); } toast('تم نسخ الرابط'); } })),
        h('p', { class: 'hint', text: 'أي شخص لديه هذا الرابط يمكنه تنزيل الملف.' }));
      const r = await modal({ title: 'مشاركة الملف', body, buttons: [{ text: 'إيقاف المشاركة', cls: 'danger-o', value: 'stop' }, { text: 'تم', cls: 'primary', value: 'ok' }] });
      if (r === 'stop') { Object.assign(f, await api(`/api/files/${f.id}/share`, { method: 'POST', body: { enable: false } })); render(); toast('تم إيقاف المشاركة'); }
    } catch (e) { fail(e); }
  }

  // ---------- الرفع ----------
  function uploadFiles(fileList, folderId) {
    [...fileList].forEach((f) => { if (f.size > S.maxMB * MB) toast(`«${f.name}» أكبر من ${S.maxMB} ميجابايت`, true); else uploadOne(f, folderId || null); });
  }
  function uploadOne(file, folderId) {
    const pct = h('span', { text: '0%' }), bar = h('i');
    const row = h('div', { class: 'up' }, h('div', { class: 'up-top' }, h('span', { text: file.name }), pct), h('div', { class: 'bar' }, bar));
    $('#uploads').append(row);
    const fd = new FormData(); fd.append('files', file);
    const x = new XMLHttpRequest(); x.open('POST', '/api/files' + (folderId ? '?folderId=' + folderId : ''));
    x.upload.onprogress = (e) => { if (e.lengthComputable) { const p = Math.round((e.loaded / e.total) * 100); pct.textContent = p + '%'; bar.style.width = p + '%'; } };
    const bad = (m) => { row.classList.add('err-s'); pct.textContent = m; setTimeout(() => row.remove(), 5000); };
    x.onload = () => {
      let d = {}; try { d = JSON.parse(x.responseText); } catch (_) {}
      if (x.status === 401) return showLogin();
      if (x.status >= 200 && x.status < 300) {
        pct.textContent = '✓'; bar.style.width = '100%';
        (d.files || []).forEach((nf) => { S.files.unshift(nf); S.used += nf.size; }); render(); setTimeout(() => row.remove(), 1200);
      } else bad(d.error || 'فشل الرفع');
    };
    x.onerror = () => bad('خطأ في الاتصال');
    x.send(fd);
  }
  const uploadHere = () => (S.filter === 'all' ? S.folderId : null);
  $('#dropzone').addEventListener('click', () => $('#fileInput').click());
  $('#uploadBtn').addEventListener('click', () => { $('#fileInput').click(); $('#sidebar').classList.remove('open'); $('#scrim').classList.remove('show'); });
  $('#fileInput').addEventListener('change', (e) => { uploadFiles(e.target.files, uploadHere()); e.target.value = ''; });

  // سحب وإفلات: رفع من الجهاز + نقل بين المجلدات
  function dropTarget(el, getId) {
    const ok = (e) => { const t = [...(e.dataTransfer.types || [])]; return t.includes('application/x-cb-ids') || t.includes('Files'); };
    el.addEventListener('dragover', (e) => { if (!ok(e)) return; e.preventDefault(); e.stopPropagation(); el.classList.add('drop'); });
    el.addEventListener('dragleave', () => el.classList.remove('drop'));
    el.addEventListener('drop', (e) => {
      if (!ok(e)) return; e.preventDefault(); e.stopPropagation(); el.classList.remove('drop'); hideOverlay();
      const raw = e.dataTransfer.getData('application/x-cb-ids');
      if (raw) { try { bulk(JSON.parse(raw), 'move', getId()); } catch (_) {} }
      else if (e.dataTransfer.files.length) uploadFiles(e.dataTransfer.files, getId());
    });
  }
  let depth = 0;
  const overlay = $('#dropOverlay');
  const hideOverlay = () => { depth = 0; overlay.classList.add('hidden'); document.body.classList.remove('dragging-files'); };
  const isFileDrag = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  window.addEventListener('dragenter', (e) => {
    if (!isFileDrag(e)) return; depth++;
    const fo = fById(uploadHere()); $('#dropTarget').textContent = fo ? `إلى «${fo.name}»` : 'إلى الرئيسية';
    overlay.classList.remove('hidden');
  });
  window.addEventListener('dragleave', (e) => { if (!isFileDrag(e)) return; depth = Math.max(0, depth - 1); if (!depth) overlay.classList.add('hidden'); });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => { e.preventDefault(); hideOverlay(); if (e.dataTransfer.files.length) uploadFiles(e.dataTransfer.files, uploadHere()); });

  // ---------- عناصر التحكم ----------
  document.querySelectorAll('.nav').forEach((n) => n.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    S.filter = b.dataset.filter; S.q = ''; $('#search').value = ''; S.sel.clear();
    if (S.filter === 'all') { nav(null); return; }
    $('#sidebar').classList.remove('open'); $('#scrim').classList.remove('show'); render();
  }));
  $('#search').addEventListener('input', (e) => { S.q = e.target.value.trim().toLowerCase(); render(); });
  $('#sort').addEventListener('change', (e) => { S.sort = e.target.value; render(); });
  $('#viewGrid').addEventListener('click', () => { S.view = 'grid'; localStorage.setItem('cb_view', 'grid'); render(); });
  $('#viewList').addEventListener('click', () => { S.view = 'list'; localStorage.setItem('cb_view', 'list'); render(); });
  const toggleSide = () => { $('#sidebar').classList.toggle('open'); $('#scrim').classList.toggle('show'); };
  $('#menuBtn').addEventListener('click', toggleSide); $('#scrim').addEventListener('click', toggleSide);
  $('#files').addEventListener('click', (e) => { if (e.target === e.currentTarget && S.sel.size) { S.sel.clear(); render(); } });

  document.addEventListener('keydown', (e) => {
    if (Viewer.isOpen()) return;
    const typing = /INPUT|TEXTAREA|SELECT/.test(e.target.tagName);
    if (e.key === '/' && !typing) { e.preventDefault(); $('#search').focus(); }
    else if (e.key === 'Escape' && S.sel.size) { S.sel.clear(); render(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && !typing) { e.preventDefault(); visibleFiles().forEach((f) => S.sel.add(f.id)); render(); }
    else if (e.key === 'Delete' && S.sel.size && !typing) { const ids = [...S.sel]; S.filter === 'trash' ? purge(ids) : bulk(ids, 'delete'); }
  });

  // الوضع الداكن
  const saved = localStorage.getItem('cb_theme');
  document.documentElement.dataset.theme = (saved ? saved === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
  $('#themeBtn').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next; localStorage.setItem('cb_theme', next);
  });

  boot();
})();
