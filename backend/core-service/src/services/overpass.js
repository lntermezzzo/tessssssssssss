/**
 * Integrasi Overpass API (OpenStreetMap) — SUMBER DATA DESTINASI.
 *
 * Kelengkapan tag OSM dipakai untuk memperkirakan popularitas destinasi.
 * Hasil pencarian disimpan di cache agar pembatasan permintaan Overpass
 * tidak menghambat pemuatan berulang.
 */

const { fetchJson } = require('../lib/http');
const { haversineMeters, isInServiceArea, snapToGrid } = require('../lib/geo');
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
const NEARBY_LOOKUP_TIMEOUT_MS = 32000;
const NEARBY_MIRROR_TIMEOUT_MS = 29000;
const GRID_PADDING_M = 800;
const pendingNearby = new Map();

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
out center tags qt 400;`;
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
function toPlace(el, originLat, originLng, radiusM = Infinity) {
  const tags = el.tags || {};
  const name = displayName(tags);
  if (!name) return null; // POI tanpa nama tidak berguna untuk user

  const category = categorize(tags);
  if (!category) return null;

  const coords = elementCoords(el);
  if (!coords || !Number.isFinite(coords.lat) || !Number.isFinite(coords.lng)) return null;
  const distanceM = haversineMeters(originLat, originLng, coords.lat, coords.lng);
  if (distanceM > radiusM) return null;

  return {
    id: toPlaceId(el),
    name,
    category,
    lat: coords.lat,
    lng: coords.lng,
    distance_m: Math.round(distanceM),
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
  let emptyCount = 0;
  const deadline = Date.now() + NEARBY_LOOKUP_TIMEOUT_MS;
  for (const endpoint of ENDPOINTS) {
    const remaining = deadline - Date.now();
    if (emptyIsSuspicious && remaining <= 0) break;
    try {
      const raw = await fetchJson(endpoint, {
        method: 'POST',
        body: new URLSearchParams({ data: ql }).toString(),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        timeoutMs: emptyIsSuspicious ? Math.min(NEARBY_MIRROR_TIMEOUT_MS, remaining) : 30000,
        retries: emptyIsSuspicious ? 0 : 1,
      });
      if (!Array.isArray(raw?.elements)) throw new Error('Respons Overpass tidak memuat daftar elemen.');
      if (emptyIsSuspicious && /runtime error|timed?\s*out|out of memory/i.test(raw.remark || '')) {
        throw new Error('Overpass gagal menyelesaikan pencarian.');
      }
      if (emptyIsSuspicious && !raw.elements.length) {
        console.warn(`[overpass] ${endpoint.split('/')[2]} menjawab 0 elemen, coba mirror berikutnya`);
        emptyResult = raw;
        emptyCount += 1;
        continue;
      }
      return raw;
    } catch (err) {
      lastErr = err;
      console.warn(`[overpass] ${endpoint.split('/')[2]} gagal: ${err.message}`);
    }
  }
  if (emptyResult && emptyCount === ENDPOINTS.length) return emptyResult;
  const e = new Error(
    `Pencarian Overpass belum berhasil: ${lastErr?.message || 'batas waktu pencarian habis'}`
  );
  e.status = 503;
  throw e;
}

/**
 * Gabungkan panggilan yang meminta grid dan radius yang sama. Jika cache lama
 * masih punya destinasi, kembalikan segera sambil memperbaruinya di latar.
 */
async function loadNearby(key, query) {
  const fresh = cache.get(key);
  if (fresh) return { data: fresh, cached: true, stale: false };

  const stale = cache.get(key, { allowExpired: true });
  let pending = pendingNearby.get(key);
  if (!pending) {
    pending = queryOverpass(query, { emptyIsSuspicious: true }).then(raw => {
      const data = { elements: raw.elements, fetched_at: new Date().toISOString() };
      cache.set(key, data, data.elements.length ? POI_TTL_SECONDS : EMPTY_TTL_SECONDS);
      return data;
    }).finally(() => pendingNearby.delete(key));
    pendingNearby.set(key, pending);
  }
  if (stale?.elements.length) {
    pending.catch(() => {}); // Respons sudah dikirim dan kegagalan sumber dicatat oleh queryOverpass.
    return { data: stale, cached: true, stale: true };
  }
  return { data: await pending, cached: false, stale: false };
}

/**
 * Cari POI wisata di sekitar koordinat.
 * Hasilnya di-cache per grid koordinat supaya request berdekatan hemat.
 *
 * @returns {Promise<{places: Array, cached: boolean, stale?: boolean, fetched_at: string}>}
 */
async function findNearbyLive({ lat, lng, radiusM = 5000 }) {
  // Cache key di-snap ke grid ~1.1 km, radius dibulatkan ke 500 m terdekat.
  const g = snapToGrid(lat, lng, 2);
  const rBucket = Math.ceil(radiusM / 500) * 500;
  const key = `overpass:v3:${g.lat},${g.lng}:r${rBucket}`;

  // Jangkauan kueri mencakup pergeseran dari titik asal ke pusat grid.
  const result = await loadNearby(key, buildQuery(g.lat, g.lng, rBucket + GRID_PADDING_M));

  const places = [];
  const seen = new Set();
  for (const element of result.data.elements) {
    const place = toPlace(element, lat, lng, radiusM);
    if (!place || !isInServiceArea(place.lat, place.lng)) continue;
    const identity = JSON.stringify([place.name, place.category]);
    if (seen.has(identity)) continue;
    seen.add(identity);
    places.push(place);
  }

  return {
    places,
    cached: result.cached,
    stale: result.stale || false,
    fetched_at: result.data.fetched_at,
  };
}

/** Ambil detail satu POI berdasarkan place_id (n123 / w456 / r789). */
async function getPlaceByIdLive(placeId) {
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


// ---------------------------------------------------------------------------
// Jalur snapshot OSM (scripts/sync-osm.js → osmSnapshot.js).
// Dicoba lebih dulu; Overpass live (findNearbyLive/getPlaceByIdLive) hanya
// cadangan bila snapshot belum ada atau titik di luar cakupannya.
// ---------------------------------------------------------------------------
const snapshot = require('./osmSnapshot');

async function findNearby(args) {
  const { lat, lng, radiusM = 5000 } = args;
  const raw = snapshot.queryElements(lat, lng, radiusM);
  if (!raw) return findNearbyLive(args);

  const seenEl = new Set();
  const seenName = new Set();
  const places = [];
  for (const el of raw) {
    const k = `${el.type}/${el.id}`;
    if (seenEl.has(k)) continue;
    seenEl.add(k);
    const p = toPlace(el, lat, lng, radiusM);
    if (!p) continue;
    // OSM sering punya node & way untuk objek yang sama: satu per nama+kategori
    const nameKey = `${p.name}|${p.category}`;
    if (seenName.has(nameKey)) continue;
    seenName.add(nameKey);
    places.push(p);
  }
  places.sort((a, b) => a.distance_m - b.distance_m);

  const info = snapshot.info();
  return {
    places,
    cached: true,
    stale: Boolean(info.stale),
    fetched_at: info.synced_at || new Date().toISOString(),
    source: 'osm_snapshot',
  };
}

async function getPlaceById(placeId) {
  const el = snapshot.getElement(placeId);
  if (el) {
    const coords = elementCoords(el);
    const place = toPlace(el, coords?.lat ?? 0, coords?.lng ?? 0);
    if (place) {
      delete place.distance_m;
      place.raw_tags = el.tags || {};
      return { place, cached: true };
    }
  }
  return getPlaceByIdLive(placeId);
}

module.exports = {
  findNearby,
  getPlaceById,
  parsePlaceId,
};
