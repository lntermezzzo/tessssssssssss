const http = require('node:http');

const jsonHeaders = { Accept: 'application/json', 'Content-Type': 'application/json' };
const onTimeUrl = 'https://duotrio.stei.fun/api/predict';
const bisInUrl = 'https://bisin.stei.fun/api/bisin/arrivals';
const hour = 60 * 60 * 1000;

class GatewayError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function send(response, status, payload) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(payload));
}

async function readJson(request) {
  let raw = '';
  for await (const chunk of request) {
    raw += chunk;
    if (Buffer.byteLength(raw) > 4096) throw new GatewayError(413, 'Isi permintaan terlalu besar.');
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new GatewayError(400, 'Isi permintaan bukan JSON yang valid.');
  }
}

function isCoordinate(value) {
  return Array.isArray(value) && value.length === 2 &&
    Number.isFinite(value[0]) && Math.abs(value[0]) <= 90 &&
    Number.isFinite(value[1]) && Math.abs(value[1]) <= 180;
}

function validatePrediction(data) {
  const { origin, destination, vehicle, targetArrival } = data || {};
  if (!isCoordinate(origin) || !isCoordinate(destination) || !['motorcycle', 'car'].includes(vehicle)) {
    throw new GatewayError(400, 'Koordinat atau jenis kendaraan tidak valid.');
  }
  const validTime = typeof targetArrival === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$/.test(targetArrival);
  const until = validTime ? Date.parse(targetArrival) - Date.now() : NaN;
  if (!(until > 0 && until <= 7 * 24 * hour)) {
    throw new GatewayError(400, 'Target tiba harus di masa depan dan maksimal 7 hari ke depan.');
  }
  return { origin, destination, vehicle, targetArrival };
}

function createPartnerGateway({ onTimeKey, bisInKey, authBase, fetchImpl = fetch }) {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const prediction = req.method === 'POST' && url.pathname === '/api/partners/ontime/predict';
      const arrivals = req.method === 'GET' && url.pathname === '/api/partners/bisin/arrivals';
      if (req.method === 'GET' && url.pathname === '/api/partners/health') {
        return send(res, 200, { status: 'ok', ontime: Boolean(onTimeKey), bisin: Boolean(bisInKey) });
      }
      if (!prediction && !arrivals) return send(res, 404, { message: 'Endpoint tidak ditemukan.' });

      const key = prediction ? onTimeKey : bisInKey;
      const service = prediction ? 'OnTime' : 'Bis.In';
      if (!key) return send(res, 503, { message: 'Key mitra ' + service + ' belum dikonfigurasi.' });

      const authorization = req.headers.authorization;
      if (!/^Bearer \S+$/i.test(authorization || '')) return send(res, 401, { message: 'Masuk ke Delight Travel terlebih dahulu.' });
      const account = await fetchImpl(authBase + '/auth/me', {
        headers: { Accept: 'application/json', Authorization: authorization },
        signal: AbortSignal.timeout(7000),
      });
      if (account.status === 401 || account.status === 403) {
        return send(res, 401, { message: 'Sesi Delight Travel tidak valid.' });
      }
      if (!account.ok) return send(res, 502, { message: 'Sesi Delight Travel belum dapat diverifikasi.' });

      let upstreamUrl = onTimeUrl;
      let body;
      if (prediction) {
        body = JSON.stringify(validatePrediction(await readJson(req)));
      } else {
        const stopId = url.searchParams.get('stop_id');
        if (!/^[a-z0-9]{1,64}$/i.test(stopId || '')) return send(res, 400, { message: 'ID halte tidak valid.' });
        upstreamUrl = bisInUrl + '?' + new URLSearchParams({ stop_id: stopId });
      }

      const upstream = await fetchImpl(upstreamUrl, {
        method: req.method,
        headers: { ...jsonHeaders, 'X-API-Key': key },
        body,
        signal: AbortSignal.timeout(prediction ? 28000 : 8000),
      });
      const data = await upstream.json().catch(() => null);
      if (upstream.status === 401 || upstream.status === 403) {
        return send(res, 503, { message: 'Kredensial mitra ' + service + ' perlu diperiksa.' });
      }
      if (!data || upstream.status >= 500) {
        return send(res, 502, { message: service + ' belum dapat memberi respons.' });
      }
      if (!upstream.ok) {
        return send(res, upstream.status, { message: data.message || data.error || 'Permintaan ke ' + service + ' ditolak.' });
      }
      return send(res, upstream.status, data);
    } catch (error) {
      return send(res, error.status || 502, {
        message: error instanceof GatewayError ? error.message : 'Layanan transportasi belum dapat dihubungi.',
      });
    }
  });
}

if (require.main === module) {
  const port = Number(process.env.PARTNER_GATEWAY_PORT || 8091);
  const host = process.env.PARTNER_GATEWAY_HOST || '127.0.0.1';
  const authBase = (process.env.DELIGHT_TRAVEL_API_URL || 'https://sabeb.stei.fun/api').replace(/\/+$/, '');
  const server = createPartnerGateway({
    onTimeKey: process.env.ONTIME_API_KEY,
    bisInKey: process.env.BISIN_API_KEY,
    authBase,
  });
  server.requestTimeout = 10000;
  server.listen(port, host, () => console.log('Delight Travel partner gateway listening at ' + host + ':' + port));
}

module.exports = { createPartnerGateway };
