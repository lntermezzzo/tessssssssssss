const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { getQuestions, scoreAnswers, TRAVELER_TYPES } = require('../services/survey');
const { CATEGORIES, CATEGORY_LABELS } = require('../services/categorize');

const router = express.Router();

/**
 * GET /api/survey/questions
 * Daftar pertanyaan onboarding. Tidak perlu auth supaya app bisa prefetch
 * sebelum user selesai registrasi.
 */
router.get('/questions', (_req, res) => {
  res.json({
    questions: getQuestions(),
    categories: CATEGORIES.map((c) => ({ key: c, label: CATEGORY_LABELS[c] })),
    traveler_types: Object.entries(TRAVELER_TYPES).map(([k, v]) => ({
      key: k,
      ...v,
    })),
  });
});

/**
 * POST /api/survey/submit
 * Body: { answers: [{ question_id: "q1", option_id: "a" }, ...] }
 *
 * Menyimpan jawaban, menghitung bobot preferensi, menandai user sudah onboarded.
 */
router.post('/submit', requireAuth, (req, res, next) => {
  try {
    const userId = req.user.sub;
    const { answers } = req.body || {};

    const result = scoreAnswers(answers);

    const tx = db.transaction(() => {
      db.prepare('DELETE FROM survey_responses WHERE user_id = ?').run(userId);
      const insAns = db.prepare(
        'INSERT INTO survey_responses (user_id, question_id, option_id) VALUES (?, ?, ?)'
      );
      for (const a of answers) {
        if (a?.question_id && a?.option_id) {
          insAns.run(userId, String(a.question_id), String(a.option_id));
        }
      }

      db.prepare('DELETE FROM user_preferences WHERE user_id = ?').run(userId);
      const insPref = db.prepare(
        'INSERT INTO user_preferences (user_id, category, weight) VALUES (?, ?, ?)'
      );
      for (const [cat, w] of Object.entries(result.weights)) {
        insPref.run(userId, cat, w);
      }

      db.prepare(
        `INSERT INTO user_profile_meta (user_id, traveler_type, max_radius_m, updated_at)
         VALUES (?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(user_id) DO UPDATE SET
           traveler_type = excluded.traveler_type,
           max_radius_m  = excluded.max_radius_m,
           updated_at    = CURRENT_TIMESTAMP`
      ).run(userId, result.traveler_type.label, result.max_radius_m);

      db.prepare('UPDATE users SET onboarded = 1 WHERE id = ?').run(userId);
    });
    tx();

    res.json({
      message: 'Survey tersimpan',
      traveler_type: result.traveler_type,
      preferences: result.weights,
      max_radius_m: result.max_radius_m,
      questions_answered: result.questions_answered,
      next_step: 'dashboard',
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/survey/result
 * Hasil survey user yang sedang login.
 */
router.get('/result', requireAuth, (req, res, next) => {
  try {
    const userId = req.user.sub;
    const prefs = db
      .prepare('SELECT category, weight FROM user_preferences WHERE user_id = ?')
      .all(userId);
    const meta = db
      .prepare('SELECT traveler_type, max_radius_m, updated_at FROM user_profile_meta WHERE user_id = ?')
      .get(userId);

    if (!prefs.length) {
      return res.status(404).json({
        error: 'survey_not_completed',
        message: 'Survey belum diisi',
        next_step: 'survey',
      });
    }

    res.json({
      traveler_type: meta?.traveler_type || null,
      max_radius_m: meta?.max_radius_m || 5000,
      preferences: Object.fromEntries(prefs.map((p) => [p.category, p.weight])),
      updated_at: meta?.updated_at || null,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * PATCH /api/survey/preferences
 * Ubah bobot manual (misal user geser slider di layar Profil).
 * Body: { preferences: { budaya: 0.9, alam: 0.4, ... }, max_radius_m?: 5000 }
 */
router.patch('/preferences', requireAuth, (req, res, next) => {
  try {
    const userId = req.user.sub;
    const { preferences, max_radius_m } = req.body || {};

    if (!preferences || typeof preferences !== 'object') {
      return res.status(400).json({
        error: 'invalid_body',
        message: 'Field preferences wajib berupa objek { kategori: bobot }',
      });
    }

    const clean = {};
    for (const [cat, val] of Object.entries(preferences)) {
      if (!CATEGORIES.includes(cat)) continue;
      const n = Number(val);
      if (!Number.isFinite(n)) continue;
      clean[cat] = Math.max(0, Math.min(1, n));
    }
    if (!Object.keys(clean).length) {
      return res.status(400).json({
        error: 'no_valid_category',
        message: `Kategori valid: ${CATEGORIES.join(', ')}`,
      });
    }

    const radius =
      max_radius_m === undefined
        ? null
        : Math.max(500, Math.min(50000, Number(max_radius_m) || 5000));

    const tx = db.transaction(() => {
      const ins = db.prepare(
        `INSERT INTO user_preferences (user_id, category, weight) VALUES (?, ?, ?)
         ON CONFLICT(user_id, category) DO UPDATE SET weight = excluded.weight`
      );
      for (const [cat, w] of Object.entries(clean)) ins.run(userId, cat, w);

      if (radius !== null) {
        db.prepare(
          `INSERT INTO user_profile_meta (user_id, max_radius_m, updated_at)
           VALUES (?, ?, CURRENT_TIMESTAMP)
           ON CONFLICT(user_id) DO UPDATE SET
             max_radius_m = excluded.max_radius_m,
             updated_at = CURRENT_TIMESTAMP`
        ).run(userId, radius);
      }
    });
    tx();

    const prefs = db
      .prepare('SELECT category, weight FROM user_preferences WHERE user_id = ?')
      .all(userId);

    res.json({
      message: 'Preferensi diperbarui',
      preferences: Object.fromEntries(prefs.map((p) => [p.category, p.weight])),
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
