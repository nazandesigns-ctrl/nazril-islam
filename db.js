'use strict';
/*
 * Database layer for the Nazrul Islam portfolio — MySQL edition.
 * Uses the pure-JS `mysql2` driver (no native builds). Connection details come
 * from environment variables (loaded from .env, which is gitignored) so no
 * credentials ever live in the repo. Run `node db.js --reset` to drop and
 * recreate this app's tables in the configured database.
 */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const crypto = require('node:crypto');
const mysql = require('mysql2/promise');
const { connect } = require('@tidbcloud/serverless');

const ROOT = __dirname;

/* Load .env (Node 21+) so local credentials stay out of source control. */
try {
  process.loadEnvFile(path.join(ROOT, '.env'));
} catch {
  /* no .env file — fall back to real environment variables */
}

const LOCAL_UPLOAD_DIR = path.join(ROOT, 'data', 'uploads');
// Vercel's deployment directory is read-only; /tmp is writable but ephemeral.
const UPLOAD_DIR = process.env.VERCEL
  ? path.join(os.tmpdir(), 'nazrul-portfolio-uploads')
  : LOCAL_UPLOAD_DIR;
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const DB_NAME = process.env.DB_NAME || 'test';
const DB_HOST = process.env.DB_HOST || '';
const DB_USER = process.env.DB_USER || '';
const DB_PASSWORD = process.env.DB_PASSWORD || '';
const DB_SSL = process.env.DB_SSL !== 'false' || Boolean(process.env.VERCEL);

if (!DB_HOST || !DB_USER || !DB_PASSWORD) {
  throw new Error('Set DB_HOST, DB_USER, and DB_PASSWORD for the hosted MySQL-compatible database.');
}
if (process.env.VERCEL && /^(localhost|127\.|::1$)/i.test(DB_HOST)) {
  throw new Error('DB_HOST must be the hosted database endpoint, not a loopback address.');
}

const DB_CONFIG = {
  host: DB_HOST,
  port: Number(process.env.DB_PORT || 4000),
  user: DB_USER,
  password: DB_PASSWORD,
  database: DB_NAME,
  charset: 'utf8mb4',
  ssl: DB_SSL ? { minVersion: 'TLSv1.2', rejectUnauthorized: true } : undefined,
  waitForConnections: true,
  connectionLimit: 3,
  maxIdle: 2,
  idleTimeout: 60000,
  queueLimit: 0,
};

const DB_DECODERS = {
  TINYINT: Number,
  UNSIGNED_TINYINT: Number,
  SMALLINT: Number,
  UNSIGNED_SMALLINT: Number,
  MEDIUMINT: Number,
  UNSIGNED_MEDIUMINT: Number,
  INT: Number,
  UNSIGNED_INT: Number,
  YEAR: Number,
  FLOAT: Number,
  DOUBLE: Number,
};

const TIDB_HTTP_CONFIG = {
  host: DB_HOST,
  username: DB_USER,
  password: DB_PASSWORD,
  database: DB_NAME,
  fullResult: true,
  decoders: DB_DECODERS,
};

// TiDB's HTTP driver uses stateless requests, so each call gets its own connection.
const pool = process.env.VERCEL
  ? {
      query: async (sql, values = []) => {
        const result = await connect(TIDB_HTTP_CONFIG).execute(sql, values);
        const writeResult = {
          insertId: Number(result.lastInsertId || 0),
          affectedRows: result.rowsAffected || 0,
        };
        return [result.rows === null ? writeResult : result.rows, []];
      },
    }
  : mysql.createPool(DB_CONFIG);

/* ---------------------------------------------------------------- schema -- */
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS settings (
    \`key\`   VARCHAR(191) PRIMARY KEY,
    \`value\` LONGTEXT NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS categories (
    id         INT AUTO_INCREMENT PRIMARY KEY,
    name       VARCHAR(255) NOT NULL,
    sort_order INT NOT NULL DEFAULT 0
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS projects (
    id           INT AUTO_INCREMENT PRIMARY KEY,
    title        VARCHAR(255) NOT NULL,
    client       VARCHAR(255) DEFAULT '',
    category     VARCHAR(255) DEFAULT '',
    \`year\`       VARCHAR(32)  DEFAULT '',
    frames       INT NOT NULL DEFAULT 0,
    aspect_ratio VARCHAR(32) NOT NULL DEFAULT '16 / 9',
    aspect_label VARCHAR(32) NOT NULL DEFAULT '16:9',
    scene        VARCHAR(32) NOT NULL DEFAULT 's-mono',
    thumb        VARCHAR(1024) DEFAULT '',
    video        VARCHAR(1024) DEFAULT '',
    sort_order   INT NOT NULL DEFAULT 0,
    published    TINYINT NOT NULL DEFAULT 1
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS services (
    id           INT AUTO_INCREMENT PRIMARY KEY,
    title        VARCHAR(255) NOT NULL,
    description  TEXT,
    turnaround   VARCHAR(255) DEFAULT '',
    sort_order   INT NOT NULL DEFAULT 0
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS process_steps (
    id          INT AUTO_INCREMENT PRIMARY KEY,
    step_no     VARCHAR(16) DEFAULT '',
    \`day\`       VARCHAR(32) DEFAULT '',
    title       VARCHAR(255) NOT NULL,
    description TEXT,
    sort_order  INT NOT NULL DEFAULT 0
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS testimonials (
    id         INT AUTO_INCREMENT PRIMARY KEY,
    quote      TEXT NOT NULL,
    name       VARCHAR(255) DEFAULT '',
    role       VARCHAR(255) DEFAULT '',
    sort_order INT NOT NULL DEFAULT 0
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS chapters (
    id         INT AUTO_INCREMENT PRIMARY KEY,
    project_id INT,
    \`length\`   INT NOT NULL DEFAULT 5,
    sort_order INT NOT NULL DEFAULT 0,
    CONSTRAINT fk_chapters_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS gallery (
    id         INT AUTO_INCREMENT PRIMARY KEY,
    src        VARCHAR(1024) NOT NULL DEFAULT '',
    title      VARCHAR(255) DEFAULT '',
    tag        VARCHAR(64)  DEFAULT '',
    caption    TEXT,
    published  TINYINT NOT NULL DEFAULT 1,
    sort_order INT NOT NULL DEFAULT 0
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
];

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

/* --------------------------------------------------------------- password - */
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(password, salt, 64).toString('hex') };
}
function verifyPassword(password, salt, hash) {
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}

/* ------------------------------------------------------------------ boot -- */
async function dropTables() {
  for (const table of ['chapters', 'gallery', 'testimonials', 'process_steps', 'services', 'projects', 'categories', 'settings']) {
    await pool.query(`DROP TABLE IF EXISTS \`${table}\``);
  }
  console.log(`[db] tables in ${DB_NAME} dropped`);
}

async function createTables() {
  for (const stmt of SCHEMA) await pool.query(stmt);
}

/* ---------------------------------------------------------------- seed --- */
async function seed() {
  const [rows] = await pool.query('SELECT COUNT(*) AS n FROM settings');
  if (rows[0].n > 0) return false;

  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    await pool.query('INSERT INTO settings (`key`, `value`) VALUES (?, ?)', [key, value]);
  }

  // No hardcoded fallback: a well-known default password would hand the admin
  // panel to anyone. Set ADMIN_PASSWORD, or a strong one is generated and
  // printed once below.
  const adminPassword = process.env.ADMIN_PASSWORD || crypto.randomBytes(12).toString('base64url');
  const { salt, hash } = hashPassword(adminPassword);
  await pool.query('INSERT INTO settings (`key`, `value`) VALUES (?, ?), (?, ?)', [
    'admin_password_salt', salt,
    'admin_password_hash', hash,
  ]);
  console.log(`[db] seeded. Admin password: ${adminPassword}`);
  console.log('[db] set ADMIN_PASSWORD before the first run to choose your own, or change it in the admin panel.');

  const categories = ['Commercial', 'Brand films', 'YouTube', 'Social', 'Documentary', 'Music videos'];
  for (let i = 0; i < categories.length; i++) {
    await pool.query('INSERT INTO categories (name, sort_order) VALUES (?, ?)', [categories[i], i]);
  }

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
  const projectIds = [];
  for (let i = 0; i < projects.length; i++) {
    const [r] = await pool.query(
      'INSERT INTO projects (title, client, category, `year`, frames, aspect_ratio, aspect_label, scene, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [...projects[i], i]
    );
    projectIds.push(r.insertId);
  }

  const services = [
    ['Video editing', 'Story-led cuts from raw footage, with structure agreed before the first assembly', '3–7 days'],
    ['Commercial editing', 'Spots and cutdowns for broadcast and paid social, built to exact lengths', '15s · 30s · 60s'],
    ['Social media reels', 'Vertical edits with captions and hooks that land in the first two seconds', '24–48 h each'],
    ['YouTube editing', 'Long-form episodes with retention-paced structure, graphics and thumbnails frames', 'Weekly cadence'],
    ['Color grading', 'Correction, matching and a look built in DaVinci Resolve', 'Per minute'],
    ['Motion graphics', 'Titles, lower thirds, kinetic type and animated logos in After Effects', 'Per package'],
    ['Promotional videos', 'Launches, events and product films cut from shoot day footage', '5–10 days'],
    ['Documentary editing', 'Interview-led storytelling, from transcript paper edit to fine cut', 'Project based'],
  ];
  for (let i = 0; i < services.length; i++) {
    await pool.query(
      'INSERT INTO services (title, description, turnaround, sort_order) VALUES (?, ?, ?, ?)',
      [...services[i], i]
    );
  }

  const steps = [
    ['01', 'Day 1', 'Brief', 'Goals, audience, platform, references and the deadline you are working back from'],
    ['02', 'Day 1–2', 'Planning', 'Footage review, selects and a paper edit so the structure is agreed before cutting'],
    ['03', 'Day 2–5', 'Editing', 'First cut, then up to two rounds of timecoded notes and revisions'],
    ['04', 'Day 5–6', 'Color and sound', 'Grade, cleanup, music and mix balanced for the platform it will play on'],
    ['05', 'Day 7', 'Delivery', 'Masters and cutdowns in every ratio you need, plus project files on request'],
  ];
  for (let i = 0; i < steps.length; i++) {
    await pool.query(
      'INSERT INTO process_steps (step_no, `day`, title, description, sort_order) VALUES (?, ?, ?, ?, ?)',
      [...steps[i], i]
    );
  }

  const quotes = [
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
  ];
  for (let i = 0; i < quotes.length; i++) {
    await pool.query(
      'INSERT INTO testimonials (quote, name, role, sort_order) VALUES (?, ?, ?, ?)',
      [...quotes[i], i]
    );
  }

  const chapters = [[0, 14], [4, 10], [1, 8], [2, 16], [3, 12], [6, 10], [5, 12], [7, 8]];
  for (let i = 0; i < chapters.length; i++) {
    await pool.query('INSERT INTO chapters (project_id, `length`, sort_order) VALUES (?, ?, ?)', [
      projectIds[chapters[i][0]],
      chapters[i][1],
      i,
    ]);
  }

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

async function migrate() {
  const [rows] = await pool.query('SELECT `key` FROM settings');
  const have = new Set(rows.map((r) => r.key));
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    if (!have.has(key)) await pool.query('INSERT INTO settings (`key`, `value`) VALUES (?, ?)', [key, value]);
  }

  const [g] = await pool.query('SELECT COUNT(*) AS n FROM gallery');
  if (!g[0].n) {
    for (let i = 0; i < GALLERY_SEED.length; i++) {
      const s = GALLERY_SEED[i];
      await pool.query(
        'INSERT INTO gallery (src, title, tag, caption, published, sort_order) VALUES (?, ?, ?, ?, 1, ?)',
        [s.src, s.title, s.tag, s.caption, i]
      );
    }
  }
}

async function init() {
  if (process.argv.includes('--reset')) await dropTables();
  await createTables();
  if (process.env.DB_SKIP_SEED !== '1') {
    await seed();
    await migrate();
  }
}
const ready = init();

/* ------------------------------------------------------------- helpers --- */
async function getSettings() {
  const [rows] = await pool.query('SELECT `key`, `value` FROM settings');
  const out = {};
  for (const row of rows) out[row.key] = row.value;
  return out;
}

async function publicSettings() {
  const s = await getSettings();
  delete s.admin_password_hash;
  delete s.admin_password_salt;
  return s;
}

async function setSettings(patch) {
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'admin_password_hash' || key === 'admin_password_salt') continue;
    const val = value == null ? '' : String(value);
    await pool.query(
      'INSERT INTO settings (`key`, `value`) VALUES (?, ?) ON DUPLICATE KEY UPDATE `value` = ?',
      [key, val, val]
    );
  }
  return publicSettings();
}

async function getContent({ includeUnpublished = false } = {}) {
  const where = includeUnpublished ? '' : 'WHERE published = 1';
  const [[settings], [categories], [projects], [services], [process], [testimonials], [chapters], [gallery]] =
    await Promise.all([
      pool.query('SELECT `key`, `value` FROM settings'),
      pool.query('SELECT * FROM categories ORDER BY sort_order, id'),
      pool.query(`SELECT * FROM projects ${where} ORDER BY sort_order, id`),
      pool.query('SELECT * FROM services ORDER BY sort_order, id'),
      pool.query('SELECT * FROM process_steps ORDER BY sort_order, id'),
      pool.query('SELECT * FROM testimonials ORDER BY sort_order, id'),
      pool.query('SELECT * FROM chapters ORDER BY sort_order, id'),
      pool.query(`SELECT * FROM gallery ${where} ORDER BY sort_order, id`),
    ]);

  const s = {};
  for (const row of settings) s[row.key] = row.value;
  delete s.admin_password_hash;
  delete s.admin_password_salt;

  return { settings: s, categories, projects, services, process, testimonials, chapters, gallery };
}

module.exports = {
  pool,
  DB_NAME,
  UPLOAD_DIR,
  ready,
  seed,
  hashPassword,
  verifyPassword,
  getSettings,
  publicSettings,
  setSettings,
  getContent,
};
