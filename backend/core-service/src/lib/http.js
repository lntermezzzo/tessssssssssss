/**
 * Wrapper fetch dengan timeout, retry, dan User-Agent wajib.
 *
 * Catatan penting: Nominatim & Overpass MEWAJIBKAN User-Agent yang identifiable.
 * Request tanpa User-Agent bisa diblokir permanen oleh server mereka.
 */

const USER_AGENT =
  process.env.HTTP_USER_AGENT ||
  'DelightTravel/2.0 (II3160 TST academic project ITB; sabeb.stei.fun)';

/**
 * @param {string} url
 * @param {object} opts
 * @param {number} opts.timeoutMs  default 20000
 * @param {number} opts.retries    default 2
 * @param {string} opts.method     default GET
 * @param {string} opts.body       body (untuk POST Overpass)
 * @param {object} opts.headers
 */
async function fetchJson(url, opts = {}) {
  const {
    timeoutMs = 20000,
    retries = 2,
    method = 'GET',
    body = undefined,
    headers = {},
  } = opts;

  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method,
        body,
        signal: controller.signal,
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
          ...headers,
        },
      });

      if (res.status === 429 || res.status === 504 || res.status >= 500) {
        throw new Error(`upstream ${res.status}`);
      }
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        const e = new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
        e.status = res.status >= 500 ? 503 : res.status;
        throw e;
      }
      return await res.json();
    } catch (err) {
      lastErr = err;
      // backoff: 0.8s, 2.4s
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 800 * Math.pow(3, attempt)));
      }
    } finally {
      clearTimeout(timer);
    }
  }

  // Semua percobaan gagal. Tandai sebagai 503 (bukan 500) supaya klien/partner
  // tahu ini masalah sumber data eksternal, bukan request mereka yang salah.
  const host = (() => {
    try {
      return new URL(url).host;
    } catch {
      return 'upstream';
    }
  })();
  const e = new Error(
    `Sumber data eksternal (${host}) tidak bisa dihubungi: ${lastErr?.message || 'unknown'}`
  );
  e.status = lastErr?.status && lastErr.status < 500 ? lastErr.status : 503;
  e.code = 'upstream_unavailable';
  e.cause = lastErr;
  throw e;
}

module.exports = { fetchJson, USER_AGENT };
