/**
 * Endpoint konteks lokasi — IMPLEMENTASI "KONTEKS LINGKUNGAN" DARI MAKALAH DDD.
 *
 * Juga endpoint kedua yang ditawarkan ke kelompok lain: kirim lat/lng apa saja,
 * dapat nama wilayah + cuaca + saran jam terbaik. Berguna untuk kelompok
 * transportasi (layak jalan atau tidak), kelompok jadwal (jam berangkat),
 * atau kelompok apapun yang perlu konteks sebuah titik.
 */

const express = require('express');
const { assertInServiceArea, isInServiceArea } = require('../lib/geo');
const { rateLimit } = require('../middleware/ratelimit');
const { partnerAccess } = require('../middleware/partner');
const nominatim = require('../services/nominatim');
const weatherSvc = require('../services/weather');

const router = express.Router();

/**
 * Cari jendela waktu terbaik dalam 6 jam ke depan: peluang hujan terendah
 * dengan suhu paling nyaman. Ini yang mengisi kartu "berangkat jam berapa".
 */
function bestWindow(hourly) {
  if (!hourly || !hourly.length) return null;
  const scored = hourly.map((h) => {
    const rain = h.precipitation_probability ?? 50;
    const temp = h.temperature_c ?? 28;
    const tempPenalty = Math.max(0, Math.abs(temp - 26) - 3) * 4;
    return { ...h, _score: rain + tempPenalty };
  });
  const best = scored.reduce((a, b) => (a._score <= b._score ? a : b));
  return {
    time: best.time,
    temperature_c: best.temperature_c,
    precipitation_probability: best.precipitation_probability,
    condition: best.condition,
    reason:
      best.precipitation_probability <= 20
        ? 'Peluang hujan rendah'
        : 'Peluang hujan paling kecil di antara jam-jam berikutnya',
  };
}

/** Saran singkat berbasis cuaca, untuk ditampilkan apa adanya di UI. */
function advisory(weather) {
  if (!weather) return null;
  if (weather.is_wet)
    return {
      level: 'warn',
      message: 'Sedang hujan di lokasi kamu. Destinasi indoor diprioritaskan.',
    };
  const soon = Math.max(
    0,
    ...(weather.hourly_next_6h || []).slice(0, 3).map((h) => h.precipitation_probability ?? 0)
  );
  if (soon >= 70)
    return {
      level: 'warn',
      message: `Peluang hujan ${soon}% dalam 3 jam ke depan. Siapkan rencana indoor.`,
    };
  if (soon >= 40)
    return {
      level: 'info',
      message: `Peluang hujan ${soon}% dalam 3 jam ke depan. Bawa jas hujan.`,
    };
  if ((weather.temperature_c ?? 0) >= 33)
    return {
      level: 'info',
      message: 'Cuaca cukup panas. Hindari aktivitas luar di jam terik.',
    };
  return { level: 'ok', message: 'Cuaca mendukung untuk jalan-jalan.' };
}

/**
 * GET /api/context?lat=&lng=
 * Nama wilayah + cuaca + saran. Satu panggilan untuk header dashboard.
 */
router.get('/', partnerAccess('context:read'), rateLimit(), async (req, res, next) => {
  try {
    const { lat, lng } = assertInServiceArea(req.query.lat, req.query.lng);

    // Dua panggilan eksternal paralel — keduanya boleh gagal sebagian.
    const [locRes, wxRes] = await Promise.allSettled([
      nominatim.reverse(lat, lng),
      weatherSvc.getWeather(lat, lng),
    ]);

    const location = locRes.status === 'fulfilled' ? locRes.value.location : null;
    const weather = wxRes.status === 'fulfilled' ? wxRes.value.weather : null;

    const degraded = [];
    if (locRes.status === 'rejected') degraded.push('nominatim');
    if (wxRes.status === 'rejected') degraded.push('open-meteo');

    res.json({
      coordinates: { lat, lng },
      location,
      weather,
      advisory: advisory(weather),
      best_window_6h: weather ? bestWindow(weather.hourly_next_6h) : null,
      meta: {
        degraded_sources: degraded,
        sources: ['nominatim-openstreetmap', 'open-meteo'],
        attribution:
          'Geocoding © OpenStreetMap contributors. Cuaca © Open-Meteo.',
      },
    });
  } catch (err) {
    next(err);
  }
});

/** GET /api/context/reverse?lat=&lng= — hanya nama wilayah. */
router.get('/reverse', partnerAccess('context:read'), rateLimit(), async (req, res, next) => {
  try {
    const { lat, lng } = assertInServiceArea(req.query.lat, req.query.lng);
    const { location, cached } = await nominatim.reverse(lat, lng);
    res.json({ location, meta: { cached, source: 'nominatim-openstreetmap' } });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/context/search?q=Bandung
 * Forward geocoding — fallback kalau user menolak izin lokasi GPS.
 */
router.get('/search', partnerAccess('context:read'), rateLimit(), async (req, res, next) => {
  try {
    const { results: all, cached } = await nominatim.search(req.query.q, 10);
    // Hanya hasil di area layanan (Kota + Kabupaten Bandung)
    const results = all.filter((r) => r.lat != null && r.lng != null && isInServiceArea(r.lat, r.lng)).slice(0, 5);
    res.json({
      query: req.query.q,
      results,
      meta: { cached, source: 'nominatim-openstreetmap' },
    });
  } catch (err) {
    next(err);
  }
});

/** GET /api/context/weather?lat=&lng= — hanya cuaca. */
router.get('/weather', partnerAccess('context:read'), rateLimit(), async (req, res, next) => {
  try {
    const { lat, lng } = assertInServiceArea(req.query.lat, req.query.lng);
    const { weather, cached } = await weatherSvc.getWeather(lat, lng);
    res.json({
      coordinates: { lat, lng },
      weather,
      advisory: advisory(weather),
      meta: { cached, source: 'open-meteo' },
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
module.exports.advisory = advisory;
module.exports.bestWindow = bestWindow;
