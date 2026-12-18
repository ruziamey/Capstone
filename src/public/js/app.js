// src/public/js/app.js - Frontend application controller connected to REST API

// Global State
let currentUser = null; // { id, name, role, mustRotatePin }
let currentRole = null; // 'karyawan' | 'owner' | null
let selectedMenuKey = 'batagor';
let selectedKitchenCategory = 'all';
let currentBatchNum = 1;
let currentPrimaryQty = 10;
let currentTargetPcs = 100;
let selectedReasons = [];
let stage3Outputs = [];
let activeBatchData = null;
let activeBatchesData = [];
let editingBatchId = null;
let productsData = {};
let cycleData = {};
let batchesData = [];
let finishedBatchStockData = [];
let currentFinishedBatchFilter = 'all';
let usersData = [];
let devicesData = [];
const revealedUserPins = {};
let currentDeviceAuthorized = false;
let karyawanPinReady = false;
let anomalyActionsCache = {};
let chartTrendHistory = [];
const buttonBusyLocks = new Set();

function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showConfirmModal(title, message, confirmLabel = 'Ya, Lanjutkan') {
  return new Promise((resolve) => {
    const modal = document.getElementById('modalConfirm');
    const titleEl = document.getElementById('confirmModalTitle');
    const msgEl = document.getElementById('confirmModalMessage');
    const okBtn = document.getElementById('confirmModalOkBtn');
    const cancelBtn = document.getElementById('confirmModalCancelBtn');

    if (!modal || !okBtn || !cancelBtn) {
      resolve(false);
      return;
    }

    const tr = (s) => (window.jeolI18n ? window.jeolI18n.translateText(s) : s);
    if (titleEl) titleEl.textContent = tr(title || 'Konfirmasi');
    if (msgEl) msgEl.textContent = tr(message || 'Apakah Anda yakin ingin melanjutkan?');
    okBtn.textContent = tr(confirmLabel);
    cancelBtn.textContent = tr('Batal');

    const cleanup = (result) => {
      modal.classList.add('hidden');
      okBtn.onclick = null;
      cancelBtn.onclick = null;
      resolve(result);
    };

    okBtn.onclick = () => cleanup(true);
    cancelBtn.onclick = () => cleanup(false);
    modal.classList.remove('hidden');
  });
}

async function withButtonLock(btnId, asyncFn) {
  if (buttonBusyLocks.has(btnId)) return null;
  buttonBusyLocks.add(btnId);
  const btn = document.getElementById(btnId);
  const prevHtml = btn ? btn.innerHTML : null;
  if (btn) {
    btn.disabled = true;
    btn.classList.add('opacity-60', 'cursor-not-allowed');
  }
  try {
    return await asyncFn();
  } finally {
    buttonBusyLocks.delete(btnId);
    if (btn) {
      btn.disabled = false;
      btn.classList.remove('opacity-60', 'cursor-not-allowed');
      if (prevHtml !== null && btn.innerHTML === prevHtml) {
        // leave text untouched unless caller updated it
      }
    }
  }
}

async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...options
  });
  if (res.status === 401 && currentUser) {
    logout(false);
    showToast('Sesi Berakhir', 'Silakan masuk kembali menggunakan PIN Anda.', 'warning');
  }
  return res;
}

// Date helpers for dynamic real-time display (WIB / Asia/Jakarta)
function getActiveLocale() {
  return window.jeolI18n ? window.jeolI18n.getLocale() : 'en-GB';
}

function getLiveDateFull() {
  return new Date().toLocaleDateString(getActiveLocale(), { timeZone: 'Asia/Jakarta', weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });
}

function getLiveDateShort() {
  return new Date().toLocaleDateString(getActiveLocale(), { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', year: 'numeric' });
}

function getLiveTimeWib() {
  return new Date().toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' }) + ' WIB';
}

function updateLiveDates() {
  const locale = getActiveLocale();
  const fullDateStr = getLiveDateFull();
  const shortDateStr = getLiveDateShort();
  const fullLongDateStr = new Date().toLocaleDateString(locale, {
    timeZone: 'Asia/Jakarta',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });

  const kDate = document.getElementById('kitchenLiveDateHeader');
  if (kDate) kDate.textContent = fullDateStr;

  const oTopDate = document.getElementById('ownerTopFullDate');
  if (oTopDate) oTopDate.textContent = fullLongDateStr;

  const oDate = document.getElementById('ownerLiveDateBadge');
  if (oDate) {
    const prefix = window.jeolI18n ? window.jeolI18n.L('Ledger Date', 'Tanggal Neraca') : 'Ledger Date';
    oDate.textContent = `${prefix}: ${shortDateStr}`;
  }

  const cDate = document.getElementById('closeModalLiveDate');
  if (cDate) cDate.textContent = shortDateStr;

  const kStockBadge = document.getElementById('kitchenStockUpdatedBadge');
  if (kStockBadge) {
    const lbl = window.jeolI18n ? window.jeolI18n.L('Updated: Today', 'Diperbarui: Hari Ini') : 'Updated: Today';
    kStockBadge.textContent = `${lbl} ${getLiveTimeWib()}`;
  }

  const randuFile = document.getElementById('randuFileNameText');
  if (randuFile && !randuSelectedFile) {
    const dateCompact = new Date().toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short' }).replace(/\s+/g, '');
    randuFile.textContent = `Randu_Sales_${dateCompact}.csv`;
  }
}

// Default recipe definitions for clean initial state
const LOCAL_MENU_DB = {
  batagor: {
    name: "Batagor Super",
    category: "batagor",
    icon: "🥢",
    perBatch: 100,
    ingredients: [
      { name: "Daging Ikan Tenggiri Giling", qty: 10.0, unit: "Kg" },
      { name: "Tepung Tapioka Super", qty: 7.0, unit: "Kg" },
      { name: "Tahu Putih Pabrik", qty: 100, unit: "Pcs" },
      { name: "Bumbu & Daun Bawang", qty: 1.2, unit: "Kg" }
    ]
  },
  pempek_lenjer: {
    name: "Pempek Lenjer",
    category: "pempek",
    icon: "🥟",
    perBatch: 100,
    ingredients: [
      { name: "Daging Ikan Tenggiri Giling", qty: 10.0, unit: "Kg" },
      { name: "Tepung Tapioka Super", qty: 7.0, unit: "Kg" },
      { name: "Garam & Bumbu Racik", qty: 1.0, unit: "Kg" }
    ]
  },
  pempek_crispy: {
    name: "Pempek Crispy",
    category: "pempek",
    icon: "✨",
    perBatch: 80,
    ingredients: [
      { name: "Daging Ikan Kulit/Campur", qty: 8.0, unit: "Kg" },
      { name: "Tepung Tapioka Super", qty: 6.0, unit: "Kg" },
      { name: "Bumbu Crispy", qty: 1.0, unit: "Kg" }
    ]
  },
  pempek_adaan: {
    name: "Pempek Adaan",
    category: "pempek",
    icon: "🧆",
    perBatch: 100,
    ingredients: [
      { name: "Daging Ikan Tenggiri Giling", qty: 10.0, unit: "Kg" },
      { name: "Tepung Tapioka Super", qty: 6.0, unit: "Kg" },
      { name: "Santan & Bawang Merah", qty: 2.0, unit: "Kg" }
    ]
  }
};

let locationsData = null;
let materialLogsData = [];

// Initial Load — enforce session check (zero URL bypasses)
window.addEventListener('DOMContentLoaded', async () => {
  updateLiveDates();
  initRecipesData();

  // Strip unsafe ?screen= query params if pasted into URL bar
  if (window.location.search && window.location.search.includes('screen=')) {
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('screen');
      window.history.replaceState({}, '', url.pathname + url.search);
    } catch {}
  }

  try {
    const res = await fetch('/api/auth/me', { credentials: 'same-origin' });
    if (res.ok) {
      const json = await res.json();
      currentDeviceAuthorized = Boolean(json.deviceAuthorized);
      karyawanPinReady = Boolean(json.karyawanPinReady);
      if (json.authenticated && json.user) {
        await loginAs(json.user);
        return;
      }
      showLoginScreenStep(json.deviceAuthorized ? 'role' : 'password');
      return;
    }
  } catch (err) {
    console.warn("Session check unavailable:", err.message);
  }
  showLoginScreenStep('password');
});

// --- API Helpers ---
async function fetchMasterData() {
  try {
    const res = await apiFetch('/api/master/products');
    if (res.ok) {
      const json = await res.json();
      if (Array.isArray(json.data)) {
        productsData = {};
        json.data.forEach(p => { productsData[p.key] = p; });
        initRecipesData(json.data);
        refreshProductSelectOptions();
      }
    }
  } catch (err) {
    console.warn("Failed fetching master data:", err.message);
  }
}

async function fetchInventorySummary() {
  try {
    const res = await apiFetch('/api/inventory/summary');
    if (res.ok) {
      const json = await res.json();
      if (json.cycle) {
        cycleData = json.cycle;
        updateCycleDOM();
      }
      if (json.locations) {
        locationsData = json.locations;
        renderMultiLocationCards();
        const existingIngInputs = document.querySelectorAll('#recipeIngredientCards .ingredient-qty-input');
        if (existingIngInputs.length > 0) {
          evaluateStage1MaterialStatus();
        } else {
          renderIngredientsList();
        }
      }
      if (Array.isArray(json.finishedBatchStock)) {
        finishedBatchStockData = json.finishedBatchStock;
        renderFinishedBatchStock();
        renderTransferFifoPreview();
      }
    }
  } catch (err) {
    console.warn("Failed fetching inventory summary:", err.message);
  }
}

async function fetchMaterialLogs() {
  try {
    const res = await apiFetch('/api/inventory/material-logs');
    if (res.ok) {
      const json = await res.json();
      if (Array.isArray(json.logs)) {
        materialLogsData = json.logs;
        renderMaterialLogs();
      }
    }
  } catch (err) {
    console.warn("Failed fetching material logs:", err.message);
  }
}

async function fetchBatches() {
  try {
    const res = await apiFetch('/api/production/batches');
    if (res.ok) {
      const json = await res.json();
      if (Array.isArray(json.batches)) {
        batchesData = json.batches;
        renderOwnerBatchTable();
      }
    }
  } catch (err) {
    console.warn("Failed fetching batches:", err.message);
  }
}

let storeStatusData = {
  isStoreOpened: false,
  openedAt: null,
  openedBy: null,
  closedAt: null,
  activeBatches: [],
  activeBatch: null,
  closeDayRecord: null
};

function setActiveBatchesState(list, fallbackSingle = null) {
  let normalized = [];
  if (Array.isArray(list)) {
    normalized = list.filter(b => b && typeof b === 'object');
  } else if (fallbackSingle && typeof fallbackSingle === 'object') {
    normalized = [fallbackSingle];
  }
  activeBatchesData = normalized;
  storeStatusData.activeBatches = normalized;
  storeStatusData.activeBatch = normalized[0] || null;
  activeBatchData = normalized[0] || null;
  if (editingBatchId && !normalized.some(b => b.id === editingBatchId || b.batchId === editingBatchId)) {
    editingBatchId = null;
  }
}

function getEditingBatch() {
  if (!editingBatchId) return null;
  return activeBatchesData.find(b => b.id === editingBatchId || b.batchId === editingBatchId) || null;
}

async function fetchStoreStatus() {
  try {
    const res = await apiFetch('/api/production/status');
    if (res.ok) {
      const json = await res.json();
      if (json) {
        storeStatusData.isStoreOpened = Boolean(json.isStoreOpened);
        storeStatusData.openedAt = json.openedAt || null;
        storeStatusData.openedBy = json.openedBy || null;
        storeStatusData.closedAt = json.closedAt || null;
        storeStatusData.closeDayRecord = json.closeDayRecord || null;
        setActiveBatchesState(json.activeBatches, json.activeBatch);
      }
    }
  } catch (err) {
    console.warn("Failed fetching store status:", err.message);
  }
}

// --- Store State Helpers ---
function getStoreOpenedState() {
  return Boolean(storeStatusData && storeStatusData.isStoreOpened);
}

function setStoreOpenedState(opened, timeStr = null, openedBy = null) {
  storeStatusData.isStoreOpened = opened;
  if (opened && timeStr) {
    storeStatusData.openedAt = timeStr;
  } else if (!opened) {
    storeStatusData.openedAt = null;
  }
  if (openedBy) storeStatusData.openedBy = openedBy;
  renderKitchenStoreState();
  renderKitchenStockStatus();
  renderOwnerStoreStatus();
}

function renderKitchenStoreState() {
  const isOpened = getStoreOpenedState();
  const shellEl = document.getElementById('kitchenShellContainer');
  const closedEl = document.getElementById('kStoreClosedState');
  const openEl = document.getElementById('kStoreOpenState');
  const badge = document.getElementById('storeBadgeHeader');
  const savedTime = escHtml(storeStatusData.openedAt || 'Hari Ini');

  if (shellEl) {
    shellEl.classList.toggle('max-w-4xl', isOpened);
    shellEl.classList.toggle('max-w-2xl', !isOpened);
  }

  if (isOpened) {
    if (closedEl) closedEl.classList.add('hidden');
    if (openEl) openEl.classList.remove('hidden');
    if (badge) {
      badge.className = "text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 flex items-center gap-1";
      badge.innerHTML = `<span class="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span> Toko Dibuka (${savedTime})`;
    }
  } else {
    if (closedEl) closedEl.classList.remove('hidden');
    if (openEl) openEl.classList.add('hidden');
    if (badge) {
      badge.className = "text-xs font-bold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 flex items-center gap-1";
      badge.innerHTML = `<span class="w-2 h-2 rounded-full bg-amber-500"></span> Toko Belum Dibuka`;
    }
  }

  const closeBtnStage1 = document.getElementById('btnCloseStoreStage1');
  if (closeBtnStage1) {
    if (activeBatchesData.length > 0) {
      closeBtnStage1.disabled = true;
      closeBtnStage1.classList.add('opacity-50', 'cursor-not-allowed');
      closeBtnStage1.title = `Selesaikan atau batalkan ${activeBatchesData.length} batch aktif terlebih dahulu sebelum menutup toko`;
    } else {
      closeBtnStage1.disabled = false;
      closeBtnStage1.classList.remove('opacity-50', 'cursor-not-allowed');
      closeBtnStage1.title = 'Tutup toko dan simpan hitungan stok akhir';
    }
  }
  renderActiveBatchesQueue();
  updateCloseStoreAllocateButtonState();
}

function renderOwnerStoreStatus() {
  const pill = document.getElementById('ownerStoreStatusPill');
  const banner = document.getElementById('ownerStoreStatusBanner');

  const isOpened = getStoreOpenedState();
  const openedAt = escHtml(storeStatusData.openedAt || '-');
  const openedBy = escHtml(storeStatusData.openedBy || 'Karyawan');
  const closedAt = escHtml(storeStatusData.closedAt || '-');
  const closeRec = storeStatusData.closeDayRecord;
  const activeList = Array.isArray(storeStatusData.activeBatches) ? storeStatusData.activeBatches : [];

  // Update Sidebar Status Pill
  if (pill) {
    if (isOpened) {
      const batchSuffix = activeList.length > 0 ? ` • ${activeList.length} Batch` : '';
      pill.className = "text-[11px] font-bold px-2.5 py-1 rounded-xl bg-emerald-100 text-emerald-800 flex items-center gap-1.5 border border-emerald-200 shadow-2xs";
      pill.innerHTML = `<span class="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span> <span>Shift Aktif (${openedAt})${batchSuffix}</span>`;
    } else {
      const closedTime = escHtml(closeRec?.closedAt || storeStatusData.closedAt || 'Standby');
      pill.className = "text-[11px] font-bold px-2.5 py-1 rounded-xl bg-slate-100 text-slate-700 flex items-center gap-1.5 border border-slate-200";
      pill.innerHTML = `<span class="w-2 h-2 rounded-full bg-slate-400"></span> <span>${closeRec ? `Shift Ditutup (${closedTime})` : 'Outlet Standby'}</span>`;
    }
  }

  // Update Summary Tab Status Banner
  if (banner) {
    if (isOpened) {
      const activeBadgesHtml = activeList.length > 0
        ? `
          <div class="mt-3 pt-3 border-t border-emerald-200/80 flex flex-wrap items-center gap-2">
            <span class="text-[11px] font-black text-emerald-900">🔥 Sedang Berjalan di Dapur (${activeList.length} Batch):</span>
            ${activeList.map(b => {
              const stLabel = b.status === 'COOKED_WAITING_ALLOCATION' ? 'Siap Simpan Stok' : 'Sedang Dimasak';
              const stCls = b.status === 'COOKED_WAITING_ALLOCATION'
                ? 'bg-blue-100 text-blue-800 border-blue-200'
                : 'bg-amber-100 text-amber-800 border-amber-200';
              return `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-bold bg-white border border-emerald-200 text-slate-800 shadow-2xs">
                <span>${escHtml(b.productName || 'Menu')}</span>
                <span class="text-slate-500 font-semibold">${Number(b.targetOutput) || 0} Pcs</span>
                <span class="px-1.5 py-0.5 rounded-md text-[10px] border ${stCls}">${stLabel}</span>
              </span>`;
            }).join('')}
          </div>
        `
        : '';

      banner.className = "bg-gradient-to-r from-emerald-50/90 to-teal-50/60 border border-emerald-200 rounded-3xl p-5 shadow-sm transition-all";
      banner.innerHTML = `
        <div class="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <div class="flex items-center gap-2 flex-wrap">
              <h4 class="font-bold text-slate-800 text-sm sm:text-base">Operasional Outlet &amp; Production Line Aktif</h4>
              <span class="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200 uppercase tracking-wider animate-pulse">Live Shift</span>
            </div>
            <p class="text-xs text-slate-600 mt-0.5">Shift dibuka pukul <strong class="text-slate-800">${openedAt}</strong> • PIC: <strong class="text-slate-800">${openedBy}</strong>.</p>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <span class="text-xs font-semibold px-3 py-1.5 rounded-xl bg-white text-emerald-800 border border-emerald-200 flex items-center gap-1.5 shadow-2xs">
              <span class="w-2 h-2 rounded-full bg-emerald-500 animate-ping"></span> ${activeList.length > 0 ? `${activeList.length} Batch Aktif` : 'Production Active'}
            </span>
          </div>
        </div>
        ${activeBadgesHtml}
      `;
    } else if (closeRec) {
      const isCocok = closeRec.difference === 0;
      const closedBy = escHtml(closeRec.closedBy || 'Karyawan');
      banner.className = "bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-3 transition-all";
      banner.innerHTML = `
        <div class="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <div class="flex items-center gap-2 flex-wrap">
              <h4 class="font-bold text-slate-800 text-sm sm:text-base">End-of-Day Reconciliation Report</h4>
              <span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold ${isCocok ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' : 'bg-amber-100 text-amber-800 border border-amber-200'}">
                ${isCocok ? '✓ Reconciled (0 Variance)' : 'Variance Detected'}
              </span>
            </div>
            <p class="text-xs text-slate-500 mt-0.5">Closing pukul <strong class="text-slate-700">${escHtml(closeRec.closedAt)}</strong> (${escHtml(closeRec.date || 'Hari Ini')}) • PIC: <strong class="text-slate-700">${closedBy}</strong>.</p>
          </div>
          <span class="text-xs font-bold text-slate-600 bg-slate-100 px-3 py-1.5 rounded-xl border border-slate-200">
            Shift Closed
          </span>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          <div class="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
            <span class="text-slate-400 text-[10px] block font-medium uppercase tracking-wider">Outlet Stock:</span>
            <span class="font-bold text-slate-800 text-sm">${Number(closeRec.physicalKedai) || 0} Pcs</span>
          </div>
          <div class="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
            <span class="text-slate-400 text-[10px] block font-medium uppercase tracking-wider">Buffer Freezer:</span>
            <span class="font-bold text-slate-800 text-sm">${Number(closeRec.physicalFreezer) || 0} Pcs</span>
          </div>
          <div class="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
            <span class="text-slate-400 text-[10px] block font-medium uppercase tracking-wider">Physical Count:</span>
            <span class="font-black text-[#0F2C59] text-sm">${Number(closeRec.totalPhysical) || 0} Pcs</span>
          </div>
          <div class="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
            <span class="text-slate-400 text-[10px] block font-medium uppercase tracking-wider">Stock Variance:</span>
            <span class="font-black text-sm ${isCocok ? 'text-emerald-600' : 'text-amber-600'}">
              ${isCocok ? '0 Pcs (Matched)' : `${closeRec.difference > 0 ? '+' : ''}${closeRec.difference} Pcs`}
            </span>
          </div>
        </div>

        ${closeRec.notes ? `<div class="text-[11px] text-slate-500 pt-1 italic">Closing Notes: "${escHtml(closeRec.notes)}"</div>` : ''}
      `;
    } else {
      banner.className = "bg-white rounded-3xl border border-slate-200 p-5 shadow-sm transition-all";
      banner.innerHTML = `
        <div>
          <h4 class="font-bold text-slate-800 text-sm sm:text-base">Outlet &amp; Kitchen Belum Beroperasi</h4>
          <p class="text-xs text-slate-500 mt-0.5">Menunggu tim operasional membuka shift harian untuk mengaktifkan pencatatan produksi &amp; stok.</p>
        </div>
      `;
    }
  }
}

// --- Smooth Floating Toast Notification ---
function showToast(title, message, type = 'success') {
  let toastContainer = document.getElementById('toastContainer');
  if (!toastContainer) {
    toastContainer = document.createElement('div');
    toastContainer.id = 'toastContainer';
    toastContainer.className = 'fixed top-5 right-5 z-[70] flex flex-col gap-2 pointer-events-none max-w-sm w-full px-4';
    document.body.appendChild(toastContainer);
  }

  const toast = document.createElement('div');
  const bgStyles = type === 'success'
    ? 'bg-emerald-600 text-white'
    : type === 'warning'
    ? 'bg-amber-600 text-white'
    : 'bg-[#0F2C59] text-white';

  toast.className = `${bgStyles} shadow-2xl rounded-2xl p-4 flex items-start gap-3 pointer-events-auto transform transition-all duration-300 translate-y-[-20px] opacity-0 border border-white/20`;

  const tr = (s) => (window.jeolI18n ? window.jeolI18n.translateText(s) : s);
  const icon = type === 'success' ? '✓' : (type === 'warning' ? '⚠️' : 'ℹ️');
  toast.innerHTML = `
    <div class="text-lg font-black shrink-0">${icon}</div>
    <div class="flex-1 min-w-0">
      <div class="font-bold text-sm leading-snug">${escHtml(tr(title))}</div>
      ${message ? `<div class="text-xs text-white/90 mt-0.5 leading-snug">${escHtml(tr(message))}</div>` : ''}
    </div>
  `;

  toastContainer.appendChild(toast);

  requestAnimationFrame(() => {
    toast.classList.remove('translate-y-[-20px]', 'opacity-0');
    toast.classList.add('translate-y-0', 'opacity-100');
  });

  setTimeout(() => {
    toast.classList.add('opacity-0', 'translate-y-[-10px]');
    setTimeout(() => {
      toast.remove();
    }, 300);
  }, 3500);
}

// --- Live Kitchen Stock Status & Recommendation (Real DB Values Only) ---
function renderKitchenStockStatus() {
  const container = document.getElementById('kitchenStockCardsContainer');
  const badge = document.getElementById('kitchenStockUpdatedBadge');
  const recText = document.getElementById('kitchenRecommendationText');
  if (!container) return;

  const recipeEntries = Object.values(recipesData && Object.keys(recipesData).length ? recipesData : {});
  const items = recipeEntries.map(r => {
    let totalStock = 0;
    if (locationsData) {
      const kQty = matchLocationQty(locationsData.kedai_outlet?.items, r.key, r.name) || 0;
      const fQty = matchLocationQty(locationsData.freezer_produk_jadi?.items, r.key, r.name) || 0;
      totalStock = kQty + fQty;
    } else if (productsData[r.key]) {
      totalStock = Number(productsData[r.key].currentStock) || 0;
    }

    const minSafe = 25;
    let status = 'AMAN ✓';
    let borderClass = 'border border-slate-200 hover:border-slate-300 bg-white';
    let badgeClass = 'bg-emerald-100 text-emerald-800';
    let numClass = 'text-slate-800';

    if (totalStock <= 0) {
      status = 'KOSONG';
      borderClass = 'border-2 border-rose-300 hover:border-rose-400 bg-white';
      badgeClass = 'bg-rose-100 text-rose-800';
      numClass = 'text-rose-600';
    } else if (totalStock <= 15) {
      status = 'KRITIS!';
      borderClass = 'border-2 border-rose-300 hover:border-rose-400 bg-white';
      badgeClass = 'bg-rose-100 text-rose-800';
      numClass = 'text-rose-600';
    } else if (totalStock <= 30) {
      status = 'MENIPIS';
      borderClass = 'border border-amber-300 hover:border-amber-400 bg-white';
      badgeClass = 'bg-amber-100 text-amber-800';
      numClass = 'text-amber-600';
    }

    return {
      key: r.key,
      name: r.name,
      perBatch: r.perBatch || 100,
      stock: totalStock,
      minSafe,
      status,
      borderClass,
      badgeClass,
      numClass
    };
  });

  if (items.length === 0) {
    container.innerHTML = `<div class="col-span-full text-center text-xs text-slate-500 py-4">Belum ada menu aktif. Owner dapat menambahkan resep di portal Owner.</div>`;
  } else {
    container.innerHTML = items.map(p => `
      <div onclick="selectMenuCard('${escHtml(p.key)}')" class="cursor-pointer p-3.5 rounded-xl shadow-2xs transition ${p.borderClass}">
        <div class="flex justify-between items-start gap-1">
          <span class="text-xs sm:text-sm font-bold text-slate-700">${escHtml(p.name)}</span>
          <span class="text-[10px] font-extrabold px-2 py-0.5 rounded shrink-0 ${p.badgeClass}">${p.status}</span>
        </div>
        <div class="text-2xl font-black mt-1.5 ${p.numClass}">
          ${p.stock} <span class="text-sm font-semibold text-slate-500">Pcs</span>
        </div>
      </div>
    `).join('');
  }

  if (badge) {
    const latestBatch = batchesData && batchesData.length ? batchesData[0] : null;
    if (latestBatch && latestBatch.time) {
      badge.textContent = `Diperbarui: ${latestBatch.time}`;
    } else {
      badge.textContent = `Diperbarui: Hari Ini ${getLiveTimeWib()}`;
    }
  }

  if (recText) {
    if (items.length === 0) {
      recText.innerHTML = `<strong>Saran Dapur:</strong> Belum ada daftar menu tersedia.`;
      return;
    }
    const sorted = [...items].sort((a, b) => a.stock - b.stock);
    const lowest = sorted[0];

    if (lowest && lowest.stock <= 30) {
      recText.innerHTML = `<strong>Saran Dapur:</strong> Stok <strong>${escHtml(lowest.name)}</strong> tersisa <strong>${lowest.stock} Pcs</strong>. Disarankan membuat <strong>${lowest.perBatch} Pcs ${escHtml(lowest.name)}</strong> berikutnya.`;
    } else {
      recText.innerHTML = `<strong>Saran Dapur:</strong> Seluruh menu berstatus <strong>AMAN ✓</strong> (${sorted.map(s => `${escHtml(s.name)}: ${s.stock} Pcs`).join(', ')}).`;
    }
  }
}

function updateCycleDOM() {
  updateLiveDates();
  const elAwal = document.getElementById('cycleStokAwal');
  const elMasuk = document.getElementById('cycleProduksiMasuk');
  const elJual = document.getElementById('cyclePenjualanKeluar');
  const elSampel = document.getElementById('cycleSampelKeluar');
  const elAkhir = document.getElementById('cycleStokAkhir');
  const elFormulaText = document.getElementById('cycleFormulaText');
  const elOpnameBadge = document.getElementById('cycleOpnameBadge');

  const stokAwal = Number(cycleData.stokAwal) || 0;
  const masuk = Number(cycleData.masukProduksi) || 0;
  const keluarJual = Number(cycleData.keluarPenjualanRandu) || 0;
  const keluarSampel = Number(cycleData.keluarSampel) || 0;
  const sisaAkhir = Number(cycleData.sisaAkhirBuku) || 0;

  if (elAwal) elAwal.innerHTML = `${stokAwal} <span class="text-xs font-normal">Pcs</span>`;
  if (elMasuk) elMasuk.innerHTML = `+${masuk} <span class="text-xs font-normal">Pcs</span>`;
  if (elJual) elJual.innerHTML = `-${keluarJual} <span class="text-xs font-normal">Pcs</span>`;
  if (elSampel) elSampel.innerHTML = `-${keluarSampel} <span class="text-xs font-normal">Pcs</span>`;
  if (elAkhir) elAkhir.innerHTML = `${sisaAkhir} <span class="text-xs font-normal">Pcs</span>`;

  if (elFormulaText) {
    elFormulaText.innerHTML = `Balance = ${stokAwal} (Opening) + ${masuk} (Inbound) - ${keluarJual} (Sell-Through) - ${keluarSampel} (Sampling) = <strong>${sisaAkhir} Pcs</strong>`;
  }
  if (elOpnameBadge) {
    const diff = cycleData.selisih !== undefined ? Number(cycleData.selisih) : ((Number(cycleData.totalFisikHitung) || 0) - sisaAkhir);
    if (diff === 0) {
      elOpnameBadge.className = "text-emerald-700 font-bold bg-emerald-100/60 px-2.5 py-0.5 rounded-lg flex items-center gap-1";
      elOpnameBadge.innerHTML = `<span>✓ Ledger Reconciled (0 Variance)</span>`;
    } else {
      elOpnameBadge.className = "text-amber-700 font-bold bg-amber-100/60 px-2.5 py-0.5 rounded-lg flex items-center gap-1";
      elOpnameBadge.innerHTML = `<span>⚠️ Stock Variance: ${diff > 0 ? '+' : ''}${diff} Pcs</span>`;
    }
  }
}

// --- Authentication ---
let selectedLoginRole = 'karyawan';

function showLoginScreenStep(step = 'password') {
  const isPasswordStep = step === 'password';
  const shell = document.getElementById('loginShellContainer');
  if (shell) {
    shell.classList.remove('max-w-4xl', 'max-w-md');
    shell.classList.add(isPasswordStep ? 'max-w-4xl' : 'max-w-md');
  }

  const mascotPanel = document.getElementById('loginMascotPanel');
  if (mascotPanel) {
    mascotPanel.classList.toggle('hidden', !isPasswordStep);
  }

  const compactHeader = document.getElementById('loginCompactHeader');
  if (compactHeader) {
    compactHeader.classList.toggle('hidden', isPasswordStep);
  }

  const formCol = document.getElementById('loginFormColumn');
  if (formCol) {
    formCol.classList.remove('md:col-span-7', 'md:col-span-12');
    formCol.classList.add(isPasswordStep ? 'md:col-span-7' : 'md:col-span-12');
  }

  document.getElementById('loginStepPassword')?.classList.toggle('hidden', step !== 'password');
  document.getElementById('loginStepRole')?.classList.toggle('hidden', step !== 'role');
  document.getElementById('loginStepPin')?.classList.toggle('hidden', step !== 'pin');

  if (step === 'password') {
    document.getElementById('loginPwAlert')?.classList.add('hidden');
    const pinInput = document.getElementById('pinInput');
    if (pinInput) pinInput.value = '';
    const emailInput = document.getElementById('loginEmailInput');
    if (emailInput && !document.getElementById('screenLogin')?.classList.contains('hidden')) {
      setTimeout(() => emailInput.focus(), 50);
    }
  } else if (step === 'role') {
    const pinInput = document.getElementById('pinInput');
    if (pinInput) pinInput.value = '';
    document.getElementById('loginPinAlert')?.classList.add('hidden');
  } else if (step === 'pin') {
    document.getElementById('loginPinAlert')?.classList.add('hidden');
    const pinInput = document.getElementById('pinInput');
    if (pinInput) {
      pinInput.value = '';
      pinInput.focus();
    }
  }
}

function togglePasswordVisibility() {
  const pwInput = document.getElementById('loginPasswordInput');
  const btn = document.getElementById('btnTogglePwVisibility');
  if (!pwInput || !btn) return;
  const showing = pwInput.type === 'text';
  pwInput.type = showing ? 'password' : 'text';
  btn.setAttribute('aria-pressed', String(!showing));
  btn.innerHTML = showing
    ? `<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178z"/><path stroke-linecap="round" stroke-linejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/></svg>`
    : `<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M3.98 8.223A10.477 10.477 0 001.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.45 10.45 0 0112 4.5c4.756 0 8.773 3.162 10.065 7.498a10.523 10.523 0 01-4.293 5.774M6.228 6.228L3 3m3.228 3.228l3.65 3.65m7.894 7.894L21 21m-3.228-3.228l-3.65-3.65m0 0a3 3 0 10-4.243-4.243m4.242 4.242L9.88 9.88"/></svg>`;
}

let lastRecoveredEmail = '';
let lastResetOwnerPin = '';

async function copyTextValue(text, successTitle = 'Disalin', successMsg = 'Berhasil disalin.', fallbackTitle = 'Salin Manual') {
  const value = String(text ?? '').trim();
  if (!value) return;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(value);
    } else {
      const ta = document.createElement('textarea');
      ta.value = value;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    showToast(successTitle, successMsg, 'success');
  } catch {
    showToast(fallbackTitle, `Catat manual: ${value}`, 'info');
  }
}

async function copyRecoveryCode(elementId) {
  const code = document.getElementById(elementId)?.textContent?.trim();
  if (!code) return;
  await copyTextValue(
    code,
    'Code Copied',
    `Recovery code ${code} copied. Keep it in a safe place.`,
    'Save Recovery Code'
  );
}

function openForgotPasswordModal() {
  const modal = document.getElementById('modalForgotPassword');
  if (!modal) return;
  const loginEmail = (document.getElementById('loginEmailInput')?.value || '').trim();
  const emailEl = document.getElementById('forgotEmailInput');
  const codeEl = document.getElementById('forgotRecoveryCodeInput');
  const pwEl = document.getElementById('forgotNewPwInput');
  const revokeEl = document.getElementById('forgotRevokeDevicesCheckbox');
  const alertEl = document.getElementById('forgotPwModalAlert');
  const formView = document.getElementById('forgotPwFormView');
  const successView = document.getElementById('forgotPwSuccessView');

  lastRecoveredEmail = '';
  if (emailEl) emailEl.value = loginEmail;
  if (codeEl) codeEl.value = '';
  if (pwEl) pwEl.value = '';
  if (revokeEl) revokeEl.checked = false;
  if (alertEl) alertEl.classList.add('hidden');
  if (formView) formView.classList.remove('hidden');
  if (successView) successView.classList.add('hidden');

  modal.classList.remove('hidden');
  setTimeout(() => (loginEmail ? codeEl : emailEl)?.focus(), 50);
}

function closeForgotPasswordModal() {
  document.getElementById('modalForgotPassword')?.classList.add('hidden');
}

function showForgotPasswordHelp() {
  openForgotPasswordModal();
}

async function handleResetPasswordWithRecovery() {
  const emailEl = document.getElementById('forgotEmailInput');
  const codeEl = document.getElementById('forgotRecoveryCodeInput');
  const pwEl = document.getElementById('forgotNewPwInput');
  const revokeEl = document.getElementById('forgotRevokeDevicesCheckbox');
  const alertEl = document.getElementById('forgotPwModalAlert');

  const identifier = (emailEl?.value || '').trim();
  const recoveryCode = (codeEl?.value || '').trim();
  const newPassword = pwEl?.value || '';
  const revokeOtherDevices = Boolean(revokeEl?.checked);

  if (!identifier || !recoveryCode || !newPassword) {
    if (alertEl) {
      alertEl.textContent = 'Email / username, recovery code, and new password are required.';
      alertEl.classList.remove('hidden');
    }
    return;
  }
  if (newPassword.length < 6) {
    if (alertEl) {
      alertEl.textContent = 'New password must be at least 6 characters.';
      alertEl.classList.remove('hidden');
    }
    return;
  }

  return withButtonLock('btnSubmitForgotRecovery', async () => {
    try {
      const res = await fetch('/api/auth/reset-password-recovery', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, recoveryCode, newPassword, revokeOtherDevices })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        if (alertEl) {
          alertEl.textContent = json.message || 'Failed to reset password. Check your email & recovery code.';
          alertEl.classList.remove('hidden');
        }
        return;
      }

      if (alertEl) alertEl.classList.add('hidden');
      lastRecoveredEmail = json.email || identifier;
      const newCodeEl = document.getElementById('forgotNewRecoveryCode');
      if (newCodeEl) newCodeEl.textContent = json.recoveryCode || '';
      document.getElementById('forgotPwFormView')?.classList.add('hidden');
      document.getElementById('forgotPwSuccessView')?.classList.remove('hidden');
      if (pwEl) pwEl.value = '';
      if (codeEl) codeEl.value = '';
    } catch (err) {
      if (alertEl) {
        alertEl.textContent = 'Unable to connect to the server. Please check your connection.';
        alertEl.classList.remove('hidden');
      }
    }
  });
}

function finishForgotPasswordFlow() {
  closeForgotPasswordModal();
  const loginEmailEl = document.getElementById('loginEmailInput');
  const loginPwEl = document.getElementById('loginPasswordInput');
  if (loginEmailEl && lastRecoveredEmail) {
    loginEmailEl.value = lastRecoveredEmail;
  }
  if (loginPwEl) {
    loginPwEl.value = '';
    setTimeout(() => loginPwEl.focus(), 50);
  }
  showToast('Password Reset', 'Please sign in using your new password.', 'success');
}

function openForgotPinModal() {
  const modal = document.getElementById('modalForgotPin');
  if (!modal) return;
  const emailEl = document.getElementById('forgotPinEmailInput');
  const pwEl = document.getElementById('forgotPinPasswordInput');
  const newPinEl = document.getElementById('forgotPinNewInput');
  const alertEl = document.getElementById('forgotPinModalAlert');
  const formView = document.getElementById('forgotPinFormView');
  const successView = document.getElementById('forgotPinSuccessView');

  lastResetOwnerPin = '';
  const rememberedEmail = (document.getElementById('loginEmailInput')?.value || '').trim();
  if (emailEl && !emailEl.value.trim()) emailEl.value = rememberedEmail;
  if (pwEl) pwEl.value = '';
  if (newPinEl) newPinEl.value = '';
  if (alertEl) {
    alertEl.textContent = '';
    alertEl.classList.add('hidden');
  }
  if (formView) formView.classList.remove('hidden');
  if (successView) successView.classList.add('hidden');

  modal.classList.remove('hidden');
  setTimeout(() => (emailEl?.value.trim() ? pwEl : emailEl)?.focus(), 50);
}

function closeForgotPinModal() {
  const pwEl = document.getElementById('forgotPinPasswordInput');
  if (pwEl) pwEl.value = '';
  lastResetOwnerPin = '';
  document.getElementById('modalForgotPin')?.classList.add('hidden');
}

async function handleResetOwnerPin() {
  const emailEl = document.getElementById('forgotPinEmailInput');
  const pwEl = document.getElementById('forgotPinPasswordInput');
  const newPinEl = document.getElementById('forgotPinNewInput');
  const alertEl = document.getElementById('forgotPinModalAlert');

  const identifier = (emailEl?.value || '').trim();
  const password = pwEl?.value || '';
  const customPin = (newPinEl?.value || '').trim();

  if (!identifier || !password) {
    if (alertEl) {
      alertEl.textContent = 'Owner email / username and password are required.';
      alertEl.classList.remove('hidden');
    }
    return;
  }
  if (customPin && !/^\d{4}$/.test(customPin)) {
    if (alertEl) {
      alertEl.textContent = 'New PIN must be exactly 4 digits (or leave blank to auto-generate).';
      alertEl.classList.remove('hidden');
    }
    return;
  }

  return withButtonLock('btnSubmitForgotPin', async () => {
    try {
      const res = await fetch('/api/auth/reset-owner-pin', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password, customPin })
      });
      const json = await res.json();

      if (res.status === 403 && json.code === 'DEVICE_NOT_AUTHORIZED') {
        closeForgotPinModal();
        currentDeviceAuthorized = false;
        showLoginScreenStep('password');
        const pwAlert = document.getElementById('loginPwAlert');
        if (pwAlert) {
          pwAlert.textContent = json.message || 'Device not yet authorized. Please sign in with Email & Password.';
          pwAlert.classList.remove('hidden');
        }
        return;
      }

      if (!res.ok || !json.success || !json.generatedPin) {
        if (alertEl) {
          alertEl.textContent = json.message || 'Failed to reset Owner PIN. Check your email and password.';
          alertEl.classList.remove('hidden');
        }
        return;
      }

      if (alertEl) alertEl.classList.add('hidden');
      lastResetOwnerPin = json.generatedPin;
      const codeEl = document.getElementById('forgotPinNewCode');
      if (codeEl) codeEl.textContent = json.generatedPin;
      if (pwEl) pwEl.value = '';
      if (newPinEl) newPinEl.value = '';
      document.getElementById('forgotPinFormView')?.classList.add('hidden');
      document.getElementById('forgotPinSuccessView')?.classList.remove('hidden');
      showToast('Owner PIN Reset', `New PIN ${json.generatedPin} is ready to use.`, 'success');
    } catch (err) {
      if (alertEl) {
        alertEl.textContent = 'Unable to connect to the server. Please check your connection.';
        alertEl.classList.remove('hidden');
      }
    }
  });
}

async function finishForgotPinFlow() {
  const pinToUse = lastResetOwnerPin;
  closeForgotPinModal();
  if (!pinToUse) return;
  selectedLoginRole = 'owner';
  const pinInput = document.getElementById('pinInput');
  if (pinInput) pinInput.value = pinToUse;
  await handlePinLogin();
}

async function handlePasswordLogin() {
  const emailInput = document.getElementById('loginEmailInput');
  const pwInput = document.getElementById('loginPasswordInput');
  const rememberEl = document.getElementById('rememberDeviceCheckbox');
  const alertEl = document.getElementById('loginPwAlert');

  const identifier = (emailInput?.value || '').trim();
  const password = pwInput?.value || '';
  const rememberDevice = rememberEl ? Boolean(rememberEl.checked) : true;

  if (!identifier || !password) {
    if (alertEl) {
      alertEl.textContent = 'Please enter your email / username and password.';
      alertEl.classList.remove('hidden');
    }
    return;
  }

  return withButtonLock('btnPasswordLogin', async () => {
    try {
      const res = await fetch('/api/auth/password-login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password, rememberDevice })
      });
      const json = await res.json();
      if (res.ok && json.success) {
        currentDeviceAuthorized = Boolean(json.deviceAuthorized);
        karyawanPinReady = Boolean(json.karyawanPinReady);
        if (alertEl) alertEl.classList.add('hidden');
        if (pwInput) {
          pwInput.value = '';
          pwInput.type = 'password';
        }
        showLoginScreenStep('role');
        showToast(
          json.persistentDevice ? 'Device Activated (30 Days)' : 'Device Active for This Session',
          'Select Owner or Staff, then enter your 4-digit PIN to sign in.',
          'success'
        );
      } else if (alertEl) {
        alertEl.textContent = json.message || 'Invalid email / username or password.';
        alertEl.classList.remove('hidden');
      }
    } catch (err) {
      if (alertEl) {
        alertEl.textContent = 'Unable to connect to the server. Please check your connection.';
        alertEl.classList.remove('hidden');
      }
    }
  });
}

async function handleLockDevice() {
  const ok = await showConfirmModal(
    'Lock This Device?',
    'This device will return to the Email & Password screen. Staff cannot use quick PIN access until an Owner signs in again.',
    'Yes, Lock Device'
  );
  if (!ok) return;
  await logout(true, true);
  showToast('Device Locked', 'Quick PIN access on this device has been locked.', 'info');
}

function updateKaryawanPinNotice() {
  const noticeEl = document.getElementById('loginKaryawanNoPinNotice');
  if (!noticeEl) return;
  const shouldShow = selectedLoginRole === 'karyawan' && !karyawanPinReady;
  noticeEl.classList.toggle('hidden', !shouldShow);
}

function selectRoleForLogin(role) {
  selectedLoginRole = role;
  showLoginScreenStep('pin');
  updateKaryawanPinNotice();

  document.getElementById('loginOwnerForgotPinWrap')?.classList.toggle('hidden', role !== 'owner');
  document.getElementById('loginKaryawanForgotPinNote')?.classList.toggle('hidden', role !== 'karyawan');

  const titleEl = document.getElementById('loginRoleTitle');
  if (role === 'karyawan') {
    if (titleEl) {
      titleEl.innerText = "Staff";
      titleEl.className = "text-xl font-black text-[#0F2C59]";
    }
  } else {
    if (titleEl) {
      titleEl.innerText = "Owner";
      titleEl.className = "text-xl font-black text-[#B5212A]";
    }
  }
}

function backToRoleSelect() {
  showLoginScreenStep('role');
}

function appendPinDigit(digit) {
  const input = document.getElementById('pinInput');
  if (input && input.value.length < 4) {
    input.value += digit;
    if (input.value.length === 4) {
      handlePinLogin();
    }
  }
}

function clearPinInput() {
  const input = document.getElementById('pinInput');
  if (input) input.value = '';
  const alertEl = document.getElementById('loginPinAlert');
  if (alertEl) alertEl.classList.add('hidden');
}

function backspacePinInput() {
  const input = document.getElementById('pinInput');
  if (input && input.value.length > 0) {
    input.value = input.value.slice(0, -1);
  }
}

async function handlePinLogin() {
  const pinInput = document.getElementById('pinInput');
  const pin = (pinInput?.value || '').trim();
  const alertEl = document.getElementById('loginPinAlert');
  if (!/^\d{4}$/.test(pin)) {
    if (alertEl) {
      alertEl.innerText = "Please enter a 4-digit PIN.";
      alertEl.classList.remove('hidden');
    }
    return;
  }

  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin, role: selectedLoginRole })
    });
    const json = await res.json();
    if (res.ok && json.success && json.user) {
      if (json.karyawanPinReady !== undefined) {
        karyawanPinReady = Boolean(json.karyawanPinReady);
      }
      if (alertEl) alertEl.classList.add('hidden');
      await loginAs(json.user);
    } else if (res.status === 403 && json.code === 'DEVICE_NOT_AUTHORIZED') {
      currentDeviceAuthorized = false;
      karyawanPinReady = false;
      if (pinInput) pinInput.value = '';
      showLoginScreenStep('password');
      const pwAlert = document.getElementById('loginPwAlert');
      if (pwAlert) {
        pwAlert.textContent = json.message || 'Device not yet authorized. Please sign in with Email & Password.';
        pwAlert.classList.remove('hidden');
      }
      showToast('Device Not Authorized', json.message || 'Please sign in with Owner Email & Password first.', 'warning');
    } else if (json.code === 'NO_KARYAWAN_PIN') {
      karyawanPinReady = false;
      updateKaryawanPinNotice();
      if (alertEl) {
        alertEl.innerText = json.message || "No Staff PIN has been created yet.";
        alertEl.classList.remove('hidden');
      }
      if (pinInput) pinInput.value = '';
    } else {
      if (alertEl) {
        alertEl.innerText = json.message || "Invalid PIN.";
        alertEl.classList.remove('hidden');
      }
      if (pinInput) pinInput.value = '';
    }
  } catch (err) {
    if (alertEl) {
      alertEl.innerText = "Unable to connect to the server. Please check your connection.";
      alertEl.classList.remove('hidden');
    }
  }
}

async function loginAs(roleOrUser) {
  const userObj = typeof roleOrUser === 'object' && roleOrUser
    ? roleOrUser
    : { id: '', name: roleOrUser === 'owner' ? 'Owner' : 'Karyawan', role: roleOrUser, mustRotatePin: false, mustChangePassword: false };

  currentUser = userObj;
  currentRole = userObj.role;
  document.getElementById('screenLogin').classList.add('hidden');

  const kBadge = document.getElementById('kitchenOperatorBadge');
  if (kBadge) kBadge.textContent = `Staf: ${userObj.name}`;
  const oName = document.getElementById('ownerUserName');
  if (oName) oName.textContent = userObj.name;

  await Promise.all([
    fetchMasterData(),
    fetchInventorySummary(),
    fetchStoreStatus()
  ]);

  if (currentRole === 'karyawan') {
    document.getElementById('screenKitchen').classList.remove('hidden');
    document.getElementById('screenOwner').classList.add('hidden');
    await fetchBatches();
    renderKitchenMenuCards();
    renderKitchenStoreState();
    renderKitchenStockStatus();
    syncKitchenStageFromActiveBatch();
  } else {
    document.getElementById('screenKitchen').classList.add('hidden');
    document.getElementById('screenOwner').classList.remove('hidden');
    await Promise.all([
      fetchMaterialLogs(),
      fetchBatches(),
      fetchAnomalyActions(),
      fetchAndRenderUsers(),
      fetchAndRenderTrustedDevices()
    ]);
    syncOwnerCredentialsForm();
    updateLiveDates();
    syncOwnerDateRangeUI();
    setOwnerTab('summary');
    renderOwnerStoreStatus();
    renderOwnerKpiCards();
    updateCycleDOM();
    renderOwnerBatchTable();
    renderOwnerInventoryTable();
    renderOwnerBomCards();
    renderOwnerShiftPill();

    const lastBtn = document.getElementById('btnC_last_month');
    if (lastBtn) lastBtn.textContent = `Bulan Lalu (${monthLabel(-1, true)})`;
    setTimeout(() => drawChart(), 150);
    renderOwnerAnalytics();
    startOwnerAutoRefresh();

    if (userObj.mustChangePassword) {
      showToast('Password Awal Aktif', 'Demi keamanan deploy publik, segera ganti Email / Password awal di menu Kelola Akun & PIN.', 'warning');
    } else if (userObj.mustRotatePin) {
      showToast('Keamanan Akun', 'Owner masih memakai PIN awal. Disarankan membuat akun pribadi / ganti PIN di menu Kelola Akun & PIN.', 'warning');
    }
  }
}

async function logout(callServer = true, revokeDevice = false) {
  currentUser = null;
  currentRole = null;
  setActiveBatchesState([]);
  editingBatchId = null;
  stopOwnerAutoRefresh();
  clearAllRevealedUserPins(false);
  if (callServer) {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revokeDevice: Boolean(revokeDevice) })
      });
    } catch {}
  }
  document.getElementById('screenKitchen').classList.add('hidden');
  document.getElementById('screenOwner').classList.add('hidden');
  document.getElementById('screenLogin').classList.remove('hidden');
  closeOwnerMobileSidebar();

  if (revokeDevice) {
    currentDeviceAuthorized = false;
    karyawanPinReady = false;
    showLoginScreenStep('password');
    return;
  }

  let nextStep = currentDeviceAuthorized ? 'role' : 'password';
  try {
    const meRes = await fetch('/api/auth/me', { credentials: 'same-origin' });
    if (meRes.ok) {
      const meJson = await meRes.json();
      currentDeviceAuthorized = Boolean(meJson.deviceAuthorized);
      karyawanPinReady = Boolean(meJson.karyawanPinReady);
      nextStep = meJson.deviceAuthorized ? 'role' : 'password';
    }
  } catch {}
  showLoginScreenStep(nextStep);
}

// --- Kitchen: Helpers & Dynamic Menu Resolution ---
function getAvailableMenusMap() {
  if (recipesData && Object.keys(recipesData).length > 0) {
    return recipesData;
  }
  return LOCAL_MENU_DB;
}

function getActiveMenu(key) {
  const map = getAvailableMenusMap();
  if (map[key]) return map[key];
  const firstKey = Object.keys(map)[0];
  return firstKey ? map[firstKey] : LOCAL_MENU_DB.batagor;
}

function inferMenuCategory(menu) {
  const rawCat = String(menu?.category || '').toLowerCase();
  if (rawCat.includes('batagor')) return 'batagor';
  if (rawCat.includes('cuko') || rawCat.includes('kuah')) return 'cuko';
  if (rawCat.includes('pempek')) return 'pempek';
  const k = String(menu?.key || menu?.name || '').toLowerCase();
  if (k.includes('batagor')) return 'batagor';
  if (k.includes('cuko') || k.includes('kuah')) return 'cuko';
  return 'pempek';
}

function renderKitchenMenuCards() {
  const grid = document.getElementById('menuCardsGrid');
  if (!grid) return;

  const map = getAvailableMenusMap();
  const keys = Object.keys(map);
  if (keys.length === 0) {
    grid.innerHTML = `<div class="col-span-full text-center text-xs text-slate-500 p-4 border border-dashed border-slate-300 rounded-2xl">Belum ada menu aktif. Hubungi Owner untuk menambah resep.</div>`;
    return;
  }

  if (!map[selectedMenuKey]) {
    selectedMenuKey = keys[0];
    const meta = getPrimaryIngredientMeta(map[selectedMenuKey]);
    currentPrimaryQty = meta.stdQty;
    currentTargetPcs = meta.perBatch;
  }

  grid.innerHTML = keys.map(k => {
    const m = map[k];
    const cat = inferMenuCategory({ ...m, key: k });
    const icon = escHtml(m.icon || (cat === 'batagor' ? '🥢' : cat === 'cuko' ? '🥣' : '🥟'));
    const isSelected = k === selectedMenuKey;
    const catLabel = cat === 'batagor' ? 'Batagor' : cat === 'cuko' ? 'Cuko & Kuah' : 'Pempek';
    const iconBg = cat === 'batagor' ? 'bg-amber-100 text-amber-800' : cat === 'cuko' ? 'bg-emerald-100 text-emerald-800' : 'bg-blue-100 text-[#0F2C59]';
    const activeForMenu = activeBatchesData.filter(b => b.productKey === k).length;
    const runningBadge = activeForMenu > 0
      ? `<span class="inline-flex items-center gap-1 text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 mt-1">🔥 Sedang Dimasak (${activeForMenu})</span>`
      : '';

    return `
      <div id="card_${escHtml(k)}" data-key="${escHtml(k)}" data-category="${cat}" onclick="selectMenuCard('${escHtml(k)}')"
        class="card-lift menu-card cursor-pointer touch-target p-4 rounded-2xl transition flex items-center justify-between ${isSelected ? 'border-2 border-[#B5212A] bg-rose-50/50 shadow-md' : 'border-2 border-slate-200 bg-white hover:border-rose-200 hover:shadow-xs'}">
        <div class="flex items-center gap-3">
          <div class="w-11 h-11 rounded-2xl ${iconBg} flex items-center justify-center text-2xl shrink-0 shadow-2xs">${icon}</div>
          <div>
            <div class="font-bold text-slate-800 text-sm sm:text-base">${escHtml(m.name)}</div>
            <div class="text-[11px] text-slate-500">${catLabel} • 1 resep = ${Number(m.perBatch) || 100} Pcs</div>
            ${runningBadge}
          </div>
        </div>
        <span id="check_${escHtml(k)}" class="${isSelected ? '' : 'hidden'} w-6 h-6 rounded-full bg-[#B5212A] text-white text-xs font-black flex items-center justify-center shrink-0">✓</span>
      </div>
    `;
  }).join('');

  filterKitchenCategory(selectedKitchenCategory || 'all');
  updateMenuSummary();
  renderIngredientsList();
}

function resetKitchenStageUiToStep1() {
  const s1 = document.getElementById('stageSelectMenu');
  const s2 = document.getElementById('stageRunning');
  const s3 = document.getElementById('stageFinish');
  const s4 = document.getElementById('stageAllocate');
  if (s1) s1.classList.remove('hidden');
  if (s2) s2.classList.add('hidden');
  if (s3) s3.classList.add('hidden');
  if (s4) s4.classList.add('hidden');

  const stText = document.getElementById('kStepperStageText');
  if (stText) stText.innerText = "Tahap 1: Pilih Menu & Target";
  const b2 = document.getElementById('barStage2');
  const b3 = document.getElementById('barStage3');
  const b4 = document.getElementById('barStage4');
  if (b2) b2.className = "h-2.5 rounded-full bg-slate-200 transition-all";
  if (b3) b3.className = "h-2.5 rounded-full bg-slate-200 transition-all";
  if (b4) b4.className = "h-2.5 rounded-full bg-slate-200 transition-all";
}

function resetStage3ReasonPills() {
  selectedReasons = [];
  document.querySelectorAll('#reasonChipsGroup .reason-pill').forEach(btn => {
    const raw = btn.textContent.replace(/^✓\s*/, '').trim();
    btn.className = "reason-pill touch-target px-3.5 py-2 rounded-xl text-xs font-bold border border-slate-200 bg-white text-slate-600 hover:border-amber-300 transition";
    btn.innerHTML = `<span>${escHtml(raw)}</span>`;
  });
  const customInp = document.getElementById('customReasonInput');
  if (customInp) customInp.value = '';
}

function renderActiveBatchesQueue() {
  const stage1Btn = document.getElementById('btnViewRunningBatchesStage1');
  const stage1BtnText = document.getElementById('stage1RunningBtnText');
  const stage2CountBadge = document.getElementById('stage2RunningCountBadge');
  const stage2Grid = document.getElementById('stage2ActiveBatchesGrid');
  const count = Array.isArray(activeBatchesData) ? activeBatchesData.length : 0;

  if (stage1Btn) {
    if (count > 0) {
      stage1Btn.classList.remove('hidden');
      if (stage1BtnText) stage1BtnText.textContent = `🔥 Lihat Proses Masak (${count}) ➔`;
    } else {
      stage1Btn.classList.add('hidden');
    }
  }

  if (stage2CountBadge) {
    stage2CountBadge.textContent = `${count} Batch`;
  }

  if (!stage2Grid) return;

  if (count === 0) {
    stage2Grid.innerHTML = '';
    return;
  }

  if (count === 1) {
    const b = activeBatchesData[0];
    const id = String(b.id || b.batchId || '');
    const safeId = escHtml(id);
    const isWaitingAlloc = b.status === 'COOKED_WAITING_ALLOCATION';
    const statusBadge = isWaitingAlloc
      ? `<span class="text-xs font-bold px-3 py-1 rounded-full bg-blue-100 text-blue-800 border border-blue-200">Siap Simpan (${Number(b.actual) || 0} Pcs)</span>`
      : `<span class="text-xs font-bold px-3 py-1 rounded-full bg-amber-100 text-amber-800 border border-amber-200">Sedang Dimasak</span>`;
    const primaryLabel = isWaitingAlloc ? 'Simpan Stok' : 'Masak Selesai & Catat Hasil';
    const primaryStage = isWaitingAlloc ? 'allocate' : 'finish';

    stage2Grid.className = 'max-w-lg mx-auto py-2 text-center space-y-5';
    stage2Grid.innerHTML = `
      <div class="inline-flex p-3.5 rounded-full bg-amber-100 text-amber-600 animate-bounce">
        <svg class="w-10 h-10" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>
      </div>
      <div data-active-batch-id="${safeId}">
        <div class="flex items-center justify-center gap-2 mb-2 flex-wrap">
          ${statusBadge}
          <span class="text-xs font-mono font-bold text-[#0F2C59] bg-blue-50 px-2.5 py-1 rounded-lg border border-blue-200">${safeId}</span>
        </div>
        <h4 class="text-2xl font-black text-[#0F2C59]">${escHtml(b.productName || 'Menu')}</h4>
        <p class="text-xs text-slate-500 mt-1">Target: ${Number(b.targetOutput) || 0} Pcs • Mulai ${escHtml(b.startedAt || 'Hari Ini')}</p>
      </div>
      <div class="space-y-2.5">
        <button type="button" onclick="openKitchenBatchStage('${safeId}', '${primaryStage}')" class="touch-target w-full bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-bold rounded-2xl shadow-md transition flex items-center justify-center gap-2 text-sm">
          <span>${primaryLabel}</span>
        </button>
        <button type="button" onclick="handleCancelActiveBatch('${safeId}')" class="w-full py-2 px-4 rounded-xl text-xs font-bold text-rose-600 hover:text-rose-700 hover:bg-rose-50 border border-rose-200 transition">
          Batalkan Batch Ini
        </button>
      </div>
    `;
    return;
  }

  stage2Grid.className = 'grid grid-cols-1 sm:grid-cols-2 gap-4';
  stage2Grid.innerHTML = activeBatchesData.map((b) => {
    const id = String(b.id || b.batchId || '');
    const safeId = escHtml(id);
    const isWaitingAlloc = b.status === 'COOKED_WAITING_ALLOCATION';
    const variantCount = Array.isArray(b.outputs) ? b.outputs.length : 1;
    const statusPill = isWaitingAlloc
      ? `<span class="text-[10px] font-black px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 border border-blue-200">Siap Simpan (${variantCount > 1 ? `${variantCount} Varian • ` : ''}${Number(b.actual) || 0} Pcs)</span>`
      : `<span class="text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">Sedang Dimasak</span>`;
    const primaryLabel = isWaitingAlloc ? 'Simpan Stok' : 'Masak Selesai & Catat Hasil';
    const primaryStage = isWaitingAlloc ? 'allocate' : 'finish';
    const primaryBtnCls = isWaitingAlloc
      ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
      : 'bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white';

    return `
      <div class="rounded-2xl p-4 border-2 border-amber-200/80 bg-gradient-to-b from-amber-50/35 to-white shadow-2xs flex flex-col justify-between gap-3.5 text-left" data-active-batch-id="${safeId}">
        <div>
          <div class="flex items-center justify-between gap-2 flex-wrap mb-1.5">
            <span class="text-[10px] font-mono font-bold text-[#0F2C59] bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200">${safeId}</span>
            ${statusPill}
          </div>
          <div class="font-black text-[#0F2C59] text-base leading-snug">${escHtml(b.productName || 'Menu')}</div>
          <div class="text-xs text-slate-500 mt-1">Target: ${Number(b.targetOutput) || 0} Pcs • Mulai ${escHtml(b.startedAt || 'Hari Ini')}</div>
        </div>
        <div class="flex items-center gap-2 pt-2 border-t border-slate-100">
          <button type="button" onclick="openKitchenBatchStage('${safeId}', '${primaryStage}')" class="flex-1 py-2.5 px-3 rounded-xl text-xs font-bold shadow-xs transition ${primaryBtnCls}">
            ${primaryLabel}
          </button>
          <button type="button" onclick="handleCancelActiveBatch('${safeId}')" title="Batalkan batch yang salah input" class="py-2.5 px-3 rounded-xl text-xs font-bold text-rose-600 hover:text-rose-700 hover:bg-rose-50 border border-rose-200 transition">
            Batal
          </button>
        </div>
      </div>
    `;
  }).join('');
}

function openKitchenStage2Running() {
  if (!activeBatchesData || activeBatchesData.length === 0) {
    returnToKitchenStage1();
    return;
  }
  editingBatchId = null;

  document.getElementById('stageSelectMenu')?.classList.add('hidden');
  document.getElementById('stageRunning')?.classList.remove('hidden');
  document.getElementById('stageFinish')?.classList.add('hidden');
  document.getElementById('stageAllocate')?.classList.add('hidden');

  const stText = document.getElementById('kStepperStageText');
  if (stText) stText.innerText = "Tahap 2: Sedang Memasak";
  document.getElementById('barStage2').className = "h-2.5 rounded-full bg-amber-500 transition-all";
  document.getElementById('barStage3').className = "h-2.5 rounded-full bg-slate-200 transition-all";
  document.getElementById('barStage4').className = "h-2.5 rounded-full bg-slate-200 transition-all";

  renderActiveBatchesQueue();
  const workbench = document.getElementById('kitchenWorkbench');
  if (workbench) {
    workbench.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function updateCloseStoreAllocateButtonState() {
  const closeBtnAlloc = document.getElementById('btnCloseStoreAllocate');
  const saveBtnAlloc = document.getElementById('btnSaveAndFinishBatch');
  const hintEl = document.getElementById('stage4HintText');
  const otherActiveCount = activeBatchesData.filter(b => b.id !== editingBatchId).length;

  if (saveBtnAlloc) {
    const labelSpan = saveBtnAlloc.querySelector('span');
    if (labelSpan) {
      labelSpan.textContent = otherActiveCount > 0
        ? `✓ Simpan Stok Batch Ini (Sisa ${otherActiveCount} Batch Aktif)`
        : '✓ Simpan Stok & Masak Batch Baru';
    }
  }

  if (closeBtnAlloc) {
    if (otherActiveCount > 0) {
      closeBtnAlloc.disabled = true;
      closeBtnAlloc.classList.add('opacity-50', 'cursor-not-allowed');
      closeBtnAlloc.title = `Selesaikan ${otherActiveCount} batch aktif lainnya sebelum menutup toko`;
    } else {
      closeBtnAlloc.disabled = false;
      closeBtnAlloc.classList.remove('opacity-50', 'cursor-not-allowed');
      closeBtnAlloc.title = 'Simpan stok batch ini lalu tutup toko hari ini';
    }
  }

  if (hintEl) {
    hintEl.textContent = otherActiveCount > 0
      ? `💡 Masih ada ${otherActiveCount} batch lain berjalan. Setelah disimpan, Anda akan kembali ke Tahap 2 untuk menyelesaikan batch berikutnya.`
      : '💡 Setelah disimpan, stok langsung bertambah dan siap untuk masak batch berikutnya.';
  }
}

function syncStage1Defaults() {
  const menu = getActiveMenu(selectedMenuKey);
  const meta = getPrimaryIngredientMeta(menu);
  currentPrimaryQty = meta.stdQty;
  currentTargetPcs = meta.perBatch;
  const inp = document.getElementById('primaryWeightInput');
  if (inp) inp.value = formatStockQty(currentPrimaryQty);
  renderPrimaryWeightPresets();
  updateMenuSummary();
  renderIngredientsList();
}

function returnToKitchenStage1(preserveInputs = false) {
  editingBatchId = null;
  resetKitchenStageUiToStep1();
  if (!preserveInputs) syncStage1Defaults();
  renderActiveBatchesQueue();
  renderKitchenMenuCards();
  renderKitchenStoreState();
}

function openKitchenBatchStage(batchId, requestedStage = 'auto') {
  const targetBatch = activeBatchesData.find(b => b.id === batchId || b.batchId === batchId);
  if (!targetBatch) {
    returnToKitchenStage1();
    return;
  }

  editingBatchId = targetBatch.id;
  selectedMenuKey = targetBatch.productKey || selectedMenuKey;
  currentTargetPcs = Number(targetBatch.targetOutput) || 100;

  let resolved = requestedStage;
  if (resolved === 'auto') {
    resolved = targetBatch.status === 'COOKED_WAITING_ALLOCATION' ? 'allocate' : 'running';
  }

  const s1 = document.getElementById('stageSelectMenu');
  const s2 = document.getElementById('stageRunning');
  const s3 = document.getElementById('stageFinish');
  const s4 = document.getElementById('stageAllocate');
  const stText = document.getElementById('kStepperStageText');

  if (resolved === 'allocate') {
    s1?.classList.add('hidden');
    s2?.classList.add('hidden');
    s3?.classList.add('hidden');
    s4?.classList.remove('hidden');

    if (stText) stText.innerText = "Tahap 4: Simpan ke Freezer & Kedai";
    document.getElementById('barStage2').className = "h-2.5 rounded-full bg-amber-500 transition-all";
    document.getElementById('barStage3').className = "h-2.5 rounded-full bg-[#3A86FF] transition-all";
    document.getElementById('barStage4').className = "h-2.5 rounded-full bg-emerald-500 transition-all";

    const idBadge4 = document.getElementById('stage4BatchIdBadge');
    if (idBadge4) idBadge4.textContent = targetBatch.id || '-';
    const outputs = getBatchOutputsList(targetBatch);
    const isMulti = outputs.length > 1;
    const totalActual = outputs.reduce((sum, o) => sum + (Number(o.actual) || 0), 0);

    const prodLabel4 = document.getElementById('stage4ProductLabel');
    if (prodLabel4) {
      prodLabel4.textContent = isMulti
        ? `${outputs.length} Varian (${outputs.map(o => o.productName).join(' + ')})`
        : (outputs[0]?.productName || targetBatch.productName || '-');
    }

    document.getElementById('allocTargetNumber').innerText = totalActual;
    const singleBox4 = document.getElementById('stage4SingleAllocBox');
    const multiBox4 = document.getElementById('stage4MultiAllocBox');

    if (isMulti) {
      singleBox4?.classList.add('hidden');
      multiBox4?.classList.remove('hidden');
      renderStage4MultiAllocations(outputs);
    } else {
      singleBox4?.classList.remove('hidden');
      multiBox4?.classList.add('hidden');
      const defaultKedai = Math.min(totalActual, Math.round(totalActual * 0.3));
      const defaultFreezer = totalActual - defaultKedai;
      const freezerInp = document.getElementById('allocFreezerVal');
      const outletInp = document.getElementById('allocOutletVal');
      if (freezerInp) {
        freezerInp.max = totalActual;
        freezerInp.value = defaultFreezer;
      }
      if (outletInp) {
        outletInp.max = totalActual;
        outletInp.value = defaultKedai;
      }
      checkAllocBalance();
    }
    updateCloseStoreAllocateButtonState();
  } else if (resolved === 'finish') {
    s1?.classList.add('hidden');
    s2?.classList.add('hidden');
    s3?.classList.remove('hidden');
    s4?.classList.add('hidden');

    if (stText) stText.innerText = "Tahap 3: Catat Hasil & Gagal";
    document.getElementById('barStage2').className = "h-2.5 rounded-full bg-amber-500 transition-all";
    document.getElementById('barStage3').className = "h-2.5 rounded-full bg-[#3A86FF] transition-all";
    document.getElementById('barStage4').className = "h-2.5 rounded-full bg-slate-200 transition-all";

    const idBadge3 = document.getElementById('stage3BatchIdBadge');
    if (idBadge3) idBadge3.textContent = targetBatch.id || '-';
    const prodLabel3 = document.getElementById('stage3ProductLabel');
    if (prodLabel3) prodLabel3.textContent = targetBatch.productName || '-';
    const targetEl = document.getElementById('stage3TargetText');
    if (targetEl) targetEl.innerText = `${currentTargetPcs} Pcs`;

    resetStage3ReasonPills();
    initStage3OutputsForBatch(targetBatch);
  } else {
    openKitchenStage2Running();
    return;
  }

  renderActiveBatchesQueue();
  const workbench = document.getElementById('kitchenWorkbench');
  if (workbench) {
    workbench.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function reopenStage3ForActiveBatch() {
  if (!editingBatchId) return;
  openKitchenBatchStage(editingBatchId, 'finish');
}

function syncKitchenStageFromActiveBatch() {
  renderActiveBatchesQueue();
  const editing = getEditingBatch();
  if (editing) {
    openKitchenBatchStage(editing.id, 'auto');
    return;
  }
  if (activeBatchesData && activeBatchesData.length > 0) {
    openKitchenStage2Running();
    return;
  }
  resetKitchenStageUiToStep1();
  const menu = getActiveMenu(selectedMenuKey);
  const meta = getPrimaryIngredientMeta(menu);
  if (!currentPrimaryQty || currentPrimaryQty <= 0) currentPrimaryQty = meta.stdQty;
  currentTargetPcs = Math.max(1, Math.round(meta.perBatch * (currentPrimaryQty / meta.stdQty)));
  const inp = document.getElementById('primaryWeightInput');
  if (inp) inp.value = formatStockQty(currentPrimaryQty);
  renderPrimaryWeightPresets();
  updateMenuSummary();
  renderIngredientsList();
}

// --- Kitchen: Buka Toko (Open Day) ---
async function handleBukaToko() {
  return withButtonLock('btnBukaToko', async () => {
    try {
      const res = await apiFetch('/api/production/open-store', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        showToast("Gagal Membuka Toko", json.message || "Terjadi kesalahan server.", "warning");
        return;
      }

      storeStatusData.isStoreOpened = true;
      storeStatusData.openedAt = json.openedAt || getLiveTimeWib();
      storeStatusData.openedBy = json.openedBy || currentUser?.name || "Karyawan";
      storeStatusData.closeDayRecord = null;
      if (json.cycle) cycleData = json.cycle;

      await Promise.all([fetchInventorySummary(), fetchBatches(), fetchMasterData()]);
      renderKitchenMenuCards();
      renderKitchenStoreState();
      renderKitchenStockStatus();
      renderOwnerStoreStatus();
      syncKitchenStageFromActiveBatch();
      showToast("Toko & Dapur Dibuka", `Jam buka: ${storeStatusData.openedAt}. Selamat bekerja!`, "success");
    } catch (err) {
      showToast("Gagal Terhubung", "Tidak dapat menghubungi server saat membuka toko.", "warning");
    }
  });
}

// --- Kitchen: Menu & Batch Selection ---
function filterKitchenCategory(cat) {
  selectedKitchenCategory = cat || 'all';
  ['all', 'pempek', 'batagor', 'cuko'].forEach(c => {
    const btn = document.getElementById('catBtn_' + c);
    if (!btn) return;
    if (c === selectedKitchenCategory) {
      btn.className = "cat-chip touch-target px-4 py-2 rounded-2xl text-xs font-bold border-2 border-[#B5212A] bg-rose-50 text-[#B5212A] transition flex items-center gap-1.5 shadow-2xs";
    } else {
      btn.className = "cat-chip touch-target px-4 py-2 rounded-2xl text-xs font-bold border-2 border-slate-200 bg-white text-slate-600 hover:border-rose-200 transition flex items-center gap-1.5";
    }
  });

  const cards = document.querySelectorAll('#menuCardsGrid .menu-card');
  cards.forEach(card => {
    const cardCat = card.getAttribute('data-category') || 'pempek';
    if (selectedKitchenCategory === 'all' || cardCat === selectedKitchenCategory) {
      card.classList.remove('hidden');
    } else {
      card.classList.add('hidden');
    }
  });
}

function selectMenuCard(key) {
  const map = getAvailableMenusMap();
  if (!map[key]) return;
  selectedMenuKey = key;

  document.querySelectorAll('#menuCardsGrid .menu-card').forEach(card => {
    const k = card.getAttribute('data-key');
    const check = document.getElementById('check_' + k);
    if (k === key) {
      card.className = "card-lift menu-card cursor-pointer touch-target p-4 rounded-2xl border-2 border-[#B5212A] bg-rose-50/50 shadow-md transition flex items-center justify-between";
      if (check) check.classList.remove('hidden');
    } else {
      card.className = "card-lift menu-card cursor-pointer touch-target p-4 rounded-2xl border-2 border-slate-200 bg-white hover:border-rose-200 hover:shadow-xs transition flex items-center justify-between";
      if (check) check.classList.add('hidden');
    }
  });

  const menu = getActiveMenu(key);
  const meta = getPrimaryIngredientMeta(menu);
  currentPrimaryQty = meta.stdQty;
  currentTargetPcs = meta.perBatch;
  const inp = document.getElementById('primaryWeightInput');
  if (inp) inp.value = formatStockQty(currentPrimaryQty);
  renderPrimaryWeightPresets();

  updateMenuSummary();
  renderIngredientsList();
}

function getPrimaryIngredientMeta(menu) {
  const m = menu || getActiveMenu(selectedMenuKey);
  const first = Array.isArray(m?.ingredients) && m.ingredients.length > 0 ? m.ingredients[0] : null;
  const stdQty = Math.max(0.01, Number(first?.qty) || 1);
  return {
    name: first?.name || 'Bahan Utama',
    stdQty,
    unit: first?.unit || 'Kg',
    perBatch: Math.max(1, Number(m?.perBatch) || 100)
  };
}

function getPrimaryWeightPresets(stdQty) {
  const base = Number(stdQty) || 10;
  let list;
  if (Math.abs(base - 10) < 0.001) {
    list = [2, 5, 10, 15, 20];
  } else if (Math.abs(base - 8) < 0.001) {
    list = [2, 4, 8, 12, 16];
  } else {
    list = [0.25, 0.5, 1, 1.5, 2].map(mult => Number((base * mult).toFixed(2)));
  }
  const seen = new Set();
  return list.filter(v => {
    if (!Number.isFinite(v) || v <= 0) return false;
    const key = formatStockQty(v);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function renderPrimaryWeightPresets() {
  const row = document.getElementById('primaryWeightPresetsRow');
  if (!row) return;
  const menu = getActiveMenu(selectedMenuKey);
  const meta = getPrimaryIngredientMeta(menu);
  const presets = getPrimaryWeightPresets(meta.stdQty);

  row.innerHTML = `<span class="text-xs font-semibold text-slate-500">Pilihan Cepat:</span>` + presets.map(v => {
    const isStd = Math.abs(v - meta.stdQty) < 0.001;
    const isActive = Math.abs((Number(currentPrimaryQty) || 0) - v) < 0.001;
    const cls = isActive
      ? "px-3 py-1.5 rounded-xl border-2 border-[#B5212A] bg-rose-50 text-xs font-bold text-[#B5212A] shadow-2xs transition"
      : "px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:border-[#B5212A] transition";
    const label = `${formatStockQty(v)} ${escHtml(meta.unit)}${isStd ? ' (Standar)' : ''}`;
    return `<button type="button" onclick="setPrimaryWeightPreset(${v})" class="${cls}">${label}</button>`;
  }).join('');
}

function applyPrimaryWeight(val, source = 'top') {
  const menu = getActiveMenu(selectedMenuKey);
  const meta = getPrimaryIngredientMeta(menu);
  const rawStr = String(val ?? '').trim();
  const parsed = parseFloat(rawStr);
  const hasValidNum = Number.isFinite(parsed) && parsed > 0;

  currentPrimaryQty = hasValidNum ? Number(parsed.toFixed(2)) : 0;
  const ratio = hasValidNum ? (currentPrimaryQty / meta.stdQty) : 0;
  currentTargetPcs = hasValidNum ? Math.max(1, Math.round(meta.perBatch * ratio)) : 0;

  const topInp = document.getElementById('primaryWeightInput');
  if (source !== 'top' && topInp) {
    topInp.value = hasValidNum ? formatStockQty(currentPrimaryQty) : rawStr;
  }

  const rowInputs = document.querySelectorAll('#recipeIngredientCards .ingredient-qty-input');
  if (rowInputs.length > 0) {
    rowInputs.forEach(inp => {
      const idx = parseInt(inp.getAttribute('data-index'), 10);
      const ing = (menu.ingredients || [])[idx];
      if (!ing) return;
      if (idx === 0) {
        if (source !== 'row0') {
          inp.value = hasValidNum ? formatStockQty(currentPrimaryQty) : rawStr;
        }
      } else {
        inp.value = hasValidNum ? formatStockQty(ing.qty * ratio) : '0';
      }
    });
    evaluateStage1MaterialStatus();
  } else {
    renderIngredientsList();
  }

  renderPrimaryWeightPresets();
  updateMenuSummary();
}

function handlePrimaryWeightChange(val) {
  applyPrimaryWeight(val, 'top');
}

function modifyPrimaryWeight(delta) {
  const cur = Number(currentPrimaryQty) || 0;
  const next = Math.max(0.5, Number((cur + delta).toFixed(2)));
  const inp = document.getElementById('primaryWeightInput');
  if (inp) inp.value = formatStockQty(next);
  applyPrimaryWeight(next, 'preset');
}

function setPrimaryWeightPreset(val) {
  const next = Math.max(0.1, Number(Number(val).toFixed(2)) || 1);
  const inp = document.getElementById('primaryWeightInput');
  if (inp) inp.value = formatStockQty(next);
  applyPrimaryWeight(next, 'preset');
}

function handleIngredientInputChange(index, val) {
  if (Number(index) === 0) {
    applyPrimaryWeight(val, 'row0');
  } else {
    evaluateStage1MaterialStatus();
  }
}

function handleManualTargetChange(val) {
  const menu = getActiveMenu(selectedMenuKey);
  const meta = getPrimaryIngredientMeta(menu);
  const target = Math.max(1, parseInt(val, 10) || meta.perBatch);
  const weight = Number(((target / meta.perBatch) * meta.stdQty).toFixed(2));
  setPrimaryWeightPreset(weight);
}

function modifyManualTarget(delta) {
  modifyPrimaryWeight(delta >= 0 ? 1 : -1);
}

function setManualTargetPreset(val) {
  handleManualTargetChange(val);
}

function updateTargetPresetButtons() {
  renderPrimaryWeightPresets();
}

function setDirectBatch(num) {
  const menu = getActiveMenu(selectedMenuKey);
  const meta = getPrimaryIngredientMeta(menu);
  setPrimaryWeightPreset(meta.stdQty * (Number(num) || 1));
}

function modifyBatch(delta) {
  modifyPrimaryWeight(delta);
}

function updateMenuSummary() {
  const menu = getActiveMenu(selectedMenuKey);
  const meta = getPrimaryIngredientMeta(menu);
  const target = currentTargetPcs || 0;
  const subEl = document.getElementById('primaryIngredientSubtext');
  const unitEl = document.getElementById('primaryWeightUnit');
  const summaryBatch = document.getElementById('summaryBatchText');
  const summaryWeight = document.getElementById('summaryPrimaryWeightText');
  const summaryTarget = document.getElementById('summaryTargetOutputText');

  if (subEl) {
    subEl.innerText = `${meta.name} • Standar ${formatStockQty(meta.stdQty)} ${meta.unit} = ${meta.perBatch} Pcs`;
  }
  if (unitEl) {
    unitEl.innerText = meta.unit;
  }
  if (summaryBatch) summaryBatch.innerText = menu.name;
  if (summaryWeight) summaryWeight.innerText = `${formatStockQty(currentPrimaryQty)} ${meta.unit} ${meta.name}`;
  if (summaryTarget) summaryTarget.innerText = `~${target} Pcs`;
}

function formatStockQty(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return "0";
  return num.toFixed(2).replace(/\.00$/, '').replace(/(\.[1-9])0$/, '$1');
}

function findRawMaterialLocationItem(locations, ingredientName) {
  if (!locations || !ingredientName) return null;
  const ingName = String(ingredientName).trim().toLowerCase();
  if (!ingName) return null;

  const sources = [
    { locKey: "freezer_dapur", loc: locations.freezer_dapur },
    { locKey: "gudang_kering", loc: locations.gudang_kering }
  ];

  for (const { locKey, loc } of sources) {
    const items = Array.isArray(loc?.items) ? loc.items : [];
    const exact = items.find((i) => String(i?.name || "").trim().toLowerCase() === ingName);
    if (exact) return { locKey, locName: loc.name || locKey, item: exact };
  }

  for (const { locKey, loc } of sources) {
    const items = Array.isArray(loc?.items) ? loc.items : [];
    const matched = items.find((i) => {
      const lName = String(i?.name || "").trim().toLowerCase();
      if (!lName) return false;
      if (ingName.includes("tenggiri") && lName.includes("tenggiri")) return true;
      if (ingName.includes("kulit") && lName.includes("kulit")) return true;
      if (ingName.includes("tapioka") && lName.includes("tapioka")) return true;
      if (ingName.includes("bumbu") && lName.includes("bumbu")) return true;
      if (ingName.includes("tahu") && lName.includes("tahu")) return true;
      if (lName.length >= 4 && (ingName.includes(lName) || lName.includes(ingName))) return true;
      return false;
    });
    if (matched) return { locKey, locName: loc.name || locKey, item: matched };
  }
  return null;
}

function evaluateStage1MaterialStatus() {
  const inputs = document.querySelectorAll('#recipeIngredientCards .ingredient-qty-input');
  const shortages = [];

  inputs.forEach((inp) => {
    const idx = inp.getAttribute('data-index');
    const name = inp.getAttribute('data-name') || '';
    const unit = inp.getAttribute('data-unit') || 'Kg';
    const needed = Math.max(0, parseFloat(inp.value) || 0);
    const card = document.getElementById(`ing_card_${idx}`);
    const dot = document.getElementById(`ing_dot_${idx}`);
    const badge = document.getElementById(`ing_stock_badge_${idx}`);
    if (!badge) return;

    if (!locationsData) {
      badge.className = "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-500 border border-slate-200 mt-1";
      badge.textContent = "Memuat stok gudang...";
      return;
    }

    const matched = findRawMaterialLocationItem(locationsData, name);
    if (!matched || !matched.item) {
      badge.className = "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-500 border border-slate-200 mt-1";
      badge.textContent = "Belum terdaftar di gudang";
      if (card) card.className = "flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 p-3 sm:p-3.5 bg-slate-50 border border-slate-200 rounded-2xl hover:border-blue-300 transition";
      if (dot) dot.className = "w-2.5 h-2.5 rounded-full bg-[#1E4E8C] shrink-0";
      return;
    }

    const avail = Math.max(0, Number(matched.item.qty) || 0);
    const displayUnit = matched.item.unit || unit;

    if (needed <= avail) {
      badge.className = "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 mt-1";
      badge.textContent = `Stok: ${formatStockQty(avail)} ${displayUnit}`;
      if (card) card.className = "flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 p-3 sm:p-3.5 bg-slate-50 border border-slate-200 rounded-2xl hover:border-blue-300 transition";
      if (dot) dot.className = "w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0";
    } else {
      const diff = Number((needed - avail).toFixed(2));
      shortages.push({
        name: matched.item.name,
        ingredientName: name,
        needed,
        avail,
        shortage: diff,
        unit: displayUnit
      });
      badge.className = "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-[#B5212A] border border-rose-200 mt-1";
      badge.textContent = avail <= 0
        ? `Stok Habis (0 ${displayUnit}) • Kurang ${formatStockQty(diff)} ${displayUnit}`
        : `Stok: ${formatStockQty(avail)} ${displayUnit} • Kurang ${formatStockQty(diff)} ${displayUnit}`;
      if (card) card.className = "flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 p-3 sm:p-3.5 bg-rose-50/60 border border-rose-200 rounded-2xl hover:border-rose-300 transition";
      if (dot) dot.className = "w-2.5 h-2.5 rounded-full bg-[#B5212A] shrink-0";
    }
  });

  const banner = document.getElementById('stage1MaterialWarningBanner');
  if (banner) {
    if (shortages.length > 0) {
      const summaryItems = shortages
        .map((s) => `<strong>${escHtml(s.name)}</strong> (stok ${formatStockQty(s.avail)} ${escHtml(s.unit)}, kurang ${formatStockQty(s.shortage)} ${escHtml(s.unit)})`)
        .join(', ');
      banner.classList.remove('hidden');
      banner.innerHTML = `
        <div class="flex items-start gap-2.5">
          <span class="text-base leading-none mt-0.5 shrink-0">⚠️</span>
          <div class="space-y-1">
            <div class="font-bold text-[#B5212A]">Stok bahan baku di sistem belum mencukupi (${shortages.length} bahan)</div>
            <p class="text-[11px] text-rose-900/90 leading-relaxed">
              Kekurangan: ${summaryItems}. Tetap boleh lanjut masak jika bahan fisik tersedia di dapur; selisihnya akan otomatis dicatat untuk Owner.
            </p>
          </div>
        </div>
      `;
    } else {
      banner.classList.add('hidden');
      banner.innerHTML = '';
    }
  }

  return { shortages };
}

function renderIngredientsList() {
  const container = document.getElementById('recipeIngredientCards');
  if (!container) return;
  container.innerHTML = '';

  const menu = getActiveMenu(selectedMenuKey);
  const meta = getPrimaryIngredientMeta(menu);
  const standardYield = meta.perBatch;
  const activeWeight = Number(currentPrimaryQty) > 0 ? Number(currentPrimaryQty) : meta.stdQty;
  const ratio = activeWeight / meta.stdQty;

  (menu.ingredients || []).forEach((ing, index) => {
    const isPrimary = index === 0;
    const totalQty = isPrimary ? formatStockQty(activeWeight) : formatStockQty(ing.qty * ratio);
    const primaryBadge = isPrimary
      ? `<span class="inline-flex items-center px-1.5 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wide bg-amber-100 text-amber-800 border border-amber-200 ml-1.5">Bahan Utama</span>`
      : '';
    const div = document.createElement('div');
    div.id = `ing_card_${index}`;
    div.className = "flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 p-3 sm:p-3.5 bg-slate-50 border border-slate-200 rounded-2xl hover:border-blue-300 transition";
    div.innerHTML = `
      <div class="flex items-start gap-2.5 min-w-0">
        <span id="ing_dot_${index}" class="w-2.5 h-2.5 rounded-full bg-[#1E4E8C] shrink-0 mt-1"></span>
        <div class="min-w-0">
          <div class="flex items-center flex-wrap gap-y-0.5">
            <span class="font-bold text-xs text-slate-800">${escHtml(ing.name)}</span>${primaryBadge}
          </div>
          <span class="text-[10px] text-slate-400 block">Takaran standar: ${formatStockQty(ing.qty)} ${escHtml(ing.unit)} per ${standardYield} Pcs</span>
          <span id="ing_stock_badge_${index}" class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-500 border border-slate-200 mt-1">Memuat stok gudang...</span>
        </div>
      </div>
      <div class="flex items-center gap-1.5 sm:gap-2 shrink-0 ml-auto">
        <span class="text-[11px] text-slate-500 font-semibold hidden sm:inline">Timbangan:</span>
        <input type="number" step="${isPrimary ? '0.5' : '0.01'}" min="0"
          id="ing_input_${index}"
          data-index="${index}"
          data-name="${escHtml(ing.name)}"
          data-unit="${escHtml(ing.unit)}"
          value="${totalQty}"
          onfocus="this.select()"
          oninput="handleIngredientInputChange(${index}, this.value)"
          class="ingredient-qty-input w-20 sm:w-24 p-1.5 sm:p-2 text-right font-black text-xs sm:text-sm text-[#0F2C59] bg-white border-2 ${isPrimary ? 'border-amber-300 focus:border-[#B5212A]' : 'border-slate-200 focus:border-[#3A86FF]'} focus:bg-white rounded-xl shadow-inner transition outline-none" />
        <span class="text-xs text-slate-600 font-bold w-8 text-left">${escHtml(ing.unit)}</span>
      </div>
    `;
    container.appendChild(div);
  });

  evaluateStage1MaterialStatus();
}

function getEditedIngredients() {
  const menu = getActiveMenu(selectedMenuKey);
  const inputs = document.querySelectorAll('#recipeIngredientCards .ingredient-qty-input');
  if (inputs.length > 0) {
    return Array.from(inputs).map(inp => {
      const idx = parseInt(inp.getAttribute('data-index'));
      const originalIng = (menu.ingredients || [])[idx] || {};
      const val = Math.max(0, parseFloat(inp.value) || 0);
      return {
        name: inp.getAttribute('data-name') || originalIng.name,
        qty: val,
        unit: inp.getAttribute('data-unit') || originalIng.unit || 'Kg',
        costPerUnit: originalIng.costPerUnit || 0
      };
    });
  }
  const meta = getPrimaryIngredientMeta(menu);
  const ratio = (Number(currentPrimaryQty) > 0 ? Number(currentPrimaryQty) : meta.stdQty) / meta.stdQty;
  return (menu.ingredients || []).map(ing => ({
    name: ing.name,
    qty: parseFloat((ing.qty * ratio).toFixed(2)),
    unit: ing.unit,
    costPerUnit: ing.costPerUnit || 0
  }));
}

// --- Kitchen: Production Stepper ---
async function handleStartProduction() {
  if (!getStoreOpenedState()) {
    showToast("Toko Belum Dibuka", "Silakan tekan tombol Buka Toko terlebih dahulu.", "warning");
    return;
  }
  if (!Number.isFinite(Number(currentPrimaryQty)) || Number(currentPrimaryQty) <= 0) {
    showToast("Berat Bahan Utama Belum Diisi", "Masukkan berat bahan utama lebih dari 0 terlebih dahulu.", "warning");
    document.getElementById('primaryWeightInput')?.focus();
    return;
  }

  const { shortages } = evaluateStage1MaterialStatus();
  if (shortages.length > 0) {
    const details = shortages
      .map((s) => `• ${s.name}: butuh ${formatStockQty(s.needed)} ${s.unit}, stok sistem ${formatStockQty(s.avail)} ${s.unit} (kurang ${formatStockQty(s.shortage)} ${s.unit})`)
      .join('\n');
    const confirmed = await showConfirmModal(
      'Stok Bahan Baku di Sistem Kurang',
      `${details}\n\nTetap lanjut masak dengan stok fisik di dapur? Selisih bahan akan otomatis dicatat di riwayat stok Owner.`,
      'Tetap Lanjut Masak'
    );
    if (!confirmed) return;
  }

  return withButtonLock('btnStartProduction', async () => {
    const target = Math.max(1, parseInt(currentTargetPcs) || 100);
    const editedIngredients = getEditedIngredients();

    try {
      const res = await apiFetch('/api/production/batch/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productKey: selectedMenuKey,
          targetOutput: target,
          ingredients: editedIngredients
        })
      });
      const json = await res.json();
      if (!res.ok || !json.success || !json.batch) {
        showToast("Gagal Mulai Masak", json.message || "Periksa kembali data batch.", "warning");
        return;
      }
      if (json.locations) {
        locationsData = json.locations;
        renderMultiLocationCards();
      }
      const nextList = Array.isArray(json.activeBatches)
        ? json.activeBatches
        : [...activeBatchesData, json.batch];
      setActiveBatchesState(nextList, json.batch);
      editingBatchId = null;

      syncStage1Defaults();
      renderKitchenMenuCards();
      renderKitchenStoreState();
      renderOwnerStoreStatus();
      openKitchenStage2Running();

      const hasShortage = Array.isArray(json.materialShortages) && json.materialShortages.length > 0;
      showToast(
        "Batch Mulai Dimasak",
        hasShortage
          ? `${json.batch.productName} (${json.batch.id}) sedang berjalan. Selisih ${json.materialShortages.length} bahan baku sudah dicatat untuk Owner.`
          : `${json.batch.productName} (${json.batch.id}) sedang berjalan. Klik 'Masak Batch Baru' jika ingin menambah batch lain bersamaan.`,
        hasShortage ? "warning" : "success"
      );
    } catch (err) {
      showToast("Koneksi Gagal", "Tidak dapat menghubungi server untuk memulai masak.", "warning");
    }
  });
}

async function handleCancelActiveBatch(batchId) {
  const target = activeBatchesData.find(b => b.id === batchId || b.batchId === batchId);
  if (!target) return;

  const confirmed = await showConfirmModal(
    'Batalkan Batch Aktif?',
    `Batch "${target.productName}" (${target.id}) akan dibatalkan dari antrean berjalan dan stok bahan baku yang sudah terpotong akan dikembalikan ke gudang.`,
    'Ya, Batalkan Batch'
  );
  if (!confirmed) return;

  try {
    const res = await apiFetch('/api/production/batch/cancel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ batchId: target.id })
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      showToast("Gagal Membatalkan Batch", json.message || "Terjadi kesalahan server.", "warning");
      return;
    }

    if (json.locations) {
      locationsData = json.locations;
      renderMultiLocationCards();
    }
    setActiveBatchesState(json.activeBatches || []);
    renderKitchenMenuCards();
    renderKitchenStoreState();
    renderIngredientsList();
    if (activeBatchesData.length === 0) {
      returnToKitchenStage1();
    } else if (editingBatchId === target.id || !document.getElementById('stageRunning')?.classList.contains('hidden')) {
      openKitchenStage2Running();
    }
    renderOwnerStoreStatus();
    const refundedCount = Array.isArray(json.refundedMaterials) ? json.refundedMaterials.length : 0;
    showToast(
      "Batch Dibatalkan",
      refundedCount > 0
        ? `${target.productName} (${target.id}) dibatalkan dan ${refundedCount} bahan baku dikembalikan ke stok gudang.`
        : `${target.productName} (${target.id}) telah dihapus dari antrean aktif.`,
      "info"
    );
  } catch (err) {
    showToast("Koneksi Gagal", "Tidak dapat menghubungi server untuk membatalkan batch.", "warning");
  }
}

function handleFinishCooking() {
  const targetId = editingBatchId || activeBatchesData[0]?.id;
  if (!targetId) {
    showToast("Tidak Ada Batch Aktif", "Pilih atau mulai batch terlebih dahulu.", "warning");
    return;
  }
  openKitchenBatchStage(targetId, 'finish');
}

function getBatchOutputsList(batch) {
  if (!batch) return [];
  if (Array.isArray(batch.outputs) && batch.outputs.length > 0) {
    return batch.outputs.map(o => ({
      productKey: o.productKey || batch.productKey,
      productName: o.productName || batch.productName || o.productKey,
      actual: Math.max(0, Math.round(Number(o.actual) || 0)),
      rejectQty: Math.max(0, Math.round(Number(o.rejectQty) || 0))
    }));
  }
  return [{
    productKey: batch.productKey,
    productName: batch.productName,
    actual: Math.max(0, Math.round(Number(batch.actual ?? batch.targetOutput) || 0)),
    rejectQty: Math.max(0, Math.round(Number(batch.rejectQty) || 0))
  }];
}

function getOrderedVariantCandidates(primaryKey, excludeKeys = []) {
  const map = getAvailableMenusMap();
  const primaryMenu = map[primaryKey] || getActiveMenu(primaryKey);
  const primaryCat = inferMenuCategory({ ...primaryMenu, key: primaryKey });
  const excludeSet = new Set(excludeKeys);
  const sameCat = [];
  const otherCat = [];

  Object.entries(map).forEach(([k, m]) => {
    if (excludeSet.has(k)) return;
    const cat = inferMenuCategory({ ...m, key: k });
    const entry = { key: k, name: m.name || k, category: cat };
    if (cat === primaryCat) sameCat.push(entry);
    else otherCat.push(entry);
  });

  return { sameCat, otherCat };
}

function initStage3OutputsForBatch(targetBatch) {
  if (Array.isArray(targetBatch?.outputs) && targetBatch.outputs.length > 0) {
    stage3Outputs = targetBatch.outputs.map(o => ({
      productKey: o.productKey || targetBatch.productKey,
      productName: o.productName || targetBatch.productName || o.productKey,
      actual: Math.max(0, Math.round(Number(o.actual) || 0)),
      rejectQty: Math.max(0, Math.round(Number(o.rejectQty) || 0))
    }));
  } else {
    stage3Outputs = [{
      productKey: targetBatch.productKey,
      productName: targetBatch.productName,
      actual: targetBatch.actual ?? currentTargetPcs,
      rejectQty: targetBatch.rejectQty ?? 0
    }];
  }
  renderStage3OutputUi();
}

function renderStage3OutputUi() {
  const curBatch = getEditingBatch() || activeBatchData;
  const primaryKey = stage3Outputs[0]?.productKey || curBatch?.productKey || selectedMenuKey;
  const singleBox = document.getElementById('stage3SingleOutputBox');
  const multiBox = document.getElementById('stage3MultiOutputBox');
  const listEl = document.getElementById('stage3VariantsList');
  const addBtn = document.getElementById('btnAddStage3Variant');
  const countHint = document.getElementById('stage3VariantCountHint');
  const multiTargetEl = document.getElementById('stage3MultiTargetText');
  const target = Math.max(1, Number(curBatch?.targetOutput || currentTargetPcs) || 100);

  const isMulti = stage3Outputs.length > 1;
  if (isMulti) {
    singleBox?.classList.add('hidden');
    multiBox?.classList.remove('hidden');
    if (multiTargetEl) multiTargetEl.innerText = `${target} Pcs`;
    if (countHint) {
      countHint.classList.remove('hidden');
      countHint.innerText = `${stage3Outputs.length} varian hasil`;
    }

    if (listEl) {
      const selectedKeys = stage3Outputs.map(o => o.productKey);
      listEl.innerHTML = stage3Outputs.map((row, idx) => {
        const isPrimaryRow = idx === 0;
        let headerLeft = '';
        if (isPrimaryRow) {
          headerLeft = `
            <div class="flex items-center gap-2 flex-wrap">
              <span class="font-black text-xs sm:text-sm text-[#0F2C59]">${escHtml(row.productName)}</span>
              <span class="px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-amber-100 text-amber-800 border border-amber-200">Varian Utama</span>
            </div>
          `;
        } else {
          const otherSelected = selectedKeys.filter((_, i) => i !== idx);
          const { sameCat, otherCat } = getOrderedVariantCandidates(primaryKey, otherSelected);
          const sameOpts = sameCat.map(c => `<option value="${escHtml(c.key)}" ${c.key === row.productKey ? 'selected' : ''}>${escHtml(c.name)}</option>`).join('');
          const otherOpts = otherCat.map(c => `<option value="${escHtml(c.key)}" ${c.key === row.productKey ? 'selected' : ''}>${escHtml(c.name)}</option>`).join('');
          headerLeft = `
            <select onchange="changeStage3VariantProduct(${idx}, this.value)" class="px-2.5 py-1.5 rounded-xl border border-blue-200 bg-white text-xs font-bold text-[#0F2C59] focus:outline-none focus:border-[#3A86FF] max-w-[230px]">
              ${sameOpts ? `<optgroup label="Kategori Sama">${sameOpts}</optgroup>` : ''}
              ${otherOpts ? `<optgroup label="Menu Lainnya">${otherOpts}</optgroup>` : ''}
            </select>
          `;
        }

        const removeBtn = isPrimaryRow
          ? ''
          : `<button type="button" onclick="removeStage3OutputVariant(${idx})" class="text-[11px] font-bold text-rose-600 hover:text-rose-700 hover:bg-rose-50 px-2 py-1 rounded-lg border border-rose-200 transition">Hapus</button>`;

        return `
          <div class="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-2.5" data-stage3-variant-row="${idx}">
            <div class="flex items-center justify-between gap-2 flex-wrap">
              ${headerLeft}
              ${removeBtn}
            </div>
            <div class="grid grid-cols-2 gap-2.5">
              <div class="p-2.5 rounded-xl bg-emerald-50/80 border border-emerald-200">
                <label for="s3VarActual_${idx}" class="block text-[10px] font-bold text-emerald-800 uppercase mb-1">✓ Bagus (Pcs)</label>
                <input type="number" id="s3VarActual_${idx}" min="0" value="${Number(row.actual) || 0}" onfocus="this.select()" oninput="handleStage3VariantInput(${idx}, 'actual', this.value)"
                  class="w-full p-2 text-center text-lg font-black text-emerald-900 bg-white border border-emerald-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-400">
              </div>
              <div class="p-2.5 rounded-xl bg-rose-50/80 border border-rose-200">
                <label for="s3VarReject_${idx}" class="block text-[10px] font-bold text-[#B5212A] uppercase mb-1">✕ Gagal (Pcs)</label>
                <input type="number" id="s3VarReject_${idx}" min="0" value="${Number(row.rejectQty) || 0}" onfocus="this.select()" oninput="handleStage3VariantInput(${idx}, 'reject', this.value)"
                  class="w-full p-2 text-center text-lg font-black text-[#B5212A] bg-white border border-rose-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-rose-400">
              </div>
            </div>
          </div>
        `;
      }).join('');
    }
    updateStage3MultiYieldSummary();
  } else {
    singleBox?.classList.remove('hidden');
    multiBox?.classList.add('hidden');
    if (countHint) countHint.classList.add('hidden');
    const actualInp = document.getElementById('actualOutputInput');
    const rejectInp = document.getElementById('rejectOutputInput');
    if (actualInp) actualInp.value = stage3Outputs[0]?.actual ?? target;
    if (rejectInp) rejectInp.value = stage3Outputs[0]?.rejectQty ?? 0;
    handleActualInputChange('display');
  }

  if (addBtn) {
    const usedKeys = stage3Outputs.map(o => o.productKey);
    const { sameCat, otherCat } = getOrderedVariantCandidates(primaryKey, usedKeys);
    const hasMore = sameCat.length + otherCat.length > 0;
    addBtn.classList.toggle('hidden', !hasMore);
  }
}

function addStage3OutputVariant() {
  const curBatch = getEditingBatch() || activeBatchData;
  if (!curBatch) return;

  if (stage3Outputs.length <= 1) {
    const a = Math.max(0, parseInt(document.getElementById('actualOutputInput')?.value, 10) || 0);
    const r = Math.max(0, parseInt(document.getElementById('rejectOutputInput')?.value, 10) || 0);
    if (stage3Outputs.length === 0) {
      stage3Outputs = [{ productKey: curBatch.productKey, productName: curBatch.productName, actual: a, rejectQty: r }];
    } else {
      stage3Outputs[0].actual = a;
      stage3Outputs[0].rejectQty = r;
    }
  }

  const primaryKey = stage3Outputs[0].productKey;
  const usedKeys = stage3Outputs.map(o => o.productKey);
  const { sameCat, otherCat } = getOrderedVariantCandidates(primaryKey, usedKeys);
  const nextPick = sameCat[0] || otherCat[0];
  if (!nextPick) {
    showToast("Semua Menu Sudah Ditambahkan", "Tidak ada varian menu lain yang tersisa untuk ditambahkan.", "info");
    return;
  }

  stage3Outputs.push({
    productKey: nextPick.key,
    productName: nextPick.name,
    actual: 0,
    rejectQty: 0
  });
  renderStage3OutputUi();
}

function removeStage3OutputVariant(idx) {
  if (idx <= 0 || idx >= stage3Outputs.length) return;
  const [removed] = stage3Outputs.splice(idx, 1);
  if (removed && stage3Outputs[0]) {
    stage3Outputs[0].actual = (Number(stage3Outputs[0].actual) || 0) + (Number(removed.actual) || 0);
    stage3Outputs[0].rejectQty = (Number(stage3Outputs[0].rejectQty) || 0) + (Number(removed.rejectQty) || 0);
  }
  renderStage3OutputUi();
}

function changeStage3VariantProduct(idx, newKey) {
  if (idx <= 0 || idx >= stage3Outputs.length) return;
  const map = getAvailableMenusMap();
  const prod = map[newKey];
  if (!prod) return;
  stage3Outputs[idx].productKey = newKey;
  stage3Outputs[idx].productName = prod.name || newKey;
  renderStage3OutputUi();
}

function getStage3PartnerIndices(idx) {
  const partners = [];
  if (idx === 0) {
    for (let i = 1; i < stage3Outputs.length; i += 1) partners.push(i);
  } else {
    partners.push(0);
    for (let i = 1; i < stage3Outputs.length; i += 1) {
      if (i !== idx) partners.push(i);
    }
  }
  return partners;
}

function handleStage3VariantInput(idx, field, val) {
  if (idx < 0 || idx >= stage3Outputs.length) return;
  const curBatch = getEditingBatch() || activeBatchData;
  const target = Math.max(1, Number(curBatch?.targetOutput || currentTargetPcs) || 100);
  const rawStr = String(val ?? '').trim();
  const parsed = Math.max(0, parseInt(rawStr, 10) || 0);
  const partners = getStage3PartnerIndices(idx);
  const totalAll = () => stage3Outputs.reduce((s, o) => s + (Number(o.actual) || 0) + (Number(o.rejectQty) || 0), 0);

  let clampedActive = false;
  if (field === 'actual') {
    stage3Outputs[idx].actual = parsed;
    if (rawStr !== '' && Number(rawStr) < 0) clampedActive = true;

    let excess = totalAll() - target;
    if (excess > 0) {
      for (const p of partners) {
        if (excess <= 0) break;
        const take = Math.min(Number(stage3Outputs[p].actual) || 0, excess);
        stage3Outputs[p].actual = Math.max(0, (Number(stage3Outputs[p].actual) || 0) - take);
        excess -= take;
      }
      if (excess > 0) {
        const takeOwnRej = Math.min(Number(stage3Outputs[idx].rejectQty) || 0, excess);
        stage3Outputs[idx].rejectQty = Math.max(0, (Number(stage3Outputs[idx].rejectQty) || 0) - takeOwnRej);
        excess -= takeOwnRej;
      }
      for (const p of partners) {
        if (excess <= 0) break;
        const takeRej = Math.min(Number(stage3Outputs[p].rejectQty) || 0, excess);
        stage3Outputs[p].rejectQty = Math.max(0, (Number(stage3Outputs[p].rejectQty) || 0) - takeRej);
        excess -= takeRej;
      }
    } else if (excess < 0 && partners.length > 0) {
      const p0 = partners[0];
      stage3Outputs[p0].actual = (Number(stage3Outputs[p0].actual) || 0) + (-excess);
    }
  } else {
    stage3Outputs[idx].rejectQty = parsed;
    if (rawStr !== '' && Number(rawStr) < 0) clampedActive = true;

    let excess = totalAll() - target;
    if (excess > 0) {
      const takeOwnAct = Math.min(Number(stage3Outputs[idx].actual) || 0, excess);
      stage3Outputs[idx].actual = Math.max(0, (Number(stage3Outputs[idx].actual) || 0) - takeOwnAct);
      excess -= takeOwnAct;

      for (const p of partners) {
        if (excess <= 0) break;
        const takeAct = Math.min(Number(stage3Outputs[p].actual) || 0, excess);
        stage3Outputs[p].actual = Math.max(0, (Number(stage3Outputs[p].actual) || 0) - takeAct);
        excess -= takeAct;
      }
      for (const p of partners) {
        if (excess <= 0) break;
        const takeRej = Math.min(Number(stage3Outputs[p].rejectQty) || 0, excess);
        stage3Outputs[p].rejectQty = Math.max(0, (Number(stage3Outputs[p].rejectQty) || 0) - takeRej);
        excess -= takeRej;
      }
      if (excess > 0) {
        stage3Outputs[idx].rejectQty = Math.max(0, parsed - excess);
        clampedActive = true;
      }
    } else if (excess < 0) {
      stage3Outputs[idx].actual = (Number(stage3Outputs[idx].actual) || 0) + (-excess);
    }
  }

  stage3Outputs.forEach((row, i) => {
    const actEl = document.getElementById(`s3VarActual_${i}`);
    const rejEl = document.getElementById(`s3VarReject_${i}`);
    if (actEl && (i !== idx || field !== 'actual' || clampedActive)) {
      actEl.value = Number(row.actual) || 0;
    }
    if (rejEl && (i !== idx || field !== 'reject' || clampedActive)) {
      rejEl.value = Number(row.rejectQty) || 0;
    }
  });

  updateStage3MultiYieldSummary();
}

function updateStage3MultiYieldSummary() {
  const curBatch = getEditingBatch() || activeBatchData;
  const target = Math.max(1, Number(curBatch?.targetOutput || currentTargetPcs) || 100);
  const totalActual = stage3Outputs.reduce((sum, o) => sum + (Number(o.actual) || 0), 0);
  const totalReject = stage3Outputs.reduce((sum, o) => sum + (Number(o.rejectQty) || 0), 0);
  const yieldPct = ((totalActual / target) * 100).toFixed(1);
  const diff = totalActual - target;

  const badge = document.getElementById('yieldResultBadge');
  const diffText = document.getElementById('yieldDiffText');
  const box = document.getElementById('yieldResultContainer');
  if (!badge || !diffText || !box) return;

  if (Number(yieldPct) >= 90.0) {
    badge.innerText = `${yieldPct}% (Bagus)`;
    badge.className = "px-3 py-1 rounded-full text-xs font-black bg-emerald-100 text-emerald-800";
    box.className = "p-4 rounded-2xl border-2 border-emerald-200 bg-emerald-50/50 flex items-center justify-between gap-3";
  } else if (Number(yieldPct) >= 80.0) {
    badge.innerText = `${yieldPct}% (Perlu Cek)`;
    badge.className = "px-3 py-1 rounded-full text-xs font-black bg-amber-100 text-amber-800";
    box.className = "p-4 rounded-2xl border-2 border-amber-200 bg-amber-50/50 flex items-center justify-between gap-3";
  } else {
    badge.innerText = `${yieldPct}% (Bermasalah)`;
    badge.className = "px-3 py-1 rounded-full text-xs font-black bg-rose-100 text-rose-800";
    box.className = "p-4 rounded-2xl border-2 border-rose-200 bg-rose-50/50 flex items-center justify-between gap-3";
  }

  diffText.innerText = `Total ${stage3Outputs.length} varian: ${totalActual} Pcs bagus • Gagal: ${totalReject} Pcs (estimasi ${target} Pcs)`;
  diffText.className = (diff < 0 || totalReject > 0) ? "font-bold text-rose-600 text-xs mt-1" : "font-bold text-emerald-700 text-xs mt-1";
}

function handleActualInputChange(source = 'display') {
  const curBatch = getEditingBatch() || activeBatchData;
  const target = Math.max(1, Number(curBatch?.targetOutput || currentTargetPcs) || 100);
  const actualInp = document.getElementById('actualOutputInput');
  const rejectInp = document.getElementById('rejectOutputInput');

  let actual = Math.max(0, parseInt(actualInp?.value) || 0);
  let reject = Math.max(0, parseInt(rejectInp?.value) || 0);

  if (source === 'reject') {
    if (reject > target) {
      reject = target;
      if (rejectInp) rejectInp.value = reject;
    }
    actual = Math.max(0, target - reject);
    if (actualInp) actualInp.value = actual;
  } else if (source === 'actual') {
    if (actualInp && String(actualInp.value).trim() !== '' && Number(actualInp.value) < 0) {
      actualInp.value = 0;
    }
    reject = actual >= target ? 0 : (target - actual);
    if (rejectInp) rejectInp.value = reject;
  }

  if (stage3Outputs.length === 1) {
    stage3Outputs[0].actual = actual;
    stage3Outputs[0].rejectQty = reject;
  }

  const yieldPct = ((actual / target) * 100).toFixed(1);
  const diff = actual - target;

  const badge = document.getElementById('yieldResultBadge');
  const diffText = document.getElementById('yieldDiffText');
  const box = document.getElementById('yieldResultContainer');
  if (!badge || !diffText || !box) return;

  if (Number(yieldPct) >= 90.0) {
    badge.innerText = `${yieldPct}% (Bagus)`;
    badge.className = "px-3 py-1 rounded-full text-xs font-black bg-emerald-100 text-emerald-800";
    box.className = "p-4 rounded-2xl border-2 border-emerald-200 bg-emerald-50/50 flex items-center justify-between gap-3";
  } else if (Number(yieldPct) >= 80.0) {
    badge.innerText = `${yieldPct}% (Perlu Cek)`;
    badge.className = "px-3 py-1 rounded-full text-xs font-black bg-amber-100 text-amber-800";
    box.className = "p-4 rounded-2xl border-2 border-amber-200 bg-amber-50/50 flex items-center justify-between gap-3";
  } else {
    badge.innerText = `${yieldPct}% (Bermasalah)`;
    badge.className = "px-3 py-1 rounded-full text-xs font-black bg-rose-100 text-rose-800";
    box.className = "p-4 rounded-2xl border-2 border-rose-200 bg-rose-50/50 flex items-center justify-between gap-3";
  }

  diffText.innerText = `${diff > 0 ? '+' : ''}${diff} Pcs vs target • Gagal: ${reject} Pcs`;
  diffText.className = (diff < 0 || reject > 0) ? "font-bold text-rose-600 text-xs mt-1" : "font-bold text-emerald-700 text-xs mt-1";
}

function toggleReasonPill(btn, text) {
  if (selectedReasons.includes(text)) {
    selectedReasons = selectedReasons.filter(r => r !== text);
    btn.className = "reason-pill touch-target px-3.5 py-2 rounded-xl text-xs font-bold border border-slate-200 bg-white text-slate-600 hover:border-slate-300 transition";
    btn.innerHTML = `<span>${escHtml(text)}</span>`;
  } else {
    selectedReasons.push(text);
    btn.className = "reason-pill touch-target px-3.5 py-2 rounded-xl text-xs font-bold border border-amber-300 bg-amber-100 text-amber-900 transition";
    btn.innerHTML = `<span>✓ ${escHtml(text)}</span>`;
  }
}

async function handleSaveYieldToAllocate() {
  const curBatch = getEditingBatch() || activeBatchData;
  if (!curBatch) {
    showToast("Batch Tidak Ditemukan", "Silakan pilih batch dari antrean terlebih dahulu.", "warning");
    return;
  }

  const isMulti = stage3Outputs.length > 1;
  let outputsPayload;
  let totalActual = 0;
  let totalReject = 0;

  if (isMulti) {
    outputsPayload = stage3Outputs.map(o => ({
      productKey: o.productKey,
      productName: o.productName,
      actualOutput: Math.max(0, parseInt(o.actual, 10) || 0),
      rejectQty: Math.max(0, parseInt(o.rejectQty, 10) || 0)
    }));
    totalActual = outputsPayload.reduce((s, o) => s + o.actualOutput, 0);
    totalReject = outputsPayload.reduce((s, o) => s + o.rejectQty, 0);
  } else {
    totalActual = Math.max(0, parseInt(document.getElementById('actualOutputInput')?.value) || 0);
    totalReject = Math.max(0, parseInt(document.getElementById('rejectOutputInput')?.value) || 0);
    outputsPayload = [{
      productKey: curBatch.productKey,
      productName: curBatch.productName,
      actualOutput: totalActual,
      rejectQty: totalReject
    }];
  }

  if (totalActual === 0 && totalReject === 0) {
    showToast("Hasil Belum Diisi", "Masukkan jumlah hasil bagus atau jumlah produk gagal.", "warning");
    return;
  }

  return withButtonLock('btnSaveYieldToAllocate', async () => {
    const reasonCode = selectedReasons.join(", ") || (totalReject > 0 ? "Ada produk tidak lolos" : "Normal");
    const customNote = document.getElementById('customReasonInput')?.value || "";

    try {
      const res = await apiFetch('/api/production/batch/finish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          batchId: curBatch.id,
          actualOutput: totalActual,
          rejectQty: totalReject,
          outputs: outputsPayload,
          reasonCode,
          customNote
        })
      });
      const json = await res.json();
      if (!res.ok || !json.success || !json.batch) {
        showToast("Gagal Menyimpan Hasil", json.message || "Coba periksa kembali input Anda.", "warning");
        return;
      }
      const nextList = Array.isArray(json.activeBatches)
        ? json.activeBatches
        : activeBatchesData.map(b => b.id === json.batch.id ? json.batch : b);
      setActiveBatchesState(nextList, json.batch);
      editingBatchId = json.batch.id;
    } catch (err) {
      showToast("Koneksi Gagal", "Tidak dapat terhubung ke server.", "warning");
      return;
    }

    openKitchenBatchStage(editingBatchId, 'allocate');
    renderOwnerStoreStatus();
  });
}

function renderStage4MultiAllocations(outputs) {
  const listEl = document.getElementById('stage4MultiAllocList');
  if (!listEl) return;

  listEl.innerHTML = outputs.map((out, idx) => {
    const avail = Math.max(0, Number(out.actual) || 0);
    const defKedai = Math.min(avail, Math.round(avail * 0.3));
    const defFreezer = avail - defKedai;
    return `
      <div class="p-4 rounded-2xl border border-emerald-200/90 bg-slate-50/60 space-y-2.5" data-multi-alloc-idx="${idx}" data-product-key="${escHtml(out.productKey)}" data-avail="${avail}">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="font-black text-xs sm:text-sm text-[#0F2C59]">${escHtml(out.productName)}</div>
          <span class="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 border border-emerald-200">Siap Simpan: ${avail} Pcs</span>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div class="bg-blue-50/70 border border-blue-200 p-3 rounded-xl flex items-center justify-between gap-2">
            <div>
              <div class="font-bold text-xs text-[#0F2C59]">❄️ Freezer Cadangan</div>
              <div class="text-[10px] text-slate-500">Stok beku cadangan</div>
            </div>
            <input type="number" id="allocMultiFreezer_${idx}" min="0" max="${avail}" value="${defFreezer}" onfocus="this.select()" oninput="checkMultiAllocBalance(${idx}, 'freezer')"
              class="w-20 p-2 text-center font-bold text-sm bg-white border border-blue-300 rounded-xl shadow-inner focus:outline-none focus:border-[#3A86FF]">
          </div>
          <div class="bg-purple-50/70 border border-purple-200 p-3 rounded-xl flex items-center justify-between gap-2">
            <div>
              <div class="font-bold text-xs text-purple-950">🥢 Kirim ke Kedai</div>
              <div class="text-[10px] text-slate-500">Siap jual hari ini</div>
            </div>
            <input type="number" id="allocMultiOutlet_${idx}" min="0" max="${avail}" value="${defKedai}" onfocus="this.select()" oninput="checkMultiAllocBalance(${idx}, 'outlet')"
              class="w-20 p-2 text-center font-bold text-sm bg-white border border-purple-300 rounded-xl shadow-inner focus:outline-none focus:border-purple-500">
          </div>
        </div>
        <div class="text-right text-[11px]">
          <span class="text-slate-500">Total Varian: </span>
          <span id="allocMultiSum_${idx}" class="font-black text-[#0F2C59]">${avail} Pcs</span>
          <span id="allocMultiBadge_${idx}" class="ml-1 text-emerald-600 font-bold">(Cocok ✓)</span>
        </div>
      </div>
    `;
  }).join('');

  updateMultiAllocGrandSummary();
}

function checkMultiAllocBalance(idx, source = 'display') {
  const card = document.querySelector(`[data-multi-alloc-idx="${idx}"]`);
  if (!card) return;
  const avail = Math.max(0, parseInt(card.getAttribute('data-avail'), 10) || 0);
  const freezerInp = document.getElementById(`allocMultiFreezer_${idx}`);
  const outletInp = document.getElementById(`allocMultiOutlet_${idx}`);

  let f = Math.max(0, parseInt(freezerInp?.value, 10) || 0);
  let o = Math.max(0, parseInt(outletInp?.value, 10) || 0);

  if (source === 'freezer') {
    if (freezerInp && String(freezerInp.value).trim() !== '' && Number(freezerInp.value) < 0) {
      freezerInp.value = 0;
    }
    if (f > avail) {
      f = avail;
      if (freezerInp) freezerInp.value = f;
    }
    o = Math.max(0, avail - f);
    if (outletInp) outletInp.value = o;
  } else if (source === 'outlet') {
    if (outletInp && String(outletInp.value).trim() !== '' && Number(outletInp.value) < 0) {
      outletInp.value = 0;
    }
    if (o > avail) {
      o = avail;
      if (outletInp) outletInp.value = o;
    }
    f = Math.max(0, avail - o);
    if (freezerInp) freezerInp.value = f;
  }

  const total = f + o;
  const sumEl = document.getElementById(`allocMultiSum_${idx}`);
  if (sumEl) sumEl.innerText = `${total} Pcs`;
  const badge = document.getElementById(`allocMultiBadge_${idx}`);
  if (badge) {
    if (total === avail) {
      badge.innerText = "(Cocok ✓)";
      badge.className = "ml-1 text-emerald-600 font-bold";
    } else {
      badge.innerText = `(Selisih ${total - avail} Pcs)`;
      badge.className = "ml-1 text-red-600 font-bold";
    }
  }
  updateMultiAllocGrandSummary();
}

function updateMultiAllocGrandSummary() {
  const cards = document.querySelectorAll('#stage4MultiAllocList [data-multi-alloc-idx]');
  let grandTotal = 0;
  let grandAvail = 0;
  let allMatched = true;

  cards.forEach((card) => {
    const idx = card.getAttribute('data-multi-alloc-idx');
    const avail = Math.max(0, parseInt(card.getAttribute('data-avail'), 10) || 0);
    const f = Math.max(0, parseInt(document.getElementById(`allocMultiFreezer_${idx}`)?.value, 10) || 0);
    const o = Math.max(0, parseInt(document.getElementById(`allocMultiOutlet_${idx}`)?.value, 10) || 0);
    grandAvail += avail;
    grandTotal += (f + o);
    if (f + o !== avail) allMatched = false;
  });

  const sumEl = document.getElementById('allocMultiGrandTotal');
  if (sumEl) sumEl.innerText = `${grandTotal} Pcs`;
  const badge = document.getElementById('allocMultiGrandBadge');
  if (badge) {
    if (allMatched && grandTotal === grandAvail) {
      badge.innerText = "(Cocok ✓)";
      badge.className = "ml-1 text-emerald-600 font-bold";
    } else {
      badge.innerText = `(Selisih ${grandTotal - grandAvail} Pcs)`;
      badge.className = "ml-1 text-red-600 font-bold";
    }
  }
}

function checkAllocBalance(source = 'display') {
  const avail = Math.max(0, parseInt(document.getElementById('allocTargetNumber')?.innerText) || 0);
  const freezerInp = document.getElementById('allocFreezerVal');
  const outletInp = document.getElementById('allocOutletVal');

  let f = Math.max(0, parseInt(freezerInp?.value) || 0);
  let o = Math.max(0, parseInt(outletInp?.value) || 0);

  if (source === 'freezer') {
    if (freezerInp && String(freezerInp.value).trim() !== '' && Number(freezerInp.value) < 0) {
      freezerInp.value = 0;
    }
    if (f > avail) {
      f = avail;
      if (freezerInp) freezerInp.value = f;
    }
    o = Math.max(0, avail - f);
    if (outletInp) outletInp.value = o;
  } else if (source === 'outlet') {
    if (outletInp && String(outletInp.value).trim() !== '' && Number(outletInp.value) < 0) {
      outletInp.value = 0;
    }
    if (o > avail) {
      o = avail;
      if (outletInp) outletInp.value = o;
    }
    f = Math.max(0, avail - o);
    if (freezerInp) freezerInp.value = f;
  }

  const total = f + o;
  const sumEl = document.getElementById('allocSumNumber');
  if (sumEl) sumEl.innerText = `${total} Pcs`;
  const badge = document.getElementById('allocStatusBadge');
  if (badge) {
    if (total === avail) {
      badge.innerText = "(Cocok ✓)";
      badge.className = "ml-1 text-emerald-600 font-bold";
    } else {
      badge.innerText = `(Selisih ${total - avail} Pcs)`;
      badge.className = "ml-1 text-red-600 font-bold";
    }
  }
}

async function commitCurrentAllocation() {
  const curBatch = getEditingBatch() || activeBatchData;
  if (!curBatch) {
    showToast("Batch Tidak Ditemukan", "Pilih batch yang akan disimpan terlebih dahulu.", "warning");
    return false;
  }

  const outputs = getBatchOutputsList(curBatch);
  const isMulti = outputs.length > 1;
  let payload;

  if (isMulti) {
    const allocations = [];
    for (let idx = 0; idx < outputs.length; idx += 1) {
      const out = outputs[idx];
      const f = Math.max(0, parseInt(document.getElementById(`allocMultiFreezer_${idx}`)?.value, 10) || 0);
      const o = Math.max(0, parseInt(document.getElementById(`allocMultiOutlet_${idx}`)?.value, 10) || 0);
      if (f + o !== out.actual) {
        showToast("Jumlah Belum Cocok", `Total simpan untuk ${out.productName} (${f + o} Pcs) harus sama dengan ${out.actual} Pcs.`, "warning");
        return false;
      }
      allocations.push({ productKey: out.productKey, toFreezer: f, toKedai: o });
    }
    payload = { batchId: curBatch.id, allocations };
  } else {
    const avail = parseInt(document.getElementById('allocTargetNumber')?.innerText) || 0;
    const f = Math.max(0, parseInt(document.getElementById('allocFreezerVal')?.value) || 0);
    const o = Math.max(0, parseInt(document.getElementById('allocOutletVal')?.value) || 0);

    if (f + o !== avail) {
      showToast("Jumlah Belum Cocok", `Total simpan ke Freezer + Kedai (${f + o} Pcs) harus sama dengan ${avail} Pcs.`, "warning");
      return false;
    }
    payload = { batchId: curBatch.id, toFreezer: f, toKedai: o };
  }

  try {
    const res = await apiFetch('/api/production/batch/allocate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      showToast("Gagal Menyimpan Stok", json.message || "Jumlah alokasi belum sesuai.", "warning");
      return false;
    }

    editingBatchId = null;
    await Promise.all([
      fetchBatches(),
      fetchInventorySummary(),
      fetchMasterData(),
      fetchStoreStatus()
    ]);
    renderKitchenMenuCards();
    renderKitchenStoreState();
    renderKitchenStockStatus();
    renderOwnerStoreStatus();
    renderOwnerBatchTable();
    renderOwnerKpiCards();
    renderOwnerInventoryTable();
    updateCycleDOM();
    return true;
  } catch (err) {
    showToast("Koneksi Gagal", "Tidak dapat menyimpan stok ke server.", "warning");
    return false;
  }
}

async function handleSaveAndFinishBatch() {
  return withButtonLock('btnSaveAndFinishBatch', async () => {
    const ok = await commitCurrentAllocation();
    if (!ok) return;

    const remainingCount = activeBatchesData.length;
    showToast(
      "Batch Selesai Disimpan",
      remainingCount > 0
        ? `Stok Freezer & Kedai bertambah. Masih ada ${remainingCount} batch berjalan di antrean.`
        : "Stok Freezer & Kedai bertambah. Siap untuk batch berikutnya.",
      "success"
    );

    if (remainingCount > 0) {
      openKitchenStage2Running();
    } else {
      returnToKitchenStage1();
      const workbench = document.getElementById('kitchenWorkbench');
      if (workbench) {
        workbench.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  });
}

async function handleLoopNextBatch() {
  return handleSaveAndFinishBatch();
}

async function handleCloseStoreFromAllocate() {
  return withButtonLock('btnCloseStoreAllocate', async () => {
    const ok = await commitCurrentAllocation();
    if (!ok) return;
    if (activeBatchesData.length > 0) {
      openKitchenStage2Running();
      showToast(
        "Batch Tersimpan",
        `Masih ada ${activeBatchesData.length} batch lain yang belum selesai. Selesaikan semua batch sebelum menutup toko.`,
        "warning"
      );
      return;
    }
    openCloseDayModal();
  });
}

// --- Close Day Modal ---
function openCloseDayModal() {
  if (activeBatchesData.length > 0) {
    showToast("Masak Belum Selesai", `Masih ada ${activeBatchesData.length} batch aktif yang belum selesai disimpan. Selesaikan atau batalkan batch terlebih dahulu sebelum menutup toko.`, "warning");
    return;
  }

  const modal = document.getElementById('modalCloseDay');
  if (!modal) return;
  modal.classList.remove('hidden');

  const masakEl = document.getElementById('closeModalTotalMasak');
  const keluarEl = document.getElementById('closeModalTotalKeluar');
  const expectedEl = document.getElementById('closeModalExpectedStock');
  const kedaiInput = document.getElementById('closeCountKedai');
  const freezerInput = document.getElementById('closeCountFreezer');
  const notesInput = document.getElementById('closeDayNotesInput');

  const totalMasak = Number(cycleData.masukProduksi) || 0;
  const todayBatches = getFilteredBatches('today');
  const batchCount = todayBatches.length;
  const keluarJual = Number(cycleData.keluarPenjualanRandu) || 0;
  const keluarSampel = Number(cycleData.keluarSampel) || 0;
  const totalKeluar = keluarJual + keluarSampel;
  const expectedStock = cycleData.sisaAkhirBuku !== undefined
    ? Number(cycleData.sisaAkhirBuku)
    : ((Number(cycleData.stokAwal) || 0) + totalMasak - totalKeluar);

  if (masakEl) masakEl.textContent = `${totalMasak} Pcs (${batchCount} Batch)`;
  if (keluarEl) {
    if (keluarJual > 0 || keluarSampel > 0) {
      keluarEl.textContent = `${totalKeluar} Pcs (${keluarJual} Jual, ${keluarSampel} Lain)`;
    } else {
      keluarEl.textContent = `0 Pcs (Belum ada import penjualan)`;
    }
  }
  if (expectedEl) expectedEl.textContent = `${expectedStock} Pcs`;

  if (kedaiInput) kedaiInput.value = Number(cycleData.sisaFisikKedai) || 0;
  if (freezerInput) freezerInput.value = Number(cycleData.sisaFisikFreezer) || 0;
  if (notesInput) notesInput.value = '';

  calculateCloseDifference();
}

function closeCloseDayModal() {
  document.getElementById('modalCloseDay').classList.add('hidden');
}

function calculateCloseDifference() {
  const k = Math.max(0, parseInt(document.getElementById('closeCountKedai')?.value) || 0);
  const f = Math.max(0, parseInt(document.getElementById('closeCountFreezer')?.value) || 0);
  const total = k + f;
  const keluarJual = Number(cycleData.keluarPenjualanRandu) || 0;
  const expected = Number(cycleData.sisaAkhirBuku) || 0;
  const badge = document.getElementById('closeDiffBadge');
  if (!badge) return;

  if (total === expected) {
    badge.className = "p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-[11px] font-bold flex items-center justify-between";
    badge.innerHTML = `<span>Total Hitung Fisik: ${total} Pcs</span><span>✓ Cocok (Selisih 0 Pcs)</span>`;
  } else {
    const diff = total - expected;
    if (keluarJual === 0 && total > 0) {
      badge.className = "p-2.5 bg-blue-50 border border-blue-200 rounded-xl text-blue-800 text-[11px] font-bold flex items-center justify-between";
      badge.innerHTML = `<span>Total Hitung Fisik: ${total} Pcs</span><span>Menunggu Import Penjualan</span>`;
    } else {
      badge.className = "p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-amber-800 text-[11px] font-bold flex items-center justify-between";
      badge.innerHTML = `<span>Total Hitung Fisik: ${total} Pcs</span><span>Selisih ${diff > 0 ? '+' : ''}${diff} Pcs</span>`;
    }
  }
}

async function submitCloseDay() {
  const k = Math.max(0, parseInt(document.getElementById('closeCountKedai')?.value) || 0);
  const f = Math.max(0, parseInt(document.getElementById('closeCountFreezer')?.value) || 0);
  const notes = (document.getElementById('closeDayNotesInput')?.value || '').trim();

  const confirmed = await showConfirmModal(
    'Tutup Shift & Keluar?',
    `Sisa Kedai: ${k} Pcs, Sisa Freezer: ${f} Pcs (Total ${k + f} Pcs). Setelah shift ditutup, Anda akan keluar otomatis ke layar PIN.`,
    'Ya, Tutup Toko'
  );
  if (!confirmed) return;

  return withButtonLock('btnSubmitCloseDay', async () => {
    try {
      const res = await apiFetch('/api/production/close-store', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kedaiCount: k, freezerCount: f, notes })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        showToast("Gagal Menutup Toko", json.message || "Terjadi kesalahan.", "warning");
        return;
      }

      storeStatusData.isStoreOpened = false;
      storeStatusData.closeDayRecord = json.record || null;
      storeStatusData.closedAt = json.record?.closedAt || getLiveTimeWib();
      setActiveBatchesState([]);
      editingBatchId = null;
      if (json.cycle) cycleData = json.cycle;

      updateCycleDOM();
      renderKitchenStoreState();
      renderKitchenStockStatus();
      renderOwnerStoreStatus();
      closeCloseDayModal();

      showToast("Shift Ditutup", "Data hitungan akhir tersimpan. Mengarahkan ke layar PIN...", "info");
      setTimeout(() => {
        logout(true);
      }, 900);
    } catch (err) {
      showToast("Koneksi Gagal", "Tidak dapat menghubungi server saat menutup toko.", "warning");
    }
  });
}

// --- Import Randu Modal & Daily CSV Processing (Native Randu + Simple CSV) ---
let currentRanduImportItems = [];
let currentRanduImportMeta = {};
let randuSelectedFile = null;

function openImportRanduModal() {
  const modal = document.getElementById('modalImportRandu');
  if (modal) {
    modal.classList.remove('hidden');
    renderRanduPreview(currentRanduImportItems);
  }
}

function closeImportRanduModal() {
  const modal = document.getElementById('modalImportRandu');
  if (modal) modal.classList.add('hidden');
}

function triggerRanduFileInput() {
  const input = document.getElementById('randuFileInput');
  if (input) input.click();
}

function resetRanduFileInput() {
  const input = document.getElementById('randuFileInput');
  if (input) input.value = '';
  randuSelectedFile = null;

  const badge = document.getElementById('randuSelectedFileBadge');
  if (badge) badge.classList.add('hidden');
  const metrics = document.getElementById('randuSummaryMetrics');
  if (metrics) {
    metrics.classList.add('hidden');
    metrics.innerHTML = '';
  }

  currentRanduImportItems = [];
  currentRanduImportMeta = {};
  renderRanduPreview(currentRanduImportItems);
}

function handleRanduFileSelect(event) {
  const file = event.target.files && event.target.files[0];
  if (file) parseAndProcessRanduFile(file);
}

function handleRanduFileDrop(event) {
  if (event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files.length > 0) {
    const file = event.dataTransfer.files[0];
    parseAndProcessRanduFile(file);
  }
}

function parseAndProcessRanduFile(file) {
  randuSelectedFile = file;
  const badge = document.getElementById('randuSelectedFileBadge');
  const nameEl = document.getElementById('randuFileNameText');
  const sizeEl = document.getElementById('randuFileSizeText');

  if (badge && nameEl && sizeEl) {
    nameEl.textContent = file.name;
    const sizeKb = (file.size / 1024).toFixed(1);
    sizeEl.textContent = `(${sizeKb} KB)`;
    badge.classList.remove('hidden');
  }

  const reader = new FileReader();
  reader.onload = function(e) {
    parseRanduCsvContent(e.target.result, file.name);
  };
  reader.onerror = function() {
    showToast("Gagal Membaca Berkas", "File CSV tidak dapat dibaca oleh browser.", "warning");
  };
  reader.readAsText(file);
}

function parseRanduIntQty(raw) {
  const s = String(raw || '').replace(/^["']|["']$/g, '').trim();
  if (!s) return 0;
  if (/^\d{1,3}(,\d{3})+$/.test(s)) return parseInt(s.replace(/,/g, ''), 10) || 0;
  if (/^\d{1,3}(\.\d{3})+$/.test(s)) return parseInt(s.replace(/\./g, ''), 10) || 0;
  const cleaned = s.replace(/[^0-9]/g, '');
  return parseInt(cleaned, 10) || 0;
}

function parseRanduCurrency(raw) {
  const s = String(raw || '').replace(/^["']|["']$/g, '').replace(/rp/ig, '').trim();
  if (!s) return 0;
  if (/^\d{1,3}(\.\d{3})*(,\d+)?$/.test(s)) {
    const normalized = s.replace(/\./g, '').replace(',', '.');
    return Math.round(Number(normalized) || 0);
  }
  if (/^\d{1,3}(,\d{3})*(\.\d+)?$/.test(s)) {
    const normalized = s.replace(/,/g, '');
    return Math.round(Number(normalized) || 0);
  }
  return parseInt(s.replace(/[^0-9]/g, ''), 10) || 0;
}

function detectRanduPcsMultiplier(name, category) {
  const lower = String(name || '').toLowerCase();
  const catLower = String(category || '').toLowerCase();
  const isiMatch = lower.match(/\bisi\s*(\d+)\b/i);
  if (isiMatch) {
    const n = parseInt(isiMatch[1], 10);
    if (n > 0) return { multiplier: n, label: `Isi ${n}` };
  }
  const packMatch = lower.match(/(\d+)\s*pack\b/i);
  if (packMatch && (catLower.includes('hamper') || lower.includes('mix'))) {
    const packs = parseInt(packMatch[1], 10);
    if (packs > 0) return { multiplier: packs * 4, label: `${packs} Pack (${packs * 4} Pcs)` };
  }
  return { multiplier: 1, label: '' };
}

function isRanduNonProductionItem(name, category) {
  const catLower = String(category || '').toLowerCase();
  const nameLower = String(name || '').toLowerCase();
  if (catLower.includes('teman pempek') || catLower.includes('minuman') || catLower.includes('beverage') || catLower.includes('drink')) {
    return true;
  }
  if (/^(teh pucuk|air mineral|jeruk peras|lemon tea|minuman |yakult|kerupuk|kacang)\b/i.test(nameLower)) {
    return true;
  }
  return false;
}

function matchRanduProductToRecipe(name) {
  const lower = String(name || '').toLowerCase().trim();
  if (!lower) return { key: '', recipeName: '', isMatchedRecipe: false };
  const recipes = Object.values(recipesData || productsData || {});

  for (const r of recipes) {
    if (lower === String(r.name || '').toLowerCase().trim()) {
      return { key: r.key, recipeName: r.name, isMatchedRecipe: true };
    }
  }

  const genericWords = new Set(['pempek', 'super', 'bulat', 'satuan', 'jumbo', 'snack', 'mix', 'isi', 'pack', 'dan', 'original']);
  for (const r of recipes) {
    const rName = String(r.name || '').toLowerCase();
    const tokens = rName
      .replace(/[()\/\-]/g, ' ')
      .split(/\s+/)
      .filter(t => t.length >= 4 && !genericWords.has(t));
    if (tokens.some(t => lower.includes(t))) {
      return { key: r.key, recipeName: r.name, isMatchedRecipe: true };
    }
  }

  return { key: '', recipeName: '', isMatchedRecipe: false };
}

function getRanduItemIcon(name, category) {
  const lower = String(name || '').toLowerCase();
  const cat = String(category || '').toLowerCase();
  if (isRanduNonProductionItem(name, category)) return '🥤';
  if (cat.includes('hamper')) return '🎁';
  if (lower.includes('batagor')) return '🥟';
  if (lower.includes('lenjer')) return '🥖';
  if (lower.includes('crispy')) return '✨';
  if (lower.includes('adaan')) return '🧆';
  if (lower.includes('selam')) return '🥚';
  if (lower.includes('kulit')) return '🍘';
  if (lower.includes('keju')) return '🧀';
  return '🍱';
}

function parseRanduCsvContent(csvText, filename) {
  if (!csvText || !csvText.trim()) {
    showToast("Berkas Kosong", "Berkas CSV tidak berisi data penjualan.", "warning");
    return;
  }

  const lines = csvText.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0);
  if (lines.length === 0) return;

  const isNativeRandu = lines.some(l => /LAPORAN ANALISIS PENJUALAN/i.test(l)) ||
    lines.some(l => /ANALISIS PERFORMA PRODUK|PERFORMA PRODUK TERLARIS/i.test(l));

  const parsedItems = [];
  const meta = {
    filename: filename || 'Randu_POS.csv',
    format: isNativeRandu ? 'randu_native' : 'simple_csv',
    reportDate: '',
    totalTransactions: 0,
    totalRevenue: 0,
    totalHpp: 0,
    netProfit: 0,
    profitMargin: ''
  };

  if (isNativeRandu) {
    const delim = lines.some(l => l.includes(';')) ? ';' : ',';
    const splitCols = (line) => line.split(delim).map(c => c.replace(/^["']|["']$/g, '').trim());

    for (let i = 0; i < Math.min(lines.length, 35); i += 1) {
      const cols = splitCols(lines[i]);
      const c0 = cols[0] || '';
      const val = cols[2] || cols[1] || '';
      if (i === 1 && /\d{2}\/\d{2}\/\d{4}/.test(c0)) meta.reportDate = c0;
      else if (/^Total Transaksi$/i.test(c0)) meta.totalTransactions = parseRanduIntQty(val);
      else if (/^(Total Revenue|Omset Penjualan)$/i.test(c0) && !meta.totalRevenue) meta.totalRevenue = parseRanduCurrency(val);
      else if (/^Harga Pokok Penjualan$/i.test(c0)) meta.totalHpp = parseRanduCurrency(val);
      else if (/^Laba Rugi Bersih$/i.test(c0)) meta.netProfit = parseRanduCurrency(val);
      else if (/^Profit Margin/i.test(c0)) meta.profitMargin = val;
    }

    let sectionIdx = lines.findIndex(l => /^ANALISIS PERFORMA PRODUK/i.test(splitCols(l)[0] || ''));
    let sectionKind = 'full';
    if (sectionIdx === -1) {
      sectionIdx = lines.findIndex(l => /^PERFORMA PRODUK TERLARIS/i.test(splitCols(l)[0] || ''));
      sectionKind = 'top';
    }

    if (sectionIdx !== -1) {
      let startRow = sectionIdx + 1;
      if (startRow < lines.length && /produk|nama produk/i.test(lines[startRow])) {
        startRow += 1;
      }

      for (let i = startRow; i < lines.length; i += 1) {
        const cols = splitCols(lines[i]);
        const nonEmpty = cols.filter(Boolean);
        if (nonEmpty.length === 0) break;
        if (!/^\d+$/.test(cols[0] || '')) break;

        const name = cols[1] || '';
        const category = cols[2] || '';
        const rawQty = parseRanduIntQty(cols[3]);
        const omzet = sectionKind === 'full' ? parseRanduCurrency(cols[5]) : parseRanduCurrency(cols[4]);

        if (!name || rawQty <= 0) continue;
        const isNonProd = isRanduNonProductionItem(name, category);
        const { multiplier, label: packLabel } = isNonProd
          ? { multiplier: 1, label: '' }
          : detectRanduPcsMultiplier(name, category);
        const pcsQty = rawQty * multiplier;
        const match = isNonProd
          ? { key: '', recipeName: '', isMatchedRecipe: false }
          : matchRanduProductToRecipe(name);

        parsedItems.push({
          key: match.key || name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''),
          recipeName: match.recipeName,
          isMatchedRecipe: match.isMatchedRecipe,
          isProduction: !isNonProd,
          name,
          category,
          rawQty,
          pcsMultiplier: multiplier,
          packLabel,
          pcsQty,
          qty: isNonProd ? rawQty : pcsQty,
          omzet,
          icon: getRanduItemIcon(name, category)
        });
      }
    }
  } else {
    const headerLine = lines[0];
    let delimiter = ',';
    if (headerLine.includes(';') && !headerLine.includes(',')) delimiter = ';';
    else if (headerLine.includes('\t')) delimiter = '\t';

    const isHeader = /produk|product|item|nama|menu|qty|jumlah|terjual/i.test(headerLine);
    const dataRows = isHeader ? lines.slice(1) : lines;

    dataRows.forEach(row => {
      const cols = row.split(delimiter).map(c => c.replace(/^["']|["']$/g, '').trim());
      if (cols.length >= 2) {
        const name = cols[0];
        const rawQty = parseRanduIntQty(cols[1]);
        let omzet = cols.length >= 3 ? parseRanduCurrency(cols[2]) : 0;

        if (name && rawQty > 0) {
          const isNonProd = isRanduNonProductionItem(name, '');
          const { multiplier, label: packLabel } = isNonProd
            ? { multiplier: 1, label: '' }
            : detectRanduPcsMultiplier(name, '');
          const pcsQty = rawQty * multiplier;
          const match = isNonProd
            ? { key: '', recipeName: '', isMatchedRecipe: false }
            : matchRanduProductToRecipe(name);
          if (!omzet) {
            const unitPrice = Number(recipesData?.[match.key]?.sellingPrice) || 11000;
            omzet = rawQty * unitPrice;
          }
          parsedItems.push({
            key: match.key || name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''),
            recipeName: match.recipeName,
            isMatchedRecipe: match.isMatchedRecipe,
            isProduction: !isNonProd,
            name,
            category: isNonProd ? 'Teman Pempek & Batagor' : '',
            rawQty,
            pcsMultiplier: multiplier,
            packLabel,
            pcsQty,
            qty: isNonProd ? rawQty : pcsQty,
            omzet,
            icon: getRanduItemIcon(name, '')
          });
        }
      }
    });
  }

  if (parsedItems.length > 0) {
    currentRanduImportItems = parsedItems;
    currentRanduImportMeta = meta;
    renderRanduPreview(currentRanduImportItems);
    showToast("Berkas CSV Terbaca", `${parsedItems.length} menu berhasil dimuat dari ${filename}.`, "success");
  } else {
    currentRanduImportItems = [];
    currentRanduImportMeta = {};
    renderRanduPreview([]);
    showToast("Format CSV Tidak Dikenali", "Pastikan berkas adalah ekspor CSV Randu atau berisi: Nama Menu, Jumlah Terjual.", "warning");
  }
}

function renderRanduPreview(items) {
  const listEl = document.getElementById('randuPreviewList');
  const countBadge = document.getElementById('randuMenuCountBadge');
  const totalText = document.getElementById('randuTotalReductionText');
  const metricsEl = document.getElementById('randuSummaryMetrics');
  if (!listEl) return;

  const validItems = Array.isArray(items) ? items : [];
  if (validItems.length === 0) {
    listEl.innerHTML = `<div class="text-slate-400 text-center py-2">Pilih berkas CSV penjualan di atas untuk melihat rinciannya.</div>`;
    if (countBadge) countBadge.textContent = "Belum ada file dipilih";
    if (totalText) totalText.textContent = "0 Pcs";
    if (metricsEl) {
      metricsEl.classList.add('hidden');
      metricsEl.innerHTML = '';
    }
    return;
  }

  const prodItems = validItems.filter(i => i.isProduction !== false);
  const nonProdItems = validItems.filter(i => i.isProduction === false);

  const totalProdPcs = prodItems.reduce((s, i) => s + (Number(i.pcsQty ?? i.qty) || 0), 0);
  const totalOmzet = Math.max(
    validItems.reduce((s, i) => s + (Number(i.omzet) || 0), 0),
    Number(currentRanduImportMeta?.totalRevenue) || 0
  );

  if (metricsEl) {
    const m = currentRanduImportMeta || {};
    if (m.format === 'randu_native' && (m.totalTransactions || m.totalRevenue || m.reportDate)) {
      metricsEl.classList.remove('hidden');
      metricsEl.innerHTML = `
        <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
          <div class="text-[10px] text-slate-400 font-semibold">Tanggal Ekspor</div>
          <div class="font-bold text-slate-800 truncate">${escHtml(m.reportDate || 'Randu POS')}</div>
        </div>
        <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
          <div class="text-[10px] text-slate-400 font-semibold">Transaksi</div>
          <div class="font-bold text-[#0F2C59]">${Number(m.totalTransactions || 0).toLocaleString('id-ID')} Order</div>
        </div>
        <div class="p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200 col-span-2 sm:col-span-1">
          <div class="text-[10px] text-emerald-700 font-semibold">Omzet${m.profitMargin ? ` • Margin ${escHtml(m.profitMargin)}` : ''}</div>
          <div class="font-black text-emerald-800">Rp ${totalOmzet.toLocaleString('id-ID')}</div>
        </div>
      `;
    } else {
      metricsEl.classList.add('hidden');
      metricsEl.innerHTML = '';
    }
  }

  const renderProdRow = (item) => {
    const pcs = Number(item.pcsQty ?? item.qty) || 0;
    const rawQty = Number(item.rawQty ?? item.qty) || 0;
    const formattedOmzet = "Rp " + (Number(item.omzet) || 0).toLocaleString("id-ID");
    const qtyDetail = item.pcsMultiplier > 1
      ? `${rawQty.toLocaleString('id-ID')} pack → ${pcs.toLocaleString('id-ID')} Pcs`
      : `${pcs.toLocaleString('id-ID')} Pcs`;
    const matchTag = item.isMatchedRecipe
      ? `<span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-bold">→ ${escHtml(item.recipeName)}</span>`
      : `<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-bold">Belum di Master Resep</span>`;

    return `
      <div class="flex justify-between items-start gap-2 py-1 border-b border-slate-100 last:border-b-0 text-left text-slate-700">
        <div class="min-w-0">
          <div class="font-semibold text-slate-800 truncate">${escHtml(item.icon || '🍱')} ${escHtml(item.name)}</div>
          <div class="mt-0.5">${matchTag}</div>
        </div>
        <div class="text-right shrink-0">
          <div class="font-bold text-rose-600">${qtyDetail}</div>
          <div class="text-[10px] text-slate-400">${formattedOmzet}</div>
        </div>
      </div>
    `;
  };

  let html = prodItems.map(renderProdRow).join('');

  if (nonProdItems.length > 0) {
    const nonProdRows = nonProdItems.map(item => {
      const formattedOmzet = "Rp " + (Number(item.omzet) || 0).toLocaleString("id-ID");
      return `
        <div class="flex justify-between items-center gap-2 py-0.5 text-slate-500 text-left">
          <span class="truncate">${escHtml(item.icon || '🥤')} ${escHtml(item.name)}</span>
          <span class="shrink-0 font-semibold">${Number(item.rawQty || 0).toLocaleString('id-ID')} item (${formattedOmzet})</span>
        </div>
      `;
    }).join('');
    html += `
      <div class="mt-2 pt-2 border-t border-dashed border-slate-300 text-left">
        <div class="text-[10px] font-bold text-slate-500 uppercase mb-1">
          Non-Produksi (${nonProdItems.length} item — Tidak Potong Stok Dapur)
        </div>
        ${nonProdRows}
      </div>
    `;
  }

  listEl.innerHTML = html;

  if (countBadge) {
    countBadge.textContent = nonProdItems.length > 0
      ? `${prodItems.length} Dapur • ${nonProdItems.length} Non-Produksi`
      : `${prodItems.length} Menu Dapur Terbaca`;
  }
  if (totalText) {
    const formattedTotalOmzet = "Rp " + totalOmzet.toLocaleString("id-ID");
    totalText.textContent = `-${totalProdPcs.toLocaleString("id-ID")} Pcs (${formattedTotalOmzet})`;
  }
}

async function processImportRandu() {
  if (!currentRanduImportItems || currentRanduImportItems.length === 0) {
    showToast("Belum Ada Berkas CSV", "Pilih berkas CSV penjualan kasir terlebih dahulu.", "warning");
    return;
  }

  return withButtonLock('btnProcessImportRandu', async () => {
    try {
      const res = await apiFetch('/api/inventory/import-randu', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: currentRanduImportItems,
          meta: currentRanduImportMeta
        })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        showToast("Gagal Simpan Penjualan", json.message || "Terjadi kesalahan saat memproses CSV.", "warning");
        return;
      }

      if (json.newCycle) cycleData = json.newCycle;
      if (json.locations) locationsData = json.locations;
      if (Array.isArray(json.finishedBatchStock)) finishedBatchStockData = json.finishedBatchStock;
      await Promise.all([fetchInventorySummary(), fetchMaterialLogs(), fetchMasterData(), fetchBatches()]);
      updateCycleDOM();
      renderMultiLocationCards();
      renderFinishedBatchStock();
      renderKitchenStockStatus();
      renderOwnerInventoryTable();
      resetRanduFileInput();
      closeImportRanduModal();
      showToast("Penjualan Disimpan", json.message || "Stok kedai berhasil disinkronkan.", "success");
    } catch (err) {
      showToast("Koneksi Gagal", "Tidak dapat menghubungi server.", "warning");
    }
  });
}

// --- Sample Outflow Modal ---
function openSpecialModal() {
  refreshProductSelectOptions();
  document.getElementById('modalSpecial')?.classList.remove('hidden');
}

function closeSpecialModal() {
  document.getElementById('modalSpecial')?.classList.add('hidden');
}

async function saveSpecialSample() {
  const prod = document.getElementById('sampleProdSelect')?.value;
  const qty = parseInt(document.getElementById('sampleQtyVal')?.value) || 0;
  const purpose = document.getElementById('samplePurposeSelect')?.value || "Tester / Sampel";

  if (!prod || qty <= 0) {
    showToast("Data Belum Lengkap", "Pilih produk dan masukkan jumlah minimal 1 Pcs.", "warning");
    return;
  }

  return withButtonLock('btnSaveSample', async () => {
    try {
      const res = await apiFetch('/api/inventory/sample', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productKey: prod, qty, purpose })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        showToast("Gagal Mencatat", json.message || "Stok tidak mencukupi atau data salah.", "warning");
        return;
      }
      if (Array.isArray(json.finishedBatchStock)) finishedBatchStockData = json.finishedBatchStock;
      await Promise.all([fetchInventorySummary(), fetchMaterialLogs(), fetchMasterData(), fetchBatches()]);
      renderFinishedBatchStock();
      renderOwnerInventoryTable();
      renderKitchenStockStatus();
      closeSpecialModal();
      showToast("Pengeluaran Dicatat", `${qty} Pcs dicatat untuk ${purpose}.`, "success");
    } catch (err) {
      showToast("Koneksi Gagal", "Tidak dapat menghubungi server.", "warning");
    }
  });
}

function refreshProductSelectOptions() {
  const entries = Object.values(recipesData && Object.keys(recipesData).length ? recipesData : {});
  const transferSel = document.getElementById('transferProdSelect');
  const sampleSel = document.getElementById('sampleProdSelect');

  if (transferSel && entries.length > 0) {
    const prev = transferSel.value;
    transferSel.innerHTML = entries.map(p => `<option value="${escHtml(p.key)}">${escHtml(p.name)} (Freezer)</option>`).join('');
    if (entries.some(p => p.key === prev)) transferSel.value = prev;
  }

  if (sampleSel && entries.length > 0) {
    const prev = sampleSel.value;
    sampleSel.innerHTML = entries.map(p => `<option value="${escHtml(p.key)}">${escHtml(p.name)}</option>`).join('');
    if (entries.some(p => p.key === prev)) sampleSel.value = prev;
  }
}

// --- Multi-Location Real-time Cards & Restock / Transfer Handlers ---
function renderMultiLocationCards() {
  const rawContainer = document.getElementById('rawLocationCardsGrid');
  const finishedContainer = document.getElementById('finishedLocationCardsGrid');
  const legacyContainer = document.getElementById('multiLocationCardsGrid');
  if (!rawContainer && !finishedContainer && !legacyContainer) return;

  const locs = locationsData || {
    freezer_dapur: { items: [] },
    gudang_kering: { items: [] },
    freezer_produk_jadi: { items: [] },
    kedai_outlet: { items: [] }
  };

  const formatQty = (qty, unit) => {
    const num = Number(qty) || 0;
    return unit === 'Pcs' ? Math.round(num) : num.toFixed(1).replace(/\.0$/, '');
  };

  const rawHtml = `
    <!-- 1. FREEZER DAPUR (BAHAN BAKU) -->
    <div class="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-3 hover:border-blue-300 transition">
      <div class="flex items-center justify-between border-b border-slate-100 pb-2">
        <h4 class="font-bold text-slate-800 text-xs sm:text-sm">🧊 Freezer Dapur (Bahan Baku)</h4>
        <span class="text-[10px] bg-blue-50 text-[#1E4E8C] px-2 py-0.5 rounded font-bold">Bahan Beku</span>
      </div>
      <div class="space-y-2 text-xs">
        ${(locs.freezer_dapur?.items || []).map(i => `
          <div class="flex justify-between items-center p-2.5 bg-slate-50 rounded-xl">
            <span class="text-slate-600 truncate mr-2">${escHtml(i.name)}</span>
            <span class="font-black text-slate-800 shrink-0 font-mono">${formatQty(i.qty, i.unit || 'Kg')} ${escHtml(i.unit || 'Kg')}</span>
          </div>
        `).join('') || '<div class="text-slate-400 text-center py-3">Belum ada bahan terdaftar</div>'}
      </div>
      <button onclick="openRestockModalFor('ikan_tenggiri')" class="w-full text-center py-2.5 text-xs font-bold text-blue-700 bg-blue-50/70 hover:bg-blue-100 rounded-xl transition">
        + Tambah Stok Ikan
      </button>
    </div>

    <!-- 2. GUDANG BAHAN KERING -->
    <div class="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-3 hover:border-amber-300 transition">
      <div class="flex items-center justify-between border-b border-slate-100 pb-2">
        <h4 class="font-bold text-slate-800 text-xs sm:text-sm">🌾 Gudang Bahan Kering</h4>
        <span class="text-[10px] bg-amber-50 text-amber-800 px-2 py-0.5 rounded font-bold">Suhu Ruang</span>
      </div>
      <div class="space-y-2 text-xs">
        ${(locs.gudang_kering?.items || []).map(i => `
          <div class="flex justify-between items-center p-2.5 bg-slate-50 rounded-xl">
            <span class="text-slate-600 truncate mr-2">${escHtml(i.name)}</span>
            <span class="font-black text-slate-800 shrink-0 font-mono">${formatQty(i.qty, i.unit || 'Kg')} ${escHtml(i.unit || 'Kg')}</span>
          </div>
        `).join('') || '<div class="text-slate-400 text-center py-3">Belum ada bahan terdaftar</div>'}
      </div>
      <button onclick="openRestockModalFor('tapioka')" class="w-full text-center py-2.5 text-xs font-bold text-amber-700 bg-amber-50/70 hover:bg-amber-100 rounded-xl transition">
        + Tambah Tepung / Tahu
      </button>
    </div>
  `;

  const finishedHtml = `
    <!-- 3. FREEZER PRODUK JADI -->
    <div class="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-3 hover:border-emerald-300 transition">
      <div class="flex items-center justify-between border-b border-slate-100 pb-2">
        <h4 class="font-bold text-slate-800 text-xs sm:text-sm">📦 Freezer Produk Jadi (Cadangan)</h4>
        <span class="text-[10px] bg-emerald-50 text-emerald-800 px-2 py-0.5 rounded font-bold">Stok Beku</span>
      </div>
      <div class="space-y-2 text-xs">
        ${(locs.freezer_produk_jadi?.items || []).map(i => `
          <div class="flex justify-between items-center p-2.5 bg-slate-50 rounded-xl">
            <span class="text-slate-600 truncate mr-2">${escHtml(i.name)}</span>
            <span class="font-black text-[#0F2C59] shrink-0 font-mono">${Number(i.qty) || 0} Pcs</span>
          </div>
        `).join('') || '<div class="text-slate-400 text-center py-3">Stok freezer masih 0</div>'}
      </div>
      <button onclick="openTransferModal()" class="w-full text-center py-2.5 text-xs font-bold text-emerald-700 bg-emerald-50/70 hover:bg-emerald-100 rounded-xl transition">
        🔄 Pindah ke Kedai
      </button>
    </div>

    <!-- 4. STOK DI KEDAI -->
    <div class="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-3 hover:border-purple-300 transition">
      <div class="flex items-center justify-between border-b border-slate-100 pb-2">
        <h4 class="font-bold text-slate-800 text-xs sm:text-sm">🥢 Stok di Kedai / Outlet</h4>
        <span class="text-[10px] bg-purple-50 text-purple-800 px-2 py-0.5 rounded font-bold">Siap Jual</span>
      </div>
      <div class="space-y-2 text-xs">
        ${(locs.kedai_outlet?.items || []).map(i => `
          <div class="flex justify-between items-center p-2.5 bg-slate-50 rounded-xl">
            <span class="text-slate-600 truncate mr-2">${escHtml(i.name)}</span>
            <span class="font-black text-purple-900 shrink-0 font-mono">${Number(i.qty) || 0} Pcs</span>
          </div>
        `).join('') || '<div class="text-slate-400 text-center py-3">Stok kedai masih 0</div>'}
      </div>
      <div class="w-full text-center py-2.5 text-xs font-semibold text-slate-400 bg-slate-50 rounded-xl">
        Otomatis berkurang saat upload penjualan
      </div>
    </div>
  `;

  if (rawContainer) rawContainer.innerHTML = rawHtml;
  if (finishedContainer) finishedContainer.innerHTML = finishedHtml;
  if (legacyContainer) legacyContainer.innerHTML = rawHtml + finishedHtml;
}

function renderMaterialLogs() {
  const tbody = document.getElementById('materialLogsTableBody');
  if (!tbody) return;

  if (!materialLogsData || materialLogsData.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="8" class="p-6 text-center text-slate-400">
          Belum ada riwayat pembelian bahan atau perpindahan stok yang tercatat.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = materialLogsData.map(log => {
    const isRestock = log.type === 'RESTOCK';
    const isOutflow = log.type === 'OUTFLOW';
    const isShortage = log.type === 'SHORTAGE';
    const badge = isRestock
      ? `<span class="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">Bahan Masuk</span>`
      : isShortage
      ? `<span class="px-2.5 py-0.5 rounded-full bg-rose-100 text-[#B5212A] border border-rose-200 text-[10px] font-bold">Bahan Kurang</span>`
      : isOutflow
      ? `<span class="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">Keluar Lainnya</span>`
      : `<span class="px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-800 text-[10px] font-bold">Pindah Lokasi</span>`;

    const qtyColor = isRestock
      ? 'text-emerald-600'
      : isShortage
      ? 'text-[#B5212A]'
      : isOutflow
      ? 'text-amber-600'
      : 'text-blue-600';
    const qtyPrefix = isRestock ? '+' : (isOutflow || isShortage) ? '-' : '';

    return `
      <tr class="hover:bg-slate-50 transition ${isShortage ? 'bg-rose-50/30' : ''}">
        <td class="p-3.5 font-mono font-bold text-slate-700">${escHtml(log.id)}</td>
        <td class="p-3.5 text-slate-500">${escHtml(log.date)} • ${escHtml(log.time)}</td>
        <td class="p-3.5">${badge}</td>
        <td class="p-3.5 font-bold text-[#0F2C59]">${escHtml(log.materialName)}</td>
        <td class="p-3.5 text-center font-black ${qtyColor}">
          ${qtyPrefix}${Number(log.qty) || 0} ${escHtml(log.unit || 'Kg')}
        </td>
        <td class="p-3.5 text-slate-600">${escHtml(log.location)}</td>
        <td class="p-3.5 font-medium text-slate-700">${escHtml(log.partner || '-')}</td>
        <td class="p-3.5 text-slate-500 italic">${escHtml(log.notes || '-')}</td>
      </tr>
    `;
  }).join('');
}

function openRestockModal() {
  const modal = document.getElementById('modalRestock');
  if (modal) modal.classList.remove('hidden');
  updateRestockUnitLabel();
}

function openRestockModalFor(matKey) {
  openRestockModal();
  const sel = document.getElementById('restockMaterialSelect');
  if (sel) {
    sel.value = matKey;
    updateRestockUnitLabel();
  }
}

function closeRestockModal() {
  const modal = document.getElementById('modalRestock');
  if (modal) modal.classList.add('hidden');
}

function updateRestockUnitLabel() {
  const sel = document.getElementById('restockMaterialSelect');
  if (!sel) return;
  const opt = sel.options[sel.selectedIndex];
  const unit = opt?.getAttribute('data-unit') || 'Kg';
  const loc = opt?.getAttribute('data-loc') || 'Freezer Dapur Utama';
  const lbl = document.getElementById('restockUnitLabel');
  const locPrev = document.getElementById('restockLocPreview');
  if (lbl) lbl.textContent = unit;
  if (locPrev) locPrev.value = loc;
}

async function saveRestockMaterial() {
  const matKey = document.getElementById('restockMaterialSelect').value;
  const qty = parseFloat(document.getElementById('restockQtyVal').value);
  const supplier = document.getElementById('restockSupplierVal').value.trim();
  const notes = document.getElementById('restockNotesVal').value.trim();

  if (!qty || qty <= 0) {
    showToast("Jumlah Belum Diisi", "Masukkan jumlah bahan masuk yang valid.", "warning");
    return;
  }

  try {
    const res = await apiFetch('/api/inventory/restock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ materialKey: matKey, qty, supplier, notes })
    });
    const json = await res.json();
    if (res.ok && json.success) {
      if (json.locations) locationsData = json.locations;
      renderMultiLocationCards();
      await fetchMaterialLogs();
      closeRestockModal();
      document.getElementById('restockQtyVal').value = '';
      document.getElementById('restockSupplierVal').value = '';
      document.getElementById('restockNotesVal').value = '';
      showToast("Bahan Masuk Dicatat", json.message || "Stok bahan baku bertambah.", "success");
    } else {
      showToast("Gagal Mencatat", json.message || "Terjadi kesalahan server.", "warning");
    }
  } catch (err) {
    showToast("Koneksi Gagal", "Tidak dapat terhubung ke server.", "warning");
  }
}

function openTransferModal() {
  refreshProductSelectOptions();
  renderTransferFifoPreview();
  const modal = document.getElementById('modalTransfer');
  if (modal) modal.classList.remove('hidden');
}

function closeTransferModal() {
  const modal = document.getElementById('modalTransfer');
  if (modal) modal.classList.add('hidden');
}

function renderTransferFifoPreview() {
  const box = document.getElementById('transferFifoPreview');
  const prodKey = document.getElementById('transferProdSelect')?.value;
  if (!box) return;

  const qtyReq = Math.max(0, parseInt(document.getElementById('transferQtyVal')?.value) || 0);
  const matching = (Array.isArray(finishedBatchStockData) ? finishedBatchStockData : []).filter(
    (b) => b.productKey === prodKey && Number(b.remainingFreezer) > 0
  );

  if (matching.length === 0) {
    box.innerHTML = `<div class="text-slate-500 font-medium">Belum ada batch stok di Freezer untuk produk ini.</div>`;
    return;
  }

  let needed = qtyReq;
  const rows = matching.map((b, idx) => {
    const avail = Number(b.remainingFreezer) || 0;
    const take = qtyReq > 0 ? Math.min(avail, needed) : 0;
    if (qtyReq > 0) needed -= take;

    const lvlDot = b.expiryLevel === 'merah' ? 'bg-rose-500' : (b.expiryLevel === 'kuning' ? 'bg-amber-500' : 'bg-emerald-500');
    const takeTag = qtyReq > 0 && take > 0
      ? `<span class="px-1.5 py-0.5 rounded bg-[#0F2C59] text-white font-bold">Ambil ${take} Pcs</span>`
      : '';
    return `
      <div class="flex items-center justify-between gap-2 py-0.5 ${idx === 0 ? 'font-bold text-slate-800' : 'text-slate-600'}">
        <div class="flex items-center gap-1.5 min-w-0 truncate">
          <span class="w-2 h-2 rounded-full ${lvlDot} shrink-0"></span>
          <span>Batch #${escHtml(b.batchNum || 1)} (${escHtml(b.productionDateLabel)} ➔ ${escHtml(b.expiryDateLabel)})</span>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          <span class="font-mono">Sisa ${avail}</span>
          ${takeTag}
        </div>
      </div>
    `;
  });

  box.innerHTML = `
    <div class="font-bold text-amber-900 flex items-center justify-between">
      <span>Prioritas Potong FIFO (Terlama Dulu):</span>
      ${qtyReq > 0 && needed > 0 ? `<span class="text-rose-700 font-bold">Kurang ${needed} Pcs</span>` : ''}
    </div>
    <div class="space-y-0.5">${rows.slice(0, 3).join('')}${matching.length > 3 ? `<div class="text-slate-400">+ ${matching.length - 3} batch berikutnya</div>` : ''}</div>
  `;
}

function setFinishedBatchFilter(filter) {
  currentFinishedBatchFilter = filter || 'all';
  ['all', 'expiring', 'freezer', 'kedai'].forEach((f) => {
    const btn = document.getElementById('btnFinishedFilter_' + f);
    if (!btn) return;
    if (f === currentFinishedBatchFilter) {
      btn.className = f === 'expiring'
        ? 'px-3 py-1.5 rounded-xl bg-amber-500 text-white font-bold transition'
        : 'px-3 py-1.5 rounded-xl bg-[#0F2C59] text-white font-bold transition';
    } else {
      btn.className = 'px-3 py-1.5 rounded-xl bg-slate-100 text-slate-600 hover:bg-slate-200 font-semibold transition';
    }
  });
  renderFinishedBatchStock();
}

function getExpiryBadgeHtml(batch) {
  const days = Number(batch.daysLeft);
  if (batch.isExpired || days <= 0) {
    const past = Math.abs(days);
    return `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-100 text-rose-800 border border-rose-200 text-[11px] font-bold">
      <span class="w-2 h-2 rounded-full bg-rose-500"></span> Kedaluwarsa${past > 0 ? ` (${past} hr lalu)` : ' (Hari ini)'}
    </span>`;
  }
  if (batch.expiryLevel === 'merah') {
    return `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-100 text-rose-800 border border-rose-200 text-[11px] font-bold">
      <span class="w-2 h-2 rounded-full bg-rose-500"></span> Kritis • Sisa ${days} hari
    </span>`;
  }
  if (batch.expiryLevel === 'kuning') {
    return `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-bold">
      <span class="w-2 h-2 rounded-full bg-amber-500"></span> Mendekati • Sisa ${days} hari
    </span>`;
  }
  return `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">
    <span class="w-2 h-2 rounded-full bg-emerald-500"></span> Aman • Sisa ${days} hari
  </span>`;
}

function renderFinishedBatchStock() {
  const tbody = document.getElementById('finishedBatchTableBody');
  const countBadge = document.getElementById('finishedBatchCountBadge');
  const warnBadge = document.getElementById('finishedBatchWarningBadge');
  if (!tbody) return;

  const allActive = Array.isArray(finishedBatchStockData) ? finishedBatchStockData : [];
  if (countBadge) countBadge.textContent = `${allActive.length} Batch Aktif`;

  const expiringCount = allActive.filter((b) => b.expiryLevel === 'kuning' || b.expiryLevel === 'merah').length;
  if (warnBadge) {
    if (expiringCount > 0) {
      warnBadge.textContent = `⚠️ ${expiringCount} Perlu Prioritas FIFO`;
      warnBadge.classList.remove('hidden');
    } else {
      warnBadge.classList.add('hidden');
    }
  }

  let list = allActive;
  if (currentFinishedBatchFilter === 'expiring') {
    list = allActive.filter((b) => b.expiryLevel === 'kuning' || b.expiryLevel === 'merah');
  } else if (currentFinishedBatchFilter === 'freezer') {
    list = allActive.filter((b) => Number(b.remainingFreezer) > 0);
  } else if (currentFinishedBatchFilter === 'kedai') {
    list = allActive.filter((b) => Number(b.remainingKedai) > 0);
  }

  if (list.length === 0) {
    const emptyMsg = allActive.length === 0
      ? 'Belum ada batch produk jadi tersisa. Stok akan muncul otomatis beserta tanggal kedaluwarsanya setelah dapur selesai produksi.'
      : 'Tidak ada batch yang cocok dengan filter ini.';
    tbody.innerHTML = `<tr><td colspan="4" class="p-6 text-center text-slate-400">${escHtml(emptyMsg)}</td></tr>`;
    return;
  }

  tbody.innerHTML = list.map((b) => {
    const rowBg = b.expiryLevel === 'merah'
      ? 'bg-rose-50/40 hover:bg-rose-50/70'
      : b.expiryLevel === 'kuning'
      ? 'bg-amber-50/40 hover:bg-amber-50/70'
      : 'hover:bg-slate-50';
    const remFreezer = Number(b.remainingFreezer) || 0;
    const remKedai = Number(b.remainingKedai) || 0;
    const remTotal = Number(b.remainingTotal) || (remFreezer + remKedai);

    return `
      <tr class="${rowBg} transition">
        <td class="p-3.5 align-top">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="font-bold text-[#0F2C59]">${escHtml(b.product || b.productKey)}</span>
            ${b.isFifoPriorityFreezer ? '<span class="px-2 py-0.5 rounded-full bg-blue-100 text-[#0F2C59] text-[10px] font-black">Prioritas FIFO</span>' : ''}
          </div>
          <div class="text-[11px] text-slate-400 mt-0.5 font-mono">Batch #${escHtml(b.batchNum || 1)} · ${escHtml(b.id || b.batchId || '')}</div>
        </td>
        <td class="p-3.5 align-top">
          <div class="font-bold text-slate-800">${escHtml(b.productionDateLabel)} <span class="text-slate-400">➔</span> <span class="${b.expiryLevel === 'merah' ? 'text-rose-700' : b.expiryLevel === 'kuning' ? 'text-amber-700' : 'text-[#0F2C59]'}">${escHtml(b.expiryDateLabel)}</span></div>
          <div class="text-[11px] text-slate-400 mt-0.5">Masa simpan ${Number(b.shelfLifeDays) || 30} hari</div>
        </td>
        <td class="p-3.5 align-top">
          <div class="flex items-center gap-1.5 flex-wrap">
            ${remFreezer > 0 ? `<span class="px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold text-[11px]">Freezer: ${remFreezer} Pcs</span>` : ''}
            ${remKedai > 0 ? `<span class="px-2 py-0.5 rounded-lg bg-purple-50 text-purple-800 border border-purple-200 font-bold text-[11px]">Kedai: ${remKedai} Pcs</span>` : ''}
          </div>
          <div class="text-[11px] text-slate-500 mt-1 font-bold">Total Sisa: ${remTotal} Pcs</div>
        </td>
        <td class="p-3.5 align-top text-center">
          ${getExpiryBadgeHtml(b)}
        </td>
      </tr>
    `;
  }).join('');
}

async function saveTransferStock() {
  const prodKey = document.getElementById('transferProdSelect').value;
  const qty = parseInt(document.getElementById('transferQtyVal').value);
  const notes = document.getElementById('transferNotesVal').value.trim();

  if (!qty || qty <= 0) {
    showToast("Jumlah Belum Valid", "Masukkan jumlah Pcs yang ingin dipindahkan.", "warning");
    return;
  }

  try {
    const res = await apiFetch('/api/inventory/transfer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ productKey: prodKey, qty, notes })
    });
    const json = await res.json();
    if (res.ok && json.success) {
      if (json.locations) locationsData = json.locations;
      if (json.cycle) {
        cycleData = json.cycle;
        updateCycleDOM();
      }
      if (Array.isArray(json.finishedBatchStock)) {
        finishedBatchStockData = json.finishedBatchStock;
      }
      renderMultiLocationCards();
      renderFinishedBatchStock();
      renderTransferFifoPreview();
      renderKitchenStockStatus();
      await Promise.all([fetchMaterialLogs(), fetchBatches()]);
      closeTransferModal();
      document.getElementById('transferQtyVal').value = '';
      document.getElementById('transferNotesVal').value = '';
      showToast("Pindah Stok Berhasil", json.message || "Produk dipindahkan ke Kedai.", "success");
    } else {
      showToast("Gagal Pindah Stok", json.message || "Stok freezer tidak mencukupi.", "warning");
    }
  } catch (err) {
    showToast("Koneksi Gagal", "Tidak dapat terhubung ke server.", "warning");
  }
}

// --- Master Resep (BOM) & HPP Costing CRUD ---
let recipesData = {};

function initRecipesData(apiProductsList = null) {
  if (Array.isArray(apiProductsList) && apiProductsList.length > 0) {
    recipesData = {};
    apiProductsList.forEach(p => {
      recipesData[p.key] = p;
    });
    syncLocalMenuWithRecipes();
    return;
  }

  if (!recipesData || Object.keys(recipesData).length === 0) {
    recipesData = {
      batagor: {
        id: "PROD-01",
        key: "batagor",
        category: "batagor",
        name: "Batagor Super",
        perBatch: 100,
        unit: "Pcs",
        shelfLifeDays: 30,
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
        perBatch: 100,
        unit: "Pcs",
        shelfLifeDays: 45,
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
        perBatch: 80,
        unit: "Pcs",
        shelfLifeDays: 30,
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
        perBatch: 100,
        unit: "Pcs",
        shelfLifeDays: 45,
        estHpp: 7450,
        sellingPrice: 11000,
        ingredients: [
          { name: "Daging Ikan Tenggiri Giling", qty: 10.0, unit: "Kg", costPerUnit: 65000 },
          { name: "Tepung Tapioka Super", qty: 6.0, unit: "Kg", costPerUnit: 12000 },
          { name: "Santan & Bawang Merah", qty: 2.0, unit: "Kg", costPerUnit: 22000 }
        ]
      }
    };
    syncLocalMenuWithRecipes();
  }
}

function syncLocalMenuWithRecipes() {
  Object.keys(LOCAL_MENU_DB).forEach(k => {
    if (!recipesData[k]) delete LOCAL_MENU_DB[k];
  });
  Object.keys(recipesData).forEach(k => {
    const r = recipesData[k];
    LOCAL_MENU_DB[k] = {
      name: r.name,
      category: r.category,
      perBatch: r.perBatch,
      ingredients: (r.ingredients || []).map(ing => ({
        name: ing.name,
        qty: ing.qty,
        unit: ing.unit,
        costPerUnit: ing.costPerUnit || 0
      }))
    };
    productsData[k] = r;
  });
}

function renderOwnerBomCards() {
  const container = document.getElementById('bomCardsGrid');
  const countBadge = document.getElementById('bomCountBadge');
  if (!container) return;

  const keys = Object.keys(recipesData);
  if (countBadge) {
    countBadge.innerText = `${keys.length} Menu Terdaftar`;
  }

  if (keys.length === 0) {
    container.innerHTML = `
      <div class="col-span-full py-12 text-center text-slate-400 bg-slate-50 border border-dashed border-slate-200 rounded-2xl">
        <div class="text-3xl mb-2">📋</div>
        <div class="font-bold text-slate-600">Belum ada resep terdaftar</div>
        <div class="text-xs mt-1">Klik tombol "+ Tambah Menu Baru" di atas untuk menambahkan resep &amp; harga bahan.</div>
      </div>
    `;
    return;
  }

  container.innerHTML = keys.map(key => {
    const prod = recipesData[key];
    const totalCost = (prod.ingredients || []).reduce((acc, ing) => {
      return acc + ((Number(ing.qty) || 0) * (Number(ing.costPerUnit) || 0));
    }, 0);
    const perBatch = Number(prod.perBatch) || 1;
    const estHpp = Math.round(totalCost / perBatch);
    const sellingPrice = Number(prod.sellingPrice) || 0;
    const margin = sellingPrice > 0 ? sellingPrice - estHpp : 0;
    const marginPercent = sellingPrice > 0 ? Math.round((margin / sellingPrice) * 100) : 0;

    const categoryBadgeStyles = prod.category === 'batagor'
      ? 'bg-amber-50 text-amber-800 border-amber-200'
      : prod.category === 'pempek'
      ? 'bg-blue-50 text-blue-800 border-blue-200'
      : 'bg-emerald-50 text-emerald-800 border-emerald-200';

    return `
      <div class="p-4 rounded-2xl border border-slate-200 bg-slate-50 flex flex-col justify-between hover:border-slate-300 transition shadow-2xs">
        <div>
          <div class="flex items-start justify-between gap-1 mb-1">
            <div>
              <div class="font-bold text-sm text-[#0F2C59] leading-tight">${escHtml(prod.name)}</div>
              <div class="text-[11px] text-slate-500 font-medium mt-0.5">1 Resep = ${perBatch} Pcs</div>
            </div>
            <span class="text-[10px] font-bold px-2 py-0.5 rounded-md border ${categoryBadgeStyles} uppercase">
              ${escHtml(prod.category || 'Menu')}
            </span>
          </div>

          <div class="mt-2.5 text-slate-700 space-y-1.5 text-[11px] bg-white p-3 rounded-xl border border-slate-200/80">
            <div class="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Komposisi &amp; Biaya:</div>
            ${(prod.ingredients || []).map(ing => `
              <div class="flex justify-between items-center text-slate-600">
                <span>• ${ing.qty} ${escHtml(ing.unit)} ${escHtml(ing.name)}</span>
                <span class="text-slate-400 font-medium">@Rp ${(Number(ing.costPerUnit) || 0).toLocaleString('id-ID')}</span>
              </div>
            `).join('')}
          </div>

          <div class="mt-3 pt-2.5 border-t border-slate-200 space-y-1">
            <div class="flex justify-between items-center text-xs">
              <span class="text-slate-500 font-semibold">Modal / Pcs:</span>
              <span class="font-black text-[#1E4E8C] text-sm">Rp ${estHpp.toLocaleString('id-ID')} <span class="text-[10px] font-normal text-slate-400">/ pcs</span></span>
            </div>
            ${sellingPrice > 0 ? `
              <div class="flex justify-between items-center text-[11px] text-slate-500 pt-0.5">
                <span>Harga Jual: Rp ${sellingPrice.toLocaleString('id-ID')}</span>
                <span class="text-emerald-700 font-bold">Untung Rp ${margin.toLocaleString('id-ID')} (${marginPercent}%)</span>
              </div>
            ` : ''}
          </div>
        </div>

        <div class="mt-3 pt-2.5 border-t border-slate-200/80 flex items-center justify-between">
          <span class="text-[10px] text-slate-400 font-semibold">Modal 1 Resep: Rp ${totalCost.toLocaleString('id-ID')}</span>
          <div class="flex items-center gap-1.5">
            <button onclick="openEditRecipeModal('${escHtml(key)}')" class="px-2.5 py-1.5 bg-white hover:bg-blue-50 border border-slate-200 hover:border-blue-300 rounded-lg text-slate-700 hover:text-[#1E4E8C] font-bold text-[11px] transition flex items-center gap-1 shadow-2xs">
              <span>✏️ Edit</span>
            </button>
            <button onclick="deleteRecipe('${escHtml(key)}')" class="px-2.5 py-1.5 bg-white hover:bg-red-50 border border-slate-200 hover:border-red-300 rounded-lg text-slate-400 hover:text-red-600 font-bold text-[11px] transition shadow-2xs" title="Hapus Resep">
              <span>🗑️</span>
            </button>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function openAddRecipeModal() {
  document.getElementById('recipeFormKey').value = '';
  document.getElementById('recipeModalTitle').innerText = 'Tambah Resep Menu Baru';
  document.getElementById('recipeFormName').value = '';
  document.getElementById('recipeFormCategory').value = 'pempek';
  document.getElementById('recipeFormPerBatch').value = '100';
  document.getElementById('recipeFormSellingPrice').value = '12000';
  document.getElementById('recipeFormShelfLife').value = '30';

  const rows = document.getElementById('recipeIngredientRows');
  rows.innerHTML = '';
  addIngredientRow("Daging Ikan Tenggiri Giling", "10.0", "Kg", "65000");
  addIngredientRow("Tepung Tapioka Super", "6.0", "Kg", "12000");
  addIngredientRow("Garam & Bumbu Racik", "1.0", "Kg", "30000");

  recalculateModalHpp();
  document.getElementById('modalRecipeForm').classList.remove('hidden');
}

function openEditRecipeModal(key) {
  const prod = recipesData[key];
  if (!prod) return;

  document.getElementById('recipeFormKey').value = key;
  document.getElementById('recipeModalTitle').innerText = 'Edit Resep & Modal: ' + prod.name;
  document.getElementById('recipeFormName').value = prod.name;
  document.getElementById('recipeFormCategory').value = prod.category || 'pempek';
  document.getElementById('recipeFormPerBatch').value = prod.perBatch || 100;
  document.getElementById('recipeFormSellingPrice').value = prod.sellingPrice || 0;
  document.getElementById('recipeFormShelfLife').value = prod.shelfLifeDays || 30;

  const rows = document.getElementById('recipeIngredientRows');
  rows.innerHTML = '';
  if (Array.isArray(prod.ingredients) && prod.ingredients.length > 0) {
    prod.ingredients.forEach(ing => {
      addIngredientRow(ing.name, ing.qty, ing.unit, ing.costPerUnit);
    });
  } else {
    addIngredientRow("", "", "Kg", "");
  }

  recalculateModalHpp();
  document.getElementById('modalRecipeForm').classList.remove('hidden');
}

function closeRecipeModal() {
  document.getElementById('modalRecipeForm').classList.add('hidden');
}

function addIngredientRow(name = '', qty = '', unit = 'Kg', cost = '') {
  const rows = document.getElementById('recipeIngredientRows');
  if (!rows) return;
  const div = document.createElement('div');
  div.className = 'recipe-ing-row grid grid-cols-12 gap-2 items-center';
  div.innerHTML = `
    <input type="text" value="${escHtml(name)}" placeholder="Nama bahan..." class="recipe-ing-name col-span-5 px-2.5 py-1.5 border border-slate-200 rounded-lg font-semibold text-slate-800 text-xs focus:outline-hidden focus:border-[#3A86FF]">
    <input type="number" step="0.1" min="0" value="${escHtml(qty)}" placeholder="0.0" oninput="recalculateModalHpp()" class="recipe-ing-qty col-span-2 px-2 py-1.5 border border-slate-200 rounded-lg font-bold text-slate-800 text-right text-xs focus:outline-hidden focus:border-[#3A86FF]">
    <select class="recipe-ing-unit col-span-2 px-1.5 py-1.5 border border-slate-200 rounded-lg font-semibold text-slate-700 bg-white text-xs focus:outline-hidden focus:border-[#3A86FF]">
      <option value="Kg" ${unit === 'Kg' ? 'selected' : ''}>Kg</option>
      <option value="Pcs" ${unit === 'Pcs' ? 'selected' : ''}>Pcs</option>
      <option value="Gram" ${unit === 'Gram' ? 'selected' : ''}>Gram</option>
      <option value="Liter" ${unit === 'Liter' ? 'selected' : ''}>Liter</option>
      <option value="Bungkus" ${unit === 'Bungkus' ? 'selected' : ''}>Bungkus</option>
    </select>
    <input type="number" min="0" value="${escHtml(cost)}" placeholder="65000" oninput="recalculateModalHpp()" class="recipe-ing-cost col-span-2 px-2 py-1.5 border border-slate-200 rounded-lg font-bold text-slate-800 text-right text-xs focus:outline-hidden focus:border-[#3A86FF]">
    <button type="button" onclick="this.closest('.recipe-ing-row').remove(); recalculateModalHpp();" class="col-span-1 text-slate-400 hover:text-red-500 font-black text-center text-sm transition" title="Hapus Bahan">&times;</button>
  `;
  rows.appendChild(div);
  recalculateModalHpp();
}

function recalculateModalHpp() {
  const perBatchInput = document.getElementById('recipeFormPerBatch');
  const sellingPriceInput = document.getElementById('recipeFormSellingPrice');
  if (!perBatchInput || !sellingPriceInput) return;

  const perBatch = Number(perBatchInput.value) || 1;
  const sellingPrice = Number(sellingPriceInput.value) || 0;
  const rows = document.querySelectorAll('.recipe-ing-row');
  let totalCost = 0;

  rows.forEach(r => {
    const qty = Number(r.querySelector('.recipe-ing-qty')?.value) || 0;
    const cost = Number(r.querySelector('.recipe-ing-cost')?.value) || 0;
    totalCost += (qty * cost);
  });

  const estHpp = Math.round(totalCost / perBatch);
  const margin = sellingPrice - estHpp;
  const marginPercent = sellingPrice > 0 ? Math.round((margin / sellingPrice) * 100) : 0;

  const hppEl = document.getElementById('modalEstHppText');
  const totalCostEl = document.getElementById('modalTotalCostText');
  const sellEl = document.getElementById('modalSellingPriceText');
  const marginEl = document.getElementById('modalMarginText');

  if (hppEl) hppEl.innerText = `Rp ${estHpp.toLocaleString('id-ID')} / pcs`;
  if (totalCostEl) totalCostEl.innerText = `Rp ${totalCost.toLocaleString('id-ID')}`;
  if (sellEl) sellEl.innerText = `Rp ${sellingPrice.toLocaleString('id-ID')}`;
  if (marginEl) {
    if (sellingPrice > 0) {
      marginEl.className = margin >= 0 ? "font-bold text-emerald-700" : "font-bold text-rose-600";
      marginEl.innerText = `Rp ${margin.toLocaleString('id-ID')} (${marginPercent}%)`;
    } else {
      marginEl.innerText = "-";
    }
  }
}

async function saveRecipeForm() {
  const name = document.getElementById('recipeFormName').value.trim();
  if (!name) {
    showToast("Nama Menu Kosong", "Silakan masukkan nama menu terlebih dahulu.", "warning");
    return;
  }

  let key = document.getElementById('recipeFormKey').value.trim();
  if (!key) {
    key = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || `menu_${Date.now()}`;
  }

  const category = document.getElementById('recipeFormCategory').value;
  const perBatch = Math.max(1, Number(document.getElementById('recipeFormPerBatch').value) || 100);
  const sellingPrice = Math.max(0, Number(document.getElementById('recipeFormSellingPrice').value) || 0);
  const shelfLifeDays = Math.max(1, Number(document.getElementById('recipeFormShelfLife').value) || 30);

  const rows = document.querySelectorAll('.recipe-ing-row');
  const ingredients = [];
  let totalCost = 0;

  rows.forEach(r => {
    const ingName = r.querySelector('.recipe-ing-name')?.value.trim();
    const qty = Math.max(0, Number(r.querySelector('.recipe-ing-qty')?.value) || 0);
    const unit = r.querySelector('.recipe-ing-unit')?.value || 'Kg';
    const costPerUnit = Math.max(0, Number(r.querySelector('.recipe-ing-cost')?.value) || 0);
    if (ingName) {
      ingredients.push({ name: ingName, qty, unit, costPerUnit });
      totalCost += (qty * costPerUnit);
    }
  });

  if (ingredients.length === 0) {
    showToast("Bahan Belum Diisi", "Tambahkan minimal 1 bahan baku untuk resep ini.", "warning");
    return;
  }

  const estHpp = Math.round(totalCost / perBatch);
  const productData = {
    id: recipesData[key]?.id || `PROD-${String(Object.keys(recipesData).length + 1).padStart(2, '0')}`,
    key,
    name,
    category,
    perBatch,
    unit: "Pcs",
    shelfLifeDays,
    sellingPrice,
    estHpp,
    ingredients
  };

  try {
    const res = await apiFetch('/api/master/products/' + encodeURIComponent(key), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(productData)
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      showToast("Gagal Simpan Resep", json.message || "Terjadi kesalahan saat menyimpan.", "warning");
      return;
    }

    await fetchMasterData();
    closeRecipeModal();
    renderOwnerBomCards();
    renderKitchenMenuCards();
    renderKitchenStockStatus();
    updateMenuSummary();
    renderIngredientsList();
    showToast("Resep Disimpan", `Menu ${name} (Modal Rp ${estHpp.toLocaleString('id-ID')}/pcs) telah disimpan.`, "success");
  } catch (err) {
    showToast("Koneksi Gagal", "Tidak dapat menghubungi server.", "warning");
  }
}

async function deleteRecipe(key) {
  if (!recipesData[key]) return;
  const keys = Object.keys(recipesData);
  if (keys.length <= 1) {
    showToast("Tidak Bisa Dihapus", "Minimal harus tersisa 1 menu pada daftar resep.", "warning");
    return;
  }

  const prodName = recipesData[key].name;
  const ok = await showConfirmModal('Hapus Resep?', `Hapus menu "${prodName}" dari daftar resep?`, 'Ya, Hapus');
  if (!ok) return;

  try {
    const res = await apiFetch('/api/master/products/' + encodeURIComponent(key), {
      method: 'DELETE'
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      showToast("Gagal Menghapus", json.message || "Resep gagal dihapus.", "warning");
      return;
    }

    await fetchMasterData();
    renderOwnerBomCards();
    renderKitchenMenuCards();
    renderKitchenStockStatus();
    updateMenuSummary();
    renderIngredientsList();
    showToast("Resep Dihapus", `Menu "${prodName}" telah dihapus.`, "warning");
  } catch (err) {
    showToast("Koneksi Gagal", "Tidak dapat menghubungi server.", "warning");
  }
}

// --- Owner Tabs & Dedicated Sidebar ---
let currentInventorySubtab = 'raw';

function toggleInventoryDropdown(e) {
  if (e) e.stopPropagation();
  const submenu = document.getElementById('inventorySubmenu');
  const chevron = document.getElementById('inventoryDropdownChevron');
  if (!submenu) {
    setOwnerTab('inventory');
    return;
  }

  const isHidden = submenu.classList.contains('hidden');
  if (isHidden) {
    submenu.classList.remove('hidden');
    if (chevron) chevron.classList.add('rotate-180');
  } else {
    submenu.classList.add('hidden');
    if (chevron) chevron.classList.remove('rotate-180');
  }
}

function setOwnerInventorySubtab(subtab) {
  currentInventorySubtab = subtab || 'raw';
  setOwnerTab('inventory', true);

  const submenu = document.getElementById('inventorySubmenu');
  const chevron = document.getElementById('inventoryDropdownChevron');
  if (submenu) submenu.classList.remove('hidden');
  if (chevron) chevron.classList.add('rotate-180');

  ['raw', 'finished', 'history'].forEach(st => {
    const content = document.getElementById('inventorySubContent_' + st);
    const btn = document.getElementById('sidebarSubBtn_' + st);
    if (content) {
      if (st === currentInventorySubtab) content.classList.remove('hidden');
      else content.classList.add('hidden');
    }
    if (btn) {
      if (st === currentInventorySubtab) {
        btn.className = "w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold bg-blue-50 text-[#0F2C59] transition text-left";
      } else {
        btn.className = "w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-50 transition text-left";
      }
    }
  });

  const subTitles = {
    raw: "Raw Material Inventory",
    finished: "Finished Goods (SKU)",
    history: "Stock Ledger & Mutasi"
  };
  const pageTitle = document.getElementById('ownerPageHeaderTitle');
  if (pageTitle && subTitles[currentInventorySubtab]) {
    pageTitle.innerText = subTitles[currentInventorySubtab];
  }

  renderMultiLocationCards();
  renderFinishedBatchStock();
  renderOwnerInventoryTable();
  renderMaterialLogs();
  if (currentInventorySubtab === 'finished') {
    fetchInventorySummary();
  }
  closeOwnerMobileSidebar();
}

function setOwnerTab(tab, skipSubtabSync = false) {
  const titles = {
    summary: "Executive Overview",
    batches: "Audit Log Produksi",
    inventory: "Inventory & Supply",
    bom: "Master BOM & COGS (HPP)",
    accounts: "Access & User Control"
  };

  ['summary', 'batches', 'inventory', 'bom', 'accounts'].forEach(t => {
    document.getElementById('ownerTabContent_' + t)?.classList.add('hidden');
    const sBtn = document.getElementById('sidebarBtn_' + t);
    if (sBtn) {
      if (t === 'inventory') {
        sBtn.className = "sidebar-link w-full flex items-center justify-between rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-50 transition";
      } else {
        sBtn.className = "sidebar-link w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-50 transition text-left";
      }
    }
  });

  document.getElementById('ownerTabContent_' + tab)?.classList.remove('hidden');
  const activeSidebarBtn = document.getElementById('sidebarBtn_' + tab);
  if (activeSidebarBtn) {
    if (tab === 'inventory') {
      activeSidebarBtn.className = "sidebar-link active w-full flex items-center justify-between rounded-xl text-xs font-bold transition";
    } else {
      activeSidebarBtn.className = "sidebar-link active w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-bold transition text-left";
    }
  }

  if (tab !== 'inventory') {
    ['raw', 'finished', 'history'].forEach(st => {
      const btn = document.getElementById('sidebarSubBtn_' + st);
      if (btn) btn.className = "w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-50 transition text-left";
    });
  }

  const pageTitle = document.getElementById('ownerPageHeaderTitle');
  if (pageTitle && titles[tab]) {
    pageTitle.innerText = titles[tab];
  }

  const topDateBar = document.getElementById('ownerTopDateBar');
  if (topDateBar) {
    const showDateBar = (tab === 'summary' || tab === 'batches');
    topDateBar.classList.toggle('hidden', !showDateBar);
  }
  closeOwnerCalendar();

  if (tab === 'summary') {
    renderOwnerStoreStatus();
    renderOwnerKpiCards();
    updateCycleDOM();
    setTimeout(() => drawChart(), 100);
  } else if (tab === 'batches') {
    renderOwnerBatchTable();
  } else if (tab === 'inventory') {
    if (!skipSubtabSync) {
      setOwnerInventorySubtab(currentInventorySubtab || 'raw');
      return;
    }
    renderMultiLocationCards();
    renderFinishedBatchStock();
    renderOwnerInventoryTable();
    renderMaterialLogs();
  } else if (tab === 'bom') {
    renderOwnerBomCards();
  } else if (tab === 'accounts') {
    syncOwnerCredentialsForm();
    fetchAndRenderUsers();
    fetchAndRenderTrustedDevices();
  }
  closeOwnerMobileSidebar();
}

// --- Owner: Kelola Akun & Auto-Generated PIN (Arahan Pembimbing Bimbingan 5) ---
async function fetchAndRenderUsers() {
  try {
    const res = await apiFetch('/api/users');
    if (res.ok) {
      const json = await res.json();
      if (Array.isArray(json.users)) {
        usersData = json.users;
        karyawanPinReady = usersData.some(u => u.role === 'karyawan');
        renderOwnerAccountsList();
      }
    }
  } catch (err) {
    console.warn("Failed loading users:", err.message);
  }
}

function clearRevealedPinTimers(userId) {
  const entry = revealedUserPins[userId];
  if (!entry) return;
  if (entry.timeoutId) clearTimeout(entry.timeoutId);
  if (entry.intervalId) clearInterval(entry.intervalId);
}

function hideRevealedUserPin(userId, shouldRender = true) {
  clearRevealedPinTimers(userId);
  delete revealedUserPins[userId];
  if (shouldRender) renderOwnerAccountsList();
}

function clearAllRevealedUserPins(shouldRender = false) {
  Object.keys(revealedUserPins).forEach((id) => {
    clearRevealedPinTimers(id);
    delete revealedUserPins[id];
  });
  if (shouldRender) renderOwnerAccountsList();
}

async function copyRevealedUserPin(userId) {
  const entry = revealedUserPins[userId];
  const user = usersData.find(u => u.id === userId);
  if (!entry || !entry.pin) return;
  await copyTextValue(
    entry.pin,
    'PIN Disalin',
    `PIN ${user?.name || 'pengguna'} siap digunakan.`,
    'Salin PIN'
  );
}

async function handleViewUserPin(userId) {
  if (!userId) return;
  try {
    const res = await apiFetch(`/api/users/${encodeURIComponent(userId)}/pin`);
    const json = await res.json();
    if (!res.ok || !json.success || !json.pin) {
      if (json.code === 'LEGACY_PIN_UNAVAILABLE') {
        clearRevealedPinTimers(userId);
        revealedUserPins[userId] = {
          legacyError: json.message || "PIN lama belum tersimpan untuk fitur Lihat PIN. Klik 'Buat PIN Baru' sekali agar bisa dilihat."
        };
        renderOwnerAccountsList();
        showToast('PIN Belum Tersimpan', "Klik 'Buat PIN Baru' sekali agar PIN bisa dilihat kapan saja.", 'info');
      } else {
        showToast('Gagal Membuka PIN', json.message || 'PIN tidak dapat ditampilkan.', 'warning');
      }
      return;
    }

    clearRevealedPinTimers(userId);
    const expiresAt = Date.now() + 15000;
    const timeoutId = setTimeout(() => hideRevealedUserPin(userId), 15000);
    const intervalId = setInterval(() => {
      const entry = revealedUserPins[userId];
      if (!entry || Date.now() >= entry.expiresAt) {
        hideRevealedUserPin(userId);
        return;
      }
      const el = document.querySelector(`[data-pin-countdown="${userId}"]`);
      if (el) {
        const secs = Math.max(1, Math.ceil((entry.expiresAt - Date.now()) / 1000));
        el.textContent = `Sembunyi otomatis ${secs} dtk`;
      }
    }, 1000);

    revealedUserPins[userId] = {
      pin: String(json.pin),
      expiresAt,
      timeoutId,
      intervalId
    };
    renderOwnerAccountsList();
  } catch (err) {
    showToast('Koneksi Gagal', 'Tidak dapat menghubungi server.', 'warning');
  }
}

function renderOwnerAccountsList() {
  const container = document.getElementById('usersListContainer');
  const badge = document.getElementById('accountsCountBadge');
  if (!container) return;

  const list = Array.isArray(usersData) ? usersData : [];
  if (badge) badge.textContent = `${list.length} Akun`;

  if (list.length === 0) {
    container.innerHTML = `<div class="p-6 text-center text-slate-400">Belum ada akun terdaftar.</div>`;
    return;
  }

  container.innerHTML = list.map(u => {
    const isSelf = currentUser && u.id === currentUser.id;
    const isOwner = u.role === 'owner';
    const rolePill = isOwner
      ? `<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">👑 Owner</span>`
      : `<span class="px-2 py-0.5 rounded-full bg-blue-100 text-[#0F2C59] text-[10px] font-bold">👨‍🍳 Karyawan</span>`;

    const revealed = revealedUserPins[u.id];
    const isPinShowing = Boolean(revealed && revealed.pin && Date.now() < revealed.expiresAt);
    const isLegacyNotice = Boolean(revealed && revealed.legacyError);
    const secsLeft = isPinShowing ? Math.max(1, Math.ceil((revealed.expiresAt - Date.now()) / 1000)) : 0;

    return `
      <div class="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 hover:bg-slate-50 transition">
        <div class="space-y-1.5 min-w-0">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="font-bold text-sm text-slate-800">${escHtml(u.name)}</span>
            ${rolePill}
            ${isSelf ? '<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">Akun Anda</span>' : ''}
            ${u.mustRotatePin ? '<span class="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-bold">PIN Awal (Ganti Segera)</span>' : ''}
          </div>
          <div class="text-[11px] text-slate-400">Terdaftar: ${escHtml(u.createdAt || '-')}</div>
          ${isPinShowing ? `
            <div class="mt-1.5 inline-flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-xl bg-blue-50/80 border border-blue-200">
              <span class="text-[11px] font-bold text-slate-600">PIN:</span>
              <code class="font-mono font-black text-base tracking-[0.3em] text-[#0F2C59] select-all">${escHtml(revealed.pin)}</code>
              <button type="button" onclick="copyRevealedUserPin('${escHtml(u.id)}')" class="px-2 py-0.5 rounded-lg bg-[#0F2C59] hover:bg-[#1E4E8C] text-white font-bold text-[11px] transition">
                Salin
              </button>
              <span data-pin-countdown="${escHtml(u.id)}" class="text-[10px] font-semibold text-slate-500">Sembunyi otomatis ${secsLeft} dtk</span>
            </div>
          ` : ''}
          ${isLegacyNotice ? `
            <div class="mt-1.5 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-medium">
              ${escHtml(revealed.legacyError)}
            </div>
          ` : ''}
        </div>
        <div class="flex items-center flex-wrap gap-2 shrink-0">
          ${(isPinShowing || isLegacyNotice) ? `
            <button type="button" onclick="hideRevealedUserPin('${escHtml(u.id)}')" class="px-3 py-1.5 rounded-xl border border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition">
              Sembunyikan
            </button>
          ` : `
            <button type="button" onclick="handleViewUserPin('${escHtml(u.id)}')" class="px-3 py-1.5 rounded-xl border border-blue-200 bg-blue-50/70 hover:bg-blue-100 text-[#0F2C59] font-bold text-xs transition">
              Lihat PIN
            </button>
          `}
          <button type="button" onclick="handleResetUserPin('${escHtml(u.id)}')" class="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-blue-50 hover:border-blue-300 text-slate-700 hover:text-[#0F2C59] font-bold text-xs transition">
            Buat PIN Baru
          </button>
          ${!isSelf ? `
            <button type="button" onclick="handleDeleteUserAccount('${escHtml(u.id)}')" class="px-3 py-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-xs transition">
              Hapus
            </button>
          ` : ''}
        </div>
      </div>
    `;
  }).join('');
}

function showGeneratedPinBanner(user, pin) {
  const banner = document.getElementById('generatedPinBanner');
  const lbl = document.getElementById('generatedPinUserLabel');
  const code = document.getElementById('generatedPinCode');
  if (!banner || !lbl || !code) return;

  const roleText = user?.role === 'owner' ? 'Owner' : 'Karyawan';
  lbl.textContent = `${user?.name || 'Pengguna'} (${roleText})`;
  code.textContent = pin || '0000';
  banner.classList.remove('hidden');
}

async function copyGeneratedPin() {
  const code = document.getElementById('generatedPinCode')?.textContent?.trim();
  if (!code) return;
  await copyTextValue(code, 'PIN Disalin', `PIN ${code} siap dibagikan.`, 'Info PIN');
}

async function handleCreateUserAccount() {
  const nameInput = document.getElementById('newUserNameInput');
  const roleSelect = document.getElementById('newUserRoleSelect');
  const name = (nameInput?.value || '').trim();
  const role = roleSelect?.value || 'karyawan';

  if (name.length < 2) {
    showToast("Nama Terlalu Pendek", "Masukkan nama minimal 2 huruf.", "warning");
    return;
  }

  return withButtonLock('btnCreateUserAccount', async () => {
    try {
      const res = await apiFetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, role })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        showToast("Gagal Membuat Akun", json.message || "Terjadi kesalahan.", "warning");
        return;
      }

      if (nameInput) nameInput.value = '';
      showGeneratedPinBanner(json.user, json.generatedPin);
      await fetchAndRenderUsers();
      showToast("Akun & PIN Dibuat", `PIN otomatis untuk ${json.user.name} telah dibuat.`, "success");
    } catch (err) {
      showToast("Koneksi Gagal", "Tidak dapat terhubung ke server.", "warning");
    }
  });
}

async function handleResetUserPin(userId) {
  const user = usersData.find(u => u.id === userId);
  if (!user) return;

  const ok = await showConfirmModal(
    'Buat PIN Baru?',
    `PIN lama milik "${user.name}" akan langsung tidak berlaku dan sesi aktifnya dikeluarkan.`,
    'Ya, Buat PIN Baru'
  );
  if (!ok) return;

  try {
    const res = await apiFetch(`/api/users/${encodeURIComponent(userId)}/reset-pin`, {
      method: 'POST'
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      showToast("Gagal Ganti PIN", json.message || "Terjadi kesalahan.", "warning");
      return;
    }

    hideRevealedUserPin(userId, false);
    showGeneratedPinBanner(json.user, json.generatedPin);
    await fetchAndRenderUsers();
    showToast("PIN Baru Dibuat", `Catat PIN baru untuk ${json.user.name}.`, "success");
  } catch (err) {
    showToast("Koneksi Gagal", "Tidak dapat menghubungi server.", "warning");
  }
}

async function handleDeleteUserAccount(userId) {
  const user = usersData.find(u => u.id === userId);
  if (!user) return;

  const ok = await showConfirmModal(
    'Hapus Akun?',
    `Hapus akun "${user.name}"? PIN login dan akses orang ini akan langsung dicabut.`,
    'Ya, Hapus Akun'
  );
  if (!ok) return;

  try {
    const res = await apiFetch(`/api/users/${encodeURIComponent(userId)}`, {
      method: 'DELETE'
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      showToast("Gagal Menghapus Akun", json.message || "Akun tidak dapat dihapus.", "warning");
      return;
    }

    hideRevealedUserPin(userId, false);
    document.getElementById('generatedPinBanner')?.classList.add('hidden');
    await fetchAndRenderUsers();
    showToast("Akun Dihapus", `Akun "${user.name}" telah dihapus permanen.`, "warning");
  } catch (err) {
    showToast("Koneksi Gagal", "Tidak dapat menghubungi server.", "warning");
  }
}

function syncOwnerCredentialsForm() {
  const emailVal = currentUser?.email || 'owner@jeolfood.id';
  const emailTextEl = document.getElementById('ownerActiveEmailText');
  if (emailTextEl) {
    emailTextEl.textContent = emailVal;
  }

  const emailInput = document.getElementById('ownerEmailInput');
  if (emailInput && !emailInput.matches(':focus')) {
    emailInput.value = emailVal;
  }

  const pwBadge = document.getElementById('ownerPasswordStatusBadge');
  if (pwBadge) {
    const isDefaultPw = Boolean(currentUser?.mustChangePassword);
    pwBadge.textContent = isDefaultPw ? 'Password Awal (Segera Ganti)' : 'Password Aktif';
    pwBadge.className = isDefaultPw
      ? 'text-[11px] font-bold px-2.5 py-1 rounded-full bg-rose-100 text-[#B5212A] border border-rose-200'
      : 'text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200';
  }

  const recBadge = document.getElementById('ownerRecoveryStatusBadge');
  if (recBadge) {
    const hasRec = Boolean(currentUser?.hasRecoveryCode);
    recBadge.textContent = hasRec ? 'Kode Pemulihan: Aktif' : 'Kode Pemulihan: Belum Dibuat';
    recBadge.className = hasRec
      ? 'text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200'
      : 'text-[11px] font-bold px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200';
  }
}

function formatDeviceTimestamp(iso) {
  if (!iso) return '-';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }) + ' WIB';
  } catch {
    return String(iso);
  }
}

async function fetchAndRenderTrustedDevices() {
  try {
    const res = await apiFetch('/api/users/devices');
    if (res.ok) {
      const json = await res.json();
      if (Array.isArray(json.devices)) {
        devicesData = json.devices;
        renderTrustedDevices();
      }
    }
  } catch (err) {
    console.warn("Failed loading trusted devices:", err.message);
  }
}

function renderTrustedDevices() {
  const container = document.getElementById('trustedDevicesContainer');
  const badge = document.getElementById('trustedDevicesCountBadge');
  if (!container) return;

  const list = Array.isArray(devicesData) ? devicesData : [];
  if (badge) badge.textContent = `${list.length} Perangkat`;

  if (list.length === 0) {
    container.innerHTML = `<div class="p-6 text-center text-slate-400">Belum ada perangkat terpercaya aktif.</div>`;
    return;
  }

  container.innerHTML = list.map(d => {
    const isCurrent = Boolean(d.isCurrentDevice);
    return `
      <div class="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 hover:bg-slate-50 transition">
        <div class="space-y-1">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="font-bold text-sm text-slate-800">${escHtml(d.deviceName || 'Perangkat Tidak Dikenal')}</span>
            ${isCurrent ? '<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">Perangkat Ini</span>' : ''}
          </div>
          <div class="text-[11px] text-slate-400 flex flex-wrap gap-x-3 gap-y-0.5">
            <span>Diotorisasi: <strong class="text-slate-600">${escHtml(d.userName || '-')}</strong></span>
            <span>Terakhir aktif: ${escHtml(formatDeviceTimestamp(d.lastUsedAt))}</span>
            <span>Kedaluwarsa: ${escHtml(formatDeviceTimestamp(d.expiresAt))}</span>
          </div>
        </div>
        <button type="button" onclick="handleRevokeDevice('${escHtml(d.id)}', ${isCurrent ? 'true' : 'false'})" class="px-3 py-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-xs transition shrink-0 self-start sm:self-center">
          Putuskan Akses
        </button>
      </div>
    `;
  }).join('');
}

async function handleRevokeDevice(deviceId, isCurrentDevice = false) {
  const ok = await showConfirmModal(
    'Putuskan Akses Perangkat?',
    isCurrentDevice
      ? 'Perangkat yang sedang Anda gunakan ini akan dikunci dari akses PIN langsung setelah keluar nanti.'
      : 'Perangkat ini tidak akan bisa memakai akses PIN cepat lagi hingga Owner masuk kembali dengan Email & Password.',
    'Ya, Putuskan Akses'
  );
  if (!ok) return;

  try {
    const res = await apiFetch(`/api/users/devices/${encodeURIComponent(deviceId)}`, {
      method: 'DELETE'
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      showToast('Gagal Memutuskan Akses', json.message || 'Perangkat tidak dapat dihapus.', 'warning');
      return;
    }

    if (isCurrentDevice) {
      currentDeviceAuthorized = false;
    }
    await fetchAndRenderTrustedDevices();
    showToast('Akses Diputuskan', json.message || 'Perangkat dihapus dari daftar terpercaya.', 'success');
  } catch (err) {
    showToast('Koneksi Gagal', 'Tidak dapat menghubungi server.', 'warning');
  }
}

function showOwnerCredsModalAlert(msg = '') {
  const alertEl = document.getElementById('ownerCredsModalAlert');
  if (!alertEl) return;
  if (!msg) {
    alertEl.textContent = '';
    alertEl.classList.add('hidden');
    return;
  }
  alertEl.textContent = msg;
  alertEl.classList.remove('hidden');
}

function showOwnerRecoveryCodeReveal(recoveryCode) {
  const codeEl = document.getElementById('ownerGeneratedRecoveryCode');
  if (codeEl) codeEl.textContent = recoveryCode || '';
  document.getElementById('ownerCredsFormBody')?.classList.add('hidden');
  document.getElementById('ownerRecoveryRevealBox')?.classList.remove('hidden');
  showOwnerCredsModalAlert('');
}

function openOwnerCredentialsModal() {
  const modal = document.getElementById('modalOwnerCredentials');
  if (!modal) return;
  showOwnerCredsModalAlert('');
  document.getElementById('ownerRecoveryRevealBox')?.classList.add('hidden');
  document.getElementById('ownerCredsFormBody')?.classList.remove('hidden');

  const emailEl = document.getElementById('ownerEmailInput');
  const curEl = document.getElementById('ownerCurrentPwInput');
  const newEl = document.getElementById('ownerNewPwInput');
  const revokeEl = document.getElementById('ownerRevokeOtherDevices');

  if (emailEl) emailEl.value = currentUser?.email || 'owner@jeolfood.id';
  if (curEl) curEl.value = '';
  if (newEl) newEl.value = '';
  if (revokeEl) revokeEl.checked = false;

  modal.classList.remove('hidden');
  setTimeout(() => curEl?.focus(), 50);
}

function closeOwnerCredentialsModal() {
  document.getElementById('modalOwnerCredentials')?.classList.add('hidden');
}

async function handleUpdateOwnerCredentials() {
  const emailInput = document.getElementById('ownerEmailInput');
  const currentPwInput = document.getElementById('ownerCurrentPwInput');
  const newPwInput = document.getElementById('ownerNewPwInput');
  const revokeEl = document.getElementById('ownerRevokeOtherDevices');

  const newEmail = (emailInput?.value || '').trim();
  const currentPassword = currentPwInput?.value || '';
  const newPassword = newPwInput?.value || '';
  const revokeOtherDevices = Boolean(revokeEl?.checked);

  if (!currentPassword) {
    showOwnerCredsModalAlert('Masukkan password Owner saat ini untuk menyimpan perubahan.');
    currentPwInput?.focus();
    return;
  }
  if (newEmail && newEmail.length < 3) {
    showOwnerCredsModalAlert('Masukkan email atau username minimal 3 huruf.');
    return;
  }
  if (newPassword && newPassword.length < 6) {
    showOwnerCredsModalAlert('Password baru minimal 6 karakter.');
    return;
  }

  showOwnerCredsModalAlert('');

  return withButtonLock('btnSaveOwnerCredentials', async () => {
    try {
      const res = await apiFetch('/api/users/owner-credentials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newEmail, newPassword, revokeOtherDevices })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        showOwnerCredsModalAlert(json.message || 'Periksa kembali password saat ini.');
        return;
      }

      if (currentUser) {
        if (json.email) currentUser.email = json.email;
        currentUser.mustChangePassword = Boolean(json.mustChangePassword);
        currentUser.hasRecoveryCode = Boolean(json.hasRecoveryCode);
      }
      if (currentPwInput) currentPwInput.value = '';
      if (newPwInput) newPwInput.value = '';
      if (revokeEl) revokeEl.checked = false;

      syncOwnerCredentialsForm();
      await Promise.all([
        fetchAndRenderUsers(),
        fetchAndRenderTrustedDevices()
      ]);

      if (json.recoveryCode) {
        showOwnerRecoveryCodeReveal(json.recoveryCode);
        showToast('Kredensial & Kode Pemulihan Disimpan', 'Catat kode pemulihan yang muncul sebelum menutup jendela.', 'success');
      } else {
        closeOwnerCredentialsModal();
        const extra = json.revokedDevicesCount > 0
          ? ` ${json.revokedDevicesCount} perangkat lain diputuskan.`
          : '';
        showToast('Kredensial Diperbarui', (json.message || 'Email & Password Owner berhasil disimpan.') + extra, 'success');
      }
    } catch (err) {
      showOwnerCredsModalAlert('Tidak dapat menghubungi server. Periksa koneksi Anda.');
    }
  });
}

async function handleRegenerateRecoveryCode() {
  const currentPwInput = document.getElementById('ownerCurrentPwInput');
  const currentPassword = currentPwInput?.value || '';

  if (!currentPassword) {
    showOwnerCredsModalAlert('Isi "Password Saat Ini" di atas terlebih dahulu untuk membuat ulang kode pemulihan.');
    currentPwInput?.focus();
    return;
  }

  const ok = await showConfirmModal(
    'Buat Ulang Kode Pemulihan?',
    currentUser?.hasRecoveryCode
      ? 'Kode pemulihan lama akan langsung hangus dan diganti dengan kode baru.'
      : 'Sistem akan membuatkan kode pemulihan (kunci serep) baru untuk akun Owner Anda.',
    'Ya, Buat Kode Baru'
  );
  if (!ok) return;

  showOwnerCredsModalAlert('');

  return withButtonLock('btnRegenerateRecoveryCode', async () => {
    try {
      const res = await apiFetch('/api/users/owner-recovery-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword })
      });
      const json = await res.json();
      if (!res.ok || !json.success || !json.recoveryCode) {
        showOwnerCredsModalAlert(json.message || 'Gagal membuat ulang kode pemulihan.');
        return;
      }

      if (currentUser) {
        currentUser.hasRecoveryCode = true;
      }
      if (currentPwInput) currentPwInput.value = '';
      syncOwnerCredentialsForm();
      showOwnerRecoveryCodeReveal(json.recoveryCode);
      showToast('Kode Pemulihan Dibuat', 'Simpan kode pemulihan baru ini sebelum menutup.', 'success');
    } catch (err) {
      showOwnerCredsModalAlert('Tidak dapat menghubungi server. Periksa koneksi Anda.');
    }
  });
}

function toggleOwnerMobileSidebar() {
  const sidebar = document.getElementById('ownerSidebar');
  const backdrop = document.getElementById('ownerDrawerBackdrop');
  if (sidebar && backdrop) {
    const isClosed = sidebar.classList.contains('-translate-x-full');
    if (isClosed) {
      sidebar.classList.remove('-translate-x-full');
      backdrop.classList.remove('hidden');
    } else {
      sidebar.classList.add('-translate-x-full');
      backdrop.classList.add('hidden');
    }
  }
}

function closeOwnerMobileSidebar() {
  const sidebar = document.getElementById('ownerSidebar');
  const backdrop = document.getElementById('ownerDrawerBackdrop');
  if (sidebar) sidebar.classList.add('-translate-x-full');
  if (backdrop) backdrop.classList.add('hidden');
}

// --- Global Period & Calendar Date Range Filtering State (Owner Executive) ---
let currentOwnerPeriod = 'today'; // 'today' | '7d' | 'this_month' | 'last_month' | 'custom'
let ownerStartDateKey = null; // YYYYMMDD
let ownerEndDateKey = null;   // YYYYMMDD
let calViewYear = null;
let calViewMonth = null; // 0-11
let calDraftStart = null; // YYYYMMDD
let calDraftEnd = null;   // YYYYMMDD

function getWibShiftedNow() {
  return new Date(Date.now() + 7 * 60 * 60 * 1000);
}

function getWibTodayDateKey() {
  const w = getWibShiftedNow();
  return `${w.getUTCFullYear()}${String(w.getUTCMonth() + 1).padStart(2, '0')}${String(w.getUTCDate()).padStart(2, '0')}`;
}

function dateKeyToIso(k) {
  if (!k || !/^\d{8}$/.test(String(k))) return '';
  const s = String(k);
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
}

function isoToDateKey(iso) {
  if (!iso) return null;
  const digits = String(iso).replace(/[^0-9]/g, '');
  return /^\d{8}$/.test(digits) ? digits : null;
}

function formatDateKeyShort(k) {
  if (!k || !/^\d{8}$/.test(String(k))) return '-';
  const s = String(k);
  const d = new Date(Date.UTC(Number(s.slice(0, 4)), Number(s.slice(4, 6)) - 1, Number(s.slice(6, 8))));
  return d.toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', year: 'numeric' });
}

function getPeriodDateBounds(period = currentOwnerPeriod) {
  const wNow = getWibShiftedNow();
  const today = getWibTodayDateKey();
  if (period === 'custom' && (ownerStartDateKey || ownerEndDateKey)) {
    let from = ownerStartDateKey || ownerEndDateKey || today;
    let to = ownerEndDateKey || ownerStartDateKey || today;
    if (from > to) [from, to] = [to, from];
    return { startKey: from, endKey: to };
  }
  if (period === '7d') {
    const start7Date = new Date(wNow.getTime() - 6 * 24 * 60 * 60 * 1000);
    const s7 = `${start7Date.getUTCFullYear()}${String(start7Date.getUTCMonth() + 1).padStart(2, '0')}${String(start7Date.getUTCDate()).padStart(2, '0')}`;
    return { startKey: s7, endKey: today };
  }
  if (period === 'this_month') {
    const first = `${wNow.getUTCFullYear()}${String(wNow.getUTCMonth() + 1).padStart(2, '0')}01`;
    return { startKey: first, endKey: today };
  }
  if (period === 'last_month') {
    const lmStart = new Date(Date.UTC(wNow.getUTCFullYear(), wNow.getUTCMonth() - 1, 1));
    const lmEnd = new Date(Date.UTC(wNow.getUTCFullYear(), wNow.getUTCMonth(), 0));
    return {
      startKey: `${lmStart.getUTCFullYear()}${String(lmStart.getUTCMonth() + 1).padStart(2, '0')}01`,
      endKey: `${lmEnd.getUTCFullYear()}${String(lmEnd.getUTCMonth() + 1).padStart(2, '0')}${String(lmEnd.getUTCDate()).padStart(2, '0')}`
    };
  }
  return { startKey: today, endKey: today };
}

function countDaysInclusive(startKey, endKey) {
  if (!startKey || !endKey) return 1;
  const s = new Date(Date.UTC(Number(startKey.slice(0, 4)), Number(startKey.slice(4, 6)) - 1, Number(startKey.slice(6, 8))));
  const e = new Date(Date.UTC(Number(endKey.slice(0, 4)), Number(endKey.slice(4, 6)) - 1, Number(endKey.slice(6, 8))));
  return Math.max(1, Math.round(Math.abs(e - s) / (24 * 60 * 60 * 1000)) + 1);
}

function getPeriodLabelInfo(period = currentOwnerPeriod) {
  const { startKey, endKey } = getPeriodDateBounds(period);
  const days = countDaysInclusive(startKey, endKey);
  if (period === 'custom') {
    const rangeLabel = startKey === endKey
      ? formatDateKeyShort(startKey)
      : `${formatDateKeyShort(startKey)} – ${formatDateKeyShort(endKey)}`;
    return { titleText: rangeLabel, shortTitle: rangeLabel, days };
  }
  if (period === '7d') return { titleText: `7 Hari Terakhir (${formatDateKeyShort(startKey)} – ${formatDateKeyShort(endKey)})`, shortTitle: '7 Hari Terakhir', days };
  if (period === 'this_month') return { titleText: `${monthLabel(0)} (${formatDateKeyShort(startKey)} – ${formatDateKeyShort(endKey)})`, shortTitle: monthLabel(0), days };
  if (period === 'last_month') return { titleText: monthLabel(-1), shortTitle: monthLabel(-1), days };
  return { titleText: `Hari Ini (${getLiveDateShort()})`, shortTitle: 'Hari Ini', days: 1 };
}

function getFilteredBatches(period = currentOwnerPeriod) {
  const { startKey, endKey } = getPeriodDateBounds(period);
  return batchesData.filter(b => {
    const k = getBatchDateKey(b);
    if (!k) return false;
    return k >= startKey && k <= endKey;
  });
}

function syncOwnerDateRangeUI() {
  const { startKey, endKey } = getPeriodDateBounds(currentOwnerPeriod);
  const startInput = document.getElementById('ownerDateStart');
  const endInput = document.getElementById('ownerDateEnd');
  if (startInput) startInput.value = dateKeyToIso(startKey);
  if (endInput) endInput.value = dateKeyToIso(endKey);

  ['today', '7d', 'this_month'].forEach(p => {
    const cbtn = document.getElementById('btnC_' + p);
    if (cbtn) {
      cbtn.className = p === currentOwnerPeriod
        ? "px-2.5 py-1.5 rounded-lg bg-white text-[#B5212A] shadow-xs transition font-bold whitespace-nowrap"
        : "px-2.5 py-1.5 rounded-lg text-slate-500 hover:text-[#B5212A] transition font-bold whitespace-nowrap";
    }
  });

  const info = getPeriodLabelInfo(currentOwnerPeriod);
  const filtered = getFilteredBatches(currentOwnerPeriod);

  const pill = document.getElementById('ownerActivePeriodPill');
  const matchBadge = document.getElementById('ownerPeriodMatchBadge');
  const tableTitle = document.getElementById('ownerBatchTableTitle');
  const tableSubtitle = document.getElementById('ownerBatchTableSubtitle');
  const chartTitle = document.getElementById('chartTrendTitle');
  const btnExport = document.getElementById('ownerBtnExportCsv');

  if (pill) pill.textContent = info.titleText;
  if (matchBadge) matchBadge.textContent = `${filtered.length} Batch · ${info.days} Hari`;
  if (tableTitle) tableTitle.textContent = `Audit Log Produksi — ${info.shortTitle}`;
  if (tableSubtitle) {
    tableSubtitle.textContent = `Rekam jejak PIC produksi, konsumsi BOM, sellable output, waste/reject, dan root-cause deviasi (${info.shortTitle}).`;
  }
  if (chartTitle) chartTitle.textContent = `Production Yield Performance (%) — ${info.shortTitle}`;
  if (btnExport) {
    btnExport.innerHTML = `<span>Export Report CSV (${escHtml(info.shortTitle)})</span> &rarr;`;
  }
}

function setOwnerPeriodFilter(period, silent = false) {
  currentOwnerPeriod = period;
  if (period !== 'custom') {
    const bounds = getPeriodDateBounds(period);
    ownerStartDateKey = bounds.startKey;
    ownerEndDateKey = bounds.endKey;
  }

  const periodSel = document.getElementById('ownerPeriodSelect');
  if (periodSel && periodSel.value !== period) {
    periodSel.value = period;
  }

  syncOwnerDateRangeUI();

  const filtered = getFilteredBatches(period);
  renderOwnerKpiCards(filtered);
  renderOwnerBatchTable(filtered);
  drawChart(period);

  if (!silent) {
    const info = getPeriodLabelInfo(period);
    showToast("Periode Analitik Diperbarui", `Menampilkan data untuk: ${info.shortTitle} (${filtered.length} batch)`, "info");
  }
}

function handleOwnerDateInputChange() {
  const startVal = document.getElementById('ownerDateStart')?.value;
  const endVal = document.getElementById('ownerDateEnd')?.value;
  let fromKey = isoToDateKey(startVal);
  let toKey = isoToDateKey(endVal);
  if (!fromKey && !toKey) return;
  if (!fromKey) fromKey = toKey;
  if (!toKey) toKey = fromKey;
  if (fromKey > toKey) {
    [fromKey, toKey] = [toKey, fromKey];
  }
  ownerStartDateKey = fromKey;
  ownerEndDateKey = toKey;
  calDraftStart = fromKey;
  calDraftEnd = toKey;
  const today = getWibTodayDateKey();
  currentOwnerPeriod = (fromKey === today && toKey === today) ? 'today' : 'custom';
  setOwnerPeriodFilter(currentOwnerPeriod);
  const pop = document.getElementById('ownerCalendarPopover');
  if (pop && !pop.classList.contains('hidden')) {
    renderOwnerCalendar();
  }
}

function toggleOwnerCalendar() {
  const pop = document.getElementById('ownerCalendarPopover');
  if (!pop) return;
  const willOpen = pop.classList.contains('hidden');
  if (willOpen) {
    const bounds = getPeriodDateBounds(currentOwnerPeriod);
    calDraftStart = bounds.startKey;
    calDraftEnd = bounds.endKey;
    const refKey = bounds.endKey || getWibTodayDateKey();
    calViewYear = Number(refKey.slice(0, 4));
    calViewMonth = Number(refKey.slice(4, 6)) - 1;
    renderOwnerCalendar();
    pop.classList.remove('hidden');
  } else {
    pop.classList.add('hidden');
  }
}

function closeOwnerCalendar() {
  document.getElementById('ownerCalendarPopover')?.classList.add('hidden');
}

function navOwnerCalendarMonth(delta) {
  if (calViewYear === null || calViewMonth === null) {
    const w = getWibShiftedNow();
    calViewYear = w.getUTCFullYear();
    calViewMonth = w.getUTCMonth();
  }
  const next = new Date(Date.UTC(calViewYear, calViewMonth + delta, 1));
  calViewYear = next.getUTCFullYear();
  calViewMonth = next.getUTCMonth();
  renderOwnerCalendar();
}

function selectCalendarDate(k) {
  if (!calDraftStart || (calDraftStart && calDraftEnd && calDraftStart !== calDraftEnd)) {
    calDraftStart = k;
    calDraftEnd = k;
  } else if (k < calDraftStart) {
    calDraftEnd = calDraftStart;
    calDraftStart = k;
  } else {
    calDraftEnd = k;
  }
  renderOwnerCalendar();
}

function applyOwnerCustomDateRange() {
  if (!calDraftStart) {
    closeOwnerCalendar();
    return;
  }
  let fromKey = calDraftStart;
  let toKey = calDraftEnd || calDraftStart;
  if (fromKey > toKey) [fromKey, toKey] = [toKey, fromKey];
  ownerStartDateKey = fromKey;
  ownerEndDateKey = toKey;
  const today = getWibTodayDateKey();
  currentOwnerPeriod = (fromKey === today && toKey === today) ? 'today' : 'custom';
  closeOwnerCalendar();
  setOwnerPeriodFilter(currentOwnerPeriod);
}

function renderOwnerCalendar() {
  const grid = document.getElementById('ownerCalGrid');
  const label = document.getElementById('ownerCalMonthLabel');
  const preview = document.getElementById('ownerCalRangePreview');
  if (!grid || !label) return;

  const wNow = getWibShiftedNow();
  if (calViewYear === null || calViewMonth === null) {
    calViewYear = wNow.getUTCFullYear();
    calViewMonth = wNow.getUTCMonth();
  }

  const monthNames = (window.jeolI18n && window.jeolI18n.getCurrentLang() === 'id')
    ? ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']
    : ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  label.textContent = `${monthNames[calViewMonth]} ${calViewYear}`;

  const batchDates = new Set(batchesData.map(getBatchDateKey).filter(Boolean));
  const todayKey = getWibTodayDateKey();
  const firstDayUtc = new Date(Date.UTC(calViewYear, calViewMonth, 1));
  const startOffset = (firstDayUtc.getUTCDay() + 6) % 7; // Monday = 0
  const daysInMonth = new Date(Date.UTC(calViewYear, calViewMonth + 1, 0)).getUTCDate();

  let html = '';
  for (let i = 0; i < startOffset; i++) {
    html += `<div></div>`;
  }

  const rStart = calDraftStart && calDraftEnd ? (calDraftStart <= calDraftEnd ? calDraftStart : calDraftEnd) : calDraftStart;
  const rEnd = calDraftStart && calDraftEnd ? (calDraftStart <= calDraftEnd ? calDraftEnd : calDraftStart) : calDraftStart;

  for (let day = 1; day <= daysInMonth; day++) {
    const k = `${calViewYear}${String(calViewMonth + 1).padStart(2, '0')}${String(day).padStart(2, '0')}`;
    const isEdge = k === rStart || k === rEnd;
    const isInRange = rStart && rEnd && k > rStart && k < rEnd;
    const isToday = k === todayKey;
    const hasData = batchDates.has(k);

    const cls = [
      'cal-day-btn w-full flex items-center justify-center text-slate-700',
      isEdge ? 'cal-edge' : '',
      !isEdge && isInRange ? 'cal-in-range' : '',
      isToday ? 'cal-today' : ''
    ].filter(Boolean).join(' ');

    const dot = hasData
      ? `<span class="cal-day-dot ${isEdge ? 'bg-white' : 'bg-emerald-500'}"></span>`
      : '';

    html += `<button type="button" onclick="selectCalendarDate('${k}')" class="${cls}" title="${formatDateKeyShort(k)}${hasData ? ' (Ada data produksi)' : ''}">${day}${dot}</button>`;
  }

  grid.innerHTML = html;

  if (preview) {
    if (!rStart) {
      preview.textContent = 'Pilih rentang';
    } else if (!rEnd || rStart === rEnd) {
      preview.textContent = formatDateKeyShort(rStart);
    } else {
      preview.textContent = `${formatDateKeyShort(rStart)} – ${formatDateKeyShort(rEnd)}`;
    }
  }
}

document.addEventListener('click', (e) => {
  const pop = document.getElementById('ownerCalendarPopover');
  const toggleBtn = document.getElementById('ownerCalendarToggleBtn');
  if (!pop || pop.classList.contains('hidden')) return;
  if (!pop.contains(e.target) && (!toggleBtn || !toggleBtn.contains(e.target))) {
    closeOwnerCalendar();
  }
});

function renderOwnerKpiCards(customBatches = null) {
  const elTotalBatchLabel = document.getElementById('kpiTotalBatchLabel');
  const elTotalBatchVal = document.getElementById('kpiTotalBatchVal');
  const elTotalBatchSub = document.getElementById('kpiTotalBatchSub');
  const elTotalOutputVal = document.getElementById('kpiTotalOutputVal');
  const elTotalOutputSub = document.getElementById('kpiTotalOutputSub');
  const elAvgYieldVal = document.getElementById('kpiAvgYieldVal');
  const elAvgYieldSub = document.getElementById('kpiAvgYieldSub');
  const elAvgYieldBadge = document.getElementById('kpiAvgYieldBadge');
  const elDeviatedBatchVal = document.getElementById('kpiDeviatedBatchVal');
  const elDeviatedBatchSub = document.getElementById('kpiDeviatedBatchSub');

  const batches = customBatches || getFilteredBatches(currentOwnerPeriod);
  const totalBatches = batches.length;
  const totalActual = batches.reduce((sum, b) => sum + (Number(b.actual) || 0), 0);
  const totalReject = batches.reduce((sum, b) => sum + (Number(b.rejectQty) || 0), 0);
  const avgYield = totalBatches > 0
    ? (batches.reduce((sum, b) => sum + (Number(b.yield) || 0), 0) / totalBatches)
    : null;

  const deviatedList = batches.filter(b => b.status === 'KUNING' || b.status === 'MERAH' || (b.yield && Number(b.yield) < 90));
  const deviatedCount = deviatedList.length;

  const info = getPeriodLabelInfo(currentOwnerPeriod);
  if (elTotalBatchLabel) {
    if (currentOwnerPeriod === 'custom') {
      elTotalBatchLabel.textContent = `Production Volume (${info.days} Hari)`;
    } else if (currentOwnerPeriod === 'last_month') {
      elTotalBatchLabel.textContent = `Production Volume (${monthLabel(-1, true)})`;
    } else if (currentOwnerPeriod === 'this_month') {
      elTotalBatchLabel.textContent = `Production Volume (${monthLabel(0, true)})`;
    } else if (currentOwnerPeriod === '7d') {
      elTotalBatchLabel.textContent = "Production Volume (7D)";
    } else {
      elTotalBatchLabel.textContent = "Production Volume (Today)";
    }
  }

  if (elTotalBatchVal) elTotalBatchVal.textContent = `${totalBatches} Batch`;
  if (elTotalBatchSub) {
    elTotalBatchSub.textContent = totalBatches > 0 ? `${totalBatches} batch terealisasi (${info.shortTitle})` : 'Belum ada realisasi pada rentang ini';
  }

  if (elTotalOutputVal) elTotalOutputVal.textContent = `${totalActual} Pcs`;
  if (elTotalOutputSub) {
    elTotalOutputSub.textContent = totalReject > 0
      ? `Finished goods lolos QC (${totalReject} Pcs waste/reject)`
      : "100% sellable output lolos QC";
  }

  if (avgYield === null) {
    if (elAvgYieldVal) elAvgYieldVal.textContent = '–';
    if (elAvgYieldBadge) {
      elAvgYieldBadge.textContent = '–';
      elAvgYieldBadge.className = "w-10 h-10 rounded-2xl bg-slate-50 text-slate-400 flex items-center justify-center font-black text-sm";
    }
    if (elAvgYieldSub) elAvgYieldSub.innerHTML = `<span class="text-slate-400 font-bold">No production records</span>`;
  } else {
    if (elAvgYieldVal) elAvgYieldVal.textContent = `${avgYield.toFixed(1)}%`;
    if (elAvgYieldBadge) {
      elAvgYieldBadge.textContent = `${Math.round(avgYield)}%`;
      if (avgYield >= 90) {
        elAvgYieldBadge.className = "w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-black text-sm";
        if (elAvgYieldSub) elAvgYieldSub.innerHTML = `<span class="text-emerald-600 font-bold">● Optimal SLA (&ge;90%)</span>`;
      } else if (avgYield >= 80) {
        elAvgYieldBadge.className = "w-10 h-10 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center font-black text-sm";
        if (elAvgYieldSub) elAvgYieldSub.innerHTML = `<span class="text-amber-600 font-bold">▲ Watchlist (80–89%)</span>`;
      } else {
        elAvgYieldBadge.className = "w-10 h-10 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center font-black text-sm";
        if (elAvgYieldSub) elAvgYieldSub.innerHTML = `<span class="text-rose-600 font-bold">■ Critical (&lt;80%)</span>`;
      }
    }
  }

  if (elDeviatedBatchVal) elDeviatedBatchVal.textContent = `${deviatedCount} Batch`;
  if (elDeviatedBatchSub) {
    if (deviatedCount === 0) {
      elDeviatedBatchSub.textContent = "On-target • Zero SLA breach";
    } else {
      const first = deviatedList[0];
      elDeviatedBatchSub.textContent = `${first.id || 'BAT'}: ${Number(first.yield || 0).toFixed(1)}% (${cleanReason(first.reason) || 'Review required'})`;
    }
  }

  const matchBadge = document.getElementById('ownerPeriodMatchBadge');
  if (matchBadge) matchBadge.textContent = `${totalBatches} Batch · ${info.days} Hari`;

  renderOwnerAnalytics(batches);
}

function renderOwnerInventoryTable() {
  const tbody = document.getElementById('ownerInventoryTableBody');
  const tfoot = document.getElementById('ownerInventoryTableFoot');
  if (!tbody) return;

  const products = (cycleData && Array.isArray(cycleData.productsBreakdown))
    ? cycleData.productsBreakdown
    : [];

  if (products.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="p-6 text-center text-slate-400">Belum ada pergerakan stok hari ini.</td></tr>`;
    if (tfoot) tfoot.innerHTML = '';
    return;
  }

  let sumAwal = 0;
  let sumMasuk = 0;
  let sumJual = 0;
  let sumSampel = 0;
  let sumAkhir = 0;

  tbody.innerHTML = products.map(p => {
    const awal = Number(p.stokAwal) || 0;
    const masuk = Number(p.masuk) || 0;
    const jual = Number(p.keluarJual) || 0;
    const sampel = Number(p.keluarSampel) || 0;
    const akhir = Number(p.sisaAkhir) || 0;

    sumAwal += awal;
    sumMasuk += masuk;
    sumJual += jual;
    sumSampel += sampel;
    sumAkhir += akhir;

    return `
      <tr class="hover:bg-slate-50 transition">
        <td class="p-3.5 font-bold text-[#0F2C59]">${escHtml(p.icon || '🍱')} ${escHtml(p.name)}</td>
        <td class="p-3.5 text-center text-slate-500">${awal}</td>
        <td class="p-3.5 text-center font-bold text-emerald-600">+${masuk}</td>
        <td class="p-3.5 text-center font-bold text-rose-600">-${jual}</td>
        <td class="p-3.5 text-center font-bold text-amber-600">${sampel > 0 ? `-${sampel}` : '0'}</td>
        <td class="p-3.5 text-center font-black text-[#0F2C59]">${akhir} Pcs</td>
        <td class="p-3.5 text-center"><span class="px-2 py-0.5 rounded-full ${akhir < 0 ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'} text-[11px] font-bold">${akhir < 0 ? 'Minus!' : 'Cocok ✓'}</span></td>
      </tr>
    `;
  }).join('');

  if (tfoot) {
    tfoot.innerHTML = `
      <tr>
        <td class="p-3.5 text-[#0F2C59]">TOTAL KESELURUHAN</td>
        <td class="p-3.5 text-center text-slate-600">${sumAwal}</td>
        <td class="p-3.5 text-center text-emerald-700">+${sumMasuk}</td>
        <td class="p-3.5 text-center text-rose-700">-${sumJual}</td>
        <td class="p-3.5 text-center text-amber-700">-${sumSampel}</td>
        <td class="p-3.5 text-center text-[#0F2C59] font-black text-sm">${sumAkhir} Pcs</td>
        <td class="p-3.5 text-center text-emerald-700">Total</td>
      </tr>
    `;
  }
}

function renderOwnerBatchTable(customBatches = null) {
  const tbody = document.getElementById('ownerBatchTableBody');
  if (!tbody) return;
  tbody.innerHTML = '';

  const records = customBatches || getFilteredBatches(currentOwnerPeriod);

  if (!records || records.length === 0) {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td colspan="11" class="p-8 text-center text-slate-400">
        <div class="flex flex-col items-center justify-center gap-1.5">
          <span class="text-2xl">📊</span>
          <span class="font-bold text-slate-700 text-xs">Tidak ada record produksi pada rentang tanggal ini.</span>
          <span class="text-[11px] text-slate-400">Pilih rentang tanggal lain pada kalender di atas atau tunggu realisasi batch baru.</span>
        </div>
      </td>
    `;
    tbody.appendChild(tr);
    return;
  }

  records.forEach(b => {
    let badge = '';
    if (b.status === 'HIJAU') {
      badge = '<span class="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold">● Optimal</span>';
    } else if (b.status === 'KUNING') {
      badge = '<span class="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-bold">▲ Watchlist</span>';
    } else {
      badge = '<span class="px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[11px] font-bold">■ Critical</span>';
    }

    const rejectVal = Number(b.rejectQty) || 0;
    const rejectCell = rejectVal > 0
      ? `<span class="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 font-bold text-[11px]">${rejectVal} Pcs</span>`
      : `<span class="text-slate-300">0</span>`;

    const tr = document.createElement('tr');
    tr.className = "hover:bg-slate-50 transition";
    tr.innerHTML = `
      <td class="p-3.5 font-mono font-bold text-slate-800">${escHtml(b.id)}</td>
      <td class="p-3.5 text-slate-500">${escHtml(b.time || '')}</td>
      <td class="p-3.5 text-slate-700 font-medium">${escHtml(b.operator || '-')}</td>
      <td class="p-3.5 font-bold text-[#0F2C59]">${escHtml(b.product || '')}</td>
      <td class="p-3.5 text-slate-500 max-w-xs truncate" title="${escHtml(b.usedBahan || '')}">${escHtml(b.usedBahan || '')}</td>
      <td class="p-3.5 text-center text-slate-600">${Number(b.target) || 0}</td>
      <td class="p-3.5 text-center font-bold text-slate-800">${Number(b.actual) || 0}</td>
      <td class="p-3.5 text-center">${rejectCell}</td>
      <td class="p-3.5 text-center font-black ${Number(b.yield) >= 90 ? 'text-emerald-600' : 'text-amber-600'}">${Number(b.yield) || 0}%</td>
      <td class="p-3.5 text-slate-600"><span class="bg-slate-100 px-2 py-1 rounded text-[11px] font-medium">${escHtml(b.reason || '-')}</span></td>
      <td class="p-3.5 text-center">${badge}</td>
    `;
    tbody.appendChild(tr);
  });
}

// --- Trend Chart (Multi-Period Aware) ---
function drawChart(period = currentOwnerPeriod) {
  const canvas = document.getElementById('trendChartCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;

  const width = canvas.parentElement ? canvas.parentElement.clientWidth : 0;
  const height = canvas.parentElement ? canvas.parentElement.clientHeight : 0;
  if (!width || !height || width <= 70) return;
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const data = getChartTrendData(period);
  if (!data.length) {
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 13px sans-serif';
    ctx.textAlign = 'center';
    const emptyMsg = window.jeolI18n
      ? window.jeolI18n.L('No production data in the selected date range', 'Tidak ada data produksi pada rentang tanggal yang dipilih')
      : 'No production data in the selected date range';
    ctx.fillText(emptyMsg, width / 2, height / 2);
    ctx.textAlign = 'left';
    return;
  }

  const pad = { top: 28, right: 28, bottom: 36, left: 46 };
  const cWidth = width - pad.left - pad.right;
  const cHeight = height - pad.top - pad.bottom;

  ctx.clearRect(0, 0, width, height);

  const minY = 70;
  const maxY = 110;
  const getY = val => pad.top + cHeight - ((Math.min(maxY, Math.max(minY, val)) - minY) / (maxY - minY)) * cHeight;
  const getX = idx => data.length === 1 ? pad.left + cWidth / 2 : pad.left + (idx / (data.length - 1)) * cWidth;

  ctx.textAlign = 'left';
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  ctx.fillStyle = '#94a3b8';
  ctx.font = '11px sans-serif';

  [70, 80, 90, 100, 110].forEach(val => {
    const y = getY(val);
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(width - pad.right, y);
    ctx.stroke();
    ctx.fillText(val + '%', 10, y + 4);
  });

  const targetY = getY(90);
  ctx.save();
  ctx.setLineDash([5, 4]);
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(pad.left, targetY);
  ctx.lineTo(width - pad.right, targetY);
  ctx.stroke();
  ctx.restore();

  if (data.length > 1) {
    const grad = ctx.createLinearGradient(0, pad.top, 0, getY(minY));
    grad.addColorStop(0, 'rgba(30, 78, 140, 0.16)');
    grad.addColorStop(1, 'rgba(30, 78, 140, 0.01)');

    ctx.strokeStyle = '#0F2C59';
    ctx.lineWidth = 3;
    ctx.beginPath();
    data.forEach((pt, i) => {
      const x = getX(i);
      const y = getY(pt.yield);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    ctx.lineTo(getX(data.length - 1), getY(minY));
    ctx.lineTo(getX(0), getY(minY));
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
  }

  data.forEach((pt, i) => {
    const x = getX(i);
    const y = getY(pt.yield);

    ctx.beginPath();
    ctx.arc(x, y, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = pt.yield >= 90 ? '#10B981' : (pt.yield >= 80 ? '#F59E0B' : '#EF4444');
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    // Executive value label above data point
    if (data.length <= 14) {
      ctx.fillStyle = '#0F2C59';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${pt.yield}%`, x, Math.max(14, y - 10));
    }

    ctx.fillStyle = '#64748b';
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(pt.date, x, height - 10);
  });
}

// --- CSV Export (Date Range & Filter Aware) ---
function exportCSVData() {
  if (currentOwnerPeriod === 'custom' && ownerStartDateKey && ownerEndDateKey) {
    const s = encodeURIComponent(dateKeyToIso(ownerStartDateKey));
    const e = encodeURIComponent(dateKeyToIso(ownerEndDateKey));
    window.location.href = `/api/reports/export-csv?period=custom&startDate=${s}&endDate=${e}`;
    return;
  }
  window.location.href = `/api/reports/export-csv?period=${encodeURIComponent(currentOwnerPeriod)}`;
}

window.addEventListener('resize', () => {
  if (window.innerWidth >= 768) {
    closeOwnerMobileSidebar();
  }
  if (currentRole === 'owner') {
    drawChart(currentOwnerPeriod);
  }
});

// Explicitly bind core handlers to window
window.selectRoleForLogin = selectRoleForLogin;
window.backToRoleSelect = backToRoleSelect;
window.appendPinDigit = appendPinDigit;
window.clearPinInput = clearPinInput;
window.backspacePinInput = backspacePinInput;
window.handlePinLogin = handlePinLogin;
window.loginAs = loginAs;
window.logout = logout;

// =========================================================================
// DASHBOARD OWNER: PERLU PERHATIAN, TINDAK LANJUT, PARETO & AUTO-REFRESH
// =========================================================================

function formatRp(n) {
  const v = Math.round(Number(n) || 0);
  if (v >= 1000000) return `Rp${(v / 1000000).toFixed(1).replace('.', ',')}jt`;
  if (v >= 1000) return `Rp${Math.round(v / 1000)}rb`;
  return `Rp${v}`;
}

function getCloseDayRecord() {
  return storeStatusData.closeDayRecord || null;
}

const RAG_STYLE = {
  hijau:  { dot: 'bg-emerald-500', text: 'text-emerald-700', soft: 'bg-emerald-50', label: 'Optimal' },
  kuning: { dot: 'bg-amber-500',   text: 'text-amber-700',   soft: 'bg-amber-50',   label: 'Watchlist' },
  merah:  { dot: 'bg-rose-500',    text: 'text-rose-700',    soft: 'bg-rose-50',    label: 'Critical' }
};

function worstLevel(levels) {
  if (levels.includes('merah')) return 'merah';
  if (levels.includes('kuning')) return 'kuning';
  return 'hijau';
}

// --- Tanggal asli batch (WIB UTC+7 konsisten dengan server) ---
const ID_MONTHS = ['jan', 'feb', 'mar', 'apr', 'mei', 'jun', 'jul', 'agu', 'sep', 'okt', 'nov', 'des'];
const EN_MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function parseIdDate(str) {
  const m = String(str || '').trim().match(/^(\d{1,2})\s+([A-Za-z]+)\.?\s+(\d{4})/);
  if (!m) return null;
  const mon = m[2].slice(0, 3).toLowerCase();
  let mi = ID_MONTHS.indexOf(mon);
  if (mi < 0) mi = EN_MONTHS.indexOf(mon);
  return mi < 0 ? null : new Date(Date.UTC(Number(m[3]), mi, Number(m[1])));
}

function dateKey(d) {
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
}

function getBatchDateKey(b) {
  const explicit = String(b.dateKey || '');
  if (/^\d{8}$/.test(explicit)) return explicit;
  const m = String(b.id || b.batchId || '').match(/(\d{8})/);
  if (m) return m[1];
  const d = parseIdDate(b.date);
  return d ? dateKey(d) : null;
}

function monthLabel(offset = 0, short = false) {
  const wNow = getWibShiftedNow();
  const d = new Date(Date.UTC(wNow.getUTCFullYear(), wNow.getUTCMonth() + offset, 15));
  return d.toLocaleDateString(getActiveLocale(), short ? { timeZone: 'Asia/Jakarta', month: 'short' } : { timeZone: 'Asia/Jakarta', month: 'long', year: 'numeric' });
}

function getChartTrendData(period = currentOwnerPeriod) {
  if (typeof period !== 'string') period = currentOwnerPeriod;
  const batches = getFilteredBatches(period);
  const { startKey, endKey } = getPeriodDateBounds(period);
  const isSingleDay = startKey === endKey;
  if (isSingleDay) {
    return batches.slice()
      .sort((a, b) => String(a.id).localeCompare(String(b.id)))
      .map(b => ({ date: `B-${String(b.id).split('-').pop()}`, yield: Number(b.yield) || 0 }));
  }
  const byDay = {};
  batches.forEach(b => {
    const k = getBatchDateKey(b);
    if (!k) return;
    (byDay[k] = byDay[k] || []).push(b);
  });
  return Object.keys(byDay).sort().map(k => {
    const d = new Date(Date.UTC(Number(k.slice(0, 4)), Number(k.slice(4, 6)) - 1, Number(k.slice(6, 8))));
    return {
      date: d.toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short' }),
      yield: Math.round((weightedYield(byDay[k]) || 0) * 10) / 10
    };
  });
}

// --- Helper data batch ---
function resolveProductKey(b) {
  if (b.productKey) return b.productKey;
  const lower = (b.product || '').toLowerCase();
  if (lower.includes('batagor')) return 'batagor';
  if (lower.includes('crispy')) return 'pempek_crispy';
  if (lower.includes('lenjer')) return 'pempek_lenjer';
  if (lower.includes('adaan')) return 'pempek_adaan';
  return lower || 'lainnya';
}

function getHppPerPcs(productKey) {
  const r = (recipesData && recipesData[productKey]) || null;
  const p = productsData[productKey] || null;
  return Number(r?.estHpp) || Number(p?.estHpp) || 0;
}

function getBatchLoss(b) {
  const missingPcs = Math.max(0, (Number(b.target) || 0) - (Number(b.actual) || 0));
  const rejectPcs = Number(b.rejectQty) || 0;
  const pcs = Math.max(missingPcs, rejectPcs);
  return { pcs, rp: pcs * getHppPerPcs(resolveProductKey(b)) };
}

function cleanReason(reason) {
  return (reason || '').split('(')[0].trim();
}

function weightedYield(batches) {
  const t = batches.reduce((s, b) => s + (Number(b.target) || 0), 0);
  const a = batches.reduce((s, b) => s + (Number(b.actual) || 0), 0);
  return t > 0 ? (a / t) * 100 : null;
}

function getMaterialNeedPerBatch(materialName) {
  const keywords = ['tenggiri', 'kulit', 'tapioka', 'tahu', 'bumbu'];
  const lower = (materialName || '').toLowerCase();
  const kw = keywords.find(k => lower.includes(k));
  if (!kw) return null;
  const recipes = Object.values((recipesData && Object.keys(recipesData).length) ? recipesData : LOCAL_MENU_DB);
  let need = 0;
  recipes.forEach(r => (r.ingredients || []).forEach(ing => {
    if ((ing.name || '').toLowerCase().includes(kw)) need = Math.max(need, Number(ing.qty) || 0);
  }));
  return need || null;
}

// --- Penyimpanan Tindak Lanjut (Tersinkron ke Backend / Cloudflare D1) ---
async function fetchAnomalyActions() {
  try {
    const res = await apiFetch('/api/reports/anomaly-actions');
    if (res.ok) {
      const json = await res.json();
      anomalyActionsCache = json.actions || {};
    }
  } catch (err) {
    console.warn("Failed fetching anomaly actions:", err.message);
  }
}

const AnomalyActionStore = {
  load() {
    return anomalyActionsCache || {};
  },
  async mark(anomaly, note) {
    try {
      const res = await apiFetch('/api/reports/anomaly-actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          key: anomaly.key,
          note,
          level: anomaly.level,
          area: anomaly.area,
          title: anomaly.title,
          detail: anomaly.detail
        })
      });
      const json = await res.json();
      if (res.ok && json.success) {
        anomalyActionsCache[anomaly.key] = json.record || {
          key: anomaly.key,
          note,
          at: new Date().toISOString(),
          level: anomaly.level,
          area: anomaly.area,
          title: anomaly.title,
          detail: anomaly.detail
        };
        return true;
      }
      showToast('Gagal Menyimpan Catatan', json.message || 'Coba ulangi kembali.', 'warning');
      return false;
    } catch {
      showToast('Koneksi Gagal', 'Tidak dapat menyimpan catatan ke server.', 'warning');
      return false;
    }
  },
  async unmark(key) {
    try {
      const res = await apiFetch(`/api/reports/anomaly-actions?key=${encodeURIComponent(key)}`, {
        method: 'DELETE'
      });
      if (res.ok) {
        delete anomalyActionsCache[key];
        return true;
      }
    } catch {}
    return false;
  }
};

function handleAnomalyQuickAction(idx) {
  const a = renderedAnomalies[idx];
  if (!a || !a.action) return;
  switch (a.action.id) {
    case 'batches': setOwnerTab('batches'); break;
    case 'inv_history': setOwnerInventorySubtab('history'); break;
    case 'inv_finished': setOwnerInventorySubtab('finished'); break;
    case 'import_randu': openImportRanduModal(); break;
    case 'transfer': openTransferModal(); break;
    case 'restock': openRestockModal(); break;
    default: break;
  }
}

function detectOwnerAnomalies(period = currentOwnerPeriod) {
  const list = [];
  const batches = getFilteredBatches(period);
  const todayKey = getWibTodayDateKey();

  // A. PRODUKSI: yield SLA & waste/reject per batch
  const flaggedBatch = {};
  batches.forEach(b => {
    const y = Number(b.yield) || 0;
    const rej = Number(b.rejectQty) || 0;
    const reason = cleanReason(b.reason);
    const loss = getBatchLoss(b);
    const rpText = loss.rp ? ` · loss ≈ ${formatRp(loss.rp)}` : '';
    const rejText = rej > 0 ? ` · ${rej} pcs reject` : '';
    let item = null;
    if (y < 80) {
      item = { level: 'merah', title: `${b.product} — Yield Critical ${y}%`, detail: `${b.id} · ${reason || 'evaluasi QC'}${rejText}${rpText}` };
    } else if (y < 90 || rej > 0) {
      item = { level: 'kuning', title: `${b.product} — Yield Watchlist ${y}%`, detail: `${b.id} · ${reason || 'evaluasi QC'}${rejText}${rpText}` };
    } else if (y > 105) {
      item = { level: 'kuning', title: `${b.product} — Over-Yield ${y}%`, detail: `${b.id} · melebihi standar BOM, verifikasi kalibrasi gramasi` };
    }
    if (item) {
      item.key = `batch:${b.id}`;
      item.area = 'Produksi';
      item.action = { label: 'Audit batch', id: 'batches' };
      flaggedBatch[b.id] = item;
      list.push(item);
    }
  });

  // B. PRODUKSI: statistical outlier
  if (batches.length >= 4) {
    const ys = batches.map(b => Number(b.yield) || 0);
    const mean = ys.reduce((a, v) => a + v, 0) / ys.length;
    const sd = Math.sqrt(ys.reduce((a, v) => a + (v - mean) ** 2, 0) / ys.length);
    if (sd > 0) {
      batches.forEach(b => {
        const z = ((Number(b.yield) || 0) - mean) / sd;
        if (Math.abs(z) >= 2) {
          if (flaggedBatch[b.id]) {
            flaggedBatch[b.id].detail += ' · outlier statistik';
          } else {
            list.push({ key: `outlier:${b.id}`, level: 'kuning', area: 'Produksi', title: `${b.product} — Anomali Deviasi Yield`, detail: `${b.id} · yield ${b.yield}% vs rata-rata ${mean.toFixed(1)}%`, action: { label: 'Audit batch', id: 'batches' } });
          }
        }
      });
    }
  }

  // C. PRODUKSI: recurring root cause
  const reasonCount = {};
  batches.forEach(b => {
    const r = cleanReason(b.reason);
    if (r && !/^normal/i.test(r)) reasonCount[r] = (reasonCount[r] || 0) + 1;
  });
  Object.entries(reasonCount).forEach(([r, n]) => {
    if (n >= 2) list.push({ key: `reason:${r}:${n}`, level: 'kuning', area: 'Produksi', title: `Recurring Issue: "${r}" (${n}x)`, detail: 'Faktor deviasi berulang — perlu evaluasi SOP & vendor bahan' });
  });

  // D. PRODUKSI: downward yield trend 3x consecutive
  const trend = getChartTrendData(period);
  if (trend.length >= 3) {
    const [a, b, c] = trend.slice(-3).map(p => p.yield);
    if (a > b && b > c && c < 90) {
      list.push({ key: `trend:${trend[trend.length - 1].date}`, level: 'kuning', area: 'Produksi', title: 'Penurunan Tren Yield 3x Berturut-turut', detail: `${a}% → ${b}% → ${c}% (di bawah SLA 90%)` });
    }
  }

  // E. CLOSED-LOOP LEDGER HARIAN
  if (cycleData && cycleData.masukProduksi !== undefined) {
    const todayOutput = batchesData.filter(b => getBatchDateKey(b) === todayKey).reduce((s, b) => s + (Number(b.actual) || 0), 0);
    const diffProd = todayOutput - (Number(cycleData.masukProduksi) || 0);
    if (diffProd !== 0 && todayOutput > 0) {
      list.push({ key: `neraca:${todayKey}:${diffProd}`, level: 'merah', area: 'Stok', title: 'Selisih Sinkronisasi Ledger Produksi', detail: `Realisasi produksi hari ini ${todayOutput} pcs, tercatat di ledger ${cycleData.masukProduksi} pcs`, action: { label: 'Cek ledger', id: 'inv_history' } });
    }

    const expected = (cycleData.stokAwal || 0) + (cycleData.masukProduksi || 0) - (cycleData.keluarPenjualanRandu || 0) - (cycleData.keluarSampel || 0);
    if (cycleData.sisaAkhirBuku !== undefined && expected !== cycleData.sisaAkhirBuku) {
      list.push({ key: `rumus:${todayKey}`, level: 'merah', area: 'Stok', title: 'Inkonsistensi Saldo Pembukuan Stok', detail: `Kalkulasi ledger ${expected} pcs, saldo tercatat ${cycleData.sisaAkhirBuku} pcs` });
    }

    const rows = Array.isArray(cycleData.productsBreakdown) ? cycleData.productsBreakdown : [];
    const negatives = rows.filter(p => Number(p.sisaAkhir) < 0);
    if (negatives.length) {
      list.push({
        key: `minus:${todayKey}:${negatives.map(p => p.key + p.sisaAkhir).join(',')}`,
        level: 'merah', area: 'Stok',
        title: `Negative Book Stock pada ${negatives.length} SKU`,
        detail: negatives.map(p => `${p.name} (${p.sisaAkhir} pcs)`).join(' · '),
        action: { label: 'Audit ledger', id: 'inv_history' }
      });
    }

    const locs = locationsData || {};
    const sumLoc = items => (items || []).reduce((s, i) => s + (Number(i.qty) || 0), 0);
    const locFreezer = sumLoc(locs.freezer_produk_jadi?.items);
    const locKedai = sumLoc(locs.kedai_outlet?.items);
    const fisik = Number(cycleData.totalFisikHitung ?? ((cycleData.sisaFisikKedai || 0) + (cycleData.sisaFisikFreezer || 0)));
    if ((locFreezer || locKedai) && closeRecExistsAndClosed() && locFreezer + locKedai !== fisik) {
      list.push({ key: `lokasi:${todayKey}:${locFreezer + locKedai}:${fisik}`, level: 'kuning', area: 'Stok', title: 'Discrepancy Gudang vs Opname Closing', detail: `Total multi-lokasi ${locFreezer + locKedai} pcs vs physical count ${fisik} pcs`, action: { label: 'Cek SKU', id: 'inv_finished' } });
    }

    const closeRec = getCloseDayRecord();
    const selisih = (!storeStatusData.isStoreOpened && closeRec) ? Number(closeRec.difference) || 0 : 0;
    if (selisih !== 0) {
      list.push({ key: `opname:${todayKey}:${selisih}`, level: Math.abs(selisih) > 5 ? 'merah' : 'kuning', area: 'Stok', title: `Stock Opname Variance ${selisih > 0 ? '+' : ''}${selisih} pcs`, detail: 'Physical count saat closing tidak cocok dengan Ending Book Stock' });
    }

    const jual = Number(cycleData.keluarPenjualanRandu) || 0;
    const sampel = Number(cycleData.keluarSampel) || 0;
    if (jual > 0 && sampel / jual > 0.05) {
      list.push({ key: `sampel:${todayKey}`, level: 'kuning', area: 'Penjualan', title: `Rasio Sampling ${((sampel / jual) * 100).toFixed(1)}% dari Sell-Through`, detail: `${sampel} pcs promo/sampel vs ${jual} pcs terjual (melebihi budget 5%)` });
    }
    if ((Number(cycleData.masukProduksi) || 0) > 0 && jual === 0) {
      list.push({ key: `randu:${todayKey}`, level: 'kuning', area: 'Penjualan', title: 'Sync Sales Randu POS Tertunda', detail: 'Produksi harian tercatat, unggah CSV POS Randu untuk rekonsiliasi sell-through', action: { label: 'Sync CSV', id: 'import_randu' } });
    }
  }

  // F. RISIKO OUT-OF-STOCK OUTLET
  const locs = locationsData || {};
  (locs.kedai_outlet?.items || []).forEach(i => {
    const kQty = Number(i.qty) || 0;
    const fQty = matchLocationQty(locs.freezer_produk_jadi?.items, null, i.name) || 0;
    if (kQty <= 15 && (kQty > 0 || fQty > 0)) {
      list.push({ key: `kedai:${i.name}:${kQty}`, level: kQty <= 5 ? 'merah' : 'kuning', area: 'Stok', title: `Out-of-Stock Risk: ${i.name} (${kQty} pcs)`, detail: 'Display outlet di bawah safety threshold (≤15 pcs) — segera replenish', action: { label: 'Replenish', id: 'transfer' } });
    }
  });

  // G. RAW MATERIAL LOW STOCK ALERT (tanpa istilah 0x masak)
  const totalMaterialsAll = [...(locs.freezer_dapur?.items || []), ...(locs.gudang_kering?.items || [])];
  const anyMaterialStarted = totalMaterialsAll.some(i => Number(i.qty) > 0) || (batches.length > 0);
  if (anyMaterialStarted) {
    totalMaterialsAll.forEach(i => {
      const need = getMaterialNeedPerBatch(i.name);
      if (!need) return;
      const qty = Number(i.qty) || 0;
      if (qty < need * 2) {
        list.push({
          key: `bahan:${i.name}:${qty}`,
          level: qty < need ? 'merah' : 'kuning',
          area: 'Bahan',
          title: `Low Raw Material: ${i.name} (${qty} ${i.unit || ''})`.trim(),
          detail: qty <= 0 ? 'Stockout — jadwalkan purchase order ke vendor segera' : 'Persediaan berada di bawah reorder point (ROP)',
          action: { label: 'Restock', id: 'restock' }
        });
      }
    });
  }

  const actions = AnomalyActionStore.load();
  list.forEach(a => { a.handled = actions[a.key] || null; });
  return list.sort((a, b) => (a.level === b.level ? 0 : a.level === 'merah' ? -1 : 1));
}

function closeRecExistsAndClosed() {
  return !storeStatusData.isStoreOpened && Boolean(getCloseDayRecord());
}

// --- Panel Perlu Perhatian: Daftar Terbuka + Riwayat Tindakan ---
let currentAnomalyFilter = 'all';
let renderedAnomalies = [];
let renderedHistory = [];

function setAnomalyFilter(f) {
  currentAnomalyFilter = f;
  renderOwnerAnomalies();
}

function formatActionTime(iso) {
  try {
    return new Date(iso).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  } catch { return ''; }
}

function renderOwnerAnomalies() {
  const listEl = document.getElementById('anomalyList');
  if (!listEl) return;
  const all = detectOwnerAnomalies();
  const open = all.filter(a => !a.handled);
  const nMerah = open.filter(a => a.level === 'merah').length;
  const nKuning = open.filter(a => a.level === 'kuning').length;

  const badge = document.getElementById('anomalyCountBadge');
  if (badge) {
    if (!open.length) {
      badge.className = 'text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200';
      badge.textContent = '✓ All Clear';
    } else {
      const st = RAG_STYLE[nMerah ? 'merah' : 'kuning'];
      badge.className = `text-[11px] font-bold px-2.5 py-0.5 rounded-full ${st.soft} ${st.text} border ${nMerah ? 'border-rose-200' : 'border-amber-200'}`;
      badge.textContent = [nMerah ? `${nMerah} Critical` : '', nKuning ? `${nKuning} Watchlist` : ''].filter(Boolean).join(' • ');
    }
  }

  const history = Object.values(AnomalyActionStore.load()).sort((a, b) => (b.at || '').localeCompare(a.at || ''));
  document.querySelectorAll('#anomalyFilterBtns button').forEach(btn => {
    const f = btn.dataset.f;
    if (f === 'riwayat') btn.textContent = history.length ? `Resolved (${history.length})` : 'Resolved';
    btn.className = f === currentAnomalyFilter
      ? 'px-2.5 py-1 rounded-lg bg-white text-[#0F2C59] shadow-xs transition font-bold'
      : 'px-2.5 py-1 rounded-lg text-slate-500 hover:text-slate-800 transition font-bold';
  });

  if (currentAnomalyFilter === 'riwayat') {
    renderedHistory = history;
    if (!history.length) {
      listEl.innerHTML = `
        <div class="p-6 text-center">
          <div class="text-2xl">📝</div>
          <div class="font-bold text-slate-700 text-xs mt-1">Belum ada catatan tindakan</div>
          <div class="text-[11px] text-slate-400">Klik "Tindak" pada masalah untuk mencatat penanganannya.</div>
        </div>`;
      return;
    }
    const activeKeys = new Set(all.map(a => a.key));
    listEl.innerHTML = history.map((h, idx) => {
      const st = RAG_STYLE[h.level] || RAG_STYLE.kuning;
      const stillThere = activeKeys.has(h.key);
      return `
        <div class="flex items-start gap-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
          <span class="w-6 h-6 rounded-full bg-emerald-100 text-emerald-700 text-xs font-black flex items-center justify-center shrink-0 mt-0.5">✓</span>
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span class="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${st.soft} ${st.text}">${escHtml(h.area)}</span>
              <span class="font-bold text-slate-800 text-xs sm:text-sm">${escHtml(h.title)}</span>
            </div>
            <div class="text-xs text-slate-700 mt-1.5 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5">${escHtml(h.note || '-')}</div>
            <div class="text-[11px] text-slate-400 mt-1">
              ${formatActionTime(h.at)} ${(h.handledBy || h.by) ? `oleh ${escHtml(h.handledBy || h.by)} ` : ''}·
              ${stillThere ? '<span class="text-amber-600 font-semibold">masih terdeteksi</span>' : '<span class="text-emerald-600 font-semibold">sudah aman</span>'}
            </div>
          </div>
          <button onclick="reopenAnomaly(${idx})" class="shrink-0 text-[11px] font-bold px-2 py-1 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 transition">Buka lagi</button>
        </div>`;
    }).join('');
    return;
  }

  const shown = currentAnomalyFilter === 'all' ? open : open.filter(a => a.level === currentAnomalyFilter);
  renderedAnomalies = shown;

  if (!shown.length) {
    const nHandled = all.length - open.length;
    listEl.innerHTML = `
      <div class="p-6 text-center">
        <div class="text-2xl">✅</div>
        <div class="font-bold text-slate-700 text-xs mt-1">${open.length ? 'Tidak ada di kategori ini' : 'Semua aman & terkendali'}</div>
        <div class="text-[11px] text-slate-400">${nHandled ? `${nHandled} masalah sudah ditindak · cek tab Riwayat` : 'Produksi dan stok berjalan normal.'}</div>
      </div>`;
    return;
  }

  listEl.innerHTML = shown.map((a, idx) => {
    const st = RAG_STYLE[a.level];
    return `
      <div class="flex items-center gap-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
        <span class="w-1.5 self-stretch rounded-full ${st.dot} shrink-0"></span>
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span class="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${st.soft} ${st.text}">${escHtml(a.area)}</span>
            <span class="font-bold text-slate-800 text-xs sm:text-sm">${escHtml(a.title)}</span>
          </div>
          <div class="text-[11px] text-slate-500 mt-0.5">${escHtml(a.detail)}</div>
        </div>
        <div class="flex flex-col sm:flex-row items-stretch gap-1.5 shrink-0">
          ${a.action ? `<button onclick="handleAnomalyQuickAction(${idx})" class="text-[11px] font-bold px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 transition">${escHtml(a.action.label)} →</button>` : ''}
          <button onclick="openAnomalyActionModal(${idx})" class="text-[11px] font-bold px-2.5 py-1.5 rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 transition">✓ Tindak</button>
        </div>
      </div>`;
  }).join('');
}

// --- Modal Catat Tindakan ---
let pendingAnomalyAction = null;

const ACTION_PRESETS = {
  Produksi: ['Karyawan sudah diarahkan', 'Resep/takaran dicek ulang', 'Komplain ke supplier'],
  Stok: ['Sudah cek fisik langsung', 'Stok sudah dipindahkan', 'Data sudah dicek'],
  Bahan: ['Sudah pesan bahan ke supplier', 'Bahan baru sudah datang'],
  Penjualan: ['CSV kasir sudah di-upload', 'Sampel sudah dikonfirmasi']
};

function openAnomalyActionModal(idx) {
  const a = renderedAnomalies[idx];
  if (!a) return;
  pendingAnomalyAction = a;
  const st = RAG_STYLE[a.level];
  document.getElementById('anomalyActionTitle').textContent = a.title;
  document.getElementById('anomalyActionDetail').textContent = a.detail;
  const lvl = document.getElementById('anomalyActionLevel');
  lvl.className = `text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${st.soft} ${st.text}`;
  lvl.textContent = `${a.area} · ${st.label}`;
  const note = document.getElementById('anomalyActionNote');
  note.value = '';
  document.getElementById('anomalyActionPresets').innerHTML = (ACTION_PRESETS[a.area] || []).concat(['Sudah dicek, aman']).map(p =>
    `<button type="button" onclick="document.getElementById('anomalyActionNote').value=this.textContent" class="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200">${escHtml(p)}</button>`
  ).join('');
  document.getElementById('modalAnomalyAction').classList.remove('hidden');
  setTimeout(() => note.focus(), 50);
}

function closeAnomalyActionModal() {
  document.getElementById('modalAnomalyAction').classList.add('hidden');
  pendingAnomalyAction = null;
}

async function saveAnomalyAction() {
  if (!pendingAnomalyAction) return;
  const note = document.getElementById('anomalyActionNote').value.trim();
  if (!note) {
    document.getElementById('anomalyActionNote').focus();
    showToast('Catatan Wajib Diisi', 'Tulis singkat tindakan yang sudah dilakukan.', 'warning');
    return;
  }
  const title = pendingAnomalyAction.title;
  const ok = await AnomalyActionStore.mark(pendingAnomalyAction, note);
  if (!ok) return;
  closeAnomalyActionModal();
  renderOwnerAnalytics();
  showToast('Tindakan Tercatat', title, 'success');
}

async function reopenAnomaly(idx) {
  const h = renderedHistory[idx];
  if (!h) return;
  await AnomalyActionStore.unmark(h.key);
  renderOwnerAnalytics();
}

// --- Penyebab Susut / Gagal Terbesar ---
function renderOwnerPareto(batches) {
  const el = document.getElementById('ownerParetoList');
  if (!el) return;
  const groups = {};
  batches.forEach(b => {
    const loss = getBatchLoss(b);
    if (loss.pcs <= 0) return;
    const r = cleanReason(b.reason) || 'Tanpa catatan';
    const key = /^normal/i.test(r) ? 'Susut wajar' : r;
    groups[key] = groups[key] || { reason: key, pcs: 0, rp: 0, n: 0 };
    groups[key].pcs += loss.pcs;
    groups[key].rp += loss.rp;
    groups[key].n += 1;
  });
  const rows = Object.values(groups).sort((a, b) => b.rp - a.rp || b.pcs - a.pcs);
  const total = rows.reduce((s, r) => s + r.rp, 0);
  const totalEl = document.getElementById('ownerParetoTotal');
  if (totalEl) {
    totalEl.textContent = total ? `Total ${formatRp(total)}` : '';
    totalEl.classList.toggle('hidden', !total);
  }

  if (!rows.length) {
    el.innerHTML = `<div class="py-6 text-center text-xs text-slate-400">Zero yield loss / reject pada periode yang dipilih.</div>`;
    return;
  }
  let cum = 0;
  el.innerHTML = rows.slice(0, 5).map((r, i) => {
    const pct = total > 0 ? (r.rp / total) * 100 : (100 / rows.length);
    cum += pct;
    return `
      <div>
        <div class="flex items-baseline justify-between gap-2 text-xs">
          <span class="font-semibold text-slate-700 truncate">${i + 1}. ${escHtml(r.reason)}</span>
          <span class="font-bold text-slate-800 shrink-0">${r.rp ? formatRp(r.rp) : `${r.pcs} pcs`}</span>
        </div>
        <div class="h-2 rounded-full bg-slate-100 mt-1 overflow-hidden">
          <div class="h-full rounded-full ${i === 0 ? 'bg-rose-500' : 'bg-amber-400'}" style="width:${pct.toFixed(1)}%"></div>
        </div>
        <div class="text-[10px] text-slate-400 mt-0.5">${r.pcs} pcs · ${r.n} batch · ${pct.toFixed(0)}% (total ${cum.toFixed(0)}%)</div>
      </div>`;
  }).join('');
}

function getPeriodLoss(batches) {
  return batches.reduce((acc, b) => {
    const l = getBatchLoss(b);
    acc.pcs += l.pcs;
    acc.rp += l.rp;
    if (l.pcs > 0) acc.n += 1;
    return acc;
  }, { pcs: 0, rp: 0, n: 0 });
}

function getPeriodShortLabel() {
  if (currentOwnerPeriod === 'custom') {
    return getPeriodLabelInfo('custom').shortTitle;
  }
  return { today: 'hari ini', '7d': '7 hari terakhir', this_month: 'bulan ini', last_month: 'bulan lalu' }[currentOwnerPeriod] || 'periode ini';
}

function renderOwnerVerdict(all, batches) {
  const el = document.getElementById('ownerVerdict');
  if (!el) return;
  const open = all.filter(a => !a.handled);
  const nMerah = open.filter(a => a.level === 'merah').length;
  const nKuning = open.filter(a => a.level === 'kuning').length;
  const nHandled = all.length - open.length;
  const loss = getPeriodLoss(batches);

  let headline = 'Operational & Commercial Performance On-Track';
  let tone = { box: 'bg-emerald-50 border-emerald-200', icon: 'bg-emerald-500', btn: 'bg-emerald-600 hover:bg-emerald-700' };
  if (nMerah) {
    headline = `${nMerah} Critical Alert Memerlukan Eskalasi Segera`;
    tone = { box: 'bg-rose-50 border-rose-200', icon: 'bg-rose-600', btn: 'bg-rose-600 hover:bg-rose-700' };
  } else if (nKuning) {
    headline = `${nKuning} Indikator Watchlist Perlu Tinjauan`;
    tone = { box: 'bg-amber-50 border-amber-200', icon: 'bg-amber-500', btn: 'bg-amber-600 hover:bg-amber-700' };
  }

  const sub = [];
  if (nMerah && nKuning) sub.push(`+ ${nKuning} watchlist`);
  if (nHandled) sub.push(`${nHandled} resolved`);
  sub.push(loss.rp ? `estimasi yield loss (${getPeriodShortLabel()}) ≈ ${formatRp(loss.rp)}` : `zero yield loss pada ${getPeriodShortLabel()}`);

  el.className = `rounded-3xl border p-4 sm:p-5 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${tone.box}`;
  el.innerHTML = `
    <div class="flex items-center gap-3 min-w-0">
      <div class="w-11 h-11 rounded-2xl ${tone.icon} text-white flex items-center justify-center text-xl font-black shrink-0">${open.length ? '!' : '✓'}</div>
      <div class="min-w-0">
        <div class="font-black text-slate-800 text-base sm:text-lg leading-tight">${escHtml(headline)}</div>
        <div class="text-xs text-slate-600 mt-0.5">${escHtml(sub.join(' · '))}</div>
      </div>
    </div>
    ${open.length ? `<button onclick="document.getElementById('ownerAnomalyPanel').scrollIntoView({behavior:'smooth', block:'start'})" class="text-xs font-bold px-4 py-2.5 rounded-xl text-white ${tone.btn} transition shrink-0 self-start sm:self-auto">Review Action Center →</button>` : ''}
  `;
}

function getMaterialCover() {
  const locs = locationsData || {};
  return [...(locs.freezer_dapur?.items || []), ...(locs.gudang_kering?.items || [])]
    .map(i => {
      const need = getMaterialNeedPerBatch(i.name);
      if (!need) return null;
      const qty = Number(i.qty) || 0;
      return { name: i.name, qty, unit: i.unit || '', need, batches: qty / need };
    })
    .filter(Boolean)
    .sort((a, b) => a.batches - b.batches);
}

function coverLevel(batches) {
  if (batches < 1) return 'merah';
  if (batches < 2) return 'kuning';
  return 'hijau';
}

function formatBatchCount(n) {
  return (Math.floor(n * 10) / 10).toLocaleString('id-ID', { maximumFractionDigits: 1 });
}

function renderOwnerControlCards(all, batches) {
  const el = document.getElementById('ownerControlCards');
  if (!el) return;
  const open = all.filter(a => !a.handled);
  const areaLevel = area => worstLevel(open.filter(a => a.area === area).map(a => a.level));

  const loss = getPeriodLoss(batches);
  const lossLevel = batches.some(b => (Number(b.yield) || 0) < 80) ? 'merah' : loss.rp > 0 ? 'kuning' : 'hijau';

  const jual = Number(cycleData.keluarPenjualanRandu) || 0;
  const sampel = Number(cycleData.keluarSampel) || 0;

  const cards = [
    {
      label: 'Kerugian Produksi (Yield Loss COGS)', icon: '💸', level: lossLevel,
      value: loss.rp ? formatRp(loss.rp) : 'Rp0',
      sub: loss.pcs ? `${loss.pcs} pcs waste/deviasi · ${loss.n} batch (${getPeriodShortLabel()})` : `Zero yield loss pada ${getPeriodShortLabel()}`
    },
    {
      label: 'Commercial Sell-Through & Promo', icon: '🧾', level: areaLevel('Penjualan'),
      value: `${jual} Pcs`,
      sub: `Realisasi POS hari ini · alokasi promo/sampel ${sampel} pcs`
    }
  ];

  el.innerHTML = cards.map(c => {
    const st = RAG_STYLE[c.level];
    return `
      <div class="bg-white p-4 rounded-3xl border border-slate-200 shadow-sm flex items-start justify-between gap-3">
        <div class="min-w-0">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="text-[11px] font-bold text-slate-400 uppercase tracking-wider">${escHtml(c.label)}</span>
            <span class="flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full ${st.soft} ${st.text}"><span class="w-1.5 h-1.5 rounded-full ${st.dot}"></span>${st.label}</span>
          </div>
          <div class="text-2xl font-black ${c.level === 'merah' ? 'text-rose-600' : 'text-[#0F2C59]'} mt-1">${escHtml(c.value)}</div>
          <div class="text-xs text-slate-500 mt-1">${escHtml(c.sub)}</div>
        </div>
        <div class="w-10 h-10 rounded-2xl ${st.soft} flex items-center justify-center font-bold shrink-0">${c.icon}</div>
      </div>`;
  }).join('');
}

function matchLocationQty(items, productKey, productName) {
  const kw = { batagor: 'batagor', pempek_crispy: 'crispy', pempek_adaan: 'adaan', pempek_lenjer: 'lenjer' }[productKey]
    || String(productName || '').toLowerCase().split(' ').pop();
  const list = items || [];
  let found = null;
  if (productKey) {
    found = list.find(i => i.productKey === productKey);
  }
  if (!found && kw) {
    found = list.find(i => (i.name || '').toLowerCase().includes(kw));
  }
  if (!found && productKey === 'pempek_lenjer') {
    found = list.find(i => /^pempek fresh/i.test(i.name || ''));
  }
  return found ? Number(found.qty) || 0 : null;
}

function renderOwnerProductTable(batches) {
  const tbody = document.getElementById('ownerProductTableBody');
  if (!tbody) return;
  const locs = locationsData || {};
  const breakdown = Array.isArray(cycleData.productsBreakdown) ? cycleData.productsBreakdown : [];

  const keys = new Set([...Object.keys(recipesData || {}), ...breakdown.map(p => p.key), ...batches.map(resolveProductKey)]);
  const rows = [...keys].filter(Boolean).map(key => {
    const pb = breakdown.find(p => p.key === key);
    const list = batches.filter(b => resolveProductKey(b) === key);
    const name = recipesData[key]?.name || pb?.name || list[0]?.product || productsData[key]?.name || key;
    return {
      key, name,
      n: list.length,
      y: weightedYield(list),
      rp: list.reduce((s, b) => s + getBatchLoss(b).rp, 0),
      buku: pb ? Number(pb.sisaAkhir) : null,
      kedai: matchLocationQty(locs.kedai_outlet?.items, key, name),
      freezer: matchLocationQty(locs.freezer_produk_jadi?.items, key, name)
    };
  });

  rows.forEach(r => {
    const levels = [];
    if (r.buku !== null && r.buku < 0) levels.push('merah');
    if (r.y !== null) levels.push(r.y < 80 ? 'merah' : r.y < 90 || r.y > 105 ? 'kuning' : 'hijau');
    if (r.kedai !== null && r.kedai <= 15 && (r.kedai > 0 || (r.freezer || 0) > 0)) {
      levels.push(r.kedai <= 5 ? 'merah' : 'kuning');
    }
    r.level = worstLevel(levels);
  });
  const rank = { merah: 0, kuning: 1, hijau: 2 };
  rows.sort((a, b) => rank[a.level] - rank[b.level] || b.rp - a.rp);

  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="8" class="p-8 text-center text-slate-400 text-xs">Belum ada data menu.</td></tr>`;
    return;
  }

  const num = (v, warn) => v === null ? '<span class="text-slate-300">–</span>' : `<span class="${warn ? 'text-rose-600 font-black' : ''}">${v}</span>`;
  tbody.innerHTML = rows.map(r => {
    const st = RAG_STYLE[r.level];
    const yClass = r.y === null ? 'text-slate-300' : r.y < 80 ? 'text-rose-600' : (r.y < 90 || r.y > 105) ? 'text-amber-600' : 'text-emerald-600';
    return `
      <tr class="hover:bg-slate-50 transition">
        <td class="p-3.5 font-bold text-[#0F2C59]">${escHtml(r.name)}</td>
        <td class="p-3.5 text-center text-slate-600">${r.n}</td>
        <td class="p-3.5 text-center font-black ${yClass}">${r.y === null ? '–' : r.y.toFixed(1) + '%'}</td>
        <td class="p-3.5 text-right font-bold ${r.rp ? 'text-rose-600' : 'text-slate-300'}">${r.rp ? formatRp(r.rp) : '–'}</td>
        <td class="p-3.5 text-center">${num(r.buku, r.buku !== null && r.buku < 0)}</td>
        <td class="p-3.5 text-center">${num(r.kedai, r.kedai !== null && r.kedai > 0 && r.kedai <= 5)}</td>
        <td class="p-3.5 text-center">${num(r.freezer, false)}</td>
        <td class="p-3.5 text-center"><span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${st.soft} ${st.text}"><span class="w-1.5 h-1.5 rounded-full ${st.dot}"></span>${st.label}</span></td>
      </tr>`;
  }).join('');
}

function renderOwnerInsights(batches) {
  const chartEl = document.getElementById('chartTrendInsight');
  if (chartEl) {
    const trend = getChartTrendData(currentOwnerPeriod);
    let text = '';
    let cls = 'bg-slate-50 text-slate-600';
    if (trend.length >= 2) {
      const ys = trend.map(t => t.yield);
      const below = trend.filter(t => t.yield < 90).length;
      const last3 = ys.slice(-3);
      if (last3.length === 3 && last3[0] > last3[1] && last3[1] > last3[2] && last3[2] < 90) {
        text = `Negative Momentum: Yield rate turun 3 titik berturut-turut (${last3.map(v => v + '%').join(' → ')}). Tinjau root-cause pada Action Center.`;
        cls = 'bg-amber-50 text-amber-800';
      } else if (below) {
        text = `Performance Watch: ${below} dari ${trend.length} titik berada di bawah SLA 90%. Rata-rata periode: ${(ys.reduce((a, v) => a + v, 0) / ys.length).toFixed(1)}%.`;
        cls = 'bg-amber-50 text-amber-800';
      } else {
        text = `SLA Achieved: Seluruh realisasi produksi melampaui benchmark 90% dengan rata-rata ${(ys.reduce((a, v) => a + v, 0) / ys.length).toFixed(1)}%.`;
        cls = 'bg-emerald-50 text-emerald-800';
      }
    }
    chartEl.textContent = text;
    chartEl.className = `${text ? '' : 'hidden '}mt-3 text-xs font-semibold px-3 py-2 rounded-xl ${cls}`;
  }

  const parEl = document.getElementById('ownerParetoInsight');
  if (parEl) {
    const groups = {};
    batches.forEach(b => {
      const l = getBatchLoss(b);
      if (l.rp <= 0) return;
      const r = cleanReason(b.reason) || 'Tanpa catatan';
      if (/^normal/i.test(r)) return;
      groups[r] = (groups[r] || 0) + l.rp;
    });
    const total = batches.reduce((s, b) => s + getBatchLoss(b).rp, 0);
    const sorted = Object.entries(groups).sort((a, b) => b[1] - a[1]);
    if (!sorted.length || !total) {
      parEl.classList.add('hidden');
    } else {
      let cum = 0, n = 0;
      for (const [, v] of sorted) { cum += v; n += 1; if (cum / total >= 0.7) break; }
      parEl.textContent = n === 1
        ? `Executive Priority: Mitigasi "${sorted[0][0]}" — berkontribusi ${Math.round((sorted[0][1] / total) * 100)}% terhadap total COGS loss.`
        : `Executive Priority: Mitigasi ${n} faktor dominan — berkontribusi ${Math.round((cum / total) * 100)}% terhadap total COGS loss.`;
      parEl.classList.remove('hidden');
    }
  }
}

function renderOwnerAnalytics(batches = null) {
  const list = batches || getFilteredBatches(currentOwnerPeriod);
  const all = detectOwnerAnomalies();
  renderOwnerVerdict(all, list);
  renderOwnerControlCards(all, list);
  renderOwnerAnomalies();
  renderOwnerPareto(list);
  renderOwnerProductTable(list);
  renderOwnerInsights(list);
}

// --- Auto-Refresh Real-time Owner ---
const OWNER_REFRESH_MS = 15000;
let ownerRefreshTimer = null;
let ownerRefreshing = false;

function renderOwnerShiftPill() {
  const pill = document.getElementById('ownerHeaderShiftPill');
  if (!pill) return;
  const opened = getStoreOpenedState();
  pill.className = opened
    ? 'px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 flex items-center gap-1.5'
    : 'px-2.5 py-1 rounded-full text-[11px] font-bold bg-slate-100 text-slate-600 border border-slate-200 flex items-center gap-1.5';
  pill.innerHTML = `<span class="w-2 h-2 rounded-full ${opened ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}"></span><span>${opened ? 'Shift Aktif' : 'Shift Ditutup'}</span>`;
}

async function refreshOwnerData() {
  if (currentRole !== 'owner' || ownerRefreshing) return;
  ownerRefreshing = true;
  const ind = document.getElementById('ownerLastUpdated');
  try {
    await Promise.all([
      fetchStoreStatus(),
      fetchMasterData(),
      fetchInventorySummary(),
      fetchBatches(),
      fetchMaterialLogs(),
      fetchAnomalyActions()
    ]);
    renderOwnerStoreStatus();
    renderOwnerShiftPill();
    updateCycleDOM();
    syncOwnerDateRangeUI();
    renderOwnerKpiCards();
    renderOwnerBatchTable();
    renderOwnerInventoryTable();
    renderMultiLocationCards();
    renderFinishedBatchStock();
    drawChart(currentOwnerPeriod);
    if (ind) ind.textContent = `Synced ${new Date().toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
  } catch (err) {
    if (ind) ind.textContent = 'Gagal memperbarui, mencoba lagi…';
  } finally {
    ownerRefreshing = false;
  }
}

function startOwnerAutoRefresh() {
  stopOwnerAutoRefresh();
  ownerRefreshTimer = setInterval(() => {
    if (!document.hidden && currentRole === 'owner') refreshOwnerData();
  }, OWNER_REFRESH_MS);
}

function stopOwnerAutoRefresh() {
  if (ownerRefreshTimer) clearInterval(ownerRefreshTimer);
  ownerRefreshTimer = null;
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && currentRole === 'owner') refreshOwnerData();
});

window.onJeolLanguageChange = function () {
  try { updateLiveDates(); } catch {}
  try {
    if (currentRole === 'karyawan') {
      renderKitchenMenuCards();
      renderKitchenStoreState();
      renderKitchenStockStatus();
      renderActiveBatchesQueue();
      if (editingBatchId) openKitchenBatchStage(editingBatchId, 'auto');
    } else if (currentRole === 'owner') {
      syncOwnerDateRangeUI();
      renderOwnerCalendar();
      renderOwnerStoreStatus();
      renderOwnerShiftPill();
      renderOwnerKpiCards();
      updateCycleDOM();
      renderOwnerBatchTable();
      renderOwnerInventoryTable();
      renderMultiLocationCards();
      renderFinishedBatchStock();
      renderMaterialLogs();
      renderOwnerBomCards();
      renderOwnerAnalytics();
      drawChart(currentOwnerPeriod);
    }
  } catch {}
};

// Explicitly bind all UI event handlers to window
window.showConfirmModal = showConfirmModal;
window.setAnomalyFilter = setAnomalyFilter;
window.handleAnomalyQuickAction = handleAnomalyQuickAction;
window.openAnomalyActionModal = openAnomalyActionModal;
window.closeAnomalyActionModal = closeAnomalyActionModal;
window.saveAnomalyAction = saveAnomalyAction;
window.reopenAnomaly = reopenAnomaly;
window.refreshOwnerData = refreshOwnerData;

window.setOwnerTab = setOwnerTab;
window.toggleOwnerMobileSidebar = toggleOwnerMobileSidebar;
window.closeOwnerMobileSidebar = closeOwnerMobileSidebar;
window.handleBukaToko = handleBukaToko;
window.renderKitchenMenuCards = renderKitchenMenuCards;
window.filterKitchenCategory = filterKitchenCategory;
window.selectMenuCard = selectMenuCard;
window.handleSelectMenu = selectMenuCard;
window.handleBatchStepper = modifyManualTarget;
window.handleStartProduction = handleStartProduction;
window.handleCancelActiveBatch = handleCancelActiveBatch;
window.openKitchenStage2Running = openKitchenStage2Running;
window.openKitchenBatchStage = openKitchenBatchStage;
window.returnToKitchenStage1 = returnToKitchenStage1;
window.reopenStage3ForActiveBatch = reopenStage3ForActiveBatch;
window.renderActiveBatchesQueue = renderActiveBatchesQueue;
window.handleActualInputChange = handleActualInputChange;
window.handleFinishCooking = handleFinishCooking;
window.handleSaveYieldToAllocate = handleSaveYieldToAllocate;
window.handleSaveAndFinishBatch = handleSaveAndFinishBatch;
window.handleCloseStoreFromAllocate = handleCloseStoreFromAllocate;
window.handleLoopNextBatch = handleLoopNextBatch;
window.checkAllocBalance = checkAllocBalance;
window.openCloseDayModal = openCloseDayModal;
window.closeCloseDayModal = closeCloseDayModal;
window.calculateCloseDifference = calculateCloseDifference;
window.submitCloseDay = submitCloseDay;
window.openSpecialModal = openSpecialModal;
window.closeSpecialModal = closeSpecialModal;
window.saveSpecialSample = saveSpecialSample;
window.submitSpecialSample = saveSpecialSample;
window.openImportRanduModal = openImportRanduModal;
window.closeImportRanduModal = closeImportRanduModal;
window.triggerRanduFileInput = triggerRanduFileInput;
window.resetRanduFileInput = resetRanduFileInput;
window.handleRanduFileSelect = handleRanduFileSelect;
window.handleRanduFileDrop = handleRanduFileDrop;
window.processImportRandu = processImportRandu;
window.processRanduImport = processImportRandu;
window.exportCSVData = exportCSVData;
window.toggleReasonPill = toggleReasonPill;
window.filterOwnerBatches = setOwnerPeriodFilter;
window.showToast = showToast;
window.getStoreOpenedState = getStoreOpenedState;
window.setStoreOpenedState = setStoreOpenedState;
window.renderKitchenStoreState = renderKitchenStoreState;
window.renderKitchenStockStatus = renderKitchenStockStatus;
window.renderOwnerStoreStatus = renderOwnerStoreStatus;
window.renderOwnerKpiCards = renderOwnerKpiCards;
window.renderOwnerInventoryTable = renderOwnerInventoryTable;
window.renderOwnerBomCards = renderOwnerBomCards;
window.openAddRecipeModal = openAddRecipeModal;
window.openEditRecipeModal = openEditRecipeModal;
window.closeRecipeModal = closeRecipeModal;
window.addIngredientRow = addIngredientRow;
window.recalculateModalHpp = recalculateModalHpp;
window.saveRecipeForm = saveRecipeForm;
window.deleteRecipe = deleteRecipe;
window.handlePrimaryWeightChange = handlePrimaryWeightChange;
window.modifyPrimaryWeight = modifyPrimaryWeight;
window.setPrimaryWeightPreset = setPrimaryWeightPreset;
window.renderPrimaryWeightPresets = renderPrimaryWeightPresets;
window.handleIngredientInputChange = handleIngredientInputChange;
window.handleManualTargetChange = handleManualTargetChange;
window.modifyManualTarget = modifyManualTarget;
window.setManualTargetPreset = setManualTargetPreset;
window.updateTargetPresetButtons = updateTargetPresetButtons;
window.getEditedIngredients = getEditedIngredients;
window.updateLiveDates = updateLiveDates;
window.setOwnerPeriodFilter = setOwnerPeriodFilter;
window.getFilteredBatches = getFilteredBatches;
window.handleOwnerDateInputChange = handleOwnerDateInputChange;
window.toggleOwnerCalendar = toggleOwnerCalendar;
window.closeOwnerCalendar = closeOwnerCalendar;
window.navOwnerCalendarMonth = navOwnerCalendarMonth;
window.selectCalendarDate = selectCalendarDate;
window.applyOwnerCustomDateRange = applyOwnerCustomDateRange;
window.openRestockModal = openRestockModal;
window.openRestockModalFor = openRestockModalFor;
window.closeRestockModal = closeRestockModal;
window.updateRestockUnitLabel = updateRestockUnitLabel;
window.saveRestockMaterial = saveRestockMaterial;
window.openTransferModal = openTransferModal;
window.closeTransferModal = closeTransferModal;
window.saveTransferStock = saveTransferStock;
window.renderMultiLocationCards = renderMultiLocationCards;
window.setFinishedBatchFilter = setFinishedBatchFilter;
window.renderFinishedBatchStock = renderFinishedBatchStock;
window.renderTransferFifoPreview = renderTransferFifoPreview;
window.renderMaterialLogs = renderMaterialLogs;
window.evaluateStage1MaterialStatus = evaluateStage1MaterialStatus;
window.addStage3OutputVariant = addStage3OutputVariant;
window.removeStage3OutputVariant = removeStage3OutputVariant;
window.changeStage3VariantProduct = changeStage3VariantProduct;
window.handleStage3VariantInput = handleStage3VariantInput;
window.checkMultiAllocBalance = checkMultiAllocBalance;
window.toggleInventoryDropdown = toggleInventoryDropdown;
window.setOwnerInventorySubtab = setOwnerInventorySubtab;
window.fetchAndRenderUsers = fetchAndRenderUsers;
window.handleCreateUserAccount = handleCreateUserAccount;
window.handleViewUserPin = handleViewUserPin;
window.hideRevealedUserPin = hideRevealedUserPin;
window.copyRevealedUserPin = copyRevealedUserPin;
window.handleResetUserPin = handleResetUserPin;
window.handleDeleteUserAccount = handleDeleteUserAccount;
window.copyGeneratedPin = copyGeneratedPin;
window.copyTextValue = copyTextValue;
window.showLoginScreenStep = showLoginScreenStep;
window.togglePasswordVisibility = togglePasswordVisibility;
window.showForgotPasswordHelp = showForgotPasswordHelp;
window.openForgotPasswordModal = openForgotPasswordModal;
window.closeForgotPasswordModal = closeForgotPasswordModal;
window.handleResetPasswordWithRecovery = handleResetPasswordWithRecovery;
window.finishForgotPasswordFlow = finishForgotPasswordFlow;
window.openForgotPinModal = openForgotPinModal;
window.closeForgotPinModal = closeForgotPinModal;
window.handleResetOwnerPin = handleResetOwnerPin;
window.finishForgotPinFlow = finishForgotPinFlow;
window.copyRecoveryCode = copyRecoveryCode;
window.handlePasswordLogin = handlePasswordLogin;
window.handleLockDevice = handleLockDevice;
window.fetchAndRenderTrustedDevices = fetchAndRenderTrustedDevices;
window.handleRevokeDevice = handleRevokeDevice;
window.openOwnerCredentialsModal = openOwnerCredentialsModal;
window.closeOwnerCredentialsModal = closeOwnerCredentialsModal;
window.handleUpdateOwnerCredentials = handleUpdateOwnerCredentials;
window.handleRegenerateRecoveryCode = handleRegenerateRecoveryCode;

