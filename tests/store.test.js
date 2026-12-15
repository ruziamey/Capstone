import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { store } from "../src/db/store.js";

// Supaya tes tidak mengubah file data-store.json
store.persistToDisk = () => {};

beforeEach(() => {
  store.reset(); // mulai dari data awal setiap tes
});

// ---------- Login (authenticate) ----------
test("Login owner dengan PIN benar berhasil", () => {
  const hasil = store.authenticate("8888", "owner");
  assert.equal(hasil.success, true);
  assert.equal(hasil.user.role, "owner");
});

test("Login owner dengan PIN salah ditolak", () => {
  const hasil = store.authenticate("1234", "owner");
  assert.equal(hasil.success, false);
});

test("Login karyawan dengan PIN benar berhasil", () => {
  const hasil = store.authenticate("1234", "karyawan");
  assert.equal(hasil.success, true);
});

// Jalur basis path authenticate() yang lain (V(G) = 7)
test("Login karyawan dengan PIN salah ditolak", () => {
  const hasil = store.authenticate("0000", "karyawan");
  assert.equal(hasil.success, false);
});

test("Login tanpa peran dengan PIN karyawan berhasil sebagai karyawan", () => {
  const hasil = store.authenticate("1234");
  assert.equal(hasil.success, true);
  assert.equal(hasil.user.role, "karyawan");
});

test("Login tanpa peran dengan PIN owner berhasil sebagai owner", () => {
  const hasil = store.authenticate("8888");
  assert.equal(hasil.success, true);
  assert.equal(hasil.user.role, "owner");
});

test("Login tanpa peran dengan PIN salah ditolak", () => {
  const hasil = store.authenticate("0000");
  assert.equal(hasil.success, false);
});

// ---------- Buka & tutup toko ----------
test("Buka toko mengubah status menjadi buka", () => {
  store.openStore("Rina");
  assert.equal(store.isStoreOpened, true);
});

test("Tutup toko menghitung selisih fisik vs buku", () => {
  store.openStore();
  const buku = store.cycle.sisaAkhirBuku;
  const hasil = store.closeStore({ kedaiCount: 10, freezerCount: buku - 10 - 3 });
  assert.equal(hasil.record.difference, -3);       // fisik kurang 3
  assert.equal(hasil.record.status, "ADA_SELISIH");
});

test("Tutup toko tanpa selisih berstatus cocok", () => {
  store.openStore();
  const buku = store.cycle.sisaAkhirBuku;
  const hasil = store.closeStore({ kedaiCount: 10, freezerCount: buku - 10 });
  assert.equal(hasil.record.difference, 0);
  assert.equal(hasil.record.status, "COCOK_SEMPURNA");
});

// ---------- Rumus neraca closed-loop ----------
test("Catat sampel mengurangi stok akhir sesuai rumus", () => {
  const sebelum = store.cycle.sisaAkhirBuku;
  store.recordSample({ productKey: "batagor", qty: 5, purpose: "Tester" });
  const c = store.cycle;
  assert.equal(c.sisaAkhirBuku, sebelum - 5);
  assert.equal(c.sisaAkhirBuku, c.stokAwal + c.masukProduksi - c.keluarPenjualanRandu - c.keluarSampel);
});
