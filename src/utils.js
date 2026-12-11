/**
 * Shared utility helpers for Gudang 6 frontend modules.
 */

export function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

export function parseLocalDate(dateString) {
    if (!dateString) return null;
    const cleanStr = String(dateString).replace(/(Z|\+00:00|\+00)$/i, '');
    const parsed = new Date(cleanStr);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function debounce(fn, delay = 200) {
    let timer = null;
    return function (...args) {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => fn.apply(this, args), delay);
    };
}

export function getSamplingStandard(itemName, qty) {
    if (!qty || isNaN(qty)) return { pct: 0, count: 0, category: 'Tidak Diketahui' };
    const q = parseInt(qty, 10);
    if (q <= 0) return { pct: 0, count: 0, category: 'Tidak Diketahui' };

    const name = (itemName || '').toLowerCase();

    const isGroupC = name.includes('pemadam') || name.includes('apar') || name.includes('pompa') || name.includes('pump') || name.includes('valve') || name.includes('katup');
    const isGroupB = name.includes('apd') || name.includes('oli') || name.includes('pelumas') || name.includes('sparepart') || name.includes('suku cadang') || name.includes('perkakas') || name.includes('las') || name.includes('welding') || name.includes('sarung tangan') || name.includes('sarung') || name.includes('safety') || name.includes('sepatu') || name.includes('helm') || name.includes('kacamata') || name.includes('masker') || name.includes('earplug');
    const isGroupD = name.includes('elektronik') || name.includes('kimia') || name.includes('chemical') || name.includes('cat') || name.includes('paint') || name.includes('lab') || name.includes('air') || name.includes('water');

    let pct = 1;
    let catStr = 'Jenis Lainnya (Umum)';

    if (isGroupC) {
        catStr = 'Pompa, Valve & Pemadam';
        if (q <= 10) pct = 100;
        else if (q <= 50) pct = 30;
        else if (q <= 100) pct = 25;
        else if (q <= 500) pct = 20;
        else if (q <= 1000) pct = 15;
        else if (q <= 5000) pct = 12;
        else if (q <= 10000) pct = 8;
        else pct = 3;
    } else if (isGroupB) {
        catStr = 'APD, Oli, Sparepart & Perkakas';
        if (q <= 10) pct = 100;
        else if (q <= 50) pct = 30;
        else if (q <= 100) pct = 25;
        else if (q <= 500) pct = 20;
        else if (q <= 1000) pct = 15;
        else if (q <= 5000) pct = 10;
        else if (q <= 10000) pct = 5;
        else pct = 2;
    } else if (isGroupD) {
        catStr = 'Kimia, Elektronik & Khusus';
        if (q <= 10) pct = 100;
        else if (q <= 50) pct = 30;
        else if (q <= 100) pct = 25;
        else if (q <= 500) pct = 20;
        else if (q <= 1000) pct = 12;
        else if (q <= 5000) pct = 8;
        else if (q <= 10000) pct = 3;
        else pct = 1;
    } else {
        if (q <= 10) pct = 100;
        else if (q <= 50) pct = 30;
        else if (q <= 100) pct = 20;
        else if (q <= 500) pct = 10;
        else if (q <= 1000) pct = 8;
        else if (q <= 5000) pct = 5;
        else if (q <= 10000) pct = 3;
        else pct = 1;
    }

    if (q > 10000 && (name.includes('perkakas') || name.includes('las') || name.includes('welding'))) {
        pct = 1;
    }

    const count = Math.ceil((q * pct) / 100);
    return { pct, count, category: catStr };
}

export async function fetchContainerSummaries(supabase) {
    const { data, error } = await supabase.rpc('get_container_summaries');
    if (error) throw error;
    return data || [];
}

export async function fetchShipsSummary(supabase) {
    const { data, error } = await supabase.rpc('get_ships_summary');
    if (error) throw error;
    return data || [];
}

export async function fetchContainersByShip(supabase, namaFile) {
    const { data, error } = await supabase.rpc('get_containers_by_ship', { p_nama_file: namaFile });
    if (error) throw error;
    return data || [];
}
