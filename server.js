

require('dotenv').config();

const express = require('express');
const cors = require('cors');
const path = require('path');
const mongoose = require('mongoose');
const webpush = require('web-push');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;
// Khóa ký phiên đăng nhập: phải cố định, để server khởi động lại không đăng xuất mọi người.
const SESSION_SECRET = process.env.SESSION_SECRET
  || crypto.createHash('sha256').update('session:' + (process.env.VAPID_PRIVATE_KEY || crypto.randomBytes(32).toString('hex'))).digest('hex');
const SESSION_DAYS = 30;

app.use(cors());
app.use(express.json());
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'homepage.html'));
});
app.use(express.static(path.join(__dirname, 'public')));
// ====================================================
// 1. KẾT NỐI CLOUD DATABASE (MONGODB ATLAS)
// ====================================================
const rawMongoUri = process.env.MONGO_URI;
const MONGO_URI = rawMongoUri
  ? rawMongoUri.trim()
    .replace(/^['"]|['"]$/g, '')
    .replace(/^\[|\]$/g, '')
    .trim()
  : '';

if (!MONGO_URI) {
  console.error('Thiếu biến môi trường MONGO_URI');
  process.exit(1);
}

if (!/^mongodb(?:\+srv)?:\/\//.test(MONGO_URI)) {
  console.error('MONGO_URI không hợp lệ: chuỗi phải bắt đầu bằng mongodb:// hoặc mongodb+srv://');
  process.exit(1);
}

const StoreSchema = new mongoose.Schema({
  key: { type: String, default: 'main_store' },
  payload: { type: Object, required: true }
});
const StoreModel = mongoose.model('Store', StoreSchema);

let memoryCache = null;
// Phiên nằm ngay trong token (có chữ ký), server không cần nhớ trong RAM.
function sign(text) {
  return crypto.createHmac('sha256', SESSION_SECRET).update(text).digest('base64url');
}

function createSession(user) {
  const account = readData().users[user.name];
  const body = Buffer.from(JSON.stringify({
    name: user.name,
    pw: sign(String(account.pass)).slice(0, 16), // đổi mật khẩu là token cũ hết hiệu lực
    exp: Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000
  })).toString('base64url');
  return `${body}.${sign(body)}`;
}

function getSession(req) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  const [body, mac] = token.split('.');
  if (!body || !mac) return null;
  const expected = Buffer.from(sign(body));
  const received = Buffer.from(mac);
  if (expected.length !== received.length || !crypto.timingSafeEqual(expected, received)) return null;

  const session = JSON.parse(Buffer.from(body, 'base64url').toString());
  const account = readData().users[session.name];
  if (!account || session.exp < Date.now() || session.pw !== sign(String(account.pass)).slice(0, 16)) return null;
  return { name: session.name, role: account.role };
}

function requireAuth(req, res, next) {
  const session = getSession(req);
  if (!session) return res.status(401).json({ success: false, message: 'Phiên đăng nhập đã hết hạn!' });
  req.auth = session;
  next();
}

function requireManager(req, res, next) {
  if (!req.auth || req.auth.role !== 'manager') {
    return res.status(403).json({ success: false, message: 'Chỉ Quản lý mới có quyền thực hiện!' });
  }
  next();
}

function ensureDataStructure(data) {
  if (!data.users) data.users = { "Admin": { role: "manager", pass: "123456" } };
  if (!data.inventory) data.inventory = [];
  if (!data.registrations) data.registrations = {};
  if (!data.masterRoster) data.masterRoster = {};
  if (!data.shiftRequests) data.shiftRequests = [];
  if (!data.revenue) data.revenue = {};
  if (!data.expenses) data.expenses = [];
  if (!data.auditLogs) data.auditLogs = [];
  if (!data.carmel_user_accounts) {
    data.carmel_user_accounts = {};
    Object.keys(data.users).forEach(u => data.carmel_user_accounts[u] = data.users[u].role);
  }
  if (!data.carmel_master_roster) data.carmel_master_roster = data.masterRoster;
  if (!data.all_staff_registrations) data.all_staff_registrations = data.registrations;
  if (!data.carmel_shift_requests) data.carmel_shift_requests = data.shiftRequests;
  if (!data.carmel_inventory) data.carmel_inventory = data.inventory;
  if (!data.carmel_revenue_records) data.carmel_revenue_records = data.revenue;
  if (!data.carmel_expense_records) data.carmel_expense_records = data.expenses;
  if (!data.pushSubscriptions) data.pushSubscriptions = [];
  if (!data.carmel_registrations_by_week) data.carmel_registrations_by_week = {};
  if (!data.carmel_rosters_by_week) data.carmel_rosters_by_week = {};
  if (!data.carmel_full_users) data.carmel_full_users = data.users;
  if (!data.carmel_staff_rates) data.carmel_staff_rates = {};
  if (!data.carmel_shop_gps) data.carmel_shop_gps = { lat: 10.805262, lng: 106.623887, radius: 80 };
  if (!Array.isArray(data.carmel_gps_attendance)) data.carmel_gps_attendance = [];
  return data;
}

async function initDatabase() {
  const defaultData = ensureDataStructure({
    users: {
      "Admin": { role: "manager", pass: "123456" }
    }
  });

  let doc = await StoreModel.findOne({ key: 'main_store' });
  if (!doc) {
    doc = await StoreModel.create({ key: 'main_store', payload: defaultData });
  }
  memoryCache = ensureDataStructure(doc.payload);
}

function readData() {
  return memoryCache || ensureDataStructure({});
}

let saveQueue = Promise.resolve();

function writeData(data) {
  if (Array.isArray(data.auditLogs) && data.auditLogs.length > 500) {
    data.auditLogs = data.auditLogs.slice(0, 500);
  }
  memoryCache = data;
  saveQueue = saveQueue.then(() => StoreModel.findOneAndUpdate(
    { key: 'main_store' },
    { payload: data },
    { upsert: true }
  )).catch(err => console.error('❌ Lỗi đồng bộ dữ liệu lên Cloud:', err));
}

function logActivity(data, actor, action, detail) {
  const logItem = {
    id: Date.now(),
    time: new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }),
    actor: actor || 'Ẩn danh',
    action: action,
    detail: detail || ''
  };
  if (!Array.isArray(data.auditLogs)) data.auditLogs = [];
  data.auditLogs.unshift(logItem);
}

// ====================================================
// 2. CÁC API QUẢN LÝ DỮ LIỆU & NHÂN SỰ
// ====================================================

app.get('/api/data', requireAuth, (req, res) => {
  const data = JSON.parse(JSON.stringify(readData()));
  if (req.auth.role !== 'manager') {
    if (data.users) {
      Object.keys(data.users).forEach(name => {
        if (data.users[name]) data.users[name].pass = '';
      });
    }
    if (data.carmel_full_users) {
      Object.keys(data.carmel_full_users).forEach(name => {
        if (data.carmel_full_users[name]) data.carmel_full_users[name].pass = '';
      });
    }
  }
  res.json(data);
});

app.post('/api/save-data', requireAuth, (req, res) => {
  const incomingData = req.body;
  const data = readData();
  const managerOnlyKeys = ['users', 'carmel_full_users', 'carmel_staff_rates', 'masterRoster', 'carmel_master_roster', 'carmel_rosters_by_week', 'revenue', 'carmel_revenue_records', 'expenses', 'carmel_expense_records','carmel_pinned_staff', 'carmel_custom_shift_codes','carmel_pos_qr_config'];
  if (req.auth.role !== 'manager') {
    const attemptedManagerWrite = managerOnlyKeys.some(key => Object.prototype.hasOwnProperty.call(incomingData, key));
    if (attemptedManagerWrite) return res.status(403).json({ success: false, message: 'Chỉ Quản lý mới được cập nhật dữ liệu này!' });
  }
  // Kho chỉ đổi qua /api/inventory
  delete incomingData.carmel_inventory;
  delete incomingData.inventory;
  // Đăng ký ca của nhân viên chỉ đi qua /api/shifts/register
  const regKeys = ['all_staff_registrations', 'registrations', 'carmel_registrations_by_week', 'carmel_reg_meta_by_week'];
  if (req.auth.role !== 'manager') regKeys.forEach(key => delete incomingData[key]);
  // Gộp theo tuần / theo người, phần máy này không gửi thì giữ nguyên
  ['carmel_registrations_by_week', 'carmel_reg_meta_by_week'].forEach(key => {
    Object.keys(incomingData[key] || {}).forEach(week => {
      incomingData[key][week] = { ...((data[key] || {})[week] || {}), ...incomingData[key][week] };
    });
  });
  ['all_staff_registrations', 'carmel_registrations_by_week', 'carmel_reg_meta_by_week', 'carmel_rosters_by_week'].forEach(key => {
    if (incomingData[key]) incomingData[key] = { ...(data[key] || {}), ...incomingData[key] };
  });
  Object.assign(data, incomingData);
  if (incomingData.carmel_pos_qr_config !== undefined) data.carmel_pos_qr_config = incomingData.carmel_pos_qr_config;
  if (incomingData.carmel_pos_orders !== undefined) data.carmel_pos_orders = incomingData.carmel_pos_orders;

  if (incomingData.carmel_master_roster) data.masterRoster = incomingData.carmel_master_roster;
  if (incomingData.all_staff_registrations) data.registrations = incomingData.all_staff_registrations;
  if (incomingData.carmel_shift_requests) data.shiftRequests = incomingData.carmel_shift_requests;
  if (incomingData.carmel_inventory) data.inventory = incomingData.carmel_inventory;
  if (incomingData.carmel_revenue_records) data.revenue = incomingData.carmel_revenue_records;
  if (incomingData.carmel_expense_records) data.expenses = incomingData.carmel_expense_records;
  if (incomingData.carmel_full_users) {
    data.carmel_full_users = incomingData.carmel_full_users;
    Object.keys(incomingData.carmel_full_users).forEach(name => {
      if (data.users[name]) {
        data.users[name].role = incomingData.carmel_full_users[name].role;
        data.users[name].pass = incomingData.carmel_full_users[name].pass;
        data.users[name].hourlyRate = incomingData.carmel_full_users[name].hourlyRate;
        if (incomingData.carmel_full_users[name].profile) data.users[name].profile = incomingData.carmel_full_users[name].profile;
      }
    });
  }
  if (incomingData.carmel_staff_rates) data.carmel_staff_rates = incomingData.carmel_staff_rates;
  if (incomingData.carmel_registrations_by_week) data.carmel_registrations_by_week = incomingData.carmel_registrations_by_week;
  if (incomingData.carmel_rosters_by_week) data.carmel_rosters_by_week = incomingData.carmel_rosters_by_week;
  if (incomingData.carmel_pinned_staff !== undefined) data.carmel_pinned_staff = incomingData.carmel_pinned_staff;
  if (incomingData.carmel_custom_shift_codes !== undefined) data.carmel_custom_shift_codes = incomingData.carmel_custom_shift_codes;
  if (incomingData.carmel_revenue_records) {
    logActivity(data, req.auth.name, 'Cập nhật doanh thu', `Đã đồng bộ dữ liệu doanh thu (${Object.keys(incomingData.carmel_revenue_records).length} ngày)`);
  }
  if (incomingData.carmel_expense_records) {
    logActivity(data, req.auth.name, 'Cập nhật chi phí', `Đã đồng bộ ${incomingData.carmel_expense_records.length} khoản chi`);
  }
  if (incomingData.carmel_full_users || incomingData.carmel_staff_rates) {
    logActivity(data, req.auth.name, 'Cập nhật tài khoản/lương', 'Đã lưu mức lương hoặc thông tin tài khoản');
  }
  if (incomingData.carmel_rosters_by_week || incomingData.carmel_master_roster) {
    logActivity(data, req.auth.name, 'Cập nhật lịch làm', 'Đã lưu thay đổi bảng lịch làm');
  }

  writeData(data);
  res.json({ success: true });
});

app.post('/api/login', (req, res) => {
  const { name, pass } = req.body;
  const data = readData();

  if (!data.users[name]) {
    return res.status(401).json({
      success: false,
      message: 'Tài khoản chưa được tạo! Vui lòng liên hệ Admin/Quản lý để được cấp tài khoản.'
    });
  }

  if (data.users[name].pass !== pass) {
    return res.status(401).json({ success: false, message: 'Sai mật khẩu!' });
  }

  logActivity(data, name, 'Đăng nhập', 'Vào hệ thống thành công');
  writeData(data);

  const user = { name, role: data.users[name].role };
  res.json({ success: true, user, token: createSession(user) });
});

app.post('/api/users/create', requireAuth, requireManager, (req, res) => {
  const { name, pass, role, hourlyRate, actor } = req.body;
  const data = readData();

  if (!name || !pass) {
    return res.status(400).json({ success: false, message: 'Vui lòng nhập đầy đủ tên và mật khẩu!' });
  }

  const staffName = name.trim();
  if (data.users[staffName]) {
    return res.status(400).json({ success: false, message: 'Tài khoản này đã tồn tại trên hệ thống!' });
  }

  const userRole = role || 'employee';
  const rate = Number.isFinite(Number(hourlyRate)) ? Math.max(0, Number(hourlyRate)) : 25000;
  data.users[staffName] = { role: userRole, pass: pass.trim(), hourlyRate: rate };
  data.carmel_full_users = data.users;
  data.carmel_user_accounts[staffName] = userRole;

  if (!data.masterRoster[staffName]) {
    const emptyShifts = { t2: 'Off', t3: 'Off', t4: 'Off', t5: 'Off', t6: 'Off', t7: 'Off', cn: 'Off' };
    data.masterRoster[staffName] = emptyShifts;
    data.carmel_master_roster[staffName] = emptyShifts;
  }

  logActivity(data, actor || 'Admin', 'Tạo tài khoản', `Cấp tài khoản cho: ${staffName} (${userRole})`);
  writeData(data);

  res.json({ success: true, message: `Đã cấp tài khoản cho ${staffName} thành công!` });
});
app.post('/api/users/profile', requireAuth, (req, res) => {
  const { targetName, phone, birthday, emergencyContact, bankName, bankAccount, bankOwner, startDate } = req.body || {};
  const nameToUpdate = (targetName || req.auth.name || '').trim();

  if (!nameToUpdate) {
    return res.status(400).json({ success: false, message: 'Thiếu tên tài khoản!' });
  }
  if (req.auth.role !== 'manager' && nameToUpdate !== req.auth.name) {
    return res.status(403).json({ success: false, message: 'Bạn chỉ được cập nhật hồ sơ của chính mình!' });
  }

  const data = readData();
  if (!data.users || !data.users[nameToUpdate]) {
    return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản!' });
  }

  const existingProfile = data.users[nameToUpdate].profile || {};
  const updatedProfile = {
    phone: phone !== undefined ? String(phone).trim() : (existingProfile.phone || ''),
    birthday: birthday !== undefined ? String(birthday).trim() : (existingProfile.birthday || ''),
    emergencyContact: emergencyContact !== undefined ? String(emergencyContact).trim() : (existingProfile.emergencyContact || ''),
    bankName: bankName !== undefined ? String(bankName).trim() : (existingProfile.bankName || ''),
    bankAccount: bankAccount !== undefined ? String(bankAccount).trim() : (existingProfile.bankAccount || ''),
    bankOwner: bankOwner !== undefined ? String(bankOwner).trim().toUpperCase() : (existingProfile.bankOwner || ''),
    startDate: req.auth.role === 'manager' && startDate !== undefined
      ? String(startDate).trim()
      : (existingProfile.startDate || '')
  };

  data.users[nameToUpdate].profile = updatedProfile;
  if (!data.carmel_full_users) data.carmel_full_users = {};
  if (data.carmel_full_users[nameToUpdate]) {
    data.carmel_full_users[nameToUpdate].profile = updatedProfile;
  }

  logActivity(data, req.auth.name, 'Cập nhật hồ sơ', `Cập nhật thông tin cá nhân cho ${nameToUpdate}`);
  writeData(data);

  res.json({ success: true, message: 'Đã lưu thông tin cá nhân!', profile: updatedProfile });
});
app.post('/api/users/change-password', requireAuth, (req, res) => {
  const { name, oldPass, newPass } = req.body || {};
  if (!name || !oldPass || !newPass) {
    return res.status(400).json({ success: false, message: 'Vui lòng nhập đầy đủ thông tin!' });
  }
  if (String(newPass).trim().length < 4) {
    return res.status(400).json({ success: false, message: 'Mật khẩu mới phải có ít nhất 4 ký tự!' });
  }

  const data = readData();
  if (!data.users || !data.users[name]) {
    return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản!' });
  }
  if (data.users[name].pass !== oldPass) {
    return res.status(400).json({ success: false, message: 'Mật khẩu hiện tại không đúng!' });
  }

  const trimmedNewPass = String(newPass).trim();
  data.users[name].pass = trimmedNewPass;
  if (data.carmel_full_users && data.carmel_full_users[name]) {
    data.carmel_full_users[name].pass = trimmedNewPass;
  }

  logActivity(data, name, 'Đổi mật khẩu', `${name} đã tự đổi mật khẩu cá nhân`);
  writeData(data);

  res.json({ success: true, message: 'Đổi mật khẩu thành công!' });
});

app.delete('/api/users/:name', requireAuth, requireManager, (req, res) => {
  const staffName = decodeURIComponent(req.params.name || '').trim();
  const actor = req.query.actor || 'Admin';
  const data = readData();

  if (staffName.toLowerCase() === 'admin') {
    return res.status(400).json({ success: false, message: 'Không thể xóa tài khoản Admin máy chủ!' });
  }

  const existsInUsers = data.users && Object.prototype.hasOwnProperty.call(data.users, staffName);
  const existsInFull = data.carmel_full_users && Object.prototype.hasOwnProperty.call(data.carmel_full_users, staffName);

  if (existsInUsers || existsInFull) {
    if (data.users) delete data.users[staffName];
    if (data.carmel_full_users) delete data.carmel_full_users[staffName];
    if (data.carmel_staff_rates) delete data.carmel_staff_rates[staffName];
    if (data.carmel_user_accounts) delete data.carmel_user_accounts[staffName];
    if (data.carmel_pinned_staff) delete data.carmel_pinned_staff[staffName];
    if (data.masterRoster) delete data.masterRoster[staffName];
    if (data.carmel_master_roster) delete data.carmel_master_roster[staffName];
    if (data.registrations) delete data.registrations[staffName];
    if (data.all_staff_registrations) delete data.all_staff_registrations[staffName];

    logActivity(data, actor, 'Xóa tài khoản', `Đã xóa nhân viên: ${staffName}`);
    writeData(data);
    return res.json({ success: true });
  }

  res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản!' });
});
app.post('/api/shifts/clear-roster', requireAuth, requireManager, (req, res) => {
  const data = readData();
  const emptyRoster = {};
  Object.keys(data.users || {}).forEach(name => {
    if (name.toLowerCase() !== 'admin') {
      emptyRoster[name] = { t2: 'Off', t3: 'Off', t4: 'Off', t5: 'Off', t6: 'Off', t7: 'Off', cn: 'Off' };
    }
  });

  data.masterRoster = emptyRoster;
  data.carmel_master_roster = emptyRoster;
  data.registrations = {};
  data.all_staff_registrations = {};

  logActivity(data, req.body.actor || 'Quản lý', 'Xóa lịch tuần', 'Đã đặt lại toàn bộ lịch làm việc về Off');
  writeData(data);

  res.json({ success: true, emptyRoster });
});

// 7. Cập nhật kho -> Bắn thông báo NVL (khi bấm mở thẳng tab-nvl)
app.post('/api/inventory', requireAuth, async (req, res) => {
  const inventoryRules = {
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
  const { ops, fallback } = req.body;
  const actor = req.auth.name;
  if (!Array.isArray(ops)) {
    return res.status(409).json({ success: false, message: 'Ứng dụng đã cập nhật, vui lòng tải lại trang!' });
  }
  const data = readData();
  let items = Array.isArray(data.inventory) ? data.inventory : [];
  if (items.length === 0) {
    items = Array.isArray(fallback) ? fallback : []; // lần đầu server chưa có kho
  } else {
    const round = n => Math.max(0, Math.round((Number(n) || 0) * 1000) / 1000);
    ops.forEach(op => {
      const item = items.find(i => String(i.id) === String(op.id));
      const validField = ['inQty', 'outQty', 'minStock'].includes(op.field);
      if (op.type === 'add' && item && validField) item[op.field] = round(Number(item[op.field]) + Number(op.amount));
      if (op.type === 'set' && item && validField) {
        item[op.field] = round(op.value);
        if (op.field === 'minStock') item.customRule = true;
      }
      if (op.type === 'create' && op.item && !items.some(i => i.name.toLowerCase() === String(op.item.name).toLowerCase())) {
        items.push({ ...op.item, id: items.reduce((max, i) => Math.max(max, Number(i.id) || 0), 0) + 1 });
      }
      if (op.type === 'delete') items = items.filter(i => String(i.id) !== String(op.id));
      if (op.type === 'rollover') items = items.map(i => ({ ...i, inQty: round(Number(i.inQty) - Number(i.outQty)), outQty: 0 }));
      if (op.type === 'reset' && req.auth.role === 'manager' && Array.isArray(op.items)) items = op.items;
    });
  }
  items.forEach(item => {
    const rule = inventoryRules[item.name];
    if (rule && item.customRule !== true) {
      item.unit = rule.unit;
      item.minStock = rule.minStock;
    }
  });
  data.inventory = items;
  data.carmel_inventory = items;
  logActivity(data, actor, 'Cập nhật kho', 'Đã lưu lại tồn kho mới');
  writeData(data);

  if (Array.isArray(items)) {
    const lowStockItems = items.filter(i => {
      const stock = Math.max(0, Number(i.inQty) - Number(i.outQty));
      const minimumStock = Number.isFinite(Number(i.minStock)) ? Number(i.minStock) : 3;
      return stock <= minimumStock;
    });
    if (lowStockItems.length > 0) {
      const names = lowStockItems.map(i => {
        const stock = Math.max(0, Number(i.inQty) - Number(i.outQty));
        return `${i.name} (còn ${Number(stock.toFixed(2))} ${i.unit})`;
      }).join(', ');
      await sendPushToTargets(
        s => s.role === 'manager',
        'Cảnh báo Kho NVL',
        `${names}.`,
        '/dashboard.html?tab=tab-nvl'
      );
    }
  }

  res.json({ success: true, items: readData().inventory });
});

// 8. Đăng ký ca làm -> Báo Quản lý (khi bấm mở thẳng tab-shift)
app.post('/api/shifts/register', requireAuth, async (req, res) => {
  const { staffName, schedule, weekKey } = req.body;
  if (staffName !== req.auth.name) return res.status(403).json({ success: false, message: 'Không thể đăng ký thay nhân viên khác!' });
  const data = readData();
  data.registrations[staffName] = schedule;
  data.all_staff_registrations[staffName] = schedule;
  if (weekKey) {
    if (!data.carmel_registrations_by_week[weekKey]) data.carmel_registrations_by_week[weekKey] = {};
    data.carmel_registrations_by_week[weekKey][staffName] = schedule;
    if (!data.carmel_reg_meta_by_week) data.carmel_reg_meta_by_week = {};
    if (!data.carmel_reg_meta_by_week[weekKey]) data.carmel_reg_meta_by_week[weekKey] = {};
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false
    }).formatToParts(new Date()).map(x => [x.type, x.value]));
    data.carmel_reg_meta_by_week[weekKey][staffName] = `${p.hour}:${p.minute} - ${p.day}/${p.month}/${p.year}`;
  }
  logActivity(data, staffName, 'Đăng ký ca làm', 'Nộp phiếu đăng ký tuần');
  writeData(data);

  await sendPushToTargets(
    s => s.role === 'manager',
    'Đăng ký Ca Làm',
    `Nhân viên ${staffName} vừa nộp phiếu đăng ký lịch làm tuần mới!`,
    '/dashboard.html?tab=tab-shift'
  );

  res.json({ success: true });
});

// 9. Yêu cầu Pass / Đổi ca -> Báo Quản lý (khi bấm mở thẳng tab-request)
app.post('/api/shifts/request', requireAuth, async (req, res) => {
  const { newRequest } = req.body;
  if (!newRequest || newRequest.from !== req.auth.name) {
    return res.status(403).json({ success: false, message: 'Không thể tạo yêu cầu thay nhân viên khác!' });
  }
  const data = readData();
  data.shiftRequests.push(newRequest);
  data.carmel_shift_requests.push(newRequest);
  logActivity(data, newRequest.from, `Tạo yêu cầu ${newRequest.type}`, `Gửi cho ${newRequest.to}`);
  writeData(data);

  const actionText = newRequest.type === 'PASS' ? 'xin Pass ca' : 'xin Đổi ca';
  await sendPushToTargets(
    s => s.role === 'manager',
    'Yêu Cầu Ca Làm',
    `Nhân viên ${newRequest.from} vừa gửi đơn ${actionText} cho ${newRequest.to}. Quản lý vui lòng xét duyệt!`,
    newRequest.type === 'SWAP' ? '/dashboard.html?tab=tab-swap-shift' : '/dashboard.html?tab=tab-pass-shift');

  res.json({ success: true });
});

// 10. Duyệt / Từ chối Pass hoặc Đổi ca -> GỬI THÔNG BÁO VỀ MÁY NHÂN VIÊN LIÊN QUAN
function getCurrentWeekKey() {
  const now = new Date();
  const currentDay = now.getDay();
  const diff = (currentDay === 0 ? -6 : 1) - currentDay;
  const monday = new Date(now);
  monday.setDate(now.getDate() + diff);
  monday.setHours(0, 0, 0, 0);
  return `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
}

app.post('/api/shifts/handle-request', requireAuth, requireManager, async (req, res) => {
  const { reqId, status, actor, masterRoster, weekKey } = req.body;
  const data = readData();
  const targetReq = data.shiftRequests.find(r => r.id === reqId);

  if (targetReq) {
    if (targetReq.status !== 'PENDING') {
      return res.status(409).json({ success: false, message: 'Yêu cầu đã được xử lý!' });
    }
    const requestWeekKey = targetReq.weekKey || weekKey || getCurrentWeekKey();
    targetReq.status = status;
    const carmelTarget = data.carmel_shift_requests.find(r => r.id === reqId);
    if (carmelTarget) carmelTarget.status = status;
    if (status === 'APPROVED' && masterRoster) {
      if (!data.carmel_rosters_by_week) data.carmel_rosters_by_week = {};
      data.carmel_rosters_by_week[requestWeekKey] = masterRoster;
      if (requestWeekKey === getCurrentWeekKey()) {
        data.masterRoster = masterRoster;
        data.carmel_master_roster = masterRoster;
      }
    }
    logActivity(data, actor, `${status === 'APPROVED' ? 'Phê duyệt' : 'Từ chối'} yêu cầu`, `Mã yêu cầu: #${reqId}`);
    writeData(data);

    // Gửi thông báo về đúng tài khoản nhân viên gửi yêu cầu và nhân viên nhận ca
    const typeText = targetReq.type === 'PASS' ? 'Pass ca' : 'Đổi ca';
    const statusText = status === 'APPROVED' ? 'ĐÃ CHẤP NHẬN ✅' : 'ĐÃ TỪ CHỐI ❌';
    const relatedNames = [targetReq.from, targetReq.to].filter(Boolean).map(n => n.toLowerCase());

    await sendPushToTargets(
      s => s.role === 'employee' && relatedNames.includes((s.actor || '').toLowerCase()),
      `Kết quả ${typeText}`,
      `Quản lý ${statusText} yêu cầu ${typeText} giữa ${targetReq.from} và ${targetReq.to}.`,
      targetReq.type === 'SWAP' ? '/dashboard.html?tab=tab-swap-shift' : '/dashboard.html?tab=tab-pass-shift');
  }
  res.json({ success: true });
});

// 10B. API BÁO CHO TOÀN BỘ NHÂN VIÊN KHI QUẢN LÝ ĐÃ XẾP XONG BẢNG LỊCH LÀM
app.post('/api/shifts/publish-roster', requireAuth, requireManager, async (req, res) => {
  const { actor, weekLabel } = req.body;
  const data = readData();
  logActivity(data, actor || 'Quản lý', 'Công bố lịch làm', `Đã hoàn tất xếp lịch (${weekLabel || 'tuần mới'})`);
  writeData(data);

  await sendPushToTargets(
    s => s.role === 'employee',
    'Lịch Làm Việc Mới 📅',
    `Quản lý đã xếp xong bảng lịch làm ${weekLabel || 'tuần mới'}. Vào xem ca của bạn ngay!`,
    '/dashboard.html?tab=tab-schedule'
  );

  res.json({ success: true });
});
// API Bấm Bill: Thêm 1 đơn mới vào danh sách (chống ghi đè khi nhiều máy cùng bán)
// API Nhận Đơn: chỉ trả về danh sách đơn (nhẹ, dùng để cập nhật nhanh)
app.get('/api/pos/orders', requireAuth, (req, res) => {
  res.json({ success: true, carmel_pos_orders: readData().carmel_pos_orders || [] });
});

app.post('/api/pos/orders', requireAuth, (req, res) => {
  const newOrder = req.body.order;
  if (!newOrder || !newOrder.id) {
    return res.status(400).json({ success: false, message: 'Dữ liệu đơn hàng không hợp lệ!' });
  }

  const data = readData();
  if (!Array.isArray(data.carmel_pos_orders)) {
    data.carmel_pos_orders = [];
  }

const normalizedOrder = {
    ...newOrder,
    staff: req.auth.name,
    kitchenStatus: newOrder.kitchenStatus || 'pending',
    doneAt: null
  };

  // Chống trùng lặp nếu mạng lag gửi 2 lần cùng 1 đơn
  const isDuplicate = data.carmel_pos_orders.some(o => o.id === normalizedOrder.id);
  if (!isDuplicate) {
    data.carmel_pos_orders.push(normalizedOrder);
    logActivity(
      data,
      normalizedOrder.staff,
      'Bấm bill bán hàng',
      `${normalizedOrder.orderType} • ${(normalizedOrder.totalAmount || 0).toLocaleString('vi-VN')}đ (${normalizedOrder.paymentMethod})`
    );
    writeData(data);
  }
  res.json({ success: true, orders: data.carmel_pos_orders });
});
// API Nhận Đơn: Đổi trạng thái pha chế (pending <-> done)
app.patch('/api/pos/orders/:id/kitchen-status', requireAuth, (req, res) => {
  const orderId = Number(req.params.id);
  const { status } = req.body || {};
  if (!['pending', 'done'].includes(status)) {
    return res.status(400).json({ success: false, message: 'Trạng thái pha chế không hợp lệ!' });
  }

  const data = readData();
  if (!Array.isArray(data.carmel_pos_orders)) data.carmel_pos_orders = [];

  const target = data.carmel_pos_orders.find(o => o.id === orderId);
  if (!target) {
    return res.status(404).json({ success: false, message: 'Không tìm thấy đơn hàng!' });
  }

  target.kitchenStatus = status;
  target.doneAt = status === 'done'
    ? new Date().toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' })
    : null;

  writeData(data);
  res.json({ success: true, order: target, orders: data.carmel_pos_orders });
});
// API Xóa 1 đơn bấm nhầm theo ID
app.delete('/api/pos/orders/:id', requireAuth, (req, res) => {
  const orderId = Number(req.params.id);
  const data = readData();
  if (!Array.isArray(data.carmel_pos_orders)) data.carmel_pos_orders = [];

  const target = data.carmel_pos_orders.find(o => o.id === orderId);
  if (!target) {
    return res.status(404).json({ success: false, message: 'Không tìm thấy đơn hàng!' });
  }

  data.carmel_pos_orders = data.carmel_pos_orders.filter(o => o.id !== orderId);
  logActivity(
    data,
    req.auth.name,
    'Xóa bill bấm nhầm',
    `Đơn ${target.time || ''} • ${(target.totalAmount || 0).toLocaleString('vi-VN')}đ (${target.paymentMethod})`
  );
  writeData(data);

  res.json({ success: true, orders: data.carmel_pos_orders });
});

// API Chốt sổ & Làm trống ca mới
app.post('/api/pos/orders/reset', requireAuth, (req, res) => {
  const data = readData();
  data.carmel_pos_orders = [];
  logActivity(data, req.auth.name, 'Chốt ca bán hàng', 'Đã chốt sổ và làm trống danh sách đơn ca mới');
  writeData(data);
  res.json({ success: true, orders: [] });
});
// ====================================================
// ====================================================
// ĐIỂM DANH ĐỊNH VỊ NGẦM (LƯU MONGODB ATLAS)
// ====================================================
const CARMEL_SHOP_LOCATION = {
  lat: 10.805262,
  lng: 106.623887,
  radius: 100 // Bán kính 100m bù sai số GPS trong nhà/hẻm
};

function calcDistanceMetersServer(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = deg => deg * Math.PI / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

// 1. Lấy lịch sử điểm danh từ MongoDB (Nhân viên chỉ thấy của mình, Quản lý thấy toàn quán)
app.get('/api/attendance/today', requireAuth, (req, res) => {
  const data = readData();
  let allLogs = Array.isArray(data.carmel_gps_attendance) ? data.carmel_gps_attendance : [];

  if (req.auth.role !== 'manager') {
    allLogs = allLogs.filter(item => item.staff === req.auth.name);
  }

  if (req.query.all === '1') {
    return res.json({ success: true, shopConfig: CARMEL_SHOP_LOCATION, logs: allLogs });
  }

  const vnNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Ho_Chi_Minh' }));
  const dateStr = req.query.date || `${vnNow.getFullYear()}-${String(vnNow.getMonth() + 1).padStart(2, '0')}-${String(vnNow.getDate()).padStart(2, '0')}`;
  const todayLogs = allLogs.filter(item => item.date === dateStr);

  res.json({ success: true, shopConfig: CARMEL_SHOP_LOCATION, logs: todayLogs });
});

// 2. Ghi nhận điểm danh (Server tự xác định Vào ca / Tan ca & chống bấm đúp 3 phút)
app.post('/api/attendance/checkin', requireAuth, async (req, res) => {
  const { lat, lng, accuracy } = req.body || {};
  const staff = req.auth.name;

  if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) {
    return res.status(400).json({ success: false, message: 'Không lấy được tọa độ GPS!' });
  }

  if (Number(accuracy) > 250) {
    return res.status(400).json({
      success: false,
      message: `Tín hiệu GPS yếu (sai số ±${Math.round(accuracy)}m). Vui lòng bật Wi-Fi trên điện thoại rồi thử lại!`
    });
  }

  const distance = calcDistanceMetersServer(Number(lat), Number(lng), CARMEL_SHOP_LOCATION.lat, CARMEL_SHOP_LOCATION.lng);
  if (distance > CARMEL_SHOP_LOCATION.radius) {
    return res.status(403).json({
      success: false,
      message: 'Điểm danh không thành công'
    });
  }

  const data = readData();
  if (!Array.isArray(data.carmel_gps_attendance)) data.carmel_gps_attendance = [];

  const vnNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Ho_Chi_Minh' }));
  const dateStr = `${vnNow.getFullYear()}-${String(vnNow.getMonth() + 1).padStart(2, '0')}-${String(vnNow.getDate()).padStart(2, '0')}`;
  const timeStr = `${String(vnNow.getHours()).padStart(2, '0')}:${String(vnNow.getMinutes()).padStart(2, '0')}`;

  const todayStaffLogs = data.carmel_gps_attendance.filter(item => item.staff === staff && item.date === dateStr);
  const lastLog = todayStaffLogs[0];

  if (lastLog && (Date.now() - Number(lastLog.id)) < 3 * 60 * 1000) {
    return res.status(429).json({
      success: false,
      message: `Bạn vừa điểm danh lúc ${lastLog.time} rồi. Vui lòng đợi ít nhất 3 phút nếu muốn thao tác tiếp!`
    });
  }

  const autoType = (lastLog && lastLog.type === 'CHECK_IN') ? 'CHECK_OUT' : 'CHECK_IN';

  const newRecord = {
    id: Date.now(),
    date: dateStr,
    staff,
    type: autoType,
    time: timeStr,
    distance,
    accuracy: Math.round(Number(accuracy) || 0)
  };

  data.carmel_gps_attendance.unshift(newRecord);
  if (data.carmel_gps_attendance.length > 2000) {
    data.carmel_gps_attendance = data.carmel_gps_attendance.slice(0, 2000);
  }

  const actionLabel = autoType === 'CHECK_IN' ? 'Vào ca' : 'Tan ca';
  logActivity(data, staff, `Điểm danh (${actionLabel})`, `Lúc ${timeStr} (cách quán ${distance}m)`);
  writeData(data);

  sendPushToTargets(
    s => s.role === 'manager',
    `Điểm Danh: ${staff}`,
    `${staff} vừa điểm danh ${actionLabel} lúc ${timeStr}.`,
    '/dashboard.html?tab=tab-checkin'
  ).catch(() => {});

  res.json({ success: true, record: newRecord });
});

// 3. API Xóa lượt điểm danh bấm nhầm (Chỉ Quản lý)
app.delete('/api/attendance/:id', requireAuth, requireManager, (req, res) => {
  const logId = Number(req.params.id);
  const data = readData();
  if (!Array.isArray(data.carmel_gps_attendance)) data.carmel_gps_attendance = [];

  const target = data.carmel_gps_attendance.find(item => item.id === logId);
  if (!target) {
    return res.status(404).json({ success: false, message: 'Không tìm thấy lượt điểm danh!' });
  }

  data.carmel_gps_attendance = data.carmel_gps_attendance.filter(item => item.id !== logId);
  logActivity(data, req.auth.name, 'Xóa điểm danh', `Đã xóa lượt điểm danh của ${target.staff} (${target.date} ${target.time})`);
  writeData(data);

  res.json({ success: true });
});
// 11. Doanh thu
app.post('/api/revenue', requireAuth, requireManager, (req, res) => {
  const { date, record, actor } = req.body;
  const data = readData();
  data.revenue[date] = record;
  data.carmel_revenue_records[date] = record;
  logActivity(data, actor, 'Nhập doanh thu', `Ngày ${date}: ${record.total.toLocaleString('vi-VN')} đ`);
  writeData(data);
  res.json({ success: true });
});

// 12. Chi phí
app.delete('/api/revenue/:date', requireAuth, requireManager, (req, res) => {
  const date = req.params.date;
  const actor = req.auth.name;
  const data = readData();
  if (!data.revenue[date] && !data.carmel_revenue_records[date]) {
    return res.status(404).json({ success: false, message: 'Không tìm thấy dữ liệu doanh thu!' });
  }
  delete data.revenue[date];
  delete data.carmel_revenue_records[date];
  logActivity(data, actor, 'Xóa doanh thu', `Ngày ${date}`);
  writeData(data);
  res.json({ success: true });
});

app.post('/api/expenses', requireAuth, requireManager, (req, res) => {
  const { item, actor } = req.body;
  const data = readData();
  data.expenses.push(item);
  data.carmel_expense_records.push(item);
  logActivity(data, actor, 'Thêm khoản chi', `${item.name} (${item.cost.toLocaleString('vi-VN')} đ)`);
  writeData(data);
  res.json({ success: true });
});

app.delete('/api/expenses/:id', requireAuth, requireManager, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const actor = req.query.actor || 'Quản lý';
  const data = readData();
  const deletedItem = data.expenses.find(i => i.id === id);
  data.expenses = data.expenses.filter(i => i.id !== id);
  data.carmel_expense_records = data.carmel_expense_records.filter(i => i.id !== id);
  logActivity(data, actor, 'Xóa khoản chi', deletedItem ? deletedItem.name : `ID: #${id}`);
  writeData(data);
  res.json({ success: true });
});

app.get('/api/logs', requireAuth, requireManager, (req, res) => {
  res.json(readData().auditLogs);
});

// ====================================================
// 3. HỆ THỐNG THÔNG BÁO ĐẨY 2 CHIỀU & DEEP-LINK TAB
// ====================================================
const publicVapidKey = process.env.VAPID_PUBLIC_KEY;
const privateVapidKey = process.env.VAPID_PRIVATE_KEY;
if (!publicVapidKey || !privateVapidKey) {
  console.error('❌ Thiếu biến môi trường VAPID_PUBLIC_KEY hoặc VAPID_PRIVATE_KEY');
  process.exit(1);
}

webpush.setVapidDetails(
  'mailto:carmelcoffee@gmail.com',
  publicVapidKey,
  privateVapidKey
);

// HÀM GỬI THÔNG BÁO ĐẾN ĐÚNG NHÓM ĐỐI TƯỢNG VÀ KÈM URL TAB ĐÍCH
async function sendPushToTargets(filterFn, title, message, targetUrl = '/dashboard.html') {
  const payload = JSON.stringify({ title, body: message, url: targetUrl });
  const data = readData();
  const subs = Array.isArray(data.pushSubscriptions) ? data.pushSubscriptions : [];
  const matchedSubs = subs.filter(filterFn);

  const results = await Promise.allSettled(matchedSubs.map(async subObj => {
    const subTarget = subObj.subscription ? subObj.subscription : subObj;
    // urgency high: điện thoại đang khóa màn hình vẫn được đánh thức; TTL: giữ tối đa 1 ngày nếu máy mất mạng
    await webpush.sendNotification(subTarget, payload, { TTL: 86400, urgency: 'high' });
    console.log(`✅ Đã gửi Push [${title}] tới ${subObj.actor} (${subObj.role})`);
  }));

  const invalidEndpoints = new Set();
  let successCount = 0;
  let failureCount = 0;

  results.forEach((result, index) => {
    if (result.status === 'fulfilled') {
      successCount++;
      return;
    }

    failureCount++;
    const err = result.reason || {};
    const subObj = matchedSubs[index];
    const subTarget = subObj.subscription ? subObj.subscription : subObj;
    console.error('❌ Lỗi gửi Push:', err.statusCode, err.body || err.message);

    if ([403, 404, 410].includes(err.statusCode)) {
      invalidEndpoints.add(subTarget.endpoint);
    }
  });

  if (invalidEndpoints.size > 0) {
    data.pushSubscriptions = subs.filter(subObj => {
      const subTarget = subObj.subscription ? subObj.subscription : subObj;
      return !invalidEndpoints.has(subTarget.endpoint);
    });
    writeData(data);
  }

  return { matched: matchedSubs.length, success: successCount, failed: failureCount };
}

app.get('/api/vapid-public-key', (req, res) => {
  res.json({ publicKey: process.env.VAPID_PUBLIC_KEY });
});

// API nhận đăng ký thiết bị (Lưu cả Quản lý và Nhân viên kèm tên tài khoản)
app.post('/api/subscribe', requireAuth, (req, res) => {
  const { subscription } = req.body;
  const role = req.auth.role;
  const actor = req.auth.name;
  const data = readData();
  if (!Array.isArray(data.pushSubscriptions)) data.pushSubscriptions = [];

  const subData = subscription || req.body;
  const endpoint = subData.endpoint;

  if (!endpoint || !subData.keys) {
    return res.status(400).json({ success: false, message: 'Subscription Push không hợp lệ!' });
  }

  if (endpoint && role && actor) {
    // Giữ một subscription mới nhất cho mỗi endpoint và không lưu trùng cùng người/thiết bị.
    data.pushSubscriptions = data.pushSubscriptions.filter(s => {
      const oldSub = s.subscription ? s.subscription : s;
      const sameEndpoint = oldSub.endpoint === endpoint;
      const sameUserAndDevice = s.actor === actor && oldSub.endpoint === endpoint;
      return !sameEndpoint && !sameUserAndDevice;
    });

    data.pushSubscriptions.push({
      subscription: subData,
      role: role,
      actor: actor,
      subscribedAt: Date.now()
    });
    writeData(data);
    console.log(`📲 Đã gắn thiết bị cho ${actor} (${role})`);
  }

  res.status(201).json({ success: true });
});

// API hủy đăng ký Push khi bấm Đăng xuất
app.post('/api/unsubscribe', requireAuth, (req, res) => {
  const { endpoint } = req.body;
  const data = readData();

  if (endpoint && Array.isArray(data.pushSubscriptions)) {
    data.pushSubscriptions = data.pushSubscriptions.filter(s => {
      const ep = s.subscription ? s.subscription.endpoint : s.endpoint;
      return ep !== endpoint;
    });
    writeData(data);
    console.log('🔕 Đã gỡ thiết bị khỏi danh sách nhận thông báo');
  }

  res.json({ success: true });
});

app.post('/api/test-notify', requireAuth, requireManager, async (req, res) => {
  const result = await sendPushToTargets(
    s => s.role === 'manager',
    'Carmel Coffee ☕',
    '🔔 Thông báo thử nghiệm: Kết nối thành công!',
    '/dashboard.html?tab=tab-schedule'
  );
  res.json({ success: true, push: result });
});
app.get('/ping', (req, res) => {
  res.status(200).send('OK');
});
// ====================================================
// 4. KHỞI CHẠY SERVER
// ====================================================
async function startServer() {
  try {
    await mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 10000 });
    console.log('✅ Đã kết nối Cloud Database (MongoDB) thành công!');

    await initDatabase();
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`====================================================`);
      console.log(`🚀 Máy chủ Carmel Coffee đang chạy trên Port ${PORT}`);
      console.log(`====================================================`);
    });
  } catch (err) {
    console.error('❌ Không thể kết nối MongoDB:', err.message || err);
    process.exit(1);
  }
}

startServer();