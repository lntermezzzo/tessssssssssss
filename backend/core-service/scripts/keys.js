#!/usr/bin/env node
/**
 * Kelola API key kelompok mitra langsung dari shell STB (tanpa login admin).
 *
 *   docker compose exec core-service node scripts/keys.js list
 *   docker compose exec core-service node scripts/keys.js create "Bis.In" [scope1,scope2] [catatan]
 *   docker compose exec core-service node scripts/keys.js revoke <id>
 *   docker compose exec core-service node scripts/keys.js restore <id>
 *
 * Scope: places:read, context:read, recommendations:read (default: semua).
 */

require('dotenv').config();
const keys = require('../src/services/partnerKeys');

const [cmd, a1, a2, a3] = process.argv.slice(2);

function table(list) {
  if (!list.length) return console.log('(belum ada key)');
  for (const k of list) {
    console.log(
      `#${k.id}  ${k.status.padEnd(7)}  ${k.group_name.padEnd(20)}  ${k.key_preview}  ` +
        `${k.scopes.join(',')}  dipakai ${k.request_count}x  terakhir ${k.last_used_at || '-'}`
    );
  }
}

try {
  if (cmd === 'list') {
    table(keys.listKeys());
  } else if (cmd === 'create') {
    const { key, record } = keys.createKey({ groupName: a1, scopes: a2, note: a3 });
    console.log(`Key untuk ${record.group_name} (#${record.id}), scope ${record.scopes.join(',')}:`);
    console.log(`\n  ${key}\n`);
    console.log('Kirim ke kelompok itu lewat jalur pribadi. Nilai ini TIDAK bisa ditampilkan lagi.');
  } else if (cmd === 'revoke' || cmd === 'restore') {
    const rec = cmd === 'revoke' ? keys.revokeKey(a1) : keys.restoreKey(a1);
    if (!rec) {
      console.error('Key tidak ditemukan');
      process.exit(1);
    }
    console.log(`#${rec.id} ${rec.group_name}: ${rec.status}`);
  } else {
    console.log('Pemakaian: node scripts/keys.js list | create <kelompok> [scopes] [catatan] | revoke <id> | restore <id>');
    process.exit(cmd ? 1 : 0);
  }
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
