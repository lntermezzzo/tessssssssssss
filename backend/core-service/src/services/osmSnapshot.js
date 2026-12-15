/**
 * Snapshot OpenStreetMap lokal untuk /places/nearby dan /places/{id}.
 *
 * File dibuat oleh scripts/sync-osm.js (sinkronisasi otomatis dari Overpass,
 * dijadwalkan lewat cron). Server hanya membaca file ini, sehingga request
 * pengguna dan kelompok lain tidak lagi menunggu Overpass publik.
 *
 * - Tanpa dependensi dan tanpa perubahan skema database.
 * - File dimuat ulang otomatis bila berubah (cek mtime paling sering tiap 60 dtk),
 *   jadi sync terjadwal tidak butuh restart container.
 * - Elemen disimpan dalam bentuk mentah Overpass, lalu diterjemahkan oleh
 *   toPlace() yang sama dengan jalur live, sehingga bentuk respons tidak berubah.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const SNAPSHOT_PATH = path.resolve(
  process.env.OSM_SNAPSHOT_PATH || path.join(process.cwd(), 'data', 'osm-bandung.json')
);
const CHECK_EVERY_MS = 60 * 1000;
const CELL = 0.01; // ≈ 1,1 km, sama dengan grid cache yang lain
const STALE_AFTER_HOURS = Number(process.env.OSM_SNAPSHOT_STALE_HOURS || 72);

let state = null; // { meta, byId: Map, grid: Map, mtimeMs }
let lastCheck = 0;
let lastError = null;

const cellKey = (lat, lng) => `${Math.floor(lat / CELL)}:${Math.floor(lng / CELL)}`;

function coordsOf(el) {
  if (typeof el.lat === 'number') return { lat: el.lat, lng: el.lon };
  if (el.center) return { lat: el.center.lat, lng: el.center.lon };
  return null;
}

function load(mtimeMs) {
  const raw = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, 'utf8'));
  if (!raw || !Array.isArray(raw.elements)) throw new Error('format snapshot tidak dikenal');
  const byId = new Map();
  const grid = new Map();
  for (const el of raw.elements) {
    const c = coordsOf(el);
    if (!c) continue;
    const prefix = { node: 'n', way: 'w', relation: 'r' }[el.type];
    if (!prefix) continue;
    byId.set(`${prefix}${el.id}`, el);
    const k = cellKey(c.lat, c.lng);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(el);
  }
  state = { meta: raw.meta || {}, byId, grid, mtimeMs };
  lastError = null;
  console.log(
    `[snapshot] dimuat ${byId.size} elemen, synced_at ${state.meta.synced_at || '?'} dari ${SNAPSHOT_PATH}`
  );
}

/** Muat / muat ulang bila file berubah. Tidak pernah melempar error. */
function refresh() {
  const now = Date.now();
  if (state && now - lastCheck < CHECK_EVERY_MS) return;
  lastCheck = now;
  try {
    const { mtimeMs } = fs.statSync(SNAPSHOT_PATH);
    if (!state || state.mtimeMs !== mtimeMs) load(mtimeMs);
  } catch (err) {
    // Snapshot lama (kalau ada) tetap dipakai; jalur live jadi cadangan.
    if (!lastError || lastError !== err.message) {
      console.warn(`[snapshot] tidak bisa dimuat: ${err.message}`);
    }
    lastError = err.message;
  }
}

function inBbox(lat, lng) {
  const b = state?.meta?.bbox;
  if (!Array.isArray(b) || b.length !== 4) return true;
  const [s, w, n, e] = b;
  return lat >= s && lat <= n && lng >= w && lng <= e;
}

function ageHours() {
  const t = Date.parse(state?.meta?.synced_at || '');
  return Number.isFinite(t) ? (Date.now() - t) / 3600000 : null;
}

/** Metadata ringkas untuk field `meta` respons dan /health. */
function info() {
  refresh();
  if (!state) return { available: false, path: SNAPSHOT_PATH, error: lastError };
  const age = ageHours();
  return {
    available: true,
    count: state.byId.size,
    synced_at: state.meta.synced_at || null,
    osm_base: state.meta.osm_base || null,
    age_hours: age === null ? null : Number(age.toFixed(1)),
    stale: age !== null && age > STALE_AFTER_HOURS,
    bbox: state.meta.bbox || null,
  };
}

/**
 * Elemen mentah Overpass dalam kotak sekitar titik (lat, lng) dengan radius radiusM.
 * Mengembalikan null bila snapshot belum ada atau titik di luar cakupan snapshot,
 * supaya pemanggil bisa jatuh ke jalur Overpass live.
 * Penyaringan jarak persis tetap dilakukan toPlace(el, lat, lng, radiusM).
 */
function queryElements(lat, lng, radiusM) {
  refresh();
  if (!state || !inBbox(lat, lng)) return null;
  const dLat = radiusM / 111320;
  const dLng = radiusM / (111320 * Math.max(0.01, Math.cos((lat * Math.PI) / 180)));
  const lat0 = Math.floor((lat - dLat) / CELL);
  const lat1 = Math.floor((lat + dLat) / CELL);
  const lng0 = Math.floor((lng - dLng) / CELL);
  const lng1 = Math.floor((lng + dLng) / CELL);
  const out = [];
  for (let i = lat0; i <= lat1; i += 1) {
    for (let j = lng0; j <= lng1; j += 1) {
      const bucket = state.grid.get(`${i}:${j}`);
      if (bucket) for (const el of bucket) out.push(el);
    }
  }
  return out;
}

/** Elemen mentah berdasarkan ID tempat (n123 / w123 / r123), atau null. */
function getElement(placeId) {
  refresh();
  return state ? state.byId.get(String(placeId)) || null : null;
}

module.exports = { queryElements, getElement, info, refresh, SNAPSHOT_PATH };
