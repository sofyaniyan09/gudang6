import { parseLocalDate } from './utils.js';

export function normalizeContainerName(value) {
    const trimmed = (value === null || value === undefined) ? '' : String(value).trim();
    return trimmed || 'Tanpa Kontainer';
}

export function parsePhotoUrls(rawFoto) {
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

export function formatDotDate(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}.${month}.${day}`;
}

export function extractShipNumber(namaFile) {
    const base = String(namaFile || '').replace(/\.xlsx?$/i, '').trim();
    if (!base) return 'Kapal';

    // Strip leading date prefix (e.g. "2026.12.18-", "2026-12-18_", "20261218-")
    const withoutDate = base.replace(/^\d{4}[.\-_\/]?\d{2}[.\-_\/]?\d{2}[.\-_\/\s]*/, '').trim();

    // When filename contains "船" (e.g. "217船编辑清单", "3M31船编辑清单", "2026.11.18-218船照片登记表"),
    // use the full ship code immediately before "船" (preserving letters+digits like 3M31, 3m30, S70).
    if (withoutDate.includes('船')) {
        const beforeChuan = withoutDate
            .split('船')[0]
            .replace(/^印尼/, '')
            .replace(/^[.\-_\/\s]+|[.\-_\/\s]+$/g, '');
        if (beforeChuan) {
            return sanitizeDownloadFileName(beforeChuan, 'Kapal');
        }
    }

    // Fallback when "船" is absent: first alphanumeric token containing a digit (e.g. "3M31", "S70", "218")
    const leadingToken = withoutDate.match(/^([A-Za-z0-9]+)/);
    if (leadingToken && /\d/.test(leadingToken[1])) return leadingToken[1];

    const anyCodeToken = withoutDate.match(/(?:^|[^A-Za-z0-9])([A-Za-z]*\d+[A-Za-z0-9]*)(?:$|[^A-Za-z0-9])/);
    if (anyCodeToken) return anyCodeToken[1];

    // Final fallback: sanitized ship name
    return sanitizeDownloadFileName(withoutDate || base, 'Kapal');
}

export function buildShipExportFileName(namaFile, date = new Date()) {
    return `${formatDotDate(date)}-${extractShipNumber(namaFile)}船照片登记表.xlsx`;
}

export function buildShipTitleText(namaFile) {
    return `Catatan Penerimaan Kapal Indonesia 印尼${extractShipNumber(namaFile)}船验收记录`;
}

export function sanitizeDownloadFileName(rawName, fallback = 'Data') {
    const cleaned = String(rawName || '')
        .replace(/\.xlsx?$/i, '')
        .replace(/船编辑清单/gi, '船照片登记表')
        .replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_')
        .replace(/\s+/g, '_')
        .replace(/_+/g, '_')
        .replace(/^[_\.]+|[_\.]+$/g, '');
    return cleaned || fallback;
}

function emptyIfMissing(value) {
    if (value === null || value === undefined) return '';
    return String(value).trim() === '' ? '' : value;
}

export function sortItemsByContainer(items) {
    return [...items].sort((a, b) => {
        const ca = normalizeContainerName(a.nomor_kontainer);
        const cb = normalizeContainerName(b.nomor_kontainer);
        if (ca === cb) return 0;
        if (ca === 'Tanpa Kontainer') return 1;
        if (cb === 'Tanpa Kontainer') return -1;
        return ca.localeCompare(cb, 'id', { numeric: true });
    });
}

export function assignContainerRowNumbers(items) {
    const ordered = sortItemsByContainer(items);
    let prevContainerKey = null;
    let itemNo = 0;
    return ordered.map((row) => {
        const containerKey = normalizeContainerName(row.nomor_kontainer);
        if (containerKey !== prevContainerKey) {
            prevContainerKey = containerKey;
            itemNo = 1;
        } else {
            itemNo++;
        }
        return { row, rowNo: itemNo };
    });
}

export function formatExportStatus(row) {
    const raw = row.status_inspeksi ? row.status_inspeksi : (row.hasil_cek || '');
    const cekLower = String(raw).trim().toLowerCase();

    if (cekLower.includes('menunggu inspeksi') || cekLower === '-' || cekLower === 'null' || cekLower === '') {
        return { label: '', category: 'menunggu' };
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

export async function fetchPagedItems(supabase, applyFilter, selectColumns = '*') {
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

export async function fetchContainerItems(supabase, namaFile, containerId, selectColumns = '*') {
    return fetchPagedItems(supabase, (q) => {
        let filtered = q.eq('nama_file', namaFile);
        if (containerId === 'Tanpa Kontainer') {
            filtered = filtered.or('nomor_kontainer.is.null,nomor_kontainer.eq.,nomor_kontainer.eq. ');
        } else {
            filtered = filtered.eq('nomor_kontainer', containerId);
        }
        return filtered;
    }, selectColumns);
}

export async function fetchShipItems(supabase, namaFile, selectColumns = '*') {
    const items = await fetchPagedItems(
        supabase,
        (q) => q.eq('nama_file', namaFile),
        selectColumns
    );

    return sortItemsByContainer(items);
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

async function buildInspectionWorksheet(
    workbook,
    sheetName,
    titleText,
    items,
    { titleFont = { bold: true, size: 14 }, titleRowHeight = 50 } = {}
) {
    const sheet = workbook.addWorksheet(sheetName);

    const numberedItems = assignContainerRowNumbers(items);

    const MIN_PHOTO_COLUMNS = 7;
    let maxPhotos = 0;
    const parsedPhotosList = [];
    for (const { row } of numberedItems) {
        const urls = parsePhotoUrls(row.foto_inspeksi);
        parsedPhotosList.push(urls);
        if (urls.length > maxPhotos) maxPhotos = urls.length;
    }
    if (maxPhotos < MIN_PHOTO_COLUMNS) maxPhotos = MIN_PHOTO_COLUMNS;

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
    titleCell.font = titleFont;
    titleCell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    sheet.getRow(1).height = titleRowHeight;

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
    for (let i = 0; i < numberedItems.length; i++) {
        const { row, rowNo } = numberedItems[i];
        const { label: hasilCek } = formatExportStatus(row);

        let tglInspeksi = '';
        if (row.tanggal_inspeksi) {
            const d = parseLocalDate(row.tanggal_inspeksi);
            if (d) tglInspeksi = d.toLocaleString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' });
        }

        const excelRow = sheet.addRow({
            no: rowNo,
            nomor_kontainer: emptyIfMissing(row.nomor_kontainer),
            pt: emptyIfMissing(row.pt),
            pelapor: emptyIfMissing(row.pelapor),
            nomor_kontrak: emptyIfMissing(row.nomor_kontrak),
            nomor_pembelian: emptyIfMissing(row.nomor_pembelian),
            nama_material: emptyIfMissing(row.nama_material),
            satuan: emptyIfMissing(row.satuan),
            jumlah_data: emptyIfMissing(row.jumlah_data),
            satuan_kemasan: emptyIfMissing(row.satuan_kemasan),
            jumlah_kemasan: emptyIfMissing(row.jumlah_kemasan),
            penanggung_jawab: emptyIfMissing(row.penanggung_jawab),
            tampilan_luar: hasilCek,
            tes_kualitas: hasilCek,
            keterangan: emptyIfMissing(row.keterangan),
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
            : '';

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
        latestDate: ''
    });
    totalRow.font = { bold: true };
    for (let c = 1; c <= 10; c++) {
        const cell = totalRow.getCell(c);
        cell.alignment = { vertical: 'middle', horizontal: c === 2 ? 'left' : 'center', wrapText: true };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8F4FD' } };
        cell.border = { top: { style: 'medium' }, left: { style: 'thin' }, bottom: { style: 'medium' }, right: { style: 'thin' } };
    }
}

export async function exportShipWorkbook(namaFile, shipData) {
    const [{ default: ExcelJSMod }, { saveAs }] = await Promise.all([
        import('exceljs'),
        import('file-saver')
    ]);
    const ExcelJS = ExcelJSMod || window.ExcelJS;

    const workbook = new ExcelJS.Workbook();
    const cleanFileName = String(namaFile || 'Kapal')
        .replace(/\.xlsx?$/i, '')
        .replace(/船编辑清单/gi, '船照片登记表');
    const titleText = buildShipTitleText(namaFile);

    await buildInspectionWorksheet(workbook, 'Data Kapal', titleText, shipData, {
        titleFont: { name: 'Times New Roman', size: 16, bold: false },
        titleRowHeight: 40
    });
    buildShipSummaryWorksheet(workbook, cleanFileName, shipData);

    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    saveAs(blob, buildShipExportFileName(namaFile));
}

export async function exportContainerWorkbook(namaFile, containerId, containerData) {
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
}
