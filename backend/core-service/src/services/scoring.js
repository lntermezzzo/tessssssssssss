/**
 * Mesin rekomendasi — inti dari core subdomain "Rekomendasi".
 *
 * Skor akhir = gabungan 4 komponen:
 *   1. prefScore     (40%) kecocokan dengan hasil survey user
 *   2. distScore     (25%) semakin dekat semakin tinggi
 *   3. notability    (20%) proxy popularitas dari kelengkapan data OSM
 *   4. weatherScore  (15%) kecocokan dengan cuaca saat ini
 *
 * Komponen cuaca inilah yang membuat rekomendasi "hidup": daftar yang sama
 * akan berurutan berbeda saat hujan vs saat cerah. Ini implementasi konkret
 * dari bounded context "Konteks Lingkungan" di makalah DDD.
 */

const { outdoorFactor } = require('./categorize');

const WEIGHTS = {
  preference: 0.40,
  distance: 0.25,
  notability: 0.20,
  weather: 0.15,
};

/**
 * Skor kecocokan cuaca 0..1.
 * @param {string} category
 * @param {object} weather objek dari services/weather.js
 */
function weatherScore(category, weather) {
  if (!weather) return 0.7; // netral kalau data cuaca tidak tersedia

  const outdoor = outdoorFactor(category); // 0 = indoor, 1 = outdoor penuh
  const temp = weather.temperature_c;
  const wet = weather.is_wet || (weather.precipitation_mm || 0) > 0.2;

  // Peluang hujan dalam 3 jam ke depan
  const upcomingRain = Math.max(
    0,
    ...(weather.hourly_next_6h || [])
      .slice(0, 3)
      .map((h) => h.precipitation_probability ?? 0)
  );

  let score;
  if (wet) {
    // Sedang hujan: indoor sangat diuntungkan
    score = 1 - 0.75 * outdoor;
  } else if (upcomingRain >= 60) {
    // Akan hujan: outdoor diturunkan sedang
    score = 1 - 0.45 * outdoor;
  } else if (temp !== null && temp >= 33) {
    // Terlalu panas: outdoor kurang nyaman
    score = 1 - 0.4 * outdoor;
  } else if (temp !== null && temp >= 20 && temp <= 30) {
    // Cuaca ideal: outdoor justru diuntungkan
    score = 0.7 + 0.3 * outdoor;
  } else {
    score = 0.8;
  }

  return Math.max(0, Math.min(1, score));
}

/** Alasan singkat kenapa destinasi ini direkomendasikan (untuk ditampilkan di UI). */
function buildReasons(place, prefWeight, weather, ws) {
  const reasons = [];

  if (prefWeight >= 0.8) reasons.push('Cocok dengan preferensi kamu');
  if (place.distance_m !== undefined && place.distance_m <= 1200)
    reasons.push(`Hanya ${(place.distance_m / 1000).toFixed(1)} km dari kamu`);
  if (place.notability >= 0.5) reasons.push('Destinasi populer');

  if (weather) {
    const outdoor = outdoorFactor(place.category);
    if ((weather.is_wet || (weather.precipitation_mm || 0) > 0.2) && outdoor === 0)
      reasons.push('Aman saat hujan (indoor)');
    else if (ws >= 0.95 && outdoor > 0)
      reasons.push('Cuaca sedang bagus untuk kegiatan luar');
  }

  if (place.opening_hours) reasons.push('Jam buka tersedia');

  return reasons.slice(0, 3);
}

/**
 * Beri skor & urutkan daftar POI.
 *
 * @param {Array}  places    hasil dari overpass.findNearby
 * @param {object} prefs     bobot kategori {budaya:0.9, alam:0.3, ...}
 * @param {object} weather   objek cuaca (boleh null)
 * @param {number} radiusM   radius pencarian, untuk normalisasi jarak
 */
function rankPlaces(places, prefs, weather, radiusM = 5000) {
  const scored = places.map((p) => {
    const prefScore = prefs?.[p.category] ?? 0.5;
    const distScore =
      p.distance_m === undefined
        ? 0.5
        : Math.max(0, 1 - p.distance_m / Math.max(radiusM, 1));
    const notability = p.notability ?? 0;
    const ws = weatherScore(p.category, weather);

    const total =
      WEIGHTS.preference * prefScore +
      WEIGHTS.distance * distScore +
      WEIGHTS.notability * notability +
      WEIGHTS.weather * ws;

    return {
      ...p,
      score: Number(total.toFixed(4)),
      score_breakdown: {
        preference: Number((WEIGHTS.preference * prefScore).toFixed(4)),
        distance: Number((WEIGHTS.distance * distScore).toFixed(4)),
        notability: Number((WEIGHTS.notability * notability).toFixed(4)),
        weather: Number((WEIGHTS.weather * ws).toFixed(4)),
      },
      reasons: buildReasons(p, prefScore, weather, ws),
    };
  });

  return scored.sort((a, b) => b.score - a.score);
}

module.exports = { rankPlaces, weatherScore, WEIGHTS };
