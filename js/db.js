import {
  db,
  auth,
  collection,
  doc,
  getDoc,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  runTransaction,
  serverTimestamp
} from "./localdb.js";
import {
  computeKiloPricePiastres,
  computeWeightTotalPiastres,
  normalizeSerial,
  parseSerialList
} from "./units.js";

function uid() {
  const u = auth?.currentUser;
  if (!u) throw new Error("يجب تسجيل الدخول أولًا.");
  return u.uid;
}

function asInt(val, label) {
  const n = Number(val);
  if (!Number.isInteger(n)) {
    throw new Error(`قيمة غير صالحة (${label}) — يجب أن تكون عددًا صحيحًا.`);
  }
  return n;
}

function cleanStr(val) {
  return String(val ?? "").trim();
}

export function stockDocId(warehouseId, itemId) {
  return `${warehouseId}__${itemId}`;
}

export function serialDocId(warehouseId, serial) {
  const norm = normalizeSerial(serial).replace(/[^a-z0-9\u0600-\u06ff_-]/g, "_");
  return `${warehouseId}__${norm}`;
}

// =========================================================
// Users, Roles & Permissions
// =========================================================
export const DEFAULT_USER_PERMISSIONS = {
  canManageItems: true,
  canCreatePurchases: true,
  canCreateSales: true,
  canManagePayments: true,
  canManageCashbox: true,
  canViewReports: true,
  canManageSettings: false
};

export const ADMIN_PERMISSIONS = {
  canManageItems: true,
  canCreatePurchases: true,
  canCreateSales: true,
  canManagePayments: true,
  canManageCashbox: true,
  canViewReports: true,
  canManageSettings: true
};

export async function ensureUserProfile(user, displayNameFallback = "") {
  const ref = doc(db, "users", user.uid);
  const snap = await getDoc(ref);
  if (snap.exists()) {
    const data = snap.data();
    const perms = data.role === "admin" ? { ...ADMIN_PERMISSIONS } : { ...DEFAULT_USER_PERMISSIONS, ...(data.permissions || {}) };
    return { id: snap.id, ...data, permissions: perms };
  }
  const profile = {
    email: cleanStr(user.email),
    displayName: cleanStr(displayNameFallback || user.displayName || user.email?.split("@")[0] || "مستخدم"),
    role: "user",
    active: true,
    permissions: { ...DEFAULT_USER_PERMISSIONS },
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };
  await setDoc(ref, profile);
  return { id: user.uid, ...profile };
}

export async function updateOwnDisplayName(displayName) {
  const id = uid();
  const ref = doc(db, "users", id);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    // مفيش سجل مستخدم محفوظ (النسخة بتبدأ فاضية) — بنعمله أول مرة بنحفظ الاسم
    await setDoc(ref, {
      email: cleanStr(auth?.currentUser?.email),
      displayName: cleanStr(displayName),
      role: "admin",
      active: true,
      permissions: { ...ADMIN_PERMISSIONS },
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    return;
  }
  const d = snap.data();
  const perms = d.permissions
    ? d.permissions
    : d.role === "admin"
    ? { ...ADMIN_PERMISSIONS }
    : { ...DEFAULT_USER_PERMISSIONS };
  await updateDoc(ref, {
    email: d.email,
    displayName: cleanStr(displayName),
    role: d.role,
    active: d.active,
    permissions: perms,
    createdAt: d.createdAt,
    updatedAt: serverTimestamp()
  });
}

export async function adminUpdateUser(userId, { displayName, role, active, permissions }) {
  uid();
  const ref = doc(db, "users", userId);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error("المستخدم غير موجود.");
  const d = snap.data();
  const nextRole = role === "admin" ? "admin" : "user";
  // المدير يملك جميع الصلاحيات تلقائيًا
  const nextPermissions =
    nextRole === "admin"
      ? { ...ADMIN_PERMISSIONS }
      : {
          canManageItems: Boolean(permissions?.canManageItems),
          canCreatePurchases: Boolean(permissions?.canCreatePurchases),
          canCreateSales: Boolean(permissions?.canCreateSales),
          canManagePayments: Boolean(permissions?.canManagePayments),
          canManageCashbox: Boolean(permissions?.canManageCashbox),
          canViewReports: Boolean(permissions?.canViewReports),
          canManageSettings: Boolean(permissions?.canManageSettings)
        };
  await updateDoc(ref, {
    email: d.email,
    displayName: cleanStr(displayName || d.displayName),
    role: nextRole,
    active: Boolean(active),
    permissions: nextPermissions,
    createdAt: d.createdAt,
    updatedAt: serverTimestamp()
  });
}

// =========================================================
// Meta Settings
// =========================================================
export async function saveStoreInfo({ name, phone, address, notes }) {
  uid();
  const trimmedName = cleanStr(name);
  if (!trimmedName) throw new Error("اسم النشاط مطلوب.");
  await setDoc(doc(db, "meta", "store"), {
    name: trimmedName,
    phone: cleanStr(phone),
    address: cleanStr(address),
    notes: cleanStr(notes),
    updatedAt: serverTimestamp()
  });
}

export async function saveInvoicePrefixes({ salesPrefix, purchasePrefix }) {
  uid();
  const sp = cleanStr(salesPrefix) || "INV-";
  const pp = cleanStr(purchasePrefix) || "PUR-";
  await runTransaction(db, async (tx) => {
    const ref = doc(db, "meta", "counters");
    const snap = await tx.get(ref);
    const cur = snap.exists()
      ? snap.data()
      : { salesInvoiceSeq: 0, purchaseReceiptSeq: 0 };
    tx.set(ref, {
      salesInvoiceSeq: Math.trunc(Number(cur.salesInvoiceSeq) || 0),
      purchaseReceiptSeq: Math.trunc(Number(cur.purchaseReceiptSeq) || 0),
      salesPrefix: sp,
      purchasePrefix: pp,
      updatedAt: serverTimestamp()
    });
  });
}

// =========================================================
// Warehouses
// =========================================================
export async function saveWarehouse(id, data) {
  const userId = uid();
  const name = cleanStr(data.name);
  if (!name) throw new Error("اسم المخزن مطلوب.");
  if (id) {
    const ref = doc(db, "warehouses", id);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error("المخزن غير موجود.");
    await updateDoc(ref, {
      name,
      location: cleanStr(data.location),
      manager: cleanStr(data.manager),
      phone: cleanStr(data.phone),
      notes: cleanStr(data.notes),
      createdAt: snap.data().createdAt,
      createdBy: snap.data().createdBy,
      updatedAt: serverTimestamp()
    });
    return id;
  }
  const ref = await addDoc(collection(db, "warehouses"), {
    name,
    location: cleanStr(data.location),
    manager: cleanStr(data.manager),
    phone: cleanStr(data.phone),
    notes: cleanStr(data.notes),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: userId
  });
  return ref.id;
}

export async function deleteWarehouse(id) {
  uid();
  await deleteDoc(doc(db, "warehouses", id));
}

// =========================================================
// Suppliers & Customers
// =========================================================
export async function saveParty(partyType, id, data) {
  const userId = uid();
  const col = partyType === "supplier" ? "suppliers" : "customers";
  const name = cleanStr(data.name);
  if (!name) throw new Error(partyType === "supplier" ? "اسم المورد مطلوب." : "اسم العميل مطلوب.");

  if (id) {
    const ref = doc(db, col, id);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error("السجل غير موجود.");
    const cur = snap.data();
    await updateDoc(ref, {
      name,
      phone: cleanStr(data.phone),
      address: cleanStr(data.address),
      notes: cleanStr(data.notes),
      balancePiastres: asInt(cur.balancePiastres, "balancePiastres"),
      createdAt: cur.createdAt,
      createdBy: cur.createdBy,
      updatedAt: serverTimestamp()
    });
    return id;
  }
  const ref = await addDoc(collection(db, col), {
    name,
    phone: cleanStr(data.phone),
    address: cleanStr(data.address),
    notes: cleanStr(data.notes),
    balancePiastres: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: userId
  });
  return ref.id;
}

// =========================================================
// Items
// =========================================================
export async function saveItem(id, data) {
  const userId = uid();
  const code = cleanStr(data.code);
  const name = cleanStr(data.name);
  const unit = cleanStr(data.unit) || "شيكارة";
  const unitWeightGrams = asInt(data.unitWeightGrams, "وزن الوحدة");
  const sackPricePiastres = asInt(data.sackPricePiastres, "سعر الشيكارة");
  const minStockGrams = asInt(data.minStockGrams, "الحد الأدنى للمخزون");
  const warehouseId = cleanStr(data.warehouseId);
  const supplierId = cleanStr(data.supplierId);

  if (!code) throw new Error("كود الصنف مطلوب.");
  if (!name) throw new Error("اسم الصنف مطلوب.");
  if (!warehouseId) throw new Error("اختر المخزن أولًا.");
  if (unitWeightGrams <= 0) throw new Error("وزن الوحدة يجب أن يكون أكبر من صفر.");
  if (sackPricePiastres < 0) throw new Error("سعر الشيكارة لا يمكن أن يكون سالبًا.");
  if (minStockGrams < 0) throw new Error("الحد الأدنى للمخزون لا يمكن أن يكون سالبًا.");

  if (id) {
    const ref = doc(db, "items", id);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error("الصنف غير موجود.");
    const cur = snap.data();
    await updateDoc(ref, {
      code,
      name,
      unit,
      unitWeightGrams,
      supplierId,
      warehouseId,
      sackPricePiastres,
      minStockGrams,
      stockGrams: asInt(cur.stockGrams, "stockGrams"),
      createdAt: cur.createdAt,
      createdBy: cur.createdBy,
      updatedAt: serverTimestamp()
    });
    return id;
  }

  const ref = await addDoc(collection(db, "items"), {
    code,
    name,
    unit,
    unitWeightGrams,
    supplierId,
    warehouseId,
    sackPricePiastres,
    minStockGrams,
    stockGrams: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: userId
  });
  return ref.id;
}

// =========================================================
// Atomic Purchase Receipt
// =========================================================
export async function createPurchaseReceipt(payload) {
  const userId = uid();
  const warehouseId = cleanStr(payload.warehouseId);
  const supplierId = cleanStr(payload.supplierId);
  const date = cleanStr(payload.date);
  const paymentMethod = payload.paymentMethod;
  const notes = cleanStr(payload.notes);
  const manualInvoiceNo = cleanStr(payload.invoiceNo);
  const rawItems = Array.isArray(payload.items) ? payload.items : [];

  if (!warehouseId) throw new Error("اختر المخزن.");
  if (!supplierId) throw new Error("اختر المورد.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("تاريخ الإيصال غير صالح.");
  if (!["cash", "credit", "partial"].includes(paymentMethod)) {
    throw new Error("طريقة الدفع غير صالحة.");
  }
  if (rawItems.length === 0) throw new Error("أضف صنفًا واحدًا على الأقل إلى إيصال الشراء.");

  // التحقق المسبق وبناء البنود بأعداد صحيحة دقيقة وسعر كيلو محسوب تلقائيًا
  let subtotalPiastres = 0;
  let totalWeightGrams = 0;
  const lines = rawItems.map((line, idx) => {
    const itemId = cleanStr(line.itemId);
    const sackCount = asInt(line.sackCount, `عدد الشكاير سطر ${idx + 1}`);
    const weightGrams = asInt(line.weightGrams, `الوزن سطر ${idx + 1}`);
    const sackPricePiastres = asInt(line.sackPricePiastres, `سعر الشيكارة سطر ${idx + 1}`);
    const unitWeightGrams = asInt(line.unitWeightGrams, `وزن الوحدة سطر ${idx + 1}`);
    if (!itemId) throw new Error(`اختر الصنف في السطر ${idx + 1}.`);
    if (sackCount <= 0) throw new Error(`عدد الشكاير يجب أن يكون أكبر من صفر في السطر ${idx + 1}.`);
    if (weightGrams <= 0) throw new Error(`الوزن يجب أن يكون أكبر من صفر في السطر ${idx + 1}.`);
    if (unitWeightGrams <= 0) throw new Error(`وزن الوحدة غير صالح في السطر ${idx + 1}.`);
    if (sackPricePiastres < 0) throw new Error(`سعر الشيكارة غير صالح في السطر ${idx + 1}.`);

    const kiloPricePiastres = computeKiloPricePiastres(sackPricePiastres, unitWeightGrams);
    const totalPiastres = computeWeightTotalPiastres(weightGrams, sackPricePiastres, unitWeightGrams);
    subtotalPiastres += totalPiastres;
    totalWeightGrams += weightGrams;

    return {
      itemId,
      itemCode: cleanStr(line.itemCode),
      itemName: cleanStr(line.itemName),
      unit: cleanStr(line.unit) || "شيكارة",
      unitWeightGrams,
      sackCount,
      weightGrams,
      sackPricePiastres,
      kiloPricePiastres,
      totalPiastres,
      serialNumber: cleanStr(line.serialNumber)
    };
  });

  let paidPiastres = 0;
  if (paymentMethod === "cash") {
    paidPiastres = subtotalPiastres;
  } else if (paymentMethod === "credit") {
    paidPiastres = 0;
  } else {
    paidPiastres = asInt(payload.paidPiastres, "المبلغ المدفوع");
    if (paidPiastres < 0 || paidPiastres > subtotalPiastres) {
      throw new Error("المبلغ المدفوع يجب أن يكون بين صفر وإجمالي الإيصال.");
    }
  }
  const remainingPiastres = subtotalPiastres - paidPiastres;

  return await runTransaction(db, async (tx) => {
    // 1) All READS first
    const countersRef = doc(db, "meta", "counters");
    const supplierRef = doc(db, "suppliers", supplierId);
    const cashBoxRef = doc(db, "meta", "cashBox");

    const uniqueItemIds = [...new Set(lines.map((l) => l.itemId))];
    const itemRefs = uniqueItemIds.map((id) => doc(db, "items", id));
    const wsRefs = uniqueItemIds.map((id) => doc(db, "warehouseStock", stockDocId(warehouseId, id)));

    const [countersSnap, supplierSnap, cashBoxSnap] = await Promise.all([
      tx.get(countersRef),
      tx.get(supplierRef),
      tx.get(cashBoxRef)
    ]);

    if (!supplierSnap.exists()) throw new Error("المورد المحدد غير موجود.");

    const itemSnaps = await Promise.all(itemRefs.map((r) => tx.get(r)));
    const wsSnaps = await Promise.all(wsRefs.map((r) => tx.get(r)));

    const itemMap = new Map();
    uniqueItemIds.forEach((id, i) => {
      if (!itemSnaps[i].exists()) throw new Error("أحد الأصناف المحددة غير موجود.");
      itemMap.set(id, { ref: itemRefs[i], data: itemSnaps[i].data() });
    });

    const wsMap = new Map();
    uniqueItemIds.forEach((id, i) => {
      wsMap.set(id, {
        ref: wsRefs[i],
        weightGrams: wsSnaps[i].exists() ? asInt(wsSnaps[i].data().weightGrams, "stock") : 0
      });
    });

    // Build invoice number atomically
    const counters = countersSnap.exists()
      ? countersSnap.data()
      : { salesInvoiceSeq: 0, purchaseReceiptSeq: 0, salesPrefix: "INV-", purchasePrefix: "PUR-" };
    const nextSeq = Math.trunc(Number(counters.purchaseReceiptSeq) || 0) + 1;
    const invoiceNo = manualInvoiceNo || `${counters.purchasePrefix || "PUR-"}${String(nextSeq).padStart(4, "0")}`;

    const receiptRef = doc(collection(db, "purchaseReceipts"));
    const supplierData = supplierSnap.data();

    // 2) All WRITES after all reads
    tx.set(countersRef, {
      salesInvoiceSeq: Math.trunc(Number(counters.salesInvoiceSeq) || 0),
      purchaseReceiptSeq: nextSeq,
      salesPrefix: cleanStr(counters.salesPrefix) || "INV-",
      purchasePrefix: cleanStr(counters.purchasePrefix) || "PUR-",
      updatedAt: serverTimestamp()
    });

    const runningItemStock = new Map();
    const runningWsStock = new Map();
    const latestItemPrice = new Map();
    uniqueItemIds.forEach((id) => {
      runningItemStock.set(id, asInt(itemMap.get(id).data.stockGrams, "itemStock"));
      runningWsStock.set(id, wsMap.get(id).weightGrams);
      latestItemPrice.set(id, asInt(itemMap.get(id).data.sackPricePiastres, "sackPrice"));
    });

    const enrichedLines = lines.map((line) => {
      const itemData = itemMap.get(line.itemId).data;
      const newWs = runningWsStock.get(line.itemId) + line.weightGrams;
      const newTotal = runningItemStock.get(line.itemId) + line.weightGrams;
      runningWsStock.set(line.itemId, newWs);
      runningItemStock.set(line.itemId, newTotal);
      latestItemPrice.set(line.itemId, line.sackPricePiastres);

      const moveRef = doc(collection(db, "stockMovements"));
      tx.set(moveRef, {
        itemId: line.itemId,
        itemCode: itemData.code,
        itemName: itemData.name,
        warehouseId,
        type: "purchase",
        direction: "in",
        weightGramsDelta: line.weightGrams,
        weightGramsAfter: newWs,
        sackPricePiastres: line.sackPricePiastres,
        kiloPricePiastres: line.kiloPricePiastres,
        referenceType: "purchaseReceipt",
        referenceId: receiptRef.id,
        referenceNo: invoiceNo,
        serialNumber: line.serialNumber,
        date,
        notes,
        createdAt: serverTimestamp(),
        createdBy: userId
      });

      // حفظ الأرقام التسلسلية للشكاير إن أدخلها المستخدم
      const serials = parseSerialList(line.serialNumber);
      if (serials.length > 0) {
        const perSerialGrams = Math.max(1, Math.floor(line.weightGrams / serials.length));
        serials.forEach((ser, sIdx) => {
          const allocatedGrams =
            sIdx === serials.length - 1
              ? Math.max(1, line.weightGrams - perSerialGrams * (serials.length - 1))
              : perSerialGrams;
          const sRef = doc(db, "sackSerials", serialDocId(warehouseId, ser));
          tx.set(sRef, {
            serial: ser,
            serialNormalized: normalizeSerial(ser),
            itemId: line.itemId,
            itemCode: itemData.code,
            itemName: itemData.name,
            warehouseId,
            purchaseReceiptId: receiptRef.id,
            purchaseInvoiceNo: invoiceNo,
            weightGrams: allocatedGrams,
            remainingGrams: allocatedGrams,
            status: "available",
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });
        });
      }

      return {
        ...line,
        itemCode: itemData.code,
        itemName: itemData.name,
        unit: itemData.unit
      };
    });

    uniqueItemIds.forEach((id) => {
      const { ref: itemRef, data: itemData } = itemMap.get(id);
      tx.update(itemRef, {
        code: itemData.code,
        name: itemData.name,
        unit: itemData.unit,
        unitWeightGrams: itemData.unitWeightGrams,
        supplierId: itemData.supplierId,
        warehouseId: itemData.warehouseId,
        sackPricePiastres: latestItemPrice.get(id),
        minStockGrams: itemData.minStockGrams,
        stockGrams: runningItemStock.get(id),
        createdAt: itemData.createdAt,
        createdBy: itemData.createdBy,
        updatedAt: serverTimestamp()
      });

      tx.set(wsMap.get(id).ref, {
        warehouseId,
        itemId: id,
        weightGrams: runningWsStock.get(id),
        updatedAt: serverTimestamp()
      });
    });

    tx.set(receiptRef, {
      invoiceNo,
      warehouseId,
      supplierId,
      supplierName: supplierData.name,
      date,
      paymentMethod,
      subtotalPiastres,
      paidPiastres,
      remainingPiastres,
      totalWeightGrams,
      notes,
      items: enrichedLines,
      createdAt: serverTimestamp(),
      createdBy: userId
    });

    if (remainingPiastres > 0) {
      tx.update(supplierRef, {
        name: supplierData.name,
        phone: supplierData.phone,
        address: supplierData.address,
        notes: supplierData.notes,
        balancePiastres: asInt(supplierData.balancePiastres, "supplierBalance") + remainingPiastres,
        createdAt: supplierData.createdAt,
        createdBy: supplierData.createdBy,
        updatedAt: serverTimestamp()
      });
    }

    if (paidPiastres > 0) {
      const cb = cashBoxSnap.exists()
        ? cashBoxSnap.data()
        : { balancePiastres: 0, totalInPiastres: 0, totalOutPiastres: 0 };
      const newBalance = asInt(cb.balancePiastres, "cashBalance") - paidPiastres;
      const newOut = asInt(cb.totalOutPiastres, "totalOut") + paidPiastres;
      tx.set(cashBoxRef, {
        balancePiastres: newBalance,
        totalInPiastres: asInt(cb.totalInPiastres, "totalIn"),
        totalOutPiastres: newOut,
        updatedAt: serverTimestamp()
      });

      const cmRef = doc(collection(db, "cashMovements"));
      tx.set(cmRef, {
        type: "out",
        source: "purchase",
        category: "مشتريات",
        amountPiastres: paidPiastres,
        balanceAfterPiastres: newBalance,
        referenceType: "purchaseReceipt",
        referenceId: receiptRef.id,
        referenceNo: invoiceNo,
        date,
        description: `سداد إيصال شراء رقم ${invoiceNo} — ${supplierData.name}`,
        createdAt: serverTimestamp(),
        createdBy: userId
      });
    }

    return { id: receiptRef.id, invoiceNo };
  });
}

// =========================================================
// Atomic Sales Invoice
// =========================================================
export async function createSalesInvoice(payload) {
  const userId = uid();
  const warehouseId = cleanStr(payload.warehouseId);
  const customerId = cleanStr(payload.customerId);
  const date = cleanStr(payload.date);
  const paymentMethod = payload.paymentMethod;
  const discountPiastres = asInt(payload.discountPiastres ?? 0, "الخصم");
  const notes = cleanStr(payload.notes);
  const manualInvoiceNo = cleanStr(payload.invoiceNo);
  const rawItems = Array.isArray(payload.items) ? payload.items : [];

  if (!warehouseId) throw new Error("اختر المخزن.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("تاريخ الفاتورة غير صالح.");
  if (!["cash", "credit", "partial"].includes(paymentMethod)) {
    throw new Error("طريقة الدفع غير صالحة.");
  }
  if ((paymentMethod === "credit" || paymentMethod === "partial") && !customerId) {
    throw new Error("اختر العميل لإصدار فاتورة آجلة أو بدفع جزئي.");
  }
  if (rawItems.length === 0) throw new Error("أضف صنفًا واحدًا على الأقل إلى فاتورة البيع.");
  if (discountPiastres < 0) throw new Error("الخصم لا يمكن أن يكون سالبًا.");

  let subtotalPiastres = 0;
  let totalWeightGrams = 0;
  const lines = rawItems.map((line, idx) => {
    const itemId = cleanStr(line.itemId);
    const weightGrams = asInt(line.weightGrams, `الوزن سطر ${idx + 1}`);
    const sackPricePiastres = asInt(line.sackPricePiastres, `سعر الشيكارة سطر ${idx + 1}`);
    const unitWeightGrams = asInt(line.unitWeightGrams, `وزن الوحدة سطر ${idx + 1}`);
    if (!itemId) throw new Error(`اختر الصنف في السطر ${idx + 1}.`);
    if (weightGrams <= 0) throw new Error(`الوزن المباع يجب أن يكون أكبر من صفر في السطر ${idx + 1}.`);
    if (unitWeightGrams <= 0) throw new Error(`وزن الوحدة غير صالح في السطر ${idx + 1}.`);

    const kiloPricePiastres = computeKiloPricePiastres(sackPricePiastres, unitWeightGrams);
    const totalPiastres = computeWeightTotalPiastres(weightGrams, sackPricePiastres, unitWeightGrams);
    subtotalPiastres += totalPiastres;
    totalWeightGrams += weightGrams;

    return {
      itemId,
      itemCode: cleanStr(line.itemCode),
      itemName: cleanStr(line.itemName),
      unit: cleanStr(line.unit) || "شيكارة",
      unitWeightGrams,
      weightGrams,
      sackPricePiastres,
      kiloPricePiastres,
      totalPiastres,
      serialNumber: cleanStr(line.serialNumber),
      serialDocId: cleanStr(line.serialDocId)
    };
  });

  if (discountPiastres > subtotalPiastres) {
    throw new Error("قيمة الخصم أكبر من إجمالي الفاتورة.");
  }
  const totalPiastres = subtotalPiastres - discountPiastres;

  let paidPiastres = 0;
  if (paymentMethod === "cash") {
    paidPiastres = totalPiastres;
  } else if (paymentMethod === "credit") {
    paidPiastres = 0;
  } else {
    paidPiastres = asInt(payload.paidPiastres, "المبلغ المحصل");
    if (paidPiastres < 0 || paidPiastres > totalPiastres) {
      throw new Error("المبلغ المحصل يجب أن يكون بين صفر وصافي الفاتورة.");
    }
  }
  const remainingPiastres = totalPiastres - paidPiastres;

  return await runTransaction(db, async (tx) => {
    // 1) All READS first
    const countersRef = doc(db, "meta", "counters");
    const cashBoxRef = doc(db, "meta", "cashBox");
    const customerRef = customerId ? doc(db, "customers", customerId) : null;

    const uniqueItemIds = [...new Set(lines.map((l) => l.itemId))];
    const itemRefs = uniqueItemIds.map((id) => doc(db, "items", id));
    const wsRefs = uniqueItemIds.map((id) => doc(db, "warehouseStock", stockDocId(warehouseId, id)));

    const uniqueSerialIds = [...new Set(lines.map((l) => l.serialDocId).filter(Boolean))];
    const serialRefs = uniqueSerialIds.map((id) => doc(db, "sackSerials", id));

    const [countersSnap, cashBoxSnap, customerSnap] = await Promise.all([
      tx.get(countersRef),
      tx.get(cashBoxRef),
      customerRef ? tx.get(customerRef) : Promise.resolve(null)
    ]);

    if (customerId && (!customerSnap || !customerSnap.exists())) {
      throw new Error("العميل المحدد غير موجود.");
    }

    const itemSnaps = await Promise.all(itemRefs.map((r) => tx.get(r)));
    const wsSnaps = await Promise.all(wsRefs.map((r) => tx.get(r)));
    const serialSnaps = await Promise.all(serialRefs.map((r) => tx.get(r)));

    const itemMap = new Map();
    uniqueItemIds.forEach((id, i) => {
      if (!itemSnaps[i].exists()) throw new Error("أحد الأصناف المحددة غير موجود.");
      itemMap.set(id, { ref: itemRefs[i], data: itemSnaps[i].data() });
    });

    const wsMap = new Map();
    uniqueItemIds.forEach((id, i) => {
      wsMap.set(id, {
        ref: wsRefs[i],
        weightGrams: wsSnaps[i].exists() ? asInt(wsSnaps[i].data().weightGrams, "stock") : 0
      });
    });

    const serialMap = new Map();
    uniqueSerialIds.forEach((id, i) => {
      if (serialSnaps[i].exists()) {
        serialMap.set(id, { ref: serialRefs[i], data: serialSnaps[i].data() });
      }
    });

    // التحقق من كفاية المخزون قبل أي كتابة
    const requestedByItem = new Map();
    lines.forEach((line) => {
      requestedByItem.set(line.itemId, (requestedByItem.get(line.itemId) || 0) + line.weightGrams);
    });
    for (const [id, reqGrams] of requestedByItem.entries()) {
      const avail = wsMap.get(id).weightGrams;
      if (reqGrams > avail) {
        const nm = itemMap.get(id).data.name;
        throw new Error(`الرصيد غير كافٍ للصنف "${nm}" في المخزن المحدد (المتاح أقل من الكمية المطلوبة).`);
      }
    }

    // إعادة حساب الأسعار من السجل الفعلي للصنف في Firestore (لا اعتماد على مدخلات يدوية لسعر الكيلو)
    let verifiedSubtotal = 0;
    const verifiedLines = lines.map((line) => {
      const itemData = itemMap.get(line.itemId).data;
      const sackPricePiastres = asInt(itemData.sackPricePiastres, "sackPrice");
      const unitWeightGrams = asInt(itemData.unitWeightGrams, "unitWeight");
      const kiloPricePiastres = computeKiloPricePiastres(sackPricePiastres, unitWeightGrams);
      const total = computeWeightTotalPiastres(line.weightGrams, sackPricePiastres, unitWeightGrams);
      verifiedSubtotal += total;
      return {
        itemId: line.itemId,
        itemCode: itemData.code,
        itemName: itemData.name,
        unit: itemData.unit,
        unitWeightGrams,
        weightGrams: line.weightGrams,
        sackPricePiastres,
        kiloPricePiastres,
        totalPiastres: total,
        serialNumber: line.serialNumber,
        _serialDocId: line.serialDocId
      };
    });

    if (discountPiastres > verifiedSubtotal) {
      throw new Error("قيمة الخصم أكبر من إجمالي الفاتورة الفعلي.");
    }
    const verifiedTotal = verifiedSubtotal - discountPiastres;
    const verifiedPaid =
      paymentMethod === "cash" ? verifiedTotal : paymentMethod === "credit" ? 0 : Math.min(paidPiastres, verifiedTotal);
    const verifiedRemaining = verifiedTotal - verifiedPaid;

    const counters = countersSnap.exists()
      ? countersSnap.data()
      : { salesInvoiceSeq: 0, purchaseReceiptSeq: 0, salesPrefix: "INV-", purchasePrefix: "PUR-" };
    const nextSeq = Math.trunc(Number(counters.salesInvoiceSeq) || 0) + 1;
    const invoiceNo = manualInvoiceNo || `${counters.salesPrefix || "INV-"}${String(nextSeq).padStart(4, "0")}`;

    const invoiceRef = doc(collection(db, "salesInvoices"));
    const customerName = customerSnap ? customerSnap.data().name : "عميل نقدي";

    // 2) All WRITES
    tx.set(countersRef, {
      salesInvoiceSeq: nextSeq,
      purchaseReceiptSeq: Math.trunc(Number(counters.purchaseReceiptSeq) || 0),
      salesPrefix: cleanStr(counters.salesPrefix) || "INV-",
      purchasePrefix: cleanStr(counters.purchasePrefix) || "PUR-",
      updatedAt: serverTimestamp()
    });

    const runningItemStock = new Map();
    const runningWsStock = new Map();
    uniqueItemIds.forEach((id) => {
      runningItemStock.set(id, asInt(itemMap.get(id).data.stockGrams, "itemStock"));
      runningWsStock.set(id, wsMap.get(id).weightGrams);
    });

    const runningSerialRem = new Map();
    serialMap.forEach((val, id) => {
      runningSerialRem.set(id, asInt(val.data.remainingGrams, "serialRem"));
    });

    const storedItems = verifiedLines.map((line) => {
      const newWs = runningWsStock.get(line.itemId) - line.weightGrams;
      const newTotal = Math.max(0, runningItemStock.get(line.itemId) - line.weightGrams);
      runningWsStock.set(line.itemId, newWs);
      runningItemStock.set(line.itemId, newTotal);

      const moveRef = doc(collection(db, "stockMovements"));
      tx.set(moveRef, {
        itemId: line.itemId,
        itemCode: line.itemCode,
        itemName: line.itemName,
        warehouseId,
        type: "sale",
        direction: "out",
        weightGramsDelta: -line.weightGrams,
        weightGramsAfter: newWs,
        sackPricePiastres: line.sackPricePiastres,
        kiloPricePiastres: line.kiloPricePiastres,
        referenceType: "salesInvoice",
        referenceId: invoiceRef.id,
        referenceNo: invoiceNo,
        serialNumber: line.serialNumber,
        date,
        notes,
        createdAt: serverTimestamp(),
        createdBy: userId
      });

      if (line._serialDocId && runningSerialRem.has(line._serialDocId)) {
        const curRem = runningSerialRem.get(line._serialDocId);
        const nextRem = Math.max(0, curRem - line.weightGrams);
        runningSerialRem.set(line._serialDocId, nextRem);
      }

      const { _serialDocId, ...cleanLine } = line;
      return cleanLine;
    });

    uniqueItemIds.forEach((id) => {
      const { ref: itemRef, data: itemData } = itemMap.get(id);
      tx.update(itemRef, {
        code: itemData.code,
        name: itemData.name,
        unit: itemData.unit,
        unitWeightGrams: itemData.unitWeightGrams,
        supplierId: itemData.supplierId,
        warehouseId: itemData.warehouseId,
        sackPricePiastres: itemData.sackPricePiastres,
        minStockGrams: itemData.minStockGrams,
        stockGrams: runningItemStock.get(id),
        createdAt: itemData.createdAt,
        createdBy: itemData.createdBy,
        updatedAt: serverTimestamp()
      });

      tx.set(wsMap.get(id).ref, {
        warehouseId,
        itemId: id,
        weightGrams: runningWsStock.get(id),
        updatedAt: serverTimestamp()
      });
    });

    serialMap.forEach((entry, id) => {
      const d = entry.data;
      const nextRem = runningSerialRem.get(id);
      tx.update(entry.ref, {
        serial: d.serial,
        serialNormalized: d.serialNormalized,
        itemId: d.itemId,
        itemCode: d.itemCode,
        itemName: d.itemName,
        warehouseId: d.warehouseId,
        purchaseReceiptId: d.purchaseReceiptId,
        purchaseInvoiceNo: d.purchaseInvoiceNo,
        weightGrams: d.weightGrams,
        remainingGrams: nextRem,
        status: nextRem === 0 ? "sold" : "available",
        createdAt: d.createdAt,
        updatedAt: serverTimestamp()
      });
    });

    tx.set(invoiceRef, {
      invoiceNo,
      warehouseId,
      customerId,
      customerName,
      date,
      paymentMethod,
      subtotalPiastres: verifiedSubtotal,
      discountPiastres,
      totalPiastres: verifiedTotal,
      paidPiastres: verifiedPaid,
      remainingPiastres: verifiedRemaining,
      totalWeightGrams,
      notes,
      items: storedItems,
      createdAt: serverTimestamp(),
      createdBy: userId
    });

    if (verifiedRemaining > 0 && customerSnap) {
      const cd = customerSnap.data();
      tx.update(customerRef, {
        name: cd.name,
        phone: cd.phone,
        address: cd.address,
        notes: cd.notes,
        balancePiastres: asInt(cd.balancePiastres, "customerBalance") + verifiedRemaining,
        createdAt: cd.createdAt,
        createdBy: cd.createdBy,
        updatedAt: serverTimestamp()
      });
    }

    if (verifiedPaid > 0) {
      const cb = cashBoxSnap.exists()
        ? cashBoxSnap.data()
        : { balancePiastres: 0, totalInPiastres: 0, totalOutPiastres: 0 };
      const newBalance = asInt(cb.balancePiastres, "cashBalance") + verifiedPaid;
      const newIn = asInt(cb.totalInPiastres, "totalIn") + verifiedPaid;
      tx.set(cashBoxRef, {
        balancePiastres: newBalance,
        totalInPiastres: newIn,
        totalOutPiastres: asInt(cb.totalOutPiastres, "totalOut"),
        updatedAt: serverTimestamp()
      });

      const cmRef = doc(collection(db, "cashMovements"));
      tx.set(cmRef, {
        type: "in",
        source: "sale",
        category: "مبيعات",
        amountPiastres: verifiedPaid,
        balanceAfterPiastres: newBalance,
        referenceType: "salesInvoice",
        referenceId: invoiceRef.id,
        referenceNo: invoiceNo,
        date,
        description: `تحصيل فاتورة بيع رقم ${invoiceNo} — ${customerName}`,
        createdAt: serverTimestamp(),
        createdBy: userId
      });
    }

    return { id: invoiceRef.id, invoiceNo };
  });
}

// =========================================================
// Atomic Stock Adjustment (manual in/out with ledger movement)
// =========================================================
export async function adjustWarehouseStock({ itemId, warehouseId, direction, weightGrams, date, notes }) {
  const userId = uid();
  const deltaAbs = asInt(weightGrams, "الوزن");
  if (!itemId || !warehouseId) throw new Error("اختر الصنف والمخزن.");
  if (!["in", "out"].includes(direction)) throw new Error("اتجاه التسوية غير صالح.");
  if (deltaAbs <= 0) throw new Error("الوزن يجب أن يكون أكبر من صفر.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("التاريخ غير صالح.");

  const signedDelta = direction === "in" ? deltaAbs : -deltaAbs;

  await runTransaction(db, async (tx) => {
    const itemRef = doc(db, "items", itemId);
    const wsRef = doc(db, "warehouseStock", stockDocId(warehouseId, itemId));
    const [itemSnap, wsSnap] = await Promise.all([tx.get(itemRef), tx.get(wsRef)]);
    if (!itemSnap.exists()) throw new Error("الصنف غير موجود.");
    const itemData = itemSnap.data();
    const curWs = wsSnap.exists() ? asInt(wsSnap.data().weightGrams, "ws") : 0;
    const nextWs = curWs + signedDelta;
    if (nextWs < 0) throw new Error("لا يمكن خصم وزن أكبر من الرصيد المتاح بالمخزن.");

    const curTotal = asInt(itemData.stockGrams, "itemStock");
    const nextTotal = Math.max(0, curTotal + signedDelta);
    const kiloPricePiastres = computeKiloPricePiastres(itemData.sackPricePiastres, itemData.unitWeightGrams);

    tx.update(itemRef, {
      code: itemData.code,
      name: itemData.name,
      unit: itemData.unit,
      unitWeightGrams: itemData.unitWeightGrams,
      supplierId: itemData.supplierId,
      warehouseId: itemData.warehouseId,
      sackPricePiastres: itemData.sackPricePiastres,
      minStockGrams: itemData.minStockGrams,
      stockGrams: nextTotal,
      createdAt: itemData.createdAt,
      createdBy: itemData.createdBy,
      updatedAt: serverTimestamp()
    });

    tx.set(wsRef, {
      warehouseId,
      itemId,
      weightGrams: nextWs,
      updatedAt: serverTimestamp()
    });

    tx.set(doc(collection(db, "stockMovements")), {
      itemId,
      itemCode: itemData.code,
      itemName: itemData.name,
      warehouseId,
      type: direction === "in" ? "adjustment_in" : "adjustment_out",
      direction,
      weightGramsDelta: signedDelta,
      weightGramsAfter: nextWs,
      sackPricePiastres: itemData.sackPricePiastres,
      kiloPricePiastres,
      referenceType: "manual",
      referenceId: "",
      referenceNo: "",
      serialNumber: "",
      date,
      notes: cleanStr(notes),
      createdAt: serverTimestamp(),
      createdBy: userId
    });
  });
}

// =========================================================
// Atomic Party Payment (Supplier payment OUT / Customer collection IN)
// =========================================================
export async function recordPartyPayment({ partyType, partyId, amountPiastres, date, method, referenceNo, notes }) {
  const userId = uid();
  const amount = asInt(amountPiastres, "المبلغ");
  if (!["supplier", "customer"].includes(partyType)) throw new Error("نوع الطرف غير صالح.");
  if (!partyId) throw new Error("اختر الطرف.");
  if (amount <= 0) throw new Error("المبلغ يجب أن يكون أكبر من صفر.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("التاريخ غير صالح.");
  if (!["cash", "bank"].includes(method)) throw new Error("طريقة الدفع غير صالحة.");

  const col = partyType === "supplier" ? "suppliers" : "customers";
  const direction = partyType === "supplier" ? "out" : "in";
  const source = partyType === "supplier" ? "supplier_payment" : "customer_payment";

  return await runTransaction(db, async (tx) => {
    const partyRef = doc(db, col, partyId);
    const cashBoxRef = doc(db, "meta", "cashBox");
    const [partySnap, cashBoxSnap] = await Promise.all([tx.get(partyRef), tx.get(cashBoxRef)]);
    if (!partySnap.exists()) throw new Error("السجل غير موجود.");

    const pd = partySnap.data();
    const curBal = asInt(pd.balancePiastres, "balance");
    const nextBal = curBal - amount;

    const paymentRef = doc(collection(db, "payments"));
    tx.set(paymentRef, {
      partyType,
      partyId,
      partyName: pd.name,
      direction,
      amountPiastres: amount,
      date,
      method,
      referenceNo: cleanStr(referenceNo),
      notes: cleanStr(notes),
      createdAt: serverTimestamp(),
      createdBy: userId
    });

    tx.update(partyRef, {
      name: pd.name,
      phone: pd.phone,
      address: pd.address,
      notes: pd.notes,
      balancePiastres: nextBal,
      createdAt: pd.createdAt,
      createdBy: pd.createdBy,
      updatedAt: serverTimestamp()
    });

    // تؤثر المدفوعات النقدية على الخزنة في نفس المعاملة
    if (method === "cash") {
      const cb = cashBoxSnap.exists()
        ? cashBoxSnap.data()
        : { balancePiastres: 0, totalInPiastres: 0, totalOutPiastres: 0 };
      const curCb = asInt(cb.balancePiastres, "cashBalance");
      const newCb = direction === "in" ? curCb + amount : curCb - amount;
      const newIn = direction === "in" ? asInt(cb.totalInPiastres, "totalIn") + amount : asInt(cb.totalInPiastres, "totalIn");
      const newOut = direction === "out" ? asInt(cb.totalOutPiastres, "totalOut") + amount : asInt(cb.totalOutPiastres, "totalOut");

      tx.set(cashBoxRef, {
        balancePiastres: newCb,
        totalInPiastres: newIn,
        totalOutPiastres: newOut,
        updatedAt: serverTimestamp()
      });

      tx.set(doc(collection(db, "cashMovements")), {
        type: direction,
        source,
        category: partyType === "supplier" ? "سداد مورد" : "تحصيل عميل",
        amountPiastres: amount,
        balanceAfterPiastres: newCb,
        referenceType: "payment",
        referenceId: paymentRef.id,
        referenceNo: cleanStr(referenceNo),
        date,
        description:
          cleanStr(notes) ||
          (partyType === "supplier" ? `سداد نقدي للمورد ${pd.name}` : `تحصيل نقدي من العميل ${pd.name}`),
        createdAt: serverTimestamp(),
        createdBy: userId
      });
    }

    return paymentRef.id;
  });
}

// =========================================================
// Atomic Manual Cash Movement
// =========================================================
export async function recordManualCashMovement({ type, category, amountPiastres, date, referenceNo, description }) {
  const userId = uid();
  const amount = asInt(amountPiastres, "المبلغ");
  if (!["in", "out"].includes(type)) throw new Error("نوع الحركة غير صالح.");
  if (amount <= 0) throw new Error("المبلغ يجب أن يكون أكبر من صفر.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("التاريخ غير صالح.");
  const cat = cleanStr(category) || (type === "in" ? "إيداع" : "مصروف");

  return await runTransaction(db, async (tx) => {
    const cashBoxRef = doc(db, "meta", "cashBox");
    const cbSnap = await tx.get(cashBoxRef);
    const cb = cbSnap.exists()
      ? cbSnap.data()
      : { balancePiastres: 0, totalInPiastres: 0, totalOutPiastres: 0 };

    const curBal = asInt(cb.balancePiastres, "cashBalance");
    const newBal = type === "in" ? curBal + amount : curBal - amount;
    const newIn = type === "in" ? asInt(cb.totalInPiastres, "totalIn") + amount : asInt(cb.totalInPiastres, "totalIn");
    const newOut = type === "out" ? asInt(cb.totalOutPiastres, "totalOut") + amount : asInt(cb.totalOutPiastres, "totalOut");

    tx.set(cashBoxRef, {
      balancePiastres: newBal,
      totalInPiastres: newIn,
      totalOutPiastres: newOut,
      updatedAt: serverTimestamp()
    });

    const cmRef = doc(collection(db, "cashMovements"));
    tx.set(cmRef, {
      type,
      source: type === "in" ? "manual_in" : "manual_out",
      category: cat,
      amountPiastres: amount,
      balanceAfterPiastres: newBal,
      referenceType: "manual",
      referenceId: "",
      referenceNo: cleanStr(referenceNo),
      date,
      description: cleanStr(description),
      createdAt: serverTimestamp(),
      createdBy: userId
    });

    return cmRef.id;
  });
}
