#!/usr/bin/env node
/**
 * Ekspor / impor cache foto destinasi (tabel api_cache).
 * Dipakai untuk menyiapkan foto di laptop (internet bebas) lalu memasukkannya
 * ke STB yang sering kena batas laju Wikimedia.
 *
 *   node scripts/photo-cache.js export berkas.json.gz [--max 400]
 *   node scripts/photo-cache.js import berkas.json.gz
 *
 * Yang diekspor: hasil foto yang valid (tanpa error), indeks ubin, info berkas.
 * Saat impor, masa berlaku diperbarui (14 hari ada foto, 3 hari tanpa foto).
 */
const fs = require('fs');
const zlib = require('zlib');
const db = require('../src/db');

const args = process.argv.slice(2);
const maxIdx = args.indexOf('--max');
const MAX = maxIdx >= 0 ? Number(args.splice(maxIdx, 2)[1]) : Infinity;
const [cmd, file] = args;
if (!['export', 'import'].includes(cmd) || !file) {
  console.error('Pemakaian: node scripts/photo-cache.js export|import berkas.json.gz');
  process.exit(2);
}

const DAY = 86400;
const now = Math.floor(Date.now() / 1000);

if (cmd === 'export') {
  const rows = db
    .prepare(
      "SELECT key, payload FROM api_cache WHERE (key LIKE 'photo:v4:%' OR key LIKE 'photo:tile:%' OR key LIKE 'photo:file:%') AND expires_at > ?"
    )
    .all(now);
  const keep = [];
  for (const r of rows) {
    let v;
    try { v = JSON.parse(r.payload); } catch { continue; }
    if (r.key.startsWith('photo:v4:') && (v.errors || []).length) continue; // hasil gagal sementara
    keep.push({ key: r.key, value: v });
  }
  // Batasi jumlah tempat (--max): utamakan yang berfoto
  const isPlace = (r) => r.key.startsWith('photo:v4:');
  const places = keep.filter(isPlace).sort((a, b) => Number(Boolean(b.value.photo)) - Number(Boolean(a.value.photo)));
  const chosen = new Set(places.slice(0, MAX).map((r) => r.key));
  const rowsOut = keep.filter((r) => !isPlace(r) || chosen.has(r.key));
  fs.writeFileSync(file, zlib.gzipSync(JSON.stringify({ exported_at: new Date().toISOString(), rows: rowsOut })));
  keep.length = 0; keep.push(...rowsOut);
  const found = keep.filter((r) => r.key.startsWith('photo:v4:') && r.value.photo).length;
  console.log(`diekspor ${keep.length} baris (${keep.filter(isPlace).length} tempat, ${found} berfoto) -> ${file} (${fs.statSync(file).size} byte)`);
} else {
  const data = JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString('utf8'));
  const up = db.prepare(
    `INSERT INTO api_cache (key, payload, expires_at, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET payload = excluded.payload, expires_at = excluded.expires_at, created_at = excluded.created_at`
  );
  let n = 0;
  db.transaction(() => {
    for (const { key, value } of data.rows) {
      const ttl = key.startsWith('photo:v4:')
        ? value.photo ? 14 * DAY : 3 * DAY
        : key.startsWith('photo:tile:') ? 7 * DAY : 30 * DAY;
      up.run(key, JSON.stringify(value), now + ttl, now);
      n++;
    }
  })();
  console.log(`diimpor ${n} baris dari ${file} (diekspor ${data.exported_at})`);
}
