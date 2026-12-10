/**
 * Integrasi Open-Meteo — CUACA.
 *
 * Gratis, tanpa API key, tanpa limit untuk pemakaian non-komersial.
 * Ini yang mengisi bounded context "Konteks Lingkungan" di makalah DDD:
 * cuaca dipakai bukan cuma untuk ditampilkan, tapi untuk MENGUBAH urutan
 * rekomendasi (hujan -> prioritaskan destinasi indoor).
 */

const { fetchJson } = require('../lib/http');
const { snapToGrid } = require('../lib/geo');
const cache = require('../lib/cache');

const BASE = process.env.OPENMETEO_BASE || 'https://api.open-meteo.com/v1/forecast';
const WEATHER_TTL_SECONDS = Number(process.env.WEATHER_CACHE_TTL || 15 * 60); // 15 menit

/** Kode cuaca WMO -> deskripsi Bahasa Indonesia + ikon. */
const WMO = {
  0: ['Cerah', '☀️'],
  1: ['Cerah berawan', '🌤️'],
  2: ['Berawan sebagian', '⛅'],
  3: ['Berawan', '☁️'],
  45: ['Berkabut', '🌫️'],
  48: ['Kabut beku', '🌫️'],
  51: ['Gerimis ringan', '🌦️'],
  53: ['Gerimis', '🌦️'],
  55: ['Gerimis lebat', '🌧️'],
  61: ['Hujan ringan', '🌦️'],
  63: ['Hujan sedang', '🌧️'],
  65: ['Hujan lebat', '🌧️'],
  66: ['Hujan beku ringan', '🌧️'],
  67: ['Hujan beku lebat', '🌧️'],
  71: ['Salju ringan', '🌨️'],
  73: ['Salju sedang', '🌨️'],
  75: ['Salju lebat', '🌨️'],
  80: ['Hujan lokal ringan', '🌦️'],
  81: ['Hujan lokal sedang', '🌧️'],
  82: ['Hujan lokal lebat', '⛈️'],
  95: ['Badai petir', '⛈️'],
  96: ['Badai petir & hujan es', '⛈️'],
  99: ['Badai petir hebat', '⛈️'],
};

function describe(code) {
  const [text, icon] = WMO[code] || ['Tidak diketahui', '❓'];
  return { text, icon };
}

/** Apakah kode cuaca ini berarti hujan/badai. */
function isWet(code) {
  return code >= 51;
}

/**
 * Ambil cuaca saat ini + prakiraan per jam 24 jam ke depan.
 * @returns {Promise<{weather: object, cached: boolean}>}
 */
async function getWeather(lat, lng) {
  // Snap ke ~1.1 km — cuaca tidak berbeda dalam jarak sedekat itu.
  const g = snapToGrid(lat, lng, 2);
  const key = `openmeteo:${g.lat},${g.lng}`;

  const result = await cache.wrap(key, WEATHER_TTL_SECONDS, async () => {
    const url =
      `${BASE}?latitude=${g.lat}&longitude=${g.lng}` +
      '&current=temperature_2m,relative_humidity_2m,apparent_temperature,' +
      'precipitation,weather_code,wind_speed_10m' +
      '&hourly=temperature_2m,precipitation_probability,weather_code' +
      '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max' +
      '&timezone=auto&forecast_days=3';

    const raw = await fetchJson(url, { timeoutMs: 15000, retries: 2 });
    const cur = raw.current || {};
    const code = cur.weather_code ?? 0;
    const d = describe(code);

    // Prakiraan 6 jam ke depan (untuk kartu "berangkat jam berapa")
    const hourly = [];
    const times = raw.hourly?.time || [];
    const nowIso = cur.time || new Date().toISOString().slice(0, 13) + ':00';
    const startIdx = Math.max(
      0,
      times.findIndex((t) => t >= nowIso)
    );
    for (let i = startIdx; i < Math.min(startIdx + 6, times.length); i++) {
      hourly.push({
        time: times[i],
        temperature_c: raw.hourly.temperature_2m?.[i] ?? null,
        precipitation_probability: raw.hourly.precipitation_probability?.[i] ?? null,
        condition: describe(raw.hourly.weather_code?.[i] ?? 0).text,
      });
    }

    const daily = (raw.daily?.time || []).map((t, i) => ({
      date: t,
      condition: describe(raw.daily.weather_code?.[i] ?? 0).text,
      icon: describe(raw.daily.weather_code?.[i] ?? 0).icon,
      temp_max_c: raw.daily.temperature_2m_max?.[i] ?? null,
      temp_min_c: raw.daily.temperature_2m_min?.[i] ?? null,
      precipitation_probability_max:
        raw.daily.precipitation_probability_max?.[i] ?? null,
    }));

    return {
      observed_at: cur.time || null,
      temperature_c: cur.temperature_2m ?? null,
      feels_like_c: cur.apparent_temperature ?? null,
      humidity_pct: cur.relative_humidity_2m ?? null,
      precipitation_mm: cur.precipitation ?? 0,
      wind_kmh: cur.wind_speed_10m ?? null,
      weather_code: code,
      condition: d.text,
      icon: d.icon,
      is_wet: isWet(code),
      timezone: raw.timezone || null,
      hourly_next_6h: hourly,
      daily,
      source: 'open-meteo',
    };
  });

  return { weather: result.data, cached: result.cached };
}

module.exports = { getWeather, describe, isWet };
