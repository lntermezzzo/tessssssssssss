/**
 * API key per kelompok mitra (bonus auth TST).
 *
 * Desain:
 *  - Satu key per kelompok. Key mentah hanya ditampilkan SEKALI saat dibuat;
 *    yang disimpan di database hanya hash SHA-256-nya. Kalau database bocor,
 *    key tidak bisa dipakai ulang.
 *  - Key bisa dicabut (revoked_at diisi) tanpa memengaruhi kelompok lain.
 *  - Tiap key punya daftar scope. Endpoint memeriksa scope yang dibutuhkan,
 *    jadi otorisasinya per endpoint, bukan sekadar "punya key atau tidak".
 *
 * Format key: dt_<24 byte acak dalam base64url>, contoh dt_Qm9...  (35 karakter)
 */

const crypto = require('crypto');
const db = require('../db');

const SCOPES = ['places:read', 'context:read', 'recommendations:read'];
const KEY_PREFIX = 'dt_';

function hashKey(raw) {
  return crypto.createHash('sha256').update(String(raw)).digest('hex');
}

function generateRawKey() {
  return KEY_PREFIX + crypto.randomBytes(24).toString('base64url');
}

function normalizeScopes(scopes) {
  if (!scopes || (Array.isArray(scopes) && scopes.length === 0)) return [...SCOPES];
  const list = Array.isArray(scopes) ? scopes : String(scopes).split(',');
  const clean = [...new Set(list.map((s) => String(s).trim()).filter(Boolean))];
  const unknown = clean.filter((s) => !SCOPES.includes(s));
  if (unknown.length) {
    const e = new Error(`Scope tidak dikenal: ${unknown.join(', ')}. Pilihan: ${SCOPES.join(', ')}`);
    e.status = 400;
    e.code = 'invalid_scope';
    throw e;
  }
  return clean;
}

function toPublic(row) {
  if (!row) return null;
  return {
    id: row.id,
    group_name: row.group_name,
    key_preview: `${row.key_prefix}…`,
    scopes: row.scopes.split(',').filter(Boolean),
    status: row.revoked_at ? 'revoked' : 'active',
    created_at: row.created_at,
    revoked_at: row.revoked_at,
    last_used_at: row.last_used_at,
    request_count: row.request_count,
    note: row.note,
  };
}

/** Buat key baru. Return { key (mentah, tampilkan sekali), record }. */
function createKey({ groupName, scopes, note }) {
  const name = String(groupName || '').trim();
  if (name.length < 2 || name.length > 60) {
    const e = new Error('group_name wajib, 2–60 karakter');
    e.status = 400;
    e.code = 'invalid_group_name';
    throw e;
  }
  const scopeList = normalizeScopes(scopes);
  const raw = generateRawKey();
  const info = db
    .prepare(
      `INSERT INTO partner_keys (group_name, key_hash, key_prefix, scopes, note)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(name, hashKey(raw), raw.slice(0, 8), scopeList.join(','), note ? String(note).slice(0, 200) : null);
  const row = db.prepare('SELECT * FROM partner_keys WHERE id = ?').get(info.lastInsertRowid);
  return { key: raw, record: toPublic(row) };
}

function listKeys() {
  return db.prepare('SELECT * FROM partner_keys ORDER BY id').all().map(toPublic);
}

function revokeKey(id) {
  const row = db.prepare('SELECT * FROM partner_keys WHERE id = ?').get(Number(id));
  if (!row) return null;
  if (!row.revoked_at) {
    db.prepare("UPDATE partner_keys SET revoked_at = datetime('now') WHERE id = ?").run(row.id);
  }
  return toPublic(db.prepare('SELECT * FROM partner_keys WHERE id = ?').get(row.id));
}

function restoreKey(id) {
  const row = db.prepare('SELECT * FROM partner_keys WHERE id = ?').get(Number(id));
  if (!row) return null;
  db.prepare('UPDATE partner_keys SET revoked_at = NULL WHERE id = ?').run(row.id);
  return toPublic(db.prepare('SELECT * FROM partner_keys WHERE id = ?').get(row.id));
}

/**
 * Cari key berdasarkan nilai mentah dari header.
 * Return { status: 'ok'|'unknown'|'revoked', row }.
 */
function lookup(raw) {
  if (!raw || !String(raw).startsWith(KEY_PREFIX)) return { status: 'unknown', row: null };
  const row = db.prepare('SELECT * FROM partner_keys WHERE key_hash = ?').get(hashKey(raw));
  if (!row) return { status: 'unknown', row: null };
  if (row.revoked_at) return { status: 'revoked', row };
  return { status: 'ok', row };
}

function touch(id) {
  try {
    db.prepare(
      "UPDATE partner_keys SET last_used_at = datetime('now'), request_count = request_count + 1 WHERE id = ?"
    ).run(id);
  } catch {
    /* statistik pemakaian tidak boleh menggagalkan request */
  }
}

module.exports = {
  SCOPES,
  createKey,
  listKeys,
  revokeKey,
  restoreKey,
  lookup,
  touch,
  toPublic,
  hashKey,
  normalizeScopes,
};
