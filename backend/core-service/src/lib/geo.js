/** Utilitas geospasial. */

const EARTH_RADIUS_M = 6371000;

/** Jarak haversine dalam meter antara dua koordinat. */
function haversineMeters(lat1, lng1, lat2, lng2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(a));
}

/**
 * Snap koordinat ke grid supaya cache bisa di-share antar request yang berdekatan.
 * precision 2 => ~1.1 km grid. Untuk radius 5 km ini aman.
 */
function snapToGrid(lat, lng, precision = 2) {
  const f = Math.pow(10, precision);
  return {
    lat: Math.round(lat * f) / f,
    lng: Math.round(lng * f) / f,
  };
}

/** Validasi koordinat; throw kalau tidak valid. */
function assertCoords(lat, lng) {
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || la < -90 || la > 90) {
    const e = new Error('Parameter lat tidak valid (harus -90..90)');
    e.status = 400;
    throw e;
  }
  if (!Number.isFinite(ln) || ln < -180 || ln > 180) {
    const e = new Error('Parameter lng tidak valid (harus -180..180)');
    e.status = 400;
    throw e;
  }
  return { lat: la, lng: ln };
}

/**
 * Area layanan: Kota Bandung + Kabupaten Bandung (perkiraan kotak batas, bukan poligon
 * administratif, jadi sebagian tepi wilayah tetangga seperti Cimahi ikut masuk).
 * Bisa diubah lewat env SERVICE_AREA_BBOX="minLat,minLng,maxLat,maxLng", atau dimatikan
 * dengan SERVICE_AREA_ENABLED=false.
 */
const DEFAULT_BBOX = [-7.35, 107.3, -6.78, 107.95];

function serviceArea() {
  const enabled = String(process.env.SERVICE_AREA_ENABLED ?? 'true').toLowerCase() !== 'false';
  let bbox = DEFAULT_BBOX;
  const raw = process.env.SERVICE_AREA_BBOX;
  if (raw) {
    const parts = raw.split(',').map(Number);
    if (parts.length === 4 && parts.every(Number.isFinite)) bbox = parts;
  }
  return { enabled, bbox, name: 'Kota dan Kabupaten Bandung' };
}

function isInServiceArea(lat, lng) {
  const { enabled, bbox } = serviceArea();
  if (!enabled) return true;
  const [minLat, minLng, maxLat, maxLng] = bbox;
  return lat >= minLat && lat <= maxLat && lng >= minLng && lng <= maxLng;
}

/** Validasi koordinat + pastikan berada di area layanan (HTTP 422 kalau di luar). */
function assertInServiceArea(lat, lng) {
  const c = assertCoords(lat, lng);
  if (!isInServiceArea(c.lat, c.lng)) {
    const e = new Error('DELIGHT TRAVEL saat ini hanya melayani Kota dan Kabupaten Bandung. Lokasimu berada di luar area layanan.');
    e.status = 422;
    e.code = 'out_of_service_area';
    throw e;
  }
  return c;
}

module.exports = { haversineMeters, snapToGrid, assertCoords, assertInServiceArea, isInServiceArea, serviceArea, EARTH_RADIUS_M };
