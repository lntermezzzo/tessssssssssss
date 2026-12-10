/**
 * Rate limiter sederhana berbasis SQLite.
 *
 * Perlu karena endpoint publik kita dipakai kelompok lain (Tugas 3). Satu
 * kelompok yang salah bikin loop bisa menghabiskan kuota Overpass kita
 * atau bikin STB (spek rendah) hang. Limit ini juga jadi bagian dari
 * kontrak API yang dituliskan ke partner.
 */

const db = require('../db');

const WINDOW_SECONDS = 60;
const DEFAULT_MAX = Number(process.env.RATE_LIMIT_PER_MINUTE || 60);

const PARTNER_MAX = Number(process.env.PARTNER_RATE_LIMIT_PER_MINUTE || 120);

function clientKey(req) {
  // Kelompok yang memakai API key dihitung per kelompok (identitas pasti).
  if (req.partner) return `partner:${req.partner.id}`;
  // Kalau partner mengirim X-Client-Id, pakai itu supaya limit per kelompok,
  // bukan per IP (beberapa kelompok bisa share IP kampus).
  const declared = req.headers['x-client-id'];
  if (declared) return `client:${String(declared).slice(0, 64)}`;
  const ip =
    req.headers['cf-connecting-ip'] ||
    req.headers['x-forwarded-for']?.split(',')[0]?.trim() ||
    req.ip ||
    'unknown';
  return `ip:${ip}`;
}

function rateLimit(maxPerMinute = DEFAULT_MAX, { bucket, keyFor = clientKey } = {}) {
  return (req, res, next) => {
    // bucket terpisah (mis. 'photo') supaya permintaan foto per kartu tidak
    // menghabiskan kuota endpoint lain
    const identity = keyFor(req);
    const key = bucket ? `${identity}:${bucket}` : identity;
    const limit = req.partner ? Math.max(PARTNER_MAX, maxPerMinute) : maxPerMinute;
    const now = Math.floor(Date.now() / 1000);
    const since = now - WINDOW_SECONDS;

    try {
      db.prepare('DELETE FROM request_log WHERE ts < ?').run(since - 300);

      const { c } = db
        .prepare(
          'SELECT COUNT(*) AS c FROM request_log WHERE client_key = ? AND ts >= ?'
        )
        .get(key, since);

      res.setHeader('X-RateLimit-Limit', limit);
      res.setHeader('X-RateLimit-Remaining', Math.max(0, limit - c - 1));

      if (c >= limit) {
        return res.status(429).json({
          error: 'rate_limit_exceeded',
          message: `Maksimum ${limit} request per menit. Coba lagi sebentar.`,
          retry_after_seconds: WINDOW_SECONDS,
        });
      }

      db.prepare(
        'INSERT INTO request_log (client_key, route, ts) VALUES (?, ?, ?)'
      ).run(key, req.path, now);
    } catch (err) {
      console.warn('[ratelimit] gagal, request diteruskan:', err.message);
    }
    next();
  };
}

module.exports = { rateLimit, clientKey };
