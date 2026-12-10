const express = require('express');
const { assertInServiceArea } = require('../lib/geo');
const { requireAuth } = require('../middleware/auth');
const { rateLimit } = require('../middleware/ratelimit');
const overpass = require('../services/overpass');
const { findGooglePhotos } = require('../services/googlePhotos');

const router = express.Router();

router.get(
  '/:id/google-photos',
  (_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  },
  requireAuth,
  rateLimit(10, { bucket: 'app-google-photos', keyFor: req => 'user:' + req.user.sub }),
  async (req, res, next) => {
    const { id } = req.params;
    if (!overpass.parsePlaceId(id)) {
      return res.status(400).json({ error: 'invalid_place_id', message: 'ID destinasi tidak valid.' });
    }

    const apiKey = process.env.GOOGLE_PLACES_API_KEY?.trim();
    if (!apiKey) return res.json({ photos: [] });

    try {
      const { place } = await overpass.getPlaceById(id);
      assertInServiceArea(place.lat, place.lng);
      const limit = req.query.limit === '1' ? 1 : 3;
      try {
        return res.json({ photos: await findGooglePhotos(place, apiKey, limit) });
      } catch {
        return res.status(502).json({
          error: 'google_photos_unavailable',
          message: 'Foto Google Maps belum bisa dimuat.',
        });
      }
    } catch (err) {
      return next(err);
    }
  }
);

module.exports = router;
