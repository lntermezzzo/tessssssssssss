const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  console.error('[auth] FATAL: JWT_SECRET belum di-set di .env');
  process.exit(1);
}

const TOKEN_TTL = process.env.JWT_TTL || '7d';

function signToken(user) {
  return jwt.sign(
    { sub: user.id, email: user.email, name: user.name, role: user.role || 'user' },
    JWT_SECRET,
    { expiresIn: TOKEN_TTL }
  );
}

function extractToken(req) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) return header.slice(7).trim();
  return null;
}

/** Wajib login. Tolak 401 kalau token tidak ada / tidak valid. */
function requireAuth(req, res, next) {
  const token = extractToken(req);
  if (!token) {
    return res.status(401).json({
      error: 'unauthorized',
      message: 'Header Authorization: Bearer <token> diperlukan',
    });
  }
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch (err) {
    return res.status(401).json({
      error: 'invalid_token',
      message:
        err.name === 'TokenExpiredError'
          ? 'Token sudah kadaluarsa, silakan login ulang'
          : 'Token tidak valid',
    });
  }
}

/** Login opsional: kalau ada token dipakai, kalau tidak lanjut sebagai anonim. */
function optionalAuth(req, _res, next) {
  const token = extractToken(req);
  if (token) {
    try {
      req.user = jwt.verify(token, JWT_SECRET);
    } catch {
      /* abaikan token invalid, lanjut sebagai anonim */
    }
  }
  next();
}

module.exports = { signToken, requireAuth, optionalAuth, JWT_SECRET };
