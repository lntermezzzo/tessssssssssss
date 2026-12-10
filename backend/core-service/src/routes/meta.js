/**
 * Endpoint metadata: health check, info layanan, dan API discovery
 * untuk kelompok lain (self-documenting contract).
 */

const express = require('express');
const path = require('path');
const db = require('../db');
const cache = require('../lib/cache');
const { CATEGORIES, CATEGORY_LABELS } = require('../services/categorize');

const router = express.Router();

/**
 * GET /api/openapi.json — spesifikasi OpenAPI 3.1 (JSON mentah).
 * Dipakai oleh /api/docs di bawah, dan bisa juga ditempel ke
 * https://petstore31.swagger.io/?url=<url-file-ini>.
 */
router.get('/openapi.json', (_req, res) => {
  res.sendFile(path.join(__dirname, '..', '..', 'openapi.json'));
});

/**
 * GET /api/docs — Swagger UI interaktif, bisa langsung dibuka di browser.
 * Swagger UI di-load dari CDN (tanpa dependency npm tambahan) dan menunjuk
 * ke /api/openapi.json. Jadi dosen/kelompok lain cukup buka sabeb.stei.fun/api/docs.
 */
router.get('/docs', (_req, res) => {
  res.type('html').send(`<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>DELIGHT TRAVEL API — Dokumentasi</title>
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui.css">
  <style>
    body { margin: 0; background: #fafafa; }
    .topbar { display: none; }
  </style>
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui-bundle.js" crossorigin></script>
  <script>
    window.onload = function () {
      window.ui = SwaggerUIBundle({
        url: '/api/openapi.json',
        dom_id: '#swagger-ui',
        deepLinking: true,
        presets: [SwaggerUIBundle.presets.apis],
        layout: 'BaseLayout'
      });
    };
  </script>
</body>
</html>`);
});

const SERVICE = {
  name: 'delighttravel-core',
  version: '2.1.0',
  team: 'sabeb',
  class: 'K01',
  course: 'II3160 Teknologi Sistem Terintegrasi',
  theme: 'Tourism & Culture Exchange',
  base_url: process.env.PUBLIC_BASE_URL || 'https://sabeb.stei.fun/api',
};

/** GET /api/health — dipakai monitoring & registry kelas. */
router.get('/health', (_req, res) => {
  let dbOk = true;
  try {
    db.prepare('SELECT 1').get();
  } catch {
    dbOk = false;
  }

  res.status(dbOk ? 200 : 503).json({
    status: dbOk ? 'ok' : 'degraded',
    service: SERVICE.name,
    version: SERVICE.version,
    uptime_seconds: Math.floor(process.uptime()),
    database: dbOk ? 'ok' : 'error',
    cache: cache.stats(),
    timestamp: new Date().toISOString(),
  });
});

/**
 * GET /api/ — ringkasan layanan + daftar endpoint.
 * Ini "kontrak API" yang bisa dibaca kelompok lain tanpa minta dokumen.
 */
router.get('/', (_req, res) => {
  res.json({
    service: SERVICE,
    documentation: {
      interactive: `${SERVICE.base_url}/docs`,
      openapi_spec: `${SERVICE.base_url}/openapi.json`,
    },
    description:
      'Layanan destinasi wisata berbasis lokasi. Kirim sepasang koordinat, ' +
      'dapatkan destinasi wisata real-time di sekitarnya beserta konteks lokasi ' +
      'dan cuaca. Data destinasi bersumber dari OpenStreetMap (bukan data manual), ' +
      'sehingga terus diperbarui komunitas.',

    data_sources: [
      {
        name: 'OpenStreetMap / Overpass API',
        used_for: 'Data POI destinasi wisata (nama, kategori, koordinat, jam buka)',
        license: 'ODbL — wajib atribusi',
        auth: 'tidak perlu API key',
      },
      {
        name: 'Nominatim (OpenStreetMap)',
        used_for: 'Reverse & forward geocoding (koordinat <-> nama wilayah)',
        license: 'ODbL — wajib atribusi, maks 1 req/detik',
        auth: 'tidak perlu API key',
      },
      {
        name: 'Open-Meteo',
        used_for: 'Cuaca saat ini & prakiraan 3 hari',
        license: 'gratis untuk non-komersial',
        auth: 'tidak perlu API key',
      },
    ],

    public_endpoints: [
      {
        method: 'GET',
        path: '/api/places/nearby',
        query: 'lat, lng, radius?=5000, category?, limit?=50',
        auth: 'tidak perlu',
        description:
          'Destinasi wisata dalam radius tertentu dari satu titik. Endpoint utama untuk integrasi.',
        example: `${SERVICE.base_url}/places/nearby?lat=-6.8915&lng=107.6107&radius=5000`,
      },
      {
        method: 'GET',
        path: '/api/places/:id',
        auth: 'tidak perlu',
        description: 'Detail satu destinasi berdasarkan id dari /nearby.',
        example: `${SERVICE.base_url}/places/n123456`,
      },
      {
        method: 'GET',
        path: '/api/places/categories',
        auth: 'tidak perlu',
        description: 'Daftar kategori yang dikenal sistem.',
      },
      {
        method: 'GET',
        path: '/api/context',
        query: 'lat, lng',
        auth: 'tidak perlu',
        description:
          'Nama wilayah + cuaca saat ini + saran + jendela waktu terbaik 6 jam ke depan.',
        example: `${SERVICE.base_url}/context?lat=-6.8915&lng=107.6107`,
      },
      {
        method: 'GET',
        path: '/api/context/weather',
        query: 'lat, lng',
        auth: 'tidak perlu',
        description: 'Hanya cuaca untuk satu titik.',
      },
      {
        method: 'GET',
        path: '/api/context/search',
        query: 'q',
        auth: 'tidak perlu',
        description: 'Cari koordinat dari nama tempat.',
      },
      {
        method: 'GET',
        path: '/api/recommendations',
        query: 'lat, lng, radius?, category?, limit?',
        auth: 'opsional (Bearer JWT = hasil dipersonalisasi)',
        description:
          'Destinasi yang sudah diberi skor & diurutkan. Tanpa token = populer di sekitar.',
      },
    ],

    user_endpoints: [
      { method: 'POST', path: '/api/auth/register', auth: 'tidak perlu' },
      { method: 'POST', path: '/api/auth/login', auth: 'tidak perlu' },
      { method: 'GET', path: '/api/auth/me', auth: 'Bearer JWT' },
      { method: 'GET', path: '/api/survey/questions', auth: 'tidak perlu' },
      { method: 'POST', path: '/api/survey/submit', auth: 'Bearer JWT' },
      { method: 'GET', path: '/api/survey/result', auth: 'Bearer JWT' },
      { method: 'PATCH', path: '/api/survey/preferences', auth: 'Bearer JWT' },
      { method: 'GET', path: '/api/recommendations/dashboard', auth: 'opsional' },
      { method: 'GET', path: '/api/saved', auth: 'Bearer JWT' },
      { method: 'POST', path: '/api/saved', auth: 'Bearer JWT' },
      { method: 'DELETE', path: '/api/saved/:placeId', auth: 'Bearer JWT' },
      { method: 'GET', path: '/api/plans', auth: 'Bearer JWT' },
      { method: 'POST', path: '/api/plans', auth: 'Bearer JWT' },
      { method: 'PATCH', path: '/api/plans/:id', auth: 'Bearer JWT' },
      { method: 'DELETE', path: '/api/plans/:id', auth: 'Bearer JWT' },
      { method: 'GET', path: '/api/plans/outlook', auth: 'Bearer JWT' },
    ],

    categories: CATEGORIES.map((c) => ({ key: c, label: CATEGORY_LABELS[c] })),

    integration_notes: {
      for_partners:
        'Endpoint publik tidak butuh token. Kirim header X-Client-Id berisi nama kelompok ' +
        'kamu supaya rate limit dihitung per kelompok, bukan per IP.',
      rate_limit: `${process.env.RATE_LIMIT_PER_MINUTE || 60} request per menit per client`,
      response_time:
        'Panggilan pertama untuk satu area bisa 3-10 detik (ambil dari OpenStreetMap). ' +
        'Panggilan berikutnya di area sama dilayani dari cache (<100 ms).',
      cors: 'Terbuka untuk semua origin (Access-Control-Allow-Origin: *)',
      attribution_required:
        'Wajib cantumkan "© OpenStreetMap contributors" jika menampilkan data destinasi, ' +
        'dan "© Open-Meteo" jika menampilkan data cuaca.',
    },

    attribution:
      'Destinasi & geocoding © OpenStreetMap contributors (ODbL). Cuaca © Open-Meteo.',
  });
});

module.exports = router;
module.exports.SERVICE = SERVICE;
