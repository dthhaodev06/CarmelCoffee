

(function () {
    var hide = function () {
        var el = document.getElementById('carmelSplash');
        if (el) { el.style.opacity = '0'; setTimeout(function () { el.remove(); }, 300); }
    };
    window.addEventListener('DOMContentLoaded', function () { setTimeout(hide, 250); });
    setTimeout(hide, 2500);
})();
function getLocalDateString(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function escapeHtml(text) {
    if (text === null || text === undefined) return '';
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}

let currentUser = JSON.parse(localStorage.getItem('currentUser'));

const isLocalDev = ['localhost', '127.0.0.1'].includes(window.location.hostname);
const API_BASE = isLocalDev ? '' : 'https://carmelcoffee.onrender.com';

let sessionExpiredShown = false;

async function apiFetch(url, options = {}) {
    const headers = new Headers(options.headers || {});
    if (currentUser && currentUser.token) {
        headers.set('Authorization', `Bearer ${currentUser.token}`);
    }
    const fullUrl = url.startsWith('http') ? url : `${API_BASE}${url}`;
    const res = await fetch(fullUrl, { ...options, headers });
    // Phiên hết hạn: báo rõ và dừng lại, không để app hiện "đã gửi" trong khi server từ chối
    if (res.status === 401 && !url.includes('/api/unsubscribe')) {
        if (!sessionExpiredShown) {
            sessionExpiredShown = true;
            localStorage.removeItem('currentUser');
            alert('Phiên đăng nhập đã hết hạn');
            window.location.href = 'index.html';
        }
        return new Promise(() => { });
    }
    return res;
} if (!currentUser || !currentUser.name) {
    alert('Phiên làm việc đã hết hạn. Vui lòng đăng nhập!');
    window.location.href = 'index.html';
}

async function handleLogout() {
    try {
        if ('serviceWorker' in navigator) {
            const reg = await navigator.serviceWorker.getRegistration();
            if (reg) {
                const sub = await reg.pushManager.getSubscription();
                if (sub) {
                    await apiFetch('/api/unsubscribe', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ endpoint: sub.endpoint })
                    }).catch(() => { });
                    await sub.unsubscribe();
                }
            }
        }
    } catch (e) { }

    localStorage.removeItem('currentUser');
    window.location.href = 'index.html';
}
const daysOfWeek = [
    { key: 't2', label: 'Thứ 2' }, { key: 't3', label: 'Thứ 3' }, { key: 't4', label: 'Thứ 4' },
    { key: 't5', label: 'Thứ 5' }, { key: 't6', label: 'Thứ 6' }, { key: 't7', label: 'Thứ 7' }, { key: 'cn', label: 'Chủ Nhật' }
];

let currentWeekOffset = 1;

function getMondayDate(offset = 0) {
    const now = new Date();
    const currentDay = now.getDay();
    const diffToMonday = (currentDay === 0 ? -6 : 1) - currentDay;
    const monday = new Date(now);
    monday.setDate(now.getDate() + diffToMonday + (offset * 7));
    monday.setHours(0, 0, 0, 0);
    return monday;
}

function getWeekKey(offset = 0) {
    const monday = getMondayDate(offset);
    const yyyy = monday.getFullYear();
    const mm = String(monday.getMonth() + 1).padStart(2, '0');
    const dd = String(monday.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

function getCurrentRoster() {
    const weekKey = getWeekKey(currentWeekOffset);
    const rostersByWeek = JSON.parse(localStorage.getItem('carmel_rosters_by_week')) || {};
    let roster = rostersByWeek[weekKey];
    if (!roster && currentWeekOffset === 0) {
        roster = JSON.parse(localStorage.getItem('carmel_master_roster')) || {};
    } else {
        roster = roster ? { ...roster } : {};
    }

    const pinnedMap = typeof getPinnedStaffMap === 'function' ? getPinnedStaffMap() : {};
    Object.keys(pinnedMap).forEach(name => {
        if (!roster[name]) {
            roster[name] = { ...pinnedMap[name] };
        }
    });

    return roster;
}
function getRostersForMonthCalculation() {
    const rostersByWeek = JSON.parse(localStorage.getItem('carmel_rosters_by_week')) || {};
    const currentWeekKey = getWeekKey(0);
    if (!rostersByWeek[currentWeekKey]) {
        rostersByWeek[currentWeekKey] = JSON.parse(localStorage.getItem('carmel_master_roster')) || {};
    }
    return rostersByWeek;
}

let isSavingData = false;
let lastMutationTimestamp = 0;

function markLocalMutation() {
    lastMutationTimestamp = Date.now();
}
async function saveCurrentRoster(roster) {
    isSavingData = true;
    markLocalMutation();
    try {
        const weekKey = getWeekKey(currentWeekOffset);
        const rostersByWeek = JSON.parse(localStorage.getItem('carmel_rosters_by_week')) || {};
        rostersByWeek[weekKey] = roster;
        localStorage.setItem('carmel_rosters_by_week', JSON.stringify(rostersByWeek));
        if (currentWeekOffset === 0) localStorage.setItem('carmel_master_roster', JSON.stringify(roster));
        await pushDataToServer({
            carmel_rosters_by_week: { [weekKey]: roster },
            ...(currentWeekOffset === 0 ? { carmel_master_roster: roster } : {})
        });
    } finally {
        markLocalMutation();
        isSavingData = false;
    }
}
function getCurrentRegistrations() {
    const weekKey = getWeekKey(currentWeekOffset);
    const regsByWeek = JSON.parse(localStorage.getItem('carmel_registrations_by_week')) || {};
    if (!regsByWeek[weekKey] && currentWeekOffset === 0) return JSON.parse(localStorage.getItem('all_staff_registrations')) || {};
    return regsByWeek[weekKey] || {};
}

async function saveCurrentRegistrations(allReg) {
    isSavingData = true;
    markLocalMutation();
    try {
        const weekKey = getWeekKey(currentWeekOffset);
        const regsByWeek = JSON.parse(localStorage.getItem('carmel_registrations_by_week')) || {};
        regsByWeek[weekKey] = allReg;
        localStorage.setItem('carmel_registrations_by_week', JSON.stringify(regsByWeek));
        if (currentWeekOffset === 0) localStorage.setItem('all_staff_registrations', JSON.stringify(allReg));
        await pushDataToServer({ carmel_registrations_by_week: regsByWeek, all_staff_registrations: allReg });
    } finally {
        markLocalMutation();
        isSavingData = false;
    }
}
function changeWeek(delta, resetToZero = false) {
    currentWeekOffset = resetToZero ? 1 : currentWeekOffset + delta;
    updateCurrentWeekDates();
    renderRosterGridTable();
    renderSalaryTable();
    renderMyWorkStats();
    loadStaffCurrentSelection();
}

function getStaffHourlyRate(staffName) {
    const users = JSON.parse(localStorage.getItem('carmel_full_users')) || {};
    if (users[staffName] && users[staffName].hourlyRate) return parseInt(users[staffName].hourlyRate, 10) || 25000;
    const customRates = JSON.parse(localStorage.getItem('carmel_staff_rates')) || {};
    return customRates[staffName] || 25000;
}

function setStaffHourlyRate(staffName, newRate) {
    const rateNum = parseInt(newRate, 10);
    if (isNaN(rateNum) || rateNum < 0) { alert('Mức lương không hợp lệ!'); return false; }
    const customRates = JSON.parse(localStorage.getItem('carmel_staff_rates')) || {};
    customRates[staffName] = rateNum;
    localStorage.setItem('carmel_staff_rates', JSON.stringify(customRates));
    const users = JSON.parse(localStorage.getItem('carmel_full_users')) || {};
    if (users[staffName]) { users[staffName].hourlyRate = rateNum; localStorage.setItem('carmel_full_users', JSON.stringify(users)); }
    pushDataToServer({ carmel_full_users: users, carmel_staff_rates: customRates });
    apiFetch('/api/save-data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ carmel_full_users: users, carmel_staff_rates: customRates })
    }).catch(() => { });
    renderSalaryTable();
    renderAccountsTable();
    return true;
}

function promptChangeRate(staffName) {
    if (currentUser.role !== 'manager') return;
    const currentRate = getStaffHourlyRate(staffName);
    const input = prompt(`Nhập mức lương mới cho ${staffName} (VNĐ):`, currentRate);
    if (input !== null && input.trim() !== '') {
        if (setStaffHourlyRate(staffName, input.trim())) alert(`Đã cập nhật mức lương của ${staffName}!`);
    }
}

function parseShiftHours(shiftStr) {
    if (!shiftStr || shiftStr === 'Off' || shiftStr === '-') return 0;
    const hrs = calculateShiftHoursFromText(shiftStr);
    return Math.round(hrs * 10) / 10;
}
const inventoryMinimumStock = {
    "Hạt Robusta": { unit: "Kg", minStock: 7 },
    "Hạt Cầu Đất": { unit: "Kg", minStock: 1 },
    "Hạt Núi Min": { unit: "Kg", minStock: 1 },
    "Sữa Đặc": { unit: "hộp", minStock: 4 },
    "Sữa Tươi": { unit: "bịch", minStock: 2 },
    "Syrup Đào": { unit: "chai", minStock: 2 },
    "Syrup Sơri": { unit: "chai", minStock: 1 },
    "Syrup Thơm": { unit: "chai", minStock: 2 },
    "Syrup Vải": { unit: "chai", minStock: 2 },
    "Đường": { unit: "Kg", minStock: 2 },
    "Trân Châu OK": { unit: "bịch", minStock: 2 },
    "Hũ Đào": { unit: "hũ", minStock: 2 },
    "Hũ Vải": { unit: "hũ", minStock: 2 },
    "Bịch Dâu Tằm": { unit: "Kg", minStock: 0.3 },
    "Bịch Đác Thơm": { unit: "Kg", minStock: 0.3 },
    "Bịch Đác": { unit: "Kg", minStock: 0.3 },
    "Muối": { unit: "Kg", minStock: 0.3 },
    "Matcha": { unit: "Kg", minStock: 0.25 },
    "Chocolate": { unit: "Kg", minStock: 0.25 },
    "Trà Nhài": { unit: "Kg", minStock: 0.3 },
    "Trà Bá Tước": { unit: "Kg", minStock: 0.3 },
    "Trà Olong": { unit: "Kg", minStock: 0.2 },
    "Trà Gạo Rang": { unit: "Kg", minStock: 0.2 },
    "Bột Béo": { unit: "Kg", minStock: 0.3 }
};

function normalizeInventoryItems(items) {
    return (Array.isArray(items) ? items : []).map(item => {
        const rule = inventoryMinimumStock[item.name];
        if (rule && item.customRule !== true) {
            return { ...item, unit: rule.unit, minStock: rule.minStock };
        }
        return item;
    });
}

const defaultItems = [
    { id: 1, name: "Hạt Robusta", unit: "Kg", minStock: 7, inQty: 0, outQty: 5 },
    { id: 2, name: "Hạt Cầu Đất", unit: "Kg", minStock: 1, inQty: 15, outQty: 3 },
    { id: 3, name: "Hạt Núi Min", unit: "Kg", minStock: 1, inQty: 10, outQty: 2 },
    { id: 4, name: "Sữa Đặc", unit: "hộp", minStock: 4, inQty: 50, outQty: 12 },
    { id: 5, name: "Sữa Tươi", unit: "bịch", minStock: 2, inQty: 40, outQty: 15 },
    { id: 6, name: "Syrup Đào", unit: "chai", minStock: 2, inQty: 12, outQty: 2 },
    { id: 7, name: "Syrup Sơri", unit: "chai", minStock: 1, inQty: 8, outQty: 1 },
    { id: 8, name: "Syrup Thơm", unit: "chai", minStock: 2, inQty: 6, outQty: 1 },
    { id: 9, name: "Syrup Vải", unit: "chai", minStock: 2, inQty: 10, outQty: 2 },
    { id: 10, name: "Đường", unit: "Kg", minStock: 2, inQty: 30, outQty: 5 },
    { id: 11, name: "Trân Châu OK", unit: "bịch", minStock: 2, inQty: 15, outQty: 3 },
    { id: 12, name: "Hũ Đào", unit: "hũ", minStock: 2, inQty: 12, outQty: 2 },
    { id: 13, name: "Hũ Vải", unit: "hũ", minStock: 2, inQty: 12, outQty: 2 },
    { id: 14, name: "Bịch Dâu Tằm", unit: "Kg", minStock: 0.3, inQty: 8, outQty: 1 },
    { id: 15, name: "Bịch Đác Thơm", unit: "Kg", minStock: 0.3, inQty: 10, outQty: 2 },
    { id: 16, name: "Muối", unit: "Kg", minStock: 0.3, inQty: 5, outQty: 1 },
    { id: 17, name: "Matcha", unit: "Kg", minStock: 0.25, inQty: 6, outQty: 1 },
    { id: 18, name: "Chocolate", unit: "Kg", minStock: 0.25, inQty: 6, outQty: 1 },
    { id: 19, name: "Trà Nhài", unit: "Kg", minStock: 0.3, inQty: 10, outQty: 2 },
    { id: 20, name: "Trà Bá Tước", unit: "Kg", minStock: 0.3, inQty: 8, outQty: 1 },
    { id: 21, name: "Trà Olong", unit: "Kg", minStock: 0.2, inQty: 10, outQty: 2 },
    { id: 22, name: "Trà Gạo Rang", unit: "Kg", minStock: 0.2, inQty: 8, outQty: 1 },
    { id: 23, name: "Bột Béo", unit: "Kg", minStock: 0.3, inQty: 15, outQty: 3 }
];

let inventory = normalizeInventoryItems(JSON.parse(localStorage.getItem('carmel_inventory')) || defaultItems);
let currentKeyword = "";

async function syncDataFromServer() {
    if (isSavingData || (Date.now() - lastMutationTimestamp < 5000)) return;
    const syncStartedAt = Date.now();
    try {
        const res = await apiFetch('/api/data');
        if (!res.ok) return;
        const data = await res.json();

        if (isSavingData || lastMutationTimestamp > syncStartedAt) return;
        if (data.users) {
            const userAccounts = {};
            Object.keys(data.users).forEach(u => userAccounts[u] = data.users[u].role);
            localStorage.setItem('carmel_user_accounts', JSON.stringify(userAccounts));
            localStorage.setItem('carmel_full_users', JSON.stringify(data.users));
        }
        if (data.staffRates) localStorage.setItem('carmel_staff_rates', JSON.stringify(data.staffRates));
        if (data.registrations) localStorage.setItem('all_staff_registrations', JSON.stringify(data.registrations));
        if (data.carmel_registrations_by_week) localStorage.setItem('carmel_registrations_by_week', JSON.stringify(data.carmel_registrations_by_week));
        if (data.carmel_reg_meta_by_week) localStorage.setItem('carmel_reg_meta_by_week', JSON.stringify(data.carmel_reg_meta_by_week));
        if (data.masterRoster) localStorage.setItem('carmel_master_roster', JSON.stringify(data.masterRoster));
        if (data.carmel_rosters_by_week) localStorage.setItem('carmel_rosters_by_week', JSON.stringify(data.carmel_rosters_by_week));
        if (data.shiftRequests) localStorage.setItem('carmel_shift_requests', JSON.stringify(data.shiftRequests));
        if (data.carmel_pinned_staff) localStorage.setItem('carmel_pinned_staff', JSON.stringify(data.carmel_pinned_staff));
        if (data.carmel_custom_shift_codes) localStorage.setItem('carmel_custom_shift_codes', JSON.stringify(data.carmel_custom_shift_codes));
        if (data.carmel_audit_logs) localStorage.setItem('carmel_audit_logs', JSON.stringify(data.carmel_audit_logs));
        if (data.carmel_pos_orders) localStorage.setItem('carmel_pos_orders', JSON.stringify(data.carmel_pos_orders));
        if (data.carmel_pos_qr_config) localStorage.setItem('carmel_pos_qr_config', JSON.stringify(data.carmel_pos_qr_config));
        const serverInv = data.inventory && data.inventory.length > 0 ? data.inventory : null;
        if (serverInv) {
            inventory = normalizeInventoryItems(serverInv);
            localStorage.setItem('carmel_inventory', JSON.stringify(inventory));
        }

        if (data.revenue) localStorage.setItem('carmel_revenue_records', JSON.stringify(data.revenue));
        if (data.expenses) localStorage.setItem('carmel_expense_records', JSON.stringify(data.expenses));

        updateUserInfoUI();
        updateStaffDropdowns();
        renderTable();
        renderRosterGridTable();
        renderSalaryTable();
        renderMyWorkStats();
        renderShiftRequests();
        renderExpenseTable();
        renderRevenueTable();
        renderProfitReport();
        renderAccountsTable();
        renderMyShiftRegHistory();
    } catch (e) {
        console.warn("Lỗi đồng bộ:", e);
    }
}

async function pushDataToServer(payload) {
    try {
        await apiFetch('/api/save-data', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
    } catch (e) {
        console.warn("Lỗi gửi dữ liệu lên server:", e);
    }
}

function toggleTradeMenu() {
    const sub = document.getElementById('tradeSubmenu');
    if (sub) sub.style.display = sub.style.display === 'none' ? 'block' : 'none';
}

// ĐÓNG SIDEBAR TRÊN MOBILE
function closeSidebarMobile() {
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('sidebarOverlay');
    if (sidebar) sidebar.classList.remove('mobile-open');
    if (overlay) overlay.style.display = 'none';
}

function toggleSidebar() {
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('sidebarOverlay');
    if (window.innerWidth <= 768) {
        sidebar.classList.toggle('mobile-open');
        if (overlay) {
            overlay.style.display = sidebar.classList.contains('mobile-open') ? 'block' : 'none';
        }
    } else {
        sidebar.classList.toggle('collapsed');
    }
}

// CHUYỂN TAB VÀ TỰ ĐỘNG ĐÓNG MENU
function showTab(tab) {
    if (['salary', 'revenue', 'expense', 'profit', 'logs', 'accounts'].includes(tab) && currentUser.role !== 'manager') {
        alert('Mục này chỉ dành riêng cho Quản lý!');
        return;
    }

    // Tự động đóng menu trên thiết bị di động
    if (window.innerWidth <= 768) {
        closeSidebarMobile();
    }

    ['checkin', 'pos', 'pos-receive', 'nvl', 'shift', 'pass-shift', 'swap-shift', 'schedule', 'my-stats', 'salary', 'revenue', 'expense', 'accounts', 'profit', 'logs', 'profile'].forEach(t => {
        const sec = document.getElementById('tab-' + t);
        if (sec) sec.style.display = (t === tab) ? 'block' : 'none';
        const menu = document.getElementById('menu-' + t);
        if (menu) menu.classList.toggle('active', t === tab);
    });

    const menuPosParent = document.getElementById('menu-pos-parent');
    if (menuPosParent) menuPosParent.classList.toggle('active', tab === 'pos' || tab === 'pos-receive');

    const menuTradeParent = document.getElementById('menu-trade-parent');
    if (menuTradeParent) menuTradeParent.classList.toggle('active', tab === 'pass-shift' || tab === 'swap-shift');

    const fabBtn = document.getElementById('btnAddNewNvlFab');
    if (fabBtn) fabBtn.style.display = (tab === 'nvl') ? 'inline-flex' : 'none';

    const title = document.getElementById('pageTitle');
    if (tab === 'checkin') { title.innerHTML = '<strong>Điểm Danh</strong>'; initCheckinMapTab(); }
    if (tab === 'pos') { title.innerHTML = '<strong>Order</strong>'; initPosTab(); }
    if (tab === 'pos-receive') { title.innerHTML = '<strong>Nhận Đơn</strong>'; initKitchenReceiveTab(); }
    if (tab === 'nvl') { title.innerHTML = '<strong>Thống Kê Kho Nguyên Vật Liệu</strong>'; renderTable(); }
    if (tab === 'shift') { title.innerHTML = '<strong>Cổng Đăng Ký Ca Làm Việc Hàng Tuần</strong>'; loadStaffCurrentSelection(); }
    if (tab === 'pass-shift') { title.innerHTML = '<strong>Yêu Cầu Pass Ca Làm Việc</strong>'; updateStaffDropdowns(); renderShiftRequests(); }
    if (tab === 'swap-shift') { title.innerHTML = '<strong>Yêu Cầu Đổi Ca Làm Việc</strong>'; updateStaffDropdowns(); renderShiftRequests(); }
    if (tab === 'schedule') { title.innerHTML = '<strong>Bảng Lịch Làm</strong>'; renderRosterGridTable(); }
    if (tab === 'my-stats') { title.innerHTML = '<strong>Thống Kê Công Làm</strong>'; initMyWorkStats(); }
    if (tab === 'salary') { title.innerHTML = '<strong>Chấm Công & Tính Lương</strong>'; initSalaryTab(); }
    if (tab === 'revenue') { title.innerHTML = '<strong>Quản Lý Doanh Thu Cửa Hàng</strong>'; initRevenueTab(); }
    if (tab === 'expense') { title.innerHTML = '<strong>Quản Lý Chi Phí</strong>'; initExpenseTab(); }
    if (tab === 'accounts') { title.innerHTML = '<strong>Quản Lý & Cấp Mức Lương</strong>'; renderAccountsTable(); }
    if (tab === 'logs') { title.innerHTML = '<strong>Nhật Ký Hoạt Động</strong>'; loadAuditLogs(); }
    if (tab === 'profit') { title.innerHTML = '<strong>Báo Cáo Lợi Nhuận</strong>'; initProfitTab(); }
    if (tab === 'profile') { title.innerHTML = '<strong>Thông Tin Cá Nhân</strong>'; renderMyProfileTab(); }
}

function updateUserInfoUI() {
    const isManager = currentUser.role === 'manager';
    if (document.getElementById('userNameDisplay')) document.getElementById('userNameDisplay').textContent = currentUser.name;
    if (document.getElementById('currentStaffNameDisplay')) document.getElementById('currentStaffNameDisplay').textContent = currentUser.name;

    const roleBadge = document.getElementById('userRoleBadge');
    if (roleBadge) {
        roleBadge.textContent = isManager ? 'Quản lý' : 'Nhân viên';
        roleBadge.style.background = isManager ? '#fef3c7' : '#e0f2fe';
        roleBadge.style.color = isManager ? '#b45309' : '#0369a1';
    }
    const myStatsMenu = document.getElementById('menu-my-stats');
    if (myStatsMenu) myStatsMenu.style.display = !isManager ? 'block' : 'none';

    ['menu-salary', 'menu-revenue', 'menu-expense', 'menu-profit', 'menu-accounts', 'menu-logs'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = isManager ? 'block' : 'none';
    });

    ['btnResetInventory', 'btnClearSchedule', 'btnAutoBalance', 'btnPublishRoster', 'btnPosQrSettings'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = isManager ? 'inline-block' : 'none';
    });
    // Bên trong hàm updateUserInfoUI(), ngay chỗ kiểm tra role === 'manager'
    if (currentUser && currentUser.role === 'manager') {
        ['btnResetInventory', 'btnClearSchedule', 'btnAutoBalance', 'btnPublishRoster', 'btnPosQrSettings'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.style.display = 'inline-block';
        });

    }


}

async function createNewAccountByAdmin() {
    if (currentUser.role !== 'manager') return;
    const nameInput = document.getElementById('newStaffNameInput').value.trim();
    const passInput = document.getElementById('newStaffPassInput').value.trim();
    const rateInput = parseInt(document.getElementById('newStaffRateInput').value, 10) || 25000;
    const roleInput = document.getElementById('newStaffRoleSelect').value;

    if (!nameInput || !passInput) { alert('Vui lòng nhập đầy đủ tên và mật khẩu!'); return; }
    let formattedName = nameInput.charAt(0).toUpperCase() + nameInput.slice(1);

    try {
        const res = await apiFetch('/api/users/create', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: formattedName, pass: passInput, role: roleInput, hourlyRate: rateInput, actor: currentUser.name })
        });
        const result = await res.json();
        if (!result.success) { alert('❌ ' + result.message); return; }
        alert('✅ ' + result.message);
        document.getElementById('newStaffNameInput').value = '';
        document.getElementById('newStaffPassInput').value = '';
        await syncDataFromServer();
    } catch (e) {
        alert('Lỗi tạo tài khoản!');
    }
}

function togglePassVisibility(id) {
    const el = document.getElementById(id);
    if (el) el.textContent = el.textContent === '••••••' ? el.getAttribute('data-real-pass') : '••••••';
}

function renderAccountsTable() {
    const tbody = document.getElementById('accountsTableBody');
    if (!tbody) return;
    tbody.innerHTML = '';
    const users = JSON.parse(localStorage.getItem('carmel_full_users')) || {};
    const names = Object.keys(users);

    if (names.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: #94a3b8; padding: 20px;">Chưa có dữ liệu.</td></tr>`;
        return;
    }

    names.forEach((name, idx) => {
        const u = users[name];
        const isManager = u.role === 'manager';
        const isAdmin = name.toLowerCase() === 'admin';
        const staffRate = getStaffHourlyRate(name);
        const passSpanId = `pass-view-${idx}`;

        const tr = document.createElement('tr');
        tr.innerHTML = `
<td style="text-align: center;"><strong>${idx + 1}</strong></td>
          <td><strong style="cursor: pointer; color: #0f172a; text-decoration: none;" onclick="openManagerProfileModal('${escapeHtml(name)}')">${escapeHtml(name)}</strong></td>
          <td style="text-align: center;">
            <span style="font-size: 11.5px; padding: 3px 8px; border-radius: 12px; font-weight: 600; background: ${isManager ? '#fef3c7' : '#e0f2fe'}; color: ${isManager ? '#b45309' : '#0369a1'};">
              ${isManager ? 'Quản lý' : 'Nhân viên'}
            </span>
          </td>          <td style="text-align: center;">
            <span style="cursor: pointer; padding: 4px 8px; border-radius: 6px; background: #f0fdf4; color: #15803d; font-weight: 700; border: 1px solid #bbf7d0;" onclick="promptChangeRate('${escapeHtml(name)}')">
              ${staffRate.toLocaleString('vi-VN')}
            </span>
          </td>
          <td style="text-align: center;">
            <span id="${passSpanId}" data-real-pass="${escapeHtml(u.pass || '')}" style="font-family: monospace;">••••••</span>
            <button onclick="togglePassVisibility('${passSpanId}')" style="background: none; border: none; cursor: pointer; margin-left: 6px;">👁️</button>
          </td>
<td style="text-align: center;">
            <button class="btn-action" style="padding: 3px 8px; font-size: 11px; margin-right: 4px;" onclick="openManagerProfileModal('${escapeHtml(name)}')">Hồ sơ</button>
            ${isAdmin ? '' : `<button class="btn-action btn-reset" style="padding: 3px 8px; font-size: 11px; background:#dc2626;" onclick="deleteAccountByAdmin('${escapeHtml(name)}')">Xóa</button>`}
          </td>      
            `;
        tbody.appendChild(tr);
    });
}

async function deleteAccountByAdmin(staffName) {
    if (currentUser.role !== 'manager') return;
    if (!confirm(`Bạn có chắc muốn xóa tài khoản "${staffName}" không?`)) return;

    try {
        const res = await apiFetch(`/api/users/${encodeURIComponent(staffName)}?actor=${encodeURIComponent(currentUser.name)}`, {
            method: 'DELETE'
        });
        const result = await res.json().catch(() => ({}));
        if (res.ok && result.success) {
            alert(`Đã xóa tài khoản "${staffName}"!`);
            await syncDataFromServer();
        } else {
            alert('❌ ' + (result.message || `Không thể xóa (Mã lỗi ${res.status})`));
        }
    } catch (e) {
        alert('Lỗi kết nối máy chủ!');
    }
}
let currentInventoryFilter = 'all';

function setInventoryFilter(mode) {
    currentInventoryFilter = mode;
    const btnAll = document.getElementById('btnFilterInvAll');
    const btnLow = document.getElementById('btnFilterInvLow');
    if (btnAll && btnLow) {
        btnAll.style.background = mode === 'all' ? '#2563eb' : 'transparent';
        btnAll.style.color = mode === 'all' ? '#ffffff' : '#475569';
        btnLow.style.background = mode === 'low' ? '#dc2626' : 'transparent';
        btnLow.style.color = mode === 'low' ? '#ffffff' : '#475569';
    }
    renderTable();
}

function handleSearch(keyword) {
    currentKeyword = keyword.trim().toLowerCase();
    renderTable();
}

let inventoryQueue = Promise.resolve();
let inventoryPending = 0;

// Chỉ gửi thay đổi vừa làm; server áp vào kho mới nhất rồi trả lại cả danh sách
function syncInventoryToBackend(ops, logActionText = '', logDetailText = '') {
    isSavingData = true;
    inventoryPending++;
    markLocalMutation();
    localStorage.setItem('carmel_inventory', JSON.stringify(inventory));
    renderTable();
    const body = JSON.stringify({ ops, fallback: inventory });

    inventoryQueue = inventoryQueue.then(async () => {
        let saved = false;
        try {
            const res = await apiFetch('/api/inventory', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body
            });
            const result = await res.json();
            if (!res.ok || !result.success) throw new Error(result.message || res.status);
            saved = true;
            if (inventoryPending === 1) {
                inventory = normalizeInventoryItems(result.items);
                localStorage.setItem('carmel_inventory', JSON.stringify(inventory));
                renderTable();
            }
            if (logActionText && typeof addAuditLog === 'function') addAuditLog(logActionText, logDetailText);
        } catch (e) {
            console.error('Lỗi cập nhật kho:', e);
            alert('❌ Chưa lưu được kho. Kiểm tra mạng rồi thao tác lại.');
        } finally {
            inventoryPending--;
            if (inventoryPending === 0) {
                isSavingData = false;
                lastMutationTimestamp = 0;
                if (!saved) syncDataFromServer();
            }
        }
    });
    return inventoryQueue;
}
let quickNvlState = { id: null, mode: 'in' };

function renderTable() {
    const cardList = document.getElementById('inventoryCardList');
    if (!cardList) return;

    const lowCount = inventory.filter(item => {
        const st = Math.max(0, Number(item.inQty) - Number(item.outQty));
        const minSt = Number.isFinite(Number(item.minStock)) ? Number(item.minStock) : 3;
        return st <= minSt;
    }).length;
    const lowBadge = document.getElementById('invLowCountBadge');
    if (lowBadge) lowBadge.textContent = lowCount;

    const filteredList = inventory.filter(item => {
        const matchKw = item.name.toLowerCase().includes(currentKeyword);
        const stock = Math.max(0, Number(item.inQty) - Number(item.outQty));
        const minStock = Number.isFinite(Number(item.minStock)) ? Number(item.minStock) : 3;
        const matchFilter = currentInventoryFilter === 'all' || stock <= minStock;
        return matchKw && matchFilter;
    });

    if (filteredList.length === 0) {
        cardList.innerHTML = `<div style="grid-column: 1/-1; text-align: center; padding: 28px; color: #94a3b8;">Không có nguyên vật liệu nào trong mục này.</div>`;
        return;
    }

    if (currentInventoryFilter === 'low') {
        cardList.innerHTML = `
          <div class="nvl-low-alert-list">
            ${filteredList.map(item => {
            const stock = Math.round(Math.max(0, Number(item.inQty) - Number(item.outQty)) * 100) / 100;
            const minStock = Number.isFinite(Number(item.minStock)) ? Number(item.minStock) : 3;
            return `
                  <div class="nvl-low-alert-row">
                    <div>
                      <div class="nvl-low-alert-name">${escapeHtml(item.name)}</div>
                      <div class="nvl-low-alert-sub">Định mức tối thiểu: ${minStock} ${escapeHtml(item.unit)}</div>
                    </div>
                    <span class="nvl-low-alert-badge">Còn ${stock} ${escapeHtml(item.unit)}</span>
                  </div>
                `;
        }).join('')}
          </div>
        `;
        return;
    }

    cardList.innerHTML = filteredList.map(item => {
        const stock = Math.round(Math.max(0, Number(item.inQty) - Number(item.outQty)) * 100) / 100;
        const minStock = Number.isFinite(Number(item.minStock)) ? Number(item.minStock) : 3;
        const isLow = stock <= minStock;

        return `
          <div class="nvl-card ${isLow ? 'is-low' : ''}">
            <div class="nvl-card-top">
              <div>
                <div class="nvl-card-name">${escapeHtml(item.name)}</div>
                <div class="nvl-card-meta">
                  Nhập: <strong>${item.inQty}</strong> • Xuất: <strong>${item.outQty}</strong>
                </div>
                <div class="nvl-card-meta" style="margin-top: 3px;">
                  Định mức: <span style="cursor: pointer; text-decoration: underline; color: #0284c7; font-weight: 600;" onclick="editNvlMinStock(${item.id})">${minStock} ${escapeHtml(item.unit)}</span>
                  • <span style="cursor: pointer; color: #dc2626;" onclick="deleteNvlItem(${item.id})">Xóa</span>
                </div>
              </div>
              <div class="nvl-card-stock">
                <div class="nvl-stock-num">${stock}</div>
                <div class="nvl-stock-unit">${escapeHtml(item.unit)} • ${isLow ? 'Sắp hết' : 'Ổn định'}</div>
              </div>
            </div>
            <div class="nvl-card-actions">
              <button type="button" class="nvl-btn-out" onclick="quickAdjustNvl(${item.id}, 'out')">- Lấy ra</button>
              <button type="button" class="nvl-btn-in" onclick="quickAdjustNvl(${item.id}, 'in')">+ Nhập thêm</button>
            </div>
          </div>
        `;
    }).join('');
}

function quickAdjustNvl(id, mode) {
    const target = inventory.find(i => i.id === id);
    if (!target) return;
    quickNvlState = { id, mode };

    const isIn = mode === 'in';
    document.getElementById('quickNvlTitle').textContent = isIn ? `Nhập thêm: ${target.name}` : `Lấy ra: ${target.name}`;
    document.getElementById('quickNvlSub').textContent = `Tồn hiện tại: ${Math.round(Math.max(0, Number(target.inQty) - Number(target.outQty)) * 100) / 100} ${target.unit}`;
    document.getElementById('quickNvlInput').value = '1';
    const btn = document.getElementById('btnConfirmQuickNvl');
    btn.style.background = isIn ? '#16a34a' : '#ea580c';
    btn.textContent = isIn ? '+ Nhập kho' : '- Xuất kho';

    document.getElementById('quickNvlModal').classList.add('active');
}

function setQuickNvlValue(val) {
    document.getElementById('quickNvlInput').value = val;
}

function closeQuickNvlModal() {
    document.getElementById('quickNvlModal').classList.remove('active');
}

function confirmQuickNvl() {
    const target = inventory.find(i => i.id === quickNvlState.id);
    if (!target) return;

    const raw = document.getElementById('quickNvlInput').value.replace(',', '.').trim();
    const delta = Number.parseFloat(raw);
    if (!Number.isFinite(delta) || delta <= 0) {
        alert('Vui lòng nhập số lượng lớn hơn 0!');
        return;
    }

    const roundedDelta = Math.round(delta * 1000) / 1000;
    if (quickNvlState.mode === 'in') {
        target.inQty = Math.round((Number(target.inQty) + roundedDelta) * 1000) / 1000;
        syncInventoryToBackend([{ type: 'add', id: target.id, field: 'inQty', amount: roundedDelta }], 'Nhập kho NVL', `+${roundedDelta} ${target.unit} ${target.name}`);
    } else {
        target.outQty = Math.round((Number(target.outQty) + roundedDelta) * 1000) / 1000;
        syncInventoryToBackend([{ type: 'add', id: target.id, field: 'outQty', amount: roundedDelta }], 'Xuất kho NVL', `-${roundedDelta} ${target.unit} ${target.name}`);
    }
    closeQuickNvlModal();
}
function rolloverInventoryDay() {
    if (!confirm('Chốt kiểm kho cuối ngày?\n\nToàn bộ số Tồn Kho hiện tại sẽ được chuyển thành số đầu ngày mới và đặt cột "Lấy Ra (-)" về 0.')) {
        return;
    }
    inventory = inventory.map(item => {
        const currentStock = Math.round(Math.max(0, Number(item.inQty) - Number(item.outQty)) * 100) / 100;
        return {
            ...item,
            inQty: currentStock,
            outQty: 0
        };
    });
    syncInventoryToBackend([{ type: 'rollover' }], 'Chốt kiểm kho cuối ngày', 'Đã kết chuyển tồn kho sang ngày làm việc mới');
    alert('Đã chốt tồn kho sang ngày mới thành công!');
}

function openAddNvlModal() {
    document.getElementById('newNvlNameInput').value = '';
    document.getElementById('newNvlUnitInput').value = '';
    document.getElementById('newNvlMinStockInput').value = '2';
    document.getElementById('newNvlInitQtyInput').value = '0';
    document.getElementById('addNvlModal').classList.add('active');
}

function closeAddNvlModal() {
    document.getElementById('addNvlModal').classList.remove('active');
}

function saveNewNvlItem() {
    const name = document.getElementById('newNvlNameInput').value.trim();
    const unit = document.getElementById('newNvlUnitInput').value.trim() || 'Kg';
    const minStock = Number.parseFloat(document.getElementById('newNvlMinStockInput').value) || 1;
    const initQty = Number.parseFloat(document.getElementById('newNvlInitQtyInput').value) || 0;

    if (!name) {
        alert('Vui lòng nhập tên nguyên vật liệu!');
        return;
    }
    if (inventory.some(i => i.name.toLowerCase() === name.toLowerCase())) {
        alert('Nguyên vật liệu này đã có trong danh sách!');
        return;
    }

    const maxId = inventory.reduce((max, i) => Math.max(max, Number(i.id) || 0), 0);
    inventory.push({
        id: maxId + 1,
        name,
        unit,
        minStock,
        inQty: Math.max(0, initQty),
        outQty: 0,
        customRule: true
    });

    closeAddNvlModal();
    syncInventoryToBackend([{ type: 'create', item: inventory[inventory.length - 1] }], 'Thêm NVL mới', `${name} (${unit}) • Định mức báo: ${minStock}`);
    alert(`Đã thêm "${name}" vào kho!`);
}

function editNvlMinStock(id) {
    const target = inventory.find(i => i.id === id);
    if (!target) return;

    const raw = prompt(`Nhập mức tồn tối thiểu báo "Sắp hết" cho ${target.name} (${target.unit}):`, target.minStock);
    if (raw === null || raw.trim() === '') return;

    const val = Number.parseFloat(raw.replace(',', '.'));
    if (!Number.isFinite(val) || val < 0) {
        alert('Định mức không hợp lệ!');
        return;
    }

    target.minStock = val;
    target.customRule = true;
    syncInventoryToBackend([{ type: 'set', id: target.id, field: 'minStock', value: val }], 'Sửa định mức NVL', `${target.name}: báo sắp hết dưới ${val} ${target.unit}`);
}

function deleteNvlItem(id) {
    const target = inventory.find(i => i.id === id);
    if (!target) return;
    if (!confirm(`Xóa nguyên vật liệu "${target.name}" khỏi danh sách kho?`)) return;
    inventory = inventory.filter(i => i.id !== id);
    syncInventoryToBackend([{ type: 'delete', id }], 'Xóa NVL khỏi kho', target.name);
}

async function updateQuantity(id, type, value) {
    const target = inventory.find(i => i.id === id);
    if (!target) return;

    const cleaned = String(value ?? '').replace(',', '.').trim();
    const num = Number.parseFloat(cleaned);
    target[type] = (!Number.isFinite(num) || num < 0) ? 0 : Math.round(num * 1000) / 1000;

    await syncInventoryToBackend([{ type: 'set', id, field: type, value: target[type] }]);
}

function resetDefaultData() {
    if (currentUser.role !== 'manager') return;
    if (confirm('Khôi phục toàn bộ 23 nguyên vật liệu chuẩn của quán về số lượng ban đầu?')) {
        inventory = JSON.parse(JSON.stringify(defaultItems));
        syncInventoryToBackend([{ type: 'reset', items: inventory }], 'Đặt lại kho mặc định', 'Khôi phục 23 NVL chuẩn');
    }
}
function initScheduleGrid() {
    const grid = document.getElementById('scheduleGrid');
    grid.innerHTML = '';
    daysOfWeek.forEach(day => {
        const box = document.createElement('div');
        box.className = 'day-box';
        box.innerHTML = `
          <div class="day-title">${day.label}</div>
          <div class="shift-checkboxes">
            <div>
              <label><input type="checkbox" name="${day.key}" value="A" onchange="toggleCustomHourInput('${day.key}', 'A', this)"> Ca A</label>
              <div id="custom-time-${day.key}-A" style="display:none; margin: 3px 0 6px 18px;">
                <input type="text" id="time-${day.key}-A" placeholder="Giờ trễ: vd 7h-12h" oninput="validateShift('${day.key}')" style="width: 100%; padding: 4px 6px; font-size: 11px; border: 1px solid #cbd5e1; border-radius: 4px; outline: none;">
              </div>
            </div>

            <div>
              <label><input type="checkbox" name="${day.key}" value="B" onchange="toggleCustomHourInput('${day.key}', 'B', this)"> Ca B</label>
              <div id="custom-time-${day.key}-B" style="display:none; margin: 3px 0 6px 18px;">
                <input type="text" id="time-${day.key}-B" placeholder="Giờ trễ: vd 12h-17h" oninput="validateShift('${day.key}')" style="width: 100%; padding: 4px 6px; font-size: 11px; border: 1px solid #cbd5e1; border-radius: 4px; outline: none;">
              </div>
            </div>

            <div>
              <label><input type="checkbox" name="${day.key}" value="C" onchange="toggleCustomHourInput('${day.key}', 'C', this)"> Ca C</label>
              <div id="custom-time-${day.key}-C" style="display:none; margin: 3px 0 6px 18px;">
                <input type="text" id="time-${day.key}-C" placeholder="Giờ trễ: vd 17h-22h" oninput="validateShift('${day.key}')" style="width: 100%; padding: 4px 6px; font-size: 11px; border: 1px solid #cbd5e1; border-radius: 4px; outline: none;">
              </div>
            </div>
          </div>
          <div class="shift-summary-badge" id="badge-${day.key}">Nghỉ (Off)</div>
        `;
        grid.appendChild(box);
    });
}

function toggleCustomHourInput(dayKey, shift, element) {
    const cb = element || document.querySelector(`input[name="${dayKey}"][value="${shift}"]`);
    const timeBox = document.getElementById(`custom-time-${dayKey}-${shift}`);
    if (timeBox) {
        timeBox.style.display = cb && cb.checked ? 'block' : 'none';
        if (!cb || !cb.checked) {
            const inp = document.getElementById(`time-${dayKey}-${shift}`);
            if (inp) inp.value = '';
        }
    }
    validateShift(dayKey, cb);
}

function validateShift(dayKey, lastClickedCb) {
    const checkboxes = document.querySelectorAll(`input[name="${dayKey}"]:checked`);
    const badge = document.getElementById(`badge-${dayKey}`);

    if (checkboxes.length > 3) {
        alert('Mỗi ngày bạn chỉ được đăng ký tối đa 2 ca làm việc!');
        if (lastClickedCb) lastClickedCb.checked = false;
        const timeBox = document.getElementById(`custom-time-${dayKey}-${lastClickedCb.value}`);
        if (timeBox) timeBox.style.display = 'none';
        return;
    }

    if (checkboxes.length === 0) {
        badge.textContent = 'Nghỉ (Off)';
        badge.style.background = '#ffe4e6';
        badge.style.color = '#e11d48';
    } else {
        const shiftLabels = Array.from(checkboxes).map(cb => {
            const shift = cb.value;
            const timeInput = document.getElementById(`time-${dayKey}-${shift}`);
            const timeVal = timeInput ? timeInput.value.trim() : '';
            return timeVal ? `${shift}(${timeVal})` : shift;
        });

        badge.textContent = 'Ca: ' + shiftLabels.join(', ');
        badge.style.background = '#dcfce7';
        badge.style.color = '#15803d';
    }
}

function resetShiftForm() {
    daysOfWeek.forEach(day => {
        ['A', 'B', 'C'].forEach(s => {
            const cb = document.querySelector(`input[name="${day.key}"][value="${s}"]`);
            if (cb) cb.checked = false;
            const timeBox = document.getElementById(`custom-time-${day.key}-${s}`);
            if (timeBox) timeBox.style.display = 'none';
            const timeInp = document.getElementById(`time-${day.key}-${s}`);
            if (timeInp) timeInp.value = '';
        });
        const badge = document.getElementById(`badge-${day.key}`);
        if (badge) {
            badge.textContent = 'Nghỉ (Off)';
            badge.style.background = '#ffe4e6';
            badge.style.color = '#e11d48';
        }
    });
}
function renderMyShiftRegHistory() {
    const tbody = document.getElementById('myShiftRegHistoryBody');
    const countBadge = document.getElementById('myRegHistoryCountBadge');
    if (!tbody || !currentUser) return;

    const staffName = currentUser.name;
    const regsByWeek = JSON.parse(localStorage.getItem('carmel_registrations_by_week')) || {};
    const currentWeekKey = getWeekKey(0);
    const legacyReg = JSON.parse(localStorage.getItem('all_staff_registrations')) || {};
    if (!regsByWeek[currentWeekKey] && legacyReg[staffName]) {
        regsByWeek[currentWeekKey] = { ...regsByWeek[currentWeekKey], [staffName]: legacyReg[staffName] };
    }

    const regMetaByWeek = JSON.parse(localStorage.getItem('carmel_reg_meta_by_week')) || {};
    const shortDayNames = { t2: 'T2', t3: 'T3', t4: 'T4', t5: 'T5', t6: 'T6', t7: 'T7', cn: 'CN' };

    // Lọc tất cả các tuần mà tài khoản này đã từng nộp phiếu, sắp xếp tuần mới nhất lên đầu
    const myWeeks = Object.keys(regsByWeek)
        .filter(wKey => regsByWeek[wKey] && regsByWeek[wKey][staffName])
        .sort((a, b) => new Date(b) - new Date(a));

    if (countBadge) {
        countBadge.textContent = `${myWeeks.length} tuần đã gửi`;
    }

    if (myWeeks.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: #94a3b8; padding: 20px;">Bạn chưa gửi phiếu đăng ký ca nào.</td></tr>`;
        return;
    }

    tbody.innerHTML = '';
    myWeeks.forEach((wKey, idx) => {
        const parts = wKey.split('-');
        let weekRangeText = wKey;
        if (parts.length === 3) {
            const mon = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
            const sun = new Date(mon);
            sun.setDate(mon.getDate() + 6);
            const monStr = `${String(mon.getDate()).padStart(2, '0')}/${String(mon.getMonth() + 1).padStart(2, '0')}/${mon.getFullYear()}`;
            const sunStr = `${String(sun.getDate()).padStart(2, '0')}/${String(sun.getMonth() + 1).padStart(2, '0')}/${sun.getFullYear()}`;
            weekRangeText = `${monStr} - ${sunStr}`;
        }

        const timeStr = (regMetaByWeek[wKey] && regMetaByWeek[wKey][staffName]) || 'Đã ghi nhận trên hệ thống';
        const sched = regsByWeek[wKey][staffName] || {};

        const shiftParts = [];
        daysOfWeek.forEach(d => {
            const arr = sched[d.key];
            if (Array.isArray(arr) && arr.length > 0) {
                shiftParts.push(`${shortDayNames[d.key]}: ${arr.join(', ')}`);
            }
        });

        const detailHtml = shiftParts.length > 0
            ? `<span style="color: #0f172a; font-weight: 600;">${escapeHtml(shiftParts.join(' | '))}</span>`
            : `<span style="color: #64748b; font-style: italic;">Đăng ký nghỉ cả tuần (Off)</span>`;

        const isThisWeek = wKey === currentWeekKey;
        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td style="text-align: center;"><strong>${idx + 1}</strong></td>
          <td>
            <strong>${escapeHtml(weekRangeText)}</strong>
            ${isThisWeek ? '<span style="margin-left: 6px; padding: 2px 7px; border-radius: 10px; font-size: 10.5px; font-weight: 700; background: #fef3c7; color: #b45309;">Tuần này</span>' : ''}
          </td>
          <td style="text-align: center;">
            <span style="padding: 4px 10px; border-radius: 12px; font-size: 12px; font-weight: 700; background: #dcfce7; color: #15803d;">Đã gửi Quản lý</span>
          </td>
          <td style="text-align: center; font-size: 12.5px; color: #475569; font-weight: 600;">${escapeHtml(timeStr)}</td>
          <td style="font-size: 12.5px;">${detailHtml}</td>
        `;
        tbody.appendChild(tr);
    });
}

function loadStaffCurrentSelection() {
    const allReg = getCurrentRegistrations();
    const mySaved = allReg[currentUser.name];
    const statusBadge = document.getElementById('submissionStatusBadge');

    if (mySaved) {
        statusBadge.innerHTML = '<span style="color:#16a34a;">Đã nộp phiếu tuần này</span>';
        daysOfWeek.forEach(day => {
            const savedShifts = mySaved[day.key] || [];

            ['A', 'B', 'C'].forEach(shift => {
                const cb = document.querySelector(`input[name="${day.key}"][value="${shift}"]`);
                const timeBox = document.getElementById(`custom-time-${day.key}-${shift}`);
                const timeInp = document.getElementById(`time-${day.key}-${shift}`);

                const matchedItem = savedShifts.find(item => item === shift || (typeof item === 'string' && item.startsWith(shift + '(')));

                if (cb && matchedItem) {
                    cb.checked = true;
                    if (timeBox) timeBox.style.display = 'block';
                    const matchTime = typeof matchedItem === 'string' ? matchedItem.match(/\(([^)]+)\)/) : null;
                    if (timeInp && matchTime) timeInp.value = matchTime[1];
                } else if (cb) {
                    cb.checked = false;
                    if (timeBox) timeBox.style.display = 'none';
                    if (timeInp) timeInp.value = '';
                }
            });

            validateShift(day.key);
        });
    } else {
        statusBadge.innerHTML = '<span style="color:#dc2626;">Chưa gửi đăng ký tuần này</span>';
        resetShiftForm();
    }
}

async function saveShiftSchedule() {
    const btn = document.getElementById('btnSubmitShift');
    if (btn) btn.disabled = true;

    isSavingData = true;
    markLocalMutation();

    try {
        const mySchedule = {};
        daysOfWeek.forEach(day => {
            const checked = Array.from(document.querySelectorAll(`input[name="${day.key}"]:checked`));
            if (checked.length === 0) {
                mySchedule[day.key] = [];
            } else {
                mySchedule[day.key] = checked.map(cb => {
                    const shift = cb.value;
                    const timeInput = document.getElementById(`time-${day.key}-${shift}`);
                    const timeVal = timeInput ? timeInput.value.trim() : '';
                    return timeVal ? `${shift}(${timeVal})` : shift;
                });
            }
        });

        let allReg = getCurrentRegistrations();
        allReg[currentUser.name] = mySchedule;

        const weekKey = getWeekKey(currentWeekOffset);
        const regsByWeek = JSON.parse(localStorage.getItem('carmel_registrations_by_week')) || {};
        regsByWeek[weekKey] = allReg;
        localStorage.setItem('carmel_registrations_by_week', JSON.stringify(regsByWeek));
        if (currentWeekOffset === 0) localStorage.setItem('all_staff_registrations', JSON.stringify(allReg));

        const now = new Date();
        const submittedAt = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} - ${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;

        let regMetaByWeek = JSON.parse(localStorage.getItem('carmel_reg_meta_by_week')) || {};
        if (!regMetaByWeek[weekKey]) regMetaByWeek[weekKey] = {};
        regMetaByWeek[weekKey][currentUser.name] = submittedAt;
        localStorage.setItem('carmel_reg_meta_by_week', JSON.stringify(regMetaByWeek));

        const res = await apiFetch('/api/shifts/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                staffName: currentUser.name,
                schedule: mySchedule,
                weekKey
            })
        });

        if (!res.ok) throw new Error('Server từ chối: ' + res.status);

        addAuditLog('Đăng ký ca làm', `Tuần ${weekKey}`);
        alert('Đã nộp phiếu đăng ký ca thành công!');
        loadStaffCurrentSelection();
        renderMyShiftRegHistory();
    } catch (e) {
        console.error("Lỗi gửi đăng ký ca:", e);
        alert('Lỗi gửi đăng ký ca lên máy chủ!');
    } finally {
        markLocalMutation();
        isSavingData = false;
        if (btn) btn.disabled = false;
    }
}
// =========================================================================
// 1. TỪ ĐIỂN MÃ CA TÙY CHỈNH & NHÂN VIÊN CỐ ĐỊNH
// =========================================================================
function getCustomShiftCodes() {
    return JSON.parse(localStorage.getItem('carmel_custom_shift_codes')) || {};
}

function saveCustomShiftCodes(codesObj) {
    localStorage.setItem('carmel_custom_shift_codes', JSON.stringify(codesObj));
    if (typeof pushDataToServer === 'function') pushDataToServer({ carmel_custom_shift_codes: codesObj });
}

function getPinnedStaffMap() {
    return JSON.parse(localStorage.getItem('carmel_pinned_staff')) || {};
}

function savePinnedStaffMap(pinnedObj) {
    localStorage.setItem('carmel_pinned_staff', JSON.stringify(pinnedObj));
    if (typeof pushDataToServer === 'function') pushDataToServer({ carmel_pinned_staff: pinnedObj });
}

function renderCustomShiftCodesUI() {
    const panel = document.getElementById('customShiftCodesPanel');
    const listEl = document.getElementById('customShiftCodesList');
    if (!panel || !listEl) return;

    const isManager = typeof currentUser !== 'undefined' && currentUser && currentUser.role === 'manager';
    panel.style.display = isManager ? 'flex' : 'none';
    if (!isManager) return;

    const codes = getCustomShiftCodes();
    const keys = Object.keys(codes);
    if (keys.length === 0) {
        listEl.innerHTML = '<span style="font-size: 12px; color: #94a3b8; font-style: italic;">Chưa có mã ca tùy chỉnh nào.</span>';
        return;
    }
    listEl.innerHTML = keys.map(code => `
        <span style="display: inline-flex; align-items: center; gap: 6px; background: #e0f2fe; color: #0369a1; border: 1px solid #bae6fd; padding: 4px 10px; border-radius: 20px; font-size: 12.5px; font-weight: 700;">
          <span>${escapeHtml(code)} = ${codes[code]} tiếng</span>
          <button onclick="deleteCustomShiftCode('${escapeHtml(code)}')" style="background: none; border: none; color: #dc2626; font-weight: 900; cursor: pointer; font-size: 13px; padding: 0 2px;" title="Xóa mã này">×</button>
        </span>
      `).join('');
}

function addCustomShiftCode() {
    const codeInput = document.getElementById('newShiftCodeInput');
    const hoursInput = document.getElementById('newShiftHoursInput');
    const rawCode = (codeInput.value || '').trim();
    const hours = parseFloat(hoursInput.value);

    if (!rawCode) return alert('Vui lòng nhập ký hiệu mã ca (vd: A2)!');
    if (!Number.isFinite(hours) || hours <= 0 || hours > 24) return alert('Số tiếng phải lớn hơn 0 và nhỏ hơn hoặc bằng 24!');

    const codes = getCustomShiftCodes();
    codes[rawCode] = hours;
    saveCustomShiftCodes(codes);

    codeInput.value = '';
    hoursInput.value = '';
    renderCustomShiftCodesUI();
    if (typeof renderRosterGridTable === 'function') renderRosterGridTable();
    if (typeof initSalaryTab === 'function') initSalaryTab();
}

function deleteCustomShiftCode(code) {
    if (!confirm(`Xóa mã ca "${code}" khỏi từ điển?`)) return;
    const codes = getCustomShiftCodes();
    delete codes[code];
    saveCustomShiftCodes(codes);
    renderCustomShiftCodesUI();
}

// Bật / tắt trạng thái CỐ ĐỊNH cho nhân viên & lưu lịch mẫu hiện tại của bạn đó
function togglePinStaff(staffName) {
    const pinnedMap = getPinnedStaffMap();
    const currentRoster = typeof getCurrentRoster === 'function' ? getCurrentRoster() : {};

    if (pinnedMap[staffName]) {
        delete pinnedMap[staffName];
    } else {
        const template = currentRoster[staffName] || { t2: 'Off', t3: 'Off', t4: 'Off', t5: 'Off', t6: 'Off', t7: 'Off', cn: 'Off' };
        pinnedMap[staffName] = { ...template };
    }

    savePinnedStaffMap(pinnedMap);
    if (typeof renderRosterGridTable === 'function') renderRosterGridTable();
}

// Cập nhật lại lịch mẫu mỗi khi Quản lý sửa trực tiếp ô lịch của nhân viên Cố định
function syncPinnedTemplateIfNeeded(staffName, dayKey, newValue) {
    const pinnedMap = getPinnedStaffMap();
    if (pinnedMap[staffName]) {
        pinnedMap[staffName][dayKey] = newValue;
        savePinnedStaffMap(pinnedMap);
    }
}

// =========================================================================
// 2. HÀM QUY ĐỔI SỐ GIỜ CÔNG TỪ CHUỖI CA (HỖ TRỢ MÃ TÙY CHỈNH NHƯ A2, FULL...)
// =========================================================================
function calculateShiftHoursFromText(shiftText) {
    if (!shiftText || shiftText === 'Off' || shiftText === '-') return 0;
    const str = String(shiftText).trim();
    const customCodes = getCustomShiftCodes();

    // Sắp xếp key mã tùy chỉnh theo độ dài giảm dần để bắt "A2" trước "A"
    const sortedCustomKeys = Object.keys(customCodes).sort((a, b) => b.length - a.length);

    let totalHours = 0;
    let remaining = str;

    // Bước 1: Quét các mã tùy chỉnh trong từ điển trước (vd: A2 = 2 tiếng)
    sortedCustomKeys.forEach(code => {
        const escaped = code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const regex = new RegExp(`(?:^|[^A-Za-z0-9])${escaped}(?:\\(([^)]+)\\))?(?=$|[^A-Za-z0-9])`, 'gi');
        remaining = remaining.replace(regex, (match, timeRange) => {
            if (timeRange && timeRange.includes('-')) {
                const parsed = parseCustomTimeRangeHours(timeRange);
                totalHours += parsed > 0 ? parsed : customCodes[code];
            } else {
                totalHours += customCodes[code];
            }
            return ' ';
        });
    });

    // Bước 2: Quét các ca chuẩn A, B, C còn lại (mặc định 6 tiếng hoặc theo khung giờ ngoặc đơn)
    const standardBlocks = remaining.match(/[A-C](?:\([^)]+\))?/gi) || [];
    standardBlocks.forEach(block => {
        const rangeMatch = block.match(/\(([^)]+)\)/);
        if (rangeMatch && rangeMatch[1].includes('-')) {
            const parsed = parseCustomTimeRangeHours(rangeMatch[1]);
            totalHours += parsed > 0 ? parsed : 6;
        } else {
            totalHours += 6;
        }
    });

    return totalHours;
}

function parseCustomTimeRangeHours(rangeStr) {
    const parts = rangeStr.split('-').map(s => s.trim());
    if (parts.length !== 2) return 0;
    const toDecimal = (t) => {
        const m = t.match(/(\d{1,2})(?:[h:](\d{1,2}))?/i);
        if (!m) return NaN;
        return parseInt(m[1], 10) + (m[2] ? parseInt(m[2], 10) / 60 : 0);
    };
    const start = toDecimal(parts[0]);
    const end = toDecimal(parts[1]);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return 0;
    return end >= start ? (end - start) : (24 - start + end);
}

// =========================================================================
// 3. THUẬT TOÁN CHIA LỊCH TỰ ĐỘNG (BÁM SÁT PHIẾU ĐĂNG KÝ + BÙ CÔNG + 2 VÒNG)
// =========================================================================
function rebalanceAlgorithm() {
    const allReg = getCurrentRegistrations();
    const userAccounts = JSON.parse(localStorage.getItem('carmel_user_accounts')) || {};
    const pinnedMap = getPinnedStaffMap();

    const allStaffs = Array.from(new Set([...Object.keys(userAccounts), ...Object.keys(allReg), ...Object.keys(pinnedMap)]))
        .filter(name => name && name.toLowerCase() !== 'admin');
    if (allStaffs.length === 0) return null;

    let newRoster = {};
    const dailyShiftCount = {};
    const currentWeekShiftCount = {};
    const prevWeekShiftCount = {};

    // Lấy dữ liệu tuần liền trước để tính điểm bù công
    const prevWeekKey = getWeekKey(currentWeekOffset - 1);
    const rostersByWeek = JSON.parse(localStorage.getItem('carmel_rosters_by_week')) || {};
    const prevRoster = rostersByWeek[prevWeekKey] || {};

    allStaffs.forEach(name => {
        newRoster[name] = { t2: 'Off', t3: 'Off', t4: 'Off', t5: 'Off', t6: 'Off', t7: 'Off', cn: 'Off' };
        dailyShiftCount[name] = { t2: 0, t3: 0, t4: 0, t5: 0, t6: 0, t7: 0, cn: 0 };
        currentWeekShiftCount[name] = 0;

        let prevCount = 0;
        const prevSched = prevRoster[name] || {};
        daysOfWeek.forEach(d => {
            const val = prevSched[d.key];
            if (val && val !== 'Off') {
                const blocks = String(val).match(/[A-Za-z0-9]+(?:\([^)]+\))?/gi);
                prevCount += blocks ? blocks.length : 1;
            }
        });
        prevWeekShiftCount[name] = prevCount;
    });

    // Khởi tạo định mức nhân sự cần cho 21 ca trong tuần (A: 2 người, B: 1 người, C: 1 người)
    const slotCapacity = {};
    daysOfWeek.forEach(d => {
        slotCapacity[d.key] = { A: 2, B: 1, C: 1 };
    });

    // BƯỚC 0: KHÓA CỨNG LỊCH CỦA CÁC NHÂN VIÊN CỐ ĐỊNH & TRỪ SUẤT NHÂN SỰ TƯƠNG ỨNG
    Object.keys(pinnedMap).forEach(name => {
        if (!newRoster[name]) return;
        const template = pinnedMap[name] || {};
        daysOfWeek.forEach(d => {
            const val = template[d.key] || 'Off';
            newRoster[name][d.key] = val;
            if (val && val !== 'Off') {
                dailyShiftCount[name][d.key] += 1;
                currentWeekShiftCount[name] += 1;
            }
        });
    });
    // Chỉ xếp tự động cho nhóm nhân viên KHÔNG bị ghim cố định
    const rotatingStaffs = allStaffs.filter(name => !pinnedMap[name]);

    function getRegEntry(name, dayKey, shiftKey) {
        const val = allReg[name] && allReg[name][dayKey];
        if (!Array.isArray(val)) return null;
        return val.find(v => v === shiftKey || (typeof v === 'string' && v.startsWith(shiftKey + '('))) || null;
    }

    function hasAllThreeReg(name, dayKey) {
        return getRegEntry(name, dayKey, 'A') !== null &&
            getRegEntry(name, dayKey, 'B') !== null &&
            getRegEntry(name, dayKey, 'C') !== null;
    }

    // Tạo danh sách các ca còn thiếu người & sắp xếp CA HIẾM NGƯỜI ĐĂNG KÝ TRƯỚC
    const shiftSlots = [];
    daysOfWeek.forEach(day => {
        ['A', 'B', 'C'].forEach(shiftKey => {
            const needed = slotCapacity[day.key][shiftKey];
            if (needed > 0) {
                const eligibleCount = rotatingStaffs.filter(name => getRegEntry(name, day.key, shiftKey) !== null).length;
                shiftSlots.push({ dayKey: day.key, shiftKey, needed, eligibleCount });
            }
        });
    });

    shiftSlots.sort((a, b) => a.eligibleCount - b.eligibleCount);

    function assignShiftToStaff(name, dayKey, shiftKey) {
        const entry = getRegEntry(name, dayKey, shiftKey) || shiftKey;
        const existing = newRoster[name][dayKey];
        if (existing === 'Off') {
            newRoster[name][dayKey] = entry;
        } else {
            const combined = (existing + entry).match(/[A-C](?:\([^)]+\))?/gi) || [];
            combined.sort((x, y) => x.charAt(0).localeCompare(y.charAt(0)));
            newRoster[name][dayKey] = combined.join('');
        }
        dailyShiftCount[name][dayKey]++;
        currentWeekShiftCount[name]++;
        slotCapacity[dayKey][shiftKey]--;
    }

    function sortCandidates(list, dayKey, shiftKey) {
        return list.sort((a, b) => {
            // Ưu tiên 1: Bù công từ tuần trước + tuần này (ít ca hơn xếp trước)
            const totalA = prevWeekShiftCount[a] + currentWeekShiftCount[a];
            const totalB = prevWeekShiftCount[b] + currentWeekShiftCount[b];
            if (totalA !== totalB) return totalA - totalB;

            // Ưu tiên 2: Số ca trong tuần hiện tại ít hơn xếp trước
            if (currentWeekShiftCount[a] !== currentWeekShiftCount[b]) {
                return currentWeekShiftCount[a] - currentWeekShiftCount[b];
            }

            // Ưu tiên 3: Đăng ký đủ giờ chuẩn (không ngoặc trễ/sớm) xếp trước
            const isCustomA = getRegEntry(a, dayKey, shiftKey).includes('(') ? 1 : 0;
            const isCustomB = getRegEntry(b, dayKey, shiftKey).includes('(') ? 1 : 0;
            return isCustomA - isCustomB;
        });
    }

    // VÒNG 1: CHIA LỊCH TIÊU CHUẨN (TỐI ĐA 2 CA/NGÀY, BÁM SÁT 100% PHIẾU ĐĂNG KÝ)
    shiftSlots.forEach(slot => {
        const { dayKey, shiftKey } = slot;
        const needed = slotCapacity[dayKey][shiftKey];
        if (needed <= 0) return;

        const candidates = sortCandidates(
            rotatingStaffs.filter(name =>
                getRegEntry(name, dayKey, shiftKey) !== null &&
                dailyShiftCount[name][dayKey] < 2
            ),
            dayKey,
            shiftKey
        );

        candidates.slice(0, needed).forEach(name => assignShiftToStaff(name, dayKey, shiftKey));
    });

    // VÒNG 2: BẤT KHẢ KHÁNG CHỐNG TRỐNG CA (CHỈ XÉT NGƯỜI ĐÃ TÍCH ĐỦ CẢ 3 CA ABC)
    shiftSlots.forEach(slot => {
        const { dayKey, shiftKey } = slot;
        const stillNeeded = slotCapacity[dayKey][shiftKey];
        if (stillNeeded <= 0) return;

        const emergencyCandidates = sortCandidates(
            rotatingStaffs.filter(name =>
                getRegEntry(name, dayKey, shiftKey) !== null &&
                dailyShiftCount[name][dayKey] === 2 &&
                hasAllThreeReg(name, dayKey)
            ),
            dayKey,
            shiftKey
        );

        emergencyCandidates.slice(0, stillNeeded).forEach(name => assignShiftToStaff(name, dayKey, shiftKey));
    });

    return newRoster;
}

async function rebalanceMasterRoster() {
    if (currentUser.role !== 'manager') return;
    const newRoster = rebalanceAlgorithm();
    if (!newRoster) { alert('Chưa có nhân viên để chia lịch!'); return; }
    await saveCurrentRoster(newRoster);
    renderRosterGridTable();
    renderSalaryTable();
    addAuditLog('Chia lịch tự động', `Tuần ${getWeekKey(currentWeekOffset)}`);
    alert('Đã chia lịch tuần thành công!');
}
function renderRosterGridTable() {
    renderCustomShiftCodesUI();
    const tbody = document.getElementById('rosterGridBody');
    if (!tbody) return;
    tbody.innerHTML = '';
    const userAccounts = JSON.parse(localStorage.getItem('carmel_user_accounts')) || {};
    const pinnedMap = getPinnedStaffMap();
    const masterRoster = getCurrentRoster();
    const isManager = currentUser.role === 'manager';
    const staffList = Array.from(new Set([...Object.keys(userAccounts), ...Object.keys(pinnedMap)]))
        .filter(name => name && name.toLowerCase() !== 'admin');

    if (staffList.length === 0) {
        tbody.innerHTML = `<tr><td colspan="9" style="padding: 30px; text-align: center; color: #94a3b8;">Chưa có nhân viên nào.</td></tr>`;
        return;
    }

    const customCodes = Object.keys(getCustomShiftCodes());

    staffList.forEach((staffName, index) => {
        const tr = document.createElement('tr');
        const staffShifts = masterRoster[staffName] || {};
        const isPinned = !!pinnedMap[staffName];

        const pinBtnHtml = isManager
            ? `<button onclick="togglePinStaff('${escapeHtml(staffName)}')" style="margin-left: 6px; padding: 2px 7px; border-radius: 10px; font-size: 10.5px; font-weight: 700; cursor: pointer; border: 1px solid ${isPinned ? '#f59e0b' : '#cbd5e1'}; background: ${isPinned ? '#fef3c7' : '#f8fafc'}; color: ${isPinned ? '#b45309' : '#64748b'};">${isPinned ? 'Đang cố định' : 'Ghim cố định'}</button>`
            : (isPinned ? `<span style="margin-left: 6px; padding: 2px 7px; border-radius: 10px; font-size: 10.5px; font-weight: 700; background: #fef3c7; color: #b45309;">Cố định</span>` : '');

        let rowHtml = `<td><strong>${index + 1}</strong></td><td style="text-align: left; padding-left: 10px; font-weight: 700; white-space: nowrap;">${escapeHtml(staffName)}${pinBtnHtml}</td>`;

        daysOfWeek.forEach(day => {
            let currentShift = staffShifts[day.key] || 'Off';
            const shiftBase = currentShift.replace(/\([^)]*\)/g, '').toUpperCase().trim();
            let cellClass = 'cell-shift-off';

            if (shiftBase === 'OFF' || shiftBase === '-') {
                cellClass = 'cell-shift-off';
            } else if (shiftBase === 'ABC') {
                cellClass = 'cell-shift-abc';
            } else if (shiftBase === 'AB') {
                cellClass = 'cell-shift-ab';
            } else if (shiftBase === 'AC') {
                cellClass = 'cell-shift-ac';
            } else if (shiftBase === 'BC') {
                cellClass = 'cell-shift-bc';
            } else if (shiftBase === 'A') {
                cellClass = 'cell-shift-a';
            } else if (shiftBase === 'B') {
                cellClass = 'cell-shift-b';
            } else if (shiftBase === 'C') {
                cellClass = 'cell-shift-c';
            } else {
                cellClass = 'cell-shift-combo';
            }
            const standard = ['Off', 'A', 'B', 'C', 'AB', 'AC', 'BC', 'ABC', ...customCodes];
            let isCustom = !standard.includes(currentShift);

            const customOptionsHtml = customCodes.map(c =>
                `<option value="${escapeHtml(c)}" ${currentShift === c ? 'selected' : ''}>${escapeHtml(c)}</option>`
            ).join('');

            if (isManager) {
                rowHtml += `
              <td class="${cellClass}">
                <select class="shift-cell-select" onchange="handleShiftCellChange('${escapeHtml(staffName)}', '${day.key}', this)">
                  ${isCustom ? `<option value="${escapeHtml(currentShift)}" selected>${escapeHtml(currentShift)}</option>` : ''}
                  <option value="Off" ${currentShift === 'Off' ? 'selected' : ''}>Off</option>
                  <option value="A" ${currentShift === 'A' ? 'selected' : ''}>A</option>
                  <option value="B" ${currentShift === 'B' ? 'selected' : ''}>B</option>
                  <option value="C" ${currentShift === 'C' ? 'selected' : ''}>C</option>
                  <option value="AB" ${currentShift === 'AB' ? 'selected' : ''}>AB</option>
                  <option value="AC" ${currentShift === 'AC' ? 'selected' : ''}>AC</option>
                  <option value="BC" ${currentShift === 'BC' ? 'selected' : ''}>BC</option>
                  <option value="ABC" ${currentShift === 'ABC' ? 'selected' : ''}>ABC</option>
                  ${customOptionsHtml}
                  <option value="CUSTOM">📝 Ghi giờ trễ</option>
                </select>
              </td>
            `;
            } else {
                rowHtml += `<td class="${cellClass}"><div class="shift-cell-text">${escapeHtml(currentShift)}</div></td>`;
            }
        });

        tr.innerHTML = rowHtml;
        tbody.appendChild(tr);
    });
    renderManagerRegistrationStatus();
}
let modalTargetStaff = null;
let modalTargetDayKey = null;

function handleShiftCellChange(staffName, dayKey, selectElement) {
    if (selectElement.value === 'CUSTOM') {
        modalTargetStaff = staffName;
        modalTargetDayKey = dayKey;
        document.getElementById('customModalStaffLabel').textContent = `Nhân viên: ${staffName}`;
        document.getElementById('modalStartTime').value = '';
        document.getElementById('modalEndTime').value = '';
        document.getElementById('customShiftModal').classList.add('active');
        return;
    }
    adminUpdateCell(staffName, dayKey, selectElement.value);
}

function closeCustomShiftModal() {
    document.getElementById('customShiftModal').classList.remove('active');
    renderRosterGridTable();
}

function applyCustomShiftModal() {
    const type = document.getElementById('modalShiftType').value;
    const start = document.getElementById('modalStartTime').value.trim();
    const end = document.getElementById('modalEndTime').value.trim();
    if (!start || !end) { alert('Vui lòng điền đủ giờ vào và về!'); return; }
    adminUpdateCell(modalTargetStaff, modalTargetDayKey, `${type}(${start}-${end})`);
    closeCustomShiftModal();
}

async function adminUpdateCell(staffName, dayKey, newShift) {
    let masterRoster = getCurrentRoster();
    if (!masterRoster[staffName]) masterRoster[staffName] = {};
    masterRoster[staffName][dayKey] = newShift;
    syncPinnedTemplateIfNeeded(staffName, dayKey, newShift);
    addAuditLog('Chỉnh sửa lịch làm', `${staffName} (${dayKey.toUpperCase()}): ${newShift}`);
    await saveCurrentRoster(masterRoster);
    renderRosterGridTable();
    renderSalaryTable();
}

async function clearAllSchedules() {
    if (currentUser.role !== 'manager') return;
    if (!confirm(`Xóa sạch lịch làm của tuần này?`)) return;
    const userAccounts = JSON.parse(localStorage.getItem('carmel_user_accounts')) || {};
    let emptyRoster = {};
    Object.keys(userAccounts).forEach(name => {
        if (name.toLowerCase() !== 'admin') emptyRoster[name] = { t2: 'Off', t3: 'Off', t4: 'Off', t5: 'Off', t6: 'Off', t7: 'Off', cn: 'Off' };
    });
    addAuditLog('Xóa bảng lịch làm', `Tuần ${getWeekKey(currentWeekOffset)}`);
    await saveCurrentRoster(emptyRoster);
    renderRosterGridTable();
    renderSalaryTable();
}
function initMyWorkStats() {
    const today = new Date();
    const monthInput = document.getElementById('myStatsMonthInput');
    if (monthInput && !monthInput.value) {
        monthInput.value = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
    }
    renderMyWorkStats();
}

function renderMyWorkStats() {
    const breakdownEl = document.getElementById('myWeekDaysBreakdown');
    if (!breakdownEl || !currentUser) return;

    const staffName = currentUser.name;
    if (document.getElementById('myStatsStaffName')) {
        document.getElementById('myStatsStaffName').textContent = staffName;
    }

    const monday = getMondayDate(currentWeekOffset);
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    const monStr = `${String(monday.getDate()).padStart(2, '0')}/${String(monday.getMonth() + 1).padStart(2, '0')}`;
    const sunStr = `${String(sunday.getDate()).padStart(2, '0')}/${String(sunday.getMonth() + 1).padStart(2, '0')}`;
    const weekLabel = currentWeekOffset === 0 ? 'Tuần này' : `Tuần (${monStr} - ${sunStr})`;

    if (document.getElementById('myStatsWeekLabel')) document.getElementById('myStatsWeekLabel').textContent = weekLabel;
    if (document.getElementById('myStatsDateRange')) document.getElementById('myStatsDateRange').textContent = `${monStr} - ${sunStr}`;

    const currentRoster = getCurrentRoster();
    const myWeekSchedule = currentRoster[staffName] || {};
    let weekDaysCount = 0;
    let weekShiftsCount = 0;
    let weekHoursCount = 0;
    const workingDayNames = [];

    breakdownEl.innerHTML = '';
    let stt = 1;
    daysOfWeek.forEach((day, index) => {
        const dateObj = new Date(monday);
        dateObj.setDate(monday.getDate() + index);
        const dateStr = `${String(dateObj.getDate()).padStart(2, '0')}/${String(dateObj.getMonth() + 1).padStart(2, '0')}`;

        const shiftVal = myWeekSchedule[day.key] || 'Off';
        const hours = parseShiftHours(shiftVal);
        const isWorking = shiftVal !== 'Off' && hours > 0;

        if (isWorking) {
            weekDaysCount++;
            weekHoursCount += hours;
            const shiftBlocks = shiftVal.match(/[A-Za-z0-9]+(?:\([^)]+\))?/gi); weekShiftsCount += shiftBlocks ? shiftBlocks.length : (hours > 6 ? 2 : 1);
            workingDayNames.push(day.label.replace('Thứ ', 'T').replace('Chủ Nhật', 'CN'));
        }
        if (!isWorking) return;
        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td style="text-align: center;"><strong>${stt++}</strong></td>
          <td><strong>${day.label}</strong></td>
          <td>${dateStr}/${dateObj.getFullYear()}</td>
          <td style="text-align: center;">
            <span style="display: inline-block; padding: 4px 12px; border-radius: 6px; font-weight: 700; font-size: 12.5px; background: ${isWorking ? '#dcfce7' : '#ffe4e6'}; color: ${isWorking ? '#15803d' : '#e11d48'};">
              ${isWorking ? escapeHtml(shiftVal) : 'Nghỉ (Off)'}
            </span>
          </td>
          <td style="text-align: center; font-weight: 700; color: ${isWorking ? '#0284c7' : '#94a3b8'};">
            ${isWorking ? hours + ' tiếng' : '0 tiếng'}
          </td>
          <td style="text-align: center;">
            ${isWorking
                ? '<span style="color: #16a34a; font-weight: 600;">Có lịch làm</span>'
                : '<span style="color: #94a3b8; font-weight: 500;">Ngày nghỉ</span>'}
          </td>
        `;
        breakdownEl.appendChild(tr);
    });

    weekHoursCount = Math.round(weekHoursCount * 10) / 10;

    const monthInput = document.getElementById('myStatsMonthInput');
    const selectedMonth = monthInput && monthInput.value
        ? monthInput.value
        : `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;

    const allRostersByWeek = getRostersForMonthCalculation();
    let monthShiftsCount = 0;
    let monthHoursCount = 0;
    let monthDaysCount = 0;

    Object.keys(allRostersByWeek).forEach(weekKey => {
        const parts = weekKey.split('-');
        if (parts.length !== 3) return;
        const weekMonday = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
        const weekSchedule = (allRostersByWeek[weekKey] && allRostersByWeek[weekKey][staffName]) || {};

        daysOfWeek.forEach((day, idx) => {
            const d = new Date(weekMonday);
            d.setDate(weekMonday.getDate() + idx);
            const dayMonthStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

            if (dayMonthStr === selectedMonth) {
                const shiftVal = weekSchedule[day.key] || 'Off';
                if (shiftVal !== 'Off') {
                    const h = parseShiftHours(shiftVal);
                    if (h > 0) {
                        monthDaysCount++;
                        monthHoursCount += h;
                        const blocks = shiftVal.match(/[A-Za-z0-9]+(?:\([^)]+\))?/gi);
                        monthShiftsCount += blocks ? blocks.length : (h > 6 ? 2 : 1);
                    }
                }
            }
        });
    });

    monthHoursCount = Math.round(monthHoursCount * 10) / 10;

    document.getElementById('statWeekDaysCount').textContent = `${weekDaysCount} ngày`;
    document.getElementById('statWeekShiftsCount').textContent = `${weekShiftsCount} ca`;
    document.getElementById('statMonthShiftsCount').textContent = `${monthShiftsCount} ca`;
    document.getElementById('statMonthHoursCount').textContent = `${monthHoursCount} giờ`;
}


function initSalaryTab() {
    const today = new Date();
    const monthInput = document.getElementById('filterSalaryMonth');
    if (monthInput && !monthInput.value) monthInput.value = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
    renderSalaryTable();
}

function handleSalaryViewModeChange() {
    const mode = document.getElementById('salaryViewMode').value;
    const monthInput = document.getElementById('filterSalaryMonth');
    if (monthInput) monthInput.style.display = (mode === 'month') ? 'inline-block' : 'none';
    renderSalaryTable();
}
function setSalaryMode(mode) {
    const hiddenInput = document.getElementById('salaryViewMode');
    if (hiddenInput) hiddenInput.value = mode;

    document.getElementById('btnModeWeek')?.classList.toggle('active', mode === 'week');
    document.getElementById('btnModeMonth')?.classList.toggle('active', mode === 'month');

    const weekNav = document.getElementById('salaryWeekNavigator');
    const monthNav = document.getElementById('salaryMonthNavigator');
    if (weekNav) weekNav.style.display = (mode === 'week') ? 'inline-flex' : 'none';
    if (monthNav) monthNav.style.display = (mode === 'month') ? 'inline-flex' : 'none';

    renderSalaryTable();
}

function renderSalaryTable() {
    const tbody = document.getElementById('salaryTableBody');
    if (!tbody) return;
    tbody.innerHTML = '';
    const viewMode = document.getElementById('salaryViewMode') ? document.getElementById('salaryViewMode').value : 'week';
    const selectedMonth = document.getElementById('filterSalaryMonth') ? document.getElementById('filterSalaryMonth').value : '';
    const userAccounts = JSON.parse(localStorage.getItem('carmel_user_accounts')) || {};
    const allRostersByWeek = getRostersForMonthCalculation();
    const currentRoster = getCurrentRoster();
    const staffList = Object.keys(userAccounts).filter(name => name.toLowerCase() !== 'admin');

    if (staffList.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8" style="text-align: center; padding: 24px; color: #94a3b8;">Chưa có dữ liệu.</td></tr>`;
        return;
    }

    // Hàm đếm chuẩn số ca trong 1 ô lịch (kể cả ca có ghi giờ trễ)
    function countShiftsInCell(shiftVal, hours) {
        if (!shiftVal || shiftVal === 'Off' || hours <= 0) return 0;
        const blocks = shiftVal.match(/[A-Za-z0-9]+(?:\([^)]+\))?/gi); return blocks ? blocks.length : (hours > 6 ? 2 : 1);
    }

    staffList.forEach((staffName, index) => {
        const staffRate = getStaffHourlyRate(staffName);
        let totalHours = 0, totalShifts = 0;

        if (viewMode === 'month') {
            Object.keys(allRostersByWeek).forEach(weekKey => {
                const parts = weekKey.split('-');
                if (parts.length !== 3) return;
                const weekMonday = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
                const weekSchedule = (allRostersByWeek[weekKey] && allRostersByWeek[weekKey][staffName]) || {};

                daysOfWeek.forEach((day, idx) => {
                    const d = new Date(weekMonday);
                    d.setDate(weekMonday.getDate() + idx);
                    const dayMonthStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

                    // Kiểm tra từng ngày thực tế thuộc tháng đang chọn (không bị sót tuần giao tháng)
                    if (dayMonthStr === selectedMonth) {
                        const shiftVal = weekSchedule[day.key] || 'Off';
                        const h = parseShiftHours(shiftVal);
                        if (h > 0) {
                            totalHours += h;
                            totalShifts += countShiftsInCell(shiftVal, h);
                        }
                    }
                });
            });
        } else {
            const staffSchedule = currentRoster[staffName] || {};
            daysOfWeek.forEach(day => {
                const shiftVal = staffSchedule[day.key] || 'Off';
                const h = parseShiftHours(shiftVal);
                if (h > 0) {
                    totalHours += h;
                    totalShifts += countShiftsInCell(shiftVal, h);
                }
            });
        }

        totalHours = Math.round(totalHours * 10) / 10;
        const totalSalary = Math.round(totalHours * staffRate);

        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td style="text-align: center; color: #64748b;"><strong>${index + 1}</strong></td>
          <td style="padding: 10px 12px; font-weight: 700; color: #0f172a;">${escapeHtml(staffName)}</td>
          <td style="text-align: center;"><span style="background: #f1f5f9; padding: 4px 8px; border-radius: 6px; font-weight: 700; font-size: 12px;">${totalShifts} ca</span></td>
          <td style="text-align: center;"><span style="color: #0284c7; font-weight: 700;">${totalHours} giờ</span></td>
          <td style="text-align: center;"><span style="cursor: pointer; padding: 4px 8px; border-radius: 6px; background: #ecfdf5; color: #059669; font-weight: 700;" onclick="promptChangeRate('${escapeHtml(staffName)}')">${staffRate.toLocaleString('vi-VN')}</span></td>
          <td style="text-align: right;"><strong style="color: #16a34a;">${totalSalary.toLocaleString('vi-VN')} đ</strong></td>
          <td style="text-align: center;"><span style="font-size: 11.5px; padding: 3px 8px; border-radius: 12px; font-weight: 600; background: ${totalSalary > 0 ? '#dcfce7' : '#f1f5f9'}; color: ${totalSalary > 0 ? '#15803d' : '#94a3b8'};">${totalSalary > 0 ? 'Có ca' : 'Nghỉ'}</span></td>
          <td style="text-align: center;"><button class="btn-action btn-success" style="padding: 4px 10px; font-size: 11px;" onclick="exportSingleStaffSalaryExcel('${escapeHtml(staffName)}', ${totalShifts}, ${totalHours}, ${staffRate}, ${totalSalary})">Xuất Excel</button></td>
        `;
        tbody.appendChild(tr);
    });
}
function getSalaryPeriodLabel() {
    const mode = document.getElementById('salaryViewMode')?.value || 'week';
    if (mode === 'month') {
        const m = document.getElementById('filterSalaryMonth')?.value || '';
        if (m.includes('-')) {
            const [y, mo] = m.split('-');
            return `Tháng ${mo}/${y}`;
        }
        return 'Cả tháng';
    }
    return document.getElementById('salaryWeekDisplayLabel')?.textContent?.trim() || 'Theo tuần';
}

function exportSingleStaffSalaryExcel(staffName, shifts, hours, rate, salary) {
    if (typeof XLSX === 'undefined') {
        alert('Thư viện xuất Excel đang tải, vui lòng thử lại sau 2 giây!');
        return;
    }

    const periodLabel = getSalaryPeriodLabel();
    const rows = [
        ['CARMEL COFFEE - PHIẾU LƯƠNG NHÂN VIÊN', ''],
        [`Kỳ tính lương: ${periodLabel}  •  Ngày xuất: ${getLocalDateString()}`, ''],
        ['', ''],
        ['HẠNG MỤC CHI TIẾT', 'GIÁ TRỊ'],
        ['Họ và tên nhân viên', staffName],
        ['Tổng số ca làm việc', Number(shifts) || 0],
        ['Tổng số giờ làm việc', Number(hours) || 0],
        ['Mức lương cơ bản / giờ (VNĐ)', Number(rate) || 0],
        ['TỔNG THỰC LÃNH (VNĐ)', Number(salary) || 0],
        ['', ''],
        ['Người lập phiếu', 'Xác nhận của nhân viên']
    ];

    const ws = XLSX.utils.aoa_to_sheet(rows);

    // Gộp ô tiêu đề lớn
    ws['!merges'] = [
        { s: { r: 0, c: 0 }, e: { r: 0, c: 1 } },
        { s: { r: 1, c: 0 }, e: { r: 1, c: 1 } }
    ];

    // Tăng chiều rộng cột & chiều cao dòng cho thoáng đẹp
    ws['!cols'] = [{ wch: 34 }, { wch: 32 }];
    ws['!rows'] = [
        { hpt: 32 }, // Dòng 1: Tên quán & Tiêu đề
        { hpt: 22 }, // Dòng 2: Kỳ tính lương
        { hpt: 12 }, // Dòng 3: Khoảng trắng
        { hpt: 26 }, // Dòng 4: Header bảng
        { hpt: 24 }, // Dòng 5
        { hpt: 24 }, // Dòng 6
        { hpt: 24 }, // Dòng 7
        { hpt: 24 }, // Dòng 8
        { hpt: 28 }, // Dòng 9: Tổng thực lãnh
        { hpt: 16 }, // Dòng 10
        { hpt: 22 }  // Dòng 11: Chữ ký
    ];

    const thinBorder = {
        top: { style: 'thin', color: { rgb: 'CBD5E1' } },
        bottom: { style: 'thin', color: { rgb: 'CBD5E1' } },
        left: { style: 'thin', color: { rgb: 'CBD5E1' } },
        right: { style: 'thin', color: { rgb: 'CBD5E1' } }
    };

    // Decor Banner đầu phiếu (Tông nâu cà phê - vàng kem Carmel)
    if (ws['A1']) {
        ws['A1'].s = {
            font: { name: 'Arial', sz: 14, bold: true, color: { rgb: 'FDE68A' } },
            fill: { fgColor: { rgb: '241811' } },
            alignment: { horizontal: 'center', vertical: 'center' }
        };
    }
    if (ws['A2']) {
        ws['A2'].s = {
            font: { name: 'Arial', sz: 10, italic: true, color: { rgb: '475569' } },
            fill: { fgColor: { rgb: 'FFFBEB' } },
            alignment: { horizontal: 'center', vertical: 'center' },
            border: thinBorder
        };
    }
    if (ws['B2']) ws['B2'].s = { fill: { fgColor: { rgb: 'FFFBEB' } }, border: thinBorder };

    // Decor Header bảng (Dòng 4)
    ['A4', 'B4'].forEach((ref, idx) => {
        if (ws[ref]) {
            ws[ref].s = {
                font: { name: 'Arial', sz: 11, bold: true, color: { rgb: 'FFFFFF' } },
                fill: { fgColor: { rgb: '0F766E' } },
                alignment: { horizontal: idx === 0 ? 'left' : 'right', vertical: 'center' },
                border: thinBorder
            };
        }
    });

    // Decor các dòng nội dung (Dòng 5 -> 8)
    for (let r = 4; r <= 7; r++) {
        const isEven = r % 2 === 1;
        const rowFill = isEven ? 'F8FAFC' : 'FFFFFF';
        const cellA = ws[XLSX.utils.encode_cell({ r, c: 0 })];
        const cellB = ws[XLSX.utils.encode_cell({ r, c: 1 })];

        if (cellA) {
            cellA.s = {
                font: { name: 'Arial', sz: 11, color: { rgb: '334155' } },
                fill: { fgColor: { rgb: rowFill } },
                alignment: { horizontal: 'left', vertical: 'center' },
                border: thinBorder
            };
        }
        if (cellB) {
            cellB.s = {
                font: { name: 'Arial', sz: 11, bold: r === 4, color: { rgb: '0F172A' } },
                fill: { fgColor: { rgb: rowFill } },
                alignment: { horizontal: 'right', vertical: 'center' },
                border: thinBorder
            };
            if (r === 7) cellB.z = '#,##0';
        }
    }

    // Decor Dòng Tổng Thực Lãnh (Dòng 9 - Nổi bật nền xanh ngọc nhạt)
    if (ws['A9']) {
        ws['A9'].s = {
            font: { name: 'Arial', sz: 11, bold: true, color: { rgb: '065F46' } },
            fill: { fgColor: { rgb: 'DCFCE7' } },
            alignment: { horizontal: 'left', vertical: 'center' },
            border: {
                top: { style: 'medium', color: { rgb: '16A34A' } },
                bottom: { style: 'double', color: { rgb: '16A34A' } },
                left: { style: 'thin', color: { rgb: '16A34A' } },
                right: { style: 'thin', color: { rgb: '16A34A' } }
            }
        };
    }
    if (ws['B9']) {
        ws['B9'].z = '#,##0';
        ws['B9'].s = {
            font: { name: 'Arial', sz: 13, bold: true, color: { rgb: '15803D' } },
            fill: { fgColor: { rgb: 'DCFCE7' } },
            alignment: { horizontal: 'right', vertical: 'center' },
            border: {
                top: { style: 'medium', color: { rgb: '16A34A' } },
                bottom: { style: 'double', color: { rgb: '16A34A' } },
                left: { style: 'thin', color: { rgb: '16A34A' } },
                right: { style: 'thin', color: { rgb: '16A34A' } }
            }
        };
    }

    // Decor Dòng Chữ Ký (Dòng 11)
    ['A11', 'B11'].forEach(ref => {
        if (ws[ref]) {
            ws[ref].s = {
                font: { name: 'Arial', sz: 10, italic: true, bold: true, color: { rgb: '64748B' } },
                alignment: { horizontal: 'center', vertical: 'center' }
            };
        }
    });

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Phieu_Luong');

    const safeName = removeVietnameseTones(staffName || 'NhanVien')
        .replace(/[^a-zA-Z0-9]/g, '_')
        .replace(/_+/g, '_');
    XLSX.writeFile(wb, `PhieuLuong_${safeName}_${getLocalDateString()}.xlsx`);
}

function exportAllSalaryToExcel() {
    if (typeof XLSX === 'undefined') {
        alert('Thư viện xuất Excel đang tải, vui lòng thử lại sau 2 giây!');
        return;
    }

    const tbody = document.getElementById('salaryTableBody');
    if (!tbody) return;

    const periodLabel = getSalaryPeriodLabel();
    const rowsData = [
        ['CARMEL COFFEE - BẢNG CHẤM CÔNG & TÍNH LƯƠNG', '', '', '', '', '', ''],
        [`Kỳ chấm công: ${periodLabel}  •  Ngày xuất: ${getLocalDateString()}`, '', '', '', '', '', ''],
        ['', '', '', '', '', '', ''],
        ['STT', 'Họ và tên nhân viên', 'Số ca', 'Tổng giờ', 'Mức lương/h', 'Tổng lương (VNĐ)', 'Trạng thái']
    ];

    let sumShifts = 0, sumHours = 0, sumSalary = 0;

    tbody.querySelectorAll('tr').forEach((tr) => {
        const tds = tr.querySelectorAll('td');
        if (tds.length < 7) return;

        const stt = parseInt(tds[0].innerText.trim(), 10) || 0;
        const name = tds[1].innerText.trim();
        const shifts = parseFloat(tds[2].innerText.replace(/[^\d.]/g, '')) || 0;
        const hours = parseFloat(tds[3].innerText.replace(/[^\d.]/g, '')) || 0;
        const rate = parseInt(tds[4].innerText.replace(/[^\d]/g, ''), 10) || 0;
        const salary = parseInt(tds[5].innerText.replace(/[^\d]/g, ''), 10) || 0;
        const status = tds[6].innerText.trim();

        sumShifts += shifts;
        sumHours += hours;
        sumSalary += salary;

        rowsData.push([stt, name, shifts, hours, rate, salary, status]);
    });

    rowsData.push(['', 'TỔNG CỘNG TOÀN QUÁN', sumShifts, Math.round(sumHours * 10) / 10, '', sumSalary, '']);

    const ws = XLSX.utils.aoa_to_sheet(rowsData);

    ws['!merges'] = [
        { s: { r: 0, c: 0 }, e: { r: 0, c: 6 } },
        { s: { r: 1, c: 0 }, e: { r: 1, c: 6 } }
    ];

    ws['!cols'] = [
        { wch: 7 },
        { wch: 26 },
        { wch: 11 },
        { wch: 12 },
        { wch: 16 },
        { wch: 20 },
        { wch: 15 }
    ];

    ws['!rows'] = rowsData.map((_, idx) => {
        if (idx === 0) return { hpt: 32 };
        if (idx === 1) return { hpt: 22 };
        if (idx === 2) return { hpt: 12 };
        if (idx === 3 || idx === rowsData.length - 1) return { hpt: 26 };
        return { hpt: 23 };
    });

    const thinBorder = {
        top: { style: 'thin', color: { rgb: 'CBD5E1' } },
        bottom: { style: 'thin', color: { rgb: 'CBD5E1' } },
        left: { style: 'thin', color: { rgb: 'CBD5E1' } },
        right: { style: 'thin', color: { rgb: 'CBD5E1' } }
    };

    // Banner tiêu đề trên cùng
    for (let c = 0; c <= 6; c++) {
        const r0 = ws[XLSX.utils.encode_cell({ r: 0, c })];
        const r1 = ws[XLSX.utils.encode_cell({ r: 1, c })];
        if (r0) {
            r0.s = {
                font: { name: 'Arial', sz: 14, bold: true, color: { rgb: 'FDE68A' } },
                fill: { fgColor: { rgb: '241811' } },
                alignment: { horizontal: 'center', vertical: 'center' }
            };
        }
        if (r1) {
            r1.s = {
                font: { name: 'Arial', sz: 10, italic: true, color: { rgb: '475569' } },
                fill: { fgColor: { rgb: 'FFFBEB' } },
                alignment: { horizontal: 'center', vertical: 'center' },
                border: thinBorder
            };
        }
    }

    const headerRowIdx = 3;
    const totalRowIdx = rowsData.length - 1;

    // Header bảng & Dòng tổng cộng
    for (let c = 0; c <= 6; c++) {
        const hAlign = c === 1 ? 'left' : (c === 4 || c === 5 ? 'right' : 'center');
        const hCell = ws[XLSX.utils.encode_cell({ r: headerRowIdx, c })];
        if (hCell) {
            hCell.s = {
                font: { name: 'Arial', sz: 11, bold: true, color: { rgb: 'FFFFFF' } },
                fill: { fgColor: { rgb: '0F766E' } },
                alignment: { horizontal: hAlign, vertical: 'center' },
                border: thinBorder
            };
        }

        const tCell = ws[XLSX.utils.encode_cell({ r: totalRowIdx, c })];
        if (tCell) {
            if (c === 5) tCell.z = '#,##0';
            tCell.s = {
                font: { name: 'Arial', sz: 11, bold: true, color: { rgb: c === 5 ? '15803D' : '0F172A' } },
                fill: { fgColor: { rgb: 'DCFCE7' } },
                alignment: { horizontal: hAlign, vertical: 'center' },
                border: {
                    top: { style: 'medium', color: { rgb: '16A34A' } },
                    bottom: { style: 'double', color: { rgb: '16A34A' } },
                    left: { style: 'thin', color: { rgb: 'CBD5E1' } },
                    right: { style: 'thin', color: { rgb: 'CBD5E1' } }
                }
            };
        }
    }

    // Các dòng nhân viên (Zebra striping trắng - xám nhạt)
    for (let r = 4; r < totalRowIdx; r++) {
        const bgHex = r % 2 === 1 ? 'F8FAFC' : 'FFFFFF';
        for (let c = 0; c <= 6; c++) {
            const cell = ws[XLSX.utils.encode_cell({ r, c })];
            if (!cell) continue;

            const align = c === 1 ? 'left' : (c === 4 || c === 5 ? 'right' : 'center');
            if ((c === 4 || c === 5) && typeof cell.v === 'number') cell.z = '#,##0';

            cell.s = {
                font: {
                    name: 'Arial',
                    sz: 11,
                    bold: c === 1 || c === 5,
                    color: { rgb: c === 5 ? '16A34A' : '1E293B' }
                },
                fill: { fgColor: { rgb: bgHex } },
                alignment: { horizontal: align, vertical: 'center' },
                border: thinBorder
            };
        }
    }

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Bang_Cham_Cong');
    XLSX.writeFile(wb, `BangChamCong_Carmel_${getLocalDateString()}.xlsx`);
} const dayNames = { t2: 'Thứ 2', t3: 'Thứ 3', t4: 'Thứ 4', t5: 'Thứ 5', t6: 'Thứ 6', t7: 'Thứ 7', cn: 'Chủ Nhật' };

function updateCurrentWeekDates() {
    const monday = getMondayDate(currentWeekOffset);
    const sunday = new Date(monday); sunday.setDate(monday.getDate() + 6);
    const monStr = `${String(monday.getDate()).padStart(2, '0')}/${String(monday.getMonth() + 1).padStart(2, '0')}`;
    const sunStr = `${String(sunday.getDate()).padStart(2, '0')}/${String(sunday.getMonth() + 1).padStart(2, '0')}`;
    let weekLabel = `Tuần (${monStr} - ${sunStr})`;
    if (currentWeekOffset === 0) weekLabel = `Tuần này (${monStr} - ${sunStr})`;
    else if (currentWeekOffset === 1) weekLabel = `Tuần sau (${monStr} - ${sunStr})`;
    if (document.getElementById('currentWeekDisplayLabel')) document.getElementById('currentWeekDisplayLabel').textContent = weekLabel;
    if (document.getElementById('shiftWeekDisplayLabel')) document.getElementById('shiftWeekDisplayLabel').textContent = weekLabel;
    if (document.getElementById('salaryWeekDisplayLabel')) document.getElementById('salaryWeekDisplayLabel').textContent = weekLabel;
    daysOfWeek.forEach((d, index) => {
        const dateObj = new Date(monday); dateObj.setDate(monday.getDate() + index);
        const dateStr = `${String(dateObj.getDate()).padStart(2, '0')}/${String(dateObj.getMonth() + 1).padStart(2, '0')}`;
        const spanEl = document.getElementById(`date-${d.key}`);
        if (spanEl) spanEl.textContent = dateStr;
        dayNames[d.key] = `${d.label} (${dateStr})`;
    });

    ['passDaySelect', 'swapMyDay', 'swapTargetDay'].forEach(selectId => {
        const sel = document.getElementById(selectId);
        if (!sel) return;
        const prevVal = sel.value;
        sel.innerHTML = '';
        daysOfWeek.forEach(d => {
            const opt = document.createElement('option');
            opt.value = d.key;
            opt.textContent = dayNames[d.key];
            sel.appendChild(opt);
        });
        if (prevVal) sel.value = prevVal;
    });
}

function updateStaffDropdowns() {
    const userAccounts = JSON.parse(localStorage.getItem('carmel_user_accounts')) || {};
    const allStaffs = Object.keys(userAccounts).filter(name => name.toLowerCase() !== 'admin');
    const passTarget = document.getElementById('passTargetStaff');
    const swapTarget = document.getElementById('swapTargetStaff');
    if (!passTarget || !swapTarget) return;

    passTarget.innerHTML = ''; swapTarget.innerHTML = '';
    allStaffs.filter(name => name !== currentUser.name).forEach(name => {
        passTarget.innerHTML += `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`;
        swapTarget.innerHTML += `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`;
    });
}

async function submitPassShift() {
    const btn = document.getElementById('btnSubmitPass');
    if (btn) btn.disabled = true;

    const day = document.getElementById('passDaySelect').value;
    const shift = document.getElementById('passShiftSelect').value;
    const targetStaff = document.getElementById('passTargetStaff').value;
    if (!targetStaff) { alert('Chưa có nhân viên nhận ca!'); if (btn) btn.disabled = false; return; }

    const currentRoster = getCurrentRoster();
    const myCell = (currentRoster[currentUser.name] && currentRoster[currentUser.name][day]) || 'Off';
    const targetCell = (currentRoster[targetStaff] && currentRoster[targetStaff][day]) || 'Off';

    const shiftRegex = new RegExp(`(?:^|[^A-Za-z])${shift}(?:[0-9]|\\(|$|[^A-Za-z])`, 'i');
    if (!shiftRegex.test(myCell)) {
        alert(`Bạn không có Ca ${shift} vào ${dayNames[day]} trên Bảng Lịch Làm để pass!`);
        if (btn) btn.disabled = false;
        return;
    }
    if (shiftRegex.test(targetCell)) {
        alert(`${targetStaff} đã có sẵn Ca ${shift} vào ${dayNames[day]} rồi!`);
        if (btn) btn.disabled = false;
        return;
    }

    const newReq = { id: Date.now(), type: 'PASS', from: currentUser.name, to: targetStaff, fromDay: day, fromShift: shift, status: 'PENDING', weekKey: getWeekKey(currentWeekOffset) };
    let requests = JSON.parse(localStorage.getItem('carmel_shift_requests')) || [];
    requests.push(newReq);
    localStorage.setItem('carmel_shift_requests', JSON.stringify(requests));

    try {
        await apiFetch('/api/shifts/request', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ newRequest: newReq })
        });
    } catch (e) { console.error("Lỗi gửi yêu cầu pass ca:", e); }

    alert(`Đã gửi yêu cầu pass Ca ${shift} cho ${targetStaff}!`);
    renderShiftRequests();
    if (btn) btn.disabled = false;
}

async function submitSwapShift() {
    const btn = document.getElementById('btnSubmitSwap');
    if (btn) btn.disabled = true;

    const myDay = document.getElementById('swapMyDay').value;
    const myShift = document.getElementById('swapMyShift').value;
    const targetStaff = document.getElementById('swapTargetStaff').value;
    const targetDay = document.getElementById('swapTargetDay').value;
    const targetShift = document.getElementById('swapTargetShift').value;

    if (!targetStaff) { alert('Chưa chọn nhân viên đổi ca!'); if (btn) btn.disabled = false; return; }

    const currentRoster = getCurrentRoster();
    const myCell = (currentRoster[currentUser.name] && currentRoster[currentUser.name][myDay]) || 'Off';
    const targetCell = (currentRoster[targetStaff] && currentRoster[targetStaff][targetDay]) || 'Off';

    const myShiftRegex = new RegExp(`(?:^|[^A-Za-z])${myShift}(?:[0-9]|\\(|$|[^A-Za-z])`, 'i');
    if (!myShiftRegex.test(myCell)) {
        alert(`Bạn không có Ca ${myShift} vào ${dayNames[myDay]} trên Bảng Lịch Làm để đổi!`);
        if (btn) btn.disabled = false;
        return;
    }

    if (targetShift !== 'Off') {
        const targetShiftRegex = new RegExp(`(?:^|[^A-Za-z])${targetShift}(?:[0-9]|\\(|$|[^A-Za-z])`, 'i');
        if (!targetShiftRegex.test(targetCell)) {
            alert(`${targetStaff} không có Ca ${targetShift} vào ${dayNames[targetDay]} trên Bảng Lịch Làm để đổi!`);
            if (btn) btn.disabled = false;
            return;
        }
    }

    const newReq = { id: Date.now(), type: 'SWAP', from: currentUser.name, to: targetStaff, fromDay: myDay, fromShift: myShift, toDay: targetDay, toShift: targetShift, status: 'PENDING', weekKey: getWeekKey(currentWeekOffset) };
    let requests = JSON.parse(localStorage.getItem('carmel_shift_requests')) || [];
    requests.push(newReq);
    localStorage.setItem('carmel_shift_requests', JSON.stringify(requests));

    try {
        await apiFetch('/api/shifts/request', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ newRequest: newReq })
        });
    } catch (e) { console.error("Lỗi gửi yêu cầu đổi ca:", e); }

    alert(`Đã gửi yêu cầu đổi ca cho ${targetStaff}!`);
    renderShiftRequests();
    if (btn) btn.disabled = false;
}

function renderShiftRequests() {
    const passTbody = document.getElementById('passRequestsTableBody');
    const swapTbody = document.getElementById('swapRequestsTableBody');
    const requests = JSON.parse(localStorage.getItem('carmel_shift_requests')) || [];
    const isManager = currentUser.role === 'manager';

    if (passTbody) passTbody.innerHTML = '';
    if (swapTbody) swapTbody.innerHTML = '';

    const passList = requests.filter(r => r.type === 'PASS').reverse();
    const swapList = requests.filter(r => r.type === 'SWAP').reverse();

    if (passTbody) {
        if (passList.length === 0) passTbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: #94a3b8; padding: 18px;">Chưa có yêu cầu nào.</td></tr>`;
        else {
            passList.forEach(req => {
                const tr = document.createElement('tr');
                tr.innerHTML = `
              <td><span class="badge-unit">PASS</span></td>
              <td><strong>${escapeHtml(req.from)}</strong></td>
              <td>Pass Ca ${escapeHtml(req.fromShift)} (${dayNames[req.fromDay]})</td>
              <td><strong>${escapeHtml(req.to)}</strong></td>
              <td><span style="color:${req.status === 'APPROVED' ? '#16a34a' : (req.status === 'REJECTED' ? '#dc2626' : '#d97706')}; font-weight:600;">${req.status}</span></td>
              <td style="text-align:center;">
                ${req.status === 'PENDING' && isManager ? `
                  <button class="btn-action btn-success" style="padding: 3px 8px; font-size: 11px;" onclick="approveRequest(${req.id})">Duyệt</button>
                  <button class="btn-action btn-reset" style="padding: 3px 8px; font-size: 11px; background:#dc2626;" onclick="rejectRequest(${req.id})">Từ chối</button>
                ` : '<span style="color:#94a3b8; font-size: 12px;">Đã xử lý</span>'}
              </td>
            `;
                passTbody.appendChild(tr);
            });
        }
    }

    if (swapTbody) {
        if (swapList.length === 0) swapTbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: #94a3b8; padding: 18px;">Chưa có yêu cầu nào.</td></tr>`;
        else {
            swapList.forEach(req => {
                const tr = document.createElement('tr');
                tr.innerHTML = `
              <td><span class="badge-unit">SWAP</span></td>
              <td><strong>${escapeHtml(req.from)}</strong></td>
              <td>Đổi Ca ${escapeHtml(req.fromShift)} lấy Ca ${escapeHtml(req.toShift)}</td>
              <td><strong>${escapeHtml(req.to)}</strong></td>
              <td><span style="color:${req.status === 'APPROVED' ? '#16a34a' : (req.status === 'REJECTED' ? '#dc2626' : '#d97706')}; font-weight:600;">${req.status}</span></td>
              <td style="text-align:center;">
                ${req.status === 'PENDING' && isManager ? `
                  <button class="btn-action btn-success" style="padding: 3px 8px; font-size: 11px;" onclick="approveRequest(${req.id})">Duyệt</button>
                  <button class="btn-action btn-reset" style="padding: 3px 8px; font-size: 11px; background:#dc2626;" onclick="rejectRequest(${req.id})">Từ chối</button>
                ` : '<span style="color:#94a3b8; font-size: 12px;">Đã xử lý</span>'}
              </td>
            `;
                swapTbody.appendChild(tr);
            });
        }
    }
}

async function approveRequest(reqId) {
    if (currentUser.role !== 'manager') return;
    let requests = JSON.parse(localStorage.getItem('carmel_shift_requests')) || [];
    const req = requests.find(r => r.id === reqId);
    if (!req) return;

    function splitShiftBlocks(str) {
        if (!str || str === 'Off') return [];
        const customCodes = Object.keys(getCustomShiftCodes()).sort((a, b) => b.length - a.length);
        const escapedCodes = customCodes.map(c => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
        const patternParts = [...escapedCodes, '[A-C]'];
        const regex = new RegExp(`(?:${patternParts.join('|')})(?:\\([^)]+\\))?`, 'gi');
        return str.match(regex) || [];
    }

    function joinShiftBlocks(blocks) {
        if (!blocks || blocks.length === 0) return 'Off';
        const unique = Array.from(new Set(blocks)).sort((a, b) => a.localeCompare(b));
        return unique.join('');
    }

    const requestWeekKey = req.weekKey || getWeekKey(0);
    const rostersByWeek = JSON.parse(localStorage.getItem('carmel_rosters_by_week')) || {};
    let masterRoster = JSON.parse(JSON.stringify(
        rostersByWeek[requestWeekKey]
        || (requestWeekKey === getWeekKey(0) ? JSON.parse(localStorage.getItem('carmel_master_roster')) || {} : {})
    ));
    if (!masterRoster[req.from]) masterRoster[req.from] = { t2: 'Off', t3: 'Off', t4: 'Off', t5: 'Off', t6: 'Off', t7: 'Off', cn: 'Off' };
    if (!masterRoster[req.to]) masterRoster[req.to] = { t2: 'Off', t3: 'Off', t4: 'Off', t5: 'Off', t6: 'Off', t7: 'Off', cn: 'Off' };

    if (req.type === 'PASS') {
        const fromBlocks = splitShiftBlocks(masterRoster[req.from][req.fromDay]);
        const matchedBlock = fromBlocks.find(b => b.startsWith(req.fromShift));
        if (!matchedBlock) {
            alert(`Nhân viên ${req.from} không còn Ca ${req.fromShift} trong tuần yêu cầu. Yêu cầu không thể duyệt.`);
            return;
        }
        const remainingFrom = fromBlocks.filter(b => !b.startsWith(req.fromShift));
        masterRoster[req.from][req.fromDay] = joinShiftBlocks(remainingFrom);

        const toBlocks = splitShiftBlocks(masterRoster[req.to][req.fromDay]);
        if (!toBlocks.some(b => b.startsWith(req.fromShift))) {
            toBlocks.push(matchedBlock);
        }
        masterRoster[req.to][req.fromDay] = joinShiftBlocks(toBlocks);

    } else if (req.type === 'SWAP') {
        const fromBlocks = splitShiftBlocks(masterRoster[req.from][req.fromDay]);
        const fromMatched = fromBlocks.find(b => b.startsWith(req.fromShift));
        if (!fromMatched) {
            alert(`Nhân viên ${req.from} không còn Ca ${req.fromShift} trong lịch chính thức.`);
            return;
        }

        if (req.toShift === 'Off') {
            masterRoster[req.from][req.fromDay] = joinShiftBlocks(fromBlocks.filter(b => !b.startsWith(req.fromShift)));
            const toNewSourceBlocks = splitShiftBlocks(masterRoster[req.to][req.fromDay]);
            if (!toNewSourceBlocks.some(b => b.startsWith(req.fromShift))) toNewSourceBlocks.push(fromMatched);
            masterRoster[req.to][req.fromDay] = joinShiftBlocks(toNewSourceBlocks);
        } else {
            const toBlocks = splitShiftBlocks(masterRoster[req.to][req.toDay]);
            const toMatched = toBlocks.find(b => b.startsWith(req.toShift));
            if (!toMatched) {
                alert(`Nhân viên ${req.to} không còn Ca ${req.toShift} trong lịch chính thức.`);
                return;
            }

            masterRoster[req.from][req.fromDay] = joinShiftBlocks(fromBlocks.filter(b => !b.startsWith(req.fromShift)));
            masterRoster[req.to][req.toDay] = joinShiftBlocks(toBlocks.filter(b => !b.startsWith(req.toShift)));

            const fromNewTargetBlocks = splitShiftBlocks(masterRoster[req.from][req.toDay]);
            if (!fromNewTargetBlocks.some(b => b.startsWith(req.toShift))) fromNewTargetBlocks.push(toMatched);
            masterRoster[req.from][req.toDay] = joinShiftBlocks(fromNewTargetBlocks);

            const toNewSourceBlocks = splitShiftBlocks(masterRoster[req.to][req.fromDay]);
            if (!toNewSourceBlocks.some(b => b.startsWith(req.fromShift))) toNewSourceBlocks.push(fromMatched);
            masterRoster[req.to][req.fromDay] = joinShiftBlocks(toNewSourceBlocks);
        }
    }

    isSavingData = true;
    markLocalMutation();
    try {
        req.status = 'APPROVED';
        localStorage.setItem('carmel_shift_requests', JSON.stringify(requests));

        rostersByWeek[requestWeekKey] = masterRoster;
        localStorage.setItem('carmel_rosters_by_week', JSON.stringify(rostersByWeek));
        if (requestWeekKey === getWeekKey(0)) {
            localStorage.setItem('carmel_master_roster', JSON.stringify(masterRoster));
        }

        renderRosterGridTable();
        renderSalaryTable();
        renderShiftRequests();

        await pushDataToServer({
            carmel_rosters_by_week: { [requestWeekKey]: masterRoster },
            ...(requestWeekKey === getWeekKey(0) ? { carmel_master_roster: masterRoster } : {})
        });

        await apiFetch('/api/shifts/handle-request', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                reqId: req.id,
                status: 'APPROVED',
                actor: currentUser.name,
                masterRoster: masterRoster,
                weekKey: requestWeekKey
            })
        });

        alert('Đã phê duyệt, cập nhật bảng lịch làm, tính lại chấm công và gửi thông báo cho nhân viên!');
    } catch (e) {
        console.error('Lỗi gửi duyệt ca lên server:', e);
    } finally {
        markLocalMutation();
        isSavingData = false;
    }
}
async function rejectRequest(reqId) {
    if (currentUser.role !== 'manager') return;
    let requests = JSON.parse(localStorage.getItem('carmel_shift_requests')) || [];
    const req = requests.find(r => r.id === reqId);
    if (!req) return;

    isSavingData = true;
    markLocalMutation();
    try {
        req.status = 'REJECTED';
        localStorage.setItem('carmel_shift_requests', JSON.stringify(requests));
        renderShiftRequests();

        await apiFetch('/api/shifts/handle-request', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                reqId: req.id,
                status: 'REJECTED',
                actor: currentUser.name,
                weekKey: req.weekKey || getWeekKey(0)
            })
        });
    } catch (e) {
        console.error('Lỗi gửi từ chối ca lên server:', e);
    } finally {
        markLocalMutation();
        isSavingData = false;
    }

    alert(' Đã từ chối yêu cầu và gửi thông báo cho nhân viên!');
}
function initRevenueTab() {
    const today = new Date();
    const dateInput = document.getElementById('revenueDateInput');
    const monthInput = document.getElementById('filterRevenueMonth');
    if (dateInput && !dateInput.value) dateInput.value = getLocalDateString(today);
    if (monthInput && !monthInput.value) monthInput.value = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
    autoLoadExistingDateData(dateInput.value);
    renderRevenueTable();
}

function autoLoadExistingDateData(dateStr) {
    const revenueData = JSON.parse(localStorage.getItem('carmel_revenue_records')) || {};
    const record = revenueData[dateStr];
    document.getElementById('cashInput').value = record ? record.cash : '';
    document.getElementById('bankInput').value = record ? record.bank : '';
    calculateDailyTotalPreview();
}

function calculateDailyTotalPreview() {
    const cash = parseInt(document.getElementById('cashInput').value, 10) || 0;
    const bank = parseInt(document.getElementById('bankInput').value, 10) || 0;
    document.getElementById('dailyTotalPreview').textContent = (cash + bank).toLocaleString('vi-VN') + ' đ';
}

async function saveDailyRevenue() {
    if (currentUser.role !== 'manager') return;
    const dateStr = document.getElementById('revenueDateInput').value;
    if (!dateStr) { alert('Vui lòng chọn ngày!'); return; }
    const cash = parseInt(document.getElementById('cashInput').value, 10) || 0;
    const bank = parseInt(document.getElementById('bankInput').value, 10) || 0;

    let revenueData = JSON.parse(localStorage.getItem('carmel_revenue_records')) || {};
    revenueData[dateStr] = { cash, bank, total: cash + bank };
    localStorage.setItem('carmel_revenue_records', JSON.stringify(revenueData));
    await apiFetch('/api/revenue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: dateStr, record: revenueData[dateStr], actor: currentUser.name })
    });
    alert('Đã lưu doanh thu!');
    renderRevenueTable();
}

function renderRevenueTable() {
    const tbody = document.getElementById('revenueTableBody');
    if (!tbody) return;
    tbody.innerHTML = '';

    const monthInput = document.getElementById('filterRevenueMonth');
    const selectedMonth = monthInput ? monthInput.value : '';
    const revenueData = JSON.parse(localStorage.getItem('carmel_revenue_records')) || {};

    let monthlyCash = 0;
    let monthlyBank = 0;
    let monthlyTotal = 0;

    const dates = Object.keys(revenueData)
        .filter(d => !selectedMonth || d.startsWith(selectedMonth))
        .sort((a, b) => new Date(b) - new Date(a));

    if (dates.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: #94a3b8; padding: 20px;">Chưa có dữ liệu doanh thu trong tháng này.</td></tr>`;
    } else {
        dates.forEach((dateStr, idx) => {
            const item = revenueData[dateStr];
            monthlyCash += (item.cash || 0);
            monthlyBank += (item.bank || 0);
            monthlyTotal += (item.total || 0);

            const parts = dateStr.split('-');
            const displayDate = `${parts[2]}/${parts[1]}/${parts[0]}`;

            const tr = document.createElement('tr');
            tr.innerHTML = `
            <td><strong>${idx + 1}</strong></td>
            <td><strong>${displayDate}</strong></td>
            <td style="text-align:right;">${(item.cash || 0).toLocaleString('vi-VN')} đ</td>
            <td style="text-align:right;">${(item.bank || 0).toLocaleString('vi-VN')} đ</td>
            <td style="text-align:right; color:#16a34a; font-weight:700;">${(item.total || 0).toLocaleString('vi-VN')} đ</td>
            <td style="text-align:center;">
              <button class="btn-action btn-reset" style="padding: 3px 8px; font-size: 11px; background:#dc2626;" onclick="deleteRevenue('${dateStr}')">Xóa</button>
            </td>
          `;
            tbody.appendChild(tr);
        });
    }

    // NHẢY SỐ LIỆU CHO 3 Ô TỔNG DOANH THU TO Ở TRÊN
    if (document.getElementById('statMonthlyCash')) {
        document.getElementById('statMonthlyCash').textContent = monthlyCash.toLocaleString('vi-VN') + ' đ';
    }
    if (document.getElementById('statMonthlyBank')) {
        document.getElementById('statMonthlyBank').textContent = monthlyBank.toLocaleString('vi-VN') + ' đ';
    }
    if (document.getElementById('statMonthlyTotal')) {
        document.getElementById('statMonthlyTotal').textContent = monthlyTotal.toLocaleString('vi-VN') + ' đ';
    }
}

async function deleteRevenue(dateStr) {
    if (currentUser.role !== 'manager') return;
    if (confirm('Xóa ngày này?')) {
        try {
            const res = await apiFetch(`/api/revenue/${encodeURIComponent(dateStr)}`, { method: 'DELETE' });
            if (!res.ok) throw new Error('Không thể xóa doanh thu');
            let revenueData = JSON.parse(localStorage.getItem('carmel_revenue_records')) || {};
            delete revenueData[dateStr];
            localStorage.setItem('carmel_revenue_records', JSON.stringify(revenueData));
            renderRevenueTable();
        } catch (e) {
            alert('Lỗi xóa doanh thu!');
        }
    }
}

function initExpenseTab() {
    const today = new Date();
    const dateInput = document.getElementById('expenseDateInput');
    const monthInput = document.getElementById('filterExpenseMonth');
    if (dateInput && !dateInput.value) dateInput.value = getLocalDateString(today);
    if (monthInput && !monthInput.value) monthInput.value = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
    renderExpenseTable();
}

async function saveExpenseItem() {
    if (currentUser.role !== 'manager') return;
    const dateStr = document.getElementById('expenseDateInput').value;
    const itemName = document.getElementById('expenseItemInput').value.trim();
    const qty = document.getElementById('expenseQtyInput').value.trim() || '1';
    const cost = parseInt(document.getElementById('expenseCostInput').value, 10);
    if (!dateStr || !itemName || isNaN(cost)) { alert('Vui lòng điền đủ thông tin chi phí!'); return; }

    const newItem = { id: Date.now(), date: dateStr, name: itemName, qty, cost };
    let expenses = JSON.parse(localStorage.getItem('carmel_expense_records')) || [];
    expenses.push(newItem);
    localStorage.setItem('carmel_expense_records', JSON.stringify(expenses));
    await apiFetch('/api/expenses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ item: newItem, actor: currentUser.name })
    });

    document.getElementById('expenseItemInput').value = '';
    document.getElementById('expenseCostInput').value = '';
    alert('Đã thêm khoản chi!');
    renderExpenseTable();
}

function renderExpenseTable() {
    const tbody = document.getElementById('expenseTableBody');
    if (!tbody) return;
    tbody.innerHTML = '';

    const monthInput = document.getElementById('filterExpenseMonth');
    const selectedMonth = monthInput ? monthInput.value : '';
    const expenses = JSON.parse(localStorage.getItem('carmel_expense_records')) || [];

    const todayStr = getLocalDateString();
    let monthlyTotal = 0;
    let todayTotal = 0;

    expenses.forEach(item => {
        if (item.date === todayStr) {
            todayTotal += (item.cost || 0);
        }
    });

    const monthExpenses = expenses
        .filter(item => !selectedMonth || item.date.startsWith(selectedMonth))
        .sort((a, b) => new Date(b.date) - new Date(a.date));

    if (monthExpenses.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; color: #94a3b8; padding: 20px;">Chưa có khoản chi nào trong tháng này.</td></tr>`;
    } else {
        const dailyTotals = {};
        monthExpenses.forEach(item => {
            dailyTotals[item.date] = (dailyTotals[item.date] || 0) + (item.cost || 0);
            monthlyTotal += (item.cost || 0);
        });

        monthExpenses.forEach((item, idx) => {
            const parts = item.date.split('-');
            const displayDate = `${parts[2]}/${parts[1]}/${parts[0]}`;
            const dayTotalVal = dailyTotals[item.date] || 0;

            const tr = document.createElement('tr');
            tr.innerHTML = `
            <td style="text-align: center;"><strong>${idx + 1}</strong></td>
            <td><strong>${displayDate}</strong></td>
            <td>${escapeHtml(item.name)}</td>
            <td style="text-align:center;"><span class="badge-unit">${escapeHtml(item.qty)}</span></td>
            <td style="text-align:right;">${(item.cost || 0).toLocaleString('vi-VN')} đ</td>
            <td style="text-align:right; color:#b91c1c; font-weight:700;">${dayTotalVal.toLocaleString('vi-VN')} đ</td>
            <td style="text-align:center;">
              <button class="btn-action btn-reset" style="padding: 3px 8px; font-size: 11px; background:#dc2626;" onclick="deleteExpense(${item.id})">Xóa</button>
            </td>
          `;
            tbody.appendChild(tr);
        });
    }

    // NHẢY SỐ LIỆU CHO 3 Ô TỔNG CHI PHÍ TO Ở TRÊN
    if (document.getElementById('statMonthlyExpense')) {
        document.getElementById('statMonthlyExpense').textContent = monthlyTotal.toLocaleString('vi-VN') + ' đ';
    }
    if (document.getElementById('statTodayExpense')) {
        document.getElementById('statTodayExpense').textContent = todayTotal.toLocaleString('vi-VN') + ' đ';
    }
    if (document.getElementById('statCountExpense')) {
        document.getElementById('statCountExpense').textContent = monthExpenses.length + ' khoản';
    }
}

async function deleteExpense(id) {
    if (currentUser.role !== 'manager') return;
    if (confirm('Xóa khoản chi này?')) {
        try {
            const res = await apiFetch(`/api/expenses/${encodeURIComponent(id)}?actor=${encodeURIComponent(currentUser.name)}`, { method: 'DELETE' });
            if (!res.ok) throw new Error('Không thể xóa khoản chi');
            let expenses = JSON.parse(localStorage.getItem('carmel_expense_records')) || [];
            expenses = expenses.filter(i => i.id !== id);
            localStorage.setItem('carmel_expense_records', JSON.stringify(expenses));
            renderExpenseTable();
        } catch (e) {
            alert('Lỗi xóa khoản chi!');
        }
    }
}
function initProfitTab() {
    const today = new Date();
    const monthInput = document.getElementById('filterProfitMonth');
    if (monthInput && !monthInput.value) {
        monthInput.value = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
    }
    renderProfitReport();
}

function renderProfitReport() {
    const tbody = document.getElementById('profitDailyTableBody');
    if (!tbody) return;
    tbody.innerHTML = '';

    const monthInput = document.getElementById('filterProfitMonth');
    const selectedMonth = monthInput && monthInput.value
        ? monthInput.value
        : `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;

    const revenueData = JSON.parse(localStorage.getItem('carmel_revenue_records')) || {};
    const expenses = JSON.parse(localStorage.getItem('carmel_expense_records')) || [];

    let totalRev = 0;
    let totalExp = 0;
    const dailyMap = {};

    // Gom doanh thu theo ngày trong tháng
    Object.keys(revenueData).forEach(dateStr => {
        if (!selectedMonth || dateStr.startsWith(selectedMonth)) {
            const rev = revenueData[dateStr].total || 0;
            totalRev += rev;
            if (!dailyMap[dateStr]) dailyMap[dateStr] = { rev: 0, exp: 0 };
            dailyMap[dateStr].rev += rev;
        }
    });

    // Gom chi phí theo ngày trong tháng
    expenses.forEach(item => {
        if (item.date && (!selectedMonth || item.date.startsWith(selectedMonth))) {
            const exp = item.cost || 0;
            totalExp += exp;
            if (!dailyMap[item.date]) dailyMap[item.date] = { rev: 0, exp: 0 };
            dailyMap[item.date].exp += exp;
        }
    });

    const netProfit = totalRev - totalExp;

    // Cập nhật 3 thẻ tổng quan
    document.getElementById('profitMonthRevenue').textContent = totalRev.toLocaleString('vi-VN') + ' đ';
    document.getElementById('profitMonthExpense').textContent = totalExp.toLocaleString('vi-VN') + ' đ';
    document.getElementById('profitMonthNet').textContent = netProfit.toLocaleString('vi-VN') + ' đ';

    // Đổi màu thẻ Lợi Nhuận Ròng sang đỏ nếu âm, xanh ngọc nếu dương
    const netCard = document.getElementById('profitNetCard');
    if (netCard) {
        netCard.style.background = netProfit >= 0
            ? 'linear-gradient(135deg, #065f46, #059669)'
            : 'linear-gradient(135deg, #991b1b, #dc2626)';
    }

    // Render bảng chi tiết từng ngày
    const sortedDates = Object.keys(dailyMap).sort((a, b) => new Date(b) - new Date(a));
    if (sortedDates.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: #94a3b8; padding: 20px;">Chưa có dữ liệu thu chi trong tháng này.</td></tr>`;
        return;
    }

    sortedDates.forEach((dateStr, idx) => {
        const parts = dateStr.split('-');
        const displayDate = `${parts[2]}/${parts[1]}/${parts[0]}`;
        const dayRev = dailyMap[dateStr].rev;
        const dayExp = dailyMap[dateStr].exp;
        const dayNet = dayRev - dayExp;

        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td style="text-align: center;"><strong>${idx + 1}</strong></td>
          <td><strong>${displayDate}</strong></td>
          <td style="text-align: right; color: #16a34a; font-weight: 600;">${dayRev.toLocaleString('vi-VN')} đ</td>
          <td style="text-align: right; color: #dc2626; font-weight: 600;">${dayExp.toLocaleString('vi-VN')} đ</td>
          <td style="text-align: right; font-weight: 700; color: ${dayNet >= 0 ? '#059669' : '#dc2626'};">
            ${dayNet > 0 ? '+' : ''}${dayNet.toLocaleString('vi-VN')} đ
          </td>
        `;
        tbody.appendChild(tr);
    });
}
// Ghi nhận nhật ký hoạt động mới & đồng bộ lên server
function addAuditLog(action, detail = '') {
    const logs = JSON.parse(localStorage.getItem('carmel_audit_logs')) || [];
    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} - ${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
    const actor = (currentUser && currentUser.name) ? currentUser.name : 'Hệ thống';

    logs.unshift({
        id: Date.now(),
        time: timeStr,
        actor: actor,
        action: action,
        detail: detail
    });

    if (logs.length > 200) logs.length = 200;
    localStorage.setItem('carmel_audit_logs', JSON.stringify(logs));

    if (typeof pushDataToServer === 'function') {
        pushDataToServer({ carmel_audit_logs: logs });
    }
    if (document.getElementById('tab-logs')?.style.display !== 'none') {
        loadAuditLogs();
    }
}

async function loadAuditLogs() {
    const tbody = document.getElementById('logsTableBody');
    if (!tbody) return;

    let serverLogs = [];
    try {
        const res = await apiFetch('/api/logs');
        if (res.ok) {
            const parsed = await res.json();
            if (Array.isArray(parsed)) serverLogs = parsed;
        }
    } catch (e) { }

    const localLogs = JSON.parse(localStorage.getItem('carmel_audit_logs')) || [];

    // Gộp log từ server và local, loại trùng theo thời gian + hành động
    const mergedMap = new Map();
    [...serverLogs, ...localLogs].forEach(item => {
        if (!item) return;
        const key = `${item.time}|${item.actor}|${item.action}|${item.detail}`;
        if (!mergedMap.has(key)) mergedMap.set(key, item);
    });

    const logs = Array.from(mergedMap.values());

    if (logs.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; padding: 20px; color: #94a3b8;">Chưa có hoạt động nào.</td></tr>`;
        return;
    }

    tbody.innerHTML = '';
    logs.forEach((item, index) => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td style="text-align: center;"><strong>${index + 1}</strong></td>
          <td style="white-space: nowrap; color: #475569;">${escapeHtml(item.time || '')}</td>
          <td><strong>${escapeHtml(item.actor || '')}</strong></td>
          <td><span style="padding: 3px 9px; border-radius: 8px; font-size: 12px; font-weight: 700; background: #e0f2fe; color: #0369a1;">${escapeHtml(item.action || '')}</span></td>
          <td>${escapeHtml(item.detail || '')}</td>
        `;
        tbody.appendChild(tr);
    });
}
let PUBLIC_VAPID_KEY = '';

async function loadPublicVapidKey() {
    const res = await fetch(`${API_BASE}/api/vapid-public-key`);
    if (!res.ok) throw new Error('Không thể tải khóa thông báo');
    const result = await res.json();
    if (!result.publicKey) throw new Error('Máy chủ chưa cấu hình khóa thông báo');
    PUBLIC_VAPID_KEY = result.publicKey;
}
function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - base64String.length % 4) % 4);
    const base64 = (base64String + padding).replace(/\-/g, '+').replace(/_/g, '/');
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) outputArray[i] = rawData.charCodeAt(i);
    return outputArray;
}

async function enablePushNotifications() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
        alert('Trình duyệt chưa hỗ trợ thông báo đẩy!');
        return;
    }

    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
        alert('Bạn chưa cấp quyền nhận thông báo! Hãy vào Cài đặt iPhone -> Carmel Coffee -> Thông báo để bật.');
        return;
    }

    try {
        await loadPublicVapidKey();

        // 1. Đăng ký và cập nhật Service Worker bản mới nhất
        const reg = await navigator.serviceWorker.register('/ServiceWorker.js');
        await reg.update();
        const registration = await navigator.serviceWorker.ready;

        // 2. HỦY đăng ký cũ (nếu có) để ép iPhone cấp token mới khớp với khóa VAPID hiện tại
        const oldSubscription = await registration.pushManager.getSubscription();
        if (oldSubscription) {
            await oldSubscription.unsubscribe();
        }

        // 3. Tạo đăng ký Push mới tinh
        const newSubscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(PUBLIC_VAPID_KEY)
        });

        // 4. Gửi mã thiết bị Quản lý lên máy chủ
        const res = await apiFetch('/api/subscribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                subscription: newSubscription,
                role: currentUser.role,
                actor: currentUser.name
            })
        });

        if (!res.ok) {
            const error = await res.json().catch(() => ({}));
            if (res.status === 401) {
                localStorage.removeItem('currentUser');
                alert('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại rồi kích hoạt thông báo!');
                window.location.href = 'index.html';
                return;
            }
            throw new Error(error.message || 'Server từ chối lưu thiết bị');
        }
        alert('Bật Thông Báo Thành Công!');
    } catch (err) {
        console.error('Lỗi Push:', err);
        alert('Không thể kích hoạt thông báo: ' + err.message);
    }
}
setInterval(() => {
    const activeTag = document.activeElement ? document.activeElement.tagName : '';
    const isUserTypingOrSelecting = ['INPUT', 'SELECT', 'TEXTAREA'].includes(activeTag);
    const isModalOpen = document.querySelector('.custom-modal.active') !== null;

    if (isSavingData || isUserTypingOrSelecting || isModalOpen || (Date.now() - lastMutationTimestamp < 5000)) return;

    syncDataFromServer();
    if (document.getElementById('tab-checkin')?.style.display !== 'none' && currentUser?.role === 'manager') {
        initCheckinMapTab();
    }
    if (document.getElementById('tab-logs')?.style.display !== 'none') {
        loadAuditLogs();
    }
}, 30000);
// Chuyển tab dựa trên URL (?tab=...) hoặc #hash từ thông báo đẩy
function switchTabByUrl(rawUrl) {
    if (!rawUrl) return;
    try {
        const parsed = new URL(rawUrl, window.location.origin);
        let rawTab = parsed.searchParams.get('tab') || parsed.hash.replace(/^#/, '');
        if (!rawTab) return;

        let mappedTab = rawTab.replace(/^tab-/, '');
        if (mappedTab === 'request') mappedTab = 'pass-shift';

        if (typeof showTab === 'function') {
            showTab(mappedTab);
        }
        window.history.replaceState({}, document.title, '/dashboard.html');
    } catch (e) { }
}

function handleNotificationDeepLink() {
    switchTabByUrl(window.location.href);
}

window.addEventListener('hashchange', handleNotificationDeepLink);
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
        handleNotificationDeepLink();
    }
});

if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (event) => {
        if (event.data && event.data.type === 'OPEN_TAB_FROM_PUSH') {
            switchTabByUrl(event.data.url);
        }
    });
}

// Hàm gửi thông báo có lịch làm mới cho toàn bộ nhân viên
async function publishRosterToStaff() {
    if (currentUser.role !== 'manager') return;
    const weekLabel = document.getElementById('currentWeekDisplayLabel')?.innerText || 'tuần này';
    if (!confirm(`Gửi thông báo đã có lịch làm (${weekLabel}) đến tất cả nhân viên?`)) return;
    try {
        await apiFetch('/api/shifts/publish-roster', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ actor: currentUser.name, weekLabel })
        });
        addAuditLog('Thông báo lịch làm', weekLabel);
        alert('Đã gửi thông báo lịch làm mới đến nhân viên!');
    } catch (e) {
        alert('Lỗi gửi thông báo!');
    }
}

// Tự động gắn lại token thông báo với đúng tài khoản đang đăng nhập
async function autoSyncPushSubscription() {
    if (!currentUser || !('serviceWorker' in navigator) || !('PushManager' in window)) return;
    if (Notification.permission === 'granted') {
        try {
            const reg = await navigator.serviceWorker.register('/ServiceWorker.js');
            await reg.update();
            const registration = await navigator.serviceWorker.ready;
            let sub = await registration.pushManager.getSubscription();
            if (!sub) {
                // Đã cấp quyền nhưng máy mất đăng ký: tự đăng ký lại
                await loadPublicVapidKey();
                sub = await registration.pushManager.subscribe({
                    userVisibleOnly: true,
                    applicationServerKey: urlBase64ToUint8Array(PUBLIC_VAPID_KEY)
                });
            }
            if (sub) {
                const subscribeRes = await apiFetch('/api/subscribe', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        subscription: sub,
                        role: currentUser.role,
                        actor: currentUser.name
                    })
                });
                if (subscribeRes.status === 401) {
                    localStorage.removeItem('currentUser');
                    window.location.href = 'index.html';
                }
            }
        } catch (e) { }
    }
}
function renderManagerRegistrationStatus() {
    const card = document.getElementById('managerRegStatusCard');
    const tbody = document.getElementById('managerRegStatusBody');
    if (!card || !tbody) return;

    if (!currentUser || currentUser.role !== 'manager') {
        card.style.display = 'none';
        return;
    }
    card.style.display = 'block';

    const weekKey = getWeekKey(currentWeekOffset);
    const weekLabel = document.getElementById('currentWeekDisplayLabel')?.textContent || 'Tuần này';
    const labelEl = document.getElementById('regStatusWeekLabel');
    if (labelEl) labelEl.textContent = weekLabel;

    const userAccounts = JSON.parse(localStorage.getItem('carmel_user_accounts')) || {};
    const staffList = Object.keys(userAccounts).filter(name => name.toLowerCase() !== 'admin');
    const allReg = getCurrentRegistrations();
    const regMetaByWeek = JSON.parse(localStorage.getItem('carmel_reg_meta_by_week')) || {};
    const weekMeta = regMetaByWeek[weekKey] || {};

    let submittedCount = 0;
    tbody.innerHTML = '';

    if (staffList.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: #94a3b8; padding: 20px;">Chưa có nhân viên nào.</td></tr>`;
        return;
    }

    const shortDayNames = { t2: 'T2', t3: 'T3', t4: 'T4', t5: 'T5', t6: 'T6', t7: 'T7', cn: 'CN' };

    staffList.forEach((staffName, idx) => {
        const regData = allReg[staffName];
        const hasSubmitted = Boolean(regData && Object.keys(regData).length > 0);
        if (hasSubmitted) submittedCount++;

        const timeStr = weekMeta[staffName] || (hasSubmitted ? 'Đã nộp (chưa ghi giờ)' : '--');

        let detailText = '<span style="color: #94a3b8;">Chưa gửi phiếu</span>';
        if (hasSubmitted) {
            const parts = [];
            daysOfWeek.forEach(d => {
                const shifts = regData[d.key];
                if (Array.isArray(shifts) && shifts.length > 0) {
                    parts.push(`${shortDayNames[d.key]}: ${shifts.join(',')}`);
                }
            });
            detailText = parts.length > 0
                ? `<span style="color: #0f172a; font-weight: 600;">${escapeHtml(parts.join(' | '))}</span>`
                : '<span style="color: #64748b;">Đăng ký nghỉ cả tuần (Off)</span>';
        }

        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td style="text-align: center;"><strong>${idx + 1}</strong></td>
          <td><strong>${escapeHtml(staffName)}</strong></td>
          <td style="text-align: center;">
            ${hasSubmitted
                ? '<span style="padding: 4px 10px; border-radius: 12px; font-size: 12px; font-weight: 700; background: #dcfce7; color: #15803d;">Đã gửi</span>'
                : '<span style="padding: 4px 10px; border-radius: 12px; font-size: 12px; font-weight: 700; background: #fee2e2; color: #dc2626;">Chưa gửi</span>'}
          </td>
          <td style="text-align: center; font-size: 12.5px; color: #475569; font-weight: 600;">${escapeHtml(timeStr)}</td>
          <td style="font-size: 12.5px;">${detailText}</td>
        `;
        tbody.appendChild(tr);
    });

    const badge = document.getElementById('regProgressBadge');
    if (badge) {
        badge.textContent = `${submittedCount}/${staffList.length} nhân viên đã gửi`;
        const isAllDone = submittedCount === staffList.length && staffList.length > 0;
        badge.style.background = isAllDone ? '#dcfce7' : '#fef3c7';
        badge.style.color = isAllDone ? '#15803d' : '#b45309';
    }
}
function openChangePasswordModal() {
    if (window.innerWidth <= 768) closeSidebarMobile();
    document.getElementById('changePassUserLabel').textContent = currentUser.name;
    document.getElementById('oldPasswordInput').value = '';
    document.getElementById('newPasswordInput').value = '';
    document.getElementById('confirmPasswordInput').value = '';
    document.getElementById('changePasswordModal').classList.add('active');
}

function closeChangePasswordModal() {
    document.getElementById('changePasswordModal').classList.remove('active');
}

async function submitChangePassword() {
    const oldPass = document.getElementById('oldPasswordInput').value.trim();
    const newPass = document.getElementById('newPasswordInput').value.trim();
    const confirmPass = document.getElementById('confirmPasswordInput').value.trim();

    if (!oldPass || !newPass || !confirmPass) {
        alert('Vui lòng điền đầy đủ cả 3 ô mật khẩu!');
        return;
    }
    if (newPass.length < 4) {
        alert('Mật khẩu mới phải có ít nhất 4 ký tự!');
        return;
    }
    if (newPass !== confirmPass) {
        alert('Mật khẩu xác nhận không khớp!');
        return;
    }
    if (oldPass === newPass) {
        alert('Mật khẩu mới phải khác mật khẩu hiện tại!');
        return;
    }

    const btn = document.getElementById('btnSaveNewPassword');
    if (btn) btn.disabled = true;

    try {
        const res = await apiFetch('/api/users/change-password', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name: currentUser.name,
                oldPass,
                newPass
            })
        });
        const result = await res.json();
        if (!result.success) {
            alert('❌ ' + (result.message || 'Đổi mật khẩu thất bại!'));
            if (btn) btn.disabled = false;
            return;
        }

        alert('Đổi mật khẩu thành công! Vui lòng đăng nhập lại bằng mật khẩu mới.');
        closeChangePasswordModal();
        await handleLogout();
    } catch (e) {
        alert('Lỗi kết nối máy chủ khi đổi mật khẩu!');
        if (btn) btn.disabled = false;
    }
}
function renderMyProfileTab() {
    if (!currentUser) return;
    const users = JSON.parse(localStorage.getItem('carmel_full_users')) || {};
    const me = users[currentUser.name] || {};
    const prof = me.profile || {};
    const rate = getStaffHourlyRate(currentUser.name);

    document.getElementById('profileAvatarChar').textContent = currentUser.name.charAt(0).toUpperCase();
    document.getElementById('profileHeroName').textContent = currentUser.name;
    document.getElementById('profileHeroRole').textContent = currentUser.role === 'manager' ? 'Quản lý hệ thống' : 'Nhân viên Carmel Coffee';

    document.getElementById('profileReadName').textContent = currentUser.name;
    document.getElementById('profileReadHourlyRate').textContent = rate.toLocaleString('vi-VN') + ' đ/giờ';

    if (prof.startDate) {
        const p = prof.startDate.split('-');
        document.getElementById('profileReadStartDate').textContent = p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : prof.startDate;
    } else {
        document.getElementById('profileReadStartDate').textContent = 'Chưa cập nhật';
    }

    document.getElementById('profPhoneInput').value = prof.phone || '';
    document.getElementById('profBirthdayInput').value = prof.birthday || '';
    document.getElementById('profEmergencyInput').value = prof.emergencyContact || '';
    document.getElementById('profBankNameInput').value = prof.bankName || '';
    document.getElementById('profBankAccInput').value = prof.bankAccount || '';
    document.getElementById('profBankOwnerInput').value = prof.bankOwner || '';
}

async function saveMyPersonalProfile() {
    const payload = {
        targetName: currentUser.name,
        phone: document.getElementById('profPhoneInput').value.trim(),
        birthday: document.getElementById('profBirthdayInput').value,
        emergencyContact: document.getElementById('profEmergencyInput').value.trim(),
        bankName: document.getElementById('profBankNameInput').value.trim(),
        bankAccount: document.getElementById('profBankAccInput').value.trim(),
        bankOwner: document.getElementById('profBankOwnerInput').value.trim().toUpperCase()
    };

    try {
        const res = await apiFetch('/api/users/profile', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const result = await res.json();
        if (!result.success) {
            alert('❌ ' + (result.message || 'Lưu thông tin thất bại!'));
            return;
        }
        await syncDataFromServer();
        renderMyProfileTab();
        addAuditLog('Cập nhật hồ sơ cá nhân', 'Đã lưu thông tin & ngân hàng');
        alert('Đã lưu thông tin cá nhân thành công!');
    } catch (e) {
        alert('Lỗi kết nối máy chủ khi lưu hồ sơ!');
    }
}

let currentMgrProfileTarget = null;

function openManagerProfileModal(staffName) {
    if (currentUser.role !== 'manager') return;
    currentMgrProfileTarget = staffName;
    const users = JSON.parse(localStorage.getItem('carmel_full_users')) || {};
    const prof = (users[staffName] && users[staffName].profile) || {};

    document.getElementById('mgrProfName').textContent = staffName;
    document.getElementById('mgrProfPhone').textContent = prof.phone || 'Chưa cập nhật';
    if (prof.birthday) {
        const b = prof.birthday.split('-');
        document.getElementById('mgrProfBirthday').textContent = b.length === 3 ? `${b[2]}/${b[1]}/${b[0]}` : prof.birthday;
    } else {
        document.getElementById('mgrProfBirthday').textContent = 'Chưa cập nhật';
    }
    document.getElementById('mgrProfEmergency').textContent = prof.emergencyContact || 'Chưa cập nhật';
    document.getElementById('mgrProfBank').textContent = prof.bankName || 'Chưa cập nhật';
    document.getElementById('mgrProfBankAcc').textContent = prof.bankAccount || 'Chưa cập nhật';
    document.getElementById('mgrProfBankOwner').textContent = prof.bankOwner || 'Chưa cập nhật';
    document.getElementById('mgrProfStartDateInput').value = prof.startDate || '';

    document.getElementById('managerViewProfileModal').classList.add('active');
}

function closeManagerProfileModal() {
    document.getElementById('managerViewProfileModal').classList.remove('active');
    currentMgrProfileTarget = null;
}

function copyStaffBankAccount() {
    const stk = document.getElementById('mgrProfBankAcc').textContent;
    if (!stk || stk === 'Chưa cập nhật' || stk === '--') {
        alert('Nhân viên này chưa nhập số tài khoản!');
        return;
    }
    navigator.clipboard.writeText(stk).then(() => {
        alert(`Đã copy STK: ${stk}`);
    }).catch(() => {
        alert(`Số tài khoản: ${stk}`);
    });
}

async function saveManagerStaffStartDate() {
    if (!currentMgrProfileTarget || currentUser.role !== 'manager') return;
    const startDate = document.getElementById('mgrProfStartDateInput').value;
    try {
        const res = await apiFetch('/api/users/profile', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ targetName: currentMgrProfileTarget, startDate })
        });
        const result = await res.json();
        if (result.success) {
            await syncDataFromServer();
            alert(`Đã cập nhật ngày vào làm cho ${currentMgrProfileTarget}!`);
            closeManagerProfileModal();
        }
    } catch (e) {
        alert('Lỗi cập nhật ngày vào làm!');
    }
}
// =========================================================================
// CHỨC NĂNG QUẢN LÝ BÁN HÀNG: BẤM BILL (POS MINI)
// =========================================================================
const posMenuItems = [
    { id: 'cf1', name: 'Espresso Đen đá', category: 'Cà phê', takeawayPrice: 18000, dineInPrice: 32000 },
    { id: 'cf2', name: 'Espresso Sữa đá', category: 'Cà phê', takeawayPrice: 22000, dineInPrice: 37000 },
    { id: 'cf3', name: 'Espresso Bạc xỉu', category: 'Cà phê', takeawayPrice: 25000, dineInPrice: 42000 },
    { id: 'cf4', name: 'Cà phê muối Quy Nhơn', category: 'Cà phê', takeawayPrice: 25000, dineInPrice: 42000 },
    { id: 'cf5', name: 'Abrica Nhài Sữa', category: 'Cà phê', takeawayPrice: 30000, dineInPrice: 42000 },
    { id: 'cf6', name: 'Americano Núi Min Đen Đá', category: 'Cà phê', takeawayPrice: 30000, dineInPrice: 55000 },
    { id: 'cf7', name: 'Americano Núi Min Sữa Đá', category: 'Cà phê', takeawayPrice: 35000, dineInPrice: 60000 },
    { id: 'cf8', name: 'Kẹo bơ sữa cà phê', category: 'Cà phê', takeawayPrice: 27000, dineInPrice: 52000 },
    { id: 'cf9', name: 'Latte Núi Min', category: 'Cà phê', takeawayPrice: 35000, dineInPrice: 65000 },
    { id: 'cf10', name: 'Cầu Đất Đen đá', category: 'Cà phê', takeawayPrice: 25000, dineInPrice: 37000 },
    { id: 'cf11', name: 'Cầu Đất Sữa đá', category: 'Cà phê', takeawayPrice: 29000, dineInPrice: 42000 },
    { id: 'cf12', name: 'Cầu Đất nguyên kem', category: 'Cà phê', takeawayPrice: 25000, dineInPrice: 42000 },
    { id: 'cf13', name: 'Sữa tươi cà phê', category: 'Cà phê', takeawayPrice: 25000, dineInPrice: 42000 },
    { id: 'cf14', name: 'Black Honey Lemon', category: 'Cà phê', takeawayPrice: 30000, dineInPrice: 55000 },


    { id: 'tr1', name: 'Trà Đào', category: 'Trà trái cây', takeawayPrice: 25000, dineInPrice: 42000 },
    { id: 'tr2', name: 'Trà Vải', category: 'Trà trái cây', takeawayPrice: 25000, dineInPrice: 42000 },
    { id: 'tr3', name: 'Trà Nhài Dâu Tằm', category: 'Trà trái cây', takeawayPrice: 25000, dineInPrice: 42000 },
    { id: 'tr4', name: 'Trà Sơri', category: 'Trà trái cây', takeawayPrice: 30000, dineInPrice: 42000 },
    { id: 'tr5', name: 'Trà Nhài Macchiato', category: 'Trà trái cây', takeawayPrice: 25000, dineInPrice: 40000 },

    { id: 'mc1', name: 'Matcha Hoa Nhài', category: 'Matcha & Sữa', takeawayPrice: 25000, dineInPrice: 42000 },
    { id: 'mc2', name: 'Chocolate Sữa Tưoi', category: 'Matcha & Sữa', takeawayPrice: 25000, dineInPrice: 42000 },
    { id: 'mc3', name: 'Trà sữa gạo rang', category: 'Matcha & Sữa', takeawayPrice: 25000, dineInPrice: 45000 },
    { id: 'mc4', name: 'Trà sữa Ôlong', category: 'Matcha & Sữa', takeawayPrice: 25000, dineInPrice: 45000 },
    { id: 'mc5', name: 'Sữa bò  Trà Hoa Nhài', category: 'Matcha & Sữa', takeawayPrice: 25000, dineInPrice: 42000 },
    { id: 'mc6', name: 'Yogurt Đác Thơm', category: 'Matcha & Sữa', takeawayPrice: 25000, dineInPrice: 40000 },
    { id: 'mc7', name: 'Yogurt Dâu Tằm', category: 'Matcha & Sữa', takeawayPrice: 25000, dineInPrice: 40000 },

    { id: 'tp1', name: 'Trân châu trắng', category: 'Topping', takeawayPrice: 5000, dineInPrice: 5000 },
    { id: 'tp2', name: 'Đào miếng / Vải', category: 'Topping', takeawayPrice: 5000, dineInPrice: 5000 },
    { id: 'tp3', name: 'Dâu tằm', category: 'Topping', takeawayPrice: 5000, dineInPrice: 5000 },
    { id: 'tp4', name: 'Đác', category: 'Topping', takeawayPrice: 5000, dineInPrice: 5000 }
];

let posOrderType = 'Mang Đi';
let posSelectedCategory = 'Tất cả';
let posPaymentMethod = 'Tiền Mặt';
let posCart = [];

function removeVietnameseTones(str) {
    return String(str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
}

function initPosTab() {
    renderPosMenu();
    renderPosCart();
}

function setPosOrderType(type) {
    posOrderType = type;
    document.getElementById('btnPosTakeaway')?.classList.toggle('active', type === 'Mang Đi');
    document.getElementById('btnPosDineIn')?.classList.toggle('active', type === 'Ngồi Tại Quán');

    const badge = document.getElementById('posCartModeBadge');
    if (badge) {
        badge.textContent = type.toUpperCase();
        badge.className = 'pos-mode-badge ' + (type === 'Mang Đi' ? 'takeaway' : 'dinein');
    }
    renderPosMenu();
    renderPosCart();
}

function setPosCategory(cat, btnEl) {
    posSelectedCategory = cat;
    document.querySelectorAll('.pos-cat-btn').forEach(b => b.classList.remove('active'));
    if (btnEl) btnEl.classList.add('active');
    renderPosMenu();
}

function setPosPaymentMethod(method) {
    posPaymentMethod = method;
    document.getElementById('btnPayCash')?.classList.toggle('active', method === 'Tiền Mặt');
    document.getElementById('btnPayBank')?.classList.toggle('active', method === 'Chuyển Khoản');
}

function toggleMobilePosCart(open) {
    const panel = document.getElementById('posCartPanel');
    const backdrop = document.getElementById('posCartBackdrop');
    if (panel) panel.classList.toggle('mobile-drawer-open', open);
    if (backdrop) backdrop.classList.toggle('active', open);
}
function getItemPriceByMode(item) {
    return posOrderType === 'Mang Đi' ? item.takeawayPrice : item.dineInPrice;
}

function renderPosMenu() {
    const grid = document.getElementById('posMenuGrid');
    if (!grid) return;
    const kw = removeVietnameseTones(document.getElementById('posSearchInput')?.value || '');

    const filtered = posMenuItems.filter(item => {
        const matchCat = posSelectedCategory === 'Tất cả' || item.category === posSelectedCategory;
        const matchKw = !kw || removeVietnameseTones(item.name).includes(kw);
        return matchCat && matchKw;
    });

    if (filtered.length === 0) {
        grid.innerHTML = `<div style="grid-column: 1/-1; text-align: center; color: #94a3b8; padding: 24px;">Không tìm thấy món phù hợp.</div>`;
        return;
    }

    grid.innerHTML = filtered.map(item => {
        const price = getItemPriceByMode(item);
        const inCartQty = posCart.filter(c => c.id === item.id).reduce((sum, c) => sum + c.qty, 0);
        return `
       <div class="pos-item-card ${inCartQty > 0 ? 'has-qty' : ''}" onclick="addToPosCart('${item.id}')">
         ${inCartQty > 0 ? `<span class="pos-item-qty-badge">${inCartQty}</span>` : ''}
         <div class="pos-item-name">${escapeHtml(item.name)}</div>
         <div style="display: flex; justify-content: space-between; align-items: center;">
           <span class="pos-item-price">${price.toLocaleString('vi-VN')}đ</span>
           <span style="background: #fef3c7; color: #b45309; font-weight: 800; padding: 2px 7px; border-radius: 7px; font-size: 11.5px;">+1</span>
         </div>
       </div>
     `;
    }).join('');
}

function addToPosCart(itemId) {
    const existing = posCart.find(c => c.id === itemId && (!c.notes || c.notes.length === 0));
    if (existing) {
        existing.qty += 1;
    } else {
        posCart.push({ cartId: Date.now() + Math.random(), id: itemId, qty: 1, notes: [] });
    }
    renderPosCart();
}
let posCartSwipeStartX = 0;
let posCartSwipeStartY = 0;
let posCartSwipeCurrentX = 0;
let posCartSwipeActiveEl = null;
let posCartSwipeDirection = null;
let posCartOpenSwipeId = null;

function closeAllPosSwipes(exceptEl = null) {
    document.querySelectorAll('.pos-cart-row.swiped-open').forEach(el => {
        if (el !== exceptEl) {
            el.classList.remove('swiped-open');
            el.style.transform = '';
        }
    });
    if (!exceptEl) posCartOpenSwipeId = null;
}

function startPosCartSwipe(event, cartId, rowEl) {
    const point = event.touches ? event.touches[0] : event;
    posCartSwipeStartX = point.clientX;
    posCartSwipeStartY = point.clientY;
    posCartSwipeCurrentX = 0;
    posCartSwipeActiveEl = rowEl;
    posCartSwipeDirection = null;

    closeAllPosSwipes(rowEl);
    rowEl.style.transition = 'none';
}

function movePosCartSwipe(event, cartId) {
    if (!posCartSwipeActiveEl) return;
    const point = event.touches ? event.touches[0] : event;
    const deltaX = point.clientX - posCartSwipeStartX;
    const deltaY = point.clientY - posCartSwipeStartY;

    if (!posCartSwipeDirection) {
        if (Math.abs(deltaX) < 6 && Math.abs(deltaY) < 6) return;
        posCartSwipeDirection = Math.abs(deltaX) > Math.abs(deltaY) ? 'horizontal' : 'vertical';
    }

    if (posCartSwipeDirection === 'vertical') return;
    if (event.cancelable) event.preventDefault();

    const baseOffset = posCartOpenSwipeId === cartId ? -84 : 0;
    let nextX = baseOffset + deltaX;
    if (nextX > 0) nextX = nextX * 0.2;
    if (nextX < -105) nextX = -105 + (nextX + 105) * 0.25;

    posCartSwipeCurrentX = nextX;
    posCartSwipeActiveEl.style.transform = `translate3d(${nextX}px, 0, 0)`;
}

function endPosCartSwipe(event, cartId) {
    if (!posCartSwipeActiveEl) return;
    const rowEl = posCartSwipeActiveEl;
    posCartSwipeActiveEl = null;

    rowEl.style.transition = 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)';

    if (posCartSwipeDirection !== 'horizontal') {
        rowEl.style.transform = posCartOpenSwipeId === cartId ? 'translate3d(-84px, 0, 0)' : '';
        return;
    }

    if (posCartSwipeCurrentX <= -42) {
        rowEl.classList.add('swiped-open');
        rowEl.style.transform = 'translate3d(-84px, 0, 0)';
        posCartOpenSwipeId = cartId;
    } else {
        rowEl.classList.remove('swiped-open');
        rowEl.style.transform = '';
        if (posCartOpenSwipeId === cartId) posCartOpenSwipeId = null;
    }
}

function deletePosCartItem(cartId) {
    posCart = posCart.filter(item => item.cartId !== cartId);
    posCartOpenSwipeId = null;
    renderPosCart();
}

function updatePosCartQty(cartId, delta) {
    const idx = posCart.findIndex(c => c.cartId === cartId);
    if (idx === -1) return;
    posCart[idx].qty += delta;
    if (posCart[idx].qty <= 0) posCart.splice(idx, 1);
    renderPosCart();
}

// Lưu chú thích người order gõ (không vẽ lại bill để không mất con trỏ khi đang gõ)
function setPosItemNote(cartId, text) {
    const item = posCart.find(c => c.cartId === cartId);
    if (!item) return;
    const note = text.trim();
    item.notes = note ? [note] : [];
}

function clearPosCart() {
    posCart = [];
    renderPosCart();
}

function renderPosCart() {
    const listEl = document.getElementById('posCartItemsList');
    if (!listEl) return;

    let totalQty = 0;
    let totalAmount = 0;

    if (posCart.length === 0) {
        listEl.innerHTML = `<div style="text-align: center; color: #94a3b8; padding: 36px 12px; font-size: 13px;">Chạm vào món bên trái để thêm vào bill</div>`;
    } else {
        listEl.innerHTML = posCart.map(entry => {
            const menuObj = posMenuItems.find(m => m.id === entry.id);
            if (!menuObj) return '';
            const unitPrice = getItemPriceByMode(menuObj);
            const subTotal = unitPrice * entry.qty;
            totalQty += entry.qty;
            totalAmount += subTotal;


            return `
<div class="pos-cart-swipe">
  <button
    type="button"
    class="pos-cart-delete-btn"
    onclick="deletePosCartItem(${entry.cartId})"
    aria-label="Xóa món khỏi bill"
  >Xóa</button>

<div
    class="pos-cart-row ${posCartOpenSwipeId === entry.cartId ? 'swiped-open' : ''}"
    ontouchstart="startPosCartSwipe(event, ${entry.cartId}, this)"
    ontouchmove="movePosCartSwipe(event, ${entry.cartId})"
    ontouchend="endPosCartSwipe(event, ${entry.cartId})"
    ontouchcancel="endPosCartSwipe(event, ${entry.cartId})"
  >    <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">
      <strong style="font-size: 13.5px; color: #0f172a;">${escapeHtml(menuObj.name)}</strong>
      <strong style="font-size: 13.5px; color: #16a34a;">${subTotal.toLocaleString('vi-VN')}đ</strong>
    </div>

    <div style="display: flex; justify-content: space-between; align-items: center;">
      <div class="pos-qty-controls">
        <button type="button" class="pos-qty-btn" onclick="updatePosCartQty(${entry.cartId}, -1)">-</button>
        <strong style="font-size: 13px; min-width: 18px; text-align: center;">${entry.qty}</strong>
        <button type="button" class="pos-qty-btn" onclick="updatePosCartQty(${entry.cartId}, 1)">+</button>
      </div>
      <span style="font-size: 11.5px; color: #64748b;">${unitPrice.toLocaleString('vi-VN')}đ/ly</span>
    </div>

    <input
      type="text"
      class="pos-note-input"
      placeholder="Ghi chú món (vd: ít đá, ít ngọt...)"
      aria-label="Ghi chú cho ${escapeHtml(menuObj.name)}"
      maxlength="100"
      enterkeyhint="done"
      value="${escapeHtml(entry.notes.join(', '))}"
      oninput="setPosItemNote(${entry.cartId}, this.value)"
      onkeydown="if (event.key === 'Enter') this.blur()"
      ontouchstart="event.stopPropagation()"
      ontouchmove="event.stopPropagation()"
      ontouchend="event.stopPropagation()"
      style="width: 100%; box-sizing: border-box; height: 38px; padding: 0 10px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 16px; background: #fff; color: #0f172a; -webkit-user-select: text; user-select: text;"
    >
  </div>
</div>          `;
        }).join('');
    }

    document.getElementById('posTotalQty').textContent = totalQty;
    document.getElementById('posTotalAmount').textContent = totalAmount.toLocaleString('vi-VN') + ' đ';
    document.getElementById('posMobileQty').textContent = totalQty;
    document.getElementById('posMobileType').textContent = posOrderType;
    document.getElementById('posMobileTotal').textContent = totalAmount.toLocaleString('vi-VN') + ' đ';
    renderPosMenu();
}

let pendingQrOrderRecord = null;

function getPosQrConfig() {
    return JSON.parse(localStorage.getItem('carmel_pos_qr_config')) || {
        bankId: '',
        accountNo: '',
        accountName: 'CARMEL COFFEE'
    };
}

function openPosQrSettingsModal() {
    if (!currentUser || currentUser.role !== 'manager') return;
    const cfg = getPosQrConfig();
    document.getElementById('posQrBankSelect').value = cfg.bankId || 'MB';
    document.getElementById('posQrAccNumberInput').value = cfg.accountNo || '';
    document.getElementById('posQrAccNameInput').value = cfg.accountName || '';
    document.getElementById('posQrSettingsModal').classList.add('active');
}

function closePosQrSettingsModal() {
    document.getElementById('posQrSettingsModal').classList.remove('active');
}

function savePosQrSettings() {
    if (!currentUser || currentUser.role !== 'manager') return;
    const bankId = document.getElementById('posQrBankSelect').value;
    const accountNo = document.getElementById('posQrAccNumberInput').value.trim();
    const accountName = document.getElementById('posQrAccNameInput').value.trim().toUpperCase();

    if (!accountNo) {
        alert('Vui lòng nhập số tài khoản nhận tiền!');
        return;
    }

    const cfg = { bankId, accountNo, accountName: accountName || 'CARMEL COFFEE' };
    localStorage.setItem('carmel_pos_qr_config', JSON.stringify(cfg));
    if (typeof pushDataToServer === 'function') {
        pushDataToServer({ carmel_pos_qr_config: cfg });
    }
    if (typeof addAuditLog === 'function') {
        addAuditLog('Cập nhật QR bán hàng', `${bankId} - ${accountNo}`);
    }
    closePosQrSettingsModal();
    alert('Đã lưu thông tin tài khoản VietQR thành công!');
}

async function finalizeSavePosOrder(orderRecord) {
    // 1. Lưu tạm vào localStorage ngay để phản hồi tức thì
    const localOrders = JSON.parse(localStorage.getItem('carmel_pos_orders')) || [];
    localOrders.push(orderRecord);
    localStorage.setItem('carmel_pos_orders', JSON.stringify(localOrders));

    clearPosCart();
    toggleMobilePosCart(false);

    // 2. Gửi riêng đơn này lên server để nối vào danh sách chung (không ghi đè đơn máy khác)
    isSavingData = true;
    try {
        const res = await apiFetch('/api/pos/orders', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ order: orderRecord })
        });
        const result = await res.json().catch(() => ({}));
        if (res.ok && result.success && Array.isArray(result.orders)) {
            localStorage.setItem('carmel_pos_orders', JSON.stringify(result.orders));
        }
    } catch (e) {
        console.warn('Lỗi đồng bộ đơn hàng lên server:', e);
    } finally {
        isSavingData = false;
    }

    alert(`Đã chốt bill ${orderRecord.totalAmount.toLocaleString('vi-VN')}đ (${orderRecord.paymentMethod})!`);
}
function checkoutPosOrder() {
    if (posCart.length === 0) {
        alert('Bill đang trống, vui lòng chọn món trước khi chốt!');
        return;
    }

    let totalAmount = 0;
    const itemsSnapshot = posCart.map(entry => {
        const menuObj = posMenuItems.find(m => m.id === entry.id);
        const unitPrice = getItemPriceByMode(menuObj);
        const subTotal = unitPrice * entry.qty;
        totalAmount += subTotal;
        return {
            name: menuObj.name,
            qty: entry.qty,
            unitPrice,
            subTotal,
            notes: entry.notes
        };
    });

    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const orderRecord = {
        id: Date.now(),
        date: getLocalDateString(now),
        time: timeStr,
        staff: currentUser ? currentUser.name : 'Nhân viên',
        orderType: posOrderType,
        paymentMethod: posPaymentMethod,
        kitchenStatus: 'pending',
        totalAmount,
        items: itemsSnapshot
    };

    if (posPaymentMethod !== 'Chuyển Khoản') {
        finalizeSavePosOrder(orderRecord);
        return;
    }

    const cfg = getPosQrConfig();
    if (!cfg.bankId || !cfg.accountNo) {
        alert('Quản lý chưa cài đặt số tài khoản nhận VietQR! Vui lòng bấm nút "Cài Đặt QR" để thiết lập trước.');
        return;
    }

    pendingQrOrderRecord = orderRecord;
    const shortType = posOrderType === 'Mang Đi' ? 'MD' : 'TQ';
    const addInfo = `CARMEL ${timeStr.replace(':', '')} ${shortType}`;
    const qrUrl = `https://img.vietqr.io/image/${encodeURIComponent(cfg.bankId)}-${encodeURIComponent(cfg.accountNo)}-compact2.png?amount=${totalAmount}&addInfo=${encodeURIComponent(addInfo)}&accountName=${encodeURIComponent(cfg.accountName)}`;

    document.getElementById('posQrAmountText').textContent = totalAmount.toLocaleString('vi-VN') + ' đ';
    document.getElementById('posQrImage').src = qrUrl;
    document.getElementById('posQrBankInfoText').textContent = `${cfg.bankId} • ${cfg.accountNo} (${cfg.accountName})`;
    document.getElementById('posQrMemoText').textContent = `Nội dung: ${addInfo}`;

    toggleMobilePosCart(false);
    document.getElementById('posQrPaymentModal').classList.add('active');
}

function closePosQrPaymentModal() {
    document.getElementById('posQrPaymentModal').classList.remove('active');
    pendingQrOrderRecord = null;
}

function confirmQrPaymentAndSave() {
    if (!pendingQrOrderRecord) return;
    const record = { ...pendingQrOrderRecord, paymentMethod: 'Chuyển Khoản' };
    closePosQrPaymentModal();
    finalizeSavePosOrder(record);
}

function switchQrToCashAndSave() {
    if (!pendingQrOrderRecord) return;
    const record = { ...pendingQrOrderRecord, paymentMethod: 'Tiền Mặt' };
    closePosQrPaymentModal();
    finalizeSavePosOrder(record);
}
function openPosShiftReportModal() {
    const orders = JSON.parse(localStorage.getItem('carmel_pos_orders')) || [];
    let totalRev = 0, cashRev = 0, bankRev = 0, takeawayRev = 0, dineInRev = 0, totalCups = 0;
    const itemStats = {};

    orders.forEach(ord => {
        totalRev += ord.totalAmount;
        if (ord.paymentMethod === 'Tiền Mặt') cashRev += ord.totalAmount;
        else bankRev += ord.totalAmount;

        if (ord.orderType === 'Mang Đi') takeawayRev += ord.totalAmount;
        else dineInRev += ord.totalAmount;

        (ord.items || []).forEach(it => {
            totalCups += it.qty;
            if (!itemStats[it.name]) itemStats[it.name] = { qty: 0, revenue: 0 };
            itemStats[it.name].qty += it.qty;
            itemStats[it.name].revenue += it.subTotal;
        });
    });

    document.getElementById('posReportSummaryCards').innerHTML = `
        <div style="background: #f0fdf4; border: 1px solid #bbf7d0; padding: 10px 12px; border-radius: 10px;">
          <div style="font-size: 11.5px; color: #15803d; font-weight: 700;">TỔNG DOANH THU CA</div>
          <div style="font-size: 18px; font-weight: 800; color: #16a34a; margin-top: 2px;">${totalRev.toLocaleString('vi-VN')} đ</div>
          <div style="font-size: 11.5px; color: #475569;">${orders.length} bill • ${totalCups} ly</div>
        </div>
        <div style="background: #f8fafc; border: 1px solid #cbd5e1; padding: 10px 12px; border-radius: 10px; font-size: 12.5px;">
          <div>Tiền mặt: <strong style="color: #16a34a;">${cashRev.toLocaleString('vi-VN')} đ</strong></div>
          <div>Chuyển khoản: <strong style="color: #0284c7;">${bankRev.toLocaleString('vi-VN')} đ</strong></div>
          <div style="margin-top: 3px; color: #64748b;">Mang đi: ${takeawayRev.toLocaleString('vi-VN')}đ | Tại quán: ${dineInRev.toLocaleString('vi-VN')}đ</div>
        </div>
      `;

    const tbody = document.getElementById('posReportItemsBody');
    const sortedItems = Object.keys(itemStats).sort((a, b) => itemStats[b].qty - itemStats[a].qty);
    if (sortedItems.length === 0) {
        tbody.innerHTML = `<tr><td colspan="3" style="text-align: center; color: #94a3b8; padding: 16px;">Chưa có đơn nào trong ca này.</td></tr>`;
    } else {
        tbody.innerHTML = sortedItems.map(name => `
          <tr>
            <td><strong>${escapeHtml(name)}</strong></td>
            <td style="text-align: center;"><span class="badge-unit">${itemStats[name].qty} ly</span></td>
            <td style="text-align: right; font-weight: 700; color: #0f172a;">${itemStats[name].revenue.toLocaleString('vi-VN')} đ</td>
          </tr>
        `).join('');
    }

    const pushBtn = document.getElementById('btnPushPosToRevenue');
    if (pushBtn) pushBtn.style.display = (currentUser && currentUser.role === 'manager') ? 'inline-block' : 'none';

    document.getElementById('posShiftReportModal').classList.add('active');
}

function closePosShiftReportModal() {
    document.getElementById('posShiftReportModal').classList.remove('active');
}

async function pushPosReportToDailyRevenue() {
    if (!currentUser || currentUser.role !== 'manager') return;
    const orders = JSON.parse(localStorage.getItem('carmel_pos_orders')) || [];
    if (orders.length === 0) return alert('Chưa có dữ liệu đơn hàng để đẩy!');

    let cashAdd = 0, bankAdd = 0;
    orders.forEach(o => {
        if (o.paymentMethod === 'Tiền Mặt') cashAdd += o.totalAmount;
        else bankAdd += o.totalAmount;
    });

    const todayStr = getLocalDateString();
    let revenueData = JSON.parse(localStorage.getItem('carmel_revenue_records')) || {};
    const currentDay = revenueData[todayStr] || { cash: 0, bank: 0, total: 0 };
    const updated = {
        cash: (currentDay.cash || 0) + cashAdd,
        bank: (currentDay.bank || 0) + bankAdd,
        total: (currentDay.total || 0) + cashAdd + bankAdd
    };
    revenueData[todayStr] = updated;
    localStorage.setItem('carmel_revenue_records', JSON.stringify(revenueData));

    await apiFetch('/api/revenue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: todayStr, record: updated, actor: currentUser.name })
    });

    alert(`Đã cộng dồn ${cashAdd.toLocaleString('vi-VN')}đ tiền mặt và ${bankAdd.toLocaleString('vi-VN')}đ chuyển khoản vào Doanh Thu hôm nay!`);
    renderRevenueTable();
}

async function resetCurrentPosSession() {
    if (!confirm('Xác nhận đã chốt sổ ca này và làm trống danh sách đơn để bắt đầu ca mới?')) return;
    isSavingData = true;
    try {
        localStorage.setItem('carmel_pos_orders', JSON.stringify([]));
        await apiFetch('/api/pos/orders/reset', { method: 'POST' });
        openPosShiftReportModal();
    } finally {
        isSavingData = false;
    }
}
let kitchenFilterMode = 'pending';
let seenKitchenOrderIds = new Set();
let kitchenPollInterval = null;

function togglePosSubmenu() {
    const sub = document.getElementById('posSubmenu');
    if (sub) sub.style.display = sub.style.display === 'none' ? 'block' : 'none';
}

function initKitchenReceiveTab() {
    const orders = JSON.parse(localStorage.getItem('carmel_pos_orders')) || [];
    orders.forEach(o => seenKitchenOrderIds.add(o.id));
    renderKitchenOrders();
    refreshKitchenOrders(false);

    if (kitchenPollInterval) clearInterval(kitchenPollInterval);
    kitchenPollInterval = setInterval(() => {
        const sec = document.getElementById('tab-pos-receive');
        if (!sec || sec.style.display === 'none') return;
        if (document.hidden) return;
        refreshKitchenOrders(false);
    }, 1500);
}
function setKitchenFilter(mode) {
    kitchenFilterMode = mode;
    document.getElementById('btnKitchenPending')?.classList.toggle('active', mode === 'pending');
    document.getElementById('btnKitchenDone')?.classList.toggle('active', mode === 'done');
    document.getElementById('btnKitchenAll')?.classList.toggle('active', mode === 'all');
    renderKitchenOrders();
}

let isLoadingKitchenOrders = false;
async function refreshKitchenOrders(showToast = false) {
    // Không gửi chồng yêu cầu khi mạng chậm, và không tải khi đang lưu
    if (isLoadingKitchenOrders || isSavingData) return;
    isLoadingKitchenOrders = true;
    const before = localStorage.getItem('carmel_pos_orders');
    try {
        // Chỉ tải danh sách đơn cho nhẹ; server cũ chưa có API này thì dùng /api/data
        let res = await apiFetch('/api/pos/orders');
        if (res.status === 404) res = await apiFetch('/api/data');
        if (!res.ok) return;
        const data = await res.json();
        if (!Array.isArray(data.carmel_pos_orders)) return;

        // Dữ liệu trên máy vừa đổi trong lúc đang tải: bỏ kết quả cũ, lần sau lấy lại
        if (localStorage.getItem('carmel_pos_orders') !== before) return;

        const prevOrders = JSON.parse(before) || [];
        const prevIds = new Set(prevOrders.map(o => o.id));
        const newlyArrivedIds = data.carmel_pos_orders
            .filter(o => !prevIds.has(o.id) && (o.kitchenStatus || 'pending') === 'pending')
            .map(o => o.id);

        localStorage.setItem('carmel_pos_orders', JSON.stringify(data.carmel_pos_orders));
        // Chỉ vẽ lại khi có thay đổi để nút không bị giật lúc đang bấm
        if (JSON.stringify(data.carmel_pos_orders) !== before) renderKitchenOrders(new Set(newlyArrivedIds));

        const statusEl = document.getElementById('kitchenSyncStatus');
        if (statusEl) {
            const now = new Date();
            statusEl.textContent = `Cập nhật ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
        }
        if (showToast) alert('Đã cập nhật danh sách đơn mới nhất!');
    } catch (e) {
        console.warn('Lỗi tải đơn nhận về:', e);
    } finally {
        isLoadingKitchenOrders = false;
    }
}

function renderKitchenOrders(newlyArrivedSet = new Set()) {
    const grid = document.getElementById('kitchenOrdersGrid');
    if (!grid) return;

    const allOrders = JSON.parse(localStorage.getItem('carmel_pos_orders')) || [];
    const pendingCount = allOrders.filter(o => (o.kitchenStatus || 'pending') === 'pending').length;
    const doneCount = allOrders.filter(o => o.kitchenStatus === 'done').length;

    const pBadge = document.getElementById('kitchenPendingCount');
    const dBadge = document.getElementById('kitchenDoneCount');
    if (pBadge) pBadge.textContent = pendingCount;
    if (dBadge) dBadge.textContent = doneCount;

    const filtered = allOrders
        .filter(o => {
            const st = o.kitchenStatus || 'pending';
            if (kitchenFilterMode === 'all') return true;
            return st === kitchenFilterMode;
        })
        .slice()
        .reverse();

    if (filtered.length === 0) {
        grid.innerHTML = `<div style="grid-column: 1/-1; background: #fff; border: 1.5px dashed #cbd5e1; border-radius: 14px; padding: 32px; text-align: center; color: #94a3b8;">Hiện chưa có đơn nào trong mục này.</div>`;
        return;
    }

    grid.innerHTML = filtered.map((ord) => {
        const originalIndex = allOrders.findIndex(item => item.id === ord.id);
        const orderNum = originalIndex >= 0 ? originalIndex + 1 : 1;
        const isDone = ord.kitchenStatus === 'done';
        const isFlash = newlyArrivedSet.has(ord.id);
        const itemsHtml = (ord.items || []).map(it => {
            const noteText = Array.isArray(it.notes) && it.notes.length > 0 ? it.notes.join(', ') : '';
            return `
        <div class="kitchen-item-row">
          <div>
            <div style="font-size: 14px; font-weight: 700; color: #0f172a;">${escapeHtml(it.name)}</div>
            ${noteText ? `<div style="font-size: 12px; font-weight: 600; color: #b45309; margin-top: 2px;">Ghi chú: ${escapeHtml(noteText)}</div>` : ''}
          </div>
          <span style="background: #f1f5f9; color: #0f172a; font-weight: 800; padding: 3px 9px; border-radius: 8px; font-size: 13px; white-space: nowrap;">x${it.qty}</span>
        </div>
      `;
        }).join('');

        return `
      <div class="kitchen-order-card ${isDone ? 'is-done' : ''} ${isFlash ? 'is-new-flash' : ''}">
        <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">
          <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
            <span style="background: #241811; color: #fde68a; font-size: 12px; font-weight: 800; padding: 2px 8px; border-radius: 8px;">#${orderNum}</span>
            <strong style="font-size: 15px; color: #0f172a;">${escapeHtml(ord.time || '--:--')}</strong>
            <span style="font-size: 11.5px; font-weight: 700; padding: 2px 8px; border-radius: 10px; background: ${ord.orderType === 'Mang Đi' ? '#fef3c7' : '#dcfce7'}; color: ${ord.orderType === 'Mang Đi' ? '#b45309' : '#15803d'};">
              ${escapeHtml(ord.orderType || 'Mang Đi')}
            </span>
          </div>
          <span style="font-size: 11.5px; font-weight: 700; color: ${isDone ? '#15803d' : '#d97706'};">
            ${isDone ? `Đã xong (${escapeHtml(ord.doneAt || '')})` : 'Chờ pha'}
          </span>
        </div>

        <div style="font-size: 12px; color: #64748b;">
          Order: <strong>${escapeHtml(ord.staff || '--')}</strong>
        </div>

        <div style="background: #f8fafc; border-radius: 10px; padding: 8px 10px;">
          ${itemsHtml}
        </div>

        <button
          type="button"
          class="btn-action ${isDone ? 'btn-reset' : 'btn-success'}"
          style="width: 100%; height: 38px; font-size: 13px;"
          onclick="toggleKitchenOrderStatus(${ord.id}, '${isDone ? 'pending' : 'done'}')"
        >
          ${isDone ? 'Chuyển Lại Chờ Pha' : 'Xong Đơn'}
        </button>
      </div>
    `;
    }).join('');
}
async function toggleKitchenOrderStatus(orderId, nextStatus) {
    isSavingData = true;
    try {
        const res = await apiFetch(`/api/pos/orders/${orderId}/kitchen-status`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: nextStatus })
        });
        const result = await res.json().catch(() => ({}));
        if (!res.ok || !result.success) {
            alert(result.message || `Không thể cập nhật trạng thái đơn (lỗi ${res.status})`);
            return;
        }
        if (Array.isArray(result.orders)) {
            localStorage.setItem('carmel_pos_orders', JSON.stringify(result.orders));
        }
        renderKitchenOrders();
    } catch (err) {
        alert('Lỗi kết nối máy chủ khi cập nhật trạng thái đơn!');
    } finally {
        isSavingData = false;
    }
}
async function deleteOldDayKitchenOrders() {
    const todayStr = getLocalDateString();
    const allOrders = JSON.parse(localStorage.getItem('carmel_pos_orders')) || [];
    const oldOrders = allOrders.filter(o => o.date && o.date !== todayStr);

    if (oldOrders.length === 0) {
        alert('Không có đơn nào của ngày cũ để xóa!');
        return;
    }

    if (!confirm(`Xóa ${oldOrders.length} đơn của ngày cũ để bắt đầu ngày mới?`)) return;

    isSavingData = true;
    try {
        let latestOrders = allOrders;
        for (const ord of oldOrders) {
            const res = await apiFetch(`/api/pos/orders/${ord.id}`, { method: 'DELETE' });
            const result = await res.json().catch(() => ({}));
            if (res.ok && result.success && Array.isArray(result.orders)) {
                latestOrders = result.orders;
            } else {
                latestOrders = latestOrders.filter(o => o.id !== ord.id);
            }
        }
        localStorage.setItem('carmel_pos_orders', JSON.stringify(latestOrders));
        renderKitchenOrders();
        alert('Đã xoá!');
    } catch (err) {
        alert('Lỗi kết nối máy chủ khi xóa đơn ngày cũ!');
    } finally {
        isSavingData = false;
    }
}
// =========================================================================
// =========================================================================
// ĐIỂM DANH ĐỊNH VỊ NGẦM - GIAO DIỆN THẺ NHÂN VIÊN & LỊCH SỬ QUẢN LÝ
// =========================================================================
let cachedShopGps = { lat: 10.805262, lng: 106.623887, radius: 100 };
let cachedAttendanceLogs = [];
let checkinClockInterval = null;

function calculateDistanceMeters(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const toRad = deg => deg * Math.PI / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
        Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function getTodayShiftLabelForStaff(staffName) {
    const dayMap = ['cn', 't2', 't3', 't4', 't5', 't6', 't7'];
    const todayKey = dayMap[new Date().getDay()];
    const rostersByWeek = JSON.parse(localStorage.getItem('carmel_rosters_by_week')) || {};
    const thisWeekKey = getWeekKey(0);
    const roster = rostersByWeek[thisWeekKey] || JSON.parse(localStorage.getItem('carmel_master_roster')) || {};
    const shift = roster[staffName] && roster[staffName][todayKey];
    return (shift && shift !== 'Off') ? shift : 'Không có ca (Off)';
}

function startCheckinLiveClock() {
    if (checkinClockInterval) clearInterval(checkinClockInterval);
    const updateClock = () => {
        const now = new Date();
        const dStr = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
        const tStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
        const dateEl = document.getElementById('chkTodayDate');
        const timeEl = document.getElementById('chkLiveClock');
        if (dateEl) dateEl.textContent = dStr;
        if (timeEl) timeEl.textContent = tStr;
    };
    updateClock();
    checkinClockInterval = setInterval(updateClock, 1000);
}

async function initCheckinMapTab() {
    const isManager = currentUser && currentUser.role === 'manager';
    const empView = document.getElementById('employeeCheckinView');
    const mgrView = document.getElementById('managerCheckinView');

    if (empView) empView.style.display = isManager ? 'none' : 'block';
    if (mgrView) mgrView.style.display = isManager ? 'block' : 'none';

    try {
        const res = await apiFetch('/api/attendance/today?all=1');
        const data = await res.json();
        if (res.ok && data.success) {
            cachedShopGps = data.shopConfig || cachedShopGps;
            cachedAttendanceLogs = data.logs || [];
        }
    } catch (e) { }

    if (isManager) {
        const dateFilter = document.getElementById('filterCheckinDate');
        if (dateFilter && !dateFilter.value) dateFilter.value = getLocalDateString();
        loadCheckinHistoryByDate();
    } else {
        document.getElementById('chkStaffName').textContent = currentUser.name;
        document.getElementById('chkTodayShift').textContent = getTodayShiftLabelForStaff(currentUser.name);
        startCheckinLiveClock();
        checkSilentGpsStatus();
    }
}

function checkSilentGpsStatus() {
    const statusEl = document.getElementById('gpsStatusText');
    if (!statusEl) return;

    if (!navigator.geolocation) {
        statusEl.textContent = 'Thiết bị không hỗ trợ định vị!';
        statusEl.style.color = '#dc2626';
        return;
    }

    statusEl.textContent = 'Đang kiểm tra vị trí tại quán...';
    statusEl.style.color = '#d97706';

    navigator.geolocation.getCurrentPosition(pos => {
        const dist = calculateDistanceMeters(pos.coords.latitude, pos.coords.longitude, cachedShopGps.lat, cachedShopGps.lng);
        if (dist <= cachedShopGps.radius) {
            statusEl.textContent = '';
            statusEl.style.color = '#16a34a';
        } else {
            statusEl.textContent = 'Vui lòng di chuyển đến quán Carmel Coffee để điểm danh!';
            statusEl.style.color = '#dc2626';
        }
    }, () => {
        statusEl.textContent = 'Vui lòng bật Vị trí (Location) trên điện thoại để điểm danh!';
        statusEl.style.color = '#dc2626';
    }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 });
}

function submitSingleAttendance() {
    if (!navigator.geolocation) return alert('Thiết bị không hỗ trợ định vị!');

    const btn = document.getElementById('btnSingleAttendance');
    const statusEl = document.getElementById('gpsStatusText');
    if (btn) {
        btn.disabled = true;
        btn.textContent = 'Đang xác thực vị trí...';
    }
    statusEl.textContent = 'Đang kiểm tra vị trí tại quán...';
    statusEl.style.color = '#d97706';

    navigator.geolocation.getCurrentPosition(async (pos) => {
        try {
            const res = await apiFetch('/api/attendance/checkin', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    lat: pos.coords.latitude,
                    lng: pos.coords.longitude,
                    accuracy: pos.coords.accuracy
                })
            });
            const result = await res.json();
            if (!res.ok || !result.success) {
                statusEl.textContent = result.message || 'Điểm danh không thành công';
                statusEl.style.color = '#dc2626';
                alert(result.message || 'Điểm danh không thành công!');
            } else {
                cachedAttendanceLogs.unshift(result.record);
                const typeLabel = result.record.type === 'CHECK_IN' ? 'Vào ca' : 'Tan ca';
                statusEl.textContent = `Điểm danh thành công lúc ${result.record.time}`;
                statusEl.style.color = '#16a34a';
                alert(`Điểm danh thành công lúc ${result.record.time})!`);
            }
        } catch (e) {
            statusEl.textContent = 'Lỗi kết nối máy chủ!';
            statusEl.style.color = '#dc2626';
            alert('Lỗi kết nối máy chủ!');
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.textContent = 'Điểm Danh';
            }
        }
    }, () => {
        statusEl.textContent = 'Vui lòng bật Vị trí (Location) để điểm danh!';
        statusEl.style.color = '#dc2626';
        if (btn) {
            btn.disabled = false;
            btn.textContent = 'Điểm Danh';
        }
    }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 });
}

function loadCheckinHistoryByDate() {
    const dateVal = document.getElementById('filterCheckinDate')?.value;
    const filtered = dateVal
        ? cachedAttendanceLogs.filter(item => item.date === dateVal)
        : cachedAttendanceLogs;
    renderCheckinHistoryTable(filtered);
}

function loadAllCheckinHistory() {
    const dateInput = document.getElementById('filterCheckinDate');
    if (dateInput) dateInput.value = '';
    renderCheckinHistoryTable(cachedAttendanceLogs);
}

async function deleteCheckinLog(logId) {
    if (!confirm('Xóa lượt điểm danh này?')) return;
    try {
        const res = await apiFetch(`/api/attendance/${logId}`, { method: 'DELETE' });
        if (res.ok) {
            cachedAttendanceLogs = cachedAttendanceLogs.filter(item => item.id !== logId);
            loadCheckinHistoryByDate();
        } else {
            alert('Không thể xóa lượt điểm danh!');
        }
    } catch (e) {
        alert('Lỗi kết nối máy chủ!');
    }
}

function renderCheckinHistoryTable(list = cachedAttendanceLogs) {
    const tbody = document.getElementById('checkinHistoryBody');
    if (!tbody) return;

    if (!list || list.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: #94a3b8; padding: 20px;">Chưa có dữ liệu điểm danh nào.</td></tr>`;
        return;
    }

    tbody.innerHTML = list.map((item, idx) => {
        const p = (item.date || '').split('-');
        const displayDate = p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : item.date;
        return `
      <tr>
        <td style="text-align: center;"><strong>${idx + 1}</strong></td>
        <td><strong>${escapeHtml(item.staff)}</strong></td>
        <td style="text-align: center;">${escapeHtml(displayDate)}</td>
        <td style="text-align: center;">
          <span style="padding: 4px 10px; border-radius: 8px; font-size: 12px; font-weight: 700; background: ${item.type === 'CHECK_IN' ? '#dcfce7' : '#ffedd5'}; color: ${item.type === 'CHECK_IN' ? '#15803d' : '#c2410c'};">
            ${item.type === 'CHECK_IN' ? 'Vào ca' : 'Tan ca'}
          </span>
        </td>
        <td style="text-align: center; font-weight: 700; color: #0f172a;">${escapeHtml(item.time)}</td>
        <td style="text-align: center;">
          <button type="button" class="btn-action btn-reset" style="padding: 3px 8px; font-size: 11px; background: #dc2626;" onclick="deleteCheckinLog(${item.id})">Xóa</button>
        </td>
      </tr>
    `;
    }).join('');
}
async function checkSilentGpsStatus() {
    const statusEl = document.getElementById('gpsStatusText');
    const guideBox = document.getElementById('gpsPermissionGuideBox');
    if (!statusEl) return;

    if (!navigator.geolocation) {
        statusEl.textContent = 'Thiết bị không hỗ trợ định vị!';
        statusEl.style.color = '#dc2626';
        return;
    }

    // Kiểm tra trước trạng thái quyền của trình duyệt (nếu hỗ trợ Permissions API)
    if (navigator.permissions && navigator.permissions.query) {
        try {
            const perm = await navigator.permissions.query({ name: 'geolocation' });
            if (perm.state === 'denied') {
                statusEl.textContent = 'Trình duyệt đang chặn quyền Vị trí — Chưa thể điểm danh!';
                statusEl.style.color = '#dc2626';
                if (guideBox) guideBox.style.display = 'block';
                return;
            }
            // Tự động cập nhật ngay khi nhân viên vừa bật lại quyền ở Cài đặt
            perm.onchange = () => checkSilentGpsStatus();
        } catch (e) { }
    }

    statusEl.textContent = 'Đang kiểm tra vị trí tại quán...';
    statusEl.style.color = '#d97706';

    navigator.geolocation.getCurrentPosition(pos => {
        if (guideBox) guideBox.style.display = 'none';
        const dist = calculateDistanceMeters(pos.coords.latitude, pos.coords.longitude, cachedShopGps.lat, cachedShopGps.lng);
        if (dist <= cachedShopGps.radius) {
            statusEl.textContent = '';
            statusEl.style.color = '#16a34a';
        } else {
            statusEl.textContent = 'Vui lòng di chuyển đến quán Carmel Coffee để điểm danh!';
            statusEl.style.color = '#dc2626';
        }
    }, (err) => {
        if (err && err.code === 1) {
            statusEl.textContent = 'Bạn đã từ chối quyền Vị trí. Bấm nút bên dưới để mở lại!';
            if (guideBox) guideBox.style.display = 'block';
        } else {
            statusEl.textContent = 'Không bắt được sóng GPS. Hãy bật Vị trí (Location) và Wi-Fi!';
            if (guideBox) guideBox.style.display = 'block';
        }
        statusEl.style.color = '#dc2626';
    }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 });
}

function requestGpsPermissionGuide() {
    // Thử kích hoạt lại popup xin quyền của trình duyệt trước
    navigator.geolocation.getCurrentPosition(
        () => {
            checkSilentGpsStatus();
            alert('Đã bật định vị thành công! Bạn có thể bấm Điểm Danh ngay.');
        },
        (err) => {
            if (err && err.code === 1) {
                const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
                if (isIOS) {
                    alert(
                        'CÁCH BẬT ĐỊNH VỊ TRÊN IPHONE:\n\n' +
                        '• Cách 1 (Nhanh ngay trên Safari): Chạm vào biểu tượng "AA" hoặc ổ khóa bên trái thanh địa chỉ web ➔ Cài đặt trang web ➔ Vị trí ➔ Chọn "Cho phép".\n\n' +
                        '• Cách 2 (Nếu đã lưu ra Màn hình chính): Mở Cài đặt iPhone ➔ Quyền riêng tư & Bảo mật ➔ Dịch vụ định vị ➔ Trang web Safari ➔ Chọn "Khi dùng ứng dụng".\n\n' +
                        'Sau khi bật xong, quay lại đây và bấm "Điểm Danh"!'
                    );
                } else {
                    alert(
                        'CÁCH BẬT ĐỊNH VỊ TRÊN ANDROID (CHROME):\n\n' +
                        '1. Chạm vào biểu tượng ổ khóa (hoặc nút cài đặt) bên trái thanh địa chỉ web.\n' +
                        '2. Chọn "Quyền" (Permissions) ➔ Bật mục "Vị trí" (Location).\n' +
                        '3. Bấm tải lại trang và nhấn "Điểm Danh"!'
                    );
                }
            } else {
                alert('Hãy kéo thanh điều khiển của điện thoại xuống và bật nút Vị trí (GPS) + Wi-Fi rồi bấm thử lại!');
            }
        },
        { enableHighAccuracy: true, timeout: 8000 }
    );
}
// Chạy chuyển tab NGAY LẬP TỨC trước khi chờ tải xong dữ liệu từ server
updateCurrentWeekDates();
updateUserInfoUI();
initScheduleGrid();
handleNotificationDeepLink();

syncDataFromServer().then(() => {
    updateUserInfoUI();
    renderTable();
    updateStaffDropdowns();
    renderShiftRequests();
    renderMyShiftRegHistory();
    loadAuditLogs();
    handleNotificationDeepLink();
    autoSyncPushSubscription();
});


/* ===== ĐĂNG KÝ CA – GIAO DIỆN MỚI (dán vào CUỐI dashboard.js) ===== */
(function () {
    const tab = document.getElementById('tab-shift');
    if (!tab || tab.querySelector('#dkRoot')) return;
    const HOURS = { A: '06-12h', B: '11-17h', C: '16-22h' };
    const SHORT = { t2: 'T2', t3: 'T3', t4: 'T4', t5: 'T5', t6: 'T6', t7: 'T7', cn: 'CN' };
    let editing = false;

    const pad = n => String(n).padStart(2, '0');
    const dm = d => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
    const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
    const rangeText = mon => `${dm(mon)} – ${dm(addDays(mon, 6))}`;
    const cbOf = (day, s) => tab.querySelector(`input[name="${day}"][value="${s}"]`);
    const timeOf = (day, s) => document.getElementById(`time-${day}-${s}`);
    const myRegs = () => {
        const all = JSON.parse(localStorage.getItem('carmel_registrations_by_week')) || {};
        const out = {};
        Object.keys(all).forEach(k => { if (all[k] && all[k][currentUser.name]) out[k] = all[k][currentUser.name]; });
        return out;
    };
    const countShifts = sched => daysOfWeek.reduce((n, d) => n + ((sched[d.key] || []).length), 0);
    const chips = list => list.length
        ? list.map(v => {
            const s = String(v).charAt(0);
            const time = (String(v).match(/\(([^)]*)\)/) || [])[1];
            return `<span class="dk-tag dk-${s.toLowerCase()}">${escapeHtml(s + (time ? ' ' + time : ''))}</span>`;
        }).join('')
        : '<span class="dk-off">Nghỉ</span>';

    // Dựng khung mới, tận dụng lại lưới và nút Gửi cũ
    const grid = document.getElementById('scheduleGrid');
    const submit = document.getElementById('btnSubmitShift');
    const root = document.createElement('div');
    root.id = 'dkRoot';
    root.innerHTML = `
      <div class="dk-head">
        <h3 id="dkTitle">Đăng Ký Ca</h3>
        <div class="dk-week" id="dkWeekNav">
          <button type="button" data-week="-1" aria-label="Tuần trước">◀</button>
          <strong id="dkWeek"></strong>
          <button type="button" data-week="1" aria-label="Tuần sau">▶</button>
        </div>
        <div id="dkSentWeek"></div>
      </div>
      <div id="dkEdit">
        <div class="dk-tools">
          <button type="button" id="dkCopy">Giống tuần trước</button>
          <button type="button" id="dkClear">Xóa hết</button>
        </div>
        <div id="dkGridSlot"></div>
        <p class="dk-hint">Đi trễ? Nhấn giữ ô ca đã chọn để ghi giờ.</p>
        <div class="dk-foot"><div><strong id="dkCount"></strong><small id="dkOff"></small></div></div>
      </div>
      <div id="dkSent">
        <div class="dk-list" id="dkSentList"></div>
        <button type="button" id="dkFix">Sửa phiếu</button>
      </div>
      <div id="dkHistory"></div>`;
    tab.appendChild(root);
    tab.classList.add('dk-on');
    const $ = id => root.querySelector('#' + id);
    $('dkGridSlot').appendChild(grid);
    root.querySelector('.dk-foot').appendChild(submit);
    submit.textContent = 'Gửi Đăng Ký';

    function paint() {
        let total = 0, off = 0;
        daysOfWeek.forEach(day => {
            let n = 0;
            ['A', 'B', 'C'].forEach(s => {
                const cb = cbOf(day.key, s);
                if (!cb) return;
                const chip = cb.parentElement;
                const time = timeOf(day.key, s).value.trim();
                chip.classList.toggle('on', cb.checked);
                chip.querySelector('small').textContent = (cb.checked && time) || HOURS[s];
                if (cb.checked) n++;
            });
            total += n;
            if (!n) off++;
        });
        $('dkCount').textContent = `${total} ca`;
        $('dkOff').textContent = `nghỉ ${off} ngày`;
    }

    function askTime(day, s) {
        const input = timeOf(day, s);
        const value = prompt(`Giờ làm ca ${s} (vd 12h30-17h). Để trống nếu đi đúng giờ.`, input.value);
        if (value === null) return;
        input.value = value.replace(/[()]/g, '').trim();
        paint();
    }

    window.initScheduleGrid = function () {
        const monday = getMondayDate(currentWeekOffset);
        grid.className = 'dk-grid';
        grid.innerHTML = daysOfWeek.map((day, i) => `
          <div class="dk-row">
            <div class="dk-day"><strong>${SHORT[day.key]}</strong><small id="dk-date-${day.key}">${dm(addDays(monday, i))}</small></div>
            ${['A', 'B', 'C'].map(s => `
              <label class="dk-chip dk-${s.toLowerCase()}" data-day="${day.key}" data-shift="${s}">
                <input type="checkbox" name="${day.key}" value="${s}">
                <input type="hidden" id="time-${day.key}-${s}">
                <b>Ca ${s}</b><small>${HOURS[s]}</small>
              </label>`).join('')}
          </div>`).join('');
    };

    window.validateShift = function (dayKey) {
        ['A', 'B', 'C'].forEach(s => { if (!cbOf(dayKey, s).checked) timeOf(dayKey, s).value = ''; });
        paint();
    };

    window.resetShiftForm = function () {
        daysOfWeek.forEach(day => ['A', 'B', 'C'].forEach(s => {
            cbOf(day.key, s).checked = false;
            timeOf(day.key, s).value = '';
        }));
        paint();
    };

    function showView() {
        const monday = getMondayDate(currentWeekOffset);
        const saved = myRegs()[getWeekKey(currentWeekOffset)] || getCurrentRegistrations()[currentUser.name];
        const sent = !!saved && !editing;
        $('dkTitle').textContent = sent ? 'Đã gửi phiếu ✓' : 'Đăng Ký Ca';
        $('dkWeek').textContent = `Tuần ${rangeText(monday)}`;
        $('dkSentWeek').textContent = '';
        $('dkEdit').hidden = sent;
        $('dkSent').hidden = !sent;
        daysOfWeek.forEach((d, i) => { document.getElementById(`dk-date-${d.key}`).textContent = dm(addDays(monday, i)); });
        if (sent) {
            $('dkSentList').innerHTML = daysOfWeek.map((d, i) => `
              <div><strong>${SHORT[d.key]} ${dm(addDays(monday, i))}</strong><span>${chips(saved[d.key] || [])}</span></div>`).join('');
        }
        paint();
    }

    window.renderMyShiftRegHistory = function () {
        if (!currentUser) return;
        const box = $('dkHistory');
        const opened = Array.from(box.querySelectorAll('details[open]')).map(x => x.dataset.week);
        const regs = myRegs();
        const current = getWeekKey(currentWeekOffset);
        const weeks = Object.keys(regs).filter(k => k < current).sort().reverse();
        box.innerHTML = weeks.length ? '<h4>Các tuần trước</h4>' + weeks.map(k => {
            const [y, m, d] = k.split('-').map(Number);
            const monday = new Date(y, m - 1, d);
            return `<details data-week="${k}" ${opened.includes(k) ? 'open' : ''}>
              <summary><span>${rangeText(monday)}</span><b>${countShifts(regs[k])} ca ›</b></summary>
              <div class="dk-list">${daysOfWeek.map((day, i) => `
                <div><strong>${SHORT[day.key]} ${dm(addDays(monday, i))}</strong><span>${chips(regs[k][day.key] || [])}</span></div>`).join('')}</div>
            </details>`;
        }).join('') : '';
    };

    const loadOld = window.loadStaffCurrentSelection;
    window.loadStaffCurrentSelection = function () {
        editing = false;
        loadOld();
        showView();
        renderMyShiftRegHistory();
    };

    let timer = null, held = false;
    grid.addEventListener('pointerdown', e => {
        const chip = e.target.closest('.dk-chip');
        held = false;
        if (!chip || !chip.classList.contains('on')) return;
        timer = setTimeout(() => { held = true; askTime(chip.dataset.day, chip.dataset.shift); }, 550);
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(n => grid.addEventListener(n, () => clearTimeout(timer)));
    grid.addEventListener('click', e => { if (held) { e.preventDefault(); held = false; } });
    grid.addEventListener('change', e => validateShift(e.target.name));
    grid.addEventListener('contextmenu', e => e.preventDefault());

    root.querySelectorAll('[data-week]').forEach(b => {
        if (b.tagName === 'BUTTON') b.addEventListener('click', () => changeWeek(Number(b.dataset.week)));
    });
    $('dkClear').addEventListener('click', () => resetShiftForm());
    $('dkFix').addEventListener('click', () => { editing = true; showView(); });
    $('dkCopy').addEventListener('click', () => {
        const prev = myRegs()[getWeekKey(currentWeekOffset - 1)];
        if (!prev) { alert('Tuần trước bạn chưa gửi phiếu nào.'); return; }
        resetShiftForm();
        daysOfWeek.forEach(day => (prev[day.key] || []).forEach(v => {
            const s = String(v).charAt(0);
            const time = (String(v).match(/\(([^)]*)\)/) || [])[1];
            if (!cbOf(day.key, s)) return;
            cbOf(day.key, s).checked = true;
            timeOf(day.key, s).value = time || '';
        }));
        paint();
    });

    initScheduleGrid();
    loadStaffCurrentSelection();
})();
