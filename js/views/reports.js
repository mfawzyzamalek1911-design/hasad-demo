import { state, getWarehouseName, getItemById } from "../store.js";
import { icons } from "../icons.js";
import {
  computeKiloPricePiastres,
  computeWeightTotalPiastres,
  computeSackCountDisplay,
  formatPiastres,
  formatGrams,
  formatDateAr,
  todayIsoDate
} from "../units.js";
import { esc, emptyState, exportCsv, paymentMethodLabel, printHtml } from "../ui.js";

function firstDayOfMonthIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

let fromDate = firstDayOfMonthIso();
let toDate = todayIsoDate();
let reportTab = "sales"; // 'sales' | 'purchases' | 'stock' | 'profits' | 'lowstock' | 'balances' | 'items'

/**
 * حساب متوسط تكلفة الكيلو المرجّح بالأعداد الصحيحة من إيصالات الشراء الفعلية فقط.
 * لا توجد أي هوامش ربح افتراضية أو بيانات تقديرية وهمية.
 */
function buildAvgPurchaseCostMap() {
  const totals = new Map();
  state.purchaseReceipts.forEach((rec) => {
    (rec.items || []).forEach((line) => {
      const prev = totals.get(line.itemId) || { weightGrams: 0, costPiastres: 0 };
      prev.weightGrams += Math.trunc(Number(line.weightGrams) || 0);
      prev.costPiastres += Math.trunc(Number(line.totalPiastres) || 0);
      totals.set(line.itemId, prev);
    });
  });
  return totals;
}

function buildCurrentStockRows() {
  const rows = [];
  const seen = new Set();
  state.warehouseStock.forEach((ws) => {
    const item = getItemById(ws.itemId);
    if (!item) return;
    seen.add(`${ws.warehouseId}__${ws.itemId}`);
    rows.push({
      warehouseId: ws.warehouseId,
      warehouseName: getWarehouseName(ws.warehouseId),
      item,
      weightGrams: Math.trunc(Number(ws.weightGrams) || 0)
    });
  });
  state.items.forEach((item) => {
    const key = `${item.warehouseId}__${item.id}`;
    if (seen.has(key)) return;
    rows.push({
      warehouseId: item.warehouseId,
      warehouseName: getWarehouseName(item.warehouseId),
      item,
      weightGrams: 0
    });
  });
  return rows.sort((a, b) => a.item.name.localeCompare(b.item.name, "ar"));
}

export function renderReports(container) {
  const salesInRange = state.salesInvoices.filter((i) => (!fromDate || i.date >= fromDate) && (!toDate || i.date <= toDate));
  const purchasesInRange = state.purchaseReceipts.filter(
    (r) => (!fromDate || r.date >= fromDate) && (!toDate || r.date <= toDate)
  );

  const totalSales = salesInRange.reduce((s, i) => s + (Number(i.totalPiastres) || 0), 0);
  const totalPurchases = purchasesInRange.reduce((s, r) => s + (Number(r.subtotalPiastres) || 0), 0);
  const totalReceivables = state.customers.reduce((s, c) => s + (Number(c.balancePiastres) || 0), 0);
  const totalPayables = state.suppliers.reduce((s, sp) => s + (Number(sp.balancePiastres) || 0), 0);
  const inventoryValue = state.items.reduce(
    (s, item) => s + computeWeightTotalPiastres(item.stockGrams, item.sackPricePiastres, item.unitWeightGrams),
    0
  );
  const lowStockItems = state.items.filter((i) => (Number(i.stockGrams) || 0) <= (Number(i.minStockGrams) || 0));

  // تجميع مبيعات الأصناف
  const itemSalesMap = new Map();
  salesInRange.forEach((inv) => {
    (inv.items || []).forEach((line) => {
      const prev = itemSalesMap.get(line.itemId) || {
        code: line.itemCode,
        name: line.itemName,
        weightGrams: 0,
        totalPiastres: 0
      };
      prev.weightGrams += Number(line.weightGrams) || 0;
      prev.totalPiastres += Number(line.totalPiastres) || 0;
      itemSalesMap.set(line.itemId, prev);
    });
  });
  const itemSalesList = [...itemSalesMap.values()].sort((a, b) => b.totalPiastres - a.totalPiastres);

  let bodyHtml = "";
  let exportConfig = { filename: "report.csv", headers: [], rows: [] };

  if (reportTab === "sales") {
    exportConfig = {
      filename: `مبيعات_${fromDate}_${toDate}.csv`,
      headers: ["رقم الفاتورة", "التاريخ", "العميل", "المخزن", "الدفع", "الوزن (كجم)", "الصافي (ج.م)", "المتبقي (ج.م)"],
      rows: salesInRange.map((i) => [
        i.invoiceNo,
        i.date,
        i.customerName,
        getWarehouseName(i.warehouseId),
        paymentMethodLabel(i.paymentMethod),
        formatGrams(i.totalWeightGrams, false),
        formatPiastres(i.totalPiastres, false),
        formatPiastres(i.remainingPiastres, false)
      ])
    };
    bodyHtml =
      salesInRange.length === 0
        ? emptyState({ title: "لا توجد مبيعات في الفترة المحددة" })
        : `
      <div class="ledger-table-wrap">
        <table class="ledger-table">
          <thead><tr><th>الفاتورة</th><th>التاريخ</th><th>العميل</th><th>المخزن</th><th>الدفع</th><th>الوزن</th><th>الصافي</th><th>المتبقي</th></tr></thead>
          <tbody>
            ${salesInRange
              .map(
                (i) => `<tr>
              <td class="tabular-nums font-bold">${esc(i.invoiceNo)}</td>
              <td class="tabular-nums">${esc(formatDateAr(i.date))}</td>
              <td>${esc(i.customerName)}</td>
              <td>${esc(getWarehouseName(i.warehouseId))}</td>
              <td>${esc(paymentMethodLabel(i.paymentMethod))}</td>
              <td class="tabular-nums">${esc(formatGrams(i.totalWeightGrams))}</td>
              <td class="tabular-nums font-bold">${esc(formatPiastres(i.totalPiastres))}</td>
              <td class="tabular-nums">${esc(formatPiastres(i.remainingPiastres))}</td>
            </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;
  } else if (reportTab === "purchases") {
    exportConfig = {
      filename: `مشتريات_${fromDate}_${toDate}.csv`,
      headers: ["رقم الإيصال", "التاريخ", "المورد", "المخزن", "الدفع", "الوزن (كجم)", "الإجمالي (ج.م)", "المتبقي (ج.م)"],
      rows: purchasesInRange.map((r) => [
        r.invoiceNo,
        r.date,
        r.supplierName,
        getWarehouseName(r.warehouseId),
        paymentMethodLabel(r.paymentMethod),
        formatGrams(r.totalWeightGrams, false),
        formatPiastres(r.subtotalPiastres, false),
        formatPiastres(r.remainingPiastres, false)
      ])
    };
    bodyHtml =
      purchasesInRange.length === 0
        ? emptyState({ title: "لا توجد مشتريات في الفترة المحددة" })
        : `
      <div class="ledger-table-wrap">
        <table class="ledger-table">
          <thead><tr><th>الإيصال</th><th>التاريخ</th><th>المورد</th><th>المخزن</th><th>الدفع</th><th>الوزن</th><th>الإجمالي</th><th>المتبقي</th></tr></thead>
          <tbody>
            ${purchasesInRange
              .map(
                (r) => `<tr>
              <td class="tabular-nums font-bold">${esc(r.invoiceNo)}</td>
              <td class="tabular-nums">${esc(formatDateAr(r.date))}</td>
              <td>${esc(r.supplierName)}</td>
              <td>${esc(getWarehouseName(r.warehouseId))}</td>
              <td>${esc(paymentMethodLabel(r.paymentMethod))}</td>
              <td class="tabular-nums">${esc(formatGrams(r.totalWeightGrams))}</td>
              <td class="tabular-nums font-bold">${esc(formatPiastres(r.subtotalPiastres))}</td>
              <td class="tabular-nums">${esc(formatPiastres(r.remainingPiastres))}</td>
            </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;
  } else if (reportTab === "stock") {
    const stockRows = buildCurrentStockRows();
    exportConfig = {
      filename: `المخزون_الحالي_${todayIsoDate()}.csv`,
      headers: ["الكود", "الصنف", "المخزن", "عدد الشكاير", "الوزن المتاح (كجم)", "سعر الكيلو (ج.م)", "القيمة (ج.م)", "الحالة"],
      rows: stockRows.map((r) => [
        r.item.code,
        r.item.name,
        r.warehouseName,
        computeSackCountDisplay(r.weightGrams, r.item.unitWeightGrams),
        formatGrams(r.weightGrams, false),
        formatPiastres(computeKiloPricePiastres(r.item.sackPricePiastres, r.item.unitWeightGrams), false),
        formatPiastres(computeWeightTotalPiastres(r.weightGrams, r.item.sackPricePiastres, r.item.unitWeightGrams), false),
        r.weightGrams <= (Number(r.item.minStockGrams) || 0) ? "منخفض" : "متاح"
      ])
    };
    bodyHtml =
      stockRows.length === 0
        ? emptyState({ title: "لا توجد أصناف في المخزون بعد" })
        : `
      <div class="ledger-table-wrap">
        <table class="ledger-table">
          <thead><tr><th>الكود</th><th>الصنف</th><th>المخزن</th><th>الشكاير</th><th>الوزن المتاح</th><th>سعر الكيلو</th><th>القيمة</th><th>الحالة</th></tr></thead>
          <tbody>
            ${stockRows
              .map((r) => {
                const isLow = r.weightGrams <= (Number(r.item.minStockGrams) || 0);
                return `<tr>
                  <td class="tabular-nums font-bold">${esc(r.item.code)}</td>
                  <td class="font-bold">${esc(r.item.name)}</td>
                  <td>${esc(r.warehouseName)}</td>
                  <td class="tabular-nums">${esc(computeSackCountDisplay(r.weightGrams, r.item.unitWeightGrams))}</td>
                  <td class="tabular-nums font-bold">${esc(formatGrams(r.weightGrams))}</td>
                  <td class="tabular-nums text-forest font-bold">${esc(
                    formatPiastres(computeKiloPricePiastres(r.item.sackPricePiastres, r.item.unitWeightGrams))
                  )}</td>
                  <td class="tabular-nums font-bold">${esc(
                    formatPiastres(computeWeightTotalPiastres(r.weightGrams, r.item.sackPricePiastres, r.item.unitWeightGrams))
                  )}</td>
                  <td>${isLow ? `<span class="badge-danger">منخفض</span>` : `<span class="badge-accent">متاح</span>`}</td>
                </tr>`;
              })
              .join("")}
          </tbody>
        </table>
      </div>
    `;
  } else if (reportTab === "profits") {
    const costMap = buildAvgPurchaseCostMap();
    const profitByItem = new Map();
    let totalDiscounts = 0;

    salesInRange.forEach((inv) => {
      totalDiscounts += Math.trunc(Number(inv.discountPiastres) || 0);
      (inv.items || []).forEach((line) => {
        const entry = profitByItem.get(line.itemId) || {
          code: line.itemCode,
          name: line.itemName,
          soldWeightGrams: 0,
          revenuePiastres: 0,
          costPiastres: 0,
          hasPurchaseData: false
        };
        const w = Math.trunc(Number(line.weightGrams) || 0);
        const rev = Math.trunc(Number(line.totalPiastres) || 0);
        entry.soldWeightGrams += w;
        entry.revenuePiastres += rev;

        const cData = costMap.get(line.itemId);
        if (cData && cData.weightGrams > 0) {
          entry.hasPurchaseData = true;
          entry.costPiastres += Math.round((w * cData.costPiastres) / cData.weightGrams);
        }
        profitByItem.set(line.itemId, entry);
      });
    });

    const profitRows = [...profitByItem.values()].sort((a, b) => b.revenuePiastres - a.revenuePiastres);
    const totalRevenue = profitRows.reduce((s, r) => s + r.revenuePiastres, 0);
    const totalCost = profitRows.reduce((s, r) => s + r.costPiastres, 0);
    const grossProfit = totalRevenue - totalDiscounts - totalCost;
    const manualExpenses = state.cashMovements
      .filter((m) => m.source === "manual_out" && (!fromDate || m.date >= fromDate) && (!toDate || m.date <= toDate))
      .reduce((s, m) => s + (Number(m.amountPiastres) || 0), 0);
    const netEstimatedProfit = grossProfit - manualExpenses;

    exportConfig = {
      filename: `أرباح_تقديرية_${fromDate}_${toDate}.csv`,
      headers: ["الكود", "الصنف", "الوزن المباع (كجم)", "الإيراد (ج.م)", "التكلفة التقديرية (ج.م)", "مجمل الربح التقديري (ج.م)"],
      rows: profitRows.map((r) => [
        r.code,
        r.name,
        formatGrams(r.soldWeightGrams, false),
        formatPiastres(r.revenuePiastres, false),
        r.hasPurchaseData ? formatPiastres(r.costPiastres, false) : "بدون مشتريات",
        r.hasPurchaseData ? formatPiastres(r.revenuePiastres - r.costPiastres, false) : "—"
      ])
    };

    bodyHtml =
      profitRows.length === 0
        ? emptyState({ title: "لا توجد مبيعات في الفترة المحددة لحساب الأرباح" })
        : `
      <div class="space-y-4">
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-surface-line divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-surface-line bg-surface-subtle">
          <div class="p-4">
            <div class="text-xs text-neutral-600 font-bold">صافي إيراد المبيعات (بعد الخصم)</div>
            <div class="text-lg font-extrabold tabular-nums mt-1">${esc(formatPiastres(totalRevenue - totalDiscounts))}</div>
          </div>
          <div class="p-4">
            <div class="text-xs text-neutral-600 font-bold">تكلفة المبيعات (من المشتريات)</div>
            <div class="text-lg font-extrabold tabular-nums mt-1">${esc(formatPiastres(totalCost))}</div>
          </div>
          <div class="p-4">
            <div class="text-xs text-neutral-600 font-bold">مصروفات الخزنة اليدوية</div>
            <div class="text-lg font-extrabold tabular-nums mt-1 text-red-800">${esc(formatPiastres(manualExpenses))}</div>
          </div>
          <div class="p-4">
            <div class="text-xs text-neutral-600 font-bold">صافي الربح التقديري</div>
            <div class="text-lg font-extrabold tabular-nums mt-1 ${netEstimatedProfit < 0 ? "text-red-800" : "text-forest"}">${esc(
          formatPiastres(netEstimatedProfit)
        )}</div>
          </div>
        </div>

        <div class="ledger-table-wrap">
          <table class="ledger-table">
            <thead><tr><th>الكود</th><th>الصنف</th><th>الوزن المباع</th><th>الإيراد</th><th>التكلفة التقديرية</th><th>مجمل الربح</th></tr></thead>
            <tbody>
              ${profitRows
                .map((r) => {
                  const g = r.revenuePiastres - r.costPiastres;
                  return `<tr>
                    <td class="tabular-nums font-bold">${esc(r.code)}</td>
                    <td class="font-bold">${esc(r.name)}</td>
                    <td class="tabular-nums">${esc(formatGrams(r.soldWeightGrams))}</td>
                    <td class="tabular-nums font-bold">${esc(formatPiastres(r.revenuePiastres))}</td>
                    <td class="tabular-nums">${r.hasPurchaseData ? esc(formatPiastres(r.costPiastres)) : `<span class="badge-neutral">لا توجد فواتير شراء</span>`}</td>
                    <td class="tabular-nums font-extrabold ${!r.hasPurchaseData ? "text-neutral-500" : g < 0 ? "text-red-800" : "text-forest"}">${
                    r.hasPurchaseData ? esc(formatPiastres(g)) : "—"
                  }</td>
                  </tr>`;
                })
                .join("")}
            </tbody>
          </table>
        </div>
        <p class="text-[11px] text-neutral-500">تُحسب التكلفة التقديرية كمتوسط مرجّح من إيصالات الشراء الفعلية المسجلة فقط (مقسومًا على الوزن). الأصناف التي ليس لها إيصالات شراء لا يُفترض لها تكلفة.</p>
      </div>
    `;
  } else if (reportTab === "lowstock") {
    exportConfig = {
      filename: `النواقص_${todayIsoDate()}.csv`,
      headers: ["الكود", "الصنف", "المخزن", "المتاح (كجم)", "الحد الأدنى (كجم)", "سعر الكيلو (ج.م)"],
      rows: lowStockItems.map((i) => [
        i.code,
        i.name,
        getWarehouseName(i.warehouseId),
        formatGrams(i.stockGrams, false),
        formatGrams(i.minStockGrams, false),
        formatPiastres(computeKiloPricePiastres(i.sackPricePiastres, i.unitWeightGrams), false)
      ])
    };
    bodyHtml =
      lowStockItems.length === 0
        ? emptyState({ title: "لا توجد أصناف منخفضة المخزون حاليًا" })
        : `
      <div class="ledger-table-wrap">
        <table class="ledger-table">
          <thead><tr><th>الكود</th><th>الصنف</th><th>المخزن</th><th>المتاح</th><th>حد الطلب</th><th>سعر الكيلو</th></tr></thead>
          <tbody>
            ${lowStockItems
              .map(
                (i) => `<tr>
              <td class="tabular-nums font-bold">${esc(i.code)}</td>
              <td class="font-bold">${esc(i.name)}</td>
              <td>${esc(getWarehouseName(i.warehouseId))}</td>
              <td><span class="badge-danger tabular-nums">${esc(formatGrams(i.stockGrams))}</span></td>
              <td class="tabular-nums">${esc(formatGrams(i.minStockGrams))}</td>
              <td class="tabular-nums font-bold text-forest">${esc(
                formatPiastres(computeKiloPricePiastres(i.sackPricePiastres, i.unitWeightGrams))
              )}</td>
            </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;
  } else if (reportTab === "balances") {
    const supRows = state.suppliers.map((s) => ({ type: "مورد", name: s.name, phone: s.phone, bal: s.balancePiastres }));
    const custRows = state.customers.map((c) => ({ type: "عميل", name: c.name, phone: c.phone, bal: c.balancePiastres }));
    const combined = [...supRows, ...custRows];
    exportConfig = {
      filename: `الأرصدة_${todayIsoDate()}.csv`,
      headers: ["النوع", "الاسم", "الهاتف", "الرصيد (ج.م)"],
      rows: combined.map((r) => [r.type, r.name, r.phone || "", formatPiastres(r.bal, false)])
    };
    bodyHtml =
      combined.length === 0
        ? emptyState({ title: "لا توجد أرصدة مسجلة لموردين أو عملاء" })
        : `
      <div class="ledger-table-wrap">
        <table class="ledger-table">
          <thead><tr><th>النوع</th><th>الاسم</th><th>الهاتف</th><th>الرصيد الحالي</th></tr></thead>
          <tbody>
            ${combined
              .map(
                (r) => `<tr>
              <td><span class="${r.type === "عميل" ? "badge-accent" : "badge-neutral"}">${esc(r.type)}</span></td>
              <td class="font-bold">${esc(r.name)}</td>
              <td class="tabular-nums" dir="ltr">${esc(r.phone || "—")}</td>
              <td class="tabular-nums font-bold ${r.bal > 0 ? "text-red-800" : ""}">${esc(formatPiastres(r.bal))}</td>
            </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;
  } else {
    exportConfig = {
      filename: `مبيعات_الأصناف_${fromDate}_${toDate}.csv`,
      headers: ["الكود", "الصنف", "إجمالي الوزن المباع (كجم)", "إجمالي القيمة (ج.م)"],
      rows: itemSalesList.map((x) => [x.code, x.name, formatGrams(x.weightGrams, false), formatPiastres(x.totalPiastres, false)])
    };
    bodyHtml =
      itemSalesList.length === 0
        ? emptyState({ title: "لا توجد مبيعات أصناف في الفترة المحددة" })
        : `
      <div class="ledger-table-wrap">
        <table class="ledger-table">
          <thead><tr><th>الكود</th><th>الصنف</th><th>إجمالي الوزن المباع</th><th>إجمالي القيمة</th></tr></thead>
          <tbody>
            ${itemSalesList
              .map(
                (x) => `<tr>
              <td class="tabular-nums font-bold">${esc(x.code)}</td>
              <td class="font-bold">${esc(x.name)}</td>
              <td class="tabular-nums">${esc(formatGrams(x.weightGrams))}</td>
              <td class="tabular-nums font-bold text-forest">${esc(formatPiastres(x.totalPiastres))}</td>
            </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;
  }

  const tabs = [
    { id: "sales", label: "المبيعات" },
    { id: "purchases", label: "المشتريات" },
    { id: "stock", label: "المخزون الحالي" },
    { id: "balances", label: "الأرصدة" },
    { id: "profits", label: "أرباح تقديرية" },
    { id: "items", label: "مبيعات الأصناف" },
    { id: "lowstock", label: "النواقص" }
  ];

  container.innerHTML = `
    <div class="space-y-5">
      <div class="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 pb-4 border-b border-surface-line">
        <div>
          <h1 class="text-2xl font-extrabold text-neutral-900">التقارير</h1>
          <p class="text-xs text-neutral-500 mt-1">تحليل المبيعات والمشتريات والأرصدة وقيمة المخزون مع إمكانية الطباعة والتصدير</p>
        </div>
        <div class="flex flex-wrap gap-2">
          <button type="button" id="rep-csv" class="btn-secondary text-sm">
            ${icons.download("w-4 h-4")}<span>تصدير CSV</span>
          </button>
          <button type="button" id="rep-print" class="btn-primary text-sm">
            ${icons.printer("w-4 h-4")}<span>طباعة</span>
          </button>
        </div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 border border-surface-line divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-surface-line bg-white">
        <div class="p-4">
          <div class="text-xs font-bold text-neutral-500">مبيعات الفترة</div>
          <div class="text-lg font-extrabold text-forest tabular-nums mt-1">${esc(formatPiastres(totalSales))}</div>
        </div>
        <div class="p-4">
          <div class="text-xs font-bold text-neutral-500">مشتريات الفترة</div>
          <div class="text-lg font-extrabold tabular-nums mt-1">${esc(formatPiastres(totalPurchases))}</div>
        </div>
        <div class="p-4">
          <div class="text-xs font-bold text-neutral-500">مستحق على العملاء</div>
          <div class="text-lg font-extrabold tabular-nums mt-1">${esc(formatPiastres(totalReceivables))}</div>
        </div>
        <div class="p-4">
          <div class="text-xs font-bold text-neutral-500">مستحق للموردين</div>
          <div class="text-lg font-extrabold tabular-nums mt-1">${esc(formatPiastres(totalPayables))}</div>
        </div>
        <div class="p-4">
          <div class="text-xs font-bold text-neutral-500">قيمة المخزون الحالية</div>
          <div class="text-lg font-extrabold text-forest tabular-nums mt-1">${esc(formatPiastres(inventoryValue))}</div>
        </div>
      </div>

      <div class="flex flex-wrap items-end justify-between gap-3">
        <div class="flex flex-wrap border-b border-surface-line gap-1">
          ${tabs
            .map(
              (t) => `<button type="button" data-rep-tab="${t.id}" class="px-4 py-2 text-sm font-bold border-b-2 cursor-pointer ${
                reportTab === t.id ? "border-accent text-forest" : "border-transparent text-neutral-500 hover:text-neutral-900"
              }">${esc(t.label)}</button>`
            )
            .join("")}
        </div>
        <div class="flex flex-wrap items-center gap-2 text-xs">
          <label class="flex items-center gap-1.5">
            <span class="font-bold text-neutral-600">من</span>
            <input id="rep-from" type="date" class="ledger-input py-1.5 text-xs tabular-nums w-36" value="${esc(fromDate)}" />
          </label>
          <label class="flex items-center gap-1.5">
            <span class="font-bold text-neutral-600">إلى</span>
            <input id="rep-to" type="date" class="ledger-input py-1.5 text-xs tabular-nums w-36" value="${esc(toDate)}" />
          </label>
        </div>
      </div>

      <div id="rep-print-area">${bodyHtml}</div>
    </div>
  `;

  container.querySelectorAll("[data-rep-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      reportTab = btn.getAttribute("data-rep-tab");
      renderReports(container);
    });
  });

  container.querySelector("#rep-from")?.addEventListener("change", (e) => {
    fromDate = e.target.value;
    renderReports(container);
  });

  container.querySelector("#rep-to")?.addEventListener("change", (e) => {
    toDate = e.target.value;
    renderReports(container);
  });

  container.querySelector("#rep-csv")?.addEventListener("click", () => {
    exportCsv(exportConfig.filename, exportConfig.headers, exportConfig.rows);
  });

  container.querySelector("#rep-print")?.addEventListener("click", () => {
    const title = tabs.find((t) => t.id === reportTab)?.label || "تقرير";
    printHtml(`
      <div dir="rtl" style="font-family:Tajawal,sans-serif;padding:16px;">
        <h1 style="color:#113B2B;margin:0 0 6px 0;">${esc(state.storeInfo.name || "حصاد")} — تقرير ${esc(title)}</h1>
        <div style="font-size:12px;margin-bottom:14px;">الفترة: ${esc(formatDateAr(fromDate))} إلى ${esc(formatDateAr(toDate))}</div>
        ${bodyHtml}
      </div>
    `);
  });
}
