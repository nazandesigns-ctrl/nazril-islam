'use strict';
/*
 * Database layer for the Nazrul Islam portfolio.
 * Uses the built-in node:sqlite module (Node 22.5+), so there are no native builds.
 * Run `node db.js --reset` to wipe and reseed the database with the sample content.
 */
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'portfolio.db');

if (process.argv.includes('--reset')) {
  for (const f of [DB_PATH, DB_PATH + '-wal', DB_PATH + '-shm']) {
    if (fs.existsSync(f)) fs.unlinkSync(f);
  }
  console.log('[db] existing database removed');
}

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');

/* ---------------------------------------------------------------- schema -- */
db.exec(`
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS projects (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  title        TEXT NOT NULL,
  client       TEXT DEFAULT '',
  category     TEXT DEFAULT '',
  year         TEXT DEFAULT '',
  frames       INTEGER NOT NULL DEFAULT 0,
  aspect_ratio TEXT NOT NULL DEFAULT '16 / 9',
  aspect_label TEXT NOT NULL DEFAULT '16:9',
  scene        TEXT NOT NULL DEFAULT 's-mono',
  thumb        TEXT DEFAULT '',
  video        TEXT DEFAULT '',
  sort_order   INTEGER NOT NULL DEFAULT 0,
  published    INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS services (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  title        TEXT NOT NULL,
  description  TEXT DEFAULT '',
  turnaround   TEXT DEFAULT '',
  sort_order   INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS process_steps (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  step_no     TEXT DEFAULT '',
  day         TEXT DEFAULT '',
  title       TEXT NOT NULL,
  description TEXT DEFAULT '',
  sort_order  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS testimonials (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  quote      TEXT NOT NULL,
  name       TEXT DEFAULT '',
  role       TEXT DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS chapters (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
  length     INTEGER NOT NULL DEFAULT 5,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS gallery (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  src        TEXT NOT NULL DEFAULT '',
  title      TEXT DEFAULT '',
  tag        TEXT DEFAULT '',
  caption    TEXT DEFAULT '',
  published  INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);
`);

/* ------------------------------------------------------------- settings -- */
const DEFAULT_SETTINGS = {
  brand_name: 'Nazrul Islam',
  brand_role: 'Video editor',

  notice_enabled: '1',
  notice_text: 'Homepage design preview · projects, quotes and frames are samples, swapped from the admin panel',

  nav_links: JSON.stringify([
    { label: 'Work', href: '#work' },
    { label: 'About', href: '#about' },
    { label: 'Services', href: '#services' },
    { label: 'Process', href: '#process' },
    { label: 'Contact', href: '#contact' },
  ]),
  nav_cta_label: 'Start a project',
  nav_cta_href: '#contact',

  hero_title: 'Edited<br>to the <em>frame</em>',
  hero_lede:
    'Nazrul Islam cuts commercials, brand films, YouTube episodes and social reels for brands and creators, from first assembly to final grade and mix.',
  hero_primary_label: 'See the work',
  hero_primary_href: '#work',
  hero_secondary_label: 'Start a project',
  hero_secondary_href: '#contact',
  hero_status_open: 'Open for projects',
  hero_status_location: 'Dhaka · GMT+6 · works remote',
  hero_image: '/assets/hero.jpg',

  gallery_eyebrow: 'Personal',
  gallery_heading: 'Off the timeline',
  gallery_note: 'Sample photos for layout. Captions, tags and the hero image are set in the admin panel',

  reel_label: 'Showreel 2026',
  reel_default_title: 'Night Shift · brand film',
  timeline_hint: 'Each clip on the timeline is a project in the reel. Select one to jump to it',
  // Placeholder reel footage: "Sintel" (Blender Foundation, CC BY 3.0) — a free,
  // open-source film served from /assets/reel.mp4. Replace it with the real
  // showreel in the admin panel (Showreel → Showreel video).
  reel_video: '/assets/reel.mp4',

  work_heading: 'Selected work',
  work_more_label: 'All projects',

  about_eyebrow: 'About',
  about_lead:
    'I edit for rhythm first. <span>Story, pacing and sound decide whether people keep watching, and the grade and graphics come after the cut already works.</span>',
  about_body:
    'I work with agencies, in-house brand teams and independent creators. You send footage and a brief, I send a first cut with timecoded notes, and we tighten it together until it is right for where it will be watched, whether that is a cinema screen, a YouTube feed or a phone held vertically.',
  about_button_label: 'More about Nazrul',
  about_facts: JSON.stringify([
    { k: 'Edits in', v: 'Premiere Pro, DaVinci Resolve', mono: false },
    { k: 'Finishing', v: 'Resolve color, After Effects, Fairlight', mono: false },
    { k: 'Delivers', v: '16:9 · 9:16 · 1:1 · 2.39:1', mono: true },
    { k: 'Based in', v: 'Dhaka, working with clients remotely', mono: false },
  ]),

  services_heading: 'Services',
  services_more_label: 'Rates and details',

  process_heading: 'How a project runs',

  testimonials_heading: 'From clients',
  testimonials_note: 'Sample quotes for layout. Real testimonials are added in the admin panel',

  cta_heading: 'Have footage that needs a cut?',
  cta_primary_label: 'Start a project',
  cta_primary_href: '#contact',
  email: 'hello@nazrulislam.com',

  footer_copy: '© 2026 Nazrul Islam',
  footer_nav: JSON.stringify([
    { label: 'Work', href: '#work' },
    { label: 'About', href: '#about' },
    { label: 'Services', href: '#services' },
    { label: 'Process', href: '#process' },
    { label: 'Contact', href: '#contact' },
    { label: 'Privacy', href: '#top' },
  ]),
  footer_social: JSON.stringify([
    { label: 'Instagram', href: '#top' },
    { label: 'Vimeo', href: '#top' },
    { label: 'YouTube', href: '#top' },
    { label: 'LinkedIn', href: '#top' },
  ]),
};

/* ---------------------------------------------------------------- seed --- */
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(password, salt, 64).toString('hex') };
}
function verifyPassword(password, salt, hash) {
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}

function seed() {
  const count = db.prepare('SELECT COUNT(*) AS n FROM settings').get().n;
  if (count > 0) return false;

  const insertSetting = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) insertSetting.run(key, value);

  // No hardcoded fallback: a well-known default password would hand the admin
  // panel to anyone. Set ADMIN_PASSWORD, or a strong one is generated and
  // printed once below.
  const adminPassword = process.env.ADMIN_PASSWORD || crypto.randomBytes(12).toString('base64url');
  const { salt, hash } = hashPassword(adminPassword);
  insertSetting.run('admin_password_salt', salt);
  insertSetting.run('admin_password_hash', hash);
  console.log(`[db] seeded. Admin password: ${adminPassword}`);
  console.log('[db] set ADMIN_PASSWORD before the first run to choose your own, or change it in the admin panel.');

  const insertCategory = db.prepare('INSERT INTO categories (name, sort_order) VALUES (?, ?)');
  ['Commercial', 'Brand films', 'YouTube', 'Social', 'Documentary', 'Music videos'].forEach((name, i) =>
    insertCategory.run(name, i)
  );

  const insertProject = db.prepare(`
    INSERT INTO projects (title, client, category, year, frames, aspect_ratio, aspect_label, scene, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const projects = [
    ['Night Shift', 'Harbor Coffee', 'Brand films', '2026', 3356, '2.39 / 1', '2.39', 's-amber'],
    ['Every Day Counts', 'Pulse Fitness', 'Social', '2026', 812, '9 / 16', '9:16', 's-neon'],
    ['The Last Ferry', 'Independent', 'Documentary', '2025', 28000, '16 / 9', '16:9', 's-teal'],
    ['Burn Season', 'Kalo Megh', 'Music videos', '2025', 5795, '16 / 9', '16:9', 's-fire'],
    ['Open Country', 'Meridian Motors', 'Commercial', '2026', 1500, '16 / 9', '16:9', 's-field'],
    ['Studio Tour, Ep. 12', 'Rafi Builds', 'YouTube', '2026', 21203, '16 / 9', '16:9', 's-dusk'],
    ['Portraits of Work', 'Loom & Thread', 'Brand films', '2025', 2268, '4 / 5', '4:5', 's-mono'],
    ['Cold Open', 'Northline Apparel', 'Commercial', '2025', 750, '9 / 16', '9:16', 's-cold'],
  ];
  const projectIds = projects.map((p, i) => insertProject.run(...p, i).lastInsertRowid);

  const insertService = db.prepare(
    'INSERT INTO services (title, description, turnaround, sort_order) VALUES (?, ?, ?, ?)'
  );
  [
    ['Video editing', 'Story-led cuts from raw footage, with structure agreed before the first assembly', '3–7 days'],
    ['Commercial editing', 'Spots and cutdowns for broadcast and paid social, built to exact lengths', '15s · 30s · 60s'],
    ['Social media reels', 'Vertical edits with captions and hooks that land in the first two seconds', '24–48 h each'],
    ['YouTube editing', 'Long-form episodes with retention-paced structure, graphics and thumbnails frames', 'Weekly cadence'],
    ['Color grading', 'Correction, matching and a look built in DaVinci Resolve', 'Per minute'],
    ['Motion graphics', 'Titles, lower thirds, kinetic type and animated logos in After Effects', 'Per package'],
    ['Promotional videos', 'Launches, events and product films cut from shoot day footage', '5–10 days'],
    ['Documentary editing', 'Interview-led storytelling, from transcript paper edit to fine cut', 'Project based'],
  ].forEach((s, i) => insertService.run(...s, i));

  const insertStep = db.prepare(
    'INSERT INTO process_steps (step_no, day, title, description, sort_order) VALUES (?, ?, ?, ?, ?)'
  );
  [
    ['01', 'Day 1', 'Brief', 'Goals, audience, platform, references and the deadline you are working back from'],
    ['02', 'Day 1–2', 'Planning', 'Footage review, selects and a paper edit so the structure is agreed before cutting'],
    ['03', 'Day 2–5', 'Editing', 'First cut, then up to two rounds of timecoded notes and revisions'],
    ['04', 'Day 5–6', 'Color and sound', 'Grade, cleanup, music and mix balanced for the platform it will play on'],
    ['05', 'Day 7', 'Delivery', 'Masters and cutdowns in every ratio you need, plus project files on request'],
  ].forEach((s, i) => insertStep.run(...s, i));

  const insertQuote = db.prepare(
    'INSERT INTO testimonials (quote, name, role, sort_order) VALUES (?, ?, ?, ?)'
  );
  [
    [
      'The first cut already had the pacing we were struggling to describe. Notes came back timecoded and every change landed on the next version.',
      'Client name',
      'Role, company',
    ],
    [
      'He turned four hours of interview footage into a three minute film that our whole team wanted to share.',
      'Client name',
      'Role, company',
    ],
  ].forEach((t, i) => insertQuote.run(...t, i));

  const insertChapter = db.prepare(
    'INSERT INTO chapters (project_id, length, sort_order) VALUES (?, ?, ?)'
  );
  [[0, 14], [4, 10], [1, 8], [2, 16], [3, 12], [6, 10], [5, 12], [7, 8]].forEach((c, i) =>
    insertChapter.run(projectIds[c[0]], c[1], i)
  );

  return true;
}

/* Personal gallery: one frame per bundled photo. Titles/tags/captions are
 * placeholders so the layout reads well out of the box; the admin panel edits them. */
const GALLERY_SEED = Array.from({ length: 11 }, (_, i) => ({
  src: `/assets/personal/${i + 1}.jpg`,
  title: `Personal frame ${String(i + 1).padStart(2, '0')}`,
  tag: ['Recent', 'Memory', 'Early'][i % 3],
  caption: '',
}));

function migrate() {
  const have = new Set(db.prepare('SELECT key FROM settings').all().map((r) => r.key));
  const insert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    if (!have.has(key)) insert.run(key, value);
  }

  const n = db.prepare('SELECT COUNT(*) AS n FROM gallery').get().n;
  if (!n) {
    const stmt = db.prepare(
      'INSERT INTO gallery (src, title, tag, caption, published, sort_order) VALUES (?, ?, ?, ?, 1, ?)'
    );
    GALLERY_SEED.forEach((g, i) => stmt.run(g.src, g.title, g.tag, g.caption, i));
  }
}

seed();
migrate();

/* ------------------------------------------------------------- helpers --- */
function getSettings() {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const out = {};
  for (const row of rows) out[row.key] = row.value;
  return out;
}

function publicSettings() {
  const s = getSettings();
  delete s.admin_password_hash;
  delete s.admin_password_salt;
  return s;
}

function setSettings(patch) {
  const stmt = db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  );
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'admin_password_hash' || key === 'admin_password_salt') continue;
    stmt.run(key, value == null ? '' : String(value));
  }
  return publicSettings();
}

function getContent({ includeUnpublished = false } = {}) {
  const where = includeUnpublished ? '' : 'WHERE published = 1';
  return {
    settings: publicSettings(),
    categories: db.prepare('SELECT * FROM categories ORDER BY sort_order, id').all(),
    projects: db.prepare(`SELECT * FROM projects ${where} ORDER BY sort_order, id`).all(),
    services: db.prepare('SELECT * FROM services ORDER BY sort_order, id').all(),
    process: db.prepare('SELECT * FROM process_steps ORDER BY sort_order, id').all(),
    testimonials: db.prepare('SELECT * FROM testimonials ORDER BY sort_order, id').all(),
    chapters: db.prepare('SELECT * FROM chapters ORDER BY sort_order, id').all(),
    gallery: db.prepare(`SELECT * FROM gallery ${where} ORDER BY sort_order, id`).all(),
  };
}

module.exports = {
  db,
  DB_PATH,
  UPLOAD_DIR,
  seed,
  hashPassword,
  verifyPassword,
  getSettings,
  publicSettings,
  setSettings,
  getContent,
};
