import { supabase } from './supabaseClient.js';
import { initGentelellaShell, showToast } from './components/GentelellaShell.js';
import { escapeHtml, getSamplingStandard, debounce } from './utils.js';

window.getSamplingStandard = getSamplingStandard;

function initSamplingPage() {
    initGentelellaShell({
        pageKey: 'sampling',
        breadcrumb: ['Home', 'Daftar Sampel']
    });

    const btnRefresh = document.getElementById('btn-refresh-sampling');
    if (btnRefresh && !btnRefresh.dataset.bound) {
        btnRefresh.dataset.bound = 'true';
        btnRefresh.addEventListener('click', async () => {
            await loadSamplingData();
            showToast('Daftar sampel diperbarui', { variant: 'success' });
        });
    }

    const searchInput = document.getElementById('sampling-search-input');
    if (searchInput && !searchInput.dataset.bound) {
        searchInput.dataset.bound = 'true';
        const syncClass = () => searchInput.classList.toggle('has-value', searchInput.value.trim().length > 0);
        syncClass();

        const doFilter = debounce((kw) => {
            const tbody = document.getElementById('sampling-table-body');
            if (!tbody) return;
            tbody.querySelectorAll('tr').forEach(tr => {
                tr.style.display = tr.textContent.toLowerCase().includes(kw) ? '' : 'none';
            });
        }, 180);

        searchInput.addEventListener('input', (e) => {
            syncClass();
            doFilter(e.target.value.toLowerCase());
        });
    }

    if (document.getElementById('sampling-table-body')) {
        loadSamplingData();
    }
}

document.addEventListener('DOMContentLoaded', initSamplingPage);
document.addEventListener('app:pageLoaded', () => {
    if (window.location.pathname.endsWith('sampling.html')) {
        initSamplingPage();
    }
});
window.renderSamplingDashboard = loadSamplingData;

async function fetchSamplingRows() {
    const PAGE_SIZE = 1000;
    const selectCols = 'id, nama_file, nomor_kontainer, supplier, nama_material, keterangan, jumlah_data, satuan, jumlah_kemasan, satuan_kemasan, tanggal_inspeksi, status_inspeksi, foto_inspeksi';
    const filterOr = 'status_inspeksi.eq.Perlu Sampling,keterangan.ilike.%HASIL SAMPLING:%';

    let items = [];
    let from = 0;
    while (true) {
        const { data, error } = await supabase
            .from('penerimaan_kapal')
            .select(selectCols)
            .or(filterOr)
            .order('nama_file', { ascending: true })
            .order('nomor_kontainer', { ascending: true })
            .order('id', { ascending: true })
            .range(from, from + PAGE_SIZE - 1);

        if (error) throw error;
        if (!data || data.length === 0) break;
        items = items.concat(data);
        if (data.length < PAGE_SIZE) break;
        from += PAGE_SIZE;
    }
    return items;
}

async function loadSamplingData() {
    const tbody = document.getElementById('sampling-table-body');
    const headerCount = document.getElementById('sampling-count');
    if (!tbody || !headerCount) return;

    window.bulkSamplingSelected = new Set();
    window.updateBulkSamplingUI();

    try {
        const items = await fetchSamplingRows();

        const statTotal = document.getElementById('stat-sampling-total');
        const statDone = document.getElementById('stat-sampling-done');
        const statPending = document.getElementById('stat-sampling-pending');

        let doneCount = 0;
        items.forEach(item => {
            if ((item.keterangan || '').includes('HASIL SAMPLING:')) doneCount++;
        });
        const pendingCount = items.length - doneCount;

        if (statTotal) statTotal.textContent = items.length;
        if (statDone) statDone.textContent = doneCount;
        if (statPending) statPending.textContent = pendingCount;

        if (items.length === 0) {
            window.currentItemsData = [];
            headerCount.textContent = '0 Barang Perlu Sampling';
            tbody.innerHTML = `<tr>
                <td colspan="10" style="padding:40px;text-align:center;color:var(--text-muted)">
                    <span class="material-symbols-outlined" style="font-size:40px;opacity:0.5;display:block;margin-bottom:8px">science</span>
                    <div>Tidak ada barang yang menunggu sampling.</div>
                </td>
            </tr>`;
            return;
        }

        window.currentItemsData = items;
        headerCount.textContent = `${items.length} Barang Perlu Sampling`;

        const rowspans = new Array(items.length).fill(1);
        for (let i = 0; i < items.length; i++) {
            if (rowspans[i] === 0) continue;
            const currentKemasanKey = `${items[i].jumlah_kemasan || ''}-${items[i].satuan_kemasan || ''}-${items[i].nomor_kontainer || ''}`;
            let span = 1;
            if (currentKemasanKey !== '--' && items[i].jumlah_kemasan) {
                for (let j = i + 1; j < items.length; j++) {
                    const nextKemasanKey = `${items[j].jumlah_kemasan || ''}-${items[j].satuan_kemasan || ''}-${items[j].nomor_kontainer || ''}`;
                    if (currentKemasanKey === nextKemasanKey) {
                        span++;
                        rowspans[j] = 0;
                    } else {
                        break;
                    }
                }
            }
            rowspans[i] = span;
        }

        const qtyRowspans = new Array(items.length).fill(1);
        const qtyTotals = new Array(items.length).fill(0);

        for (let i = 0; i < items.length; i++) {
            if (qtyRowspans[i] === 0) continue;
            const currentMaterial = items[i].nama_material ? items[i].nama_material.trim().toLowerCase() : '';
            let span = 1;
            let totalQty = parseFloat(items[i].jumlah_data) || 0;

            if (currentMaterial) {
                for (let j = i + 1; j < items.length; j++) {
                    const nextMaterial = items[j].nama_material ? items[j].nama_material.trim().toLowerCase() : '';
                    if (currentMaterial === nextMaterial) {
                        span++;
                        totalQty += parseFloat(items[j].jumlah_data) || 0;
                        qtyRowspans[j] = 0;
                    } else {
                        break;
                    }
                }
            }
            qtyRowspans[i] = span;
            qtyTotals[i] = totalQty;
        }

        const htmlChunks = items.map((item, index) => {
            let shipNum = '';
            if (item.nama_file) {
                const match = item.nama_file.match(/\d+/);
                if (match) shipNum = match[0];
            }
            const cont = item.nomor_kontainer || 'Tanpa Kontainer';
            const combinedShipCont = shipNum ? `V${shipNum} (${cont})` : cont;
            const supplier = item.supplier || '-';

            let rusakStr = '<span class="badge-status badge-waiting">Menunggu</span>';
            let rawRusak = 0;
            let hasResult = false;
            let cleanKet = item.keterangan || '';
            if (cleanKet.includes('HASIL SAMPLING:')) {
                const m = cleanKet.match(/HASIL SAMPLING:\s*(\d+)/);
                if (m) {
                    rawRusak = parseInt(m[1], 10);
                    rusakStr = rawRusak > 0
                        ? `<span class="badge-status badge-danger">${rawRusak} Rusak</span>`
                        : `<span class="badge-status badge-done">0 Rusak (Sesuai)</span>`;
                    hasResult = true;
                }
                cleanKet = cleanKet.replace(/HASIL SAMPLING:\s*\d+/g, '').trim();
            }

            let tglStr = '-';
            if (item.tanggal_inspeksi && hasResult) {
                const d = new Date(item.tanggal_inspeksi);
                tglStr = `<div>${escapeHtml(d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }))}</div><div style="font-size:11px;color:var(--text-muted)">${escapeHtml(d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }))}</div>`;
            } else if (item.status_inspeksi === 'Perlu Sampling' && item.tanggal_inspeksi) {
                const d = new Date(item.tanggal_inspeksi);
                tglStr = `<div style="font-size:11px;color:var(--text-muted)">Diminta:<br>${escapeHtml(d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' }))}</div>`;
            }

            const safeNama = escapeHtml(item.nama_material || 'Tanpa Nama');
            const safeKet = escapeHtml(cleanKet);
            const fullNama = `<div style="font-weight:600;color:var(--text)">${safeNama}</div>${safeKet ? `<div style="font-size:11.5px;color:var(--text-muted);margin-top:2px">${safeKet}</div>` : ''}`;
            const unitText = escapeHtml(item.satuan) || 'PCS';
            const kemasanText = escapeHtml(item.jumlah_kemasan) || '-';
            const kemasanUnit = escapeHtml(item.satuan_kemasan) || '';

            const sampTotal = qtyRowspans[index] > 0
                ? getSamplingStandard(item.nama_material, qtyTotals[index])
                : null;

            let photoStr = '-';
            if (item.foto_inspeksi) {
                let firstPhoto = null;
                try {
                    const photos = JSON.parse(item.foto_inspeksi);
                    if (Array.isArray(photos) && photos.length > 0) firstPhoto = photos[0];
                } catch {
                    if (String(item.foto_inspeksi).includes('http')) firstPhoto = item.foto_inspeksi;
                }
                if (firstPhoto && /^https?:\/\//i.test(firstPhoto)) {
                    const safeUrl = escapeHtml(firstPhoto);
                    photoStr = `<a href="${safeUrl}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()"><img src="${safeUrl}" loading="lazy" decoding="async" class="g6-thumb-img" title="Klik untuk lihat foto" alt="Foto sampel"/></a>`;
                }
            }

            const itemId = escapeHtml(item.id);
            return `
            <tr class="clickable-row" onclick="window.toggleSamplingItem('${itemId}', event)">
                <td style="text-align:center">
                    <input type="checkbox" id="sampling-checkbox-${itemId}" value="${itemId}" class="sampling-row-checkbox" onclick="event.stopPropagation(); window.toggleSamplingItem('${itemId}', event)" aria-label="Pilih baris"/>
                </td>
                <td style="text-align:center;color:var(--text-muted);font-weight:500">${index + 1}</td>
                <td>
                    <div class="cell-mono" style="font-weight:700;color:var(--primary);margin-bottom:2px">${escapeHtml(combinedShipCont)}</div>
                    <div style="font-size:12px;color:var(--text-muted);max-width:240px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${escapeHtml(supplier)}">${escapeHtml(supplier)}</div>
                </td>
                <td style="white-space:normal">${fullNama}</td>
                ${sampTotal ? `
                <td style="text-align:center;border-left:1px solid var(--border-color-light)" rowspan="${qtyRowspans[index]}">
                    <div style="display:flex;flex-direction:column;align-items:center;gap:4px">
                        <div style="font-weight:600;white-space:nowrap">${qtyTotals[index]} ${unitText}</div>
                        <span class="badge badge-teal">${sampTotal.pct}%</span>
                        <span style="font-size:11px;color:var(--text-muted)">${sampTotal.count} ${sampTotal.pct > 0 && unitText.toLowerCase() === 'pcs' ? 'PCS' : unitText}</span>
                    </div>
                </td>` : ''}
                ${rowspans[index] > 0 ? `
                <td style="text-align:center;border-left:1px solid var(--border-color-light)" rowspan="${rowspans[index]}">
                    <span style="font-weight:700;color:var(--green);white-space:nowrap">${kemasanText} ${kemasanUnit}</span>
                </td>` : ''}
                <td style="text-align:center">${rusakStr}</td>
                <td style="text-align:center">${photoStr}</td>
                <td style="text-align:center">${tglStr}</td>
                <td style="text-align:center">
                    ${hasResult ? `
                    <div style="display:flex;align-items:center;justify-content:center;gap:4px">
                        <button type="button" onclick="event.stopPropagation(); window.openEditSamplingModal('${itemId}', ${rawRusak})" class="btn btn-outline btn-sm" style="padding:4px 7px" title="Edit Sampling">
                            <span class="material-symbols-outlined" style="font-size:16px">edit</span>
                        </button>
                        <button type="button" onclick="event.stopPropagation(); window.deleteSamplingResult('${itemId}')" class="btn btn-outline btn-sm" style="padding:4px 7px;color:var(--red);border-color:rgba(214,57,57,0.3)" title="Hapus Hasil">
                            <span class="material-symbols-outlined" style="font-size:16px">delete</span>
                        </button>
                    </div>
                    ` : '-'}
                </td>
            </tr>`;
        });

        tbody.innerHTML = htmlChunks.join('');
        window.updateBulkSamplingUI();
    } catch (err) {
        console.error(err);
        tbody.innerHTML = `<tr><td colspan="10" style="padding:28px;text-align:center;color:var(--red)">Gagal memuat data: ${escapeHtml(err.message)}</td></tr>`;
    }
}

window.openEditSamplingModal = function (id, currentRusak) {
    window.currentEditSamplingId = id;
    document.getElementById('edit-sampling-rusak').value = currentRusak;
    document.getElementById('modal-edit-sampling').classList.remove('hidden');

    document.getElementById('btn-save-edit-sampling').onclick = async function () {
        const val = document.getElementById('edit-sampling-rusak').value;
        if (val === '') return;

        const rusakInt = parseInt(val, 10);
        const item = window.currentItemsData.find(r => String(r.id) === String(id));
        if (!item) return;

        const btn = document.getElementById('btn-save-edit-sampling');
        const origText = btn.innerHTML;
        btn.innerHTML = 'Menyimpan...';
        btn.disabled = true;

        try {
            let cleanKet = item.keterangan || '';
            cleanKet = cleanKet.replace(/HASIL SAMPLING:\s*\d+/g, '').trim();
            const newKet = `HASIL SAMPLING: ${rusakInt}` + (cleanKet ? `\n${cleanKet}` : '');
            const newStatus = rusakInt > 0 ? 'Tidak Sesuai' : 'Sesuai';

            const { error } = await supabase.from('penerimaan_kapal')
                .update({ keterangan: newKet, status_inspeksi: newStatus })
                .eq('id', item.id);

            if (error) throw error;

            window.closeEditSamplingModal();
            showToast('Hasil sampling berhasil disimpan', { variant: 'success' });
            loadSamplingData();
        } catch (e) {
            console.error(e);
            alert('Gagal mengedit hasil sampling: ' + e.message);
        } finally {
            btn.innerHTML = origText;
            btn.disabled = false;
        }
    };
};

window.closeEditSamplingModal = function () {
    window.currentEditSamplingId = null;
    document.getElementById('modal-edit-sampling').classList.add('hidden');
};

window.deleteSamplingResult = async function (id) {
    if (!confirm('Keluarkan barang ini dari halaman sampling? Data barang tetap aman di Data Inventory.')) return;

    const item = window.currentItemsData.find(r => String(r.id) === String(id));
    if (!item) return;

    try {
        let cleanKet = item.keterangan || '';
        cleanKet = cleanKet.replace(/HASIL SAMPLING:\s*\d+/g, '').trim();

        const { error } = await supabase.from('penerimaan_kapal')
            .update({
                keterangan: cleanKet,
                status_inspeksi: null,
                foto_inspeksi: null,
                tanggal_inspeksi: null
            })
            .eq('id', item.id);

        if (error) throw error;

        showToast('Barang dikeluarkan dari daftar sampling', { variant: 'success' });
        loadSamplingData();
    } catch (e) {
        console.error(e);
        alert('Gagal menghapus barang: ' + e.message);
    }
};

window.toggleSamplingItem = function (id, event) {
    const cb = document.getElementById(`sampling-checkbox-${id}`);
    if (!cb) return;
    if (event && event.target.tagName !== 'INPUT') {
        cb.checked = !cb.checked;
    }
    if (cb.checked) {
        window.bulkSamplingSelected.add(String(id));
    } else {
        window.bulkSamplingSelected.delete(String(id));
    }
    window.updateBulkSamplingUI();
};

window.toggleAllSampling = function (cb) {
    const checkboxes = document.querySelectorAll('.sampling-row-checkbox');
    checkboxes.forEach(c => {
        c.checked = cb.checked;
        if (cb.checked) {
            window.bulkSamplingSelected.add(String(c.value));
        } else {
            window.bulkSamplingSelected.delete(String(c.value));
        }
    });
    window.updateBulkSamplingUI();
};

window.updateBulkSamplingUI = function () {
    const btn = document.getElementById('btn-bulk-delete');
    const countSpan = document.getElementById('bulk-delete-count');
    const allCb = document.getElementById('checkbox-all-sampling');

    if (btn && countSpan) {
        if (window.bulkSamplingSelected.size > 0) {
            countSpan.textContent = window.bulkSamplingSelected.size;
            btn.classList.remove('hidden');
        } else {
            btn.classList.add('hidden');
        }
    }

    if (allCb) {
        const checkboxes = document.querySelectorAll('.sampling-row-checkbox');
        allCb.checked = checkboxes.length > 0 && window.bulkSamplingSelected.size === checkboxes.length;
    }
};

window.bulkDeleteSampling = async function () {
    if (!window.bulkSamplingSelected || window.bulkSamplingSelected.size === 0) return;
    if (!confirm(`Keluarkan ${window.bulkSamplingSelected.size} barang terpilih dari halaman sampling? Data barang tetap aman di Data Inventory.`)) return;

    const btn = document.getElementById('btn-bulk-delete');
    const origHtml = btn.innerHTML;
    btn.innerHTML = '<span class="material-symbols-outlined animate-spin" style="font-size:15px">sync</span> Menghapus...';
    btn.disabled = true;

    try {
        const groups = new Map();
        for (const id of window.bulkSamplingSelected) {
            const item = window.currentItemsData.find(r => String(r.id) === String(id));
            if (!item) continue;

            const cleanKet = (item.keterangan || '').replace(/HASIL SAMPLING:\s*\d+/g, '').trim();
            if (!groups.has(cleanKet)) groups.set(cleanKet, []);
            groups.get(cleanKet).push(item.id);
        }

        const promises = [];
        for (const [cleanKet, ids] of groups.entries()) {
            promises.push(
                supabase.from('penerimaan_kapal')
                    .update({
                        keterangan: cleanKet,
                        status_inspeksi: null,
                        foto_inspeksi: null,
                        tanggal_inspeksi: null
                    })
                    .in('id', ids)
            );
        }

        const results = await Promise.all(promises);
        for (const res of results) {
            if (res.error) throw res.error;
        }

        window.bulkSamplingSelected.clear();
        showToast('Item terpilih dikeluarkan dari sampling', { variant: 'success' });
        loadSamplingData();
    } catch (e) {
        console.error(e);
        alert('Gagal menghapus barang masal: ' + e.message);
    } finally {
        if (btn) {
            btn.innerHTML = origHtml;
            btn.disabled = false;
        }
    }
};
