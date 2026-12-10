/**
 * Cache di memori dengan TTL + "stale fallback".
 * Data yang sudah kedaluwarsa tidak langsung dibuang: kalau sumbernya sedang
 * mati, data lama masih bisa dipakai dan ditandai stale.
 */

const store = new Map(); // key -> { value, expiresAt, storedAt }
const MAX_ENTRIES = 500;

function get(key) {
  const e = store.get(key);
  if (!e) return null;
  return { value: e.value, fresh: e.expiresAt > Date.now(), age_s: Math.round((Date.now() - e.storedAt) / 1000) };
}

function set(key, value, ttlSeconds) {
  if (store.size >= MAX_ENTRIES) {
    const oldest = store.keys().next().value;
    store.delete(oldest);
  }
  store.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000, storedAt: Date.now() });
}

/**
 * Ambil dari cache kalau segar; kalau tidak, jalankan producer.
 * Producer gagal + ada data lama -> kembalikan data lama dengan stale:true.
 */
async function wrap(key, ttlSeconds, producer) {
  const hit = get(key);
  if (hit && hit.fresh) return { value: hit.value, cached: true, stale: false };
  try {
    const value = await producer();
    set(key, value, ttlSeconds);
    return { value, cached: false, stale: false };
  } catch (err) {
    if (hit) return { value: hit.value, cached: true, stale: true, age_s: hit.age_s, error: err };
    throw err;
  }
}

function clear() {
  store.clear();
}

module.exports = { get, set, wrap, clear };
