import { remotePhotoSource, wikimediaUserAgent } from '../utils/wikimedia.js';
import { request } from './ApiService.js';

const endpoint = 'https://commons.wikimedia.org/w/api.php';
const searchRadius = 450;
const cacheLifetime = 20 * 60 * 1000;
const searchCache = new Map();
const pendingSearches = new Map();
let retryAllowedAt = 0;

const errorMessages = {
  network: 'Perangkat belum bisa terhubung ke Wikimedia Commons.',
  timeout: 'Wikimedia Commons terlalu lama merespons.',
  busy: 'Pencarian Wikimedia Commons sedang sibuk.',
  limited: 'Wikimedia Commons membatasi permintaan. Coba lagi sebentar.',
  invalid: 'Respons Wikimedia Commons tidak dapat dibaca.',
  rejected: 'Wikimedia Commons menolak permintaan pencarian foto.',
};

class CommonsPhotoError extends Error {
  constructor(kind, status, code) {
    super(errorMessages[kind] + (status && status !== 200 ? ' (HTTP ' + status + ')' : ''));
    this.kind = kind;
    this.status = status;
    this.code = code;
  }
}

async function fetchCommons(url, signal) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort);
  if (signal?.aborted) abort();
  const timeout = setTimeout(abort, 8000);

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': wikimediaUserAgent, 'Api-User-Agent': wikimediaUserAgent },
    });
    return { response, data: response.ok ? await response.json().catch(() => null) : null };
  } catch {
    return { failure: new CommonsPhotoError(controller.signal.aborted ? 'timeout' : 'network') };
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

function responseFailure(response, data) {
  const code = data?.error?.code;
  const status = response.status;
  if (status === 429 || code === 'ratelimited' || code === 'maxlag') return new CommonsPhotoError('limited', status, code);
  if (status >= 500 || code === 'cirrussearch-too-busy-error') return new CommonsPhotoError('busy', status, code);
  return new CommonsPhotoError(response.ok && !data ? 'invalid' : 'rejected', status, code);
}

function retryDelay(response, failure) {
  if (failure.kind === 'rejected') return null;
  const limited = failure.kind === 'limited';
  const header = response?.headers.get('Retry-After');
  const delay = header && (/^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now());
  const wait = Number.isFinite(delay) ? Math.max(1200, delay) : limited ? 5000 : 1200;
  if (limited || header) retryAllowedAt = Math.max(retryAllowedAt, Date.now() + wait);
  return wait;
}

async function queryCommons(url, signal) {
  let failure;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (signal?.aborted) throw new CommonsPhotoError('timeout');
    if (Date.now() < retryAllowedAt) throw failure || new CommonsPhotoError('limited');
    const { response, data, failure: networkFailure } = await fetchCommons(url, signal);
    if (response?.ok && data && !data.error) return data;

    failure = networkFailure || responseFailure(response, data);
    const delay = retryDelay(response, failure);
    if (attempt || delay === null || delay > 5000 || signal?.aborted) break;
    await new Promise(resolve => setTimeout(resolve, delay));
  }
  if (typeof __DEV__ !== 'undefined' && __DEV__) {
    console.info('[Wikimedia Commons]', failure.kind, failure.status ?? '', failure.code ?? '');
  }
  throw failure;
}

function commonsQuery(params, signal) {
  const queryParams = {
    action: 'query',
    format: 'json',
    formatversion: '2',
    origin: '*',
    ...params,
  };
  const query = Object.entries(queryParams).map(([key, value]) => key + '=' + encodeURIComponent(value)).join('&');
  return queryCommons(endpoint + '?' + query, signal);
}

async function requestPhotos(photoParams, signal) {
  const data = await commonsQuery({
    ...photoParams,
    prop: 'imageinfo|coordinates',
    iiprop: 'url|mime|extmetadata',
    iiextmetadatafilter: 'Artist|LicenseShortName|LicenseUrl',
    iiurlwidth: '800',
  }, signal);
  return (data.query?.pages || []).sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).flatMap(page => {
    const info = page.imageinfo?.[0];
    const uri = info?.thumburl || info?.url;
    if (!/^https:\/\//.test(uri || '') || !/^image\/(jpeg|png|webp)$/.test(info.mime)) return [];

    const metadata = info.extmetadata;
    return [{
      source: remotePhotoSource(uri),
      label: page.title.replace(/^File:/, '').replace(/\.[^.]+$/, ''),
      url: info.descriptionurl,
      author: metadata?.Artist?.value?.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim(),
      license: metadata?.LicenseShortName?.value,
      licenseUrl: metadata?.LicenseUrl?.value,
      coordinates: page.coordinates?.[0],
    }];
  });
}

export async function loadCommonsPhotos(category, signal) {
  const photos = await requestPhotos({
    generator: 'categorymembers',
    gcmtitle: category,
    gcmtype: 'file',
    gcmlimit: '12',
  }, signal);
  return photos.slice(0, 6);
}

function words(text) {
  return (text.normalize('NFKD').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []);
}

function distanceInMeters(lat, lng, coordinates) {
  const toRadians = Math.PI / 180;
  const deltaLat = (coordinates.lat - lat) * toRadians;
  const deltaLng = (coordinates.lon - lng) * toRadians;
  const arc = Math.sin(deltaLat / 2) ** 2 +
    Math.cos(lat * toRadians) * Math.cos(coordinates.lat * toRadians) * Math.sin(deltaLng / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(1, arc)));
}

function isNearby(photo, lat, lng, radius = searchRadius) {
  const coords = photo.coordinates;
  return Boolean(coords && Number.isFinite(coords.lat) && Number.isFinite(coords.lon) &&
    distanceInMeters(lat, lng, coords) <= radius);
}

function hasPhotoCredits(photo) {
  return Boolean(photo.license && photo.url && (!/^CC BY/i.test(photo.license) || photo.author));
}

async function loadNearbyPhotos(lat, lng, nearPlace) {
  try {
    const data = await commonsQuery({
      list: 'geosearch',
      gsnamespace: '6',
      gsprimary: 'primary',
      gslimit: '8',
      gsradius: String(searchRadius),
      gscoord: lat + '|' + lng,
    });
    const ids = (data.query?.geosearch || []).map(item => item.pageid);
    if (!ids.length) return [];
    const photos = await requestPhotos({ pageids: ids.join('|') });
    return photos;
  } catch (error) {
    if (error.kind !== 'busy' && error.kind !== 'timeout') throw error;
    return requestPhotos({
      generator: 'search',
      gsrnamespace: '6',
      gsrlimit: '8',
      gsrsearch: nearPlace,
    });
  }
}

async function searchPhotos({ id, name, lat, lng, altName }) {
  // The recommendations response omits raw OSM tags. Fetch them only when a photo search starts.
  const details = altName === undefined
    ? await request('/places/' + encodeURIComponent(id), { timeoutMs: 8000 }).catch(() => null)
    : null;
  const tags = details?.place?.raw_tags;
  const alternateNames = altName ?? tags?.alt_name ?? '';
  const uniqueNames = new Map();
  for (const candidate of [name, ...alternateNames.split(';')]) {
    const tokens = [...new Set(words(candidate).filter(word => word.length >= 2))];
    if (tokens.length >= 2) uniqueNames.set(tokens.join(' '), tokens);
  }
  const nameOptions = [...uniqueNames.values()];
  const nearPlace = 'nearcoord:' + searchRadius + 'm,' + lat + ',' + lng;
  const matching = photo => {
    const titleWords = new Set(words(photo.label));
    return hasPhotoCredits(photo) && isNearby(photo, lat, lng, 150) &&
      nameOptions.some(nameWords => nameWords.every(word => titleWords.has(word)));
  };

  for (const nameWords of nameOptions) {
    try {
      const named = await requestPhotos({
        generator: 'search',
        gsrnamespace: '6',
        gsrlimit: '10',
        gsrsearch: nameWords.map(word => 'intitle:' + word).join(' ') + ' ' + nearPlace,
      });
      const matches = named.filter(matching).slice(0, 3);
      if (matches.length) return { matches, nearby: [] };
    } catch (error) {
      if (error.kind === 'network' || error.kind === 'limited' || error.status === 403) throw error;
    }
  }

  const nearby = (await loadNearbyPhotos(lat, lng, nearPlace))
    .filter(photo => hasPhotoCredits(photo) && isNearby(photo, lat, lng));
  const matches = nearby.filter(matching).slice(0, 3);
  return {
    matches,
    nearby: matches.length ? [] : nearby.slice(0, 3),
    incomplete: altName === undefined && !tags && !matches.length,
  };
}

export function findCommonsPhotos(place) {
  const key = JSON.stringify([place.id, place.name, place.lat, place.lng]);
  const cached = searchCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return Promise.resolve(cached.result);
  if (pendingSearches.has(key)) return pendingSearches.get(key);

  // A card and its detail screen can share the same unfinished lookup.
  const pending = searchPhotos(place).then(({ incomplete, ...result }) => {
    if (!incomplete) {
      searchCache.delete(key);
      if (searchCache.size >= 64) searchCache.delete(searchCache.keys().next().value);
      searchCache.set(key, { result, expiresAt: Date.now() + cacheLifetime });
    }
    return result;
  }).finally(() => pendingSearches.delete(key));
  pendingSearches.set(key, pending);
  return pending;
}
