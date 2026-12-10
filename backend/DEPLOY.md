# Deploy v2 ke STB + upload ke GitHub

Urutan ini dirancang supaya v1 yang sedang jalan tidak mati sebelum v2 terbukti sehat.

---

## 0. Persiapan (di laptop)

Kamu punya dua folder:

```
dt-v2/           -> backend, isi repo delighttravel-microservice
dt-v2-mobile/    -> aplikasi mobile, repo terpisah
```

---

## 1. Upload backend ke GitHub (manual, via web)

Repo: `https://github.com/lntermezzzo/delighttravel-microservice`

File yang **harus** diunggah/diganti:

```
core-service/src/index.js
core-service/src/db.js
core-service/src/lib/http.js            (baru)
core-service/src/lib/geo.js             (baru)
core-service/src/lib/cache.js           (baru)
core-service/src/services/overpass.js   (baru)
core-service/src/services/nominatim.js  (baru)
core-service/src/services/weather.js    (baru)
core-service/src/services/categorize.js (baru)
core-service/src/services/survey.js     (baru)
core-service/src/services/scoring.js    (baru)
core-service/src/middleware/auth.js
core-service/src/middleware/ratelimit.js (baru)
core-service/src/routes/meta.js         (baru)
core-service/src/routes/auth.js
core-service/src/routes/survey.js       (baru)
core-service/src/routes/places.js       (baru)
core-service/src/routes/context.js      (baru)
core-service/src/routes/recommendations.js
core-service/src/routes/saved.js        (baru)
core-service/src/routes/plans.js        (baru)
core-service/scripts/smoke-test.js      (baru)
core-service/scripts/test-pipeline.js   (baru)
core-service/package.json
core-service/Dockerfile
docker-compose.yml
nginx.conf
.env.example
README.md
INTEGRASI.md                            (baru)
DEPLOY.md                               (baru)
```

File yang **harus dihapus** dari repo (sudah tidak dipakai v2):

```
core-service/src/routes/destinations.js
```

**Jangan pernah commit:** `.env`, `core-service/data/*.db`, `node_modules/`

Jadikan repo **public** sebelum submit: Settings → General → bagian Danger Zone paling bawah → Change repository visibility → Make public.

---

## 2. Deploy ke STB

### 2.1 Backup dulu

```bash
ssh root@<IP_STB>
cd ~/tubes-delighttravel

# Backup kode v1 dan database
cp -r . ../tubes-delighttravel-v1-backup
docker compose ps
```

### 2.2 Tarik kode v2

Kalau repo sudah di-clone di STB:

```bash
cd ~/tubes-delighttravel
git pull
```

Kalau belum, dan kamu upload lewat scp dari laptop:

```bash
# dari laptop (PowerShell / terminal)
scp -r dt-v2/* root@<IP_STB>:~/tubes-delighttravel/
```

> Catatan: `scp -r <folder> host:~/tubes-delighttravel` ke folder yang sudah ada
> bikin nested dobel. Pakai `dt-v2/*` (dengan bintang) seperti di atas, atau
> perbaiki dengan: `mv tubes-delighttravel/* . && rmdir tubes-delighttravel`

Hapus file v1 yang tidak dipakai lagi:

```bash
rm -f core-service/src/routes/destinations.js
```

### 2.3 Isi .env

`.env` lama sudah punya `JWT_SECRET` — **jangan diganti**, kalau diganti semua user harus login ulang.

Tambahkan variabel baru v2:

```bash
cd ~/tubes-delighttravel
cat >> .env <<'EOF'

# --- v2 ---
PUBLIC_BASE_URL=https://sabeb.stei.fun/api
HTTP_USER_AGENT=DelightTravel/2.0 (II3160 TST ITB; sabeb.stei.fun)
RATE_LIMIT_PER_MINUTE=60
POI_CACHE_TTL=21600
WEATHER_CACHE_TTL=900
GEO_CACHE_TTL=2592000
EOF

cat .env    # pastikan JWT_SECRET masih ada dan tidak kosong
```

### 2.4 Pastikan STB bisa keluar ke internet

v2 **wajib** bisa menghubungi tiga host ini. Kalau tidak bisa, service akan selalu 503.

```bash
curl -s -o /dev/null -w "overpass  %{http_code}\n" \
  "https://overpass-api.de/api/interpreter?data=[out:json];node(around:200,-6.89,107.61)[amenity=cafe];out 1;"

curl -s -o /dev/null -w "nominatim %{http_code}\n" \
  -A "DelightTravel/2.0 (test)" \
  "https://nominatim.openstreetmap.org/reverse?lat=-6.89&lon=107.61&format=json"

curl -s -o /dev/null -w "openmeteo %{http_code}\n" \
  "https://api.open-meteo.com/v1/forecast?latitude=-6.89&longitude=107.61&current=temperature_2m"
```

Ketiganya harus `200`. Kalau ada yang `000`, STB tidak bisa keluar ke host itu — cek DNS dan firewall sebelum lanjut.

### 2.5 Pastikan port 80 masih bebas

```bash
ss -tlnp | grep ':80 '
```

Kalau nginx aaPanel kembali memakainya (bisa terjadi setelah restart/update aaPanel):

```bash
sed -i 's/listen 80;/listen 1122;/' /www/server/panel/vhost/nginx/0.default.conf
sed -i 's/listen 80;/listen 1122;/' /www/server/panel/vhost/nginx/phpfpm_status.conf
nginx -t && systemctl reload nginx
ss -tlnp | grep ':80 '     # harus kosong atau cuma docker-proxy
```

### 2.6 Build & jalankan

```bash
cd ~/tubes-delighttravel
docker compose down
docker compose up -d --build
```

Build butuh beberapa menit di STB karena `better-sqlite3` dikompilasi untuk ARM.

```bash
docker compose logs -f core-service
```

Yang harus muncul:

```
[db] tabel v1 (destinations, user_interests) dihapus — data destinasi sekarang dari OpenStreetMap
[delighttravel-core v2] listening on :3000
[data] destinasi: OpenStreetMap/Overpass | cuaca: Open-Meteo | geocoding: Nominatim
```

---

## 3. Verifikasi

### 3.1 Dari dalam STB

```bash
curl -s localhost/api/health | jq
# { "status": "ok", "version": "2.0.0", ... }

# Panggilan pertama ini lambat (3-10 detik) — normal, sedang ambil dari OSM
time curl -s "localhost/api/places/nearby?lat=-6.8915&lng=107.6107&radius=5000&limit=3" | jq '.total_found, .places[0].name'

# Panggilan kedua harus cepat (cache)
time curl -s "localhost/api/places/nearby?lat=-6.8915&lng=107.6107&radius=5000&limit=3" | jq '.meta.cached'
# true

curl -s "localhost/api/context?lat=-6.8915&lng=107.6107" | jq '.location.label, .weather.temperature_c'
```

### 3.2 Dari publik

```bash
curl -s https://sabeb.stei.fun/api/health | jq
curl -s "https://sabeb.stei.fun/api/places/nearby?lat=-6.8915&lng=107.6107&radius=5000&limit=3" | jq '.total_found'
curl -s "https://sabeb.stei.fun/api/context?lat=-6.8915&lng=107.6107" | jq
```

Kalau DNS lokal laptop masih cache NXDOMAIN lama:

```bash
nslookup sabeb.stei.fun 1.1.1.1          # ambil IP dari sini
curl --resolve sabeb.stei.fun:443:<IP> https://sabeb.stei.fun/api/health
# fix permanen: ipconfig /flushdns (PowerShell as Administrator)
```

### 3.3 Smoke test lengkap

```bash
# dari dalam STB
docker compose exec core-service node scripts/smoke-test.js

# atau dari laptop terhadap URL publik
cd dt-v2/core-service
BASE=https://sabeb.stei.fun/api node scripts/smoke-test.js
```

Target: **48 PASS, 0 FAIL**. Kalau ada SKIP, berarti upstream (OSM/Open-Meteo) tidak terjangkau dari tempat test dijalankan.

Koordinat uji bisa diganti:

```bash
TEST_LAT=-6.2088 TEST_LNG=106.8456 BASE=https://sabeb.stei.fun/api node scripts/smoke-test.js
```

### 3.4 Kalau gagal — rollback

```bash
cd ~
docker compose -f tubes-delighttravel/docker-compose.yml down
rm -rf tubes-delighttravel
mv tubes-delighttravel-v1-backup tubes-delighttravel
cd tubes-delighttravel && docker compose up -d
```

---

## 4. Aplikasi mobile

### 4.1 Repo baru di GitHub

Buat repo `delighttravel-mobile`, upload isi folder `dt-v2-mobile/` **kecuali** `node_modules/` dan `.expo/`.

### 4.2 Jalankan

```bash
cd dt-v2-mobile
npm install
npx expo start
```

Scan QR dengan Expo Go. **Harus pakai perangkat fisik**, bukan emulator — emulator tidak punya GPS asli dan layar izin lokasi tidak akan berperilaku benar.

### 4.3 Alur uji

1. Splash muncul ~1 detik → layar Login
2. Tap "Daftar", isi form → langsung masuk layar **Survey** (tidak bisa di-skip)
3. Jawab 6 pertanyaan → muncul tipe penjelajah + bobot minat
4. Tap "Mulai jelajahi" → Dashboard
5. Izinkan akses lokasi saat diminta
6. Dashboard menampilkan **nama kelurahan/kota kamu** + **suhu saat ini** + daftar destinasi di sekitar
7. Tap satu destinasi → detail (jam buka, cuaca di lokasi, tag OSM)
8. Tap "Tambah ke rencana" → cek tab **Rencana**
9. Di Profil, geser bobot minat → kembali ke Dashboard, tarik untuk refresh → urutan berubah

### 4.4 Ganti base URL (kalau perlu)

Satu tempat saja: `src/services/ApiService.js`, konstanta `BASE_URL`.

### 4.5 Build APK (untuk Tugas 4, deadline 13 Des)

```bash
npm install -g eas-cli
eas login
eas build:configure
eas build --platform android --profile preview
```

`--profile preview` menghasilkan APK yang bisa langsung di-install. `production` menghasilkan AAB (untuk Play Store, tidak bisa di-install langsung).

---

## 5. Daftarkan di API Registry kelas

| Field | Nilai |
|---|---|
| Nama kelompok | sabeb |
| Kelas | K01 |
| Tema | Tourism & Culture Exchange |
| Base URL | `https://sabeb.stei.fun/api` |
| Dokumentasi | link repo GitHub (README.md + INTEGRASI.md) |
| Auth | Bearer JWT — **endpoint publik tidak perlu auth** |
| Status | Online |
| Catatan | Terima lat/lng apapun, balas destinasi real-time dari OpenStreetMap + cuaca. Rate limit 60 req/menit. |

Kolom "Catatan" itu penting — itu yang membuat kelompok lain sadar API kita bisa dipakai walau tema mereka bukan wisata.

---

## 6. Hubungi kelompok lain

Kirim `INTEGRASI.md` (atau linknya di GitHub) ke kelompok yang mau diintegrasikan. Dokumen itu sudah berisi tabel pemetaan "kalau aplikasi kamu tentang X, pakai endpoint kami untuk Y" sehingga mereka tidak perlu memikirkan sendiri relevansinya.

Yang perlu kamu minta balik dari mereka: base URL, daftar endpoint, jenis auth + akun uji, contoh respons, rate limit, kontak.

Minimal 2 kelompok untuk syarat Tugas 3.
