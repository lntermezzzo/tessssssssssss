/**
 * Fitur gabungan "Cara ke Sana".
 *
 * Satu permintaan memakai tiga layanan:
 *   DELIGHT TRAVEL -> koordinat & nama destinasi (OpenStreetMap), cuaca di tujuan
 *   Bis.In         -> halte terdekat dari pengguna & tujuan, bus yang akan tiba, okupansi
 *   OnTime         -> jam berangkat terbaik untuk tiba tepat waktu, laporan macet/banjir
 *
 * Setiap bagian berdiri sendiri: kalau satu layanan gagal, bagian itu diberi
 * status + pesan, bagian lain tetap dikirim (degraded, bukan error total).
 */

const delight = require('../clients/delight');
const bisin = require('../clients/bisin');
const ontime = require('../clients/ontime');
const { haversineMeters } = require('../lib/geo');

const MAX_WALK_M = Number(process.env.MAX_WALK_TO_STOP_M || 1500);
const ROAD_FACTOR = 1.4; // jarak jalan ≈ 1,4 × garis lurus (perkiraan kasar perkotaan)
const FALLBACK_KMH = { motorcycle: 25, car: 20 };
const BUFFER_MIN = 5;

/* ------------------------------ waktu WIB ------------------------------ */

function toWibIso(date) {
  const wib = new Date(date.getTime() + 7 * 3600 * 1000);
  return wib.toISOString().slice(0, 16) + ':00+07:00';
}

function wibClock(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(d.getTime() + 7 * 3600 * 1000).toISOString().slice(11, 16);
}

/** Target tiba bawaan: 60 menit lagi, dibulatkan ke atas ke kelipatan 15 menit. */
function defaultArrival(now = new Date()) {
  const t = new Date(now.getTime() + 60 * 60 * 1000);
  const m = t.getUTCMinutes();
  t.setUTCMinutes(Math.ceil(m / 15) * 15, 0, 0);
  return toWibIso(t);
}

/** Validasi arrive_at: ISO dengan offset, di masa depan, maksimal 7 hari (syarat OnTime). */
function validateArrival(input, now = new Date()) {
  if (!input) return { ok: true, value: defaultArrival(now), defaulted: true };
  if (!/[+-]\d{2}:\d{2}$|Z$/.test(String(input))) {
    return { ok: false, message: 'arrive_at harus ISO 8601 dengan zona waktu, contoh 2026-12-10T10:00:00+07:00' };
  }
  const t = new Date(input);
  if (Number.isNaN(t.getTime())) return { ok: false, message: 'arrive_at bukan tanggal yang valid' };
  if (t.getTime() <= now.getTime() + 5 * 60 * 1000) return { ok: false, message: 'arrive_at harus paling cepat 5 menit dari sekarang' };
  if (t.getTime() > now.getTime() + 7 * 24 * 3600 * 1000) return { ok: false, message: 'arrive_at maksimal 7 hari ke depan' };
  return { ok: true, value: String(input), defaulted: false };
}

/* ---------------------------- bagian-bagian ---------------------------- */

function failInfo(err) {
  return {
    ok: false,
    error: err?.kind || 'error',
    status: err?.status ?? null,
    message: err?.message || 'gagal',
  };
}

function nearestStop(stops, point) {
  let best = null;
  for (const s of stops) {
    const d = haversineMeters(point.lat, point.lng, s.lat, s.lng);
    if (!best || d < best.walk_m) best = { ...s, walk_m: Math.round(d) };
  }
  return best;
}

async function busSection(origin, destination) {
  let network;
  let source;
  try {
    const r = await bisin.getNetwork();
    network = r.value;
    source = { ok: true, cached: r.cached, stale: r.stale };
  } catch (err) {
    return {
      section: { status: 'unavailable', message: 'Data bus Bis.In sedang tidak bisa diambil. Coba lagi beberapa saat.' },
      source: failInfo(err),
    };
  }
  if (!network.stops.length) {
    return { section: { status: 'unavailable', message: 'Bis.In belum punya data halte.' }, source };
  }

  const from = nearestStop(network.stops, origin);
  const to = nearestStop(network.stops, destination);
  const routeIds = new Set(from.routes.map((r) => r.id));
  const shared = to.routes.filter((r) => routeIds.has(r.id));
  const section = {
    status: 'ok',
    origin_stop: { id: from.id, name: from.name, lat: from.lat, lng: from.lng, walk_m: from.walk_m, routes: from.routes.map((r) => r.code) },
    destination_stop: { id: to.id, name: to.name, lat: to.lat, lng: to.lng, walk_m: to.walk_m, routes: to.routes.map((r) => r.code) },
    direct_route: shared[0] ? { code: shared[0].code, name: shared[0].name, color: shared[0].color } : null,
    arrivals: [],
  };

  if (from.walk_m > MAX_WALK_M) {
    section.status = 'too_far';
    section.message = `Halte Bis.In terdekat (${from.name}) berjarak ${(from.walk_m / 1000).toFixed(1)} km dari kamu, terlalu jauh untuk jalan kaki.`;
    return { section, source };
  }
  if (from.id === to.id) {
    section.status = 'same_stop';
    section.message = `Tujuan dekat dengan halte yang sama (${from.name}); lebih cepat jalan kaki.`;
    return { section, source };
  }

  try {
    const r = await bisin.getArrivals(from.id);
    const list = (r.value?.arrivals || []).map((a) => ({
      plate: a.plate,
      route_code: a.route?.code || null,
      route_name: a.route?.name || null,
      route_color: a.route?.color || null,
      eta_minutes: a.eta_minutes,
      distance_km: a.distance_km,
      occupancy_pct: a.occupancy?.percentage ?? null,
      occupancy_category: a.occupancy?.category ?? null,
      goes_to_destination: section.direct_route ? a.route?.code === section.direct_route.code : false,
    }));
    section.arrivals = list;
    source.arrivals = { ok: true, cached: r.cached, stale: r.stale };
    if (!section.direct_route) {
      section.message = `Tidak ada rute Bis.In langsung dari ${from.name} ke ${to.name}.`;
    } else if (!list.some((a) => a.goes_to_destination)) {
      section.message = `Belum ada bus rute ${section.direct_route.code} yang menuju ${from.name} saat ini.`;
    }
  } catch (err) {
    section.status = 'arrivals_unavailable';
    section.message =
      err.kind === 'not_configured'
        ? 'Key Bis.In belum dipasang, jadwal kedatangan tidak bisa ditampilkan.'
        : err.status === 401 || err.status === 403
          ? 'Key Bis.In ditolak. Hubungi kelompok Bis.In.'
          : 'Jadwal kedatangan bus sedang tidak tersedia.';
    source.arrivals = failInfo(err);
  }
  return { section, source };
}

function estimateDeparture(origin, destination, vehicle, targetArrival) {
  const roadKm = (haversineMeters(origin.lat, origin.lng, destination.lat, destination.lng) / 1000) * ROAD_FACTOR;
  const minutes = Math.max(5, Math.round((roadKm / FALLBACK_KMH[vehicle]) * 60));
  const dep = new Date(new Date(targetArrival).getTime() - (minutes + BUFFER_MIN) * 60 * 1000);
  return { departure: toWibIso(dep), duration_minutes: minutes, confidence: 'low', meets_target: true };
}

async function departureSection(origin, destination, vehicle, targetArrival) {
  try {
    const r = await ontime.predict({ origin, destination, vehicle, targetArrival });
    const p = r.value || {};
    const slim = (s) =>
      s && {
        departure: s.departure,
        departure_wib: wibClock(s.departure),
        duration_minutes: s.durationMinutes,
        confidence: s.confidence,
        meets_target: s.meetsTarget,
        source: s.source,
      };
    const recommended = slim(p.latestSafe) || slim(p.fastest);
    return {
      section: {
        status: 'ok',
        source: 'ontime',
        target_arrival: p.targetArrival || targetArrival,
        buffer_minutes: p.bufferMinutes ?? BUFFER_MIN,
        recommended,
        fastest: slim(p.fastest),
        slots: (p.slots || []).map(slim),
        message: recommended
          ? `Berangkat paling lambat ${recommended.departure_wib} WIB (perjalanan sekitar ${recommended.duration_minutes} menit).`
          : 'OnTime tidak menemukan jam berangkat yang memenuhi target tiba.',
      },
      source: { ok: true, cached: r.cached, stale: r.stale },
    };
  } catch (err) {
    const est = estimateDeparture(origin, destination, vehicle, targetArrival);
    return {
      section: {
        status: 'estimated',
        source: 'estimate',
        target_arrival: targetArrival,
        buffer_minutes: BUFFER_MIN,
        recommended: { ...est, departure_wib: wibClock(est.departure) },
        fastest: null,
        slots: [],
        message:
          `Prediksi OnTime tidak tersedia (${err.kind === 'not_configured' ? 'kredensial belum dipasang' : 'layanan tidak menjawab'}). ` +
          `Perkiraan kasar dari jarak: berangkat ${wibClock(est.departure)} WIB, sekitar ${est.duration_minutes} menit.`,
      },
      source: failInfo(err),
    };
  }
}

async function conditionsSection(destination) {
  try {
    const r = await ontime.conditions(destination.lat, destination.lng);
    const items = (r.value?.items || []).map((c) => ({
      kind: c.kind,
      lat: c.lat,
      lng: c.lon,
      distance_m: Math.round(haversineMeters(destination.lat, destination.lng, c.lat, c.lon)),
      expires_at: c.expires ? new Date(c.expires * 1000).toISOString() : null,
    }));
    const flood = items.filter((c) => c.kind === 'flood').length;
    const traffic = items.filter((c) => c.kind === 'traffic').length;
    const warnings = [];
    if (flood) warnings.push(`${flood} laporan banjir di sekitar tujuan`);
    if (traffic) warnings.push(`${traffic} laporan macet di sekitar tujuan`);
    return { section: { status: 'ok', items, warnings }, source: { ok: true, cached: r.cached, stale: r.stale } };
  } catch (err) {
    return {
      section: { status: 'unavailable', items: [], warnings: [], message: 'Laporan macet/banjir OnTime tidak tersedia.' },
      source: failInfo(err),
    };
  }
}

async function weatherSection(destination) {
  try {
    const r = await delight.getContext(destination.lat, destination.lng);
    const c = r.value || {};
    return {
      section: {
        status: 'ok',
        location: c.location?.label || c.location?.display_name || null,
        weather: c.weather || null,
        advisory: c.advisory || null,
        best_window_6h: c.best_window_6h || null,
      },
      source: { ok: true, cached: r.cached, stale: r.stale },
    };
  } catch (err) {
    return { section: { status: 'unavailable', message: 'Cuaca di tujuan tidak tersedia.' }, source: failInfo(err) };
  }
}

function buildSummary({ destination, bus, departure, conditions }) {
  const parts = [];
  if (departure.recommended) {
    parts.push(
      `${departure.source === 'ontime' ? 'Menurut OnTime, berangkat' : 'Perkiraan kasar: berangkat'} ${departure.recommended.departure_wib} WIB untuk tiba di ${destination.name}.`
    );
  }
  if (bus.status === 'ok' && bus.direct_route) {
    const next = bus.arrivals.find((a) => a.goes_to_destination);
    parts.push(
      next
        ? `Atau naik bus ${next.route_code} (${next.plate}) dari halte ${bus.origin_stop.name}, tiba ${next.eta_minutes} menit lagi, okupansi ${next.occupancy_category}.`
        : `Bus rute ${bus.direct_route.code} lewat halte ${bus.origin_stop.name}, tapi belum ada yang menuju halte itu sekarang.`
    );
  } else if (bus.message) {
    parts.push(bus.message);
  }
  if (conditions.warnings?.length) parts.push(`Perhatian: ${conditions.warnings.join(', ')}.`);
  return parts.join(' ');
}

/**
 * @param {object} q { placeId?, to?:{lat,lng,name}, origin:{lat,lng}, vehicle, arriveAt }
 */
async function getTripAdvice(q) {
  const sources = {};
  let destination;

  if (q.placeId) {
    try {
      const r = await delight.getPlace(q.placeId);
      const p = r.value;
      destination = { id: p.id, name: p.name, category: p.category, lat: p.lat, lng: p.lng, source: 'delight' };
      sources.delight_place = { ok: true, cached: r.cached, stale: r.stale };
    } catch (err) {
      sources.delight_place = failInfo(err);
      if (!q.to) {
        const e = new Error(
          err.status === 404
            ? 'Destinasi tidak ditemukan di DELIGHT TRAVEL.'
            : 'DELIGHT TRAVEL tidak bisa dihubungi. Kirim to_lat dan to_lng sebagai cadangan.'
        );
        e.status = err.status === 404 ? 404 : 503;
        e.sources = sources;
        throw e;
      }
    }
  }
  if (!destination) {
    destination = { id: null, name: q.to.name || 'Tujuan', category: null, lat: q.to.lat, lng: q.to.lng, source: 'query' };
  }

  const [bus, departure, conditions, weather] = await Promise.all([
    busSection(q.origin, destination),
    departureSection(q.origin, destination, q.vehicle, q.arriveAt),
    conditionsSection(destination),
    weatherSection(destination),
  ]);

  sources.bisin = bus.source;
  sources.ontime_predict = departure.source;
  sources.ontime_conditions = conditions.source;
  sources.delight_context = weather.source;

  const degraded = Object.values(sources).some((s) => s && s.ok === false) ||
    Object.values(sources).some((s) => s?.arrivals && s.arrivals.ok === false);

  return {
    generated_at: new Date().toISOString(),
    origin: q.origin,
    destination,
    straight_distance_m: Math.round(haversineMeters(q.origin.lat, q.origin.lng, destination.lat, destination.lng)),
    vehicle: q.vehicle,
    summary: buildSummary({ destination, bus: bus.section, departure: departure.section, conditions: conditions.section }),
    departure: departure.section,
    bus: bus.section,
    conditions: conditions.section,
    weather: weather.section,
    degraded,
    sources,
    attribution: 'Destinasi © OpenStreetMap contributors via DELIGHT TRAVEL · Bus: Bis.In (data simulasi) · Prediksi & kondisi jalan: OnTime',
  };
}

module.exports = { getTripAdvice, validateArrival, defaultArrival, toWibIso, wibClock, estimateDeparture, nearestStop };
