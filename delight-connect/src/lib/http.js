/**
 * Klien HTTP untuk API kelompok lain, dengan ketahanan yang diminta rubrik:
 *  - timeout per request (AbortController)
 *  - retry 1x hanya untuk kegagalan jaringan / 5xx / 429 (bukan 4xx lain)
 *  - circuit breaker per layanan: setelah 3 kegagalan beruntun, layanan itu
 *    dilewati selama 60 detik supaya pengguna tidak menunggu timeout berulang
 *  - setiap panggilan dicatat ke log (bukti pemanggilan untuk TST-5)
 */

const calllog = require('./calllog');

const BREAKER_THRESHOLD = 3;
const BREAKER_COOLDOWN_MS = 60_000;
const breakers = new Map(); // service -> { fails, openUntil }

class UpstreamError extends Error {
  constructor(service, message, { status = null, kind = 'error', body = null } = {}) {
    super(message);
    this.service = service;
    this.status = status;
    this.kind = kind; // timeout | network | http | circuit_open | not_configured
    this.body = body;
  }
}

function breakerState(service) {
  const b = breakers.get(service) || { fails: 0, openUntil: 0 };
  breakers.set(service, b);
  return b;
}

function isOpen(service) {
  return breakerState(service).openUntil > Date.now();
}

function recordResult(service, ok) {
  const b = breakerState(service);
  if (ok) {
    b.fails = 0;
    b.openUntil = 0;
  } else {
    b.fails += 1;
    if (b.fails >= BREAKER_THRESHOLD) b.openUntil = Date.now() + BREAKER_COOLDOWN_MS;
  }
}

function breakerSnapshot() {
  const out = {};
  for (const [service, b] of breakers) {
    out[service] = {
      consecutive_failures: b.fails,
      open: b.openUntil > Date.now(),
      open_until: b.openUntil > Date.now() ? new Date(b.openUntil).toISOString() : null,
    };
  }
  return out;
}

function resetBreakers() {
  breakers.clear();
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * @param {string} service  nama layanan (delight | bisin | ontime), untuk log & breaker
 * @param {string} url
 * @param {object} opts     { method, headers, body, timeoutMs, retries }
 * @returns {Promise<{data:any, status:number, ms:number}>}
 */
async function requestJson(service, url, opts = {}) {
  const { method = 'GET', headers = {}, body, timeoutMs = 8000, retries = 1 } = opts;

  if (isOpen(service)) {
    const err = new UpstreamError(service, `${service} dilewati sementara (gagal ${BREAKER_THRESHOLD}x beruntun)`, {
      kind: 'circuit_open',
    });
    calllog.record({ service, method, url, status: null, ms: 0, outcome: 'circuit_open' });
    throw err;
  }

  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const t0 = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method,
        headers: {
          Accept: 'application/json',
          'User-Agent': process.env.HTTP_USER_AGENT || 'delight-connect/1.0 (kelompok sabeb K01)',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...headers,
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      clearTimeout(timer);
      const ms = Date.now() - t0;
      const text = await res.text();
      let data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = { raw: text.slice(0, 300) };
      }
      calllog.record({ service, method, url, status: res.status, ms, outcome: res.ok ? 'ok' : 'http_error', attempt });

      if (res.ok) {
        recordResult(service, true);
        return { data, status: res.status, ms };
      }

      const retryable = res.status >= 500 || res.status === 429;
      lastErr = new UpstreamError(service, `${service} membalas HTTP ${res.status}`, {
        status: res.status,
        kind: 'http',
        body: data,
      });
      if (!retryable) {
        // 4xx = masalah request kita (key salah, parameter salah): jangan dihitung
        // sebagai layanan mati, dan jangan diulang.
        throw lastErr;
      }
      if (attempt < retries) {
        const ra = Number(res.headers.get('retry-after'));
        await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 2000) : 400);
      }
    } catch (err) {
      clearTimeout(timer);
      if (err instanceof UpstreamError && err.kind === 'http' && err.status < 500 && err.status !== 429) {
        throw err;
      }
      const ms = Date.now() - t0;
      if (!(err instanceof UpstreamError)) {
        const timeout = err.name === 'AbortError';
        lastErr = new UpstreamError(
          service,
          timeout ? `${service} tidak menjawab dalam ${timeoutMs / 1000} detik` : `${service} tidak bisa dihubungi: ${err.message}`,
          { kind: timeout ? 'timeout' : 'network' }
        );
        calllog.record({ service, method, url, status: null, ms, outcome: lastErr.kind, attempt });
      }
      if (attempt < retries) await sleep(400);
    }
  }
  recordResult(service, false);
  throw lastErr;
}

module.exports = { requestJson, UpstreamError, breakerSnapshot, resetBreakers };
