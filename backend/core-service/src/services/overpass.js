/**
 * Integrasi Overpass API (OpenStreetMap) — SUMBER DATA DESTINASI.
 *
 * Kenapa Overpass dan bukan Google Places:
 *  - Gratis, tanpa API key, tanpa billing account (Google Places butuh kartu kredit)
 *  - Data POI global, di-update komunitas terus-menerus => "continuously changing"
 *  - Boleh dipakai & diredistribusi (ODbL), cukup cantumkan atribusi
 *
 * Trade-off yang harus dijelaskan saat presentasi:
 *  - Tidak ada rating/review (diganti heuristik notability dari kelengkapan tag)
 *  - Tidak ada foto (diganti foto dari Wikimedia kalau ada tag wikidata)
 *  - Lambat (2-10 detik) dan rate-limited => WAJIB di-cache
 */

const { fetchJson } = require('../lib/http');
const { haversineMeters, snapToGrid } = require('../lib/geo');
const cache = require('../lib/cache');
const { categorize, notabilityScore } = require('./categorize');

// Mirror Overpass. Kalau yang pertama down/rate-limited, coba berikutnya.
const ENDPOINTS = (
  process.env.OVERPASS_ENDPOINTS ||
  // overpass-api.de sengaja TIDAK ada: IP STB diblokir permanen di sana (9 Des 2026).
  'https://ovp.dresel.systems/api-as/interpreter,https://ovp.dresel.systems/api/interpreter,https://overpass.kumi.systems/api/interpreter,https://overpass.private.coffee/api/interpreter'
).split(',');

const POI_TTL_SECONDS = Number(process.env.POI_CACHE_TTL || 6 * 3600); // 6 jam
const EMPTY_TTL_SECONDS = 600; // 10 menit untuk hasil kosong

/**
 * Bangun query Overpass QL untuk semua POI wisata dalam radius tertentu.
 * `nwr` = node + way + relation sekaligus. `out center tags` memberi satu titik
 * pusat untuk way/relation sehingga semuanya punya lat/lng.
 */
function buildQuery(lat, lng, radiusM) {
  const r = Math.round(radiusM);
  const around = `(around:${r},${lat},${lng})`;
  return `[out:json][timeout:25];
(
  nwr${around}["tourism"~"^(attraction|museum|gallery|artwork|viewpoint|theme_park|zoo|aquarium|camp_site|picnic_site|craft)$"];
  nwr${around}["historic"];
  nwr${around}["leisure"~"^(park|garden|nature_reserve|water_park|amusement_arcade|bowling_alley|sports_centre)$"];
  nwr${around}["natural"~"^(peak|volcano|waterfall|beach|spring|cave_entrance)$"];
  nwr${around}["amenity"~"^(restaurant|cafe|food_court|fast_food|ice_cream|bar|pub|marketplace|cinema|theatre|arts_centre|library)$"];
  nwr${around}["shop"~"^(mall|department_store|gift|craft|art|antiques|bakery)$"];
);
out center tags 400;`;
}

/** ID stabil & URL-safe dari elemen OSM: node/123 -> n123 */
function toPlaceId(el) {
  const prefix = { node: 'n', way: 'w', relation: 'r' }[el.type] || 'x';
  return `${prefix}${el.id}`;
}

/** Kebalikan toPlaceId: n123 -> { type:'node', id:123 } */
function parsePlaceId(placeId) {
  const m = /^([nwr])(\d+)$/.exec(String(placeId || ''));
  if (!m) return null;
  const type = { n: 'node', w: 'way', r: 'relation' }[m[1]];
  return { type, id: Number(m[2]) };
}

/** Ambil koordinat dari elemen Overpass (node punya lat/lon, way/relation punya center). */
function elementCoords(el) {
  if (typeof el.lat === 'number' && typeof el.lon === 'number') {
    return { lat: el.lat, lng: el.lon };
  }
  if (el.center) return { lat: el.center.lat, lng: el.center.lon };
  return null;
}

/** Nama tampilan, prioritas nama lokal Indonesia. */
function displayName(tags = {}) {
  return (
    tags['name:id'] ||
    tags.name ||
    tags['name:en'] ||
    tags.operator ||
    tags.brand ||
    null
  );
}

/** URL gambar dari tag OSM kalau tersedia (Wikimedia Commons). */
function imageUrl(tags = {}) {
  if (tags.image && /^https?:\/\//.test(tags.image)) return tags.image;
  if (tags.wikimedia_commons) {
    const file = tags.wikimedia_commons.replace(/^File:/i, '');
    return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(
      file
    )}?width=800`;
  }
  return null;
}

/** Terjemahkan satu elemen OSM -> objek domain kita. */
function toPlace(el, originLat, originLng) {
  const tags = el.tags || {};
  const name = displayName(tags);
  if (!name) return null; // POI tanpa nama tidak berguna untuk user

  const category = categorize(tags);
  if (!category) return null;

  const coords = elementCoords(el);
  if (!coords) return null;

  return {
    id: toPlaceId(el),
    name,
    category,
    lat: coords.lat,
    lng: coords.lng,
    distance_m: Math.round(
      haversineMeters(originLat, originLng, coords.lat, coords.lng)
    ),
    address: [tags['addr:street'], tags['addr:city'] || tags['addr:village']]
      .filter(Boolean)
      .join(', ') || null,
    opening_hours: tags.opening_hours || null,
    website: tags.website || tags['contact:website'] || null,
    phone: tags.phone || tags['contact:phone'] || null,
    description: tags.description || tags['description:id'] || null,
    cuisine: tags.cuisine || null,
    image_url: imageUrl(tags),
    wikidata: tags.wikidata || null,
    wikipedia: tags.wikipedia || null,
    notability: Number(notabilityScore(tags).toFixed(3)),
    osm: { type: el.type, id: el.id },
    source: 'openstreetmap',
  };
}

/**
 * Panggil Overpass dengan fallback antar mirror.
 *
 * `emptyIsSuspicious`: beberapa mirror (mis. instance regional) menjawab 200
 * tetapi tanpa elemen untuk wilayah di luar cakupannya. Untuk query "sekitar
 * titik" hasil kosong seperti itu dianggap mencurigakan, jadi mirror
 * berikutnya tetap dicoba. Kalau semua mirror sepakat kosong, barulah hasil
 * kosong diterima.
 */
async function queryOverpass(ql, { emptyIsSuspicious = false } = {}) {
  let lastErr;
  let emptyResult = null;
  for (const endpoint of ENDPOINTS) {
    try {
      const raw = await fetchJson(endpoint, {
        method: 'POST',
        body: new URLSearchParams({ data: ql }).toString(),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        timeoutMs: 30000,
        retries: 1,
      });
      const n = Array.isArray(raw?.elements) ? raw.elements.length : 0;
      if (emptyIsSuspicious && n === 0) {
        console.warn(`[overpass] ${endpoint.split('/')[2]} menjawab 0 elemen, coba mirror berikutnya`);
        emptyResult = raw;
        continue;
      }
      return raw;
    } catch (err) {
      lastErr = err;
      console.warn(`[overpass] ${endpoint.split('/')[2]} gagal: ${err.message}`);
    }
  }
  if (emptyResult) return emptyResult;
  const e = new Error(
    `Semua endpoint Overpass gagal. Terakhir: ${lastErr?.message}`
  );
  e.status = 503;
  throw e;
}

/**
 * Cari POI wisata di sekitar koordinat.
 * Hasilnya di-cache per grid koordinat supaya request berdekatan hemat.
 *
 * @returns {Promise<{places: Array, cached: boolean, stale?: boolean, fetched_at: string}>}
 */
async function findNearby({ lat, lng, radiusM = 5000 }) {
  // Cache key di-snap ke grid ~1.1 km, radius dibulatkan ke 500 m terdekat.
  const g = snapToGrid(lat, lng, 2);
  const rBucket = Math.ceil(radiusM / 500) * 500;
  const key = `overpass:v2:${g.lat},${g.lng}:r${rBucket}`;

  const result = await cache.wrap(key, POI_TTL_SECONDS, async () => {
    const raw = await queryOverpass(buildQuery(g.lat, g.lng, rBucket), {
      emptyIsSuspicious: true,
    });
    const elements = Array.isArray(raw.elements) ? raw.elements : [];
    // Simpan elemen mentah di cache (bukan hasil jadi), supaya distance_m
    // bisa dihitung ulang relatif ke posisi user yang sebenarnya.
    return { elements, fetched_at: new Date().toISOString() };
  });

  // Hasil kosong hanya disimpan 10 menit: kalau itu akibat mirror bermasalah,
  // cache tidak "teracuni" selama berhari-hari.
  if (!result.cached && result.data.elements.length === 0) {
    cache.set(key, result.data, EMPTY_TTL_SECONDS);
  }

  const places = result.data.elements
    .map((el) => toPlace(el, lat, lng))
    .filter(Boolean)
    // buang yang di luar radius sebenarnya (karena cache pakai grid+bucket)
    .filter((p) => p.distance_m <= radiusM)
    // dedupe by name+kategori (OSM sering punya node & way untuk objek sama)
    .filter((p, i, arr) => {
      const firstIdx = arr.findIndex(
        (q) => q.name === p.name && q.category === p.category
      );
      return firstIdx === i;
    });

  return {
    places,
    cached: result.cached,
    stale: result.stale || false,
    fetched_at: result.data.fetched_at,
  };
}

/** Ambil detail satu POI berdasarkan place_id (n123 / w456 / r789). */
async function getPlaceById(placeId) {
  const parsed = parsePlaceId(placeId);
  if (!parsed) {
    const e = new Error('Format place_id tidak valid (contoh: n123456)');
    e.status = 400;
    throw e;
  }

  const key = `overpass:detail:v2:${placeId}`;
  const result = await cache.wrap(key, 24 * 3600, async () => {
    const ql = `[out:json][timeout:25];
${parsed.type}(${parsed.id});
out center tags;`;
    const raw = await queryOverpass(ql);
    return { elements: raw.elements || [], fetched_at: new Date().toISOString() };
  });

  const el = result.data.elements[0];
  if (!el) {
    const e = new Error('Destinasi tidak ditemukan di OpenStreetMap');
    e.status = 404;
    throw e;
  }

  const coords = elementCoords(el);
  const place = toPlace(el, coords?.lat ?? 0, coords?.lng ?? 0);
  if (!place) {
    const e = new Error('Objek OSM ini bukan destinasi wisata');
    e.status = 404;
    throw e;
  }
  delete place.distance_m; // tidak relevan tanpa titik asal
  // tags lengkap untuk halaman detail
  place.raw_tags = el.tags || {};
  return { place, cached: result.cached };
}

module.exports = {
  findNearby,
  getPlaceById,
  toPlaceId,
  parsePlaceId,
  POI_TTL_SECONDS,
};
