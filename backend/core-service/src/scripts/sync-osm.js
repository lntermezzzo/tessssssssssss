#!/usr/bin/env node
/**
 * Sinkronisasi snapshot OpenStreetMap untuk area layanan (Kota + Kab. Bandung).
 *
 * Kenapa: Overpass publik sering 429 / XML error / timeout, sehingga
 * /places/nearby gagal kalau setiap request memanggil Overpass langsung.
 * Script ini mengambil SEMUA POI wisata di area layanan per petak (tile),
 * pelan-pelan dan dengan fallback mirror, lalu menyimpannya ke satu file JSON.
 * Server membaca file itu (src/services/osmSnapshot.js), jadi request pengguna
 * tidak lagi bergantung pada Overpass. Data tetap 100% dari OSM, bukan input manual.
 *
 * Tanpa dependensi (Node 18+, memakai fetch bawaan).
 *
 * Pemakaian:
 *   node scripts/sync-osm.js [path-output]
 *
 * Variabel lingkungan (semua opsional):
 *   OSM_SNAPSHOT_PATH    path output (bawaan ./data/osm-bandung.json)
 *   SYNC_BBOX            "selatan,barat,utara,timur" (bawaan kotak Kota+Kab. Bandung)
 *   SYNC_OVERPASS_ENDPOINTS  daftar mirror dipisah koma (bawaan: mail.ru, dresel, kumi, private.coffee, overpass-api.de)
 *   OVERPASS_USER_AGENT  User-Agent teridentifikasi
 *   SYNC_TILE_DEG        ukuran petak awal dalam derajat (bawaan 0.1 ≈ 11 km)
 *   SYNC_PAUSE_MS        jeda antar-request (bawaan 4000)
 *   SYNC_MIN_ELEMENTS    jumlah minimum agar snapshot lama boleh ditimpa (bawaan 500)
 */

'use strict';

const fs = require('fs');
const path = require('path');

const OUT_PATH = path.resolve(
  process.argv[2] || process.env.OSM_SNAPSHOT_PATH || './data/osm-bandung.json'
);

// Samakan dengan kotak di isInServiceArea (src/lib/geo.js) bila berbeda.
const BBOX = (process.env.SYNC_BBOX || '-7.35,107.25,-6.78,107.95')
  .split(',')
  .map(Number);

const DEFAULT_ENDPOINTS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://ovp.dresel.systems/api-as/interpreter',
  'https://ovp.dresel.systems/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  // Di STB ini diblokir; tetap dicantumkan untuk menjalankan script dari laptop.
  'https://overpass-api.de/api/interpreter',
];
// Sengaja TIDAK memakai OVERPASS_ENDPOINTS (daftar jalur live); sync punya daftar sendiri.
const ENDPOINTS = (process.env.SYNC_OVERPASS_ENDPOINTS
  ? process.env.SYNC_OVERPASS_ENDPOINTS.split(',')
  : DEFAULT_ENDPOINTS
)
  .map((s) => s.trim())
  .filter(Boolean);

const USER_AGENT =
  process.env.OVERPASS_USER_AGENT ||
  'DelightTravel-ITB-II3160/3.2 (sync snapshot OSM; tugas kuliah)';
const TILE_DEG = Number(process.env.SYNC_TILE_DEG || 0.1);
const MIN_TILE_DEG = TILE_DEG / 8;
const PAUSE_MS = Number(process.env.SYNC_PAUSE_MS || 4000);
const MIN_ELEMENTS = Number(process.env.SYNC_MIN_ELEMENTS || 500);
const REQUEST_TIMEOUT_MS = 100000;
const MAX_ROUNDS_PER_TILE = 3;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString(), ...a);

/** Filter tag sama persis dengan buildQuery() di overpass.js, tetapi pakai bbox. */
function buildBboxQuery([s, w, n, e]) {
  const b = `(${s},${w},${n},${e})`;
  return `[out:json][timeout:90][maxsize:268435456];
(
  nwr${b}["tourism"~"^(attraction|museum|gallery|artwork|viewpoint|theme_park|zoo|aquarium|camp_site|picnic_site|craft)$"];
  nwr${b}["historic"];
  nwr${b}["leisure"~"^(park|garden|nature_reserve|water_park|amusement_arcade|bowling_alley|sports_centre)$"];
  nwr${b}["natural"~"^(peak|volcano|waterfall|beach|spring|cave_entrance)$"];
  nwr${b}["amenity"~"^(restaurant|cafe|food_court|fast_food|ice_cream|bar|pub|marketplace|cinema|theatre|arts_centre|library)$"];
  nwr${b}["shop"~"^(mall|department_store|gift|craft|art|antiques|bakery)$"];
);
out center tags qt;`;
}

// ---- status mirror: mirror yang 429/rusak diistirahatkan sementara ----
const cooldownUntil = new Map();
const hostOf = (u) => new URL(u).host + new URL(u).pathname.replace(/\/interpreter$/, '');
function rest(url, ms, why) {
  cooldownUntil.set(url, Date.now() + ms);
  log(`  [mirror] ${hostOf(url)} diistirahatkan ${Math.round(ms / 1000)} dtk (${why})`);
}
const available = () => ENDPOINTS.filter((u) => (cooldownUntil.get(u) || 0) <= Date.now());

class OverpassError extends Error {
  constructor(message, { cooldownMs = 60000, tooBig = false, splitNow = false } = {}) {
    super(message);
    this.cooldownMs = cooldownMs;
    this.tooBig = tooBig || splitNow;
    // splitNow: mirror sehat, query-nya yang terlalu berat → langsung pecah petak.
    this.splitNow = splitNow;
  }
}

/** Satu permintaan ke satu mirror. Melempar OverpassError kalau hasilnya tidak bisa dipercaya. */
async function callMirror(url, query) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
  let res;
  let text;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        'User-Agent': USER_AGENT,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: 'data=' + encodeURIComponent(query),
      signal: ctrl.signal,
    });
    text = await res.text();
  } catch (err) {
    throw new OverpassError(`jaringan/timeout: ${err.name === 'AbortError' ? 'timeout' : err.message}`, {
      cooldownMs: 90000,
      tooBig: err.name === 'AbortError',
    });
  } finally {
    clearTimeout(timer);
  }

  if (res.status === 429) {
    const ra = Number(res.headers.get('retry-after'));
    throw new OverpassError('429 rate limit', { cooldownMs: (ra > 0 ? ra : 180) * 1000 });
  }
  if (res.status === 504 || /timeout|too busy|at capacity/i.test(text.slice(0, 600))) {
    throw new OverpassError(`HTTP ${res.status} server sibuk/timeout`, { cooldownMs: 120000, tooBig: true });
  }
  if (!res.ok) {
    throw new OverpassError(`HTTP ${res.status}: ${text.slice(0, 120).replace(/\s+/g, ' ')}`, {
      cooldownMs: res.status === 403 || res.status === 406 ? 3600000 : 120000,
    });
  }
  const trimmed = text.trimStart();
  if (!trimmed.startsWith('{')) {
    // kumi / private.coffee kadang membalas 200 berisi halaman XML/HTML error
    throw new OverpassError(`bukan JSON: ${trimmed.slice(0, 80).replace(/\s+/g, ' ')}`, { cooldownMs: 300000 });
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new OverpassError('JSON rusak/terpotong', { cooldownMs: 0, splitNow: true });
  }
  if (!Array.isArray(data.elements)) throw new OverpassError('tidak ada field elements', { cooldownMs: 300000 });
  // Overpass bisa membalas 200 + remark "runtime error" dengan data SEBAGIAN. Jangan dipercaya.
  if (data.remark && /runtime error|timed out|out of memory|query run out/i.test(data.remark)) {
    throw new OverpassError(`remark: ${data.remark.slice(0, 120)}`, { cooldownMs: 0, splitNow: true });
  }
  return data;
}

/** Coba semua mirror yang tidak sedang diistirahatkan untuk satu petak. */
async function fetchTile(bbox) {
  const query = buildBboxQuery(bbox);
  let tooBig = false;
  const errors = [];
  for (const url of available()) {
    try {
      const data = await callMirror(url, query);
      return { ok: true, data, url };
    } catch (err) {
      errors.push(`${hostOf(url)}: ${err.message}`);
      if (err.tooBig) tooBig = true;
      if (err.splitNow) return { ok: false, tooBig: true, errors };
      if (err.cooldownMs > 0) rest(url, err.cooldownMs, err.message);
      await sleep(PAUSE_MS);
    }
  }
  return { ok: false, tooBig, errors };
}

function coordsOf(el) {
  if (typeof el.lat === 'number') return [el.lat, el.lon];
  if (el.center) return [el.center.lat, el.center.lon];
  return null;
}
const inBox = ([lat, lng], [s, w, n, e]) => lat >= s && lat <= n && lng >= w && lng <= e;
const hasName = (t = {}) => Boolean(t['name:id'] || t.name || t['name:en'] || t.operator || t.brand);

/** Ringkas elemen: hanya yang dibutuhkan toPlace() di overpass.js. */
function slim(el) {
  const out = { type: el.type, id: el.id, tags: el.tags || {} };
  if (typeof el.lat === 'number') {
    out.lat = el.lat;
    out.lon = el.lon;
  } else if (el.center) {
    out.center = { lat: el.center.lat, lon: el.center.lon };
  }
  return out;
}

function splitBox([s, w, n, e]) {
  const mLat = (s + n) / 2;
  const mLng = (w + e) / 2;
  return [
    [s, w, mLat, mLng],
    [s, mLng, mLat, e],
    [mLat, w, n, mLng],
    [mLat, mLng, n, e],
  ].map((b) => b.map((v) => Number(v.toFixed(6))));
}

function initialTiles([s, w, n, e]) {
  const tiles = [];
  for (let lat = s; lat < n - 1e-9; lat += TILE_DEG) {
    for (let lng = w; lng < e - 1e-9; lng += TILE_DEG) {
      tiles.push([lat, lng, Math.min(lat + TILE_DEG, n), Math.min(lng + TILE_DEG, e)].map((v) => Number(v.toFixed(6))));
    }
  }
  return tiles;
}

function readPrevious() {
  try {
    return JSON.parse(fs.readFileSync(OUT_PATH, 'utf8'));
  } catch {
    return null;
  }
}

async function main() {
  if (BBOX.length !== 4 || BBOX.some((v) => !Number.isFinite(v))) {
    throw new Error('SYNC_BBOX tidak valid, format: selatan,barat,utara,timur');
  }
  const started = Date.now();
  log(`Sync OSM → ${OUT_PATH}`);
  log(`bbox ${BBOX.join(',')}, petak ${TILE_DEG}°, ${ENDPOINTS.length} mirror`);

  const queue = initialTiles(BBOX).map((b) => ({ bbox: b, rounds: 0 }));
  const byKey = new Map();
  const failed = [];
  const usedMirrors = new Set();
  let osmBase = null;
  let done = 0;

  while (queue.length) {
    const job = queue.shift();
    if (!available().length) {
      const wait = Math.max(5000, Math.min(...ENDPOINTS.map((u) => cooldownUntil.get(u) || 0)) - Date.now());
      log(`  semua mirror istirahat, tunggu ${Math.round(wait / 1000)} dtk`);
      await sleep(wait);
    }
    const r = await fetchTile(job.bbox);
    if (r.ok) {
      done += 1;
      usedMirrors.add(hostOf(r.url));
      osmBase = r.data.osm3s?.timestamp_osm_base || osmBase;
      let kept = 0;
      for (const el of r.data.elements) {
        if (!hasName(el.tags)) continue;
        const c = coordsOf(el);
        if (!c) continue;
        byKey.set(`${el.type}/${el.id}`, slim(el));
        kept += 1;
      }
      log(`OK  petak ${job.bbox.join(',')}  ${r.data.elements.length} elemen (${kept} bernama) via ${hostOf(r.url)}  | sisa ${queue.length}, total ${byKey.size}`);
      await sleep(PAUSE_MS);
      continue;
    }

    const size = job.bbox[2] - job.bbox[0];
    if (r.tooBig && size / 2 >= MIN_TILE_DEG - 1e-9) {
      log(`SPLIT petak ${job.bbox.join(',')} (terlalu berat)`);
      queue.unshift(...splitBox(job.bbox).map((b) => ({ bbox: b, rounds: 0 })));
    } else if (job.rounds + 1 < MAX_ROUNDS_PER_TILE) {
      log(`ULANG nanti petak ${job.bbox.join(',')}: ${r.errors.join(' | ')}`);
      queue.push({ bbox: job.bbox, rounds: job.rounds + 1 });
    } else {
      log(`GAGAL petak ${job.bbox.join(',')}: ${r.errors.join(' | ')}`);
      failed.push(job.bbox);
    }
  }

  // Petak yang gagal: pakai isi snapshot lama untuk petak itu supaya tidak bolong.
  const prev = readPrevious();
  let reused = 0;
  if (failed.length && prev && Array.isArray(prev.elements)) {
    for (const el of prev.elements) {
      const c = coordsOf(el);
      if (c && failed.some((b) => inBox(c, b)) && !byKey.has(`${el.type}/${el.id}`)) {
        byKey.set(`${el.type}/${el.id}`, el);
        reused += 1;
      }
    }
  }

  const elements = [...byKey.values()];
  const prevCount = prev?.elements?.length || 0;
  if (elements.length < MIN_ELEMENTS && prevCount > elements.length) {
    log(`BATAL: hanya ${elements.length} elemen (< ${MIN_ELEMENTS}); snapshot lama (${prevCount}) dipertahankan.`);
    process.exitCode = 2;
    return;
  }

  const snapshot = {
    meta: {
      generator: 'delighttravel sync-osm.js',
      synced_at: new Date().toISOString(),
      osm_base: osmBase,
      bbox: BBOX,
      count: elements.length,
      tiles_ok: done,
      tiles_failed: failed,
      reused_from_previous: reused,
      mirrors: [...usedMirrors],
      duration_s: Math.round((Date.now() - started) / 1000),
      attribution: '© OpenStreetMap contributors, ODbL 1.0',
    },
    elements,
  };

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  const tmp = `${OUT_PATH}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(snapshot));
  fs.renameSync(tmp, OUT_PATH); // atomik: server tidak pernah membaca file setengah jadi
  const mb = (fs.statSync(OUT_PATH).size / 1e6).toFixed(1);
  log(`SELESAI: ${elements.length} elemen, ${mb} MB, ${done} petak OK, ${failed.length} gagal` +
    (reused ? `, ${reused} elemen diambil dari snapshot lama` : '') +
    `, ${snapshot.meta.duration_s} dtk`);
  if (failed.length) process.exitCode = 1;
}

if (require.main === module) {
  main().catch((err) => {
    console.error('Sync gagal:', err);
    process.exit(3);
  });
}

module.exports = { buildBboxQuery, splitBox, initialTiles, callMirror, slim };
