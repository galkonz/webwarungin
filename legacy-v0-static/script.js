/* ============================================================
   script.js — Sistem Informasi Akuntansi Warung Kelontong
   Teknologi: HTML + CSS + Vanilla JavaScript + localStorage
   ============================================================ */

'use strict';

// ============================================================
// KONSTANTA KREDENSIAL
// ============================================================
const CREDENTIALS = { username: 'admin', password: 'admin123' };

// ============================================================
// HELPER: localStorage
// ============================================================
function getData(key) {
  try {
    return JSON.parse(localStorage.getItem(key)) || [];
  } catch {
    return [];
  }
}

function setData(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

// ============================================================
// HELPER: Format Rupiah
// ============================================================
function formatRupiah(angka) {
  if (isNaN(angka)) return 'Rp 0';
  return 'Rp ' + Number(angka).toLocaleString('id-ID');
}

// ============================================================
// HELPER: Format Tanggal Waktu
// ============================================================
function formatDateTime(isoString) {
  if (!isoString) return '-';
  const d = new Date(isoString);
  const tgl = d.toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const jam = d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  return tgl + ' ' + jam;
}

function formatDate(isoString) {
  if (!isoString) return '-';
  const d = new Date(isoString);
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

// ============================================================
// HELPER: Tanggal Hari Ini (YYYY-MM-DD)
// ============================================================
function hariIni() {
  return new Date().toISOString().slice(0, 10);
}

function kemarin() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return d.toISOString().slice(0, 10);
}

function semingguLalu() {
  const d = new Date();
  d.setDate(d.getDate() - 7);
  return d.toISOString().slice(0, 10);
}

// ============================================================
// TOAST NOTIFICATION
// ============================================================
let toastTimer = null;
function tampilkanToast(pesan, jenis = 'success') {
  const toast = document.getElementById('toast');
  toast.textContent = pesan;
  toast.className = 'toast ' + jenis + ' show';
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.className = 'toast'; }, 3000);
}

// ============================================================
// MODAL KONFIRMASI
// ============================================================
function bukaModal(pesan, callback) {
  document.getElementById('modalMsg').textContent = pesan;
  document.getElementById('modalOverlay').style.display = 'flex';
  document.getElementById('modalConfirmBtn').onclick = function () {
    tutupModal();
    callback();
  };
}

function tutupModal() {
  document.getElementById('modalOverlay').style.display = 'none';
}

// ============================================================
// INISIALISASI DATA CONTOH
// ============================================================
function inisialisasiDataContoh() {
  // Hanya inisialisasi jika belum ada data
  if (localStorage.getItem('barang') === null) {
    const barangContoh = [
      { kode: 'BRG-001', nama: 'Beras Premium 5kg',    hargaBeli: 60000, hargaJual: 72000, stok: 20 },
      { kode: 'BRG-002', nama: 'Minyak Goreng 1L',      hargaBeli: 15000, hargaJual: 18000, stok: 15 },
      { kode: 'BRG-003', nama: 'Gula Pasir 1kg',        hargaBeli: 13000, hargaJual: 16000, stok: 4  },
      { kode: 'BRG-004', nama: 'Mie Instan Goreng',     hargaBeli: 2500,  hargaJual: 3500,  stok: 50 },
      { kode: 'BRG-005', nama: 'Sabun Mandi',           hargaBeli: 4000,  hargaJual: 5500,  stok: 0  },
      { kode: 'BRG-006', nama: 'Kecap Manis 275ml',     hargaBeli: 10000, hargaJual: 13000, stok: 12 },
      { kode: 'BRG-007', nama: 'Telur Ayam (10 btr)',   hargaBeli: 22000, hargaJual: 26000, stok: 8  },
      { kode: 'BRG-008', nama: 'Susu Kental Manis',     hargaBeli: 11000, hargaJual: 14000, stok: 3  },
    ];
    setData('barang', barangContoh);
  }

  if (localStorage.getItem('transaksi') === null) {
    const todayDate = hariIni();
    const transaksiContoh = [
      {
        id: 'TRX-001',
        waktu: todayDate + 'T09:30:00',
        items: [{ kode: 'BRG-001', nama: 'Beras Premium 5kg', jumlah: 2, hargaJual: 72000 }],
        total: 144000,
      },
      {
        id: 'TRX-002',
        waktu: todayDate + 'T11:15:00',
        items: [{ kode: 'BRG-004', nama: 'Mie Instan Goreng', jumlah: 5, hargaJual: 3500 }],
        total: 17500,
      },
      {
        id: 'TRX-003',
        waktu: todayDate + 'T14:00:00',
        items: [
          { kode: 'BRG-003', nama: 'Gula Pasir 1kg',   jumlah: 1, hargaJual: 16000 },
          { kode: 'BRG-002', nama: 'Minyak Goreng 1L', jumlah: 2, hargaJual: 18000 },
        ],
        total: 52000,
      },
    ];
    setData('transaksi', transaksiContoh);
    setData('trxCounter', 3);
  }

  if (localStorage.getItem('keuangan') === null) {
    const keuanganContoh = [
      { jenis: 'Pemasukan',   tanggal: kemarin(),      keterangan: 'Modal Awal',           nominal: 500000 },
      { jenis: 'Pengeluaran', tanggal: kemarin(),      keterangan: 'Belanja Stok Barang',   nominal: 350000 },
      { jenis: 'Pengeluaran', tanggal: semingguLalu(), keterangan: 'Biaya Listrik',         nominal: 75000  },
    ];
    setData('keuangan', keuanganContoh);
  }
}

// ============================================================
// GENERATE KODE BARANG
// ============================================================
function generateKodeBarang() {
  const daftar = getData('barang');
  let maxNum = 0;
  daftar.forEach(b => {
    const match = b.kode.match(/BRG-(\d+)/);
    if (match) maxNum = Math.max(maxNum, parseInt(match[1]));
  });
  return 'BRG-' + String(maxNum + 1).padStart(3, '0');
}

// ============================================================
// GENERATE ID TRANSAKSI
// ============================================================
function generateIdTransaksi() {
  let counter = parseInt(localStorage.getItem('trxCounter') || '0') + 1;
  localStorage.setItem('trxCounter', counter);
  return 'TRX-' + String(counter).padStart(3, '0');
}

// ============================================================
// STATUS BADGE STOK
// ============================================================
function badgeStok(stok) {
  stok = parseInt(stok);
  if (stok === 0)  return '<span class="badge badge-red">Habis</span>';
  if (stok <= 5)   return '<span class="badge badge-orange">Menipis</span>';
  return '<span class="badge badge-green">Tersedia</span>';
}

// ============================================================
// NAVIGASI SIDEBAR
// ============================================================
const SECTION_TITLES = {
  dashboard:  'Dashboard',
  dataBarang: 'Data Barang',
  penjualan:  'Penjualan',
  riwayat:    'Riwayat Penjualan',
  stok:       'Stok Barang',
  keuangan:   'Pemasukan & Pengeluaran',
  ringkasan:  'Ringkasan Keuangan',
};

function showSection(sectionId) {
  // Sembunyikan semua section
  document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
  // Tampilkan section yang dipilih
  const target = document.getElementById('sec-' + sectionId);
  if (target) target.classList.add('active');

  // Update active state sidebar
  document.querySelectorAll('.nav-item').forEach(item => {
    item.classList.toggle('active', item.dataset.section === sectionId);
  });

  // Update topbar title
  document.getElementById('topbarTitle').textContent = SECTION_TITLES[sectionId] || '';

  // Render data sesuai section
  switch (sectionId) {
    case 'dashboard':  renderDashboard();  break;
    case 'dataBarang': renderTabelBarang(); break;
    case 'penjualan':  renderPenjualan();  break;
    case 'riwayat':    renderRiwayat();    break;
    case 'stok':       renderStok();       break;
    case 'keuangan':   renderKeuangan();   break;
    case 'ringkasan':  renderRingkasan();  break;
  }

  // Tutup sidebar mobile
  closeSidebar();
}

// ============================================================
// SIDEBAR MOBILE
// ============================================================
function toggleSidebar() {
  document.getElementById('sidebar').classList.toggle('open');
  document.getElementById('sidebarOverlay').classList.toggle('open');
}

function closeSidebar() {
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('sidebarOverlay').classList.remove('open');
}

// ============================================================
// LOGIN & LOGOUT
// ============================================================
function handleLogin(e) {
  e.preventDefault();
  const username = document.getElementById('loginUsername').value.trim();
  const password = document.getElementById('loginPassword').value.trim();

  // Bersihkan error
  document.getElementById('errUsername').textContent = '';
  document.getElementById('errPassword').textContent = '';
  document.getElementById('errLogin').textContent = '';

  let valid = true;
  if (!username) {
    document.getElementById('errUsername').textContent = 'Username tidak boleh kosong.';
    valid = false;
  }
  if (!password) {
    document.getElementById('errPassword').textContent = 'Password tidak boleh kosong.';
    valid = false;
  }
  if (!valid) return;

  if (username === CREDENTIALS.username && password === CREDENTIALS.password) {
    localStorage.setItem('loggedIn', '1');
    localStorage.setItem('loginUser', username);
    document.getElementById('loginPage').style.display = 'none';
    document.getElementById('mainPage').style.display = 'flex';
    document.getElementById('topbarUsername').textContent = username;
    showSection('dashboard');
  } else {
    document.getElementById('errLogin').textContent = 'Username atau password salah.';
  }
}

function handleLogout() {
  bukaModal('Yakin ingin keluar dari sistem?', function () {
    localStorage.removeItem('loggedIn');
    document.getElementById('mainPage').style.display = 'none';
    document.getElementById('loginPage').style.display = 'flex';
    document.getElementById('loginUsername').value = '';
    document.getElementById('loginPassword').value = '';
  });
}

// ============================================================
// CEK STATUS LOGIN
// ============================================================
function cekLogin() {
  if (localStorage.getItem('loggedIn') === '1') {
    document.getElementById('loginPage').style.display = 'none';
    document.getElementById('mainPage').style.display = 'flex';
    const user = localStorage.getItem('loginUser') || 'Admin';
    document.getElementById('topbarUsername').textContent = user;
    showSection('dashboard');
  }
}

// ============================================================
// ===== DASHBOARD =====
// ============================================================
function renderDashboard() {
  const barang    = getData('barang');
  const transaksi = getData('transaksi');
  const keuangan  = getData('keuangan');

  // Total jenis barang
  document.getElementById('dash-totalBarang').textContent = barang.length;

  // Penjualan hari ini
  const today = hariIni();
  const penjualanHariIni = transaksi
    .filter(t => t.waktu && t.waktu.slice(0, 10) === today)
    .reduce((sum, t) => sum + Number(t.total), 0);
  document.getElementById('dash-penjualanHariIni').textContent = formatRupiah(penjualanHariIni);

  // Total pemasukan dan pengeluaran
  let totalMasuk = 0, totalKeluar = 0;
  keuangan.forEach(k => {
    if (k.jenis === 'Pemasukan')   totalMasuk  += Number(k.nominal);
    if (k.jenis === 'Pengeluaran') totalKeluar += Number(k.nominal);
  });
  document.getElementById('dash-totalPemasukan').textContent  = formatRupiah(totalMasuk);
  document.getElementById('dash-totalPengeluaran').textContent = formatRupiah(totalKeluar);

  // Tabel stok 5 teratas (diurutkan berdasarkan stok paling sedikit ke banyak)
  const stokSorted = [...barang].sort((a, b) => a.stok - b.stok).slice(0, 5);
  const bodyStok = document.getElementById('dash-tabelStok');
  if (stokSorted.length === 0) {
    bodyStok.innerHTML = '<tr class="empty-row"><td colspan="3">Belum ada data barang</td></tr>';
  } else {
    bodyStok.innerHTML = stokSorted.map(b => `
      <tr>
        <td>${b.nama}</td>
        <td>${b.stok}</td>
        <td>${badgeStok(b.stok)}</td>
      </tr>
    `).join('');
  }

  // Tabel transaksi terbaru (5 terakhir)
  const transaksiTerbaru = [...transaksi].reverse().slice(0, 5);
  const bodyTrx = document.getElementById('dash-tabelTransaksi');
  if (transaksiTerbaru.length === 0) {
    bodyTrx.innerHTML = '<tr class="empty-row"><td colspan="3">Belum ada transaksi</td></tr>';
  } else {
    bodyTrx.innerHTML = transaksiTerbaru.map(t => `
      <tr>
        <td><span class="badge badge-teal">${t.id}</span></td>
        <td>${formatDateTime(t.waktu)}</td>
        <td>${formatRupiah(t.total)}</td>
      </tr>
    `).join('');
  }
}

// ============================================================
// ===== DATA BARANG =====
// ============================================================
function renderTabelBarang() {
  const barang = getData('barang');
  const tbody  = document.getElementById('bodyTabelBarang');

  if (barang.length === 0) {
    tbody.innerHTML = '<tr class="empty-row"><td colspan="7">Belum ada data barang</td></tr>';
    return;
  }

  tbody.innerHTML = barang.map((b, i) => `
    <tr>
      <td>${i + 1}</td>
      <td><span class="badge badge-blue">${b.kode}</span></td>
      <td>${b.nama}</td>
      <td>${formatRupiah(b.hargaBeli)}</td>
      <td>${formatRupiah(b.hargaJual)}</td>
      <td>${b.stok}</td>
      <td>
        <div class="td-actions">
          <button class="btn btn-warning btn-sm" onclick="editBarang(${i})">✏️ Edit</button>
          <button class="btn btn-danger btn-sm"  onclick="hapusBarang(${i})">🗑️ Hapus</button>
        </div>
      </td>
    </tr>
  `).join('');
}

function simpanBarang(e) {
  e.preventDefault();
  const idx       = parseInt(document.getElementById('editBarangIndex').value);
  const nama      = document.getElementById('namaBarang').value.trim();
  const hargaBeli = parseInt(document.getElementById('hargaBeli').value);
  const hargaJual = parseInt(document.getElementById('hargaJual').value);
  const stok      = parseInt(document.getElementById('jumlahStok').value);
  let   kode      = document.getElementById('kodeBarang').value.trim();
  const errEl     = document.getElementById('errBarang');

  errEl.textContent = '';

  // Validasi
  if (!nama)              { errEl.textContent = 'Nama barang wajib diisi.';   return; }
  if (isNaN(hargaBeli))   { errEl.textContent = 'Harga beli wajib diisi.';    return; }
  if (isNaN(hargaJual))   { errEl.textContent = 'Harga jual wajib diisi.';    return; }
  if (isNaN(stok))        { errEl.textContent = 'Jumlah stok wajib diisi.';   return; }
  if (hargaBeli < 0)      { errEl.textContent = 'Harga beli tidak valid.';    return; }
  if (hargaJual < 0)      { errEl.textContent = 'Harga jual tidak valid.';    return; }
  if (stok < 0)           { errEl.textContent = 'Stok tidak boleh negatif.';  return; }

  const barang = getData('barang');

  // Cek kode duplikat
  if (!kode) kode = generateKodeBarang();

  if (idx === -1) {
    // Tambah baru — cek duplikat kode
    const duplikat = barang.find(b => b.kode.toLowerCase() === kode.toLowerCase());
    if (duplikat) { errEl.textContent = 'Kode barang sudah ada. Gunakan kode lain.'; return; }
    barang.push({ kode, nama, hargaBeli, hargaJual, stok });
    tampilkanToast('Barang berhasil ditambahkan! ✅', 'success');
  } else {
    // Update
    const kodeSebelumnya = barang[idx].kode;
    if (kode !== kodeSebelumnya) {
      const duplikat = barang.find((b, i) => i !== idx && b.kode.toLowerCase() === kode.toLowerCase());
      if (duplikat) { errEl.textContent = 'Kode barang sudah ada. Gunakan kode lain.'; return; }
    }
    barang[idx] = { kode, nama, hargaBeli, hargaJual, stok };
    tampilkanToast('Barang berhasil diperbarui! ✅', 'success');
  }

  setData('barang', barang);
  resetFormBarang();
  renderTabelBarang();
}

function editBarang(idx) {
  const barang = getData('barang');
  const b = barang[idx];
  document.getElementById('editBarangIndex').value = idx;
  document.getElementById('kodeBarang').value  = b.kode;
  document.getElementById('namaBarang').value  = b.nama;
  document.getElementById('hargaBeli').value   = b.hargaBeli;
  document.getElementById('hargaJual').value   = b.hargaJual;
  document.getElementById('jumlahStok').value  = b.stok;
  document.getElementById('btnSimpanBarang').textContent = '💾 Simpan Perubahan';
  document.getElementById('btnSimpanBarang').className   = 'btn btn-warning';
  // Scroll ke form
  document.getElementById('formBarang').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function hapusBarang(idx) {
  bukaModal('Yakin ingin menghapus barang ini?\nData tidak bisa dikembalikan.', function () {
    const barang = getData('barang');
    barang.splice(idx, 1);
    setData('barang', barang);
    renderTabelBarang();
    tampilkanToast('Barang berhasil dihapus.', 'info');
  });
}

function resetFormBarang() {
  document.getElementById('editBarangIndex').value = -1;
  document.getElementById('kodeBarang').value  = '';
  document.getElementById('namaBarang').value  = '';
  document.getElementById('hargaBeli').value   = '';
  document.getElementById('hargaJual').value   = '';
  document.getElementById('jumlahStok').value  = '';
  document.getElementById('errBarang').textContent = '';
  document.getElementById('btnSimpanBarang').textContent = '➕ Tambah Barang';
  document.getElementById('btnSimpanBarang').className   = 'btn btn-primary';
}

// ============================================================
// ===== PENJUALAN =====
// ============================================================
let keranjang = []; // array item di keranjang belanja

function renderPenjualan() {
  renderDropdownBarang();
  renderKeranjang();
}

function renderDropdownBarang() {
  const barang  = getData('barang');
  const select  = document.getElementById('pilihBarang');
  select.innerHTML = '<option value="">-- Pilih Barang --</option>';
  barang.forEach((b, i) => {
    const opt = document.createElement('option');
    opt.value = i;
    opt.textContent = `${b.nama} (Stok: ${b.stok})`;
    if (b.stok === 0) opt.disabled = true;
    select.appendChild(opt);
  });
}

function tambahKeKeranjang() {
  const errEl    = document.getElementById('errPenjualan');
  errEl.textContent = '';

  const selectEl = document.getElementById('pilihBarang');
  const idx      = selectEl.value;
  const jumlah   = parseInt(document.getElementById('jumlahBeli').value);

  if (idx === '' || idx === null) { errEl.textContent = 'Pilih barang terlebih dahulu.'; return; }
  if (isNaN(jumlah) || jumlah < 1) { errEl.textContent = 'Jumlah minimal 1.'; return; }

  const barang = getData('barang');
  const b = barang[parseInt(idx)];

  // Cek stok — termasuk yang sudah ada di keranjang
  const sudahDiKeranjang = keranjang.find(k => k.kode === b.kode);
  const totalDiminta = jumlah + (sudahDiKeranjang ? sudahDiKeranjang.jumlah : 0);

  if (totalDiminta > b.stok) {
    errEl.textContent = `Stok tidak mencukupi! Stok tersedia: ${b.stok}, sudah di keranjang: ${sudahDiKeranjang ? sudahDiKeranjang.jumlah : 0}.`;
    return;
  }

  if (sudahDiKeranjang) {
    sudahDiKeranjang.jumlah += jumlah;
    sudahDiKeranjang.subtotal = sudahDiKeranjang.jumlah * sudahDiKeranjang.hargaJual;
  } else {
    keranjang.push({
      kode:      b.kode,
      nama:      b.nama,
      jumlah:    jumlah,
      hargaJual: b.hargaJual,
      subtotal:  jumlah * b.hargaJual,
    });
  }

  document.getElementById('jumlahBeli').value = 1;
  renderKeranjang();
  tampilkanToast('Barang ditambahkan ke keranjang 🛒', 'info');
}

function renderKeranjang() {
  const tbody = document.getElementById('bodyKeranjang');
  if (keranjang.length === 0) {
    tbody.innerHTML = '<tr class="empty-row"><td colspan="5">Keranjang masih kosong</td></tr>';
    document.getElementById('totalKeranjang').textContent = 'Rp 0';
    return;
  }

  tbody.innerHTML = keranjang.map((item, i) => `
    <tr>
      <td>${item.nama}</td>
      <td>${item.jumlah}</td>
      <td>${formatRupiah(item.hargaJual)}</td>
      <td>${formatRupiah(item.subtotal)}</td>
      <td><button class="btn btn-danger btn-sm" onclick="hapusItemKeranjang(${i})">🗑️</button></td>
    </tr>
  `).join('');

  const total = keranjang.reduce((s, k) => s + k.subtotal, 0);
  document.getElementById('totalKeranjang').textContent = formatRupiah(total);
}

function hapusItemKeranjang(idx) {
  keranjang.splice(idx, 1);
  renderKeranjang();
}

function kosongkanKeranjang() {
  if (keranjang.length === 0) return;
  bukaModal('Yakin ingin mengosongkan keranjang?', function () {
    keranjang = [];
    renderKeranjang();
  });
}

function simpanTransaksi() {
  if (keranjang.length === 0) {
    tampilkanToast('Keranjang masih kosong!', 'error');
    return;
  }

  const barang = getData('barang');
  const transaksi = getData('transaksi');

  // Kurangi stok
  keranjang.forEach(item => {
    const b = barang.find(x => x.kode === item.kode);
    if (b) b.stok -= item.jumlah;
  });

  // Simpan transaksi baru
  const total = keranjang.reduce((s, k) => s + k.subtotal, 0);
  const trxBaru = {
    id:    generateIdTransaksi(),
    waktu: new Date().toISOString(),
    items: keranjang.map(k => ({
      kode:      k.kode,
      nama:      k.nama,
      jumlah:    k.jumlah,
      hargaJual: k.hargaJual,
    })),
    total: total,
  };

  transaksi.push(trxBaru);
  setData('barang', barang);
  setData('transaksi', transaksi);

  // Kosongkan keranjang
  keranjang = [];
  renderKeranjang();
  renderDropdownBarang();
  tampilkanToast(`Transaksi ${trxBaru.id} berhasil disimpan! 🎉`, 'success');
}

// ============================================================
// ===== RIWAYAT PENJUALAN =====
// ============================================================
function renderRiwayat() {
  const transaksi = getData('transaksi');
  const tbody = document.getElementById('bodyRiwayat');

  if (transaksi.length === 0) {
    tbody.innerHTML = '<tr class="empty-row"><td colspan="4">Belum ada riwayat penjualan</td></tr>';
    return;
  }

  // Tampilkan paling baru di atas
  const reversed = [...transaksi].reverse();
  tbody.innerHTML = reversed.map(t => {
    const detail = t.items.map(it => `${it.nama} x${it.jumlah}`).join(', ');
    return `
      <tr>
        <td><span class="badge badge-teal">${t.id}</span></td>
        <td>${formatDateTime(t.waktu)}</td>
        <td>${detail}</td>
        <td><strong>${formatRupiah(t.total)}</strong></td>
      </tr>
    `;
  }).join('');
}

// ============================================================
// ===== STOK BARANG =====
// ============================================================
function renderStok() {
  const barang = getData('barang');
  const tbody  = document.getElementById('bodyStok');

  if (barang.length === 0) {
    tbody.innerHTML = '<tr class="empty-row"><td colspan="5">Belum ada data barang</td></tr>';
    return;
  }

  tbody.innerHTML = barang.map((b, i) => `
    <tr>
      <td>${i + 1}</td>
      <td><span class="badge badge-blue">${b.kode}</span></td>
      <td>${b.nama}</td>
      <td><strong>${b.stok}</strong></td>
      <td>${badgeStok(b.stok)}</td>
    </tr>
  `).join('');
}

// ============================================================
// ===== PEMASUKAN & PENGELUARAN =====
// ============================================================
function renderKeuangan() {
  const keuangan = getData('keuangan');
  const tbody    = document.getElementById('bodyKeuangan');

  let totalMasuk = 0, totalKeluar = 0;
  keuangan.forEach(k => {
    if (k.jenis === 'Pemasukan')   totalMasuk  += Number(k.nominal);
    if (k.jenis === 'Pengeluaran') totalKeluar += Number(k.nominal);
  });

  document.getElementById('keu-totalPemasukan').textContent  = formatRupiah(totalMasuk);
  document.getElementById('keu-totalPengeluaran').textContent = formatRupiah(totalKeluar);

  // Set tanggal default ke hari ini
  const inputTanggal = document.getElementById('tanggalKeuangan');
  if (!inputTanggal.value) inputTanggal.value = hariIni();

  if (keuangan.length === 0) {
    tbody.innerHTML = '<tr class="empty-row"><td colspan="6">Belum ada catatan keuangan</td></tr>';
    return;
  }

  const reversed = [...keuangan].reverse();
  tbody.innerHTML = reversed.map((k, iRev) => {
    const iOriginal = keuangan.length - 1 - iRev;
    const badgeJenis = k.jenis === 'Pemasukan'
      ? '<span class="badge badge-teal">💵 Pemasukan</span>'
      : '<span class="badge badge-orange">💸 Pengeluaran</span>';
    return `
      <tr>
        <td>${iRev + 1}</td>
        <td>${badgeJenis}</td>
        <td>${formatDate(k.tanggal)}</td>
        <td>${k.keterangan}</td>
        <td><strong>${formatRupiah(k.nominal)}</strong></td>
        <td>
          <div class="td-actions">
            <button class="btn btn-warning btn-sm" onclick="editKeuangan(${iOriginal})">✏️ Edit</button>
            <button class="btn btn-danger btn-sm"  onclick="hapusKeuangan(${iOriginal})">🗑️ Hapus</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

function simpanKeuangan(e) {
  e.preventDefault();
  const idx         = parseInt(document.getElementById('editKeuanganIndex').value);
  const jenis       = document.getElementById('jenisKeuangan').value;
  const tanggal     = document.getElementById('tanggalKeuangan').value;
  const keterangan  = document.getElementById('keteranganKeuangan').value.trim();
  const nominal     = parseInt(document.getElementById('nominalKeuangan').value);
  const errEl       = document.getElementById('errKeuangan');

  errEl.textContent = '';

  if (!jenis)       { errEl.textContent = 'Jenis wajib dipilih.';        return; }
  if (!tanggal)     { errEl.textContent = 'Tanggal wajib diisi.';        return; }
  if (!keterangan)  { errEl.textContent = 'Keterangan wajib diisi.';     return; }
  if (isNaN(nominal) || nominal < 0) { errEl.textContent = 'Nominal tidak valid.'; return; }

  const keuangan = getData('keuangan');
  const entri = { jenis, tanggal, keterangan, nominal };

  if (idx === -1) {
    keuangan.push(entri);
    tampilkanToast('Catatan keuangan berhasil ditambahkan! ✅', 'success');
  } else {
    keuangan[idx] = entri;
    tampilkanToast('Catatan keuangan berhasil diperbarui! ✅', 'success');
  }

  setData('keuangan', keuangan);
  resetFormKeuangan();
  renderKeuangan();
}

function editKeuangan(idx) {
  const keuangan = getData('keuangan');
  const k = keuangan[idx];
  document.getElementById('editKeuanganIndex').value   = idx;
  document.getElementById('jenisKeuangan').value       = k.jenis;
  document.getElementById('tanggalKeuangan').value     = k.tanggal;
  document.getElementById('keteranganKeuangan').value  = k.keterangan;
  document.getElementById('nominalKeuangan').value     = k.nominal;
  document.getElementById('btnSimpanKeuangan').textContent = '💾 Simpan Perubahan';
  document.getElementById('btnSimpanKeuangan').className   = 'btn btn-warning';
  document.getElementById('formKeuangan').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function hapusKeuangan(idx) {
  bukaModal('Yakin ingin menghapus catatan keuangan ini?', function () {
    const keuangan = getData('keuangan');
    keuangan.splice(idx, 1);
    setData('keuangan', keuangan);
    renderKeuangan();
    tampilkanToast('Catatan keuangan berhasil dihapus.', 'info');
  });
}

function resetFormKeuangan() {
  document.getElementById('editKeuanganIndex').value   = -1;
  document.getElementById('jenisKeuangan').value       = 'Pemasukan';
  document.getElementById('tanggalKeuangan').value     = hariIni();
  document.getElementById('keteranganKeuangan').value  = '';
  document.getElementById('nominalKeuangan').value     = '';
  document.getElementById('errKeuangan').textContent   = '';
  document.getElementById('btnSimpanKeuangan').textContent = '➕ Simpan';
  document.getElementById('btnSimpanKeuangan').className   = 'btn btn-primary';
}

// ============================================================
// ===== RINGKASAN KEUANGAN =====
// ============================================================
function renderRingkasan() {
  const transaksi = getData('transaksi');
  const keuangan  = getData('keuangan');

  const totalPenjualan = transaksi.reduce((s, t) => s + Number(t.total), 0);

  let totalMasuk = 0, totalKeluar = 0;
  keuangan.forEach(k => {
    if (k.jenis === 'Pemasukan')   totalMasuk  += Number(k.nominal);
    if (k.jenis === 'Pengeluaran') totalKeluar += Number(k.nominal);
  });

  const selisih = totalMasuk - totalKeluar;

  document.getElementById('ring-totalPenjualan').textContent  = formatRupiah(totalPenjualan);
  document.getElementById('ring-totalPemasukan').textContent  = formatRupiah(totalMasuk);
  document.getElementById('ring-totalPengeluaran').textContent = formatRupiah(totalKeluar);

  const selisihEl = document.getElementById('ring-selisih');
  selisihEl.textContent = formatRupiah(selisih);
  selisihEl.style.color = selisih >= 0 ? '#2e7d32' : '#c62828';
}

// ============================================================
// ===== INIT APP =====
// ============================================================
document.addEventListener('DOMContentLoaded', function () {
  inisialisasiDataContoh();
  cekLogin();
});
