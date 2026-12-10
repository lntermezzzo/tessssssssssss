/**
 * Rencana kunjungan — supporting subdomain "Rencana Kunjungan" dari makalah DDD.
 *
 * Bedanya dengan bookmark: rencana punya TANGGAL. Karena punya tanggal, rencana
 * bisa dicocokkan dengan prakiraan cuaca di hari itu — inilah yang menghasilkan
 * peringatan "prakiraan berubah, pertimbangkan reschedule" di aplikasi.
 */

const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const overpass = require('../services/overpass');
const weatherSvc = require('../services/weather');
const { outdoorFactor } = require('../services/categorize');

const router = express.Router();

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** GET /api/plans?status=planned — daftar rencana, terdekat dulu. */
router.get('/', requireAuth, (req, res, next) => {
  try {
    const status = req.query.status;
    const rows = status
      ? db
          .prepare(
            'SELECT * FROM visit_plans WHERE user_id = ? AND status = ? ORDER BY planned_date, planned_time'
          )
          .all(req.user.sub, String(status))
      : db
          .prepare(
            'SELECT * FROM visit_plans WHERE user_id = ? ORDER BY planned_date, planned_time'
          )
          .all(req.user.sub);

    res.json({ total: rows.length, plans: rows });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/plans
 * Body: { place_id, planned_date: "2026-12-05", planned_time?: "09:30", note? }
 */
router.post('/', requireAuth, async (req, res, next) => {
  try {
    const { place_id, planned_date, planned_time, note } = req.body || {};

    if (!overpass.parsePlaceId(String(place_id || ''))) {
      return res.status(400).json({
        error: 'invalid_place_id',
        message: 'place_id wajib, format n<id>/w<id>/r<id>',
      });
    }
    if (!planned_date || !DATE_RE.test(String(planned_date))) {
      return res.status(400).json({
        error: 'invalid_date',
        message: 'planned_date wajib, format YYYY-MM-DD',
      });
    }
    if (planned_time && !TIME_RE.test(String(planned_time))) {
      return res.status(400).json({
        error: 'invalid_time',
        message: 'planned_time format HH:MM (24 jam)',
      });
    }

    let name = null;
    let lat = null;
    let lng = null;
    try {
      const { place } = await overpass.getPlaceById(String(place_id));
      name = place.name;
      lat = place.lat;
      lng = place.lng;
    } catch {
      /* Overpass down — rencana tetap dibuat, detail bisa diisi nanti */
    }

    const info = db
      .prepare(
        `INSERT INTO visit_plans
           (user_id, place_id, place_name, lat, lng, planned_date, planned_time, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        req.user.sub,
        String(place_id),
        name,
        lat,
        lng,
        String(planned_date),
        planned_time ? String(planned_time) : null,
        note ? String(note).slice(0, 500) : null
      );

    const row = db.prepare('SELECT * FROM visit_plans WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ message: 'Rencana kunjungan dibuat', plan: row });
  } catch (err) {
    next(err);
  }
});

/** PATCH /api/plans/:id — ubah tanggal/jam/status/catatan. */
router.patch('/:id', requireAuth, (req, res, next) => {
  try {
    const row = db
      .prepare('SELECT * FROM visit_plans WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.user.sub);
    if (!row) {
      return res
        .status(404)
        .json({ error: 'plan_not_found', message: 'Rencana tidak ditemukan' });
    }

    const { planned_date, planned_time, status, note } = req.body || {};

    if (planned_date && !DATE_RE.test(String(planned_date))) {
      return res
        .status(400)
        .json({ error: 'invalid_date', message: 'planned_date format YYYY-MM-DD' });
    }
    if (planned_time && !TIME_RE.test(String(planned_time))) {
      return res
        .status(400)
        .json({ error: 'invalid_time', message: 'planned_time format HH:MM' });
    }
    const allowedStatus = ['planned', 'done', 'cancelled'];
    if (status && !allowedStatus.includes(String(status))) {
      return res.status(400).json({
        error: 'invalid_status',
        message: `status harus salah satu dari: ${allowedStatus.join(', ')}`,
      });
    }

    db.prepare(
      `UPDATE visit_plans SET
         planned_date = COALESCE(?, planned_date),
         planned_time = COALESCE(?, planned_time),
         status       = COALESCE(?, status),
         note         = COALESCE(?, note)
       WHERE id = ? AND user_id = ?`
    ).run(
      planned_date ? String(planned_date) : null,
      planned_time ? String(planned_time) : null,
      status ? String(status) : null,
      note !== undefined ? String(note).slice(0, 500) : null,
      req.params.id,
      req.user.sub
    );

    const updated = db.prepare('SELECT * FROM visit_plans WHERE id = ?').get(req.params.id);
    res.json({ message: 'Rencana diperbarui', plan: updated });
  } catch (err) {
    next(err);
  }
});

/** DELETE /api/plans/:id */
router.delete('/:id', requireAuth, (req, res, next) => {
  try {
    const info = db
      .prepare('DELETE FROM visit_plans WHERE id = ? AND user_id = ?')
      .run(req.params.id, req.user.sub);
    if (!info.changes) {
      return res
        .status(404)
        .json({ error: 'plan_not_found', message: 'Rencana tidak ditemukan' });
    }
    res.json({ message: 'Rencana dihapus' });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/plans/outlook
 * Cek prakiraan cuaca untuk setiap rencana yang akan datang (maks 3 hari ke depan,
 * batas prakiraan Open-Meteo yang kita ambil). Menghasilkan peringatan kalau
 * destinasi outdoor berpotensi kehujanan.
 */
router.get('/outlook', requireAuth, async (req, res, next) => {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const rows = db
      .prepare(
        `SELECT * FROM visit_plans
         WHERE user_id = ? AND status = 'planned' AND planned_date >= ?
         ORDER BY planned_date LIMIT 20`
      )
      .all(req.user.sub, today);

    const results = [];
    for (const plan of rows) {
      const entry = { ...plan, forecast: null, alert: null };

      if (plan.lat != null && plan.lng != null) {
        try {
          const { weather } = await weatherSvc.getWeather(plan.lat, plan.lng);
          const day = (weather.daily || []).find((d) => d.date === plan.planned_date);
          if (day) {
            entry.forecast = day;
            const rain = day.precipitation_probability_max ?? 0;

            // Kategori diambil dari snapshot bookmark kalau ada
            const saved = db
              .prepare('SELECT snapshot FROM saved_places WHERE user_id = ? AND place_id = ?')
              .get(req.user.sub, plan.place_id);
            let category = null;
            try {
              category = saved?.snapshot ? JSON.parse(saved.snapshot).category : null;
            } catch {
              /* ignore */
            }
            const outdoor = category ? outdoorFactor(category) : 0.5;

            if (rain >= 70 && outdoor > 0) {
              entry.alert = {
                level: 'warn',
                message: `Peluang hujan ${rain}% pada ${plan.planned_date}. Pertimbangkan ganti tanggal atau pilih destinasi indoor.`,
              };
            } else if (rain >= 40 && outdoor > 0) {
              entry.alert = {
                level: 'info',
                message: `Peluang hujan ${rain}% pada ${plan.planned_date}. Bawa jas hujan.`,
              };
            }
          }
        } catch {
          /* cuaca tidak tersedia untuk rencana ini */
        }
      }
      results.push(entry);
    }

    res.json({
      total: results.length,
      plans: results,
      meta: {
        note: 'Prakiraan hanya tersedia untuk 3 hari ke depan',
        attribution: 'Cuaca © Open-Meteo',
      },
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
