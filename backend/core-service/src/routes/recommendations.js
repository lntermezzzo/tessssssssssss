/**
 * Rekomendasi personal — core subdomain.
 *
 * Menggabungkan tiga sumber:
 *   1. POI real-time dari OpenStreetMap (Overpass)
 *   2. Cuaca saat ini dari Open-Meteo
 *   3. Bobot preferensi user dari survey onboarding (database kita)
 *
 * Tanpa login tetap bisa dipakai — bobot default dipakai, hasilnya jadi
 * "destinasi populer di sekitar" bukan "rekomendasi untuk kamu".
 */

const express = require('express');
const db = require('../db');
const { assertInServiceArea } = require('../lib/geo');
const { optionalAuth } = require('../middleware/auth');
const { rateLimit } = require('../middleware/ratelimit');
const { partnerAccess } = require('../middleware/partner');
const overpass = require('../services/overpass');
const weatherSvc = require('../services/weather');
const nominatim = require('../services/nominatim');
const { rankPlaces } = require('../services/scoring');
const { defaultWeights } = require('../services/survey');
const { CATEGORIES } = require('../services/categorize');
const { advisory, bestWindow } = require('./context');

const router = express.Router();

/** Ambil bobot preferensi user, atau default kalau belum survey/anonim. */
function loadPrefs(userId) {
  if (!userId) return { weights: defaultWeights(), personalized: false, radius: null };

  const rows = db
    .prepare('SELECT category, weight FROM user_preferences WHERE user_id = ?')
    .all(userId);
  const meta = db
    .prepare('SELECT traveler_type, max_radius_m FROM user_profile_meta WHERE user_id = ?')
    .get(userId);

  if (!rows.length)
    return {
      weights: defaultWeights(),
      personalized: false,
      radius: meta?.max_radius_m || null,
      traveler_type: meta?.traveler_type || null,
    };

  return {
    weights: Object.fromEntries(rows.map((r) => [r.category, r.weight])),
    personalized: true,
    radius: meta?.max_radius_m || null,
    traveler_type: meta?.traveler_type || null,
  };
}

/**
 * GET /api/recommendations?lat=&lng=&radius=&limit=&category=
 * Auth opsional — dengan Bearer token hasilnya dipersonalisasi.
 */
router.get('/', partnerAccess('recommendations:read'), optionalAuth, rateLimit(), async (req, res, next) => {
  try {
    const { lat, lng } = assertInServiceArea(req.query.lat, req.query.lng);
    const prefs = loadPrefs(req.user?.sub);

    // Prioritas radius: query param > preferensi user > 5 km
    const radiusM = Math.min(
      20000,
      Math.max(200, Number(req.query.radius) || prefs.radius || 5000)
    );
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));

    const catFilter = req.query.category
      ? String(req.query.category)
          .split(',')
          .map((c) => c.trim().toLowerCase())
          .filter((c) => CATEGORIES.includes(c))
      : null;

    const [poiRes, wxRes] = await Promise.allSettled([
      overpass.findNearby({ lat, lng, radiusM }),
      weatherSvc.getWeather(lat, lng),
    ]);

    if (poiRes.status === 'rejected') throw poiRes.reason;

    const weather = wxRes.status === 'fulfilled' ? wxRes.value.weather : null;

    let places = poiRes.value.places;
    if (catFilter) places = places.filter((p) => catFilter.includes(p.category));

    const ranked = rankPlaces(places, prefs.weights, weather, radiusM);

    // Tandai destinasi yang sudah disimpan user supaya UI bisa isi ikon bookmark
    if (req.user?.sub) {
      const saved = new Set(
        db
          .prepare('SELECT place_id FROM saved_places WHERE user_id = ?')
          .all(req.user.sub)
          .map((r) => r.place_id)
      );
      ranked.forEach((p) => (p.saved = saved.has(p.id)));
    }

    res.json({
      origin: { lat, lng },
      radius_m: radiusM,
      personalized: prefs.personalized,
      traveler_type: prefs.traveler_type || null,
      preferences_used: prefs.weights,
      weather_context: weather
        ? {
            condition: weather.condition,
            icon: weather.icon,
            temperature_c: weather.temperature_c,
            is_wet: weather.is_wet,
          }
        : null,
      advisory: advisory(weather),
      total_candidates: places.length,
      recommendations: ranked.slice(0, limit),
      meta: {
        cached: poiRes.value.cached,
        stale: poiRes.value.stale,
        weather_available: weather !== null,
        scoring:
          'preferensi 40% + jarak 25% + popularitas 20% + kecocokan cuaca 15%',
        attribution:
          'Destinasi © OpenStreetMap contributors (ODbL). Cuaca © Open-Meteo.',
      },
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/recommendations/dashboard?lat=&lng=
 *
 * Satu panggilan untuk seluruh layar dashboard: nama wilayah, cuaca,
 * saran, dan rekomendasi teratas. Dibuat khusus supaya app mobile tidak
 * perlu 3-4 round trip di jaringan seluler.
 */
router.get('/dashboard', optionalAuth, rateLimit(), async (req, res, next) => {
  try {
    const { lat, lng } = assertInServiceArea(req.query.lat, req.query.lng);
    const prefs = loadPrefs(req.user?.sub);
    const radiusM = Math.min(
      20000,
      Math.max(200, Number(req.query.radius) || prefs.radius || 5000)
    );
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 10));

    const [locRes, wxRes, poiRes] = await Promise.allSettled([
      nominatim.reverse(lat, lng),
      weatherSvc.getWeather(lat, lng),
      overpass.findNearby({ lat, lng, radiusM }),
    ]);

    const location = locRes.status === 'fulfilled' ? locRes.value.location : null;
    const weather = wxRes.status === 'fulfilled' ? wxRes.value.weather : null;
    const places = poiRes.status === 'fulfilled' ? poiRes.value.places : [];

    const degraded = [];
    if (locRes.status === 'rejected') degraded.push('nominatim');
    if (wxRes.status === 'rejected') degraded.push('open-meteo');
    if (poiRes.status === 'rejected') degraded.push('overpass');

    const ranked = rankPlaces(places, prefs.weights, weather, radiusM);

    if (req.user?.sub && ranked.length) {
      const saved = new Set(
        db
          .prepare('SELECT place_id FROM saved_places WHERE user_id = ?')
          .all(req.user.sub)
          .map((r) => r.place_id)
      );
      ranked.forEach((p) => (p.saved = saved.has(p.id)));
    }

    const counts = {};
    for (const c of CATEGORIES) counts[c] = 0;
    for (const p of places) counts[p.category]++;

    // Statistik kecil untuk kartu di dashboard
    let stats = null;
    if (req.user?.sub) {
      stats = {
        saved_count: db
          .prepare('SELECT COUNT(*) AS c FROM saved_places WHERE user_id = ?')
          .get(req.user.sub).c,
        plan_count: db
          .prepare(
            "SELECT COUNT(*) AS c FROM visit_plans WHERE user_id = ? AND status = 'planned'"
          )
          .get(req.user.sub).c,
      };
    }

    res.json({
      coordinates: { lat, lng },
      location,
      weather: weather
        ? {
            condition: weather.condition,
            icon: weather.icon,
            temperature_c: weather.temperature_c,
            feels_like_c: weather.feels_like_c,
            humidity_pct: weather.humidity_pct,
            is_wet: weather.is_wet,
            observed_at: weather.observed_at,
            // 6 jam ke depan, dipakai kartu "Jendela 6 Jam" di Dashboard
            hourly_next_6h: weather.hourly_next_6h || [],
          }
        : null,
      advisory: advisory(weather),
      best_window_6h: weather ? bestWindow(weather.hourly_next_6h) : null,
      radius_m: radiusM,
      personalized: prefs.personalized,
      traveler_type: prefs.traveler_type || null,
      category_counts: counts,
      total_nearby: places.length,
      stats,
      recommendations: ranked.slice(0, limit),
      meta: {
        degraded_sources: degraded,
        attribution:
          'Destinasi & geocoding © OpenStreetMap contributors (ODbL). Cuaca © Open-Meteo.',
      },
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
