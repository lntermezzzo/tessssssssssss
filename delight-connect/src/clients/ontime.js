/**
 * Klien API OnTime (kelompok k01-Duo trio, https://duotrio.stei.fun/api).
 *
 * Yang dipakai:
 *  - POST /predict      jam berangkat terbaik menuju target tiba (13 slot, latestSafe, fastest)
 *  - GET  /conditions   laporan macet/banjir di sekitar titik (radius ~1 km)
 *
 * Autentikasi, urutan prioritas:
 *  1. ONTIME_API_KEY  -> header X-API-Key (key kelompok mitra, min. 32 karakter)
 *  2. ONTIME_EMAIL + ONTIME_PASSWORD -> login ke /auth/login, token Bearer 24 jam
 *     disimpan di memori dan diperbarui otomatis
 */

const { requestJson, UpstreamError } = require('../lib/http');
const cache = require('../lib/cache');

const base = () => (process.env.ONTIME_BASE || 'https://duotrio.stei.fun/api').replace(/\/$/, '');

let tokenCache = { token: null, expiresAt: 0 };

async function authHeaders() {
  if (process.env.ONTIME_API_KEY) return { 'X-API-Key': process.env.ONTIME_API_KEY };
  const email = process.env.ONTIME_EMAIL;
  const password = process.env.ONTIME_PASSWORD;
  if (!email || !password) {
    throw new UpstreamError('ontime', 'ONTIME_API_KEY (atau ONTIME_EMAIL/ONTIME_PASSWORD) belum diisi di .env', {
      kind: 'not_configured',
    });
  }
  if (tokenCache.token && tokenCache.expiresAt > Date.now() + 60_000) {
    return { Authorization: `Bearer ${tokenCache.token}` };
  }
  const { data } = await requestJson('ontime', `${base()}/auth/login`, {
    method: 'POST',
    body: { email, password },
    retries: 0,
  });
  tokenCache = { token: data.token, expiresAt: Date.now() + (Number(data.expiresIn) || 86400) * 1000 };
  return { Authorization: `Bearer ${data.token}` };
}

/**
 * @param {{origin:{lat,lng}, destination:{lat,lng}, vehicle:'motorcycle'|'car', targetArrival:string}} p
 */
async function predict({ origin, destination, vehicle, targetArrival }) {
  const headers = await authHeaders();
  const k = `ontime:predict:${origin.lat.toFixed(3)},${origin.lng.toFixed(3)}>${destination.lat.toFixed(3)},${destination.lng.toFixed(3)}:${vehicle}:${targetArrival}`;
  return cache.wrap(k, 300, async () => {
    const { data } = await requestJson('ontime', `${base()}/predict`, {
      method: 'POST',
      headers,
      body: {
        origin: [origin.lat, origin.lng],
        destination: [destination.lat, destination.lng],
        vehicle,
        targetArrival,
      },
      timeoutMs: 10000,
    });
    return data;
  });
}

async function conditions(lat, lng) {
  const headers = await authHeaders();
  return cache.wrap(`ontime:conditions:${lat.toFixed(3)},${lng.toFixed(3)}`, 120, async () => {
    const { data } = await requestJson('ontime', `${base()}/conditions?lat=${lat}&lon=${lng}`, { headers });
    return data;
  });
}

function _resetToken() {
  tokenCache = { token: null, expiresAt: 0 };
}

module.exports = { predict, conditions, _resetToken };
