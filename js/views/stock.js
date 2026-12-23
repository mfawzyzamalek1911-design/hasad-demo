import { state, getWarehouseName, getSupplierName, getItemById } from "../store.js";
import { saveItem, adjustWarehouseStock } from "../db.js";
import { icons } from "../icons.js";
import {
  computeKiloPricePiastres,
  computeWeightTotalPiastres,
  computeSackCountDisplay,
  formatPiastres,
  formatGrams,
  formatDateAr,
  gramsToKgInput,
  piastresToInput,
  parseEgpToPiastres,
  parseKgToGrams,
  todayIsoDate
} from "../units.js";
import { esc, openModal, closeModal, toast, emptyState, movementTypeLabel, translateDbError } from "../ui.js";

let stockTab = "balances"; // 'balances' | 'items' | 'movements' | 'serials'
let searchTerm = "";
let warehouseFilter = "";
let lowStockOnly = false;

export function openItemFormModal(item = null, onSaved = null) {
  const isEdit = Boolean(item);
  const warehouseOptions = state.warehouses
    .map(
      (w) => `<option value="${esc(w.id)}" ${item?.warehouseId === w.id ? "selected" : ""}>${esc(w.name)}</option>`
    )
    .join("");
  const supplierOptions = state.suppliers
    .map(
      (s) => `<option value="${esc(s.id)}" ${item?.supplierId === s.id ? "selected" : ""}>${esc(s.name)}</option>`
    )
    .join("");

  const units = ["شيكارة", "جوال", "عبوة", "كرتونة", "برميل"];
  const unitOptions = units
    .map((u) => `<option value="${esc(u)}" ${(item?.unit || "شيكارة") === u ? "selected" : ""}>${esc(u)}</option>`)
    .join("");

  const noWarehouses = state.warehouses.length === 0;

  openModal({
    title: isEdit ? `تعديل الصنف: ${item.name}` : "إضافة صنف جديد",
    size: "max-w-xl",
    bodyHtml: noWarehouses
      ? `
      <div class="border border-accent-line bg-accent-soft p-4 text-sm text-forest">
        <p class="font-bold">يجب إضافة مخزن واحد على الأقل قبل إضافة الأصناف.</p>
        <p class="text-xs text-neutral-700 mt-1">انتقل إلى صفحة "الإعدادات" ثم أضف المخزن الأول.</p>
      </div>
    `
      : `
      <form id="item-form" class="space-y-4">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">كود الصنف *</label>
            <input id="it-code" type="text" required class="ledger-input tabular-nums" value="${esc(item?.code || "")}" />
          </div>
          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">الوحدة *</label>
            <select id="it-unit" class="ledger-select">${unitOptions}</select>
          </div>
        </div>

        <div>
          <label class="block text-xs font-bold text-neutral-700 mb-1.5">اسم الصنف *</label>
          <input id="it-name" type="text" required class="ledger-input" value="${esc(item?.name || "")}" />
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">المخزن الأساسي *</label>
            <select id="it-warehouse" required class="ledger-select">
              <option value="">اختر المخزن</option>
              ${warehouseOptions}
            </select>
          </div>
          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">المورد</label>
            <select id="it-supplier" class="ledger-select">
              <option value="">بدون مورد محدد</option>
              ${supplierOptions}
            </select>
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">وزن الوحدة (كجم) *</label>
            <input id="it-weight" type="text" inputmode="decimal" required class="ledger-input tabular-nums" dir="ltr" value="${esc(
              item ? gramsToKgInput(item.unitWeightGrams) : ""
            )}" />
          </div>
          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">سعر الشيكارة (ج.م) *</label>
            <input id="it-price" type="text" inputmode="decimal" required class="ledger-input tabular-nums" dir="ltr" value="${esc(
              item ? piastresToInput(item.sackPricePiastres) : ""
            )}" />
          </div>
          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">حد الطلب الأدنى (كجم)</label>
            <input id="it-min" type="text" inputmode="decimal" class="ledger-input tabular-nums" dir="ltr" value="${esc(
              item ? gramsToKgInput(item.minStockGrams) : "0"
            )}" />
          </div>
        </div>

        <div class="border border-accent-line bg-accent-soft p-3.5 flex items-center justify-between gap-4">
          <div>
            <div class="text-xs font-bold text-forest">سعر الكيلو (محسوب تلقائيًا)</div>
            <div class="text-[11px] text-neutral-600 mt-0.5">يُحسب من سعر الشيكارة ÷ وزن الوحدة ولا يُدخل يدويًا أبدًا.</div>
          </div>
          <div id="it-kilo-preview" class="text-lg font-extrabold text-forest tabular-nums shrink-0">0.00 ج.م</div>
        </div>
        ${
          !isEdit
            ? `<p class="text-xs text-neutral-500">يبدأ رصيد الصنف من صفر كجم. أضف الرصيد الفعلي عبر إيصال شراء أو تسوية مخزنية.</p>`
            : ""
        }
      </form>
    `,
    footerHtml: noWarehouses
      ? `<button type="button" data-modal-close class="btn-secondary text-sm">إغلاق</button>`
      : `
      <button type="button" data-modal-close class="btn-secondary text-sm">إلغاء</button>
      <button type="submit" form="item-form" id="it-save-btn" class="btn-primary text-sm">${
        isEdit ? "حفظ التعديلات" : "إضافة الصنف"
      }</button>
    `,
    onMount: (panel) => {
      if (noWarehouses) return;
      const weightEl = panel.querySelector("#it-weight");
      const priceEl = panel.querySelector("#it-price");
      const previewEl = panel.querySelector("#it-kilo-preview");

      const updateKiloPreview = () => {
        const w = parseKgToGrams(weightEl.value);
        const p = parseEgpToPiastres(priceEl.value);
        const kilo = w && w > 0 && p !== null ? computeKiloPricePiastres(p, w) : 0;
        previewEl.textContent = formatPiastres(kilo);
      };

      weightEl.addEventListener("input", updateKiloPreview);
      priceEl.addEventListener("input", updateKiloPreview);
      updateKiloPreview();

      panel.querySelector("#item-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const btn = panel.querySelector("#it-save-btn");
        const unitWeightGrams = parseKgToGrams(weightEl.value);
        const sackPricePiastres = parseEgpToPiastres(priceEl.value);
        const minStockGrams = parseKgToGrams(panel.querySelector("#it-min").value || "0");

        if (unitWeightGrams === null || unitWeightGrams <= 0) {
          toast("أدخل وزن وحدة صحيح أكبر من صفر بالكيلوجرام.", "error");
          return;
        }
        if (sackPricePiastres === null) {
          toast("أدخل سعر شيكارة صحيح بالجنيه.", "error");
          return;
        }
        if (minStockGrams === null) {
          toast("أدخل حد طلب أدنى صحيح بالكيلوجرام.", "error");
          return;
        }

        btn.disabled = true;
        try {
          const savedId = await saveItem(item?.id || null, {
            code: panel.querySelector("#it-code").value,
            name: panel.querySelector("#it-name").value,
            unit: panel.querySelector("#it-unit").value,
            warehouseId: panel.querySelector("#it-warehouse").value,
            supplierId: panel.querySelector("#it-supplier").value,
            unitWeightGrams,
            sackPricePiastres,
            minStockGrams
          });
          toast(isEdit ? "تم تحديث الصنف بنجاح." : "تم إضافة الصنف بنجاح.");
          closeModal();
          if (typeof onSaved === "function") onSaved(savedId);
        } catch (err) {
          toast(translateDbError(err), "error");
          btn.disabled = false;
        }
      });
    }
  });
}

function openAdjustModal(defaultItemId = "", defaultWarehouseId = "") {
  const itemOptions = state.items
    .map((i) => `<option value="${esc(i.id)}" ${i.id === defaultItemId ? "selected" : ""}>${esc(i.name)} (${esc(i.code)})</option>`)
    .join("");
  const whOptions = state.warehouses
    .map((w) => `<option value="${esc(w.id)}" ${w.id === defaultWarehouseId ? "selected" : ""}>${esc(w.name)}</option>`)
    .join("");

  openModal({
    title: "تسوية رصيد مخزني",
    size: "max-w-lg",
    bodyHtml: `
      <form id="adj-form" class="space-y-4">
        <div>
          <label class="block text-xs font-bold text-neutral-700 mb-1.5">المخزن *</label>
          <select id="adj-wh" required class="ledger-select">
            <option value="">اختر المخزن</option>
            ${whOptions}
          </select>
        </div>
        <div>
          <label class="block text-xs font-bold text-neutral-700 mb-1.5">الصنف *</label>
          <select id="adj-item" required class="ledger-select">
            <option value="">اختر الصنف</option>
            ${itemOptions}
          </select>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">نوع الحركة *</label>
            <select id="adj-dir" class="ledger-select">
              <option value="in">إضافة رصيد</option>
              <option value="out">خصم / تالف</option>
            </select>
          </div>
          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">الوزن (كجم) *</label>
            <input id="adj-weight" type="text" inputmode="decimal" required class="ledger-input tabular-nums" dir="ltr" />
          </div>
          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">التاريخ *</label>
            <input id="adj-date" type="date" required class="ledger-input tabular-nums" value="${todayIsoDate()}" />
          </div>
        </div>
        <div>
          <label class="block text-xs font-bold text-neutral-700 mb-1.5">السبب / الملاحظات</label>
          <input id="adj-notes" type="text" class="ledger-input" />
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" data-modal-close class="btn-secondary text-sm">إلغاء</button>
      <button type="submit" form="adj-form" id="adj-save" class="btn-primary text-sm">تنفيذ التسوية</button>
    `,
    onMount: (panel) => {
      panel.querySelector("#adj-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const weightGrams = parseKgToGrams(panel.querySelector("#adj-weight").value);
        if (weightGrams === null || weightGrams <= 0) {
          toast("أدخل وزنًا صحيحًا أكبر من صفر.", "error");
          return;
        }
        const btn = panel.querySelector("#adj-save");
        btn.disabled = true;
        try {
          await adjustWarehouseStock({
            itemId: panel.querySelector("#adj-item").value,
            warehouseId: panel.querySelector("#adj-wh").value,
            direction: panel.querySelector("#adj-dir").value,
            weightGrams,
            date: panel.querySelector("#adj-date").value,
            notes: panel.querySelector("#adj-notes").value
          });
          toast("تم تنفيذ التسوية المخزنية وتحديث سجل الحركات.");
          closeModal();
        } catch (err) {
          toast(translateDbError(err), "error");
          btn.disabled = false;
        }
      });
    }
  });
}

function buildBalanceRows() {
  const rows = [];
  const seen = new Set();

  // 1) جميع السجلات الفعلية الموجودة لكل مخزن لكل صنف
  state.warehouseStock.forEach((ws) => {
    const item = getItemById(ws.itemId);
    if (!item) return;
    const key = `${ws.warehouseId}__${ws.itemId}`;
    seen.add(key);
    rows.push({
      warehouseId: ws.warehouseId,
      warehouseName: getWarehouseName(ws.warehouseId),
      item,
      weightGrams: Math.trunc(Number(ws.weightGrams) || 0)
    });
  });

  // 2) الأصناف التي لم يتم تسجيل حركة لها بعد في مخزنها الأساسي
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

  const q = searchTerm.trim().toLowerCase();
  return rows
    .filter((r) => {
      if (warehouseFilter && r.warehouseId !== warehouseFilter) return false;
      if (lowStockOnly && r.weightGrams > (Number(r.item.minStockGrams) || 0)) return false;
      if (q) {
        const hay = `${r.item.name} ${r.item.code} ${r.warehouseName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => a.item.name.localeCompare(b.item.name, "ar"));
}

export function renderStock(container) {
  const balanceRows = buildBalanceRows();
  const totalValuePiastres = balanceRows.reduce(
    (sum, r) => sum + computeWeightTotalPiastres(r.weightGrams, r.item.sackPricePiastres, r.item.unitWeightGrams),
    0
  );
  const totalWeightGrams = balanceRows.reduce((sum, r) => sum + r.weightGrams, 0);

  const tabs = [
    { id: "balances", label: "الأرصدة حسب المخزن" },
    { id: "items", label: "دليل الأصناف" },
    { id: "movements", label: "حركات المخزون" },
    { id: "serials", label: "الأرقام التسلسلية للشكاير" }
  ];

  const whOptions = state.warehouses
    .map((w) => `<option value="${esc(w.id)}" ${warehouseFilter === w.id ? "selected" : ""}>${esc(w.name)}</option>`)
    .join("");

  let contentHtml = "";

  if (stockTab === "balances") {
    contentHtml = `
      <div class="grid grid-cols-1 sm:grid-cols-3 border border-surface-line divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-surface-line bg-white mb-4">
        <div class="p-4">
          <div class="text-xs font-bold text-neutral-500">عدد السجلات المعروضة</div>
          <div class="text-xl font-extrabold tabular-nums mt-1">${balanceRows.length}</div>
        </div>
        <div class="p-4">
          <div class="text-xs font-bold text-neutral-500">إجمالي الوزن المتاح</div>
          <div class="text-xl font-extrabold tabular-nums mt-1">${esc(formatGrams(totalWeightGrams))}</div>
        </div>
        <div class="p-4">
          <div class="text-xs font-bold text-neutral-500">قيمة المخزون الحالية</div>
          <div class="text-xl font-extrabold text-forest tabular-nums mt-1">${esc(formatPiastres(totalValuePiastres))}</div>
        </div>
      </div>

      ${
        balanceRows.length === 0
          ? emptyState({
              title: state.items.length === 0 ? "لا توجد أصناف مسجلة في المخزون" : "لا توجد نتائج مطابقة للبحث",
              description:
                state.items.length === 0
                  ? "ابدأ بإضافة الأصناف وتحديد وزن الشيكارة وسعرها."
                  : "غيّر شروط البحث أو الفلترة لعرض المزيد من السجلات.",
              actionLabel: state.items.length === 0 ? "إضافة صنف جديد" : "",
              actionId: "stock-empty-add"
            })
          : `
        <div class="ledger-table-wrap">
          <table class="ledger-table">
            <thead>
              <tr>
                <th>الصنف</th>
                <th>المخزن</th>
                <th>عدد الشكاير</th>
                <th>الوزن المتاح</th>
                <th>سعر الكيلو (تلقائي)</th>
                <th>القيمة</th>
                <th>الحالة</th>
                <th>إجراء</th>
              </tr>
            </thead>
            <tbody>
              ${balanceRows
                .map((r) => {
                  const kilo = computeKiloPricePiastres(r.item.sackPricePiastres, r.item.unitWeightGrams);
                  const val = computeWeightTotalPiastres(r.weightGrams, r.item.sackPricePiastres, r.item.unitWeightGrams);
                  const sacks = computeSackCountDisplay(r.weightGrams, r.item.unitWeightGrams);
                  const isLow = r.weightGrams <= (Number(r.item.minStockGrams) || 0);
                  return `
                  <tr>
                    <td>
                      <div class="font-bold text-neutral-900">${esc(r.item.name)}</div>
                      <div class="text-xs text-neutral-500 tabular-nums">${esc(r.item.code)} — ${esc(r.item.unit)} (${esc(
                    formatGrams(r.item.unitWeightGrams)
                  )})</div>
                    </td>
                    <td>${esc(r.warehouseName)}</td>
                    <td class="tabular-nums font-medium">${esc(sacks)}</td>
                    <td class="tabular-nums font-bold">${esc(formatGrams(r.weightGrams))}</td>
                    <td class="tabular-nums text-forest font-bold">${esc(formatPiastres(kilo))}</td>
                    <td class="tabular-nums font-bold">${esc(formatPiastres(val))}</td>
                    <td>${isLow ? `<span class="badge-danger">منخفض</span>` : `<span class="badge-accent">متاح</span>`}</td>
                    <td>
                      <button type="button" data-adj="${esc(r.item.id)}|${esc(r.warehouseId)}" class="text-xs font-bold text-accent hover:underline cursor-pointer">تسوية</button>
                    </td>
                  </tr>
                `;
                })
                .join("")}
            </tbody>
          </table>
        </div>
      `
      }
    `;
  } else if (stockTab === "items") {
    const q = searchTerm.trim().toLowerCase();
    const list = state.items.filter((i) => {
      if (warehouseFilter && i.warehouseId !== warehouseFilter) return false;
      if (q && !`${i.name} ${i.code}`.toLowerCase().includes(q)) return false;
      return true;
    });
    contentHtml =
      list.length === 0
        ? emptyState({
            title: "لا توجد أصناف مسجلة",
            description: "أضف أول صنف مع وزن الوحدة وسعر الشيكارة ليتم حساب سعر الكيلو تلقائيًا.",
            actionLabel: "إضافة صنف جديد",
            actionId: "stock-empty-add"
          })
        : `
      <div class="ledger-table-wrap">
        <table class="ledger-table">
          <thead>
            <tr>
              <th>الكود</th>
              <th>الاسم</th>
              <th>الوحدة / الوزن</th>
              <th>المخزن</th>
              <th>المورد</th>
              <th>سعر الشيكارة</th>
              <th>سعر الكيلو (تلقائي)</th>
              <th>حد الطلب</th>
              <th>إجراء</th>
            </tr>
          </thead>
          <tbody>
            ${list
              .map((i) => {
                const kilo = computeKiloPricePiastres(i.sackPricePiastres, i.unitWeightGrams);
                return `
                <tr>
                  <td class="tabular-nums font-bold">${esc(i.code)}</td>
                  <td class="font-bold text-neutral-900">${esc(i.name)}</td>
                  <td class="tabular-nums">${esc(i.unit)} (${esc(formatGrams(i.unitWeightGrams))})</td>
                  <td>${esc(getWarehouseName(i.warehouseId))}</td>
                  <td>${esc(getSupplierName(i.supplierId))}</td>
                  <td class="tabular-nums font-medium">${esc(formatPiastres(i.sackPricePiastres))}</td>
                  <td class="tabular-nums font-bold text-forest">${esc(formatPiastres(kilo))}</td>
                  <td class="tabular-nums text-neutral-600">${esc(formatGrams(i.minStockGrams))}</td>
                  <td>
                    <button type="button" data-edit-item="${esc(i.id)}" class="inline-flex items-center gap-1 text-xs font-bold text-accent hover:underline cursor-pointer">
                      ${icons.edit("w-3.5 h-3.5")}<span>تعديل</span>
                    </button>
                  </td>
                </tr>
              `;
              })
              .join("")}
          </tbody>
        </table>
      </div>
    `;
  } else if (stockTab === "movements") {
    const q = searchTerm.trim().toLowerCase();
    const moves = state.stockMovements.filter((m) => {
      if (warehouseFilter && m.warehouseId !== warehouseFilter) return false;
      if (q && !`${m.itemName} ${m.itemCode} ${m.referenceNo} ${m.serialNumber}`.toLowerCase().includes(q)) return false;
      return true;
    });
    contentHtml =
      moves.length === 0
        ? emptyState({
            title: "لا توجد حركات مخزون بعد",
            description: "تُسجل الحركات تلقائيًا مع كل إيصال شراء أو فاتورة بيع أو تسوية مخزنية."
          })
        : `
      <div class="ledger-table-wrap">
        <table class="ledger-table">
          <thead>
            <tr>
              <th>التاريخ</th>
              <th>النوع</th>
              <th>الصنف</th>
              <th>المخزن</th>
              <th>التغيير</th>
              <th>الرصيد بعد</th>
              <th>المرجع / السيريال</th>
            </tr>
          </thead>
          <tbody>
            ${moves
              .slice(0, 200)
              .map(
                (m) => `
              <tr>
                <td class="tabular-nums text-neutral-600">${esc(formatDateAr(m.date))}</td>
                <td><span class="${m.direction === "in" ? "badge-accent" : "badge-neutral"}">${esc(movementTypeLabel(m.type))}</span></td>
                <td class="font-bold">${esc(m.itemName)}</td>
                <td>${esc(getWarehouseName(m.warehouseId))}</td>
                <td class="tabular-nums font-bold ${m.direction === "in" ? "text-forest" : "text-red-800"}">${
                  m.direction === "in" ? "+" : ""
                }${esc(formatGrams(m.weightGramsDelta))}</td>
                <td class="tabular-nums font-medium">${esc(formatGrams(m.weightGramsAfter))}</td>
                <td class="tabular-nums text-xs text-neutral-600">${esc(m.referenceNo || "—")}${
                  m.serialNumber ? ` | ${esc(m.serialNumber)}` : ""
                }</td>
              </tr>
            `
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;
  } else {
    const q = searchTerm.trim().toLowerCase();
    const serials = state.sackSerials.filter((s) => {
      if (warehouseFilter && s.warehouseId !== warehouseFilter) return false;
      if (q && !`${s.serial} ${s.itemName} ${s.itemCode} ${s.purchaseInvoiceNo}`.toLowerCase().includes(q)) return false;
      return true;
    });
    contentHtml =
      serials.length === 0
        ? emptyState({
            title: "لا توجد أرقام تسلسلية مسجلة",
            description: "تُضاف الأرقام التسلسلية تلقائيًا عند إدخالها في بنود إيصال الشراء."
          })
        : `
      <div class="ledger-table-wrap">
        <table class="ledger-table">
          <thead>
            <tr>
              <th>الرقم التسلسلي</th>
              <th>الصنف</th>
              <th>المخزن</th>
              <th>إيصال الشراء</th>
              <th>الوزن الأصلي</th>
              <th>المتبقي</th>
              <th>الحالة</th>
            </tr>
          </thead>
          <tbody>
            ${serials
              .slice(0, 200)
              .map(
                (s) => `
              <tr>
                <td class="tabular-nums font-bold">${esc(s.serial)}</td>
                <td>${esc(s.itemName)}</td>
                <td>${esc(getWarehouseName(s.warehouseId))}</td>
                <td class="tabular-nums text-neutral-600">${esc(s.purchaseInvoiceNo)}</td>
                <td class="tabular-nums">${esc(formatGrams(s.weightGrams))}</td>
                <td class="tabular-nums font-bold">${esc(formatGrams(s.remainingGrams))}</td>
                <td><span class="${s.status === "available" ? "badge-accent" : "badge-neutral"}">${
                  s.status === "available" ? "متاح" : "مُباع"
                }</span></td>
              </tr>
            `
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;
  }

  container.innerHTML = `
    <div class="space-y-5">
      <div class="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 pb-4 border-b border-surface-line">
        <div>
          <h1 class="text-2xl font-extrabold text-neutral-900">المخزون</h1>
          <p class="text-xs text-neutral-500 mt-1">متابعة الأرصدة لكل صنف في كل مخزن وحساب سعر الكيلو تلقائيًا</p>
        </div>
        <div class="flex flex-wrap gap-2">
          <button type="button" id="stock-adj-btn" class="btn-secondary text-sm">
            ${icons.edit("w-4 h-4")}<span>تسوية مخزون</span>
          </button>
          <button type="button" id="stock-add-item-btn" class="btn-primary text-sm">
            ${icons.plus("w-4 h-4")}<span>إضافة صنف</span>
          </button>
        </div>
      </div>

      <!-- Tabs -->
      <div class="flex flex-wrap border-b border-surface-line gap-1">
        ${tabs
          .map(
            (t) => `
          <button type="button" data-tab="${t.id}" class="px-4 py-2.5 text-sm font-bold border-b-2 transition-colors cursor-pointer ${
              stockTab === t.id
                ? "border-accent text-forest"
                : "border-transparent text-neutral-500 hover:text-neutral-900"
            }">${esc(t.label)}</button>
        `
          )
          .join("")}
      </div>

      <!-- Filters -->
      <div class="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
        <div class="md:col-span-5 relative">
          <input id="stock-search" type="text" class="ledger-input pr-9" placeholder="ابحث بالاسم أو الكود أو الرقم التسلسلي..." value="${esc(
            searchTerm
          )}" />
          <span class="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none">${icons.search("w-4 h-4")}</span>
        </div>
        <div class="md:col-span-4">
          <select id="stock-wh-filter" class="ledger-select">
            <option value="">جميع المخازن</option>
            ${whOptions}
          </select>
        </div>
        ${
          stockTab === "balances"
            ? `
          <label class="md:col-span-3 inline-flex items-center gap-2 text-sm text-neutral-700 cursor-pointer select-none">
            <input id="stock-low-toggle" type="checkbox" class="w-4 h-4 accent-[#1B6B46]" ${lowStockOnly ? "checked" : ""} />
            <span>النواقص فقط</span>
          </label>
        `
            : ""
        }
      </div>

      ${contentHtml}
    </div>
  `;

  container.querySelector("#stock-add-item-btn")?.addEventListener("click", () => openItemFormModal(null));
  container.querySelector("#stock-empty-add")?.addEventListener("click", () => openItemFormModal(null));
  container.querySelector("#stock-adj-btn")?.addEventListener("click", () => {
    if (state.items.length === 0 || state.warehouses.length === 0) {
      toast("أضف مخزنًا وصنفًا أولًا قبل تنفيذ التسوية.", "error");
      return;
    }
    openAdjustModal();
  });

  container.querySelectorAll("[data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      stockTab = btn.getAttribute("data-tab");
      renderStock(container);
    });
  });

  const searchInput = container.querySelector("#stock-search");
  searchInput?.addEventListener("input", () => {
    searchTerm = searchInput.value;
    const pos = searchInput.selectionStart;
    renderStock(container);
    const next = container.querySelector("#stock-search");
    if (next) {
      next.focus();
      next.setSelectionRange(pos, pos);
    }
  });

  container.querySelector("#stock-wh-filter")?.addEventListener("change", (e) => {
    warehouseFilter = e.target.value;
    renderStock(container);
  });

  container.querySelector("#stock-low-toggle")?.addEventListener("change", (e) => {
    lowStockOnly = e.target.checked;
    renderStock(container);
  });

  container.querySelectorAll("[data-edit-item]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const item = getItemById(btn.getAttribute("data-edit-item"));
      if (item) openItemFormModal(item);
    });
  });

  container.querySelectorAll("[data-adj]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const [itemId, whId] = btn.getAttribute("data-adj").split("|");
      openAdjustModal(itemId, whId);
    });
  });
}
