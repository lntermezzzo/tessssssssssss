# Kontrak API DELIGHT TRAVEL — untuk kelompok lain

Dokumen ini untuk kelompok yang ingin memakai API kami. Tidak perlu minta akun, API key, atau izin apapun — endpoint publik langsung bisa dipanggil.

| | |
|---|---|
| Kelompok | **sabeb** (K01) — Tourism & Culture Exchange |
| Base URL | `https://sabeb.stei.fun/api` |
| Auth | **Tidak perlu** untuk endpoint di dokumen ini |
| Rate limit | 60 request/menit per client |
| Format | JSON, CORS terbuka (`Access-Control-Allow-Origin: *`) |
| Kontrak hidup | `GET https://sabeb.stei.fun/api/` — selalu mencerminkan versi terpasang |

---

## Kenapa API ini bisa dipakai kelompok manapun

Kami sengaja merancang API ini **generik terhadap lokasi, bukan terhadap tema.** Aplikasi kamu tidak perlu bertema wisata untuk bisa memakainya.

**Satu syarat saja: aplikasi kamu punya sepasang koordinat (lat, lng) di suatu tempat.**

Kalau ada, kamu bisa dapat:

1. **Apa yang menarik di sekitar titik itu** (`/places/nearby`)
2. **Nama wilayah + cuaca + jam terbaik untuk ke sana** (`/context`)

Koordinat itu bisa berasal dari apa saja — halte, kampus, alamat pengguna, titik penjemputan, lokasi event, toko, kos, apapun.

### Contoh pemetaan ke berbagai tema kelompok

| Kalau aplikasi kamu tentang… | Koordinat kamu adalah… | Yang bisa kamu tampilkan dari API kami |
|---|---|---|
| Transportasi / rute bus | Halte atau titik tujuan | "Dari halte ini, ada 12 tempat menarik dalam 2 km" |
| Jadwal & waktu berangkat | Tujuan perjalanan | Cuaca di tujuan + jam terbaik berangkat hari ini |
| Kos / properti / tempat tinggal | Alamat kos | "Di sekitar kos ini: 8 tempat makan, 2 taman, 1 mall" |
| Event / acara kampus | Venue acara | Cuaca di venue + tempat makan terdekat untuk peserta |
| Kuliner / food discovery | Lokasi user | Daftar tempat makan real-time dari OpenStreetMap |
| Olahraga / lari / bersepeda | Titik start rute | Taman & ruang terbuka di sekitar + kelayakan cuaca |
| Kesehatan / aktivitas luar | Lokasi user | Peringatan cuaca + saran destinasi indoor saat hujan |
| Pariwisata / travel planner | Lokasi user | Semuanya — ini kasus pemakaian utama kami |
| Logistik / pengiriman | Titik antar | Cuaca di titik antar (hujan → estimasi lebih longgar) |
| Marketplace / UMKM | Lokasi penjual | Konteks wilayah: nama kelurahan, pasar terdekat |

Kalau tema kelompok kamu tidak ada di tabel ini, kemungkinan besar tetap cocok — selama ada titik di peta yang relevan buat pengguna kamu.

---

## Endpoint 1 — Destinasi di sekitar sebuah titik

```
GET /api/places/nearby?lat={lat}&lng={lng}&radius={meter}
```

| Parameter | Wajib | Default | Keterangan |
|---|---|---|---|
| `lat` | ya | — | −90 … 90 |
| `lng` | ya | — | −180 … 180 |
| `radius` | tidak | 5000 | meter, maks 20000 |
| `category` | tidak | semua | `budaya`, `alam`, `kuliner`, `hiburan`, `belanja` (pisah koma) |
| `limit` | tidak | 50 | maks 200 |

Hasil **diurutkan dari yang terdekat**.

### Contoh

```bash
curl "https://sabeb.stei.fun/api/places/nearby?lat=-6.8915&lng=107.6107&radius=2000&limit=5"
```

```json
{
  "origin": { "lat": -6.8915, "lng": 107.6107 },
  "radius_m": 2000,
  "total_found": 43,
  "returned": 5,
  "category_counts": { "budaya": 6, "alam": 4, "kuliner": 27, "hiburan": 3, "belanja": 3 },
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
      "cuisine": null,
      "image_url": "https://commons.wikimedia.org/wiki/Special:FilePath/...",
      "wikidata": "Q12345",
      "notability": 0.75,
      "osm": { "type": "node", "id": 1234567 },
      "source": "openstreetmap"
    }
  ],
  "meta": {
    "cached": true,
    "stale": false,
    "fetched_at": "2026-12-01T02:14:33.000Z",
    "attribution": "Data destinasi © OpenStreetMap contributors (ODbL)."
  }
}
```

### Field yang kemungkinan paling kamu butuhkan

| Field | Tipe | Catatan |
|---|---|---|
| `id` | string | ID stabil (`n`/`w`/`r` + OSM id). Simpan ini kalau mau referensi nanti |
| `name` | string | Selalu ada (POI tanpa nama sudah dibuang) |
| `category` | string | Salah satu dari 5 kategori |
| `lat`, `lng` | number | Selalu ada |
| `distance_m` | number | Jarak dari `origin`, sudah dihitung |
| `opening_hours` | string \| null | Format OSM, mis. `Mo-Fr 08:00-17:00` |
| `notability` | 0–1 | Perkiraan popularitas dari kelengkapan data OSM |

Field bisa `null` — OSM adalah data komunitas, kelengkapannya bervariasi. **Selalu siapkan penanganan `null`.**

---

## Endpoint 2 — Konteks lokasi (nama wilayah + cuaca)

```
GET /api/context?lat={lat}&lng={lng}
```

Satu panggilan untuk: nama wilayah, cuaca saat ini, saran berbasis cuaca, dan jendela waktu terbaik 6 jam ke depan.

```bash
curl "https://sabeb.stei.fun/api/context?lat=-6.8915&lng=107.6107"
```

```json
{
  "coordinates": { "lat": -6.8915, "lng": 107.6107 },
  "location": {
    "label": "Coblong, Kota Bandung",
    "locality": "Coblong",
    "city": "Kota Bandung",
    "state": "Jawa Barat",
    "country": "Indonesia",
    "postcode": "40132"
  },
  "weather": {
    "temperature_c": 26.4,
    "feels_like_c": 28.1,
    "humidity_pct": 72,
    "condition": "Berawan sebagian",
    "icon": "⛅",
    "is_wet": false,
    "wind_kmh": 7.2,
    "hourly_next_6h": [
      { "time": "2026-12-01T10:00", "temperature_c": 27.1, "precipitation_probability": 15, "condition": "Cerah berawan" }
    ],
    "daily": [
      { "date": "2026-12-01", "condition": "Berawan", "temp_max_c": 29, "temp_min_c": 20, "precipitation_probability_max": 35 }
    ]
  },
  "advisory": {
    "level": "info",
    "message": "Peluang hujan 45% dalam 3 jam ke depan. Bawa jas hujan."
  },
  "best_window_6h": {
    "time": "2026-12-01T14:00",
    "temperature_c": 26.8,
    "precipitation_probability": 10,
    "reason": "Peluang hujan rendah"
  }
}
```

### Yang berguna untuk kelompok lain

| Field | Kegunaan |
|---|---|
| `location.label` | Tampilkan nama wilayah tanpa perlu integrasi geocoding sendiri |
| `weather.is_wet` | Boolean sederhana: sedang hujan atau tidak |
| `weather.condition` | Sudah dalam Bahasa Indonesia |
| `advisory.level` | `ok` / `info` / `warn` — bisa langsung dipetakan ke warna UI |
| `advisory.message` | Teks siap tampil, tidak perlu diolah |
| `best_window_6h` | **Jam terbaik berangkat** — berguna untuk aplikasi penjadwalan |
| `daily[].precipitation_probability_max` | Prakiraan hujan per hari, 3 hari ke depan |

`advisory` dan `best_window_6h` sudah berupa teks/angka siap pakai, jadi kamu tidak perlu memutuskan sendiri "hujan 45% itu perlu diperingatkan atau tidak".

---

## Endpoint 3 — Detail satu destinasi

```
GET /api/places/{id}
```

Pakai `id` dari respons `/nearby`. Mengembalikan semua field di atas **plus `raw_tags`**: seluruh tag OSM mentah (bisa 10–40 field: tingkat kesulitan, aksesibilitas kursi roda, wifi, jam buka per hari, operator, dll).

```bash
curl https://sabeb.stei.fun/api/places/n1234567
```

---

## Endpoint pendukung

| Endpoint | Fungsi |
|---|---|
| `GET /api/places/categories` | Daftar kategori + labelnya |
| `GET /api/context/weather?lat=&lng=` | Hanya cuaca (lebih ringan) |
| `GET /api/context/reverse?lat=&lng=` | Hanya nama wilayah |
| `GET /api/context/search?q=Bandung` | Nama tempat → koordinat (forward geocoding) |
| `GET /api/health` | Status layanan |
| `GET /api/` | Kontrak API lengkap, versi hidup |

---

## Hal yang perlu kamu tahu sebelum integrasi

### 1. Panggilan pertama ke sebuah area lambat

Data destinasi diambil real-time dari OpenStreetMap, yang butuh **3–10 detik** untuk area yang belum pernah diminta. Setelah itu dilayani cache: **di bawah 100 ms** selama 6 jam.

**Yang harus kamu lakukan:**
- Set timeout klien minimal **30 detik**, jangan 5 detik
- Tampilkan loading state, jangan langsung anggap gagal
- Kalau bisa, panggil lebih awal (saat user membuka layar, bukan saat menekan tombol)

### 2. Rate limit 60 request/menit

Kirim header ini supaya limit dihitung per kelompok kamu, bukan per IP (beberapa kelompok bisa berbagi IP kampus):

```
X-Client-Id: nama-kelompok-kamu
```

Respons menyertakan `X-RateLimit-Limit` dan `X-RateLimit-Remaining`. Kalau terlampaui, status **429** dengan `retry_after_seconds`.

### 3. Arti kode status

| Status | Arti | Yang harus kamu lakukan |
|---|---|---|
| 200 | OK | — |
| 400 | Parameter salah | Cek `lat`/`lng`/`category`, pesan error menjelaskan |
| 404 | Destinasi tidak ada | ID salah atau objek OSM sudah dihapus |
| 429 | Rate limit | Tunggu sesuai `retry_after_seconds` |
| 503 | **Sumber data eksternal bermasalah** | Bukan salah request kamu. Coba lagi ~30 detik |

Perhatikan **503**: artinya OpenStreetMap atau Open-Meteo sedang tidak bisa dihubungi, bukan bug di request kamu. Jangan tampilkan "data tidak valid" untuk kasus ini.

### 4. Field bisa null

OSM adalah data komunitas. Satu kafe mungkin punya jam buka + telepon + website, kafe sebelahnya cuma punya nama. Yang **dijamin selalu ada**: `id`, `name`, `category`, `lat`, `lng`, `distance_m`, `source`.

### 5. Atribusi wajib

Lisensi ODbL dan CC BY mewajibkan ini. Cukup satu baris kecil di layar yang menampilkan data:

```
Data destinasi © OpenStreetMap contributors · Cuaca © Open-Meteo
```

### 6. Degradasi sebagian

`/api/context` memanggil dua layanan eksternal. Kalau salah satu gagal, respons tetap 200 tetapi field yang gagal bernilai `null` dan `meta.degraded_sources` menyebutkan mana yang bermasalah:

```json
{ "location": null, "weather": { ... }, "meta": { "degraded_sources": ["nominatim"] } }
```

Selalu cek `null` sebelum mengakses isinya.

---

## Contoh integrasi

### JavaScript / React Native

```js
const DT_BASE = 'https://sabeb.stei.fun/api';

async function tempatSekitar(lat, lng, radius = 2000) {
  const res = await fetch(
    `${DT_BASE}/places/nearby?lat=${lat}&lng=${lng}&radius=${radius}&limit=10`,
    {
      headers: { 'X-Client-Id': 'nama-kelompok-kamu' },
      signal: AbortSignal.timeout(30000),   // JANGAN 5000
    }
  );

  if (res.status === 503) throw new Error('Sumber data sedang gangguan, coba lagi');
  if (!res.ok) throw new Error((await res.json()).message);

  const data = await res.json();
  return data.places;
}

async function konteksLokasi(lat, lng) {
  const res = await fetch(`${DT_BASE}/context?lat=${lat}&lng=${lng}`, {
    headers: { 'X-Client-Id': 'nama-kelompok-kamu' },
    signal: AbortSignal.timeout(30000),
  });
  const data = await res.json();
  return {
    wilayah: data.location?.label ?? 'Tidak diketahui',
    suhu: data.weather?.temperature_c ?? null,
    hujan: data.weather?.is_wet ?? false,
    saran: data.advisory?.message ?? null,
    jamTerbaik: data.best_window_6h?.time?.slice(11, 16) ?? null,
  };
}
```

### Python

```python
import requests

DT_BASE = "https://sabeb.stei.fun/api"
HEADERS = {"X-Client-Id": "nama-kelompok-kamu"}

def tempat_sekitar(lat, lng, radius=2000):
    r = requests.get(
        f"{DT_BASE}/places/nearby",
        params={"lat": lat, "lng": lng, "radius": radius, "limit": 10},
        headers=HEADERS,
        timeout=30,                      # jangan 5
    )
    if r.status_code == 503:
        raise RuntimeError("Sumber data eksternal sedang gangguan")
    r.raise_for_status()
    return r.json()["places"]

def konteks_lokasi(lat, lng):
    r = requests.get(
        f"{DT_BASE}/context",
        params={"lat": lat, "lng": lng},
        headers=HEADERS,
        timeout=30,
    )
    r.raise_for_status()
    d = r.json()
    return {
        "wilayah": (d.get("location") or {}).get("label"),
        "suhu": (d.get("weather") or {}).get("temperature_c"),
        "hujan": (d.get("weather") or {}).get("is_wet", False),
        "saran": (d.get("advisory") or {}).get("message"),
    }
```

### PHP

```php
<?php
function tempatSekitar(float $lat, float $lng, int $radius = 2000): array {
    $url = "https://sabeb.stei.fun/api/places/nearby?"
         . http_build_query(['lat' => $lat, 'lng' => $lng, 'radius' => $radius, 'limit' => 10]);

    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 30,     // jangan 5
        CURLOPT_HTTPHEADER     => ['X-Client-Id: nama-kelompok-kamu'],
    ]);
    $body = curl_exec($ch);
    $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($code === 503) throw new Exception('Sumber data eksternal sedang gangguan');
    if ($code !== 200) throw new Exception("Gagal: HTTP $code");

    return json_decode($body, true)['places'];
}
```

---

## Yang kami butuhkan dari kelompok kamu

Supaya integrasi dua arah (syarat Tugas 3: memanggil API minimal 2 kelompok lain), kami juga ingin memanggil API kamu. Yang kami cari: **apapun yang bisa diperkaya dengan koordinat.**

Kalau API kamu punya salah satu dari ini, kita cocok:

- Endpoint yang **menerima** lat/lng dan mengembalikan sesuatu (rute, jadwal, daftar, estimasi)
- Endpoint yang **mengembalikan** sesuatu yang punya lat/lng (lokasi, venue, titik, alamat)
- Data yang relevan untuk orang yang sedang merencanakan pergi ke suatu tempat

Yang perlu kami tahu dari kamu:

1. Base URL
2. Daftar endpoint + parameter
3. Jenis auth (kalau ada) + akun/key uji
4. Contoh respons
5. Rate limit
6. Kontak (WA/Line) kalau ada masalah

Kirim ke kami, atau cukup arahkan ke dokumentasi kamu kalau sudah ada.

---

## Uji cepat

Jalankan ini untuk memastikan API kami hidup sebelum kamu mulai coding:

```bash
# 1. Layanan hidup?
curl https://sabeb.stei.fun/api/health

# 2. Kontrak lengkap (semua endpoint + sumber data)
curl https://sabeb.stei.fun/api/ | jq

# 3. Data nyata di sekitar ITB — panggilan pertama bisa 3-10 detik
curl "https://sabeb.stei.fun/api/places/nearby?lat=-6.8915&lng=107.6107&radius=2000&limit=3" | jq

# 4. Konteks lokasi
curl "https://sabeb.stei.fun/api/context?lat=-6.8915&lng=107.6107" | jq

# 5. Ganti koordinat dengan lokasi yang relevan buat aplikasi kamu
curl "https://sabeb.stei.fun/api/places/nearby?lat=<LAT_KAMU>&lng=<LNG_KAMU>&radius=2000" | jq
```

Nomor 5 adalah uji yang paling penting: ganti dengan koordinat yang benar-benar dipakai aplikasi kamu dan lihat apakah hasilnya berguna.

---

## Atribusi

Wajib dicantumkan kalau menampilkan data dari API ini:

> Data destinasi & geocoding © OpenStreetMap contributors (ODbL)
> Data cuaca © Open-Meteo (CC BY 4.0)
