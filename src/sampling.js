import { supabase } from './supabaseClient.js';
import { escapeHtml, getSamplingStandard } from './utils.js';

window.getSamplingStandard = getSamplingStandard;

function initSamplingPage() {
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

        if (items.length === 0) {
            window.currentItemsData = [];
            headerCount.textContent = '0 Barang Perlu Sampling';
            tbody.innerHTML = `<tr>
                <td colspan="10" class="py-12 text-center text-on-surface-variant">
                    <span class="material-symbols-outlined text-[48px] mb-2 opacity-50">science</span>
                    <p>Tidak ada barang yang menunggu sampling.</p>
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

            let rusakStr = '-';
            let rawRusak = 0;
            let hasResult = false;
            let cleanKet = item.keterangan || '';
            if (cleanKet.includes('HASIL SAMPLING:')) {
                const m = cleanKet.match(/HASIL SAMPLING:\s*(\d+)/);
                if (m) {
                    rawRusak = parseInt(m[1], 10);
                    rusakStr = `<span class="text-red-400 font-bold">${rawRusak} Rusak</span>`;
                    hasResult = true;
                }
                cleanKet = cleanKet.replace(/HASIL SAMPLING:\s*\d+/g, '').trim();
            }

            let tglStr = '-';
            if (item.tanggal_inspeksi && rusakStr !== '-') {
                const d = new Date(item.tanggal_inspeksi);
                tglStr = escapeHtml(d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })) +
                    '<br><span class="text-on-surface-variant text-[11px]">' +
                    escapeHtml(d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })) + '</span>';
            } else if (item.status_inspeksi === 'Perlu Sampling' && item.tanggal_inspeksi) {
                const d = new Date(item.tanggal_inspeksi);
                tglStr = '<span class="text-[11px] text-on-surface-variant">Diminta:<br>' +
                    escapeHtml(d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' })) + '</span>';
            }

            const safeNama = escapeHtml(item.nama_material || 'Tanpa Nama');
            const safeKet = escapeHtml(cleanKet);
            const fullNama = safeNama + (safeKet ? '<br><span class="text-on-surface-variant text-[11px]">' + safeKet + '</span>' : '');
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
                } catch (e) {
                    if (String(item.foto_inspeksi).includes('http')) firstPhoto = item.foto_inspeksi;
                }
                if (firstPhoto && /^https?:\/\//i.test(firstPhoto)) {
                    const safeUrl = escapeHtml(firstPhoto);
                    photoStr = `<a href="${safeUrl}" target="_blank" rel="noopener noreferrer"><img src="${safeUrl}" loading="lazy" decoding="async" class="w-12 h-12 object-cover rounded-md mx-auto border border-surface-variant cursor-pointer hover:scale-105 transition-transform" title="Klik untuk lihat foto"></a>`;
                }
            }

            const itemId = escapeHtml(item.id);
            return `
            <tr class="hover:bg-surface-container transition-colors group border-b border-surface-variant cursor-pointer" onclick="window.toggleSamplingItem('${itemId}', event)">
                <td class="py-3 px-4 text-center">
                    <input type="checkbox" id="sampling-checkbox-${itemId}" value="${itemId}" class="sampling-row-checkbox w-4 h-4 rounded border-surface-variant bg-[#10131B] checked:bg-[#aac7ff] cursor-pointer" onclick="event.stopPropagation(); window.toggleSamplingItem('${itemId}', event)">
                </td>
                <td class="py-3 px-4 text-center text-on-surface-variant font-medium whitespace-nowrap">${index + 1}</td>
                <td class="py-3 px-4">
                    <div class="font-bold text-primary whitespace-nowrap mb-1">${escapeHtml(combinedShipCont)}</div>
                    <div class="text-on-surface-variant text-[12px] truncate max-w-[250px]" title="${escapeHtml(supplier)}"><span class="material-symbols-outlined text-[14px] align-middle">storefront</span> ${escapeHtml(supplier)}</div>
                </td>
                <td class="py-3 px-4 font-medium whitespace-pre-wrap">${fullNama}</td>
                ${sampTotal ? `
                <td class="py-3 px-4 text-center border-l border-surface-variant align-middle" rowspan="${qtyRowspans[index]}">
                    <div class="flex flex-col items-center gap-1">
                        <div class="font-medium whitespace-nowrap mb-1">${qtyTotals[index]} ${unitText}</div>
                        <span class="text-primary font-bold bg-primary/10 px-2 py-0.5 rounded-md inline-block w-fit">
                            ${sampTotal.pct}%
                        </span>
                        <span class="text-on-surface-variant text-[11px]">${sampTotal.count} ${sampTotal.pct > 0 && unitText.toLowerCase() === 'pcs' ? 'PCS' : unitText}</span>
                    </div>
                </td>
                ` : ''}
                ${rowspans[index] > 0 ? `
                <td class="py-3 px-4 text-center border-l border-surface-variant align-middle" rowspan="${rowspans[index]}">
                    <div class="font-bold text-[#4ADE80] whitespace-nowrap">${kemasanText} ${kemasanUnit}</div>
                </td>
                ` : ''}
                <td class="py-3 px-4 text-center text-on-surface-variant">${rusakStr}</td>
                <td class="py-3 px-4 text-center">${photoStr}</td>
                <td class="py-3 px-4 text-center text-on-surface-variant leading-tight">${tglStr}</td>
                <td class="py-3 px-4 text-center">
                    ${hasResult ? `
                    <div class="flex items-center justify-center gap-2">
                        <button type="button" onclick="event.stopPropagation(); window.openEditSamplingModal('${itemId}', ${rawRusak})" class="text-[#aac7ff] hover:text-[#84a9ff] transition-colors p-1" title="Edit Sampling">
                            <span class="material-symbols-outlined text-[18px]">edit</span>
                        </button>
                        <button type="button" onclick="event.stopPropagation(); window.deleteSamplingResult('${itemId}')" class="text-red-400 hover:text-red-500 transition-colors p-1" title="Hapus Hasil">
                            <span class="material-symbols-outlined text-[18px]">delete</span>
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
        tbody.innerHTML = `<tr><td colspan="10" class="py-6 text-center text-red-400">Gagal memuat data: ${escapeHtml(err.message)}</td></tr>`;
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
    btn.innerHTML = '<span class="material-symbols-outlined animate-spin text-[16px]">sync</span> Menghapus...';
    btn.disabled = true;

    try {
        // Group updates by resulting keterangan so identical payloads execute in a single .in() batch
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
