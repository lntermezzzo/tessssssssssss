import { request } from './ApiService';
import { remotePhotoSource } from '../utils/wikimedia.js';

// Foto destinasi dari backend: GET /places/:id/photo
// (tag OSM -> Wikidata P18 -> Wikipedia -> Commons dekat titik -> placeholder kategori).
// Backend sudah menyimpan hasil di cache SQLite; cache di sini hanya supaya
// kartu yang sama tidak meminta ulang selama aplikasi terbuka.

const results = new Map();
const pending = new Map();

const sourceLabels = {
  osm: 'OpenStreetMap',
  wikidata: 'Wikidata / Wikimedia Commons',
  wikipedia: 'Wikipedia',
  commons_name: 'Wikimedia Commons',
  commons_geo: 'Wikimedia Commons',
  commons_nearby: 'Foto sekitar lokasi (Wikimedia Commons)',
};

function toGalleryPhoto(photo, place) {
  if (!photo?.url) return null;
  return {
    source: remotePhotoSource(photo.url),
    url: photo.credit?.page_url || photo.original_url || photo.url,
    label: place.name || sourceLabels[photo.source] || 'Foto destinasi',
    author: photo.credit?.author || undefined,
    license: photo.credit?.license || undefined,
    licenseUrl: photo.credit?.license_url || undefined,
    origin: photo.source,
    // true = foto tempat lain di sekitar (<= 450 m), bukan foto destinasi itu sendiri
    nearby: Boolean(photo.nearby),
  };
}

export function cachedPlacePhoto(place) {
  return place?.id ? results.get(place.id) || null : null;
}

// Tanpa AbortSignal: satu permintaan dipakai bersama oleh semua kartu dengan id yang sama.
export async function loadPlacePhoto(place, { token } = {}) {
  if (!place?.id) return null;
  if (results.has(place.id)) return results.get(place.id);
  if (pending.has(place.id)) return pending.get(place.id);

  const hasCoords = Number.isFinite(place.lat) && Number.isFinite(place.lng);
  const query = hasCoords ? {
    lat: place.lat,
    lng: place.lng,
    name: place.name,
    category: place.category,
    wikidata: place.wikidata || place.raw_tags?.wikidata,
    wikipedia: place.wikipedia || place.raw_tags?.wikipedia,
  } : undefined;

  const job = request('/places/' + encodeURIComponent(place.id) + '/photo', { query, token, timeoutMs: 25000 })
    .then(data => {
      const value = { photo: toGalleryPhoto(data.photo, place), placeholder: data.placeholder || null };
      // Hasil "gagal sementara" (mis. Wikimedia membatasi) tidak disimpan, supaya dicoba lagi saat refresh
      if (value.photo || !data.meta?.degraded) results.set(place.id, value);
      return value;
    })
    .finally(() => pending.delete(place.id));
  pending.set(place.id, job);
  return job;
}
