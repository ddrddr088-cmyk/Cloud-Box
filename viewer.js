'use strict';
// عارض المعاينة المتقدم — يدعم: صور، SVG، فيديو، صوت، PDF، Markdown، JSON، CSV، Excel، Word، PowerPoint، ZIP، HTML، أكواد، نصوص، وأي ملف آخر (Hex)
window.Viewer = (() => {
  const { h, ICON, fmtSize, fmtDate, kindOf, KIND_LABEL, CAT_COLOR, categoryOf, ext, fetchBuf, loadScript, sanitize, toast } = U;
  const MAX_TEXT = 1024 * 1024;       // أقصى حجم نص يُعرض (1MB)
  const MAX_ZIP = 150 * 1024 * 1024;  // أقصى حجم لفتح أرشيف
  const MAX_OFFICE = 60 * 1024 * 1024;

  let el = null, S = { list: [], i: 0, act: {}, token: 0, destroy: null, info: false, onClose: null };
  const $ = (s) => el.querySelector(s);

  // ---------- أدوات صغيرة ----------
  const tbtn = (icon, title, fn) => h('button', { class: 'tb', title, 'aria-label': title, html: icon, onclick: fn });
  const tsep = () => h('span', { class: 'tsep' });
  const tlabel = (t) => h('span', { class: 'tlabel', text: t });
  const tsel = (opts, val, fn) => {
    const s = h('select', { class: 'tsel' }, opts.map(([v, l]) => h('option', { value: v, text: l })));
    s.value = val; s.addEventListener('change', () => fn(s.value)); return s;
  };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  async function fetchText(url, size) {
    const buf = await fetchBuf(url, size > MAX_TEXT ? `bytes=0-${MAX_TEXT - 1}` : null);
    return { text: new TextDecoder('utf-8').decode(buf), truncated: size > MAX_TEXT };
  }
  const urls = (f) => ({
    preview: `/api/files/${f.id}/preview`, raw: `/api/files/${f.id}/raw`, download: `/api/files/${f.id}/download`,
  });
  function note(text) { return h('div', { class: 'v-note', text }); }

  // ======================== العارضات ========================
  const R = {};

  // ----- صور -----
  R.image = async (f, ctx) => {
    const img = h('img', { class: 'v-img', draggable: 'false', alt: f.name });
    const wrap = h('div', { class: 'v-imgwrap' }, img);
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('تعذر تحميل الصورة')); img.src = ctx.url.preview; });
    ctx.meta('الأبعاد', `${img.naturalWidth} × ${img.naturalHeight} بكسل`);
    let s = 1, x = 0, y = 0, r = 0;
    const zl = tlabel('100%');
    const apply = () => { img.style.transform = `translate(${x}px,${y}px) rotate(${r}deg) scale(${s})`; zl.textContent = Math.round(s * 100) + '%'; wrap.classList.toggle('zoomed', s > 1); };
    const zoom = (k) => { s = clamp(s * k, 0.2, 12); if (s <= 1) { x = 0; y = 0; } apply(); };
    const reset = () => { s = 1; x = 0; y = 0; r = 0; apply(); };
    wrap.addEventListener('wheel', (e) => { e.preventDefault(); zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15); }, { passive: false });
    wrap.addEventListener('dblclick', () => { if (s > 1) reset(); else { s = 2.5; apply(); } });
    const ptr = new Map(); let pinch = 0;
    wrap.addEventListener('pointerdown', (e) => { wrap.setPointerCapture(e.pointerId); ptr.set(e.pointerId, { x: e.clientX, y: e.clientY }); pinch = 0; });
    wrap.addEventListener('pointermove', (e) => {
      const p = ptr.get(e.pointerId); if (!p) return;
      if (ptr.size === 2) {
        ptr.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const [a, b] = [...ptr.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) zoom(d / pinch); pinch = d; return;
      }
      if (s > 1) { x += e.clientX - p.x; y += e.clientY - p.y; apply(); }
      ptr.set(e.pointerId, { x: e.clientX, y: e.clientY });
    });
    const up = (e) => { ptr.delete(e.pointerId); pinch = 0; };
    wrap.addEventListener('pointerup', up); wrap.addEventListener('pointercancel', up);
    apply();
    return {
      el: wrap,
      tools: [tbtn(ICON.minus, 'تصغير (-)', () => zoom(1 / 1.25)), zl, tbtn(ICON.plus, 'تكبير (+)', () => zoom(1.25)), tsep(),
        tbtn(ICON.rotate, 'تدوير (R)', () => { r = (r + 90) % 360; apply(); }), tbtn(ICON.fit, 'ملاءمة (0)', reset)],
      keys: { '+': () => zoom(1.25), '=': () => zoom(1.25), '-': () => zoom(1 / 1.25), '0': reset, r: () => { r = (r + 90) % 360; apply(); } },
    };
  };

  // ----- SVG: صورة + كود مصدري -----
  R.svg = async (f, ctx) => {
    const holder = h('div', { class: 'v-fill' });
    let cur = null, src = false;
    const show = async () => {
      if (cur && cur.destroy) cur.destroy();
      holder.replaceChildren();
      cur = src ? await R.text(f, ctx, { lang: 'xml' }) : await R.image(f, ctx);
      holder.append(cur.el);
      return cur;
    };
    const first = await show();
    const t = tbtn(ICON.eye, 'عرض الكود المصدري', async () => { src = !src; await show(); t.classList.toggle('on', src); });
    return { el: holder, tools: [...first.tools, tsep(), t], keys: first.keys, destroy: () => cur && cur.destroy && cur.destroy() };
  };

  // ----- فيديو -----
  R.video = async (f, ctx) => {
    const v = h('video', { class: 'v-video', controls: true, playsinline: true, preload: 'metadata', src: ctx.url.preview });
    await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = () => rej(new Error('المتصفح لا يدعم ترميز هذا الفيديو. يمكنك تنزيله وتشغيله على جهازك.')); });
    ctx.meta('الأبعاد', `${v.videoWidth} × ${v.videoHeight}`);
    ctx.meta('المدة', fmtDur(v.duration));
    const tools = [tlabel('السرعة'), tsel([[0.5, '0.5×'], [0.75, '0.75×'], [1, '1×'], [1.25, '1.25×'], [1.5, '1.5×'], [2, '2×']], 1, (x) => { v.playbackRate = +x; })];
    if (document.pictureInPictureEnabled) tools.push(tbtn(ICON.full, 'صورة داخل صورة', () => v.requestPictureInPicture().catch(() => {})));
    return {
      el: h('div', { class: 'v-center' }, v), tools,
      keys: { ' ': () => (v.paused ? v.play() : v.pause()), m: () => { v.muted = !v.muted; } },
      destroy: () => { v.pause(); v.removeAttribute('src'); v.load(); },
    };
  };
  function fmtDur(s) {
    if (!isFinite(s)) return '—';
    const t = Math.round(s), hh = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), ss = t % 60;
    return (hh ? hh + ':' + String(m).padStart(2, '0') : m) + ':' + String(ss).padStart(2, '0');
  }

  // ----- صوت مع مرئي (Visualizer) -----
  R.audio = async (f, ctx) => {
    const a = h('audio', { class: 'v-audio', controls: true, preload: 'metadata', src: ctx.url.preview });
    await new Promise((res, rej) => { a.onloadedmetadata = res; a.onerror = () => rej(new Error('تعذر تشغيل هذا الملف الصوتي في المتصفح.')); });
    ctx.meta('المدة', fmtDur(a.duration));
    const cv = h('canvas', { class: 'v-viz', width: 640, height: 160 });
    let ac, an, raf = 0, data;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const g = cv.getContext('2d'), W = cv.width, H = cv.height; g.clearRect(0, 0, W, H);
      an.getByteFrequencyData(data);
      const n = 56, bw = W / n, col = getComputedStyle(document.documentElement).getPropertyValue('--primary').trim() || '#4f46e5';
      g.fillStyle = col;
      for (let i = 0; i < n; i++) {
        const v = data[Math.floor((i / n) * data.length * 0.7)] / 255, bh = Math.max(4, v * H);
        g.globalAlpha = 0.4 + v * 0.6; g.beginPath(); g.roundRect(i * bw + 2, H - bh, bw - 4, bh, 3); g.fill();
      }
    };
    a.addEventListener('play', () => {
      try {
        if (!ac) { ac = new (window.AudioContext || window.webkitAudioContext)(); const s = ac.createMediaElementSource(a); an = ac.createAnalyser(); an.fftSize = 256; data = new Uint8Array(an.frequencyBinCount); s.connect(an); an.connect(ac.destination); }
        ac.resume(); cancelAnimationFrame(raf); draw();
      } catch (_) { /* بدون مرئي */ }
    });
    a.addEventListener('pause', () => cancelAnimationFrame(raf));
    const card = h('div', { class: 'v-audiocard' },
      h('div', { class: 'v-disc', html: '<svg viewBox="0 0 24 24"><path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/></svg>' }),
      h('b', { text: f.name }), cv, a);
    return {
      el: h('div', { class: 'v-center' }, card),
      tools: [tlabel('السرعة'), tsel([[0.75, '0.75×'], [1, '1×'], [1.25, '1.25×'], [1.5, '1.5×'], [2, '2×']], 1, (x) => { a.playbackRate = +x; })],
      keys: { ' ': () => (a.paused ? a.play() : a.pause()) },
      destroy: () => { cancelAnimationFrame(raf); a.pause(); a.removeAttribute('src'); if (ac) ac.close().catch(() => {}); },
    };
  };

  // ----- PDF (pdf.js) -----
  R.pdf = async (f, ctx) => {
    let pdfjs;
    try { pdfjs = await import('/vendor/pdf.mjs'); } catch (_) { return R.iframe(f, ctx); }
    pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdf.worker.mjs';
    const doc = await pdfjs.getDocument({
      url: ctx.url.raw, cMapUrl: '/vendor/pdfcmaps/', cMapPacked: true,
      standardFontDataUrl: '/vendor/pdffonts/', wasmUrl: '/vendor/pdfwasm/',
    }).promise;
    const total = doc.numPages;
    ctx.meta('عدد الصفحات', total);
    const first = await doc.getPage(1);
    const base = first.getViewport({ scale: 1 });
    const scroller = h('div', { class: 'pdf-scroll' });
    const pagesEl = h('div', { class: 'pdf-pages' }); scroller.append(pagesEl);
    let scale = 1, key = 0;
    const divs = [];
    for (let n = 1; n <= total; n++) { const d = h('div', { class: 'pdf-page', 'data-n': n }); divs.push(d); pagesEl.append(d); }
    const size = () => divs.forEach((d) => { d.style.width = base.width * scale + 'px'; d.style.height = base.height * scale + 'px'; });
    const renderPage = async (d) => {
      const k = key; if (d._k === k) return; d._k = k;
      const page = await doc.getPage(+d.dataset.n);
      if (k !== key) return;
      const vp = page.getViewport({ scale }), dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cv = document.createElement('canvas');
      cv.width = Math.floor(vp.width * dpr); cv.height = Math.floor(vp.height * dpr);
      cv.style.width = vp.width + 'px'; cv.style.height = vp.height + 'px';
      await page.render({ canvasContext: cv.getContext('2d'), viewport: page.getViewport({ scale: scale * dpr }) }).promise;
      if (k !== key) return;
      d.style.width = vp.width + 'px'; d.style.height = vp.height + 'px'; d.replaceChildren(cv);
    };
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) renderPage(e.target).catch(() => {}); }), { root: scroller, rootMargin: '800px 0px' });
    const relayout = () => { key++; divs.forEach((d) => { d._k = 0; d.replaceChildren(); }); size(); io.disconnect(); divs.forEach((d) => io.observe(d)); zl.textContent = Math.round(scale * 100) + '%'; };
    const fitWidth = () => { scale = clamp((ctx.stageWidth() - 48) / base.width, 0.4, 1.6); relayout(); };
    const zl = tlabel('100%');
    const pageIn = h('input', { class: 'tnum', type: 'number', min: 1, max: total, value: 1 });
    const goto = (n) => { n = clamp(n, 1, total); divs[n - 1].scrollIntoView({ block: 'start' }); };
    pageIn.addEventListener('change', () => goto(+pageIn.value || 1));
    let tick = 0;
    scroller.addEventListener('scroll', () => {
      if (tick) return; tick = requestAnimationFrame(() => {
        tick = 0; const mid = scroller.scrollTop + scroller.clientHeight / 3; let cur = 1;
        for (let i = 0; i < divs.length; i++) { if (divs[i].offsetTop <= mid) cur = i + 1; else break; }
        if (document.activeElement !== pageIn) pageIn.value = cur;
      });
    });
    scroller.addEventListener('wheel', (e) => { if (e.ctrlKey) { e.preventDefault(); scale = clamp(scale * (e.deltaY < 0 ? 1.1 : 1 / 1.1), 0.3, 4); relayout(); } }, { passive: false });
    const zoom = (k) => { scale = clamp(scale * k, 0.3, 4); relayout(); };
    fitWidth();
    return {
      el: scroller,
      tools: [tbtn(ICON.minus, 'تصغير', () => zoom(1 / 1.2)), zl, tbtn(ICON.plus, 'تكبير', () => zoom(1.2)), tbtn(ICON.fit, 'ملاءمة العرض', fitWidth), tsep(),
        tlabel('صفحة'), pageIn, tlabel('من ' + total)],
      keys: { '+': () => zoom(1.2), '=': () => zoom(1.2), '-': () => zoom(1 / 1.2), '0': fitWidth },
      destroy: () => { io.disconnect(); doc.destroy(); },
    };
  };
  R.iframe = async (f, ctx) => ({ el: h('iframe', { class: 'v-frame', src: ctx.url.preview, title: f.name }) });

  // ----- HTML -----
  R.html = async (f, ctx) => {
    const holder = h('div', { class: 'v-fill' });
    let src = false, cur = null;
    const show = async () => {
      if (cur && cur.destroy) cur.destroy();
      holder.replaceChildren();
      cur = src ? await R.text(f, ctx, { lang: 'xml' }) : await R.iframe(f, ctx);
      holder.append(cur.el);
    };
    await show();
    const t = tbtn(ICON.eye, 'الكود المصدري / المعاينة', async () => { src = !src; t.classList.toggle('on', src); await show(); });
    return { el: holder, tools: [note('عرض آمن بدون تشغيل سكربتات'), t] };
  };

  // ----- نص وكود -----
  function splitHighlighted(html) {
    const out = []; let open = [];
    for (const raw of html.split('\n')) {
      const prefix = open.join(''); const cur = [...open];
      raw.replace(/<span[^>]*>|<\/span>/g, (m) => { if (m === '</span>') cur.pop(); else cur.push(m); return m; });
      out.push(prefix + raw + '</span>'.repeat(cur.length)); open = cur;
    }
    return out;
  }
  R.text = async (f, ctx, opt = {}) => {
    const k = kindOf(f);
    const lang = opt.lang || k.lang || (k.kind === 'json' ? 'json' : 'plaintext');
    const { text, truncated } = opt.pre || await fetchText(ctx.url.raw, f.size);
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    ctx.meta('عدد الأسطر', lines.length + (truncated ? '+' : ''));
    let htmlLines = null;
    if (lang !== 'plaintext' && text.length < 400000) {
      try {
        await loadScript('/vendor/hljs.js');
        if (window.hljs.getLanguage(lang)) htmlLines = splitHighlighted(window.hljs.highlight(text.replace(/\r\n?/g, '\n'), { language: lang, ignoreIllegals: true }).value);
      } catch (_) { /* بدون تلوين */ }
    }
    const code = h('div', { class: 'code', dir: 'ltr' });
    const frag = document.createDocumentFragment();
    lines.forEach((ln, i) => {
      const row = h('div', { class: 'l' });
      if (htmlLines) row.innerHTML = htmlLines[i] || ''; else row.textContent = ln;
      if (!ln) row.classList.add('empty');
      frag.append(row);
    });
    code.append(frag);
    const box = h('div', { class: 'v-code' }, code);
    let fs = 13, wrap = false;
    const setFs = (d) => { fs = clamp(fs + d, 9, 28); code.style.fontSize = fs + 'px'; };
    setFs(0);
    const wbtn = tbtn(ICON.wrap, 'التفاف الأسطر', () => { wrap = !wrap; code.classList.toggle('wrap', wrap); wbtn.classList.toggle('on', wrap); });
    const gl = h('input', { class: 'tnum', type: 'number', min: 1, max: lines.length, placeholder: 'سطر' });
    gl.addEventListener('change', () => { const r = code.children[clamp((+gl.value || 1) - 1, 0, lines.length - 1)]; if (r) { r.scrollIntoView({ block: 'center' }); r.classList.add('flash'); setTimeout(() => r.classList.remove('flash'), 1400); } });
    const tools = [tlabel(lang === 'plaintext' ? 'نص' : lang), tsep(), tbtn(ICON.minus, 'تصغير الخط', () => setFs(-1)), tbtn(ICON.plus, 'تكبير الخط', () => setFs(1)), wbtn,
      tbtn(ICON.copy, 'نسخ المحتوى', async () => { try { await navigator.clipboard.writeText(text); toast('تم النسخ'); } catch (_) { toast('تعذر النسخ', true); } }), tsep(), gl];
    const el2 = truncated ? h('div', { class: 'v-fill col' }, note(`تم عرض أول ${fmtSize(MAX_TEXT)} فقط من الملف — نزّله لمشاهدته كاملاً`), box) : box;
    return { el: el2, tools };
  };
  R.textfile = (f, ctx) => R.text(f, ctx);

  // ----- Markdown -----
  R.markdown = async (f, ctx) => {
    const { text } = await fetchText(ctx.url.raw, f.size);
    await loadScript('/vendor/marked.js');
    const body = h('article', { class: 'md paper' });
    body.innerHTML = sanitize(window.marked.parse(text, { gfm: true, breaks: false }));
    body.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,td,th,blockquote').forEach((n) => n.setAttribute('dir', 'auto'));
    body.querySelectorAll('pre code').forEach((c) => {
      const m = /language-(\w+)/.exec(c.className);
      if (m) loadScript('/vendor/hljs.js').then(() => { if (window.hljs.getLanguage(m[1])) c.innerHTML = window.hljs.highlight(c.textContent, { language: m[1], ignoreIllegals: true }).value; }).catch(() => {});
    });
    const holder = h('div', { class: 'v-scroll' }, body);
    let src = false, srcView = null;
    const t = tbtn(ICON.eye, 'الكود المصدري / المعاينة', async () => {
      src = !src; t.classList.toggle('on', src); holder.replaceChildren();
      if (src) { srcView = srcView || await R.text(f, ctx, { lang: 'markdown', pre: { text, truncated: false } }); holder.append(srcView.el); } else holder.append(body);
    });
    return { el: holder, tools: [t] };
  };

  // ----- JSON (شجرة + نص منسق) -----
  function jsonTree(v, key, depth) {
    const isObj = v && typeof v === 'object';
    const keyEl = key !== null ? [h('span', { class: 'jk', text: String(key) }), ': '] : [];
    if (!isObj) {
      const t = v === null ? 'null' : typeof v;
      return h('div', { class: 'jl' }, ...keyEl, h('span', { class: 'jv ' + t, text: t === 'string' ? JSON.stringify(v) : String(v) }));
    }
    const arr = Array.isArray(v), entries = arr ? v.map((x, i) => [i, x]) : Object.entries(v);
    const d = h('details', { class: 'jd' });
    if (depth < 2) d.open = true;
    d.append(h('summary', {}, ...keyEl, h('span', { class: 'jb', text: arr ? `[ ${entries.length} ]` : `{ ${entries.length} }` })));
    const kids = h('div', { class: 'jc' });
    entries.slice(0, 500).forEach(([k, x]) => kids.append(jsonTree(x, k, depth + 1)));
    if (entries.length > 500) kids.append(note(`… و${entries.length - 500} عنصر إضافي`));
    d.append(kids); return d;
  }
  R.json = async (f, ctx) => {
    const { text, truncated } = await fetchText(ctx.url.raw, f.size);
    let data; try { data = JSON.parse(text); } catch (_) { return R.text(f, ctx, { lang: 'json', pre: { text, truncated } }); }
    const holder = h('div', { class: 'v-scroll' });
    const tree = h('div', { class: 'jtree', dir: 'ltr' }, jsonTree(data, null, 0));
    const pretty = await R.text(f, ctx, { lang: 'json', pre: { text: JSON.stringify(data, null, 2), truncated: false } });
    let mode = 'tree';
    const show = () => { holder.replaceChildren(mode === 'tree' ? tree : pretty.el); };
    show();
    const sel = tsel([['tree', 'شجرة'], ['pretty', 'نص منسق']], 'tree', (v) => { mode = v; show(); });
    const setAll = (o) => tree.querySelectorAll('details').forEach((d) => { d.open = o; });
    return { el: holder, tools: [sel, tbtn(ICON.plus, 'فتح الكل', () => { mode = 'tree'; sel.value = 'tree'; show(); setAll(true); }), tbtn(ICON.minus, 'طي الكل', () => setAll(false)), tsep(), ...pretty.tools.slice(2, 6)] };
  };

  // ----- جداول (CSV / Excel) -----
  function colName(i) { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
  function dataTable(rows, { header, limitRows = 2000, limitCols = 80 }) {
    const ncols = Math.min(limitCols, rows.reduce((m, r) => Math.max(m, r.length), 0));
    const head = header ? rows[0] : null, body = header ? rows.slice(1) : rows;
    let sortCol = -1, dir = 1, q = '';
    const info = h('span', { class: 'tlabel' });
    const table = h('table', { class: 'dt', dir: 'auto' });
    const thead = h('thead'), tbody = h('tbody');
    table.append(thead, tbody);
    const tr = h('tr', {}, h('th', { class: 'rn', text: '#' }));
    for (let c = 0; c < ncols; c++) {
      const th = h('th', { text: header ? String(head[c] ?? '') : colName(c), title: 'ترتيب' });
      th.addEventListener('click', () => { dir = sortCol === c ? -dir : 1; sortCol = c; draw(); });
      tr.append(th);
    }
    thead.append(tr);
    function draw() {
      let list = body.map((r, i) => [i + 1, r]);
      if (q) list = list.filter(([, r]) => r.some((v) => String(v ?? '').toLowerCase().includes(q)));
      if (sortCol >= 0) list.sort((a, b) => { const x = a[1][sortCol] ?? '', y = b[1][sortCol] ?? ''; const nx = parseFloat(x), ny = parseFloat(y); return (isNaN(nx) || isNaN(ny) ? String(x).localeCompare(String(y), 'ar', { numeric: true }) : nx - ny) * dir; });
      [...thead.querySelectorAll('th')].forEach((th, i) => th.classList.toggle('sorted', i - 1 === sortCol));
      const shown = list.slice(0, limitRows);
      const frag = document.createDocumentFragment();
      shown.forEach(([n, r]) => { const row = h('tr', {}, h('td', { class: 'rn', text: header ? n : n })); for (let c = 0; c < ncols; c++) row.append(h('td', { text: r[c] == null ? '' : String(r[c]) })); frag.append(row); });
      tbody.replaceChildren(frag);
      info.textContent = `${list.length.toLocaleString('ar-EG')} صف` + (list.length > limitRows ? ` (يعرض أول ${limitRows.toLocaleString('ar-EG')})` : '') + ` · ${ncols} عمود`;
    }
    draw();
    const search = h('input', { class: 'tsearch', type: 'search', placeholder: 'تصفية الصفوف…' });
    search.addEventListener('input', () => { q = search.value.trim().toLowerCase(); draw(); });
    return { el: h('div', { class: 'v-scroll tbl' }, table), tools: [search, info] };
  }
  function parseCSV(text, delim) {
    const rows = []; let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"') q = true;
      else if (c === delim) { row.push(cur); cur = ''; }
      else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
      else if (c !== '\r') cur += c;
    }
    if (cur || row.length) { row.push(cur); rows.push(row); }
    return rows;
  }
  R.csv = async (f, ctx) => {
    const { text, truncated } = await fetchText(ctx.url.raw, f.size);
    const t = text.replace(/^﻿/, ''), firstLine = t.split('\n', 1)[0];
    const delim = ext(f.name) === 'tsv' ? '\t' : [',', ';', '\t', '|'].map((d) => [d, firstLine.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
    let rows = parseCSV(t, delim).filter((r) => r.length > 1 || (r[0] || '').trim());
    if (truncated) rows.pop();
    if (!rows.length) throw new Error('الملف فارغ');
    const dt = dataTable(rows, { header: true });
    return { el: truncated ? h('div', { class: 'v-fill col' }, note('عرض جزئي — الملف كبير'), dt.el) : dt.el, tools: dt.tools };
  };
  R.sheet = async (f, ctx) => {
    if (f.size > MAX_OFFICE) throw new Error('الملف كبير جداً للمعاينة.');
    await loadScript('/vendor/xlsx.js');
    const wb = window.XLSX.read(await fetchBuf(ctx.url.raw), { type: 'array', cellDates: true, sheetRows: 5001 });
    ctx.meta('عدد الأوراق', wb.SheetNames.length);
    const holder = h('div', { class: 'v-fill col' });
    const tabs = h('div', { class: 'tabs' });
    const view = h('div', { class: 'v-fill' });
    const toolsBox = h('span', { class: 'tools-inline' });
    const cache = {};
    const open = (name, btn) => {
      tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === btn));
      if (!cache[name]) {
        const rows = window.XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: '', blankrows: false });
        cache[name] = rows.length ? dataTable(rows, { header: false }) : { el: note('الورقة فارغة'), tools: [] };
      }
      view.replaceChildren(cache[name].el); toolsBox.replaceChildren(...cache[name].tools);
    };
    wb.SheetNames.forEach((n, i) => { const b = h('button', { text: n }); b.addEventListener('click', () => open(n, b)); tabs.append(b); if (i === 0) setTimeout(() => open(n, b)); });
    holder.append(view, tabs);
    return { el: holder, tools: [toolsBox] };
  };

  // ----- Word -----
  R.docx = async (f, ctx) => {
    if (f.size > MAX_OFFICE) throw new Error('الملف كبير جداً للمعاينة.');
    await loadScript('/vendor/mammoth.js');
    const res = await window.mammoth.convertToHtml({ arrayBuffer: await fetchBuf(ctx.url.raw) });
    const paper = h('article', { class: 'paper doc' });
    paper.innerHTML = sanitize(res.value);
    paper.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,td,th').forEach((n) => n.setAttribute('dir', 'auto'));
    if (!paper.textContent.trim() && !paper.querySelector('img')) paper.append(note('المستند فارغ أو لا يحتوي على نص قابل للعرض.'));
    ctx.meta('عدد الكلمات', (paper.textContent.match(/\S+/g) || []).length.toLocaleString('ar-EG'));
    let fs = 16;
    const setFs = (d) => { fs = clamp(fs + d, 11, 28); paper.style.fontSize = fs + 'px'; };
    setFs(0);
    return { el: h('div', { class: 'v-scroll' }, paper), tools: [tbtn(ICON.minus, 'تصغير الخط', () => setFs(-1)), tbtn(ICON.plus, 'تكبير الخط', () => setFs(1)), note('معاينة مبسطة — التنسيق قد يختلف عن Word')] };
  };

  // ----- PowerPoint -----
  R.pptx = async (f, ctx) => {
    if (f.size > MAX_OFFICE) throw new Error('الملف كبير جداً للمعاينة.');
    await loadScript('/vendor/jszip.js');
    const zip = await window.JSZip.loadAsync(await fetchBuf(ctx.url.raw));
    const names = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => parseInt(a.match(/(\d+)\.xml/)[1], 10) - parseInt(b.match(/(\d+)\.xml/)[1], 10));
    if (!names.length) throw new Error('لا توجد شرائح قابلة للعرض.');
    ctx.meta('عدد الشرائح', names.length);
    const blobs = [];
    const grid = h('div', { class: 'slides' });
    for (let i = 0; i < names.length; i++) {
      const xml = new DOMParser().parseFromString(await zip.file(names[i]).async('string'), 'application/xml');
      const paras = [...xml.getElementsByTagNameNS('*', 'p')].map((p) => [...p.getElementsByTagNameNS('*', 't')].map((t) => t.textContent).join('')).filter((t) => t.trim());
      const card = h('div', { class: 'slide' }, h('span', { class: 'sn', text: i + 1 }));
      const inner = h('div', { class: 'si' });
      if (paras[0]) inner.append(h('h3', { text: paras[0], dir: 'auto' }));
      paras.slice(1, 14).forEach((t) => inner.append(h('p', { text: t, dir: 'auto' })));
      if (!paras.length) inner.append(h('p', { class: 'muted', text: '(شريحة بدون نص)' }));
      card.append(inner);
      const relName = names[i].replace('slides/', 'slides/_rels/') + '.rels', rel = zip.file(relName);
      if (rel) {
        const rx = new DOMParser().parseFromString(await rel.async('string'), 'application/xml');
        const imgs = [...rx.getElementsByTagName('Relationship')].filter((r) => /\/image$/.test(r.getAttribute('Type') || '')).slice(0, 3);
        const strip = h('div', { class: 'sims' });
        for (const r of imgs) {
          const p = 'ppt/' + (r.getAttribute('Target') || '').replace(/^\.\.\//, ''), file = zip.file(p);
          if (file && /\.(png|jpe?g|gif|webp|bmp)$/i.test(p)) { const url = URL.createObjectURL(await file.async('blob')); blobs.push(url); strip.append(h('img', { src: url, alt: '' })); }
        }
        if (strip.children.length) card.append(strip);
      }
      grid.append(card);
    }
    return { el: h('div', { class: 'v-scroll' }, grid), tools: [note('عرض النصوص والصور من الشرائح — التصميم الكامل يتطلب PowerPoint')], destroy: () => blobs.forEach(URL.revokeObjectURL) };
  };

  // ----- ZIP -----
  R.zip = async (f, ctx) => {
    if (f.size > MAX_ZIP) throw new Error('الأرشيف كبير جداً لعرض محتوياته.');
    await loadScript('/vendor/jszip.js');
    const zip = await window.JSZip.loadAsync(await fetchBuf(ctx.url.raw));
    const entries = Object.values(zip.files).sort((a, b) => a.name.localeCompare(b.name));
    const nFiles = entries.filter((e) => !e.dir).length;
    ctx.meta('عدد العناصر', `${nFiles} ملف`);
    const list = h('div', { class: 'ztree', dir: 'ltr' });
    entries.slice(0, 3000).forEach((e) => {
      const depth = e.name.replace(/\/$/, '').split('/').length - 1, base = e.name.replace(/\/$/, '').split('/').pop();
      const sz = e._data && typeof e._data.uncompressedSize === 'number' ? fmtSize(e._data.uncompressedSize) : '';
      list.append(h('div', { class: 'zr' + (e.dir ? ' dir' : ''), style: { paddingInlineStart: 12 + depth * 18 + 'px' } },
        h('span', { class: 'zi', html: e.dir ? ICON.folder : ICON.file }),
        h('span', { class: 'zn', text: base }), h('span', { class: 'zs', text: e.dir ? '' : sz })));
    });
    if (entries.length > 3000) list.append(note(`… و${entries.length - 3000} عنصر إضافي`));
    return { el: h('div', { class: 'v-scroll' }, list), tools: [tlabel(`${nFiles} ملف · ${fmtSize(f.size)} مضغوط`)] };
  };

  // ----- أي ملف آخر: معلومات + Hex -----
  async function hexView(f, ctx, bytes = 4096) {
    const buf = new Uint8Array(await fetchBuf(ctx.url.raw, `bytes=0-${bytes - 1}`));
    const wrap = h('div', { class: 'hex', dir: 'ltr' });
    for (let o = 0; o < buf.length; o += 16) {
      const ch = buf.slice(o, o + 16);
      const hx = [...ch].map((b) => b.toString(16).padStart(2, '0')).join(' ').padEnd(47, ' ');
      const as = [...ch].map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : '·')).join('');
      wrap.append(h('div', { class: 'hr' }, h('span', { class: 'ho', text: o.toString(16).padStart(8, '0') }), h('span', { class: 'hh', text: hx }), h('span', { class: 'ha', text: as })));
    }
    return { wrap, buf };
  }
  R.unknown = async (f, ctx) => {
    // محاولة اكتشاف النص
    const head = new Uint8Array(await fetchBuf(ctx.url.raw, 'bytes=0-4095'));
    let bad = 0; for (const b of head) if (b === 0 || (b < 7) || (b > 13 && b < 32 && b !== 27)) bad++;
    if (head.length && bad / head.length < 0.01) { try { new TextDecoder('utf-8', { fatal: true }).decode(head.slice(0, head.length - 3)); return R.text(f, ctx, { lang: 'plaintext' }); } catch (_) { /* ثنائي */ } }
    return R.fallback(f, ctx, 'لا تتوفر معاينة مباشرة لهذا النوع من الملفات.');
  };
  R.fallback = async (f, ctx, msg) => {
    const cat = categoryOf(f), color = CAT_COLOR[cat];
    const badge = h('div', { class: 'badge big', style: { '--c': color }, text: (ext(f.name) || 'FILE').slice(0, 4).toUpperCase() });
    const box = h('div', { class: 'v-fallback' }, badge, h('h3', { text: f.name }), h('p', { class: 'muted', text: msg }),
      h('div', { class: 'row center' }, h('button', { class: 'btn primary', html: ICON.dl + ' تنزيل الملف', onclick: () => S.act.download(f) })));
    try {
      const { wrap } = await hexView(f, ctx, 2048);
      box.append(h('div', { class: 'hex-title', text: 'أول 2KB من البيانات (Hex)' }), wrap);
    } catch (_) { /* تجاهل */ }
    return { el: h('div', { class: 'v-scroll' }, box) };
  };

  // ======================== الهيكل والتحكم ========================
  function build() {
    el = h('div', { class: 'viewer hidden', role: 'dialog', 'aria-modal': 'true' },
      h('div', { class: 'v-top' },
        h('button', { class: 'tb', id: 'vClose', title: 'إغلاق (Esc)', 'aria-label': 'إغلاق', html: ICON.close }),
        h('div', { class: 'v-title' }, h('span', { class: 'v-badge' }), h('div', { class: 'v-names' }, h('b', { id: 'vName' }), h('small', { id: 'vSub' }))),
        h('div', { class: 'v-tools', id: 'vTools' }),
        h('div', { class: 'v-actions' },
          h('button', { class: 'tb', id: 'vStar', title: 'تمييز', 'aria-label': 'تمييز', html: ICON.star }),
          h('button', { class: 'tb', id: 'vShare', title: 'مشاركة', 'aria-label': 'مشاركة', html: ICON.share }),
          h('button', { class: 'tb', id: 'vInfo', title: 'معلومات (I)', 'aria-label': 'معلومات', html: ICON.info }),
          h('button', { class: 'tb', id: 'vFull', title: 'ملء الشاشة (F)', 'aria-label': 'ملء الشاشة', html: ICON.full }),
          h('button', { class: 'btn primary sm', id: 'vDl', html: ICON.dl + '<span>تنزيل</span>' }))),
      h('div', { class: 'v-main' },
        h('button', { class: 'v-nav prev', id: 'vPrev', 'aria-label': 'السابق', html: ICON.prev }),
        h('div', { class: 'v-stage', id: 'vStage' }),
        h('button', { class: 'v-nav next', id: 'vNext', 'aria-label': 'التالي', html: ICON.next }),
        h('aside', { class: 'v-info hidden', id: 'vInfoPanel' })),
      h('div', { class: 'v-loading hidden', id: 'vLoading' }, h('div', { class: 'spin' })));
    document.body.append(el);
    $('#vClose').addEventListener('click', close);
    $('#vPrev').addEventListener('click', () => step(-1)); // RTL: السابق على اليمين
    $('#vNext').addEventListener('click', () => step(1));
    $('#vDl').addEventListener('click', () => S.act.download(cur()));
    $('#vShare').addEventListener('click', () => S.act.share(cur()));
    $('#vStar').addEventListener('click', async () => { await S.act.star(cur()); paintHeader(); });
    $('#vInfo').addEventListener('click', toggleInfo);
    $('#vFull').addEventListener('click', () => { if (document.fullscreenElement) document.exitFullscreen(); else el.requestFullscreen && el.requestFullscreen().catch(() => {}); });
    document.addEventListener('keydown', onKey);
  }
  const cur = () => S.list[S.i];

  function onKey(e) {
    if (!el || el.classList.contains('hidden')) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) { if (e.key === 'Escape') t.blur(); return; }
    if (e.key === 'Escape') { if (!document.fullscreenElement) close(); }
    else if (e.key === 'ArrowLeft') step(1);   // الواجهة RTL: اليسار = التالي
    else if (e.key === 'ArrowRight') step(-1);
    else if (e.key.toLowerCase() === 'i') toggleInfo();
    else if (e.key.toLowerCase() === 'f') $('#vFull').click();
    else if (S.keys && S.keys[e.key.toLowerCase()]) { e.preventDefault(); S.keys[e.key.toLowerCase()](); }
  }
  function toggleInfo() { S.info = !S.info; $('#vInfoPanel').classList.toggle('hidden', !S.info); $('#vInfo').classList.toggle('on', S.info); }
  function step(n) {
    const next = S.i + n;
    if (next < 0 || next >= S.list.length) return;
    S.i = next; render();
  }
  function close() {
    cleanup(); el.classList.add('hidden'); document.body.classList.remove('noscroll');
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    if (S.onClose) S.onClose();
  }
  function cleanup() { S.token++; if (S.destroy) { try { S.destroy(); } catch (_) {} } S.destroy = null; S.keys = null; $('#vStage').replaceChildren(); $('#vTools').replaceChildren(); }

  function paintHeader() {
    const f = cur(), k = kindOf(f), cat = categoryOf(f);
    $('#vName').textContent = f.name; $('#vName').title = f.name;
    $('#vSub').textContent = `${KIND_LABEL[k.kind]} · ${fmtSize(f.size)}` + (S.list.length > 1 ? ` · ${S.i + 1} / ${S.list.length}` : '');
    const b = el.querySelector('.v-badge'); b.textContent = (k.ext || 'FILE').slice(0, 4).toUpperCase(); b.style.background = CAT_COLOR[cat];
    $('#vStar').classList.toggle('star-on', !!f.starred);
    $('#vPrev').classList.toggle('hidden', S.i <= 0); $('#vNext').classList.toggle('hidden', S.i >= S.list.length - 1);
  }
  function fillInfo(f, extra) {
    const k = kindOf(f), rows = [['الاسم', f.name], ['النوع', KIND_LABEL[k.kind]], ['الامتداد', k.ext ? '.' + k.ext : '—'], ['الحجم', `${fmtSize(f.size)} (${f.size.toLocaleString('ar-EG')} بايت)`],
      ['تاريخ الرفع', fmtDate(f.uploadedAt, true)], ['مرات التنزيل', f.downloads], ['المشاركة', f.shared ? 'مفعّلة' : 'غير مشاركة'], ...extra];
    $('#vInfoPanel').replaceChildren(h('h4', { text: 'معلومات الملف' }), ...rows.map(([a, b]) => h('div', { class: 'ir' }, h('span', { text: a }), h('b', { text: String(b) }))));
  }

  async function render() {
    cleanup();
    const f = cur(), my = S.token, k = kindOf(f), extra = [];
    paintHeader(); fillInfo(f, extra);
    $('#vLoading').classList.remove('hidden');
    const ctx = {
      url: urls(f), alive: () => my === S.token,
      stageWidth: () => $('#vStage').clientWidth || 800,
      meta: (a, b) => {
        const i = extra.findIndex((x) => x[0] === a);
        if (i >= 0) extra[i][1] = b; else extra.push([a, b]);
        if (my === S.token) fillInfo(f, extra);
      },
    };
    let res;
    try {
      const fn = R[k.kind === 'code' || k.kind === 'text' ? 'text' : k.kind] || R.unknown;
      res = await fn(f, ctx);
    } catch (err) {
      try { res = await R.fallback(f, ctx, err.message || 'تعذرت معاينة هذا الملف.'); } catch (_) { res = { el: note('تعذرت المعاينة') }; }
    }
    if (my !== S.token) { if (res && res.destroy) try { res.destroy(); } catch (_) {} return; }
    S.destroy = res.destroy || null; S.keys = res.keys || null;
    $('#vStage').replaceChildren(res.el);
    $('#vTools').replaceChildren(...(res.tools || []));
    $('#vLoading').classList.add('hidden');
  }

  function open(list, index, act, onClose) {
    if (!el) build();
    S = { list, i: index, act, token: S.token + 1, destroy: null, keys: null, info: S.info, onClose };
    el.classList.remove('hidden'); document.body.classList.add('noscroll');
    $('#vInfoPanel').classList.toggle('hidden', !S.info);
    render();
  }
  function refresh() { if (el && !el.classList.contains('hidden')) paintHeader(); }

  return { open, close, refresh, isOpen: () => !!el && !el.classList.contains('hidden') };
})();
