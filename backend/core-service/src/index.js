/**
 * DELIGHT TRAVEL — core service v2
 *
 * Perbedaan utama dari v1: tidak ada lagi data destinasi yang diinput manual.
 * Seluruh data destinasi diambil real-time dari OpenStreetMap, diperkaya
 * dengan konteks cuaca dari Open-Meteo, lalu diberi skor memakai hasil
 * survey onboarding user.
 */

require('dotenv').config();

const express = require('express');
const cors = require('cors');

const cache = require('./lib/cache');

const metaRoutes = require('./routes/meta');
const authRoutes = require('./routes/auth');
const surveyRoutes = require('./routes/survey');
const placesRoutes = require('./routes/places');
const appPhotosRoutes = require('./routes/appPhotos');
const contextRoutes = require('./routes/context');
const recommendationRoutes = require('./routes/recommendations');
const savedRoutes = require('./routes/saved');
const planRoutes = require('./routes/plans');
const adminRoutes = require('./routes/admin');
const partnerRoutes = require('./routes/partner');

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.set('trust proxy', true);
app.use(express.json({ limit: '128kb' }));

// CORS terbuka: endpoint publik memang ditujukan untuk dikonsumsi kelompok lain.
app.use(
  cors({
    origin: '*',
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Client-Id', 'X-API-Key'],
    exposedHeaders: ['X-RateLimit-Limit', 'X-RateLimit-Remaining'],
  })
);

// Log ringkas — STB spek rendah, jangan pakai morgan verbose.
app.use((req, res, next) => {
  const t0 = Date.now();
  res.on('finish', () => {
    const ms = Date.now() - t0;
    if (req.path !== '/health') {
      console.log(`${req.method} ${req.originalUrl} ${res.statusCode} ${ms}ms`);
    }
  });
  next();
});

/* ------------------------------- ROUTES ------------------------------- */
// Catatan: gateway nginx melakukan strip prefix /api, jadi di dalam
// container path-nya sudah tanpa /api. Route didaftarkan dua kali
// supaya service tetap benar baik diakses langsung maupun via gateway.

function mount(base) {
  app.use(`${base}/auth`, authRoutes);
  app.use(`${base}/survey`, surveyRoutes);
  app.use(`${base}/places`, placesRoutes);
  app.use(`${base}/app/places`, appPhotosRoutes);
  app.use(`${base}/context`, contextRoutes);
  app.use(`${base}/recommendations`, recommendationRoutes);
  app.use(`${base}/saved`, savedRoutes);
  app.use(`${base}/plans`, planRoutes);
  app.use(`${base}/admin`, adminRoutes);
  app.use(`${base}/partner`, partnerRoutes);
  app.use(`${base}/`, metaRoutes);
}

mount('');
mount('/api');

/* ---------------------------- ERROR HANDLER --------------------------- */

app.use((req, res) => {
  res.status(404).json({
    error: 'not_found',
    message: `Endpoint ${req.method} ${req.path} tidak ada`,
    hint: 'Lihat daftar endpoint di GET /api/',
  });
});

app.use((err, _req, res, _next) => {
  const status = err.status || 500;

  // 503 = sumber data eksternal bermasalah, bukan bug kita. Dicatat sebagai
  // warning saja dan pesan aslinya ditampilkan supaya partner bisa mendiagnosis.
  if (status === 503) {
    console.warn('[upstream]', err.message);
    return res.status(503).json({
      error: err.code || 'upstream_unavailable',
      message: err.message,
      hint:
        'Data destinasi berasal dari OpenStreetMap (Overpass), cuaca dari Open-Meteo. ' +
        'Salah satu sedang tidak bisa dihubungi atau membatasi laju request. Coba lagi beberapa saat.',
      retry_after_seconds: 30,
    });
  }

  if (status >= 500) console.error('[error]', err);

  res.status(status).json({
    error: err.code || (status >= 500 ? 'internal_error' : 'request_error'),
    message:
      status >= 500
        ? 'Terjadi kesalahan di server. Coba lagi beberapa saat.'
        : err.message,
  });
});

/* ------------------------------- STARTUP ------------------------------ */

// Bersihkan cache kadaluarsa tiap 6 jam supaya file SQLite tidak membengkak.
const pruneTimer = setInterval(() => {
  try {
    const removed = cache.prune();
    if (removed) console.log(`[cache] ${removed} entri lama dibersihkan`);
  } catch (e) {
    console.warn('[cache] prune gagal:', e.message);
  }
}, 6 * 3600 * 1000);
pruneTimer.unref();

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`[delighttravel-core v2] listening on :${PORT}`);
  console.log('[data] destinasi: OpenStreetMap/Overpass | cuaca: Open-Meteo | geocoding: Nominatim');
});

function shutdown(signal) {
  console.log(`[${signal}] shutting down...`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 8000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

module.exports = app;
