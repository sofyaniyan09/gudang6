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

let currentFile = null;
let currentCleanFileName = null;
let currentContainer = null;

function normalizeContainerName(value) {
    const trimmed = (value === null || value === undefined) ? '' : String(value).trim();
    return trimmed || 'Tanpa Kontainer';
}

function parsePhotoUrls(rawFoto) {
    if (!rawFoto) return [];
    let parsedUrls = [];
    try {
        const parsed = JSON.parse(rawFoto);
        parsedUrls = Array.isArray(parsed) ? parsed : [rawFoto];
    } catch {
        parsedUrls = [rawFoto];
    }
    return parsedUrls.filter(u => typeof u === 'string' && /^https?:\/\//i.test(u));
}

function sanitizeDownloadFileName(rawName, fallback = 'Data') {
    const cleaned = String(rawName || '')
        .replace(/\.xlsx?$/i, '')
        .replace(/船编辑清单/gi, '船照片登记表')
        .replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_')
        .replace(/\s+/g, '_')
        .replace(/_+/g, '_')
        .replace(/^[_\.]+|[_\.]+$/g, '');
    return cleaned || fallback;
}

function formatExportStatus(row) {
    const raw = row.status_inspeksi ? row.status_inspeksi : (row.hasil_cek || '-');
    const cekLower = String(raw).toLowerCase();

    if (cekLower.includes('menunggu inspeksi') || cekLower === '-' || cekLower === 'null' || cekLower === '') {
        return { label: '-', category: 'menunggu' };
    }
    if (cekLower.includes('tidak sesuai') || cekLower.includes('不合格')) {
        return { label: 'Tidak Sesuai\n不合格', category: 'tidak_sesuai' };
    }
    if (cekLower.includes('tidak perlu dicek') || cekLower.includes('不用检查')) {
        return { label: 'Tidak Perlu Dicek\n不用检查', category: 'tidak_perlu' };
    }
    if (cekLower.includes('sesuai') || cekLower.includes('合格') || cekLower.includes('lulus') || cekLower.includes('normal')) {
        return { label: 'Sesuai\n合格', category: 'sesuai' };
    }
    return { label: raw, category: 'lainnya' };
}

async function fetchPagedItems(applyFilter, selectColumns = '*') {
    const PAGE_SIZE = 1000;
    const { data: firstBatch, error, count } = await applyFilter(
        supabase.from('penerimaan_kapal')
            .select(selectColumns, { count: 'exact' })
            .order('id', { ascending: true })
            .range(0, PAGE_SIZE - 1)
    );
    if (error) throw error;

    let allData = firstBatch || [];
    if (count && count > PAGE_SIZE) {
        const promises = [];
        for (let from = PAGE_SIZE; from < count; from += PAGE_SIZE) {
            promises.push(
                applyFilter(
                    supabase.from('penerimaan_kapal')
                        .select(selectColumns)
                        .order('id', { ascending: true })
                        .range(from, from + PAGE_SIZE - 1)
                )
            );
        }
        const results = await Promise.all(promises);
        for (const res of results) {
            if (res.error) throw res.error;
            if (res.data) allData = allData.concat(res.data);
        }
    }

    return allData;
}

async function fetchContainerItems(namaFile, containerId, selectColumns = '*') {
    return fetchPagedItems((q) => {
        let filtered = q.eq('nama_file', namaFile);
        if (containerId === 'Tanpa Kontainer') {
            filtered = filtered.or('nomor_kontainer.is.null,nomor_kontainer.eq.,nomor_kontainer.eq. ');
        } else {
            filtered = filtered.eq('nomor_kontainer', containerId);
        }
        return filtered;
    }, selectColumns);
}

async function fetchShipItems(namaFile, selectColumns = '*') {
    const items = await fetchPagedItems(
        (q) => q.eq('nama_file', namaFile),
        selectColumns
    );

    items.sort((a, b) => {
        const ca = normalizeContainerName(a.nomor_kontainer);
        const cb = normalizeContainerName(b.nomor_kontainer);
        if (ca === cb) return 0;
        if (ca === 'Tanpa Kontainer') return 1;
        if (cb === 'Tanpa Kontainer') return -1;
        return ca.localeCompare(cb, 'id', { numeric: true });
    });

    return items;
}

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

        const containerData = await fetchContainerItems(targetFile, containerId, '*');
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

        const shipData = await fetchShipItems(namaFile, '*');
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

    const containerData = await fetchContainerItems(currentFile, containerId, '*');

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

async function fetchImageBuffersWithConcurrency(tasks, concurrency = 6) {
    const results = new Array(tasks.length).fill(null);
    let nextIndex = 0;

    async function worker() {
        while (nextIndex < tasks.length) {
            const currentIdx = nextIndex++;
            const task = tasks[currentIdx];
            try {
                const response = await fetch(task.url);
                if (!response.ok) continue;
                const arrayBuffer = await response.arrayBuffer();
                const contentType = (response.headers.get('content-type') || '').toLowerCase();
                const extension = (contentType.includes('image/png') || /\.png($|\?)/i.test(task.url))
                    ? 'png'
                    : ((contentType.includes('image/gif') || /\.gif($|\?)/i.test(task.url)) ? 'gif' : 'jpeg');
                results[currentIdx] = { ...task, arrayBuffer, extension };
            } catch {}
        }
    }

    const workerCount = Math.min(concurrency, tasks.length);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
    return results.filter(Boolean);
}

async function buildInspectionWorksheet(workbook, sheetName, titleText, items) {
    const sheet = workbook.addWorksheet(sheetName);

    let maxPhotos = 0;
    const parsedPhotosList = [];
    for (const row of items) {
        const urls = parsePhotoUrls(row.foto_inspeksi);
        parsedPhotosList.push(urls);
        if (urls.length > maxPhotos) maxPhotos = urls.length;
    }
    if (maxPhotos === 0) maxPhotos = 1;

    const columns = [
        { header: 'No.\n序号', key: 'no', width: 8 },
        { header: 'Nomor kontainer\n集装箱号', key: 'nomor_kontainer', width: 20 },
        { header: 'PT\n公司', key: 'pt', width: 15 },
        { header: 'Pelapor dan departemen pelapor\n申报部门及申报人', key: 'pelapor', width: 25 },
        { header: 'Nomor kontrak\n合同号', key: 'nomor_kontrak', width: 20 },
        { header: 'Nomor pembelian\n订单号', key: 'nomor_pembelian', width: 20 },
        { header: 'Nama material\n物资名称', key: 'nama_material', width: 45 },
        { header: 'Satuan\n单位', key: 'satuan', width: 12 },
        { header: 'Jumlah data\n账面数量', key: 'jumlah_data', width: 15 },
        { header: 'Satuan kemasan\n包装方式', key: 'satuan_kemasan', width: 15 },
        { header: 'Jumlah kemasan\n包装件数', key: 'jumlah_kemasan', width: 15 },
        { header: 'Penanggung jawab\n负责人', key: 'penanggung_jawab', width: 18 },
        { header: 'tampilan luar apakah kondisi normal?\n外观是否正常', key: 'tampilan_luar', width: 20 },
        { header: 'Tes kualitas apakah sesuai\n检验是否合格', key: 'tes_kualitas', width: 20 },
        { header: 'KET\n备注', key: 'keterangan', width: 25 },
        { header: 'tanggal cek barang\n验收日期', key: 'tanggal_cek', width: 20 },
        { header: 'hasil cek barang\n验收情况', key: 'hasil_cek', width: 20 }
    ];

    for (let i = 1; i <= maxPhotos; i++) {
        columns.push({ header: `Foto Barang Yang Dicek ${i}\n验收照片 ${i}`, key: `foto_${i}`, width: 15 });
    }
    sheet.columns = columns;

    sheet.getRow(1).font = { bold: true };
    sheet.getRow(1).alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    sheet.getRow(1).height = 40;

    sheet.spliceRows(1, 0, []);
    sheet.mergeCells(1, 1, 1, 17 + maxPhotos);
    const titleCell = sheet.getCell('A1');
    titleCell.value = titleText;
    titleCell.font = { bold: true, size: 14 };
    titleCell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    sheet.getRow(1).height = 50;

    sheet.getRow(2).font = { bold: true };
    sheet.getRow(2).alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    sheet.getRow(2).height = 65;

    sheet.getRow(2).eachCell({ includeEmpty: false }, (cell) => {
        cell.border = {
            top: { style: 'medium' },
            left: { style: 'medium' },
            bottom: { style: 'medium' },
            right: { style: 'medium' }
        };
        cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FFC9E0F8' }
        };
    });

    const imageTasks = [];
    for (let i = 0; i < items.length; i++) {
        const row = items[i];
        const { label: hasilCek } = formatExportStatus(row);

        let tglInspeksi = '-';
        if (row.tanggal_inspeksi) {
            const d = parseLocalDate(row.tanggal_inspeksi);
            if (d) tglInspeksi = d.toLocaleString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' });
        }

        const excelRow = sheet.addRow({
            no: i + 1,
            nomor_kontainer: row.nomor_kontainer || '-',
            pt: row.pt || '-',
            pelapor: row.pelapor || '-',
            nomor_kontrak: row.nomor_kontrak || '-',
            nomor_pembelian: row.nomor_pembelian || '-',
            nama_material: row.nama_material || '-',
            satuan: row.satuan || '-',
            jumlah_data: row.jumlah_data || '-',
            satuan_kemasan: row.satuan_kemasan || '-',
            jumlah_kemasan: row.jumlah_kemasan || '-',
            penanggung_jawab: row.penanggung_jawab || '-',
            tampilan_luar: hasilCek,
            tes_kualitas: hasilCek,
            keterangan: row.keterangan || '-',
            tanggal_cek: tglInspeksi,
            hasil_cek: hasilCek
        });

        for (let c = 1; c <= 17 + maxPhotos; c++) {
            const cell = excelRow.getCell(c);
            cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
            cell.border = {
                top: { style: 'medium' },
                left: { style: 'medium' },
                bottom: { style: 'medium' },
                right: { style: 'medium' }
            };
        }

        const photoUrls = parsedPhotosList[i];
        if (photoUrls.length > 0) {
            excelRow.height = 70;
            for (let j = 0; j < photoUrls.length; j++) {
                imageTasks.push({ url: photoUrls[j], col: 17 + j, rowNumber: excelRow.number });
            }
        }
    }

    if (imageTasks.length > 0) {
        const downloadedImages = await fetchImageBuffersWithConcurrency(imageTasks, 6);
        for (const img of downloadedImages) {
            const imageId = workbook.addImage({ buffer: img.arrayBuffer, extension: img.extension });
            sheet.addImage(imageId, {
                tl: { col: img.col + 0.05, row: img.rowNumber - 1 + 0.05 },
                ext: { width: 85, height: 85 },
                editAs: 'oneCell'
            });
        }
    }
}

function buildShipSummaryWorksheet(workbook, cleanFileName, items) {
    const sheet = workbook.addWorksheet('Ringkasan Kontainer');
    const summaryMap = new Map();

    for (const row of items) {
        const containerId = normalizeContainerName(row.nomor_kontainer);
        if (!summaryMap.has(containerId)) {
            summaryMap.set(containerId, {
                containerId,
                total: 0,
                inspected: 0,
                sesuai: 0,
                tidakSesuai: 0,
                tidakPerlu: 0,
                menunggu: 0,
                latestDate: null
            });
        }
        const entry = summaryMap.get(containerId);
        entry.total++;

        const { category } = formatExportStatus(row);
        if (category === 'sesuai') {
            entry.sesuai++;
            entry.inspected++;
        } else if (category === 'tidak_sesuai') {
            entry.tidakSesuai++;
            entry.inspected++;
        } else if (category === 'tidak_perlu') {
            entry.tidakPerlu++;
            entry.inspected++;
        } else if (category === 'lainnya') {
            entry.inspected++;
        } else {
            entry.menunggu++;
        }

        if (row.tanggal_inspeksi) {
            const d = parseLocalDate(row.tanggal_inspeksi);
            if (d && (!entry.latestDate || d > entry.latestDate)) {
                entry.latestDate = d;
            }
        }
    }

    const entries = Array.from(summaryMap.values()).sort((a, b) => {
        if (a.containerId === 'Tanpa Kontainer') return 1;
        if (b.containerId === 'Tanpa Kontainer') return -1;
        return a.containerId.localeCompare(b.containerId, 'id', { numeric: true });
    });

    sheet.columns = [
        { header: 'No.', key: 'no', width: 8 },
        { header: 'Nomor Kontainer', key: 'containerId', width: 22 },
        { header: 'Total Item', key: 'total', width: 14 },
        { header: 'Sudah Diinspeksi', key: 'inspected', width: 18 },
        { header: 'Sesuai', key: 'sesuai', width: 12 },
        { header: 'Tidak Sesuai', key: 'tidakSesuai', width: 14 },
        { header: 'Tidak Perlu Dicek', key: 'tidakPerlu', width: 18 },
        { header: 'Menunggu', key: 'menunggu', width: 12 },
        { header: 'Progres (%)', key: 'progress', width: 14 },
        { header: 'Update Terakhir', key: 'latestDate', width: 20 }
    ];

    sheet.spliceRows(1, 0, []);
    sheet.mergeCells(1, 1, 1, 10);
    const titleCell = sheet.getCell('A1');
    titleCell.value = `Ringkasan Kontainer\n${cleanFileName}`;
    titleCell.font = { bold: true, size: 14 };
    titleCell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    sheet.getRow(1).height = 46;

    const headerRow = sheet.getRow(2);
    headerRow.font = { bold: true };
    headerRow.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    headerRow.height = 36;
    headerRow.eachCell({ includeEmpty: false }, (cell) => {
        cell.border = { top: { style: 'medium' }, left: { style: 'medium' }, bottom: { style: 'medium' }, right: { style: 'medium' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC9E0F8' } };
    });

    const totals = { total: 0, inspected: 0, sesuai: 0, tidakSesuai: 0, tidakPerlu: 0, menunggu: 0 };
    entries.forEach((entry, idx) => {
        totals.total += entry.total;
        totals.inspected += entry.inspected;
        totals.sesuai += entry.sesuai;
        totals.tidakSesuai += entry.tidakSesuai;
        totals.tidakPerlu += entry.tidakPerlu;
        totals.menunggu += entry.menunggu;

        const pct = entry.total > 0 ? Math.round((entry.inspected / entry.total) * 100) : 0;
        const dateStr = entry.latestDate
            ? entry.latestDate.toLocaleString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
            : '-';

        const row = sheet.addRow({
            no: idx + 1,
            containerId: entry.containerId,
            total: entry.total,
            inspected: entry.inspected,
            sesuai: entry.sesuai,
            tidakSesuai: entry.tidakSesuai,
            tidakPerlu: entry.tidakPerlu,
            menunggu: entry.menunggu,
            progress: `${pct}%`,
            latestDate: dateStr
        });

        for (let c = 1; c <= 10; c++) {
            const cell = row.getCell(c);
            cell.alignment = { vertical: 'middle', horizontal: c === 2 ? 'left' : 'center', wrapText: true };
            cell.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
        }
    });

    const totalPct = totals.total > 0 ? Math.round((totals.inspected / totals.total) * 100) : 0;
    const totalRow = sheet.addRow({
        no: '',
        containerId: `TOTAL (${entries.length} Kontainer)`,
        total: totals.total,
        inspected: totals.inspected,
        sesuai: totals.sesuai,
        tidakSesuai: totals.tidakSesuai,
        tidakPerlu: totals.tidakPerlu,
        menunggu: totals.menunggu,
        progress: `${totalPct}%`,
        latestDate: '-'
    });
    totalRow.font = { bold: true };
    for (let c = 1; c <= 10; c++) {
        const cell = totalRow.getCell(c);
        cell.alignment = { vertical: 'middle', horizontal: c === 2 ? 'left' : 'center', wrapText: true };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8F4FD' } };
        cell.border = { top: { style: 'medium' }, left: { style: 'thin' }, bottom: { style: 'medium' }, right: { style: 'thin' } };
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

        const [{ default: ExcelJSMod }, { saveAs }] = await Promise.all([
            import('exceljs'),
            import('file-saver')
        ]);
        const ExcelJS = ExcelJSMod || window.ExcelJS;

        const workbook = new ExcelJS.Workbook();
        const cleanFileName = String(namaFile || 'Kapal')
            .replace(/\.xlsx?$/i, '')
            .replace(/船编辑清单/gi, '船照片登记表');
        const containerCount = new Set(shipData.map(row => normalizeContainerName(row.nomor_kontainer))).size;
        const titleText = `${cleanFileName}\nSemua Kontainer (${containerCount} Kontainer - ${shipData.length} Item)`;

        await buildInspectionWorksheet(workbook, 'Data Kapal', titleText, shipData);
        buildShipSummaryWorksheet(workbook, cleanFileName, shipData);

        const buffer = await workbook.xlsx.writeBuffer();
        const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        const safeShipName = sanitizeDownloadFileName(namaFile, 'Kapal');
        saveAs(blob, `Laporan_Kapal_${safeShipName}.xlsx`);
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

        const [{ default: ExcelJSMod }, { saveAs }] = await Promise.all([
            import('exceljs'),
            import('file-saver')
        ]);
        const ExcelJS = ExcelJSMod || window.ExcelJS;

        const workbook = new ExcelJS.Workbook();
        const cleanFileName = String(namaFile || 'Kapal')
            .replace(/\.xlsx?$/i, '')
            .replace(/船编辑清单/gi, '船照片登记表');
        await buildInspectionWorksheet(workbook, 'Detail Kontainer', `${cleanFileName}\n${containerId}`, containerData);

        const buffer = await workbook.xlsx.writeBuffer();
        const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        const safeContainerId = containerId.replace(/[^a-z0-9]/gi, '_');
        saveAs(blob, `Laporan_Kontainer_${safeContainerId}.xlsx`);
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
