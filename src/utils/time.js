// utils/time.js - Consistent Asia/Jakarta (WIB, UTC+7) date and time helpers
// Works identically on local machines and Cloudflare Workers (UTC runtime).

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const MONTHS_LONG = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const DAYS_LONG = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];

export function getWibDate(date = new Date()) {
  return new Date(date.getTime() + 7 * 60 * 60 * 1000);
}

export function getWibDateKey(date = new Date()) {
  const wib = getWibDate(date);
  const y = wib.getUTCFullYear();
  const m = String(wib.getUTCMonth() + 1).padStart(2, "0");
  const d = String(wib.getUTCDate()).padStart(2, "0");
  return `${y}${m}${d}`;
}

export function getWibShortDate(date = new Date()) {
  const wib = getWibDate(date);
  return `${wib.getUTCDate()} ${MONTHS_SHORT[wib.getUTCMonth()]} ${wib.getUTCFullYear()}`;
}

export function getWibFullDate(date = new Date()) {
  const wib = getWibDate(date);
  return `${DAYS_LONG[wib.getUTCDay()]}, ${wib.getUTCDate()} ${MONTHS_SHORT[wib.getUTCMonth()]} ${wib.getUTCFullYear()}`;
}

export function getWibTimeStr(date = new Date()) {
  const wib = getWibDate(date);
  const hh = String(wib.getUTCHours()).padStart(2, "0");
  const mm = String(wib.getUTCMinutes()).padStart(2, "0");
  return `${hh}:${mm} WIB`;
}

export function getWibMonthInfo(offsetMonths = 0) {
  const wib = getWibDate(new Date());
  const d = new Date(Date.UTC(wib.getUTCFullYear(), wib.getUTCMonth() + offsetMonths, 1));
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  return {
    prefix: `${y}${m}`,
    label: `${MONTHS_LONG[d.getUTCMonth()]} ${y}`,
    shortLabel: `${MONTHS_SHORT[d.getUTCMonth()]} ${y}`
  };
}

export function parseDateKeyToUtcMs(dateKey) {
  const clean = String(dateKey || "").trim();
  if (!/^\d{8}$/.test(clean)) return null;
  const y = Number(clean.slice(0, 4));
  const m = Number(clean.slice(4, 6)) - 1;
  const d = Number(clean.slice(6, 8));
  return Date.UTC(y, m, d);
}

export function formatUtcMsToDateKey(ms) {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}${m}${day}`;
}

export function addDaysToDateKey(dateKey, days = 30) {
  const baseMs = parseDateKeyToUtcMs(dateKey) ?? parseDateKeyToUtcMs(getWibDateKey());
  const offset = Math.round(Number(days) || 0) * 86400000;
  return formatUtcMsToDateKey(baseMs + offset);
}

export function formatDateKeyShort(dateKey) {
  const ms = parseDateKeyToUtcMs(dateKey);
  if (ms === null) return String(dateKey || "-");
  const d = new Date(ms);
  return `${d.getUTCDate()} ${MONTHS_SHORT[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function diffDaysDateKeys(fromKey, toKey) {
  const fromMs = parseDateKeyToUtcMs(fromKey);
  const toMs = parseDateKeyToUtcMs(toKey);
  if (fromMs === null || toMs === null) return 0;
  return Math.round((toMs - fromMs) / 86400000);
}
