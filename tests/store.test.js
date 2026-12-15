import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { store } from "../src/db/store.js";

// Supaya tes berjalan di memori saja tanpa membuat/mengubah src/db/data-store.json
store.saveLocalDisk = () => {};

let karyawanPin = "";

beforeEach(async () => {
  store.resetMemory();
  store.localLoaded = true;
  await store.ensureLocalSeed();
  const created = await store.createUser({ name: "Rina", role: "karyawan" });
  karyawanPin = created.generatedPin;
});

// ---------- Login (authenticate) ----------
test("Login owner dengan PIN benar berhasil", async () => {
  const hasil = await store.authenticate("8888", "owner");
  assert.equal(hasil.success, true);
  assert.equal(hasil.user.role, "owner");
});

test("Login owner dengan PIN salah ditolak", async () => {
  const hasil = await store.authenticate("0000", "owner");
  assert.equal(hasil.success, false);
});

test("Login karyawan dengan PIN benar berhasil", async () => {
  const hasil = await store.authenticate(karyawanPin, "karyawan");
  assert.equal(hasil.success, true);
  assert.equal(hasil.user.role, "karyawan");
});

test("Login karyawan dengan PIN salah ditolak", async () => {
  const hasil = await store.authenticate("0000", "karyawan");
  assert.equal(hasil.success, false);
});

test("Login tanpa peran dengan PIN karyawan berhasil sebagai karyawan", async () => {
  const hasil = await store.authenticate(karyawanPin);
  assert.equal(hasil.success, true);
  assert.equal(hasil.user.role, "karyawan");
});

test("Login tanpa peran dengan PIN owner berhasil sebagai owner", async () => {
  const hasil = await store.authenticate("8888");
  assert.equal(hasil.success, true);
  assert.equal(hasil.user.role, "owner");
});

test("Login tanpa peran dengan PIN salah ditolak", async () => {
  const hasil = await store.authenticate("0000");
  assert.equal(hasil.success, false);
});

// ---------- Buka & tutup toko ----------
test("Buka toko mengubah status menjadi buka", async () => {
  await store.openStore({ name: "Rina" });
  assert.equal(store.isStoreOpened, true);
  assert.equal(store.openedBy, "Rina");
});

test("Tutup toko menghitung selisih fisik vs buku", async () => {
  await store.openStore({ name: "Rina" });
  store.cycle.stokAwal = 50;
  store.cycle.sisaAkhirBuku = 50;
  const buku = store.cycle.sisaAkhirBuku;
  const hasil = await store.closeStore({ kedaiCount: 10, freezerCount: buku - 10 - 3 }, { name: "Rina" });
  assert.equal(hasil.record.difference, -3);
  assert.equal(hasil.record.status, "ADA_SELISIH");
});

test("Tutup toko tanpa selisih berstatus cocok", async () => {
  await store.openStore({ name: "Rina" });
  store.cycle.stokAwal = 50;
  store.cycle.sisaAkhirBuku = 50;
  const buku = store.cycle.sisaAkhirBuku;
  const hasil = await store.closeStore({ kedaiCount: 10, freezerCount: buku - 10 }, { name: "Rina" });
  assert.equal(hasil.record.difference, 0);
  assert.equal(hasil.record.status, "COCOK_SEMPURNA");
});

// ---------- Rumus neraca closed-loop ----------
test("Catat sampel mengurangi stok akhir sesuai rumus", async () => {
  store.cycle.stokAwal = 50;
  store.cycle.sisaAkhirBuku = 50;
  const sebelum = store.cycle.sisaAkhirBuku;
  await store.recordSample({ productKey: "batagor", qty: 5, purpose: "Tester" }, { name: "Owner Utama" });
  const c = store.cycle;
  assert.equal(c.sisaAkhirBuku, sebelum - 5);
  assert.equal(c.sisaAkhirBuku, c.stokAwal + c.masukProduksi - c.keluarPenjualanRandu - c.keluarSampel);
});

// ---------- Filter rentang tanggal kustom (Zetha_EDM) ----------
test("Filter rentang tanggal kustom menyaring batch, tren yield, dan CSV dengan benar", () => {
  store.batches = [
    { id: "BAT-20261201-01", dateKey: "20261201", time: "08:00 WIB", operatorName: "Rina", productKey: "batagor", product: "Batagor Super", usedBahan: "10Kg Ikan", target: 100, actual: 95, rejectQty: 5, yield: 95, reason: "Normal", status: "HIJAU" },
    { id: "BAT-20261210-01", dateKey: "20261210", time: "09:00 WIB", operatorName: "Rina", productKey: "batagor", product: "Batagor Super", usedBahan: "10Kg Ikan", target: 100, actual: 85, rejectQty: 15, yield: 85, reason: "Tahu Pecah", status: "KUNING" },
    { id: "BAT-20261215-01", dateKey: "20261215", time: "10:00 WIB", operatorName: "Rina", productKey: "pempek_lenjer", product: "Pempek Lenjer", usedBahan: "10Kg Ikan", target: 100, actual: 98, rejectQty: 2, yield: 98, reason: "Normal", status: "HIJAU" }
  ];

  // Rentang normal & terbalik tetap valid
  const rangeNormal = store.getBatchesByPeriod("custom", "2026-12-05", "2026-12-15");
  assert.equal(rangeNormal.length, 2);
  const rangeReversed = store.getBatchesByPeriod("custom", "2026-12-15", "2026-12-05");
  assert.equal(rangeReversed.length, 2);

  // Tren single day vs multi-day
  const singleTrend = store.getYieldTrendByPeriod("custom", "2026-12-10", "2026-12-10");
  assert.equal(singleTrend.length, 1);
  assert.equal(singleTrend[0].yield, 85);

  const multiTrend = store.getYieldTrendByPeriod("custom", "2026-12-01", "2026-12-15");
  assert.equal(multiTrend.length, 3);

  // CSV export custom date range
  const { csv, filename } = store.getAuditCSV("custom", "2026-12-05", "2026-12-15");
  assert.equal(filename, "Executive_Production_Report_Jeol_20261205_sd_20261215.csv");
  assert.ok(csv.includes("BAT-20261210-01"));
  assert.ok(csv.includes("BAT-20261215-01"));
  assert.ok(!csv.includes("BAT-20261201-01"));
});
