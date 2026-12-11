import { supabase } from '../supabaseClient.js';
import { logout } from '../auth.js';
import { initAIAssistant } from '../aiAssistant.js';
import { escapeHtml, fetchContainerSummaries } from '../utils.js';

const THEME_OVERRIDE_KEY = 'gentelella:theme-overrides';
const SIDEBAR_RAIL_KEY = 'gentelella:sidebar-rail';

const NAV_ITEMS = [
    {
        key: 'dashboard',
        href: 'dashboard.html',
        text: 'Dashboard',
        icon: '<svg class="icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="4" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="10" width="7" height="11" rx="1.5"/></svg>'
    },
    {
        key: 'kelola-kapal',
        href: 'kelola_kapal.html',
        text: 'Kelola Data Kapal',
        icon: '<svg class="icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 20a2.4 2.4 0 0 0 2 1 2.4 2.4 0 0 0 2-1 2.4 2.4 0 0 1 2-1 2.4 2.4 0 0 1 2 1 2.4 2.4 0 0 0 2 1 2.4 2.4 0 0 0 2-1 2.4 2.4 0 0 1 2-1 2.4 2.4 0 0 1 2 1 2.4 2.4 0 0 0 2 1 2.4 2.4 0 0 0 2-1"/><path d="M19 17 21 12H3l2 5"/><path d="M12 12V4l4 2-4 2"/></svg>'
    },
    {
        key: 'sampling',
        href: 'sampling.html',
        text: 'Daftar Sampel',
        icon: '<svg class="icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"/></svg>'
    },
    {
        key: 'user-management',
        href: 'user_management.html',
        text: 'User Management',
        adminOnly: true,
        icon: '<svg class="icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>'
    }
];

let toastHostEl = null;
let openPopoverEl = null;
let openPopoverTrigger = null;
let activeModalBackdrop = null;
let activeModalPrevFocus = null;
let cmdkBackdropEl = null;
let cmdkInputEl = null;
let cmdkListEl = null;
let cmdkFiltered = [];
let cmdkActiveIndex = 0;

let echartsPromise = null;
const activeCharts = [];

export function showToast(message, { variant = 'default', duration = 2600 } = {}) {
    if (!toastHostEl || !toastHostEl.isConnected) {
        toastHostEl = document.createElement('div');
        toastHostEl.className = 'toast-host';
        toastHostEl.setAttribute('role', 'status');
        toastHostEl.setAttribute('aria-live', 'polite');
        document.body.appendChild(toastHostEl);
    }
    const toast = document.createElement('div');
    toast.className = `toast toast-${variant}`;
    toast.textContent = message;
    toastHostEl.appendChild(toast);
    toast.getBoundingClientRect();
    toast.classList.add('show');

    const dismiss = () => {
        toast.classList.remove('show');
        toast.addEventListener('transitionend', () => toast.remove(), { once: true });
    };
    setTimeout(dismiss, duration);
    toast.addEventListener('click', dismiss);
}

function closePopover() {
    if (openPopoverEl) {
        openPopoverEl.remove();
        openPopoverTrigger?.setAttribute('aria-expanded', 'false');
        openPopoverEl = null;
        openPopoverTrigger = null;
    }
}

function positionPopover(popover, trigger) {
    const rect = trigger.getBoundingClientRect();
    popover.style.visibility = 'hidden';
    document.body.appendChild(popover);
    const width = popover.offsetWidth;
    const height = popover.offsetHeight;
    let top = rect.bottom + 6;
    let left = rect.right - width;
    if (top + height > window.innerHeight - 8) {
        top = rect.top - height - 6;
    }
    left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
    popover.style.top = `${Math.round(top)}px`;
    popover.style.left = `${Math.round(left)}px`;
    popover.style.visibility = '';
}

function openMenuPopover(trigger, items) {
    if (openPopoverTrigger === trigger) {
        closePopover();
        return;
    }
    closePopover();
    const menu = document.createElement('div');
    menu.className = 'menu-popover';
    menu.setAttribute('role', 'menu');

    items.forEach(item => {
        if (item === '-') {
            const sep = document.createElement('div');
            sep.className = 'menu-separator';
            menu.appendChild(sep);
            return;
        }
        if (item.header) {
            const hdr = document.createElement('div');
            hdr.style.cssText = 'padding:8px 12px;border-bottom:1px solid var(--border-color-light);margin-bottom:4px;';
            hdr.innerHTML = item.header;
            menu.appendChild(hdr);
            return;
        }
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'menu-item';
        btn.setAttribute('role', 'menuitem');
        btn.textContent = item.label;
        if (item.disabled) {
            btn.disabled = true;
            btn.style.opacity = '0.55';
            btn.style.cursor = 'default';
        }
        if (item.danger) {
            btn.style.color = 'var(--red, #d63939)';
        }
        btn.addEventListener('click', () => {
            if (item.disabled) return;
            closePopover();
            if (typeof item.action === 'function') item.action();
        });
        menu.appendChild(btn);
    });

    positionPopover(menu, trigger);
    openPopoverEl = menu;
    openPopoverTrigger = trigger;
    trigger.setAttribute('aria-expanded', 'true');
}

function openPanelPopover(trigger, contentEl, { className = '', width = 340 } = {}) {
    if (openPopoverTrigger === trigger) {
        closePopover();
        return;
    }
    closePopover();
    const panel = document.createElement('div');
    panel.className = `menu-popover menu-panel ${className}`.trim();
    panel.setAttribute('role', 'dialog');
    if (width) panel.style.width = `${width}px`;
    if (typeof contentEl === 'string') {
        panel.innerHTML = contentEl;
    } else {
        panel.appendChild(contentEl);
    }
    positionPopover(panel, trigger);
    openPopoverEl = panel;
    openPopoverTrigger = trigger;
    trigger.setAttribute('aria-expanded', 'true');
}

export function closeModal() {
    if (!activeModalBackdrop) return;
    const backdrop = activeModalBackdrop;
    backdrop.classList.remove('show');
    document.body.classList.remove('modal-open');
    const removeEl = () => {
        if (backdrop.isConnected) backdrop.remove();
    };
    backdrop.addEventListener('transitionend', removeEl, { once: true });
    setTimeout(removeEl, 260);
    activeModalBackdrop = null;
    if (activeModalPrevFocus && typeof activeModalPrevFocus.focus === 'function') {
        activeModalPrevFocus.focus();
    }
    activeModalPrevFocus = null;
}

export function openModal({ title = '', body = '', actions = [], size = 'md' } = {}) {
    closeModal();
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';

    const dialog = document.createElement('div');
    dialog.className = `modal-dialog modal-${size}`;
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    if (title) dialog.setAttribute('aria-label', title);

    const header = document.createElement('div');
    header.className = 'modal-header';
    header.innerHTML = `
        <h2 class="modal-title">${escapeHtml(title)}</h2>
        <button type="button" class="modal-close" aria-label="Tutup">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8"/></svg>
        </button>
    `;

    const bodyEl = document.createElement('div');
    bodyEl.className = 'modal-body';
    if (body instanceof HTMLElement) {
        bodyEl.appendChild(body);
    } else {
        bodyEl.innerHTML = body;
    }

    dialog.appendChild(header);
    dialog.appendChild(bodyEl);

    if (actions.length > 0) {
        const footer = document.createElement('div');
        footer.className = 'modal-footer';
        actions.forEach(act => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `btn btn-${act.variant || 'outline'}`;
            btn.textContent = act.label;
            btn.addEventListener('click', () => {
                const res = typeof act.action === 'function' ? act.action({ dialog, body: bodyEl, close: closeModal }) : null;
                if (res !== false && act.closeOnAction !== false) {
                    closeModal();
                }
            });
            footer.appendChild(btn);
        });
        dialog.appendChild(footer);
    }

    backdrop.appendChild(dialog);
    document.body.appendChild(backdrop);
    document.body.classList.add('modal-open');
    requestAnimationFrame(() => backdrop.classList.add('show'));

    header.querySelector('.modal-close')?.addEventListener('click', closeModal);
    backdrop.addEventListener('click', e => {
        if (e.target === backdrop) closeModal();
    });

    activeModalPrevFocus = document.activeElement;
    activeModalBackdrop = backdrop;

    return { dialog, body: bodyEl, close: closeModal };
}

function getLogoSrc() {
    try {
        return localStorage.getItem('app_logo_url') || '/assets/logo_transparent.png';
    } catch {
        return '/assets/logo_transparent.png';
    }
}

function getUserProfile() {
    try {
        return JSON.parse(localStorage.getItem('userProfile') || 'null');
    } catch {
        return null;
    }
}

function getInitials(name) {
    const clean = String(name || 'A').trim();
    if (!clean) return 'A';
    const parts = clean.split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return clean.slice(0, 2).toUpperCase();
}

function formatRoleLabel(role) {
    const r = String(role || '').toLowerCase();
    if (r === 'superadmin') return 'Super Admin';
    if (r === 'admin') return 'Administrator';
    return 'Staf Operasional';
}

function toggleThemeMode() {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    try {
        localStorage.setItem('theme', next);
    } catch {}
    document.documentElement.setAttribute('data-theme', next);
    document.querySelector('.theme-toggle')?.setAttribute('aria-pressed', next === 'dark' ? 'true' : 'false');
    document.documentElement.dispatchEvent(new CustomEvent('themechange'));
}

function hexToRgba(hex, alpha) {
    const match = String(hex || '').replace('#', '').match(/^([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
    return match ? `rgba(${parseInt(match[1], 16)}, ${parseInt(match[2], 16)}, ${parseInt(match[3], 16)}, ${alpha})` : hex;
}

export function applyThemeOverrides(overrides) {
    if (!overrides) return;
    const hex = (overrides.primary && overrides.primary !== '#0f1623') ? overrides.primary : '#1ABB9C';
    const hexDk = (overrides.primaryDk && overrides.primary !== '#0f1623') ? overrides.primaryDk : '#169f85';
    const lt = hexToRgba(hex, 0.1);
    const rad = typeof overrides.radius === 'number' ? overrides.radius : 6;
    const fz = typeof overrides.fontSize === 'number' ? (overrides.fontSize / 16) : 0.875;
    const sw = typeof overrides.sidebarW === 'number' ? overrides.sidebarW : 252;

    let sbCss = '';
    if (overrides.sidebarBg === 'primary') {
        sbCss = `.sidebar{background:${hex}!important;--sidebar-bg:${hex}!important;--sidebar-active:rgba(255,255,255,0.18)!important;--sidebar-text:rgba(255,255,255,0.75)!important;--sidebar-text-active:#fff!important;--sidebar-text-hover:#fff!important;--sidebar-hover:rgba(255,255,255,0.12)!important;--sidebar-border:rgba(255,255,255,0.18)!important;}`;
    } else if (overrides.sidebarBg === '#ffffff') {
        sbCss = `.sidebar{background:#ffffff!important;--sidebar-bg:#ffffff!important;--sidebar-text:var(--text-secondary)!important;--sidebar-text-active:var(--primary)!important;--sidebar-text-hover:var(--text)!important;--sidebar-hover:var(--bg-surface-secondary)!important;--sidebar-active:var(--primary-lt)!important;--sidebar-border:var(--border-color-light)!important;}.sidebar .brand-name{color:var(--text,#1e293b)!important;}`;
    } else if (overrides.sidebarBg) {
        sbCss = `.sidebar{background:${overrides.sidebarBg}!important;--sidebar-bg:${overrides.sidebarBg}!important;}`;
    }

    let styleEl = document.getElementById('theme-overrides');
    if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = 'theme-overrides';
        document.head.appendChild(styleEl);
    }
    styleEl.textContent = `:root{--primary:${hex}!important;--primary-dk:${hexDk}!important;--primary-lt:${lt}!important;--radius:${rad}px!important;--radius-sm:${Math.max(0, rad - 2)}px!important;--radius-lg:${rad + 2}px!important;--sidebar-w:${sw}px!important;--font-size:${fz}rem!important;}body{font-size:${fz}rem!important;}${sbCss}`;

    try {
        localStorage.setItem(THEME_OVERRIDE_KEY, JSON.stringify(overrides));
    } catch {}
    document.documentElement.dispatchEvent(new CustomEvent('themechange'));
}

export function openThemeCustomizer() {
    let state = {
        primary: '#1ABB9C',
        primaryDk: '#169f85',
        sidebarBg: '#1a2332',
        radius: 6,
        sidebarW: 252,
        fontSize: 14
    };
    try {
        const saved = JSON.parse(localStorage.getItem(THEME_OVERRIDE_KEY) || 'null');
        if (saved && typeof saved === 'object') state = { ...state, ...saved };
    } catch {}

    const swatches = [
        { label: 'Gentelella Teal', primary: '#1ABB9C', primaryDk: '#169f85' },
        { label: 'Ocean Blue', primary: '#066fd1', primaryDk: '#055bb0' },
        { label: 'Royal Indigo', primary: '#4f46e5', primaryDk: '#4338ca' },
        { label: 'Emerald', primary: '#10b981', primaryDk: '#059669' },
        { label: 'Violet', primary: '#8b5cf6', primaryDk: '#7c3aed' },
        { label: 'Amber Rose', primary: '#e11d48', primaryDk: '#be123c' }
    ];

    const wrap = document.createElement('div');
    wrap.style.cssText = 'display:flex;flex-direction:column;gap:16px;';
    wrap.innerHTML = `
        <div>
            <label class="form-label">Mode Tampilan</label>
            <div style="display:flex;gap:8px;margin-top:4px">
                <button type="button" class="btn btn-outline btn-sm" data-tc-mode="light" style="flex:1">☀️ Light</button>
                <button type="button" class="btn btn-outline btn-sm" data-tc-mode="dark" style="flex:1">🌙 Dark</button>
            </div>
        </div>
        <div>
            <label class="form-label">Warna Aksen</label>
            <div class="theme-swatches-grid">
                ${swatches.map(s => `<button type="button" class="theme-swatch-btn${state.primary.toLowerCase() === s.primary.toLowerCase() ? ' active' : ''}" data-primary="${s.primary}" data-dk="${s.primaryDk}" title="${s.label}" style="background:${s.primary}"></button>`).join('')}
            </div>
        </div>
        <div>
            <label class="form-label">Gaya Sidebar</label>
            <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-top:4px">
                <button type="button" class="btn btn-outline btn-sm" data-tc-sb="#1a2332">Dark</button>
                <button type="button" class="btn btn-outline btn-sm" data-tc-sb="#0f1623">Black</button>
                <button type="button" class="btn btn-outline btn-sm" data-tc-sb="#ffffff">Light</button>
                <button type="button" class="btn btn-outline btn-sm" data-tc-sb="primary">Brand</button>
            </div>
        </div>
        <div>
            <label class="form-label" style="display:flex;justify-content:space-between">Corner Radius <span id="tc-radius-val" style="color:var(--text-muted)">${state.radius} px</span></label>
            <input type="range" id="tc-radius" class="slider" min="0" max="14" step="1" value="${state.radius}" style="width:100%">
        </div>
    `;

    const syncButtons = () => {
        const curMode = document.documentElement.getAttribute('data-theme') || 'light';
        wrap.querySelectorAll('[data-tc-mode]').forEach(btn => {
            btn.className = `btn btn-sm ${btn.dataset.tcMode === curMode ? 'btn-primary' : 'btn-outline'}`;
        });
        wrap.querySelectorAll('[data-tc-sb]').forEach(btn => {
            btn.className = `btn btn-sm ${btn.dataset.tcSb === state.sidebarBg ? 'btn-primary' : 'btn-outline'}`;
        });
    };
    syncButtons();

    wrap.querySelectorAll('[data-tc-mode]').forEach(btn => {
        btn.addEventListener('click', () => {
            const m = btn.dataset.tcMode;
            try { localStorage.setItem('theme', m); } catch {}
            document.documentElement.setAttribute('data-theme', m);
            document.querySelector('.theme-toggle')?.setAttribute('aria-pressed', m === 'dark' ? 'true' : 'false');
            document.documentElement.dispatchEvent(new CustomEvent('themechange'));
            syncButtons();
        });
    });

    wrap.querySelectorAll('.theme-swatch-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            wrap.querySelectorAll('.theme-swatch-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            state.primary = btn.dataset.primary;
            state.primaryDk = btn.dataset.dk;
            applyThemeOverrides(state);
        });
    });

    wrap.querySelectorAll('[data-tc-sb]').forEach(btn => {
        btn.addEventListener('click', () => {
            state.sidebarBg = btn.dataset.tcSb;
            applyThemeOverrides(state);
            syncButtons();
        });
    });

    const radSlider = wrap.querySelector('#tc-radius');
    const radVal = wrap.querySelector('#tc-radius-val');
    radSlider?.addEventListener('input', () => {
        state.radius = parseInt(radSlider.value, 10);
        if (radVal) radVal.textContent = `${state.radius} px`;
        applyThemeOverrides(state);
    });

    openModal({
        title: 'Kustomisasi Tema Desktop',
        body: wrap,
        size: 'sm',
        actions: [
            {
                label: 'Reset Default',
                variant: 'ghost',
                closeOnAction: false,
                action: () => {
                    try {
                        localStorage.removeItem(THEME_OVERRIDE_KEY);
                        sessionStorage.removeItem(THEME_OVERRIDE_KEY);
                    } catch {}
                    document.getElementById('theme-overrides')?.remove();
                    state = { primary: '#1ABB9C', primaryDk: '#169f85', sidebarBg: '#1a2332', radius: 6, sidebarW: 252, fontSize: 14 };
                    syncButtons();
                    document.documentElement.dispatchEvent(new CustomEvent('themechange'));
                    showToast('Tema dikembalikan ke default', { variant: 'success' });
                }
            },
            { label: 'Selesai', variant: 'primary' }
        ]
    });
}

function triggerAppLogoUpload() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const filePath = 'public/logo_transparent.png';
            const { error } = await supabase.storage
                .from('inspeksi_foto')
                .upload(filePath, file, { cacheControl: '3600', upsert: true });
            if (error) throw error;
            const { data: publicUrlData } = supabase.storage.from('inspeksi_foto').getPublicUrl(filePath);
            const finalUrl = `${publicUrlData.publicUrl}?t=${Date.now()}`;
            localStorage.setItem('app_logo_url', finalUrl);
            const logoImg = document.getElementById('app-global-logo');
            if (logoImg) logoImg.src = finalUrl;
            showToast('Logo aplikasi berhasil diperbarui', { variant: 'success' });
        } catch (err) {
            const reader = new FileReader();
            reader.onload = (ev) => {
                const base64 = ev.target?.result;
                if (typeof base64 === 'string') {
                    localStorage.setItem('app_logo_url', base64);
                    const logoImg = document.getElementById('app-global-logo');
                    if (logoImg) logoImg.src = base64;
                    showToast('Logo diperbarui secara lokal', { variant: 'warning' });
                }
            };
            reader.readAsDataURL(file);
        }
    });
    input.click();
}

function confirmSignOut() {
    openModal({
        title: 'Keluar dari Sistem?',
        size: 'sm',
        body: '<p style="font-size:13px;color:var(--text-secondary);line-height:1.6;margin:0">Anda harus login kembali menggunakan ID Staf atau akun Google untuk mengakses panel administrasi.</p>',
        actions: [
            { label: 'Batal', variant: 'ghost' },
            {
                label: 'Keluar',
                variant: 'danger',
                closeOnAction: false,
                action: async () => {
                    try {
                        await logout();
                    } catch (err) {
                        showToast('Gagal keluar: ' + (err?.message || err), { variant: 'error' });
                    }
                }
            }
        ]
    });
}

async function openAccountPopover(trigger) {
    const profile = getUserProfile();
    const role = String(profile?.role || '').toLowerCase();
    const isAdmin = role === 'admin' || role === 'superadmin';

    let isGoogleLinked = false;
    try {
        const { data: { session } } = await supabase.auth.getSession();
        isGoogleLinked = Boolean(session?.user?.identities?.some(id => id.provider === 'google'));
    } catch {}

    const headerHtml = `
        <div style="font-size:13px;font-weight:600;color:var(--text)">${escapeHtml(profile?.nama || 'Admin Gudang 6')}</div>
        <div style="font-size:11.5px;color:var(--text-muted)">${escapeHtml(formatRoleLabel(profile?.role))} ${profile?.id_number ? `• ID ${escapeHtml(profile.id_number)}` : ''}</div>
    `;

    const items = [
        { header: headerHtml },
        { label: 'Tema & Tampilan', action: openThemeCustomizer },
        {
            label: isGoogleLinked ? '✓ Akun Google Tertaut' : 'Tautkan Akun Google',
            disabled: isGoogleLinked,
            action: async () => {
                await supabase.auth.linkIdentity({ provider: 'google' });
            }
        }
    ];

    if (isAdmin) {
        items.push({ label: 'Ganti Logo Aplikasi', action: triggerAppLogoUpload });
    }

    if (profile?.id_number === '0000' || role === 'superadmin') {
        items.push({ label: 'Buka Gudang AI', action: () => window.openAIChat && window.openAIChat() });
    }

    items.push('-', { label: 'Keluar', danger: true, action: confirmSignOut });
    openMenuPopover(trigger, items);
}

async function openNotificationsPopover(trigger) {
    const panel = document.createElement('div');
    panel.className = 'panel-content';
    panel.innerHTML = `
        <div class="panel-header">
            <span class="panel-title">Ringkasan Operasional</span>
            <span class="panel-badge" id="notif-badge-count">Memuat</span>
        </div>
        <div class="panel-list" id="notif-panel-list">
            <div style="padding:18px;text-align:center;font-size:12.5px;color:var(--text-muted)">Mengambil ringkasan terbaru...</div>
        </div>
        <div class="panel-footer">
            <a href="sampling.html" class="panel-link">Buka Daftar Sampel</a>
        </div>
    `;
    openPanelPopover(trigger, panel, { className: 'panel-notifications', width: 350 });

    try {
        const [summaries, samplingCountRes] = await Promise.all([
            fetchContainerSummaries(supabase),
            supabase
                .from('penerimaan_kapal')
                .select('id', { count: 'exact', head: true })
                .eq('status_inspeksi', 'Perlu Sampling')
        ]);

        const listEl = panel.querySelector('#notif-panel-list');
        const badgeEl = panel.querySelector('#notif-badge-count');
        if (!listEl) return;

        const pendingSamples = samplingCountRes?.count || 0;
        const ongoing = (summaries || []).filter(r => {
            const tot = Number(r.total_items) || 0;
            const insp = Number(r.inspected_items) || 0;
            return insp > 0 && insp < tot;
        }).slice(0, 4);

        const rows = [];
        if (pendingSamples > 0) {
            rows.push(`
                <button type="button" class="panel-row unread" data-nav="sampling.html">
                    <span class="panel-icon panel-icon-alert" aria-hidden="true">
                        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M8 1l7 13H1L8 1z"/><path d="M8 6v4"/></svg>
                    </span>
                    <span class="panel-body">
                        <span class="panel-from">Daftar Sampling QC</span>
                        <span class="panel-text">${pendingSamples} barang menunggu proses sampling</span>
                    </span>
                </button>
            `);
        }

        ongoing.forEach(c => {
            const pct = Math.round(((Number(c.inspected_items) || 0) / (Number(c.total_items) || 1)) * 100);
            rows.push(`
                <button type="button" class="panel-row" data-nav="kelola_kapal.html?file=${encodeURIComponent(c.nama_file)}&container=${encodeURIComponent(c.nomor_kontainer)}">
                    <span class="panel-icon panel-icon-task" aria-hidden="true">
                        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 8l3 3 7-7"/></svg>
                    </span>
                    <span class="panel-body">
                        <span class="panel-from">${escapeHtml(c.nomor_kontainer || 'Kontainer')} (${pct}%)</span>
                        <span class="panel-text">${escapeHtml((c.nama_file || '').replace(/\.xlsx?$/i, ''))}</span>
                    </span>
                </button>
            `);
        });

        if (rows.length === 0) {
            listEl.innerHTML = `<div style="padding:20px;text-align:center;font-size:12.5px;color:var(--text-muted)">Semua kontainer dan sampling terkendali.</div>`;
            if (badgeEl) badgeEl.remove();
        } else {
            listEl.innerHTML = rows.join('');
            if (badgeEl) badgeEl.textContent = `${rows.length} info`;
            listEl.querySelectorAll('[data-nav]').forEach(btn => {
                btn.addEventListener('click', () => {
                    const dest = btn.dataset.nav;
                    closePopover();
                    if (isInternalSpaUrl(dest)) navigateSpa(dest, true);
                    else window.location.href = dest;
                });
            });
        }
    } catch {
        const listEl = panel.querySelector('#notif-panel-list');
        if (listEl) listEl.innerHTML = `<div style="padding:18px;text-align:center;font-size:12.5px;color:var(--red)">Gagal memuat notifikasi.</div>`;
    }
}

function getCommandEntries() {
    const profile = getUserProfile();
    const role = String(profile?.role || '').toLowerCase();
    const isAdmin = role === 'admin' || role === 'superadmin';
    const isSuperAdmin = profile?.id_number === '0000' || role === 'superadmin';

    const items = [
        { kind: 'page', section: 'Navigasi', label: 'Dashboard Overview', href: 'dashboard.html', keywords: 'dashboard overview home utama' },
        { kind: 'page', section: 'Navigasi', label: 'Kelola Data Kapal & Kontainer', href: 'kelola_kapal.html', keywords: 'kapal kontainer excel upload manifest' },
        { kind: 'page', section: 'Navigasi', label: 'Daftar Sampel Material QC', href: 'sampling.html', keywords: 'sampling qc sampel rusak' }
    ];
    if (isAdmin) {
        items.push({ kind: 'page', section: 'Navigasi', label: 'User Management & Staf', href: 'user_management.html', keywords: 'user staf admin password role' });
    }
    items.push(
        { kind: 'action', section: 'Aksi Cepat', label: 'Toggle Light / Dark Mode', action: toggleThemeMode, keywords: 'theme dark light mode gelap terang' },
        { kind: 'action', section: 'Aksi Cepat', label: 'Kustomisasi Tema & Warna', action: openThemeCustomizer, keywords: 'tema warna sidebar radius customizer' }
    );
    if (isSuperAdmin) {
        items.push({ kind: 'action', section: 'Aksi Cepat', label: 'Buka Asisten Gudang AI', action: () => window.openAIChat && window.openAIChat(), keywords: 'ai assistant gemini chat suara' });
    }
    items.push({ kind: 'action', section: 'Akun', label: 'Keluar / Sign out', action: confirmSignOut, keywords: 'logout keluar exit sign out' });
    return items;
}

function closeCmdk() {
    if (!cmdkBackdropEl) return;
    cmdkBackdropEl.remove();
    cmdkBackdropEl = null;
    cmdkInputEl = null;
    cmdkListEl = null;
    document.body.classList.remove('cmdk-open');
}

function renderCmdkList() {
    if (!cmdkListEl) return;
    if (!cmdkFiltered.length) {
        cmdkListEl.innerHTML = '<div class="cmdk-empty">Tidak ditemukan hasil yang cocok</div>';
        return;
    }
    const seen = new Set();
    cmdkListEl.innerHTML = cmdkFiltered.map((it, idx) => {
        let header = '';
        if (!seen.has(it.section)) {
            seen.add(it.section);
            header = `<div class="cmdk-section">${escapeHtml(it.section)}</div>`;
        }
        const iconSvg = it.kind === 'action'
            ? '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M8 1v14M1 8h14"/></svg>'
            : '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 4h12M2 8h12M2 12h8"/></svg>';
        return `${header}<button type="button" class="cmdk-item${idx === cmdkActiveIndex ? ' active' : ''}" data-idx="${idx}">
            <span class="cmdk-item-icon" aria-hidden="true">${iconSvg}</span>
            <span class="cmdk-item-label">${escapeHtml(it.label)}</span>
            <span class="cmdk-item-kbd" aria-hidden="true">↵</span>
        </button>`;
    }).join('');

    cmdkListEl.querySelector('.cmdk-item.active')?.scrollIntoView({ block: 'nearest' });
}

function executeCmdkItem(index) {
    const item = cmdkFiltered[index];
    if (!item) return;
    closeCmdk();
    if (item.action) item.action();
    else if (item.href) {
        if (isInternalSpaUrl(item.href)) navigateSpa(item.href, true);
        else window.location.href = item.href;
    }
}

function openCmdk() {
    if (cmdkBackdropEl) return;
    const allItems = getCommandEntries();
    cmdkFiltered = allItems.slice();
    cmdkActiveIndex = 0;

    cmdkBackdropEl = document.createElement('div');
    cmdkBackdropEl.className = 'cmdk-backdrop';
    cmdkBackdropEl.innerHTML = `
        <div class="cmdk-dialog" role="dialog" aria-modal="true" aria-label="Command palette">
            <div class="cmdk-input-wrap">
                <svg class="cmdk-search-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="7" cy="7" r="5"/><path d="M11 11l3.5 3.5"/></svg>
                <input class="cmdk-input" type="text" placeholder="Cari halaman atau jalankan perintah..." autocomplete="off" spellcheck="false" aria-label="Cari">
                <kbd class="cmdk-esc">esc</kbd>
            </div>
            <div class="cmdk-list" role="listbox"></div>
            <div class="cmdk-footer">
                <span><kbd>↑</kbd><kbd>↓</kbd> navigasi</span>
                <span><kbd>↵</kbd> pilih</span>
                <span><kbd>esc</kbd> tutup</span>
            </div>
        </div>
    `;
    document.body.appendChild(cmdkBackdropEl);
    document.body.classList.add('cmdk-open');

    cmdkInputEl = cmdkBackdropEl.querySelector('.cmdk-input');
    cmdkListEl = cmdkBackdropEl.querySelector('.cmdk-list');

    cmdkInputEl.addEventListener('input', () => {
        const q = cmdkInputEl.value.trim().toLowerCase();
        cmdkFiltered = q
            ? allItems.filter(it => it.label.toLowerCase().includes(q) || it.keywords.includes(q))
            : allItems.slice();
        cmdkActiveIndex = 0;
        renderCmdkList();
    });

    cmdkInputEl.addEventListener('keydown', e => {
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (cmdkFiltered.length) {
                cmdkActiveIndex = (cmdkActiveIndex + 1) % cmdkFiltered.length;
                renderCmdkList();
            }
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (cmdkFiltered.length) {
                cmdkActiveIndex = (cmdkActiveIndex - 1 + cmdkFiltered.length) % cmdkFiltered.length;
                renderCmdkList();
            }
        } else if (e.key === 'Enter') {
            e.preventDefault();
            executeCmdkItem(cmdkActiveIndex);
        } else if (e.key === 'Escape') {
            e.preventDefault();
            closeCmdk();
        }
    });

    cmdkListEl.addEventListener('click', e => {
        const btn = e.target.closest('.cmdk-item');
        if (btn) executeCmdkItem(parseInt(btn.dataset.idx, 10));
    });
    cmdkBackdropEl.addEventListener('click', e => {
        if (e.target === cmdkBackdropEl) closeCmdk();
    });

    renderCmdkList();
    cmdkInputEl.focus();
}

export function setBreadcrumb(items = []) {
    const nav = document.getElementById('top-breadcrumb');
    if (!nav) return;
    const crumbs = items.length ? items : [{ label: 'Home', href: 'dashboard.html' }];
    nav.innerHTML = '';

    crumbs.forEach((item, idx) => {
        if (idx > 0) {
            const sep = document.createElement('span');
            sep.className = 'sep';
            sep.setAttribute('aria-hidden', 'true');
            sep.textContent = '›';
            nav.appendChild(sep);
        }
        const isLast = idx === crumbs.length - 1;
        if (!isLast && typeof item.onClick === 'function') {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'breadcrumb-link-btn';
            btn.textContent = item.label;
            btn.addEventListener('click', item.onClick);
            nav.appendChild(btn);
        } else if (!isLast && item.href) {
            const a = document.createElement('a');
            a.href = item.href;
            a.textContent = item.label;
            nav.appendChild(a);
        } else {
            const span = document.createElement('span');
            if (isLast) {
                span.className = 'current';
                span.setAttribute('aria-current', 'page');
            }
            span.textContent = item.label;
            nav.appendChild(span);
        }
    });
}

function updateProfileDisplay(profile) {
    if (!profile) return;
    const nameEl = document.getElementById('sidebar-user-name');
    const roleEl = document.getElementById('sidebar-user-role');
    const sidebarAv = document.getElementById('sidebar-user-avatar');
    const topbarAv = document.getElementById('topbar-user-avatar');
    const userNav = document.getElementById('nav-user-management');

    if (nameEl) nameEl.textContent = profile.nama || 'Admin Gudang 6';
    if (roleEl) roleEl.textContent = formatRoleLabel(profile.role);

    const initials = getInitials(profile.nama);
    if (sidebarAv) sidebarAv.childNodes[0].nodeValue = initials;
    if (topbarAv) topbarAv.textContent = initials;

    const role = String(profile.role || '').toLowerCase();
    const isAdmin = role === 'admin' || role === 'superadmin';
    if (userNav) userNav.style.display = isAdmin ? 'flex' : 'none';

    const aiBtn = document.getElementById('btn-topbar-ai');
    if (aiBtn) {
        aiBtn.classList.toggle('hidden', !(profile.id_number === '0000' || role === 'superadmin'));
    }
}

export function getThemeTokens() {
    const style = getComputedStyle(document.documentElement);
    return {
        primary: style.getPropertyValue('--primary').trim() || '#1abb9c',
        primaryDk: style.getPropertyValue('--primary-dk').trim() || '#169f85',
        azure: style.getPropertyValue('--azure').trim() || '#4299e1',
        blue: style.getPropertyValue('--blue').trim() || '#066fd1',
        yellow: style.getPropertyValue('--yellow').trim() || '#f59f00',
        green: style.getPropertyValue('--green').trim() || '#2fb344',
        red: style.getPropertyValue('--red').trim() || '#d63939',
        purple: style.getPropertyValue('--purple').trim() || '#ae3ec9',
        text: style.getPropertyValue('--text').trim() || '#1e293b',
        textMuted: style.getPropertyValue('--text-muted').trim() || '#64748b',
        borderLight: style.getPropertyValue('--border-color-light').trim() || 'rgba(0,0,0,0.08)',
        bgSurface: style.getPropertyValue('--bg-surface').trim() || '#ffffff'
    };
}

async function loadEChartsEngine() {
    if (!echartsPromise) {
        const runtimeUrl = `${window.location.origin}/js/vendor-echarts--adq3UMa.js`;
        echartsPromise = import(/* @vite-ignore */ runtimeUrl).then(mod => {
            const echarts = mod.n;
            const { LineChart, BarChart, PieChart } = mod.i;
            const { GridComponent, TooltipComponent, LegendComponent } = mod.r;
            const { CanvasRenderer } = mod.t;
            echarts.use([LineChart, BarChart, PieChart, GridComponent, TooltipComponent, LegendComponent, CanvasRenderer]);
            return echarts;
        });
    }
    return echartsPromise;
}

function disposeDisconnectedCharts() {
    for (let i = activeCharts.length - 1; i >= 0; i--) {
        if (!activeCharts[i].el || !activeCharts[i].el.isConnected) {
            try { activeCharts[i].instance.dispose(); } catch {}
            activeCharts.splice(i, 1);
        }
    }
}

export async function renderEChart(containerEl, buildOptionFn) {
    if (!containerEl) return null;
    disposeDisconnectedCharts();
    containerEl.classList.add('skeleton', 'chart-skeleton');
    const echarts = await loadEChartsEngine();
    containerEl.classList.remove('skeleton', 'chart-skeleton');

    const existingIdx = activeCharts.findIndex(c => c.el === containerEl);
    if (existingIdx !== -1) {
        activeCharts[existingIdx].instance.dispose();
        activeCharts.splice(existingIdx, 1);
    }

    const instance = echarts.init(containerEl);
    const apply = () => {
        const tokens = getThemeTokens();
        instance.setOption(buildOptionFn(echarts, tokens), true);
    };
    apply();

    activeCharts.push({ el: containerEl, instance, apply });
    return instance;
}

const SPA_PAGES = ['dashboard.html', 'kelola_kapal.html', 'sampling.html', 'user_management.html', 'staff_dashboard.html'];
let activeSpaNavigation = 0;

function isInternalSpaUrl(href) {
    if (!href) return false;
    try {
        const parsed = new URL(href, window.location.origin);
        if (parsed.origin !== window.location.origin) return false;
        return SPA_PAGES.some(page => parsed.pathname.endsWith('/' + page) || parsed.pathname === page);
    } catch {
        return false;
    }
}

function updateActiveSidebarItem(pageKey) {
    document.body.dataset.page = pageKey;
    document.querySelectorAll('.sidebar-nav a.nav-link').forEach(link => {
        const href = link.getAttribute('href') || '';
        const navItem = NAV_ITEMS.find(item => href.endsWith(item.href));
        const isActive = navItem ? navItem.key === pageKey : false;
        link.classList.toggle('active', isActive);
        if (isActive) {
            link.setAttribute('aria-current', 'page');
        } else {
            link.removeAttribute('aria-current');
        }
    });
}

function getOrCreateSpaLoader() {
    let bar = document.getElementById('g6-spa-loader');
    if (!bar) {
        bar = document.createElement('div');
        bar.id = 'g6-spa-loader';
        bar.style.cssText = 'position:fixed;top:0;left:0;height:2.5px;width:0%;opacity:0;background:var(--primary,#1abb9c);box-shadow:0 0 8px var(--primary,#1abb9c);z-index:9999;pointer-events:none;transition:width .22s ease,opacity .2s ease;';
        document.body.appendChild(bar);
    }
    return bar;
}

export async function navigateSpa(targetUrl, pushHistory = true) {
    const navToken = ++activeSpaNavigation;
    closePopover();
    closeModal();
    closeCmdk();

    const loader = getOrCreateSpaLoader();
    loader.style.opacity = '1';
    loader.style.width = '38%';

    const currentWrapper = document.querySelector('main.main > .page-wrapper');
    if (currentWrapper) {
        currentWrapper.style.transition = 'opacity 110ms ease';
        currentWrapper.style.opacity = '0.55';
    }

    try {
        const res = await fetch(targetUrl, { credentials: 'same-origin' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const html = await res.text();
        if (navToken !== activeSpaNavigation) return;

        loader.style.width = '78%';

        const parser = new DOMParser();
        const doc = parser.parseFromString(html, 'text/html');
        const newWrapper = doc.querySelector('main.main > .page-wrapper');
        if (!newWrapper || !currentWrapper) {
            window.location.href = targetUrl;
            return;
        }

        const nextPageKey = doc.body?.dataset?.page || '';
        const nextCrumbRaw = doc.body?.dataset?.breadcrumb || 'Home';
        const nextCrumbs = nextCrumbRaw.split('>').map(s => s.trim()).filter(Boolean);

        disposeDisconnectedCharts();
        for (let i = activeCharts.length - 1; i >= 0; i--) {
            try { activeCharts[i].instance.dispose(); } catch {}
            activeCharts.splice(i, 1);
        }

        document.title = doc.title;
        currentWrapper.innerHTML = newWrapper.innerHTML;
        const mainEl = document.querySelector('main.main');
        if (mainEl) mainEl.scrollTop = 0;

        if (pushHistory) {
            window.history.pushState({ url: targetUrl }, '', targetUrl);
        }

        if (nextPageKey) updateActiveSidebarItem(nextPageKey);
        setBreadcrumb(nextCrumbs.map((label, idx) => idx === 0 && label === 'Home' ? { label, href: 'dashboard.html' } : { label }));

        // Ensure module scripts for the destination page are loaded before firing app:pageLoaded
        const scriptPromises = [];
        doc.querySelectorAll('script[type="module"][src]').forEach(s => {
            const src = s.getAttribute('src');
            if (!src) return;
            const resolvedSrc = new URL(src, window.location.origin).pathname;
            const alreadyLoaded = Array.from(document.querySelectorAll('script[type="module"][src]')).some(existing => {
                try {
                    return new URL(existing.getAttribute('src'), window.location.origin).pathname === resolvedSrc;
                } catch {
                    return false;
                }
            });
            if (!alreadyLoaded) {
                scriptPromises.push(new Promise(resolve => {
                    const tag = document.createElement('script');
                    tag.type = 'module';
                    tag.src = src;
                    tag.onload = resolve;
                    tag.onerror = resolve;
                    document.body.appendChild(tag);
                }));
            }
        });

        await Promise.all(scriptPromises);
        if (navToken !== activeSpaNavigation) return;

        requestAnimationFrame(() => {
            currentWrapper.style.transition = 'opacity 160ms ease';
            currentWrapper.style.opacity = '1';
        });

        loader.style.width = '100%';
        setTimeout(() => {
            loader.style.opacity = '0';
            setTimeout(() => { loader.style.width = '0%'; }, 200);
        }, 120);

        document.dispatchEvent(new CustomEvent('app:pageLoaded', { detail: { url: targetUrl } }));
    } catch (err) {
        console.error('SPA navigation error:', err);
        window.location.href = targetUrl;
    }
}

function setupDesktopSPA() {
    if (document.body.dataset.g6SpaBound === 'true') return;
    document.body.dataset.g6SpaBound = 'true';

    document.addEventListener('click', (e) => {
        const link = e.target.closest('a[href]');
        if (!link) return;
        if (link.target === '_blank' || link.hasAttribute('download')) return;
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;

        const href = link.getAttribute('href');
        if (!href || href.startsWith('#') || !isInternalSpaUrl(link.href)) return;

        const targetUrlObj = new URL(link.href, window.location.origin);
        if (targetUrlObj.pathname === window.location.pathname && targetUrlObj.search === window.location.search) {
            e.preventDefault();
            return;
        }

        e.preventDefault();
        navigateSpa(targetUrlObj.pathname + targetUrlObj.search, true);
    });

    window.addEventListener('popstate', () => {
        if (isInternalSpaUrl(window.location.href)) {
            navigateSpa(window.location.pathname + window.location.search, false);
        }
    });
}

export function initGentelellaShell({ pageKey = 'dashboard', breadcrumb = ['Home'] } = {}) {
    if (document.body.dataset.g6ShellInit === 'true') {
        updateActiveSidebarItem(pageKey);
        setBreadcrumb(breadcrumb.map((label, idx) => idx === 0 && label === 'Home' ? { label, href: 'dashboard.html' } : { label }));
        return;
    }
    document.body.dataset.g6ShellInit = 'true';

    // 1. Render Sidebar & Topbar & Footer around main#main-content
    const profile = getUserProfile();
    const role = String(profile?.role || '').toLowerCase();
    const isAdmin = role === 'admin' || role === 'superadmin';
    const isSuperAdmin = profile?.id_number === '0000' || role === 'superadmin';
    const initials = getInitials(profile?.nama);

    const navHtml = NAV_ITEMS.map(item => {
        const active = item.key === pageKey;
        const hiddenStyle = item.adminOnly && !isAdmin ? ' style="display:none"' : '';
        const idAttr = item.adminOnly ? ' id="nav-user-management"' : '';
        return `<a class="nav-link${active ? ' active' : ''}" href="${item.href}"${idAttr}${hiddenStyle}${active ? ' aria-current="page"' : ''}>
            ${item.icon}
            <span class="nav-text">${item.text}</span>
        </a>`;
    }).join('');

    const sidebarHtml = `
        <aside class="sidebar" aria-label="Navigasi utama">
            <div class="sidebar-brand">
                <img id="app-global-logo" class="sidebar-brand-logo" src="${escapeHtml(getLogoSrc())}" alt="Logo" onerror="this.style.display='none'">
                <div class="brand-name">Gudang 6 <small>v4</small></div>
            </div>
            <nav class="sidebar-nav">
                <div class="nav-group">
                    <div class="nav-label">Operasional</div>
                    ${navHtml}
                </div>
                <div class="nav-group">
                    <div class="nav-label">Tampilan & Sistem</div>
                    <button type="button" class="nav-link" id="nav-open-theme" style="width:100%;text-align:left;background:none;border:none;cursor:pointer">
                        <svg class="icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M19 11H5a2 2 0 00-2 2v2a2 2 0 002 2h2v3a1 1 0 001 1h3a1 1 0 001-1v-3h7a2 2 0 002-2v-2a2 2 0 00-2-2z"/><path d="M19 11V5a2 2 0 00-2-2h-2a2 2 0 00-2 2v6"/></svg>
                        <span class="nav-text">Kustomisasi Tema</span>
                    </button>
                </div>
            </nav>
            <div class="sidebar-footer">
                <div class="sidebar-user">
                    <div class="avatar" id="sidebar-user-avatar">${escapeHtml(initials)}<span class="online"></span></div>
                    <div class="sidebar-user-info">
                        <div class="name" id="sidebar-user-name">${escapeHtml(profile?.nama || 'Admin Gudang 6')}</div>
                        <div class="role" id="sidebar-user-role">${escapeHtml(formatRoleLabel(profile?.role))}</div>
                    </div>
                    <button type="button" class="more-btn" id="sidebar-more-btn" aria-label="Menu akun" aria-haspopup="menu" aria-expanded="false">
                        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><circle cx="8" cy="3" r="1.2"/><circle cx="8" cy="8" r="1.2"/><circle cx="8" cy="13" r="1.2"/></svg>
                    </button>
                </div>
            </div>
        </aside>
    `;

    const topbarHtml = `
        <header class="topbar">
            <div class="topbar-left">
                <button class="sidebar-toggle" type="button" aria-label="Toggle sidebar" aria-expanded="false">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>
                </button>
                <nav class="breadcrumb" id="top-breadcrumb" aria-label="Breadcrumb"></nav>
            </div>
            <div class="search-box">
                <svg class="s-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="7" cy="7" r="5"/><path d="M11 11l3.5 3.5"/></svg>
                <input type="text" id="cmdk-trigger-input" placeholder="Cari halaman / aksi..." readonly aria-label="Open command palette">
                <kbd>⌘K</kbd>
            </div>
            <div class="topbar-right">
                <button type="button" id="btn-topbar-ai" class="tb-btn tb-ai-btn${isSuperAdmin ? '' : ' hidden'}" title="Buka Asisten Gudang AI">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2l2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4z"/></svg>
                    <span>Gudang AI</span>
                </button>
                <button class="tb-btn theme-toggle" type="button" title="Ubah tema (Terang/Gelap)" aria-label="Toggle theme" aria-pressed="false">
                    <svg class="theme-icon-light" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>
                    <svg class="theme-icon-dark" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>
                </button>
                <button class="tb-btn tb-notifications" type="button" title="Ringkasan & Notifikasi" aria-label="Notifications" aria-haspopup="dialog" aria-expanded="false">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M12 3a6 6 0 00-6 6c0 6-3 7-3 7h18s-3-1-3-7a6 6 0 00-6-6z"/><path d="M10.5 21a1.5 1.5 0 003 0"/></svg>
                    <span class="dot"></span>
                </button>
                <button class="tb-avatar" id="topbar-user-avatar" type="button" aria-label="Menu akun" aria-haspopup="menu" aria-expanded="false">${escapeHtml(initials)}</button>
            </div>
        </header>
    `;

    const footerHtml = `
        <footer class="footer">
            <span>Gudang 6 &copy; 2026 &bull; Sistem Manajemen Inventaris Kapal & QC</span>
            <span>Antarmuka Desktop Gentelella v4</span>
        </footer>
    `;

    document.body.insertAdjacentHTML('afterbegin', sidebarHtml);
    const mainEl = document.querySelector('main.main');
    if (mainEl) {
        document.body.insertBefore(document.createRange().createContextualFragment(topbarHtml), mainEl);
        mainEl.insertAdjacentHTML('beforeend', footerHtml);
    }

    // 2. Initialize Breadcrumb
    setBreadcrumb(breadcrumb.map((label, idx) => idx === 0 && label === 'Home' ? { label, href: 'dashboard.html' } : { label }));

    // 3. Setup Desktop SPA Router (keeps sidebar & topbar static across menu switches)
    setupDesktopSPA();

    // 4. Sidebar rail toggle state
    const sidebarEl = document.querySelector('.sidebar');
    const toggleBtn = document.querySelector('.sidebar-toggle');
    const isDesktopViewport = () => window.matchMedia('(min-width: 769px)').matches;

    const setRailState = (collapsed) => {
        document.documentElement.classList.toggle('sidebar-rail', collapsed);
        document.body.classList.toggle('sidebar-rail', collapsed);
        toggleBtn?.setAttribute('aria-pressed', collapsed ? 'true' : 'false');
        try { localStorage.setItem(SIDEBAR_RAIL_KEY, collapsed ? '1' : '0'); } catch {}
        if (collapsed) {
            document.querySelectorAll('.sidebar .nav-link').forEach(link => {
                const txt = link.querySelector('.nav-text')?.textContent.trim();
                if (txt) link.setAttribute('data-rail-label', txt);
            });
        }
    };

    try {
        if (localStorage.getItem(SIDEBAR_RAIL_KEY) === '1' && isDesktopViewport()) {
            setRailState(true);
        }
    } catch {}

    toggleBtn?.addEventListener('click', () => {
        if (isDesktopViewport()) {
            setRailState(!document.body.classList.contains('sidebar-rail'));
        } else {
            sidebarEl?.classList.toggle('open');
        }
    });

    // 5. Theme Toggle button
    const themeToggleBtn = document.querySelector('.theme-toggle');
    const curTheme = document.documentElement.getAttribute('data-theme') || 'light';
    themeToggleBtn?.setAttribute('aria-pressed', curTheme === 'dark' ? 'true' : 'false');
    themeToggleBtn?.addEventListener('click', toggleThemeMode);

    // 6. Account, Theme, AI, Notifications, Command Palette bindings
    document.getElementById('nav-open-theme')?.addEventListener('click', openThemeCustomizer);
    document.getElementById('topbar-user-avatar')?.addEventListener('click', (e) => {
        e.stopPropagation();
        openAccountPopover(e.currentTarget);
    });
    document.getElementById('sidebar-more-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        openAccountPopover(e.currentTarget);
    });
    document.querySelector('.tb-notifications')?.addEventListener('click', (e) => {
        e.stopPropagation();
        openNotificationsPopover(e.currentTarget);
    });
    document.getElementById('btn-topbar-ai')?.addEventListener('click', () => {
        if (window.openAIChat) window.openAIChat();
    });

    const cmdInput = document.getElementById('cmdk-trigger-input');
    cmdInput?.addEventListener('click', (e) => { e.preventDefault(); openCmdk(); });
    cmdInput?.addEventListener('focus', (e) => { e.preventDefault(); cmdInput.blur(); openCmdk(); });

    document.addEventListener('keydown', (e) => {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
            e.preventDefault();
            if (cmdkBackdropEl) closeCmdk();
            else openCmdk();
        } else if (e.key === 'Escape') {
            closePopover();
            if (activeModalBackdrop) closeModal();
        }
    });

    document.addEventListener('click', (e) => {
        if (openPopoverEl && !openPopoverEl.contains(e.target) && !openPopoverTrigger?.contains(e.target)) {
            closePopover();
        }
    }, true);

    // 7. Resize & Theme re-draw for ECharts instances
    let resizeTimer = null;
    window.addEventListener('resize', () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
            disposeDisconnectedCharts();
            activeCharts.forEach(c => c.instance.resize());
        }, 120);
    });
    document.documentElement.addEventListener('themechange', () => {
        disposeDisconnectedCharts();
        activeCharts.forEach(c => c.apply());
    });

    // 8. Refresh user profile cleanly once loaded
    window.addEventListener('app:profileLoaded', () => {
        updateProfileDisplay(getUserProfile());
    });
    supabase.auth.getSession().then(({ data: { session } }) => {
        if (!session?.user) return;
        const cached = getUserProfile();
        if (cached && cached.id === session.user.id) {
            updateProfileDisplay(cached);
        } else {
            supabase.from('profiles').select('*').eq('id', session.user.id).maybeSingle().then(({ data }) => {
                if (data) {
                    try { localStorage.setItem('userProfile', JSON.stringify(data)); } catch {}
                    updateProfileDisplay(data);
                }
            });
        }
    });

    // 9. Initialize Gudang AI Assistant (FAB + Panel for Super Admin)
    initAIAssistant();
}
