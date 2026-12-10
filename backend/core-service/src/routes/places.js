/**
 * Endpoint destinasi — INI YANG DIKONSUMSI KELOMPOK LAIN.
 *
 * Sengaja dibuat location-generic: siapapun yang punya sepasang koordinat
 * (aplikasi transportasi, aplikasi jadwal, aplikasi event, aplikasi kuliner)
 * bisa memanggil endpoint ini tanpa perlu tema aplikasinya mirip dengan kita.
 * Tidak perlu auth supaya partner tidak perlu urusan akun/token.
 */

const express = require('express');
const { assertInServiceArea } = require('../lib/geo');
const { rateLimit } = require('../middleware/ratelimit');
const { partnerAccess } = require('../middleware/partner');
const overpass = require('../services/overpass');
const photos = require('../services/photos');
const { CATEGORIES, CATEGORY_LABELS } = require('../services/categorize');

const router = express.Router();

const MAX_RADIUS = 20000;
const DEFAULT_RADIUS = 5000;

const ATTRIBUTION =
  'Data destinasi © OpenStreetMap contributors (ODbL). Diperoleh via Overpass API.';

/**
 * GET /api/places/nearby
 *   ?lat=-6.8915&lng=107.6107   (wajib)
 *   &radius=5000                (opsional, default 5000, maks 20000)
 *   &category=budaya,kuliner    (opsional, filter)
 *   &limit=50                   (opsional, default 50, maks 200)
 *
 * Destinasi wisata real-time dalam radius tertentu dari sebuah titik.
 */
router.get('/nearby', partnerAccess('places:read'), rateLimit(), async (req, res, next) => {
  try {
    const { lat, lng } = assertInServiceArea(req.query.lat, req.query.lng);

    const radiusM = Math.min(
      MAX_RADIUS,
      Math.max(200, Number(req.query.radius) || DEFAULT_RADIUS)
    );
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));

    const catFilter = req.query.category
      ? String(req.query.category)
          .split(',')
          .map((c) => c.trim().toLowerCase())
          .filter((c) => CATEGORIES.includes(c))
      : null;

    if (req.query.category && (!catFilter || catFilter.length === 0)) {
      return res.status(400).json({
        error: 'invalid_category',
        message: `Kategori valid: ${CATEGORIES.join(', ')}`,
      });
    }

    const result = await overpass.findNearby({ lat, lng, radiusM });

    let places = result.places;
    if (catFilter) places = places.filter((p) => catFilter.includes(p.category));

    // Urut default: terdekat dulu (partner biasanya butuh ini,
    // bukan urutan personalisasi)
    places.sort((a, b) => a.distance_m - b.distance_m);

    const counts = {};
    for (const c of CATEGORIES) counts[c] = 0;
    for (const p of result.places) counts[p.category]++;

    res.json({
      origin: { lat, lng },
      radius_m: radiusM,
      total_found: places.length,
      returned: Math.min(limit, places.length),
      category_counts: counts,
      places: places.slice(0, limit),
      meta: {
        cached: result.cached,
        stale: result.stale,
        fetched_at: result.fetched_at,
        source: 'openstreetmap/overpass',
        attribution: ATTRIBUTION,
      },
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/places/categories
 * Daftar kategori yang dikenal sistem (buat partner & app mobile).
 */
router.get('/categories', (_req, res) => {
  res.json({
    categories: CATEGORIES.map((c) => ({ key: c, label: CATEGORY_LABELS[c] })),
  });
});

/** alt_name OSM dipisah ';' -> daftar nama unik (maks 4, tiap nama <= 80 huruf). */
function altNames(...values) {
  const out = [];
  for (const v of values) {
    for (const part of String(v || '').split(';')) {
      const n = part.trim().slice(0, 80);
      if (n && !out.includes(n)) out.push(n);
    }
  }
  return out.slice(0, 4);
}

/**
 * GET /api/places/:id/photo
 *   ?lat=&lng=&name=&category=&wikidata=&wikipedia=   (opsional, petunjuk dari /nearby)
 *
 * Foto destinasi dengan fallback: tag OSM -> Wikidata P18 -> Wikipedia ->
 * foto Commons dengan nama tempat -> foto Commons di titik (50 m) ->
 * foto sekitar (450 m, nearby=true) -> placeholder kategori.
 * Dipanggil lazy per kartu. Kalau petunjuk lat/lng dikirim, server tidak perlu
 * memanggil Overpass lagi. Hasil disimpan di cache SQLite.
 */
router.get(
  '/:id/photo',
  partnerAccess('places:read'),
  rateLimit(Number(process.env.PHOTO_RATE_LIMIT_PER_MINUTE || 180), { bucket: 'photo' }),
  async (req, res, next) => {
    try {
      const placeId = String(req.params.id);
      if (!overpass.parsePlaceId(placeId)) {
        return res.status(400).json({
          error: 'invalid_place_id',
          message: 'Format place_id tidak valid (contoh: n123456)',
        });
      }

      const q = req.query;
      const str = (v, max = 300) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
      let hints;
      if (q.lat !== undefined || q.lng !== undefined) {
        const { lat, lng } = assertInServiceArea(q.lat, q.lng);
        hints = {
          lat,
          lng,
          name: str(q.name, 120),
          alt_names: altNames(str(q.alt_name, 300)),
          category: str(q.category, 20),
          wikidata: str(q.wikidata, 20),
          wikipedia: str(q.wikipedia),
          image: str(q.image, 500),
          wikimedia_commons: str(q.wikimedia_commons),
        };
      } else {
        // Tanpa petunjuk: ambil detail dari OSM (di-cache 24 jam)
        const { place } = await overpass.getPlaceById(placeId);
        const tags = place.raw_tags || {};
        hints = {
          lat: place.lat,
          lng: place.lng,
          name: place.name,
          alt_names: altNames(tags.alt_name, tags.old_name, tags.official_name, tags['name:en']),
          category: place.category,
          wikidata: tags.wikidata,
          wikipedia: tags.wikipedia,
          image: tags.image,
          wikimedia_commons: tags.wikimedia_commons,
        };
      }

      const result = await photos.resolvePhoto(placeId, hints);
      const previewRequested = q.preview === '1';
      // Perubahan PHOTO_MODE dibaca dari respons baru. Foto Wikimedia tetap memakai cache SQLite.
      res.set('Cache-Control', previewRequested ? 'no-store' : 'public, max-age=3600');
      res.json({
        place_id: placeId,
        photo: result.photo,
        placeholder: result.placeholder,
        meta: {
          cached: result.cached,
          fetched_at: result.fetched_at,
          source: result.photo ? result.photo.source : 'placeholder',
          sources_checked: result.tried,
          degraded: result.errors.length > 0,
          errors: result.errors.map((e) => String(e).slice(0, 160)),
          ...(previewRequested ? { preview_allowed: photos.allowPhotoPreview(result.photo) } : {}),
          attribution:
            'Foto dari Wikimedia Commons / Wikipedia / OpenStreetMap; lisensi mengikuti masing-masing berkas.',
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/places/:id
 * Detail satu destinasi. id berformat n<osmid> / w<osmid> / r<osmid>,
 * sesuai field `id` yang dikembalikan /nearby.
 */
router.get('/:id', partnerAccess('places:read'), rateLimit(), async (req, res, next) => {
  try {
    const { place, cached } = await overpass.getPlaceById(req.params.id);
    res.json({
      place,
      meta: {
        cached,
        source: 'openstreetmap/overpass',
        attribution: ATTRIBUTION,
      },
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
module.exports.ATTRIBUTION = ATTRIBUTION;
