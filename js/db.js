// ============================================================
// طبقة البيانات — كل التعامل مع التخزين من هنا وبس.
//
// قواعد ثابتة في النظام كله:
//  • كل مبلغ بالقرش (عدد صحيح) — مفيش كسور عشوائية.
//  • كل وزن بالجرام (عدد صحيح).
//  • سعر الكيلو بيتحسب أوتوماتيك = سعر الشكارة ÷ وزن الشكارة.
//  • أي حركة بتغيّر مخزون أو فلوس بتتكتب في transaction واحدة:
//    يا تتكتب كلها، يا متتكتبش خالص.
// ============================================================

import {
  app, auth, db, collection, doc, getDoc, getDocs, setDoc, updateDoc,
  deleteDoc, query, where, orderBy, limit, onSnapshot, serverTimestamp,
  runTransaction, writeBatch, Timestamp, signInWithEmailAndPassword,
  signOut, onAuthStateChanged, setPersistence, browserLocalPersistence,
  createUserWithEmailAndPassword
} from "./backend.js?b=2026-12-30d";

export {
  app, auth, db, collection, doc, getDoc, getDocs, setDoc, updateDoc,
  deleteDoc, query, where, orderBy, limit, onSnapshot, serverTimestamp,
  runTransaction, writeBatch, Timestamp, signInWithEmailAndPassword,
  signOut, onAuthStateChanged, setPersistence, browserLocalPersistence,
  createUserWithEmailAndPassword
};

// أسماء المجموعات — مكان واحد يتعدّل منه
export const COL = {
  users: "users",
  invites: "invites",
  roles: "roles",
  warehouses: "warehouses",
  suppliers: "suppliers",
  customers: "customers",
  items: "items",
  stock: "stock",
  serials: "serials",
  purchases: "purchases",
  sales: "sales",
  returns: "returns",
  drafts: "drafts",
  payments: "payments",
  stocktakes: "stocktakes",
  itemMoves: "itemMoves",
  cash: "cashMovements",
  meta: "meta"
};

// ============================================================
// دوال حسابية صغيرة
// ============================================================
// سعر الكيلو بالقرش من سعر الشكارة ووزنها بالجرام
export function kiloPrice(sackPricePiastres, sackWeightGrams) {
  if (!sackWeightGrams) return 0;
  return Math.round((sackPricePiastres * 1000) / sackWeightGrams);
}
// قيمة وزن معين بسعر الكيلو
export function valueOfWeight(weightGrams, kiloPricePiastres) {
  return Math.round((weightGrams * kiloPricePiastres) / 1000);
}

// ============================================================
// وحدات الصنف — الشيكارة أساس كل الكميات، والكيلو وجنبه أي وحدة تانية.
// الوحدات بيانات على الصنف نفسه (units)، مش مكتوبة في الكود،
// فأي وحدة جديدة تتضاف من شاشة الصنف من غير أي تعديل في البرنامج.
// ============================================================
export function itemUnits(item) {
  const out = [];
  const sackGrams = Number((item && item.sackWeightGrams) || 0);
  if (sackGrams > 0) out.push({ key: "sack", name: "شيكارة", grams: sackGrams });
  out.push({ key: "kg", name: "كجم", grams: 1000 });
  const list = Array.isArray(item && item.units) ? item.units : [];
  for (const u of list) {
    const key = u && u.key ? String(u.key) : "";
    const grams = Number(u && u.grams);
    if (!key || !(grams > 0) || out.some((x) => x.key === key)) continue;
    out.push({ key, name: u.name || key, grams });
  }
  return out;
}
// وحدة معينة من وحدات الصنف (بترجع الشيكارة لو المفتاح مش موجود)
export function itemUnit(item, key) {
  const units = itemUnits(item);
  return units.find((u) => u.key === key) || units[0];
}
// الوحدة الافتراضية للصنف: اللي بتتعرض بيها الكميات
export function itemDefaultUnit(item) {
  const units = itemUnits(item);
  const key = item && item.defaultUnit;
  return units.find((u) => u.key === key) || units[0];
}
// كمية بالجرام → رقم بالوحدة
export function qtyInUnit(grams, unit) {
  if (!unit || !unit.grams) return 0;
  return Number(grams || 0) / unit.grams;
}
// سعر أي وحدة مشتق من سعر الشيكارة بنسبة الوزن (الشيكارة هي الأصل)
export function unitPriceOf(unit, sackPricePiastres, item) {
  const sackGrams = Number((item && item.sackWeightGrams) || (unit && unit.grams) || 0);
  if (!sackGrams || !unit) return 0;
  return Math.round((Number(sackPricePiastres || 0) * unit.grams) / sackGrams);
}
// العكس: من سعر الوحدة لسعر الشيكارة
export function sackPriceOf(unitPricePiastres, unit, item) {
  const sackGrams = Number((item && item.sackWeightGrams) || (unit && unit.grams) || 0);
  if (!unit || !unit.grams || !sackGrams) return Math.round(Number(unitPricePiastres || 0));
  return Math.round((Number(unitPricePiastres || 0) * sackGrams) / unit.grams);
}
// عرض كمية: "2.50 شيكارة" أو "125.00 كجم"
export function qtyLabel(grams, unit) {
  const q = qtyInUnit(grams, unit);
  const n = q.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return n + " " + (unit ? unit.name : "");
}

// متوسط التكلفة: بنحتفظ بقيمة المخزون بالقرش، والمتوسط = القيمة ÷ الوزن.
// الأصناف القديمة (قبل متوسط التكلفة) بنحسب لها القيمة من سعر الشراء المسجل.
export function avgCostOf(item) {
  if (item && Number(item.avgCostKiloPiastres)) return Number(item.avgCostKiloPiastres);
  return Number((item && item.kiloPricePiastres) || 0);
}
export function stockValueOf(item, stockGrams) {
  if (item && item.stockValuePiastres !== undefined && item.stockValuePiastres !== null) {
    return Number(item.stockValuePiastres);
  }
  return valueOfWeight(Number(stockGrams || 0), avgCostOf(item));
}
// بترجّع الحقول اللي بتتكتب على الصنف بعد أي حركة مخزون
export function costStateFields(item, newGrams, newValue, extra = {}) {
  const grams = Math.max(0, Math.round(newGrams));
  const value = Math.max(0, Math.round(newValue));
  return {
    stockValuePiastres: value,
    avgCostKiloPiastres: grams > 0 ? Math.round((value * 1000) / grams) : Number(item.avgCostKiloPiastres || 0),
    // بنضمن وجود حقول سعر البيع في أي تحديث
    saleSackPricePiastres: Number(item.saleSackPricePiastres || 0),
    saleKiloPricePiastres: Number(item.saleKiloPricePiastres || 0),
    ...extra
  };
}

// ============================================================
// المستخدم والصلاحيات
// ============================================================
// بنقرأ بيانات المستخدم من users/{uid}. لو مفيش مستند → الحساب مش مفعّل.
export async function getUserProfile(uid) {
  const snap = await getDoc(doc(db, COL.users, uid));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}


// ============================================================
// الصلاحيات: أقسام × أفعال (يشوف / يضيف / يعدل / يحذف)
// كل مستخدم شايل صلاحياته في مستنده (perms) — والأدوار مجرد قوالب
// المدير بيعدّلها أو يعمل أدوار جديدة من صفحة الأدوار.
// ============================================================
export const PERM_SECTIONS = [
  { key: "sales", label: "المبيعات", pages: ["sales", "customers"] },
  { key: "purchases", label: "المشتريات", pages: ["purchases", "suppliers", "supplier-new"] },
  { key: "stock", label: "المخزون", pages: ["stock"] },
  { key: "returns", label: "المرتجعات", pages: ["returns"] },
  { key: "pending", label: "الفواتير المعلقة", pages: ["pending"] },
  { key: "cash", label: "الخزنة", pages: ["cash"] },
  { key: "reports", label: "التقارير", pages: ["reports"] },
  { key: "users", label: "المستخدمين والأدوار", pages: ["users", "roles"] },
  { key: "settings", label: "الإعدادات", pages: ["settings"] }
];
export const PERM_ACTIONS = [
  { key: "view", label: "يشوف" },
  { key: "add", label: "يضيف" },
  { key: "edit", label: "يعدل" },
  { key: "delete", label: "يحذف" }
];

// كل الصلاحيات مفتوحة (المدير)
export function permsAll() {
  const out = {};
  PERM_SECTIONS.forEach((s) => PERM_ACTIONS.forEach((a) => { out[s.key + "." + a.key] = true; }));
  return out;
}
// قوالب جاهزة — بتتحول لمستندات عادية في مجموعة roles وتقدر تتعدل
export function roleTemplates() {
  const all = permsAll();
  const cashier = {};
  ["sales.view", "sales.add", "returns.view", "returns.add", "pending.view"].forEach((k) => { cashier[k] = true; });
  const store = {};
  ["purchases.view", "purchases.add", "purchases.edit", "stock.view", "stock.add", "stock.edit",
   "pending.view", "pending.add", "pending.delete"].forEach((k) => { store[k] = true; });
  return [
    { key: "admin", name: "مدير", desc: "كل حاجة في النظام", perms: all, builtin: true },
    { key: "cashier", name: "كاشير", desc: "البيع والمرتجعات والفواتير المعلقة", perms: cashier, builtin: true },
    { key: "store", name: "أمين مخزن", desc: "المشتريات والمخزون والفواتير المعلقة", perms: store, builtin: true }
  ];
}
// الصلاحيات القديمة (role نص) بتتحول لصلاحيات — للتوافق مع الحسابات القديمة
export function permsFromLegacyRole(role) {
  if (role === "admin") return permsAll();
  if (role === "user") {
    const p = permsAll();
    p["users.view"] = false; p["users.add"] = false; p["users.edit"] = false; p["users.delete"] = false;
    return p;
  }
  if (role === "cashier") return roleTemplates()[1].perms;
  if (role === "store") return roleTemplates()[2].perms;
  return {};
}
// صلاحيات المستخدم: من مستنده، وإلا من الدور القديم
export function permsOf(profile) {
  if (!profile) return {};
  if (profile.perms && typeof profile.perms === "object") return profile.perms;
  return permsFromLegacyRole(profile.role);
}
export function can(profile, section, action) {
  const p = permsOf(profile);
  return p[section + "." + action] === true;
}
export function isAdmin(profile) {
  // "مدير" = يقدر يدير المستخدمين (مش مجرد اسم دور)
  return can(profile, "users", "edit") || can(profile, "users", "add");
}
export function roleLabel(profileOrName) {
  if (typeof profileOrName === "string") return profileOrName;
  return (profileOrName && (profileOrName.roleName || profileOrName.role)) || "مستخدم";
}
export function canSellRole(profile) {
  return can(profile, "sales", "add") || can(profile, "sales", "view");
}
export function canBuyRole(profile) {
  return can(profile, "purchases", "add") || can(profile, "purchases", "view");
}
// الصفحة بتفتح لو المستخدم شايف القسم بتاعها
export function canSeePage(profile, page) {
  if (!profile) return false;
  if (page === "home") return true;
  const sec = PERM_SECTIONS.find((s) => s.pages.includes(page));
  if (!sec) return true;
  return can(profile, sec.key, "view");
}
// إنشاء قوالب الأدوار أول مرة (المدير بس، ومرة واحدة)
export async function ensureDefaultRoles(profile) {
  try {
    if (!isAdmin(profile)) return;
    const snap = await getDocs(collection(db, COL.roles));
    if (!snap.empty) return;
    const templates = roleTemplates();
    for (const t of templates) {
      await setDoc(doc(db, COL.roles, t.key), {
        name: t.name, desc: t.desc, perms: t.perms, builtin: true, active: true,
        createdAt: serverTimestamp()
      });
    }
  } catch (e) { /* مش مشكلة لو ممنوع — الصفحة بتعرض زرار إنشاء القوالب */ }
}

// ============================================================
// البيانات الأساسية: مخازن / موردين / عملاء / أصناف
// ============================================================
export async function createWarehouse({ name, note }, user) {
  const ref = doc(collection(db, COL.warehouses));
  await setDoc(ref, {
    name: name.trim(),
    note: (note || "").trim(),
    createdAt: serverTimestamp(),
    createdBy: user.uid,
    createdByName: user.name || ""
  });
  return ref.id;
}

export async function updateWarehouse(id, data) {
  await updateDoc(doc(db, COL.warehouses, id), {
    name: data.name.trim(),
    note: (data.note || "").trim()
  });
}

// الموردين والعملاء ليهم نفس الشكل تقريبًا، فبنستخدم دوال مشتركة
export async function createPartner(kind, { name, phone, address, commercialRegister, taxCard, openingBalancePiastres }, user) {
  const ref = doc(collection(db, COL[kind]));
  await setDoc(ref, {
    name: name.trim(),
    phone: (phone || "").trim(),
    address: (address || "").trim(),
    commercialRegister: (commercialRegister || "").trim(),
    taxCard: (taxCard || "").trim(),
    balancePiastres: Math.round(openingBalancePiastres || 0), // للمورد: اللي علينا له / للعميل: اللي عليه
    createdAt: serverTimestamp(),
    createdBy: user.uid,
    createdByName: user.name || ""
  });
  return ref.id;
}

export async function updatePartner(kind, id, data) {
  await updateDoc(doc(db, COL[kind], id), {
    name: data.name.trim(),
    phone: (data.phone || "").trim(),
    address: (data.address || "").trim(),
    commercialRegister: (data.commercialRegister || "").trim(),
    taxCard: (data.taxCard || "").trim()
  });
}

// صنف جديد: بنكتب الصنف ورصيد المخزون بتاعه (صفر) في نفس الدفعة
export async function createItem(item, user) {
  const itemsRef = collection(db, COL.items);
  // نتأكد إن الكود مش مستخدم قبل كده
  const dup = await getDocs(query(itemsRef, where("code", "==", item.code.trim())));
  if (!dup.empty) throw new Error("كود الصنف مستخدم قبل كده في صنف تاني.");

  const ref = doc(itemsRef);
  const batch = writeBatch(db);
  batch.set(ref, {
    code: item.code.trim(),
    name: item.name.trim(),
    unit: "شكارة",
    sackWeightGrams: Math.round(item.sackWeightGrams),
    supplierId: item.supplierId || "",
    supplierName: item.supplierName || "",
    warehouseId: item.warehouseId,
    warehouseName: item.warehouseName,
    // سعر الشراء (التكلفة) — بيتسجل من فاتورة المشتريات أو من هنا
    sackPricePiastres: Math.round(item.sackPricePiastres),
    kiloPricePiastres: kiloPrice(item.sackPricePiastres, item.sackWeightGrams),
    // سعر البيع — مستقل تمامًا عن سعر الشراء
    saleSackPricePiastres: Math.round(item.saleSackPricePiastres || 0),
    saleKiloPricePiastres: kiloPrice(item.saleSackPricePiastres || 0, item.sackWeightGrams),
    minSacks: Number(item.minSacks || 0),
    // علامة الضريبة: false = الصنف معفى، مبيدفعش ضريبة في أي مكان
    vat: item.vat !== false,
    // وحدات الصنف: الشيكارة والكيلو دايمًا موجودين، ودي الزيادة اللي بيضيفها المستخدم
    units: Array.isArray(item.units) ? item.units : [],
    defaultUnit: item.defaultUnit || "sack",
    createdAt: serverTimestamp(),
    createdBy: user.uid,
    createdByName: user.name || ""
  });
  batch.set(doc(db, COL.stock, ref.id), {
    itemId: ref.id,
    warehouseId: item.warehouseId,
    weightGrams: 0,
    updatedAt: serverTimestamp()
  });
  await batch.commit();
  return ref.id;
}

// تعديل سعر البيع بس (من زر "تعديل السعر" في كارت الصنف) — من غير الفورم الكبير
export async function updateItemSalePrice(id, saleSackPricePiastres, sackWeightGrams) {
  const value = Math.round(saleSackPricePiastres);
  if (!value || value <= 0) throw new Error("اكتب سعر بيع أكبر من صفر.");
  const grams = Math.round(sackWeightGrams);
  if (!grams || grams <= 0) throw new Error("وزن الشكارة مش مسجل للصنف.");
  await updateDoc(doc(db, COL.items, id), {
    saleSackPricePiastres: value,
    saleKiloPricePiastres: kiloPrice(value, grams)
  });
}

export async function updateItem(id, item) {
  await updateDoc(doc(db, COL.items, id), {
    code: item.code.trim(),
    name: item.name.trim(),
    sackWeightGrams: Math.round(item.sackWeightGrams),
    supplierId: item.supplierId || "",
    supplierName: item.supplierName || "",
    warehouseId: item.warehouseId,
    warehouseName: item.warehouseName,
    sackPricePiastres: Math.round(item.sackPricePiastres),
    kiloPricePiastres: kiloPrice(item.sackPricePiastres, item.sackWeightGrams),
    // سعر البيع بيتعدل من شاشة الصنف بس — فواتير البيع مش بتغيّره
    saleSackPricePiastres: Math.round(item.saleSackPricePiastres || 0),
    saleKiloPricePiastres: kiloPrice(item.saleSackPricePiastres || 0, item.sackWeightGrams),
    minSacks: Number(item.minSacks || 0),
    vat: item.vat !== false,
    units: Array.isArray(item.units) ? item.units : [],
    defaultUnit: item.defaultUnit || "sack"
  });
}

// ============================================================
// استلام مشتريات
// header: { supplierId, warehouseId, date, paymentType, discountPiastres, paidPiastres, note }
// lines:  [{ itemId, qtySacks, weightGrams, sackPricePiastres, serials: [] }]
// ============================================================
export async function receivePurchase({ header, lines, user }) {
  if (!lines.length) throw new Error("الفاتورة مفيهاش سطور.");
  // المورد اختياري: فيه مشتريات من ناس مش موردين مسجلين.
  if (!header.warehouseId) throw new Error("اختر المخزن.");

  // تحقق أساسي بس. أرقام السيريال اختيارية ومبتوقفش أي فاتورة:
  // لو اتكتبت بتتسجل، ولو فيها تكرار أو عدد مش مطابق بنسجلها زي ما هي.
  for (const l of lines) {
    if (!l.itemId) throw new Error("فيه سطر من غير صنف.");
    if (!l.qtySacks || l.qtySacks <= 0) throw new Error("عدد الشكارة لازم يكون أكبر من صفر.");
  }
  const allSerials = [...new Set(
    lines.flatMap((l) => (l.serials || []).map((x) => x.trim().toUpperCase()).filter(Boolean))
  )];

  return runTransaction(db, async (tx) => {
    // ---------- 1) نقرأ كل المستندات اللي هنكتب عليها ----------
    const counterRef = doc(db, COL.meta, "counters");
    const cashRef = doc(db, COL.meta, "cashBox");
    const hasSupplier = !!header.supplierId;
    const supplierRef = hasSupplier ? doc(db, COL.suppliers, header.supplierId) : null;

    const [counterSnap, cashSnap, supplierSnap] = await Promise.all([
      tx.get(counterRef), tx.get(cashRef), hasSupplier ? tx.get(supplierRef) : Promise.resolve(null)
    ]);
    if (hasSupplier && !supplierSnap.exists()) throw new Error("المورد مش موجود.");
    const supplierName = hasSupplier ? supplierSnap.data().name : (header.supplierName || "بدون مورد");

    // الأصناف والمخزون: بنقرا كل صنف مرة واحدة بس.
    // الفاتورة ممكن يكون فيها سطرين لنفس الصنف، ولو كتبنا المخزون سطر سطر
    // السطر التاني بيكتب فوق الأول وبيضيع — فالتجميع والكتابة بيتمّوا لكل صنف مرة واحدة.
    const itemIds = [...new Set(lines.map((l) => l.itemId))];
    const itemSnapById = {};
    const stockSnapById = {};
    for (const id of itemIds) {
      const it = await tx.get(doc(db, COL.items, id));
      if (!it.exists()) throw new Error("فيه صنف في الفاتورة مش موجود في قاعدة البيانات — راجع سطور الفاتورة.");
      itemSnapById[id] = it;
      stockSnapById[id] = await tx.get(doc(db, COL.stock, id));
    }
    // بنقرأ كروت السيريالات الموجودة (بنكتب فوقها لو الرقم متكرر — مش بنوقف الفاتورة)
    const existingSerials = {};
    for (const code of allSerials) {
      const s = await tx.get(doc(db, COL.serials, code));
      if (s.exists()) existingSerials[code] = true;
    }

    // ---------- 2) نحسب الإجماليات ونجمّع السطور لكل صنف ----------
    let subtotal = 0;
    const aggById = {}; // itemId -> { weightGrams, valuePiastres, lastLine }
    for (const l of lines) {
      const item = itemSnapById[l.itemId].data();
      // سعر الكيلو = إجمالي السطر ÷ وزنه (وبيساوي سعر الشكارة ÷ وزنها لما الوزن مطابق)
      l.kiloPricePiastres = kiloPrice(l.sackPricePiastres, item.sackWeightGrams);
      l.totalPiastres = l.qtySacks * l.sackPricePiastres;
      l.weightGrams = Math.round(Number(l.weightGrams) || l.qtySacks * Number(item.sackWeightGrams || 0));
      l.vatPiastres = Math.round(Number(l.vatPiastres) || 0);
      subtotal += l.totalPiastres;
      const agg = aggById[l.itemId] || (aggById[l.itemId] = { weightGrams: 0, valuePiastres: 0, lastLine: l });
      agg.weightGrams += l.weightGrams;
      agg.valuePiastres += l.totalPiastres;
      agg.lastLine = l;
    }
    const discount = Math.round(header.discountPiastres || 0);
    const tax = Math.round(header.taxPiastres || 0);
    const vatPiastres = lines.reduce((a, l) => a + (l.vatPiastres || 0), 0);
    const net = subtotal - discount + tax + vatPiastres;
    const paid = Math.min(Math.round(header.paidPiastres || 0), net);

    // ---------- 3) نكتب كل حاجة ----------
    // رقم الفاتورة
    const seq = ((counterSnap.exists() && counterSnap.data().purchase) || 0) + 1;
    const invoiceNo = "P-" + String(seq).padStart(4, "0");
    tx.set(counterRef, { purchase: seq }, { merge: true });

    const purchaseRef = doc(collection(db, COL.purchases));
    tx.set(purchaseRef, {
      invoiceNo,
      supplierId: header.supplierId || "",
      supplierName: supplierName,
      warehouseId: header.warehouseId,
      warehouseName: header.warehouseName || "",
      date: header.date,
      paymentType: header.paymentType || "credit",
      subtotalPiastres: subtotal,
      discountPiastres: discount,
      taxPiastres: tax,
      vatPiastres: vatPiastres,
      vatRatePercent: Math.round(Number(header.vatRatePercent || 0)),
      netPiastres: net,
      paidPiastres: paid,
      note: (header.note || "").trim(),
      lineCount: lines.length,
      createdBy: user.uid,
      createdByName: user.name || "",
      createdByEmail: user.email || "",
      status: "active",
      createdAt: serverTimestamp()
    });

    // السطور + تسجيل السيريالات (المخزون بيتكتب تحت، مرة لكل صنف)
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      const item = itemSnapById[l.itemId].data();
      const lineRef = doc(collection(db, COL.purchases, purchaseRef.id, "lines"));
      tx.set(lineRef, {
        itemId: l.itemId,
        itemName: item.name,
        itemCode: item.code,
        qtySacks: l.qtySacks,
        weightGrams: Math.round(l.weightGrams),
        sackPricePiastres: Math.round(l.sackPricePiastres),
        kiloPricePiastres: l.kiloPricePiastres,
        totalPiastres: l.totalPiastres,
        vatPiastres: l.vatPiastres || 0,
        serials: l.serials.map((s) => s.trim().toUpperCase()),
        noSerials: !!l.noSerials // true = السطر اتسجل من غير أرقام سيريال
      });

      // حركة دخول للصنف (كارت الصنف)
      const moveRef = doc(collection(db, COL.itemMoves));
      tx.set(moveRef, {
        itemId: l.itemId,
        itemName: item.name,
        itemCode: item.code,
        date: header.date,
        type: "in", // in = داخل من مشتريات | out = خارج ببيع | adjust = تسوية جرد
        weightGrams: Math.round(l.weightGrams),
        kiloPricePiastres: l.kiloPricePiastres,
        valuePiastres: l.totalPiastres,
        refId: purchaseRef.id,
        refNo: invoiceNo,
        note: "استلام من " + supplierName,
        createdBy: user.uid,
        createdByName: user.name || "",
        createdByEmail: user.email || "",
        createdAt: serverTimestamp()
      });

      // كل شكارة ليها مستند سيريال، عشان نقدر نبحث بالسيريال ونعرف الشكارة المفتوحة
      const perSack = Math.round(l.weightGrams / l.qtySacks);
      l.serials.forEach((raw) => {
        const code = raw.trim().toUpperCase();
        tx.set(doc(db, COL.serials, code), {
          code,
          itemId: l.itemId,
          itemName: item.name,
          itemCode: item.code,
          warehouseId: item.warehouseId,
          purchaseId: purchaseRef.id,
          purchaseInvoiceNo: invoiceNo,
          supplierId: header.supplierId || "",
          supplierName: supplierName,
          receivedAt: header.date,
          sackWeightGrams: perSack,
          remainingGrams: perSack,
          status: "in", // in = في المخزن، out = خلصت
          sackPricePiastres: Math.round(l.sackPricePiastres)
        });
      });
    }

    // ---------- 4) المخزون ومتوسط التكلفة: كتابة واحدة لكل صنف ----------
    // متوسط التكلفة المرجّح = (قيمة المخزون القديمة + قيمة كل سطور الصنف في الفاتورة)
    //                        ÷ (الوزن القديم + وزن كل سطور الصنف) — يعني بيتخلط سعري 450 و500 مع بعض.
    for (const id of itemIds) {
      const item = itemSnapById[id].data();
      const agg = aggById[id];
      const oldWeight = stockSnapById[id].exists() ? Number(stockSnapById[id].data().weightGrams || 0) : 0;
      const newWeight = oldWeight + agg.weightGrams;
      const oldValue = stockValueOf(item, oldWeight);
      tx.set(doc(db, COL.stock, id), {
        itemId: id,
        warehouseId: item.warehouseId,
        weightGrams: newWeight,
        updatedAt: serverTimestamp()
      }, { merge: true });
      tx.set(doc(db, COL.items, id), costStateFields(item, newWeight, oldValue + agg.valuePiastres, {
        lastPurchaseSackPricePiastres: Math.round(agg.lastLine.sackPricePiastres),
        lastPurchaseKiloPiastres: agg.lastLine.kiloPricePiastres,
        lastPurchaseAt: header.date,
        lastPurchaseSupplierName: supplierName
      }), { merge: true });
    }

    // رصيد المورد بيزيد بقيمة الفاتورة ناقص اللي اتدفع (لو فيه مورد)
    if (hasSupplier) {
      const supplierBalance = Number(supplierSnap.data().balancePiastres || 0);
      tx.update(supplierRef, { balancePiastres: supplierBalance + net - paid });
    }

    // الخزنة بتقل باللي اتدفع كاش — ومينفعش تدفع أكتر من اللي في الخزنة
    if (paid > 0) {
      const cashBalance = Number((cashSnap.exists() && cashSnap.data().balancePiastres) || 0);
      if (paid > cashBalance) {
        const short = paid - cashBalance;
        throw new Error(
          `الخزنة مفيهاش كفاية: المطلوب دفعه ${(paid / 100).toFixed(2)} ج.م، ` +
          `والموجود ${(cashBalance / 100).toFixed(2)} ج.م، ناقص ${(short / 100).toFixed(2)} ج.م. ` +
          `قلّل المدفوع أو زوّد الخزنة الأول.`
        );
      }
      tx.set(cashRef, { balancePiastres: cashBalance - paid }, { merge: true });
      const cashDocRef = doc(collection(db, COL.cash));
      tx.set(cashDocRef, {
        date: header.date,
        direction: "out", // خارج من الخزنة
        amountPiastres: paid,
        kind: "purchase",
        refId: purchaseRef.id,
        refNo: invoiceNo,
        note: "دفعة مع فاتورة مشتريات — " + supplierName,
        createdBy: user.uid,
        createdByName: user.name || "",
        createdByEmail: user.email || "",
        createdAt: serverTimestamp()
      });
    }

    return { id: purchaseRef.id, invoiceNo, net, paid };
  });
}

// ============================================================
// بيع
// header: { customerId, customerName, date, paymentType, discountPiastres, paidPiastres, note }
// lines:  [{ itemId, weightGrams, kiloPricePiastres }]
// ============================================================
export async function createSale({ header, lines, user }) {
  if (!lines.length) throw new Error("الفاتورة مفيهاش سطور.");
  if (header.paymentType === "credit" && !header.customerId && !header.customerName) {
    throw new Error("البيع الآجل لازم يكون على عميل مسجّل.");
  }

  // كل فاتورة بتتسجل على عميل — حتى البيع النقدي.
  // لو المستخدم مختارش عميل، بندور على عميل بنفس الاسم (عميل نقدي مثلًا)،
  // ولو مش موجود بنعمله في نفس المعاملة عشان يظهر في شاشة العملاء وكشف حسابه.
  const customerName = (header.customerName || "عميل نقدي").trim();
  let existingCustomerId = header.customerId || "";
  if (!existingCustomerId) {
    const found = await getDocs(query(
      collection(db, COL.customers),
      where("name", "==", customerName),
      limit(1)
    ));
    if (!found.empty) existingCustomerId = found.docs[0].id;
  }

  // نجيب كروت السيريالات المتاحة لكل صنف (خارج الـ transaction لأن الاستعلامات مش مسموحة جواها)
  const serialCandidates = {};
  for (const l of lines) {
    const snap = await getDocs(query(
      collection(db, COL.serials),
      where("itemId", "==", l.itemId),
      where("status", "==", "in"),
      orderBy("receivedAt", "asc"),
      limit(100)
    ));
    serialCandidates[l.itemId] = snap.docs.map((d) => d.id);
  }

  return runTransaction(db, async (tx) => {
    const counterRef = doc(db, COL.meta, "counters");
    const cashRef = doc(db, COL.meta, "cashBox");
    const customerRef = existingCustomerId
      ? doc(db, COL.customers, existingCustomerId)
      : doc(collection(db, COL.customers)); // عميل جديد (بيع نقدي لاسم جديد)
    const isNewCustomer = !existingCustomerId;

    const [counterSnap, cashSnap] = await Promise.all([tx.get(counterRef), tx.get(cashRef)]);
    const customerSnap = isNewCustomer ? null : await tx.get(customerRef);
    if (!isNewCustomer && !customerSnap.exists()) throw new Error("العميل مش موجود.");

    // الأصناف والمخزون: قراءة واحدة لكل صنف (سطرين لنفس الصنف بيتجمّعوا)
    const itemIds = [...new Set(lines.map((l) => l.itemId))];
    const itemSnapById = {};
    const stockSnapById = {};
    for (const id of itemIds) {
      const it = await tx.get(doc(db, COL.items, id));
      if (!it.exists()) throw new Error("فيه صنف في الفاتورة مش موجود في قاعدة البيانات — راجع سطور الفاتورة.");
      itemSnapById[id] = it;
      stockSnapById[id] = await tx.get(doc(db, COL.stock, id));
    }

    // ---------- قراءة كروت السيريالات (كل القراءات لازم تخلص قبل أي كتابة) ----------
    const serialState = {}; // itemId -> [{code, remainingGrams, status}]
    for (const l of lines) {
      if (serialState[l.itemId]) continue;
      const list = [];
      for (const code of serialCandidates[l.itemId] || []) {
        const sSnap = await tx.get(doc(db, COL.serials, code));
        if (sSnap.exists()) list.push({ code, ...sSnap.data() });
      }
      serialState[l.itemId] = list;
    }

    // ---------- حساب الإجماليات + التأكد من كفاية المخزون (لكل صنف مجموع سطوره) ----------
    let subtotal = 0;
    let cost = 0;
    let vatTotal = 0;
    const aggById = {}; // itemId -> { weightGrams, costPiastres }
    for (const l of lines) {
      const item = itemSnapById[l.itemId].data();
      // الإجمالي: لو الشاشة حسبته من سعر الوحدة (شكارة أو كجم) بنستخدمه زي ما هو،
      // وإلا بنحسبه من الوزن × سعر الكيلو
      l.totalPiastres = Number.isInteger(l.totalPiastres) && l.totalPiastres > 0
        ? l.totalPiastres
        : valueOfWeight(l.weightGrams, l.kiloPricePiastres);
      // التكلفة وقت البيع = متوسط التكلفة المرجّح للصنف (مش آخر سعر شراء)
      l.costKiloPiastres = avgCostOf(item);
      l.costPiastres = valueOfWeight(l.weightGrams, l.costKiloPiastres);
      l.vatPiastres = Math.round(Number(l.vatPiastres) || 0);
      subtotal += l.totalPiastres;
      cost += l.costPiastres;
      const agg = aggById[l.itemId] || (aggById[l.itemId] = { weightGrams: 0, costPiastres: 0 });
      agg.weightGrams += Math.round(Number(l.weightGrams) || 0);
      agg.costPiastres += l.costPiastres;
    }
    // كفاية المخزون بتتقارن بمجموع سطور الصنف، مش سطر سطر
    for (const id of itemIds) {
      const item = itemSnapById[id].data();
      const available = stockSnapById[id].exists() ? Number(stockSnapById[id].data().weightGrams || 0) : 0;
      if (aggById[id].weightGrams > available) {
        throw new Error(`الكمية غير كافية في ${item.name}. المتاح ${(available / 1000).toFixed(2)} كجم بس.`);
      }
    }
    const discount = Math.round(header.discountPiastres || 0);
    const vatPiastres = lines.reduce((a, l) => a + (l.vatPiastres || 0), 0);
    const net = subtotal - discount + vatPiastres;
    const paid = Math.min(Math.round(header.paidPiastres || 0), net);

    // ---------- توزيع الوزن على الشكارة من الأقدم للأحدث (FIFO) ----------
    // بنحسب التوزيع في الذاكرة قبل أي كتابة، عشان المعاملة تسمح بالقراءة قبل الكتابة بس
    const remainingBySerial = {}; // code -> الجرامات المتبقية
    const allocations = lines.map((l) => {
      const used = [];
      let remaining = l.weightGrams;
      for (const sr of serialState[l.itemId] || []) {
        if (remaining <= 0) break;
        if (sr.status !== "in") continue;
        const rem = remainingBySerial[sr.code] !== undefined ? remainingBySerial[sr.code] : Number(sr.remainingGrams || 0);
        if (rem <= 0) continue;
        const take = Math.min(rem, remaining);
        remaining -= take;
        remainingBySerial[sr.code] = rem - take;
        used.push(sr.code);
      }
      return used;
    });

    // ---------- الكتابة ----------
    const seq = ((counterSnap.exists() && counterSnap.data().sale) || 0) + 1;
    const invoiceNo = "S-" + String(seq).padStart(4, "0");
    tx.set(counterRef, { sale: seq }, { merge: true });

    const saleRef = doc(collection(db, COL.sales));
    tx.set(saleRef, {
      invoiceNo,
      customerId: customerRef.id,
      customerName: customerName,
      date: header.date,
      paymentType: header.paymentType || "cash",
      subtotalPiastres: subtotal,
      discountPiastres: discount,
      vatPiastres: vatPiastres,
      vatRatePercent: Math.round(Number(header.vatRatePercent || 0)),
      netPiastres: net,
      paidPiastres: paid,
      costPiastres: cost,
      profitPiastres: subtotal - discount - cost,
      note: (header.note || "").trim(),
      lineCount: lines.length,
      createdBy: user.uid,
      createdByName: user.name || "",
      createdByEmail: user.email || "",
      status: "active",
      createdAt: serverTimestamp()
    });

    // نقص المخزون + قيمة المخزون: مرة واحدة لكل صنف بعد تجميع سطوره
    for (const id of itemIds) {
      const item = itemSnapById[id].data();
      const available = stockSnapById[id].exists() ? Number(stockSnapById[id].data().weightGrams || 0) : 0;
      const newGrams = available - aggById[id].weightGrams;
      tx.set(doc(db, COL.stock, id), {
        itemId: id,
        warehouseId: item.warehouseId,
        weightGrams: newGrams,
        updatedAt: serverTimestamp()
      }, { merge: true });
      // بننزّل قيمة المخزون بالتكلفة المتوسطة — المتوسط نفسه مبيتغيّرش بالبيع
      const valueBefore = stockValueOf(item, available);
      tx.set(doc(db, COL.items, id),
        costStateFields(item, newGrams, valueBefore - aggById[id].costPiastres),
        { merge: true });
    }

    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      const item = itemSnapById[l.itemId].data();

      // نحدّث الشكارة اللي اتفتحت بالوزن المسحوب (محسوب فوق قبل الكتابة)
      const used = allocations[i];
      for (const code of used) {
        const left = remainingBySerial[code];
        tx.update(doc(db, COL.serials, code), {
          remainingGrams: left,
          status: left > 0 ? "in" : "out",
          openedAt: left > 0 ? header.date : header.date
        });
      }

      // حركة خروج للصنف (كارت الصنف)
      const moveRef = doc(collection(db, COL.itemMoves));
      tx.set(moveRef, {
        itemId: l.itemId,
        itemName: item.name,
        itemCode: item.code,
        date: header.date,
        type: "out",
        weightGrams: l.weightGrams,
        kiloPricePiastres: l.kiloPricePiastres,
        valuePiastres: l.totalPiastres,
        refId: saleRef.id,
        refNo: invoiceNo,
        note: "بيع — " + (header.customerName || "عميل نقدي"),
        createdBy: user.uid,
        createdByName: user.name || "",
        createdByEmail: user.email || "",
        createdAt: serverTimestamp()
      });

      const lineRef = doc(collection(db, COL.sales, saleRef.id, "lines"));
      tx.set(lineRef, {
        itemId: l.itemId,
        itemName: item.name,
        itemCode: item.code,
        sackWeightGrams: Number(item.sackWeightGrams || 0),
        weightGrams: l.weightGrams,
        kiloPricePiastres: l.kiloPricePiastres,
        totalPiastres: l.totalPiastres,
        vatPiastres: l.vatPiastres || 0,
        costPiastres: l.costPiastres,
        costKiloPiastres: l.costKiloPiastres,
        serialsUsed: used
      });
    }

    // العميل: ننشئه لو جديد، ونزوّد رصيده بالباقي الآجل
    const due = net - paid;
    if (isNewCustomer) {
      tx.set(customerRef, {
        name: customerName,
        phone: "",
        address: "",
        commercialRegister: "",
        taxCard: "",
        balancePiastres: due,
        createdAt: serverTimestamp(),
        createdBy: user.uid,
        createdByName: user.name || "",
        createdByEmail: user.email || ""
      });
    } else if (due !== 0) {
      const bal = Number(customerSnap.data().balancePiastres || 0);
      tx.update(customerRef, { balancePiastres: bal + due });
    }

    // الخزنة بتزيد بالمدفوع
    if (paid > 0) {
      const cashBalance = Number((cashSnap.exists() && cashSnap.data().balancePiastres) || 0);
      tx.set(cashRef, { balancePiastres: cashBalance + paid }, { merge: true });
      const cashDocRef = doc(collection(db, COL.cash));
      tx.set(cashDocRef, {
        date: header.date,
        direction: "in",
        amountPiastres: paid,
        kind: "sale",
        refId: saleRef.id,
        refNo: invoiceNo,
        note: "تحصيل مع فاتورة بيع — " + (header.customerName || "عميل نقدي"),
        createdBy: user.uid,
        createdByName: user.name || "",
        createdByEmail: user.email || "",
        createdAt: serverTimestamp()
      });
    }

    return { id: saleRef.id, invoiceNo, net, paid, vat: vatPiastres, profit: subtotal - discount - cost };
  });
}

// ============================================================
// الدفعات: سداد لمورد أو تحصيل من عميل
// partnerType: "suppliers" أو "customers"
// ============================================================
export async function addPayment({ partnerType, partnerId, partnerName, amountPiastres, date, note }, user) {
  const amount = Math.round(amountPiastres);
  if (!amount || amount <= 0) throw new Error("المبلغ لازم يكون أكبر من صفر.");

  return runTransaction(db, async (tx) => {
    const partnerRef = doc(db, COL[partnerType], partnerId);
    const cashRef = doc(db, COL.meta, "cashBox");
    const [partnerSnap, cashSnap] = await Promise.all([tx.get(partnerRef), tx.get(cashRef)]);
    if (!partnerSnap.exists()) throw new Error("الطرف مش موجود.");

    // سداد لمورد → الخزنة بتقل والرصيد اللي علينا بيقل
    // تحصيل من عميل → الخزنة بتزيد والرصيد اللي عليه بيقل
    const isSupplier = partnerType === "suppliers";
    const delta = isSupplier ? -amount : amount;
    const balDelta = isSupplier ? -amount : -amount;

    const balance = Number(partnerSnap.data().balancePiastres || 0);
    tx.update(partnerRef, { balancePiastres: balance + balDelta });

    const cashBalance = Number((cashSnap.exists() && cashSnap.data().balancePiastres) || 0);
    tx.set(cashRef, { balancePiastres: cashBalance + delta }, { merge: true });

    const payRef = doc(collection(db, COL.payments));
    tx.set(payRef, {
      partnerType,
      partnerId,
      partnerName: partnerName || partnerSnap.data().name,
      amountPiastres: amount,
      date,
      note: (note || "").trim(),
      createdBy: user.uid,
      createdByName: user.name || "",
      createdByEmail: user.email || "",
      status: "active",
      createdAt: serverTimestamp()
    });

    const cashDocRef = doc(collection(db, COL.cash));
    tx.set(cashDocRef, {
      date,
      direction: isSupplier ? "out" : "in",
      amountPiastres: amount,
      kind: "payment",
      refId: payRef.id,
      refNo: "",
      note: (isSupplier ? "سداد لمورد — " : "تحصيل من عميل — ") + (partnerName || partnerSnap.data().name),
      createdBy: user.uid,
      createdByName: user.name || "",
      createdByEmail: user.email || "",
      status: "active",
      createdAt: serverTimestamp()
    });

    return { id: payRef.id };
  });
}

// ============================================================
// الفواتير المعلقة — فاتورة متوقفة زي ما هي من غير أي أثر على المخزون أو الخزنة أو الأرصدة.
// بتتحفظ بكل تفاصيلها (رأس الفاتورة + السطور + الإجماليات) وتتنفّذ بعدين زي أي حفظ عادي.
// ============================================================
// ============================================================
// ضريبة القيمة المضافة — النسبة بتتحدد من الإعدادات (meta/shop)
// والأساس 14% لحد ما تتغير. الصنف اللي عليه الضريبة مقفولة مبيدفعش ضريبة خالص.
// ============================================================
export const DEFAULT_VAT_PERCENT = 14;
export async function getVatRate() {
  try {
    const snap = await getDoc(doc(db, COL.meta, "shop"));
    if (!snap.exists()) return DEFAULT_VAT_PERCENT;
    const v = snap.data().vatRatePercent;
    if (v === null || v === undefined || v === "") return DEFAULT_VAT_PERCENT;
    const n = Number(v);
    return isFinite(n) && n >= 0 ? n : DEFAULT_VAT_PERCENT;
  } catch (e) {
    return DEFAULT_VAT_PERCENT;
  }
}
// ضريبة سطر واحد: بتتحسب من إجمالي السطر لو السطر عليه ضريبة
export function lineVat(lineTotalPiastres, percent, enabled) {
  if (!enabled) return 0;
  const p = Number(percent) || 0;
  if (p <= 0) return 0;
  return Math.round(Number(lineTotalPiastres || 0) * p / 100);
}

export async function parkInvoice({ kind, header, lines, totals, draftId }, user) {
  if (kind !== "sale" && kind !== "purchase") throw new Error("نوع الفاتورة غير معروف.");
  if (!lines || !lines.length) throw new Error("مفيش سطور تتحفظ.");
  const ref = draftId ? doc(db, COL.drafts, draftId) : doc(collection(db, COL.drafts));
  // بنخزّن نسخة نضيفة من السطور (أرقام بس)
  const cleanLines = lines.map((l) => ({
    itemId: l.itemId || "",
    itemName: l.itemName || "",
    itemCode: l.itemCode || "",
    sackWeightGrams: Math.round(Number(l.sackWeightGrams || 0)),
    unit: l.unit || "sack",
    unitName: l.unitName || "شيكارة",
    unitGrams: Math.round(Number(l.unitGrams || l.sackWeightGrams || 0)),
    qtyUnits: Number(l.qtyUnits || 0),
    qtySacks: Number(l.qtySacks || 0),
    weightGrams: Math.round(Number(l.weightGrams || 0)),
    sackPricePiastres: Math.round(Number(l.sackPricePiastres || 0)),
    kiloPricePiastres: Math.round(Number(l.kiloPricePiastres || 0)),
    unitPricePiastres: Math.round(Number(l.unitPricePiastres || 0)),
    totalPiastres: Math.round(Number(l.totalPiastres || 0)),
    vat: l.vat !== false,
    vatPercent: Number(l.vatPercent || 0),
    vatPiastres: Math.round(Number(l.vatPiastres || 0)),
    serials: Array.isArray(l.serials) ? l.serials.slice(0, 500) : [],
    noSerials: !!l.noSerials
  }));
  await setDoc(ref, {
    kind,
    status: "parked",
    header: header || {},
    lines: cleanLines,
    totals: {
      subtotal: Math.round(Number((totals && totals.subtotal) || 0)),
      discount: Math.round(Number((totals && totals.discount) || 0)),
      tax: Math.round(Number((totals && totals.tax) || 0)),
      net: Math.round(Number((totals && totals.net) || 0)),
      paid: Math.round(Number((totals && totals.paid) || 0))
    },
    parkedAt: serverTimestamp(),
    parkedBy: user.uid,
    parkedByName: user.name || "",
    parkedByEmail: user.email || ""
  });
  return ref.id;
}

export async function deleteParkedInvoice(id) {
  await deleteDoc(doc(db, COL.drafts, id));
}

// ============================================================
// حركة خزنة يدوية (إيداع أو صرف)
// ============================================================
export async function addCashMovement({ direction, amountPiastres, date, note }, user) {
  const amount = Math.round(amountPiastres);
  if (!amount || amount <= 0) throw new Error("المبلغ لازم يكون أكبر من صفر.");
  if (!note || !note.trim()) throw new Error("اكتب سبب الحركة.");

  return runTransaction(db, async (tx) => {
    const cashRef = doc(db, COL.meta, "cashBox");
    const cashSnap = await tx.get(cashRef);
    const cashBalance = Number((cashSnap.exists() && cashSnap.data().balancePiastres) || 0);
    const delta = direction === "in" ? amount : -amount;
    tx.set(cashRef, { balancePiastres: cashBalance + delta }, { merge: true });

    const cashDocRef = doc(collection(db, COL.cash));
    tx.set(cashDocRef, {
      date,
      direction,
      amountPiastres: amount,
      kind: "manual",
      refId: "",
      refNo: "",
      note: note.trim(),
      createdBy: user.uid,
      createdByName: user.name || "",
      createdByEmail: user.email || "",
      status: "active",
      createdAt: serverTimestamp()
    });
    return { id: cashDocRef.id };
  });
}

// ============================================================
// الجرد: تعديل رصيد صنف ليطابق الواقع، أو تصفير مخزن.
// كل تعديل بيتسجل في stocktakes بالفرق اللي حصل، ومين عمله وامتى.
// ============================================================

// تعديل رصيد صنف واحد لوزن معين (جرد فعلي)
export async function adjustStock({ itemId, newWeightGrams, mode = "count", note = "" }, user) {
  const target = Math.round(newWeightGrams);
  if (target < 0) throw new Error("الوزن مينفعش يكون أقل من صفر.");

  return runTransaction(db, async (tx) => {
    const itemRef = doc(db, COL.items, itemId);
    const stockRef = doc(db, COL.stock, itemId);
    const [itemSnap, stockSnap] = await Promise.all([tx.get(itemRef), tx.get(stockRef)]);
    if (!itemSnap.exists()) throw new Error("الصنف مش موجود.");

    const before = stockSnap.exists() ? Number(stockSnap.data().weightGrams || 0) : 0;
    const diff = target - before;
    const itemData = itemSnap.data();

    tx.set(stockRef, {
      itemId,
      warehouseId: itemData.warehouseId,
      weightGrams: target,
      updatedAt: serverTimestamp()
    }, { merge: true });

    // قيمة المخزون بتتعدّل بالفرق × متوسط التكلفة (زيادة جرد بتزوّد، نقص بيقلّل)
    const avg = avgCostOf(itemData);
    const valueBefore = stockValueOf(itemData, before);
    tx.set(itemRef, costStateFields(itemData, target, valueBefore + Math.round(diff * avg / 1000)), { merge: true });

    if (diff !== 0) {
      const mvRef = doc(collection(db, COL.itemMoves));
      tx.set(mvRef, {
        itemId,
        itemName: itemSnap.data().name,
        itemCode: itemSnap.data().code,
        date: new Date().toISOString().slice(0, 10),
        type: "adjust",
        weightGrams: Math.abs(diff),
        kiloPricePiastres: Number(itemSnap.data().kiloPricePiastres || 0),
        valuePiastres: Math.round(Math.abs(diff) * Number(itemSnap.data().kiloPricePiastres || 0) / 1000),
        refId: "",
        refNo: "جرد",
        note: diff > 0 ? "زيادة جرد" : "نقص جرد",
        createdBy: user.uid,
        createdByName: user.name || "",
        createdByEmail: user.email || "",
        createdAt: serverTimestamp()
      });
    }

    const stRef = doc(collection(db, COL.stocktakes));
    tx.set(stRef, {
      itemId,
      itemName: itemSnap.data().name,
      itemCode: itemSnap.data().code,
      warehouseId: itemSnap.data().warehouseId || "",
      beforeGrams: before,
      afterGrams: target,
      diffGrams: diff,
      mode, // count = جرد فعلي | reset = تصفير
      note: (note || "").trim(),
      date: new Date().toISOString().slice(0, 10),
      createdBy: user.uid,
      createdByName: user.name || "",
      createdByEmail: user.email || "",
      status: "active",
      createdAt: serverTimestamp()
    });

    return { before, after: target, diff };
  });
}

// تصفير مخزن كامل (كل أرصدته تبقى صفر)
export async function resetWarehouseStock({ warehouseId, note = "" }, user) {
  if (!warehouseId) throw new Error("اختر المخزن.");
  const itemsSnap = await getDocs(query(collection(db, COL.items), where("warehouseId", "==", warehouseId)));
  const items = itemsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  if (!items.length) throw new Error("المخزن ده مفيهوش أصناف.");

  return runTransaction(db, async (tx) => {
    // كل القراءات الأول
    const snaps = [];
    for (const it of items) snaps.push(await tx.get(doc(db, COL.stock, it.id)));

    let totalDiff = 0;
    let touched = 0;
    items.forEach((it, i) => {
      const before = snaps[i].exists() ? Number(snaps[i].data().weightGrams || 0) : 0;
      if (before === 0) return;
      touched += 1;
      totalDiff += -before;

      // الرصيد صفر
      tx.set(doc(db, COL.stock, it.id), {
        itemId: it.id,
        warehouseId,
        weightGrams: 0,
        updatedAt: serverTimestamp()
      }, { merge: true });

      // وقيمة المخزون صفر (المتوسط بيفضل زي ما هو للشراء الجاي)
      tx.set(doc(db, COL.items, it.id), costStateFields(it, 0, 0), { merge: true });

      const avg = avgCostOf(it);
      tx.set(doc(collection(db, COL.itemMoves)), {
        itemId: it.id,
        itemName: it.name,
        itemCode: it.code,
        date: new Date().toISOString().slice(0, 10),
        type: "adjust",
        weightGrams: before,
        kiloPricePiastres: avg,
        valuePiastres: valueOfWeight(before, avg),
        refId: "",
        refNo: "تصفير",
        note: "تصفير المخزن",
        createdBy: user.uid,
        createdByName: user.name || "",
        createdByEmail: user.email || "",
        createdAt: serverTimestamp()
      });

      tx.set(doc(collection(db, COL.stocktakes)), {
        itemId: it.id,
        itemName: it.name,
        itemCode: it.code,
        warehouseId,
        beforeGrams: before,
        afterGrams: 0,
        diffGrams: -before,
        mode: "reset",
        note: (note || "").trim(),
        date: new Date().toISOString().slice(0, 10),
        createdBy: user.uid,
        createdByName: user.name || "",
        createdByEmail: user.email || "",
        status: "active",
        createdAt: serverTimestamp()
      });
    });

    return { items: touched, totalDiff };
  });
}


// اقتراح كود صنف جديد: ITM-001 ويزيد
export function suggestItemCode(existingCodes) {
  let max = 0;
  existingCodes.forEach((c) => {
    const m = String(c || "").match(/(\d+)\s*$/);
    if (m) max = Math.max(max, Number(m[1]));
  });
  return "ITM-" + String(max + 1).padStart(3, "0");
}

// ============================================================
// الإلغاء الناعم: مفيش حذف لأي مستند محاسبي.
// المستند بيفضل مكانه، بيتحط عليه status = cancelled ومين وامتى وليه،
// وأثره على المخزون والأرصدة والخزنة بيتعكس في نفس المعاملة.
// ============================================================

function cancelFields(user, reason) {
  return {
    status: "cancelled",
    cancelledAt: serverTimestamp(),
    cancelledBy: user.uid,
    cancelledByName: user.name || "",
    cancelledByEmail: user.email || "",
    cancelReason: (reason || "").trim()
  };
}

// إلغاء فاتورة مشتريات
export async function cancelPurchase({ purchaseId, reason }, user) {
  if (!reason || !reason.trim()) throw new Error("اكتب سبب الإلغاء.");
  const linesSnap = await getDocs(collection(db, COL.purchases, purchaseId, "lines"));
  const lineIds = linesSnap.docs.map((d) => d.id);

  return runTransaction(db, async (tx) => {
    const purRef = doc(db, COL.purchases, purchaseId);
    const purSnap = await tx.get(purRef);
    if (!purSnap.exists()) throw new Error("الفاتورة مش موجودة.");
    const pur = purSnap.data();
    if (pur.status === "cancelled") throw new Error("الفاتورة ملغية بالفعل.");

    // بنقرأ سطور الفاتورة وأصنافها (لازم كل القراءات قبل أي كتابة)
    const lineSnaps = [];
    for (const id of lineIds) {
      lineSnaps.push(await tx.get(doc(db, COL.purchases, purchaseId, "lines", id)));
    }
    const purLines = lineSnaps.filter((x) => x.exists()).map((x) => x.data());
    const itemIds = [...new Set(purLines.map((l) => l.itemId))];
    const itemSnapById = {};
    const stockSnapById = {};
    for (const id of itemIds) {
      itemSnapById[id] = await tx.get(doc(db, COL.items, id));
      stockSnapById[id] = await tx.get(doc(db, COL.stock, id));
    }

    // الفاتورة ممكن تكون من غير مورد مسجل
    const hasSup = !!pur.supplierId;
    const supplierRef = hasSup ? doc(db, COL.suppliers, pur.supplierId) : null;
    const cashRef = doc(db, COL.meta, "cashBox");
    const supplierSnap = hasSup ? await tx.get(supplierRef) : null;
    const cashSnap = await tx.get(cashRef);

    const lines = purLines;

    // سطور الصنف الواحد بتتجمع قبل ما نلمس المخزون، عشان مايكتبوش فوق بعض
    const aggById = {};
    for (const l of lines) {
      const agg = aggById[l.itemId] || (aggById[l.itemId] = { weightGrams: 0, valuePiastres: 0 });
      agg.weightGrams += Number(l.weightGrams || 0);
      agg.valuePiastres += Number(l.totalPiastres || 0);
    }
    for (const id of itemIds) {
      const avail = stockSnapById[id].exists() ? Number(stockSnapById[id].data().weightGrams || 0) : 0;
      if (avail < aggById[id].weightGrams) {
        const nm = (itemSnapById[id].exists() && itemSnapById[id].data().name) || "";
        throw new Error(`مينفعش تلغي الفاتورة: بضاعة ${nm} اتباعت أو اتحركت. اعمل جرد بعدها.`);
      }
    }

    // المخزون ومتوسط التكلفة: كتابة واحدة لكل صنف
    for (const id of itemIds) {
      const avail = stockSnapById[id].exists() ? Number(stockSnapById[id].data().weightGrams || 0) : 0;
      const newGrams = avail - aggById[id].weightGrams;
      const itemData = itemSnapById[id].exists() ? itemSnapById[id].data() : {};
      tx.set(doc(db, COL.stock, id), {
        itemId: id,
        warehouseId: pur.warehouseId || "",
        weightGrams: newGrams,
        updatedAt: serverTimestamp()
      }, { merge: true });
      // إلغاء الفاتورة بيرجّع متوسط التكلفة لحاله قبلها (بنشيل قيمة سطور الصنف)
      const valueBefore = stockValueOf(itemData, avail);
      tx.set(doc(db, COL.items, id),
        costStateFields(itemData, newGrams, valueBefore - aggById[id].valuePiastres),
        { merge: true });
    }

    // حركة خروج لكل سطر (كارت الصنف بيفضل سطر بسطر)
    for (let i = 0; i < lines.length; i++) {
      tx.set(doc(collection(db, COL.itemMoves)), {
        itemId: lines[i].itemId,
        itemName: lines[i].itemName,
        itemCode: lines[i].itemCode,
        date: new Date().toISOString().slice(0, 10),
        type: "out",
        weightGrams: Number(lines[i].weightGrams || 0),
        kiloPricePiastres: Number(lines[i].kiloPricePiastres || 0),
        valuePiastres: Number(lines[i].totalPiastres || 0),
        refId: purchaseId,
        refNo: pur.invoiceNo,
        note: "إلغاء فاتورة مشتريات",
        createdBy: user.uid, createdByName: user.name || "", createdByEmail: user.email || "",
        createdAt: serverTimestamp()
      });
    }

    if (hasSup && supplierSnap && supplierSnap.exists()) {
      const bal = Number(supplierSnap.data().balancePiastres || 0);
      tx.update(supplierRef, { balancePiastres: bal - (Number(pur.netPiastres || 0) - Number(pur.paidPiastres || 0)) });
    }

    const paid = Number(pur.paidPiastres || 0);
    if (paid > 0) {
      const cashBal = Number((cashSnap.exists() && cashSnap.data().balancePiastres) || 0);
      tx.set(cashRef, { balancePiastres: cashBal + paid }, { merge: true });
      tx.set(doc(collection(db, COL.cash)), {
        date: new Date().toISOString().slice(0, 10),
        direction: "in",
        amountPiastres: paid,
        kind: "cancel",
        refId: purchaseId,
        refNo: pur.invoiceNo,
        note: "إلغاء فاتورة مشتريات — " + (pur.supplierName || ""),
        createdBy: user.uid, createdByName: user.name || "", createdByEmail: user.email || "",
        createdAt: serverTimestamp()
      });
    }

    tx.update(purRef, cancelFields(user, reason));
    return { ok: true };
  });
}

// ============================================================
// المرتجعات — رجوع بضاعة من فاتورة بيع (كلي أو جزئي)
// • المخزون بيرجع بوزنه وتكلفته وقت البيع (فمتوسط التكلفة مبيتغيّرش بالمرتجع).
// • رصيد العميل بيتخصم الأول، والباقي بيرجع كاش من الخزنة.
// • كل سطر في الفاتورة بيسجل اللي اترجع منه، فمينفعش يترجع نفس الوزن مرتين.
// ============================================================
export async function returnSale({ saleId, items, reason, user }) {
  if (!reason || !reason.trim()) throw new Error("اكتب سبب المرتجع.");
  if (!items || !items.length) throw new Error("حدد كمية في سطر واحد على الأقل.");
  const linesSnap = await getDocs(collection(db, COL.sales, saleId, "lines"));
  const lineIds = linesSnap.docs.map((d) => d.id);
  const today = new Date().toISOString().slice(0, 10);

  return runTransaction(db, async (tx) => {
    // ---------- 1) القراءات ----------
    const saleRef = doc(db, COL.sales, saleId);
    const saleSnap = await tx.get(saleRef);
    if (!saleSnap.exists()) throw new Error("الفاتورة مش موجودة.");
    const sale = saleSnap.data();
    if (sale.status === "cancelled") throw new Error("الفاتورة ملغية — مينفعش يترجع عليها.");

    const lineSnapById = {};
    for (const id of lineIds) lineSnapById[id] = await tx.get(doc(db, COL.sales, saleId, "lines", id));

    const customerRef = sale.customerId ? doc(db, COL.customers, sale.customerId) : null;
    const customerSnap = customerRef ? await tx.get(customerRef) : null;
    const cashRef = doc(db, COL.meta, "cashBox");
    const cashSnap = await tx.get(cashRef);
    const counterRef = doc(db, COL.meta, "counters");
    const counterSnap = await tx.get(counterRef);

    // ---------- 2) تحقق وتجميع ----------
    const perItem = {};
    const retLines = [];
    let total = 0;
    for (const req of items) {
      const snap = lineSnapById[req.lineId];
      if (!snap || !snap.exists()) throw new Error("سطر الفاتورة مش موجود — افتح الفاتورة من جديد.");
      const line = snap.data();
      const lineWeight = Number(line.weightGrams || 0);
      const already = Number(line.returnedWeightGrams || 0);
      const left = lineWeight - already;
      const want = Math.round(Number(req.weightGrams) || 0);
      if (want <= 0) continue;
      if (left <= 0) throw new Error("سطر " + line.itemName + " اترجع بالكامل قبل كده.");
      if (want > left) {
        throw new Error("الكمية أكبر من المتبقي في " + line.itemName + ". المتبقي " + (left / 1000).toFixed(2) + " كجم.");
      }
      const amount = valueOfWeight(want, Number(line.kiloPricePiastres || 0));
      const costBack = Number(line.costPiastres || 0) && lineWeight
        ? Math.round((Number(line.costPiastres) * want) / lineWeight)
        : valueOfWeight(want, Number(line.costKiloPiastres || 0));
      total += amount;
      const agg = perItem[line.itemId] || (perItem[line.itemId] = { weightGrams: 0, costPiastres: 0 });
      agg.weightGrams += want;
      agg.costPiastres += costBack;
      retLines.push({
        lineId: req.lineId,
        itemId: line.itemId,
        itemName: line.itemName,
        itemCode: line.itemCode,
        sackWeightGrams: Number(line.sackWeightGrams || 0),
        weightGrams: want,
        amountPiastres: amount,
        costPiastres: costBack
      });
    }
    if (!retLines.length) throw new Error("مفيش كميات في المرتجع.");

    const itemIds = Object.keys(perItem);
    const itemSnapById = {};
    const stockSnapById = {};
    for (const id of itemIds) {
      itemSnapById[id] = await tx.get(doc(db, COL.items, id));
      stockSnapById[id] = await tx.get(doc(db, COL.stock, id));
    }

    // رصيد العميل الأول، والباقي كاش من الخزنة
    const balBefore = customerSnap && customerSnap.exists() ? Number(customerSnap.data().balancePiastres || 0) : 0;
    const balanceOffset = Math.min(Math.max(balBefore, 0), total);
    const cashRefund = total - balanceOffset;
    const cashBalance = Number((cashSnap.exists() && cashSnap.data().balancePiastres) || 0);
    if (cashRefund > 0 && cashRefund > cashBalance) {
      throw new Error(
        "الخزنة مفيهاش كفاية لرد " + (cashRefund / 100).toFixed(2) + " ج.م. الموجود " + (cashBalance / 100).toFixed(2) + " ج.م."
      );
    }

    // ---------- 3) الكتابة ----------
    const seq = ((counterSnap.exists() && counterSnap.data().return) || 0) + 1;
    const returnNo = "R-" + String(seq).padStart(4, "0");
    tx.set(counterRef, { return: seq }, { merge: true });

    const returnRef = doc(collection(db, COL.returns));
    tx.set(returnRef, {
      returnNo,
      saleId,
      invoiceNo: sale.invoiceNo || "",
      customerId: sale.customerId || "",
      customerName: sale.customerName || "",
      date: today,
      lines: retLines,
      totalPiastres: total,
      balanceOffsetPiastres: balanceOffset,
      cashRefundPiastres: cashRefund,
      reason: reason.trim(),
      createdBy: user.uid,
      createdByName: user.name || "",
      createdByEmail: user.email || "",
      createdAt: serverTimestamp()
    });

    // كل سطر بيسجل اللي اترجع منه (منع التكرار)
    for (const rl of retLines) {
      const line = lineSnapById[rl.lineId].data();
      tx.update(doc(db, COL.sales, saleId, "lines", rl.lineId), {
        returnedWeightGrams: Number(line.returnedWeightGrams || 0) + rl.weightGrams,
        returnedPiastres: Number(line.returnedPiastres || 0) + rl.amountPiastres,
        lastReturnedAt: today,
        lastReturnedBy: user.name || user.email || ""
      });
    }
    tx.update(saleRef, {
      returnedPiastres: Number(sale.returnedPiastres || 0) + total,
      lastReturnedAt: today
    });

    // المخزون + قيمة المخزون (بتكلفة وقت البيع)
    for (const id of itemIds) {
      const avail = stockSnapById[id].exists() ? Number(stockSnapById[id].data().weightGrams || 0) : 0;
      const itemData = itemSnapById[id].exists() ? itemSnapById[id].data() : {};
      const newGrams = avail + perItem[id].weightGrams;
      tx.set(doc(db, COL.stock, id), {
        itemId: id,
        warehouseId: (stockSnapById[id].exists() && stockSnapById[id].data().warehouseId) || "",
        weightGrams: newGrams,
        updatedAt: serverTimestamp()
      }, { merge: true });
      const valueBefore = stockValueOf(itemData, avail);
      tx.set(doc(db, COL.items, id),
        costStateFields(itemData, newGrams, valueBefore + perItem[id].costPiastres),
        { merge: true });
    }

    // حركة دخول لكل سطر في كارت الصنف
    for (const rl of retLines) {
      tx.set(doc(collection(db, COL.itemMoves)), {
        itemId: rl.itemId,
        itemName: rl.itemName,
        itemCode: rl.itemCode,
        date: today,
        type: "in",
        weightGrams: rl.weightGrams,
        kiloPricePiastres: 0,
        valuePiastres: rl.amountPiastres,
        refId: returnRef.id,
        refNo: returnNo,
        note: "مرتجع من فاتورة " + (sale.invoiceNo || ""),
        createdBy: user.uid,
        createdByName: user.name || "",
        createdByEmail: user.email || "",
        createdAt: serverTimestamp()
      });
    }

    // رصيد العميل
    if (customerRef && customerSnap && customerSnap.exists() && balanceOffset > 0) {
      tx.update(customerRef, { balancePiastres: balBefore - balanceOffset });
    }

    // كاش راجع للعميل
    if (cashRefund > 0) {
      tx.set(cashRef, { balancePiastres: cashBalance - cashRefund }, { merge: true });
      tx.set(doc(collection(db, COL.cash)), {
        date: today,
        direction: "out",
        amountPiastres: cashRefund,
        kind: "return",
        refId: returnRef.id,
        refNo: returnNo,
        note: "مرتجع فاتورة " + (sale.invoiceNo || "") + " — " + (sale.customerName || ""),
        createdBy: user.uid,
        createdByName: user.name || "",
        createdByEmail: user.email || "",
        createdAt: serverTimestamp()
      });
    }

    return { ok: true, returnNo, total, balanceOffset, cashRefund };
  });
}

// إلغاء فاتورة بيع
export async function cancelSale({ saleId, reason }, user) {
  if (!reason || !reason.trim()) throw new Error("اكتب سبب الإلغاء.");
  const linesSnap = await getDocs(collection(db, COL.sales, saleId, "lines"));
  const lineIds = linesSnap.docs.map((d) => d.id);

  return runTransaction(db, async (tx) => {
    const saleRef = doc(db, COL.sales, saleId);
    const saleSnap = await tx.get(saleRef);
    if (!saleSnap.exists()) throw new Error("الفاتورة مش موجودة.");
    const sale = saleSnap.data();
    if (sale.status === "cancelled") throw new Error("الفاتورة ملغية بالفعل.");

    const cashRef = doc(db, COL.meta, "cashBox");
    const cashSnap = await tx.get(cashRef);
    const customerRef = sale.customerId ? doc(db, COL.customers, sale.customerId) : null;
    const customerSnap = customerRef ? await tx.get(customerRef) : null;

    const lines = [];
    for (const id of lineIds) {
      const ls = await tx.get(doc(db, COL.sales, saleId, "lines", id));
      if (ls.exists()) lines.push(ls.data());
    }
    // لو فيه مرتجع على الفاتورة، الإلغاء هيرجّع نفس الكمية مرتين — نرجّع الباقي بدل الإلغاء
    if (lines.some((l) => Number(l.returnedWeightGrams || 0) > 0)) {
      throw new Error("الفاتورة فيها مرتجعات — ارجع باقي الكمية من صفحة المرتجعات بدل الإلغاء.");
    }
    const itemIds = [...new Set(lines.map((l) => l.itemId))];
    const stockSnapById = {};
    const itemSnapById = {};
    for (const id of itemIds) {
      stockSnapById[id] = await tx.get(doc(db, COL.stock, id));
      itemSnapById[id] = await tx.get(doc(db, COL.items, id));
    }

    // سطور الصنف الواحد بتتجمع قبل الكتابة، عشان مايكتبوش فوق بعض
    const aggById = {};
    for (const l of lines) {
      const itemData = itemSnapById[l.itemId] && itemSnapById[l.itemId].exists() ? itemSnapById[l.itemId].data() : {};
      const backCost = Number(l.costPiastres || 0) || valueOfWeight(Number(l.weightGrams || 0), avgCostOf(itemData));
      const agg = aggById[l.itemId] || (aggById[l.itemId] = { weightGrams: 0, valuePiastres: 0 });
      agg.weightGrams += Number(l.weightGrams || 0);
      agg.valuePiastres += backCost;
    }

    // المخزون ومتوسط التكلفة: كتابة واحدة لكل صنف
    for (const id of itemIds) {
      const avail = stockSnapById[id].exists() ? Number(stockSnapById[id].data().weightGrams || 0) : 0;
      const newGrams = avail + aggById[id].weightGrams;
      const itemData = itemSnapById[id] && itemSnapById[id].exists() ? itemSnapById[id].data() : {};
      tx.set(doc(db, COL.stock, id), {
        itemId: id,
        warehouseId: (stockSnapById[id].exists() && stockSnapById[id].data().warehouseId) || "",
        weightGrams: newGrams,
        updatedAt: serverTimestamp()
      }, { merge: true });
      // بنرجّع قيمة البضاعة اللي رجعت للمخزن بنفس تكلفتها وقت البيع
      const valueBefore = stockValueOf(itemData, avail);
      tx.set(doc(db, COL.items, id),
        costStateFields(itemData, newGrams, valueBefore + aggById[id].valuePiastres),
        { merge: true });
    }

    // حركة دخول لكل سطر (كارت الصنف)
    for (let i = 0; i < lines.length; i++) {
      tx.set(doc(collection(db, COL.itemMoves)), {
        itemId: lines[i].itemId,
        itemName: lines[i].itemName,
        itemCode: lines[i].itemCode,
        date: new Date().toISOString().slice(0, 10),
        type: "in",
        weightGrams: Number(lines[i].weightGrams || 0),
        kiloPricePiastres: Number(lines[i].kiloPricePiastres || 0),
        valuePiastres: Number(lines[i].totalPiastres || 0),
        refId: saleId,
        refNo: sale.invoiceNo,
        note: "إلغاء فاتورة بيع",
        createdBy: user.uid, createdByName: user.name || "", createdByEmail: user.email || "",
        createdAt: serverTimestamp()
      });
    }

    const due = Number(sale.netPiastres || 0) - Number(sale.paidPiastres || 0);
    if (customerRef && customerSnap && customerSnap.exists() && due !== 0) {
      const bal = Number(customerSnap.data().balancePiastres || 0);
      tx.update(customerRef, { balancePiastres: bal - due });
    }

    const paid = Number(sale.paidPiastres || 0);
    if (paid > 0) {
      const cashBal = Number((cashSnap.exists() && cashSnap.data().balancePiastres) || 0);
      if (cashBal < paid) throw new Error("مينفعش تلغي الفاتورة: الخزنة مفيهاش المبلغ اللي اتحصّل.");
      tx.set(cashRef, { balancePiastres: cashBal - paid }, { merge: true });
      tx.set(doc(collection(db, COL.cash)), {
        date: new Date().toISOString().slice(0, 10),
        direction: "out",
        amountPiastres: paid,
        kind: "cancel",
        refId: saleId,
        refNo: sale.invoiceNo,
        note: "إلغاء فاتورة بيع — " + (sale.customerName || ""),
        createdBy: user.uid, createdByName: user.name || "", createdByEmail: user.email || "",
        createdAt: serverTimestamp()
      });
    }

    tx.update(saleRef, cancelFields(user, reason));
    return { ok: true };
  });
}

// إلغاء حركة خزنة يدوية
export async function cancelCashMovement({ movementId, reason }, user) {
  if (!reason || !reason.trim()) throw new Error("اكتب سبب الإلغاء.");
  return runTransaction(db, async (tx) => {
    const mvRef = doc(db, COL.cash, movementId);
    const mvSnap = await tx.get(mvRef);
    if (!mvSnap.exists()) throw new Error("الحركة مش موجودة.");
    const mv = mvSnap.data();
    if (mv.status === "cancelled") throw new Error("الحركة ملغية بالفعل.");
    if (mv.kind !== "manual") throw new Error("تقدر تلغي الحركات اليدوية بس.");

    const cashRef = doc(db, COL.meta, "cashBox");
    const cashSnap = await tx.get(cashRef);
    const cashBal = Number((cashSnap.exists() && cashSnap.data().balancePiastres) || 0);
    const back = mv.direction === "in" ? -Number(mv.amountPiastres || 0) : Number(mv.amountPiastres || 0);
    tx.set(cashRef, { balancePiastres: cashBal + back }, { merge: true });
    tx.update(mvRef, cancelFields(user, reason));
    return { ok: true };
  });
}

// إلغاء جرد (يرجّع الرصيد اللي كان قبل الجرد)
export async function cancelStocktake({ stocktakeId, reason }, user) {
  if (!reason || !reason.trim()) throw new Error("اكتب سبب الإلغاء.");
  return runTransaction(db, async (tx) => {
    const stRef = doc(db, COL.stocktakes, stocktakeId);
    const stSnap = await tx.get(stRef);
    if (!stSnap.exists()) throw new Error("سجل الجرد مش موجود.");
    const st = stSnap.data();
    if (st.status === "cancelled") throw new Error("سجل الجرد ملغي بالفعل.");

    const stockRef = doc(db, COL.stock, st.itemId);
    const stockSnap = await tx.get(stockRef);
    const current = stockSnap.exists() ? Number(stockSnap.data().weightGrams || 0) : 0;

    tx.set(stockRef, {
      itemId: st.itemId,
      warehouseId: st.warehouseId || "",
      weightGrams: current + (Number(st.beforeGrams || 0) - Number(st.afterGrams || 0)),
      updatedAt: serverTimestamp()
    }, { merge: true });
    tx.update(stRef, cancelFields(user, reason));
    return { ok: true };
  });
}

// ============================================================
// المرتجعات — مسودة / في انتظار التأكيد / مؤكد / مرفوض
// المؤكد بس هو اللي بيحرّك المخزون والخزنة ورصيد الطرف التاني.
// ============================================================

const RETURN_STATUS = { draft: "مسودة", pending: "في انتظار التأكيد", confirmed: "مؤكد", rejected: "مرفوض" };

function returnPrefix(kind) { return kind === "purchase" ? "PR-" : "R-"; }

// بنقرا الفاتورة (بيع أو مشتريات) وسطورها
async function readInvoiceWithLines(kind, invoiceId) {
  const isSale = kind !== "purchase";
  const invRef = doc(db, isSale ? COL.sales : COL.purchases, invoiceId);
  const invSnap = await getDoc(invRef);
  if (!invSnap.exists()) throw new Error("الفاتورة مش موجودة.");
  const linesSnap = await getDocs(collection(db, isSale ? COL.sales : COL.purchases, invoiceId, "lines"));
  return {
    isSale,
    invoice: { id: invoiceId, ...invSnap.data() },
    lines: linesSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
  };
}

function refundTypeOf(invoiceLines, builtLines, total) {
  if (!total) return "none";
  const per = {};
  builtLines.forEach((l) => { per[l.lineId] = (per[l.lineId] || 0) + l.weightGrams; });
  const full = invoiceLines.every((l) => {
    const w = Number(l.weightGrams || 0);
    const already = Number(l.returnedWeightGrams || 0);
    const now = per[l.id] || 0;
    return w > 0 && already + now >= w;
  });
  return full ? "full" : "partial";
}

function buildReturnLines(invoiceLines, items, isSale) {
  const out = [];
  let total = 0;
  for (const req of items) {
    const line = invoiceLines.find((l) => l.id === req.lineId);
    if (!line) throw new Error("سطر الفاتورة مش موجود — افتح الفاتورة من جديد.");
    const lineWeight = Number(line.weightGrams || 0);
    const already = Number(line.returnedWeightGrams || 0);
    const left = lineWeight - already;
    const want = Math.round(Number(req.weightGrams) || 0);
    if (want <= 0) continue;
    if (left <= 0) throw new Error("سطر " + line.itemName + " اترجع بالكامل قبل كده.");
    if (want > left) throw new Error("الكمية أكبر من المتبقي في " + line.itemName + ".");
    const kiloPrice = Number(line.kiloPricePiastres || 0);
    const amount = valueOfWeight(want, kiloPrice);
    const costBack = Number(line.costPiastres || 0) && lineWeight
      ? Math.round((Number(line.costPiastres) * want) / lineWeight)
      : valueOfWeight(want, Number(line.costKiloPiastres || 0));
    total += amount;
    const sackW = Number(line.sackWeightGrams || 0)
      || (Number(line.qtySacks || 0) ? Math.round(lineWeight / Number(line.qtySacks)) : 0);
    out.push({
      lineId: line.id,
      itemId: line.itemId,
      itemName: line.itemName,
      itemCode: line.itemCode || "",
      sackWeightGrams: sackW,
      kiloPricePiastres: kiloPrice,
      weightGrams: want,
      amountPiastres: amount,
      costPiastres: costBack
    });
  }
  if (!out.length) throw new Error("حدد كمية في سطر واحد على الأقل.");
  return { lines: out, total };
}

// حفظ مرتجع كمسودة أو إرساله للتأكيد
export async function saveReturn({ kind, invoiceId, items, reason, reference, status = "draft", user, returnId = null }) {
  if (!["draft", "pending"].includes(status)) throw new Error("حالة غير صحيحة.");
  if (!reason || !reason.trim()) throw new Error("اكتب سبب المرتجع.");
  const { isSale, invoice, lines } = await readInvoiceWithLines(kind, invoiceId);
  if (invoice.status === "cancelled") throw new Error("الفاتورة ملغية — مينفعش يترجع عليها.");
  const built = buildReturnLines(lines, items, isSale);

  const payload = {
    kind: isSale ? "sale" : "purchase",
    status,
    invoiceId,
    invoiceNo: invoice.invoiceNo || "",
    partnerId: isSale ? invoice.customerId || "" : invoice.supplierId || "",
    partnerName: isSale ? invoice.customerName || "" : invoice.supplierName || "",
    warehouseId: invoice.warehouseId || "",
    date: new Date().toISOString().slice(0, 10),
    reference: (reference || "").trim(),
    reason: reason.trim(),
    lines: built.lines,
    totalPiastres: built.total,
    refundType: refundTypeOf(lines, built.lines, built.total),
    invoiceTotalPiastres: Number(invoice.netPiastres || 0),
    updatedBy: user.uid,
    updatedByName: user.name || "",
    updatedAt: serverTimestamp()
  };

  if (returnId) {
    const ref = doc(db, COL.returns, returnId);
    const cur = await getDoc(ref);
    if (!cur.exists()) throw new Error("المرتجع مش موجود.");
    if (!["draft", "pending"].includes(cur.data().status)) throw new Error("المرتجع اتأكد خلاص — مينفعش يتعدل.");
    await updateDoc(ref, payload);
    return { id: returnId, status };
  }
  const ref = doc(collection(db, COL.returns));
  // رقم المرتجع بيتحدد وقت الحفظ عشان يظهر في القائمة على طول
  const counterRef = doc(db, COL.meta, "counters");
  const counterSnap = await getDoc(counterRef);
  const counters = counterSnap.exists() ? counterSnap.data() : {};
  const key = isSale ? "returnSale" : "returnPurchase";
  const seq = Number(counters[key] || 0) + 1;
  await setDoc(counterRef, { [key]: seq }, { merge: true });
  await setDoc(ref, {
    ...payload,
    returnNo: returnPrefix(isSale ? "sale" : "purchase") + String(seq).padStart(4, "0"),
    createdBy: user.uid,
    createdByName: user.name || "",
    createdByEmail: user.email || "",
    createdAt: serverTimestamp()
  });
  return { id: ref.id, status };
}

// تأكيد المرتجع — هنا بس بيتحرك المخزون والخزنة
export async function confirmReturn({ returnId, user }) {
  const retRef = doc(db, COL.returns, returnId);
  const retSnap = await getDoc(retRef);
  if (!retSnap.exists()) throw new Error("المرتجع مش موجود.");
  const ret = retSnap.data();
  if (ret.status === "confirmed") throw new Error("المرتجع متأكد خلاص.");
  if (ret.status === "rejected") throw new Error("المرتجع مرفوض — مينفعش يتأكد.");

  const isSale = ret.kind !== "purchase";
  const invRef = doc(db, isSale ? COL.sales : COL.purchases, ret.invoiceId);
  const linesSnap = await getDocs(collection(db, isSale ? COL.sales : COL.purchases, ret.invoiceId, "lines"));
  const invLines = linesSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

  const built = buildReturnLines(invLines, ret.lines.map((l) => ({ lineId: l.lineId, weightGrams: l.weightGrams })), isSale);
  const today = new Date().toISOString().slice(0, 10);

  return runTransaction(db, async (tx) => {
    // ---------- قراءات ----------
    const invSnap = await tx.get(invRef);
    if (!invSnap.exists()) throw new Error("الفاتورة مش موجودة.");
    const invoice = invSnap.data();
    const lineSnaps = {};
    for (const l of invLines) lineSnaps[l.id] = await tx.get(doc(db, isSale ? COL.sales : COL.purchases, ret.invoiceId, "lines", l.id));

    const partnerRef = ret.partnerId ? doc(db, isSale ? COL.customers : COL.suppliers, ret.partnerId) : null;
    const partnerSnap = partnerRef ? await tx.get(partnerRef) : null;
    const cashRef = doc(db, COL.meta, "cashBox");
    const cashSnap = await tx.get(cashRef);
    const counterRef = doc(db, COL.meta, "counters");
    const counterSnap = await tx.get(counterRef);

    const perItem = {};
    for (const rl of built.lines) {
      const agg = perItem[rl.itemId] || (perItem[rl.itemId] = { weightGrams: 0, costPiastres: 0 });
      agg.weightGrams += rl.weightGrams;
      agg.costPiastres += rl.costPiastres;
    }
    const itemIds = Object.keys(perItem);
    const itemSnapById = {};
    const stockSnapById = {};
    for (const id of itemIds) {
      itemSnapById[id] = await tx.get(doc(db, COL.items, id));
      stockSnapById[id] = await tx.get(doc(db, COL.stock, id));
    }

    // ---------- تحقق ----------
    const total = built.total;
    const balBefore = partnerSnap && partnerSnap.exists() ? Number(partnerSnap.data().balancePiastres || 0) : 0;
    const balanceOffset = Math.min(Math.max(balBefore, 0), total);
    const cashMove = total - balanceOffset;
    const cashBalance = Number((cashSnap.exists() && cashSnap.data().balancePiastres) || 0);

    if (isSale && cashMove > 0 && cashMove > cashBalance) {
      throw new Error("الخزنة مفيهاش كفاية لرد " + (cashMove / 100).toFixed(2) + " ج.م.");
    }
    for (const id of itemIds) {
      if (!isSale) {
        const avail = stockSnapById[id].exists() ? Number(stockSnapById[id].data().weightGrams || 0) : 0;
        if (perItem[id].weightGrams > avail) {
          const nm = (itemSnapById[id].exists() && itemSnapById[id].data().name) || "الصنف";
          throw new Error("المخزون مش كفاية لـ " + nm + ". المتاح " + (avail / 1000).toFixed(2) + " كجم.");
        }
      }
    }

    // ---------- كتابة ----------
    const counters = counterSnap.exists() ? counterSnap.data() : {};
    let returnNo = ret.returnNo || "";
    if (!returnNo) {
      const seq = Number((isSale ? counters.returnSale : counters.returnPurchase) || 0) + 1;
      returnNo = returnPrefix(isSale ? "sale" : "purchase") + String(seq).padStart(4, "0");
      tx.set(counterRef, { [isSale ? "returnSale" : "returnPurchase"]: seq }, { merge: true });
    }

    tx.update(retRef, {
      status: "confirmed",
      returnNo,
      lines: built.lines,
      totalPiastres: total,
      refundType: refundTypeOf(invLines, built.lines, total),
      balanceOffsetPiastres: balanceOffset,
      cashRefundPiastres: cashMove,
      date: ret.date || today,
      confirmedBy: user.uid,
      confirmedByName: user.name || "",
      confirmedAt: serverTimestamp()
    });

    // سطور الفاتورة: منع التكرار
    for (const rl of built.lines) {
      const line = lineSnaps[rl.lineId].data();
      tx.update(doc(db, isSale ? COL.sales : COL.purchases, ret.invoiceId, "lines", rl.lineId), {
        returnedWeightGrams: Number(line.returnedWeightGrams || 0) + rl.weightGrams,
        returnedPiastres: Number(line.returnedPiastres || 0) + rl.amountPiastres,
        lastReturnedAt: today,
        lastReturnedBy: user.name || user.email || ""
      });
    }
    tx.update(invRef, {
      returnedPiastres: Number(invoice.returnedPiastres || 0) + total,
      lastReturnedAt: today
    });

    // المخزون: بيع = دخول، مشتريات = خروج
    for (const id of itemIds) {
      const avail = stockSnapById[id].exists() ? Number(stockSnapById[id].data().weightGrams || 0) : 0;
      const itemData = itemSnapById[id].exists() ? itemSnapById[id].data() : {};
      const newGrams = isSale ? avail + perItem[id].weightGrams : avail - perItem[id].weightGrams;
      const valueBefore = stockValueOf(itemData, avail);
      const newValue = isSale ? valueBefore + perItem[id].costPiastres : valueBefore - perItem[id].costPiastres;
      tx.set(doc(db, COL.stock, id), {
        itemId: id,
        warehouseId: (stockSnapById[id].exists() && stockSnapById[id].data().warehouseId) || "",
        weightGrams: newGrams,
        updatedAt: serverTimestamp()
      }, { merge: true });
      tx.set(doc(db, COL.items, id), costStateFields(itemData, newGrams, Math.max(0, newValue)), { merge: true });
    }

    // حركة في كارت الصنف
    for (const rl of built.lines) {
      tx.set(doc(collection(db, COL.itemMoves)), {
        itemId: rl.itemId,
        itemName: rl.itemName,
        itemCode: rl.itemCode,
        date: today,
        type: isSale ? "in" : "out",
        weightGrams: rl.weightGrams,
        kiloPricePiastres: isSale ? 0 : rl.kiloPricePiastres,
        valuePiastres: rl.amountPiastres,
        refId: returnId,
        refNo: returnNo,
        note: (isSale ? "مرتجع بيع — فاتورة " : "مرتجع مشتريات — فاتورة ") + (ret.invoiceNo || ""),
        createdBy: user.uid,
        createdByName: user.name || "",
        createdByEmail: user.email || "",
        createdAt: serverTimestamp()
      });
    }

    // رصيد الطرف
    if (partnerRef && partnerSnap && partnerSnap.exists() && balanceOffset > 0) {
      tx.update(partnerRef, { balancePiastres: balBefore - balanceOffset });
    }

    // الخزنة: بيع = رد كاش للعميل، مشتريات = تحصيل من المورد
    if (cashMove > 0) {
      tx.set(cashRef, { balancePiastres: isSale ? cashBalance - cashMove : cashBalance + cashMove }, { merge: true });
      tx.set(doc(collection(db, COL.cash)), {
        date: today,
        direction: isSale ? "out" : "in",
        amountPiastres: cashMove,
        kind: "return",
        refId: returnId,
        refNo: returnNo,
        note: (isSale ? "مرتجع بيع — " : "مرتجع مشتريات — ") + (ret.partnerName || "") + " — فاتورة " + (ret.invoiceNo || ""),
        createdBy: user.uid,
        createdByName: user.name || "",
        createdByEmail: user.email || "",
        createdAt: serverTimestamp()
      });
    }

    return { returnNo, totalPiastres: total, balanceOffset, cashMove };
  });
}

export async function rejectReturn({ returnId, reason, user }) {
  const ref = doc(db, COL.returns, returnId);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error("المرتجع مش موجود.");
  if (snap.data().status === "confirmed") throw new Error("المرتجع متأكد — مينفعش يترفض.");
  await updateDoc(ref, {
    status: "rejected",
    rejectedBy: user.uid,
    rejectedByName: user.name || "",
    rejectedAt: serverTimestamp(),
    rejectReason: (reason || "").trim()
  });
  return { ok: true };
}

export async function deleteReturn({ returnId }) {
  const ref = doc(db, COL.returns, returnId);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error("المرتجع مش موجود.");
  if (snap.data().status === "confirmed") throw new Error("المرتجع متأكد — مينفعش يتمسح.");
  await deleteDoc(ref);
  return { ok: true };
}
