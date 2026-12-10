# Delight Travel

Aplikasi Android React Native untuk Expo Go dengan Expo SDK 57, sesuai versi di materi II3140. Struktur proyek memakai App.js dan src/components, src/screens, src/navigation, src/context, src/hooks, src/services, src/theme, src/utils, serta src/data.

## Jalankan di Android

1. Pakai Node.js LTS (minimal 22.13 pada lini 22) dan Expo Go yang mendukung SDK 57.
2. Sambungkan komputer dan ponsel ke Wi-Fi yang sama, lalu jalankan dari folder ini.

```powershell
npm ci
npm start
```

3. Pindai QR di Expo Go. Jika perangkat tidak dapat terhubung lewat LAN, jalankan `npm start -- --tunnel`.

Aplikasi memakai `https://sabeb.stei.fun/api` secara bawaan. Untuk memakai server lain, salin `.env.example` menjadi `.env`, ubah `EXPO_PUBLIC_API_URL`, lalu mulai ulang Expo. Nilai variabel tersebut terlihat oleh klien.

## Pratinjau foto Jelajah

Atur `PHOTO_MODE` di `backend/.env`. Gunakan `strict` untuk foto destinasi saja, `geo` untuk menambahkan `commons_geo`, atau `nearby` untuk menambahkan `commons_geo` dan `commons_nearby`. Bawaan server adalah `nearby`. Foto berdasarkan koordinat dengan kredit lengkap hanya ditampilkan di kartu Jelajah dengan label **Foto sekitar**. Jika server belum mengirim izin pratinjau, aplikasi hanya menampilkan foto destinasi.

Buat ulang kontainer `core-service` setelah mengubah pengaturan, lalu buka ulang aplikasi agar kartu mengambil izin terbaru.

## Cadangan foto Google Maps

Kartu Jelajah yang diperbesar dan Detail Destinasi dapat memuat foto Google Maps saat sumber yang sudah ada tidak menemukan foto tempat tersebut. Foto diminta melalui `GET /api/app/places/:id/google-photos` dengan sesi Delight Travel, maksimal 10 permintaan per menit per pengguna. Daftar kartu ringkas tidak memanggil Google. URL dan gambar Google tidak disimpan dalam cache hasil foto. API foto untuk kelompok mitra tetap di `GET /api/places/:id/photo`.

Untuk mengaktifkannya, aktifkan Places API (New) di proyek Google Cloud dan isi `GOOGLE_PLACES_API_KEY` di `backend/.env` pada server. Gunakan key server yang dibatasi ke Places API. Biarkan kosong untuk memakai alur foto yang sudah ada. Sebelum penggunaan produksi, siapkan billing, syarat penggunaan, dan kebijakan privasi aplikasi sesuai [kebijakan Places API](https://developers.google.com/maps/documentation/places/web-service/policies).

## Pemeriksaan

`npm run check` mengekspor bundle Android dan aset ke `dist/`. Ekspor Metro berbeda dari file APK. Dalam tahap Expo Go, APK yang terpasang di ponsel adalah Expo Go, dan aplikasi proyek dimuat dari Metro.

Masuk atau daftar, isi survei jika akun belum onboarding, lalu izinkan GPS atau cari nama kota. Dari tab Jelajah, buka destinasi, simpan tempat, dan buat rencana. Gunakan tab Profil untuk mengubah minat dan radius. Tampilan menggunakan data dari API, sehingga destinasi, foto yang tersedia, cuaca, dan jadwal mengikuti lokasi dan akun.

## OnTime dan Bis.In

Kartu **Akses Bus** membaca rute, urutan halte, posisi, dan data okupansi simulasi dari endpoint publik Bis.In. Aplikasi memilih halte naik dan turun pada rute yang sama dengan akses terdekat dari titik asal dan destinasi. Untuk prediksi OnTime serta ETA Bis.In, aplikasi memanggil dua endpoint terautentikasi di bawah alamat API Delight Travel, atau di `EXPO_PUBLIC_PARTNER_API_URL` bila alamat perantaranya terpisah.

- `POST /api/partners/ontime/predict`
- `GET /api/partners/bisin/arrivals?stop_id=...`

Perantara tersedia di `server/partner-gateway.cjs`. Untuk menjalankan uji lokal di jaringan yang sama dengan HP, buat `.env.partner` dengan isian berikut. Masing-masing key dikeluarkan oleh kelompok mitranya.

```dotenv
ONTIME_API_KEY=
BISIN_API_KEY=
PARTNER_GATEWAY_HOST=0.0.0.0
PARTNER_GATEWAY_PORT=8091
```

Jalankan `npm run partner:gateway`. Perantara memeriksa sesi Delight Travel sebelum meneruskan permintaan dan menyimpan key di sisi server. Isi `EXPO_PUBLIC_PARTNER_API_URL=http://IP-KOMPUTER:8091/api` di `.env`, lalu mulai ulang Metro. Saat dipasang di STB, arahkan kedua rute tersebut ke perantara melalui HTTPS dan simpan key di konfigurasi server. Gunakan `GET /api/partners/health` untuk memeriksa apakah kedua key telah dikonfigurasi.

