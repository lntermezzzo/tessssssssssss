/** Tes area layanan (Kota + Kabupaten Bandung). Jalankan: node scripts/test-geo.js */
const assert = require('assert');
const { assertInServiceArea, isInServiceArea } = require('../src/lib/geo');

let n = 0;
const t = (name, fn) => { fn(); n++; console.log('  ok -', name); };

delete process.env.SERVICE_AREA_ENABLED;
delete process.env.SERVICE_AREA_BBOX;

t('titik di dalam Kota Bandung diterima (Gedung Sate)', () => assert.ok(isInServiceArea(-6.9025, 107.6187)));
t('Soreang / Ciwidey (Kab. Bandung) diterima', () => {
  assert.ok(isInServiceArea(-7.0254, 107.5199));
  assert.ok(isInServiceArea(-7.1, 107.4));
});
t('Jakarta, Surabaya, Singapura ditolak', () => {
  assert.ok(!isInServiceArea(-6.2088, 106.8456));
  assert.ok(!isInServiceArea(-7.2575, 112.7521));
  assert.ok(!isInServiceArea(1.3521, 103.8198));
});
t('assertInServiceArea melempar 422 out_of_service_area', () => {
  assert.throws(() => assertInServiceArea(-6.2088, 106.8456), (e) => e.status === 422 && e.code === 'out_of_service_area');
});
t('koordinat tidak valid tetap 400', () => {
  assert.throws(() => assertInServiceArea('abc', 107), (e) => e.status === 400);
});
t('SERVICE_AREA_ENABLED=false mematikan batas', () => {
  process.env.SERVICE_AREA_ENABLED = 'false';
  assert.ok(isInServiceArea(-6.2088, 106.8456));
  delete process.env.SERVICE_AREA_ENABLED;
});
t('SERVICE_AREA_BBOX bisa diganti', () => {
  process.env.SERVICE_AREA_BBOX = '-6.3,106.7,-6.1,107.0';
  assert.ok(isInServiceArea(-6.2088, 106.8456));
  assert.ok(!isInServiceArea(-6.9025, 107.6187));
  delete process.env.SERVICE_AREA_BBOX;
});
console.log(`\n${n} tes geo lulus`);
