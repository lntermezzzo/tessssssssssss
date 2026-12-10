# DELIGHT TRAVEL — Core Microservice v2

Layanan destinasi wisata berbasis lokasi. **Kirim sepasang koordinat, dapatkan destinasi wisata real-time di sekitarnya beserta konteks lokasi dan cuaca.**

| | |
|---|---|
| Kelompok | **sabeb** (K01) |
| Anggota | Ahmad Rizal Fahmi (18224085), Daniel Benaya Toar Supaath (18224047) |
| Mata kuliah | II3160 Teknologi Sistem Terintegrasi × II3140 PWAM |
| Tema | Tourism & Culture Exchange |
| Base URL | `https://sabeb.stei.fun/api` |
| Versi | 2.0.0 |
| Auth | Bearer JWT (endpoint publik tidak perlu auth) |

---

## v2.1 — API key kelompok mitra dan pengamanan gateway

**API key per kelompok (bonus auth TST).** Endpoint `places`, `context`, dan `GET /recommendations` menerima header `X-API-Key` berformat `dt_` + 32 karakter.

| Aspek | Perilaku |
|---|---|
| Penyimpanan | Hanya hash SHA-256 yang disimpan (tabel `partner_keys`); key mentah tampil sekali saat dibuat |
| Scope | `places:read`, `context:read`, `recommendations:read`; scope kurang dibalas 403 `insufficient_scope` |
| Pencabutan | Per kelompok, tanpa memengaruhi kelompok lain; key dicabut dibalas 403 `api_key_revoked` |
| Key salah | 401 `invalid_api_key` |
| Batas laju | Kelompok dengan key 120 request/menit (per kelompok); tanpa key 60 request/menit (per IP atau `X-Client-Id`) |
| Mode wajib | `PARTNER_KEY_REQUIRED=true` di `.env` menolak request tanpa key atau JWT (401 `api_key_required`). Bawaan `false` supaya mitra yang sudah terhubung tidak putus |
| Peran admin | Email di `ADMIN_EMAILS` mendapat peran `admin` di JWT; hanya admin yang boleh memanggil `/api/admin/keys` |

Mengelola key dari STB:

```bash
docker compose exec core-service node scripts/keys.js create "Bis.In"
docker compose exec core-service node scripts/keys.js create "OnTime" places:read,context:read
docker compose exec core-service node scripts/keys.js list
docker compose exec core-service node scripts/keys.js revoke 2
```

Kelompok mitra mengecek key-nya dengan `GET /api/partner/whoami`.

**Gateway.** Nginx menerapkan `limit_req` 10 request/detik per IP (burst 20, IP asli dari `CF-Connecting-IP`) dan membalas 429 berformat JSON. Semua kontainer punya `mem_limit`, `cpus`, dan `restart: unless-stopped`.

**Overpass.** Mirror bawaan tidak lagi memuat `overpass-api.de` (memblokir IP STB). Hasil kosong dari satu mirror tidak langsung diterima; mirror berikutnya dicoba, dan hasil kosong hanya di-cache 10 menit.

**Uji.** `npm test` menjalankan `scripts/test-pipeline.js` (47 uji) dan `scripts/test-keys.js` (20 uji).

## Perubahan penting dari v1

**v1 menyimpan data destinasi secara manual di tabel SQLite (3 baris seed).** Itu membuat data statis dan tidak mungkin relevan untuk user di lokasi manapun.

**v2 tidak punya data destinasi sendiri sama sekali.** Seluruh destinasi diambil real-time dari OpenStreetMap, sehingga:

- Datanya **terus berubah** mengikuti kontribusi komunitas OSM
- Berfungsi di **lokasi manapun di dunia**, bukan cuma yang sempat kami input
- Tidak ada pekerjaan input data manual yang harus dipelihara

Tabel `destinations` dihapus otomatis saat service v2 pertama kali start.

---

## Sumber data eksternal

Tiga layanan eksternal, semuanya **gratis dan tanpa API key** — penting karena tidak butuh kartu kredit atau akun berbayar.

| Layanan | Dipakai untuk | Lisensi | Batasan |
|---|---|---|---|
| **Overpass API** (OpenStreetMap) | Data POI destinasi: nama, kategori, koordinat, jam buka, website, telepon | ODbL — wajib atribusi | Lambat (2–10 s), rate-limited → wajib cache |
| **Nominatim** (OpenStreetMap) | Reverse geocoding (koordinat GPS → nama wilayah) & forward geocoding | ODbL — wajib atribusi | Maks 1 req/detik, User-Agent wajib identifiable |
| **Open-Meteo** | Cuaca saat ini + prakiraan 3 hari | Gratis non-komersial | — |

### Kenapa Overpass, bukan Google Places

| | Overpass (OSM) | Google Places |
|---|---|---|
| Biaya | Gratis | Butuh billing account + kartu kredit |
| API key | Tidak perlu | Perlu, dan bocor kalau di-commit |
| Rating & review | **Tidak ada** | Ada |
| Foto | Terbatas (via Wikimedia) | Lengkap |
| Redistribusi data | Boleh (ODbL) | Dibatasi ToS |

Konsekuensi yang kami kompensasi: karena OSM tidak punya rating, popularitas diperkirakan dari **kelengkapan tag** (POI terkenal biasanya punya entri Wikipedia/Wikidata, website, jam buka). Lihat `notabilityScore()` di `src/services/categorize.js`.

---

## Arsitektur

```
                        ┌─────────────────────┐
                        │  Aplikasi mobile    │
                        │  (React Native)     │
                        └──────────┬──────────┘
                                   │ HTTPS
                        ┌──────────▼──────────┐
                        │ Cloudflare Tunnel   │  (systemd native di host STB)
                        │ sabeb.stei.fun      │
                        └──────────┬──────────┘
                                   │ localhost:80
┌──────────────────────────────────▼──────────────────────────────────┐
│ STB (Docker)                                                        │
│  ┌────────────────┐        ┌──────────────────────────────────────┐ │
│  │ gateway        │  :3000 │ core-service (Express, Node 20)      │ │
│  │ nginx          ├───────►│  ├── routes/    endpoint HTTP        │ │
│  │ host port 80   │        │  ├── services/  integrasi eksternal  │ │
│  └────────────────┘        │  │   ├── overpass.js   (OSM POI)     │ │
│                            │  │   ├── nominatim.js  (geocoding)   │ │
│                            │  │   ├── weather.js    (Open-Meteo)  │ │
│                            │  │   ├── categorize.js (ACL: tag→kat)│ │
│                            │  │   ├── survey.js     (onboarding)  │ │
│                            │  │   └── scoring.js    (rekomendasi) │ │
│                            │  └── db.js  SQLite: user, survey,    │ │
│                            │             tersimpan, rencana, cache│ │
│                            └──────────────┬───────────────────────┘ │
└───────────────────────────────────────────┼─────────────────────────┘
                                            │ HTTPS keluar
                      ┌─────────────────────┼─────────────────────┐
                      ▼                     ▼                     ▼
              Overpass API            Nominatim             Open-Meteo
              (destinasi)            (nama wilayah)          (cuaca)
```

### Yang disimpan lokal vs yang diambil real-time

| Disimpan di SQLite kita | Diambil real-time (di-cache) |
|---|---|
| Akun user & password hash | Daftar destinasi (Overpass) |
| Jawaban survey & bobot kategori | Nama wilayah (Nominatim) |
| Destinasi yang di-bookmark (hanya ID + snapshot) | Cuaca & prakiraan (Open-Meteo) |
| Rencana kunjungan (tanggal + ID destinasi) | |

Prinsipnya: **kami hanya menyimpan data yang benar-benar milik kami.** Data destinasi milik OSM, jadi yang kami simpan cuma referensinya.

### Strategi cache

Tanpa cache, aplikasi yang di-refresh beberapa kali akan membuat IP STB diblokir Overpass. Cache disimpan di tabel `api_cache` (SQLite, persisten melewati restart container).

| Data | TTL | Alasan |
|---|---|---|
| POI destinasi | 6 jam | POI wisata jarang berubah dalam sehari |
| Cuaca | 15 menit | Cukup segar untuk keputusan "jalan sekarang atau nanti" |
| Nama wilayah | 30 hari | Nama kelurahan praktis tidak berubah |

**Grid snapping:** koordinat cache key dibulatkan ke 2 desimal (~1,1 km), sehingga user yang bergerak 50 m tetap dilayani dari cache yang sama. Jarak (`distance_m`) dihitung ulang dari koordinat asli, jadi presisinya tidak hilang.

**Graceful degradation:** kalau Overpass gagal tapi ada data kadaluarsa di cache, data lama dipakai (ditandai `meta.stale: true`) — lebih baik daripada layar kosong.

---

## Alur aplikasi

```
Splash (pulihkan sesi dari AsyncStorage)
  │
  ├── belum login ──────────► Login ⇄ Register
  │                              │
  │                              ▼
  ├── login, onboarded=false ──► Survey (6 pertanyaan, WAJIB)
  │                              │  POST /api/survey/submit
  │                              │  → tipe traveler + bobot 5 kategori
  │                              ▼
  └── login, onboarded=true ───► Dashboard
                                   │  GPS → koordinat otomatis
                                   │  GET /api/recommendations/dashboard
                                   │  → nama wilayah + suhu + destinasi
                                   ├── Detail destinasi
                                   ├── Rencana kunjungan (+ alert cuaca)
                                   └── Profil (ubah bobot & radius)
```

User **tidak pernah mengisi lokasi secara manual** — koordinat selalu dari GPS perangkat (`expo-location`). Input nama kota hanya tersedia sebagai jalan terakhir kalau izin lokasi ditolak, dan tetap diproses lewat geocoding server.

---

## Mesin rekomendasi

Skor akhir tiap destinasi adalah gabungan empat komponen:

```
skor = 0.40 × kecocokan survey      (bobot kategori dari jawaban user)
     + 0.25 × kedekatan             (1 − jarak/radius)
     + 0.20 × popularitas           (kelengkapan tag OSM)
     + 0.15 × kecocokan cuaca       (indoor/outdoor vs kondisi saat ini)
```

Komponen cuaca inilah yang membuat rekomendasi tidak statis. Contoh nyata dari test:

| Kondisi | Rekomendasi #1 |
|---|---|
| Cerah 26 °C | Taman Lansia (kategori alam, outdoor) |
| Hujan | Museum Geologi (kategori budaya, indoor) |

Daftar destinasi yang sama, urutan berbeda — karena cuaca berubah. Ini implementasi konkret dari bounded context **Konteks Lingkungan** di makalah DDD Tugas 1.

Setiap hasil juga mengembalikan `score_breakdown` (kontribusi tiap komponen) dan `reasons` (alasan dalam bahasa manusia) supaya keputusan sistem bisa dijelaskan, bukan kotak hitam.

### Survey onboarding

6 pertanyaan tidak langsung. Tiap opsi punya bobot ke 5 kategori; jawaban dijumlahkan lalu dinormalisasi ke 0–1 dengan lantai 0,15 (supaya kategori lain tidak hilang total).

Pertanyaan **tidak di-hardcode di aplikasi** — diambil dari `GET /api/survey/questions`, sehingga bisa diubah dari server tanpa rilis APK baru.

Satu pertanyaan (q4) menentukan radius pencarian default: 2 / 5 / 10 / 20 km.

Hasilnya berupa label tipe penjelajah: Penjelajah Budaya, Pencinta Alam, Petualang Rasa, Pencari Keseruan, Pemburu Kriya.

### Kategori destinasi

Tag OSM yang bebas-bentuk diterjemahkan ke 5 kategori domain oleh `categorize.js` — ini **Anti-Corruption Layer**: perubahan skema tag OSM tidak merembet ke seluruh aplikasi.

| Kategori | Contoh tag OSM sumber |
|---|---|
| `budaya` | `tourism=museum`, `historic=*`, `amenity=theatre` |
| `alam` | `leisure=park`, `natural=waterfall`, `tourism=viewpoint` |
| `kuliner` | `amenity=restaurant/cafe`, `shop=bakery` |
| `hiburan` | `tourism=attraction/theme_park/zoo`, `amenity=cinema` |
| `belanja` | `shop=mall/craft`, `amenity=marketplace` |

POI tanpa nama, tanpa koordinat, atau yang tidak masuk kategori manapun (apotek, ATM, kantor) dibuang.

---

## Endpoint

### Publik — tidak perlu auth

| Method | Path | Query | Fungsi |
|---|---|---|---|
| GET | `/api/` | — | Kontrak API lengkap (self-documenting) |
| GET | `/api/health` | — | Health check + statistik cache |
| GET | `/api/places/nearby` | `lat`, `lng`, `radius?`, `category?`, `limit?` | **Destinasi dalam radius dari satu titik** |
| GET | `/api/places/:id` | — | Detail destinasi (+ tag OSM mentah) |
| GET | `/api/places/categories` | — | Daftar kategori |
| GET | `/api/context` | `lat`, `lng` | **Nama wilayah + cuaca + saran + jam terbaik** |
| GET | `/api/context/weather` | `lat`, `lng` | Hanya cuaca |
| GET | `/api/context/reverse` | `lat`, `lng` | Hanya nama wilayah |
| GET | `/api/context/search` | `q` | Nama tempat → koordinat |
| GET | `/api/recommendations` | `lat`, `lng`, `radius?`, `category?`, `limit?` | Destinasi dengan skor (auth opsional) |

### Perlu auth (Bearer JWT)

| Method | Path | Fungsi |
|---|---|---|
| POST | `/api/auth/register` | Daftar akun → token |
| POST | `/api/auth/login` | Login → token |
| GET | `/api/auth/me` | Profil user |
| GET | `/api/survey/questions` | Pertanyaan survey (publik) |
| POST | `/api/survey/submit` | Kirim jawaban → tipe traveler + bobot |
| GET | `/api/survey/result` | Hasil survey |
| PATCH | `/api/survey/preferences` | Ubah bobot & radius manual |
| GET | `/api/recommendations/dashboard` | Semua data dashboard dalam 1 panggilan |
| GET/POST/DELETE | `/api/saved`, `/api/saved/:placeId` | Bookmark destinasi |
| GET/POST/PATCH/DELETE | `/api/plans`, `/api/plans/:id` | Rencana kunjungan |
| GET | `/api/plans/outlook` | Rencana + prakiraan cuaca + alert reschedule |

---

## Contoh request

```bash
# 1. Health check
curl https://sabeb.stei.fun/api/health

# 2. Destinasi dalam radius 5 km dari ITB Bandung
curl "https://sabeb.stei.fun/api/places/nearby?lat=-6.8915&lng=107.6107&radius=5000&limit=10"

# 3. Hanya kategori kuliner & budaya
curl "https://sabeb.stei.fun/api/places/nearby?lat=-6.8915&lng=107.6107&category=kuliner,budaya"

# 4. Konteks lokasi: nama wilayah + cuaca + jam terbaik
curl "https://sabeb.stei.fun/api/context?lat=-6.8915&lng=107.6107"

# 5. Detail satu destinasi (id dari respons /nearby)
curl https://sabeb.stei.fun/api/places/n1234567

# 6. Daftar pertanyaan survey
curl https://sabeb.stei.fun/api/survey/questions

# 7. Daftar akun
curl -X POST https://sabeb.stei.fun/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"email":"user@example.com","password":"rahasia123","name":"Budi"}'

# 8. Login (simpan token)
TOKEN=$(curl -s -X POST https://sabeb.stei.fun/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"user@example.com","password":"rahasia123"}' | jq -r .token)

# 9. Kirim jawaban survey
curl -X POST https://sabeb.stei.fun/api/survey/submit \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"answers":[
        {"question_id":"q1","option_id":"b"},
        {"question_id":"q2","option_id":"b"},
        {"question_id":"q3","option_id":"b"},
        {"question_id":"q4","option_id":"b"},
        {"question_id":"q5","option_id":"a"},
        {"question_id":"q6","option_id":"c"}]}'

# 10. Rekomendasi terpersonalisasi
curl "https://sabeb.stei.fun/api/recommendations?lat=-6.8915&lng=107.6107" \
  -H "Authorization: Bearer $TOKEN"

# 11. Semua data dashboard sekaligus
curl "https://sabeb.stei.fun/api/recommendations/dashboard?lat=-6.8915&lng=107.6107" \
  -H "Authorization: Bearer $TOKEN"

# 12. Simpan destinasi & buat rencana
curl -X POST https://sabeb.stei.fun/api/saved \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"place_id":"n1234567"}'

curl -X POST https://sabeb.stei.fun/api/plans \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"place_id":"n1234567","planned_date":"2026-12-10","planned_time":"09:00"}'

# 13. Rencana + prakiraan cuaca (sumber alert reschedule)
curl https://sabeb.stei.fun/api/plans/outlook -H "Authorization: Bearer $TOKEN"
```

### Contoh respons `/api/places/nearby`

```json
{
  "origin": { "lat": -6.8915, "lng": 107.6107 },
  "radius_m": 5000,
  "total_found": 87,
  "returned": 10,
  "category_counts": { "budaya": 12, "alam": 9, "kuliner": 51, "hiburan": 7, "belanja": 8 },
  "places": [
    {
      "id": "n1234567",
      "name": "Museum Geologi",
      "category": "budaya",
      "lat": -6.9003,
      "lng": 107.6213,
      "distance_m": 1428,
      "address": "Jl. Diponegoro, Bandung",
      "opening_hours": "Mo-Th 09:00-15:00",
      "website": "https://museum.geology.esdm.go.id",
      "phone": null,
      "description": null,
      "image_url": "https://commons.wikimedia.org/wiki/Special:FilePath/...",
      "wikidata": "Q12345",
      "notability": 0.75,
      "osm": { "type": "node", "id": 1234567 },
      "source": "openstreetmap"
    }
  ],
  "meta": {
    "cached": false,
    "stale": false,
    "fetched_at": "2026-12-01T02:14:33.000Z",
    "source": "openstreetmap/overpass",
    "attribution": "Data destinasi © OpenStreetMap contributors (ODbL). Diperoleh via Overpass API."
  }
}
```

---

## Struktur proyek

```
tubes-delighttravel/
├── core-service/
│   ├── Dockerfile              # node:20-bookworm-slim + toolchain better-sqlite3
│   ├── package.json
│   ├── src/
│   │   ├── index.js            # entrypoint, mount route, error handler
│   │   ├── db.js               # skema SQLite + migrasi v1→v2
│   │   ├── lib/
│   │   │   ├── http.js         # fetch + timeout + retry + User-Agent
│   │   │   ├── geo.js          # haversine, grid snapping, validasi koordinat
│   │   │   └── cache.js        # cache TTL SQLite + graceful degradation
│   │   ├── services/
│   │   │   ├── overpass.js     # integrasi OSM POI
│   │   │   ├── nominatim.js    # geocoding (throttle 1 req/s)
│   │   │   ├── weather.js      # Open-Meteo + terjemahan kode WMO
│   │   │   ├── categorize.js   # ACL: tag OSM → kategori domain
│   │   │   ├── survey.js       # pertanyaan + scoring preferensi
│   │   │   └── scoring.js      # mesin ranking rekomendasi
│   │   ├── middleware/
│   │   │   ├── auth.js         # JWT: requireAuth & optionalAuth
│   │   │   └── ratelimit.js    # 60 req/menit per client
│   │   └── routes/
│   │       ├── meta.js         # health + kontrak API
│   │       ├── auth.js         ├── survey.js
│   │       ├── places.js       ├── context.js
│   │       ├── recommendations.js
│   │       ├── saved.js        └── plans.js
│   ├── scripts/
│   │   ├── smoke-test.js       # 48 test end-to-end terhadap URL live
│   │   └── test-pipeline.js    # 47 test pipeline pakai fixture (tanpa internet)
│   └── data/                   # volume SQLite (tidak di-commit)
├── docker-compose.yml          # core-service + gateway nginx port 80
├── nginx.conf                  # proxy /api/* + timeout panjang untuk Overpass
├── .env.example
└── README.md
```

---

## Menjalankan

### Lokal

```bash
cd core-service
npm install
cp ../.env.example ../.env     # lalu isi JWT_SECRET
JWT_SECRET=$(openssl rand -hex 32) PORT=3000 npm start
```

### Docker (STB)

```bash
cp .env.example .env
# edit .env: JWT_SECRET=$(openssl rand -hex 32)

docker compose up -d --build
docker compose logs -f core-service
```

**Sebelum deploy, pastikan port 80 bebas.** aaPanel di STB yang sama pernah memakainya:

```bash
ss -tlnp | grep ':80 '
# kalau dipakai nginx aaPanel, pindahkan ke 1122:
sed -i 's/listen 80;/listen 1122;/' /www/server/panel/vhost/nginx/0.default.conf
nginx -t && systemctl reload nginx
```

### Verifikasi

```bash
# Test pipeline (tanpa internet, pakai fixture)
cd core-service && node scripts/test-pipeline.js

# Test end-to-end terhadap service yang jalan
BASE=http://localhost:3000 node scripts/smoke-test.js
BASE=https://sabeb.stei.fun/api node scripts/smoke-test.js
```

### Konfigurasi

Semua lewat environment variable, lihat `.env.example`. Yang wajib hanya `JWT_SECRET`.

Variabel yang penting diketahui:

| Variabel | Default | Catatan |
|---|---|---|
| `JWT_SECRET` | — | **Wajib.** Service menolak start tanpa ini |
| `HTTP_USER_AGENT` | `DelightTravel/2.0 (...)` | Wajib identifiable, kalau generic IP bisa diblokir Nominatim |
| `RATE_LIMIT_PER_MINUTE` | 60 | Perlindungan STB & kuota Overpass |
| `POI_CACHE_TTL` | 21600 (6 jam) | Naikkan kalau mau hemat, turunkan kalau mau lebih segar |
| `OVERPASS_ENDPOINTS` | 3 mirror | Dicoba berurutan kalau yang pertama gagal |

---

## Catatan operasional STB

Konvensi port di STB ini — **jangan ditabrak**:

| Port | Dipakai |
|---|---|
| 80 | Gateway DELIGHT TRAVEL (wajib, ingress rule tunnel mengarah ke sini) |
| 1122 | Situs aaPanel |
| 41047 | Panel admin aaPanel |
| 8082 | stb-web (praktikum KatalogKu) |
| 8090 | stb-pocketbase (praktikum KatalogKu) |

Batas resource per container sengaja dipasang supaya STB tidak hang: `core-service` 384 MB / 0,6 CPU, `gateway` 64 MB. Batas memori core-service dinaikkan dari 256 MB (v1) karena v2 harus mem-parse respons JSON Overpass yang untuk area padat bisa beberapa MB.

Cloudflare Tunnel (`cloudflared`) berjalan sebagai **systemd service native**, bukan container, dan tunnel `k01-sabeb` dikelola asisten dari dashboard pusat.

---

## Atribusi

Wajib dicantumkan oleh siapapun yang memakai data dari API ini:

> Data destinasi & geocoding © OpenStreetMap contributors, tersedia di bawah [ODbL](https://opendatacommons.org/licenses/odbl/).
> Data cuaca © [Open-Meteo](https://open-meteo.com/), tersedia di bawah CC BY 4.0.

## Area layanan (v2.2)

Rekomendasi hanya melayani **Kota dan Kabupaten Bandung**. Koordinat di luar kotak batas
(-7.35,107.30 s/d -6.78,107.95, perkiraan, bukan poligon administratif) ditolak dengan HTTP 422
`out_of_service_area`, dan pencarian nama kota hanya mengembalikan hasil di dalam area.
Atur lewat `SERVICE_AREA_ENABLED` dan `SERVICE_AREA_BBOX` di `.env`.
