'use strict';

const express = require('express');
const helmet = require('helmet');
const compression = require('compression');
const multer = require('multer');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
// على Render: اربط Persistent Disk على هذا المسار ليبقى التخزين دائماً
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const DB_FILE = path.join(DATA_DIR, 'files.json');
const MAX_FILE_MB = parseInt(process.env.MAX_FILE_MB || '200', 10);
const ACCESS_PASSWORD = process.env.ACCESS_PASSWORD || ''; // اختياري: كلمة مرور لحماية الموقع

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// ---------- قاعدة بيانات بسيطة (JSON) ----------
let db = { files: [] };
try {
  db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  if (!Array.isArray(db.files)) db.files = [];
} catch (_) {
  /* ملف جديد */
}
let saveTimer = null;
function saveDb() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const tmp = DB_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
    fs.renameSync(tmp, DB_FILE);
  }, 100);
}

// ---------- المصادقة الاختيارية ----------
const sessions = new Set();
function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach((c) => {
    const i = c.indexOf('=');
    if (i > -1) out[c.slice(0, i).trim()] = decodeURIComponent(c.slice(i + 1).trim());
  });
  return out;
}
function isAuthed(req) {
  if (!ACCESS_PASSWORD) return true;
  return sessions.has(parseCookies(req).cb_session);
}
function requireAuth(req, res, next) {
  if (isAuthed(req)) return next();
  res.status(401).json({ error: 'غير مصرح. الرجاء تسجيل الدخول.' });
}
function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

// ---------- الإعداد ----------
const app = express();
app.set('trust proxy', 1);
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:', 'blob:'],
        mediaSrc: ["'self'", 'blob:'],
        frameSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'self'"],
      },
    },
    crossOriginEmbedderPolicy: false,
  })
);
app.use(compression());
app.use(express.json({ limit: '100kb' }));

// ---------- أدوات ----------
function fixName(name) {
  // multer يفسّر الأسماء كـ latin1؛ نعيدها إلى UTF-8 لدعم العربية
  try {
    return Buffer.from(name, 'latin1').toString('utf8');
  } catch (_) {
    return name;
  }
}
function publicFile(f) {
  return {
    id: f.id,
    name: f.name,
    size: f.size,
    type: f.type,
    uploadedAt: f.uploadedAt,
    downloads: f.downloads,
    starred: !!f.starred,
    shared: !!f.shareToken,
    shareToken: f.shareToken || null,
  };
}
function diskPath(f) {
  return path.join(UPLOAD_DIR, f.stored);
}
const PREVIEWABLE = /^(image\/(png|jpe?g|gif|webp|bmp|avif)|application\/pdf|text\/plain|audio\/|video\/(mp4|webm|ogg))/;

function sendFile(res, f, { download }) {
  const p = diskPath(f);
  if (!fs.existsSync(p)) return res.status(404).json({ error: 'الملف غير موجود على القرص.' });
  const encoded = encodeURIComponent(f.name).replace(/['()]/g, escape);
  const disposition = download || !PREVIEWABLE.test(f.type) ? 'attachment' : 'inline';
  res.setHeader('Content-Type', PREVIEWABLE.test(f.type) ? f.type : 'application/octet-stream');
  res.setHeader('Content-Disposition', `${disposition}; filename*=UTF-8''${encoded}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; sandbox");
  res.sendFile(p, { acceptRanges: true });
}

// ---------- المصادقة ----------
app.get('/api/auth/status', (req, res) => {
  res.json({ required: !!ACCESS_PASSWORD, authed: isAuthed(req) });
});
const attempts = new Map();
app.post('/api/auth/login', (req, res) => {
  if (!ACCESS_PASSWORD) return res.json({ ok: true });
  const ip = req.ip;
  const rec = attempts.get(ip) || { n: 0, t: Date.now() };
  if (Date.now() - rec.t > 15 * 60 * 1000) { rec.n = 0; rec.t = Date.now(); }
  if (rec.n >= 8) return res.status(429).json({ error: 'محاولات كثيرة. حاول لاحقاً.' });
  if (!safeEqual((req.body && req.body.password) || '', ACCESS_PASSWORD)) {
    rec.n++; attempts.set(ip, rec);
    return res.status(401).json({ error: 'كلمة المرور غير صحيحة.' });
  }
  const token = crypto.randomBytes(32).toString('hex');
  sessions.add(token);
  res.setHeader(
    'Set-Cookie',
    `cb_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${60 * 60 * 24 * 7}${req.secure ? '; Secure' : ''}`
  );
  res.json({ ok: true });
});
app.post('/api/auth/logout', (req, res) => {
  sessions.delete(parseCookies(req).cb_session);
  res.setHeader('Set-Cookie', 'cb_session=; HttpOnly; Path=/; Max-Age=0');
  res.json({ ok: true });
});

// ---------- رفع الملفات ----------
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, _file, cb) => cb(null, crypto.randomBytes(16).toString('hex')),
});
const upload = multer({ storage, limits: { fileSize: MAX_FILE_MB * 1024 * 1024 } });

app.post('/api/files', requireAuth, (req, res) => {
  upload.array('files', 20)(req, res, (err) => {
    if (err) {
      const msg = err.code === 'LIMIT_FILE_SIZE' ? `الحد الأقصى لحجم الملف ${MAX_FILE_MB} ميجابايت.` : 'فشل الرفع.';
      return res.status(400).json({ error: msg });
    }
    const added = (req.files || []).map((f) => {
      const rec = {
        id: crypto.randomUUID(),
        name: fixName(f.originalname).replace(/[\\/\0]/g, '_').slice(0, 255),
        stored: f.filename,
        size: f.size,
        type: f.mimetype || 'application/octet-stream',
        uploadedAt: new Date().toISOString(),
        downloads: 0,
        starred: false,
        shareToken: null,
      };
      db.files.unshift(rec);
      return publicFile(rec);
    });
    saveDb();
    res.status(201).json({ files: added });
  });
});

// ---------- قائمة الملفات ----------
app.get('/api/files', requireAuth, (_req, res) => {
  const files = db.files.map(publicFile);
  const used = db.files.reduce((s, f) => s + f.size, 0);
  res.json({ files, used, maxFileMB: MAX_FILE_MB });
});

// ---------- تنزيل / معاينة ----------
app.get('/api/files/:id/download', requireAuth, (req, res) => {
  const f = db.files.find((x) => x.id === req.params.id);
  if (!f) return res.status(404).json({ error: 'غير موجود.' });
  if (!req.headers.range) { f.downloads++; saveDb(); }
  sendFile(res, f, { download: true });
});
app.get('/api/files/:id/preview', requireAuth, (req, res) => {
  const f = db.files.find((x) => x.id === req.params.id);
  if (!f) return res.status(404).json({ error: 'غير موجود.' });
  sendFile(res, f, { download: false });
});

// ---------- تعديل (إعادة تسمية / تمييز) ----------
app.patch('/api/files/:id', requireAuth, (req, res) => {
  const f = db.files.find((x) => x.id === req.params.id);
  if (!f) return res.status(404).json({ error: 'غير موجود.' });
  const { name, starred } = req.body || {};
  if (typeof name === 'string') {
    const clean = name.replace(/[\\/\0]/g, '_').trim().slice(0, 255);
    if (!clean) return res.status(400).json({ error: 'الاسم لا يمكن أن يكون فارغاً.' });
    f.name = clean;
  }
  if (typeof starred === 'boolean') f.starred = starred;
  saveDb();
  res.json(publicFile(f));
});

// ---------- مشاركة برابط عام ----------
app.post('/api/files/:id/share', requireAuth, (req, res) => {
  const f = db.files.find((x) => x.id === req.params.id);
  if (!f) return res.status(404).json({ error: 'غير موجود.' });
  const enable = !(req.body && req.body.enable === false);
  f.shareToken = enable ? f.shareToken || crypto.randomBytes(18).toString('base64url') : null;
  saveDb();
  res.json(publicFile(f));
});
// رابط التنزيل العام (لا يحتاج تسجيل دخول)
app.get('/s/:token', (req, res) => {
  const f = db.files.find((x) => x.shareToken && x.shareToken === req.params.token);
  if (!f) return res.status(404).send('الرابط غير صالح أو تم إيقاف المشاركة.');
  f.downloads++;
  saveDb();
  sendFile(res, f, { download: true });
});

// ---------- حذف ----------
app.delete('/api/files/:id', requireAuth, (req, res) => {
  const i = db.files.findIndex((x) => x.id === req.params.id);
  if (i < 0) return res.status(404).json({ error: 'غير موجود.' });
  const [f] = db.files.splice(i, 1);
  fs.unlink(diskPath(f), () => {});
  saveDb();
  res.json({ ok: true });
});

app.get('/healthz', (_req, res) => res.send('ok'));

app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h' }));
app.use((_req, res) => res.status(404).sendFile(path.join(__dirname, 'public', 'index.html')));

app.listen(PORT, () => console.log(`CloudBox يعمل على المنفذ ${PORT}`));
