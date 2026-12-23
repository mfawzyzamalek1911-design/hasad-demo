import { state, getWarehouseName, getWarehouseStockGrams, getItemById } from "../store.js";
import { createSalesInvoice } from "../db.js";
import { icons } from "../icons.js";
import {
  computeKiloPricePiastres,
  computeWeightTotalPiastres,
  formatPiastres,
  formatGrams,
  formatDateAr,
  gramsToKgInput,
  parseEgpToPiastres,
  parseKgToGrams,
  normalizeSerial,
  todayIsoDate
} from "../units.js";
import { esc, openModal, toast, emptyState, paymentMethodLabel, printHtml, translateDbError } from "../ui.js";

let tab = "pos"; // 'pos' | 'history'

let saleDraft = {
  warehouseId: "",
  customerId: "",
  date: todayIsoDate(),
  invoiceNo: "",
  paymentMethod: "cash",
  discountEgp: "",
  paidEgp: "",
  notes: "",
  searchQuery: "",
  selectedItem: null,
  selectedSerial: null,
  addWeightKg: "",
  cart: []
};

function resetSaleDraft() {
  saleDraft = {
    warehouseId: state.warehouses[0]?.id || "",
    customerId: "",
    date: todayIsoDate(),
    invoiceNo: "",
    paymentMethod: "cash",
    discountEgp: "",
    paidEgp: "",
    notes: "",
    searchQuery: "",
    selectedItem: null,
    selectedSerial: null,
    addWeightKg: "",
    cart: []
  };
}

function getSearchMatches(qRaw, warehouseId) {
  const q = qRaw.trim().toLowerCase();
  const qNorm = normalizeSerial(qRaw);
  const results = [];

  if (!warehouseId) return results;

  // البحث في الأصناف بالاسم أو الكود (النتيجة الأولى دايمًا الصنف نفسه)
  state.items.forEach((item) => {
    const availGrams = getWarehouseStockGrams(warehouseId, item.id);
    if (!q) {
      if (availGrams > 0) results.push({ kind: "item", item, serial: null, availGrams });
      return;
    }
    if (item.name.toLowerCase().includes(q) || item.code.toLowerCase().includes(q)) {
      results.push({ kind: "item", item, serial: null, availGrams });
    }
  });

  // البحث في أرقام سيريال الشكاير المتاحة داخل المخزن (لو المستخدم كتب رقم سيريال)
  if (qNorm.length >= 2) {
    state.sackSerials.forEach((s) => {
      if (s.warehouseId !== warehouseId || s.status !== "available" || s.remainingGrams <= 0) return;
      if (!s.serialNormalized.includes(qNorm)) return;
      const item = getItemById(s.itemId);
      if (!item) return;
      results.push({
        kind: "serial",
        item,
        serial: s,
        availGrams: getWarehouseStockGrams(warehouseId, item.id)
      });
    });
  }

  return results.slice(0, 12);
}

function openInvoiceModal(inv) {
  const store = state.storeInfo;
  const bodyHtml = `
    <div class="space-y-4 text-sm">
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 border border-surface-line bg-surface-subtle p-3.5">
        <div>
          <div class="text-[11px] text-neutral-500">رقم الفاتورة</div>
          <div class="font-bold tabular-nums">${esc(inv.invoiceNo)}</div>
        </div>
        <div>
          <div class="text-[11px] text-neutral-500">التاريخ</div>
          <div class="font-bold tabular-nums">${esc(formatDateAr(inv.date))}</div>
        </div>
        <div>
          <div class="text-[11px] text-neutral-500">العميل</div>
          <div class="font-bold">${esc(inv.customerName)}</div>
        </div>
        <div>
          <div class="text-[11px] text-neutral-500">المخزن</div>
          <div class="font-bold">${esc(getWarehouseName(inv.warehouseId))}</div>
        </div>
      </div>

      <div class="ledger-table-wrap">
        <table class="ledger-table">
          <thead>
            <tr>
              <th>الصنف</th>
              <th>الوزن</th>
              <th>سعر الكيلو (تلقائي)</th>
              <th>الإجمالي</th>
              <th>السيريال</th>
            </tr>
          </thead>
          <tbody>
            ${(inv.items || [])
              .map(
                (l) => `
              <tr>
                <td class="font-bold">${esc(l.itemName)}</td>
                <td class="tabular-nums">${esc(formatGrams(l.weightGrams))}</td>
                <td class="tabular-nums text-forest font-bold">${esc(formatPiastres(l.kiloPricePiastres))}</td>
                <td class="tabular-nums font-bold">${esc(formatPiastres(l.totalPiastres))}</td>
                <td class="tabular-nums text-xs text-neutral-600">${esc(l.serialNumber || "—")}</td>
              </tr>
            `
              )
              .join("")}
          </tbody>
        </table>
      </div>

      <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 border border-surface-line p-3.5 bg-white">
        <div>
          <span class="text-xs text-neutral-500">المجموع الفرعي</span>
          <div class="text-sm font-bold tabular-nums">${esc(formatPiastres(inv.subtotalPiastres))}</div>
        </div>
        <div>
          <span class="text-xs text-neutral-500">الخصم</span>
          <div class="text-sm font-bold tabular-nums">${esc(formatPiastres(inv.discountPiastres))}</div>
        </div>
        <div>
          <span class="text-xs text-neutral-500">الصافي (${esc(paymentMethodLabel(inv.paymentMethod))})</span>
          <div class="text-base font-extrabold text-forest tabular-nums">${esc(formatPiastres(inv.totalPiastres))}</div>
        </div>
        <div>
          <span class="text-xs text-neutral-500">المتبقي</span>
          <div class="text-base font-extrabold tabular-nums ${inv.remainingPiastres > 0 ? "text-red-800" : ""}">${esc(
    formatPiastres(inv.remainingPiastres)
  )}</div>
        </div>
      </div>
      ${inv.notes ? `<div class="text-xs text-neutral-600"><strong>ملاحظات:</strong> ${esc(inv.notes)}</div>` : ""}
    </div>
  `;

  openModal({
    title: `فاتورة بيع رقم ${inv.invoiceNo}`,
    size: "max-w-3xl",
    bodyHtml,
    footerHtml: `
      <button type="button" data-modal-close class="btn-secondary text-sm">إغلاق</button>
      <button type="button" id="print-inv-btn" class="btn-primary text-sm">${icons.printer("w-4 h-4")}<span>طباعة الفاتورة</span></button>
    `,
    onMount: (panel) => {
      panel.querySelector("#print-inv-btn").addEventListener("click", () => {
        printHtml(`
          <div dir="rtl" style="font-family:Tajawal,sans-serif;padding:16px;">
            <div style="display:flex;justify-content:space-between;border-bottom:2px solid #113B2B;padding-bottom:10px;margin-bottom:14px;">
              <div>
                <h1 style="margin:0;font-size:20px;color:#113B2B;">${esc(store.name || "حصاد")}</h1>
                ${store.phone ? `<div style="font-size:12px;">هاتف: ${esc(store.phone)}</div>` : ""}
                ${store.address ? `<div style="font-size:12px;">${esc(store.address)}</div>` : ""}
              </div>
              <div style="text-align:left;">
                <div style="font-size:16px;font-weight:700;">فاتورة بيع</div>
                <div style="font-size:13px;">رقم: ${esc(inv.invoiceNo)}</div>
                <div style="font-size:12px;">التاريخ: ${esc(formatDateAr(inv.date))}</div>
              </div>
            </div>
            <div style="margin-bottom:12px;font-size:13px;">
              <strong>العميل:</strong> ${esc(inv.customerName)} &nbsp;|&nbsp;
              <strong>المخزن:</strong> ${esc(getWarehouseName(inv.warehouseId))} &nbsp;|&nbsp;
              <strong>الدفع:</strong> ${esc(paymentMethodLabel(inv.paymentMethod))}
            </div>
            ${bodyHtml}
          </div>
        `);
      });
    }
  });
}

export function renderSales(container) {
  if (!saleDraft.warehouseId && state.warehouses[0]) saleDraft.warehouseId = state.warehouses[0].id;

  const subtotalPiastres = saleDraft.cart.reduce((s, c) => s + c.totalPiastres, 0);
  const totalWeightGrams = saleDraft.cart.reduce((s, c) => s + c.weightGrams, 0);
  const discountPiastres = parseEgpToPiastres(saleDraft.discountEgp || "0") ?? 0;
  const netPiastres = Math.max(0, subtotalPiastres - discountPiastres);

  const whOptions = state.warehouses
    .map((w) => `<option value="${esc(w.id)}" ${saleDraft.warehouseId === w.id ? "selected" : ""}>${esc(w.name)}</option>`)
    .join("");
  const custOptions = state.customers
    .map((c) => `<option value="${esc(c.id)}" ${saleDraft.customerId === c.id ? "selected" : ""}>${esc(c.name)}</option>`)
    .join("");

  const matches = getSearchMatches(saleDraft.searchQuery, saleDraft.warehouseId);

  let mainContent = "";

  if (tab === "history") {
    mainContent =
      state.salesInvoices.length === 0
        ? emptyState({
            title: "لا توجد فواتير بيع مسجلة بعد",
            description: "انتقل إلى تبويب \"فاتورة بيع جديدة\" لإصدار أول فاتورة."
          })
        : `
      <div class="ledger-table-wrap">
        <table class="ledger-table">
          <thead>
            <tr>
              <th>رقم الفاتورة</th>
              <th>التاريخ</th>
              <th>العميل</th>
              <th>المخزن</th>
              <th>الوزن</th>
              <th>طريقة الدفع</th>
              <th>الصافي</th>
              <th>المتبقي</th>
              <th>عرض</th>
            </tr>
          </thead>
          <tbody>
            ${state.salesInvoices
              .map(
                (inv) => `
              <tr>
                <td class="tabular-nums font-bold">${esc(inv.invoiceNo)}</td>
                <td class="tabular-nums text-neutral-600">${esc(formatDateAr(inv.date))}</td>
                <td class="font-medium">${esc(inv.customerName)}</td>
                <td>${esc(getWarehouseName(inv.warehouseId))}</td>
                <td class="tabular-nums">${esc(formatGrams(inv.totalWeightGrams))}</td>
                <td><span class="${inv.paymentMethod === "cash" ? "badge-accent" : "badge-neutral"}">${esc(
                  paymentMethodLabel(inv.paymentMethod)
                )}</span></td>
                <td class="tabular-nums font-bold">${esc(formatPiastres(inv.totalPiastres))}</td>
                <td class="tabular-nums ${inv.remainingPiastres > 0 ? "text-red-800 font-bold" : "text-neutral-500"}">${esc(
                  formatPiastres(inv.remainingPiastres)
                )}</td>
                <td>
                  <button type="button" data-view-inv="${esc(inv.id)}" class="inline-flex items-center gap-1 text-xs font-bold text-accent hover:underline cursor-pointer">
                    ${icons.eye("w-4 h-4")}<span>تفاصيل</span>
                  </button>
                </td>
              </tr>
            `
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;
  } else {
    const sel = saleDraft.selectedItem;
    const selAvail = sel ? getWarehouseStockGrams(saleDraft.warehouseId, sel.id) : 0;
    const selKilo = sel ? computeKiloPricePiastres(sel.sackPricePiastres, sel.unitWeightGrams) : 0;
    const selAddGrams = parseKgToGrams(saleDraft.addWeightKg) || 0;
    const selPreviewTotal = sel ? computeWeightTotalPiastres(selAddGrams, sel.sackPricePiastres, sel.unitWeightGrams) : 0;

    mainContent = `
      <div class="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <!-- Left (in RTL: Right main panel) Search & Cart -->
        <div class="xl:col-span-8 space-y-4">
          <div class="ledger-card p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label class="block text-xs font-bold text-neutral-700 mb-1.5">المخزن *</label>
              <select id="sale-wh" class="ledger-select">
                <option value="">اختر المخزن</option>
                ${whOptions}
              </select>
            </div>
            <div>
              <label class="block text-xs font-bold text-neutral-700 mb-1.5">التاريخ *</label>
              <input id="sale-date" type="date" class="ledger-input tabular-nums" value="${esc(saleDraft.date)}" />
            </div>
            <div>
              <label class="block text-xs font-bold text-neutral-700 mb-1.5">رقم الفاتورة</label>
              <input id="sale-invno" type="text" class="ledger-input tabular-nums" placeholder="تلقائي إذا تُرك فارغًا" value="${esc(
                saleDraft.invoiceNo
              )}" />
            </div>
          </div>

          <!-- Search & Weight Add -->
          <div class="ledger-card p-4 space-y-3">
            <label class="block text-xs font-bold text-neutral-700">ابحث باسم الصنف أو الكود أو الرقم التسلسلي للشيكارة</label>
            <div class="relative">
              <input id="sale-search" type="text" class="ledger-input pr-9" placeholder="اكتب اسم الصنف أو الرقم التسلسلي..." value="${esc(
                saleDraft.searchQuery
              )}" />
              <span class="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none">${icons.search("w-4 h-4")}</span>
            </div>

            ${
              state.warehouses.length === 0
                ? `<p class="text-xs text-neutral-500">أضف مخزنًا وأصنافًا أولًا من الإعدادات والمخزون.</p>`
                : matches.length === 0
                ? `<p class="text-xs text-neutral-500">${
                    saleDraft.searchQuery
                      ? "لا توجد أصناف أو أرقام تسلسلية مطابقة داخل هذا المخزن."
                      : "لا توجد أرصدة متاحة في هذا المخزن حاليًا."
                  }</p>`
                : `
              <div class="border border-surface-line divide-y divide-surface-line max-h-56 overflow-y-auto">
                ${matches
                  .map((m, idx) => {
                    const kilo = computeKiloPricePiastres(m.item.sackPricePiastres, m.item.unitWeightGrams);
                    const isSelected =
                      sel?.id === m.item.id && (m.serial ? saleDraft.selectedSerial?.id === m.serial.id : !saleDraft.selectedSerial);
                    return `
                    <button type="button" data-pick-idx="${idx}" class="w-full px-3 py-2.5 text-right flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                      isSelected ? "bg-accent-soft" : "bg-white hover:bg-surface-subtle"
                    }">
                      <div>
                        <div class="text-sm font-bold text-neutral-900">
                          ${esc(m.item.name)}
                          ${m.serial ? `<span class="badge-accent mr-1.5 tabular-nums">سيريال: ${esc(m.serial.serial)}</span>` : ""}
                        </div>
                        <div class="text-xs text-neutral-500 tabular-nums">
                          كود: ${esc(m.item.code)} — سعر الكيلو: ${esc(formatPiastres(kilo))} — وزن ${esc(m.item.unit)}: ${esc(
                      formatGrams(m.item.unitWeightGrams)
                    )}
                        </div>
                      </div>
                      <div class="text-left shrink-0">
                        <span class="${m.availGrams > 0 ? "badge-accent" : "badge-danger"} tabular-nums">
                          المتاح: ${esc(formatGrams(m.availGrams))}
                        </span>
                      </div>
                    </button>
                  `;
                  })
                  .join("")}
              </div>
            `
            }

            ${
              sel
                ? `
              <div class="border border-accent-line bg-accent-soft p-3.5 space-y-3">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div class="text-sm font-extrabold text-forest">${esc(sel.name)}</div>
                    <div class="text-xs text-neutral-700 tabular-nums">
                      المتاح بالمخزن: <strong>${esc(formatGrams(selAvail))}</strong>
                      ${saleDraft.selectedSerial ? ` | سيريال: <strong>${esc(saleDraft.selectedSerial.serial)}</strong>` : ""}
                    </div>
                  </div>
                  <div class="text-left">
                    <div class="text-[11px] text-neutral-600">سعر الكيلو (تلقائي)</div>
                    <div class="text-base font-extrabold text-forest tabular-nums">${esc(formatPiastres(selKilo))}</div>
                  </div>
                </div>

                <div class="flex flex-wrap items-end gap-2.5">
                  <div class="flex-1 min-w-[140px]">
                    <label class="block text-xs font-bold text-neutral-700 mb-1">الوزن المطلوب (كجم)</label>
                    <input id="sale-add-weight" type="text" inputmode="decimal" class="ledger-input bg-white tabular-nums" dir="ltr" placeholder="مثال: 25" value="${esc(
                      saleDraft.addWeightKg
                    )}" />
                  </div>
                  <div class="flex gap-1.5">
                    <button type="button" data-quick-frac="1" class="btn-secondary text-xs py-2 px-2.5">شكارة كاملة</button>
                    <button type="button" data-quick-frac="0.5" class="btn-secondary text-xs py-2 px-2.5">نصف</button>
                    <button type="button" data-quick-frac="0.25" class="btn-secondary text-xs py-2 px-2.5">ربع</button>
                  </div>
                  <div class="text-left px-2">
                    <div class="text-[11px] text-neutral-600">قيمة البند</div>
                    <div id="sale-line-preview" class="text-sm font-extrabold text-neutral-900 tabular-nums">${esc(
                      formatPiastres(selPreviewTotal)
                    )}</div>
                  </div>
                  <button type="button" id="sale-add-to-cart" class="btn-primary text-sm py-2">
                    ${icons.plus("w-4 h-4")}<span>إضافة للفاتورة</span>
                  </button>
                </div>
              </div>
            `
                : ""
            }
          </div>

          <!-- Cart Table -->
          <div>
            <h2 class="text-sm font-bold text-neutral-900 mb-2">بنود الفاتورة (${saleDraft.cart.length})</h2>
            ${
              saleDraft.cart.length === 0
                ? emptyState({
                    title: "السلة فارغة",
                    description: "ابحث عن صنف أو رقم تسلسلي أعلاه وأضف الوزن المطلوب للفاتورة."
                  })
                : `
              <div class="ledger-table-wrap">
                <table class="ledger-table">
                  <thead>
                    <tr>
                      <th>الصنف</th>
                      <th>الوزن</th>
                      <th>سعر الكيلو (تلقائي)</th>
                      <th>الإجمالي</th>
                      <th>السيريال</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    ${saleDraft.cart
                      .map(
                        (c) => `
                      <tr>
                        <td class="font-bold">${esc(c.itemName)}</td>
                        <td class="tabular-nums font-medium">${esc(formatGrams(c.weightGrams))}</td>
                        <td class="tabular-nums text-forest font-bold">${esc(formatPiastres(c.kiloPricePiastres))}</td>
                        <td class="tabular-nums font-bold">${esc(formatPiastres(c.totalPiastres))}</td>
                        <td class="tabular-nums text-xs text-neutral-600">${esc(c.serialNumber || "—")}</td>
                        <td class="text-center">
                          <button type="button" data-remove-cart="${esc(c.key)}" class="p-1 text-red-700 hover:bg-red-50 cursor-pointer" aria-label="حذف">${icons.trash(
                          "w-4 h-4"
                        )}</button>
                        </td>
                      </tr>
                    `
                      )
                      .join("")}
                  </tbody>
                </table>
              </div>
            `
            }
          </div>
        </div>

        <!-- Payment Summary Panel -->
        <form id="sale-checkout-form" class="xl:col-span-4 ledger-strip p-5 space-y-4">
          <h2 class="text-base font-extrabold text-neutral-900 pb-2.5 border-b border-surface-line">ملخص الفاتورة والدفع</h2>

          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">طريقة الدفع *</label>
            <select id="sale-method" class="ledger-select bg-white">
              <option value="cash" ${saleDraft.paymentMethod === "cash" ? "selected" : ""}>نقدي (إيداع بالخزنة)</option>
              <option value="credit" ${saleDraft.paymentMethod === "credit" ? "selected" : ""}>آجل (على حساب العميل)</option>
              <option value="partial" ${saleDraft.paymentMethod === "partial" ? "selected" : ""}>دفع جزئي</option>
            </select>
          </div>

          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">العميل ${
              saleDraft.paymentMethod === "cash" ? "(اختياري)" : "*"
            }</label>
            <select id="sale-cust" class="ledger-select bg-white" ${saleDraft.paymentMethod !== "cash" ? "required" : ""}>
              <option value="">${saleDraft.paymentMethod === "cash" ? "عميل نقدي" : "اختر العميل"}</option>
              ${custOptions}
            </select>
          </div>

          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">الخصم (ج.م)</label>
            <input id="sale-discount" type="text" inputmode="decimal" class="ledger-input bg-white tabular-nums" dir="ltr" value="${esc(
              saleDraft.discountEgp
            )}" placeholder="0" />
          </div>

          <div id="sale-paid-wrap" class="${saleDraft.paymentMethod === "partial" ? "block" : "hidden"}">
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">المبلغ المحصل الآن (ج.م)</label>
            <input id="sale-paid" type="text" inputmode="decimal" class="ledger-input bg-white tabular-nums" dir="ltr" value="${esc(
              saleDraft.paidEgp
            )}" placeholder="0" />
          </div>

          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">ملاحظات</label>
            <input id="sale-notes" type="text" class="ledger-input bg-white" value="${esc(saleDraft.notes)}" />
          </div>

          <div class="border-t border-surface-line pt-3 space-y-2 text-sm">
            <div class="flex justify-between">
              <span class="text-neutral-600">إجمالي الوزن</span>
              <span class="font-bold tabular-nums">${esc(formatGrams(totalWeightGrams))}</span>
            </div>
            <div class="flex justify-between">
              <span class="text-neutral-600">المجموع الفرعي</span>
              <span class="font-bold tabular-nums">${esc(formatPiastres(subtotalPiastres))}</span>
            </div>
            <div class="flex justify-between">
              <span class="text-neutral-600">الخصم</span>
              <span id="sale-sum-disc" class="font-bold tabular-nums">${esc(formatPiastres(discountPiastres))}</span>
            </div>
            <div class="flex justify-between text-lg border-t border-surface-line pt-2.5">
              <span class="font-extrabold text-neutral-900">الصافي</span>
              <span id="sale-sum-net" class="font-extrabold text-forest tabular-nums">${esc(formatPiastres(netPiastres))}</span>
            </div>
          </div>

          <button id="sale-submit-btn" type="submit" class="btn-primary w-full py-3 text-base" ${
            saleDraft.cart.length === 0 ? "disabled" : ""
          }>
            إتمام البيع وخصم المخزون
          </button>
        </form>
      </div>
    `;
  }

  container.innerHTML = `
    <div class="space-y-5">
      <div class="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 pb-4 border-b border-surface-line">
        <div>
          <h1 class="text-2xl font-extrabold text-neutral-900">البيع</h1>
          <p class="text-xs text-neutral-500 mt-1">البحث بالاسم أو الرقم التسلسلي والبيع بالوزن مع الخصم التلقائي من المخزون</p>
        </div>
      </div>

      <div class="flex border-b border-surface-line gap-1">
        <button type="button" data-sale-tab="pos" class="px-4 py-2.5 text-sm font-bold border-b-2 cursor-pointer ${
          tab === "pos" ? "border-accent text-forest" : "border-transparent text-neutral-500 hover:text-neutral-900"
        }">فاتورة بيع جديدة</button>
        <button type="button" data-sale-tab="history" class="px-4 py-2.5 text-sm font-bold border-b-2 cursor-pointer ${
          tab === "history" ? "border-accent text-forest" : "border-transparent text-neutral-500 hover:text-neutral-900"
        }">سجل المبيعات (${state.salesInvoices.length})</button>
      </div>

      ${mainContent}
    </div>
  `;

  container.querySelectorAll("[data-sale-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      tab = btn.getAttribute("data-sale-tab");
      renderSales(container);
    });
  });

  if (tab === "history") {
    container.querySelectorAll("[data-view-inv]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const inv = state.salesInvoices.find((i) => i.id === btn.getAttribute("data-view-inv"));
        if (inv) openInvoiceModal(inv);
      });
    });
    return;
  }

  // Bind controls
  container.querySelector("#sale-wh")?.addEventListener("change", (e) => {
    if (saleDraft.cart.length > 0 && !confirm("تغيير المخزن سيفرغ بنود الفاتورة الحالية. هل تريد المتابعة؟")) {
      e.target.value = saleDraft.warehouseId;
      return;
    }
    saleDraft.warehouseId = e.target.value;
    saleDraft.cart = [];
    saleDraft.selectedItem = null;
    saleDraft.selectedSerial = null;
    renderSales(container);
  });

  container.querySelector("#sale-date")?.addEventListener("change", (e) => (saleDraft.date = e.target.value));
  container.querySelector("#sale-invno")?.addEventListener("input", (e) => (saleDraft.invoiceNo = e.target.value));
  container.querySelector("#sale-notes")?.addEventListener("input", (e) => (saleDraft.notes = e.target.value));
  container.querySelector("#sale-cust")?.addEventListener("change", (e) => (saleDraft.customerId = e.target.value));
  container.querySelector("#sale-paid")?.addEventListener("input", (e) => (saleDraft.paidEgp = e.target.value));

  container.querySelector("#sale-method")?.addEventListener("change", (e) => {
    saleDraft.paymentMethod = e.target.value;
    renderSales(container);
  });

  const searchInput = container.querySelector("#sale-search");
  searchInput?.addEventListener("input", () => {
    saleDraft.searchQuery = searchInput.value;
    const pos = searchInput.selectionStart;
    renderSales(container);
    const next = container.querySelector("#sale-search");
    if (next) {
      next.focus();
      next.setSelectionRange(pos, pos);
    }
  });

  container.querySelectorAll("[data-pick-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const m = matches[Number(btn.getAttribute("data-pick-idx"))];
      if (!m) return;
      saleDraft.selectedItem = m.item;
      saleDraft.selectedSerial = m.serial || null;
      const defaultGrams = m.serial ? m.serial.remainingGrams : Math.min(m.availGrams || m.item.unitWeightGrams, m.item.unitWeightGrams);
      saleDraft.addWeightKg = defaultGrams > 0 ? gramsToKgInput(defaultGrams) : "";
      renderSales(container);
    });
  });

  const weightInput = container.querySelector("#sale-add-weight");
  weightInput?.addEventListener("input", () => {
    saleDraft.addWeightKg = weightInput.value;
    const g = parseKgToGrams(weightInput.value) || 0;
    const sel = saleDraft.selectedItem;
    const preview = sel ? computeWeightTotalPiastres(g, sel.sackPricePiastres, sel.unitWeightGrams) : 0;
    const el = container.querySelector("#sale-line-preview");
    if (el) el.textContent = formatPiastres(preview);
  });

  container.querySelectorAll("[data-quick-frac]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const sel = saleDraft.selectedItem;
      if (!sel) return;
      const frac = Number(btn.getAttribute("data-quick-frac"));
      const grams = Math.round(sel.unitWeightGrams * frac);
      saleDraft.addWeightKg = gramsToKgInput(grams);
      renderSales(container);
    });
  });

  container.querySelector("#sale-add-to-cart")?.addEventListener("click", () => {
    const sel = saleDraft.selectedItem;
    if (!sel) return;
    const weightGrams = parseKgToGrams(saleDraft.addWeightKg);
    if (weightGrams === null || weightGrams <= 0) {
      toast("أدخل وزنًا صحيحًا أكبر من صفر بالكيلوجرام.", "error");
      return;
    }

    const avail = getWarehouseStockGrams(saleDraft.warehouseId, sel.id);
    const alreadyInCart = saleDraft.cart
      .filter((c) => c.itemId === sel.id)
      .reduce((s, c) => s + c.weightGrams, 0);

    if (alreadyInCart + weightGrams > avail) {
      toast(`الكمية المطلوبة أكبر من المتاح بالمخزن (${formatGrams(avail - alreadyInCart)} متبقي).`, "error");
      return;
    }

    const kiloPricePiastres = computeKiloPricePiastres(sel.sackPricePiastres, sel.unitWeightGrams);
    const totalPiastres = computeWeightTotalPiastres(weightGrams, sel.sackPricePiastres, sel.unitWeightGrams);

    saleDraft.cart.push({
      key: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      itemId: sel.id,
      itemCode: sel.code,
      itemName: sel.name,
      unit: sel.unit,
      unitWeightGrams: sel.unitWeightGrams,
      weightGrams,
      sackPricePiastres: sel.sackPricePiastres,
      kiloPricePiastres,
      totalPiastres,
      serialNumber: saleDraft.selectedSerial ? saleDraft.selectedSerial.serial : "",
      serialDocId: saleDraft.selectedSerial ? saleDraft.selectedSerial.id : ""
    });

    saleDraft.selectedItem = null;
    saleDraft.selectedSerial = null;
    saleDraft.addWeightKg = "";
    saleDraft.searchQuery = "";
    renderSales(container);
  });

  container.querySelectorAll("[data-remove-cart]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.getAttribute("data-remove-cart");
      saleDraft.cart = saleDraft.cart.filter((c) => c.key !== key);
      renderSales(container);
    });
  });

  const discEl = container.querySelector("#sale-discount");
  discEl?.addEventListener("input", () => {
    saleDraft.discountEgp = discEl.value;
    const d = parseEgpToPiastres(discEl.value || "0") ?? 0;
    const n = Math.max(0, subtotalPiastres - d);
    const dOut = container.querySelector("#sale-sum-disc");
    const nOut = container.querySelector("#sale-sum-net");
    if (dOut) dOut.textContent = formatPiastres(d);
    if (nOut) nOut.textContent = formatPiastres(n);
  });

  container.querySelector("#sale-checkout-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (saleDraft.cart.length === 0) {
      toast("أضف بندًا واحدًا على الأقل للفاتورة.", "error");
      return;
    }

    const disc = parseEgpToPiastres(saleDraft.discountEgp || "0");
    if (disc === null) {
      toast("قيمة الخصم غير صالحة.", "error");
      return;
    }

    let paid = 0;
    if (saleDraft.paymentMethod === "partial") {
      const p = parseEgpToPiastres(saleDraft.paidEgp || "0");
      if (p === null) {
        toast("أدخل مبلغًا محصلًا صحيحًا.", "error");
        return;
      }
      paid = p;
    }

    const btn = container.querySelector("#sale-submit-btn");
    btn.disabled = true;
    btn.textContent = "جارٍ إصدار الفاتورة...";
    try {
      const res = await createSalesInvoice({
        warehouseId: saleDraft.warehouseId,
        customerId: saleDraft.customerId,
        date: saleDraft.date,
        invoiceNo: saleDraft.invoiceNo,
        paymentMethod: saleDraft.paymentMethod,
        discountPiastres: disc,
        paidPiastres: paid,
        notes: saleDraft.notes,
        items: saleDraft.cart
      });
      toast(`تم إصدار فاتورة البيع رقم ${res.invoiceNo} وخصم المخزون.`);
      resetSaleDraft();
      tab = "history";
      renderSales(container);
    } catch (err) {
      toast(translateDbError(err), "error");
      btn.disabled = false;
      btn.textContent = "إتمام البيع وخصم المخزون";
    }
  });
}
