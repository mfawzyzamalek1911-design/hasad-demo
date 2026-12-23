// ============================================================
// البيانات التجريبية
//
// كل الأرقام هنا بتتكتب عن طريق نفس دوال البرنامج الحقيقية
// (استلام مشتريات، فاتورة بيع، سداد، حركة خزنة)، فالمخزون
// والأرصدة والخزنة والتقارير بتطلع متطابقة مع بعضها دايمًا.
// ============================================================

import {
  saveWarehouse,
  saveParty,
  saveItem,
  createPurchaseReceipt,
  createSalesInvoice,
  recordPartyPayment,
  recordManualCashMovement,
  ADMIN_PERMISSIONS
} from "./db.js";
import { doc, setDoc, collection, getDocs, serverTimestamp, DEMO_UID, clearAllData } from "./localdb.js";

// تاريخ بصيغة YYYY-MM-DD بعيد عن النهارده بعدد أيام
function daysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function serialRange(prefix, count) {
  return Array.from({ length: count }, (_, i) => `${prefix}${String(i + 1).padStart(3, "0")}`).join(", ");
}

export async function seedDemoData() {
  // ---------------- مستخدم تجريبي بصلاحية مدير ----------------
  await setDoc(doc({ __type: "collection", name: "users" }, DEMO_UID), {
    email: "demo@hasad.local",
    displayName: "مالك النشاط",
    role: "admin",
    active: true,
    permissions: { ...ADMIN_PERMISSIONS },
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  // ---------------- بيانات النشاط ----------------
  await setDoc(doc({ __type: "collection", name: "meta" }, "store"), {
    name: "حصاد",
    phone: "0100 123 4567",
    address: "قلين — كفر الشيخ",
    notes: "نسخة تجريبية للعرض",
    updatedAt: serverTimestamp()
  });

  // ---------------- المخازن ----------------
  const whA = await saveWarehouse(null, {
    name: "مخزن قلين الرئيسي",
    location: "قلين — كفر الشيخ",
    manager: "محمود فوزي",
    phone: "0100 123 4567",
    notes: "المخزن الرئيسي للتقاوي والأسمدة"
  });
  const whB = await saveWarehouse(null, {
    name: "مخزن كفر الشيخ",
    location: "كفر الشيخ — شارع الجيش",
    manager: "سيد عبد الحميد",
    phone: "0111 987 6543",
    notes: "مخزن التقاوي والحبوب"
  });
  const whC = await saveWarehouse(null, {
    name: "مخزن دسوق",
    location: "دسوق — كفر الشيخ",
    manager: "عماد الدين",
    phone: "0122 456 7890",
    notes: "مخزن الأرز والبرسيم"
  });

  // ---------------- الموردين ----------------
  const sup = {};
  sup.delta = await saveParty("supplier", null, {
    name: "شركة الدلتا للتقاوي والأسمدة",
    phone: "0100 111 2233",
    address: "طنطا — الغربية",
    notes: "مورد قمح وشعير"
  });
  sup.nile = await saveParty("supplier", null, {
    name: "مؤسسة النيل للتجارة الزراعية",
    phone: "0111 222 3344",
    address: "المحلة الكبرى — الغربية",
    notes: "تقاوي بطاطس وذرة"
  });
  sup.ahmed = await saveParty("supplier", null, {
    name: "أحمد عبد الرحمن — تاجر حبوب",
    phone: "0122 333 4455",
    address: "قلين — كفر الشيخ",
    notes: "توريد شعير"
  });
  sup.amal = await saveParty("supplier", null, {
    name: "شركة الأمل للأسمدة والكيماويات",
    phone: "0100 444 5566",
    address: "دمياط",
    notes: "يوريا وسوبر فوسفات"
  });
  sup.sabry = await saveParty("supplier", null, {
    name: "محمد صبري — مورد أرز",
    phone: "0111 555 6677",
    address: "دسوق — كفر الشيخ",
    notes: "أرز أبيض"
  });
  sup.taawonia = await saveParty("supplier", null, {
    name: "تعاونية قلين الزراعية",
    phone: "0122 666 7788",
    address: "قلين — كفر الشيخ",
    notes: "بذور برسيم"
  });

  // ---------------- العملاء ----------------
  const cus = {};
  cus.mohamed = await saveParty("customer", null, {
    name: "محمد السيد عبد الله",
    phone: "0100 777 8899",
    address: "قرية منية جناح — كفر الشيخ",
    notes: "مزارع — 12 فدان"
  });
  cus.gam3eya = await saveParty("customer", null, {
    name: "جمعية تنمية المجتمع بقلين",
    phone: "0111 888 9900",
    address: "قلين — كفر الشيخ",
    notes: "مشتريات جماعية"
  });
  cus.hussein = await saveParty("customer", null, {
    name: "حسين الشافعي",
    phone: "0122 999 0011",
    address: "قرية أبو عمر — كفر الشيخ",
    notes: "مزارع"
  });
  cus.nour = await saveParty("customer", null, {
    name: "شركة النور للاستثمار الزراعي",
    phone: "0100 101 2020",
    address: "كفر الشيخ — طريق دسوق",
    notes: "شركة — تعامل آجل"
  });
  cus.saber = await saveParty("customer", null, {
    name: "عم صابر — مزرعة أبو عمر",
    phone: "0111 303 4040",
    address: "قرية أبو عمر — كفر الشيخ",
    notes: "مزرعة مواشي"
  });
  cus.ibrahim = await saveParty("customer", null, {
    name: "إبراهيم الدسوقي",
    phone: "0122 505 6060",
    address: "دسوق — كفر الشيخ",
    notes: "تاجر تجزئة"
  });

  // ---------------- الأصناف ----------------
  // سعر الشيكارة بالجنيه — سعر الكيلو بيتحسب أوتوماتيك في البرنامج
  const item = {};
  item.wheat = await saveItem(null, {
    code: "QMH-50",
    name: "قمح",
    unit: "شيكارة",
    unitWeightGrams: 50000,
    supplierId: sup.delta,
    warehouseId: whA,
    sackPricePiastres: 90000,
    minStockGrams: 1000000
  });
  item.barley = await saveItem(null, {
    code: "SHR-50",
    name: "شعير",
    unit: "شيكارة",
    unitWeightGrams: 50000,
    supplierId: sup.ahmed,
    warehouseId: whA,
    sackPricePiastres: 80000,
    minStockGrams: 500000
  });
  item.corn = await saveItem(null, {
    code: "ZRA-50",
    name: "ذرة صفراء",
    unit: "شيكارة",
    unitWeightGrams: 50000,
    supplierId: sup.nile,
    warehouseId: whB,
    sackPricePiastres: 78000,
    minStockGrams: 1000000
  });
  item.potato = await saveItem(null, {
    code: "BTS-50",
    name: "تقاوي بطاطس",
    unit: "شيكارة",
    unitWeightGrams: 50000,
    supplierId: sup.nile,
    warehouseId: whB,
    sackPricePiastres: 340000,
    minStockGrams: 800000
  });
  item.urea = await saveItem(null, {
    code: "YUR-50",
    name: "يوريا",
    unit: "شيكارة",
    unitWeightGrams: 50000,
    supplierId: sup.amal,
    warehouseId: whA,
    sackPricePiastres: 145000,
    minStockGrams: 1000000
  });
  item.phosphate = await saveItem(null, {
    code: "SPH-50",
    name: "سوبر فوسفات",
    unit: "شيكارة",
    unitWeightGrams: 50000,
    supplierId: sup.amal,
    warehouseId: whA,
    sackPricePiastres: 92000,
    minStockGrams: 500000
  });
  item.clover = await saveItem(null, {
    code: "BRS-25",
    name: "برسيم",
    unit: "شيكارة",
    unitWeightGrams: 25000,
    supplierId: sup.taawonia,
    warehouseId: whC,
    sackPricePiastres: 180000,
    minStockGrams: 900000
  });
  item.rice = await saveItem(null, {
    code: "ARZ-50",
    name: "أرز أبيض",
    unit: "شيكارة",
    unitWeightGrams: 50000,
    supplierId: sup.sabry,
    warehouseId: whC,
    sackPricePiastres: 175000,
    minStockGrams: 1000000
  });

  // ---------------- الخزنة: الرصيد الافتتاحي ----------------
  await recordManualCashMovement({
    type: "in",
    category: "رأس المال",
    amountPiastres: 40000000,
    date: daysAgo(24),
    referenceNo: "",
    description: "رصيد افتتاحي للخزنة"
  });

  // ---------------- إيصالات الشراء ----------------
  // قمح: 100 شيكارة آجل من شركة الدلتا
  await createPurchaseReceipt({
    warehouseId: whA,
    supplierId: sup.delta,
    date: daysAgo(22),
    paymentMethod: "credit",
    notes: "توريد قمح — شيكارة 50 كجم",
    items: [
      {
        itemId: item.wheat,
        sackCount: 100,
        weightGrams: 5000000,
        sackPricePiastres: 90000,
        unitWeightGrams: 50000,
        serialNumber: serialRange("QM-26-", 100)
      }
    ]
  });

  // يوريا وسوبر فوسفات آجل من شركة الأمل
  await createPurchaseReceipt({
    warehouseId: whA,
    supplierId: sup.amal,
    date: daysAgo(20),
    paymentMethod: "credit",
    notes: "أسمدة موسم الشتاء",
    items: [
      {
        itemId: item.urea,
        sackCount: 60,
        weightGrams: 3000000,
        sackPricePiastres: 145000,
        unitWeightGrams: 50000,
        serialNumber: ""
      },
      {
        itemId: item.phosphate,
        sackCount: 50,
        weightGrams: 2500000,
        sackPricePiastres: 92000,
        unitWeightGrams: 50000,
        serialNumber: ""
      }
    ]
  });

  // ذرة وتقاوي بطاطس — دفع جزئي
  await createPurchaseReceipt({
    warehouseId: whB,
    supplierId: sup.nile,
    date: daysAgo(16),
    paymentMethod: "partial",
    paidPiastres: 3000000,
    notes: "دفعة مقدمة 300 ألف، والباقي على الحساب",
    items: [
      {
        itemId: item.corn,
        sackCount: 80,
        weightGrams: 4000000,
        sackPricePiastres: 78000,
        unitWeightGrams: 50000,
        serialNumber: ""
      },
      {
        itemId: item.potato,
        sackCount: 30,
        weightGrams: 1500000,
        sackPricePiastres: 340000,
        unitWeightGrams: 50000,
        serialNumber: serialRange("BT-26-", 30)
      }
    ]
  });

  // أرز نقدي
  await createPurchaseReceipt({
    warehouseId: whC,
    supplierId: sup.sabry,
    date: daysAgo(12),
    paymentMethod: "cash",
    notes: "أرز أبيض — توريد نقدي",
    items: [
      {
        itemId: item.rice,
        sackCount: 60,
        weightGrams: 3000000,
        sackPricePiastres: 175000,
        unitWeightGrams: 50000,
        serialNumber: ""
      }
    ]
  });

  // برسيم نقدي
  await createPurchaseReceipt({
    warehouseId: whC,
    supplierId: sup.taawonia,
    date: daysAgo(11),
    paymentMethod: "cash",
    notes: "بذور برسيم — شيكارة 25 كجم",
    items: [
      {
        itemId: item.clover,
        sackCount: 40,
        weightGrams: 1000000,
        sackPricePiastres: 180000,
        unitWeightGrams: 25000,
        serialNumber: ""
      }
    ]
  });

  // شعير نقدي
  await createPurchaseReceipt({
    warehouseId: whA,
    supplierId: sup.ahmed,
    date: daysAgo(10),
    paymentMethod: "cash",
    notes: "شعير — توريد من تاجر محلي",
    items: [
      {
        itemId: item.barley,
        sackCount: 40,
        weightGrams: 2000000,
        sackPricePiastres: 80000,
        unitWeightGrams: 50000,
        serialNumber: serialRange("SH-26-", 40)
      }
    ]
  });

  // ---------------- مصروف تشغيل ----------------
  await recordManualCashMovement({
    type: "out",
    category: "مصاريف تشغيل",
    amountPiastres: 250000,
    date: daysAgo(9),
    referenceNo: "EXP-118",
    description: "نقل وشحن"
  });
  // ---------------- فواتير البيع ----------------
  await createSalesInvoice({
    warehouseId: whA,
    customerId: "",
    date: daysAgo(8),
    paymentMethod: "cash",
    notes: "بيع نقدي",
    items: [
      {
        itemId: item.wheat,
        weightGrams: 1200000,
        sackPricePiastres: 90000,
        unitWeightGrams: 50000,
        serialNumber: ""
      }
    ]
  });

  await createSalesInvoice({
    warehouseId: whA,
    customerId: cus.mohamed,
    date: daysAgo(7),
    paymentMethod: "credit",
    notes: "على الحساب — موسم الشتاء",
    items: [
      {
        itemId: item.urea,
        weightGrams: 500000,
        sackPricePiastres: 145000,
        unitWeightGrams: 50000,
        serialNumber: ""
      }
    ]
  });

  await createSalesInvoice({
    warehouseId: whB,
    customerId: cus.hussein,
    date: daysAgo(6),
    paymentMethod: "credit",
    notes: "ذرة للعلف",
    items: [
      {
        itemId: item.corn,
        weightGrams: 800000,
        sackPricePiastres: 78000,
        unitWeightGrams: 50000,
        serialNumber: ""
      }
    ]
  });

  await createSalesInvoice({
    warehouseId: whB,
    customerId: cus.nour,
    date: daysAgo(5),
    paymentMethod: "credit",
    notes: "تقاوي بطاطس — شركة النور",
    items: [
      {
        itemId: item.potato,
        weightGrams: 300000,
        sackPricePiastres: 340000,
        unitWeightGrams: 50000,
        serialNumber: ""
      }
    ]
  });

  // ---------------- سداد لمورد ----------------
  await recordPartyPayment({
    partyType: "supplier",
    partyId: sup.delta,
    amountPiastres: 10000000,
    date: daysAgo(5),
    method: "cash",
    referenceNo: "RC-1042",
    notes: "دفعة على حساب توريد القمح"
  });

  await createSalesInvoice({
    warehouseId: whC,
    customerId: cus.gam3eya,
    date: daysAgo(4),
    paymentMethod: "partial",
    paidPiastres: 1000000,
    notes: "تحصيل 10 آلاف، والباقي على الحساب",
    items: [
      {
        itemId: item.rice,
        weightGrams: 600000,
        sackPricePiastres: 175000,
        unitWeightGrams: 50000,
        serialNumber: ""
      }
    ]
  });

  await createSalesInvoice({
    warehouseId: whC,
    customerId: cus.saber,
    date: daysAgo(3),
    paymentMethod: "credit",
    notes: "برسيم للمزرعة",
    items: [
      {
        itemId: item.clover,
        weightGrams: 150000,
        sackPricePiastres: 180000,
        unitWeightGrams: 25000,
        serialNumber: ""
      }
    ]
  });

  // ---------------- تحصيل من عميل ----------------
  await recordPartyPayment({
    partyType: "customer",
    partyId: cus.mohamed,
    amountPiastres: 1000000,
    date: daysAgo(2),
    method: "cash",
    referenceNo: "",
    notes: "تحصيل جزء من الحساب"
  });

  await createSalesInvoice({
    warehouseId: whA,
    customerId: cus.ibrahim,
    date: daysAgo(0),
    paymentMethod: "credit",
    notes: "سوبر فوسفات — تاجر تجزئة",
    items: [
      {
        itemId: item.phosphate,
        weightGrams: 300000,
        sackPricePiastres: 92000,
        unitWeightGrams: 50000,
        serialNumber: ""
      }
    ]
  });

  await createSalesInvoice({
    warehouseId: whA,
    customerId: "",
    date: daysAgo(0),
    paymentMethod: "cash",
    notes: "بيع نقدي — شعير",
    items: [
      {
        itemId: item.barley,
        weightGrams: 400000,
        sackPricePiastres: 80000,
        unitWeightGrams: 50000,
        serialNumber: ""
      }
    ]
  });

}

// تشغيل البذور لو قاعدة البيانات فاضية
export async function ensureSeeded() {
  const snap = await getDocs(collection({ __type: "localDb" }, "warehouses"));
  if (snap.size > 0) return false;
  await seedDemoData();
  return true;
}

// إعادة ضبط كاملة: تفريغ ثم بذر من جديد
export async function resetDemoData() {
  clearAllData();
  await seedDemoData();
}
