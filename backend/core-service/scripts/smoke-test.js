#!/usr/bin/env node
/**
 * Smoke test end-to-end.
 *
 * Jalankan SETELAH service hidup:
 *   BASE=http://localhost:3000 node scripts/smoke-test.js
 *   BASE=https://sabeb.stei.fun/api node scripts/smoke-test.js
 *
 * Test yang butuh internet (Overpass/Nominatim/Open-Meteo) akan di-skip
 * otomatis kalau upstream tidak bisa dihubungi, supaya bisa dipakai juga
 * di lingkungan tanpa akses keluar.
 */

const BASE = (process.env.BASE || 'http://localhost:3000').replace(/\/$/, '');
// Titik uji: sekitar ITB Bandung
const LAT = process.env.TEST_LAT || '-6.8915';
const LNG = process.env.TEST_LNG || '107.6107';

let pass = 0;
let fail = 0;
let skip = 0;

const c = {
  g: (s) => `\x1b[32m${s}\x1b[0m`,
  r: (s) => `\x1b[31m${s}\x1b[0m`,
  y: (s) => `\x1b[33m${s}\x1b[0m`,
  d: (s) => `\x1b[90m${s}\x1b[0m`,
};

async function req(method, path, { body, token, headers = {} } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Client-Id': 'smoke-test',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* non-json */
  }
  return { status: res.status, body: json, headers: res.headers };
}

async function test(name, fn, { needsNet = false } = {}) {
  try {
    const result = await fn();
    if (result === 'skip') {
      skip++;
      console.log(`${c.y('SKIP')} ${name} ${c.d('(upstream tidak tersedia)')}`);
      return;
    }
    pass++;
    console.log(`${c.g('PASS')} ${name}${result ? c.d(`  ${result}`) : ''}`);
  } catch (err) {
    if (needsNet && /503|fetch failed|upstream|ENOTFOUND|timeout/i.test(err.message)) {
      skip++;
      console.log(`${c.y('SKIP')} ${name} ${c.d(`(${err.message.slice(0, 60)})`)}`);
      return;
    }
    fail++;
    console.log(`${c.r('FAIL')} ${name}\n     ${err.message}`);
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

(async () => {
  console.log(`\n=== SMOKE TEST DELIGHT TRAVEL v2 ===`);
  console.log(`Base: ${BASE}`);
  console.log(`Titik uji: ${LAT}, ${LNG}\n`);

  /* ---------------------- 1. META & HEALTH ---------------------- */
  console.log(c.d('--- Meta & Health ---'));

  await test('GET /health', async () => {
    const r = await req('GET', '/health');
    assert(r.status === 200, `status ${r.status}`);
    assert(r.body.status === 'ok', `status body: ${r.body.status}`);
    assert(r.body.version?.startsWith('2.'), `version ${r.body.version} bukan v2`);
    return `v${r.body.version}, uptime ${r.body.uptime_seconds}s`;
  });

  await test('GET / (kontrak API)', async () => {
    const r = await req('GET', '/');
    assert(r.status === 200, `status ${r.status}`);
    assert(Array.isArray(r.body.public_endpoints), 'public_endpoints tidak ada');
    assert(r.body.data_sources?.length >= 3, 'data_sources kurang dari 3');
    return `${r.body.public_endpoints.length} endpoint publik didokumentasikan`;
  });

  await test('GET /places/categories', async () => {
    const r = await req('GET', '/places/categories');
    assert(r.status === 200, `status ${r.status}`);
    assert(r.body.categories.length === 5, `${r.body.categories.length} kategori, harusnya 5`);
    return r.body.categories.map((x) => x.key).join(', ');
  });

  /* ---------------------- 2. VALIDASI INPUT -------------------- */
  console.log(c.d('\n--- Validasi input ---'));

  await test('nearby tanpa lat/lng -> 400', async () => {
    const r = await req('GET', '/places/nearby');
    assert(r.status === 400, `status ${r.status}`);
    return r.body.message;
  });

  await test('nearby lat di luar rentang -> 400', async () => {
    const r = await req('GET', '/places/nearby?lat=999&lng=107');
    assert(r.status === 400, `status ${r.status}`);
    return r.body.message;
  });

  await test('nearby kategori ngawur -> 400', async () => {
    const r = await req('GET', `/places/nearby?lat=${LAT}&lng=${LNG}&category=ngawur`);
    assert(r.status === 400, `status ${r.status}`);
    return r.body.message;
  });

  await test('place_id format salah -> 400', async () => {
    const r = await req('GET', '/places/bukan-id-valid');
    assert(r.status === 400, `status ${r.status}`);
    return r.body.message;
  });

  await test('endpoint tidak ada -> 404', async () => {
    const r = await req('GET', '/tidak/ada');
    assert(r.status === 404, `status ${r.status}`);
    return r.body.error;
  });

  /* ---------------------- 3. SURVEY ---------------------------- */
  console.log(c.d('\n--- Survey onboarding ---'));

  let questions;
  await test('GET /survey/questions', async () => {
    const r = await req('GET', '/survey/questions');
    assert(r.status === 200, `status ${r.status}`);
    assert(r.body.questions.length === 6, `${r.body.questions.length} pertanyaan, harusnya 6`);
    r.body.questions.forEach((q) => {
      assert(q.options.length >= 2, `${q.id} punya < 2 opsi`);
    });
    questions = r.body.questions;
    return `${r.body.questions.length} pertanyaan, ${r.body.traveler_types.length} tipe traveler`;
  });

  /* ---------------------- 4. AUTH ------------------------------ */
  console.log(c.d('\n--- Auth ---'));

  const email = `smoke-${Date.now()}@test.local`;
  let token;

  await test('register email invalid -> 400', async () => {
    const r = await req('POST', '/auth/register', {
      body: { email: 'bukan-email', password: 'rahasia123' },
    });
    assert(r.status === 400, `status ${r.status}`);
    return r.body.message;
  });

  await test('register password pendek -> 400', async () => {
    const r = await req('POST', '/auth/register', {
      body: { email, password: '123' },
    });
    assert(r.status === 400, `status ${r.status}`);
    return r.body.message;
  });

  await test('POST /auth/register', async () => {
    const r = await req('POST', '/auth/register', {
      body: { email, password: 'rahasia123', name: 'Smoke Test' },
    });
    assert(r.status === 201, `status ${r.status}: ${JSON.stringify(r.body)}`);
    assert(r.body.token, 'token tidak ada');
    assert(r.body.next_step === 'survey', `next_step ${r.body.next_step}, harusnya survey`);
    assert(r.body.user.onboarded === false, 'user baru harusnya onboarded=false');
    token = r.body.token;
    return `user #${r.body.user.id}, next_step=${r.body.next_step}`;
  });

  await test('register email duplikat -> 409', async () => {
    const r = await req('POST', '/auth/register', {
      body: { email, password: 'rahasia123' },
    });
    assert(r.status === 409, `status ${r.status}`);
    return r.body.message;
  });

  await test('login password salah -> 401', async () => {
    const r = await req('POST', '/auth/login', {
      body: { email, password: 'salahbanget' },
    });
    assert(r.status === 401, `status ${r.status}`);
    return r.body.message;
  });

  await test('POST /auth/login', async () => {
    const r = await req('POST', '/auth/login', {
      body: { email, password: 'rahasia123' },
    });
    assert(r.status === 200, `status ${r.status}`);
    assert(r.body.token, 'token tidak ada');
    return `next_step=${r.body.next_step}`;
  });

  await test('GET /auth/me tanpa token -> 401', async () => {
    const r = await req('GET', '/auth/me');
    assert(r.status === 401, `status ${r.status}`);
    return r.body.error;
  });

  await test('GET /auth/me dengan token', async () => {
    const r = await req('GET', '/auth/me', { token });
    assert(r.status === 200, `status ${r.status}`);
    assert(r.body.user.email === email, 'email tidak cocok');
    return r.body.user.email;
  });

  /* ---------------------- 5. SUBMIT SURVEY --------------------- */
  console.log(c.d('\n--- Submit survey & personalisasi ---'));

  await test('survey/result sebelum isi -> 404', async () => {
    const r = await req('GET', '/survey/result', { token });
    assert(r.status === 404, `status ${r.status}`);
    return r.body.next_step;
  });

  await test('submit survey jawaban kosong -> 400', async () => {
    const r = await req('POST', '/survey/submit', { token, body: { answers: [] } });
    assert(r.status === 400, `status ${r.status}`);
    return r.body.message;
  });

  await test('POST /survey/submit (profil pencinta alam)', async () => {
    // q1=b, q2=b, q3=b -> alam dominan; q4=c -> radius 10 km
    const answers = [
      { question_id: 'q1', option_id: 'b' },
      { question_id: 'q2', option_id: 'b' },
      { question_id: 'q3', option_id: 'b' },
      { question_id: 'q4', option_id: 'c' },
      { question_id: 'q5', option_id: 'b' },
      { question_id: 'q6', option_id: 'b' },
    ];
    const r = await req('POST', '/survey/submit', { token, body: { answers } });
    assert(r.status === 200, `status ${r.status}: ${JSON.stringify(r.body)}`);
    assert(
      r.body.traveler_type.key === 'alam',
      `tipe terdeteksi ${r.body.traveler_type.key}, harusnya alam`
    );
    assert(
      r.body.preferences.alam === 1,
      `bobot alam ${r.body.preferences.alam}, harusnya 1 (tertinggi)`
    );
    assert(
      r.body.max_radius_m === 10000,
      `radius ${r.body.max_radius_m}, harusnya 10000 dari jawaban q4=c`
    );
    assert(r.body.next_step === 'dashboard', 'next_step harusnya dashboard');
    return `${r.body.traveler_type.label}, radius ${r.body.max_radius_m}m`;
  });

  await test('scoring survey berbeda -> tipe berbeda', async () => {
    const email2 = `smoke2-${Date.now()}@test.local`;
    const reg = await req('POST', '/auth/register', {
      body: { email: email2, password: 'rahasia123' },
    });
    const t2 = reg.body.token;
    const answers = [
      { question_id: 'q1', option_id: 'c' },
      { question_id: 'q2', option_id: 'c' },
      { question_id: 'q3', option_id: 'c' },
      { question_id: 'q6', option_id: 'c' },
    ];
    const r = await req('POST', '/survey/submit', { token: t2, body: { answers } });
    assert(r.status === 200, `status ${r.status}`);
    assert(
      r.body.traveler_type.key === 'kuliner',
      `tipe ${r.body.traveler_type.key}, harusnya kuliner`
    );
    return `${r.body.traveler_type.label} (bobot kuliner ${r.body.preferences.kuliner})`;
  });

  await test('GET /survey/result setelah isi', async () => {
    const r = await req('GET', '/survey/result', { token });
    assert(r.status === 200, `status ${r.status}`);
    assert(r.body.traveler_type, 'traveler_type tidak ada');
    return r.body.traveler_type;
  });

  await test('PATCH /survey/preferences', async () => {
    const r = await req('PATCH', '/survey/preferences', {
      token,
      body: { preferences: { budaya: 0.95, alam: 0.2 }, max_radius_m: 3000 },
    });
    assert(r.status === 200, `status ${r.status}`);
    assert(r.body.preferences.budaya === 0.95, 'bobot budaya tidak tersimpan');
    return `budaya=${r.body.preferences.budaya}, alam=${r.body.preferences.alam}`;
  });

  await test('PATCH preferences kategori invalid -> 400', async () => {
    const r = await req('PATCH', '/survey/preferences', {
      token,
      body: { preferences: { ngawur: 1 } },
    });
    assert(r.status === 400, `status ${r.status}`);
    return r.body.message;
  });

  /* ---------------------- 6. RATE LIMIT HEADER ----------------- */
  console.log(c.d('\n--- Rate limit ---'));

  await test('header X-RateLimit-* terkirim', async () => {
    const r = await req('GET', '/places/nearby?lat=0&lng=0&radius=200');
    const limit = r.headers.get('x-ratelimit-limit');
    assert(limit, 'header X-RateLimit-Limit tidak ada');
    return `limit=${limit}, remaining=${r.headers.get('x-ratelimit-remaining')}`;
  });

  /* ---------------------- 7. EXTERNAL API --------------------- */
  console.log(c.d('\n--- Integrasi API eksternal (butuh internet) ---'));

  let samplePlaceId;

  await test(
    'GET /context (Nominatim + Open-Meteo)',
    async () => {
      const r = await req('GET', `/context?lat=${LAT}&lng=${LNG}`);
      if (r.status === 503) return 'skip';
      assert(r.status === 200, `status ${r.status}: ${JSON.stringify(r.body)}`);
      const deg = r.body.meta?.degraded_sources || [];
      if (deg.length === 2) return 'skip';
      const bits = [];
      if (r.body.location) bits.push(`lokasi: ${r.body.location.label}`);
      if (r.body.weather)
        bits.push(`${r.body.weather.temperature_c}°C ${r.body.weather.condition}`);
      assert(bits.length > 0, 'tidak ada data lokasi maupun cuaca');
      return bits.join(' | ');
    },
    { needsNet: true }
  );

  await test(
    'GET /places/nearby radius 5km (Overpass)',
    async () => {
      const r = await req('GET', `/places/nearby?lat=${LAT}&lng=${LNG}&radius=5000&limit=5`);
      if (r.status === 503) return 'skip';
      assert(r.status === 200, `status ${r.status}: ${JSON.stringify(r.body)?.slice(0, 200)}`);
      assert(Array.isArray(r.body.places), 'places bukan array');
      assert(r.body.total_found > 0, 'tidak ada destinasi ditemukan — cek query Overpass');
      assert(r.body.radius_m === 5000, `radius_m ${r.body.radius_m}`);

      const p = r.body.places[0];
      assert(p.id && /^[nwr]\d+$/.test(p.id), `format id salah: ${p.id}`);
      assert(p.name, 'destinasi tanpa nama');
      assert(p.category, 'destinasi tanpa kategori');
      assert(typeof p.lat === 'number' && typeof p.lng === 'number', 'koordinat invalid');
      assert(p.distance_m <= 5000, `jarak ${p.distance_m}m melebihi radius`);
      assert(p.source === 'openstreetmap', `source ${p.source}`);

      // Pastikan terurut dari terdekat
      const d = r.body.places.map((x) => x.distance_m);
      assert(
        d.every((v, i) => i === 0 || d[i - 1] <= v),
        'hasil tidak terurut dari terdekat'
      );

      samplePlaceId = p.id;
      return `${r.body.total_found} destinasi, terdekat: ${p.name} (${p.distance_m}m, ${p.category})`;
    },
    { needsNet: true }
  );

  await test(
    'nearby cache hit (panggilan kedua lebih cepat)',
    async () => {
      const t0 = Date.now();
      const r = await req('GET', `/places/nearby?lat=${LAT}&lng=${LNG}&radius=5000&limit=5`);
      const ms = Date.now() - t0;
      if (r.status !== 200) return 'skip';
      assert(r.body.meta.cached === true, 'panggilan kedua tidak kena cache');
      return `${ms}ms, cached=${r.body.meta.cached}`;
    },
    { needsNet: true }
  );

  await test(
    'filter kategori bekerja',
    async () => {
      const r = await req(
        'GET',
        `/places/nearby?lat=${LAT}&lng=${LNG}&radius=5000&category=kuliner&limit=10`
      );
      if (r.status !== 200) return 'skip';
      assert(
        r.body.places.every((p) => p.category === 'kuliner'),
        'ada hasil di luar kategori kuliner'
      );
      return `${r.body.places.length} destinasi kuliner`;
    },
    { needsNet: true }
  );

  await test(
    'GET /places/:id (detail)',
    async () => {
      if (!samplePlaceId) return 'skip';
      const r = await req('GET', `/places/${samplePlaceId}`);
      if (r.status === 503) return 'skip';
      assert(r.status === 200, `status ${r.status}`);
      assert(r.body.place.id === samplePlaceId, 'id tidak cocok');
      assert(r.body.place.raw_tags, 'raw_tags tidak ada di detail');
      return `${r.body.place.name} (${Object.keys(r.body.place.raw_tags).length} tag OSM)`;
    },
    { needsNet: true }
  );

  await test(
    'GET /recommendations (anonim)',
    async () => {
      const r = await req('GET', `/recommendations?lat=${LAT}&lng=${LNG}&limit=5`);
      if (r.status === 503) return 'skip';
      assert(r.status === 200, `status ${r.status}`);
      assert(r.body.personalized === false, 'anonim seharusnya personalized=false');
      assert(r.body.recommendations.length > 0, 'tidak ada rekomendasi');

      const s = r.body.recommendations.map((x) => x.score);
      assert(
        s.every((v, i) => i === 0 || s[i - 1] >= v),
        'rekomendasi tidak terurut dari skor tertinggi'
      );
      const top = r.body.recommendations[0];
      assert(top.score_breakdown, 'score_breakdown tidak ada');
      return `top: ${top.name} (skor ${top.score}) — ${top.reasons.join('; ')}`;
    },
    { needsNet: true }
  );

  await test(
    'GET /recommendations (login = personalisasi)',
    async () => {
      const r = await req('GET', `/recommendations?lat=${LAT}&lng=${LNG}&limit=5`, { token });
      if (r.status === 503) return 'skip';
      assert(r.status === 200, `status ${r.status}`);
      assert(r.body.personalized === true, 'login seharusnya personalized=true');
      assert(r.body.preferences_used, 'preferences_used tidak ada');
      // user ini sudah di-PATCH jadi budaya=0.95
      assert(
        r.body.preferences_used.budaya === 0.95,
        `bobot budaya ${r.body.preferences_used.budaya}`
      );
      return `radius ${r.body.radius_m}m, bobot budaya ${r.body.preferences_used.budaya}`;
    },
    { needsNet: true }
  );

  await test(
    'personalisasi mengubah urutan hasil',
    async () => {
      const anon = await req('GET', `/recommendations?lat=${LAT}&lng=${LNG}&limit=10&radius=5000`);
      const auth = await req('GET', `/recommendations?lat=${LAT}&lng=${LNG}&limit=10&radius=5000`, {
        token,
      });
      if (anon.status !== 200 || auth.status !== 200) return 'skip';
      const a = anon.body.recommendations.map((x) => x.id).join(',');
      const b = auth.body.recommendations.map((x) => x.id).join(',');
      // Tidak dijamin selalu beda (kalau area homogen), jadi ini informatif saja
      return a === b ? 'urutan sama (area homogen)' : 'urutan berbeda sesuai preferensi';
    },
    { needsNet: true }
  );

  await test(
    'GET /recommendations/dashboard (satu panggilan)',
    async () => {
      const r = await req('GET', `/recommendations/dashboard?lat=${LAT}&lng=${LNG}`, { token });
      if (r.status === 503) return 'skip';
      assert(r.status === 200, `status ${r.status}`);
      assert(r.body.coordinates, 'coordinates tidak ada');
      assert(r.body.stats, 'stats tidak ada untuk user login');
      assert(r.body.category_counts, 'category_counts tidak ada');
      const parts = [];
      if (r.body.location) parts.push(r.body.location.label);
      if (r.body.weather) parts.push(`${r.body.weather.temperature_c}°C`);
      parts.push(`${r.body.total_nearby} destinasi`);
      return parts.join(' | ');
    },
    { needsNet: true }
  );

  await test(
    'GET /context/search (forward geocoding)',
    async () => {
      const r = await req('GET', '/context/search?q=Bandung');
      if (r.status === 503) return 'skip';
      assert(r.status === 200, `status ${r.status}`);
      assert(r.body.results.length > 0, 'tidak ada hasil pencarian');
      return `${r.body.results.length} hasil, pertama: ${r.body.results[0].label}`;
    },
    { needsNet: true }
  );

  /* ---------------------- 8. SAVED & PLANS -------------------- */
  console.log(c.d('\n--- Tersimpan & rencana kunjungan ---'));

  await test('GET /saved kosong', async () => {
    const r = await req('GET', '/saved', { token });
    assert(r.status === 200, `status ${r.status}`);
    assert(r.body.total === 0, `total ${r.body.total}, harusnya 0`);
    return 'daftar kosong';
  });

  await test('POST /saved place_id invalid -> 400', async () => {
    const r = await req('POST', '/saved', { token, body: { place_id: 'xxx' } });
    assert(r.status === 400, `status ${r.status}`);
    return r.body.message;
  });

  const testPlaceId = 'n1';
  await test('POST /saved lalu GET', async () => {
    const r = await req('POST', '/saved', { token, body: { place_id: testPlaceId } });
    assert(r.status === 201, `status ${r.status}`);
    const list = await req('GET', '/saved', { token });
    assert(list.body.total === 1, `total ${list.body.total}`);
    return `tersimpan: ${testPlaceId}`;
  });

  await test('DELETE /saved/:id', async () => {
    const r = await req('DELETE', `/saved/${testPlaceId}`, { token });
    assert(r.status === 200, `status ${r.status}`);
    const list = await req('GET', '/saved', { token });
    assert(list.body.total === 0, `total ${list.body.total} setelah hapus`);
    return 'terhapus';
  });

  await test('DELETE /saved yang tidak ada -> 404', async () => {
    const r = await req('DELETE', '/saved/n999999999', { token });
    assert(r.status === 404, `status ${r.status}`);
    return r.body.error;
  });

  await test('POST /plans tanggal invalid -> 400', async () => {
    const r = await req('POST', '/plans', {
      token,
      body: { place_id: 'n1', planned_date: '05-12-2026' },
    });
    assert(r.status === 400, `status ${r.status}`);
    return r.body.message;
  });

  await test('POST /plans jam invalid -> 400', async () => {
    const r = await req('POST', '/plans', {
      token,
      body: { place_id: 'n1', planned_date: '2026-12-05', planned_time: '25:00' },
    });
    assert(r.status === 400, `status ${r.status}`);
    return r.body.message;
  });

  let planId;
  await test('POST /plans', async () => {
    const r = await req('POST', '/plans', {
      token,
      body: {
        place_id: 'n1',
        planned_date: '2026-12-05',
        planned_time: '09:30',
        note: 'test rencana',
      },
    });
    assert(r.status === 201, `status ${r.status}`);
    assert(r.body.plan.id, 'plan.id tidak ada');
    planId = r.body.plan.id;
    return `rencana #${planId} pada ${r.body.plan.planned_date} ${r.body.plan.planned_time}`;
  });

  await test('PATCH /plans/:id', async () => {
    const r = await req('PATCH', `/plans/${planId}`, {
      token,
      body: { planned_date: '2026-12-07', status: 'planned' },
    });
    assert(r.status === 200, `status ${r.status}`);
    assert(r.body.plan.planned_date === '2026-12-07', 'tanggal tidak berubah');
    return `tanggal diubah ke ${r.body.plan.planned_date}`;
  });

  await test('PATCH /plans status invalid -> 400', async () => {
    const r = await req('PATCH', `/plans/${planId}`, { token, body: { status: 'ngawur' } });
    assert(r.status === 400, `status ${r.status}`);
    return r.body.message;
  });

  await test('GET /plans/outlook', async () => {
    const r = await req('GET', '/plans/outlook', { token });
    assert(r.status === 200, `status ${r.status}`);
    assert(Array.isArray(r.body.plans), 'plans bukan array');
    return `${r.body.total} rencana mendatang`;
  });

  await test('DELETE /plans/:id', async () => {
    const r = await req('DELETE', `/plans/${planId}`, { token });
    assert(r.status === 200, `status ${r.status}`);
    return 'terhapus';
  });

  await test('plans milik user lain tidak terlihat', async () => {
    const email3 = `smoke3-${Date.now()}@test.local`;
    const reg = await req('POST', '/auth/register', {
      body: { email: email3, password: 'rahasia123' },
    });
    const r = await req('GET', '/plans', { token: reg.body.token });
    assert(r.body.total === 0, `user baru melihat ${r.body.total} rencana orang lain`);
    return 'isolasi data per user OK';
  });

  /* ---------------------- HASIL ------------------------------- */
  console.log(`\n${'='.repeat(50)}`);
  console.log(
    `${c.g(`${pass} PASS`)}  ${fail ? c.r(`${fail} FAIL`) : `${fail} FAIL`}  ${
      skip ? c.y(`${skip} SKIP`) : `${skip} SKIP`
    }`
  );
  if (skip > 0) {
    console.log(
      c.d('\nTest SKIP = butuh akses internet ke Overpass/Nominatim/Open-Meteo.')
    );
    console.log(c.d('Jalankan ulang di STB (yang punya internet) untuk verifikasi penuh.'));
  }
  console.log('');
  process.exit(fail > 0 ? 1 : 0);
})();
