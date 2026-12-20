/**
 * staffPortal.js - Staff Web Portal
 * Alur: Overview → Armada → Kontainer → Barang → Inspeksi + Profil
 */

import { requireStaffAuth, logout } from './auth.js';
import { supabase } from './supabaseClient.js';
import { initAIAssistant } from './aiAssistant.js';
import {
    escapeHtml,
    parseLocalDate,
    debounce,
    getSamplingStandard,
    fetchContainerSummaries,
    fetchShipsSummary,
    fetchContainersByShip
} from './utils.js';
import {
    fetchContainerItems,
    fetchShipItems,
    exportShipWorkbook,
    exportContainerWorkbook
} from './excelExport.js';

let currentUser = null;
let currentProfile = null;
let currentShipRaw = null;
let currentShipClean = null;
let currentContainer = null;
let overviewLoaded = false;
let shipsLoaded = false;
let scannerPhotoUrl = null;
const panelTimers = {};
let mobileToastTimer = null;

function showMobileToast(message, { variant = 'default', duration = 2600 } = {}) {
    let el = document.getElementById('mobile-toast-pill');
    if (!el) {
        el = document.createElement('div');
        el.id = 'mobile-toast-pill';
        el.setAttribute('role', 'status');
        el.setAttribute('aria-live', 'polite');
        el.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:calc(88px + env(safe-area-inset-bottom, 0px));z-index:120;max-width:calc(100vw - 32px);padding:10px 16px;border-radius:9999px;font-size:12.5px;font-weight:600;text-align:center;pointer-events:none;box-shadow:0 10px 28px rgba(0,0,0,0.35);transition:opacity 0.2s ease;opacity:0;';
        document.body.appendChild(el);
    }
    if (variant === 'success') {
        el.style.background = '#15803d';
        el.style.color = '#ffffff';
    } else if (variant === 'error') {
        el.style.background = '#b91c1c';
        el.style.color = '#ffffff';
    } else {
        el.style.background = '#1e293b';
        el.style.color = '#f8fafc';
        el.style.border = '1px solid rgba(255,255,255,0.14)';
    }
    el.textContent = message;
    el.style.opacity = '1';
    if (mobileToastTimer) clearTimeout(mobileToastTimer);
    mobileToastTimer = setTimeout(() => {
        el.style.opacity = '0';
    }, duration);
}

async function downloadShipMobile(rawName, cleanName, btn) {
    if (!isAdminUser() || !rawName || !btn) return;
    const originalHtml = btn.innerHTML;
    try {
        btn.innerHTML = '<span class="material-symbols-outlined text-[#aac7ff] animate-spin">sync</span>';
        btn.disabled = true;
        showMobileToast(`Mengambil data "${cleanName}"...`, { duration: 4000 });

        const shipData = await fetchShipItems(supabase, rawName, '*');
        if (shipData.length === 0) {
            showMobileToast('Tidak ada data untuk kapal ini.', { variant: 'error' });
            return;
        }
        showMobileToast(`Memproses Excel (${shipData.length} item)...`, { duration: 6000 });
        await exportShipWorkbook(rawName, shipData);
        showMobileToast(`Excel "${cleanName}" berhasil diunduh`, { variant: 'success' });
    } catch (err) {
        console.error(err);
        showMobileToast(`Gagal download: ${err?.message || String(err)}`, { variant: 'error', duration: 4000 });
    } finally {
        btn.innerHTML = originalHtml;
        btn.disabled = false;
    }
}

async function downloadContainerMobile(rawName, containerName, btn) {
    if (!isAdminUser() || !rawName || !containerName || !btn) return;
    const originalHtml = btn.innerHTML;
    try {
        btn.innerHTML = '<span class="material-symbols-outlined text-[#aac7ff] animate-spin" style="font-size:20px">sync</span>';
        btn.disabled = true;
        showMobileToast(`Mengambil data ${containerName}...`, { duration: 4000 });

        const containerData = await fetchContainerItems(supabase, rawName, containerName, '*');
        if (containerData.length === 0) {
            showMobileToast('Tidak ada data di kontainer ini.', { variant: 'error' });
            return;
        }
        showMobileToast(`Memproses Excel (${containerData.length} item)...`, { duration: 6000 });
        await exportContainerWorkbook(rawName, containerName, containerData);
        showMobileToast(`Excel ${containerName} berhasil diunduh`, { variant: 'success' });
    } catch (err) {
        console.error(err);
        showMobileToast(`Gagal download: ${err?.message || String(err)}`, { variant: 'error', duration: 4000 });
    } finally {
        btn.innerHTML = originalHtml;
        btn.disabled = false;
    }
}

function isAdminUser(profile = currentProfile) {
    const r = String(profile?.role || '').toLowerCase();
    return r === 'admin' || r === 'superadmin';
}

function restoreActiveTabTitle() {
    const appBarTitle = document.getElementById('app-bar-title');
    const activeBtn = document.querySelector('.nav-item.active');
    const title = activeBtn?.getAttribute('data-title') || 'CC Penerimaan Material';
    if (appBarTitle) appBarTitle.textContent = title;
}

window.getSamplingStandard = getSamplingStandard;

document.addEventListener('DOMContentLoaded', async () => {
    const authData = await requireStaffAuth();
    if (!authData) return;
    currentUser = authData.user;
    currentProfile = authData.profile;
    window.currentUser = currentUser;
    window.currentProfile = currentProfile;

    if (isAdminUser()) {
        document.getElementById('nav-btn-users')?.classList.remove('hidden');
        initUserManagementMobile();
    }

    initAIAssistant();

    setupNavigation();
    setupSearchBars();
    setupScanner();
    loadProfileUI();
    setupBackButtons();
    updateSamplingBadge();

    document.getElementById('btn-notifications-mobile')?.addEventListener('click', () => {
        document.querySelector('.nav-item[data-tab="tab-sampling"]')?.click();
    });

    // Only restore savedTab if it belongs to the same user session AND is a visible nav button
    const savedTabUser = sessionStorage.getItem('activeTabUser');
    const savedTab = savedTabUser === currentUser.id ? sessionStorage.getItem('activeTab') : null;
    if (window.location.hash === '#sampling') {
        const samplingBtn = document.querySelector('.nav-item[data-tab="tab-sampling"]');
        if (samplingBtn) samplingBtn.click();
        else await loadOverview();
    } else if (savedTab) {
        const btn = document.querySelector(`.nav-item[data-tab="${savedTab}"]`);
        if (btn && !btn.classList.contains('hidden')) {
            btn.click();
        } else {
            sessionStorage.removeItem('activeTab');
            await loadOverview();
        }
    } else {
        await loadOverview();
    }
});

function setupSearchBars() {
    const attachSearch = (btnId, barId, inputId, listSelector) => {
        const btn = document.getElementById(btnId);
        const bar = document.getElementById(barId);
        const input = document.getElementById(inputId);
        if (!btn || !bar || !input) return;

        btn.addEventListener('click', () => {
            if (bar.classList.contains('hidden')) {
                bar.classList.remove('hidden');
                input.focus();
            } else {
                bar.classList.add('hidden');
                input.value = '';
                input.dispatchEvent(new Event('input'));
            }
        });

        const applyFilter = debounce((term) => {
            const container = document.querySelector(listSelector);
            if (!container) return;
            Array.from(container.children).forEach(item => {
                item.style.display = item.textContent.toLowerCase().includes(term) ? '' : 'none';
            });
        }, 180);

        input.addEventListener('input', (e) => {
            applyFilter(e.target.value.toLowerCase());
        });
    };

    attachSearch('btn-search-main', 'search-bar-main', 'input-search-main', '#tab-armada > div');
    attachSearch('btn-search-containers', 'search-bar-containers', 'input-search-containers', '#container-list-content > div');
    attachSearch('btn-search-items', 'search-bar-items', 'input-search-items', '#items-list-content > div');
}

function showLoading(el, msg) {
    el.innerHTML = `<div class="flex flex-col items-center justify-center h-40 text-white/50 gap-3"><span class="material-symbols-outlined text-4xl animate-spin">sync</span><p class="text-[13px]">${msg}</p></div>`;
}
function showEmpty(el, icon, msg) {
    el.innerHTML = `<div class="flex flex-col items-center justify-center h-full min-h-[200px] text-white/30 gap-3 py-12"><span class="material-symbols-outlined text-6xl">${icon}</span><p class="text-[13px] text-center max-w-[200px]">${msg}</p></div>`;
}
function openPanel(id) {
    const p = document.getElementById(id); if (!p) return;
    if (panelTimers[id]) {
        clearTimeout(panelTimers[id]);
        delete panelTimers[id];
    }
    p.classList.remove('hidden');
    // Force reflow so transition fires
    p.getBoundingClientRect();
    p.style.transform = 'translateX(0)';
}
function closePanel(id) {
    const p = document.getElementById(id); if (!p) return;
    if (panelTimers[id]) {
        clearTimeout(panelTimers[id]);
        delete panelTimers[id];
    }
    if (p.classList.contains('hidden')) {
        p.style.transform = 'translateX(100%)';
        return;
    }
    p.style.transform = 'translateX(100%)';
    panelTimers[id] = setTimeout(() => {
        p.classList.add('hidden');
        delete panelTimers[id];
    }, 310);
}
function setupBackButtons() {
    document.getElementById('btn-back-containers')?.addEventListener('click', () => {
        closePanel('panel-containers');
        document.getElementById('search-bar-containers')?.classList.add('hidden');
        restoreActiveTabTitle();
    });
    document.getElementById('btn-back-items')?.addEventListener('click', () => {
        closePanel('panel-items');
        document.getElementById('search-bar-items')?.classList.add('hidden');
        window.bulkSelectedItems.clear();
        window.updateBulkUI();
    });
    document.getElementById('btn-bulk-select')?.addEventListener('click', () => window.toggleSelectAll());
    document.getElementById('btn-back-inspection')?.addEventListener('click', () => closePanel('panel-inspection'));

    // Download Ship Excel Button (Admin Only)
    const btnDownloadShip = document.getElementById('btn-download-ship');
    if (btnDownloadShip) {
        btnDownloadShip.addEventListener('click', async () => {
            if (!isAdminUser() || !currentShipRaw) return;
            await downloadShipMobile(currentShipRaw, currentShipClean || currentShipRaw, btnDownloadShip);
        });
    }

    // Delete Ship Button (Admin Only)
    const btnDeleteShip = document.getElementById('btn-delete-ship');
    if (btnDeleteShip) {
        btnDeleteShip.addEventListener('click', async () => {
            if (!isAdminUser()) return;
            if (!currentShipRaw) return;
            
            const proceed = confirm(`Apakah Anda yakin ingin MENGHAPUS SEMUA DATA untuk kapal "${currentShipClean}"?\n\nTindakan ini tidak dapat dibatalkan!`);
            if (!proceed) return;
            
            const originalHtml = btnDeleteShip.innerHTML;
            btnDeleteShip.innerHTML = '<span class="material-symbols-outlined text-red-500 animate-spin">sync</span>';
            btnDeleteShip.disabled = true;
            
            let hasMoreData = true;
            let loopCount = 0;
            try {
                while (hasMoreData && loopCount < 50) {
                    loopCount++;
                    const { count, error } = await supabase
                        .from('penerimaan_kapal')
                        .delete({ count: 'exact' })
                        .eq('nama_file', currentShipRaw);
                    
                    if (error) throw error;
                    if (count === 0) {
                        hasMoreData = false;
                        break;
                    }
                }
                
                alert(`Data kapal "${currentShipClean}" berhasil dihapus.`);
                overviewLoaded = false;
                shipsLoaded = false;
                closePanel('panel-containers');
                restoreActiveTabTitle();
                updateSamplingBadge();
                
                // Reload list of ships
                const tid = document.querySelector('.nav-item.active')?.getAttribute('data-tab');
                if (tid === 'tab-armada') loadShips();
                else if (tid === 'tab-overview') loadOverview();
                
            } catch (err) {
                alert(`Gagal menghapus data: ${err.message}`);
                console.error(err);
            } finally {
                btnDeleteShip.innerHTML = originalHtml;
                btnDeleteShip.disabled = false;
            }
        });
    }
}
function setupNavigation() {
    const navItems = document.querySelectorAll('.nav-item');
    const tabContents = document.querySelectorAll('.tab-content');
    const appBarTitle = document.getElementById('app-bar-title');
    const btnSearchMain = document.getElementById('btn-search-main');
    const mainContainer = document.getElementById('main-container');
    navItems.forEach(item => {
        item.addEventListener('click', () => {
            const tid = item.getAttribute('data-tab');
            if (!tid) return;
            if (tid === 'tab-users' && !isAdminUser()) return;

            navItems.forEach(n => n.classList.remove('active'));
            tabContents.forEach(t => t.classList.remove('active'));
            item.classList.add('active');
            
            // Tutup semua layer/panel yang menimpa layar utama
            closePanel('panel-containers');
            closePanel('panel-items');
            closePanel('panel-inspection');
            if (mainContainer) mainContainer.scrollTop = 0;
            
            const ttitle = item.getAttribute('data-title');
            
            // Simpan tab yang aktif ke sessionStorage untuk user yang sedang login
            if (currentUser?.id) {
                sessionStorage.setItem('activeTabUser', currentUser.id);
            }
            sessionStorage.setItem('activeTab', tid);

            document.getElementById(tid)?.classList.add('active');
            if (appBarTitle && ttitle) appBarTitle.textContent = ttitle;
            if (tid === 'tab-overview' && !overviewLoaded) loadOverview();
            if (tid === 'tab-armada' && !shipsLoaded) loadShips();
            if (tid === 'tab-sampling') loadSampling();
            if (tid === 'tab-users') loadUsersMobile();
            if (tid === 'tab-profil') loadProfileUI();
            
            if (btnSearchMain) {
                const btnUpload = document.getElementById('btn-upload-excel');
                if (tid === 'tab-armada') {
                    btnSearchMain.classList.remove('hidden');
                    if (btnUpload && isAdminUser()) btnUpload.classList.remove('hidden');
                } else {
                    btnSearchMain.classList.add('hidden');
                    if (btnUpload) btnUpload.classList.add('hidden');
                    const searchBarMain = document.getElementById('search-bar-main');
                    if (searchBarMain) searchBarMain.classList.add('hidden');
                }
            }
        });
    });
}

async function updateSamplingBadge() {
    const badge = document.getElementById('badge-sampling-count');
    if (!badge) return;
    try {
        const { count, error } = await supabase
            .from('penerimaan_kapal')
            .select('id', { count: 'exact', head: true })
            .eq('status_inspeksi', 'Perlu Sampling');
        if (error) return;
        const total = Number(count) || 0;
        if (total > 0) {
            badge.textContent = total > 99 ? '99+' : String(total);
            badge.classList.remove('hidden');
        } else {
            badge.classList.add('hidden');
        }
    } catch (_) {}
}

function setupScanner() {
    const input = document.getElementById('scanner-search-input');
    const btn = document.getElementById('btn-scanner-search');
    const resultsEl = document.getElementById('scanner-results');
    const cameraInput = document.getElementById('camera-upload');
    const previewBox = document.getElementById('scanner-preview-box');
    const previewImg = document.getElementById('scanner-preview-img');
    const clearBtn = document.getElementById('btn-clear-scanner-photo');

    if (cameraInput && previewBox && previewImg) {
        cameraInput.addEventListener('change', (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            if (scannerPhotoUrl) URL.revokeObjectURL(scannerPhotoUrl);
            scannerPhotoUrl = URL.createObjectURL(file);
            previewImg.src = scannerPhotoUrl;
            previewBox.classList.remove('hidden');
            input?.focus();
        });
    }
    if (clearBtn && previewBox && previewImg) {
        clearBtn.addEventListener('click', () => {
            if (scannerPhotoUrl) {
                URL.revokeObjectURL(scannerPhotoUrl);
                scannerPhotoUrl = null;
            }
            previewImg.src = '';
            previewBox.classList.add('hidden');
            if (cameraInput) cameraInput.value = '';
        });
    }

    if (!input || !resultsEl) return;

    const runSearch = async () => {
        const term = input.value.trim();
        if (term.length < 2) {
            resultsEl.innerHTML = '<div class="text-center text-white/40 text-[12px] py-6">Ketik minimal 2 karakter (nama material, nomor kontainer, atau supplier).</div>';
            return;
        }
        showLoading(resultsEl, 'Mencari material...');
        try {
            const safeTerm = term.replace(/[,()%]/g, ' ').trim();
            const { data, error } = await supabase
                .from('penerimaan_kapal')
                .select('id, nama_file, nomor_kontainer, supplier, nama_material, jumlah_data, satuan, status_inspeksi')
                .or(`nama_material.ilike.%${safeTerm}%,nomor_kontainer.ilike.%${safeTerm}%,supplier.ilike.%${safeTerm}%`)
                .limit(30);
            if (error) throw error;
            if (!data || data.length === 0) {
                showEmpty(resultsEl, 'search_off', `Tidak ada data yang cocok dengan "${escapeHtml(term)}".`);
                return;
            }
            resultsEl.innerHTML = data.map((row, idx) => {
                const shipClean = (row.nama_file || '').replace(/\.[^.]+$/, '') || 'Tanpa Kapal';
                const cont = row.nomor_kontainer || 'Tanpa Kontainer';
                const status = row.status_inspeksi || 'Menunggu Inspeksi';
                return `
                <div class="glass-card scanner-hit-card p-3.5 cursor-pointer active:scale-[0.98] transition-transform flex flex-col gap-1.5" data-hit-idx="${idx}">
                    <div class="flex items-start justify-between gap-2">
                        <p class="text-white font-semibold text-[13px] leading-snug flex-1">${escapeHtml(row.nama_material || 'Tanpa Nama')}</p>
                        <span class="text-[11px] font-bold px-2 py-0.5 rounded-md bg-[#33a9ff]/15 text-[#33a9ff] shrink-0">${escapeHtml(cont)}</span>
                    </div>
                    <div class="flex items-center justify-between text-[11px] text-white/50 gap-2">
                        <span class="truncate">${escapeHtml(shipClean)} · ${escapeHtml(row.supplier || '-')}</span>
                        <span class="shrink-0 font-semibold">${escapeHtml(row.jumlah_data || '-')} ${escapeHtml(row.satuan || '')}</span>
                    </div>
                    <div class="text-[11px] text-[#aac7ff]">Status: ${escapeHtml(status)}</div>
                </div>`;
            }).join('');

            resultsEl.querySelectorAll('.scanner-hit-card').forEach(card => {
                card.addEventListener('click', () => {
                    const row = data[Number(card.dataset.hitIdx)];
                    if (!row?.nama_file) return;
                    const shipClean = row.nama_file.replace(/\.[^.]+$/, '');
                    window.openShip(row.nama_file, shipClean, row.nomor_kontainer || 'Tanpa Kontainer');
                });
            });
        } catch (err) {
            console.error(err);
            resultsEl.innerHTML = `<div class="text-red-400 p-4 text-center text-[13px]">Gagal mencari: ${escapeHtml(err.message)}</div>`;
        }
    };

    btn?.addEventListener('click', runSearch);
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            runSearch();
        }
    });
}

// ── OVERVIEW ──
async function loadOverview() {
    const el = document.getElementById('tab-overview');
    showLoading(el, 'Memuat Ringkasan...');
    try {
        overviewLoaded = true;
        const summaries = await fetchContainerSummaries(supabase);
        let total = 0, selesai = 0, onProses = 0, belum = 0;
        const ongoingList = [];
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const lbl = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
        const daily = Array.from({ length: 7 }, (_, i) => {
            const d = new Date(today);
            d.setDate(today.getDate() - (6 - i));
            return { date: d, label: i === 6 ? 'Hari Ini' : lbl[d.getDay() === 0 ? 6 : d.getDay() - 1], val: 0 };
        });

        for (const row of summaries) {
            total++;
            const totalItems = Number(row.total_items) || 0;
            const inspectedItems = Number(row.inspected_items) || 0;

            let latestUpdate = null;
            if (row.latest_created_at) {
                const cd = new Date(row.latest_created_at);
                if (!Number.isNaN(cd.getTime())) latestUpdate = cd;
            }
            if (row.latest_inspection_at) {
                const td = parseLocalDate(row.latest_inspection_at);
                if (td && (!latestUpdate || td > latestUpdate)) latestUpdate = td;
            }

            if (inspectedItems === 0) {
                belum++;
            } else if (inspectedItems === totalItems) {
                selesai++;
                if (latestUpdate) {
                    const ud = new Date(latestUpdate);
                    ud.setHours(0, 0, 0, 0);
                    const diff = Math.round((today - ud) / 86400000);
                    if (diff >= 0 && diff < 7) daily[6 - diff].val++;
                }
            } else {
                onProses++;
                const pct = Math.round((inspectedItems / totalItems) * 100);
                ongoingList.push({
                    nama_file: row.nama_file || 'Tanpa File',
                    nomor_kontainer: row.nomor_kontainer || 'Tanpa Kontainer',
                    inspectedItems,
                    totalItems,
                    percentage: pct,
                    latestUpdate
                });
            }
        }

        ongoingList.sort((a, b) => b.percentage - a.percentage);
        const top = ongoingList.slice(0, 10);
        const mx = Math.max(...daily.map(d => d.val), 1);
        const bars = daily.map(d => {
            const h = Math.max((d.val / mx) * 100, 4);
            const bg = d.val > 0 ? 'rgba(170,199,255,0.7)' : 'rgba(255,255,255,0.07)';
            return `<div class="flex flex-col items-center gap-1 flex-1"><span class="text-[10px] text-white/50 font-bold">${d.val > 0 ? d.val : ''}</span><div class="w-full flex items-end" style="height:60px"><div class="w-full rounded-t-md" style="height:${h}%;background:${bg}"></div></div><span class="text-[10px] text-white/40">${d.label}</span></div>`;
        }).join('');

        const t = total || 1;
        const pS = (selesai / t) * 360;
        const pP = (onProses / t) * 360;
        const onHTML = top.length === 0
            ? '<p class="text-white/30 text-center py-6 text-[13px]">Belum ada pembaruan kontainer.</p>'
            : top.map((item, idx) => {
                const sc = item.nama_file.replace(/\.(xlsx|xls)$/i, '');
                const ds = item.latestUpdate ? new Date(item.latestUpdate).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: '2-digit' }) : '';
                return `<div class="glass-card overview-ongoing-card p-4 flex flex-col gap-2 cursor-pointer active:scale-[0.98] transition-transform" data-ongoing-idx="${idx}"><div class="flex items-start justify-between gap-2"><div class="flex-1 min-w-0"><p class="text-white font-bold text-[15px] truncate">${escapeHtml(item.nomor_kontainer)}</p><p class="text-white/50 text-[11px] truncate mt-0.5">${escapeHtml(sc)}</p></div><span class="text-orange-400 font-bold text-[13px] shrink-0">${item.percentage}%</span></div><div class="w-full bg-white/10 h-1.5 rounded-full overflow-hidden"><div class="bg-orange-400 h-full rounded-full" style="width:${item.percentage}%"></div></div><div class="flex justify-between text-[10px] text-white/30"><span>${item.inspectedItems}/${item.totalItems} item</span><span>${escapeHtml(ds)}</span></div></div>`;
            }).join('');

        el.innerHTML = `<div class="flex flex-col gap-5 pb-6">
<div class="glass-card p-5"><p class="text-[11px] font-bold text-white/40 tracking-widest mb-5">STATUS UPDATE</p><div class="flex items-center gap-6"><div class="relative shrink-0" style="width:100px;height:100px"><div style="width:100%;height:100%;border-radius:50%;background:conic-gradient(#4ade80 0deg ${pS}deg,#fb923c ${pS}deg ${pS + pP}deg,#aac7ff ${pS + pP}deg 360deg)"></div><div class="absolute inset-0 flex flex-col items-center justify-center" style="background:radial-gradient(circle,var(--donut-inner) 52%,transparent 53%)"><span class="text-white font-bold text-[20px] leading-tight">${total}</span><span class="text-white/40 text-[8px] tracking-widest">OVERALL</span></div></div><div class="flex flex-col gap-3 flex-1"><div class="flex items-center gap-2"><div class="w-3 h-3 rounded-sm bg-green-400 shrink-0"></div><span class="text-white/60 text-[11px] flex-1">Selesai</span><span class="text-white font-bold text-[13px]">${selesai}</span></div><div class="flex items-center gap-2"><div class="w-3 h-3 rounded-sm bg-orange-400 shrink-0"></div><span class="text-white/60 text-[11px] flex-1">On Proses</span><span class="text-white font-bold text-[13px]">${onProses}</span></div><div class="flex items-center gap-2"><div class="w-3 h-3 rounded-sm bg-[#aac7ff] shrink-0"></div><span class="text-white/60 text-[11px] flex-1">Belum Update</span><span class="text-white font-bold text-[13px]">${belum}</span></div></div></div></div>
<div class="glass-card p-5"><p class="text-[11px] font-bold text-white/40 tracking-widest mb-4">AKTIVITAS 7 HARI TERAKHIR</p><div class="flex items-end gap-1.5" style="height:80px">${bars}</div></div>
<div><p class="text-white font-bold text-[18px] mb-4">Ongoing Container Updates</p><div class="flex flex-col gap-3">${onHTML}</div></div>
</div>`;

        el.querySelectorAll('.overview-ongoing-card').forEach(card => {
            card.addEventListener('click', () => {
                const item = top[Number(card.dataset.ongoingIdx)];
                if (item) {
                    const sc = item.nama_file.replace(/\.(xlsx|xls)$/i, '');
                    window.openShip(item.nama_file, sc, item.nomor_kontainer);
                }
            });
        });
    } catch (err) {
        console.error(err);
        el.innerHTML = `<div class="text-red-400 p-4 text-center text-[13px]">Gagal memuat: ${escapeHtml(err.message)}</div>`;
    }
}

// ── ARMADA ──
async function loadShips() {
    const el = document.getElementById('tab-armada');
    showLoading(el, 'Memuat Daftar Armada...');
    try {
        shipsLoaded = true;
        const rows = await fetchShipsSummary(supabase);
        if (!rows || rows.length === 0) {
            showEmpty(el, 'directions_boat', 'Belum ada data armada kapal.');
            return;
        }
        const ships = rows.map(row => ({
            raw: row.nama_file,
            clean: row.nama_file.replace(/\.[^.]+$/, ''),
            totalItems: Number(row.total_items) || 0,
            inspectedItems: Number(row.inspected_items) || 0,
            containersCount: Number(row.total_containers) || 0
        })).filter(s => s.clean);

        const adminMode = isAdminUser();
        const cardsHtml = ships.map((s, idx) => {
            const pct = s.totalItems > 0 ? Math.round((s.inspectedItems / s.totalItems) * 100) : 0;
            const bc = pct === 100 ? '#4ade80' : pct > 0 ? '#fb923c' : 'rgba(255,255,255,0.2)';
            const dlBtn = adminMode
                ? `<button type="button" class="btn-dl-ship-mobile p-2 rounded-xl active:bg-white/10 transition-colors shrink-0" title="Download Excel Kapal" aria-label="Download Excel Kapal"><span class="material-symbols-outlined text-[#aac7ff] text-[22px]">download</span></button>`
                : '';
            return `<div class="glass-card ship-card p-4 cursor-pointer active:scale-[0.98] transition-transform" data-ship-idx="${idx}"><div class="flex items-center gap-3"><div class="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0" style="background:rgba(170,199,255,0.12)"><span class="material-symbols-outlined text-[#aac7ff] text-[26px]">directions_boat_filled</span></div><div class="flex-1 min-w-0"><p class="text-white font-extrabold text-[15px] truncate">${escapeHtml(s.clean)}</p><p class="text-white/50 text-[12px] mt-0.5">${s.containersCount} Kontainer · ${s.totalItems} Item</p><div class="flex items-center gap-2 mt-2.5"><div class="flex-1 bg-white/10 h-1 rounded-full overflow-hidden"><div class="h-full rounded-full" style="width:${pct}%;background:${bc}"></div></div><span class="text-white font-bold text-[12px]">${pct}%</span></div></div>${dlBtn}<span class="material-symbols-outlined text-[#aac7ff] text-[20px] shrink-0">chevron_right</span></div></div>`;
        }).join('');

        el.innerHTML = `<div class="flex flex-col gap-4 pb-6">${cardsHtml}</div>`;
        el.querySelectorAll('.ship-card[data-ship-idx]').forEach(card => {
            const s = ships[Number(card.dataset.shipIdx)];
            if (!s) return;
            card.addEventListener('click', () => window.openShip(s.raw, s.clean));
            const dlBtn = card.querySelector('.btn-dl-ship-mobile');
            dlBtn?.addEventListener('click', async (e) => {
                e.stopPropagation();
                await downloadShipMobile(s.raw, s.clean, dlBtn);
            });
        });
    } catch (err) {
        console.error(err);
        el.innerHTML = `<div class="text-red-400 p-4 text-center">${escapeHtml(err.message)}</div>`;
    }
}

// ── SAMPLING ──
async function loadSampling() {
    const el = document.getElementById('tab-sampling');
    showLoading(el, 'Memuat Data Sampling...');
    try {
        // Query HANYA item dengan status 'Perlu Sampling' langsung dari Supabase (tidak tarik seluruh tabel)
        const PAGE_SIZE = 1000;
        let samplingItems = [];
        let from = 0;
        while (true) {
            const { data, error } = await supabase
                .from('penerimaan_kapal')
                .select('id, nama_file, nomor_kontainer, supplier, nama_material, keterangan, jumlah_data, satuan, jumlah_kemasan, satuan_kemasan, status_inspeksi, tanggal_inspeksi')
                .eq('status_inspeksi', 'Perlu Sampling')
                .order('id', { ascending: true })
                .range(from, from + PAGE_SIZE - 1);

            if (error) throw error;
            if (!data || data.length === 0) break;
            samplingItems = samplingItems.concat(data);
            if (data.length < PAGE_SIZE) break;
            from += PAGE_SIZE;
        }

        if (samplingItems.length === 0) {
            showEmpty(el, 'science', 'Tidak ada barang yang menunggu sampling.');
            return;
        }

        // Group items with same Ship, Container, Supplier, and Material Name
        const groupedMap = new Map();
        
        samplingItems.forEach(item => {
            let shipNum = '';
            if (item.nama_file) {
                const match = item.nama_file.match(/\d+/);
                if (match) shipNum = match[0];
            }
            const cont = item.nomor_kontainer || 'Tanpa Kontainer';
            const supplier = item.supplier || 'Tanpa Supplier';
            const material = item.nama_material || 'Tanpa Nama';
            
            const groupKey = `${shipNum}::${cont}::${supplier}::${material}`;
            
            if (groupedMap.has(groupKey)) {
                const existing = groupedMap.get(groupKey);
                if (!existing.ids) existing.ids = [existing.id];
                existing.ids.push(item.id);
                
                // Summarize jumlah_data if numeric
                const eNum = parseFloat(existing.jumlah_data) || 0;
                const iNum = parseFloat(item.jumlah_data) || 0;
                if (!isNaN(eNum) && !isNaN(iNum)) {
                    existing.jumlah_data = eNum + iNum;
                }
            } else {
                groupedMap.set(groupKey, { ...item, ids: [item.id] });
            }
        });
        
        const mergedSamplingItems = Array.from(groupedMap.values());

        // Sort items so we can group them by Ship and Container
        mergedSamplingItems.sort((a, b) => {
            let sa = '', sb = '';
            if (a.nama_file) { const ma = a.nama_file.match(/\d+/); if(ma) sa = ma[0]; }
            if (b.nama_file) { const mb = b.nama_file.match(/\d+/); if(mb) sb = mb[0]; }
            const ka = sa + '::' + (a.nomor_kontainer||'');
            const kb = sb + '::' + (b.nomor_kontainer||'');
            return ka.localeCompare(kb);
        });

        window.currentItemsData = mergedSamplingItems;
        window.bulkSelectedItems.clear(); // Reset bulk selection
        window.updateBulkUI();
        
        // Define helper functions
        function sc(s) {
            if(s==='Sesuai') return '#6ee7b7'; if(s==='Tidak Sesuai') return '#f87171';
            if(s==='Tidak Perlu Dicek') return '#e0e2ed'; return 'rgba(255,255,255,0.1)';
        }

        // ── MATERIAL GROUPING: Group items that share the same material ──
        // Key = ship + container + supplier + nama_material
        const materialGroups = new Map();
        mergedSamplingItems.forEach((item, origIdx) => {
            let shipNum = '';
            if (item.nama_file) {
                const match = item.nama_file.match(/\d+/);
                if (match) shipNum = match[0];
            }
            const cont = item.nomor_kontainer || 'Tanpa Kontainer';
            const supplier = item.supplier || 'Tanpa Supplier';
            const materialName = (item.nama_material || '').trim().toLowerCase();

            const matKey = `${shipNum}::${cont}::${supplier}::${materialName}::${origIdx}`; // Wait, if I add origIdx they won't group!
            // Correct key for grouping by material:
            const groupKey = materialName ? `${shipNum}::${cont}::${supplier}::${materialName}` : `SOLO::${origIdx}`;

            if (!materialGroups.has(groupKey)) {
                materialGroups.set(groupKey, {
                    shipNum, cont, supplier,
                    nama_material: item.nama_material,
                    items: [],
                    origIndices: [],
                    totalQty: 0,
                    satuan: item.satuan || 'PCS',
                    ids: []
                });
            }
            const mg = materialGroups.get(groupKey);
            mg.items.push(item);
            mg.origIndices.push(origIdx);
            mg.totalQty += (parseFloat(item.jumlah_data) || 0);
            if (item.ids) mg.ids.push(...item.ids);
            else if (item.id) mg.ids.push(item.id);
        });

        const matArray = Array.from(materialGroups.values());

        let html = '<div class="flex flex-col gap-4 pb-10">';
        html += `<p class="text-white/50 text-[12px] font-bold mb-2 uppercase tracking-widest px-2">${matArray.length} Grup Material (${mergedSamplingItems.length} item)</p>`;

        let currentHeaderKey = null;

        // Wrapper function to handle opening the group
        if (!window.openMaterialGroupInspection) {
            window.openMaterialGroupInspection = function(indicesStr) {
                const indices = JSON.parse(indicesStr);
                window.bulkSelectedItems.clear();
                indices.forEach(idx => window.bulkSelectedItems.add(idx));
                window.openBulkInspection();
            };
        }

        matArray.forEach((mg, pi) => {
            const headerKey = mg.shipNum + '::' + mg.cont + '::' + mg.supplier;
            
            if (headerKey !== currentHeaderKey) {
                const combinedText = mg.shipNum ? `V${mg.shipNum} (${mg.cont}) ${mg.supplier}` : `${mg.cont} ${mg.supplier}`;
                html += `
                <div class="mt-4 mb-1 px-1 flex flex-wrap items-center gap-2">
                    <span class="bg-[#33a9ff]/20 text-[#33a9ff] px-3 py-1.5 rounded-lg text-[13px] font-bold border border-[#33a9ff]/20 flex items-center gap-1.5">
                        <span class="material-symbols-outlined text-[16px]">inventory_2</span>
                        ${escapeHtml(combinedText)}
                    </span>
                </div>`;
                currentHeaderKey = headerKey;
            }

            const allStatuses = mg.items.map(it => it.status_inspeksi || 'Menunggu Inspeksi');
            const allDone = allStatuses.every(s => s !== 'Menunggu Inspeksi' && s !== 'Perlu Sampling');
            const anyDone = allStatuses.some(s => s !== 'Menunggu Inspeksi' && s !== 'Perlu Sampling');
            const aggStatusColor = allDone ? '#6ee7b7' : anyDone ? '#fb923c' : 'rgba(255,255,255,0.1)';
            
            const safeNama = escapeHtml(mg.nama_material || 'Tanpa Nama');
            const samp = getSamplingStandard(mg.nama_material, mg.totalQty);

            html += `
            <div id="item-card-${mg.origIndices[0]}" class="rounded-[16px] overflow-hidden bg-[#1C212D] border border-white/5 mb-2 relative">
                <!-- Select Checkbox for bulk -->
                <div id="item-checkbox-${mg.origIndices[0]}" class="absolute top-3 right-3 p-2 -m-2 z-10" onclick="event.stopPropagation(); window.toggleSelectItem(event, ${mg.origIndices[0]})" style="display:none;">
                    <span class="material-symbols-outlined text-white/20" id="item-check-icon-${mg.origIndices[0]}">check_box_outline_blank</span>
                </div>
                
                <div class="p-4 cursor-pointer active:bg-white/5 transition-colors" onclick="window.openMaterialGroupInspection('[${mg.origIndices.join(',')}]')">
                    <div class="flex items-start justify-between mb-3 gap-2">
                        <div class="flex-1 text-white/90 font-medium text-[14px] leading-snug line-clamp-2 pr-6">${safeNama}</div>
                        <div class="flex items-center gap-2 shrink-0 mt-0.5">
                            <div class="w-8 h-1 rounded-full shrink-0" style="background:${aggStatusColor}"></div>
                        </div>
                    </div>
                    
                    <div class="flex items-stretch gap-3 mt-1">
                        <!-- QTY & Proporsi -->
                        <div class="flex-1 bg-white/5 rounded-xl p-3 border border-white/10 flex flex-col items-center justify-center text-center">
                            <div class="text-[10px] text-white/50 mb-1 uppercase tracking-wider font-bold">Qty & Proporsi</div>
                            <div class="text-[#33a9ff] font-black text-[15px] leading-tight">${mg.totalQty.toLocaleString('id-ID')} ${mg.satuan}</div>
                            <div class="mt-1.5 bg-[#33a9ff]/20 text-[#33a9ff] text-[10px] px-2 py-0.5 rounded font-bold">
                                Sample: ${samp.count} (${samp.pct}%)
                            </div>
                        </div>
                        
                        <!-- Kemasan -->
                        <div class="flex-1 bg-white/5 rounded-xl p-3 border border-white/10 flex flex-col items-center justify-center text-center">
                            <div class="text-[10px] text-white/50 mb-1.5 uppercase tracking-wider font-bold">Kemasan</div>
                            <div class="flex flex-col gap-1 w-full max-h-[60px] overflow-y-auto custom-scrollbar px-1">
                                ${mg.items.map(it => {
                                    const kText = (it.jumlah_kemasan || '-') + ' ' + (it.satuan_kemasan || '');
                                    return `<div class="text-[#4ADE80] font-bold text-[12px] truncate">${escapeHtml(kText.trim())}</div>`;
                                }).join('')}
                            </div>
                        </div>
                    </div>
                </div>
            </div>`;
        });

        
        html += '</div>';
        el.innerHTML = html;
    } catch (err) {
        console.error(err);
        el.innerHTML = `<div class="text-red-400 p-4 text-center">${escapeHtml(err.message)}</div>`;
    }
}

// ── PANEL KONTAINER ──
window.openShip = async function(rawName, cleanName, jumpTo) {
    currentShipRaw = rawName;
    currentShipClean = cleanName;
    window.currentShipRaw = rawName;
    window.currentShipClean = cleanName;
    document.getElementById('panel-ship-title').textContent = cleanName;
    document.getElementById('app-bar-title').textContent = cleanName;

    const btnDownload = document.getElementById('btn-download-ship');
    if (btnDownload) {
        if (isAdminUser()) btnDownload.classList.remove('hidden');
        else btnDownload.classList.add('hidden');
    }

    const btnDelete = document.getElementById('btn-delete-ship');
    if (btnDelete) {
        if (isAdminUser()) btnDelete.classList.remove('hidden');
        else btnDelete.classList.add('hidden');
    }

    openPanel('panel-containers');
    const content = document.getElementById('container-list-content');
    showLoading(content, 'Memuat Kontainer...');
    try {
        const rpcRows = await fetchContainersByShip(supabase, rawName);
        if (!rpcRows || rpcRows.length === 0) {
            showEmpty(content, 'inventory_2', 'Tidak ada kontainer.');
            return;
        }
        const containers = rpcRows.map(row => ({
            name: row.nomor_kontainer || 'Tanpa Kontainer',
            totalItems: Number(row.total_items) || 0,
            completedItems: Number(row.completed_items) || 0,
            latestDate: row.latest_inspection_at ? (parseLocalDate(row.latest_inspection_at) || new Date(0)) : new Date(0)
        })).sort((a, b) => {
            const af = a.totalItems > 0 && a.totalItems === a.completedItems;
            const bf = b.totalItems > 0 && b.totalItems === b.completedItems;
            if (af && !bf) return -1;
            if (!af && bf) return 1;
            return b.latestDate - a.latestDate;
        });

        const adminMode = isAdminUser();
        const htmlChunks = containers.map((c, idx) => {
            const pct = c.totalItems > 0 ? Math.round((c.completedItems / c.totalItems) * 100) : 0;
            const bc = pct === 100 ? '#4ade80' : pct > 0 ? '#33a9ff' : 'rgba(255,255,255,0.15)';
            const bg = pct === 100 ? 'rgba(74,222,128,0.12)' : pct > 0 ? 'rgba(51,169,255,0.12)' : 'rgba(170,199,255,0.08)';
            const col = pct === 100 ? '#4ade80' : pct > 0 ? '#33a9ff' : '#aac7ff';
            const ds = c.latestDate > new Date(0)
                ? c.latestDate.toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' }) + ' ' + c.latestDate.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
                : 'Belum diupdate';
            const dlContBtn = adminMode
                ? `<button type="button" class="btn-dl-container-mobile p-2 rounded-xl active:bg-white/10 transition-colors shrink-0" title="Download Excel Kontainer" aria-label="Download Excel Kontainer"><span class="material-symbols-outlined text-[#aac7ff] text-[20px]">download</span></button>`
                : '';
            return `<div class="glass-card container-card p-4 flex items-center gap-3 cursor-pointer active:scale-[0.98] transition-transform" data-cont-idx="${idx}"><div class="w-11 h-11 rounded-xl flex items-center justify-center shrink-0" style="background:${bg}"><span class="material-symbols-outlined text-[22px]" style="color:${col}">inventory_2</span></div><div class="flex-1 min-w-0"><p class="text-white font-bold text-[15px] truncate">${escapeHtml(c.name)}</p><p class="text-white/40 text-[11px] mt-0.5">${c.totalItems} Item</p><p class="text-white/30 text-[10px] mt-0.5">Update: ${escapeHtml(ds)}</p><div class="flex items-center gap-2 mt-2"><div class="flex-1 bg-white/10 rounded-full overflow-hidden" style="height:6px"><div class="h-full rounded-full" style="width:${pct}%;background:${bc}"></div></div><span class="font-bold text-[11px]" style="color:${col}">${pct}%</span></div><p class="text-white/30 text-[10px] mt-1">${c.completedItems}/${c.totalItems} item diinspeksi</p></div>${dlContBtn}<span class="material-symbols-outlined text-white/20 text-[18px] shrink-0">chevron_right</span></div>`;
        });

        content.innerHTML = `<div class="flex flex-col gap-3">${htmlChunks.join('')}</div>`;
        content.querySelectorAll('.container-card[data-cont-idx]').forEach(card => {
            const c = containers[Number(card.dataset.contIdx)];
            if (!c) return;
            card.addEventListener('click', () => window.openContainer(c.name));
            const dlBtn = card.querySelector('.btn-dl-container-mobile');
            dlBtn?.addEventListener('click', async (e) => {
                e.stopPropagation();
                await downloadContainerMobile(rawName, c.name, dlBtn);
            });
        });

        if (jumpTo) setTimeout(() => window.openContainer(jumpTo), 400);
    } catch (err) {
        console.error(err);
        content.innerHTML = `<div class="text-red-400 p-4 text-center">${escapeHtml(err.message)}</div>`;
    }
};

// ── PANEL BARANG ──
window.openContainer = async function(containerName) {
    currentContainer = containerName;
    window.currentContainer = containerName;
    document.getElementById('panel-items-title').textContent = containerName;
    document.getElementById('panel-items-subtitle').textContent = currentShipClean;
    
    // Clear any previous bulk selection when opening a new container
    if (window.bulkSelectedItems) {
        window.bulkSelectedItems.clear();
        if (typeof window.updateBulkUI === 'function') {
            window.updateBulkUI();
        }
    }
    
    openPanel('panel-items');
    const content = document.getElementById('items-list-content');
    showLoading(content, 'Memuat Data Barang...');
    try {
        let query = supabase.from('penerimaan_kapal')
            .select('id, nama_material, supplier, jumlah_data, satuan, nomor_kontrak, penanggung_jawab, status_inspeksi, foto_inspeksi, keterangan, nama_staf, id_staf, nama_file, nomor_kontainer')
            .eq('nama_file', currentShipRaw).order('id', {ascending:true});
        if (containerName === 'Tanpa Kontainer') query = query.or('nomor_kontainer.is.null,nomor_kontainer.eq.,nomor_kontainer.eq. ');
        else query = query.eq('nomor_kontainer', containerName);
        const { data, error } = await query;
        if (error) throw error;
        if (!data || data.length === 0) { showEmpty(content, 'inventory', 'Tidak ada barang ditemukan.'); return; }
        function sc(s) {
            if(s==='Sesuai') return '#6ee7b7'; if(s==='Tidak Sesuai') return '#f87171';
            if(s==='Tidak Perlu Dicek') return '#e0e2ed'; return 'rgba(255,255,255,0.1)';
        }
        window.currentItemsData = data;
        let html = '<div class="flex flex-col gap-4 pb-10">';
        data.forEach((item, i) => {
            const status = item.status_inspeksi || 'Menunggu Inspeksi';
            const statusColor = sc(status);
            
            const safeNama = escapeHtml(item.nama_material || 'Tanpa Nama');
            const safeKet = escapeHtml(item.keterangan || '');
            
            // Calculate sampling
            const samp = getSamplingStandard(item.nama_material, item.jumlah_data);
            const supplierText = escapeHtml(item.supplier) || 'Tanpa Supplier';
            const qtyText = escapeHtml(item.jumlah_data) || '-';
            const unitText = escapeHtml(item.satuan) || 'PCS';
            
            // Design matches screenshot: Dark rounded card, full text wrapped, Sampling at bottom
            html += `
            <div id="item-card-${i}" class="rounded-[16px] p-4 cursor-pointer active:bg-white/5 transition-colors relative bg-[#1C212D] border border-white/5" 
                 onclick="window.openInspection(${i})">
                 <div id="item-checkbox-${i}" class="absolute top-4 right-4 p-2 -m-2 z-10" onclick="window.toggleSelectItem(event, ${i})">
                     <span class="material-symbols-outlined text-white/20" id="item-check-icon-${i}">check_box_outline_blank</span>
                 </div>
                <div class="flex items-start gap-3">
                    <div class="flex-1 min-w-0 pr-8">
                        <div class="text-[15px] text-white/90 font-medium leading-relaxed mb-3 whitespace-pre-wrap">${i+1}. ${safeNama}${safeKet ? '\n' + safeKet : ''}</div>
                        <div class="flex flex-col gap-2.5">
                            <div class="flex flex-col gap-1.5 text-[12px]">
                                <div class="flex items-center justify-between text-white/60">
                                    <div class="flex items-center gap-1.5 min-w-0 pr-2 text-white/50">
                                        <span class="material-symbols-outlined text-[14px]">storefront</span>
                                        <span class="truncate">${supplierText}</span>
                                    </div>
                                    <span class="font-medium shrink-0">Qty: ${qtyText} ${unitText}</span>
                                </div>
                                <div class="flex items-center gap-1.5 text-[#33a9ff]/80">
                                    <span class="material-symbols-outlined text-[14px]">category</span>
                                    <span class="truncate">${samp.category}</span>
                                </div>
                            </div>
                            <div class="flex items-center justify-between mt-0.5">
                                <span class="text-[#33a9ff] font-medium text-[12px] bg-[#33a9ff]/10 px-2.5 py-1 rounded-md">
                                    Sampling: ${samp.pct}% (${samp.count} ${samp.pct > 0 && unitText.toLowerCase() === 'pcs' ? 'PCS' : unitText})
                                </span>
                                <div class="w-8 h-1 rounded-full shrink-0" style="background:${statusColor}"></div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>`;
        });
        html += '</div>';
        content.innerHTML = html;
    } catch(err) { console.error(err); content.innerHTML = `<div class="text-red-400 p-4 text-center">${escapeHtml(err.message)}</div>`; }
};

window.currentItemsData = [];
window.currentInspectionItem = null;
window.existingPhotos = [];
window.newPhotoFiles = [];
window.isBulkMode = false;
window.bulkSelectedItems = new Set();

window.toggleSelectAll = function() {
    const icon = document.getElementById('icon-bulk-select');
    
    if (window.currentItemsData) {
        let visibleCount = 0;
        let selectedVisibleCount = 0;
        let visibleIndices = [];
        
        window.currentItemsData.forEach((_, i) => {
            const card = document.getElementById('item-card-' + i);
            if (card && card.style.display !== 'none') {
                visibleCount++;
                visibleIndices.push(i);
                if (window.bulkSelectedItems.has(i)) {
                    selectedVisibleCount++;
                }
            }
        });
        
        if (visibleCount > 0 && selectedVisibleCount === visibleCount) {
            // All visible are selected, so deselect them all
            visibleIndices.forEach(i => window.bulkSelectedItems.delete(i));
            if (icon) icon.textContent = 'check_box_outline_blank';
        } else {
            // Select all visible
            visibleIndices.forEach(i => window.bulkSelectedItems.add(i));
            if (icon) icon.textContent = 'check_box';
        }
        
        // Update all cards UI
        window.currentItemsData.forEach((_, i) => {
            const isSelected = window.bulkSelectedItems.has(i);
            const iconCb = document.getElementById('item-check-icon-' + i);
            if (iconCb) {
                iconCb.textContent = isSelected ? 'check_box' : 'check_box_outline_blank';
                iconCb.className = isSelected ? 'material-symbols-outlined text-[#aac7ff]' : 'material-symbols-outlined text-white/20';
            }
            const card = document.getElementById('item-card-' + i);
            if (card) card.style.border = isSelected ? '1px solid #aac7ff' : '1px solid rgba(255,255,255,0.05)';
        });
    }
    
    window.updateBulkUI();
};

window.toggleSelectItem = function(e, i) {
    e.stopPropagation(); // prevent card click
    
    if (window.bulkSelectedItems.has(i)) {
        window.bulkSelectedItems.delete(i);
    } else {
        window.bulkSelectedItems.add(i);
    }
    
    const isSelected = window.bulkSelectedItems.has(i);
    const iconCb = document.getElementById('item-check-icon-' + i);
    if (iconCb) {
        iconCb.textContent = isSelected ? 'check_box' : 'check_box_outline_blank';
        iconCb.className = isSelected ? 'material-symbols-outlined text-[#aac7ff]' : 'material-symbols-outlined text-white/20';
    }
    const card = document.getElementById('item-card-' + i);
    if (card) card.style.border = isSelected ? '1px solid #aac7ff' : '1px solid rgba(255,255,255,0.05)';
    
    window.updateBulkUI();
};

window.updateBulkUI = function() {
    const el = document.getElementById('bulk-selected-count');
    if (el) el.textContent = `${window.bulkSelectedItems.size} Terpilih`;
    
    const bar = document.getElementById('bulk-action-bar');
    if (bar) {
        if (window.bulkSelectedItems.size > 0) bar.classList.remove('hidden');
        else bar.classList.add('hidden');
    }
    
    const icon = document.getElementById('icon-bulk-select');
    if (icon) {
        if (window.currentItemsData && window.currentItemsData.length > 0 && window.bulkSelectedItems.size === window.currentItemsData.length) {
            icon.textContent = 'check_box';
        } else {
            icon.textContent = 'check_box_outline_blank';
        }
    }
};

window.openInspection = function(index) {
    window.isBulkInspection = false;
    const item = window.currentItemsData[index];
    if (!item) return;
    
    window.currentInspectionItem = item;
    window.currentInspectionIndex = index;
    const status = item.status_inspeksi || '';
    
    document.getElementById('panel-inspection-title').textContent = item.nama_material || 'Detail Barang';
    document.getElementById('panel-inspection-subtitle').textContent = item.nomor_kontainer || currentContainer;
    
    // Check if we are in Sampling Tab
    const isSamplingTab = document.querySelector('.nav-item.active')?.getAttribute('data-tab') === 'tab-sampling';

    let photos = [];
    if (!isSamplingTab && item.foto_inspeksi) { 
        try { photos = JSON.parse(item.foto_inspeksi); } catch(_) { photos = [item.foto_inspeksi]; } 
    }
    window.existingPhotos = photos;
    window.newPhotoFiles = [];

    const safeNama = escapeHtml(item.nama_material || 'Tanpa Nama');
    const safeKet = escapeHtml(item.keterangan || '');
    
    // Parse existing jumlah rusak dari keterangan jika ada
    let existingRusak = '';
    if (item.keterangan && item.keterangan.includes('HASIL SAMPLING:')) {
        const m = item.keterangan.match(/HASIL SAMPLING:\s*(\d+)/);
        if (m) existingRusak = m[1];
    }

    // Render Detail like Screenshot 3 (Big text card with index on left, qty badge on right)
    let detailHTML = `
<div class="rounded-[20px] p-5 mb-5 bg-[#1C212D] border border-white/5" style="min-height: 200px;">
    <div class="flex items-start gap-4">
        <span class="text-white/70 text-[16px] font-medium pt-1">${index + 1}</span>
        <div class="flex-1 text-[16px] text-white/90 leading-relaxed font-medium whitespace-pre-wrap">${safeNama}${safeKet ? '\n' + safeKet : ''}</div>
        <div class="shrink-0 bg-[#3B4966] text-[#AAC7FF] px-3 py-1 rounded-[10px] text-[14px] font-bold mt-1">
            ${escapeHtml(item.jumlah_data) || '-'}
        </div>
    </div>
</div>
<div id="inspeksi-photos-preview" class="flex flex-wrap gap-2 mb-32"></div>`;

    // Form HTML
    let formHTML = '';
    
    if (isSamplingTab) {
        formHTML = `
        <div class="fixed bottom-0 inset-x-0 w-full p-4 flex flex-col gap-3 z-50 pointer-events-auto bg-[#11141C] border-t border-white/10" style="padding-bottom: calc(1rem + env(safe-area-inset-bottom));">
            <div class="flex gap-2">
                <label class="bg-[#2A2D36] text-[#84A9FF] p-3.5 rounded-xl border border-white/5 flex items-center justify-center cursor-pointer active:scale-95 transition-transform">
                    <span class="material-symbols-outlined">photo_camera</span>
                    <input type="file" accept="image/*" capture="environment" multiple class="hidden" onchange="handlePhotoSelect(event)">
                </label>
                <input type="number" id="inspeksi-jumlah-rusak" value="${existingRusak}" placeholder="Jumlah Rusak (Isi 0 jika aman)" class="flex-1 bg-[#2A2D36] text-white px-4 py-3 rounded-xl text-[15px] outline-none placeholder-white/40 border border-white/5">
            </div>
            <button id="btn-submit-sampling" onclick="submitInspection()" class="w-full bg-[#4ADE80] text-[#001D40] font-bold py-3.5 rounded-xl text-[15px] shadow-lg transition-all active:scale-[0.98] flex items-center justify-center gap-2">
                <span class="material-symbols-outlined">save</span> Simpan Hasil Sampling
            </button>
        </div>`;
    } else {
        formHTML = `
<!-- Full screen backdrop overlay for SpeedDial -->
<div id="speed-dial-overlay" class="fixed inset-0 bg-black/60 z-40 hidden transition-opacity opacity-0" onclick="toggleSpeedDial()"></div>

<div class="fixed bottom-0 inset-x-0 w-full p-4 flex items-end justify-between z-50 pointer-events-none" style="padding-bottom: calc(1rem + env(safe-area-inset-bottom));">
    <!-- Status Dropdown and Jumlah Rusak Input (pointer-events-auto) -->
    <div class="flex-1 mr-4 pointer-events-auto mb-2 flex flex-col gap-2">
        
        <div id="sampling-input-container" class="relative bg-[#1C212D] border border-white/10 rounded-xl transition-all duration-300 ${status === 'Tidak Perlu Dicek' ? 'hidden' : ''}">
            <input type="number" id="inspeksi-jumlah-rusak" value="${existingRusak}" placeholder="Jumlah Rusak / Cacat" class="w-full bg-transparent text-white px-4 py-3 text-[14px] outline-none placeholder-white/40">
        </div>

        <div class="relative bg-[#1C212D] border border-white/10 rounded-xl">
            <select id="inspeksi-status" class="w-full bg-transparent text-white p-4 pr-10 text-[15px] outline-none cursor-pointer appearance-none">
                <option value="" disabled ${!status ? 'selected' : ''}>${status === 'Tidak Perlu Dicek' ? 'Tidak Perlu Dicek' : 'Pilih Status...'}</option>
                <option value="Sesuai" ${status === 'Sesuai' ? 'selected' : ''}>Sesuai / 合格</option>
                <option value="Tidak Sesuai" ${status === 'Tidak Sesuai' ? 'selected' : ''}>Tidak Sesuai / 不合格</option>
                <option value="Perlu Sampling" ${status === 'Perlu Sampling' ? 'selected' : ''}>Perlu Sampling</option>
            </select>
            <span class="material-symbols-outlined absolute right-4 top-4 text-white/50 pointer-events-none">expand_more</span>
        </div>
    </div>

    <!-- Speed Dial FAB (pointer-events-auto) -->
    <div class="relative pointer-events-auto flex flex-col items-end justify-end pb-2">
        <!-- Menu Items (hidden by default) -->
        <div id="speed-dial-menu" class="hidden flex-col items-end gap-4 mb-4 transition-all">
            

            <button onclick="setSkipItem()" class="flex items-center gap-4 active:scale-95 transition-transform">
                <span class="bg-[#2A2D36] text-white/80 px-4 py-2 rounded-lg text-[14px] font-medium shadow-md">skip_item</span>
                <div class="w-12 h-12 rounded-full bg-[#FCD34D] text-black flex items-center justify-center shadow-lg"><span class="material-symbols-outlined text-[24px]">block</span></div>
            </button>

            <label class="flex items-center gap-4 cursor-pointer active:scale-95 transition-transform">
                <span class="bg-[#2A2D36] text-white/80 px-4 py-2 rounded-lg text-[14px] font-medium shadow-md">Buka Kamera</span>
                <div class="w-12 h-12 rounded-full bg-white text-[#84A9FF] flex items-center justify-center shadow-lg"><span class="material-symbols-outlined text-[24px]">photo_camera</span></div>
                <input type="file" accept="image/*" capture="environment" multiple class="hidden" onchange="handlePhotoSelect(event); window.toggleSpeedDial();">
            </label>

            <label class="flex items-center gap-4 cursor-pointer active:scale-95 transition-transform">
                <span class="bg-[#2A2D36] text-white/80 px-4 py-2 rounded-lg text-[14px] font-medium shadow-md">Pilih dari Galeri</span>
                <div class="w-12 h-12 rounded-full bg-white text-[#84A9FF] flex items-center justify-center shadow-lg"><span class="material-symbols-outlined text-[24px]">photo_library</span></div>
                <input type="file" id="inspeksi-upload" accept="image/*" multiple class="hidden" onchange="handlePhotoSelect(event); window.toggleSpeedDial();">
            </label>

            <button onclick="submitInspection()" class="flex items-center gap-4 active:scale-95 transition-transform">
                <span class="bg-[#2A2D36] text-white/80 px-4 py-2 rounded-lg text-[14px] font-medium shadow-md">save_upload</span>
                <div class="w-12 h-12 rounded-full bg-[#4ADE80] text-white flex items-center justify-center shadow-lg"><span class="material-symbols-outlined text-[24px]">cloud_upload</span></div>
            </button>
            
        </div>
        
        <!-- Main FAB -->
        <button onclick="window.toggleSpeedDial()" id="fab-main" class="w-14 h-14 rounded-full bg-[#84A9FF] text-[#001D40] shadow-xl flex items-center justify-center transition-transform active:scale-90 relative z-50">
            <span class="material-symbols-outlined text-[28px] transition-transform duration-300" id="fab-icon">menu</span>
        </button>
    </div>
</div>
`;
    }

    document.getElementById('inspection-content').innerHTML = detailHTML + formHTML;
    
    if (!isSamplingTab) {
        // Add event listener to toggle input visibility based on status
        const statusDropdown = document.getElementById('inspeksi-status');
        if (statusDropdown) {
            statusDropdown.addEventListener('change', function() {
                const sdContainer = document.getElementById('sampling-input-container');
                if (this.value === 'Tidak Perlu Dicek') {
                    sdContainer.classList.add('hidden');
                } else {
                    sdContainer.classList.remove('hidden');
                }
            });
        }
    }

    renderPhotosPreview();
    openPanel('panel-inspection');
};

window.toggleSpeedDial = function() {
    const menu = document.getElementById('speed-dial-menu');
    const icon = document.getElementById('fab-icon');
    const fab = document.getElementById('fab-main');
    const overlay = document.getElementById('speed-dial-overlay');
    
    if (menu.classList.contains('hidden')) {
        menu.classList.remove('hidden');
        menu.classList.add('flex');
        icon.innerText = 'close';
        icon.style.transform = 'rotate(90deg)';
        fab.style.backgroundColor = '#AAC7FF';
        
        if(overlay) {
            overlay.classList.remove('hidden');
            setTimeout(() => overlay.classList.remove('opacity-0'), 10);
        }
    } else {
        menu.classList.add('hidden');
        menu.classList.remove('flex');
        icon.innerText = 'menu';
        icon.style.transform = 'rotate(0deg)';
        fab.style.backgroundColor = '#84A9FF';
        
        if(overlay) {
            overlay.classList.add('opacity-0');
            setTimeout(() => overlay.classList.add('hidden'), 300);
        }
    }
};

window.setSkipItem = function() {
    const statusSelect = document.getElementById('inspeksi-status');
    if(statusSelect) {
        statusSelect.innerHTML = '<option value="Tidak Perlu Dicek" selected>Tidak Perlu Dicek</option>';
    }
    submitInspection();
};

window.setPerluSampling = function() {
    const statusSelect = document.getElementById('inspeksi-status');
    if(statusSelect) {
        // Ensure the option exists
        if (!statusSelect.querySelector('option[value="Perlu Sampling"]')) {
            statusSelect.insertAdjacentHTML('beforeend', '<option value="Perlu Sampling">Perlu Sampling</option>');
        }
        statusSelect.value = "Perlu Sampling";
    }
    submitInspection();
};

window.compressImage = function(file) {
    return new Promise((resolve) => {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = event => {
            const img = new Image();
            img.src = event.target.result;
            img.onload = () => {
                const canvas = document.createElement('canvas');
                let width = img.width;
                let height = img.height;
                const MAX = 1280;
                if (width > height && width > MAX) {
                    height *= MAX / width;
                    width = MAX;
                } else if (height > MAX) {
                    width *= MAX / height;
                    height = MAX;
                }
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, width, height);
                canvas.toBlob(blob => {
                    resolve(new File([blob], file.name, { type: 'image/jpeg' }));
                }, 'image/jpeg', 0.75); // Compress quality
            };
        };
    });
};

window.handlePhotoSelect = async function(event) {
    const files = Array.from(event.target.files || []);
    const container = document.getElementById('inspeksi-photos-preview');
    if (container && files.length > 0) {
        container.innerHTML = '<p class="text-white/50 text-[12px] italic animate-pulse">Memproses gambar...</p>';
    }

    const processed = await Promise.all(
        files.map(file => (file.type.startsWith('image/') ? compressImage(file) : Promise.resolve(file)))
    );
    window.newPhotoFiles.push(...processed);
    renderPhotosPreview();
};

window.removeExistingPhoto = function(index) {
    window.existingPhotos.splice(index, 1);
    renderPhotosPreview();
};

window.removeNewPhoto = function(index) {
    window.newPhotoFiles.splice(index, 1);
    renderPhotosPreview();
};

window._activeObjectUrls = []; // Track object URLs for cleanup

window.renderPhotosPreview = function() {
    const container = document.getElementById('inspeksi-photos-preview');
    if (!container) return;
    
    // Revoke previous object URLs to prevent memory leak
    if (window._activeObjectUrls.length > 0) {
        window._activeObjectUrls.forEach(url => URL.revokeObjectURL(url));
        window._activeObjectUrls = [];
    }
    
    let html = '';
    window.existingPhotos.forEach((url, i) => {
        html += `<div class="relative w-20 h-20"><img src="${url}" class="w-full h-full object-cover rounded-lg border border-white/10"><button onclick="removeExistingPhoto(${i})" class="absolute -top-2 -right-2 bg-red-500 text-white rounded-full w-6 h-6 flex items-center justify-center shadow-lg"><span class="material-symbols-outlined text-[14px]">close</span></button></div>`;
    });
    window.newPhotoFiles.forEach((file, i) => {
        const objectUrl = URL.createObjectURL(file);
        window._activeObjectUrls.push(objectUrl); // Track for cleanup
        html += `<div class="relative w-20 h-20"><img src="${objectUrl}" class="w-full h-full object-cover rounded-lg border border-[#aac7ff]/50 opacity-80"><button onclick="removeNewPhoto(${i})" class="absolute -top-2 -right-2 bg-red-500 text-white rounded-full w-6 h-6 flex items-center justify-center shadow-lg"><span class="material-symbols-outlined text-[14px]">close</span></button></div>`;
    });
    
    if(window.existingPhotos.length === 0 && window.newPhotoFiles.length === 0) {
        container.innerHTML = '<p class="text-white/30 text-[12px] italic">Belum ada foto yang ditambahkan.</p>';
    } else {
        container.innerHTML = html;
    }
};

window.submitInspection = async function() {
    const isSamplingTab = document.querySelector('.nav-item.active')?.getAttribute('data-tab') === 'tab-sampling';
    let status = document.getElementById('inspeksi-status')?.value;
    
    if (isSamplingTab) {
        const rusakVal = document.getElementById('inspeksi-jumlah-rusak')?.value.trim();
        if (rusakVal === '') return alert('Silakan isi jumlah barang rusak. (Ketik 0 jika semua barang aman/sesuai).');
        status = parseInt(rusakVal) > 0 ? 'Tidak Sesuai' : 'Sesuai';
        if (window.existingPhotos.length === 0 && window.newPhotoFiles.length === 0) {
            return alert('Mohon sertakan setidaknya 1 foto dokumentasi hasil sampling.');
        }
    } else {
        if (!status) return alert('Silakan pilih status inspeksi terlebih dahulu.');
        if (status !== 'Tidak Perlu Dicek' && window.existingPhotos.length === 0 && window.newPhotoFiles.length === 0) {
            return alert('Status "Sesuai" atau "Tidak Sesuai" mewajibkan setidaknya 1 foto dokumentasi.');
        }
    }

    const btn = isSamplingTab ? document.getElementById('btn-submit-sampling') : document.getElementById('fab-main'); // Visual feedback on FAB if needed
    let originalHtml = '';
    if (btn) {
        originalHtml = btn.innerHTML;
        btn.innerHTML = '<span class="material-symbols-outlined animate-spin text-[28px]">sync</span>';
        btn.style.opacity = '0.7';
    }

    try {
        let allPhotoUrls = [...window.existingPhotos];
        
        // Upload new photos in parallel
        if (window.newPhotoFiles.length > 0) {
            const itemForPhotoName = window.isBulkInspection
                ? window.currentItemsData[Array.from(window.bulkSelectedItems)[0]]
                : window.currentInspectionItem;
            const ts = Date.now();
            const safeCont = (itemForPhotoName?.nomor_kontainer || 'kontainer').replace(/[^a-zA-Z0-9_-]/g, '_');

            const uploadedUrls = await Promise.all(
                window.newPhotoFiles.map(async (file, i) => {
                    const fileName = `${ts}_${safeCont}_${i}.jpg`;
                    const storagePath = `inspeksi/${fileName}`;
                    const { error: uploadErr } = await supabase.storage
                        .from('inspeksi_foto')
                        .upload(storagePath, file, { cacheControl: '3600', upsert: true });
                    if (uploadErr) throw uploadErr;
                    return supabase.storage.from('inspeksi_foto').getPublicUrl(storagePath).data.publicUrl;
                })
            );
            allPhotoUrls.push(...uploadedUrls);
        }

        // Update DB
        const currentProfile = window.currentProfile;
        const updatePayloadBase = {
            status_inspeksi: status,
            foto_inspeksi: JSON.stringify(allPhotoUrls),
            tanggal_inspeksi: new Date().toISOString(),
            id_staf: currentProfile?.id_number || '',
            nama_staf: currentProfile?.nama || window.currentUser?.email || ''
        };
        
        const jumlahRusakInput = document.getElementById('inspeksi-jumlah-rusak');
        let jumlahRusakVal = '';
        if (jumlahRusakInput) {
            const container = document.getElementById('sampling-input-container');
            if (!container || !container.classList.contains('hidden')) {
                jumlahRusakVal = jumlahRusakInput.value.trim();
            }
        }

        const getNewKeterangan = (item) => {
            let newKet = item.keterangan || '';
            newKet = newKet.replace(/HASIL SAMPLING:\s*\d+/g, '').trim();
            if (jumlahRusakVal) {
                newKet += (newKet ? '\n' : '') + `HASIL SAMPLING: ${jumlahRusakVal}`;
            }
            return newKet.trim();
        };

        if (window.isBulkInspection) {
            // BULK UPDATE (grouped by identical payload using .in('id', ids))
            const selectedIndexes = Array.from(window.bulkSelectedItems);
            const payloadGroups = new Map();

            for (let i = 0; i < selectedIndexes.length; i++) {
                const originalIndex = selectedIndexes[i];
                const item = window.currentItemsData[originalIndex];
                const ket = getNewKeterangan(item);
                const targetIds = item.ids && item.ids.length > 0 ? item.ids : [item.id];

                if (!payloadGroups.has(ket)) payloadGroups.set(ket, []);
                payloadGroups.get(ket).push(...targetIds);

                const currentUpdate = { ...updatePayloadBase, keterangan: ket };
                const updatedItem = { ...item, ...currentUpdate };
                setTimeout(() => window.pushToWecom(null, updatedItem, originalIndex), i * 200 + 100);
            }

            const updatePromises = Array.from(payloadGroups.entries()).map(([ket, ids]) =>
                supabase.from('penerimaan_kapal')
                    .update({ ...updatePayloadBase, keterangan: ket })
                    .in('id', ids)
            );
            const results = await Promise.all(updatePromises);
            for (const res of results) {
                if (res.error) throw res.error;
            }

            window.bulkSelectedItems.clear();
            window.updateBulkUI();
        } else {
            // SINGLE UPDATE
            const item = window.currentInspectionItem;
            const currentUpdate = { ...updatePayloadBase, keterangan: getNewKeterangan(item) };

            let dbError = null;
            if (item.ids && item.ids.length > 0) {
                const { error } = await supabase.from('penerimaan_kapal').update(currentUpdate).in('id', item.ids);
                dbError = error;
            } else {
                const { error } = await supabase.from('penerimaan_kapal').update(currentUpdate).eq('id', item.id);
                dbError = error;
            }
            if (dbError) throw dbError;

            const updatedItem = { ...item, ...currentUpdate };
            setTimeout(() => pushToWecom(null, updatedItem), 100);
        }

        // Tampilkan pesan sukses & update UI state
        overviewLoaded = false;
        shipsLoaded = false;
        updateSamplingBadge();

        if (btn) {
            if (isSamplingTab) {
                btn.innerHTML = '<span class="material-symbols-outlined">check_circle</span> Berhasil Disimpan!';
            } else {
                btn.innerHTML = '<span class="material-symbols-outlined text-[26px]">check</span>';
            }
            btn.style.background = '#10B981';
            btn.style.color = '#fff';
        }

        setTimeout(() => {
            closePanel('panel-inspection');
            
            // Refresh list barang berdasarkan konteks asal UI
            const isPanelItemsVisible = !document.getElementById('panel-items').classList.contains('hidden');
            if (isPanelItemsVisible && window.currentContainer) {
                window.openContainer(window.currentContainer);
            } else {
                const activeTab = document.querySelector('.nav-item.active')?.getAttribute('data-tab');
                if (activeTab === 'tab-sampling') {
                    if (typeof loadSampling === 'function') loadSampling();
                } else if (activeTab === 'tab-armada' && window.currentShipRaw) {
                    window.openShip(window.currentShipRaw, window.currentShipClean);
                } else if (activeTab === 'tab-overview') {
                    loadOverview();
                }
            }
        }, 1200);

    } catch (e) {
        console.error(e);
        alert('Gagal menyimpan inspeksi: ' + e.message);
        if (btn) {
            btn.innerHTML = originalHtml;
            btn.disabled = false;
            btn.style.opacity = '1';
        }
    }
};

window.bulkSetPerluSampling = async function() {
    if (!window.bulkSelectedItems || window.bulkSelectedItems.size === 0) return;
    
    const btn = document.getElementById('btn-bulk-sampling');
    const originalHtml = btn.innerHTML;
    btn.innerHTML = '<span class="material-symbols-outlined animate-spin text-[20px]">sync</span>';
    btn.style.opacity = '0.7';
    
    try {
        const currentProfile = window.currentProfile;
        const updatePayloadBase = {
            status_inspeksi: 'Perlu Sampling',
            tanggal_inspeksi: new Date().toISOString(),
            id_staf: currentProfile?.id_number || '',
            nama_staf: currentProfile?.nama || window.currentUser?.email || ''
        };

        const selectedIndexes = Array.from(window.bulkSelectedItems);
        const idsToUpdate = [];

        for (let i = 0; i < selectedIndexes.length; i++) {
            const originalIndex = selectedIndexes[i];
            const item = window.currentItemsData[originalIndex];
            if (!item) continue;
            idsToUpdate.push(item.id);
            const updatedItem = { ...item, ...updatePayloadBase };
            setTimeout(() => { if (typeof window.pushToWecom === 'function') window.pushToWecom(null, updatedItem, originalIndex); }, i * 200 + 100);
        }

        if (idsToUpdate.length > 0) {
            const { error } = await supabase.from('penerimaan_kapal')
                .update(updatePayloadBase)
                .in('id', idsToUpdate);
            if (error) throw error;
        }
        
        window.bulkSelectedItems.clear();
        window.updateBulkUI();
        overviewLoaded = false;
        shipsLoaded = false;
        updateSamplingBadge();
        
        // Refresh the current items list
        setTimeout(() => {
            const isPanelItemsVisible = !document.getElementById('panel-items').classList.contains('hidden');
            if (isPanelItemsVisible && window.currentContainer) {
                window.openContainer(window.currentContainer);
            } else {
                const activeTab = document.querySelector('.nav-item.active')?.getAttribute('data-tab');
                if (activeTab === 'tab-sampling') {
                    if (typeof loadSampling === 'function') loadSampling();
                } else if (activeTab === 'tab-armada' && window.currentShipRaw) {
                    window.openShip(window.currentShipRaw, window.currentShipClean);
                } else if (activeTab === 'tab-overview') {
                    loadOverview();
                }
            }
        }, 300);
        
    } catch(err) {
        console.error(err);
        alert('Gagal set Perlu Sampling: ' + err.message);
    } finally {
        if (btn) {
            btn.innerHTML = originalHtml;
            btn.style.opacity = '1';
        }
    }
};

window.pushToWecom = async function(btnElement, itemData, specificItemIndex = null) {
    const item = itemData || window.currentInspectionItem;
    if (!item) return;
    
    // Construct WeCom payload exactly like mobile app
    let noKapal = '';
    if (item.nama_file) {
        const cleanFileName = item.nama_file.replace('.xlsx', '').replace('.xls', '');
        const match = cleanFileName.match(/\d+/);
        noKapal = match ? match[0] : cleanFileName;
    }
    
    let wecomStatus = '';
    if (item.status_inspeksi === 'Sesuai') wecomStatus = '[Sesuai / 合格]';
    else if (item.status_inspeksi === 'Tidak Sesuai') wecomStatus = '[Tidak Sesuai / 不合格]';
    else if (item.status_inspeksi === 'Tidak Perlu Dicek') wecomStatus = '[Barang Tidak Perlu Dicek / 物品无需检查]';
    
    const itemNum = typeof specificItemIndex === 'number' ? (specificItemIndex + 1) : (typeof window.currentInspectionIndex === 'number' ? (window.currentInspectionIndex + 1) : '');
    const stafText = item.id_staf ? `${item.nama_staf}/${item.id_staf}` : (item.nama_staf || 'Staf Web');
    const text = `v${noKapal} ${item.nomor_kontainer || currentContainer} ${itemNum} ${wecomStatus}`.replace(/\s+/g, ' ').trim();
    const fullText = `${stafText}\n${text}`;
    
    let photos = [];
    if (item.foto_inspeksi) { try { photos = JSON.parse(item.foto_inspeksi); } catch(_) { photos = [item.foto_inspeksi]; } }

    const payload = {
        text: fullText,
        imageUrls: photos
    };

    try {
        let originalHtml = '';
        if (btnElement) {
            originalHtml = btnElement.innerHTML;
            btnElement.innerHTML = '<span class="material-symbols-outlined animate-spin">sync</span> Mengirim...';
            btnElement.disabled = true;
        }

        const { error } = await supabase.from('wecom_queue').insert({ payload: payload });
        if (error) throw error;
        
        if (btnElement) {
            btnElement.innerHTML = '<span class="material-symbols-outlined">check_circle</span> Antrean Masuk';
            btnElement.style.background = '#10B981';
            btnElement.style.color = '#fff';
            setTimeout(() => { btnElement.innerHTML = originalHtml; btnElement.disabled = false; btnElement.style.background = '#003064'; btnElement.style.color = '#aac7ff'; }, 3000);
        }
    } catch (e) {
        console.error(e);
        alert('Gagal mengirim ke WeCom: ' + e.message);
    }
};

// ── PROFIL ──
function loadProfileUI() {
    const el = document.getElementById('tab-profil');
    const nama = escapeHtml(currentProfile?.nama || currentUser?.email || 'Tanpa Nama');
    const idNum = escapeHtml(currentProfile?.id_number || '-');
    const role = escapeHtml((currentProfile?.role || 'staf').toUpperCase());
    const avatarRaw = currentUser?.user_metadata?.avatar_url;
    const avatar = (typeof avatarRaw === 'string' && /^https?:\/\//i.test(avatarRaw)) ? escapeHtml(avatarRaw) : '';
    const isLight = document.documentElement.classList.contains('light-theme');
    const themeIcon = isLight ? 'dark_mode' : 'light_mode';
    const themeColor = isLight ? 'text-indigo-400' : 'text-yellow-500';
    const themeText = isLight ? 'Mode Gelap' : 'Mode Terang';

    el.innerHTML = `<div class="flex flex-col gap-5 pb-[120px]">
<div class="flex flex-col items-center gap-3 pt-4 pb-2">
<div class="w-24 h-24 rounded-full border-2 border-white/20 flex items-center justify-center overflow-hidden shrink-0" style="background:rgba(170,199,255,0.1)">${avatar?`<img src="${avatar}" class="w-full h-full object-cover">`:'<span class="material-symbols-outlined text-[50px] text-[#aac7ff]">person</span>'}</div>
<div class="text-center"><p class="text-white font-bold text-[20px]">${nama}</p><p class="text-white/50 text-[13px] mt-1">ID: ${idNum} | ${role}</p></div>
</div>
<div class="glass-card overflow-hidden">
<button class="w-full flex items-center gap-4 p-4 active:bg-white/5 transition-colors" onclick="showChangeNameDialog()"><span class="material-symbols-outlined text-blue-300">person_outline</span><span class="text-white font-semibold text-[14px] flex-1 text-left">Ganti Nama</span><span class="material-symbols-outlined text-white/30">chevron_right</span></button>
<div class="h-px bg-white/5 mx-4"></div>
<button class="w-full flex items-center gap-4 p-4 active:bg-white/5 transition-colors" onclick="showChangePasswordDialog()"><span class="material-symbols-outlined text-blue-300">lock_outline</span><span class="text-white font-semibold text-[14px] flex-1 text-left">Ganti Password</span><span class="material-symbols-outlined text-white/30">chevron_right</span></button>
<div class="h-px bg-white/5 mx-4"></div>
<button class="w-full flex items-center gap-4 p-4 active:bg-white/5 transition-colors" onclick="linkGoogleAccount()"><img src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg" class="w-6 h-6"><span class="text-white font-semibold text-[14px] flex-1 text-left">Tautkan Akun Google</span><span class="material-symbols-outlined text-white/30">chevron_right</span></button>
<div class="h-px bg-white/5 mx-4"></div>
<button class="w-full flex items-center gap-4 p-4 active:bg-white/5 transition-colors" onclick="toggleTheme()"><span class="material-symbols-outlined ${themeColor}" id="theme-icon">${themeIcon}</span><span class="text-white font-semibold text-[14px] flex-1 text-left" id="theme-text">${themeText}</span><span class="material-symbols-outlined text-white/30">chevron_right</span></button>
</div>
<div class="glass-card overflow-hidden"><button class="w-full flex items-center gap-4 p-4 active:bg-white/5 transition-colors" onclick="handleLogout()"><span class="material-symbols-outlined" style="color:#f87171">logout</span><span class="font-bold text-[14px]" style="color:#f87171">Keluar</span></button></div>
</div>`;
}

window.linkGoogleAccount = async function() {
    try {
        const { data, error } = await supabase.auth.linkIdentity({
            provider: 'google',
            options: { redirectTo: window.location.origin + '/staff.html' }
        });
        if (error) throw error;
        alert("Proses menautkan akun Google dimulai. Anda akan dialihkan...");
    } catch (e) {
        console.error(e);
        alert("Gagal menautkan akun Google: " + e.message);
    }
};

window.toggleTheme = function() {
    const htmlEl = document.documentElement;
    const isLight = htmlEl.classList.toggle('light-theme');
    htmlEl.classList.toggle('dark', !isLight);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', isLight ? '#F8FAFC' : '#10131b');
    
    // Save preference
    localStorage.setItem('theme', isLight ? 'light' : 'dark');
    
    // Update UI if in profile tab
    const icon = document.getElementById('theme-icon');
    const text = document.getElementById('theme-text');
    if (icon && text) {
        if (isLight) {
            icon.textContent = 'dark_mode';
            icon.classList.remove('text-yellow-500');
            icon.classList.add('text-indigo-400');
            text.textContent = 'Mode Gelap';
        } else {
            icon.textContent = 'light_mode';
            icon.classList.remove('text-indigo-400');
            icon.classList.add('text-yellow-500');
            text.textContent = 'Mode Terang';
        }
    }
};
window.handleLogout = async () => { if(confirm('Apakah Anda yakin ingin keluar?')) await logout(); };
window.showChangeNameDialog = () => {
    const n = prompt('Masukkan nama baru:', currentProfile?.nama||'');
    if (n && n.trim() && n.trim() !== currentProfile?.nama) {
        supabase.from('profiles').upsert({id:currentUser.id,nama:n.trim()}).then(({error}) => {
            if(error){alert('Gagal: '+error.message);return;}
            currentProfile.nama = n.trim(); loadProfileUI(); alert('Nama berhasil diubah!');
        });
    }
};
window.showChangePasswordDialog = () => {
    const p = prompt('Masukkan password baru:');
    if (p && p.trim().length >= 6) {
        supabase.auth.updateUser({password:p.trim()}).then(({error}) => {
            if(error){alert('Gagal: '+error.message);return;}
            alert('Password berhasil diubah!');
        });
    } else if (p !== null) alert('Password harus minimal 6 karakter.');
};

window.openBulkInspection = function() {
    if (window.bulkSelectedItems.size === 0) return alert('Pilih minimal 1 barang terlebih dahulu.');
    
    window.isBulkInspection = true;
    
    const count = window.bulkSelectedItems.size;
    document.getElementById('panel-inspection-title').textContent = `${count} Barang Terpilih`;
    document.getElementById('panel-inspection-subtitle').textContent = currentContainer;
    
    window.existingPhotos = [];
    window.newPhotoFiles = [];

    const isSamplingTab = document.querySelector('.nav-item.active')?.getAttribute('data-tab') === 'tab-sampling';
    let detailHTML = '';
    const selectedIndexes = Array.from(window.bulkSelectedItems);
    let existingRusak = '';
    
    selectedIndexes.forEach(index => {
        const item = window.currentItemsData[index];
        if (!item) return;
        const safeNama = escapeHtml(item.nama_material || 'Tanpa Nama');
        const safeKet = escapeHtml(item.keterangan || '');
        if (!existingRusak && item.keterangan && item.keterangan.includes('HASIL SAMPLING:')) {
            const m = item.keterangan.match(/HASIL SAMPLING:\s*(\d+)/);
            if (m) existingRusak = m[1];
        }
        
        detailHTML += `
<div class="rounded-[20px] p-5 mb-5 bg-[#1C212D] border border-white/5">
    <div class="flex items-start gap-4">
        <span class="text-white/70 text-[16px] font-medium pt-1">${index + 1}</span>
        <div class="flex-1 text-[16px] text-white/90 leading-relaxed font-medium whitespace-pre-wrap">${safeNama}${safeKet ? '\n' + safeKet : ''}</div>
        <div class="shrink-0 bg-[#3B4966] text-[#AAC7FF] px-3 py-1 rounded-[10px] text-[14px] font-bold mt-1">
            ${escapeHtml(item.jumlah_data) || '-'}
        </div>
    </div>
</div>`;
    });
    
    detailHTML += `<div id="inspeksi-photos-preview" class="flex flex-wrap gap-2 mb-32"></div>`;
    
    let formHTML = '';
    if (isSamplingTab) {
        formHTML = `
        <div class="fixed bottom-0 inset-x-0 w-full p-4 flex flex-col gap-3 z-50 pointer-events-auto bg-[#11141C] border-t border-white/10" style="padding-bottom: calc(1rem + env(safe-area-inset-bottom));">
            <div class="flex gap-2">
                <label class="bg-[#2A2D36] text-[#84A9FF] p-3.5 rounded-xl border border-white/5 flex items-center justify-center cursor-pointer active:scale-95 transition-transform">
                    <span class="material-symbols-outlined">photo_camera</span>
                    <input type="file" accept="image/*" capture="environment" multiple class="hidden" onchange="handlePhotoSelect(event)">
                </label>
                <input type="number" id="inspeksi-jumlah-rusak" value="${existingRusak}" placeholder="Jumlah Rusak (Isi 0 jika aman)" class="flex-1 bg-[#2A2D36] text-white px-4 py-3 rounded-xl text-[15px] outline-none placeholder-white/40 border border-white/5">
            </div>
            <button id="btn-submit-sampling" onclick="submitInspection()" class="w-full bg-[#4ADE80] text-[#001D40] font-bold py-3.5 rounded-xl text-[15px] shadow-lg transition-all active:scale-[0.98] flex items-center justify-center gap-2">
                <span class="material-symbols-outlined">save</span> Simpan Hasil Sampling
            </button>
        </div>`;
    } else {
        formHTML = `
<!-- Full screen backdrop overlay for SpeedDial -->
<div id="speed-dial-overlay" class="fixed inset-0 bg-black/60 z-40 hidden transition-opacity opacity-0" onclick="toggleSpeedDial()"></div>

<div class="fixed bottom-0 inset-x-0 w-full p-4 flex items-end justify-between z-50 pointer-events-none" style="padding-bottom: calc(1rem + env(safe-area-inset-bottom));">
    <!-- Status Dropdown (pointer-events-auto) -->
    <div class="flex-1 mr-4 pointer-events-auto mb-2">
        <div class="relative bg-[#1C212D] border border-white/10 rounded-xl">
            <select id="inspeksi-status" class="w-full bg-transparent text-white p-4 pr-10 text-[15px] outline-none cursor-pointer appearance-none">
                <option value="" disabled selected>Pilih Status...</option>
                <option value="Sesuai">Sesuai / 合格</option>
                <option value="Tidak Sesuai">Tidak Sesuai / 不合格</option>
                <option value="Perlu Sampling">Perlu Sampling</option>
            </select>
            <span class="material-symbols-outlined absolute right-4 top-4 text-white/50 pointer-events-none">expand_more</span>
        </div>
    </div>

    <!-- Speed Dial FAB (pointer-events-auto) -->
    <div class="relative pointer-events-auto flex flex-col items-end justify-end pb-2">
        <!-- Menu Items (hidden by default) -->
        <div id="speed-dial-menu" class="hidden flex-col items-end gap-4 mb-4 transition-all">
            

            <button onclick="setSkipItem()" class="flex items-center gap-4 active:scale-95 transition-transform">
                <span class="bg-[#2A2D36] text-white/80 px-4 py-2 rounded-lg text-[14px] font-medium shadow-md">skip_item</span>
                <div class="w-12 h-12 rounded-full bg-[#FCD34D] text-black flex items-center justify-center shadow-lg"><span class="material-symbols-outlined text-[24px]">block</span></div>
            </button>

            <label class="flex items-center gap-4 cursor-pointer active:scale-95 transition-transform">
                <span class="bg-[#2A2D36] text-white/80 px-4 py-2 rounded-lg text-[14px] font-medium shadow-md">Buka Kamera</span>
                <div class="w-12 h-12 rounded-full bg-white text-[#84A9FF] flex items-center justify-center shadow-lg"><span class="material-symbols-outlined text-[24px]">photo_camera</span></div>
                <input type="file" accept="image/*" capture="environment" multiple class="hidden" onchange="handlePhotoSelect(event); window.toggleSpeedDial();">
            </label>

            <label class="flex items-center gap-4 cursor-pointer active:scale-95 transition-transform">
                <span class="bg-[#2A2D36] text-white/80 px-4 py-2 rounded-lg text-[14px] font-medium shadow-md">Pilih dari Galeri</span>
                <div class="w-12 h-12 rounded-full bg-white text-[#84A9FF] flex items-center justify-center shadow-lg"><span class="material-symbols-outlined text-[24px]">photo_library</span></div>
                <input type="file" id="inspeksi-upload" accept="image/*" multiple class="hidden" onchange="handlePhotoSelect(event); window.toggleSpeedDial();">
            </label>

            <button onclick="submitInspection()" class="flex items-center gap-4 active:scale-95 transition-transform">
                <span class="bg-[#2A2D36] text-white/80 px-4 py-2 rounded-lg text-[14px] font-medium shadow-md">save_upload</span>
                <div class="w-12 h-12 rounded-full bg-[#4ADE80] text-white flex items-center justify-center shadow-lg"><span class="material-symbols-outlined text-[24px]">cloud_upload</span></div>
            </button>
            
        </div>
        
        <!-- Main FAB -->
        <button onclick="window.toggleSpeedDial()" id="fab-main" class="w-14 h-14 rounded-full bg-[#84A9FF] text-[#001D40] shadow-xl flex items-center justify-center transition-transform active:scale-90 relative z-50">
            <span class="material-symbols-outlined text-[28px] transition-transform duration-300" id="fab-icon">menu</span>
        </button>
    </div>
</div>
`;
    }

    document.getElementById('inspection-content').innerHTML = detailHTML + formHTML;
    renderPhotosPreview();
    openPanel('panel-inspection');
};

// ── MANAJEMEN AKUN (MOBILE ADMIN ONLY) ──
function initUserManagementMobile() {
    // Users are loaded on-demand when the 'tab-users' tab is clicked
    
    document.getElementById('btn-add-user-mobile')?.addEventListener('click', () => {
        openMobileModal(`
            <h3 class="text-white font-bold text-lg mb-4">Tambah Pengguna Baru</h3>
            <div class="flex flex-col gap-3">
                <input type="text" id="mu-nama" placeholder="Nama Lengkap" class="w-full bg-white/10 border border-white/20 rounded-xl px-4 py-3 text-white outline-none focus:border-white/40">
                <input type="email" id="mu-email" placeholder="Email" class="w-full bg-white/10 border border-white/20 rounded-xl px-4 py-3 text-white outline-none focus:border-white/40">
                <input type="password" id="mu-password" placeholder="Password (Min 6 karakter)" class="w-full bg-white/10 border border-white/20 rounded-xl px-4 py-3 text-white outline-none focus:border-white/40">
                <select id="mu-role" class="w-full bg-white/10 border border-white/20 rounded-xl px-4 py-3 text-white outline-none focus:border-white/40">
                    <option value="staff" class="text-black">Staff</option>
                    <option value="admin" class="text-black">Admin</option>
                </select>
                <div class="flex gap-2 mt-4">
                    <button onclick="closeMobileModal()" class="flex-1 py-3 rounded-xl font-bold text-white/70 active:bg-white/10">Batal</button>
                    <button onclick="submitAddUserMobile(this)" class="flex-1 py-3 rounded-xl font-bold bg-green-500 text-white active:bg-green-600">Simpan</button>
                </div>
            </div>
        `);
    });
}

async function loadUsersMobile() {
    const listEl = document.getElementById('user-list-mobile');
    if (!listEl) return;
    
    listEl.innerHTML = '<div class="text-center text-white/50 py-10"><span class="material-symbols-outlined animate-spin text-3xl">sync</span><p>Memuat Pengguna...</p></div>';
    
    const { data, error } = await supabase.from('profiles').select('*').order('created_at', { ascending: false });
    
    if (error) {
        listEl.innerHTML = `<div class="text-red-400 text-center py-6">${escapeHtml(error.message)}</div>`;
        return;
    }
    
    if (!data || data.length === 0) {
        listEl.innerHTML = `<div class="text-white/50 text-center py-6">Belum ada akun.</div>`;
        return;
    }
    
    const htmlChunks = data.map((u, idx) => {
        const isAdmin = u.role === 'admin';
        const isSelf = u.id === currentUser.id;
        return `
        <div class="glass-card p-4 flex flex-col gap-3" data-user-idx="${idx}">
            <div class="flex justify-between items-start">
                <div>
                    <h4 class="text-white font-bold text-[15px]">${escapeHtml(u.nama || 'Tanpa Nama')}</h4>
                    <p class="text-white/50 text-[12px]">${escapeHtml(u.email || '')}</p>
                </div>
                <span class="px-3 py-1 rounded-full text-[11px] font-bold ${isAdmin ? 'bg-primary-container text-on-primary-container' : 'bg-white/10 text-white'}">${isAdmin ? 'Admin' : 'Staff'}</span>
            </div>
            ${!isSelf ? `
            <div class="flex gap-2 mt-2">
                <button type="button" data-action="role" class="flex-1 py-2 rounded-xl text-[12px] font-bold bg-blue-500/20 text-blue-400 active:bg-blue-500/30 border border-blue-500/30">Ubah Role</button>
                <button type="button" data-action="reset" class="flex-1 py-2 rounded-xl text-[12px] font-bold bg-orange-500/20 text-orange-400 active:bg-orange-500/30 border border-orange-500/30">Reset Pass</button>
                <button type="button" data-action="delete" class="flex-1 py-2 rounded-xl text-[12px] font-bold bg-red-500/20 text-red-400 active:bg-red-500/30 border border-red-500/30">Hapus</button>
            </div>
            ` : '<div class="mt-2 text-white/30 text-[11px] italic">Ini adalah akun Anda saat ini</div>'}
        </div>
        `;
    });

    listEl.innerHTML = htmlChunks.join('');
    listEl.querySelectorAll('[data-user-idx]').forEach(card => {
        const u = data[Number(card.dataset.userIdx)];
        if (!u) return;
        card.querySelector('[data-action="role"]')?.addEventListener('click', () => window.changeRoleMobile(u.id, u.nama || 'Tanpa Nama', u.role));
        card.querySelector('[data-action="reset"]')?.addEventListener('click', () => window.resetPasswordMobile(u.id, u.nama || 'Tanpa Nama'));
        card.querySelector('[data-action="delete"]')?.addEventListener('click', () => window.deleteUserMobile(u.id, u.nama || 'Tanpa Nama'));
    });
}

window.openMobileModal = function(htmlContent) {
    const overlay = document.getElementById('mobile-modal-overlay');
    const content = document.getElementById('mobile-modal-content');
    content.innerHTML = htmlContent;
    overlay.classList.remove('hidden');
    // force reflow
    overlay.getBoundingClientRect();
    overlay.classList.remove('opacity-0');
    content.classList.remove('scale-95');
};

window.closeMobileModal = function() {
    const overlay = document.getElementById('mobile-modal-overlay');
    const content = document.getElementById('mobile-modal-content');
    overlay.classList.add('opacity-0');
    content.classList.add('scale-95');
    setTimeout(() => overlay.classList.add('hidden'), 200);
};

window.submitAddUserMobile = async function(btn) {
    const nama = document.getElementById('mu-nama').value.trim();
    const email = document.getElementById('mu-email').value.trim();
    const password = document.getElementById('mu-password').value;
    const role = document.getElementById('mu-role').value;
    
    if (!nama || !email || !password) return alert('Mohon isi semua field!');
    if (password.length < 6) return alert('Password minimal 6 karakter!');
    
    const origHtml = btn.innerHTML;
    btn.innerHTML = '<span class="material-symbols-outlined animate-spin text-sm">sync</span>';
    btn.disabled = true;
    
    try {
        const { error } = await supabase.rpc('admin_create_user', {
            email: email,
            password: password,
            raw_app_meta_data: { role: role },
            user_nama: nama
        });
        if (error) throw error;
        alert('Pengguna berhasil ditambahkan!');
        closeMobileModal();
        loadUsersMobile();
    } catch(err) {
        alert('Gagal: ' + err.message);
        btn.innerHTML = origHtml;
        btn.disabled = false;
    }
};

window.deleteUserMobile = async function(uid, nama) {
    if (!confirm(`Yakin ingin MENGHAPUS pengguna ${nama}?`)) return;
    try {
        const { error } = await supabase.rpc('admin_delete_user', { uid: uid });
        if (error) throw error;
        alert('Pengguna terhapus!');
        loadUsersMobile();
    } catch(err) {
        alert('Gagal menghapus: ' + err.message);
    }
};

window.resetPasswordMobile = function(uid, nama) {
    openMobileModal(`
        <h3 class="text-white font-bold text-lg mb-4">Reset Password</h3>
        <p class="text-white/70 text-sm mb-4">Masukkan password baru untuk <b>${escapeHtml(nama)}</b>:</p>
        <input type="password" id="mu-new-pass" placeholder="Password Baru (Min 6)" class="w-full bg-white/10 border border-white/20 rounded-xl px-4 py-3 text-white outline-none focus:border-white/40 mb-4">
        <div class="flex gap-2">
            <button type="button" id="btn-cancel-reset-mobile" class="flex-1 py-3 rounded-xl font-bold text-white/70 active:bg-white/10">Batal</button>
            <button type="button" id="btn-confirm-reset-mobile" class="flex-1 py-3 rounded-xl font-bold bg-orange-500 text-white active:bg-orange-600">Reset</button>
        </div>
    `);
    document.getElementById('btn-cancel-reset-mobile')?.addEventListener('click', window.closeMobileModal);
    document.getElementById('btn-confirm-reset-mobile')?.addEventListener('click', (e) => window.submitResetPassMobile(uid, e.currentTarget));
};

window.submitResetPassMobile = async function(uid, btn) {
    const pass = document.getElementById('mu-new-pass').value;
    if (pass.length < 6) return alert('Minimal 6 karakter');
    
    const origHtml = btn.innerHTML;
    btn.innerHTML = '<span class="material-symbols-outlined animate-spin text-sm">sync</span>';
    btn.disabled = true;
    
    try {
        const { error } = await supabase.rpc('admin_reset_password', {
            uid: uid,
            new_password: pass
        });
        if (error) throw error;
        alert('Password berhasil direset!');
        closeMobileModal();
    } catch(err) {
        alert('Gagal reset: ' + err.message);
        btn.innerHTML = origHtml;
        btn.disabled = false;
    }
};

window.changeRoleMobile = async function(uid, nama, currentRole) {
    const newRole = currentRole === 'admin' ? 'staf' : 'admin';
    if (!confirm(`Yakin ingin mengubah role ${nama} menjadi ${newRole.toUpperCase()}?`)) return;
    
    try {
        const { error } = await supabase.rpc('admin_change_role', { uid: uid, new_role: newRole });
        if (error) throw error;
        alert(`Role ${nama} berhasil diubah menjadi ${newRole.toUpperCase()}!`);
        loadUsersMobile();
    } catch(err) {
        alert('Gagal mengubah role: ' + err.message);
    }
};
