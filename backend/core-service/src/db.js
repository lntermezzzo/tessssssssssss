/**
 * Skema database v2.
 *
 * PERUBAHAN BESAR dari v1: tabel `destinations` DIHAPUS.
 * Data destinasi tidak lagi diinput manual — semuanya diambil real-time dari
 * OpenStreetMap (Overpass API) lalu di-cache di tabel `api_cache`.
 *
 * Yang tetap disimpan lokal hanyalah data yang MILIK kita:
 *  - users               : akun
 *  - survey_responses    : jawaban survey onboarding (mentah, untuk audit)
 *  - user_preferences    : bobot kategori hasil survey (dipakai scoring)
 *  - saved_places        : destinasi yang dibookmark user (referensi ke OSM id)
 *  - visit_plans         : rencana kunjungan (tanggal + destinasi)
 *  - api_cache           : cache respons API eksternal
 *  - request_log         : log ringan untuk rate limiting partner
 */

const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

const db = new Database(path.join(dataDir, 'delighttravel.db'));
db.pragma('journal_mode = WAL');
db.pragma('busy_timeout = 5000');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  email         TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  name          TEXT,
  onboarded     INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS survey_responses (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER NOT NULL,
  question_id  TEXT NOT NULL,
  option_id    TEXT NOT NULL,
  answered_at  TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS user_preferences (
  user_id       INTEGER NOT NULL,
  category      TEXT NOT NULL,
  weight        REAL NOT NULL,
  PRIMARY KEY (user_id, category),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS user_profile_meta (
  user_id        INTEGER PRIMARY KEY,
  traveler_type  TEXT,
  max_radius_m   INTEGER DEFAULT 5000,
  updated_at     TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS saved_places (
  user_id     INTEGER NOT NULL,
  place_id    TEXT NOT NULL,
  snapshot    TEXT,
  saved_at    TEXT DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, place_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS visit_plans (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       INTEGER NOT NULL,
  place_id      TEXT NOT NULL,
  place_name    TEXT,
  lat           REAL,
  lng           REAL,
  planned_date  TEXT NOT NULL,
  planned_time  TEXT,
  note          TEXT,
  status        TEXT NOT NULL DEFAULT 'planned',
  created_at    TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS api_cache (
  key         TEXT PRIMARY KEY,
  payload     TEXT NOT NULL,
  expires_at  INTEGER NOT NULL,
  created_at  INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_api_cache_expires ON api_cache(expires_at);

CREATE TABLE IF NOT EXISTS request_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  client_key  TEXT NOT NULL,
  route       TEXT NOT NULL,
  ts          INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_request_log_client_ts ON request_log(client_key, ts);

CREATE INDEX IF NOT EXISTS idx_visit_plans_user ON visit_plans(user_id, planned_date);

CREATE TABLE IF NOT EXISTS partner_keys (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  group_name     TEXT NOT NULL,
  key_hash       TEXT UNIQUE NOT NULL,
  key_prefix     TEXT NOT NULL,
  scopes         TEXT NOT NULL,
  note           TEXT,
  created_at     TEXT DEFAULT CURRENT_TIMESTAMP,
  revoked_at     TEXT,
  last_used_at   TEXT,
  request_count  INTEGER NOT NULL DEFAULT 0
);
`);

/** Kolom role (user/admin) ditambahkan di v2.1 untuk otorisasi per peran. */
try {
  const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!cols.includes('role')) {
    db.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user'");
  }
} catch (e) {
  console.warn('[db] migrasi kolom role gagal:', e.message);
}

/** Migrasi lembut: drop tabel lama v1 kalau masih ada. */
try {
  const hasOld = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='destinations'"
    )
    .get();
  if (hasOld) {
    db.exec('DROP TABLE IF EXISTS destinations;');
    db.exec('DROP TABLE IF EXISTS user_interests;');
    console.log('[db] tabel v1 (destinations, user_interests) dihapus — data destinasi sekarang dari OpenStreetMap');
  }
} catch (e) {
  console.warn('[db] migrasi v1->v2 dilewati:', e.message);
}

module.exports = db;
