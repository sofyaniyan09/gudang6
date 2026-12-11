import { supabase, supabaseUrl, supabaseAnonKey } from './supabaseClient.js';
import { requireAuth } from './auth.js';
import { createClient } from '@supabase/supabase-js';
import { initGentelellaShell, showToast } from './components/GentelellaShell.js';
import { escapeHtml } from './utils.js';

const adminAuthClient = createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
        storageKey: 'supabase.admin.auth.token'
    }
});

let allUsersCache = [];
let currentUserIdCache = null;

async function initUserManagement() {
    initGentelellaShell({
        pageKey: 'user-management',
        breadcrumb: ['Home', 'User Management']
    });

    const currentUser = await requireAuth('admin');
    if (!currentUser) return;

    await loadUsers();

    const formAdd = document.getElementById('form-add-user');
    if (formAdd && formAdd.dataset.umBound === 'true') return;
    if (formAdd) formAdd.dataset.umBound = 'true';

    document.getElementById('btn-refresh-users')?.addEventListener('click', async () => {
        await loadUsers();
        showToast('Daftar pengguna diperbarui', { variant: 'success' });
    });

    document.getElementById('users-search')?.addEventListener('input', renderFilteredUsers);
    document.getElementById('filter-role')?.addEventListener('change', renderFilteredUsers);

    const modal = document.getElementById('modal-add-user');
    const modalContent = document.getElementById('modal-content');
    const btnAddUser = document.getElementById('btn-add-user');
    const btnCancelUser = document.getElementById('btn-cancel-user');

    function openModal() {
        modal.classList.remove('hidden');
        void modal.offsetWidth;
        modalContent.classList.remove('scale-95', 'opacity-0');
        modalContent.classList.add('scale-100', 'opacity-100');
    }

    function closeModal() {
        modalContent.classList.remove('scale-100', 'opacity-100');
        modalContent.classList.add('scale-95', 'opacity-0');
        setTimeout(() => {
            modal.classList.add('hidden');
            document.getElementById('form-add-user').reset();
            document.getElementById('add-user-error').classList.add('hidden');
        }, 180);
    }

    btnAddUser.addEventListener('click', openModal);
    btnCancelUser.addEventListener('click', closeModal);
    document.getElementById('modal-backdrop').addEventListener('click', closeModal);

    const resetModal = document.getElementById('modal-reset-password');
    const resetModalContent = document.getElementById('modal-content-reset');
    const btnCancelReset = document.getElementById('btn-cancel-reset');

    window.openResetModal = function (uid, nama) {
        document.getElementById('input-reset-uid').value = uid;
        document.getElementById('reset-target-name').textContent = nama;
        document.getElementById('form-reset-password').reset();
        document.getElementById('reset-password-error').classList.add('hidden');

        resetModal.classList.remove('hidden');
        void resetModal.offsetWidth;
        resetModalContent.classList.remove('scale-95', 'opacity-0');
        resetModalContent.classList.add('scale-100', 'opacity-100');
    };

    function closeResetModal() {
        resetModalContent.classList.remove('scale-100', 'opacity-100');
        resetModalContent.classList.add('scale-95', 'opacity-0');
        setTimeout(() => {
            resetModal.classList.add('hidden');
        }, 180);
    }

    btnCancelReset.addEventListener('click', closeResetModal);
    document.getElementById('modal-backdrop-reset').addEventListener('click', closeResetModal);

    window.deleteUser = async function (uid, nama) {
        if (!confirm(`Apakah Anda yakin ingin menghapus akun ${nama}? (Tindakan ini tidak dapat dibatalkan)`)) {
            return;
        }

        try {
            const { error } = await supabase.rpc('admin_delete_user', { uid: uid });
            if (error) throw error;
            showToast(`Akun ${nama} berhasil dihapus`, { variant: 'success' });
            loadUsers();
        } catch (error) {
            console.error('Error deleting user:', error);
            alert(`Gagal menghapus akun: ${error.message}`);
        }
    };

    const roleModal = document.getElementById('modal-change-role');
    const roleModalContent = document.getElementById('modal-content-role');
    const btnCancelRole = document.getElementById('btn-cancel-role');

    window.changeRole = function (uid, nama, currentRole) {
        const newRole = currentRole === 'admin' ? 'staf' : 'admin';
        document.getElementById('input-role-uid').value = uid;
        document.getElementById('input-role-new').value = newRole;
        document.getElementById('role-target-name').textContent = nama;
        document.getElementById('role-target-new').textContent = newRole.toUpperCase();
        document.getElementById('change-role-error').classList.add('hidden');

        roleModal.classList.remove('hidden');
        void roleModal.offsetWidth;
        roleModalContent.classList.remove('scale-95', 'opacity-0');
        roleModalContent.classList.add('scale-100', 'opacity-100');
    };

    function closeRoleModal() {
        roleModalContent.classList.remove('scale-100', 'opacity-100');
        roleModalContent.classList.add('scale-95', 'opacity-0');
        setTimeout(() => {
            roleModal.classList.add('hidden');
        }, 180);
    }

    btnCancelRole.addEventListener('click', closeRoleModal);
    document.getElementById('modal-backdrop-role').addEventListener('click', closeRoleModal);

    document.getElementById('form-change-role').addEventListener('submit', async (e) => {
        e.preventDefault();
        const uid = document.getElementById('input-role-uid').value;
        const newRole = document.getElementById('input-role-new').value;
        const errorMsg = document.getElementById('change-role-error');
        const submitBtn = document.getElementById('btn-save-role');

        errorMsg.classList.add('hidden');
        submitBtn.disabled = true;
        submitBtn.textContent = 'Memproses...';

        try {
            const { error } = await supabase.rpc('admin_change_role', { uid: uid, new_role: newRole });
            if (error) throw error;
            closeRoleModal();
            showToast('Role pengguna berhasil diperbarui', { variant: 'success' });
            loadUsers();
        } catch (error) {
            console.error('Error changing role:', error);
            errorMsg.textContent = error.message || 'Gagal mengubah role.';
            errorMsg.classList.remove('hidden');
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Ubah Role';
        }
    });

    document.getElementById('form-reset-password').addEventListener('submit', async (e) => {
        e.preventDefault();
        const uid = document.getElementById('input-reset-uid').value;
        const newPassword = document.getElementById('input-new-password').value;
        const errorMsg = document.getElementById('reset-password-error');
        const submitBtn = document.getElementById('btn-save-reset');

        errorMsg.classList.add('hidden');
        submitBtn.disabled = true;
        submitBtn.textContent = 'Memproses...';

        try {
            const { error } = await supabase.rpc('admin_reset_password', {
                uid: uid,
                new_password: newPassword
            });

            if (error) throw error;

            closeResetModal();
            showToast('Kata sandi berhasil direset', { variant: 'success' });
        } catch (error) {
            console.error(error);
            errorMsg.textContent = error.message || 'Gagal mereset sandi.';
            errorMsg.classList.remove('hidden');
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Ubah Sandi';
        }
    });

    document.getElementById('form-add-user').addEventListener('submit', async (e) => {
        e.preventDefault();
        const idNumber = document.getElementById('input-id-number').value.trim();
        const nama = document.getElementById('input-nama').value.trim();
        const password = document.getElementById('input-password').value;
        const role = document.getElementById('input-role').value;
        const errorMsg = document.getElementById('add-user-error');
        const submitBtn = document.getElementById('btn-save-user');

        errorMsg.classList.add('hidden');
        submitBtn.disabled = true;
        submitBtn.textContent = 'Memproses...';

        if (idNumber.length < 7) {
            errorMsg.textContent = 'ID Staf minimal 7 karakter!';
            errorMsg.classList.remove('hidden');
            submitBtn.disabled = false;
            submitBtn.textContent = 'Simpan Akun';
            return;
        }

        try {
            const { data: existingUser } = await supabase
                .from('profiles')
                .select('id_number')
                .eq('id_number', idNumber)
                .single();

            if (existingUser) {
                throw new Error('Nomor ID ini sudah digunakan oleh karyawan lain!');
            }

            const dummyEmail = `${idNumber}@gudang6.com`;
            const { data: authData, error: authError } = await adminAuthClient.auth.signUp({
                email: dummyEmail,
                password: password
            });

            if (authError) throw authError;

            const userId = authData.user.id;
            const { error: insertError } = await supabase
                .from('profiles')
                .upsert({
                    id: userId,
                    id_number: idNumber,
                    nama: nama,
                    role: role
                });

            if (insertError) throw insertError;

            closeModal();
            showToast(`Berhasil membuat akun ${nama} (ID: ${idNumber})`, { variant: 'success' });
            loadUsers();
        } catch (error) {
            console.error(error);
            errorMsg.textContent = error.message || 'Gagal membuat akun.';
            errorMsg.classList.remove('hidden');
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Simpan Akun';
        }
    });
}

function getInitials(name) {
    const clean = String(name || 'U').trim();
    const parts = clean.split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return clean.slice(0, 2).toUpperCase();
}

function renderFilteredUsers() {
    const tableBody = document.getElementById('user-table-body');
    if (!tableBody) return;

    const keyword = (document.getElementById('users-search')?.value || '').trim().toLowerCase();
    const roleFilter = (document.getElementById('filter-role')?.value || '').trim().toLowerCase();

    const filtered = allUsersCache.filter(user => {
        const uRole = String(user.role || '').toLowerCase();
        if (roleFilter === 'admin' && uRole !== 'admin' && uRole !== 'superadmin') return false;
        if (roleFilter === 'staf' && uRole !== 'staf' && uRole !== 'staff') return false;
        if (keyword) {
            const hay = `${user.nama || ''} ${user.id_number || ''} ${uRole}`.toLowerCase();
            if (!hay.includes(keyword)) return false;
        }
        return true;
    });

    if (filtered.length === 0) {
        tableBody.innerHTML = `<tr><td colspan="5" style="padding:32px;text-align:center;color:var(--text-muted)">Tidak ada pengguna yang cocok dengan filter.</td></tr>`;
        return;
    }

    const rowsHtml = filtered.map((user, idx) => {
        const uRole = String(user.role || '').toLowerCase();
        const isAdmin = uRole === 'admin' || uRole === 'superadmin';
        const roleBadge = isAdmin
            ? `<span class="badge-status badge-done">${uRole === 'superadmin' ? 'Super Admin' : 'Admin'}</span>`
            : `<span class="badge-status badge-waiting">Staf</span>`;

        const actionButtons = user.id !== currentUserIdCache
            ? `
                <button type="button" data-um-action="role" class="btn btn-outline btn-sm" style="color:var(--azure)">Ubah Role</button>
                <button type="button" data-um-action="reset" class="btn btn-outline btn-sm" style="color:var(--yellow)">Reset Sandi</button>
                <button type="button" data-um-action="delete" class="btn btn-outline btn-sm" style="color:var(--red);border-color:rgba(214,57,57,0.3)">Hapus</button>
            `
            : `<span class="badge badge-teal">Akun Anda (Terlindungi)</span>`;

        const createdDate = user.created_at
            ? new Date(user.created_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })
            : '-';

        return `
        <tr data-filtered-idx="${idx}">
            <td class="cell-mono" style="font-weight:600;color:var(--text-secondary)">ID: ${escapeHtml(user.id_number || '-')}</td>
            <td>
                <div style="display:flex;align-items:center;gap:10px">
                    <div style="width:34px;height:34px;border-radius:50%;background:var(--primary-lt);color:var(--primary);display:flex;align-items:center;justify-content:center;font-weight:700;font-size:12px;flex-shrink:0">
                        ${escapeHtml(getInitials(user.nama))}
                    </div>
                    <span style="font-weight:600;color:var(--text)">${escapeHtml(user.nama || 'Tanpa Nama')}</span>
                </div>
            </td>
            <td>${roleBadge}</td>
            <td style="font-size:12.5px;color:var(--text-muted)">${escapeHtml(createdDate)}</td>
            <td style="text-align:right">
                <div style="display:flex;align-items:center;justify-content:flex-end;gap:6px">${actionButtons}</div>
            </td>
        </tr>`;
    });

    tableBody.innerHTML = rowsHtml.join('');
    tableBody.querySelectorAll('tr[data-filtered-idx]').forEach(tr => {
        const user = filtered[Number(tr.dataset.filteredIdx)];
        if (!user) return;
        tr.querySelector('[data-um-action="role"]')?.addEventListener('click', () => window.changeRole(user.id, user.nama || 'Tanpa Nama', user.role));
        tr.querySelector('[data-um-action="reset"]')?.addEventListener('click', () => window.openResetModal(user.id, user.nama || 'Tanpa Nama'));
        tr.querySelector('[data-um-action="delete"]')?.addEventListener('click', () => window.deleteUser(user.id, user.nama || 'Tanpa Nama'));
    });
}

async function loadUsers() {
    const { data: { session } } = await supabase.auth.getSession();
    currentUserIdCache = session?.user?.id || null;
    const tableBody = document.getElementById('user-table-body');
    tableBody.innerHTML = `<tr><td colspan="5" style="padding:36px;text-align:center;color:var(--text-muted)"><span class="material-symbols-outlined animate-spin" style="font-size:28px;color:var(--primary);display:block;margin-bottom:8px">sync</span> Memuat daftar pengguna...</td></tr>`;

    const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .order('created_at', { ascending: true });

    if (error) {
        console.error(error);
        tableBody.innerHTML = `<tr><td colspan="5" style="padding:28px;text-align:center;color:var(--red)">Gagal memuat data pengguna.</td></tr>`;
        return;
    }

    allUsersCache = data || [];

    const totalAdmins = allUsersCache.filter(u => {
        const r = String(u.role || '').toLowerCase();
        return r === 'admin' || r === 'superadmin';
    }).length;
    const totalStaff = allUsersCache.length - totalAdmins;

    const elTotal = document.getElementById('stat-total-users');
    const elAdmins = document.getElementById('stat-total-admins');
    const elStaff = document.getElementById('stat-total-staff');
    if (elTotal) elTotal.textContent = allUsersCache.length;
    if (elAdmins) elAdmins.textContent = totalAdmins;
    if (elStaff) elStaff.textContent = totalStaff;

    if (allUsersCache.length === 0) {
        tableBody.innerHTML = `<tr><td colspan="5" style="padding:32px;text-align:center;color:var(--text-muted)">Belum ada akun terdaftar.</td></tr>`;
        return;
    }

    renderFilteredUsers();
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initUserManagement);
} else {
    initUserManagement();
}

document.addEventListener('app:pageLoaded', () => {
    if (window.location.pathname.endsWith('user_management.html')) {
        initUserManagement();
    }
});
