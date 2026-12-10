#!/bin/sh
# Jalankan DI STB: sh pasang-foto.sh
# Memperbarui core-service dengan fitur foto destinasi (kode diambil dari GitHub).
# Database/data tidak diubah. Kalau gagal, versi lama dikembalikan otomatis.
set -e
REPO_TAR="${REPO_TAR:-https://github.com/lntermezzzo/tessssssssssss/archive/refs/heads/main.tar.gz}"
BASE="${BASE_URL:-http://127.0.0.1}"

APP=$(docker inspect delighttravel-core --format '{{ index .Config.Labels "com.docker.compose.project.working_dir" }}' 2>/dev/null || true)
[ -n "$APP" ] && [ -d "$APP/core-service/src" ] || { echo "Folder aplikasi tidak ditemukan"; exit 1; }
echo "Folder aplikasi: $APP"

TMP=$(mktemp -d)
curl -fsSL "$REPO_TAR" | tar xz -C "$TMP"
SRC=$(ls -d "$TMP"/*/backend/core-service)
[ -f "$SRC/src/services/photos.js" ] || { echo "Kode foto tidak ada di unduhan"; exit 1; }

STAMP=$(date +%Y%m%d-%H%M%S)
BACKUP="$APP/core-service-backup-$STAMP.tgz"
tar czf "$BACKUP" -C "$APP/core-service" src scripts openapi.json package.json
echo "Cadangan kode lama: $BACKUP"

COMPOSE="docker compose -f docker-compose.yml"
[ -f "$APP/docker-compose.partner.yml" ] && COMPOSE="$COMPOSE -f docker-compose.partner.yml"

pasang() {
  rm -rf "$APP/core-service/src" "$APP/core-service/scripts"
  cp -r "$1/src" "$1/scripts" "$1/openapi.json" "$1/package.json" "$APP/core-service/"
  [ -f "$1/package-lock.json" ] && cp "$1/package-lock.json" "$APP/core-service/" || true
  cd "$APP"
  $COMPOSE build core-service
  $COMPOSE up -d core-service
}

tunggu() {
  i=0
  while [ $i -lt 30 ]; do
    if curl -fs "$BASE/api/health" >/dev/null 2>&1; then return 0; fi
    i=$((i+1)); sleep 2
  done
  return 1
}

pasang "$SRC"
if ! tunggu; then
  echo "core-service tidak sehat, mengembalikan versi lama"
  rm -rf "$APP/core-service/src" "$APP/core-service/scripts"
  tar xzf "$BACKUP" -C "$APP/core-service"
  cd "$APP"; $COMPOSE build core-service; $COMPOSE up -d core-service
  exit 1
fi

echo "--- cek ---"
curl -s "$BASE/api/health" | head -c 120; echo
CODE=$(curl -s -o /tmp/foto-cek.json -w "%{http_code}" "$BASE/api/places/n4320715786/photo?lat=-6.9046&lng=107.6187&category=kuliner&name=Tes")
echo "endpoint foto -> HTTP $CODE (harus 200)"; head -c 200 /tmp/foto-cek.json; echo
rm -rf "$TMP" /tmp/foto-cek.json
echo "Selesai."
