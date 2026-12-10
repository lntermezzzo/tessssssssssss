#!/usr/bin/env node
/**
 * Tes fallback foto destinasi TANPA internet.
 * fetch ke Wikidata / Wikipedia / Commons / Overpass diganti fixture.
 *
 * Jalankan: node scripts/test-photos.js
 */

process.env.JWT_SECRET = process.env.JWT_SECRET || 'photos-test-secret';
process.env.PORT = '3014';
process.env.PHOTO_MIN_GAP_MS = '0';
process.env.DATA_DIR = require('path').join(require('os').tmpdir(), 'dt-photos-test-data');
delete process.env.SERVICE_AREA_ENABLED;
delete process.env.SERVICE_AREA_BBOX;

const fs = require('fs');
const assert = require('assert');
if (fs.existsSync(process.env.DATA_DIR)) fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });

/* ---------------------------- fixture ---------------------------- */

const ITB = { lat: -6.8915, lng: 107.6107 };

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function commonsPage(title, { mime = 'image/jpeg', dist = 10, index = 1, lat = ITB.lat, lon = ITB.lng } = {}) {
  const enc = encodeURIComponent(title.replace(/ /g, '_'));
  return {
    title,
    index,
    coordinates: [{ lat, lon, dist }],
    imageinfo: [
      {
        url: `https://upload.wikimedia.org/x/${enc}`,
        thumburl: `https://upload.wikimedia.org/thumb/x/800px-${enc}`,
        descriptionurl: `https://commons.wikimedia.org/wiki/${enc}`,
        mime,
        extmetadata: {
          Artist: { value: '<a href="//x">Fotografer <b>Bandung</b></a>' },
          LicenseShortName: { value: 'CC BY-SA 4.0' },
          LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/4.0' },
        },
      },
    ],
  };
}

const calls = [];
let failWikidata = false;
let tileItems = []; // isi indeks ubin: { title, lat, lon }
const noCredit = new Set();
let rateLimited = false;
let badTile = false; // Commons membalas 200 tapi berisi galat API, bukan daftar geosearch

/** Titik sejauh `m` meter ke utara dari ITB. */
const north = (m) => ({ lat: ITB.lat + m / 111320, lon: ITB.lng });

const realFetch = global.fetch;
global.fetch = async (input, init) => {
  const url = String(input);
  if (url.startsWith('http://127.0.0.1')) return realFetch(input, init);
  calls.push(url);
  const u = new URL(url);

  if (u.host === 'www.wikidata.org') {
    if (failWikidata) return json({ error: 'boom' }, 500);
    const entity = u.searchParams.get('entity');
    if (entity === 'Q1') {
      return json({ claims: { P18: [{ mainsnak: { datavalue: { value: 'Gedung Sate 2020.jpg' } } }] } });
    }
    return json({ claims: {} });
  }

  if (u.host === 'commons.wikimedia.org') {
    if (rateLimited) return json({ error: { code: 'ratelimited' } }, 429);
    if (u.searchParams.get('list') === 'geosearch') {
      if (badTile) return json({ error: { code: 'internal_api_error', info: 'sibuk' } });
      return json({ query: { geosearch: tileItems.map((it, i) => ({ pageid: i + 1, ns: 6, ...it })) } });
    }
    const pages = u.searchParams.get('titles').split('|').map((title) => {
      const page = commonsPage(title);
      if (noCredit.has(title)) delete page.imageinfo[0].extmetadata.Artist;
      return page;
    });
    return json({ query: { pages } });
  }

  if (u.host.endsWith('wikipedia.org')) {
    if (u.pathname.includes('Museum_Geologi')) {
      return json({
        title: 'Museum Geologi',
        thumbnail: { source: 'https://upload.wikimedia.org/wiki-thumb/museum.jpg' },
        originalimage: { source: 'https://upload.wikimedia.org/wiki/museum.jpg' },
        content_urls: { mobile: { page: 'https://id.m.wikipedia.org/wiki/Museum_Geologi' } },
      });
    }
    return json({ title: 'Kosong' });
  }

  if (/overpass|kumi|interpreter/.test(url)) {
    return json({
      version: 0.6,
      elements: [
        {
          type: 'node',
          id: 777,
          lat: -6.9025,
          lon: 107.6187,
          tags: { tourism: 'museum', name: 'Gedung Sate', wikidata: 'Q1' },
        },
      ],
    });
  }

  throw new Error('fetch tak terduga ke ' + url);
};

/* ----------------------------- tes ------------------------------- */

let passed = 0;
async function t(name, fn) {
  await fn();
  passed++;
  console.log('  ok -', name);
}

(async () => {
  const photos = require('../src/services/photos');
  const cache = require('../src/lib/cache');
  const db = require('../src/db');

  await t('tag OSM image dipakai langsung tanpa memanggil jaringan', async () => {
    calls.length = 0;
    const r = await photos.resolvePhoto('n1', { ...ITB, image: 'https://example.org/a.jpg', category: 'budaya' });
    assert.strictEqual(r.photo.source, 'osm');
    assert.strictEqual(r.photo.url, 'https://example.org/a.jpg');
    assert.strictEqual(calls.length, 0);
  });

  await t('Wikidata P18 -> foto Commons + kredit dan lisensi bersih dari HTML', async () => {
    const r = await photos.resolvePhoto('n2', { ...ITB, wikidata: 'Q1', category: 'budaya' });
    assert.strictEqual(r.photo.source, 'wikidata');
    assert.match(r.photo.url, /800px-File%3AGedung_Sate_2020\.jpg$/);
    assert.strictEqual(r.photo.credit.author, 'Fotografer Bandung');
    assert.strictEqual(r.photo.credit.license, 'CC BY-SA 4.0');
  });

  await t('Wikidata tanpa P18 -> lanjut ke gambar utama Wikipedia', async () => {
    const r = await photos.resolvePhoto('n3', { ...ITB, wikidata: 'Q999', wikipedia: 'id:Museum Geologi' });
    assert.strictEqual(r.photo.source, 'wikipedia');
    assert.strictEqual(r.photo.url, 'https://upload.wikimedia.org/wiki-thumb/museum.jpg');
    assert.ok(r.photo.credit.page_url.includes('wikipedia.org'));
  });

  const setTile = (items) => {
    tileItems = items;
    db.prepare("DELETE FROM api_cache WHERE key LIKE 'photo:tile:%' OR key LIKE 'photo:file:%'").run();
  };

  await t('tanpa tag wiki -> foto Commons <= 50 m (SVG dilewati) dipakai sebagai foto tempat', async () => {
    setTile([
      { title: 'File:Peta.svg', ...north(3) },
      { title: 'File:Jauh.jpg', ...north(40) },
      { title: 'File:Dekat.jpg', ...north(12) },
    ]);
    const r = await photos.resolvePhoto('n4', { ...ITB, category: 'kuliner' });
    assert.strictEqual(r.photo.source, 'commons_geo');
    assert.match(r.photo.title, /Dekat/);
    assert.ok(!r.photo.nearby);
  });

  await t('foto terdekat 120 m: area (way) = foto tempat, titik (node) = "foto sekitar"', async () => {
    setTile([{ title: 'File:Taman.jpg', ...north(120) }]);
    const area = await photos.resolvePhoto('w5', { ...ITB, category: 'alam' });
    assert.strictEqual(area.photo.source, 'commons_geo');
    const node = await photos.resolvePhoto('n5', { ...ITB, category: 'alam' });
    assert.strictEqual(node.photo.source, 'commons_nearby');
    assert.strictEqual(node.photo.nearby, true);
    assert.strictEqual(node.photo.distance_m, 120);
  });

  await t('satu ubin peta = satu panggilan geosearch untuk banyak destinasi', async () => {
    setTile([{ title: 'File:Jalan Ganesha.jpg', ...north(200) }]);
    calls.length = 0;
    await Promise.all(['n30', 'n31', 'n32', 'n33'].map((id, i) =>
      photos.resolvePhoto(id, { lat: ITB.lat + i * 0.0002, lng: ITB.lng, category: 'kuliner' })));
    assert.strictEqual(calls.filter((c) => c.includes('list=geosearch')).length, 1, calls.join('\n'));
    // info berkas yang sama juga di-cache: tidak diminta berulang
    assert.ok(calls.filter((c) => c.includes('titles=')).length <= 2);
  });

  await t('foto sekitar tanpa kredit lengkap tidak dipakai', async () => {
    noCredit.add('File:Tanpa Kredit.jpg');
    setTile([{ title: 'File:Tanpa Kredit.jpg', ...north(200) }]);
    const r = await photos.resolvePhoto('n10', { ...ITB, category: 'kuliner' });
    assert.strictEqual(r.photo, null);
    noCredit.clear();
  });

  await t('judul foto Commons memuat nama tempat (<= 150 m) -> commons_name', async () => {
    setTile([
      { title: 'File:Museum Lain Bandung.jpg', ...north(20) },
      { title: 'File:Museum Geologi Bandung 2019.jpg', ...north(60) },
    ]);
    calls.length = 0;
    const r = await photos.resolvePhoto('n11', { ...ITB, name: 'Museum Geologi', category: 'budaya' });
    assert.strictEqual(r.photo.source, 'commons_name');
    assert.match(r.photo.title, /Geologi/);
    assert.ok(!calls.some((c) => c.includes('generator=search')), 'tidak boleh memakai CirrusSearch');
  });

  await t('ejaan digabung/dipisah (Citywalk = City Walk) cocok -> commons_name', async () => {
    setTile([{ title: 'File:Braga City Walk malam.jpg', ...north(40) }]);
    const r = await photos.resolvePhoto('n13', { ...ITB, name: 'Braga Citywalk', category: 'belanja' });
    assert.strictEqual(r.photo.source, 'commons_name');
    assert.match(r.photo.title, /City Walk/);
  });

  await t('nama alternatif (alt_name) ikut dicocokkan', async () => {
    setTile([{ title: 'File:Gedung Sate Bandung.jpg', ...north(30) }]);
    const r = await photos.resolvePhoto('n14', { ...ITB, name: 'Kantor Gubernur', alt_names: ['Gedung Sate'], category: 'budaya' });
    assert.strictEqual(r.photo.source, 'commons_name');
  });

  await t('nama mirip tapi beda tempat tidak dianggap cocok', async () => {
    setTile([{ title: 'File:Braga Permai.jpg', ...north(30) }]);
    const r = await photos.resolvePhoto('n15', { ...ITB, name: 'Braga Citywalk', category: 'belanja' });
    assert.notStrictEqual(r.photo && r.photo.source, 'commons_name');
  });

  await t('jawaban geosearch berisi galat tidak di-cache sebagai "ubin kosong"', async () => {
    setTile([{ title: 'File:Braga City Walk (1).jpg', ...north(40) }]);
    badTile = true;
    const bad = await photos.resolvePhoto('n16', { ...ITB, name: 'Braga Citywalk', category: 'belanja' });
    assert.strictEqual(bad.photo, null);
    assert.ok(bad.errors.length > 0, 'galat harus terlihat');
    badTile = false;
    photos._resetCooldown();
    db.prepare("DELETE FROM api_cache WHERE key LIKE 'photo:v6:%'").run(); // abaikan cache hasil gagal 10 menit
    const ok = await photos.resolvePhoto('n16', { ...ITB, name: 'Braga Citywalk', category: 'belanja' });
    assert.strictEqual(ok.photo.source, 'commons_name', 'ubin harus diambil ulang setelah galat');
  });

  await t('nama cocok tapi foto > 150 m -> bukan foto tempat, hanya "foto sekitar"', async () => {
    setTile([{ title: 'File:Museum Geologi.jpg', ...north(400) }]);
    const r = await photos.resolvePhoto('n12', { ...ITB, name: 'Museum Geologi', category: 'budaya' });
    assert.strictEqual(r.photo.source, 'commons_nearby');
    assert.strictEqual(r.photo.nearby, true);
  });

  await t('semua kosong -> placeholder kategori, lalu dari cache tanpa fetch', async () => {
    setTile([]);
    const r1 = await photos.resolvePhoto('n6', { ...ITB, category: 'kuliner' });
    assert.strictEqual(r1.photo, null);
    assert.strictEqual(r1.placeholder.icon, 'restaurant-outline');
    assert.strictEqual(r1.placeholder.label, 'Kuliner');
    assert.strictEqual(r1.placeholder.colors.length, 2);
    calls.length = 0;
    const r2 = await photos.resolvePhoto('n6', { ...ITB, category: 'kuliner' });
    assert.strictEqual(r2.cached, true);
    assert.strictEqual(calls.length, 0);
  });

  await t('Wikidata error 500 -> tetap lanjut, ditandai degraded, cache singkat', async () => {
    failWikidata = true;
    const r = await photos.resolvePhoto('n7', { ...ITB, wikidata: 'Q1', category: 'alam' });
    failWikidata = false;
    assert.strictEqual(r.photo, null);
    assert.ok(r.errors.length === 1 && r.errors[0].startsWith('wikidata'));
    const key = photos.cacheKey('n7', { ...ITB, wikidata: 'Q1', category: 'alam' });
    const row = db.prepare('SELECT expires_at - created_at AS ttl FROM api_cache WHERE key = ?').get(key);
    assert.ok(row.ttl <= 3600, `ttl ${row.ttl}`);
  });

  await t('Commons 429 -> jeda: panggilan berikutnya tidak menyentuh Wikimedia', async () => {
    setTile([]);
    rateLimited = true;
    const r1 = await photos.resolvePhoto('n20', { ...ITB, category: 'kuliner' });
    rateLimited = false;
    assert.strictEqual(r1.photo, null);
    assert.ok(r1.errors.some((e) => e.includes('429')), r1.errors.join());
    calls.length = 0;
    const r2 = await photos.resolvePhoto('n21', { ...ITB, wikidata: 'Q1', category: 'budaya' });
    assert.strictEqual(r2.photo, null);
    assert.strictEqual(calls.length, 0, calls.join());
    const row = db.prepare('SELECT expires_at - created_at AS ttl FROM api_cache WHERE key = ?')
      .get(photos.cacheKey('n20', { ...ITB, category: 'kuliner' }));
    assert.ok(row.ttl <= 60, `ttl ${row.ttl} harus <= 60 s saat kena 429`);
    photos._resetCooldown();
  });

  await t('permintaan paralel untuk tempat yang sama digabung (satu kali fetch)', async () => {
    calls.length = 0;
    await Promise.all([1, 2, 3].map(() => photos.resolvePhoto('n8', { ...ITB, wikidata: 'Q1' })));
    assert.strictEqual(calls.filter((c) => c.includes('wikidata')).length, 1);
  });

  // ---------------- HTTP end-to-end ----------------
  const app = require('../src/index');
  await new Promise((r) => setTimeout(r, 300));
  const B = `http://127.0.0.1:${process.env.PORT}/api`;
  const hit = async (p) => {
    const res = await realFetch(B + p);
    return { status: res.status, body: await res.json().catch(() => null) };
  };

  await t('GET /places/:id/photo dengan petunjuk -> 200 + foto + placeholder', async () => {
    const r = await hit(`/places/n9/photo?lat=${ITB.lat}&lng=${ITB.lng}&wikidata=Q1&category=budaya`);
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.place_id, 'n9');
    assert.strictEqual(r.body.photo.source, 'wikidata');
    assert.strictEqual(r.body.placeholder.category, 'budaya');
    assert.strictEqual(r.body.meta.source, 'wikidata');
  });

  await t('GET /places/:id/photo tanpa petunjuk -> detail OSM lalu Wikidata', async () => {
    const r = await hit('/places/n777/photo');
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    assert.strictEqual(r.body.photo.source, 'wikidata');
    assert.strictEqual(r.body.placeholder.category, 'budaya');
  });

  await t('PHOTO_MODE mengatur izin kartu tanpa mengganti foto yang di-cache atau respons mitra', async () => {
    const query = `?lat=${ITB.lat}&lng=${ITB.lng}&category=kuliner`;
    setTile([{ title: 'File:Parkiran.jpg', ...north(20) }]);
    const geoPath = '/places/n701/photo' + query;
    process.env.PHOTO_MODE = 'strict';
    const strict = await hit(geoPath + '&preview=1');
    assert.strictEqual(strict.body.photo.source, 'commons_geo');
    assert.strictEqual(strict.body.meta.preview_allowed, false);
    process.env.PHOTO_MODE = 'geo';
    const geo = await hit(geoPath + '&preview=1');
    assert.strictEqual(geo.body.meta.cached, true);
    assert.strictEqual(geo.body.meta.preview_allowed, true);

    setTile([{ title: 'File:Jalan.jpg', ...north(150) }]);
    const nearbyPath = '/places/n702/photo' + query;
    const geoOnly = await hit(nearbyPath + '&preview=1');
    assert.strictEqual(geoOnly.body.photo.source, 'commons_nearby');
    assert.strictEqual(geoOnly.body.meta.preview_allowed, false);
    process.env.PHOTO_MODE = 'nearby';
    const nearby = await hit(nearbyPath + '&preview=1');
    assert.strictEqual(nearby.body.meta.preview_allowed, true);
    const partner = await hit(nearbyPath);
    assert.deepStrictEqual(partner.body.photo, nearby.body.photo);
    assert.strictEqual(partner.body.meta.preview_allowed, undefined);

    const noCredit = { ...strict.body.photo, credit: null };
    assert.strictEqual(photos.allowPhotoPreview(noCredit), false);
  });

  await t('place_id tidak valid -> 400, di luar Bandung -> 422', async () => {
    assert.strictEqual((await hit('/places/abc/photo')).status, 400);
    const out = await hit('/places/n1/photo?lat=-6.2088&lng=106.8456');
    assert.strictEqual(out.status, 422);
    assert.strictEqual(out.body.error, 'out_of_service_area');
  });

  await t('kuota foto terpisah dari kuota endpoint lain', async () => {
    const keyed = db.prepare("SELECT DISTINCT client_key FROM request_log WHERE client_key LIKE '%:photo'").all();
    assert.ok(keyed.length >= 1, 'bucket photo tidak tercatat');
  });

  cache.stats();
  console.log(`\n${passed} tes foto lulus`);
  process.exit(0);
})().catch((err) => {
  console.error('GAGAL:', err);
  process.exit(1);
});
