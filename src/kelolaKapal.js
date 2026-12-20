import { supabase } from './supabaseClient.js';
import { requireAuth } from './auth.js';
import { initGentelellaShell, setBreadcrumb, showToast } from './components/GentelellaShell.js';
import {
    escapeHtml,
    parseLocalDate,
    debounce,
    fetchShipsSummary,
    fetchContainersByShip
} from './utils.js';
import {
    fetchContainerItems,
    fetchShipItems,
    exportShipWorkbook,
    exportContainerWorkbook
} from './excelExport.js';

let currentFile = null;
let currentCleanFileName = null;
let currentContainer = null;

window.openContainer = openContainer;

function showShipsView() {
    document.getElementById('view-containers')?.classList.add('hidden');
    document.getElementById('view-items')?.classList.add('hidden');
    document.getElementById('view-ships')?.classList.remove('hidden');
    document.getElementById('btn-back-to-files')?.classList.add('hidden');
    document.getElementById('btn-upload-excel')?.classList.remove('hidden');
    document.getElementById('btn-export-ship-excel')?.classList.add('hidden');
    document.getElementById('btn-export-excel')?.classList.add('hidden');

    currentFile = null;
    currentCleanFileName = null;
    currentContainer = null;
    updatePageTitle('files');
}

function showContainersViewFromItems() {
    document.getElementById('view-items')?.classList.add('hidden');
    document.getElementById('view-containers')?.classList.remove('hidden');
    document.getElementById('btn-export-excel')?.classList.add('hidden');
    document.getElementById('btn-export-ship-excel')?.classList.remove('hidden');
    currentContainer = null;
    updatePageTitle('containers');
}

function updatePageTitle(mode) {
    const globalTitle = document.getElementById('global-header-title');

    if (mode === 'files') {
        if (globalTitle) globalTitle.textContent = 'Kelola Data Kapal';
        setBreadcrumb([
            { label: 'Home', href: 'dashboard.html' },
            { label: 'Kelola Data Kapal' }
        ]);
    } else if (mode === 'containers') {
        if (globalTitle) {
            globalTitle.innerHTML = `<span style="color:var(--primary)">${escapeHtml(currentCleanFileName || '')}</span>`;
        }
        setBreadcrumb([
            { label: 'Home', href: 'dashboard.html' },
            { label: 'Kelola Data Kapal', onClick: showShipsView },
            { label: currentCleanFileName || 'Kapal' }
        ]);
    } else if (mode === 'items') {
        if (globalTitle) {
            globalTitle.innerHTML = `<span style="color:var(--primary)">${escapeHtml(currentCleanFileName || '')}</span> <span style="color:var(--text-muted);margin:0 6px">/</span> <span>${escapeHtml(currentContainer || '')}</span>`;
        }
        setBreadcrumb([
            { label: 'Home', href: 'dashboard.html' },
            { label: 'Kelola Data Kapal', onClick: showShipsView },
            { label: currentCleanFileName || 'Kapal', onClick: showContainersViewFromItems },
            { label: currentContainer || 'Kontainer' }
        ]);
    }
}

async function initKelolaKapal() {
    initGentelellaShell({
        pageKey: 'kelola-kapal',
        breadcrumb: ['Home', 'Kelola Data Kapal']
    });

    try {
        const currentUser = await requireAuth();
        if (!currentUser) return;

        const viewItems = document.getElementById('view-items');

        document.getElementById('btn-back-to-files')?.addEventListener('click', () => {
            if (typeof window.closeImagePreview === 'function') {
                window.closeImagePreview();
            }
            if (viewItems && !viewItems.classList.contains('hidden')) {
                showContainersViewFromItems();
                return;
            }
            showShipsView();
        });

        const btnRefresh = document.getElementById('btn-refresh-kelola');
        if (btnRefresh && !btnRefresh.dataset.bound) {
            btnRefresh.dataset.bound = 'true';
            btnRefresh.addEventListener('click', async () => {
                if (currentContainer && currentFile) {
                    await openContainer(currentContainer);
                } else if (currentFile) {
                    await openFile(currentFile);
                } else {
                    await loadFiles();
                }
                showToast('Data diperbarui', { variant: 'success' });
            });
        }

        const btnExportShip = document.getElementById('btn-export-ship-excel');
        if (btnExportShip && !btnExportShip.dataset.bound) {
            btnExportShip.dataset.bound = 'true';
            btnExportShip.addEventListener('click', async () => {
                if (!currentFile) return;
                await downloadShipData(currentFile, btnExportShip, { compact: false });
            });
        }

        await loadFiles();

        const urlParams = new URLSearchParams(window.location.search);
        const fileParam = urlParams.get('file');
        const containerParam = urlParams.get('container');

        if (fileParam) {
            await openFile(fileParam);
            if (containerParam) {
                setTimeout(() => {
                    openContainer(containerParam);
                }, 80);
            }
        }

        const appbarSearchInput = document.getElementById('appbar-search-input');
        if (appbarSearchInput && !appbarSearchInput.dataset.searchBound) {
            appbarSearchInput.dataset.searchBound = 'true';

            const syncSearchClass = () => {
                appbarSearchInput.classList.toggle('has-value', appbarSearchInput.value.trim().length > 0);
            };
            syncSearchClass();

            const filterActiveTable = debounce((keyword) => {
                const viewShipsEl = document.getElementById('view-ships');
                const viewContainersEl = document.getElementById('view-containers');
                const viewItemsEl = document.getElementById('view-items');

                let activeTableBody = null;
                if (viewItemsEl && !viewItemsEl.classList.contains('hidden')) {
                    activeTableBody = document.getElementById('table-body');
                } else if (viewContainersEl && !viewContainersEl.classList.contains('hidden')) {
                    activeTableBody = document.getElementById('container-table-body');
                } else if (viewShipsEl && !viewShipsEl.classList.contains('hidden')) {
                    activeTableBody = document.getElementById('ship-table-body');
                }

                if (activeTableBody) {
                    activeTableBody.querySelectorAll('tr').forEach(row => {
                        const txt = row.textContent.toLowerCase();
                        row.style.display = txt.includes(keyword) ? '' : 'none';
                    });
                }
            }, 180);

            appbarSearchInput.addEventListener('input', (e) => {
                syncSearchClass();
                filterActiveTable(e.target.value.toLowerCase());
            });
        }
    } catch (err) {
        const tableBody = document.getElementById('ship-table-body');
        if (tableBody) {
            tableBody.innerHTML = `<tr><td colspan="5" style="padding:36px;text-align:center;color:var(--red)">Gagal memuat data: ${escapeHtml(err?.message || String(err))}</td></tr>`;
        }
    }
}

async function loadFiles() {
    const tableBody = document.getElementById('ship-table-body');
    if (!tableBody) return;

    try {
        const ships = await fetchShipsSummary(supabase);

        if (!ships || ships.length === 0) {
            tableBody.innerHTML = `<tr><td colspan="5" style="padding:36px;text-align:center;color:var(--text-muted)">Belum ada data kapal. Silakan klik Upload Excel untuk menambahkan manifest baru.</td></tr>`;
            return;
        }

        const uniqueFiles = ships.map(row => ({
            nama_file: row.nama_file,
            count: Number(row.total_items) || 0,
            containersCount: Number(row.total_containers) || 0,
            inspectedCount: Number(row.inspected_items) || 0,
            date: row.first_created_at
                ? new Date(row.first_created_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })
                : '-'
        }));

        const rowsHtml = uniqueFiles.map((fileInfo, index) => {
            const containerCount = fileInfo.containersCount;
            const progressPercent = fileInfo.count > 0 ? Math.round((fileInfo.inspectedCount / fileInfo.count) * 100) : 0;
            const cleanName = fileInfo.nama_file.replace('.xlsx', '').replace('.xls', '');
            const barColor = progressPercent === 100 ? 'var(--green)' : (progressPercent > 0 ? 'var(--primary)' : 'var(--border-color)');

            return `
                <tr class="clickable-row" data-ship-idx="${index}">
                    <td>
                        <div style="display:flex;align-items:center;gap:12px">
                            <div style="width:36px;height:36px;border-radius:8px;background:var(--primary-lt);color:var(--primary);display:flex;align-items:center;justify-content:center;flex-shrink:0">
                                <span class="material-symbols-outlined" style="font-size:20px">directions_boat</span>
                            </div>
                            <div style="font-weight:600;color:var(--text)">${escapeHtml(cleanName)}</div>
                        </div>
                    </td>
                    <td style="text-align:center">
                        <div style="display:flex;flex-direction:column;align-items:center;gap:4px">
                            <span class="badge-status badge-blue">${fileInfo.count} Item</span>
                            <span style="font-size:11px;color:var(--text-muted)">${containerCount} Kontainer</span>
                        </div>
                    </td>
                    <td style="text-align:center">
                        <div style="max-width:150px;margin:0 auto">
                            <div style="display:flex;justify-content:space-between;font-size:11.5px;margin-bottom:4px">
                                <span style="color:var(--text-muted)">${fileInfo.inspectedCount}/${fileInfo.count}</span>
                                <span style="font-weight:700;color:${progressPercent === 100 ? 'var(--green)' : 'var(--text)'}">${progressPercent}%</span>
                            </div>
                            <div class="progress-thin">
                                <div class="bar" style="width:${progressPercent}%;background:${barColor}"></div>
                            </div>
                        </div>
                    </td>
                    <td style="text-align:center;color:var(--text-muted);font-size:12.5px">${escapeHtml(fileInfo.date)}</td>
                    <td style="text-align:center">
                        <div style="display:flex;align-items:center;justify-content:center;gap:6px">
                            <button type="button" class="btn-dl-ship btn btn-outline btn-sm" style="padding:4px 8px" title="Download Excel Kapal" aria-label="Download Excel Kapal">
                                <span class="material-symbols-outlined" style="font-size:17px">download</span>
                            </button>
                            <button type="button" class="btn-delete btn btn-outline btn-sm" style="color:var(--red);border-color:rgba(214,57,57,0.3);padding:4px 8px" title="Hapus Data" aria-label="Hapus Data">
                                <span class="material-symbols-outlined" style="font-size:16px">delete</span>
                            </button>
                            <button type="button" class="btn btn-outline btn-sm" style="padding:4px 8px" title="Buka Detail" aria-label="Buka Detail">
                                <span class="material-symbols-outlined" style="font-size:16px">chevron_right</span>
                            </button>
                        </div>
                    </td>
                </tr>`;
        });

        tableBody.innerHTML = rowsHtml.join('');
        tableBody.querySelectorAll('tr[data-ship-idx]').forEach(tr => {
            const fileInfo = uniqueFiles[Number(tr.dataset.shipIdx)];
            if (!fileInfo) return;
            tr.addEventListener('click', () => openFile(fileInfo.nama_file));
            const downloadBtn = tr.querySelector('.btn-dl-ship');
            downloadBtn?.addEventListener('click', async (e) => {
                e.stopPropagation();
                await downloadShipData(fileInfo.nama_file, downloadBtn, { compact: true });
            });
            const deleteBtn = tr.querySelector('.btn-delete');
            deleteBtn?.addEventListener('click', async (e) => {
                e.stopPropagation();
                if (confirm(`Apakah Anda yakin ingin menghapus SELURUH data kapal "${fileInfo.nama_file}"?\n\nTindakan ini akan menghapus permanen ${fileInfo.count} baris data dari database dan tidak dapat dibatalkan.`)) {
                    await deleteFile(fileInfo.nama_file);
                }
            });
        });
    } catch (err) {
        tableBody.innerHTML = `<tr><td colspan="5" style="padding:36px;text-align:center;color:var(--red)">Gagal memuat daftar file: ${escapeHtml(err?.message || String(err))}</td></tr>`;
    }
}

async function deleteFile(fileName) {
    const tableBody = document.getElementById('ship-table-body');
    tableBody.innerHTML = `<tr><td colspan="5" style="padding:36px;text-align:center;color:var(--text-muted)"><span class="material-symbols-outlined animate-spin" style="font-size:28px;color:var(--primary);display:block;margin-bottom:8px">sync</span> Menghapus data besar (Tunggu sebentar)...</td></tr>`;

    let hasMoreData = true;
    let loopCount = 0;

    while (hasMoreData && loopCount < 50) {
        loopCount++;
        const { error, count } = await supabase
            .from('penerimaan_kapal')
            .delete({ count: 'exact' })
            .eq('nama_file', fileName);

        if (error) {
            alert(`Gagal Hapus (Error Supabase):\nCode: ${error.code}\nMessage: ${error.message}\nDetails: ${error.details}\nHint: ${error.hint}`);
            break;
        }

        if (count === 0) {
            alert(`PERHATIAN: Sistem mencoba menghapus data, tetapi 0 baris terhapus.\nPastikan tabel 'penerimaan_kapal' memiliki Primary Key.`);
            hasMoreData = false;
            break;
        }

        const { data: checkData } = await supabase
            .from('penerimaan_kapal')
            .select('nama_file')
            .eq('nama_file', fileName)
            .limit(1);

        if (!checkData || checkData.length === 0) {
            hasMoreData = false;
        }
    }

    await loadFiles();
}

async function openFile(fileName) {
    try {
        currentFile = fileName;
        currentCleanFileName = fileName.replace('.xlsx', '').replace('.xls', '');
        currentContainer = null;

        updatePageTitle('containers');

        document.getElementById('view-ships')?.classList.add('hidden');
        document.getElementById('view-containers')?.classList.remove('hidden');
        document.getElementById('view-items')?.classList.add('hidden');
        document.getElementById('btn-back-to-files')?.classList.remove('hidden');
        document.getElementById('btn-upload-excel')?.classList.add('hidden');
        document.getElementById('btn-export-ship-excel')?.classList.remove('hidden');
        document.getElementById('btn-export-excel')?.classList.add('hidden');

        const containerTableBody = document.getElementById('container-table-body');
        if (!containerTableBody) return;
        containerTableBody.innerHTML = `<tr><td colspan="4" style="padding:36px;text-align:center;color:var(--text-muted)"><span class="material-symbols-outlined animate-spin" style="font-size:28px;color:var(--primary);display:block;margin-bottom:8px">sync</span> Memuat kontainer...</td></tr>`;

        const rpcRows = await fetchContainersByShip(supabase, fileName);

        const containers = rpcRows.map(row => ({
            containerId: row.nomor_kontainer || 'Tanpa Kontainer',
            total: Number(row.total_items) || 0,
            inspected: Number(row.inspected_items) || 0,
            latest_date: row.latest_inspection_at ? parseLocalDate(row.latest_inspection_at) : null
        }));

        containers.sort((a, b) => {
            const progA = a.total > 0 ? (a.inspected / a.total) : 0;
            const progB = b.total > 0 ? (b.inspected / b.total) : 0;
            const isA100 = progA === 1;
            const isB100 = progB === 1;
            if (isA100 && !isB100) return -1;
            if (!isA100 && isB100) return 1;
            if (isA100 && isB100) {
                const dateA = a.latest_date ? a.latest_date.getTime() : 0;
                const dateB = b.latest_date ? b.latest_date.getTime() : 0;
                return dateB - dateA;
            }
            return 0;
        });

        let totalSelesai = 0;
        let totalProses = 0;
        let totalSisa = 0;

        const rowsHtml = containers.map((info, idx) => {
            const containerId = info.containerId;
            const itemCount = info.total;
            const inspectedCount = info.inspected;
            const progressPercent = itemCount > 0 ? Math.round((inspectedCount / itemCount) * 100) : 0;

            let dateStr = '';
            if (progressPercent > 0 && info.latest_date) {
                dateStr = info.latest_date.toLocaleString('id-ID', {
                    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
                });
            }

            let statusBadge = '';
            if (progressPercent === 100) {
                totalSelesai++;
                statusBadge = `<div style="display:flex;flex-direction:column;align-items:center;gap:4px"><span class="badge-status badge-done">● Selesai (100%)</span>${dateStr ? `<span style="font-size:11px;color:var(--text-muted)">${escapeHtml(dateStr)}</span>` : ''}</div>`;
            } else if (progressPercent > 0) {
                totalProses++;
                statusBadge = `<div style="display:flex;flex-direction:column;align-items:center;gap:4px"><span class="badge-status badge-progress">● On Proses (${progressPercent}%)</span>${dateStr ? `<span style="font-size:11px;color:var(--text-muted)">${escapeHtml(dateStr)}</span>` : ''}</div>`;
            } else {
                totalSisa++;
                statusBadge = `<span class="badge-status badge-waiting">● Belum Diupdate</span>`;
            }

            return `
                <tr class="clickable-row" data-progress="${progressPercent}" data-cont-idx="${idx}">
                    <td>
                        <div style="display:flex;align-items:center;gap:12px">
                            <div style="width:36px;height:36px;border-radius:8px;background:var(--primary-lt);color:var(--primary);display:flex;align-items:center;justify-content:center;flex-shrink:0">
                                <span class="material-symbols-outlined" style="font-size:20px">inventory_2</span>
                            </div>
                            <div>
                                <div class="cell-mono" style="font-weight:700;color:var(--text)">${escapeHtml(containerId)}</div>
                                <div style="font-size:11.5px;color:var(--text-muted)">${itemCount} Item</div>
                            </div>
                        </div>
                    </td>
                    <td style="text-align:center">${statusBadge}</td>
                    <td>
                        <div style="display:flex;justify-content:space-between;font-size:11.5px;margin-bottom:4px">
                            <span style="color:var(--text-muted)">${inspectedCount}/${itemCount}</span>
                            <span style="font-weight:700;color:var(--primary)">${progressPercent}%</span>
                        </div>
                        <div class="progress-thin">
                            <div class="bar" style="width:${progressPercent}%;background:${progressPercent === 100 ? 'var(--green)' : 'var(--primary)'}"></div>
                        </div>
                    </td>
                    <td style="text-align:center">
                        <div style="display:flex;justify-content:center;gap:6px">
                            <button type="button" class="btn-dl-container btn btn-outline btn-sm" style="padding:4px 8px" title="Download Excel">
                                <span class="material-symbols-outlined" style="font-size:17px">download</span>
                            </button>
                            <button type="button" class="btn-detail-container btn btn-outline btn-sm" style="padding:4px 8px" title="Detail Kontainer">
                                <span class="material-symbols-outlined" style="font-size:17px">chevron_right</span>
                            </button>
                        </div>
                    </td>
                </tr>`;
        });

        containerTableBody.innerHTML = rowsHtml.join('');
        containerTableBody.querySelectorAll('tr[data-cont-idx]').forEach(tr => {
            const info = containers[Number(tr.dataset.contIdx)];
            if (!info) return;
            tr.addEventListener('click', () => openContainer(info.containerId));
            tr.querySelector('.btn-dl-container')?.addEventListener('click', (e) => {
                e.stopPropagation();
                window.downloadContainerRow(e, info.containerId);
            });
            tr.querySelector('.btn-detail-container')?.addEventListener('click', (e) => {
                e.stopPropagation();
                openContainer(info.containerId);
            });
        });

        const elTotal = document.getElementById('stat-total');
        const elSelesai = document.getElementById('stat-selesai');
        const elProses = document.getElementById('stat-proses');
        const elSisa = document.getElementById('stat-sisa');

        if (elTotal) elTotal.textContent = containers.length;
        if (elSelesai) elSelesai.textContent = totalSelesai;
        if (elProses) elProses.textContent = totalProses;
        if (elSisa) elSisa.textContent = totalSisa;
    } catch (err) {
        alert('Terjadi kesalahan saat membuka file: ' + (err?.message || String(err)));
    }
}

window.downloadContainerRow = async function(event, containerId) {
    const btn = event.currentTarget;
    const targetFile = currentFile;
    const originalHtml = btn.innerHTML;
    try {
        btn.innerHTML = `<span class="material-symbols-outlined animate-spin" style="font-size:17px">sync</span>`;
        btn.disabled = true;

        const containerData = await fetchContainerItems(supabase, targetFile, containerId, '*');
        if (containerData.length === 0) {
            alert('Tidak ada data.');
        } else {
            await exportToExcel(containerId, containerData, btn, targetFile, { compact: true });
        }
    } catch (e) {
        alert('Gagal mendownload: ' + e.message);
    } finally {
        btn.innerHTML = originalHtml;
        btn.disabled = false;
    }
};

async function downloadShipData(namaFile, btn, { compact = true } = {}) {
    if (!namaFile || !btn) return;
    const originalHtml = btn.innerHTML;
    const cleanName = namaFile.replace(/\.xlsx?$/i, '');

    try {
        btn.innerHTML = compact
            ? `<span class="material-symbols-outlined animate-spin" style="font-size:17px">sync</span>`
            : `<span class="material-symbols-outlined animate-spin" style="font-size:16px">sync</span> Mengambil data...`;
        btn.disabled = true;
        showToast(`Mengambil data kapal "${cleanName}"...`, { duration: 2400 });

        const shipData = await fetchShipItems(supabase, namaFile, '*');
        if (shipData.length === 0) {
            alert('Tidak ada data untuk kapal ini.');
            return;
        }

        await exportShipToExcel(namaFile, shipData, btn, { compact });
        showToast(`Excel kapal "${cleanName}" berhasil diunduh`, { variant: 'success' });
    } catch (e) {
        alert('Gagal mendownload data kapal: ' + (e?.message || String(e)));
    } finally {
        btn.innerHTML = originalHtml;
        btn.disabled = false;
    }
}

window.downloadShipRow = async function(event, namaFile) {
    const btn = event.currentTarget;
    await downloadShipData(namaFile, btn, { compact: true });
};

async function openContainer(containerId) {
    currentContainer = containerId;
    const itemTitleEl = document.getElementById('item-title');
    if (itemTitleEl) itemTitleEl.textContent = `Detail Kontainer: ${containerId}`;

    updatePageTitle('items');

    document.getElementById('view-containers')?.classList.add('hidden');
    document.getElementById('view-items')?.classList.remove('hidden');
    document.getElementById('btn-export-ship-excel')?.classList.add('hidden');
    const tableBody = document.getElementById('table-body');
    if (!tableBody) return;
    tableBody.innerHTML = `<tr><td colspan="7" style="padding:36px;text-align:center;color:var(--text-muted)"><span class="material-symbols-outlined animate-spin" style="font-size:28px;color:var(--primary);display:block;margin-bottom:8px">sync</span> Memuat data kontainer...</td></tr>`;

    const containerData = await fetchContainerItems(supabase, currentFile, containerId, '*');

    if (containerData.length === 0) {
        tableBody.innerHTML = `<tr><td colspan="7" style="padding:36px;text-align:center;color:var(--text-muted)">Tidak ada barang di kontainer ini.</td></tr>`;
        return;
    }

    const btnExport = document.getElementById('btn-export-excel');
    if (btnExport) {
        btnExport.classList.remove('hidden');
        const newBtnExport = btnExport.cloneNode(true);
        btnExport.parentNode.replaceChild(newBtnExport, btnExport);
        newBtnExport.addEventListener('click', () => {
            exportToExcel(containerId, containerData);
        });
    }

    try {
        const safe = (val) => (val !== null && val !== undefined && val !== '') ? val : '-';

        const rowsHtml = containerData.map((row, index) => {
            let finalHasilCek = row.status_inspeksi ? row.status_inspeksi : safe(row.hasil_cek);

            let badgeCls = 'badge-waiting';
            const cek = String(finalHasilCek).toLowerCase();

            if (cek.includes('sesuai') && !cek.includes('tidak sesuai')) {
                badgeCls = 'badge-done';
            } else if (cek.includes('tidak sesuai')) {
                badgeCls = 'badge-danger';
            } else if (cek.includes('tidak perlu dicek')) {
                badgeCls = 'badge-waiting';
            } else if (cek.includes('menunggu inspeksi')) {
                finalHasilCek = 'Menunggu';
                badgeCls = 'badge-waiting';
            } else if (cek.includes('合格') || cek.includes('lulus') || cek.includes('normal')) {
                badgeCls = 'badge-done';
            } else if (cek !== '-' && cek !== 'null' && cek !== '') {
                badgeCls = 'badge-danger';
            }

            let fotoHtml = '<span style="color:var(--text-muted);font-size:12px">-</span>';
            if (row.foto_inspeksi) {
                let parsedUrls = [];
                try {
                    const parsed = JSON.parse(row.foto_inspeksi);
                    parsedUrls = Array.isArray(parsed) ? parsed : [row.foto_inspeksi];
                } catch {
                    parsedUrls = [row.foto_inspeksi];
                }
                const validUrls = parsedUrls.filter(u => typeof u === 'string' && /^https?:\/\//i.test(u));
                if (validUrls.length > 0) {
                    const encodedUrls = escapeHtml(encodeURIComponent(JSON.stringify(validUrls)).replace(/'/g, '%27'));
                    const imgsHtml = validUrls.map((url, i) =>
                        `<img src="${escapeHtml(url)}" loading="lazy" decoding="async" data-preview-urls="${encodedUrls}" data-preview-idx="${i}" class="preview-thumb g6-thumb-img" alt="Foto inspeksi">`
                    ).join('');
                    fotoHtml = `<div class="g6-thumb-grid">${imgsHtml}</div>`;
                }
            }

            let tglInspeksi = '-';
            if (row.tanggal_inspeksi) {
                const parsedDate = parseLocalDate(row.tanggal_inspeksi);
                if (parsedDate) {
                    tglInspeksi = parsedDate.toLocaleString('id-ID', {
                        day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
                    });
                }
            }
            if (finalHasilCek === 'Tidak Perlu Dicek') {
                tglInspeksi = 'Tidak Perlu Dicek';
            }

            let pemeriksaStr = '-';
            if (row.status_inspeksi !== 'Menunggu Inspeksi') {
                if (row.nama_staf && row.id_staf) pemeriksaStr = `${row.nama_staf} - ${row.id_staf}`;
                else if (row.nama_staf) pemeriksaStr = row.nama_staf;
                else if (row.pelapor) pemeriksaStr = row.pelapor;
            }

            return `
                <tr>
                    <td style="text-align:center;font-weight:600;color:var(--text-muted)">${index + 1}</td>
                    <td style="font-weight:600;color:var(--text);white-space:normal">${escapeHtml(safe(row.nama_material))}</td>
                    <td style="text-align:center;font-weight:700;white-space:nowrap">${escapeHtml(safe(row.jumlah_data))} ${escapeHtml(row.satuan || '')}</td>
                    <td style="text-align:center;font-size:12px;color:var(--text-muted);white-space:nowrap">${escapeHtml(tglInspeksi)}</td>
                    <td style="text-align:center"><span class="badge-status ${badgeCls}">${escapeHtml(finalHasilCek)}</span></td>
                    <td style="text-align:center;font-size:12px;color:var(--primary);font-weight:500;white-space:nowrap">${escapeHtml(pemeriksaStr)}</td>
                    <td style="text-align:center">${fotoHtml}</td>
                </tr>`;
        });

        tableBody.innerHTML = rowsHtml.join('');
        tableBody.querySelectorAll('.preview-thumb').forEach(img => {
            img.addEventListener('click', () => {
                window.openImagePreview(img.dataset.previewUrls, Number(img.dataset.previewIdx));
            });
        });
    } catch (err) {
        alert('Error during table render: ' + err.message);
    }
}

async function exportShipToExcel(namaFile, shipData, buttonElement = null, { compact = false } = {}) {
    const btn = buttonElement || document.getElementById('btn-export-ship-excel');
    const originalText = btn ? btn.innerHTML : '';

    try {
        if (btn) {
            btn.innerHTML = compact
                ? `<span class="material-symbols-outlined animate-spin" style="font-size:17px">sync</span>`
                : `<span class="material-symbols-outlined animate-spin" style="font-size:16px">sync</span> Memproses Excel...`;
            btn.disabled = true;
        }

        await exportShipWorkbook(namaFile, shipData);
    } finally {
        if (btn) {
            btn.innerHTML = originalText;
            btn.disabled = false;
        }
    }
}

async function exportToExcel(containerId, containerData, buttonElement = null, namaFile = currentFile, { compact = false } = {}) {
    const btn = buttonElement || document.getElementById('btn-export-excel');
    const originalText = btn ? btn.innerHTML : '';

    try {
        if (btn) {
            btn.innerHTML = compact
                ? `<span class="material-symbols-outlined animate-spin" style="font-size:17px">sync</span>`
                : `<span class="material-symbols-outlined animate-spin" style="font-size:16px">sync</span> Memproses Excel...`;
            btn.disabled = true;
        }

        await exportContainerWorkbook(namaFile, containerId, containerData);
    } catch (error) {
        alert('Terjadi kesalahan saat memproses excel: ' + error.message);
    } finally {
        if (btn) {
            btn.innerHTML = originalText;
            btn.disabled = false;
        }
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initKelolaKapal);
} else {
    initKelolaKapal();
}

document.addEventListener('app:pageLoaded', () => {
    if (window.location.pathname.endsWith('kelola_kapal.html')) {
        currentFile = null;
        currentCleanFileName = null;
        currentContainer = null;
        initKelolaKapal();
    }
});

let currentPreviewUrls = [];
let currentPreviewIndex = 0;

function updatePreviewUI() {
    const img = document.getElementById('preview-image');
    const counter = document.getElementById('image-counter');
    const btnPrev = document.getElementById('btn-prev-image');
    const btnNext = document.getElementById('btn-next-image');
    if (!img) return;
    img.src = currentPreviewUrls[currentPreviewIndex];

    if (currentPreviewUrls.length > 1) {
        counter.textContent = `${currentPreviewIndex + 1} / ${currentPreviewUrls.length}`;
        counter.classList.remove('hidden');
        btnPrev.classList.remove('hidden');
        btnNext.classList.remove('hidden');
    } else {
        counter.classList.add('hidden');
        btnPrev.classList.add('hidden');
        btnNext.classList.add('hidden');
    }
}

function injectImagePreviewModal() {
    if (!document.getElementById('image-preview-modal')) {
        const modalHTML = `
<div id="image-preview-modal" onclick="if(event.target.id === 'image-preview-modal') window.closeImagePreview()" class="hidden" style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;z-index:999999;background:rgba(0,0,0,0.9);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);cursor:pointer">
    <button type="button" onclick="window.closeImagePreview()" style="position:fixed;z-index:9999999;top:24px;left:24px;width:36px;height:36px;border-radius:999px;background:#ff5f56;border:none;color:#000;cursor:pointer;display:flex;align-items:center;justify-content:center" title="Tutup">
        <span class="material-symbols-outlined" style="font-size:18px">close</span>
    </button>
    <button type="button" id="btn-prev-image" onclick="window.prevImagePreview()" class="hidden" style="position:fixed;z-index:9999999;top:50%;left:24px;transform:translateY(-50%);background:rgba(255,255,255,0.12);width:48px;height:48px;border-radius:999px;border:1px solid rgba(255,255,255,0.2);color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center">
        <span class="material-symbols-outlined" style="font-size:30px">chevron_left</span>
    </button>
    <button type="button" id="btn-next-image" onclick="window.nextImagePreview()" class="hidden" style="position:fixed;z-index:9999999;top:50%;right:24px;transform:translateY(-50%);background:rgba(255,255,255,0.12);width:48px;height:48px;border-radius:999px;border:1px solid rgba(255,255,255,0.2);color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center">
        <span class="material-symbols-outlined" style="font-size:30px">chevron_right</span>
    </button>
    <img id="preview-image" src="" onclick="event.stopPropagation()" style="max-width:90vw;max-height:90vh;object-fit:contain;border-radius:8px;box-shadow:0 0 50px rgba(0,0,0,0.8);cursor:default" alt="Preview Foto"/>
    <div id="image-counter" class="hidden" style="position:fixed;bottom:24px;left:50%;transform:translateX(-50%);color:#fff;background:rgba(255,255,255,0.12);padding:6px 18px;border-radius:999px;font-size:13px;font-weight:600;z-index:9999999">1 / 1</div>
</div>`;
        document.body.insertAdjacentHTML('beforeend', modalHTML);
    }
}

window.openImagePreview = function(encodedUrls, index) {
    try {
        currentPreviewUrls = JSON.parse(decodeURIComponent(encodedUrls));
        currentPreviewIndex = index;
    } catch {
        currentPreviewUrls = [decodeURIComponent(encodedUrls)];
        currentPreviewIndex = 0;
    }
    injectImagePreviewModal();
    const modal = document.getElementById('image-preview-modal');
    if (modal) {
        updatePreviewUI();
        modal.classList.remove('hidden');
    }
};

window.nextImagePreview = function() {
    if (currentPreviewUrls.length > 1) {
        currentPreviewIndex = (currentPreviewIndex + 1) % currentPreviewUrls.length;
        updatePreviewUI();
    }
};

window.prevImagePreview = function() {
    if (currentPreviewUrls.length > 1) {
        currentPreviewIndex = (currentPreviewIndex - 1 + currentPreviewUrls.length) % currentPreviewUrls.length;
        updatePreviewUI();
    }
};

window.closeImagePreview = function() {
    const modal = document.getElementById('image-preview-modal');
    const img = document.getElementById('preview-image');
    if (modal && img) {
        modal.classList.add('hidden');
        img.src = '';
        currentPreviewUrls = [];
    }
};
