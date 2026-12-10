/**
 * Klien API Bis.In (kelompok k01-BisIn, https://bisin.stei.fun).
 *
 * Yang dipakai:
 *  - GET /api/collections/stops/records        halte + koordinat (publik)
 *  - GET /api/collections/route_stops/records  halte -> rute (publik)
 *  - GET /api/collections/routes/records       kode, nama, warna rute (publik)
 *  - GET /api/bisin/arrivals?stop_id=          bus yang akan tiba + okupansi
 *                                              (butuh X-API-Key kelompok mitra)
 */

const { requestJson, UpstreamError } = require('../lib/http');
const cache = require('../lib/cache');

const base = () => (process.env.BISIN_BASE || 'https://bisin.stei.fun').replace(/\/$/, '');

/** Data referensi berubah jarang: cache 1 jam. */
async function getNetwork() {
  return cache.wrap('bisin:network', 3600, async () => {
    const [stops, routeStops, routes] = await Promise.all([
      requestJson('bisin', `${base()}/api/collections/stops/records?perPage=500`),
      requestJson('bisin', `${base()}/api/collections/route_stops/records?perPage=500`),
      requestJson('bisin', `${base()}/api/collections/routes/records?perPage=100`),
    ]);
    const routeById = Object.fromEntries(
      (routes.data.items || []).map((r) => [r.id, { id: r.id, code: r.code, name: r.name, color: r.color, wilayah: r.wilayah }])
    );
    const routesOfStop = {};
    for (const rs of routeStops.data.items || []) {
      (routesOfStop[rs.stop] ||= []).push({ route_id: rs.route, sequence: rs.sequence });
    }
    return {
      stops: (stops.data.items || [])
        .filter((s) => Number.isFinite(s.latitude) && Number.isFinite(s.longitude))
        .map((s) => ({
          id: s.id,
          name: s.name,
          lat: s.latitude,
          lng: s.longitude,
          routes: (routesOfStop[s.id] || []).map((x) => routeById[x.route_id]).filter(Boolean),
        })),
      routes: Object.values(routeById),
    };
  });
}

/** Bus yang akan tiba di halte. ETA berubah cepat: cache 30 detik. */
async function getArrivals(stopId) {
  const key = process.env.BISIN_API_KEY;
  if (!key) {
    throw new UpstreamError('bisin', 'BISIN_API_KEY belum diisi di .env', { kind: 'not_configured' });
  }
  return cache.wrap(`bisin:arrivals:${stopId}`, 30, async () => {
    const { data } = await requestJson('bisin', `${base()}/api/bisin/arrivals?stop_id=${encodeURIComponent(stopId)}`, {
      headers: { 'X-API-Key': key },
    });
    return data;
  });
}

module.exports = { getNetwork, getArrivals };
