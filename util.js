'use strict';
window.U = (() => {
  const ICON = {
    dl: '<svg viewBox="0 0 24 24"><path d="M12 4v12m0 0 5-5m-5 5-5-5M5 20h14"/></svg>',
    eye: '<svg viewBox="0 0 24 24"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    share: '<svg viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1"/></svg>',
    star: '<svg viewBox="0 0 24 24"><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/></svg>',
    edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"/></svg>',
    del: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
    close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>',
    full: '<svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
    next: '<svg viewBox="0 0 24 24"><path d="m15 6-6 6 6 6"/></svg>',
    prev: '<svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg>',
    plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
    minus: '<svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg>',
    rotate: '<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.6-5.9M20 4v5h-5"/></svg>',
    fit: '<svg viewBox="0 0 24 24"><path d="M4 4h6M4 4v6M20 4h-6M20 4v6M4 20h6M4 20v-6M20 20h-6M20 20v-6"/></svg>',
    copy: '<svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/></svg>',
    wrap: '<svg viewBox="0 0 24 24"><path d="M3 6h18M3 12h14a3 3 0 0 1 0 6h-4m0 0 2-2m-2 2 2 2M3 18h5"/></svg>',
    folder: '<svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
    folderPlus: '<svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM12 10v6M9 13h6"/></svg>',
    move: '<svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 13h6m0 0-2-2m2 2-2 2"/></svg>',
    restore: '<svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7M3 4v5h5"/></svg>',
    zip: '<svg viewBox="0 0 24 24"><path d="M4 7h16v13H4zM3 4h18v3H3zM10 11h4"/></svg>',
    check: '<svg viewBox="0 0 24 24"><path d="m5 12 5 5 9-10"/></svg>',
    file: '<svg viewBox="0 0 24 24"><path d="M6 3h8l4 4v14H6zM14 3v4h4"/></svg>',
    upload: '<svg viewBox="0 0 24 24"><path d="M12 16V4m0 0L7 9m5-5 5 5M5 20h14"/></svg>',
    search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>',
    trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
    clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    more: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/></svg>',
  };

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'html') el.innerHTML = v; // نصوص ثابتة موثوقة فقط
      else if (k === 'style') Object.entries(v).forEach(([p, x]) => (p.startsWith('--') ? el.style.setProperty(p, x) : (el.style[p] = x)));
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    kids.flat().forEach((c) => { if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(c)); });
    return el;
  }

  const fmtSize = (b) => {
    if (b < 1024) return b + ' B';
    const u = ['KB', 'MB', 'GB', 'TB']; let i = -1;
    do { b /= 1024; i++; } while (b >= 1024 && i < u.length - 1);
    return b.toFixed(b >= 100 ? 0 : 1) + ' ' + u[i];
  };
  function fmtDate(iso, full) {
    const d = new Date(iso), diff = (Date.now() - d) / 1000;
    if (!full) {
      if (diff < 60) return 'الآن';
      if (diff < 3600) return `قبل ${Math.floor(diff / 60)} د`;
      if (diff < 86400) return `قبل ${Math.floor(diff / 3600)} س`;
    }
    return d.toLocaleString('ar-EG', full ? { dateStyle: 'long', timeStyle: 'short' } : { year: 'numeric', month: 'short', day: 'numeric' });
  }

  // ---------- تحديد النوع ----------
  const ext = (name) => { const m = /\.([^.]+)$/.exec(name || ''); return m ? m[1].toLowerCase() : ''; };
  const LANG = {
    js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript',
    py: 'python', java: 'java', c: 'c', h: 'c', cpp: 'cpp', cc: 'cpp', cxx: 'cpp', hpp: 'cpp', cs: 'csharp', go: 'go',
    rs: 'rust', rb: 'ruby', php: 'php', swift: 'swift', kt: 'kotlin', kts: 'kotlin', sh: 'bash', bash: 'bash', zsh: 'bash',
    sql: 'sql', css: 'css', scss: 'scss', less: 'less', xml: 'xml', xsl: 'xml', yml: 'yaml', yaml: 'yaml', toml: 'ini',
    ini: 'ini', cfg: 'ini', conf: 'ini', env: 'ini', lua: 'lua', r: 'r', pl: 'perl', vue: 'xml', svelte: 'xml',
    diff: 'diff', patch: 'diff', graphql: 'graphql', gql: 'graphql', vb: 'vbnet', m: 'objectivec', mk: 'makefile',
    dart: 'plaintext', scala: 'plaintext', ps1: 'plaintext', bat: 'plaintext', gradle: 'plaintext', gitignore: 'plaintext', dockerfile: 'bash',
  };
  const SETS = {
    image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'avif', 'ico'], svg: ['svg'],
    video: ['mp4', 'm4v', 'webm', 'ogv', 'mov', 'mkv'], audio: ['mp3', 'wav', 'ogg', 'oga', 'm4a', 'aac', 'flac', 'opus'],
    pdf: ['pdf'], markdown: ['md', 'markdown', 'mdx'], json: ['json', 'jsonc', 'geojson', 'webmanifest'], csv: ['csv', 'tsv'],
    sheet: ['xlsx', 'xlsm', 'xls', 'ods'], docx: ['docx'], pptx: ['pptx'], zip: ['zip', 'jar', 'apk', 'war', 'epub'],
    html: ['html', 'htm'], text: ['txt', 'log', 'text', 'nfo', 'lst'],
  };
  function kindOf(f) {
    const e = ext(f.name), base = (f.name || '').toLowerCase();
    for (const [k, list] of Object.entries(SETS)) if (list.includes(e)) return { kind: k, ext: e };
    if (LANG[e]) return { kind: 'code', lang: LANG[e], ext: e };
    if (base === 'dockerfile') return { kind: 'code', lang: 'bash', ext: '' };
    if (base === 'makefile') return { kind: 'code', lang: 'makefile', ext: '' };
    const t = f.type || '';
    if (t.startsWith('image/')) return { kind: 'image', ext: e };
    if (t.startsWith('video/')) return { kind: 'video', ext: e };
    if (t.startsWith('audio/')) return { kind: 'audio', ext: e };
    if (t === 'application/pdf') return { kind: 'pdf', ext: e };
    if (t === 'application/json') return { kind: 'json', ext: e };
    if (t.startsWith('text/')) return { kind: 'text', ext: e };
    return { kind: 'unknown', ext: e };
  }
  const CAT_OF = {
    image: 'image', svg: 'image', video: 'video', audio: 'audio', code: 'code', json: 'code', html: 'code',
    pdf: 'doc', markdown: 'doc', csv: 'doc', sheet: 'doc', docx: 'doc', pptx: 'doc', text: 'doc', zip: 'archive',
  };
  const DOC_EXT = ['doc', 'ppt', 'odt', 'odp', 'rtf', 'pages', 'key', 'numbers'];
  const ARC_EXT = ['rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'xz'];
  function categoryOf(f) {
    const k = kindOf(f);
    if (CAT_OF[k.kind]) return CAT_OF[k.kind];
    if (ARC_EXT.includes(k.ext)) return 'archive';
    if (DOC_EXT.includes(k.ext)) return 'doc';
    return 'other';
  }
  const CAT_COLOR = { image: '#0ea5e9', video: '#e11d48', audio: '#a855f7', doc: '#4f46e5', code: '#059669', archive: '#f59e0b', other: '#64748b' };
  const KIND_LABEL = {
    image: 'صورة', svg: 'صورة متجهة', video: 'فيديو', audio: 'ملف صوتي', pdf: 'مستند PDF', markdown: 'Markdown', json: 'JSON',
    csv: 'جدول CSV', sheet: 'جدول بيانات', docx: 'مستند Word', pptx: 'عرض PowerPoint', zip: 'أرشيف مضغوط', html: 'صفحة HTML',
    code: 'ملف برمجي', text: 'ملف نصي', unknown: 'ملف',
  };

  // ---------- أدوات الشبكة والتحميل ----------
  async function fetchBuf(url, range) {
    const r = await fetch(url, { credentials: 'same-origin', headers: range ? { Range: range } : {} });
    if (!r.ok && r.status !== 206) throw new Error(r.status === 401 ? 'انتهت الجلسة' : 'تعذر تحميل الملف');
    return r.arrayBuffer();
  }
  const scripts = {};
  function loadScript(src) {
    return scripts[src] || (scripts[src] = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src; s.onload = res; s.onerror = () => { delete scripts[src]; rej(new Error('فشل تحميل مكتبة المعاينة')); };
      document.head.append(s);
    }));
  }

  // تنقية HTML القادم من تحويل المستندات
  function sanitize(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll('script,style,iframe,object,embed,link,meta,form,base,frame,frameset').forEach((n) => n.remove());
    doc.querySelectorAll('*').forEach((el) => {
      [...el.attributes].forEach((a) => {
        const n = a.name.toLowerCase(), v = a.value.trim().toLowerCase();
        if (n.startsWith('on') || n === 'style' || n === 'srcdoc') el.removeAttribute(a.name);
        else if ((n === 'href' || n === 'src' || n === 'xlink:href') && /^(javascript|vbscript):/.test(v)) el.removeAttribute(a.name);
        else if (n === 'src' && /^data:(?!image\/)/.test(v)) el.removeAttribute(a.name);
      });
      if (el.tagName === 'A') { el.setAttribute('target', '_blank'); el.setAttribute('rel', 'noopener noreferrer'); }
    });
    return doc.body.innerHTML;
  }

  function toast(msg, bad) {
    const t = h('div', { class: 'toast' + (bad ? ' bad' : ''), text: msg });
    document.getElementById('toasts').append(t);
    setTimeout(() => t.remove(), 3200);
  }

  return { ICON, h, fmtSize, fmtDate, ext, kindOf, categoryOf, CAT_COLOR, KIND_LABEL, fetchBuf, loadScript, sanitize, toast };
})();
