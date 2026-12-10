const { haversineMeters } = require('../lib/geo');

const baseUrl = 'https://places.googleapis.com/v1';
const maxMatchDistance = 200;
const searchFields = 'places.displayName,places.location,places.types,places.photos';

function normalizedName(value, cinema) {
  const words = String(value || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) || [];
  return (cinema ? words.filter(word => !['cinema', 'cinemas', 'bioskop'].includes(word)) : words).join('');
}

function findMatch(candidates, place) {
  const cinema = place.raw_tags?.amenity === 'cinema';
  const names = new Set([place.name, ...(place.raw_tags?.alt_name || '').split(';')]
    .map(name => normalizedName(name, cinema)).filter(Boolean));

  return candidates.flatMap(candidate => {
    if (cinema && !candidate.types?.includes('movie_theater')) return [];
    if (!names.has(normalizedName(candidate.displayName?.text, cinema))) return [];
    const { latitude, longitude } = candidate.location || {};
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return [];
    const distance = haversineMeters(place.lat, place.lng, latitude, longitude);
    return distance <= maxMatchDistance ? [{ candidate, distance }] : [];
  }).sort((a, b) => a.distance - b.distance)[0]?.candidate;
}

function httpsUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value.startsWith('//') ? 'https:' + value : value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

async function googleJson(path, apiKey, { body, fields } = {}) {
  const response = await fetch(baseUrl + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      'X-Goog-Api-Key': apiKey,
      ...(fields ? { 'X-Goog-FieldMask': fields } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'error',
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) throw new Error('Google Places returned HTTP ' + response.status);
  return response.json();
}

async function getPhoto(photo, apiKey) {
  const { name } = photo;
  const sourceUrl = httpsUrl(photo.googleMapsUri);
  if (!sourceUrl || !/^places\/[\w-]+\/photos\/[\w-]+$/.test(name || '')) return null;
  const media = await googleJson('/' + name + '/media?maxWidthPx=960&skipHttpRedirect=true', apiKey);
  const url = httpsUrl(media.photoUri);
  if (!url) return null;

  return {
    url,
    sourceUrl,
    authors: (photo.authorAttributions || []).map(author => ({
      name: author.displayName || '',
      url: httpsUrl(author.uri),
      avatar: httpsUrl(author.photoUri),
    })),
  };
}

async function findGooglePhotos(place, apiKey, limit) {
  const data = await googleJson('/places:searchText', apiKey, {
    fields: searchFields,
    body: {
      textQuery: place.name,
      languageCode: 'id',
      regionCode: 'ID',
      pageSize: 5,
      locationBias: {
        circle: { center: { latitude: place.lat, longitude: place.lng }, radius: maxMatchDistance },
      },
    },
  });
  const match = findMatch(data.places || [], place);
  const candidates = (match?.photos || []).filter(photo => photo.googleMapsUri).slice(0, limit);
  const results = await Promise.allSettled(candidates.map(photo => getPhoto(photo, apiKey)));
  const photos = results.flatMap(result => result.status === 'fulfilled' && result.value ? [result.value] : []);
  const failure = results.find(result => result.status === 'rejected');
  if (!photos.length && failure) throw failure.reason;
  return photos;
}

module.exports = { findGooglePhotos };
