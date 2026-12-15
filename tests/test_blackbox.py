# =============================================================================
# PENGUJIAN BLACK BOX - Jeol Smart Stock Control (BB-01 s.d. BB-19)
#
# Cara pakai:
#   1. Terminal 1 :  npm run dev            (server harus menyala)
#   2. Terminal 2 :  python tests/test_blackbox.py
#   3. Setelah selesai, MATIKAN lalu NYALAKAN ULANG server (Ctrl+C, npm run dev)
#      supaya data demo kembali seperti semula.
#
# Skrip membuka 2 jendela Chrome: satu sebagai KARYAWAN (dapur) dan satu sebagai
# OWNER, lalu menjalankan 19 skenario sesuai Tabel Pengujian Black Box (IV.4.3).
# Data asli (src/db/data-store.json) dicadangkan di awal dan dikembalikan di akhir.
# =============================================================================
import os
import re
import shutil
import sys
import tempfile
import time
from datetime import date
from pathlib import Path

from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.support import expected_conditions as EC
from selenium.webdriver.support.select import Select
from selenium.webdriver.support.ui import WebDriverWait

URL = "http://localhost:3000"
PROJECT = Path(__file__).resolve().parent.parent
DATA_FILE = PROJECT / "src" / "db" / "data-store.json"
TMP = Path(tempfile.mkdtemp(prefix="jeol_uji_"))
UNDUHAN = TMP / "unduhan"
UNDUHAN.mkdir()

HASIL = []  # (id, kebutuhan, skenario, status, keterangan)


# -----------------------------------------------------------------------------
# Fungsi bantu
# -----------------------------------------------------------------------------
def buka_browser():
    opsi = webdriver.ChromeOptions()
    opsi.add_argument("--window-size=1400,900")
    opsi.add_experimental_option("prefs", {
        "download.default_directory": str(UNDUHAN),
        "download.prompt_for_download": False,
    })
    driver = webdriver.Chrome(options=opsi)
    driver.set_window_size(1400, 900)
    return driver


def tunggu(driver, detik=10):
    return WebDriverWait(driver, detik)


def tampil(driver, id_elemen, detik=10):
    return tunggu(driver, detik).until(EC.visibility_of_element_located((By.ID, id_elemen)))


def klik(driver, css, detik=10):
    """Klik elemen pertama yang terlihat (cocok dengan selektor CSS)."""
    def cari(d):
        for el in d.find_elements(By.CSS_SELECTOR, css):
            if el.is_displayed():
                return el
        return False
    el = tunggu(driver, detik).until(cari, f"Elemen tidak ditemukan: {css}")
    driver.execute_script("arguments[0].scrollIntoView({block: 'center'});", el)
    try:
        el.click()
    except Exception:
        driver.execute_script("arguments[0].click();", el)  # bila tertutup notifikasi
    time.sleep(0.3)


def isi(driver, id_elemen, nilai):
    el = driver.find_element(By.ID, id_elemen)
    el.clear()
    el.send_keys(str(nilai))
    time.sleep(0.2)


def terima_alert(driver, detik=8):
    alert = tunggu(driver, detik).until(EC.alert_is_present())
    teks = alert.text
    alert.accept()
    return teks


def teks(driver, id_elemen):
    return driver.find_element(By.ID, id_elemen).text.strip()


def angka(teks_sumber):
    """Ambil angka pertama dari teks, mis. '-15 Pcs' -> 15, 'Sisa 4,5 Kg' -> 4.5"""
    m = re.search(r"\d+(?:[.,]\d+)?", teks_sumber.replace(".", "") if re.search(r"\d\.\d{3}", teks_sumber) else teks_sumber)
    return float(m.group().replace(",", ".")) if m else 0.0


def login(driver, peran, pin, enter=True):
    driver.get(URL)
    klik(driver, f"button[onclick=\"selectRoleForLogin('{peran}')\"]")
    kolom = driver.find_element(By.ID, "pinInput")
    kolom.clear()
    if pin:
        kolom.send_keys(pin)
    if enter:
        kolom.send_keys(Keys.ENTER)
    time.sleep(1.5)


def baris_produk(driver, nama):
    """Ambil kolom tabel Kondisi per Produk: {kedai, freezer} untuk satu produk."""
    for tr in driver.find_elements(By.CSS_SELECTOR, "#ownerProductTableBody tr"):
        sel = tr.find_elements(By.TAG_NAME, "td")
        if sel and nama.lower() in sel[0].text.lower():
            return {"kedai": angka(sel[5].text), "freezer": angka(sel[6].text)}
    raise AssertionError(f"Produk {nama} tidak ada di tabel")


def sisa_bahan(driver, nama):
    for el in driver.find_elements(By.CSS_SELECTOR, "#ownerMaterialCoverList > div"):
        t = el.text
        if nama.lower() in t.lower():
            m = re.search(r"Sisa ([\d.,]+)", t)
            return float(m.group(1).replace(".", "").replace(",", ".")) if m else 0.0
    raise AssertionError(f"Bahan {nama} tidak ada di kartu Bahan Baku")


def neraca(driver):
    return {
        "awal": angka(teks(driver, "cycleStokAwal")),
        "produksi": angka(teks(driver, "cycleProduksiMasuk")),
        "jual": angka(teks(driver, "cyclePenjualanKeluar")),
        "sampel": angka(teks(driver, "cycleSampelKeluar")),
        "akhir": angka(teks(driver, "cycleStokAkhir")),
    }


def jumlah_anomali(driver):
    t = teks(driver, "anomalyCountBadge")
    return sum(int(x) for x in re.findall(r"\d+", t))


def segarkan_owner(driver):
    """Login ulang owner supaya dashboard memuat data terbaru."""
    login(driver, "owner", "8888")
    tampil(driver, "screenOwner")
    time.sleep(1)


def uji(id_uji, kebutuhan, skenario):
    """Dekorator: jalankan satu skenario dan catat LULUS/GAGAL."""
    def bungkus(fungsi):
        def jalan(*args):
            try:
                ket = fungsi(*args) or ""
                HASIL.append((id_uji, kebutuhan, skenario, "LULUS", ket))
                print(f"{id_uji} {skenario:<48} LULUS  {ket}")
            except Exception as e:
                pesan = str(e).splitlines()[0][:110] if str(e) else type(e).__name__
                HASIL.append((id_uji, kebutuhan, skenario, "GAGAL", pesan))
                print(f"{id_uji} {skenario:<48} GAGAL  {pesan}")
        return jalan
    return bungkus


# -----------------------------------------------------------------------------
# Skenario uji (urutannya penting: data dari satu tes dipakai tes berikutnya)
# -----------------------------------------------------------------------------
AWAL = {}


@uji("BB-03", "F-01", "Login owner dengan PIN salah ditolak")
def bb03(owner):
    login(owner, "owner", "0000")
    pesan = tampil(owner, "loginPinAlert").text
    assert "PIN" in pesan, "Pesan kesalahan tidak muncul"
    assert not owner.find_element(By.ID, "screenOwner").is_displayed(), "Tetap masuk dashboard"
    return f'Pesan: "{pesan}"'


@uji("BB-04", "F-01", "Login dengan PIN kosong ditolak")
def bb04(owner):
    login(owner, "owner", "")
    pesan = tampil(owner, "loginPinAlert").text
    assert "4 digit" in pesan, f"Pesan tidak sesuai: {pesan}"
    return f'Pesan: "{pesan}"'


@uji("BB-02", "F-01", "Login owner dengan PIN benar")
def bb02(owner):
    login(owner, "owner", "8888")
    tampil(owner, "screenOwner")
    time.sleep(1)
    AWAL["batagor"] = baris_produk(owner, "Batagor")
    AWAL["neraca"] = neraca(owner)
    return "Dashboard owner tampil"


@uji("BB-01", "F-01", "Login karyawan dengan PIN benar")
def bb01(dapur):
    login(dapur, "karyawan", "1234")
    tampil(dapur, "screenKitchen")
    return "Halaman Dapur tampil"


@uji("BB-05", "F-02, F-12", "Buka toko + dashboard owner ikut berubah")
def bb05(dapur, owner):
    klik(dapur, "button[onclick='handleBukaToko()']")
    tampil(dapur, "kStoreOpenState")
    assert "Dibuka" in teks(dapur, "storeBadgeHeader")
    mulai = time.time()
    tunggu(owner, 25).until(lambda d: "Shift Aktif" in teks(d, "ownerHeaderShiftPill"))
    return f"Owner berubah ke 'Shift Aktif' dalam {time.time() - mulai:.0f} detik"


@uji("BB-07", "F-03", "Produksi batch: takaran otomatis & yield")
def bb07(dapur):
    klik(dapur, "#card_batagor")
    klik(dapur, "#targetPreset100")
    bahan = teks(dapur, "recipeIngredientCards")
    assert "Kg" in bahan or "Pcs" in bahan, "Takaran bahan tidak muncul"
    klik(dapur, "button[onclick='handleStartProduction()']")
    tampil(dapur, "stageRunning")
    klik(dapur, "button[onclick='handleFinishCooking()']")
    tampil(dapur, "stageFinish")
    isi(dapur, "actualOutputInput", 85)
    badge = teks(dapur, "yieldResultBadge")
    assert badge.startswith("85.0%"), f"Yield salah: {badge}"
    klik(dapur, "button[onclick='handleSaveYieldToAllocate()']")
    tampil(dapur, "stageAllocate")
    assert teks(dapur, "allocTargetNumber") == "85"
    return f"Takaran muncul; yield {badge}"


@uji("BB-08", "F-04", "Alokasi hasil ke freezer & kedai")
def bb08(dapur, owner):
    isi(dapur, "allocFreezerVal", 60)
    isi(dapur, "allocOutletVal", 25)
    assert "Cocok" in teks(dapur, "allocStatusBadge")
    klik(dapur, "button[onclick='handleSaveAndFinishBatch()']")
    tampil(dapur, "stageSelectMenu")
    segarkan_owner(owner)
    sekarang = baris_produk(owner, "Batagor")
    assert sekarang["freezer"] == AWAL["batagor"]["freezer"] + 60, f"Freezer {AWAL['batagor']['freezer']} -> {sekarang['freezer']}"
    assert sekarang["kedai"] == AWAL["batagor"]["kedai"] + 25, f"Kedai {AWAL['batagor']['kedai']} -> {sekarang['kedai']}"
    riwayat = owner.find_element(By.ID, "ownerBatchTableBody").get_attribute("textContent")
    assert "85%" in riwayat or "85.0%" in riwayat, "Batch baru tidak ada di Riwayat Batch"
    AWAL["batagor"] = sekarang
    return f"Freezer +60, kedai +25; batch yield 85% tercatat"


@uji("BB-09", "F-05", "Catat bahan masuk tapioka 10 kg")
def bb09(owner):
    sebelum = sisa_bahan(owner, "Tapioka")  # dibaca tepat sebelum restock (produksi ikut memakai bahan)
    klik(owner, "button[onclick='openRestockModal()']")
    tampil(owner, "modalRestock")
    Select(owner.find_element(By.ID, "restockMaterialSelect")).select_by_value("tapioka")
    isi(owner, "restockQtyVal", 10)
    isi(owner, "restockSupplierVal", "Toko Uji Selenium")
    klik(owner, "button[onclick='saveRestockMaterial()']")
    pesan = terima_alert(owner)
    segarkan_owner(owner)
    sekarang = sisa_bahan(owner, "Tapioka")
    assert abs(sekarang - (sebelum + 10)) < 0.01, f"Tapioka {sebelum:g} -> {sekarang:g} kg"
    return f"Tapioka {sebelum:g} -> {sekarang:g} kg"


@uji("BB-10", "F-05", "Transfer 20 pcs Batagor freezer ke kedai")
def bb10(owner):
    klik(owner, "button[onclick^='setOwnerInventorySubtab(currentInventorySubtab']")  # buka menu Stok & Gudang
    klik(owner, "#sidebarSubBtn_finished")
    klik(owner, "button[onclick='openTransferModal()']")
    tampil(owner, "modalTransfer")
    Select(owner.find_element(By.ID, "transferProdSelect")).select_by_value("batagor")
    isi(owner, "transferQtyVal", 20)
    klik(owner, "button[onclick='saveTransferStock()']")
    terima_alert(owner)
    segarkan_owner(owner)
    sekarang = baris_produk(owner, "Batagor")
    assert sekarang["freezer"] == AWAL["batagor"]["freezer"] - 20, f"Freezer {AWAL['batagor']['freezer']} -> {sekarang['freezer']}"
    assert sekarang["kedai"] == AWAL["batagor"]["kedai"] + 20, \
        f"Freezer -20, tetapi kedai tetap {sekarang['kedai']:g} (seharusnya {AWAL['batagor']['kedai'] + 20:g})"
    return "Freezer -20, kedai +20"


@uji("BB-11", "F-06", "Catat sampel 5 pcs")
def bb11(owner):
    sebelum = neraca(owner)
    klik(owner, "button[onclick='openSpecialModal()']")
    tampil(owner, "modalSpecial")
    Select(owner.find_element(By.ID, "sampleProdSelect")).select_by_value("batagor")
    isi(owner, "sampleQtyVal", 5)
    klik(owner, "button[onclick='saveSpecialSample()']")
    terima_alert(owner)
    segarkan_owner(owner)
    sesudah = neraca(owner)
    assert sesudah["sampel"] == sebelum["sampel"] + 5, f"Sampel {sebelum['sampel']} -> {sesudah['sampel']}"
    assert sesudah["akhir"] == sebelum["akhir"] - 5, f"Sisa akhir {sebelum['akhir']} -> {sesudah['akhir']}"
    return f"Sampel +5, sisa akhir {sebelum['akhir']:g} -> {sesudah['akhir']:g}"


@uji("BB-12", "F-07", "Import CSV penjualan Randu")
def bb12(owner):
    csv = TMP / "randu_uji.csv"
    csv.write_text("Produk,Qty,Omzet\nBatagor Super,30,360000\nPempek Lenjer,20,220000\n", encoding="utf-8")
    klik(owner, "button[onclick='openImportRanduModal()']")
    tampil(owner, "modalImportRandu")
    unggah = owner.find_element(By.ID, "randuFileInput")
    owner.execute_script("arguments[0].classList.remove('hidden'); arguments[0].style.display='block';", unggah)
    unggah.send_keys(str(csv))
    tunggu(owner, 8).until(lambda d: "-50 Pcs" in teks(d, "randuTotalReductionText"))
    klik(owner, "button[onclick='processImportRandu()']")
    time.sleep(1)
    segarkan_owner(owner)
    jual = neraca(owner)["jual"]
    assert jual == 50, f"Penjualan di neraca {jual}, seharusnya 50"
    return "50 pcs terjual masuk neraca"


@uji("BB-13", "F-08", "Neraca: awal + produksi - jual - sampel = sisa")
def bb13(owner):
    n = neraca(owner)
    hitung = n["awal"] + n["produksi"] - n["jual"] - n["sampel"]
    assert hitung == n["akhir"], f"{n['awal']:g}+{n['produksi']:g}-{n['jual']:g}-{n['sampel']:g}={hitung:g}, tampil {n['akhir']:g}"
    return f"{n['awal']:g} + {n['produksi']:g} - {n['jual']:g} - {n['sampel']:g} = {n['akhir']:g}"


@uji("BB-15", "F-10", "Panel Deteksi Anomali tampil")
def bb15(owner):
    panel = tampil(owner, "anomalyList")
    assert panel.text.strip(), "Panel kosong"
    return f"{jumlah_anomali(owner)} anomali terbuka"


@uji("BB-16", "F-10", "Tandai anomali sudah ditindak")
def bb16(owner):
    sebelum = jumlah_anomali(owner)
    klik(owner, "#anomalyList button[onclick^='openAnomalyActionModal']")
    tampil(owner, "modalAnomalyAction")
    isi(owner, "anomalyActionNote", "Uji Selenium: sudah dicek")
    klik(owner, "button[onclick='saveAnomalyAction()']")
    time.sleep(0.5)
    sesudah = jumlah_anomali(owner)
    assert sesudah == sebelum - 1, f"Jumlah anomali {sebelum} -> {sesudah}"
    klik(owner, "#anomalyFilterBtns button[data-f='riwayat']")
    assert "Uji Selenium" in teks(owner, "anomalyList"), "Catatan tidak muncul di Riwayat"
    klik(owner, "#anomalyFilterBtns button[data-f='all']")
    return f"Anomali terbuka {sebelum} -> {sesudah}; catatan ada di Riwayat"


@uji("BB-14", "F-09", "Filter periode Bulan Lalu")
def bb14(owner):
    hari_ini = date.today()
    bulan_lalu = date(hari_ini.year - (hari_ini.month == 1), (hari_ini.month - 2) % 12 + 1, 1)
    kode = bulan_lalu.strftime("%Y%m")
    klik(owner, "#btnC_last_month")
    time.sleep(0.8)
    isi_tabel = owner.find_element(By.ID, "ownerBatchTableBody").get_attribute("textContent")
    id_batch = re.findall(r"BAT-(\d{8})-\d+", isi_tabel)
    assert all(i.startswith(kode) for i in id_batch), "Ada batch dari bulan lain"
    return f"{len(id_batch)} batch, semuanya bulan {bulan_lalu.strftime('%m/%Y')}"


@uji("BB-17", "F-11", "Kerugian produksi & penyebab terbesar")
def bb17(owner):
    kartu = teks(owner, "ownerControlCards")
    assert "KERUGIAN PRODUKSI" in kartu.upper() and "Rp" in kartu, "Kartu kerugian tidak tampil"
    pareto = teks(owner, "ownerParetoList")
    nilai = re.search(r"Rp[\d.,]+\s*(rb|jt)?", kartu)
    if "Tidak ada kehilangan" in pareto:
        return f"Kerugian {nilai.group() if nilai else 'Rp0'}; tidak ada penyebab di periode ini"
    penyebab = pareto.splitlines()[0]
    return f"Kerugian {nilai.group() if nilai else '-'}; penyebab teratas: {penyebab}"


@uji("BB-18", "F-13", "Tambah menu baru & hitung HPP")
def bb18(owner):
    klik(owner, "#sidebarBtn_bom")
    klik(owner, "button[onclick='openAddRecipeModal()']")
    tampil(owner, "modalRecipeForm")
    isi(owner, "recipeFormName", "Pempek Uji Selenium")
    hpp = teks(owner, "modalEstHppText")
    assert hpp.replace("\xa0", " ") == "Rp 7.520 / pcs", f"HPP {hpp}"
    klik(owner, "button[onclick='saveRecipeForm()']")
    time.sleep(0.8)
    assert "Pempek Uji Selenium" in teks(owner, "bomCardsGrid"), "Menu baru tidak tampil"
    return f"Menu tersimpan, HPP {hpp}"


@uji("BB-19", "F-14", "Unduh CSV data batch")
def bb19(owner):
    klik(owner, "#sidebarBtn_batches")
    klik(owner, "#ownerBtnExportCsv")
    file_csv = tunggu(owner, 20).until(lambda d: [f for f in UNDUHAN.glob("*.csv")])
    isi_file = file_csv[0].read_text(encoding="utf-8", errors="ignore")
    assert "BAT-" in isi_file, "File CSV tidak berisi data batch"
    return f"{file_csv[0].name} ({isi_file.count('BAT-')} baris batch)"


@uji("BB-06", "F-02, F-12", "Tutup toko + dashboard owner ikut berubah")
def bb06(dapur, owner):
    login(owner, "owner", "8888")  # owner standby; tidak dimuat ulang selama menunggu
    tampil(owner, "screenOwner")
    klik(dapur, "#card_pempek_lenjer")
    klik(dapur, "#targetPreset50")
    klik(dapur, "button[onclick='handleStartProduction()']")
    klik(dapur, "button[onclick='handleFinishCooking()']")
    isi(dapur, "actualOutputInput", 50)
    klik(dapur, "button[onclick='handleSaveYieldToAllocate()']")
    tampil(dapur, "stageAllocate")
    klik(dapur, "button[onclick='handleCloseStoreFromAllocate()']")
    tampil(dapur, "modalCloseDay")
    isi(dapur, "closeCountKedai", 70)
    isi(dapur, "closeCountFreezer", 300)
    klik(dapur, "button[onclick='submitCloseDay()']")
    tampil(dapur, "kStoreClosedState")
    mulai = time.time()
    tunggu(owner, 25).until(lambda d: "Shift Ditutup" in teks(d, "ownerHeaderShiftPill"))
    return f"Laporan tutup toko tersimpan; owner berubah dalam {time.time() - mulai:.0f} detik"


# -----------------------------------------------------------------------------
# Jalankan semua
# -----------------------------------------------------------------------------
def main():
    if not DATA_FILE.exists():
        sys.exit(f"File data tidak ditemukan: {DATA_FILE}")
    cadangan = TMP / "data-store.backup.json"
    shutil.copy2(DATA_FILE, cadangan)
    print(f"Data asli dicadangkan ke {cadangan}\n")

    owner = buka_browser()
    dapur = buka_browser()
    try:
        # Persiapan: pastikan toko dalam keadaan tutup sebelum pengujian dimulai
        owner.get(URL)
        owner.execute_script(
            "return fetch('/api/production/close-store', {method:'POST', headers:{'Content-Type':'application/json'},"
            " body: JSON.stringify({kedaiCount: 0, freezerCount: 0})}).then(r => r.status);"
        )
        time.sleep(0.5)

        print(f"{'ID':<5} {'Skenario':<48} STATUS KETERANGAN")
        print("-" * 110)
        bb03(owner); bb04(owner); bb02(owner)
        bb01(dapur)
        bb05(dapur, owner)
        bb07(dapur); bb08(dapur, owner)
        bb09(owner); bb10(owner); bb11(owner); bb12(owner); bb13(owner)
        bb15(owner); bb16(owner)
        bb14(owner); bb17(owner); bb18(owner); bb19(owner)
        bb06(dapur, owner)
    finally:
        owner.quit()
        dapur.quit()
        shutil.copy2(cadangan, DATA_FILE)

    HASIL.sort(key=lambda h: h[0])
    lulus = sum(1 for h in HASIL if h[3] == "LULUS")
    print("\n" + "=" * 110)
    print(f"RINGKASAN: {lulus} dari {len(HASIL)} skenario LULUS")
    for h in HASIL:
        print(f"  {h[0]}  [{h[1]:<10}] {h[3]:<6} {h[2]}")
    print("=" * 110)
    print("Data asli sudah dikembalikan. Nyalakan ulang server (Ctrl+C lalu npm run dev).")

    hasil_file = PROJECT / "tests" / "hasil_blackbox.csv"
    with open(hasil_file, "w", encoding="utf-8") as f:
        f.write("ID;Kebutuhan;Skenario;Status;Keterangan\n")
        for h in HASIL:
            f.write(";".join(x.replace(";", ",") for x in h) + "\n")
    print(f"Hasil juga disimpan di {hasil_file}")


if __name__ == "__main__":
    main()
