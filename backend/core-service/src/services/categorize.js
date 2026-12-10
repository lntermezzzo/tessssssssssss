/**
 * Pemetaan tag OpenStreetMap -> kategori domain DELIGHT TRAVEL.
 *
 * Ini bagian dari Anti-Corruption Layer (ACL): model data OSM sangat berbeda
 * dari model domain kita. OSM pakai tag bebas (tourism=museum, historic=monument,
 * amenity=restaurant...), domain kita cuma kenal 5 kategori. Fungsi di file ini
 * menerjemahkan model eksternal -> model internal, supaya perubahan skema OSM
 * tidak merembet ke seluruh aplikasi.
 */

const CATEGORIES = ['budaya', 'alam', 'kuliner', 'hiburan', 'belanja'];

const CATEGORY_LABELS = {
  budaya: 'Budaya & Sejarah',
  alam: 'Alam & Ruang Terbuka',
  kuliner: 'Kuliner',
  hiburan: 'Hiburan & Atraksi',
  belanja: 'Belanja & Kriya',
};

/** Kategori yang aktivitasnya di luar ruangan (dipakai scoring cuaca). */
const OUTDOOR_CATEGORIES = new Set(['alam']);
const PARTLY_OUTDOOR = new Set(['hiburan']);

/**
 * Tentukan kategori dari tags OSM. Urutan pengecekan = prioritas.
 * Return null kalau tidak cocok kategori manapun (POI akan dibuang).
 */
function categorize(tags = {}) {
  const t = (k) => (tags[k] || '').toLowerCase();

  const tourism = t('tourism');
  const historic = t('historic');
  const amenity = t('amenity');
  const leisure = t('leisure');
  const natural = t('natural');
  const shop = t('shop');

  // --- Budaya & sejarah ---
  if (['museum', 'gallery', 'artwork'].includes(tourism)) return 'budaya';
  if (historic) return 'budaya';
  if (['arts_centre', 'theatre', 'library'].includes(amenity)) return 'budaya';
  if (amenity === 'place_of_worship' && (tags.heritage || tags.wikidata))
    return 'budaya';

  // --- Alam & ruang terbuka ---
  if (['park', 'garden', 'nature_reserve'].includes(leisure)) return 'alam';
  if (
    ['peak', 'volcano', 'waterfall', 'beach', 'spring', 'cave_entrance', 'wood'].includes(
      natural
    )
  )
    return 'alam';
  if (tourism === 'viewpoint') return 'alam';
  if (tourism === 'camp_site' || tourism === 'picnic_site') return 'alam';

  // --- Kuliner ---
  if (
    ['restaurant', 'cafe', 'food_court', 'fast_food', 'ice_cream', 'bar', 'pub'].includes(
      amenity
    )
  )
    return 'kuliner';
  if (['bakery', 'pastry', 'coffee', 'tea'].includes(shop)) return 'kuliner';

  // --- Hiburan & atraksi ---
  if (['attraction', 'theme_park', 'zoo', 'aquarium'].includes(tourism))
    return 'hiburan';
  if (['water_park', 'amusement_arcade', 'bowling_alley', 'sports_centre'].includes(leisure))
    return 'hiburan';
  if (amenity === 'cinema') return 'hiburan';

  // --- Belanja & kriya ---
  if (['mall', 'department_store', 'gift', 'craft', 'art', 'antiques'].includes(shop))
    return 'belanja';
  if (amenity === 'marketplace') return 'belanja';
  if (tourism === 'craft') return 'belanja';

  return null;
}

/**
 * Skor "notability" 0..1 — proxy popularitas karena OSM tidak punya rating.
 * Dasarnya: POI yang terkenal biasanya datanya lebih lengkap di OSM
 * (ada entri Wikipedia/Wikidata, website, jam buka, dsb).
 */
function notabilityScore(tags = {}) {
  const signals = [
    tags.wikidata,
    tags.wikipedia,
    tags.website || tags['contact:website'],
    tags.opening_hours,
    tags.phone || tags['contact:phone'],
    tags.description,
    tags.image,
    tags.heritage,
    tags.stars,
  ];
  const present = signals.filter(Boolean).length;
  // Wikidata/Wikipedia bobotnya dobel — penanda paling kuat bahwa POI ini notable
  const bonus = (tags.wikidata ? 1 : 0) + (tags.wikipedia ? 1 : 0);
  return Math.min(1, (present + bonus) / 8);
}

/** Apakah POI ini aktivitasnya outdoor (untuk scoring cuaca). */
function outdoorFactor(category) {
  if (OUTDOOR_CATEGORIES.has(category)) return 1.0;
  if (PARTLY_OUTDOOR.has(category)) return 0.5;
  return 0.0;
}

module.exports = {
  CATEGORIES,
  CATEGORY_LABELS,
  categorize,
  notabilityScore,
  outdoorFactor,
};
