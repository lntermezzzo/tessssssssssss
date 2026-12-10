/**
 * Cache berbasis SQLite dengan TTL.
 *
 * Kenapa perlu:
 *  1. Overpass API lambat (2-10 detik) dan rate-limited. Tanpa cache, app mobile
 *     yang refresh berkali-kali akan bikin IP STB diblokir Overpass.
 *  2. STB spek rendah — mengurangi request keluar = mengurangi beban.
 *  3. Persisten (beda dari in-memory Map): survive restart container.
 */

const db = require('../db');

function nowSec() {
  return Math.floor(Date.now() / 1000);
}

/** Ambil dari cache. Return null kalau miss / expired. */
function get(key) {
  const row = db
    .prepare('SELECT payload, expires_at FROM api_cache WHERE key = ?')
    .get(key);
  if (!row) return null;
  if (row.expires_at < nowSec()) {
    db.prepare('DELETE FROM api_cache WHERE key = ?').run(key);
    return null;
  }
  try {
    return JSON.parse(row.payload);
  } catch {
    return null;
  }
}

/** Simpan ke cache dengan TTL (detik). */
function set(key, value, ttlSeconds) {
  db.prepare(
    `INSERT INTO api_cache (key, payload, expires_at, created_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       payload = excluded.payload,
       expires_at = excluded.expires_at,
       created_at = excluded.created_at`
  ).run(key, JSON.stringify(value), nowSec() + ttlSeconds, nowSec());
}

/**
 * Pola cache-aside: kalau ada di cache pakai itu, kalau tidak jalankan producer.
 * Kalau producer gagal TAPI ada data stale, pakai data stale (graceful degradation)
 * — lebih baik tampilkan data 7 jam lalu daripada error ke user.
 */
async function wrap(key, ttlSeconds, producer) {
  const hit = get(key);
  if (hit !== null) return { data: hit, cached: true };

  try {
    const fresh = await producer();
    set(key, fresh, ttlSeconds);
    return { data: fresh, cached: false };
  } catch (err) {
    const stale = db
      .prepare('SELECT payload FROM api_cache WHERE key = ?')
      .get(key);
    if (stale) {
      try {
        return { data: JSON.parse(stale.payload), cached: true, stale: true };
      } catch {
        /* fallthrough */
      }
    }
    throw err;
  }
}

/** Bersihkan entri kadaluarsa (dipanggil periodik). */
function prune() {
  const info = db
    .prepare('DELETE FROM api_cache WHERE expires_at < ?')
    .run(nowSec() - 7 * 24 * 3600);
  return info.changes;
}

function stats() {
  const total = db.prepare('SELECT COUNT(*) AS c FROM api_cache').get().c;
  const live = db
    .prepare('SELECT COUNT(*) AS c FROM api_cache WHERE expires_at >= ?')
    .get(nowSec()).c;
  return { total, live, expired: total - live };
}

module.exports = { get, set, wrap, prune, stats };
