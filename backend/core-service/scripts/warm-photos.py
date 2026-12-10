"""
Memanaskan cache foto di backend LOKAL untuk beberapa pusat kecamatan Bandung.
Jalankan di laptop (backend lokal harus hidup di http://localhost:8080):
    python scripts/warm-photos.py
Hasil cache lalu diekspor dengan scripts/photo-cache.js export.
"""
import json, subprocess, sys, time, urllib.parse

BASE = 'http://localhost:8080/api'
CENTERS = {
    'Coblong (Dago)': (-6.8860, 107.6130),
    'Sumur Bandung (Braga, Alun-alun)': (-6.9175, 107.6070),
    'Bandung Wetan (Gedung Sate)': (-6.9025, 107.6187),
    'Cicendo (Husein, Pasteur)': (-6.9000, 107.5950),
    'Sukajadi (Setiabudi)': (-6.8870, 107.5930),
    'Andir': (-6.9150, 107.5800),
    'Regol': (-6.9380, 107.6000),
    'Lengkong (Buah Batu)': (-6.9345, 107.6200),
    'Batununggal (Gatot Subroto)': (-6.9250, 107.6350),
    'Cibeunying Kidul (Cihapit)': (-6.9100, 107.6400),
}

def get(url, timeout=120):
    out = subprocess.run(['curl', '-s', '-m', str(timeout), url], capture_output=True, text=True, encoding='utf8').stdout
    return json.loads(out)

def photo_url(p):
    q = {'lat': p['lat'], 'lng': p['lng'], 'category': p.get('category') or '', 'name': p['name']}
    if p.get('wikidata'): q['wikidata'] = p['wikidata']
    if p.get('wikipedia'): q['wikipedia'] = p['wikipedia']
    return '%s/places/%s/photo?%s' % (BASE, p['id'], urllib.parse.urlencode(q))

places = {}
for name, (lat, lng) in CENTERS.items():
    for attempt in range(3):
        try:
            d = get('%s/places/nearby?lat=%s&lng=%s&radius=3000&limit=100' % (BASE, lat, lng), 150)
            items = d.get('places') or []
            break
        except Exception as e:
            items = []; time.sleep(10)
    for p in items:
        if p.get('lat') is not None and p.get('name'): places[p['id']] = p
    print('%-36s %3d tempat (total %d)' % (name, len(items), len(places)), flush=True)

pending = list(places.values())
done = {}
for rnd in range(1, 5):
    retry = []
    for p in pending:
        try:
            r = get(photo_url(p), 90)
        except Exception:
            retry.append(p); continue
        if 'meta' not in r:  # kuota per menit terlampaui: tunggu lalu ulangi nanti
            retry.append(p); time.sleep(20); continue
        time.sleep(0.45)
        done[p['id']] = r['meta']['source']
        if r['meta'].get('degraded') and not r.get('photo'): retry.append(p)
    print('putaran %d: %d selesai, %d diulang' % (rnd, len(pending) - len(retry), len(retry)), flush=True)
    if not retry: break
    pending = retry
    time.sleep(100)
from collections import Counter
print(len(places), dict(Counter(done.values())))
