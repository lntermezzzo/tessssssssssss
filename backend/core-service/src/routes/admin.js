/**
 * Endpoint admin: kelola API key kelompok mitra.
 * Hanya untuk akun berperan "admin" (email di ADMIN_EMAILS pada .env).
 *
 *   GET    /api/admin/keys              daftar key (tanpa nilai mentah)
 *   POST   /api/admin/keys              buat key baru, nilai mentah ditampilkan SEKALI
 *   POST   /api/admin/keys/:id/revoke   cabut key
 *   POST   /api/admin/keys/:id/restore  aktifkan lagi key yang dicabut
 */

const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { requireRole } = require('../middleware/partner');
const keys = require('../services/partnerKeys');

const router = express.Router();

router.use(requireAuth, requireRole('admin'));

router.get('/keys', (_req, res) => {
  const list = keys.listKeys();
  res.json({ total: list.length, keys: list, available_scopes: keys.SCOPES });
});

router.post('/keys', (req, res, next) => {
  try {
    const { group_name, scopes, note } = req.body || {};
    const { key, record } = keys.createKey({ groupName: group_name, scopes, note });
    res.status(201).json({
      message: 'Key dibuat. Simpan sekarang: nilai key tidak bisa ditampilkan lagi.',
      api_key: key,
      key: record,
      usage: 'Kirim di header X-API-Key pada setiap request.',
    });
  } catch (err) {
    next(err);
  }
});

router.post('/keys/:id/revoke', (req, res) => {
  const rec = keys.revokeKey(req.params.id);
  if (!rec) return res.status(404).json({ error: 'key_not_found', message: 'Key tidak ditemukan' });
  res.json({ message: `Key ${rec.group_name} dicabut`, key: rec });
});

router.post('/keys/:id/restore', (req, res) => {
  const rec = keys.restoreKey(req.params.id);
  if (!rec) return res.status(404).json({ error: 'key_not_found', message: 'Key tidak ditemukan' });
  res.json({ message: `Key ${rec.group_name} aktif lagi`, key: rec });
});

module.exports = router;
