/** Klien API DELIGHT TRAVEL sendiri (core-service di STB). */

const { requestJson } = require('../lib/http');
const cache = require('../lib/cache');

const base = () => (process.env.DELIGHT_BASE || 'https://sabeb.stei.fun/api').replace(/\/$/, '');
const headers = () => (process.env.DELIGHT_API_KEY ? { 'X-API-Key': process.env.DELIGHT_API_KEY } : {});

/** Detail destinasi dari OpenStreetMap lewat DELIGHT. Cache 6 jam. */
async function getPlace(placeId) {
  return cache.wrap(`delight:place:${placeId}`, 6 * 3600, async () => {
    const { data } = await requestJson('delight', `${base()}/places/${encodeURIComponent(placeId)}`, {
      headers: headers(),
      timeoutMs: 20000, // panggilan pertama bisa memicu Overpass di sisi DELIGHT
    });
    return data.place;
  });
}

/** Cuaca + saran di titik tujuan. Cache 15 menit. */
async function getContext(lat, lng) {
  const k = `${lat.toFixed(2)},${lng.toFixed(2)}`;
  return cache.wrap(`delight:context:${k}`, 900, async () => {
    const { data } = await requestJson('delight', `${base()}/context?lat=${lat}&lng=${lng}`, {
      headers: headers(),
      timeoutMs: 15000,
    });
    return data;
  });
}

module.exports = { getPlace, getContext };
