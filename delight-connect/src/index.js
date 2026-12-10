/**
 * delight-connect — layanan integrasi DELIGHT TRAVEL (Tugas 3, TST-5).
 *
 * Dijalankan DI LUAR STB (laptop/VM), sesuai ketentuan tugas, supaya beban
 * memanggil API kelompok lain tidak membuat STB hang.
 *
 * Endpoint:
 *   GET /health              status layanan ini
 *   GET /health/deps         cek langsung DELIGHT, Bis.In, OnTime + status circuit breaker
 *   GET /trip-advice         fitur gabungan "Cara ke Sana"
 *   GET /stops/nearby        halte Bis.In terdekat dari satu titik
 *   GET /logs/recent         bukti pemanggilan ke API kelompok lain (tanpa key)
 *   GET /docs, /openapi.json dokumentasi
 */

require('dotenv').config();

const path = require('path');
const express = require('express');
const { getTripAdvice, validateArrival } = require('./services/tripAdvice');
const bisin = require('./clients/bisin');
const { parseCoord, haversineMeters } = require('./lib/geo');
const { requestJson, breakerSnapshot } = require('./lib/http');
const calllog = require('./lib/calllog');

const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '32kb' }));

app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

/* Rate limit sederhana di memori: 60 request/menit per IP. */
const hits = new Map();
app.use((req, res, next) => {
  if (req.path.startsWith('/health') || req.path.startsWith('/docs')) return next();
  const ip = req.headers['cf-connecting-ip'] || req.ip;
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  list.push(now);
  hits.set(ip, list);
  const limit = Number(process.env.RATE_LIMIT_PER_MINUTE || 60);
  if (list.length > limit) {
    return res.status(429).json({ error: 'rate_limit_exceeded', message: `Maksimal ${limit} request per menit`, retry_after_seconds: 60 });
  }
  next();
});

app.use((req, res, next) => {
  const t0 = Date.now();
  res.on('finish', () => {
    if (!req.path.startsWith('/health')) console.log(`${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - t0}ms`);
  });
  next();
});

app.get('/', (_req, res) => {
  res.json({
    service: 'delight-connect',
    description: 'Layanan integrasi DELIGHT TRAVEL + Bis.In + OnTime (kelompok sabeb K01)',
    docs: '/docs',
    endpoints: ['/health', '/health/deps', '/trip-advice', '/stops/nearby', '/logs/recent'],
  });
});

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'delight-connect', time: new Date().toISOString() });
});

app.get('/health/deps', async (_req, res) => {
  const targets = {
    delight: `${(process.env.DELIGHT_BASE || 'https://sabeb.stei.fun/api').replace(/\/$/, '')}/health`,
    bisin: `${(process.env.BISIN_BASE || 'https://bisin.stei.fun').replace(/\/$/, '')}/api/health`,
    ontime: `${(process.env.ONTIME_BASE || 'https://duotrio.stei.fun/api').replace(/\/$/, '')}/health`,
  };
  const out = {};
  await Promise.all(
    Object.entries(targets).map(async ([name, url]) => {
      try {
        const r = await requestJson(name, url, { timeoutMs: 5000, retries: 0 });
        out[name] = { ok: true, ms: r.ms };
      } catch (err) {
        out[name] = { ok: false, error: err.kind, message: err.message };
      }
    })
  );
  out.credentials = {
    bisin_api_key: !!process.env.BISIN_API_KEY,
    ontime: process.env.ONTIME_API_KEY ? 'api_key' : process.env.ONTIME_EMAIL ? 'login' : false,
    delight_api_key: !!process.env.DELIGHT_API_KEY,
  };
  out.circuit_breakers = breakerSnapshot();
  res.json(out);
});

app.get('/trip-advice', async (req, res, next) => {
  try {
    const origin = parseCoord(req.query.from_lat, req.query.from_lng);
    if (!origin) {
      return res.status(400).json({ error: 'invalid_origin', message: 'from_lat dan from_lng wajib dan harus koordinat valid' });
    }
    const placeId = req.query.place_id ? String(req.query.place_id) : null;
    if (placeId && !/^[nwr]\d+$/.test(placeId)) {
      return res.status(400).json({ error: 'invalid_place_id', message: 'place_id berformat n123 / w123 / r123 (ID dari DELIGHT TRAVEL)' });
    }
    const toCoord = parseCoord(req.query.to_lat, req.query.to_lng);
    if (!placeId && !toCoord) {
      return res.status(400).json({ error: 'missing_destination', message: 'Kirim place_id, atau to_lat dan to_lng' });
    }
    const vehicle = String(req.query.vehicle || 'motorcycle');
    if (!['motorcycle', 'car'].includes(vehicle)) {
      return res.status(400).json({ error: 'invalid_vehicle', message: 'vehicle harus motorcycle atau car' });
    }
    const arrival = validateArrival(req.query.arrive_at);
    if (!arrival.ok) return res.status(400).json({ error: 'invalid_arrive_at', message: arrival.message });

    const result = await getTripAdvice({
      placeId,
      to: toCoord ? { ...toCoord, name: req.query.to_name ? String(req.query.to_name).slice(0, 80) : null } : null,
      origin,
      vehicle,
      arriveAt: arrival.value,
    });
    result.arrive_at_defaulted = arrival.defaulted;
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.get('/stops/nearby', async (req, res, next) => {
  try {
    const p = parseCoord(req.query.lat, req.query.lng);
    if (!p) return res.status(400).json({ error: 'invalid_coordinates', message: 'lat dan lng wajib' });
    const limit = Math.min(10, Math.max(1, Number(req.query.limit) || 3));
    const r = await bisin.getNetwork();
    const stops = r.value.stops
      .map((s) => ({ ...s, distance_m: Math.round(haversineMeters(p.lat, p.lng, s.lat, s.lng)), routes: s.routes.map((x) => x.code) }))
      .sort((a, b) => a.distance_m - b.distance_m)
      .slice(0, limit);
    res.json({ total: stops.length, stops, source: { cached: r.cached, stale: r.stale } });
  } catch (err) {
    next(err);
  }
});

app.get('/logs/recent', (req, res) => {
  const n = Math.min(200, Number(req.query.limit) || 50);
  const service = req.query.service ? String(req.query.service) : undefined;
  res.json({ summary: calllog.summary(), calls: calllog.recent(n, service) });
});

app.get('/openapi.json', (_req, res) => res.sendFile(path.join(__dirname, '..', 'openapi.json')));
app.get('/docs', (_req, res) => {
  res.type('html').send(`<!DOCTYPE html><html lang="id"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>delight-connect — Dokumentasi</title><link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui.css"></head><body><div id="ui"></div><script src="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui-bundle.js"></script><script>SwaggerUIBundle({url:'/openapi.json',dom_id:'#ui'})</script></body></html>`);
});

app.use((req, res) => res.status(404).json({ error: 'not_found', message: `Endpoint ${req.method} ${req.path} tidak ada` }));

app.use((err, _req, res, _next) => {
  const status = err.status || (err.service ? 503 : 500);
  if (status >= 500) console.error('[error]', err.message);
  res.status(status).json({
    error: status === 503 ? 'upstream_unavailable' : status === 404 ? 'not_found' : 'internal_error',
    message: err.message || 'Terjadi kesalahan',
    sources: err.sources,
    retry_after_seconds: status === 503 ? 30 : undefined,
  });
});

const PORT = Number(process.env.PORT || 4000);
if (require.main === module) {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[delight-connect] listening on :${PORT}`);
    console.log(
      `[config] DELIGHT=${process.env.DELIGHT_BASE || 'https://sabeb.stei.fun/api'} | Bis.In key: ${process.env.BISIN_API_KEY ? 'ada' : 'BELUM'} | OnTime: ${process.env.ONTIME_API_KEY ? 'key' : process.env.ONTIME_EMAIL ? 'login' : 'BELUM'}`
    );
  });
}

module.exports = app;
