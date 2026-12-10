/**
 * Integrasi Nominatim (OpenStreetMap) — GEOCODING.
 *
 * Dipakai untuk:
 *  - reverse geocoding: lat/lng dari GPS HP -> nama wilayah ("Coblong, Kota Bandung")
 *  - forward geocoding: user ketik nama kota -> koordinat (fallback kalau GPS mati)
 *
 * Aturan pemakaian Nominatim (WAJIB dipatuhi, kalau tidak IP diblokir):
 *  - Maksimum 1 request/detik
 *  - User-Agent harus identifiable (lihat lib/http.js)
 *  - Hasil WAJIB di-cache (nama wilayah hampir tidak pernah berubah -> TTL 30 hari)
 */

const { fetchJson } = require('../lib/http');
const { snapToGrid } = require('../lib/geo');
const cache = require('../lib/cache');

const BASE = process.env.NOMINATIM_BASE || 'https://nominatim.openstreetmap.org';
const GEO_TTL_SECONDS = Number(process.env.GEO_CACHE_TTL || 30 * 24 * 3600);

// Antrian sederhana untuk menegakkan batas 1 req/detik.
let lastCallAt = 0;
async function throttle() {
  const wait = 1100 - (Date.now() - lastCallAt);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastCallAt = Date.now();
}

/** Ringkas respons Nominatim jadi bentuk yang dipakai aplikasi. */
function toLocation(raw) {
  const a = raw.address || {};
  const locality =
    a.village || a.suburb || a.town || a.city_district || a.neighbourhood || null;
  const city = a.city || a.town || a.county || a.municipality || null;
  return {
    display_name: raw.display_name || null,
    label: [locality, city].filter(Boolean).join(', ') || city || a.state || null,
    locality,
    city,
    state: a.state || null,
    country: a.country || null,
    country_code: (a.country_code || '').toUpperCase() || null,
    postcode: a.postcode || null,
    lat: raw.lat ? Number(raw.lat) : null,
    lng: raw.lon ? Number(raw.lon) : null,
    source: 'nominatim-openstreetmap',
  };
}

/** lat/lng -> nama wilayah. */
async function reverse(lat, lng) {
  // Snap ke ~110 m: cukup presisi untuk nama kelurahan, tapi cache tetap efektif.
  const g = snapToGrid(lat, lng, 3);
  const key = `nominatim:rev:${g.lat},${g.lng}`;

  const result = await cache.wrap(key, GEO_TTL_SECONDS, async () => {
    await throttle();
    const url =
      `${BASE}/reverse?lat=${g.lat}&lon=${g.lng}` +
      `&format=jsonv2&zoom=14&addressdetails=1&accept-language=id`;
    const raw = await fetchJson(url, { timeoutMs: 15000, retries: 1 });
    if (raw.error) {
      const e = new Error(`Nominatim: ${raw.error}`);
      e.status = 404;
      throw e;
    }
    return toLocation(raw);
  });

  return { location: result.data, cached: result.cached };
}

/** Nama tempat -> koordinat (fallback kalau izin lokasi ditolak user). */
async function search(query, limit = 5) {
  const q = String(query || '').trim();
  if (q.length < 3) {
    const e = new Error('Query pencarian minimal 3 karakter');
    e.status = 400;
    throw e;
  }
  const key = `nominatim:search:${q.toLowerCase()}:${limit}`;

  const result = await cache.wrap(key, GEO_TTL_SECONDS, async () => {
    await throttle();
    const url =
      `${BASE}/search?q=${encodeURIComponent(q)}` +
      `&format=jsonv2&limit=${limit}&addressdetails=1&accept-language=id`;
    const raw = await fetchJson(url, { timeoutMs: 15000, retries: 1 });
    return (Array.isArray(raw) ? raw : []).map(toLocation);
  });

  return { results: result.data, cached: result.cached };
}

module.exports = { reverse, search };
