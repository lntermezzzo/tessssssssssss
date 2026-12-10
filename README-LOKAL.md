# Menjalankan DELIGHT TRAVEL di laptop (C:\Users\ahmad\claude\TST)

Isi folder:

| Folder | Isi | Pemilik (commit dari akun sendiri) | Repo GitHub |
|---|---|---|---|
| `backend/` | core-service v2.1 + gateway Nginx (yang juga jalan di STB) | Fahmi (peran A) | `lntermezzzo/delighttravel-microservice` |
| `delight-connect/` | layanan integrasi DELIGHT + Bis.In + OnTime, **di luar STB** | Fahmi (peran A) | folder `integration/` di repo backend, atau repo sendiri |
| `mobile/` | aplikasi Expo SDK 58, tampilan sesuai Figma | Daniel (peran B) | `delighttravel-mobile` (baru) |

## 0. Yang perlu terpasang

- Docker Desktop (untuk backend + delight-connect)
- Node.js 20 atau 22 LTS (untuk aplikasi mobile)
- Expo Go **versi terbaru** di ponsel Android (mendukung SDK 58), ponsel satu Wi-Fi dengan laptop

Cek di PowerShell: `docker --version`, `node --version`.

## 1. Ekstrak dan siapkan `.env`

Ekstrak zip ke `C:\Users\ahmad\claude\` sehingga ada `C:\Users\ahmad\claude\TST\backend`, lalu:

```powershell
cd C:\Users\ahmad\claude\TST
powershell -ExecutionPolicy Bypass -File .\siapkan-env.ps1
```

Skrip menanyakan key Bis.In (label "delight travel") dan key OnTime (boleh dikosongkan dulu), lalu membuat `backend\.env`, `delight-connect\.env`, dan `mobile\.env`. Key hanya tertulis di file `.env` itu.

## 2. Jalankan backend + layanan integrasi

```powershell
docker compose -f docker-compose.local.yml up -d --build
docker compose -f docker-compose.local.yml ps
```

Build pertama 3–6 menit (better-sqlite3 dikompilasi di dalam kontainer). Lalu buka:

- http://localhost:8080/api/health dan http://localhost:8080/api/docs
- http://localhost:4000/health/deps — status DELIGHT, Bis.In, OnTime + kredensial
- http://localhost:4000/docs

Coba fitur gabungan (ganti `place_id` dengan id dari `/api/places/nearby`):

```powershell
curl "http://localhost:8080/api/places/nearby?lat=-6.8915&lng=107.6107&radius=3000&limit=3"
curl "http://localhost:4000/trip-advice?place_id=n1234567&from_lat=-6.8915&from_lng=107.6107"
curl "http://localhost:4000/logs/recent?service=bisin"
```

Uji API key (bonus auth):

```powershell
docker compose -f docker-compose.local.yml exec core-service node scripts/keys.js create "Bis.In"
curl -H "X-API-Key: dt_...hasil_di_atas..." http://localhost:8080/api/partner/whoami
```

## 3. Jalankan aplikasi mobile

```powershell
cd C:\Users\ahmad\claude\TST\mobile
npm install
npx expo start
```

Pindai QR dengan Expo Go. Bila `mobile\.env` diarahkan ke backend lokal (`http://<IP-laptop>:8080/api`) dan ponsel tidak bisa terhubung, izinkan port 8080 di Windows Firewall atau kembalikan ke `https://sabeb.stei.fun/api`.

## 4. Uji otomatis

```powershell
cd backend\core-service;  npm install;  npm test      # 47 + 20 uji
cd ..\..\delight-connect; npm install;  npm test      # 14 uji
cd ..\mobile;             npm test                    # 24 uji Jest
```

Catatan: `npm install` untuk backend di Windows bisa gagal karena better-sqlite3 butuh compiler C++. Kalau begitu, jalankan uji backend di dalam kontainer: `docker compose -f docker-compose.local.yml exec core-service npm test`. Uji tidak butuh internet karena layanan luar diganti data tiruan.

## 5. Setelah lokal berjalan: perbarui STB

Dari laptop (PowerShell), salin isi `backend` ke STB tanpa `.env` dan data:

```powershell
scp -r .\backend\core-service\src .\backend\core-service\scripts .\backend\core-service\openapi.json .\backend\core-service\package.json .\backend\nginx.conf .\backend\docker-compose.yml <user>@10.207.163.180:~/tubes-delighttravel-baru/
```

Di STB, pindahkan file ke tempatnya (`src`, `scripts`, `openapi.json`, `package.json` ke `core-service/`), tambahkan ke `~/tubes-delighttravel/.env`:

```
ADMIN_EMAILS=email-akun-fahmi@...
PARTNER_KEY_REQUIRED=false
PARTNER_RATE_LIMIT_PER_MINUTE=120
```

lalu `docker compose up -d --build` dan tunggu beberapa detik sebelum mengetes (502 sesaat setelah restart itu normal). Terbitkan key untuk Bis.In dan OnTime dengan `scripts/keys.js` dan kirim lewat jalur pribadi.

## 6. Unggah ke GitHub

Jangan unggah `.env`, `node_modules`, atau `core-service/data`. Drag-and-drop di web GitHub **tidak** membaca `.gitignore`, jadi pilih file secara manual atau pakai `git` dari laptop/STB. Commit dilakukan oleh pemilik masing-masing folder supaya riwayat kontribusi sesuai peran.
