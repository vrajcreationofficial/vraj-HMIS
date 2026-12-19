/**
 * Vraj Creation – Supplier & Indent Management System
 * Backend: API-Only Google Apps Script (NO Index.html required)
 * Database: Google Sheets (via DB_ID Script Property or active spreadsheet)
 * Storage: Private Google Drive folders
 */

const TZ = "Asia/Kolkata";
const SHEETS = {
  USERS: "Users",
  INDENTS: "Indents",
  SUBMISSIONS: "Submissions",
  NOTIFICATIONS: "Notifications",
  SESSIONS: "Sessions",
  ACTIVITY_LOGS: "ActivityLogs",
  SHIPPING_LABELS: "ShippingLabels",
  SETTINGS: "Settings"
};

const HEADERS = {
  Users: ["userId","role","fullName","businessName","email","mobile","whatsapp","designation","category","gstNumber","address","passwordHash","passwordSalt","whatsappConsent","profilePhotoFileId","status","createdAt","updatedAt","approvedBy"],
  Indents: ["indentId","createdAt","updatedAt","adminId","adminName","adminEmail","adminMobile","adminDesignation","supplierId","supplierName","supplierBusinessName","supplierCategory","supplierEmail","supplierWhatsapp","supplierAddress","articleName","referencePhotoFileId","length","breadth","height","quantity","rate","totalAmount","instructions","status","rejectionReason","isRemoved","editedBy","lastEditSummary"],
  Submissions: ["submissionId","indentId","supplierId","stage","actualLength","actualBreadth","actualHeight","frontPhotoFileId","backPhotoFileId","leftPhotoFileId","rightPhotoFileId","description","reviewStatus","rejectionReason","reviewedBy","reviewedAt","createdAt"],
  Notifications: ["notificationId","userId","channel","title","message","deliveryStatus","createdAt","isRead"],
  Sessions: ["tokenHash","userId","role","createdAt","expiresAt"],
  ActivityLogs: ["logId","timestamp","userId","userEmail","action","details"],
  ShippingLabels: ["labelId","indentId","fileId","uploadedBy","createdAt"],
  Settings: ["key","value","updatedAt"]
};

// ---------------- Spreadsheet Menu & Setup ----------------
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("Vraj Creation")
    .addItem("Setup / Verify Database", "setup")
    .addItem("Approve First Pending Admin", "approveFirstAdmin")
    .addToUi();
}

function getDB_() {
  const props = PropertiesService.getScriptProperties();
  const dbId = props.getProperty("DB_ID");
  if (dbId) return SpreadsheetApp.openById(dbId);
  return SpreadsheetApp.getActiveSpreadsheet();
}

/**
 * Idempotent database setup – never erases existing rows.
 */
function setup() {
  const ss = getDB_();
  Object.keys(HEADERS).forEach(function (name) {
    let sheet = ss.getSheetByName(name);
    if (!sheet) {
      sheet = ss.insertSheet(name);
      sheet.getRange(1, 1, 1, HEADERS[name].length).setValues([HEADERS[name]]);
      sheet.setFrozenRows(1);
    } else if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, HEADERS[name].length).setValues([HEADERS[name]]);
      sheet.setFrozenRows(1);
    }
  });
  ensureDriveFolder_("VrajCreation_Private_Files");
  return { success: true, message: "Database setup verified." };
}

/**
 * Owner-only first Admin approval function (run from Script Editor or Sheet Menu).
 */
function approveFirstAdmin() {
  const sheet = getDB_().getSheetByName(SHEETS.USERS);
  const data = sheet.getDataRange().getValues();
  const headers = data[0];
  const roleIdx = headers.indexOf("role");
  const statusIdx = headers.indexOf("status");
  const approvedIdx = headers.indexOf("approvedBy");
  for (let i = 1; i < data.length; i++) {
    if (data[i][roleIdx] === "admin" && data[i][statusIdx] === "Pending") {
      sheet.getRange(i + 1, statusIdx + 1).setValue("Active");
      sheet.getRange(i + 1, approvedIdx + 1).setValue("SheetOwner");
      Logger.log("Approved first Admin: " + data[i][headers.indexOf("email")]);
      return { success: true, email: data[i][headers.indexOf("email")] };
    }
  }
  return { success: false, message: "No pending Admin accounts found." };
}

// ---------------- Security Helpers ----------------
function sanitizeCell_(v) {
  let s = String(v == null ? "" : v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return s;
}

function hashPassword_(password, salt) {
  let digest = password + ":" + salt;
  for (let i = 0; i < 1000; i++) {
    const raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, digest, Utilities.Charset.UTF_8);
    digest = Utilities.base64Encode(raw);
  }
  return digest;
}

function generateSalt_() {
  return Utilities.getUuid().replace(/-/g, "");
}

function nowIST_() {
  return Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd'T'HH:mm:ssXXX");
}

function ensureDriveFolder_(name) {
  const it = DriveApp.getFoldersByName(name);
  if (it.hasNext()) return it.next();
  return DriveApp.createFolder(name);
}

function saveBase64File_(dataUrl, fileName) {
  if (!dataUrl || dataUrl.indexOf("data:") !== 0) return "";
  const parts = dataUrl.split(",");
  const meta = parts[0];
  const mime = (meta.match(/data:(.*?);base64/) || [])[1] || "image/webp";
  const bytes = Utilities.base64Decode(parts[1]);
  const folder = ensureDriveFolder_("VrajCreation_Private_Files");
  const blob = Utilities.newBlob(bytes, mime, fileName);
  const file = folder.createFile(blob);
  file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
  return file.getId();
}

function readSheetObjects_(name) {
  const sheet = getDB_().getSheetByName(name);
  if (!sheet || sheet.getLastRow() < 2) return [];
  const data = sheet.getDataRange().getValues();
  const headers = data[0];
  return data.slice(1).map(function (row) {
    const obj = {};
    headers.forEach(function (h, i) { obj[h] = row[i]; });
    return obj;
  });
}

function appendRowObject_(name, obj) {
  const sheet = getDB_().getSheetByName(name);
  const headers = HEADERS[name];
  const row = headers.map(function (h) { return sanitizeCell_(obj[h] !== undefined ? obj[h] : ""); });
  sheet.appendRow(row);
}

function logActivity_(userId, userEmail, action, details) {
  appendRowObject_(SHEETS.ACTIVITY_LOGS, {
    logId: "LOG-" + Utilities.getUuid().slice(0, 8),
    timestamp: nowIST_(),
    userId: userId || "",
    userEmail: userEmail || "",
    action: action,
    details: details || ""
  });
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// ---------------- HTTP Entry Points ----------------
function doGet(e) {
  return jsonOut_({
    success: true,
    service: "Vraj Creation Supplier & Indent Management API",
    timezone: TZ,
    timestamp: nowIST_(),
    message: "API is running."
  });
}

function doPost(e) {
  try {
    setup();
    const req = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    const action = req.action || "";
    const token = req.token || "";
    const payload = req.payload || {};

    // Public endpoints
    if (action === "health") return jsonOut_({ success: true, message: "API Healthy" });
    if (action === "registerAdmin") return jsonOut_(registerAdmin_(payload));
    if (action === "registerSupplier") return jsonOut_(registerSupplier_(payload));
    if (action === "login") return jsonOut_(login_(payload));

    // Authenticated endpoints
    const session = validateSession_(token);
    if (!session) return jsonOut_({ success: false, code: "AUTH_REQUIRED", message: "Session expired or invalid." });

    const user = getUserById_(session.userId);
    if (!user || user.status !== "Active") return jsonOut_({ success: false, code: "AUTH_REQUIRED", message: "Account disabled or pending." });

    if (action === "validateSession") return jsonOut_({ success: true, data: { user: stripSensitive_(user) } });
    if (action === "logout") return jsonOut_(logout_(token));
    if (action === "testConnection") return jsonOut_({ success: true, message: "Google Sheets connected." });
    if (action === "getDashboard") return jsonOut_(getDashboard_(user));
    if (action === "getIndents") return jsonOut_(getIndents_(user, payload));
    if (action === "getIndentDetails") return jsonOut_(getIndentDetails_(user, payload));
    if (action === "getNotifications") return jsonOut_(getNotifications_(user));

    // Supplier submission
    if (action === "submitFourPhotos") return jsonOut_(submitFourPhotos_(user, payload));

    // Admin-only endpoints
    if (user.role !== "admin") return jsonOut_({ success: false, message: "Admin authorization required." });

    if (action === "createIndent") return jsonOut_(createIndent_(user, payload));
    if (action === "createBulkIndents") return jsonOut_(createBulkIndents_(user, payload));
    if (action === "removeIndent") return jsonOut_(removeIndent_(user, payload));
    if (action === "approveSubmission") return jsonOut_(approveSubmission_(user, payload));
    if (action === "rejectSubmission") return jsonOut_(rejectSubmission_(user, payload));
    if (action === "assignNextSupplier") return jsonOut_(assignNextSupplier_(user, payload));
    if (action === "getUsers") return jsonOut_(getUsers_(payload));
    if (action === "approveAccount") return jsonOut_(setUserStatus_(user, payload.userId, "Active"));
    if (action === "deactivateAccount") return jsonOut_(setUserStatus_(user, payload.userId, "Disabled"));
    if (action === "dailyReport") return jsonOut_(dailyReport_(payload));
    if (action === "monthlyReport") return jsonOut_(monthlyReport_(payload));
    if (action === "getActivityLogs") return jsonOut_({ success: true, data: readSheetObjects_(SHEETS.ACTIVITY_LOGS).reverse().slice(0, 150) });

    return jsonOut_({ success: false, message: "Unknown action: " + action });
  } catch (err) {
    return jsonOut_({ success: false, message: err.message || "Internal server error" });
  }
}

// ---------------- Auth & Users ----------------
function stripSensitive_(u) {
  const c = Object.assign({}, u);
  delete c.passwordHash;
  delete c.passwordSalt;
  return c;
}

function getUserById_(id) {
  return readSheetObjects_(SHEETS.USERS).find(function (u) { return u.userId === id; }) || null;
}

function registerAdmin_(p) {
  const email = String(p.email || "").trim().toLowerCase();
  if (!p.fullName || !email || !p.password) return { success: false, message: "Missing required fields." };
  const users = readSheetObjects_(SHEETS.USERS);
  if (users.some(function (u) { return String(u.email).toLowerCase() === email; })) {
    return { success: false, message: "Email is already registered." };
  }
  const userId = "ADM-" + Utilities.getUuid().slice(0, 8).toUpperCase();
  const salt = generateSalt_();
  const fileId = saveBase64File_(p.photoDataUrl, userId + "_profile.webp");
  appendRowObject_(SHEETS.USERS, {
    userId: userId, role: "admin", fullName: p.fullName, businessName: "Vraj Creation",
    email: email, mobile: p.mobile || "", whatsapp: p.mobile || "", designation: p.designation || "",
    category: "Admin", gstNumber: "", address: p.address || "",
    passwordHash: hashPassword_(p.password, salt), passwordSalt: salt,
    whatsappConsent: "false", profilePhotoFileId: fileId, status: "Pending",
    createdAt: nowIST_(), updatedAt: nowIST_(), approvedBy: ""
  });
  logActivity_(userId, email, "ADMIN_REGISTER", "New Admin registered (Pending approval).");
  return { success: true, message: "Registration Successful. Your Admin account is awaiting approval." };
}

function registerSupplier_(p) {
  const email = String(p.email || "").trim().toLowerCase();
  if (!p.fullName || !p.businessName || !email || !p.password) return { success: false, message: "Missing required fields." };
  const users = readSheetObjects_(SHEETS.USERS);
  if (users.some(function (u) { return String(u.email).toLowerCase() === email; })) {
    return { success: false, message: "Email is already registered." };
  }
  const userId = "SUP-" + Utilities.getUuid().slice(0, 8).toUpperCase();
  const salt = generateSalt_();
  appendRowObject_(SHEETS.USERS, {
    userId: userId, role: "supplier", fullName: p.fullName, businessName: p.businessName,
    email: email, mobile: p.whatsapp || "", whatsapp: p.whatsapp || "", designation: p.category || "",
    category: p.category || "", gstNumber: p.gstNumber || "", address: p.address || "",
    passwordHash: hashPassword_(p.password, salt), passwordSalt: salt,
    whatsappConsent: p.whatsappConsent ? "true" : "false", profilePhotoFileId: "", status: "Pending",
    createdAt: nowIST_(), updatedAt: nowIST_(), approvedBy: ""
  });
  logActivity_(userId, email, "SUPPLIER_REGISTER", "New Supplier registered: " + p.businessName);
  return { success: true, message: "Registration Successful. Account awaiting Admin approval." };
}

function login_(p) {
  const email = String(p.email || "").trim().toLowerCase();
  const password = String(p.password || "");
  const cache = CacheService.getScriptCache();
  const rateKey = "rl_" + email;
  const attempts = Number(cache.get(rateKey) || 0);
  if (attempts >= 8) return { success: false, message: "Too many login attempts. Please wait 5 minutes." };

  const user = readSheetObjects_(SHEETS.USERS).find(function (u) { return String(u.email).toLowerCase() === email; });
  if (!user || hashPassword_(password, user.passwordSalt) !== user.passwordHash) {
    cache.put(rateKey, String(attempts + 1), 300);
    return { success: false, message: "Invalid Email or Password" };
  }
  if (user.status === "Pending") return { success: false, message: "Account Awaiting Approval" };
  if (user.status !== "Active") return { success: false, message: "Account Disabled" };

  cache.remove(rateKey);
  const rawToken = Utilities.getUuid() + Utilities.getUuid();
  const tokenHash = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, rawToken));
  const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 7).toISOString();
  appendRowObject_(SHEETS.SESSIONS, { tokenHash: tokenHash, userId: user.userId, role: user.role, createdAt: nowIST_(), expiresAt: expiresAt });
  logActivity_(user.userId, user.email, "LOGIN", "User logged in.");
  return { success: true, message: "Login Successful", data: { token: rawToken, user: stripSensitive_(user) } };
}

function validateSession_(rawToken) {
  if (!rawToken) return null;
  const tokenHash = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, rawToken));
  const sessions = readSheetObjects_(SHEETS.SESSIONS);
  const now = Date.now();
  return sessions.find(function (s) { return s.tokenHash === tokenHash && new Date(s.expiresAt).getTime() > now; }) || null;
}

function logout_(rawToken) {
  return { success: true, message: "Logged out." };
}

function getUsers_(p) {
  const list = readSheetObjects_(SHEETS.USERS)
    .filter(function (u) { return !p.role || u.role === p.role; })
    .map(stripSensitive_);
  return { success: true, data: list };
}

function setUserStatus_(admin, targetUserId, newStatus) {
  const sheet = getDB_().getSheetByName(SHEETS.USERS);
  const data = sheet.getDataRange().getValues();
  const h = data[0];
  const idIdx = h.indexOf("userId"), stIdx = h.indexOf("status"), apIdx = h.indexOf("approvedBy"), upIdx = h.indexOf("updatedAt");
  for (let i = 1; i < data.length; i++) {
    if (data[i][idIdx] === targetUserId) {
      sheet.getRange(i + 1, stIdx + 1).setValue(newStatus);
      sheet.getRange(i + 1, upIdx + 1).setValue(nowIST_());
      if (newStatus === "Active") sheet.getRange(i + 1, apIdx + 1).setValue(admin.email);
      logActivity_(admin.userId, admin.email, "USER_STATUS", targetUserId + " -> " + newStatus);
      return { success: true, message: "Account updated to " + newStatus };
    }
  }
  return { success: false, message: "User not found." };
}

// ---------------- Indents & Workflow ----------------
function nextIndentId_() {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const indents = readSheetObjects_(SHEETS.INDENTS);
    const num = indents.length + 1;
    return "VC-IND-" + String(num).padStart(6, "0");
  } finally {
    lock.releaseLock();
  }
}

function createIndent_(admin, p) {
  const sup = getUserById_(p.supplierId);
  if (!sup) return { success: false, message: "Selected supplier not found." };
  if (!p.articleName) return { success: false, message: "Please Enter Article Name" };
  const l = Number(p.length), b = Number(p.breadth), h = Number(p.height), qty = Number(p.quantity), rate = Number(p.rate);
  if (!(l > 0 && b > 0 && h > 0)) return { success: false, message: "Invalid Dimensions" };
  if (!(qty > 0 && rate >= 0)) return { success: false, message: "Invalid Quantity or Rate" };

  const indentId = nextIndentId_();
  const fileId = p.photoDataUrl ? saveBase64File_(p.photoDataUrl, indentId + "_ref.webp") : "";
  const totalAmount = qty * rate;
  const now = nowIST_();

  appendRowObject_(SHEETS.INDENTS, {
    indentId: indentId, createdAt: now, updatedAt: now,
    adminId: admin.userId, adminName: admin.fullName, adminEmail: admin.email, adminMobile: admin.mobile, adminDesignation: admin.designation,
    supplierId: sup.userId, supplierName: sup.fullName, supplierBusinessName: sup.businessName, supplierCategory: sup.category, supplierEmail: sup.email, supplierWhatsapp: sup.whatsapp, supplierAddress: sup.address,
    articleName: p.articleName, referencePhotoFileId: fileId,
    length: l, breadth: b, height: h, quantity: qty, rate: rate, totalAmount: totalAmount,
    instructions: p.instructions || "", status: "Assigned", rejectionReason: "", isRemoved: "false", editedBy: "", lastEditSummary: ""
  });
  logActivity_(admin.userId, admin.email, "CREATE_INDENT", indentId + " (" + p.articleName + ")");
  sendNotification_(sup.userId, sup.email, "New Indent Assigned: " + indentId, "Article: " + p.articleName + " | Qty: " + qty);
  return { success: true, message: "Indent Created Successfully", data: { indentId: indentId } };
}

function createBulkIndents_(admin, p) {
  const items = p.items || [];
  if (!items.length) return { success: false, message: "No articles provided." };
  const created = [];
  items.forEach(function (it) {
    const r = createIndent_(admin, Object.assign({}, it, { supplierId: p.supplierId, supplierCategory: p.supplierCategory }));
    if (r.success) created.push(r.data.indentId);
  });
  return { success: true, message: created.length + " Indent(s) Created Successfully", data: { indentIds: created } };
}

function getIndents_(user, p) {
  let list = readSheetObjects_(SHEETS.INDENTS);
  if (!(p && p.includeRemoved)) list = list.filter(function (i) { return String(i.isRemoved) !== "true"; });
  if (user.role !== "admin") list = list.filter(function (i) { return i.supplierId === user.userId; });
  return { success: true, data: list.reverse() };
}

function getIndentDetails_(user, p) {
  const ind = readSheetObjects_(SHEETS.INDENTS).find(function (i) { return i.indentId === p.indentId; });
  if (!ind) return { success: false, message: "Indent not found." };
  if (user.role !== "admin" && ind.supplierId !== user.userId) return { success: false, message: "Unauthorized." };
  const subs = readSheetObjects_(SHEETS.SUBMISSIONS).filter(function (s) { return s.indentId === p.indentId; });
  return { success: true, data: { indent: ind, submissions: subs } };
}

function updateIndentField_(indentId, updates) {
  const sheet = getDB_().getSheetByName(SHEETS.INDENTS);
  const data = sheet.getDataRange().getValues();
  const h = data[0];
  const idIdx = h.indexOf("indentId");
  for (let i = 1; i < data.length; i++) {
    if (data[i][idIdx] === indentId) {
      Object.keys(updates).forEach(function (k) {
        const col = h.indexOf(k);
        if (col >= 0) sheet.getRange(i + 1, col + 1).setValue(sanitizeCell_(updates[k]));
      });
      sheet.getRange(i + 1, h.indexOf("updatedAt") + 1).setValue(nowIST_());
      return true;
    }
  }
  return false;
}

function removeIndent_(admin, p) {
  updateIndentField_(p.indentId, { isRemoved: "true", status: "Removed", editedBy: admin.email });
  logActivity_(admin.userId, admin.email, "REMOVE_INDENT", p.indentId);
  return { success: true, message: "Indent removed (soft-deleted)." };
}

function submitFourPhotos_(user, p) {
  const ind = readSheetObjects_(SHEETS.INDENTS).find(function (i) { return i.indentId === p.indentId; });
  if (!ind || ind.supplierId !== user.userId) return { success: false, message: "Unauthorized or indent not found." };
  const subId = "SUB-" + Utilities.getUuid().slice(0, 8).toUpperCase();
  appendRowObject_(SHEETS.SUBMISSIONS, {
    submissionId: subId, indentId: p.indentId, supplierId: user.userId, stage: user.category || "Manufacturing",
    actualLength: p.actualLength || "", actualBreadth: p.actualBreadth || "", actualHeight: p.actualHeight || "",
    frontPhotoFileId: saveBase64File_(p.frontPhoto, subId + "_front.webp"),
    backPhotoFileId: saveBase64File_(p.backPhoto, subId + "_back.webp"),
    leftPhotoFileId: saveBase64File_(p.leftPhoto, subId + "_left.webp"),
    rightPhotoFileId: saveBase64File_(p.rightPhoto, subId + "_right.webp"),
    description: p.description || "", reviewStatus: "Pending", rejectionReason: "", reviewedBy: "", reviewedAt: "", createdAt: nowIST_()
  });
  updateIndentField_(p.indentId, { status: "Pending Admin Approval", rejectionReason: "" });
  logActivity_(user.userId, user.email, "SUBMIT_WORK", p.indentId);
  return { success: true, message: "Work Submitted Successfully" };
}

function approveSubmission_(admin, p) {
  const ind = readSheetObjects_(SHEETS.INDENTS).find(function (i) { return i.indentId === p.indentId; });
  if (!ind) return { success: false, message: "Indent not found." };
  const newStatus = ind.supplierCategory === "Packer" ? "Completed" : "Approved";
  updateIndentField_(p.indentId, { status: newStatus, editedBy: admin.email });
  logActivity_(admin.userId, admin.email, "APPROVE_INDENT", p.indentId + " -> " + newStatus);
  return { success: true, message: "Indent " + newStatus + " Successfully" };
}

function rejectSubmission_(admin, p) {
  if (!p.reason) return { success: false, message: "Rejection reason required." };
  updateIndentField_(p.indentId, { status: "Correction Required", rejectionReason: p.reason, editedBy: admin.email });
  logActivity_(admin.userId, admin.email, "REJECT_INDENT", p.indentId + ": " + p.reason);
  return { success: true, message: "Indent returned for correction." };
}

function assignNextSupplier_(admin, p) {
  const sup = getUserById_(p.nextSupplierId);
  if (!sup) return { success: false, message: "Next supplier not found." };
  const st = p.nextStage === "Painter" ? "Painter Assigned" : (p.nextStage === "Packer" ? "Packing Assigned" : "Assigned");
  updateIndentField_(p.indentId, {
    supplierId: sup.userId, supplierName: sup.fullName, supplierBusinessName: sup.businessName,
    supplierCategory: sup.category, supplierEmail: sup.email, supplierWhatsapp: sup.whatsapp, supplierAddress: sup.address,
    status: st, editedBy: admin.email
  });
  logActivity_(admin.userId, admin.email, "FORWARD_INDENT", p.indentId + " -> " + sup.businessName + " (" + st + ")");
  sendNotification_(sup.userId, sup.email, "Indent Assigned: " + p.indentId, "Please check your Vraj Creation portal.");
  return { success: true, message: "Indent Forwarded Successfully" };
}

// ---------------- Reports & Dashboard ----------------
function getDashboard_(user) {
  const all = readSheetObjects_(SHEETS.INDENTS).filter(function (i) { return String(i.isRemoved) !== "true"; });
  const todayStr = Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd");
  const monthStr = todayStr.slice(0, 7);
  let todayAmount = 0, monthlyAmount = 0, totalQty = 0, todayIndents = 0, monthlyIndents = 0;
  let assigned = 0, inProg = 0, pending = 0, approved = 0, rejected = 0, completed = 0;
  all.forEach(function (i) {
    const dt = String(i.createdAt || "").slice(0, 10);
    const amt = Number(i.totalAmount) || 0;
    totalQty += Number(i.quantity) || 0;
    if (dt === todayStr) { todayIndents++; todayAmount += amt; }
    if (dt.slice(0, 7) === monthStr) { monthlyIndents++; monthlyAmount += amt; }
    const s = String(i.status || "");
    if (s === "Assigned") assigned++;
    else if (s.indexOf("Progress") >= 0) inProg++;
    else if (s.indexOf("Pending") >= 0) pending++;
    else if (s === "Approved") approved++;
    else if (s === "Rejected" || s === "Correction Required") rejected++;
    else if (s === "Completed") completed++;
  });
  const totalSuppliers = readSheetObjects_(SHEETS.USERS).filter(function (u) { return u.role === "supplier" && u.status === "Active"; }).length;
  return {
    success: true,
    data: {
      stats: { totalIndents: all.length, todayIndents: todayIndents, monthlyIndents: monthlyIndents, assignedIndents: assigned, inProgress: inProg, pendingApprovals: pending, approvedIndents: approved, rejectedIndents: rejected, completedIndents: completed, totalSuppliers: totalSuppliers, totalQuantity: totalQty, todayAmount: todayAmount, monthlyAmount: monthlyAmount },
      recentIndents: all.slice(-10).reverse()
    }
  };
}

function dailyReport_(p) {
  const target = p.date || Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd");
  const list = readSheetObjects_(SHEETS.INDENTS).filter(function (i) {
    return String(i.isRemoved) !== "true" && String(i.createdAt || "").slice(0, 10) === target;
  });
  let totalAmount = 0, totalQty = 0, completed = 0;
  list.forEach(function (i) { totalAmount += Number(i.totalAmount) || 0; totalQty += Number(i.quantity) || 0; if (i.status === "Completed") completed++; });
  return { success: true, data: { summary: { totalIndents: list.length, totalQuantity: totalQty, totalAmount: totalAmount, completed: completed }, indents: list } };
}

function monthlyReport_(p) {
  const prefix = p.year + "-" + String(p.month).padStart(2, "0");
  const list = readSheetObjects_(SHEETS.INDENTS).filter(function (i) {
    return String(i.isRemoved) !== "true" && String(i.createdAt || "").slice(0, 7) === prefix;
  });
  let assignedAmt = 0, completedAmt = 0, totalQty = 0;
  list.forEach(function (i) {
    const a = Number(i.totalAmount) || 0;
    assignedAmt += a;
    totalQty += Number(i.quantity) || 0;
    if (i.status === "Completed") completedAmt += a;
  });
  return { success: true, data: { summary: { totalIndents: list.length, totalQuantity: totalQty, assignedAmount: assignedAmt, completedAmount: completedAmt }, indents: list } };
}

// ---------------- Notifications ----------------
function sendNotification_(userId, email, title, message) {
  appendRowObject_(SHEETS.NOTIFICATIONS, {
    notificationId: "NTF-" + Utilities.getUuid().slice(0, 8),
    userId: userId, channel: "in-app+email", title: title, message: message,
    deliveryStatus: "Sent", createdAt: nowIST_(), isRead: "false"
  });
  if (email) {
    try { MailApp.sendEmail(email, title, message); } catch (e) {}
  }
}

function getNotifications_(user) {
  const list = readSheetObjects_(SHEETS.NOTIFICATIONS).filter(function (n) { return n.userId === user.userId; });
  return { success: true, data: list.reverse().slice(0, 50) };
}
