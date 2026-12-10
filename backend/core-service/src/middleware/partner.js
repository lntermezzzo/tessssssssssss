/**
 * Middleware akses untuk endpoint yang dipakai kelompok lain.
 *
 * Urutan pemeriksaan:
 *  1. Ada header X-API-Key  -> wajib valid, aktif, dan punya scope endpoint ini.
 *       tidak dikenal  -> 401 invalid_api_key
 *       sudah dicabut  -> 403 api_key_revoked
 *       scope kurang   -> 403 insufficient_scope
 *  2. Ada JWT pengguna yang valid (aplikasi mobile kita sendiri) -> lolos.
 *  3. Tanpa keduanya:
 *       PARTNER_KEY_REQUIRED=true  -> 401 api_key_required
 *       selain itu (default)       -> lolos sebagai anonim, dengan batas laju lebih ketat.
 *
 * Mode default "opsional" dipilih supaya kelompok yang sudah memakai endpoint
 * publik (Bis.In memakai /context tanpa key) tidak tiba-tiba rusak. Setelah
 * semua mitra menerima key, set PARTNER_KEY_REQUIRED=true di .env.
 */

const jwt = require('jsonwebtoken');
const keys = require('../services/partnerKeys');
const { JWT_SECRET } = require('./auth');

function keyRequired() {
  return String(process.env.PARTNER_KEY_REQUIRED || 'false').toLowerCase() === 'true';
}

function partnerAccess(scope) {
  return (req, res, next) => {
    const raw = req.headers['x-api-key'];

    if (raw) {
      const { status, row } = keys.lookup(String(raw).trim());
      if (status === 'unknown') {
        return res.status(401).json({
          error: 'invalid_api_key',
          message: 'X-API-Key tidak dikenal. Minta key ke kelompok sabeb (DELIGHT TRAVEL).',
        });
      }
      if (status === 'revoked') {
        return res.status(403).json({
          error: 'api_key_revoked',
          message: `Key untuk kelompok ${row.group_name} sudah dicabut. Hubungi kelompok sabeb.`,
        });
      }
      const scopes = row.scopes.split(',');
      if (scope && !scopes.includes(scope)) {
        return res.status(403).json({
          error: 'insufficient_scope',
          message: `Key ini tidak punya akses "${scope}". Scope yang dimiliki: ${scopes.join(', ')}`,
        });
      }
      req.partner = { id: row.id, group: row.group_name, scopes };
      keys.touch(row.id);
      return next();
    }

    const auth = req.headers.authorization || '';
    if (auth.startsWith('Bearer ')) {
      try {
        req.user = jwt.verify(auth.slice(7).trim(), JWT_SECRET);
        return next();
      } catch {
        /* token tidak valid: diperlakukan seperti tanpa kredensial */
      }
    }

    if (keyRequired()) {
      return res.status(401).json({
        error: 'api_key_required',
        message: 'Endpoint ini butuh header X-API-Key (kelompok mitra) atau Authorization: Bearer <token>.',
      });
    }

    req.anonymous = true;
    next();
  };
}

/** Wajib login dengan peran tertentu (dipakai untuk endpoint admin). */
function requireRole(role) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'unauthorized', message: 'Login diperlukan' });
    }
    if ((req.user.role || 'user') !== role) {
      return res.status(403).json({
        error: 'forbidden',
        message: `Endpoint ini hanya untuk peran ${role}`,
      });
    }
    next();
  };
}

module.exports = { partnerAccess, requireRole, keyRequired };
