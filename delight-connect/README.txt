DELIGHT-CONNECT — LAYANAN INTEGRASI DELIGHT TRAVEL
Kelompok sabeb (K01) · II3160 Teknologi Sistem Terintegrasi · Tugas 3
Pemilik: Ahmad Rizal Fahmi (18224085, peran A)

====================================================================
1. APA INI
====================================================================
Layanan gabungan "Cara ke Sana". Untuk satu destinasi wisata, layanan ini
memanggil tiga API sekaligus:

  DELIGHT TRAVEL (kita)  koordinat + nama destinasi (OpenStreetMap), cuaca di tujuan
  Bis.In  (k01-BisIn)    halte terdekat dari pengguna dan dari tujuan, bus yang
                         akan tiba di halte asal, okupansi bus
  OnTime  (k01-Duo trio) jam berangkat terbaik agar tiba tepat waktu,
                         laporan macet/banjir di sekitar tujuan

Hasilnya satu jawaban JSON: "Berangkat 09:30 WIB, atau naik bus C dari halte
Dago Simpang (4 menit lagi, lengang). Perhatian: 1 laporan banjir di sekitar
tujuan."

Layanan ini SENGAJA dijalankan di luar STB (laptop/VM) sesuai ketentuan tugas,
supaya beban memanggil API kelompok lain tidak membuat STB hang.

====================================================================
2. MENJALANKAN
====================================================================
Dengan Node 20+:
  copy .env.example .env      (Windows)   |  cp .env.example .env
  isi BISIN_API_KEY dan ONTIME_API_KEY (atau ONTIME_EMAIL/ONTIME_PASSWORD)
  npm install
  npm start                   -> http://localhost:4000/docs
  npm test                    -> 14 uji, tanpa internet

Dengan Docker (dari folder TST, bersama backend lokal):
  docker compose -f docker-compose.local.yml up -d --build

Contoh:
  curl "http://localhost:4000/trip-advice?place_id=n1234567&from_lat=-6.8915&from_lng=107.6107&vehicle=motorcycle"
  curl "http://localhost:4000/health/deps"
  curl "http://localhost:4000/logs/recent?service=bisin"

====================================================================
3. ENDPOINT
====================================================================
GET /trip-advice   from_lat, from_lng (wajib); place_id ATAU to_lat+to_lng;
                   vehicle=motorcycle|car; arrive_at=ISO 8601 + zona waktu
GET /stops/nearby  halte Bis.In terdekat dari lat,lng
GET /health        status layanan ini
GET /health/deps   cek langsung ketiga API + kredensial + circuit breaker
GET /logs/recent   bukti pemanggilan ke mitra (tanpa key)
GET /docs          Swagger UI (spesifikasi lengkap di openapi.json)

====================================================================
4. KETAHANAN TERHADAP GANGGUAN
====================================================================
Setiap panggilan ke mitra:
  - timeout: Bis.In/OnTime 8–10 detik, DELIGHT 15–20 detik (panggilan pertama
    ke area baru memicu Overpass di sisi DELIGHT)
  - retry 1x hanya untuk gagal jaringan, HTTP 5xx, dan 429 (menghormati
    Retry-After, maks 2 detik). 4xx lain (key salah, parameter salah) tidak
    diulang.
  - cache di memori: jaringan halte Bis.In 1 jam, kedatangan bus 30 detik,
    prediksi OnTime 5 menit, kondisi jalan 2 menit, destinasi 6 jam,
    cuaca 15 menit
  - data stale: bila sumber mati tetapi pernah sukses, data lama dipakai dan
    ditandai "stale": true
  - circuit breaker: 3 kegagalan beruntun -> layanan itu dilewati 60 detik

Perilaku per skenario:
  OnTime mati / timeout   jam berangkat dihitung dari jarak (garis lurus x 1,4,
                          motor 25 km/jam, mobil 20 km/jam) dan ditandai
                          "source": "estimate", "confidence": "low"
  Bis.In mati             bagian bus berisi status "unavailable" + pesan;
                          prediksi OnTime tetap dikirim
  Key Bis.In ditolak 401  status "arrivals_unavailable", pesan "Key Bis.In
                          ditolak"; tidak dihitung sebagai layanan mati
  DELIGHT mati            pakai to_lat/to_lng dari klien; tanpa itu 503
  Lonjakan permintaan     60 request/menit per IP -> 429

====================================================================
5. KESEPAKATAN DENGAN KELOMPOK MITRA
====================================================================
(Draf. Wajib dikonfirmasi tertulis oleh kedua pihak dan dicantumkan juga di
README kelompok mitra.)

5a. Bis.In (https://bisin.stei.fun) — kontak: Raditya Nanda Dhevara
  - DELIGHT memakai: GET /api/collections/stops/records,
    /api/collections/route_stops/records, /api/collections/routes/records
    (publik) dan GET /api/bisin/arrivals?stop_id= (X-API-Key kelompok mitra)
  - Key: diberikan tim Bis.In, label "delight travel", disimpan hanya di .env
  - Pemakaian: maksimal 1 panggilan arrivals per halte per 30 detik (cache),
    data referensi 1x per jam
  - Bis.In memakai dari DELIGHT: GET /api/context dan GET /api/places/nearby
    dengan key dt_... yang kami terbitkan (scope places:read, context:read),
    120 request/menit
  - Bila key dicabut atau endpoint berubah, pihak pemilik memberi tahu lewat
    grup kelas paling lambat 1 hari sebelumnya

5b. OnTime (https://duotrio.stei.fun/api) — kontak: Aldyto Rafif Abhinaya /
    Muhammad Afif Habiburrahman
  - DELIGHT memakai: POST /predict dan GET /conditions dengan X-API-Key
    kelompok mitra (min. 32 karakter)
  - Batas OnTime: 12 request/detik per IP, burst 24; DELIGHT memakai cache
    5 menit untuk prediksi dan 2 menit untuk kondisi
  - OnTime boleh memakai DELIGHT /api/context dan /api/places/nearby dengan
    key dt_... (scope places:read, context:read)
  - Status: key OnTime untuk DELIGHT BELUM diterima (per 9 Des 2026)

====================================================================
6. BUKTI PEMANGGILAN
====================================================================
- logs/calls.jsonl  satu baris per panggilan: waktu, layanan, metode, URL,
                    status HTTP, durasi, hasil. Key tidak pernah dicatat.
- GET /logs/recent  ringkasan + 50 panggilan terakhir
- Uji 9 Des 2026 (dari browser): Bis.In /api/bisin/arrivals?stop_id=
  xv8s81a9v80lzwa (Dago Simpang) dengan key "delight travel" -> 200, 1 bus
  rute C; tanpa key -> 401; key salah -> 401; halte tidak ada -> 404.
  OnTime /health tidak menjawab dalam 20 detik pada percobaan yang sama.
