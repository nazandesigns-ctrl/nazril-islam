'use strict';
/*
 * Express server for the Nazrul Islam portfolio.
 *  - serves the public site (public/index.html) and its assets
 *  - serves the admin panel (public/admin.html)
 *  - exposes a small JSON API for content + an authenticated admin API
 * Data lives in MySQL (see db.js); the connection pool is created there.
 */
const express = require('express');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');

const {
  pool,
  UPLOAD_DIR,
  ready,
  getSettings,
  setSettings,
  verifyPassword,
  hashPassword,
  getContent,
} = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;

const PUBLIC_DIR = path.join(__dirname, 'public');
const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const COOKIE_NAME = 'ni_session';
const SESSION_TTL = 1000 * 60 * 60 * 12; // 12h

/* Wraps an async route handler so a rejected promise reaches the error handler
 * instead of crashing the process. */
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/* ------------------------------------------------------------------ auth -- */
function sign(value) {
  return crypto.createHmac('sha256', SECRET).update(value).digest('hex');
}
function makeToken() {
  const expires = String(Date.now() + SESSION_TTL);
  return `${expires}.${sign(expires)}`;
}
function tokenValid(token) {
  if (!token || !token.includes('.')) return false;
  const [expires, sig] = token.split('.');
  if (!/^\d+$/.test(expires) || Number(expires) < Date.now()) return false;
  const expected = sign(expires);
  return sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}
function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}
function isAuthed(req) {
  return tokenValid(parseCookies(req.headers.cookie || '')[COOKIE_NAME]);
}
function requireAuth(req, res, next) {
  if (!isAuthed(req)) return res.status(401).json({ error: 'Not authenticated' });
  next();
}
/* Adds Secure over HTTPS (e.g. behind a proxy) so the session cookie is never
 * sent in the clear, while still working over plain http on localhost. */
function cookieHeader(req, value, maxAge) {
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  return `${COOKIE_NAME}=${value}; HttpOnly; Path=/; Max-Age=${maxAge}; SameSite=Lax${secure}`;
}
/* Simple in-memory throttle so the password login cannot be guessed at speed. */
const LOGIN_MAX = 10;
const LOGIN_WINDOW = 10 * 60 * 1000;
const loginFailures = new Map();
function loginBlocked(ip) {
  const now = Date.now();
  const hits = (loginFailures.get(ip) || []).filter(t => now - t < LOGIN_WINDOW);
  loginFailures.set(ip, hits);
  return hits.length >= LOGIN_MAX;
}
function noteLoginFailure(ip) {
  loginFailures.set(ip, [...(loginFailures.get(ip) || []), Date.now()]);
}

/* --------------------------------------------------------------- helpers -- */
const TABLE_MAP = {
  projects: { table: 'projects', fields: ['title', 'client', 'category', 'year', 'frames', 'aspect_ratio', 'aspect_label', 'scene', 'thumb', 'video', 'published'] },
  categories: { table: 'categories', fields: ['name'] },
  services: { table: 'services', fields: ['title', 'description', 'turnaround'] },
  process: { table: 'process_steps', fields: ['step_no', 'day', 'title', 'description'] },
  testimonials: { table: 'testimonials', fields: ['quote', 'name', 'role'] },
  chapters: { table: 'chapters', fields: ['project_id', 'length'] },
  gallery: { table: 'gallery', fields: ['src', 'title', 'tag', 'caption', 'published'] },
};

async function nextSortOrder(table) {
  const [rows] = await pool.query(`SELECT COALESCE(MAX(sort_order), -1) AS m FROM \`${table}\``);
  return rows[0].m + 1;
}

/* ------------------------------------------------------------- middleware -- */
app.use(express.json({ limit: '2mb' }));
app.use('/api', (req, res, next) => {
  ready.then(() => next(), next);
});
app.use(express.static(PUBLIC_DIR, { index: false }));
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d' }));

/* ---------------------------------------------------------- public API --- */
app.get('/api/content', wrap(async (req, res) => {
  res.json(await getContent());
}));

app.get('/api/session', (req, res) => {
  res.json({ authenticated: isAuthed(req) });
});

app.post('/api/login', wrap(async (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'local';
  if (loginBlocked(ip)) return res.status(429).json({ error: 'Too many attempts. Try again later.' });
  const { password } = req.body || {};
  const settings = await getSettings();
  if (!password || !verifyPassword(String(password), settings.admin_password_salt, settings.admin_password_hash)) {
    noteLoginFailure(ip);
    return res.status(401).json({ error: 'Incorrect password' });
  }
  loginFailures.delete(ip);
  res.setHeader('Set-Cookie', cookieHeader(req, makeToken(), SESSION_TTL / 1000));
  res.json({ ok: true });
}));

app.post('/api/logout', (req, res) => {
  res.setHeader('Set-Cookie', cookieHeader(req, '', 0));
  res.json({ ok: true });
});

/* ------------------------------------------------------------ admin API -- */
app.get('/api/admin/content', requireAuth, wrap(async (req, res) => {
  res.json(await getContent({ includeUnpublished: true }));
}));

app.put('/api/admin/settings', requireAuth, wrap(async (req, res) => {
  res.json({ ok: true, settings: await setSettings(req.body || {}) });
}));

app.post('/api/admin/password', requireAuth, wrap(async (req, res) => {
  const { password } = req.body || {};
  if (!password || String(password).length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters' });
  }
  const { salt, hash } = hashPassword(String(password));
  await setSettings({ admin_password_salt: salt, admin_password_hash: hash });
  res.json({ ok: true });
}));

/* generic CRUD for the content tables */
for (const [route, { table, fields }] of Object.entries(TABLE_MAP)) {
  app.post(`/api/admin/${route}`, requireAuth, wrap(async (req, res) => {
    const body = req.body || {};
    const cols = [...fields];
    const values = fields.map((f) => (body[f] === undefined ? (f === 'published' ? 1 : '') : body[f]));
    cols.push('sort_order');
    values.push(await nextSortOrder(table));
    const sql = `INSERT INTO \`${table}\` (${cols.map((c) => `\`${c}\``).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`;
    const [info] = await pool.query(sql, values);
    const [rows] = await pool.query(`SELECT * FROM \`${table}\` WHERE id = ?`, [info.insertId]);
    res.json({ ok: true, item: rows[0] });
  }));

  app.put(`/api/admin/${route}/:id`, requireAuth, wrap(async (req, res) => {
    const body = req.body || {};
    const sets = fields.filter((f) => body[f] !== undefined);
    if (!sets.length) return res.status(400).json({ error: 'Nothing to update' });
    const sql = `UPDATE \`${table}\` SET ${sets.map((f) => `\`${f}\` = ?`).join(', ')} WHERE id = ?`;
    await pool.query(sql, [...sets.map((f) => body[f]), req.params.id]);
    const [rows] = await pool.query(`SELECT * FROM \`${table}\` WHERE id = ?`, [req.params.id]);
    res.json({ ok: true, item: rows[0] });
  }));

  app.delete(`/api/admin/${route}/:id`, requireAuth, wrap(async (req, res) => {
    await pool.query(`DELETE FROM \`${table}\` WHERE id = ?`, [req.params.id]);
    res.json({ ok: true });
  }));

  app.post(`/api/admin/${route}/reorder`, requireAuth, wrap(async (req, res) => {
    const ids = (req.body && req.body.ids) || [];
    for (let i = 0; i < ids.length; i++) {
      await pool.query(`UPDATE \`${table}\` SET sort_order = ? WHERE id = ?`, [i, ids[i]]);
    }
    res.json({ ok: true });
  }));
}

/* file upload: raw body, original name passed as ?name= */
app.post('/api/admin/upload', requireAuth, express.raw({ type: () => true, limit: '500mb' }), (req, res) => {
  if (!req.body || !req.body.length) return res.status(400).json({ error: 'Empty upload' });
  const original = String(req.query.name || 'file');
  const ext = path.extname(original).slice(0, 12).replace(/[^.\w]/g, '') || '';
  const base = path.basename(original, path.extname(original)).replace(/[^\w.-]+/g, '-').slice(0, 60) || 'file';
  const filename = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${base}${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, filename), req.body);
  res.json({ ok: true, url: `/uploads/${filename}` });
});

/* favicon: answered here so the browser never logs a 404 for /favicon.ico */
app.get('/favicon.ico', (req, res) => {
  res.type('image/svg+xml').send(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#0c0b0b"/><text x="16" y="22" font-family="monospace" font-size="15" font-weight="600" fill="#f5a524" text-anchor="middle">NI</text></svg>`
  );
});

/* ----------------------------------------------------------------- pages -- */
app.get('/', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'index.html')));
app.get('/admin', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'admin.html')));
app.use((req, res) => res.status(404).sendFile(path.join(PUBLIC_DIR, '404.html')));

/* error handler — keeps a failed DB call from taking down the server */
app.use((err, req, res, next) => {
  console.error('[error]', err.message);
  res.status(500).json({ error: 'Server error' });
});

const isVercel = Boolean(process.env.VERCEL);

ready
  .then(() => {
    if (isVercel) return;
    app.listen(PORT, () => {
      console.log(`\n  Nazrul Islam portfolio running (MySQL)`);
      console.log(`  Site   http://localhost:${PORT}/`);
      console.log(`  Admin  http://localhost:${PORT}/admin\n`);
    });
  })
  .catch((err) => {
    console.error('[db] failed to initialise MySQL:', err.message);
    console.error('[db] check DB_HOST / DB_PORT / DB_USER / DB_PASSWORD / DB_NAME in .env');
    if (!isVercel) process.exit(1);
  });

module.exports = app;
