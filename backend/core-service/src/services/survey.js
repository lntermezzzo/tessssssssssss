/**
 * Survey onboarding — menentukan tipe destinasi yang cocok untuk user baru.
 *
 * Desain: 6 pertanyaan, tiap opsi punya bobot ke 5 kategori. Jawaban user
 * dijumlahkan per kategori lalu dinormalisasi ke 0..1. Hasilnya dipakai
 * langsung sebagai `prefScore` di mesin rekomendasi.
 *
 * Kenapa survey dan bukan "pilih kategori favorit" saja: pertanyaan tidak
 * langsung (indirect) memberi sinyal lebih jujur dan tidak memaksa user
 * memahami taksonomi kategori kita.
 */

const { CATEGORIES } = require('./categorize');

const QUESTIONS = [
  {
    id: 'q1',
    question: 'Kalau dapat satu hari bebas tanpa rencana, kamu paling mungkin...',
    options: [
      {
        id: 'a',
        label: 'Jalan kaki keliling kota tua, lihat bangunan lama',
        weights: { budaya: 3, belanja: 1 },
      },
      {
        id: 'b',
        label: 'Cari tempat hijau buat duduk dan santai',
        weights: { alam: 3 },
      },
      {
        id: 'c',
        label: 'Hunting makanan yang belum pernah dicoba',
        weights: { kuliner: 3 },
      },
      {
        id: 'd',
        label: 'Cari tempat yang seru dan rame',
        weights: { hiburan: 3, belanja: 1 },
      },
    ],
  },
  {
    id: 'q2',
    question: 'Satu hal yang bikin kamu betah lama di suatu tempat:',
    options: [
      {
        id: 'a',
        label: 'Ada cerita atau sejarah di baliknya',
        weights: { budaya: 3 },
      },
      {
        id: 'b',
        label: 'Udaranya segar dan pemandangannya bagus',
        weights: { alam: 3 },
      },
      {
        id: 'c',
        label: 'Makanan dan minumannya enak',
        weights: { kuliner: 3 },
      },
      {
        id: 'd',
        label: 'Banyak yang bisa dilihat dan dikerjakan',
        weights: { hiburan: 2, belanja: 2 },
      },
    ],
  },
  {
    id: 'q3',
    question: 'Foto perjalanan yang paling sering kamu ambil:',
    options: [
      {
        id: 'a',
        label: 'Detail arsitektur, ornamen, atau karya seni',
        weights: { budaya: 3 },
      },
      {
        id: 'b',
        label: 'Lanskap luas — gunung, laut, sawah',
        weights: { alam: 3 },
      },
      {
        id: 'c',
        label: 'Makanan sebelum dimakan',
        weights: { kuliner: 3 },
      },
      {
        id: 'd',
        label: 'Momen seru bareng orang-orang',
        weights: { hiburan: 3 },
      },
    ],
  },
  {
    id: 'q4',
    question: 'Seberapa jauh kamu mau jalan dari titik kamu sekarang?',
    options: [
      {
        id: 'a',
        label: 'Sekitar sini aja, maksimal 2 km',
        weights: {},
        radius_m: 2000,
      },
      {
        id: 'b',
        label: 'Masih nyaman sampai 5 km',
        weights: {},
        radius_m: 5000,
      },
      {
        id: 'c',
        label: 'Sampai 10 km juga oke',
        weights: {},
        radius_m: 10000,
      },
      {
        id: 'd',
        label: 'Sejauh apapun, yang penting worth it',
        weights: {},
        radius_m: 20000,
      },
    ],
  },
  {
    id: 'q5',
    question: 'Kalau tiba-tiba hujan di tengah jalan, kamu...',
    options: [
      {
        id: 'a',
        label: 'Masuk museum atau galeri terdekat',
        weights: { budaya: 2 },
      },
      {
        id: 'b',
        label: 'Tetap lanjut, hujan bagian dari pengalaman',
        weights: { alam: 2 },
      },
      {
        id: 'c',
        label: 'Numpang di kafe sambil nunggu reda',
        weights: { kuliner: 2 },
      },
      {
        id: 'd',
        label: 'Cari mall atau tempat indoor yang luas',
        weights: { belanja: 2, hiburan: 1 },
      },
    ],
  },
  {
    id: 'q6',
    question: 'Oleh-oleh yang biasanya kamu bawa pulang:',
    options: [
      {
        id: 'a',
        label: 'Kerajinan atau barang khas daerah',
        weights: { belanja: 3, budaya: 1 },
      },
      {
        id: 'b',
        label: 'Nggak bawa apa-apa, cukup foto',
        weights: { alam: 2 },
      },
      {
        id: 'c',
        label: 'Makanan atau kopi lokal',
        weights: { kuliner: 3 },
      },
      {
        id: 'd',
        label: 'Merchandise dari tempat yang dikunjungi',
        weights: { hiburan: 2, belanja: 1 },
      },
    ],
  },
];

const TRAVELER_TYPES = {
  budaya: {
    label: 'Penjelajah Budaya',
    description:
      'Kamu tertarik pada cerita di balik sebuah tempat — sejarah, arsitektur, dan karya seni.',
  },
  alam: {
    label: 'Pencinta Alam',
    description:
      'Kamu cari udara segar dan ruang terbuka. Pemandangan lebih penting daripada fasilitas.',
  },
  kuliner: {
    label: 'Petualang Rasa',
    description:
      'Perjalanan kamu dipetakan lewat makanan. Tempat bagus = tempat yang makanannya berkesan.',
  },
  hiburan: {
    label: 'Pencari Keseruan',
    description:
      'Kamu suka tempat yang hidup dan banyak aktivitas. Semakin banyak yang bisa dicoba, semakin baik.',
  },
  belanja: {
    label: 'Pemburu Kriya',
    description:
      'Kamu senang menemukan barang khas dan pasar lokal yang punya karakter.',
  },
};

/** Daftar pertanyaan untuk dikirim ke app mobile. */
function getQuestions() {
  return QUESTIONS.map((q) => ({
    id: q.id,
    question: q.question,
    options: q.options.map((o) => ({ id: o.id, label: o.label })),
  }));
}

/**
 * Hitung bobot preferensi dari jawaban survey.
 * @param {Array<{question_id:string, option_id:string}>} answers
 * @returns {{weights: object, traveler_type: object, max_radius_m: number}}
 */
function scoreAnswers(answers) {
  if (!Array.isArray(answers) || answers.length === 0) {
    const e = new Error('Jawaban survey kosong');
    e.status = 400;
    throw e;
  }

  const raw = {};
  CATEGORIES.forEach((c) => (raw[c] = 0));
  let maxRadius = 5000;
  let matched = 0;

  for (const ans of answers) {
    const q = QUESTIONS.find((x) => x.id === ans.question_id);
    if (!q) continue;
    const opt = q.options.find((o) => o.id === ans.option_id);
    if (!opt) continue;
    matched++;

    for (const [cat, w] of Object.entries(opt.weights || {})) {
      if (cat in raw) raw[cat] += w;
    }
    if (opt.radius_m) maxRadius = opt.radius_m;
  }

  if (matched === 0) {
    const e = new Error(
      'Tidak ada jawaban yang cocok dengan daftar pertanyaan. Ambil dulu GET /api/survey/questions'
    );
    e.status = 400;
    throw e;
  }

  // Normalisasi ke 0..1 relatif terhadap kategori tertinggi,
  // dengan lantai 0.15 supaya kategori lain tidak hilang total dari rekomendasi.
  const peak = Math.max(...Object.values(raw), 1);
  const weights = {};
  for (const c of CATEGORIES) {
    weights[c] = Number(Math.max(0.15, raw[c] / peak).toFixed(3));
  }

  const top = CATEGORIES.reduce((a, b) => (raw[a] >= raw[b] ? a : b));
  const type = TRAVELER_TYPES[top];

  return {
    weights,
    traveler_type: { key: top, ...type },
    max_radius_m: maxRadius,
    questions_answered: matched,
  };
}

/** Bobot default untuk user yang skip survey — semua kategori setara. */
function defaultWeights() {
  const w = {};
  CATEGORIES.forEach((c) => (w[c] = 0.5));
  return w;
}

module.exports = {
  QUESTIONS,
  TRAVELER_TYPES,
  getQuestions,
  scoreAnswers,
  defaultWeights,
};
