const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { signToken, requireAuth } = require('../middleware/auth');
const { defaultWeights } = require('../services/survey');

const router = express.Router();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Peran admin diberikan ke email yang tercantum di ADMIN_EMAILS (.env),
 * dicek setiap login/register supaya bisa dicabut cukup dengan mengubah .env.
 */
function syncRole(row) {
  const admins = String(process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const role = admins.includes(String(row.email).toLowerCase()) ? 'admin' : 'user';
  if (row.role !== role) {
    db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, row.id);
    row.role = role;
  }
  return row;
}

function publicUser(row) {
  const prefs = db
    .prepare('SELECT category, weight FROM user_preferences WHERE user_id = ?')
    .all(row.id);
  const meta = db
    .prepare('SELECT traveler_type, max_radius_m FROM user_profile_meta WHERE user_id = ?')
    .get(row.id);

  return {
    id: row.id,
    email: row.email,
    name: row.name,
    onboarded: !!row.onboarded,
    role: row.role || 'user',
    traveler_type: meta?.traveler_type || null,
    max_radius_m: meta?.max_radius_m || 5000,
    preferences: prefs.length
      ? Object.fromEntries(prefs.map((p) => [p.category, p.weight]))
      : defaultWeights(),
    created_at: row.created_at,
  };
}

/** POST /api/auth/register */
router.post('/register', async (req, res, next) => {
  try {
    const { email, password, name } = req.body || {};

    if (!email || !EMAIL_RE.test(String(email))) {
      return res
        .status(400)
        .json({ error: 'invalid_email', message: 'Format email tidak valid' });
    }
    if (!password || String(password).length < 6) {
      return res.status(400).json({
        error: 'weak_password',
        message: 'Password minimal 6 karakter',
      });
    }

    const exists = db
      .prepare('SELECT id FROM users WHERE email = ?')
      .get(String(email).toLowerCase());
    if (exists) {
      return res.status(409).json({
        error: 'email_taken',
        message: 'Email sudah terdaftar',
      });
    }

    const hash = await bcrypt.hash(String(password), 10);
    const info = db
      .prepare(
        'INSERT INTO users (email, password_hash, name, onboarded) VALUES (?, ?, ?, 0)'
      )
      .run(String(email).toLowerCase(), hash, name ? String(name).trim() : null);

    const row = syncRole(db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid));

    res.status(201).json({
      token: signToken(row),
      user: publicUser(row),
      next_step: 'survey', // app mobile pakai ini untuk arahkan ke layar survey
    });
  } catch (err) {
    next(err);
  }
});

/** POST /api/auth/login */
router.post('/login', async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({
        error: 'missing_credentials',
        message: 'Email dan password wajib diisi',
      });
    }

    const row = db
      .prepare('SELECT * FROM users WHERE email = ?')
      .get(String(email).toLowerCase());

    // Pesan error disamakan supaya tidak membocorkan email mana yang terdaftar
    const fail = () =>
      res
        .status(401)
        .json({ error: 'invalid_credentials', message: 'Email atau password salah' });

    if (!row) return fail();
    const ok = await bcrypt.compare(String(password), row.password_hash);
    if (!ok) return fail();
    syncRole(row);

    res.json({
      token: signToken(row),
      user: publicUser(row),
      next_step: row.onboarded ? 'dashboard' : 'survey',
    });
  } catch (err) {
    next(err);
  }
});

/** GET /api/auth/me */
router.get('/me', requireAuth, (req, res, next) => {
  try {
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.sub);
    if (!row) {
      return res
        .status(404)
        .json({ error: 'user_not_found', message: 'Akun tidak ditemukan' });
    }
    res.json({ user: publicUser(row) });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
module.exports.publicUser = publicUser;
