// src/public/js/i18n.js - Lightweight bilingual EN / ID switcher (default: EN, persisted in localStorage)
(function () {
  const STORAGE_KEY = 'jeol_lang';
  let currentLang = 'en';
  let isApplying = false;
  let scheduled = false;

  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'id' || saved === 'en') currentLang = saved;
  } catch {}

  // Canonical [English, Indonesian] pairs covering Login, Kitchen Staff, Owner Dashboard, Modals, and Server Messages
  const TEXT_PAIRS = [
    // --- Brand & Login Screen ---
    ['Jeol Smart Stock Control', 'Jeol Smart Stock Control'],
    ['Daily Production & Stock Control', 'Kontrol Produksi & Stok Harian'],
    ['Internal Kitchen & Owner System', 'Sistem Internal Dapur & Owner'],
    ['Welcome Back', 'Selamat Datang'],
    ['Sign in once with your Owner account to activate this device', 'Masuk sekali dengan akun Owner untuk mengaktifkan perangkat ini'],
    ['Email or Username', 'Email atau Username'],
    ['Password', 'Password'],
    ['Show or hide password', 'Tampilkan atau sembunyikan password'],
    ['Remember this device (30 days)', 'Ingat perangkat ini (30 hari)'],
    ['Forgot password?', 'Lupa password?'],
    ['Sign In', 'Masuk'],
    ['🔒 Protected access • After signing in, select Owner/Staff & enter your PIN', '🔒 Terlindungi untuk publik • Setelah masuk email, pilih Owner/Karyawan & masukkan PIN'],
    ['Select Account', 'Pilih Akun'],
    ['Choose your account role before entering your PIN', 'Pilih peran akun Anda sebelum memasukkan PIN'],
    ['Staff', 'Karyawan'],
    ['Owner', 'Owner'],
    ['✓ This device is trusted & connected', '✓ Perangkat ini sudah tepercaya & terhubung'],
    ['🔒 Lock this device (require email & password again)', '🔒 Kunci perangkat ini (minta email & password lagi)'],
    ['Switch Account', 'Ganti Akun'],
    ['Enter your 4-digit PIN', 'Masukkan 4 digit PIN Anda'],
    ['No Staff PIN has been created yet. An Owner must sign in via', 'Belum ada PIN Karyawan. Owner harus masuk lewat'],
    ['first to create a PIN in', 'terlebih dahulu untuk membuat PIN di'],
    ['Manage Accounts & PIN', 'Kelola Akun & PIN'],
    ['Sign In Now', 'Masuk Sekarang'],
    ['Forgot Owner PIN?', 'Lupa PIN Owner?'],
    ['Forgot your PIN? Please contact the Owner to request your PIN.', 'Lupa PIN? Silakan hubungi Owner untuk meminta PIN Anda.'],
    ['Signing in...', 'Sedang masuk...'],
    ['Verifying...', 'Memverifikasi...'],

    // --- Kitchen Header & Store Closed ---
    ['Store Not Opened', 'Toko Belum Dibuka'],
    ['Today', 'Hari Ini'],
    ['Jeol Food Production Kitchen', 'Dapur Produksi Jeol Food'],
    ['👨‍🍳 Staff', '👨‍🍳 Karyawan'],
    ['Sign Out', 'Keluar'],
    ['Jeol is ready to accompany today\'s shift!', 'Jeol siap menemani shift hari ini!'],
    ['Store & Kitchen Not Opened Yet', 'Toko & Dapur Belum Dibuka'],
    ['Before taking ingredients and starting production, press the button below to open today\'s shift.', 'Sebelum mengambil bahan dan mulai memasak, tekan tombol di bawah untuk membuka shift hari ini.'],
    ['☀️ Open Store & Start Shift', '☀️ Buka Toko & Mulai Kerja'],

    // --- Kitchen Active Batches Queue & Stepper ---
    ['Running Batches Today', 'Batch Berjalan Hari Ini'],
    ['Select a cooked batch to record results, or add another batch to run in parallel.', 'Pilih batch yang sudah matang untuk catat hasil, atau tambah batch baru bersamaan.'],
    ['+ Cook Another Batch', '+ Masak Batch Lain'],
    ['Store Open', 'Toko Sudah Buka'],
    ['Stage 1: Select Menu & Ingredients', 'Tahap 1: Pilih Menu & Takaran'],
    ['Stage 1: Select Menu & Target', 'Tahap 1: Pilih Menu & Target'],
    ['Stage 2: Cooking in Progress', 'Tahap 2: Sedang Memasak'],
    ['Stage 3: Record Good & Rejected Output', 'Tahap 3: Catat Hasil & Gagal'],
    ['Stage 4: Store to Freezer & Outlet', 'Tahap 4: Simpan ke Freezer & Kedai'],
    ['1. Select Menu', '1. Pilih Menu'],
    ['2. Cooking', '2. Proses Masak'],
    ['3. Output QC', '3. Hasil Jadi'],
    ['4. Store Stock', '4. Simpan Stok'],
    ['✓ Record Output ➔', '✓ Catat Hasil ➔'],
    ['📦 Store Stock ➔', '📦 Simpan Stok ➔'],
    ['Cancel', 'Batal'],
    ['Cancel batch entered by mistake', 'Batalkan batch yang salah input'],

    // --- Kitchen Stage 1 ---
    ['What Are We Cooking Today?', 'Mau Masak Apa Hari Ini?'],
    ['Pick a menu, enter target output (Pcs), and check the ingredient weights.', 'Pilih menu, isi jumlah target (Pcs), dan cek takaran bahannya.'],
    ['Check Remaining Finished Stock Today (Freezer & Outlet)', 'Cek Sisa Stok Produk Jadi Hari Ini (Freezer & Kedai)'],
    ['Updated: Today', 'Diperbarui: Hari Ini'],
    ['MENU CATEGORY:', 'KATEGORI MENU:'],
    ['All Menus', 'Semua Menu'],
    ['Pempek Varieties', 'Aneka Pempek'],
    ['Batagor', 'Batagor'],
    ['Cuko & Others', 'Cuko & Lainnya'],
    ['Cuko & Broth', 'Cuko & Kuah'],
    ['SELECT A MENU:', 'PILIH SALAH SATU MENU:'],
    ['TARGET OUTPUT TO PRODUCE', 'TARGET HASIL YANG MAU DIBUAT'],
    ['Enter quantity (Pcs) or use quick preset buttons.', 'Ketik jumlah (Pcs) atau pakai tombol cepat.'],
    ['Quick Presets:', 'Pilihan Cepat:'],
    ['200 Pcs (Standard)', '200 Pcs (Standar)'],
    ['👉 Making', '👉 Membuat'],
    ['with target', 'dengan target'],
    ['INGREDIENTS TAKEN FROM WAREHOUSE / FREEZER:', 'BAHAN YANG DIAMBIL DARI GUDANG / FREEZER:'],
    ['✏️ Editable if actual kitchen scale differs', '✏️ Bisa diubah jika timbangan di dapur berbeda'],
    ['Weight:', 'Timbangan:'],
    ['✓ Take Ingredients & Start Cooking', '✓ Ambil Bahan & Mulai Masak'],
    ['🔒 Done Producing Today? Close Store & Sign Out', '🔒 Produksi Hari Ini Selesai? Tutup Toko & Keluar'],
    ['SAFE ✓', 'AMAN ✓'],
    ['OUT OF STOCK', 'KOSONG'],
    ['CRITICAL!', 'KRITIS!'],
    ['LOW STOCK', 'MENIPIS'],
    ['No active menu yet. Contact the Owner to add recipes.', 'Belum ada menu aktif. Hubungi Owner untuk menambah resep.'],
    ['No active menu yet. Owner can add recipes in the Owner portal.', 'Belum ada menu aktif. Owner dapat menambahkan resep di portal Owner.'],
    ['Close store and save final physical stock count', 'Tutup toko dan simpan hitungan stok akhir'],

    // --- Kitchen Stage 2 ---
    ['Cook New Batch', 'Masak Batch Baru'],
    ['Cooking Done & Record Output', 'Masak Selesai & Catat Hasil'],
    ['Store Stock', 'Simpan Stok'],
    ['All batches are saved even if the screen is closed or refreshed. Click Cooking Done for the next stage or Cook New Batch to cook another product in parallel.', 'Semua batch tersimpan meski layar tertutup atau ter-refresh. Klik Masak Selesai untuk tahap berikutnya atau Masak Batch Baru untuk memasak produk lain secara bersamaan.'],
    ['← + Cook New Batch', '← + Masak Batch Baru'],
    ['← Cooking List', '← Proses Masak'],
    ['STAGE 2 • COOKING IN PROGRESS', 'TAHAP 2 • SEDANG MEMASAK'],
    ['Running Batches', 'Batch Sedang Berjalan'],
    ['Click Record Output once cooked, or click Back to start another batch in parallel.', 'Klik Catat Hasil saat masakan matang, atau klik tombol Kembali untuk menambah batch baru.'],
    ['All batches stay safely saved even if you refresh or close the screen. Click "+ Cook New Batch" anytime to cook another menu in parallel.', 'Semua batch tersimpan aman meski layar tertutup atau ter-refresh. Klik "+ Masak Batch Baru" kapan saja untuk memasak produk lain bersamaan.'],
    ['✓ Cooking Done ➔ Record Output', '✓ Masak Selesai ➔ Catat Hasil'],
    ['Batch Started', 'Batch Mulai Dimasak'],
    ['← Back & Cook Another Batch', '← Kembali & Masak Batch Lain'],
    ['Cooking Now', 'Sedang Dimasak'],
    ['💡 Safe & Parallel Ready', '💡 Aman & Bisa Jalan Paralel'],
    ['This batch is safely saved in the active queue above. You can start other batches in parallel or record results once cooked.', 'Batch ini tersimpan aman di antrean atas. Anda bebas menambah batch produk lain secara bersamaan atau langsung mencatat hasil saat sudah matang.'],
    ['✓ Cooking Done ➔ Record Output', '✓ Masak Selesai ➔ Catat Hasil Jadi'],
    ['Cancel This Batch', 'Batalkan Batch Ini'],

    // --- Kitchen Stage 3 ---
    ['STAGE 3 •', 'TAHAP 3 •'],
    ['Record Cooking Output', 'Catat Hasil Masak'],
    ['← Batch Queue', '← Daftar Batch'],
    ['✓ Good / Sellable Output (Pcs)', '✓ Hasil Bagus / Siap Jual (Pcs)'],
    ['Initial target:', 'Target awal:'],
    ['✕ Failed / Rejected (Pcs)', '✕ Tidak Lolos / Gagal (Pcs)'],
    ['Enter', 'Isi'],
    ['if there are no damaged/rejected items', 'jika tidak ada produk rusak/gagal'],
    ['Production Yield Rate', 'Tingkat Keberhasilan Masak'],
    ['Normal target: minimum 90%', 'Target normal: minimal 90%'],
    ['100% (Good)', '100% (Bagus)'],
    ['0 Pcs variance', '0 Pcs selisih'],
    ['Reason for Reject / Shortfall (Optional):', 'Alasan Jika Ada yang Gagal / Berkurang (Opsional):'],
    ['Select causes so the Owner knows today\'s kitchen issues:', 'Pilih penyebab agar owner tahu kendala di dapur hari ini:'],
    ['Tofu Cracked from Supplier', 'Tahu Pecah dari Pabrik'],
    ['Dough Failed / Sticky', 'Adonan Gagal / Lengket'],
    ['Burnt / Damaged Shape', 'Gosong / Bentuk Rusak'],
    ['High Fish Moisture Content', 'Kadar Air Ikan Tinggi'],
    ['Dropped / Damaged', 'Terjatuh / Rusak'],
    ['Additional notes (optional)...', 'Catatan tambahan (opsional)...'],
    ['✓ Save Output & Allocate to Freezer / Outlet', '✓ Simpan Hasil & Bagi ke Freezer / Kedai'],

    // --- Kitchen Stage 4 ---
    ['STAGE 4 •', 'TAHAP 4 •'],
    ['Where to Store Finished Goods?', 'Simpan Produk Jadi ke Mana?'],
    ['Good Output:', 'Hasil Bagus:'],
    ['✎ Edit QC Output', '✎ Ubah Hasil QC'],
    ['❄️ Store in Buffer Freezer', '❄️ Simpan ke Freezer Cadangan'],
    ['Frozen stock for backup / out-of-town orders', 'Stok beku untuk cadangan / pesanan luar kota'],
    ['🥢 Send to Outlet', '🥢 Kirim ke Kedai'],
    ['Ready-to-sell stock at the outlet today', 'Stok siap jual di kedai hari ini'],
    ['Total Allocated:', 'Total Dibagi:'],
    ['(Matched ✓)', '(Cocok ✓)'],
    ['✓ Save Stock & Cook New Batch', '✓ Simpan Stok & Masak Batch Baru'],
    ['🔒 Save Stock & Close Store Today', '🔒 Simpan Stok & Tutup Toko Hari Ini'],
    ['💡 Once saved, stock updates immediately and is ready for the next batch.', '💡 Setelah disimpan, stok langsung bertambah dan siap untuk masak batch berikutnya.'],
    ['💡 Once saved, stock updates immediately and is ready for the next batch.', '💡 Setelah disimpan, stok langsung bertambah dan siap untuk batch berikutnya.'],
    ['Save this batch stock then close store for today', 'Simpan stok batch ini lalu tutup toko hari ini'],

    // --- Owner Sidebar & Top Header ---
    ['Executive Analytics Suite', 'Suite Analitik Eksekutif'],
    ['Close Menu', 'Tutup Menu'],
    ['Open Menu', 'Buka Menu'],
    ['Executive • Commercial & Finance', 'Eksekutif • Komersial & Keuangan'],
    ['Verifying Operational Status...', 'Memverifikasi Status Operasional...'],
    ['EXECUTIVE NAVIGATION', 'NAVIGASI EKSEKUTIF'],
    ['Executive Overview', 'Ringkasan Eksekutif'],
    ['Production Audit Log', 'Audit Log Produksi'],
    ['Inventory & Supply', 'Inventori & Suplai'],
    ['Toggle Inventory & Supply submenu', 'Buka atau tutup submenu Inventory & Supply'],
    ['Raw Material Stock', 'Stok Bahan Baku'],
    ['Finished Goods (SKU)', 'Produk Jadi (SKU)'],
    ['Stock Ledger & Movements', 'Stock Ledger & Mutasi'],
    ['Master BOM & COGS', 'Master BOM & COGS (HPP)'],
    ['Access & User Control', 'Kelola Akun & PIN'],
    ['COMMERCIAL & OPS ACTIONS', 'AKSI KOMERSIAL & OPERASIONAL'],
    ['Inbound Raw Material', 'Catat Bahan Masuk'],
    ['Sync Sales Randu POS', 'Sinkron Penjualan Randu POS'],
    ['Sample & Promo Allocation', 'Alokasi Sampel & Promo'],
    ['Sign Out / Switch Role', 'Keluar / Ganti Akun'],
    ['Real-time production performance, yield efficiency, COGS valuation & inventory control.', 'Analitik performa produksi, efisiensi yield, valuasi COGS & kontrol inventori real-time.'],
    ['Auto-sync every 15 seconds', 'Auto-sync setiap 15 detik'],
    ['Active Shift', 'Shift Aktif'],
    ['Shift Closed', 'Shift Ditutup'],
    ['Outlet Standby', 'Outlet Siaga'],

    // --- Owner Date Bar & Calendar ---
    ['Reporting Date', 'Tanggal Laporan'],
    ['Period:', 'Periode:'],
    ['7 Days', '7 Hari'],
    ['This Month', 'Bulan Ini'],
    ['to', 's/d'],
    ['Calendar', 'Kalender'],
    ['Start Date', 'Tanggal Mulai'],
    ['End Date', 'Tanggal Akhir'],
    ['Previous Month', 'Bulan Sebelumnya'],
    ['Next Month', 'Bulan Berikutnya'],
    ['Mon', 'Sen'],
    ['Tue', 'Sel'],
    ['Wed', 'Rab'],
    ['Thu', 'Kam'],
    ['Fri', 'Jum'],
    ['Sat', 'Sab'],
    ['Sun', 'Min'],
    ['Has production data', 'Ada data produksi'],
    ['Select range', 'Pilih rentang'],
    ['✓ Apply Range', '✓ Terapkan Rentang'],

    // --- Owner Overview Tab ---
    ['Active Outlet & Production Line', 'Operasional Outlet & Production Line Aktif'],
    ['Live Shift', 'Shift Berjalan'],
    ['Production Active', 'Produksi Aktif'],
    ['End-of-Day Reconciliation Report', 'Laporan Rekonsiliasi Tutup Shift'],
    ['✓ Reconciled (0 Variance)', '✓ Cocok (Selisih 0)'],
    ['Variance Detected', 'Ada Selisih'],
    ['Outlet Stock:', 'Stok Kedai:'],
    ['Buffer Freezer:', 'Freezer Cadangan:'],
    ['Physical Count:', 'Hitung Fisik:'],
    ['Stock Variance:', 'Selisih Stok:'],
    ['0 Pcs (Matched)', '0 Pcs (Cocok)'],
    ['Outlet & Kitchen Not Operating Yet', 'Outlet & Kitchen Belum Beroperasi'],
    ['Waiting for operations team to open today\'s shift to activate production & stock tracking.', 'Menunggu tim operasional membuka shift harian untuk mengaktifkan pencatatan produksi & stok.'],
    ['Production Volume', 'Volume Produksi'],
    ['No batch recorded yet', 'Belum ada realisasi batch'],
    ['Sellable Output (SKU)', 'Hasil Siap Jual (SKU)'],
    ['Finished goods passed QC', 'Produk jadi lolos QC'],
    ['Finished goods passed QC', 'Finished goods lolos QC'],
    ['Waiting for output', 'Menunggu realisasi'],
    ['Deviation & SLA Alert', 'Deviasi & Peringatan SLA'],
    ['On-target per standard', 'On-target sesuai standar'],
    ['Production Yield Performance (%)', 'Performa Yield Produksi (%)'],
    ['Dashed line marks minimum efficiency SLA benchmark (90%). Filter date ranges using the calendar above.', 'Benchmark garis putus-putus menandakan SLA efisiensi minimal (90%). Filter rentang tanggal melalui kalender di atas.'],
    ['⬇ Export Report CSV', '⬇ Ekspor Laporan CSV'],
    ['Optimal (≥90%)', 'Optimal (≥90%)'],
    ['Watchlist (80–89%)', 'Perlu Cek (80–89%)'],
    ['Critical Deviation (<80%)', 'Deviasi Kritis (<80%)'],
    ['Benchmark SLA 90%', 'Standar SLA 90%'],
    ['Action Center & Risk Monitoring', 'Pusat Tindakan & Pantauan Risiko'],
    ['Early detection of yield deviations, outlet out-of-stock risks, and stock opname variances. Log resolution via the "Resolve" button.', 'Deteksi dini deviasi yield, risiko out-of-stock outlet, dan varians stok opname. Catat resolusi pada tombol "Tindak".'],
    ['All', 'Semua'],
    ['Critical', 'Kritis'],
    ['Watchlist', 'Perlu Cek'],
    ['Resolved', 'Selesai'],
    ['Closed-Loop Inventory Ledger', 'Neraca Stok Harian (Closed-Loop)'],
    ['Live Daily Balance', 'Saldo Harian Live'],
    ['5-step reconciliation: Opening Stock + Inbound Production − POS Sell-Through − Promo/Sampling = Ending Book Balance.', 'Rekonsiliasi 5 tahap: Opening Stock + Inbound Production − POS Sell-Through − Promo/Sampling = Ending Book Balance.'],
    ['📥 Sync Sales Randu POS', '📥 Sinkron Penjualan Randu POS'],
    ['+ Sample / Promo Allocation', '+ Alokasi Sampel / Promo'],
    ['1. Opening Stock', '1. Stok Awal'],
    ['Previous shift carry-over', 'Sisa stok shift sebelumnya'],
    ['2. (+) Inbound Output', '2. (+) Masuk Produksi'],
    ['3. (-) Sell-Through POS', '3. (-) Terjual Kasir POS'],
    ['Randu POS sync', 'Sinkronisasi Randu POS'],
    ['4. (-) Promo & Sampling', '4. (-) Sampel & Promo'],
    ['Retail tester / B2B sampling', 'Tester kedai / sampel B2B'],
    ['5. (=) Ending Book Stock', '5. (=) Sisa Buku Akhir'],
    ['Running book balance', 'Saldo pembukuan berjalan'],
    ['Reconciliation Formula:', 'Rumus Rekonsiliasi:'],
    ['✓ Ledger Reconciled', '✓ Neraca Cocok'],
    ['✓ Ledger Reconciled (0 Variance)', '✓ Neraca Cocok (Selisih 0)'],
    ['Operational & Commercial Performance On-Track', 'Performa Operasional & Komersial Optimal'],
    ['No production records', 'Belum ada catatan produksi'],
    ['No production records in this range', 'Belum ada realisasi pada rentang ini'],
    ['On-target • Zero SLA breach', 'Sesuai target • 0 pelanggaran SLA'],
    ['100% sellable output passed QC', '100% produk siap jual lolos QC'],
    ['100% sellable output passed QC', '100% sellable output lolos QC'],
    ['Production Loss (Yield Loss COGS)', 'Kerugian Produksi (Yield Loss COGS)'],
    ['Zero yield loss today', 'Nol kerugian susut hari ini'],
    ['Zero yield loss today', 'Zero yield loss pada hari ini'],
    ['Commercial Sell-Through & Promo', 'Penjualan POS & Alokasi Promo'],
    ['✓ All Clear', '✓ Semua Aman'],
    ['All clear & under control', 'Semua aman & terkendali'],
    ['Production and stock are operating normally.', 'Produksi dan stok berjalan normal.'],
    ['Zero yield loss / reject in the selected period.', 'Tidak ada kerugian susut / reject pada periode yang dipilih.'],
    ['Zero yield loss / reject in the selected period.', 'Zero yield loss / reject pada periode yang dipilih.'],
    ['Closed at', 'Closing pukul'],
    ['Shift opened at', 'Shift dibuka pukul'],
    ['Your Account', 'Akun Anda'],
    ['Default PIN (Change Soon)', 'PIN Awal (Ganti Segera)'],
    ['Pareto Root-Cause Analysis (Yield Loss & Waste)', 'Analisis Pareto Penyebab Susut & Gagal'],
    ['Estimated margin loss valuation (based on COGS) grouped by main deviation causes.', 'Valuasi estimasi kehilangan margin (berbasis COGS/HPP) dikelompokkan berdasarkan faktor deviasi utama.'],
    ['SKU Performance & Stock Position Matrix', 'Matriks Performa & Posisi Stok SKU'],
    ['Yield efficiency comparison, COGS loss exposure, and Outlet vs Buffer Freezer stock distribution per SKU.', 'Perbandingan efisiensi yield, eksposur loss COGS, serta distribusi stok kanal Outlet & Buffer Freezer per SKU.'],
    ['Product SKU', 'SKU Produk'],
    ['Batch', 'Batch'],
    ['Yield Rate', 'Tingkat Yield'],
    ['Loss Valuation', 'Valuasi Rugi'],
    ['Book Balance', 'Saldo Buku'],
    ['Outlet Stock', 'Stok Kedai'],
    ['Buffer Freezer', 'Freezer Cadangan'],
    ['Health Status', 'Status Kesehatan'],

    // --- Owner Tab 2: Batches ---
    ['Production & Deviation Audit Log', 'Audit Log Produksi & Deviasi'],
    ['Audit trail of production PIC, BOM consumption, sellable output, waste/reject, and root-cause deviations.', 'Rekam jejak PIC produksi, konsumsi BOM, sellable output, waste/reject, dan root-cause deviasi.'],
    ['Export Report CSV', 'Ekspor Laporan CSV'],
    ['Batch ID', 'ID Batch'],
    ['Timestamp', 'Waktu'],
    ['PIC', 'PIC'],
    ['BOM Consumption', 'Konsumsi BOM'],
    ['Target', 'Target'],
    ['Sellable Output', 'Hasil Bagus'],
    ['Waste / Reject', 'Gagal / Susut'],
    ['Root Cause / Notes', 'Penyebab / Catatan'],
    ['SLA Status', 'Status SLA'],

    // --- Owner Tab 3: Inventory ---
    ['Raw Material Inventory', 'Inventori Bahan Baku'],
    ['Monitoring key raw material stock levels in Kitchen Cold Storage & Dry Warehouse.', 'Monitoring posisi stok bahan baku strategis pada Cold Storage Dapur & Dry Warehouse.'],
    ['+ Inbound Raw Material', '+ Catat Bahan Masuk'],
    ['Finished Goods Inventory (Ready-to-Sell SKU)', 'Stok Produk Jadi (SKU Siap Jual)'],
    ['Ready-to-sell SKU distribution across Buffer Freezer (Vacuum) and Outlet Display channels.', 'Distribusi SKU siap jual pada kanal Buffer Freezer (Vacuum) dan Outlet Display.'],
    ['Replenish to Outlet', 'Pindah ke Kedai'],
    ['Batch Stock Aging & Shelf-Life Control (FEFO/FIFO)', 'Kontrol Umur Batch & Kedaluwarsa (FEFO/FIFO)'],
    ['Prioritize batch release by earliest shelf-life to minimize expiration waste.', 'Prioritas pelepasan batch berdasarkan shelf-life terdekat untuk meminimalkan risiko waste kedaluwarsa.'],
    ['All SKUs', 'Semua SKU'],
    ['Near-Expiry', 'Mendekati Expired'],
    ['Outlet', 'Kedai'],
    ['Shelf-Life Indicator:', 'Indikator Masa Simpan:'],
    ['Optimal (> 14 days)', 'Optimal (> 14 hari)'],
    ['Near-Expiry (8–14 days)', 'Mendekati Expired (8–14 hari)'],
    ['Critical / Expired (≤ 7 days)', 'Kritis / Kedaluwarsa (≤ 7 hari)'],
    ['SKU & Batch ID', 'SKU & ID Batch'],
    ['Production ➔ Expiry Date', 'Produksi ➔ Kedaluwarsa'],
    ['Remaining Stock (Channel)', 'Sisa Stok (Lokasi)'],
    ['Shelf-Life Status', 'Status Masa Simpan'],
    ['Closed-Loop Stock Ledger per SKU', 'Neraca Arus Stok per SKU'],
    ['Daily stock flow audit from Opening Stock, Inbound Output, POS Sell-Through, to Ending Book Balance.', 'Audit aliran stok harian dari Opening Stock, Inbound Output, POS Sell-Through, hingga Ending Book Balance.'],
    ['Period: Today', 'Periode: Hari Ini'],
    ['1. Opening', '1. Awal'],
    ['2. (+) Inbound', '2. (+) Masuk'],
    ['3. (-) Sell-Through', '3. (-) Terjual'],
    ['4. (-) Promo/Sample', '4. (-) Sampel/Promo'],
    ['5. (=) Ending Book', '5. (=) Sisa Buku'],
    ['Audit Status', 'Status Audit'],
    ['Supply Chain Mutation & Transfer Log', 'Riwayat Mutasi & Transfer Stok'],
    ['Audit log of vendor raw material receipts and inter-location stock replenishment.', 'Audit log penerimaan bahan baku dari vendor serta replenishment stok antar lokasi.'],
    ['Log ID', 'ID Log'],
    ['Transaction Type', 'Jenis Transaksi'],
    ['Item / SKU', 'Barang / SKU'],
    ['Qty', 'Jumlah'],
    ['Storage / Route', 'Lokasi / Rute'],
    ['Vendor / PIC', 'Supplier / PIC'],
    ['Remarks', 'Catatan'],

    // --- Owner Tab 4: BOM ---
    ['Master Bill of Materials (BOM) & Unit COGS', 'Master Bill of Materials (BOM) & Unit COGS (HPP)'],
    ['Standardize recipe formulations, unit COGS structure, and gross margin control per SKU.', 'Standarisasi formulasi resep, struktur biaya COGS per unit, dan kontrol gross margin per SKU.'],
    ['➕ Register New SKU', '➕ Tambah Resep Baru'],

    // --- Owner Tab 5: Accounts & Trusted Devices ---
    ['Register New Account & Auto-Generate PIN', 'Daftarkan Akun Baru & Buat PIN Otomatis'],
    ['Each person gets their own PIN. If staff leaves, delete their account to immediately revoke the old PIN.', 'Setiap orang punya PIN sendiri. Jika staf berhenti, hapus akunnya agar PIN lama langsung tidak berlaku.'],
    ['User Name', 'Nama Pengguna'],
    ['Example: Sari (Kitchen)', 'Contoh: Sari (Dapur)'],
    ['Role / Access Level', 'Peran / Hak Akses'],
    ['👨‍🍳 Kitchen Staff', '👨‍🍳 Karyawan Dapur'],
    ['👑 Owner / Finance', '👑 Owner / Finance'],
    ['+ Register & Generate PIN', '+ Daftarkan & Buat PIN'],
    ['Login PIN for', 'PIN Login untuk'],
    ['Save or share this with the user. You can also view it again via the View PIN button.', 'Catat atau bagikan ke orang yang bersangkutan. Anda juga bisa memeriksanya lagi lewat tombol Lihat PIN.'],
    ['Copy', 'Salin'],
    ['Registered Accounts', 'Daftar Akun Terdaftar'],
    ['You can view saved PINs, generate a new PIN if forgotten, or remove inactive accounts.', 'Anda bisa melihat PIN yang tersimpan, membuatkan PIN baru jika lupa, atau menghapus akun yang tidak aktif.'],
    ['Device Sign-In Email & Password', 'Email & Password Masuk Perangkat'],
    ['Used when opening the app on a new phone/laptop & for account recovery if password is forgotten.', 'Dipakai saat membuka website di HP/laptop baru & pemulihan akun jika lupa password.'],
    ['Default Password (Change Soon)', 'Password Awal (Segera Ganti)'],
    ['Custom Password Active', 'Password Khusus Aktif'],
    ['Recovery Code: Not Created Yet', 'Kode Pemulihan: Belum Dibuat'],
    ['Recovery Code: Active', 'Kode Pemulihan: Aktif'],
    ['Change Email & Password', 'Ubah Email & Password'],
    ['Trusted Devices (Active 30 Days)', 'Perangkat Terpercaya (Aktif 30 Hari)'],
    ['Kitchen phones or tablets allowed to use quick PIN sign-in. Revoke access if lost or staff leaves.', 'HP atau tablet dapur yang diizinkan memakai PIN langsung. Putuskan akses jika HP hilang/staf berhenti.'],
    ['View PIN', 'Lihat PIN'],
    ['Hide PIN', 'Sembunyikan'],
    ['New PIN', 'Buat PIN Baru'],
    ['Delete', 'Hapus'],
    ['Revoke Access', 'Putuskan Akses'],
    ['This Device', 'Perangkat Ini'],

    // --- Modals ---
    ['Anomaly', 'Anomali'],
    ['What action was taken?', 'Apa yang sudah dilakukan?'],
    ['Example: complained to tofu supplier, switching vendor tomorrow', 'Contoh: sudah komplain ke supplier tahu, ganti pemasok mulai besok'],
    ['✓ Save Action', '✓ Simpan Tindakan'],
    ['Close', 'Tutup'],
    ['Record Raw Material Receipt', 'Catat Penerimaan Bahan Baku'],
    ['Official inbound stock entry from supplier into freezer/warehouse.', 'Input resmi barang masuk dari supplier ke freezer/gudang.'],
    ['Select Raw Material:', 'Pilih Bahan Baku:'],
    ['Inbound Qty (', 'Jumlah Masuk ('],
    ['Destination Location:', 'Tujuan Lokasi:'],
    ['Supplier / Vendor Name:', 'Nama Supplier / Mitra Pengirim:'],
    ['Notes / Delivery Order No. (Optional):', 'Catatan / No. Surat Jalan (Opsional):'],
    ['Example: 20', 'Contoh: 20'],
    ['Example: Fish Supplier / Subur Store', 'Contoh: Supplier Ikan Muara Baru / Toko Subur'],
    ['Example: DO-2026/11/98 - Fresh frozen fish Grade A+', 'Contoh: SJ-2026/11/98 - Ikan beku kondisi segar A+'],
    ['✓ Save Material Receipt', '✓ Simpan Penerimaan Bahan'],
    ['Transfer Products to Outlet', 'Transfer Produk ke Kedai'],
    ['Move finished goods from Buffer Freezer to Ready-to-Serve Outlet.', 'Pindahkan dari Freezer Cadangan ke Kedai Siap Saji.'],
    ['Select Finished Product:', 'Pilih Produk Jadi:'],
    ['Quantity (Pcs) to Transfer:', 'Jumlah Pcs yang Dipindahkan:'],
    ['Stock Transfer Route:', 'Rute Perpindahan Stok:'],
    ['📦 Finished Goods Freezer', '📦 Freezer Produk Jadi'],
    ['🥢 Outlet Transit Stock (Ready to Serve)', '🥢 Stok Transit Kedai (Siap Saji)'],
    ['Purpose / Notes:', 'Keperluan / Catatan:'],
    ['Example: Lunch order preparation', 'Contoh: Persiapan pesanan jam makan siang'],
    ['✓ Confirm Transfer', '✓ Konfirmasi Transfer'],
    ['Record Sample / Tester Outflow', 'Catat Pengeluaran Sampel / Tester'],
    ['Select Product:', 'Pilih Produk:'],
    ['Quantity (Pcs):', 'Jumlah (Pcs):'],
    ['Purpose:', 'Keperluan:'],
    ['Outlet Customer Tester', 'Tester Pelanggan Kedai'],
    ['Customer / B2B Sample', 'Sampel Pelanggan / B2B'],
    ['Staff Consumption', 'Konsumsi Staf'],
    ['Recipe Trial', 'Uji Coba Resep'],
    ['Save', 'Simpan'],
    ['Upload POS Sales (CSV)', 'Upload Penjualan Kasir (CSV)'],
    ['Upload Randu POS export CSV so outlet stock decreases automatically.', 'Masukkan berkas CSV ekspor kasir Randu agar stok kedai berkurang otomatis.'],
    ['Click Here to Choose CSV File from Laptop / Phone', 'Klik di Sini untuk Pilih Berkas CSV dari Laptop / HP'],
    ['Column format: Menu Name, Quantity Sold, Total Price (Rp)', 'Format kolom: Nama Menu, Jumlah Terjual, Total Harga (Rp)'],
    ['Change File', 'Ganti Berkas'],
    ['Sales Preview:', 'Pratinjau Penjualan:'],
    ['No file selected yet', 'Belum ada file dipilih'],
    ['Select a sales CSV file above to see the breakdown.', 'Pilih berkas CSV penjualan di atas untuk melihat rinciannya.'],
    ['Total Sold:', 'Total Terjual:'],
    ['✓ Save Sales & Deduct Stock', '✓ Simpan Penjualan & Kurangi Stok'],
    ['Confirm Close Store Today', 'Konfirmasi Tutup Toko Hari Ini'],
    ['Make sure all cooking batches are saved. After closing, your account signs out automatically.', 'Pastikan seluruh masakan sudah disimpan. Setelah ditutup, akun Anda otomatis keluar.'],
    ['Today\'s Summary (', 'Ringkasan Hari Ini ('],
    ['Total Cooked:', 'Total Masak:'],
    ['Total Outflow:', 'Total Keluar:'],
    ['Expected Book Stock Remaining:', 'Perkiraan Sisa Stok di Catatan:'],
    ['Enter Physical Remaining Stock at Closing:', 'Isi Jumlah Sisa Fisik Saat Tutup Toko:'],
    ['Remaining at Outlet (Pcs):', 'Sisa di Kedai (Pcs):'],
    ['Remaining in Freezer (Pcs):', 'Sisa di Freezer (Pcs):'],
    ['Total Physical Count: 0 Pcs', 'Total Hitung Fisik: 0 Pcs'],
    ['✓ Matched (0 Variance)', '✓ Cocok (0 Selisih)'],
    ['✓ Matched (0 Variance)', '✓ Cocok (Selisih 0 Pcs)'],
    ['Waiting for Sales Import', 'Menunggu Import Penjualan'],
    ['Shift Notes (Optional):', 'Catatan Shift (Opsional):'],
    ['Example: Production complete, kitchen clean and safe', 'Contoh: Produksi selesai, kondisi dapur aman'],
    ['🔒 Yes, Close Store & Sign Out', '🔒 Ya, Tutup Toko & Keluar'],
    ['Confirm Action', 'Konfirmasi Tindakan'],
    ['Are you sure?', 'Apakah Anda yakin?'],
    ['Yes, Continue', 'Ya, Lanjutkan'],
    ['Manage Master Recipe & BOM', 'Kelola Master Resep & BOM'],
    ['Configure ingredient composition, purchase costs, and automatic COGS per pcs.', 'Atur komposisi bahan, harga beli, dan kalkulasi HPP otomatis per pcs.'],
    ['Product / Menu Name', 'Nama Produk / Menu'],
    ['Example: Batagor Super', 'Contoh: Batagor Super'],
    ['Category', 'Kategori'],
    ['Others', 'Lainnya'],
    ['Output per 1 Batch', 'Output per 1 Batch'],
    ['Selling Price per Pcs (Rp)', 'Harga Jual per Pcs (Rp)'],
    ['Shelf Life (Days)', 'Masa Simpan (Hari)'],
    ['🌾 Raw Material Composition (BOM per 1 Batch)', '🌾 Komposisi Bahan Baku (BOM per 1 Batch)'],
    ['+ Add Ingredient', '+ Tambah Bahan'],
    ['Raw Material Name', 'Nama Bahan Mentah'],
    ['Qty Amount', 'Takaran Qty'],
    ['Unit', 'Satuan'],
    ['Unit Cost (@Rp)', 'Harga Beli (@Rp)'],
    ['Auto COGS & Cost Calculation:', 'Kalkulasi Otomatis HPP & Biaya Modal:'],
    ['Total Material Cost:', 'Total Modal Bahan:'],
    ['Selling Price per Pcs:', 'Harga Jual per Pcs:'],
    ['Estimated Profit Margin:', 'Estimasi Margin Laba:'],
    ['💾 Save Recipe & Update COGS', '💾 Simpan Resep & Perbarui HPP'],
    ['Update Owner login credentials for new devices.', 'Perbarui akses masuk Owner untuk perangkat baru.'],
    ['Save This Recovery Code (Backup Key)!', 'Simpan Kode Pemulihan (Kunci Serep) Ini!'],
    ['Code is shown', 'Kode hanya ditampilkan'],
    ['one time only', 'sekali ini saja'],
    ['. Store it safely on your phone/vault to reset if you ever forget your password.', '. Simpan di catatan pribadi HP/brankas untuk reset jika suatu saat lupa password.'],
    ['Copy Code', 'Salin Kode'],
    ['I Have Saved It, Close', 'Saya Sudah Simpan, Tutup'],
    ['Login Email / Username', 'Email / Username Masuk'],
    ['Current Password', 'Password Saat Ini'],
    ['Enter current password', 'Masukkan password lama'],
    ['New Password (min. 6 chars)', 'Password Baru (min. 6 huruf)'],
    ['Leave blank to keep current password', 'Kosongkan jika tidak ganti password'],
    ['Disconnect all other trusted devices', 'Putuskan semua perangkat terpercaya lainnya'],
    ['Leave unchecked so kitchen phones/tablets stay connected during shifts.', 'Biarkan tidak dicentang agar HP/tablet dapur tetap terhubung saat shift.'],
    ['Save Changes', 'Simpan Perubahan'],
    ['Emergency backup key if you forget your password:', 'Kunci serep darurat jika lupa password:'],
    ['🔑 Regenerate Recovery Code', '🔑 Buat Ulang Kode Pemulihan'],
    ['Reset Owner Password', 'Reset Password Owner'],
    ['Use your saved Recovery Code (Backup Key).', 'Gunakan Kode Pemulihan (Kunci Serep) yang Anda simpan.'],
    ['Owner Email / Username', 'Email / Username Owner'],
    ['Example: owner@jeolfood.id', 'Contoh: owner@jeolfood.id'],
    ['Recovery Code (Backup Key)', 'Kode Pemulihan (Kunci Serep)'],
    ['New Password (min. 6 characters)', 'Password Baru (min. 6 karakter)'],
    ['Create a new password', 'Buat password baru'],
    ['Check only if a previous phone/laptop was lost or compromised.', 'Centang hanya jika HP/laptop sebelumnya hilang atau tidak aman.'],
    ['Reset Password', 'Reset Password'],
    ['✓ Password Reset Successful!', '✓ Password Berhasil Direset!'],
    ['Your previous recovery code has expired. Save your', 'Kode pemulihan lama sudah tidak berlaku. Simpan'],
    ['NEW Recovery Code', 'Kode Pemulihan BARU'],
    ['before continuing:', 'sebelum melanjutkan:'],
    ['Continue to Sign In', 'Lanjut Masuk'],
    ['Forgot Owner PIN', 'Lupa PIN Owner'],
    ['Verify Owner Email & Password to create a new PIN.', 'Verifikasi Email & Password Owner untuk membuat PIN baru.'],
    ['Owner Password', 'Password Owner'],
    ['Enter your Owner password', 'Masukkan password Owner Anda'],
    ['New 4-Digit PIN', 'PIN Baru 4 Digit'],
    ['(Optional)', '(Opsional)'],
    ['Example: 2580 (leave blank for auto)', 'Contoh: 2580 (kosongkan untuk otomatis)'],
    ['Enter 4 custom digits (avoid 1234/8888/repeated digits), or leave blank to generate automatically.', 'Masukkan 4 angka pilihan (hindari 1234/8888/angka kembar), atau kosongkan agar dibuat otomatis.'],
    ['Generate New PIN', 'Buat PIN Baru'],
    ['✓ New Owner PIN Ready!', '✓ PIN Owner Baru Siap!'],
    ['Your previous PIN has been deactivated. You can also view this PIN anytime under', 'PIN lama sudah dinonaktifkan. Anda juga bisa melihat PIN ini kapan saja di menu'],
    ['Copy PIN', 'Salin PIN'],
    ['Use PIN & Sign In →', 'Pakai PIN & Masuk →'],

    // --- Common Toasts, Confirmations & Server Error Messages ---
    ['Session Expired', 'Sesi Berakhir'],
    ['Please sign in again using your PIN.', 'Silakan masuk kembali menggunakan PIN Anda.'],
    ['Password Reset', 'Password Direset'],
    ['Please sign in using your new password.', 'Silakan masuk menggunakan password baru Anda.'],
    ['Owner PIN Reset', 'PIN Owner Direset'],
    ['Device Locked', 'Perangkat Dikunci'],
    ['Quick PIN access on this device has been locked.', 'Akses PIN cepat di perangkat ini telah dikunci.'],
    ['Default Password Active', 'Password Awal Aktif'],
    ['For public deployment security, change the default Email / Password under Access & User Control.', 'Demi keamanan deploy publik, segera ganti Email / Password awal di menu Kelola Akun & PIN.'],
    ['Account Security', 'Keamanan Akun'],
    ['Owner is still using the default PIN. Create a personal account or change the PIN under Access & User Control.', 'Owner masih memakai PIN awal. Disarankan membuat akun pribadi / ganti PIN di menu Kelola Akun & PIN.'],
    ['Store & Kitchen Opened', 'Toko & Dapur Dibuka'],
    ['Connection Failed', 'Gagal Terhubung'],
    ['Connection Failed', 'Koneksi Gagal'],
    ['Could not reach server while opening store.', 'Tidak dapat menghubungi server saat membuka toko.'],
    ['Store Not Opened Yet', 'Toko Belum Dibuka'],
    ['Please press the Open Store button first.', 'Silakan tekan tombol Buka Toko terlebih dahulu.'],
    ['Batch Added to Cooking Queue', 'Batch Masuk Antrean Masak'],
    ['Could not connect to server to start cooking.', 'Tidak dapat menghubungi server untuk memulai masak.'],
    ['Cancel Active Batch?', 'Batalkan Batch Aktif?'],
    ['Yes, Cancel Batch', 'Ya, Batalkan Batch'],
    ['Batch Cancelled', 'Batch Dibatalkan'],
    ['Could not connect to server to cancel batch.', 'Tidak dapat menghubungi server untuk membatalkan batch.'],
    ['No Active Batch', 'Tidak Ada Batch Aktif'],
    ['Select or start a batch first.', 'Pilih atau mulai batch terlebih dahulu.'],
    ['Batch Not Found', 'Batch Tidak Ditemukan'],
    ['Please select a batch from the queue first.', 'Silakan pilih batch dari antrean terlebih dahulu.'],
    ['Output Not Filled', 'Hasil Belum Diisi'],
    ['Enter good output quantity or rejected quantity.', 'Masukkan jumlah hasil bagus atau jumlah produk gagal.'],
    ['Could not connect to server.', 'Tidak dapat terhubung ke server.'],
    ['Could not connect to server.', 'Tidak dapat menghubungi server.'],
    ['Select the batch to save first.', 'Pilih batch yang akan disimpan terlebih dahulu.'],
    ['Allocation Mismatch', 'Jumlah Belum Cocok'],
    ['Could not save stock to server.', 'Tidak dapat menyimpan stok ke server.'],
    ['Batch Saved', 'Batch Selesai Disimpan'],
    ['Batch Saved', 'Batch Tersimpan'],
    ['Freezer & Outlet stock increased. Ready for the next batch.', 'Stok Freezer & Kedai bertambah. Siap untuk batch berikutnya.'],
    ['Cooking Not Finished', 'Masak Belum Selesai'],
    ['Close Shift & Sign Out?', 'Tutup Shift & Keluar?'],
    ['Yes, Close Store', 'Ya, Tutup Toko'],
    ['Shift Closed', 'Shift Ditutup'],
    ['Final count saved. Redirecting to PIN screen...', 'Data hitungan akhir tersimpan. Mengarahkan ke layar PIN...'],
    ['Could not reach server while closing store.', 'Tidak dapat menghubungi server saat menutup toko.'],
    ['Failed to Read File', 'Gagal Membaca Berkas'],
    ['CSV file could not be read by the browser.', 'File CSV tidak dapat dibaca oleh browser.'],
    ['Empty File', 'Berkas Kosong'],
    ['CSV file does not contain sales data.', 'Berkas CSV tidak berisi data penjualan.'],
    ['CSV File Loaded', 'Berkas CSV Terbaca'],
    ['Unrecognized CSV Format', 'Format CSV Tidak Dikenali'],
    ['Ensure columns contain at least: Menu Name, Qty Sold.', 'Pastikan kolom minimal berisi: Nama Menu, Jumlah Terjual.'],
    ['No CSV File Selected', 'Belum Ada Berkas CSV'],
    ['Select a POS sales CSV file first.', 'Pilih berkas CSV penjualan kasir terlebih dahulu.'],
    ['Sales Saved', 'Penjualan Disimpan'],
    ['Incomplete Data', 'Data Belum Lengkap'],
    ['Select a product and enter at least 1 Pcs.', 'Pilih produk dan masukkan jumlah minimal 1 Pcs.'],
    ['Outflow Recorded', 'Pengeluaran Dicatat'],
    ['Quantity Missing', 'Jumlah Belum Diisi'],
    ['Enter a valid inbound material quantity.', 'Masukkan jumlah bahan masuk yang valid.'],
    ['Invalid Quantity', 'Jumlah Belum Valid'],
    ['Enter the number of Pcs to transfer.', 'Masukkan jumlah Pcs yang ingin dipindahkan.'],
    ['Menu Name Empty', 'Nama Menu Kosong'],
    ['Please enter the menu name first.', 'Silakan masukkan nama menu terlebih dahulu.'],
    ['Ingredients Empty', 'Bahan Belum Diisi'],
    ['Add at least 1 raw material for this recipe.', 'Tambahkan minimal 1 bahan baku untuk resep ini.'],
    ['Recipe Saved', 'Resep Disimpan'],
    ['Cannot Delete', 'Tidak Bisa Dihapus'],
    ['At least 1 recipe menu must remain.', 'Minimal harus tersisa 1 menu pada daftar resep.'],
    ['Recipe Deleted', 'Resep Dihapus'],
    ['PIN Not Saved Yet', 'PIN Belum Tersimpan'],
    ['Click "New PIN" once so the PIN can be viewed anytime.', 'Klik \'Buat PIN Baru\' sekali agar PIN bisa dilihat kapan saja.'],
    ['Name Too Short', 'Nama Terlalu Pendek'],
    ['Enter a name with at least 2 characters.', 'Masukkan nama minimal 2 huruf.'],
    ['Account & PIN Created', 'Akun & PIN Dibuat'],
    ['New PIN Created', 'PIN Baru Dibuat'],
    ['Account Deleted', 'Akun Dihapus'],
    ['Credentials & Recovery Code Saved', 'Kredensial & Kode Pemulihan Disimpan'],
    ['Save the displayed recovery code before closing.', 'Catat kode pemulihan yang muncul sebelum menutup jendela.'],
    ['Recovery Code Generated', 'Kode Pemulihan Dibuat'],
    ['Save this new recovery code before closing.', 'Simpan kode pemulihan baru ini sebelum menutup.'],
    ['Analytics Period Updated', 'Periode Analitik Diperbarui'],
    ['Could not save note to server.', 'Tidak dapat menyimpan catatan ke server.'],
    ['Note Required', 'Catatan Wajib Diisi'],
    ['Briefly write the action taken.', 'Tulis singkat tindakan yang sudah dilakukan.'],
    ['Active batch not found or already completed.', 'Batch aktif tidak ditemukan atau sudah selesai diproses.'],
    ['No active cooking process is running.', 'Tidak ada proses masak aktif yang sedang berjalan.'],
    ['Please select the active batch to process first.', 'Pilih batch aktif yang ingin diproses terlebih dahulu.'],
    ['Email / username and password are required.', 'Email / username dan password wajib diisi.'],
    ['Invalid email / username or password.', 'Email / username atau password salah.'],
    ['Invalid device ID.', 'ID perangkat tidak valid.'],
    ['Device not found.', 'Perangkat tidak ditemukan.'],
    ['Device access revoked.', 'Akses perangkat berhasil diputuskan.'],
    ['Owner account not found.', 'Akun Owner tidak ditemukan.'],
    ['Current password is incorrect.', 'Password saat ini salah.'],
    ['Login email / username must be at least 3 characters without spaces.', 'Email / username masuk minimal 3 karakter tanpa spasi.'],
    ['That email / username is already used by another account.', 'Email / username tersebut sudah dipakai akun lain.'],
    ['New password must be at least 6 characters.', 'Password baru minimal 6 karakter.'],
    ['Use a password other than the default password.', 'Gunakan password selain password bawaan.'],
    ['New password is required (minimum 6 characters).', 'Password baru wajib diisi minimal 6 karakter.'],
    ['Enter current password first to regenerate recovery code.', 'Masukkan password saat ini terlebih dahulu untuk membuat ulang kode pemulihan.'],
    ['New recovery code generated. The old code is now invalid.', 'Kode pemulihan baru berhasil dibuat. Kode lama sudah tidak berlaku.'],
    ['Email / username, recovery code, and new password are required.', 'Email / username, kode pemulihan, dan password baru wajib diisi.'],
    ['Email / username or recovery code does not match.', 'Email / username atau kode pemulihan tidak cocok (atau kode pemulihan belum pernah dibuat).'],
    ['Password reset successfully. Save your new recovery code now.', 'Password berhasil direset. Simpan kode pemulihan baru Anda sekarang.'],
    ['Owner email / username and password are required.', 'Email / username dan password Owner wajib diisi.'],
    ['New PIN must be exactly 4 digits.', 'PIN baru harus berupa tepat 4 digit angka.'],
    ['Use a 4-digit combination that is not easy to guess (avoid 1234, 8888, or repeated digits).', 'Gunakan kombinasi 4 angka yang tidak mudah ditebak (hindari 1234, 8888, atau angka kembar).'],
    ['Incorrect Owner email / username or password.', 'Email / username atau password Owner salah.'],
    ['That PIN is already used by another account. Choose another 4 digits or leave blank.', 'PIN tersebut sudah dipakai akun lain. Pilih 4 angka lain atau kosongkan untuk PIN acak otomatis.'],
    ['New Owner PIN created.', 'PIN Owner baru berhasil dibuat.'],
    ['No Staff account exists yet. Owner must sign in first to create a PIN in Access & User Control.', 'Belum ada akun Karyawan. Owner harus masuk dahulu untuk membuatkan PIN di menu Kelola Akun & PIN.'],
    ['PIN must be 4 digits.', 'PIN harus berupa 4 digit angka.'],
    ['Incorrect PIN or not registered for this account.', 'PIN salah atau tidak terdaftar untuk akun ini.'],
    ['This device is not authorized yet. Please sign in with Email & Password first.', 'Perangkat ini belum diaktifkan. Silakan masuk menggunakan Email & Password terlebih dahulu.'],
    ['Store is not open yet. Please open the store first.', 'Toko belum dibuka. Silakan buka toko terlebih dahulu.'],
    ['Product not found.', 'Produk tidak ditemukan.'],
    ['Cannot delete the account you are currently using.', 'Tidak bisa menghapus akun yang sedang Anda pakai.'],
    ['At least 1 Owner account must remain.', 'Minimal harus tersisa 1 akun Owner.'],
    ['PIN Copied', 'PIN Disalin'],
    ['New Owner PIN copied to clipboard.', 'PIN Owner baru disalin ke clipboard.'],
    ['Failed to Start Cooking', 'Gagal Mulai Masak'],
    ['Failed to Open Store', 'Gagal Membuka Toko'],
    ['Failed to Close Store', 'Gagal Menutup Toko'],
    ['Failed to Save Output', 'Gagal Menyimpan Hasil'],
    ['Failed to Save Stock', 'Gagal Menyimpan Stok'],
    ['Failed to Cancel Batch', 'Gagal Membatalkan Batch'],
    ['Resolve', 'Tindak'],
    ['Actioned ✓', 'Ditindak ✓'],
    ['Audit batch', 'Audit batch'],
    ['Check ledger', 'Cek ledger'],
    ['Check SKU', 'Cek SKU'],
    ['No active anomalies detected in this period.', 'Tidak ada anomali aktif pada periode ini.'],
    ['No production batches in this period yet.', 'Belum ada batch produksi pada periode ini.'],
    ['No stock movement logs yet.', 'Belum ada riwayat mutasi barang.'],
    ['Loading warehouse stock...', 'Memuat stok gudang...'],
    ['Not tracked in warehouse', 'Belum terdaftar di gudang'],
    ['Insufficient Raw Material in System', 'Stok Bahan Baku di Sistem Kurang'],
    ['Continue Cooking Anyway', 'Tetap Lanjut Masak'],
    ['Shortage', 'Bahan Kurang'],
    ['PRIMARY INGREDIENT WEIGHT TO COOK', 'BERAT BAHAN UTAMA YANG DIMASAK'],
    ['Primary', 'Bahan Utama'],
    ['👉 Cooking', '👉 Memasak'],
    ['from', 'dari'],
    ['Estimated output:', 'Estimasi hasil:'],
    ['Primary Weight Required', 'Berat Bahan Utama Belum Diisi'],
    ['Please enter a primary ingredient weight greater than 0 first.', 'Masukkan berat bahan utama lebih dari 0 terlebih dahulu.'],
    ['💡 The first ingredient row automatically serves as the primary weight anchor & auto-scaling basis on the Staff screen.', '💡 Bahan pada baris pertama otomatis menjadi acuan berat bahan utama & auto-scaling di layar Staff.'],
    ['🧩 Multi-Variant Mode (1 Dough)', '🧩 Mode Multi-Varian (1 Adonan)'],
    ['Estimated dough total:', 'Estimasi total adonan:'],
    ['+ Add Variant from This Dough', '+ Tambah Varian dari Adonan Ini'],
    ['Primary Variant', 'Varian Utama'],
    ['Same Category', 'Kategori Sama'],
    ['Other Menus', 'Menu Lainnya'],
    ['✓ Good (Pcs)', '✓ Bagus (Pcs)'],
    ['✕ Failed (Pcs)', '✕ Gagal (Pcs)'],
    ['All Menus Added', 'Semua Menu Sudah Ditambahkan'],
    ['No other menu variants remain to add.', 'Tidak ada varian menu lain yang tersisa untuk ditambahkan.'],
    ['❄️ Reserve Freezer', '❄️ Freezer Cadangan'],
    ['Frozen reserve stock', 'Stok beku cadangan'],
    ['Ready to sell today', 'Siap jual hari ini'],
    ['Variant Total:', 'Total Varian:'],
    ['All Variants Total:', 'Total Semua Varian:'],
    ['Upload Daily Randu POS Sales (CSV)', 'Upload Penjualan Harian Randu (CSV)'],
    ['Upload daily Randu POS CSV exports to automatically sync outlet stock & daily ledger.', 'Masukkan ekspor CSV harian kasir Randu agar stok kedai & neraca harian langsung sinkron.'],
    ['Click Here to Choose Daily Randu CSV File from Laptop / Phone', 'Klik di Sini untuk Pilih Berkas CSV Harian Randu dari Laptop / HP'],
    ['Auto-reads Randu Sales Analysis Reports or simple CSV (Name, Qty, Revenue)', 'Otomatis membaca Laporan Analisis Penjualan Randu atau CSV sederhana (Nama, Qty, Omzet)'],
    ['Daily Sales Preview:', 'Pratinjau Penjualan Harian:'],
    ['Total Kitchen Stock Deduction:', 'Total Potong Stok Dapur:'],
    ['Not in Master Recipes', 'Belum di Master Resep'],
    ['Export Date', 'Tanggal Ekspor'],
    ['Transactions', 'Transaksi']
  ];

  // Bidirectional parameterized patterns [idRegex, toEnReplacer, enRegex, toIdReplacer]
  const PATTERN_RULES = [
    [
      /^Staf:\s*(.+)$/i, (_, name) => `Staff: ${name}`,
      /^Staff:\s*(.+)$/i, (_, name) => `Staf: ${name}`
    ],
    [
      /^Toko Dibuka \((.+)\)$/, (_, t) => `Store Open (${t})`,
      /^Store Open \((.+)\)$/, (_, t) => `Toko Dibuka (${t})`
    ],
    [
      /^Shift Aktif \((.+)\)( • (\d+) Batch)?$/, (_, t, _b, n) => `Active Shift (${t})${n ? ` • ${n} Batch${Number(n) > 1 ? 'es' : ''}` : ''}`,
      /^Active Shift \((.+)\)( • (\d+) Batch(?:es)?)?$/, (_, t, _b, n) => `Shift Aktif (${t})${n ? ` • ${n} Batch` : ''}`
    ],
    [
      /^Shift Ditutup \((.+)\)$/, (_, t) => `Shift Closed (${t})`,
      /^Shift Closed \((.+)\)$/, (_, t) => `Shift Ditutup (${t})`
    ],
    [
      /^(\d+) Batch Aktif$/, (_, n) => `${n} Active Batch${Number(n) === 1 ? '' : 'es'}`,
      /^(\d+) Active Batch(?:es)?$/, (_, n) => `${n} Batch Aktif`
    ],
    [
      /^🔥 Sedang Dimasak \((\d+)\)$/, (_, n) => `🔥 Cooking (${n})`,
      /^🔥 Cooking \((\d+)\)$/, (_, n) => `🔥 Sedang Dimasak (${n})`
    ],
    [
      /^🔥 Sedang Berjalan di Dapur \((\d+) Batch\):$/, (_, n) => `🔥 Running in Kitchen (${n} Batch${Number(n) === 1 ? '' : 'es'}):`,
      /^🔥 Running in Kitchen \((\d+) Batch(?:es)?\):$/, (_, n) => `🔥 Sedang Berjalan di Dapur (${n} Batch):`
    ],
    [
      /^Siap Simpan \((\d+) Pcs\)$/, (_, n) => `Ready to Store (${n} Pcs)`,
      /^Ready to Store \((\d+) Pcs\)$/, (_, n) => `Siap Simpan (${n} Pcs)`
    ],
    [
      /^•\s*Mulai\s*(.+)$/, (_, s) => `• Started ${s}`,
      /^•\s*Started\s*(.+)$/, (_, s) => `• Mulai ${s}`
    ],
    [
      /^(\d+)\s*Batch\s*·\s*(\d+)\s*Hari$/, (_, b, d) => `${b} Batch${Number(b) === 1 ? '' : 'es'} · ${d} Day${Number(d) === 1 ? '' : 's'}`,
      /^(\d+)\s*Batch(?:es)?\s*·\s*(\d+)\s*Day(?:s)?$/, (_, b, d) => `${b} Batch · ${d} Hari`
    ],
    [
      /^Hari Ini \((.+)\)$/, (_, d) => `Today (${d})`,
      /^Today \((.+)\)$/, (_, d) => `Hari Ini (${d})`
    ],
    [
      /^Production Volume \((.+)\)$/, (_, p) => `Production Volume (${translatePeriodShort(p, 'en')})`,
      /^Volume Produksi \((.+)\)$/, (_, p) => `Volume Produksi (${translatePeriodShort(p, 'id')})`
    ],
    [
      /^Production Volume \((.+)\)$/, (_, p) => `Production Volume (${translatePeriodShort(p, 'en')})`,
      /^Production Volume \((.+)\)$/, (_, p) => `Volume Produksi (${translatePeriodShort(p, 'id')})`
    ],
    [
      /^Realisasi POS hari ini · alokasi promo\/sampel (\d+) pcs$/, (_, n) => `Today's POS sell-through · promo/sample ${n} pcs`,
      /^Today's POS sell-through · promo\/sample (\d+) pcs$/, (_, n) => `Realisasi POS hari ini · alokasi promo/sampel ${n} pcs`
    ],
    [
      /^Balance = (\d+) \(Opening\) \+ (\d+) \(Inbound\) - (\d+) \(Sell-Through\) - (\d+) \(Sampling\) =$/,
      (_, a, b, c, d) => `Balance = ${a} (Opening) + ${b} (Inbound) - ${c} (Sell-Through) - ${d} (Sampling) =`,
      /^Balance = (\d+) \(Opening\) \+ (\d+) \(Inbound\) - (\d+) \(Sell-Through\) - (\d+) \(Sampling\) =$/,
      (_, a, b, c, d) => `Saldo = ${a} (Awal) + ${b} (Masuk) - ${c} (Terjual) - ${d} (Sampel) =`
    ],
    [
      /^Terdaftar:\s*(.+)$/, (_, d) => `Registered: ${d}`,
      /^Registered:\s*(.+)$/, (_, d) => `Terdaftar: ${d}`
    ],
    [
      /^Sembunyi otomatis (\d+) dtk$/, (_, s) => `Auto-hides in ${s}s`,
      /^Auto-hides in (\d+)s$/, (_, s) => `Sembunyi otomatis ${s} dtk`
    ],
    [
      /^Diotorisasi:\s*(.+)$/, (_, a) => `Authorized by: ${a}`,
      /^Authorized by:\s*(.+)$/, (_, a) => `Diotorisasi: ${a}`
    ],
    [
      /^Terakhir aktif:\s*(.+)$/, (_, a) => `Last active: ${a}`,
      /^Last active:\s*(.+)$/, (_, a) => `Terakhir aktif: ${a}`
    ],
    [
      /^Kedaluwarsa:\s*(.+)$/, (_, a) => `Expires: ${a}`,
      /^Expires:\s*(.+)$/, (_, a) => `Kedaluwarsa: ${a}`
    ],
    [
      /^Target:\s*(\d+)\s*Pcs\s*•\s*Mulai\s*(.+)$/, (_, p, s) => `Target: ${p} Pcs • Started ${s}`,
      /^Target:\s*(\d+)\s*Pcs\s*•\s*Started\s*(.+)$/, (_, p, s) => `Target: ${p} Pcs • Mulai ${s}`
    ],
    [
      /^(.+)\s*•\s*1 resep = (\d+) Pcs$/, (_, cat, n) => `${translateExact(cat, 'en')} • 1 recipe = ${n} Pcs`,
      /^(.+)\s*•\s*1 recipe = (\d+) Pcs$/, (_, cat, n) => `${translateExact(cat, 'id')} • 1 resep = ${n} Pcs`
    ],
    [
      /^Takaran standar:\s*([\d.,]+)\s*(.+)\s+per\s+(\d+)\s*Pcs$/, (_, q, u, p) => `Standard weight: ${q} ${u} per ${p} Pcs`,
      /^Standard weight:\s*([\d.,]+)\s*(.+)\s+per\s+(\d+)\s*Pcs$/, (_, q, u, p) => `Takaran standar: ${q} ${u} per ${p} Pcs`
    ],
    [
      /^Diperbarui:\s*Hari Ini\s*(.*)$/, (_, rest) => `Updated: Today${rest ? ' ' + rest : ''}`,
      /^Updated:\s*Today\s*(.*)$/, (_, rest) => `Diperbarui: Hari Ini${rest ? ' ' + rest : ''}`
    ],
    [
      /^Diperbarui:\s*(.+)$/, (_, rest) => `Updated: ${rest}`,
      /^Updated:\s*(.+)$/, (_, rest) => `Diperbarui: ${rest}`
    ],
    [
      /^✓ Simpan Stok Batch Ini \(Sisa (\d+) Batch Aktif\)$/, (_, n) => `✓ Save This Batch (${n} Active Left)`,
      /^✓ Save This Batch \((\d+) Active Left\)$/, (_, n) => `✓ Simpan Stok Batch Ini (Sisa ${n} Batch Aktif)`
    ],
    [
      /^🔥 Lihat Proses Masak \((\d+)\) ➔$/, (_, n) => `🔥 View Running Batches (${n}) ➔`,
      /^🔥 View Running Batches \((\d+)\) ➔$/, (_, n) => `🔥 Lihat Proses Masak (${n}) ➔`
    ],
    [
      /^(.+) \((.+)\) sedang berjalan\. Klik 'Masak Batch Baru' jika ingin menambah batch lain bersamaan\.$/,
      (_, name, id) => `${name} (${id}) is now running. Click 'Cook New Batch' if you want to start another batch in parallel.`,
      /^(.+) \((.+)\) is now running\. Click 'Cook New Batch' if you want to start another batch in parallel\.$/,
      (_, name, id) => `${name} (${id}) sedang berjalan. Klik 'Masak Batch Baru' jika ingin menambah batch lain bersamaan.`
    ],
    [
      /^(.+) \((.+)\) sedang berjalan\. Klik '\+ Masak Batch Baru' jika ingin menambah batch lain bersamaan\.$/,
      (_, name, id) => `${name} (${id}) is now running. Click '+ Cook New Batch' if you want to start another batch in parallel.`,
      /^(.+) \((.+)\) is now running\. Click '\+ Cook New Batch' if you want to start another batch in parallel\.$/,
      (_, name, id) => `${name} (${id}) sedang berjalan. Klik '+ Masak Batch Baru' jika ingin menambah batch lain bersamaan.`
    ],
    [
      /^💡 Masih ada (\d+) batch lain berjalan\. Setelah disimpan, Anda akan kembali ke Tahap 2 untuk menyelesaikan batch berikutnya\.$/,
      (_, n) => `💡 ${n} other batch(es) are still running. After saving, you will return to Stage 2 to finish the next batch.`,
      /^💡 (\d+) other batch\(es\) are still running\. After saving, you will return to Stage 2 to finish the next batch\.$/,
      (_, n) => `💡 Masih ada ${n} batch lain berjalan. Setelah disimpan, Anda akan kembali ke Tahap 2 untuk menyelesaikan batch berikutnya.`
    ],
    [
      /^💡 Masih ada (\d+) batch lain berjalan di antrean atas\. Setelah disimpan, Anda akan kembali ke antrean untuk menyelesaikan batch berikutnya\.$/,
      (_, n) => `💡 ${n} other batch(es) are still running in the queue above. After saving, you will return to the queue to finish the next batch.`,
      /^💡 (\d+) other batch\(es\) are still running in the queue above\. After saving, you will return to the queue to finish the next batch\.$/,
      (_, n) => `💡 Masih ada ${n} batch lain berjalan di antrean atas. Setelah disimpan, Anda akan kembali ke antrean untuk menyelesaikan batch berikutnya.`
    ],
    [
      /^([\d.]+)%\s*\(Bagus\)$/, (_, p) => `${p}% (Good)`,
      /^([\d.]+)%\s*\(Good\)$/, (_, p) => `${p}% (Bagus)`
    ],
    [
      /^([\d.]+)%\s*\(Perlu Cek\)$/, (_, p) => `${p}% (Watchlist)`,
      /^([\d.]+)%\s*\(Watchlist\)$/, (_, p) => `${p}% (Perlu Cek)`
    ],
    [
      /^([\d.]+)%\s*\(Bermasalah\)$/, (_, p) => `${p}% (Critical)`,
      /^([\d.]+)%\s*\(Critical\)$/, (_, p) => `${p}% (Bermasalah)`
    ],
    [
      /^([+\-]?\d+)\s*Pcs vs target\s*•\s*Gagal:\s*(\d+)\s*Pcs$/, (_, d, r) => `${d} Pcs vs target • Rejected: ${r} Pcs`,
      /^([+\-]?\d+)\s*Pcs vs target\s*•\s*Rejected:\s*(\d+)\s*Pcs$/, (_, d, r) => `${d} Pcs vs target • Gagal: ${r} Pcs`
    ],
    [
      /^\(Selisih ([+\-]?\d+) Pcs\)$/, (_, d) => `(Variance ${d} Pcs)`,
      /^\(Variance ([+\-]?\d+) Pcs\)$/, (_, d) => `(Selisih ${d} Pcs)`
    ],
    [
      /^Total Hitung Fisik:\s*(\d+)\s*Pcs$/, (_, n) => `Total Physical Count: ${n} Pcs`,
      /^Total Physical Count:\s*(\d+)\s*Pcs$/, (_, n) => `Total Hitung Fisik: ${n} Pcs`
    ],
    [
      /^Selisih ([+\-]?\d+) Pcs$/, (_, d) => `Variance ${d} Pcs`,
      /^Variance ([+\-]?\d+) Pcs$/, (_, d) => `Selisih ${d} Pcs`
    ],
    [
      /^(\d+) Akun$/, (_, n) => `${n} Account${Number(n) === 1 ? '' : 's'}`,
      /^(\d+) Account(?:s)?$/, (_, n) => `${n} Akun`
    ],
    [
      /^(\d+) Perangkat$/, (_, n) => `${n} Device${Number(n) === 1 ? '' : 's'}`,
      /^(\d+) Device(?:s)?$/, (_, n) => `${n} Perangkat`
    ],
    [
      /^(\d+) Pcs \((\d+) Batch\)$/, (_, p, b) => `${p} Pcs (${b} Batch${Number(b) === 1 ? '' : 'es'})`,
      /^(\d+) Pcs \((\d+) Batch(?:es)?\)$/, (_, p, b) => `${p} Pcs (${b} Batch)`
    ],
    [
      /^0 Pcs \(Belum ada import penjualan\)$/, () => '0 Pcs (No sales import yet)',
      /^0 Pcs \(No sales import yet\)$/, () => '0 Pcs (Belum ada import penjualan)'
    ],
    [
      /^Periode:\s*(.+)$/, (_, p) => `Period: ${translatePeriodShort(p, 'en')}`,
      /^Period:\s*(.+)$/, (_, p) => `Periode: ${translatePeriodShort(p, 'id')}`
    ],
    [
      /^Ledger Date:\s*(.+)$/, (_, d) => `Ledger Date: ${d}`,
      /^Tanggal Neraca:\s*(.+)$/, (_, d) => `Tanggal Neraca: ${d}`
    ],
    [
      /^Jam buka:\s*(.+)\.\s*Selamat bekerja!$/, (_, t) => `Opened at: ${t}. Have a productive shift!`,
      /^Opened at:\s*(.+)\.\s*Have a productive shift!$/, (_, t) => `Jam buka: ${t}. Selamat bekerja!`
    ],
    [
      /^(.+) \((.+)\) berjalan\. Anda bisa langsung tambah batch lain atau klik Catat Hasil saat matang\.$/,
      (_, name, id) => `${name} (${id}) is running. You can start another batch now or click Record Output once cooked.`,
      /^(.+) \((.+)\) is running\. You can start another batch now or click Record Output once cooked\.$/,
      (_, name, id) => `${name} (${id}) berjalan. Anda bisa langsung tambah batch lain atau klik Catat Hasil saat matang.`
    ],
    [
      /^Batch "(.+)" \((.+)\) akan dibatalkan dari antrean berjalan dan stok bahan baku yang sudah terpotong akan dikembalikan ke gudang\.$/,
      (_, name, id) => `Batch "${name}" (${id}) will be removed from the active queue and deducted raw materials will be returned to warehouse stock.`,
      /^Batch "(.+)" \((.+)\) will be removed from the active queue and deducted raw materials will be returned to warehouse stock\.$/,
      (_, name, id) => `Batch "${name}" (${id}) akan dibatalkan dari antrean berjalan dan stok bahan baku yang sudah terpotong akan dikembalikan ke gudang.`
    ],
    [
      /^Batch "(.+)" \((.+)\) akan dibatalkan dari antrean berjalan dan stok bahan baku tidak akan dikurangi\.$/,
      (_, name, id) => `Batch "${name}" (${id}) will be removed from the active queue and raw materials will not be deducted.`,
      /^Batch "(.+)" \((.+)\) will be removed from the active queue and raw materials will not be deducted\.$/,
      (_, name, id) => `Batch "${name}" (${id}) akan dibatalkan dari antrean berjalan dan stok bahan baku tidak akan dikurangi.`
    ],
    [
      /^Stok:\s*([\d.,]+)\s*(.+)$/,
      (_, qty, rest) => {
        const m = String(rest).match(/^(.+?)\s*•\s*Kurang\s*([\d.,]+)\s*(.+)$/);
        if (m) return `Stock: ${qty} ${m[1]} • Short ${m[2]} ${m[3]}`;
        return `Stock: ${qty} ${rest}`;
      },
      /^Stock:\s*([\d.,]+)\s*(.+)$/,
      (_, qty, rest) => {
        const m = String(rest).match(/^(.+?)\s*•\s*Short\s*([\d.,]+)\s*(.+)$/);
        if (m) return `Stok: ${qty} ${m[1]} • Kurang ${m[2]} ${m[3]}`;
        return `Stok: ${qty} ${rest}`;
      }
    ],
    [
      /^Stok Habis \(0 (.+?)\)\s*•\s*Kurang\s*([\d.,]+)\s*(.+)$/,
      (_, u1, diff, u2) => `Out of Stock (0 ${u1}) • Short ${diff} ${u2}`,
      /^Out of Stock \(0 (.+?)\)\s*•\s*Short\s*([\d.,]+)\s*(.+)$/,
      (_, u1, diff, u2) => `Stok Habis (0 ${u1}) • Kurang ${diff} ${u2}`
    ],
    [
      /^Stok bahan baku di sistem belum mencukupi \((\d+) bahan\)$/,
      (_, n) => `System raw material stock is insufficient (${n} item${Number(n) === 1 ? '' : 's'})`,
      /^System raw material stock is insufficient \((\d+) item(?:s)?\)$/,
      (_, n) => `Stok bahan baku di sistem belum mencukupi (${n} bahan)`
    ],
    [
      /^(.+) \((.+)\) sedang berjalan\. Selisih (\d+) bahan baku sudah dicatat untuk Owner\.$/,
      (_, name, id, n) => `${name} (${id}) is running. Shortage for ${n} raw material(s) has been logged for the Owner.`,
      /^(.+) \((.+)\) is running\. Shortage for (\d+) raw material\(s\) has been logged for the Owner\.$/,
      (_, name, id, n) => `${name} (${id}) sedang berjalan. Selisih ${n} bahan baku sudah dicatat untuk Owner.`
    ],
    [
      /^(.+)\s*•\s*Standar\s+([\d.,]+)\s+(.+?)\s*=\s*(\d+)\s*Pcs$/,
      (_, name, qty, unit, pcs) => `${name} • Standard ${qty} ${unit} = ${pcs} Pcs`,
      /^(.+)\s*•\s*Standard\s+([\d.,]+)\s+(.+?)\s*=\s*(\d+)\s*Pcs$/,
      (_, name, qty, unit, pcs) => `${name} • Standar ${qty} ${unit} = ${pcs} Pcs`
    ],
    [
      /^([\d.,]+)\s+(.+?)\s*\(Standar\)$/,
      (_, qty, unit) => `${qty} ${unit} (Standard)`,
      /^([\d.,]+)\s+(.+?)\s*\(Standard\)$/,
      (_, qty, unit) => `${qty} ${unit} (Standar)`
    ],
    [
      /^(\d+) varian hasil$/,
      (_, n) => `${n} output variant${Number(n) === 1 ? '' : 's'}`,
      /^(\d+) output variant(?:s)?$/,
      (_, n) => `${n} varian hasil`
    ],
    [
      /^Siap Simpan:\s*(\d+)\s*Pcs$/,
      (_, n) => `Ready to Store: ${n} Pcs`,
      /^Ready to Store:\s*(\d+)\s*Pcs$/,
      (_, n) => `Siap Simpan: ${n} Pcs`
    ],
    [
      /^Siap Simpan \((\d+) Varian • (\d+) Pcs\)$/,
      (_, v, n) => `Ready to Store (${v} Variants • ${n} Pcs)`,
      /^Ready to Store \((\d+) Variants • (\d+) Pcs\)$/,
      (_, v, n) => `Siap Simpan (${v} Varian • ${n} Pcs)`
    ],
    [
      /^Total (\d+) varian: (\d+) Pcs bagus • Gagal: (\d+) Pcs \(estimasi (\d+) Pcs\)$/,
      (_, v, a, r, t) => `Total ${v} variants: ${a} Pcs good • Rejected: ${r} Pcs (est. ${t} Pcs)`,
      /^Total (\d+) variants: (\d+) Pcs good • Rejected: (\d+) Pcs \(est\. (\d+) Pcs\)$/,
      (_, v, a, r, t) => `Total ${v} varian: ${a} Pcs bagus • Gagal: ${r} Pcs (estimasi ${t} Pcs)`
    ],
    [
      /^(\d+) Varian \((.+)\)$/,
      (_, v, names) => `${v} Variants (${names})`,
      /^(\d+) Variants \((.+)\)$/,
      (_, v, names) => `${v} Varian (${names})`
    ],
    [
      /^(\d+) Dapur • (\d+) Non-Produksi$/,
      (_, p, np) => `${p} Kitchen • ${np} Non-Production`,
      /^(\d+) Kitchen • (\d+) Non-Production$/,
      (_, p, np) => `${p} Dapur • ${np} Non-Produksi`
    ],
    [
      /^(\d+) Menu Dapur Terbaca$/,
      (_, p) => `${p} Kitchen Menu${Number(p) === 1 ? '' : 's'} Parsed`,
      /^(\d+) Kitchen Menu(?:s)? Parsed$/,
      (_, p) => `${p} Menu Dapur Terbaca`
    ],
    [
      /^Non-Produksi \((\d+) item — Tidak Potong Stok Dapur\)$/,
      (_, n) => `Non-Production (${n} item${Number(n) === 1 ? '' : 's'} — Excluded from Kitchen Stock)`,
      /^Non-Production \((\d+) item(?:s)? — Excluded from Kitchen Stock\)$/,
      (_, n) => `Non-Produksi (${n} item — Tidak Potong Stok Dapur)`
    ],
    [
      /^(.+) \((.+)\) dibatalkan dan (\d+) bahan baku dikembalikan ke stok gudang\.$/,
      (_, name, id, n) => `${name} (${id}) cancelled and ${n} raw material(s) returned to warehouse stock.`,
      /^(.+) \((.+)\) cancelled and (\d+) raw material\(s\) returned to warehouse stock\.$/,
      (_, name, id, n) => `${name} (${id}) dibatalkan dan ${n} bahan baku dikembalikan ke stok gudang.`
    ],
    [
      /^(.+) \((.+)\) telah dihapus dari antrean aktif\.$/,
      (_, name, id) => `${name} (${id}) has been removed from the active queue.`,
      /^(.+) \((.+)\) has been removed from the active queue\.$/,
      (_, name, id) => `${name} (${id}) telah dihapus dari antrean aktif.`
    ],
    [
      /^Stok Freezer & Kedai bertambah\. Masih ada (\d+) batch berjalan di antrean\.$/,
      (_, n) => `Freezer & Outlet stock updated. ${n} running batch(es) remain in queue.`,
      /^Freezer & Outlet stock updated\. (\d+) running batch\(es\) remain in queue\.$/,
      (_, n) => `Stok Freezer & Kedai bertambah. Masih ada ${n} batch berjalan di antrean.`
    ],
    [
      /^Masih ada (\d+) batch aktif \((.+)\) yang belum selesai disimpan\. Selesaikan atau batalkan semua batch terlebih dahulu sebelum menutup toko\.$/,
      (_, n, names) => `${n} active batch(es) (${names}) are not saved yet. Finish or cancel all active batches before closing the store.`,
      /^(\d+) active batch\(es\) \((.+)\) are not saved yet\. Finish or cancel all active batches before closing the store\.$/,
      (_, n, names) => `Masih ada ${n} batch aktif (${names}) yang belum selesai disimpan. Selesaikan atau batalkan semua batch terlebih dahulu sebelum menutup toko.`
    ],
    [
      /^Masih ada (\d+) batch aktif yang belum selesai disimpan\. Selesaikan atau batalkan batch terlebih dahulu sebelum menutup toko\.$/,
      (_, n) => `${n} active batch(es) are not saved yet. Finish or cancel them before closing the store.`,
      /^(\d+) active batch\(es\) are not saved yet\. Finish or cancel them before closing the store\.$/,
      (_, n) => `Masih ada ${n} batch aktif yang belum selesai disimpan. Selesaikan atau batalkan batch terlebih dahulu sebelum menutup toko.`
    ],
    [
      /^Masih ada (\d+) batch lain yang belum selesai\. Selesaikan semua batch sebelum menutup toko\.$/,
      (_, n) => `${n} other batch(es) are still unfinished. Complete all batches before closing the store.`,
      /^(\d+) other batch\(es\) are still unfinished\. Complete all batches before closing the store\.$/,
      (_, n) => `Masih ada ${n} batch lain yang belum selesai. Selesaikan semua batch sebelum menutup toko.`
    ],
    [
      /^Selesaikan atau batalkan (\d+) batch aktif terlebih dahulu sebelum menutup toko$/,
      (_, n) => `Finish or cancel ${n} active batch(es) before closing the store`,
      /^Finish or cancel (\d+) active batch\(es\) before closing the store$/,
      (_, n) => `Selesaikan atau batalkan ${n} batch aktif terlebih dahulu sebelum menutup toko`
    ],
    [
      /^Selesaikan (\d+) batch aktif lainnya sebelum menutup toko$/,
      (_, n) => `Finish ${n} other active batch(es) before closing the store`,
      /^Finish (\d+) other active batch\(es\) before closing the store$/,
      (_, n) => `Selesaikan ${n} batch aktif lainnya sebelum menutup toko`
    ],
    [
      /^Total simpan ke Freezer \+ Kedai \((\d+)(?: Pcs)?\) harus sama dengan (?:hasil bagus \()?(\d+) Pcs\)?\.$/,
      (_, sum, avail) => `Total Freezer + Outlet allocation (${sum} Pcs) must equal good output (${avail} Pcs).`,
      /^Total Freezer \+ Outlet allocation \((\d+) Pcs\) must equal good output \((\d+) Pcs\)\.$/,
      (_, sum, avail) => `Total simpan ke Freezer + Kedai (${sum} Pcs) harus sama dengan hasil bagus (${avail} Pcs).`
    ],
    [
      /^Sisa Kedai:\s*(\d+)\s*Pcs,\s*Sisa Freezer:\s*(\d+)\s*Pcs\s*\(Total (\d+) Pcs\)\. Setelah shift ditutup, Anda akan keluar otomatis ke layar PIN\.$/,
      (_, k, f, tot) => `Outlet Stock: ${k} Pcs, Freezer Stock: ${f} Pcs (Total ${tot} Pcs). After closing the shift, you will be signed out to the PIN screen.`,
      /^Outlet Stock:\s*(\d+)\s*Pcs,\s*Freezer Stock:\s*(\d+)\s*Pcs\s*\(Total (\d+) Pcs\)\. After closing the shift, you will be signed out to the PIN screen\.$/,
      (_, k, f, tot) => `Sisa Kedai: ${k} Pcs, Sisa Freezer: ${f} Pcs (Total ${tot} Pcs). Setelah shift ditutup, Anda akan keluar otomatis ke layar PIN.`
    ],
    [
      /^Terlalu banyak percobaan (?:gagal|PIN salah)\. Tunggu (\d+) detik lagi\.$/,
      (_, s) => `Too many failed attempts. Please wait ${s} seconds.`,
      /^Too many failed attempts\. Please wait (\d+) seconds\.$/,
      (_, s) => `Terlalu banyak percobaan gagal. Tunggu ${s} detik lagi.`
    ],
    [
      /^Maksimal (\d+) batch aktif dapat berjalan bersamaan\. Selesaikan atau batalkan salah satu batch terlebih dahulu\.$/,
      (_, n) => `Maximum ${n} active batches can run in parallel. Finish or cancel one batch first.`,
      /^Maximum (\d+) active batches can run in parallel\. Finish or cancel one batch first\.$/,
      (_, n) => `Maksimal ${n} batch aktif dapat berjalan bersamaan. Selesaikan atau batalkan salah satu batch terlebih dahulu.`
    ],
    [
      /^Menampilkan data untuk:\s*(.+)\s*\((\d+) batch\)$/,
      (_, lbl, n) => `Showing data for: ${translatePeriodShort(lbl, 'en')} (${n} batch${Number(n) === 1 ? '' : 'es'})`,
      /^Showing data for:\s*(.+)\s*\((\d+) batch(?:es)?\)$/,
      (_, lbl, n) => `Menampilkan data untuk: ${translatePeriodShort(lbl, 'id')} (${n} batch)`
    ],
    [
      /^PIN otomatis untuk (.+) telah dibuat\.$/,
      (_, name) => `Auto-generated PIN for ${name} has been created.`,
      /^Auto-generated PIN for (.+) has been created\.$/,
      (_, name) => `PIN otomatis untuk ${name} telah dibuat.`
    ],
    [
      /^Catat PIN baru untuk (.+)\.$/,
      (_, name) => `Save the new PIN for ${name}.`,
      /^Save the new PIN for (.+)\.$/,
      (_, name) => `Catat PIN baru untuk ${name}.`
    ],
    [
      /^Akun "(.+)" telah dihapus permanen\.$/,
      (_, name) => `Account "${name}" has been permanently deleted.`,
      /^Account "(.+)" has been permanently deleted\.$/,
      (_, name) => `Akun "${name}" telah dihapus permanen.`
    ],
    [
      /^New PIN (\d+) is ready to use\.$/,
      (_, p) => `New PIN ${p} is ready to use.`,
      /^PIN baru (\d+) siap digunakan\.$/,
      (_, p) => `PIN baru ${p} siap digunakan.`
    ],
    [
      /^Shift dibuka pukul (.+) • PIC:\s*(.+)\.$/,
      (_, t, p) => `Shift opened at ${t} • PIC: ${p}.`,
      /^Shift opened at (.+) • PIC:\s*(.+)\.$/,
      (_, t, p) => `Shift dibuka pukul ${t} • PIC: ${p}.`
    ],
    [
      /^Closing pukul (.+) \((.+)\) • PIC:\s*(.+)\.$/,
      (_, t, d, p) => `Closed at ${t} (${d}) • PIC: ${p}.`,
      /^Closed at (.+) \((.+)\) • PIC:\s*(.+)\.$/,
      (_, t, d, p) => `Closing pukul ${t} (${d}) • PIC: ${p}.`
    ],
    [
      /^Production Yield Performance \(%\) — (.+)$/,
      (_, s) => `Production Yield Performance (%) — ${translatePeriodShort(s, 'en')}`,
      /^Performa Yield Produksi \(%\) — (.+)$/,
      (_, s) => `Performa Yield Produksi (%) — ${translatePeriodShort(s, 'id')}`
    ],
    [
      /^Export Report CSV \((.+)\)$/,
      (_, s) => `Export Report CSV (${translatePeriodShort(s, 'en')})`,
      /^Ekspor Laporan CSV \((.+)\)$/,
      (_, s) => `Ekspor Laporan CSV (${translatePeriodShort(s, 'id')})`
    ],
    [
      /^Rekam jejak PIC produksi, konsumsi BOM, sellable output, waste\/reject, dan root-cause deviasi \((.+)\)\.$/,
      (_, s) => `Audit trail of production PIC, BOM consumption, sellable output, waste/reject, and root-cause deviations (${translatePeriodShort(s, 'en')}).`,
      /^Audit trail of production PIC, BOM consumption, sellable output, waste\/reject, and root-cause deviations \((.+)\)\.$/,
      (_, s) => `Rekam jejak PIC produksi, konsumsi BOM, sellable output, waste/reject, dan root-cause deviasi (${translatePeriodShort(s, 'id')}).`
    ],
    [
      /^Audit Log Produksi & Deviasi — (.+)$/,
      (_, s) => `Production & Deviation Audit Log — ${translatePeriodShort(s, 'en')}`,
      /^Production & Deviation Audit Log — (.+)$/,
      (_, s) => `Audit Log Produksi & Deviasi — ${translatePeriodShort(s, 'id')}`
    ],
    [
      /^(\d+) hari lagi$/, (_, d) => `${d} day${Number(d) === 1 ? '' : 's'} left`,
      /^(\d+) day(?:s)? left$/, (_, d) => `${d} hari lagi`
    ],
    [
      /^Kedaluwarsa (\d+) hari lalu$/, (_, d) => `Expired ${d} day${Number(d) === 1 ? '' : 's'} ago`,
      /^Expired (\d+) day(?:s)? ago$/, (_, d) => `Kedaluwarsa ${d} hari lalu`
    ],
    [
      /^Bulan Lalu \((.+)\)$/, (_, m) => `Last Month (${m})`,
      /^Last Month \((.+)\)$/, (_, m) => `Bulan Lalu (${m})`
    ]
  ];

  const toEnMap = new Map();
  const toIdMap = new Map();

  function norm(s) {
    return String(s || '').replace(/\s+/g, ' ').trim();
  }

  TEXT_PAIRS.forEach(([en, id]) => {
    const kEn = norm(en);
    const kId = norm(id);
    if (kId && !toEnMap.has(kId)) toEnMap.set(kId, en);
    if (kEn && !toEnMap.has(kEn)) toEnMap.set(kEn, en);
    if (kEn && !toIdMap.has(kEn)) toIdMap.set(kEn, id);
    if (kId && !toIdMap.has(kId)) toIdMap.set(kId, id);
  });

  function translatePeriodShort(str, target) {
    const map = {
      'Hari Ini': 'Today',
      '7 Hari Terakhir': 'Last 7 Days',
      'Bulan Ini': 'This Month',
      'Bulan Lalu': 'Last Month',
      'Semua Periode': 'All Periods'
    };
    if (target === 'en') return map[str] || str;
    for (const [idKey, enVal] of Object.entries(map)) {
      if (enVal === str) return idKey;
    }
    return str;
  }

  function translateExact(raw, target = currentLang) {
    const clean = norm(raw);
    if (!clean) return raw;
    const dict = target === 'id' ? toIdMap : toEnMap;
    return dict.get(clean) || raw;
  }

  function translateText(raw, target = currentLang) {
    if (raw === null || raw === undefined) return '';
    const str = String(raw);
    const match = str.match(/^(\s*)([\s\S]*?)(\s*)$/);
    if (!match) return str;
    const [, lead, body, trail] = match;
    if (!body || !/[A-Za-z]/.test(body)) return str;

    const clean = norm(body);
    const dict = target === 'id' ? toIdMap : toEnMap;
    if (dict.has(clean)) {
      return `${lead}${dict.get(clean)}${trail}`;
    }

    for (let i = 0; i < PATTERN_RULES.length; i++) {
      const [idRe, toEnFn, enRe, toIdFn] = PATTERN_RULES[i];
      if (target === 'en') {
        const m = clean.match(idRe);
        if (m) return `${lead}${toEnFn(...m)}${trail}`;
      } else {
        const m = clean.match(enRe);
        if (m) return `${lead}${toIdFn(...m)}${trail}`;
      }
    }

    return str;
  }

  function shouldIgnoreElement(el) {
    if (!el || el.nodeType !== 1) return false;
    const tag = el.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'CODE' || tag === 'NOSCRIPT') return true;
    if (el.hasAttribute('data-i18n-ignore')) return true;
    return false;
  }

  function applyI18n(root = document.body) {
    if (!root || isApplying) return;
    isApplying = true;
    try {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          let p = node.parentElement;
          while (p && p !== document.body) {
            if (shouldIgnoreElement(p)) return NodeFilter.FILTER_REJECT;
            p = p.parentElement;
          }
          return node.nodeValue && /[A-Za-z]/.test(node.nodeValue)
            ? NodeFilter.FILTER_ACCEPT
            : NodeFilter.FILTER_SKIP;
        }
      });

      const nodes = [];
      let cur;
      while ((cur = walker.nextNode())) nodes.push(cur);

      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        const currentVal = n.nodeValue;
        if (n._jeolI18nBase === undefined || currentVal !== n._jeolI18nLast) {
          n._jeolI18nBase = currentVal;
        }
        const nextVal = translateText(n._jeolI18nBase, currentLang);
        if (nextVal !== currentVal) {
          n.nodeValue = nextVal;
        }
        n._jeolI18nLast = n.nodeValue;
      }

      const attrEls = root.querySelectorAll ? root.querySelectorAll('[placeholder], [title], [aria-label]') : [];
      for (let i = 0; i < attrEls.length; i++) {
        const el = attrEls[i];
        if (shouldIgnoreElement(el)) continue;
        ['placeholder', 'title', 'aria-label'].forEach((attr) => {
          if (!el.hasAttribute(attr)) return;
          const val = el.getAttribute(attr);
          if (!val || !/[A-Za-z]/.test(val)) return;
          const baseKey = `_jeolBase_${attr}`;
          const lastKey = `_jeolLast_${attr}`;
          if (el[baseKey] === undefined || val !== el[lastKey]) {
            el[baseKey] = val;
          }
          const translated = translateText(el[baseKey], currentLang);
          if (translated !== val) {
            el.setAttribute(attr, translated);
          }
          el[lastKey] = el.getAttribute(attr);
        });
      }
    } finally {
      isApplying = false;
    }
  }

  function scheduleI18nApply() {
    if (scheduled || isApplying) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      applyI18n(document.body);
    });
  }

  function syncSwitchButtons() {
    document.querySelectorAll('[data-lang-btn]').forEach((btn) => {
      const btnLang = btn.getAttribute('data-lang-btn');
      const active = btnLang === currentLang;
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      if (active) {
        btn.className = 'px-2.5 py-1 rounded-lg bg-[#B5212A] text-white shadow-xs transition cursor-pointer';
      } else {
        btn.className = 'px-2.5 py-1 rounded-lg text-slate-500 hover:text-[#0F2C59] transition cursor-pointer';
      }
    });
  }

  function setLanguage(lang) {
    const next = lang === 'id' ? 'id' : 'en';
    currentLang = next;
    try { localStorage.setItem(STORAGE_KEY, next); } catch {}
    document.documentElement.lang = next;
    syncSwitchButtons();
    if (typeof window.onJeolLanguageChange === 'function') {
      try { window.onJeolLanguageChange(next); } catch {}
    }
    applyI18n(document.body);
  }

  function getCurrentLang() {
    return currentLang;
  }

  function getLocale() {
    return currentLang === 'id' ? 'id-ID' : 'en-GB';
  }

  function L(enText, idText) {
    return currentLang === 'id' ? idText : enText;
  }

  // Auto-init on DOM ready + observe dynamic DOM updates safely
  document.addEventListener('DOMContentLoaded', () => {
    document.documentElement.lang = currentLang;
    syncSwitchButtons();
    applyI18n(document.body);

    if (typeof MutationObserver !== 'undefined' && document.body) {
      const obs = new MutationObserver((mutations) => {
        if (isApplying) return;
        for (let i = 0; i < mutations.length; i++) {
          if (mutations[i].type === 'childList' || mutations[i].type === 'characterData') {
            scheduleI18nApply();
            break;
          }
        }
      });
      obs.observe(document.body, { childList: true, subtree: true, characterData: true });
    }
  });

  window.jeolI18n = {
    getCurrentLang,
    getLocale,
    setLanguage,
    L,
    translateText,
    applyI18n,
    syncSwitchButtons
  };
  window.setLanguage = setLanguage;
  window.getCurrentLang = getCurrentLang;
})();
