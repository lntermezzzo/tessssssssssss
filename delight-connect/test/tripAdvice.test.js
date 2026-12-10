/**
 * Uji layanan integrasi tanpa internet: fetch diganti tiruan yang bentuk
 * responsnya sama dengan API asli Bis.In, OnTime, dan DELIGHT TRAVEL
 * (diambil dari dokumentasi OpenAPI masing-masing dan respons nyata Bis.In 9 Des 2026).
 *
 * Jalankan: npm test
 */

process.env.NODE_ENV = 'test';
process.env.BISIN_API_KEY = 'bisin_test_key';
process.env.ONTIME_API_KEY = 'x'.repeat(32);
process.env.DELIGHT_BASE = 'https://delight.test/api';
process.env.BISIN_BASE = 'https://bisin.test';
process.env.ONTIME_BASE = 'https://ontime.test/api';

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const cache = require('../src/lib/cache');
const { resetBreakers } = require('../src/lib/http');
const calllog = require('../src/lib/calllog');
const { validateArrival, estimateDeparture, nearestStop } = require('../src/services/tripAdvice');

const ITB = { lat: -6.8915, lng: 107.6107 };
const MUSEUM = { id: 'n1001', name: 'Museum Geologi Bandung', category: 'budaya', lat: -6.9008, lng: 107.6214 };

const STOPS = [
  { id: 'xv8s81a9v80lzwa', name: 'Dago Simpang', latitude: -6.8853, longitude: 107.6128 },
  { id: '6vz8rpbs544dwmc', name: 'Gasibu', latitude: -6.9004, longitude: 107.6186 },
  { id: '9uetqngs2hzpctz', name: 'Terminal Cicaheum', latitude: -6.9013, longitude: 107.6582 },
];
const ROUTE_STOPS = [
  { route: 'rC', stop: 'xv8s81a9v80lzwa', sequence: 3 },
  { route: 'rC', stop: '6vz8rpbs544dwmc', sequence: 4 },
  { route: 'rA', stop: '9uetqngs2hzpctz', sequence: 1 },
];
const ROUTES = [
  { id: 'rC', code: 'C', name: 'Antapani - Dago', color: '#F9A825', wilayah: 'timur' },
  { id: 'rA', code: 'A', name: 'Cicaheum - Cibeureum', color: '#1E88E5', wilayah: 'kota' },
];
const ARRIVALS = {
  stop: { id: 'xv8s81a9v80lzwa', name: 'Dago Simpang' },
  arrivals: [
    {
      bus_id: 'p7', plate: 'D 7202 EF',
      route: { id: 'rC', code: 'C', name: 'Antapani - Dago', color: '#F9A825' },
      distance_km: 1.2, eta_minutes: 4,
      occupancy: { current: 6, capacity: 30, percentage: 20, category: 'lengang', updated: '2026-12-09 11:41:00.595Z' },
    },
  ],
};

function prediction(targetArrival) {
  const slot = (dep, dur, meets) => ({ departure: dep, durationMinutes: dur, source: 'osrm', confidence: 'medium', weatherAvailable: true, meetsTarget: meets });
  return {
    targetArrival,
    bufferMinutes: 5,
    slots: [slot('2026-12-10T09:30:00+07:00', 18, true), slot('2026-12-10T09:45:00+07:00', 19, false)],
    latestSafe: slot('2026-12-10T09:30:00+07:00', 18, true),
    fastest: slot('2026-12-10T09:30:00+07:00', 18, true),
  };
}

/** Perilaku tiap layanan bisa diubah per test. */
let behavior;
const seen = [];

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const realFetch = global.fetch;
global.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.startsWith('http://127.0.0.1')) return realFetch(url, opts);
  seen.push({ url: u, headers: opts.headers || {}, method: opts.method || 'GET', body: opts.body });
  const svc = u.includes('bisin.test') ? 'bisin' : u.includes('ontime.test') ? 'ontime' : 'delight';
  const mode = behavior[svc];
  if (mode === 'timeout') {
    await new Promise((_, reject) => opts.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
  }
  if (mode === 'down') throw new TypeError('fetch failed');
  if (mode === 500) return json({ error: 'boom' }, 500);
  if (mode === 401) return json({ message: 'Butuh login (token) atau X-API-Key kelompok yang aktif.', status: 401 }, 401);

  if (svc === 'delight') {
    if (u.includes('/places/n404')) return json({ error: 'not_found' }, 404);
    if (u.includes('/places/')) return json({ place: MUSEUM });
    if (u.includes('/context')) return json({ location: { label: 'Cihaur Geulis, Bandung' }, weather: { temperature_c: 24, condition: 'Cerah Berawan' }, advisory: { level: 'ok', message: 'Cuaca mendukung' } });
  }
  if (svc === 'bisin') {
    if (u.includes('/stops/records')) return json({ items: STOPS, totalItems: STOPS.length });
    if (u.includes('/route_stops/records')) return json({ items: ROUTE_STOPS });
    if (u.includes('/routes/records')) return json({ items: ROUTES });
    if (u.includes('/bisin/arrivals')) return json(ARRIVALS);
  }
  if (svc === 'ontime') {
    if (u.includes('/predict')) return json(prediction(JSON.parse(opts.body).targetArrival));
    if (u.includes('/conditions')) return json({ items: [{ id: 1, lat: -6.9010, lon: 107.6220, kind: 'flood', expires: 1765350000 }] });
  }
  return json({ error: 'unexpected ' + u }, 500);
};

const app = require('../src/index');
let server;
let base;

async function get(path) {
  if (!server) {
    server = http.createServer(app).listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}`;
    server.unref();
  }
  const r = await realFetch(base + path);
  return { status: r.status, body: await r.json() };
}

const ARRIVE = new Date(Date.now() + 3 * 3600 * 1000).toISOString().replace('Z', '+00:00');
const Q = `/trip-advice?place_id=n1001&from_lat=${ITB.lat}&from_lng=${ITB.lng}&arrive_at=${encodeURIComponent(ARRIVE)}`;

beforeEach(() => {
  behavior = { delight: 'ok', bisin: 'ok', ontime: 'ok' };
  seen.length = 0;
  cache.clear();
  resetBreakers();
  calllog.clear();
});

test('semua layanan sehat: tiga API dipakai dalam satu jawaban', async () => {
  const { status, body } = await get(Q);
  assert.equal(status, 200);
  assert.equal(body.destination.name, MUSEUM.name);
  assert.equal(body.departure.source, 'ontime');
  assert.equal(body.departure.recommended.departure_wib, '09:30');
  assert.equal(body.bus.status, 'ok');
  assert.equal(body.bus.origin_stop.name, 'Dago Simpang');
  assert.equal(body.bus.destination_stop.name, 'Gasibu');
  assert.equal(body.bus.direct_route.code, 'C');
  assert.equal(body.bus.arrivals[0].goes_to_destination, true);
  assert.deepEqual(body.conditions.warnings, ['1 laporan banjir di sekitar tujuan']);
  assert.equal(body.weather.weather.temperature_c, 24);
  assert.equal(body.degraded, false);
  assert.match(body.summary, /OnTime/);
  assert.match(body.summary, /bus C/);
});

test('header autentikasi ke mitra benar dan key tidak masuk log', async () => {
  await get(Q);
  const arr = seen.find((s) => s.url.includes('/bisin/arrivals'));
  assert.equal(arr.headers['X-API-Key'], 'bisin_test_key');
  const pred = seen.find((s) => s.url.includes('/predict'));
  assert.equal(pred.headers['X-API-Key'], 'x'.repeat(32));
  assert.equal(pred.method, 'POST');
  const sent = JSON.parse(pred.body);
  assert.deepEqual(sent.origin, [ITB.lat, ITB.lng]);
  assert.equal(sent.vehicle, 'motorcycle');
  const logged = JSON.stringify(calllog.recent(200));
  assert.ok(!logged.includes('bisin_test_key'));
  assert.ok(!logged.includes('x'.repeat(32)));
});

test('OnTime mati: jam berangkat diperkirakan dari jarak, bagian lain tetap ada', async () => {
  behavior.ontime = 'down';
  const { status, body } = await get(Q);
  assert.equal(status, 200);
  assert.equal(body.departure.source, 'estimate');
  assert.equal(body.departure.recommended.confidence, 'low');
  assert.match(body.departure.message, /tidak tersedia/);
  assert.equal(body.conditions.status, 'unavailable');
  assert.equal(body.bus.status, 'ok');
  assert.equal(body.degraded, true);
  assert.equal(body.sources.ontime_predict.ok, false);
});

test('OnTime timeout tidak menahan jawaban lebih dari batas', async () => {
  behavior.ontime = 'timeout';
  const t0 = Date.now();
  const { body } = await get(Q);
  assert.equal(body.departure.source, 'estimate');
  assert.ok(Date.now() - t0 < 25000);
});

test('Bis.In mati: bagian bus diberi pesan, OnTime tetap dipakai', async () => {
  behavior.bisin = 'down';
  const { status, body } = await get(Q);
  assert.equal(status, 200);
  assert.equal(body.bus.status, 'unavailable');
  assert.match(body.bus.message, /Bis\.In/);
  assert.equal(body.departure.source, 'ontime');
});

test('Key Bis.In ditolak (401): pesan jelas, tidak dihitung sebagai layanan mati', async () => {
  behavior.bisin = 'ok';
  // jaringan halte publik sukses, lalu arrivals ditolak
  const orig = global.fetch;
  global.fetch = async (url, opts) => (String(url).includes('/bisin/arrivals') ? json({ message: 'Butuh login', status: 401 }, 401) : orig(url, opts));
  try {
    const { body } = await get(Q);
    assert.equal(body.bus.status, 'arrivals_unavailable');
    assert.match(body.bus.message, /ditolak/);
    assert.equal(body.sources.bisin.arrivals.status, 401);
  } finally {
    global.fetch = orig;
  }
});

test('Data stale dipakai saat Bis.In mati setelah pernah sukses', async () => {
  await get(Q);
  behavior.bisin = 'down';
  cache.set('bisin:network', cache.get('bisin:network').value, -1); // paksa kedaluwarsa
  const { body } = await get(Q);
  assert.equal(body.bus.origin_stop.name, 'Dago Simpang');
  assert.equal(body.sources.bisin.stale, true);
});

test('Circuit breaker: setelah 3 kegagalan, OnTime dilewati tanpa menunggu', async () => {
  behavior.ontime = 500;
  for (let i = 0; i < 2; i++) {
    cache.clear();
    await get(Q);
  }
  const before = seen.filter((s) => s.url.includes('ontime.test')).length;
  cache.clear();
  const { body } = await get(Q);
  const after = seen.filter((s) => s.url.includes('ontime.test')).length;
  assert.equal(body.sources.ontime_predict.error, 'circuit_open');
  assert.equal(after, before, 'tidak ada request baru ke OnTime saat breaker terbuka');
});

test('DELIGHT mati tanpa koordinat cadangan -> 503 dengan pesan', async () => {
  behavior.delight = 'down';
  const { status, body } = await get(Q);
  assert.equal(status, 503);
  assert.match(body.message, /to_lat/);
});

test('DELIGHT mati tetapi to_lat/to_lng dikirim -> tetap jalan', async () => {
  behavior.delight = 'down';
  const { status, body } = await get(`${Q}&to_lat=${MUSEUM.lat}&to_lng=${MUSEUM.lng}&to_name=Museum`);
  assert.equal(status, 200);
  assert.equal(body.destination.source, 'query');
  assert.equal(body.destination.name, 'Museum');
});

test('validasi input', async () => {
  assert.equal((await get('/trip-advice?place_id=n1001')).status, 400);
  assert.equal((await get(`/trip-advice?from_lat=${ITB.lat}&from_lng=${ITB.lng}`)).status, 400);
  assert.equal((await get(`/trip-advice?place_id=abc&from_lat=1&from_lng=1`)).status, 400);
  assert.equal((await get(`${Q}&vehicle=pesawat`)).status, 400);
  assert.equal((await get(`/trip-advice?place_id=n1001&from_lat=1&from_lng=1&arrive_at=2020-01-01T10:00:00%2B07:00`)).status, 400);
  assert.equal((await get(`/trip-advice?place_id=n404&from_lat=1&from_lng=1`)).status, 404);
});

test('validateArrival: default 60+ menit, tolak tanpa zona waktu, tolak > 7 hari', () => {
  const now = new Date('2026-12-10T02:07:00Z'); // 09:07 WIB
  const d = validateArrival(undefined, now);
  assert.equal(d.value, '2026-12-10T10:15:00+07:00');
  assert.equal(validateArrival('2026-12-10T10:00:00', now).ok, false);
  assert.equal(validateArrival('2026-12-20T10:00:00+07:00', now).ok, false);
  assert.equal(validateArrival('2026-12-10T12:00:00+07:00', now).ok, true);
});

test('estimateDeparture dan nearestStop', () => {
  const e = estimateDeparture(ITB, MUSEUM, 'motorcycle', '2026-12-10T10:00:00+07:00');
  assert.ok(e.duration_minutes >= 5);
  assert.equal(e.confidence, 'low');
  const s = nearestStop(STOPS.map((x) => ({ id: x.id, name: x.name, lat: x.latitude, lng: x.longitude, routes: [] })), ITB);
  assert.equal(s.name, 'Dago Simpang');
  assert.ok(s.walk_m > 500 && s.walk_m < 900);
});

test('/stops/nearby dan /logs/recent', async () => {
  const s = await get(`/stops/nearby?lat=${ITB.lat}&lng=${ITB.lng}&limit=2`);
  assert.equal(s.status, 200);
  assert.equal(s.body.stops[0].name, 'Dago Simpang');
  assert.deepEqual(s.body.stops[0].routes, ['C']);
  await get(Q);
  const l = await get('/logs/recent');
  assert.ok(l.body.calls.length > 0);
  assert.ok(l.body.summary.bisin.calls >= 1);
});
