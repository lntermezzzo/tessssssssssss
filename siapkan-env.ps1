# Membuat tiga file .env dari .env.example (sekali saja).
# Jalankan dari folder TST:  powershell -ExecutionPolicy Bypass -File .\siapkan-env.ps1
# File .env TIDAK boleh ikut diunggah ke GitHub (termasuk lewat drag-and-drop di web).

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

function Set-EnvValue($file, $key, $value) {
  $lines = Get-Content $file
  $found = $false
  $lines = $lines | ForEach-Object {
    if ($_ -match "^$key=") { $found = $true; "$key=$value" } else { $_ }
  }
  if (-not $found) { $lines += "$key=$value" }
  Set-Content -Path $file -Value $lines -Encoding UTF8
}

$bisin = Read-Host "Key Bis.In (label 'delight travel', format bisin_...; Enter untuk lewati)"
$ontime = Read-Host "Key OnTime X-API-Key (Enter bila belum punya)"
$ip = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.InterfaceAlias -match "Wi-Fi|Wireless|Ethernet" -and $_.IPAddress -notmatch "^169" } | Select-Object -First 1).IPAddress

# 1. backend/.env
$be = Join-Path $root "backend\.env"
if (-not (Test-Path $be)) {
  Copy-Item (Join-Path $root "backend\.env.example") $be
  $secret = -join ((1..64) | ForEach-Object { "{0:x}" -f (Get-Random -Maximum 16) })
  Set-EnvValue $be "JWT_SECRET" $secret
  Set-EnvValue $be "PUBLIC_BASE_URL" "http://localhost:8080/api"
  Write-Host "backend\.env dibuat (JWT_SECRET acak)."
} else { Write-Host "backend\.env sudah ada, tidak diubah." }

# 2. delight-connect/.env
$dc = Join-Path $root "delight-connect\.env"
if (-not (Test-Path $dc)) { Copy-Item (Join-Path $root "delight-connect\.env.example") $dc }
if ($bisin) { Set-EnvValue $dc "BISIN_API_KEY" $bisin }
if ($ontime) { Set-EnvValue $dc "ONTIME_API_KEY" $ontime }
Write-Host "delight-connect\.env siap."

# 3. mobile/.env
$mo = Join-Path $root "mobile\.env"
if (-not (Test-Path $mo)) { Copy-Item (Join-Path $root "mobile\.env.example") $mo }
if ($bisin) { Set-EnvValue $mo "EXPO_PUBLIC_BISIN_API_KEY" $bisin }
if ($ontime) { Set-EnvValue $mo "EXPO_PUBLIC_ONTIME_API_KEY" $ontime }
if ($ip) {
  $useLocal = Read-Host "Arahkan aplikasi ke backend lokal http://$($ip):8080/api ? (y/N)"
  if ($useLocal -eq "y") { Set-EnvValue $mo "EXPO_PUBLIC_API_URL" "http://$($ip):8080/api" }
}
Write-Host "mobile\.env siap."
Write-Host ""
Write-Host "Berikutnya:"
Write-Host "  docker compose -f docker-compose.local.yml up -d --build"
Write-Host "  cd mobile; npm install; npx expo start"
