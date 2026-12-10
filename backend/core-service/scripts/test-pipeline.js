#!/usr/bin/env node
/**
 * Test pipeline integrasi eksternal TANPA internet.
 *
 * Caranya: global fetch diganti dengan stub yang mengembalikan fixture berisi
 * respons Overpass/Nominatim/Open-Meteo yang bentuknya sama dengan aslinya.
 * Dengan ini seluruh rantai bisa diuji — parsing OSM, kategorisasi, haversine,
 * scoring cuaca, sampai bentuk JSON yang keluar dari endpoint.
 *
 * Jalankan: node scripts/test-pipeline.js
 */

process.env.JWT_SECRET = process.env.JWT_SECRET || 'pipeline-test-secret';
process.env.PORT = process.env.PORT || '3012';
process.env.DATA_DIR = '/tmp/dt-pipeline-data';

const fs = require('fs');
if (fs.existsSync(process.env.DATA_DIR)) {
  fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });
}

/* ========================== FIXTURE ========================== */

// Titik asal uji: ITB Bandung
const ORIGIN = { lat: -6.8915, lng: 107.6107 };

// Respons Overpass tiruan — struktur identik dengan API asli.
const OVERPASS_FIXTURE = {
  version: 0.6,
  elements: [
    // Museum dekat, data lengkap (notability tinggi) -> budaya
    {
      type: 'node',
      id: 1001,
      lat: -6.8925,
      lon: 107.6115,
      tags: {
        tourism: 'museum',
        name: 'Museum Geologi',
        'name:id': 'Museum Geologi Bandung',
        wikidata: 'Q12345',
        wikipedia: 'id:Museum Geologi',
        website: 'https://museum.example.id',
        opening_hours: 'Mo-Th 09:00-15:00',
        phone: '+62221234567',
        description: 'Museum koleksi geologi',
        'addr:street': 'Jl. Diponegoro',
        'addr:city': 'Bandung',
      },
    },
    // Taman agak jauh -> alam (outdoor)
    {
      type: 'way',
      id: 2002,
      center: { lat: -6.8990, lon: 107.6180 },
      tags: {
        leisure: 'park',
        name: 'Taman Lansia',
        opening_hours: '24/7',
      },
    },
    // Kafe sangat dekat -> kuliner (indoor)
    {
      type: 'node',
      id: 3003,
      lat: -6.8918,
      lon: 107.6110,
      tags: {
        amenity: 'cafe',
        name: 'Kopi Sudut',
        cuisine: 'coffee_shop',
        opening_hours: 'Mo-Su 08:00-22:00',
      },
    },
    // Monumen sejarah -> budaya
    {
      type: 'node',
      id: 4004,
      lat: -6.8950,
      lon: 107.6090,
      tags: {
        historic: 'monument',
        name: 'Monumen Perjuangan',
        wikidata: 'Q67890',
      },
    },
    // Air terjun -> alam, jauh (di luar radius 2km, di dalam 5km)
    {
      type: 'node',
      id: 5005,
      lat: -6.9200,
      lon: 107.6300,
      tags: { natural: 'waterfall', name: 'Curug Kecil' },
    },
    // Mall -> belanja
    {
      type: 'way',
      id: 6006,
      center: { lat: -6.8930, lon: 107.6130 },
      tags: { shop: 'mall', name: 'Pusat Belanja Dago', opening_hours: '10:00-22:00' },
    },
    // --- Kasus yang HARUS dibuang oleh pipeline ---
    // tanpa nama
    { type: 'node', id: 7007, lat: -6.8920, lon: 107.6108, tags: { amenity: 'cafe' } },
    // kategori tidak dikenal (apotek bukan destinasi wisata)
    {
      type: 'node',
      id: 8008,
      lat: -6.8921,
      lon: 107.6109,
      tags: { amenity: 'pharmacy', name: 'Apotek Sehat' },
    },
    // tanpa koordinat sama sekali
    { type: 'relation', id: 9009, tags: { tourism: 'attraction', name: 'Tanpa Koordinat' } },
    // duplikat nama+kategori dengan node 3003 (OSM sering begini)
    {
      type: 'way',
      id: 3004,
      center: { lat: -6.8919, lon: 107.6111 },
      tags: { amenity: 'cafe', name: 'Kopi Sudut' },
    },
  ],
};

const NOMINATIM_REVERSE_FIXTURE = {
  display_name: 'Coblong, Kota Bandung, Jawa Barat, Indonesia',
  lat: '-6.8915',
  lon: '107.6107',
  address: {
    suburb: 'Coblong',
    city: 'Kota Bandung',
    state: 'Jawa Barat',
    country: 'Indonesia',
    country_code: 'id',
    postcode: '40132',
  },
};

const NOMINATIM_SEARCH_FIXTURE = [
  {
    display_name: 'Bandung, Jawa Barat, Indonesia',
    lat: '-6.9034',
    lon: '107.6181',
    address: { city: 'Bandung', state: 'Jawa Barat', country: 'Indonesia', country_code: 'id' },
  },
];

/** Buat fixture cuaca. `wet=true` untuk mensimulasikan hujan. */
function weatherFixture({ wet = false, temp = 26 } = {}) {
  const nowHour = new Date().toISOString().slice(0, 13) + ':00';
  const times = [];
  for (let i = 0; i < 12; i++) {
    const d = new Date(Date.now() + i * 3600 * 1000);
    times.push(d.toISOString().slice(0, 13) + ':00');
  }
  return {
    timezone: 'Asia/Jakarta',
    current: {
      time: nowHour,
      temperature_2m: temp,
      relative_humidity_2m: wet ? 92 : 65,
      apparent_temperature: temp + 2,
      precipitation: wet ? 3.4 : 0,
      weather_code: wet ? 63 : 1,
      wind_speed_10m: 8,
    },
    hourly: {
      time: times,
      temperature_2m: times.map(() => temp),
      precipitation_probability: times.map(() => (wet ? 85 : 10)),
      weather_code: times.map(() => (wet ? 63 : 1)),
    },
    daily: {
      time: [
        new Date().toISOString().slice(0, 10),
        new Date(Date.now() + 86400000).toISOString().slice(0, 10),
        new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10),
      ],
      weather_code: wet ? [63, 63, 1] : [1, 2, 1],
      temperature_2m_max: [temp + 4, temp + 3, temp + 5],
      temperature_2m_min: [temp - 6, temp - 5, temp - 6],
      precipitation_probability_max: wet ? [90, 80, 20] : [10, 15, 5],
    },
  };
}

/* ====================== STUB GLOBAL FETCH ====================== */

let WET = false;
const callLog = [];

const realFetch = global.fetch;
global.fetch = async (url, opts = {}) => {
  const u = String(url);
  callLog.push(u.split('?')[0]);

  const json = (obj) =>
    new Response(JSON.stringify(obj), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });

  if (u.includes('overpass') || u.includes('/interpreter')) {
    // Query detail berbentuk "way(2002);" — stub harus menghormati id yang diminta,
    // bukan mengembalikan seluruh fixture, supaya test detail/plan akurat.
    const ql = decodeURIComponent(String(opts.body || '')).replace(/\+/g, ' ');
    const m = /(?:^|\n)\s*(node|way|relation)\((\d+)\);/.exec(ql);
    if (m) {
      const el = OVERPASS_FIXTURE.elements.find(
        (e) => e.type === m[1] && String(e.id) === m[2]
      );
      return json({ version: 0.6, elements: el ? [el] : [] });
    }
    return json(OVERPASS_FIXTURE);
  }
  if (u.includes('nominatim') && u.includes('/reverse')) return json(NOMINATIM_REVERSE_FIXTURE);
  if (u.includes('nominatim') && u.includes('/search')) return json(NOMINATIM_SEARCH_FIXTURE);
  if (u.includes('open-meteo')) return json(weatherFixture({ wet: WET }));

  // request ke diri sendiri (smoke test) diteruskan ke fetch asli
  if (u.includes('127.0.0.1') || u.includes('localhost')) return realFetch(url, opts);

  return new Response('not stubbed', { status: 404 });
};

/* ========================== HARNESS ========================== */

let pass = 0;
let fail = 0;
const C = {
  g: (s) => `\x1b[32m${s}\x1b[0m`,
  r: (s) => `\x1b[31m${s}\x1b[0m`,
  d: (s) => `\x1b[90m${s}\x1b[0m`,
};

async function t(name, fn) {
  try {
    const info = await fn();
    pass++;
    console.log(`${C.g('PASS')} ${name}${info ? C.d(`  ${info}`) : ''}`);
  } catch (err) {
    fail++;
    console.log(`${C.r('FAIL')} ${name}\n     ${err.message}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

/* ============================ TESTS ============================ */

(async () => {
  console.log('\n=== TEST PIPELINE (fixture, tanpa internet) ===\n');

  const overpass = require('../src/services/overpass');
  const nominatim = require('../src/services/nominatim');
  const weatherSvc = require('../src/services/weather');
  const { rankPlaces, weatherScore } = require('../src/services/scoring');
  const { categorize, notabilityScore } = require('../src/services/categorize');
  const cache = require('../src/lib/cache');

  console.log(C.d('--- Kategorisasi tag OSM ---'));

  await t('museum -> budaya', () => {
    assert(categorize({ tourism: 'museum' }) === 'budaya', 'salah kategori');
  });
  await t('historic -> budaya', () => {
    assert(categorize({ historic: 'monument' }) === 'budaya', 'salah kategori');
  });
  await t('leisure=park -> alam', () => {
    assert(categorize({ leisure: 'park' }) === 'alam', 'salah kategori');
  });
  await t('natural=waterfall -> alam', () => {
    assert(categorize({ natural: 'waterfall' }) === 'alam', 'salah kategori');
  });
  await t('amenity=cafe -> kuliner', () => {
    assert(categorize({ amenity: 'cafe' }) === 'kuliner', 'salah kategori');
  });
  await t('tourism=theme_park -> hiburan', () => {
    assert(categorize({ tourism: 'theme_park' }) === 'hiburan', 'salah kategori');
  });
  await t('shop=mall -> belanja', () => {
    assert(categorize({ shop: 'mall' }) === 'belanja', 'salah kategori');
  });
  await t('tourism=aquarium -> hiburan (bukan budaya)', () => {
    assert(categorize({ tourism: 'aquarium' }) === 'hiburan', 'aquarium salah kategori');
  });
  await t('apotek -> null (dibuang)', () => {
    assert(categorize({ amenity: 'pharmacy' }) === null, 'apotek seharusnya dibuang');
  });
  await t('notability: data lengkap > data minim', () => {
    const kaya = notabilityScore({
      wikidata: 'Q1',
      wikipedia: 'id:X',
      website: 'http://x',
      opening_hours: '9-5',
      phone: '123',
    });
    const miskin = notabilityScore({ name: 'X' });
    assert(kaya > miskin, `kaya=${kaya} tidak > miskin=${miskin}`);
    return `lengkap=${kaya.toFixed(2)} vs minim=${miskin.toFixed(2)}`;
  });

  console.log(C.d('\n--- Parsing respons Overpass ---'));

  let places;
  await t('findNearby mem-parse fixture', async () => {
    const r = await overpass.findNearby({ ...ORIGIN, radiusM: 5000 });
    places = r.places;
    assert(places.length > 0, 'tidak ada place ter-parse');
    return `${places.length} destinasi valid dari ${OVERPASS_FIXTURE.elements.length} elemen OSM`;
  });

  await t('POI tanpa nama dibuang', () => {
    assert(!places.some((p) => p.id === 'n7007'), 'node tanpa nama lolos');
  });
  await t('POI kategori tak dikenal dibuang', () => {
    assert(!places.some((p) => p.name === 'Apotek Sehat'), 'apotek lolos');
  });
  await t('POI tanpa koordinat dibuang', () => {
    assert(!places.some((p) => p.name === 'Tanpa Koordinat'), 'relation tanpa koordinat lolos');
  });
  await t('duplikat nama+kategori di-dedupe', () => {
    const kopi = places.filter((p) => p.name === 'Kopi Sudut');
    assert(kopi.length === 1, `"Kopi Sudut" muncul ${kopi.length}x, harusnya 1`);
  });
  await t('nama lokal (name:id) diprioritaskan', () => {
    const m = places.find((p) => p.id === 'n1001');
    assert(
      m.name === 'Museum Geologi Bandung',
      `nama "${m.name}", harusnya pakai name:id`
    );
    return m.name;
  });
  await t('format id stabil (n/w/r + osm id)', () => {
    assert(
      places.every((p) => /^[nwr]\d+$/.test(p.id)),
      'ada id tidak sesuai format'
    );
    return places.map((p) => p.id).join(' ');
  });
  await t('way pakai center sebagai koordinat', () => {
    const taman = places.find((p) => p.id === 'w2002');
    assert(taman && taman.lat === -6.899, `koordinat way salah: ${taman?.lat}`);
    return `w2002 @ ${taman.lat},${taman.lng}`;
  });

  console.log(C.d('\n--- Perhitungan jarak (haversine) ---'));

  await t('jarak dihitung & masuk akal', () => {
    const kopi = places.find((p) => p.id === 'n3003');
    const curug = places.find((p) => p.id === 'n5005');
    assert(kopi.distance_m < 100, `kafe ${kopi.distance_m}m, harusnya < 100m`);
    assert(
      curug.distance_m > 3000 && curug.distance_m < 5000,
      `curug ${curug.distance_m}m, harusnya 3-5 km`
    );
    return `kafe ${kopi.distance_m}m, curug ${curug.distance_m}m`;
  });

  await t('radius 2km memfilter POI jauh', async () => {
    const r = await overpass.findNearby({ ...ORIGIN, radiusM: 2000 });
    assert(
      !r.places.some((p) => p.id === 'n5005'),
      'curug (>3km) lolos filter radius 2km'
    );
    assert(
      r.places.every((p) => p.distance_m <= 2000),
      'ada hasil melebihi radius 2000m'
    );
    return `${r.places.length} destinasi dalam 2km (vs ${places.length} dalam 5km)`;
  });

  console.log(C.d('\n--- Cache ---'));

  await t('panggilan kedua dilayani cache', async () => {
    const before = callLog.filter((u) => u.includes('overpass')).length;
    const r = await overpass.findNearby({ ...ORIGIN, radiusM: 5000 });
    const after = callLog.filter((u) => u.includes('overpass')).length;
    assert(r.cached === true, 'flag cached tidak true');
    assert(before === after, `Overpass dipanggil ulang (${before} -> ${after})`);
    return 'tidak ada request keluar tambahan';
  });

  await t('koordinat berdekatan share cache (grid snap)', async () => {
    const before = callLog.filter((u) => u.includes('overpass')).length;
    // geser ~50 m — harus masuk grid yang sama
    await overpass.findNearby({ lat: ORIGIN.lat + 0.0004, lng: ORIGIN.lng, radiusM: 5000 });
    const after = callLog.filter((u) => u.includes('overpass')).length;
    assert(before === after, 'grid snapping tidak bekerja');
    return 'request 50m di sebelah kena cache yang sama';
  });

  console.log(C.d('\n--- Geocoding & cuaca ---'));

  await t('reverse geocoding -> label wilayah', async () => {
    const { location } = await nominatim.reverse(ORIGIN.lat, ORIGIN.lng);
    assert(location.label === 'Coblong, Kota Bandung', `label: ${location.label}`);
    assert(location.city === 'Kota Bandung', `city: ${location.city}`);
    return location.label;
  });

  await t('forward geocoding -> koordinat', async () => {
    const { results } = await nominatim.search('Bandung');
    assert(results.length === 1, `${results.length} hasil`);
    assert(typeof results[0].lat === 'number', 'lat bukan number');
    return `${results[0].label} @ ${results[0].lat},${results[0].lng}`;
  });

  await t('cuaca cerah ter-parse', async () => {
    WET = false;
    const { weather } = await weatherSvc.getWeather(ORIGIN.lat, ORIGIN.lng);
    assert(weather.is_wet === false, 'is_wet harusnya false');
    assert(weather.temperature_c === 26, `suhu ${weather.temperature_c}`);
    assert(weather.hourly_next_6h.length > 0, 'prakiraan per jam kosong');
    assert(weather.daily.length === 3, `${weather.daily.length} hari, harusnya 3`);
    return `${weather.temperature_c}°C ${weather.condition} ${weather.icon}`;
  });

  await t('kode WMO diterjemahkan ke Bahasa Indonesia', () => {
    const { describe } = weatherSvc;
    assert(describe(0).text === 'Cerah', 'kode 0 salah');
    assert(describe(63).text === 'Hujan sedang', 'kode 63 salah');
    assert(describe(95).text === 'Badai petir', 'kode 95 salah');
    return 'cerah / hujan sedang / badai petir';
  });

  console.log(C.d('\n--- Scoring cuaca (Konteks Lingkungan) ---'));

  const cerah = weatherFixture({ wet: false }).current;
  const wCerah = {
    is_wet: false,
    precipitation_mm: 0,
    temperature_c: 26,
    hourly_next_6h: [{ precipitation_probability: 10 }, { precipitation_probability: 10 }, { precipitation_probability: 5 }],
  };
  const wHujan = {
    is_wet: true,
    precipitation_mm: 3.4,
    temperature_c: 24,
    hourly_next_6h: [{ precipitation_probability: 85 }, { precipitation_probability: 85 }, { precipitation_probability: 80 }],
  };

  await t('hujan: indoor skor lebih tinggi dari outdoor', () => {
    const indoor = weatherScore('budaya', wHujan);
    const outdoor = weatherScore('alam', wHujan);
    assert(indoor > outdoor, `indoor=${indoor} tidak > outdoor=${outdoor}`);
    return `budaya=${indoor.toFixed(2)} vs alam=${outdoor.toFixed(2)}`;
  });

  await t('cerah: outdoor skor lebih tinggi dari indoor', () => {
    const indoor = weatherScore('budaya', wCerah);
    const outdoor = weatherScore('alam', wCerah);
    assert(outdoor > indoor, `outdoor=${outdoor} tidak > indoor=${indoor}`);
    return `alam=${outdoor.toFixed(2)} vs budaya=${indoor.toFixed(2)}`;
  });

  await t('panas ekstrem menurunkan skor outdoor', () => {
    const panas = { is_wet: false, precipitation_mm: 0, temperature_c: 36, hourly_next_6h: [] };
    const outdoor = weatherScore('alam', panas);
    const indoor = weatherScore('kuliner', panas);
    assert(indoor > outdoor, `36°C: indoor=${indoor} tidak > outdoor=${outdoor}`);
    return `36°C -> alam=${outdoor.toFixed(2)}, kuliner=${indoor.toFixed(2)}`;
  });

  console.log(C.d('\n--- Ranking rekomendasi ---'));

  const prefAlam = { budaya: 0.2, alam: 1.0, kuliner: 0.3, hiburan: 0.2, belanja: 0.15 };
  const prefBudaya = { budaya: 1.0, alam: 0.2, kuliner: 0.3, hiburan: 0.2, belanja: 0.15 };

  await t('hasil terurut dari skor tertinggi', () => {
    const ranked = rankPlaces(places, prefAlam, wCerah, 5000);
    const s = ranked.map((r) => r.score);
    assert(
      s.every((v, i) => i === 0 || s[i - 1] >= v),
      'tidak terurut'
    );
    return s.map((x) => x.toFixed(3)).join(' > ');
  });

  await t('preferensi alam menaikkan destinasi alam', () => {
    const ranked = rankPlaces(places, prefAlam, wCerah, 5000);
    const idxAlam = ranked.findIndex((r) => r.category === 'alam');
    const idxBudaya = ranked.findIndex((r) => r.category === 'budaya');
    assert(
      idxAlam < idxBudaya,
      `alam di posisi ${idxAlam}, budaya di ${idxBudaya} — preferensi tidak berpengaruh`
    );
    return `#1 = ${ranked[0].name} (${ranked[0].category})`;
  });

  await t('preferensi budaya menghasilkan urutan berbeda', () => {
    const a = rankPlaces(places, prefAlam, wCerah, 5000).map((r) => r.id);
    const b = rankPlaces(places, prefBudaya, wCerah, 5000).map((r) => r.id);
    assert(a.join() !== b.join(), 'urutan identik walau preferensi beda');
    const topB = rankPlaces(places, prefBudaya, wCerah, 5000)[0];
    return `pref budaya -> #1 = ${topB.name} (${topB.category})`;
  });

  await t('cuaca mengubah urutan (cerah vs hujan)', () => {
    const kering = rankPlaces(places, prefAlam, wCerah, 5000).map((r) => r.id);
    const basah = rankPlaces(places, prefAlam, wHujan, 5000).map((r) => r.id);
    assert(kering.join() !== basah.join(), 'urutan tidak berubah saat hujan');
    const topBasah = rankPlaces(places, prefAlam, wHujan, 5000)[0];
    return `hujan -> #1 = ${topBasah.name} (${topBasah.category})`;
  });

  await t('score_breakdown jumlahnya = score total', () => {
    const r = rankPlaces(places, prefAlam, wCerah, 5000)[0];
    const sum = Object.values(r.score_breakdown).reduce((a, b) => a + b, 0);
    assert(
      Math.abs(sum - r.score) < 0.001,
      `breakdown ${sum.toFixed(4)} != score ${r.score}`
    );
    return `${r.score} = ${Object.entries(r.score_breakdown)
      .map(([k, v]) => `${k} ${v}`)
      .join(' + ')}`;
  });

  await t('alasan rekomendasi dihasilkan', () => {
    const ranked = rankPlaces(places, prefAlam, wCerah, 5000);
    assert(
      ranked.some((r) => r.reasons.length > 0),
      'tidak ada alasan di seluruh hasil'
    );
    const r = ranked.find((x) => x.reasons.length > 0);
    return `${r.name}: ${r.reasons.join('; ')}`;
  });

  await t('skor cuaca indoor naik saat hujan (per destinasi)', () => {
    const kering = rankPlaces(places, prefAlam, wCerah, 5000);
    const basah = rankPlaces(places, prefAlam, wHujan, 5000);
    const kafeKering = kering.find((r) => r.id === 'n3003').score_breakdown.weather;
    const kafeBasah = basah.find((r) => r.id === 'n3003').score_breakdown.weather;
    assert(kafeBasah > kafeKering, `kafe: hujan=${kafeBasah} tidak > cerah=${kafeKering}`);
    return `komponen cuaca kafe: cerah ${kafeKering} -> hujan ${kafeBasah}`;
  });

  console.log(C.d('\n--- Detail destinasi ---'));

  await t('getPlaceById mengembalikan raw_tags', async () => {
    const { place } = await overpass.getPlaceById('n1001');
    assert(place.name === 'Museum Geologi Bandung', `nama ${place.name}`);
    assert(place.raw_tags, 'raw_tags tidak ada');
    assert(place.distance_m === undefined, 'distance_m harusnya tidak ada di detail');
    return `${place.name}, ${Object.keys(place.raw_tags).length} tag`;
  });

  await t('place_id invalid -> error 400', async () => {
    try {
      await overpass.getPlaceById('abc');
      throw new Error('seharusnya throw');
    } catch (e) {
      assert(e.status === 400, `status ${e.status}`);
      return e.message;
    }
  });

  console.log(C.d('\n--- Endpoint HTTP end-to-end (dengan fixture) ---'));

  // Nyalakan server di proses yang sama supaya stub fetch berlaku
  const app = require('../src/index');
  const PORT = 3099;
  const server = app.listen(PORT);
  await new Promise((r) => server.once('listening', r));
  const B = `http://127.0.0.1:${PORT}`;

  const hit = async (path, opts = {}) => {
    const res = await realFetch(`${B}${path}`, {
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      method: opts.method || 'GET',
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };

  await t('GET /api/places/nearby lewat HTTP', async () => {
    const r = await hit(`/api/places/nearby?lat=${ORIGIN.lat}&lng=${ORIGIN.lng}&radius=5000`);
    assert(r.status === 200, `status ${r.status}`);
    assert(r.body.total_found > 0, 'tidak ada hasil');
    assert(r.body.radius_m === 5000, `radius ${r.body.radius_m}`);
    assert(r.body.category_counts, 'category_counts tidak ada');
    assert(r.body.meta.attribution.includes('OpenStreetMap'), 'atribusi OSM tidak ada');
    const d = r.body.places.map((p) => p.distance_m);
    assert(d.every((v, i) => i === 0 || d[i - 1] <= v), 'tidak terurut terdekat');
    return `${r.body.total_found} destinasi, counts: ${JSON.stringify(r.body.category_counts)}`;
  });

  await t('GET /api/context lewat HTTP', async () => {
    const r = await hit(`/api/context?lat=${ORIGIN.lat}&lng=${ORIGIN.lng}`);
    assert(r.status === 200, `status ${r.status}`);
    assert(r.body.location.label === 'Coblong, Kota Bandung', 'lokasi salah');
    assert(r.body.weather.temperature_c === 26, 'suhu salah');
    assert(r.body.advisory, 'advisory tidak ada');
    assert(r.body.best_window_6h, 'best_window_6h tidak ada');
    return `${r.body.location.label} | ${r.body.weather.temperature_c}°C | ${r.body.advisory.message}`;
  });

  await t('GET /api/recommendations anonim lewat HTTP', async () => {
    const r = await hit(`/api/recommendations?lat=${ORIGIN.lat}&lng=${ORIGIN.lng}`);
    assert(r.status === 200, `status ${r.status}`);
    assert(r.body.personalized === false, 'anonim kok personalized');
    assert(r.body.recommendations.length > 0, 'tidak ada rekomendasi');
    assert(r.body.weather_context, 'weather_context tidak ada');
    return `top: ${r.body.recommendations[0].name} (${r.body.recommendations[0].score})`;
  });

  // Daftar user + survey, lalu cek personalisasi lewat HTTP
  const em = `pipe-${Date.now()}@test.local`;
  const reg = await hit('/api/auth/register', {
    method: 'POST',
    body: { email: em, password: 'rahasia123', name: 'Pipeline' },
  });
  const tok = reg.body.token;
  await hit('/api/survey/submit', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}` },
    body: {
      answers: [
        { question_id: 'q1', option_id: 'b' },
        { question_id: 'q2', option_id: 'b' },
        { question_id: 'q3', option_id: 'b' },
        { question_id: 'q4', option_id: 'b' },
      ],
    },
  });

  await t('rekomendasi login = terpersonalisasi lewat HTTP', async () => {
    const r = await hit(`/api/recommendations?lat=${ORIGIN.lat}&lng=${ORIGIN.lng}`, {
      headers: { Authorization: `Bearer ${tok}` },
    });
    assert(r.status === 200, `status ${r.status}`);
    assert(r.body.personalized === true, 'tidak terpersonalisasi');
    assert(r.body.traveler_type === 'Pencinta Alam', `tipe ${r.body.traveler_type}`);
    assert(r.body.preferences_used.alam === 1, `bobot alam ${r.body.preferences_used.alam}`);
    assert(
      r.body.recommendations[0].category === 'alam',
      `#1 kategori ${r.body.recommendations[0].category}, harusnya alam`
    );
    return `${r.body.traveler_type} -> #1 ${r.body.recommendations[0].name}`;
  });

  await t('GET /api/recommendations/dashboard lewat HTTP', async () => {
    const r = await hit(`/api/recommendations/dashboard?lat=${ORIGIN.lat}&lng=${ORIGIN.lng}`, {
      headers: { Authorization: `Bearer ${tok}` },
    });
    assert(r.status === 200, `status ${r.status}`);
    assert(r.body.location, 'location tidak ada');
    assert(r.body.weather, 'weather tidak ada');
    assert(r.body.stats, 'stats tidak ada');
    assert(r.body.recommendations.length > 0, 'rekomendasi kosong');
    assert(r.body.meta.degraded_sources.length === 0, 'ada sumber degraded padahal fixture OK');
    return `${r.body.location.label}, ${r.body.weather.temperature_c}°C, ${r.body.total_nearby} destinasi, ${r.body.recommendations.length} rekomendasi`;
  });

  await t('simpan destinasi real lalu muncul di /saved', async () => {
    const post = await hit('/api/saved', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tok}` },
      body: { place_id: 'n1001' },
    });
    assert(post.status === 201, `status ${post.status}`);
    const list = await hit('/api/saved', { headers: { Authorization: `Bearer ${tok}` } });
    assert(list.body.total === 1, `total ${list.body.total}`);
    const item = list.body.saved[0];
    assert(item.name === 'Museum Geologi Bandung', `snapshot nama: ${item.name}`);
    assert(item.category === 'budaya', `snapshot kategori: ${item.category}`);
    return `snapshot tersimpan: ${item.name} (${item.category})`;
  });

  await t('flag saved muncul di rekomendasi', async () => {
    const r = await hit(`/api/recommendations?lat=${ORIGIN.lat}&lng=${ORIGIN.lng}`, {
      headers: { Authorization: `Bearer ${tok}` },
    });
    const museum = r.body.recommendations.find((p) => p.id === 'n1001');
    assert(museum && museum.saved === true, 'flag saved tidak true untuk n1001');
    return 'n1001 ditandai saved';
  });

  await t('rencana + outlook cuaca menghasilkan peringatan', async () => {
    WET = true;
    // bersihkan cache cuaca supaya fixture hujan terbaca
    const dbx = require('../src/db');
    dbx.prepare("DELETE FROM api_cache WHERE key LIKE 'openmeteo%'").run();

    const besok = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const mk = await hit('/api/plans', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tok}` },
      body: { place_id: 'w2002', planned_date: besok },
    });
    assert(mk.status === 201, `status ${mk.status}`);

    // simpan juga sebagai bookmark supaya kategori (alam) terdeteksi outlook
    await hit('/api/saved', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tok}` },
      body: { place_id: 'w2002' },
    });

    const out = await hit('/api/plans/outlook', {
      headers: { Authorization: `Bearer ${tok}` },
    });
    assert(out.status === 200, `status ${out.status}`);
    const plan = out.body.plans.find((p) => p.place_id === 'w2002');
    assert(plan, 'rencana tidak ada di outlook');
    assert(plan.forecast, 'prakiraan tidak ada');
    assert(plan.alert, 'tidak ada peringatan padahal hujan 80% & destinasi outdoor');
    WET = false;
    return `${plan.place_name}: ${plan.alert.level} — ${plan.alert.message}`;
  });

  await t('advisory berubah saat hujan', async () => {
    WET = true;
    const dbx = require('../src/db');
    dbx.prepare("DELETE FROM api_cache WHERE key LIKE 'openmeteo%'").run();
    const r = await hit(`/api/context?lat=${ORIGIN.lat}&lng=${ORIGIN.lng}`);
    assert(r.body.advisory.level === 'warn', `level ${r.body.advisory.level}`);
    assert(r.body.weather.is_wet === true, 'is_wet false padahal hujan');
    WET = false;
    return r.body.advisory.message;
  });

  server.close();

  console.log(`\n${'='.repeat(55)}`);
  console.log(`${C.g(`${pass} PASS`)}  ${fail ? C.r(`${fail} FAIL`) : `${fail} FAIL`}`);
  console.log(
    C.d(`\nRequest keluar yang distub: ${[...new Set(callLog)].length} host unik`)
  );
  console.log('');
  process.exit(fail > 0 ? 1 : 0);
})();
