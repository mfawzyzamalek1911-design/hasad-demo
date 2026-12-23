import { state, getWarehouseName, getItemById } from "../store.js";
import { createPurchaseReceipt } from "../db.js";
import { icons } from "../icons.js";
import {
  computeKiloPricePiastres,
  computeWeightTotalPiastres,
  formatPiastres,
  formatGrams,
  formatDateAr,
  gramsToKgInput,
  piastresToInput,
  parseEgpToPiastres,
  parseKgToGrams,
  parseNonNegInt,
  parseSerialList,
  todayIsoDate
} from "../units.js";
import { esc, openModal, closeModal, toast, emptyState, paymentMethodLabel, printHtml, translateDbError } from "../ui.js";
import { openItemFormModal } from "./stock.js";

let tab = "new"; // 'new' | 'history'

let draft = {
  warehouseId: "",
  supplierId: "",
  date: todayIsoDate(),
  invoiceNo: "",
  paymentMethod: "cash",
  paidEgp: "",
  notes: "",
  lines: []
};

function makeEmptyLine() {
  return {
    key: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    itemId: "",
    unitWeightGrams: 0,
    sackCount: "1",
    weightKg: "",
    sackPriceEgp: "",
    serialNumber: "",
    weightManual: false
  };
}

function resetDraft() {
  draft = {
    warehouseId: state.warehouses[0]?.id || "",
    supplierId: "",
    date: todayIsoDate(),
    invoiceNo: "",
    paymentMethod: "cash",
    paidEgp: "",
    notes: "",
    lines: [makeEmptyLine()]
  };
}

function computeLineMetrics(line) {
  const item = getItemById(line.itemId);
  const unitWeightGrams = item ? Math.trunc(Number(item.unitWeightGrams) || 0) : 0;
  const sackCount = parseNonNegInt(line.sackCount) || 0;
  const weightGrams = parseKgToGrams(line.weightKg) || 0;
  const sackPricePiastres = parseEgpToPiastres(line.sackPriceEgp) ?? 0;
  const kiloPricePiastres = computeKiloPricePiastres(sackPricePiastres, unitWeightGrams);
  const totalPiastres = computeWeightTotalPiastres(weightGrams, sackPricePiastres, unitWeightGrams);
  return { item, unitWeightGrams, sackCount, weightGrams, sackPricePiastres, kiloPricePiastres, totalPiastres };
}

function openPerSackSerialModal(line, onSave) {
  const count = Math.max(1, Math.min(200, parseNonNegInt(line.sackCount) || 1));
  const existing = parseSerialList(line.serialNumber);
  const item = getItemById(line.itemId);

  openModal({
    title: `أرقام سيريال الشكاير${item ? ` — ${item.name}` : ""} (${count})`,
    size: "max-w-lg",
    bodyHtml: `
      <form id="serials-modal-form" class="space-y-3">
        <p class="text-xs text-neutral-600">أدخل الرقم التسلسلي لكل شكارة على حدة. يمكنك البحث بهذه الأرقام مباشرة في شاشة البيع.</p>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-80 overflow-y-auto pl-1">
          ${Array.from({ length: count })
            .map(
              (_, i) => `
            <div>
              <label class="block text-[11px] font-bold text-neutral-600 mb-1">شكارة ${i + 1}</label>
              <input type="text" data-sack-ser="${i}" class="ledger-input py-1.5 text-sm tabular-nums" value="${esc(
                existing[i] || ""
              )}" />
            </div>
          `
            )
            .join("")}
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" data-modal-close class="btn-secondary text-sm">إلغاء</button>
      <button type="submit" form="serials-modal-form" class="btn-primary text-sm">اعتماد الأرقام</button>
    `,
    onMount: (panel) => {
      panel.querySelector("#serials-modal-form").addEventListener("submit", (e) => {
        e.preventDefault();
        const vals = [...panel.querySelectorAll("[data-sack-ser]")]
          .map((el) => el.value.trim())
          .filter(Boolean);
        onSave(vals.join(", "));
        closeModal();
      });
    }
  });
}

function openReceiptModal(receipt) {
  const store = state.storeInfo;
  const bodyHtml = `
    <div class="space-y-4 text-sm">
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 border border-surface-line bg-surface-subtle p-3.5">
        <div>
          <div class="text-[11px] text-neutral-500">رقم الإيصال</div>
          <div class="font-bold tabular-nums">${esc(receipt.invoiceNo)}</div>
        </div>
        <div>
          <div class="text-[11px] text-neutral-500">التاريخ</div>
          <div class="font-bold tabular-nums">${esc(formatDateAr(receipt.date))}</div>
        </div>
        <div>
          <div class="text-[11px] text-neutral-500">المورد</div>
          <div class="font-bold">${esc(receipt.supplierName)}</div>
        </div>
        <div>
          <div class="text-[11px] text-neutral-500">المخزن</div>
          <div class="font-bold">${esc(getWarehouseName(receipt.warehouseId))}</div>
        </div>
      </div>

      <div class="ledger-table-wrap">
        <table class="ledger-table">
          <thead>
            <tr>
              <th>الصنف</th>
              <th>الشكاير</th>
              <th>الوزن</th>
              <th>سعر الشيكارة</th>
              <th>سعر الكيلو (تلقائي)</th>
              <th>الإجمالي</th>
              <th>السيريال</th>
            </tr>
          </thead>
          <tbody>
            ${(receipt.items || [])
              .map(
                (l) => `
              <tr>
                <td class="font-bold">${esc(l.itemName)}</td>
                <td class="tabular-nums">${esc(String(l.sackCount))}</td>
                <td class="tabular-nums">${esc(formatGrams(l.weightGrams))}</td>
                <td class="tabular-nums">${esc(formatPiastres(l.sackPricePiastres))}</td>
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

      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 border border-surface-line p-3.5 bg-white">
        <div>
          <span class="text-xs text-neutral-500">إجمالي الإيصال</span>
          <div class="text-base font-extrabold tabular-nums">${esc(formatPiastres(receipt.subtotalPiastres))}</div>
        </div>
        <div>
          <span class="text-xs text-neutral-500">المدفوع (${esc(paymentMethodLabel(receipt.paymentMethod))})</span>
          <div class="text-base font-extrabold text-forest tabular-nums">${esc(formatPiastres(receipt.paidPiastres))}</div>
        </div>
        <div>
          <span class="text-xs text-neutral-500">المتبقي على المورد</span>
          <div class="text-base font-extrabold tabular-nums ${receipt.remainingPiastres > 0 ? "text-red-800" : ""}">${esc(
    formatPiastres(receipt.remainingPiastres)
  )}</div>
        </div>
      </div>
      ${receipt.notes ? `<div class="text-xs text-neutral-600"><strong>ملاحظات:</strong> ${esc(receipt.notes)}</div>` : ""}
    </div>
  `;

  openModal({
    title: `إيصال شراء رقم ${receipt.invoiceNo}`,
    size: "max-w-4xl",
    bodyHtml,
    footerHtml: `
      <button type="button" data-modal-close class="btn-secondary text-sm">إغلاق</button>
      <button type="button" id="print-receipt-btn" class="btn-primary text-sm">${icons.printer("w-4 h-4")}<span>طباعة الإيصال</span></button>
    `,
    onMount: (panel) => {
      panel.querySelector("#print-receipt-btn").addEventListener("click", () => {
        printHtml(`
          <div dir="rtl" style="font-family:Tajawal,sans-serif;padding:16px;">
            <div style="display:flex;justify-content:space-between;border-bottom:2px solid #113B2B;padding-bottom:10px;margin-bottom:14px;">
              <div>
                <h1 style="margin:0;font-size:20px;color:#113B2B;">${esc(store.name || "حصاد")}</h1>
                ${store.phone ? `<div style="font-size:12px;">هاتف: ${esc(store.phone)}</div>` : ""}
                ${store.address ? `<div style="font-size:12px;">${esc(store.address)}</div>` : ""}
              </div>
              <div style="text-align:left;">
                <div style="font-size:16px;font-weight:700;">إيصال شراء</div>
                <div style="font-size:13px;">رقم: ${esc(receipt.invoiceNo)}</div>
                <div style="font-size:12px;">التاريخ: ${esc(formatDateAr(receipt.date))}</div>
              </div>
            </div>
            <div style="margin-bottom:12px;font-size:13px;">
              <strong>المورد:</strong> ${esc(receipt.supplierName)} &nbsp;|&nbsp;
              <strong>المخزن:</strong> ${esc(getWarehouseName(receipt.warehouseId))} &nbsp;|&nbsp;
              <strong>طريقة الدفع:</strong> ${esc(paymentMethodLabel(receipt.paymentMethod))}
            </div>
            ${bodyHtml}
          </div>
        `);
      });
    }
  });
}

export function renderPurchases(container) {
  if (draft.lines.length === 0) resetDraft();
  if (!draft.warehouseId && state.warehouses[0]) draft.warehouseId = state.warehouses[0].id;

  const missingPrereqs = state.warehouses.length === 0 || state.suppliers.length === 0 || state.items.length === 0;

  let subtotalPiastres = 0;
  let totalWeightGrams = 0;
  const computedLines = draft.lines.map((l) => {
    const m = computeLineMetrics(l);
    subtotalPiastres += m.totalPiastres;
    totalWeightGrams += m.weightGrams;
    return m;
  });

  const whOptions = state.warehouses
    .map((w) => `<option value="${esc(w.id)}" ${draft.warehouseId === w.id ? "selected" : ""}>${esc(w.name)}</option>`)
    .join("");
  const supOptions = state.suppliers
    .map((s) => `<option value="${esc(s.id)}" ${draft.supplierId === s.id ? "selected" : ""}>${esc(s.name)}</option>`)
    .join("");

  let mainContent = "";

  if (tab === "history") {
    mainContent =
      state.purchaseReceipts.length === 0
        ? emptyState({
            title: "لا توجد إيصالات شراء مسجلة بعد",
            description: "انتقل إلى تبويب \"إيصال شراء جديد\" لتسجيل أول عملية شراء."
          })
        : `
      <div class="ledger-table-wrap">
        <table class="ledger-table">
          <thead>
            <tr>
              <th>رقم الإيصال</th>
              <th>التاريخ</th>
              <th>المورد</th>
              <th>المخزن</th>
              <th>إجمالي الوزن</th>
              <th>طريقة الدفع</th>
              <th>الإجمالي</th>
              <th>المتبقي</th>
              <th>عرض</th>
            </tr>
          </thead>
          <tbody>
            ${state.purchaseReceipts
              .map(
                (r) => `
              <tr>
                <td class="tabular-nums font-bold">${esc(r.invoiceNo)}</td>
                <td class="tabular-nums text-neutral-600">${esc(formatDateAr(r.date))}</td>
                <td class="font-medium">${esc(r.supplierName)}</td>
                <td>${esc(getWarehouseName(r.warehouseId))}</td>
                <td class="tabular-nums">${esc(formatGrams(r.totalWeightGrams))}</td>
                <td><span class="${r.paymentMethod === "cash" ? "badge-accent" : "badge-neutral"}">${esc(
                  paymentMethodLabel(r.paymentMethod)
                )}</span></td>
                <td class="tabular-nums font-bold">${esc(formatPiastres(r.subtotalPiastres))}</td>
                <td class="tabular-nums ${r.remainingPiastres > 0 ? "text-red-800 font-bold" : "text-neutral-500"}">${esc(
                  formatPiastres(r.remainingPiastres)
                )}</td>
                <td>
                  <button type="button" data-view-receipt="${esc(r.id)}" class="inline-flex items-center gap-1 text-xs font-bold text-accent hover:underline cursor-pointer">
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
    mainContent = `
      ${
        missingPrereqs
          ? `
        <div class="border border-accent-line bg-accent-soft p-4 mb-4 text-sm text-forest">
          <p class="font-bold">لإصدار إيصال شراء، تأكد من وجود البيانات الأساسية التالية:</p>
          <ul class="list-disc list-inside text-xs mt-1.5 space-y-1 text-neutral-700">
            ${state.warehouses.length === 0 ? "<li>أضف مخزنًا واحدًا على الأقل من صفحة الإعدادات.</li>" : ""}
            ${state.suppliers.length === 0 ? "<li>أضف موردًا واحدًا على الأقل من صفحة الموردين.</li>" : ""}
            ${state.items.length === 0 ? "<li>أضف صنفًا واحدًا على الأقل من صفحة المخزون أو زر إضافة صنف أعلاه.</li>" : ""}
          </ul>
        </div>
      `
          : ""
      }

      <form id="purchase-form" class="space-y-5">
        <div class="ledger-card p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">المخزن *</label>
            <select id="pur-wh" required class="ledger-select">
              <option value="">اختر المخزن</option>
              ${whOptions}
            </select>
          </div>
          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">المورد *</label>
            <select id="pur-sup" required class="ledger-select">
              <option value="">اختر المورد</option>
              ${supOptions}
            </select>
          </div>
          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">التاريخ *</label>
            <input id="pur-date" type="date" required class="ledger-input tabular-nums" value="${esc(draft.date)}" />
          </div>
          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">رقم الفاتورة</label>
            <input id="pur-invno" type="text" class="ledger-input tabular-nums" placeholder="تلقائي إذا تُرك فارغًا" value="${esc(
              draft.invoiceNo
            )}" />
          </div>
          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">طريقة الدفع *</label>
            <select id="pur-method" class="ledger-select">
              <option value="cash" ${draft.paymentMethod === "cash" ? "selected" : ""}>نقدي (من الخزنة)</option>
              <option value="credit" ${draft.paymentMethod === "credit" ? "selected" : ""}>آجل (على حساب المورد)</option>
              <option value="partial" ${draft.paymentMethod === "partial" ? "selected" : ""}>دفع جزئي</option>
            </select>
          </div>
        </div>

        <!-- Line Items -->
        <div class="space-y-2.5">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-bold text-neutral-900">بنود الإيصال</h2>
            <div class="flex items-center gap-2">
              <button type="button" id="pur-new-item-btn" class="btn-secondary text-xs py-1.5 px-3">
                ${icons.plus("w-3.5 h-3.5")}<span>صنف جديد</span>
              </button>
              <button type="button" id="pur-add-line" class="btn-secondary text-xs py-1.5 px-3">
                ${icons.plus("w-3.5 h-3.5")}<span>إضافة سطر</span>
              </button>
            </div>
          </div>

          <div class="ledger-table-wrap">
            <table class="ledger-table min-w-[920px]">
              <thead>
                <tr>
                  <th style="width:22%">الصنف</th>
                  <th style="width:10%">عدد الشكاير</th>
                  <th style="width:12%">الوزن (كجم)</th>
                  <th style="width:13%">سعر الشيكارة (ج.م)</th>
                  <th style="width:13%">سعر الكيلو (تلقائي)</th>
                  <th style="width:12%">الإجمالي</th>
                  <th style="width:14%">الرقم التسلسلي للشيكارة</th>
                  <th style="width:4%"></th>
                </tr>
              </thead>
              <tbody>
                ${draft.lines
                  .map((line, idx) => {
                    const m = computedLines[idx];
                    const itemOptions = state.items
                      .map(
                        (i) =>
                          `<option value="${esc(i.id)}" ${line.itemId === i.id ? "selected" : ""}>${esc(i.name)} (${esc(
                            i.code
                          )})</option>`
                      )
                      .join("");
                    return `
                    <tr data-line-key="${esc(line.key)}">
                      <td>
                        <select data-field="itemId" class="ledger-select text-sm py-1.5">
                          <option value="">اختر الصنف</option>
                          ${itemOptions}
                        </select>
                      </td>
                      <td>
                        <input data-field="sackCount" type="text" inputmode="numeric" class="ledger-input text-sm py-1.5 tabular-nums" dir="ltr" value="${esc(
                          line.sackCount
                        )}" />
                      </td>
                      <td>
                        <input data-field="weightKg" type="text" inputmode="decimal" class="ledger-input text-sm py-1.5 tabular-nums" dir="ltr" value="${esc(
                          line.weightKg
                        )}" />
                      </td>
                      <td>
                        <input data-field="sackPriceEgp" type="text" inputmode="decimal" class="ledger-input text-sm py-1.5 tabular-nums" dir="ltr" value="${esc(
                          line.sackPriceEgp
                        )}" />
                      </td>
                      <td>
                        <div class="ledger-auto-stamp py-1.5 text-sm text-center" data-kilo-cell>${esc(
                          formatPiastres(m.kiloPricePiastres)
                        )}</div>
                      </td>
                      <td class="font-bold tabular-nums text-neutral-900" data-total-cell>${esc(
                        formatPiastres(m.totalPiastres)
                      )}</td>
                      <td>
                        <div class="flex items-center gap-1">
                          <input data-field="serialNumber" type="text" class="ledger-input text-sm py-1.5 tabular-nums" placeholder="مفصول بفاصلة" value="${esc(
                            line.serialNumber
                          )}" />
                          <button type="button" data-open-serials="${esc(
                            line.key
                          )}" class="btn-secondary text-[11px] py-1.5 px-2 shrink-0" title="إدخال سيريال لكل شكارة">لكل شكارة</button>
                        </div>
                      </td>
                      <td class="text-center">
                        ${
                          draft.lines.length > 1
                            ? `<button type="button" data-remove-line="${esc(
                                line.key
                              )}" class="p-1 text-red-700 hover:bg-red-50 cursor-pointer" aria-label="حذف السطر">${icons.trash(
                                "w-4 h-4"
                              )}</button>`
                            : ""
                        }
                      </td>
                    </tr>
                  `;
                  })
                  .join("")}
              </tbody>
            </table>
          </div>
          <p class="text-[11px] text-neutral-500">يُحسب سعر الكيلو تلقائيًا من (سعر الشيكارة ÷ وزن الوحدة). عند إدخال أكثر من رقم تسلسلي للشيكارة في السطر نفسه، افصل بينها بفاصلة.</p>
        </div>

        <!-- Totals Summary -->
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div class="lg:col-span-7 ledger-card p-4">
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">ملاحظات الإيصال</label>
            <textarea id="pur-notes" rows="2" class="ledger-textarea">${esc(draft.notes)}</textarea>
          </div>
          <div class="lg:col-span-5 ledger-strip p-4 space-y-2.5 text-sm">
            <div class="flex justify-between">
              <span class="text-neutral-600">إجمالي الوزن</span>
              <span id="pur-sum-weight" class="font-bold tabular-nums">${esc(formatGrams(totalWeightGrams))}</span>
            </div>
            <div class="flex justify-between text-base border-t border-surface-line pt-2.5">
              <span class="font-bold text-neutral-900">إجمالي الإيصال</span>
              <span id="pur-sum-total" class="font-extrabold text-forest tabular-nums">${esc(formatPiastres(subtotalPiastres))}</span>
            </div>
            <div id="pur-paid-row" class="${draft.paymentMethod === "partial" ? "flex" : "hidden"} items-center justify-between gap-3 pt-1">
              <label class="text-xs font-bold text-neutral-700">المبلغ المدفوع الآن (ج.م)</label>
              <input id="pur-paid" type="text" inputmode="decimal" class="ledger-input w-36 py-1.5 tabular-nums text-sm" dir="ltr" value="${esc(
                draft.paidEgp
              )}" />
            </div>
            <button id="pur-submit-btn" type="submit" class="btn-primary w-full mt-2 py-2.5">
              حفظ إيصال الشراء وتحديث المخزون
            </button>
          </div>
        </div>
      </form>
    `;
  }

  container.innerHTML = `
    <div class="space-y-5">
      <div class="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 pb-4 border-b border-surface-line">
        <div>
          <h1 class="text-2xl font-extrabold text-neutral-900">المشتريات</h1>
          <p class="text-xs text-neutral-500 mt-1">تسجيل إيصالات الشراء وإضافة الأرصدة والأرقام التسلسلية في معاملة واحدة</p>
        </div>
      </div>

      <div class="flex border-b border-surface-line gap-1">
        <button type="button" data-pur-tab="new" class="px-4 py-2.5 text-sm font-bold border-b-2 cursor-pointer ${
          tab === "new" ? "border-accent text-forest" : "border-transparent text-neutral-500 hover:text-neutral-900"
        }">إيصال شراء جديد</button>
        <button type="button" data-pur-tab="history" class="px-4 py-2.5 text-sm font-bold border-b-2 cursor-pointer ${
          tab === "history" ? "border-accent text-forest" : "border-transparent text-neutral-500 hover:text-neutral-900"
        }">سجل المشتريات (${state.purchaseReceipts.length})</button>
      </div>

      ${mainContent}
    </div>
  `;

  container.querySelectorAll("[data-pur-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      tab = btn.getAttribute("data-pur-tab");
      renderPurchases(container);
    });
  });

  if (tab === "history") {
    container.querySelectorAll("[data-view-receipt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const rec = state.purchaseReceipts.find((r) => r.id === btn.getAttribute("data-view-receipt"));
        if (rec) openReceiptModal(rec);
      });
    });
    return;
  }

  // Bind header fields
  const whEl = container.querySelector("#pur-wh");
  const supEl = container.querySelector("#pur-sup");
  const dateEl = container.querySelector("#pur-date");
  const invEl = container.querySelector("#pur-invno");
  const methodEl = container.querySelector("#pur-method");
  const notesEl = container.querySelector("#pur-notes");
  const paidEl = container.querySelector("#pur-paid");

  whEl?.addEventListener("change", () => (draft.warehouseId = whEl.value));
  supEl?.addEventListener("change", () => (draft.supplierId = supEl.value));
  dateEl?.addEventListener("change", () => (draft.date = dateEl.value));
  invEl?.addEventListener("input", () => (draft.invoiceNo = invEl.value));
  notesEl?.addEventListener("input", () => (draft.notes = notesEl.value));
  paidEl?.addEventListener("input", () => (draft.paidEgp = paidEl.value));
  methodEl?.addEventListener("change", () => {
    draft.paymentMethod = methodEl.value;
    container.querySelector("#pur-paid-row")?.classList.toggle("hidden", draft.paymentMethod !== "partial");
    container.querySelector("#pur-paid-row")?.classList.toggle("flex", draft.paymentMethod === "partial");
  });

  const refreshTotalsDOM = () => {
    let sumP = 0;
    let sumW = 0;
    draft.lines.forEach((l) => {
      const m = computeLineMetrics(l);
      sumP += m.totalPiastres;
      sumW += m.weightGrams;
      const tr = container.querySelector(`tr[data-line-key="${l.key}"]`);
      if (tr) {
        tr.querySelector("[data-kilo-cell]").textContent = formatPiastres(m.kiloPricePiastres);
        tr.querySelector("[data-total-cell]").textContent = formatPiastres(m.totalPiastres);
      }
    });
    const wEl = container.querySelector("#pur-sum-weight");
    const tEl = container.querySelector("#pur-sum-total");
    if (wEl) wEl.textContent = formatGrams(sumW);
    if (tEl) tEl.textContent = formatPiastres(sumP);
  };

  container.querySelectorAll("tr[data-line-key]").forEach((tr) => {
    const key = tr.getAttribute("data-line-key");
    const line = draft.lines.find((l) => l.key === key);
    if (!line) return;

    tr.querySelector('[data-field="itemId"]').addEventListener("change", (e) => {
      line.itemId = e.target.value;
      const item = getItemById(line.itemId);
      if (item) {
        line.unitWeightGrams = item.unitWeightGrams;
        line.sackPriceEgp = piastresToInput(item.sackPricePiastres);
        const count = parseNonNegInt(line.sackCount) || 1;
        line.sackCount = String(count);
        line.weightKg = gramsToKgInput(count * item.unitWeightGrams);
        line.weightManual = false;
        tr.querySelector('[data-field="sackCount"]').value = line.sackCount;
        tr.querySelector('[data-field="weightKg"]').value = line.weightKg;
        tr.querySelector('[data-field="sackPriceEgp"]').value = line.sackPriceEgp;
      }
      refreshTotalsDOM();
    });

    tr.querySelector('[data-field="sackCount"]').addEventListener("input", (e) => {
      line.sackCount = e.target.value;
      const item = getItemById(line.itemId);
      const cnt = parseNonNegInt(line.sackCount);
      if (item && cnt !== null && !line.weightManual) {
        line.weightKg = gramsToKgInput(cnt * item.unitWeightGrams);
        tr.querySelector('[data-field="weightKg"]').value = line.weightKg;
      }
      refreshTotalsDOM();
    });

    tr.querySelector('[data-field="weightKg"]').addEventListener("input", (e) => {
      line.weightKg = e.target.value;
      line.weightManual = true;
      refreshTotalsDOM();
    });

    tr.querySelector('[data-field="sackPriceEgp"]').addEventListener("input", (e) => {
      line.sackPriceEgp = e.target.value;
      refreshTotalsDOM();
    });

    tr.querySelector('[data-field="serialNumber"]').addEventListener("input", (e) => {
      line.serialNumber = e.target.value;
    });

    tr.querySelector("[data-open-serials]")?.addEventListener("click", () => {
      openPerSackSerialModal(line, (joined) => {
        line.serialNumber = joined;
        tr.querySelector('[data-field="serialNumber"]').value = joined;
      });
    });
  });

  container.querySelectorAll("[data-remove-line]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.getAttribute("data-remove-line");
      draft.lines = draft.lines.filter((l) => l.key !== key);
      if (draft.lines.length === 0) draft.lines.push(makeEmptyLine());
      renderPurchases(container);
    });
  });

  container.querySelector("#pur-add-line")?.addEventListener("click", () => {
    draft.lines.push(makeEmptyLine());
    renderPurchases(container);
  });

  container.querySelector("#pur-new-item-btn")?.addEventListener("click", () => {
    openItemFormModal(null, () => renderPurchases(container));
  });

  container.querySelector("#purchase-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = container.querySelector("#pur-submit-btn");

    const preparedItems = [];
    for (let i = 0; i < draft.lines.length; i++) {
      const l = draft.lines[i];
      const item = getItemById(l.itemId);
      if (!item) {
        toast(`اختر الصنف في السطر ${i + 1}.`, "error");
        return;
      }
      const sackCount = parseNonNegInt(l.sackCount);
      const weightGrams = parseKgToGrams(l.weightKg);
      const sackPricePiastres = parseEgpToPiastres(l.sackPriceEgp);
      if (sackCount === null || sackCount <= 0) {
        toast(`أدخل عدد شكاير صحيح في السطر ${i + 1}.`, "error");
        return;
      }
      if (weightGrams === null || weightGrams <= 0) {
        toast(`أدخل وزنًا صحيحًا بالكيلوجرام في السطر ${i + 1}.`, "error");
        return;
      }
      if (sackPricePiastres === null) {
        toast(`أدخل سعر شيكارة صحيح في السطر ${i + 1}.`, "error");
        return;
      }
      preparedItems.push({
        itemId: item.id,
        itemCode: item.code,
        itemName: item.name,
        unit: item.unit,
        unitWeightGrams: item.unitWeightGrams,
        sackCount,
        weightGrams,
        sackPricePiastres,
        serialNumber: l.serialNumber
      });
    }

    let paidPiastres = 0;
    if (draft.paymentMethod === "partial") {
      const parsed = parseEgpToPiastres(draft.paidEgp || "0");
      if (parsed === null) {
        toast("أدخل مبلغًا مدفوعًا صحيحًا.", "error");
        return;
      }
      paidPiastres = parsed;
    }

    btn.disabled = true;
    btn.textContent = "جارٍ الحفظ...";
    try {
      const result = await createPurchaseReceipt({
        warehouseId: draft.warehouseId,
        supplierId: draft.supplierId,
        date: draft.date,
        invoiceNo: draft.invoiceNo,
        paymentMethod: draft.paymentMethod,
        paidPiastres,
        notes: draft.notes,
        items: preparedItems
      });
      toast(`تم حفظ إيصال الشراء رقم ${result.invoiceNo} وتحديث المخزون.`);
      resetDraft();
      tab = "history";
      renderPurchases(container);
    } catch (err) {
      toast(translateDbError(err), "error");
      btn.disabled = false;
      btn.textContent = "حفظ إيصال الشراء وتحديث المخزون";
    }
  });
}
