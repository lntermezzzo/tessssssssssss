#!/bin/sh
# Jalankan DI STB dari folder hasil kirim: sh pasang.sh
# Memasang perantara OnTime/Bis.In di samping core-service dan gateway nginx.
set -e
HERE=$(cd "$(dirname "$0")" && pwd)

# Cari folder compose yang sedang menjalankan delighttravel-gateway
APP=$(docker inspect delighttravel-gateway --format '{{ index .Config.Labels "com.docker.compose.project.working_dir" }}' 2>/dev/null || true)
[ -n "$APP" ] && [ -f "$APP/docker-compose.yml" ] || { echo "Folder aplikasi DELIGHT TRAVEL tidak ditemukan"; exit 1; }
echo "Folder aplikasi: $APP"

STAMP=$(date +%Y%m%d-%H%M%S)
cp "$APP/nginx.conf" "$APP/nginx.conf.bak-$STAMP"
echo "Cadangan nginx: $APP/nginx.conf.bak-$STAMP"

mkdir -p "$APP/partner-gateway"
cp "$HERE/partner-gateway.cjs" "$APP/partner-gateway/partner-gateway.cjs"
cp "$HERE/docker-compose.partner.yml" "$APP/docker-compose.partner.yml"
cp "$HERE/.env.partner" "$APP/.env.partner"
chmod 600 "$APP/.env.partner"

# Sisipkan location /api/partners/ sebelum location /api/ (sekali saja)
if ! grep -q "location /api/partners/" "$APP/nginx.conf"; then
  awk -v f="$HERE/nginx-location.conf" '
    /^  location \/api\/ \{/ && !done { while ((getline l < f) > 0) print l; done=1 }
    { print }' "$APP/nginx.conf" > "$APP/nginx.conf.new"
  grep -q "location /api/partners/" "$APP/nginx.conf.new" || { echo "Gagal menyisipkan rute nginx"; exit 1; }
  cat "$APP/nginx.conf.new" > "$APP/nginx.conf" && rm "$APP/nginx.conf.new"
fi

cd "$APP"
docker compose -f docker-compose.yml -f docker-compose.partner.yml up -d partner-gateway
sleep 4
if ! docker exec delighttravel-gateway nginx -t; then
  echo "Konfigurasi nginx salah, kembalikan cadangan"
  cp "$APP/nginx.conf.bak-$STAMP" "$APP/nginx.conf"
  exit 1
fi
docker exec delighttravel-gateway nginx -s reload
sleep 2
echo "--- cek ---"
curl -s http://127.0.0.1/api/partners/health; echo
curl -s -o /dev/null -w "predict tanpa login -> HTTP %{http_code} (harus 401)\n" -X POST http://127.0.0.1/api/partners/ontime/predict
rm -f "$HERE/.env.partner"
echo "Selesai."
