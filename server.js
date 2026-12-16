'use strict';

const express = require('express');
const helmet = require('helmet');
const compression = require('compression');
const multer = require('multer');
const { ZipArchive } = require('archiver');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const DB_FILE = path.join(DATA_DIR, 'files.json');
const MAX_FILE_MB = parseInt(process.env.MAX_FILE_MB || '200', 10);
const QUOTA_GB = parseFloat(process.env.STORAGE_QUOTA_GB || '10');
const ACCESS_PASSWORD = process.env.ACCESS_PASSWORD || '';
const NM = path.join(__dirname, 'node_modules');

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// ---------- قاعدة البيانات ----------
let db = { files: [], folders: [] };
try {
  const raw = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  db.files = Array.isArray(raw.files) ? raw.files : [];
  db.folders = Array.isArray(raw.folders) ? raw.folders : [];
} catch (_) { /* جديد */ }
db.files.forEach((f) => { if (f.folderId === undefined) f.folderId = null; if (f.deletedAt === undefined) f.deletedAt = null; });

let saveTimer = null;
function saveDb() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const tmp = DB_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, DB_FILE);
  }, 100);
}

// ---------- المصادقة ----------
const sessions = new Set();
function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach((c) => {
    const i = c.indexOf('=');
    if (i > -1) out[c.slice(0, i).trim()] = decodeURIComponent(c.slice(i + 1).trim());
  });
  return out;
}
const isAuthed = (req) => !ACCESS_PASSWORD || sessions.has(parseCookies(req).cb_session);
function requireAuth(req, res, next) {
  if (isAuthed(req)) return next();
  res.status(401).json({ error: 'غير مصرح. الرجاء تسجيل الدخول.' });
}
function safeEqual(a, b) {
  const ba = Buffer.from(String(a)), bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

// ---------- الإعداد ----------
const app = express();
app.set('trust proxy', 1);
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'wasm-unsafe-eval'"],
      styleSrc: ["'self'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
      imgSrc: ["'self'", 'data:', 'blob:'],
      mediaSrc: ["'self'", 'blob:'],
      frameSrc: ["'self'"],
      workerSrc: ["'self'", 'blob:'],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'self'"],
    },
  },
  crossOriginEmbedderPolicy: false,
}));
app.use(compression());
app.use(express.json({ limit: '200kb' }));

// ---------- مكتبات المعاينة (تُقدَّم من نفس الدومين) ----------
const VENDOR = {
  '/vendor/mammoth.js': 'mammoth/mammoth.browser.min.js',
  '/vendor/xlsx.js': 'xlsx/dist/xlsx.full.min.js',
  '/vendor/jszip.js': 'jszip/dist/jszip.min.js',
  '/vendor/marked.js': 'marked/lib/marked.umd.js',
  '/vendor/hljs.js': '@highlightjs/cdn-assets/highlight.min.js',
  '/vendor/pdf.mjs': 'pdfjs-dist/build/pdf.min.mjs',
  '/vendor/pdf.worker.mjs': 'pdfjs-dist/build/pdf.worker.min.mjs',
};
Object.entries(VENDOR).forEach(([url, rel]) => {
  app.get(url, (_req, res) => {
    res.type('application/javascript');
    res.setHeader('Cache-Control', 'public, max-age=604800');
    res.sendFile(path.join(NM, rel));
  });
});
const pdfStatic = { maxAge: '7d', fallthrough: true };
app.use('/vendor/pdfcmaps', express.static(path.join(NM, 'pdfjs-dist/cmaps'), pdfStatic));
app.use('/vendor/pdffonts', express.static(path.join(NM, 'pdfjs-dist/standard_fonts'), pdfStatic));
app.use('/vendor/pdfwasm', express.static(path.join(NM, 'pdfjs-dist/wasm'), pdfStatic));

// ---------- أنواع الملفات ----------
const EXT_MIME = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp',
  avif: 'image/avif', svg: 'image/svg+xml', ico: 'image/x-icon',
  pdf: 'application/pdf', mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg', mov: 'video/quicktime',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', opus: 'audio/ogg',
  html: 'text/html', htm: 'text/html',
};
const INLINE_OK = /^(image\/(png|jpe?g|gif|webp|bmp|avif|svg\+xml|x-icon)|application\/pdf|audio\/|video\/(mp4|webm|ogg|quicktime)|text\/html)/;
function extOf(name) { const m = /\.([^.]+)$/.exec(name || ''); return m ? m[1].toLowerCase() : ''; }
function mimeOf(f) {
  const e = EXT_MIME[extOf(f.name)];
  if (e) return e;
  return f.type || 'application/octet-stream';
}

// ---------- أدوات ----------
const cleanName = (s) => String(s || '').replace(/[\\/\0]/g, '_').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 255);
function fixName(name) { try { return Buffer.from(name, 'latin1').toString('utf8'); } catch (_) { return name; } }
const diskPath = (f) => path.join(UPLOAD_DIR, f.stored);
const findFile = (id) => db.files.find((x) => x.id === id);
const findFolder = (id) => db.folders.find((x) => x.id === id);

function publicFile(f) {
  return {
    id: f.id, name: f.name, size: f.size, type: mimeOf(f), uploadedAt: f.uploadedAt, downloads: f.downloads,
    starred: !!f.starred, shared: !!f.shareToken, shareToken: f.shareToken || null,
    folderId: f.folderId || null, deletedAt: f.deletedAt || null,
  };
}
function descendants(id) {
  const out = [id];
  for (let i = 0; i < out.length; i++) db.folders.filter((x) => x.parentId === out[i]).forEach((x) => out.push(x.id));
  return out;
}
function sendFile(res, f, { download, raw }) {
  const p = diskPath(f);
  if (!fs.existsSync(p)) return res.status(404).json({ error: 'الملف غير موجود على القرص.' });
  const mime = mimeOf(f);
  const encoded = encodeURIComponent(f.name).replace(/['()]/g, escape);
  const inlineOk = INLINE_OK.test(mime);
  const attach = download || (!raw && !inlineOk);
  res.setHeader('Content-Type', raw ? 'application/octet-stream' : inlineOk ? mime : 'application/octet-stream');
  res.setHeader('Content-Disposition', `${attach ? 'attachment' : 'inline'}; filename*=UTF-8''${encoded}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; sandbox");
  res.setHeader('Cache-Control', 'private, max-age=0, must-revalidate');
  res.sendFile(p, { acceptRanges: true });
}

// ---------- المصادقة ----------
app.get('/api/auth/status', (req, res) => res.json({ required: !!ACCESS_PASSWORD, authed: isAuthed(req) }));
const attempts = new Map();
app.post('/api/auth/login', (req, res) => {
  if (!ACCESS_PASSWORD) return res.json({ ok: true });
  const rec = attempts.get(req.ip) || { n: 0, t: Date.now() };
  if (Date.now() - rec.t > 15 * 60 * 1000) { rec.n = 0; rec.t = Date.now(); }
  if (rec.n >= 8) return res.status(429).json({ error: 'محاولات كثيرة. حاول لاحقاً.' });
  if (!safeEqual((req.body && req.body.password) || '', ACCESS_PASSWORD)) {
    rec.n++; attempts.set(req.ip, rec);
    return res.status(401).json({ error: 'كلمة المرور غير صحيحة.' });
  }
  const token = crypto.randomBytes(32).toString('hex');
  sessions.add(token);
  res.setHeader('Set-Cookie', `cb_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${60 * 60 * 24 * 7}${req.secure ? '; Secure' : ''}`);
  res.json({ ok: true });
});
app.post('/api/auth/logout', (req, res) => {
  sessions.delete(parseCookies(req).cb_session);
  res.setHeader('Set-Cookie', 'cb_session=; HttpOnly; Path=/; Max-Age=0');
  res.json({ ok: true });
});

// ---------- الحالة الكاملة ----------
app.get('/api/state', requireAuth, (_req, res) => {
  const used = db.files.reduce((s, f) => s + f.size, 0);
  res.json({
    files: db.files.map(publicFile),
    folders: db.folders,
    used, quota: QUOTA_GB * 1024 ** 3, maxFileMB: MAX_FILE_MB,
  });
});

// ---------- المجلدات / المشاريع ----------
const COLORS = ['indigo', 'violet', 'pink', 'red', 'orange', 'amber', 'green', 'teal', 'sky', 'slate'];
app.post('/api/folders', requireAuth, (req, res) => {
  const { name, parentId, color } = req.body || {};
  const n = cleanName(name);
  if (!n) return res.status(400).json({ error: 'اسم المجلد مطلوب.' });
  if (parentId && !findFolder(parentId)) return res.status(400).json({ error: 'المجلد الأب غير موجود.' });
  const rec = {
    id: crypto.randomUUID(), name: n, parentId: parentId || null,
    color: COLORS.includes(color) ? color : 'indigo', createdAt: new Date().toISOString(),
  };
  db.folders.push(rec); saveDb();
  res.status(201).json(rec);
});
app.patch('/api/folders/:id', requireAuth, (req, res) => {
  const f = findFolder(req.params.id);
  if (!f) return res.status(404).json({ error: 'غير موجود.' });
  const { name, color, parentId } = req.body || {};
  if (typeof name === 'string') {
    const n = cleanName(name); if (!n) return res.status(400).json({ error: 'الاسم لا يمكن أن يكون فارغاً.' });
    f.name = n;
  }
  if (COLORS.includes(color)) f.color = color;
  if (parentId !== undefined) {
    if (parentId && (!findFolder(parentId) || descendants(f.id).includes(parentId))) return res.status(400).json({ error: 'لا يمكن نقل المجلد إلى هنا.' });
    f.parentId = parentId || null;
  }
  saveDb(); res.json(f);
});
app.delete('/api/folders/:id', requireAuth, (req, res) => {
  if (!findFolder(req.params.id)) return res.status(404).json({ error: 'غير موجود.' });
  const ids = new Set(descendants(req.params.id));
  const now = new Date().toISOString();
  db.files.forEach((f) => { if (ids.has(f.folderId)) { f.folderId = null; if (!f.deletedAt) f.deletedAt = now; } });
  db.folders = db.folders.filter((x) => !ids.has(x.id));
  saveDb(); res.json({ ok: true });
});

// ---------- ZIP ----------
function uniqueName(used, name) {
  if (!used.has(name)) { used.add(name); return name; }
  const e = extOf(name), base = e ? name.slice(0, -(e.length + 1)) : name;
  for (let i = 2; ; i++) { const n = e ? `${base} (${i}).${e}` : `${base} (${i})`; if (!used.has(n)) { used.add(n); return n; } }
}
function addFolder(zip, folderId, prefix) {
  const used = new Set();
  db.files.filter((f) => f.folderId === folderId && !f.deletedAt).forEach((f) => {
    if (fs.existsSync(diskPath(f))) zip.file(diskPath(f), { name: prefix + uniqueName(used, f.name) });
  });
  db.folders.filter((x) => x.parentId === folderId).forEach((sub) => addFolder(zip, sub.id, prefix + uniqueName(used, sub.name) + '/'));
}
function streamZip(res, filename, build) {
  const zip = new ZipArchive({ zlib: { level: 6 } });
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
  zip.on('error', () => res.destroy());
  zip.pipe(res);
  build(zip);
  zip.finalize();
}
app.get('/api/folders/:id/zip', requireAuth, (req, res) => {
  const fo = findFolder(req.params.id);
  if (!fo) return res.status(404).json({ error: 'غير موجود.' });
  streamZip(res, `${fo.name}.zip`, (zip) => addFolder(zip, fo.id, ''));
});
app.get('/api/zip', requireAuth, (req, res) => {
  const ids = String(req.query.ids || '').split(',').filter(Boolean);
  const files = ids.map(findFile).filter((f) => f && !f.deletedAt && fs.existsSync(diskPath(f)));
  if (!files.length) return res.status(404).json({ error: 'لا توجد ملفات.' });
  streamZip(res, 'ملفات-محددة.zip', (zip) => {
    const used = new Set();
    files.forEach((f) => zip.file(diskPath(f), { name: uniqueName(used, f.name) }));
  });
});

// ---------- رفع ----------
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, _file, cb) => cb(null, crypto.randomBytes(16).toString('hex')),
});
const upload = multer({ storage, limits: { fileSize: MAX_FILE_MB * 1024 * 1024 } });
app.post('/api/files', requireAuth, (req, res) => {
  const folderId = findFolder(req.query.folderId) ? req.query.folderId : null;
  upload.array('files', 20)(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? `الحد الأقصى لحجم الملف ${MAX_FILE_MB} ميجابايت.` : 'فشل الرفع.' });
    const used = db.files.reduce((s, f) => s + f.size, 0);
    const incoming = (req.files || []).reduce((s, f) => s + f.size, 0);
    if (used + incoming > QUOTA_GB * 1024 ** 3) {
      (req.files || []).forEach((f) => fs.unlink(f.path, () => {}));
      return res.status(413).json({ error: 'تجاوزت المساحة المتاحة.' });
    }
    const added = (req.files || []).map((f) => {
      const rec = {
        id: crypto.randomUUID(), name: cleanName(fixName(f.originalname)) || 'file', stored: f.filename, size: f.size,
        type: f.mimetype || 'application/octet-stream', uploadedAt: new Date().toISOString(),
        downloads: 0, starred: false, shareToken: null, folderId, deletedAt: null,
      };
      db.files.unshift(rec);
      return publicFile(rec);
    });
    saveDb(); res.status(201).json({ files: added });
  });
});

// ---------- تنزيل / معاينة / خام ----------
function fileRoute(kind) {
  return (req, res) => {
    const f = findFile(req.params.id);
    if (!f) return res.status(404).json({ error: 'غير موجود.' });
    if (kind === 'download' && !req.headers.range) { f.downloads++; saveDb(); }
    sendFile(res, f, { download: kind === 'download', raw: kind === 'raw' });
  };
}
app.get('/api/files/:id/download', requireAuth, fileRoute('download'));
app.get('/api/files/:id/preview', requireAuth, fileRoute('preview'));
app.get('/api/files/:id/raw', requireAuth, fileRoute('raw'));

// ---------- تعديل / مشاركة / حذف ----------
app.patch('/api/files/:id', requireAuth, (req, res) => {
  const f = findFile(req.params.id);
  if (!f) return res.status(404).json({ error: 'غير موجود.' });
  const { name, starred, folderId } = req.body || {};
  if (typeof name === 'string') { const n = cleanName(name); if (!n) return res.status(400).json({ error: 'الاسم لا يمكن أن يكون فارغاً.' }); f.name = n; }
  if (typeof starred === 'boolean') f.starred = starred;
  if (folderId !== undefined) {
    if (folderId && !findFolder(folderId)) return res.status(400).json({ error: 'المجلد غير موجود.' });
    f.folderId = folderId || null;
  }
  saveDb(); res.json(publicFile(f));
});
app.post('/api/files/:id/share', requireAuth, (req, res) => {
  const f = findFile(req.params.id);
  if (!f) return res.status(404).json({ error: 'غير موجود.' });
  const enable = !(req.body && req.body.enable === false);
  f.shareToken = enable ? f.shareToken || crypto.randomBytes(18).toString('base64url') : null;
  saveDb(); res.json(publicFile(f));
});
app.get('/s/:token', (req, res) => {
  const f = db.files.find((x) => x.shareToken && x.shareToken === req.params.token && !x.deletedAt);
  if (!f) return res.status(404).send('الرابط غير صالح أو تم إيقاف المشاركة.');
  f.downloads++; saveDb();
  sendFile(res, f, { download: true });
});

function purge(f) {
  fs.unlink(diskPath(f), () => {});
  db.files = db.files.filter((x) => x !== f);
}
app.delete('/api/files/:id', requireAuth, (req, res) => {
  const f = findFile(req.params.id);
  if (!f) return res.status(404).json({ error: 'غير موجود.' });
  if (req.query.permanent === '1' || f.deletedAt) purge(f); else f.deletedAt = new Date().toISOString();
  saveDb(); res.json({ ok: true });
});
app.post('/api/files/:id/restore', requireAuth, (req, res) => {
  const f = findFile(req.params.id);
  if (!f) return res.status(404).json({ error: 'غير موجود.' });
  f.deletedAt = null;
  if (f.folderId && !findFolder(f.folderId)) f.folderId = null;
  saveDb(); res.json(publicFile(f));
});
app.post('/api/trash/empty', requireAuth, (_req, res) => {
  db.files.filter((f) => f.deletedAt).forEach(purge);
  saveDb(); res.json({ ok: true });
});

// عمليات جماعية
app.post('/api/files/bulk', requireAuth, (req, res) => {
  const { ids, action, folderId } = req.body || {};
  if (!Array.isArray(ids) || !ids.length) return res.status(400).json({ error: 'لا توجد عناصر محددة.' });
  if (action === 'move' && folderId && !findFolder(folderId)) return res.status(400).json({ error: 'المجلد غير موجود.' });
  const files = ids.map(findFile).filter(Boolean);
  const now = new Date().toISOString();
  files.forEach((f) => {
    if (action === 'delete') f.deletedAt = now;
    else if (action === 'restore') { f.deletedAt = null; if (f.folderId && !findFolder(f.folderId)) f.folderId = null; }
    else if (action === 'purge') purge(f);
    else if (action === 'move') f.folderId = folderId || null;
    else if (action === 'star') f.starred = true;
    else if (action === 'unstar') f.starred = false;
  });
  saveDb(); res.json({ ok: true, count: files.length });
});

// حذف تلقائي من السلة بعد 30 يوماً
setInterval(() => {
  const limit = Date.now() - 30 * 24 * 3600 * 1000;
  const old = db.files.filter((f) => f.deletedAt && new Date(f.deletedAt).getTime() < limit);
  if (old.length) { old.forEach(purge); saveDb(); }
}, 6 * 3600 * 1000).unref();

app.get('/healthz', (_req, res) => res.send('ok'));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '5m' }));
app.use((_req, res) => res.status(404).sendFile(path.join(__dirname, 'public', 'index.html')));

app.listen(PORT, () => console.log(`CloudBox يعمل على المنفذ ${PORT}`));
