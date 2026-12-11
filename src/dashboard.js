import { supabase } from './supabaseClient.js';
import { requireAuth } from './auth.js';
import { initGentelellaShell, renderEChart, showToast, navigateSpa } from './components/GentelellaShell.js';
import { escapeHtml, parseLocalDate, fetchContainerSummaries } from './utils.js';

let globalContainerMap = {};
let activeChartDays = 7;

let realtimeChannel = null;
let realtimeDebounceTimer = null;
let isLoadingUpdates = false;

async function initDashboard() {
    initGentelellaShell({
        pageKey: 'dashboard',
        breadcrumb: ['Home', 'Dashboard']
    });

    await requireAuth();

    const tabs = document.querySelectorAll('#activity-range-tabs .chart-tab');
    tabs.forEach(tab => {
        if (tab.dataset.bound) return;
        tab.dataset.bound = 'true';
        tab.addEventListener('click', () => {
            tabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            activeChartDays = parseInt(tab.dataset.days || '7', 10);
            renderBarChart(globalContainerMap, activeChartDays);
        });
    });

    const refreshBtn = document.getElementById('btn-refresh-dashboard');
    if (refreshBtn && !refreshBtn.dataset.bound) {
        refreshBtn.dataset.bound = 'true';
        refreshBtn.addEventListener('click', async () => {
            await loadOngoingUpdates();
            showToast('Data dashboard diperbarui', { variant: 'success' });
        });
    }

    await loadOngoingUpdates();
    setupRealtimeSubscription();
}

function teardownRealtimeSubscription() {
    if (realtimeDebounceTimer) {
        clearTimeout(realtimeDebounceTimer);
        realtimeDebounceTimer = null;
    }
    if (realtimeChannel) {
        supabase.removeChannel(realtimeChannel);
        realtimeChannel = null;
    }
}

function setupRealtimeSubscription() {
    teardownRealtimeSubscription();
    realtimeChannel = supabase.channel('dashboard-updates')
        .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'penerimaan_kapal' },
            () => {
                if (!document.getElementById('ongoing-updates-list')) {
                    teardownRealtimeSubscription();
                    return;
                }
                if (realtimeDebounceTimer) clearTimeout(realtimeDebounceTimer);
                realtimeDebounceTimer = setTimeout(() => {
                    loadOngoingUpdates();
                }, 1500);
            }
        )
        .subscribe();
}

async function loadOngoingUpdates() {
    const listContainer = document.getElementById('ongoing-updates-list');
    if (!listContainer || isLoadingUpdates) return;

    isLoadingUpdates = true;
    let summaries = [];

    try {
        summaries = await fetchContainerSummaries(supabase);
    } catch (err) {
        listContainer.innerHTML = `<div style="padding:24px;text-align:center;color:var(--red)">Gagal memuat data: ${escapeHtml(err?.message || String(err))}</div>`;
        isLoadingUpdates = false;
        return;
    } finally {
        isLoadingUpdates = false;
    }

    if (!summaries || summaries.length === 0) {
        listContainer.innerHTML = `<div style="padding:32px;text-align:center;color:var(--text-muted)">Belum ada data kapal.</div>`;
        globalContainerMap = {};
        updateStats([]);
        renderBarChart({}, activeChartDays);
        renderPieChart({});
        return;
    }

    const containerMap = {};
    summaries.forEach(row => {
        const file = row.nama_file || 'Tanpa File';
        const noKontainer = row.nomor_kontainer || 'Tanpa Kontainer';
        const key = `${file}_${noKontainer}`;

        let latestUpdate = null;
        if (row.latest_created_at) {
            const createDate = new Date(row.latest_created_at);
            if (!Number.isNaN(createDate.getTime())) latestUpdate = createDate;
        }
        if (row.latest_inspection_at) {
            const itemDate = parseLocalDate(row.latest_inspection_at);
            if (itemDate && (!latestUpdate || itemDate > latestUpdate)) {
                latestUpdate = itemDate;
            }
        }

        containerMap[key] = {
            file,
            kontainer: noKontainer,
            totalItems: Number(row.total_items) || 0,
            inspectedItems: Number(row.inspected_items) || 0,
            latestUpdate
        };
    });

    globalContainerMap = containerMap;

    updateStats(summaries);
    renderBarChart(containerMap, activeChartDays);
    renderPieChart(containerMap);

    const ongoingContainers = Object.values(containerMap)
        .filter(c => c.inspectedItems > 0 && c.inspectedItems < c.totalItems)
        .sort((a, b) => (b.inspectedItems / b.totalItems) - (a.inspectedItems / a.totalItems));

    if (ongoingContainers.length === 0) {
        listContainer.innerHTML = `<div style="padding:32px;text-align:center;color:var(--text-muted)">Tidak ada kontainer yang sedang di-update saat ini.</div>`;
        return;
    }

    const htmlChunks = ongoingContainers.map(c => {
        const percentage = Math.round((c.inspectedItems / c.totalItems) * 100);
        const statusBadge = percentage === 100
            ? `<span class="badge-status badge-done">● Selesai</span>`
            : `<span class="badge-status badge-progress">● Updating (${percentage}%)</span>`;

        const timeStr = c.latestUpdate
            ? c.latestUpdate.toLocaleString('id-ID', {
                day: '2-digit', month: 'short', year: 'numeric',
                hour: '2-digit', minute: '2-digit'
            })
            : '';

        const cleanFile = (c.file || '').replace(/\.xlsx?$/i, '');
        const targetUrl = `kelola_kapal.html?file=${encodeURIComponent(c.file)}&container=${encodeURIComponent(c.kontainer)}`;
        return `
            <div class="g6-ongoing-row" data-href="${escapeHtml(targetUrl)}">
                <div style="display:flex;align-items:center;gap:12px;min-width:240px;flex:1">
                    <div style="width:38px;height:38px;border-radius:8px;background:var(--primary-lt);color:var(--primary);display:flex;align-items:center;justify-content:center;flex-shrink:0">
                        <span class="material-symbols-outlined" style="font-size:20px">${percentage === 100 ? 'inventory_2' : 'package_2'}</span>
                    </div>
                    <div style="min-width:0">
                        <div style="font-weight:600;color:var(--text);font-size:13.5px">${escapeHtml(c.kontainer)}</div>
                        <div style="font-size:12px;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:340px">${escapeHtml(cleanFile)}</div>
                        ${timeStr ? `<div style="font-size:11px;color:var(--text-muted);margin-top:2px">Update: ${escapeHtml(timeStr)}</div>` : ''}
                    </div>
                </div>
                <div style="flex:1;min-width:180px;max-width:340px">
                    <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:5px">
                        <span style="color:var(--text-muted)">Progress (${c.inspectedItems}/${c.totalItems} item)</span>
                        <span style="font-weight:700;color:var(--text)">${percentage}%</span>
                    </div>
                    <div class="progress-thin">
                        <div class="bar" style="width:${percentage}%;background:${percentage === 100 ? 'var(--green)' : 'var(--primary)'}"></div>
                    </div>
                </div>
                <div style="display:flex;align-items:center;gap:12px">
                    ${statusBadge}
                    <button type="button" class="btn btn-outline btn-sm">Detail</button>
                </div>
            </div>
        `;
    });

    listContainer.innerHTML = htmlChunks.join('');
    listContainer.querySelectorAll('.g6-ongoing-row').forEach(el => {
        el.addEventListener('click', () => {
            const href = el.getAttribute('data-href');
            if (href) navigateSpa(href, true);
        });
    });
}

function renderBarChart(containerMap, rangeDays = 7) {
    const chartEl = document.getElementById('daily-completion-chart');
    if (!chartEl) return;

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const days = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
    const buckets = [];
    for (let i = rangeDays - 1; i >= 0; i--) {
        const d = new Date(today);
        d.setDate(today.getDate() - i);
        const label = rangeDays <= 7
            ? (i === 0 ? 'Hari ini' : days[d.getDay()])
            : d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
        buckets.push({ dateKey: d.getTime(), label, completed: 0, activity: 0 });
    }

    const bucketMap = new Map(buckets.map(b => [b.dateKey, b]));
    let totalCompleted = 0;

    Object.values(containerMap).forEach(c => {
        if (c.inspectedItems > 0 && c.inspectedItems === c.totalItems) {
            totalCompleted++;
        }
        if (!c.latestUpdate) return;
        const d = new Date(c.latestUpdate);
        d.setHours(0, 0, 0, 0);
        const bucket = bucketMap.get(d.getTime());
        if (bucket) {
            bucket.activity++;
            if (c.inspectedItems > 0 && c.inspectedItems === c.totalItems) {
                bucket.completed++;
            }
        }
    });

    const completedEl = document.getElementById('chart-completed-count');
    if (completedEl) completedEl.textContent = totalCompleted.toLocaleString('id-ID');

    const totalContainers = Object.keys(containerMap).length;
    const completedSubEl = document.getElementById('chart-completed-sub');
    if (completedSubEl && totalContainers > 0) {
        const pct = Math.round((totalCompleted / totalContainers) * 100);
        completedSubEl.textContent = `↑ ${pct}% Selesai (${totalCompleted}/${totalContainers})`;
    }

    renderEChart(chartEl, (echarts, tokens) => ({
        textStyle: { fontFamily: "'Inter', sans-serif", fontSize: 11, color: tokens.textMuted },
        grid: { left: 36, right: 16, top: 18, bottom: 28, containLabel: false },
        tooltip: {
            trigger: 'axis',
            backgroundColor: tokens.bgSurface,
            borderColor: tokens.borderLight,
            borderWidth: 1,
            padding: [8, 12],
            textStyle: { color: tokens.text, fontSize: 12 },
            axisPointer: { type: 'line', lineStyle: { color: tokens.borderLight } }
        },
        xAxis: {
            type: 'category',
            data: buckets.map(b => b.label),
            boundaryGap: false,
            axisLine: { lineStyle: { color: tokens.borderLight } },
            axisTick: { show: false },
            axisLabel: { color: tokens.textMuted, fontSize: 10.5 }
        },
        yAxis: {
            type: 'value',
            minInterval: 1,
            splitLine: { lineStyle: { color: tokens.borderLight, type: [4, 3] } },
            axisLabel: { color: tokens.textMuted, fontSize: 10.5 },
            axisLine: { show: false },
            axisTick: { show: false }
        },
        series: [
            {
                name: 'Kontainer Selesai',
                type: 'line',
                smooth: true,
                symbol: 'circle',
                symbolSize: 6,
                showSymbol: rangeDays <= 14,
                data: buckets.map(b => b.completed),
                lineStyle: { color: tokens.primary, width: 2.2 },
                itemStyle: { color: tokens.primary, borderColor: tokens.bgSurface, borderWidth: 2 },
                areaStyle: {
                    color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                        { offset: 0, color: tokens.primary + '38' },
                        { offset: 1, color: tokens.primary + '00' }
                    ])
                }
            },
            {
                name: 'Aktivitas Update',
                type: 'line',
                smooth: true,
                showSymbol: false,
                data: buckets.map(b => b.activity),
                lineStyle: { color: tokens.azure, width: 1.5, type: 'dashed' },
                itemStyle: { color: tokens.azure }
            }
        ]
    }));
}

function renderPieChart(containerMap) {
    const wrapper = document.getElementById('pie-chart-wrapper');
    const centerTotalEl = document.getElementById('donut-center-total');
    const legendEl = document.getElementById('donut-legend-list');
    if (!wrapper) return;

    let selesai = 0;
    let onProses = 0;
    let belumDiupdate = 0;
    const containers = Object.values(containerMap);
    const total = containers.length;

    containers.forEach(c => {
        if (c.inspectedItems === 0) belumDiupdate++;
        else if (c.inspectedItems === c.totalItems) selesai++;
        else onProses++;
    });

    if (centerTotalEl) centerTotalEl.textContent = total.toLocaleString('id-ID');

    const segments = [
        { label: 'Selesai', val: selesai, tokenKey: 'green' },
        { label: 'On Proses', val: onProses, tokenKey: 'yellow' },
        { label: 'Belum Diupdate', val: belumDiupdate, tokenKey: 'azure' }
    ];

    if (legendEl) {
        legendEl.innerHTML = segments.map(seg => {
            const pct = total > 0 ? Math.round((seg.val / total) * 100) : 0;
            return `<div class="donut-legend-item">
                <span class="dot" style="background:var(--${seg.tokenKey})"></span>
                <span>${seg.label}</span>
                <span class="pct">${seg.val} (${pct}%)</span>
            </div>`;
        }).join('');
    }

    if (total === 0) {
        wrapper.innerHTML = `<div style="display:flex;align-items:center;justify-content:center;height:100%;font-size:12px;color:var(--text-muted)">Belum ada data kontainer</div>`;
        return;
    }

    renderEChart(wrapper, (echarts, tokens) => ({
        textStyle: { fontFamily: "'Inter', sans-serif", color: tokens.textMuted },
        tooltip: {
            trigger: 'item',
            backgroundColor: tokens.bgSurface,
            borderColor: tokens.borderLight,
            borderWidth: 1,
            padding: [8, 10],
            textStyle: { color: tokens.text, fontSize: 12 },
            formatter: '{b}: {c} ({d}%)'
        },
        legend: { show: false },
        series: [{
            type: 'pie',
            radius: ['62%', '88%'],
            center: ['50%', '50%'],
            avoidLabelOverlap: false,
            label: { show: false },
            labelLine: { show: false },
            data: segments.map(s => ({
                name: s.label,
                value: s.val,
                itemStyle: {
                    color: tokens[s.tokenKey] || tokens.primary,
                    borderColor: tokens.bgSurface,
                    borderWidth: 2
                }
            }))
        }]
    }));
}

async function updateStats(summaries = []) {
    const uniqueFiles = new Set(
        summaries
            .map(item => item.nama_file)
            .filter(name => name && name !== 'Tanpa File')
    );

    const totalShipsEl = document.getElementById('total-ships-count');
    if (totalShipsEl) totalShipsEl.textContent = uniqueFiles.size;

    const totalContainersEl = document.getElementById('total-containers-count');
    if (totalContainersEl) totalContainersEl.textContent = summaries.length;

    let totalItems = 0;
    let totalInspected = 0;
    summaries.forEach(row => {
        totalItems += Number(row.total_items) || 0;
        totalInspected += Number(row.inspected_items) || 0;
    });

    const pct = totalItems > 0 ? Math.round((totalInspected / totalItems) * 100) : 0;
    const pctEl = document.getElementById('inspection-progress-pct');
    const ratioEl = document.getElementById('inspection-ratio-badge');
    const subEl = document.getElementById('inspection-progress-sub');
    const barEl = document.getElementById('inspection-progress-bar');

    if (pctEl) pctEl.textContent = `${pct}%`;
    if (ratioEl) ratioEl.textContent = `${totalInspected.toLocaleString('id-ID')}/${totalItems.toLocaleString('id-ID')}`;
    if (subEl) subEl.textContent = `${totalInspected.toLocaleString('id-ID')} dari ${totalItems.toLocaleString('id-ID')} material diperiksa`;
    if (barEl) barEl.style.width = `${pct}%`;

    const activeUsersEl = document.getElementById('active-users-count');
    if (activeUsersEl) {
        const { count, error } = await supabase
            .from('profiles')
            .select('*', { count: 'exact', head: true });
        activeUsersEl.textContent = (!error && count !== null) ? count : '-';
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initDashboard);
} else {
    initDashboard();
}

document.addEventListener('app:pageLoaded', () => {
    const p = window.location.pathname;
    if (p.endsWith('dashboard.html') || p.endsWith('staff_dashboard.html') || p === '/') {
        isLoadingUpdates = false;
        initDashboard();
    } else {
        teardownRealtimeSubscription();
    }
});
