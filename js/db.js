// ============================================================
// طبقة البيانات — كل التعامل مع Firebase من هنا وبس.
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
} from "./backend.js";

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
  warehouses: "warehouses",
  suppliers: "suppliers",
  customers: "customers",
  items: "items",
  stock: "stock",
  serials: "serials",
  purchases: "purchases",
  sales: "sales",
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
    // بنضمن وجود حقول سعر البيع في أي تحديث (قواعد Firestore بتشترطها)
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

export function isAdmin(profile) {
  return !!profile && profile.role === "admin";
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
    minSacks: Number(item.minSacks || 0)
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

    // الأصناف والمخزون
    const itemSnaps = [];
    const stockSnaps = [];
    for (const l of lines) {
      itemSnaps.push(await tx.get(doc(db, COL.items, l.itemId)));
      stockSnaps.push(await tx.get(doc(db, COL.stock, l.itemId)));
    }
    // بنقرأ كروت السيريالات الموجودة (بنكتب فوقها لو الرقم متكرر — مش بنوقف الفاتورة)
    const existingSerials = {};
    for (const code of allSerials) {
      const s = await tx.get(doc(db, COL.serials, code));
      if (s.exists()) existingSerials[code] = true;
    }

    // ---------- 2) نحسب الإجماليات ----------
    let subtotal = 0;
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      const item = itemSnaps[i].data();
      // سعر الكيلو = إجمالي السطر ÷ وزنه (وبيساوي سعر الشكارة ÷ وزنها لما الوزن مطابق)
      l.kiloPricePiastres = kiloPrice(l.sackPricePiastres, item.sackWeightGrams);
      l.totalPiastres = l.qtySacks * l.sackPricePiastres;
      subtotal += l.totalPiastres;
    }
    const discount = Math.round(header.discountPiastres || 0);
    const tax = Math.round(header.taxPiastres || 0);
    const net = subtotal - discount + tax;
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

    // السطور + زيادة المخزون + تسجيل السيريالات
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      const item = itemSnaps[i].data();
      const stockSnap = stockSnaps[i];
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
        serials: l.serials.map((s) => s.trim().toUpperCase()),
        noSerials: !!l.noSerials // true = السطر اتسجل من غير أرقام سيريال
      });

      const oldWeight = stockSnap.exists() ? Number(stockSnap.data().weightGrams || 0) : 0;
      const newWeight = oldWeight + Math.round(l.weightGrams);
      tx.set(doc(db, COL.stock, l.itemId), {
        itemId: l.itemId,
        warehouseId: item.warehouseId,
        weightGrams: newWeight,
        updatedAt: serverTimestamp()
      }, { merge: true });

      // متوسط التكلفة = (قيمة المخزون القديمة + قيمة الفاتورة) ÷ (الوزن القديم + وزن الفاتورة)
      const oldValue = stockValueOf(item, oldWeight);
      tx.set(doc(db, COL.items, l.itemId), costStateFields(item, newWeight, oldValue + l.totalPiastres, {
        lastPurchaseSackPricePiastres: Math.round(l.sackPricePiastres),
        lastPurchaseKiloPricePiastres: l.kiloPricePiastres,
        lastPurchaseAt: header.date,
        lastPurchaseSupplierName: supplierName
      }), { merge: true });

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

    // الأصناف والمخزون
    const itemSnaps = [];
    const stockSnaps = [];
    for (const l of lines) {
      itemSnaps.push(await tx.get(doc(db, COL.items, l.itemId)));
      stockSnaps.push(await tx.get(doc(db, COL.stock, l.itemId)));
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

    // ---------- حساب الإجماليات + التأكد من كفاية المخزون ----------
    let subtotal = 0;
    let cost = 0;
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      const item = itemSnaps[i].data();
      const available = stockSnaps[i].exists() ? Number(stockSnaps[i].data().weightGrams || 0) : 0;
      if (l.weightGrams > available) {
        throw new Error(`الكمية غير كافية في ${item.name}. المتاح ${(available / 1000).toFixed(2)} كجم بس.`);
      }
      // الإجمالي: لو الشاشة حسبته من سعر الوحدة (شكارة أو كجم) بنستخدمه زي ما هو،
      // وإلا بنحسبه من الوزن × سعر الكيلو
      l.totalPiastres = Number.isInteger(l.totalPiastres) && l.totalPiastres > 0
        ? l.totalPiastres
        : valueOfWeight(l.weightGrams, l.kiloPricePiastres);
      // التكلفة وقت البيع = متوسط التكلفة المرجّح للصنف (مش آخر سعر شراء)
      l.costKiloPiastres = avgCostOf(item);
      l.costPiastres = valueOfWeight(l.weightGrams, l.costKiloPiastres);
      subtotal += l.totalPiastres;
      cost += l.costPiastres;
    }
    const discount = Math.round(header.discountPiastres || 0);
    const net = subtotal - discount;
    const paid = Math.min(Math.round(header.paidPiastres || 0), net);

    // ---------- توزيع الوزن على الشكارة من الأقدم للأحدث (FIFO) ----------
    // بنحسب التوزيع في الذاكرة قبل أي كتابة، عشان معاملة Firestore تسمح بالقراءة قبل الكتابة بس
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
      netPiastres: net,
      paidPiastres: paid,
      costPiastres: cost,
      profitPiastres: net - cost,
      note: (header.note || "").trim(),
      lineCount: lines.length,
      createdBy: user.uid,
      createdByName: user.name || "",
      createdByEmail: user.email || "",
      status: "active",
      createdAt: serverTimestamp()
    });

    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      const item = itemSnaps[i].data();
      const stockSnap = stockSnaps[i];

      // نقص المخزون
      const available = stockSnap.exists() ? Number(stockSnap.data().weightGrams || 0) : 0;
      tx.set(doc(db, COL.stock, l.itemId), {
        itemId: l.itemId,
        warehouseId: item.warehouseId,
        weightGrams: available - l.weightGrams,
        updatedAt: serverTimestamp()
      }, { merge: true });

      // بننزّل قيمة المخزون بالتكلفة المتوسطة — المتوسط نفسه مبيتغيّرش بالبيع
      const valueBefore = stockValueOf(item, available);
      tx.set(doc(db, COL.items, l.itemId),
        costStateFields(item, available - l.weightGrams, valueBefore - l.costPiastres),
        { merge: true });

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

    return { id: saleRef.id, invoiceNo, net, paid, profit: net - cost };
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
    const itemSnaps = [];
    for (const l of purLines) itemSnaps.push(await tx.get(doc(db, COL.items, l.itemId)));

    // الفاتورة ممكن تكون من غير مورد مسجل
    const hasSup = !!pur.supplierId;
    const supplierRef = hasSup ? doc(db, COL.suppliers, pur.supplierId) : null;
    const cashRef = doc(db, COL.meta, "cashBox");
    const supplierSnap = hasSup ? await tx.get(supplierRef) : null;
    const cashSnap = await tx.get(cashRef);

    const lines = purLines;
    const stockSnaps = [];
    for (const l of lines) stockSnaps.push(await tx.get(doc(db, COL.stock, l.itemId)));

    for (let i = 0; i < lines.length; i++) {
      const avail = stockSnaps[i].exists() ? Number(stockSnaps[i].data().weightGrams || 0) : 0;
      if (avail < Number(lines[i].weightGrams || 0)) {
        throw new Error(`مينفعش تلغي الفاتورة: بضاعة ${lines[i].itemName} اتباعت أو اتحركت. اعمل جرد بعدها.`);
      }
    }

    for (let i = 0; i < lines.length; i++) {
      const avail = stockSnaps[i].exists() ? Number(stockSnaps[i].data().weightGrams || 0) : 0;
      const newGrams = avail - Number(lines[i].weightGrams || 0);
      tx.set(doc(db, COL.stock, lines[i].itemId), {
        itemId: lines[i].itemId,
        warehouseId: pur.warehouseId || "",
        weightGrams: newGrams,
        updatedAt: serverTimestamp()
      }, { merge: true });

      // إلغاء الفاتورة بيرجّع متوسط التكلفة لحاله قبلها (بنشيل قيمة السطر)
      const itemData = itemSnaps[i] && itemSnaps[i].exists() ? itemSnaps[i].data() : {};
      const valueBefore = stockValueOf(itemData, avail);
      tx.set(doc(db, COL.items, lines[i].itemId),
        costStateFields(itemData, newGrams, valueBefore - Number(lines[i].totalPiastres || 0)),
        { merge: true });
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
    const stockSnaps = [];
    for (const l of lines) stockSnaps.push(await tx.get(doc(db, COL.stock, l.itemId)));
    const itemSnaps = [];
    for (const l of lines) itemSnaps.push(await tx.get(doc(db, COL.items, l.itemId)));

    for (let i = 0; i < lines.length; i++) {
      const avail = stockSnaps[i].exists() ? Number(stockSnaps[i].data().weightGrams || 0) : 0;
      const newGrams = avail + Number(lines[i].weightGrams || 0);
      tx.set(doc(db, COL.stock, lines[i].itemId), {
        itemId: lines[i].itemId,
        warehouseId: (stockSnaps[i].exists() && stockSnaps[i].data().warehouseId) || "",
        weightGrams: newGrams,
        updatedAt: serverTimestamp()
      }, { merge: true });

      // بنرجّع قيمة البضاعة اللي رجعت للمخزن بنفس تكلفتها وقت البيع
      const itemData = itemSnaps[i] && itemSnaps[i].exists() ? itemSnaps[i].data() : {};
      const backCost = Number(lines[i].costPiastres || 0) ||
        valueOfWeight(Number(lines[i].weightGrams || 0), avgCostOf(itemData));
      const valueBefore = stockValueOf(itemData, avail);
      tx.set(doc(db, COL.items, lines[i].itemId),
        costStateFields(itemData, newGrams, valueBefore + backCost),
        { merge: true });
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
