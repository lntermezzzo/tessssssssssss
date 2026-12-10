#!/usr/bin/env node
/**
 * Uji API key kelompok mitra + otorisasi peran, tanpa internet.
 * Overpass/Nominatim/Open-Meteo diganti stub supaya yang diuji hanya lapisan akses.
 *
 * Jalankan: node scripts/test-keys.js
 */

process.env.JWT_SECRET = 'keys-test-secret';
process.env.PORT = '3013';
process.env.DATA_DIR = '/tmp/dt-keys-test-' + process.pid;
process.env.ADMIN_EMAILS = 'admin@sabeb.test';
process.env.PARTNER_KEY_REQUIRED = 'false';

const fs = require('fs');
fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });

// Stub fetch keluar: balas data kosong yang valid untuk semua layanan eksternal.
const realFetch = global.fetch;
global.fetch = async (url, opts) => {
  const u = String(url);
  if (u.startsWith('http://127.0.0.1')) return realFetch(url, opts);
  const body = u.includes('interpreter')
    ? { elements: [{ type: 'node', id: 1, lat: -6.89, lon: 107.61, tags: { tourism: 'museum', name: 'Museum Uji' } }] }
    : u.includes('reverse')
      ? { address: { city: 'Bandung', suburb: 'Coblong' }, display_name: 'Coblong, Bandung' }
      : { current: { temperature_2m: 25, weather_code: 1, relative_humidity_2m: 70, precipitation: 0, is_day: 1 }, hourly: { time: [], temperature_2m: [], precipitation_probability: [], weather_code: [] }, daily: { time: [], weather_code: [], temperature_2m_max: [], temperature_2m_min: [], precipitation_probability_max: [] } };
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
};

const app = require('../src/index');
const keys = require('../src/services/partnerKeys');

const BASE = `http://127.0.0.1:${process.env.PORT}/api`;
let pass = 0;
let fail = 0;
function check(name, cond, extra) {
  if (cond) {
    pass++;
    console.log(`  PASS  ${name}`);
  } else {
    fail++;
    console.log(`  FAIL  ${name}${extra ? ' -> ' + extra : ''}`);
  }
}
async function call(method, path, { key, token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (key) headers['X-API-Key'] = key;
  if (token) headers.Authorization = `Bearer ${token}`;
  const r = await realFetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let json = null;
  try {
    json = await r.json();
  } catch {
    /* bukan JSON */
  }
  return { status: r.status, json };
}

(async () => {
  await new Promise((r) => setTimeout(r, 300));
  const near = '/places/nearby?lat=-6.8915&lng=107.6107&radius=2000';

  console.log('\nKey dibuat dan disimpan ter-hash');
  const { key, record } = keys.createKey({ groupName: 'Bis.In' });
  check('format key dt_ + 32 karakter', /^dt_[A-Za-z0-9_-]{32}$/.test(key), key);
  const row = require('../src/db').prepare('SELECT key_hash FROM partner_keys WHERE id = ?').get(record.id);
  check('database tidak menyimpan key mentah', row.key_hash !== key && row.key_hash.length === 64);

  console.log('\nAkses endpoint mitra');
  let r = await call('GET', near);
  check('tanpa key (mode opsional) -> 200', r.status === 200, r.status);
  r = await call('GET', near, { key });
  check('key valid -> 200', r.status === 200, r.status);
  r = await call('GET', near, { key: 'dt_salah_salah_salah_salah_salah_sa' });
  check('key salah -> 401 invalid_api_key', r.status === 401 && r.json?.error === 'invalid_api_key', JSON.stringify(r.json));
  r = await call('GET', '/partner/whoami', { key });
  check('whoami menyebut kelompok', r.status === 200 && r.json.group_name === 'Bis.In', JSON.stringify(r.json));
  check('pemakaian tercatat', r.json.request_count >= 1, r.json.request_count);

  console.log('\nScope per endpoint');
  const ctxOnly = keys.createKey({ groupName: 'OnTime', scopes: 'context:read' });
  r = await call('GET', '/context/weather?lat=-6.89&lng=107.61', { key: ctxOnly.key });
  check('scope context:read boleh /context', r.status === 200, r.status);
  r = await call('GET', near, { key: ctxOnly.key });
  check('scope context:read ditolak /places -> 403 insufficient_scope', r.status === 403 && r.json?.error === 'insufficient_scope', r.status);

  console.log('\nPencabutan key');
  keys.revokeKey(record.id);
  r = await call('GET', near, { key });
  check('key dicabut -> 403 api_key_revoked', r.status === 403 && r.json?.error === 'api_key_revoked', r.status);
  r = await call('GET', '/context/weather?lat=-6.89&lng=107.61', { key: ctxOnly.key });
  check('kelompok lain tidak terpengaruh', r.status === 200, r.status);

  console.log('\nMode wajib key');
  process.env.PARTNER_KEY_REQUIRED = 'true';
  r = await call('GET', near);
  check('tanpa key -> 401 api_key_required', r.status === 401 && r.json?.error === 'api_key_required', r.status);

  console.log('\nPeran admin');
  const user = await call('POST', '/auth/register', { body: { email: 'biasa@sabeb.test', password: 'rahasia123', name: 'Biasa' } });
  r = await call('GET', near, { token: user.json.token });
  check('JWT pengguna tetap boleh walau mode wajib key', r.status === 200, r.status);
  r = await call('GET', '/admin/keys', { token: user.json.token });
  check('pengguna biasa -> 403 di /admin/keys', r.status === 403, r.status);
  const admin = await call('POST', '/auth/register', { body: { email: 'admin@sabeb.test', password: 'rahasia123', name: 'Admin' } });
  check('email di ADMIN_EMAILS mendapat role admin', admin.json.user.role === 'admin', admin.json.user.role);
  r = await call('POST', '/admin/keys', { token: admin.json.token, body: { group_name: 'Kelompok Uji', scopes: ['places:read'] } });
  check('admin membuat key -> 201 + key mentah sekali', r.status === 201 && /^dt_/.test(r.json.api_key), r.status);
  const newId = r.json.key.id;
  r = await call('GET', '/admin/keys', { token: admin.json.token });
  check('daftar key tidak memuat key mentah', r.status === 200 && !JSON.stringify(r.json).includes('"api_key"') && r.json.total === 3, JSON.stringify(r.json).slice(0, 120));
  r = await call('POST', `/admin/keys/${newId}/revoke`, { token: admin.json.token });
  check('admin mencabut key', r.status === 200 && r.json.key.status === 'revoked', r.status);
  r = await call('POST', '/admin/keys', { token: admin.json.token, body: { group_name: 'X', scopes: ['hapus:semua'] } });
  check('scope tidak dikenal -> 400', r.status === 400, r.status);
  r = await call('GET', '/admin/keys');
  check('tanpa login -> 401 di /admin/keys', r.status === 401, r.status);

  console.log(`\n${pass} PASS, ${fail} FAIL`);
  fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
