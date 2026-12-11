import { supabase } from './supabaseClient.js';
import { requireAuth } from './auth.js';
import { fetchShipsSummary } from './utils.js';

document.addEventListener('DOMContentLoaded', async () => {
    const user = await requireAuth();
    if (!user) return;

    try {
        const cached = JSON.parse(localStorage.getItem('userProfile') || 'null');
        if (cached && cached.id === user.id && cached.nama) {
            const el = document.getElementById('staff-welcome');
            if (el) el.textContent = `Selamat Datang, ${cached.nama}`;
        } else {
            const { data: profile } = await supabase
                .from('profiles')
                .select('nama')
                .eq('id', user.id)
                .single();

            if (profile && profile.nama) {
                const el = document.getElementById('staff-welcome');
                if (el) el.textContent = `Selamat Datang, ${profile.nama}`;
            }
        }
    } catch (e) {
        console.error('Gagal mengambil profil', e);
    }

    loadStaffMetrics();
});

async function loadStaffMetrics() {
    const totalShipsEl = document.getElementById('total-ships-count');
    if (!totalShipsEl) return;

    try {
        const ships = await fetchShipsSummary(supabase);
        totalShipsEl.textContent = ships.length;
    } catch (e) {
        console.error('Gagal memuat metrik kapal:', e);
        totalShipsEl.textContent = '-';
    }
}
