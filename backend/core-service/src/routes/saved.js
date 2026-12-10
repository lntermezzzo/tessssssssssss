/**
 * Destinasi tersimpan (bookmark) + rencana kunjungan.
 *
 * Perbedaan keduanya:
 *  - saved_places : bookmark ringan, "nanti kapan-kapan" (tanpa tanggal)
 *  - visit_plans  : rencana konkret dengan tanggal & jam
 *
 * Karena data destinasi berasal dari OSM (bukan milik kita), yang disimpan
 * hanya place_id + snapshot nama/koordinat. Snapshot dipakai supaya daftar
 * tersimpan tetap bisa ditampilkan walau Overpass sedang down.
 */

const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const overpass = require('../services/overpass');

const router = express.Router();

function parseSnapshot(row) {
  let snap = {};
  try {
    snap = row.snapshot ? JSON.parse(row.snapshot) : {};
  } catch {
    /* ignore */
  }
  return snap;
}

/* ------------------------------ BOOKMARK ------------------------------ */

/** GET /api/saved — daftar destinasi tersimpan. */
router.get('/', requireAuth, (req, res, next) => {
  try {
    const rows = db
      .prepare(
        'SELECT place_id, snapshot, saved_at FROM saved_places WHERE user_id = ? ORDER BY saved_at DESC'
      )
      .all(req.user.sub);

    res.json({
      total: rows.length,
      saved: rows.map((r) => ({
        place_id: r.place_id,
        saved_at: r.saved_at,
        ...parseSnapshot(r),
      })),
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/saved
 * Body: { place_id: "n123456" }
 * Snapshot diambil otomatis dari OSM supaya tidak bergantung pada kiriman klien.
 */
router.post('/', requireAuth, async (req, res, next) => {
  try {
    const placeId = String(req.body?.place_id || '').trim();
    if (!overpass.parsePlaceId(placeId)) {
      return res.status(400).json({
        error: 'invalid_place_id',
        message: 'place_id wajib, format n<id>/w<id>/r<id> (contoh: n123456)',
      });
    }

    let snapshot = null;
    try {
      const { place } = await overpass.getPlaceById(placeId);
      snapshot = JSON.stringify({
        name: place.name,
        category: place.category,
        lat: place.lat,
        lng: place.lng,
        image_url: place.image_url,
        address: place.address,
      });
    } catch {
      // Overpass down — simpan tanpa snapshot, tetap bisa dilengkapi nanti
      snapshot = req.body?.snapshot ? JSON.stringify(req.body.snapshot) : null;
    }

    db.prepare(
      `INSERT INTO saved_places (user_id, place_id, snapshot) VALUES (?, ?, ?)
       ON CONFLICT(user_id, place_id) DO UPDATE SET snapshot = excluded.snapshot`
    ).run(req.user.sub, placeId, snapshot);

    res.status(201).json({ message: 'Destinasi disimpan', place_id: placeId });
  } catch (err) {
    next(err);
  }
});

/** DELETE /api/saved/:placeId */
router.delete('/:placeId', requireAuth, (req, res, next) => {
  try {
    const info = db
      .prepare('DELETE FROM saved_places WHERE user_id = ? AND place_id = ?')
      .run(req.user.sub, req.params.placeId);

    if (!info.changes) {
      return res
        .status(404)
        .json({ error: 'not_saved', message: 'Destinasi ini tidak ada di daftar tersimpan' });
    }
    res.json({ message: 'Destinasi dihapus dari tersimpan' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
