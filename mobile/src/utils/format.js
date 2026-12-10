export const categories = {
  budaya: ['Budaya', 'Budaya & Sejarah', 'business-outline'],
  alam: ['Alam', 'Alam & Ruang Terbuka', 'leaf-outline'],
  kuliner: ['Kuliner', 'Kuliner', 'restaurant-outline'],
  hiburan: ['Hiburan', 'Hiburan & Atraksi', 'ticket-outline'],
  belanja: ['Belanja', 'Belanja & Kriya', 'bag-handle-outline'],
};

export const types = {
  budaya: 'Penjelajah Budaya',
  alam: 'Pencinta Alam',
  kuliner: 'Petualang Rasa',
  hiburan: 'Pencari Keseruan',
  belanja: 'Pemburu Kriya',
};

export function travelerName(value) {
  return typeof value === 'object' ? value?.label : types[value] || value;
}

export function distance(meters) {
  return Number.isFinite(meters) ? (meters / 1000).toFixed(1) + ' km' : null;
}

export function dateKey(value = new Date()) {
  return [value.getFullYear(), value.getMonth() + 1, value.getDate()]
    .map(part => String(part).padStart(2, '0')).join('-');
}

export function daysFromToday(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return dateKey(date);
}

export const localDate = value => new Date(value + 'T12:00:00');
export const shortDate = value => localDate(value).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
export const weekDay = value => localDate(value).toLocaleDateString('id-ID', { weekday: 'long' });
export const clock = value => value?.match(/T(\d\d:\d\d)/)?.[1];

export function weatherIcon(condition = '') {
  if (/hujan|gerimis|badai|rain/i.test(condition)) return 'rainy-outline';
  if (/berawan|cloud/i.test(condition)) return 'partly-sunny-outline';
  if (/cerah|sun/i.test(condition)) return 'sunny-outline';
  return 'cloud-outline';
}
