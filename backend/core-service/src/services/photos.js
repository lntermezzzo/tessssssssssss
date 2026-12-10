/**
 * Foto destinasi dengan beberapa lapis fallback, semuanya gratis tanpa API key.
 *
 * Kenapa perlu: tag OSM `image` / `wikimedia_commons` jarang terisi, terutama
 * untuk tempat kecil, sehingga kebanyakan kartu di aplikasi kosong.
 *
 * Urutan sumber (berhenti di sumber pertama yang memberi foto):
 *   0. OSM      : tag image / wikimedia_commons (yang sudah ada sebelumnya)
 *   1. Wikidata : properti P18 (foto utama) dari tag wikidata
 *   2. Wikipedia: gambar utama artikel dari tag wikipedia (REST summary)
 *   3. Commons  : foto yang judulnya memuat nama tempat (<= 150 m dari titik)
 *   4. Commons  : foto bertanda geografis dalam radius kecil dari titik (50 m)
 *   5. Commons  : foto sekitar (<= 450 m), ditandai nearby=true ("Foto sekitar")
 *   6. Placeholder per kategori (selalu ada, supaya kartu tidak terlihat rusak)
 *
 * Hasil disimpan di cache SQLite (api_cache). Foto yang ketemu disimpan lama,
 * placeholder disimpan lebih singkat supaya dicoba lagi nanti, dan placeholder
 * karena sumber luar error disimpan paling singkat.
 */

const cache = require('../lib/cache');
const { fetchJson } = require('../lib/http');
const { CATEGORY_LABELS } = require('./categorize');

const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';
const THUMB_WIDTH = 800;

const TTL_FOUND = 14 * 24 * 3600; // foto jarang berubah
const TTL_EMPTY = 3 * 24 * 3600; // semua sumber kosong: coba lagi 3 hari lagi
const TTL_ERROR = 10 * 60; // sumber luar bermasalah: coba lagi 10 menit lagi

const FETCH_OPTS = { timeoutMs: 15000, retries: 0 }; // STB (ARM) lambat; indeks ubin cukup besar

/*
 * Wikimedia membatasi laju (HTTP 429) bila terlalu banyak permintaan dari satu IP.
 * Maka: permintaan diberi jeda minimum, dan setelah 429 semua panggilan ke
 * Wikimedia berhenti dulu selama masa tunggu (hasilnya placeholder ber-TTL singkat,
 * lalu dicoba lagi nanti).
 */
const MIN_GAP_MS = Number(process.env.PHOTO_MIN_GAP_MS || 350);
const COOLDOWN_MS = 90 * 1000;
let nextSlot = 0;
let cooldownUntil = 0;

async function politeFetch(url) {
  const now = Date.now();
  if (now < cooldownUntil) {
    const e = new Error('Wikimedia sedang membatasi permintaan (menunggu jeda)');
    e.code = 'wikimedia_cooldown';
    throw e;
  }
  const wait = Math.max(0, nextSlot - now);
  nextSlot = Math.max(now, nextSlot) + MIN_GAP_MS;
  if (wait) await new Promise((r) => setTimeout(r, wait));
  try {
    return await fetchJson(url, FETCH_OPTS);
  } catch (err) {
    if (/\b429\b/.test(err.message) || /\b429\b/.test(err.cause?.message || '')) {
      cooldownUntil = Date.now() + COOLDOWN_MS;
    }
    throw err;
  }
}

/** Placeholder per kategori. Ikon = nama Ionicons, warna = gradasi dua titik. */
const PLACEHOLDERS = {
  budaya: { icon: 'business-outline', colors: ['#203746', '#8A5A3C'] },
  alam: { icon: 'leaf-outline', colors: ['#1F4D3A', '#4E8B5F'] },
  kuliner: { icon: 'restaurant-outline', colors: ['#5C2E1F', '#C2703D'] },
  hiburan: { icon: 'ticket-outline', colors: ['#2E2552', '#6A55A8'] },
  belanja: { icon: 'bag-handle-outline', colors: ['#3B2A45', '#A0577A'] },
};
const DEFAULT_PLACEHOLDER = { icon: 'image-outline', colors: ['#101C25', '#35586A'] };

function placeholderFor(category) {
  const p = PLACEHOLDERS[category] || DEFAULT_PLACEHOLDER;
  return {
    category: category || null,
    label: CATEGORY_LABELS[category] || 'Destinasi',
    icon: p.icon,
    colors: p.colors,
  };
}

/* ------------------------------------------------------------------ */
/* Pembatas paralel: sopan ke Wikimedia & ringan untuk STB.            */
/* ------------------------------------------------------------------ */

const MAX_CONCURRENT = Number(process.env.PHOTO_MAX_CONCURRENT || 2);
let active = 0;
const queue = [];

function limited(fn) {
  return new Promise((resolve, reject) => {
    const run = () => {
      active++;
      fn()
        .then(resolve, reject)
        .finally(() => {
          active--;
          const next = queue.shift();
          if (next) next();
        });
    };
    if (active < MAX_CONCURRENT) run();
    else queue.push(run);
  });
}

/* ------------------------------------------------------------------ */
/* Helper Commons                                                     */
/* ------------------------------------------------------------------ */

function stripHtml(s) {
  return typeof s === 'string'
    ? s.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim() || null
    : null;
}

function fileTitle(name) {
  return 'File:' + String(name).replace(/^File:/i, '').replace(/_/g, ' ').trim();
}

/** Ubah satu halaman imageinfo Commons menjadi objek foto. */
function photoFromImageInfo(page, source) {
  const info = page?.imageinfo?.[0];
  if (!info) return null;
  if (info.mime && !/^image\/(jpeg|png|webp)$/i.test(info.mime)) return null;
  const meta = info.extmetadata || {};
  return {
    url: info.thumburl || info.url,
    original_url: info.url || null,
    source,
    title: page.title || null,
    coordinates: page.coordinates?.[0]
      ? { lat: page.coordinates[0].lat, lng: page.coordinates[0].lon }
      : null,
    credit: {
      author: stripHtml(meta.Artist?.value),
      license: stripHtml(meta.LicenseShortName?.value),
      license_url: meta.LicenseUrl?.value || null,
      page_url: info.descriptionurl || null,
    },
  };
}

/** Ambil imageinfo + lisensi untuk satu file Commons. */
async function commonsFile(name, source) {
  const params = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    titles: fileTitle(name),
    prop: 'imageinfo',
    iiprop: 'url|mime|extmetadata',
    iiurlwidth: String(THUMB_WIDTH),
  });
  const data = await politeFetch(`${COMMONS_API}?${params}`);
  return photoFromImageInfo(data?.query?.pages?.[0], source);
}

/* ------------------------------------------------------------------ */
/* Sumber 0-3                                                          */
/* ------------------------------------------------------------------ */

async function fromOsmTags(hints) {
  if (hints.image && /^https?:\/\//i.test(hints.image)) {
    return {
      url: hints.image,
      original_url: hints.image,
      source: 'osm',
      title: null,
      credit: { author: null, license: null, license_url: null, page_url: hints.image },
    };
  }
  const file = String(hints.wikimedia_commons || '')
    .split(';')
    .map((s) => s.trim())
    .find((s) => s && !/^Category:/i.test(s));
  return file ? commonsFile(file, 'osm') : null;
}

async function fromWikidata(hints) {
  const qid = String(hints.wikidata || '').trim();
  if (!/^Q\d+$/i.test(qid)) return null;
  const params = new URLSearchParams({
    action: 'wbgetclaims',
    format: 'json',
    entity: qid.toUpperCase(),
    property: 'P18',
  });
  const data = await politeFetch(`https://www.wikidata.org/w/api.php?${params}`);
  const file = data?.claims?.P18?.[0]?.mainsnak?.datavalue?.value;
  return file ? commonsFile(file, 'wikidata') : null;
}

async function fromWikipedia(hints) {
  const m = String(hints.wikipedia || '').match(/^([a-z-]{2,12}):(.+)$/i);
  if (!m) return null;
  const [, lang, title] = m;
  const url = `https://${lang.toLowerCase()}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
    title.trim().replace(/ /g, '_')
  )}`;
  const data = await politeFetch(url);
  const thumb = data?.thumbnail?.source || data?.originalimage?.source;
  if (!thumb) return null;
  return {
    url: thumb,
    original_url: data?.originalimage?.source || thumb,
    source: 'wikipedia',
    title: data?.title || title,
    credit: {
      author: null,
      license: null,
      license_url: null,
      page_url: data?.content_urls?.mobile?.page || data?.content_urls?.desktop?.page || null,
    },
  };
}

/** Radius pencarian geotag: titik (node) kecil, area (way/relation) lebih luas. */
function geoRadius(placeId) {
  const base = Number(process.env.PHOTO_GEO_RADIUS_M || 50);
  return /^[wr]/.test(placeId) ? base * 3 : base;
}

const NEARBY_RADIUS = Number(process.env.PHOTO_NEARBY_RADIUS_M || 450);
const NAME_MATCH_RADIUS = 150;

function haversine(lat1, lng1, lat2, lng2) {
  const r = Math.PI / 180;
  const a =
    Math.sin(((lat2 - lat1) * r) / 2) ** 2 +
    Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lng2 - lng1) * r) / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(1, a)));
}

function words(text) {
  return String(text || '').normalize('NFKD').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
}

/** Kredit wajib lengkap: lisensi + halaman berkas, dan nama pembuat untuk CC BY. */
function hasCredits(photo) {
  const c = photo?.credit || {};
  return Boolean(c.license && c.page_url && (!/^CC BY/i.test(c.license) || c.author));
}


/*
 * Indeks foto per "ubin" peta (~1,1 km). Satu panggilan list=geosearch (radius
 * 1,5 km, maks 500 berkas) dipakai bersama oleh semua destinasi di ubin itu,
 * jadi daftar 50 kartu tidak lagi memicu ratusan panggilan ke Wikimedia.
 * Pencocokan nama dan jarak dihitung di server dari indeks ini.
 */
const TILE_TTL = 7 * 24 * 3600;
const FILE_TTL = 30 * 24 * 3600;
const tilePending = new Map();

function tileKey(lat, lng) {
  return `photo:tile:v2:${(Math.round(lat * 100) / 100).toFixed(2)},${(Math.round(lng * 100) / 100).toFixed(2)}`;
}

async function tileIndex(lat, lng) {
  const key = tileKey(lat, lng);
  const hit = cache.get(key);
  if (hit) return hit;
  if (tilePending.has(key)) return tilePending.get(key);
  const job = (async () => {
    const [, coords] = key.split(':tile:v2:');
    const params = new URLSearchParams({
      action: 'query',
      format: 'json',
      formatversion: '2',
      list: 'geosearch',
      gscoord: coords.replace(',', '|'),
      gsradius: '1500',
      gsnamespace: '6',
      gslimit: '300',
      gsprimary: 'primary',
    });
    const data = await politeFetch(`${COMMONS_API}?${params}`);
    // Jawaban tanpa daftar geosearch (galat API / dibatasi) tidak boleh di-cache sebagai "ubin kosong"
    if (!data || data.error || !Array.isArray(data.query?.geosearch)) {
      throw new Error(`Commons geosearch: jawaban tidak valid ${String(data?.error?.code || data?.error?.info || '').slice(0, 80)}`.trim());
    }
    const items = data.query.geosearch
      .filter((g) => /\.(jpe?g|png|webp)$/i.test(g.title || ''))
      .map((g) => ({ title: g.title, lat: g.lat, lng: g.lon }));
    // Ubin kosong hanya disimpan sebentar: di pusat kota hampir pasti ada foto, jadi kosong = mencurigakan
    cache.set(key, items, items.length ? TILE_TTL : 3600);
    return items;
  })();
  tilePending.set(key, job);
  try {
    return await job;
  } finally {
    tilePending.delete(key);
  }
}

/** imageinfo + lisensi untuk beberapa berkas sekaligus, di-cache per berkas. */
async function fileInfos(titles) {
  const out = new Map();
  const missing = [];
  for (const t of titles) {
    const hit = cache.get(`photo:file:v1:${t}`);
    if (hit) out.set(t, hit.photo);
    else missing.push(t);
  }
  if (missing.length) {
    const params = new URLSearchParams({
      action: 'query',
      format: 'json',
      formatversion: '2',
      titles: missing.slice(0, 50).join('|'),
      prop: 'imageinfo',
      iiprop: 'url|mime|extmetadata',
      iiurlwidth: String(THUMB_WIDTH),
    });
    const data = await politeFetch(`${COMMONS_API}?${params}`);
    if (!data || data.error || !Array.isArray(data.query?.pages)) {
      throw new Error(`Commons imageinfo: jawaban tidak valid ${String(data?.error?.code || data?.error?.info || '').slice(0, 80)}`.trim());
    }
    for (const page of data.query.pages) {
      const photo = photoFromImageInfo(page, 'commons');
      cache.set(`photo:file:v1:${page.title}`, { photo }, FILE_TTL);
      out.set(page.title, photo);
    }
  }
  return out;
}

/** Kandidat dari indeks ubin, diurutkan dari yang terdekat. */
async function nearbyFiles(hints, maxDist) {
  const lat = Number(hints.lat);
  const lng = Number(hints.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return [];
  const items = await tileIndex(lat, lng);
  return items
    .map((it) => ({ ...it, d: haversine(lat, lng, it.lat, it.lng) }))
    .filter((it) => it.d <= maxDist)
    .sort((a, b) => a.d - b.d);
}

/** Nama utama + nama alternatif (alt_name dll.), tiap nama minimal 2 kata. */
function nameForms(hints) {
  const raw = [hints.name, ...(Array.isArray(hints.alt_names) ? hints.alt_names : [])];
  const seen = new Set();
  const forms = [];
  for (const n of raw) {
    const ws = [...new Set(words(n).filter((w) => w.length >= 2))];
    if (ws.length < 2) continue;
    const compact = words(n).join('');
    if (seen.has(compact)) continue;
    seen.add(compact);
    forms.push({ words: ws, compact });
  }
  return forms;
}

/** Judul berkas cocok dengan nama: semua kata ada, atau ejaan digabung sama (Citywalk = City Walk). */
function titleMatchesName(title, form) {
  const tw = words(title.replace(/^File:/i, ''));
  if (form.words.every((w) => tw.includes(w))) return true;
  return form.compact.length >= 8 && tw.join('').includes(form.compact);
}

/** Foto Commons yang judulnya cocok dengan nama (atau nama alternatif) tempat, <= 150 m. */
async function fromCommonsName(hints) {
  const forms = nameForms(hints);
  if (!forms.length) return null;
  const candidates = (await nearbyFiles(hints, NAME_MATCH_RADIUS))
    .filter((it) => forms.some((f) => titleMatchesName(it.title, f)))
    .slice(0, 5);
  if (!candidates.length) return null;
  const infos = await fileInfos(candidates.map((c) => c.title));
  for (const c of candidates) {
    const photo = infos.get(c.title);
    if (photo && hasCredits(photo)) return { ...photo, source: 'commons_name' };
  }
  return null;
}

/**
 * Dari indeks ubin:
 *  - foto terdekat <= 50 m (150 m untuk area)  -> commons_geo (kecocokan koordinat)
 *  - kalau tidak ada, foto terdekat <= 450 m    -> commons_nearby, nearby=true
 */
async function fromCommonsGeo(hints, placeId) {
  const close = geoRadius(placeId);
  const candidates = (await nearbyFiles(hints, Math.max(NEARBY_RADIUS, close))).slice(0, 6);
  if (!candidates.length) return null;
  const infos = await fileInfos(candidates.map((c) => c.title));
  for (const c of candidates) {
    const photo = infos.get(c.title);
    if (!photo) continue;
    if (c.d <= close) return { ...photo, source: 'commons_geo' };
    if (hasCredits(photo)) {
      return { ...photo, source: 'commons_nearby', nearby: true, distance_m: Math.round(c.d) };
    }
  }
  return null;
}

const SOURCES = [
  ['osm', fromOsmTags],
  ['wikidata', fromWikidata],
  ['wikipedia', fromWikipedia],
  ['commons_name', fromCommonsName],
  ['commons_geo', fromCommonsGeo],
];

/** Izin pratinjau Jelajah untuk foto yang hanya dicocokkan dari koordinat. */
function allowPhotoPreview(photo) {
  const mode = (process.env.PHOTO_MODE || 'nearby').trim().toLowerCase();
  if (!photo?.url || !hasCredits(photo)) return false;
  if (photo.source === 'commons_geo') return mode === 'geo' || mode === 'nearby';
  return photo.source === 'commons_nearby' && mode === 'nearby';
}

/* ------------------------------------------------------------------ */
/* API modul                                                           */
/* ------------------------------------------------------------------ */

/** Kunci cache: id + identitas petunjuk (supaya petunjuk lain tidak bercampur). */
function cacheKey(placeId, hints) {
  const lat = Number(hints.lat);
  const lng = Number(hints.lng);
  const ident = [
    String(hints.name || '').toLowerCase().slice(0, 80),
    (hints.alt_names || []).join(';').toLowerCase().slice(0, 120),
    hints.wikidata || '',
    hints.wikipedia || '',
    hints.image || '',
    hints.wikimedia_commons || '',
    Number.isFinite(lat) ? lat.toFixed(4) : '',
    Number.isFinite(lng) ? lng.toFixed(4) : '',
  ].join('|');
  return `photo:v6:${placeId}:${ident}`;
}

const pending = new Map();

/**
 * Cari foto untuk satu destinasi.
 * @param {string} placeId  n123 / w456 / r789
 * @param {object} hints    { lat, lng, name, category, wikidata, wikipedia, image, wikimedia_commons }
 * @returns {{ photo: object|null, placeholder: object, tried: string[], errors: string[], cached: boolean }}
 */
async function resolvePhoto(placeId, hints = {}) {
  const key = cacheKey(placeId, hints);
  const hit = cache.get(key);
  if (hit) return { ...hit, cached: true };

  if (pending.has(key)) return pending.get(key);

  const job = (async () => {
    const tried = [];
    const errors = [];
    let photo = null;
    for (const [name, fn] of SOURCES) {
      if (errors.some((e) => e.includes('membatasi'))) break; // jeda 429: jangan lanjut
      try {
        const result = await limited(() => fn(hints, placeId));
        // fn mengembalikan null tanpa memanggil jaringan kalau petunjuknya tidak ada
        tried.push(name);
        if (result) {
          photo = result;
          break;
        }
      } catch (err) {
        errors.push(`${name}: ${err.message}`);
      }
    }

    const value = {
      photo,
      placeholder: placeholderFor(hints.category),
      tried,
      errors,
      fetched_at: new Date().toISOString(),
    };
    // Kena batas laju Wikimedia: simpan sebentar saja agar segera dicoba lagi setelah jeda
    const throttled = errors.some((e) => e.includes('membatasi') || /\b429\b/.test(e));
    const ttl = photo ? TTL_FOUND : throttled ? 60 : errors.length ? TTL_ERROR : TTL_EMPTY;
    cache.set(key, value, ttl);
    return { ...value, cached: false };
  })();

  pending.set(key, job);
  try {
    return await job;
  } finally {
    pending.delete(key);
  }
}

module.exports = {
  resolvePhoto,
  allowPhotoPreview,
  placeholderFor,
  PLACEHOLDERS,
  cacheKey,
  _resetCooldown: () => { cooldownUntil = 0; nextSlot = 0; }, // untuk tes
};
