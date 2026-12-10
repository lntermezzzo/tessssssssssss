/**
 * Log setiap pemanggilan ke API kelompok lain.
 * Disimpan di memori (200 terakhir, untuk GET /logs/recent) dan ditambahkan
 * ke logs/calls.jsonl sebagai bukti pemanggilan (TST-5).
 *
 * Key dan token TIDAK pernah ikut dicatat: hanya layanan, metode, URL tanpa
 * query rahasia, status, durasi, dan hasil.
 */

const fs = require('fs');
const path = require('path');

const LOG_DIR = process.env.LOG_DIR || path.join(__dirname, '..', '..', 'logs');
const LOG_FILE = path.join(LOG_DIR, 'calls.jsonl');
const ring = [];
const MAX = 200;

let fileOk = true;
try {
  fs.mkdirSync(LOG_DIR, { recursive: true });
} catch {
  fileOk = false;
}

function record(entry) {
  const row = { ts: new Date().toISOString(), ...entry };
  ring.push(row);
  if (ring.length > MAX) ring.shift();
  if (fileOk && process.env.NODE_ENV !== 'test') {
    fs.appendFile(LOG_FILE, JSON.stringify(row) + '\n', () => {});
  }
}

function recent(n = 50, service) {
  const list = service ? ring.filter((r) => r.service === service) : ring;
  return list.slice(-n).reverse();
}

function summary() {
  const out = {};
  for (const r of ring) {
    const s = (out[r.service] ||= { calls: 0, ok: 0, failed: 0, avg_ms: 0 });
    s.calls += 1;
    if (r.outcome === 'ok') s.ok += 1;
    else s.failed += 1;
    s.avg_ms += (r.ms || 0);
  }
  for (const s of Object.values(out)) s.avg_ms = Math.round(s.avg_ms / s.calls);
  return out;
}

function clear() {
  ring.length = 0;
}

module.exports = { record, recent, summary, clear, LOG_FILE };
