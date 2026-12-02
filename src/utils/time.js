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
