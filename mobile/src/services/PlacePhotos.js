import { request } from './ApiService.js';
import { remotePhotoSource } from '../utils/wikimedia.js';

// Foto destinasi dari backend: GET /places/:id/photo
// Pratinjau berbasis koordinat disimpan terpisah dari foto destinasi untuk layar Detail.
// Backend sudah menyimpan hasil di cache SQLite; cache di sini hanya supaya
// kartu yang sama tidak meminta ulang selama aplikasi terbuka.

const results = new Map();
const pending = new Map();

const sourceLabels = {
  osm: 'OpenStreetMap',
  wikidata: 'Wikidata / Wikimedia Commons',
  wikipedia: 'Wikipedia',
  commons_name: 'Wikimedia Commons',
};

function toGalleryPhoto(photo, label) {
  if (!photo?.url) return null;
  return {
    source: remotePhotoSource(photo.url),
    url: photo.credit?.page_url || photo.original_url || photo.url,
    label: label || sourceLabels[photo.source] || 'Foto destinasi',
    author: photo.credit?.author || undefined,
    license: photo.credit?.license || undefined,
    licenseUrl: photo.credit?.license_url || undefined,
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
  const query = {
    preview: 1,
    ...(hasCoords ? {
      lat: place.lat,
      lng: place.lng,
      name: place.name,
      category: place.category,
      wikidata: place.wikidata || place.raw_tags?.wikidata,
      wikipedia: place.wikipedia || place.raw_tags?.wikipedia,
      alt_name: [place.raw_tags?.alt_name, place.raw_tags?.old_name, place.raw_tags?.official_name, place.raw_tags?.['name:en']].filter(Boolean).join(';') || undefined,
    } : {}),
  };

  const job = request('/places/' + encodeURIComponent(place.id) + '/photo', { query, token, timeoutMs: 25000 })
    .then(data => {
      const candidate = data.photo;
      const nearby = candidate?.nearby || candidate?.source === 'commons_geo' || candidate?.source === 'commons_nearby';
      const value = {
        photo: nearby ? null : toGalleryPhoto(candidate, place.name),
        preview: nearby && data.meta?.preview_allowed === true ? toGalleryPhoto(candidate, 'Foto sekitar') : null,
        placeholder: data.placeholder || null,
      };
      // Hasil "gagal sementara" (mis. Wikimedia membatasi) tidak disimpan, supaya dicoba lagi saat refresh
      if (value.photo || value.preview || !data.meta?.degraded) results.set(place.id, value);
      return value;
    })
    .finally(() => pending.delete(place.id));
  pending.set(place.id, job);
  return job;
}
