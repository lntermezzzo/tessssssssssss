/**
 * GET /api/partner/whoami — kelompok mitra mengecek key-nya sendiri.
 * Berguna saat integrasi: "key saya terbaca sebagai kelompok apa, scope-nya apa?"
 */

const express = require('express');
const keys = require('../services/partnerKeys');

const router = express.Router();

router.get('/whoami', (req, res) => {
  const raw = req.headers['x-api-key'];
  if (!raw) {
    return res.status(401).json({ error: 'api_key_required', message: 'Kirim header X-API-Key' });
  }
  const { status, row } = keys.lookup(String(raw).trim());
  if (status === 'unknown') {
    return res.status(401).json({ error: 'invalid_api_key', message: 'X-API-Key tidak dikenal' });
  }
  if (status === 'revoked') {
    return res.status(403).json({ error: 'api_key_revoked', message: `Key ${row.group_name} sudah dicabut` });
  }
  const rec = keys.toPublic(row);
  res.json({
    group_name: rec.group_name,
    scopes: rec.scopes,
    status: rec.status,
    request_count: rec.request_count,
    last_used_at: rec.last_used_at,
    rate_limit_per_minute: Number(process.env.PARTNER_RATE_LIMIT_PER_MINUTE || 120),
  });
});

module.exports = router;
