// initial-data.js - Clean Operational Seed for Jeol Food Indonesia (4 Standard Recipes, 0 Dummy History)

export const INITIAL_PRODUCTS = {
  batagor: {
    id: "PROD-01",
    key: "batagor",
    category: "batagor",
    name: "Batagor Super",
    description: "Ikan tenggiri + tahu segar",
    perBatch: 100,
    unit: "Pcs",
    shelfLifeDays: 30,
    currentStock: 0,
    estHpp: 8340,
    sellingPrice: 12000,
    ingredients: [
      { name: "Daging Ikan Tenggiri Giling", qty: 10.0, unit: "Kg", costPerUnit: 65000 },
      { name: "Tepung Tapioka Super", qty: 7.0, unit: "Kg", costPerUnit: 12000 },
      { name: "Tahu Putih Pabrik", qty: 100, unit: "Pcs", costPerUnit: 1000 },
      { name: "Bumbu & Daun Bawang", qty: 1.2, unit: "Kg", costPerUnit: 25000 }
    ]
  },
  pempek_lenjer: {
    id: "PROD-02",
    key: "pempek_lenjer",
    category: "pempek",
    name: "Pempek Lenjer",
    description: "Varian panjang gurih favorit",
    perBatch: 100,
    unit: "Pcs",
    shelfLifeDays: 45,
    currentStock: 0,
    estHpp: 7640,
    sellingPrice: 11000,
    ingredients: [
      { name: "Daging Ikan Tenggiri Giling", qty: 10.0, unit: "Kg", costPerUnit: 65000 },
      { name: "Tepung Tapioka Super", qty: 7.0, unit: "Kg", costPerUnit: 12000 },
      { name: "Garam & Bumbu Racik", qty: 1.0, unit: "Kg", costPerUnit: 30000 }
    ]
  },
  pempek_crispy: {
    id: "PROD-03",
    key: "pempek_crispy",
    category: "pempek",
    name: "Pempek Crispy",
    description: "Daging & kulit gurih renyah",
    perBatch: 80,
    unit: "Pcs",
    shelfLifeDays: 30,
    currentStock: 0,
    estHpp: 6850,
    sellingPrice: 10000,
    ingredients: [
      { name: "Daging Ikan Kulit/Campur", qty: 8.0, unit: "Kg", costPerUnit: 45000 },
      { name: "Tepung Tapioka Super", qty: 6.0, unit: "Kg", costPerUnit: 12000 },
      { name: "Bumbu Crispy", qty: 1.0, unit: "Kg", costPerUnit: 25000 }
    ]
  },
  pempek_adaan: {
    id: "PROD-04",
    key: "pempek_adaan",
    category: "pempek",
    name: "Pempek Adaan (Bulat)",
    description: "Campuran santan & bawang merah segar",
    perBatch: 100,
    unit: "Pcs",
    shelfLifeDays: 45,
    currentStock: 0,
    estHpp: 7450,
    sellingPrice: 11000,
    ingredients: [
      { name: "Daging Ikan Tenggiri Giling", qty: 10.0, unit: "Kg", costPerUnit: 65000 },
      { name: "Tepung Tapioka Super", qty: 6.0, unit: "Kg", costPerUnit: 12000 },
      { name: "Santan & Bawang Merah", qty: 2.0, unit: "Kg", costPerUnit: 22000 }
    ]
  }
};

export const INITIAL_LOCATIONS = {
  freezer_dapur: {
    name: "Freezer Dapur Utama",
    type: "Bahan Baku Beku",
    items: [
      { name: "Daging Ikan Tenggiri Giling", qty: 0, unit: "Kg", status: "Siap Dicatat" },
      { name: "Daging Ikan Kulit / Campur", qty: 0, unit: "Kg", status: "Siap Dicatat" }
    ]
  },
  gudang_kering: {
    name: "Gudang Bahan Kering",
    type: "Suhu Ruang",
    items: [
      { name: "Tepung Tapioka Super", qty: 0, unit: "Kg", status: "Siap Dicatat" },
      { name: "Bumbu & Garam Racik", qty: 0, unit: "Kg", status: "Siap Dicatat" },
      { name: "Tahu Putih Segar (Supplier Pabrik)", qty: 0, unit: "Pcs", status: "Siap Dicatat" }
    ]
  },
  freezer_produk_jadi: {
    name: "Freezer Produk Jadi (Cadangan)",
    type: "Vakum Beku Siap Kirim",
    items: [
      { name: "Batagor Super Vakum", qty: 0, unit: "Pcs" },
      { name: "Pempek Lenjer Vakum", qty: 0, unit: "Pcs" },
      { name: "Pempek Crispy Vakum", qty: 0, unit: "Pcs" },
      { name: "Pempek Adaan Vakum", qty: 0, unit: "Pcs" }
    ]
  },
  kedai_outlet: {
    name: "Stok Transit Kedai / Outlet",
    type: "Fresh Siap Goreng Hari Ini",
    items: [
      { name: "Batagor Super Fresh", qty: 0, unit: "Pcs" },
      { name: "Pempek Lenjer Fresh", qty: 0, unit: "Pcs" },
      { name: "Pempek Crispy Fresh", qty: 0, unit: "Pcs" },
      { name: "Pempek Adaan Fresh", qty: 0, unit: "Pcs" }
    ]
  }
};

export function createEmptyCycle(products = INITIAL_PRODUCTS) {
  const now = new Date();
  const todayDateStr = now.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric"
  });

  const breakdown = Object.values(products).map((p) => ({
    key: p.key,
    name: p.name,
    stokAwal: 0,
    masuk: 0,
    keluarJual: 0,
    keluarSampel: 0,
    sisaAkhir: 0,
    status: "Cocok ✓"
  }));

  return {
    date: todayDateStr,
    stokAwal: 0,
    masukProduksi: 0,
    keluarPenjualanRandu: 0,
    keluarSampel: 0,
    sisaAkhirBuku: 0,
    sisaFisikKedai: 0,
    sisaFisikFreezer: 0,
    totalFisikHitung: 0,
    selisih: 0,
    statusNeraca: "SEIMBANG_COCOK",
    productsBreakdown: breakdown
  };
}

export const INITIAL_CYCLE = createEmptyCycle(INITIAL_PRODUCTS);
export const INITIAL_BATCHES = [];
export const INITIAL_MATERIAL_LOGS = [];
export const INITIAL_YIELD_HISTORY = [];
