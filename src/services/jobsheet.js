const fs = require('fs');
const os = require('os');
const path = require('path');

const DIR = path.join(os.homedir(), '.laowuu', 'jobsheet');
const BACKUP_DIR = path.join(os.homedir(), '.laowuu', 'backups');
const HEADER = ['job', 'hours'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// ---------- CSV primitives ----------

// Minimal RFC 4180 parser: handles quoted fields, embedded commas/newlines
// and "" escapes. Returns an array of string arrays.
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const src = String(text || '').replace(/^\uFEFF/, '');

  for (let i = 0; i < src.length; i++) {
    const c = src[i];

    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; }
        else quoted = false;
      } else {
        field += c;
      }
      continue;
    }

    if (c === '"') { quoted = true; continue; }
    if (c === ',') { row.push(field); field = ''; continue; }
    if (c === '\r') { if (src[i + 1] === '\n') i++; row.push(field); rows.push(row); row = []; field = ''; continue; }
    if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; continue; }
    field += c;
  }

  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

function escapeCell(value) {
  const s = String(value ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function stringifyCsv(rows) {
  return rows.map((r) => r.map(escapeCell).join(',')).join('\n') + '\n';
}

// ---------- Paths ----------

function todayKey(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function assertDate(date) {
  const key = String(date || '').slice(0, 10);
  if (!DATE_RE.test(key)) throw new Error(`Bad date "${date}". Use YYYY-MM-DD.`);
  return key;
}

function fileFor(date) {
  return path.join(DIR, `${assertDate(date)}.csv`);
}

// ---------- Read / write ----------

function readRows(date) {
  const file = fileFor(date);
  if (!fs.existsSync(file)) return [];
  const rows = parseCsv(fs.readFileSync(file, 'utf8'));
  if (!rows.length) return [];

  const first = rows[0].map((c) => c.trim().toLowerCase());
  const hasHeader = first[0] === 'job' && (first[1] === 'hours' || first[1] === 'hour');
  const body = hasHeader ? rows.slice(1) : rows;

  return body
    .map((r) => ({ job: String(r[0] ?? '').trim(), hours: toHours(r[1]) }))
    .filter((r) => r.job || r.hours > 0);
}

function toHours(value) {
  const n = Number(String(value ?? '').replace(',', '.').trim());
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100) / 100;
}

function writeRows(date, rows) {
  const file = fileFor(date);
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, stringifyCsv([HEADER, ...rows.map((r) => [r.job, r.hours])]), 'utf8');
  fs.renameSync(tmp, file); // atomic — never leaves a half-written jobsheet
  return file;
}

function totalOf(rows) {
  return Math.round(rows.reduce((sum, r) => sum + (r.hours || 0), 0) * 100) / 100;
}

function read(date) {
  const key = assertDate(date || todayKey());
  const rows = readRows(key);
  return { date: key, file: fileFor(key), exists: fs.existsSync(fileFor(key)), rows, total: totalOf(rows) };
}

function addRow(date, row) {
  const key = assertDate(date || todayKey());
  const job = String(row?.job ?? '').trim();
  if (!job) throw new Error('A job description is required.');
  const hours = toHours(row?.hours);
  const rows = readRows(key);
  rows.push({ job, hours });
  writeRows(key, rows);
  return read(key);
}

function updateRow(date, index, patch) {
  const key = assertDate(date || todayKey());
  const rows = readRows(key);
  const i = Number(index);
  if (!Number.isInteger(i) || i < 0 || i >= rows.length) throw new Error('Row not found.');
  const next = { ...rows[i] };
  if (patch?.job !== undefined) {
    const job = String(patch.job).trim();
    if (!job) throw new Error('A job description is required.');
    next.job = job;
  }
  if (patch?.hours !== undefined) next.hours = toHours(patch.hours);
  rows[i] = next;
  writeRows(key, rows);
  return read(key);
}

function deleteRow(date, index) {
  const key = assertDate(date || todayKey());
  const rows = readRows(key);
  const i = Number(index);
  if (!Number.isInteger(i) || i < 0 || i >= rows.length) throw new Error('Row not found.');
  const [removed] = rows.splice(i, 1);
  writeRows(key, rows);
  return { ...read(key), removed };
}

// Copy the day's file into ~/.laowuu/backups with a timestamp.
function backup(date) {
  const key = assertDate(date || todayKey());
  const file = fileFor(key);
  if (!fs.existsSync(file)) throw new Error(`No jobsheet for ${key} yet.`);
  fs.mkdirSync(BACKUP_DIR, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const target = path.join(BACKUP_DIR, `jobsheet-${key}-${stamp}.csv`);
  fs.copyFileSync(file, target);
  return target;
}

module.exports = {
  read,
  addRow,
  updateRow,
  deleteRow,
  backup,
  fileFor,
  todayKey,
  toHours,
  parseCsv,
  stringifyCsv,
  DIR,
  BACKUP_DIR,
};
