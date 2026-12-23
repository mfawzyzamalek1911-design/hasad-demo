import { state } from "../store.js";
import { saveParty, recordPartyPayment } from "../db.js";
import { icons } from "../icons.js";
import { formatPiastres, formatDateAr, parseEgpToPiastres, todayIsoDate } from "../units.js";
import { esc, openModal, closeModal, toast, emptyState, paymentMethodLabel, printHtml, translateDbError } from "../ui.js";

let supplierSearch = "";
let customerSearch = "";

function openPartyFormModal(partyType, party = null) {
  const isSup = partyType === "supplier";
  const isEdit = Boolean(party);
  openModal({
    title: isEdit ? `تعديل ${isSup ? "المورد" : "العميل"}: ${party.name}` : isSup ? "إضافة مورد جديد" : "إضافة عميل جديد",
    size: "max-w-lg",
    bodyHtml: `
      <form id="party-form" class="space-y-4">
        <div>
          <label class="block text-xs font-bold text-neutral-700 mb-1.5">${isSup ? "اسم المورد" : "اسم العميل"} *</label>
          <input id="p-name" type="text" required class="ledger-input" value="${esc(party?.name || "")}" />
        </div>
        <div>
          <label class="block text-xs font-bold text-neutral-700 mb-1.5">رقم الهاتف</label>
          <input id="p-phone" type="text" class="ledger-input tabular-nums" dir="ltr" value="${esc(party?.phone || "")}" />
        </div>
        <div>
          <label class="block text-xs font-bold text-neutral-700 mb-1.5">العنوان</label>
          <input id="p-address" type="text" class="ledger-input" value="${esc(party?.address || "")}" />
        </div>
        <div>
          <label class="block text-xs font-bold text-neutral-700 mb-1.5">ملاحظات</label>
          <textarea id="p-notes" rows="2" class="ledger-textarea">${esc(party?.notes || "")}</textarea>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" data-modal-close class="btn-secondary text-sm">إلغاء</button>
      <button type="submit" form="party-form" id="p-save-btn" class="btn-primary text-sm">${
        isEdit ? "حفظ التعديلات" : isSup ? "إضافة المورد" : "إضافة العميل"
      }</button>
    `,
    onMount: (panel) => {
      panel.querySelector("#party-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const btn = panel.querySelector("#p-save-btn");
        btn.disabled = true;
        try {
          await saveParty(partyType, party?.id || null, {
            name: panel.querySelector("#p-name").value,
            phone: panel.querySelector("#p-phone").value,
            address: panel.querySelector("#p-address").value,
            notes: panel.querySelector("#p-notes").value
          });
          toast(isEdit ? "تم تحديث البيانات بنجاح." : isSup ? "تم إضافة المورد بنجاح." : "تم إضافة العميل بنجاح.");
          closeModal();
        } catch (err) {
          toast(translateDbError(err), "error");
          btn.disabled = false;
        }
      });
    }
  });
}

function openPaymentModal(partyType, party) {
  const isSup = partyType === "supplier";
  openModal({
    title: isSup ? `سداد للمورد: ${party.name}` : `تحصيل من العميل: ${party.name}`,
    size: "max-w-lg",
    bodyHtml: `
      <div class="border border-surface-line bg-surface-subtle p-3.5 mb-4 flex items-center justify-between text-sm">
        <span class="text-neutral-600">${isSup ? "الرصيد المستحق للمورد" : "الرصيد المستحق على العميل"}</span>
        <span class="font-extrabold tabular-nums ${party.balancePiastres > 0 ? "text-red-800" : "text-forest"}">${esc(
      formatPiastres(party.balancePiastres)
    )}</span>
      </div>
      <form id="pay-form" class="space-y-4">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">المبلغ (ج.م) *</label>
            <input id="pay-amount" type="text" inputmode="decimal" required class="ledger-input tabular-nums" dir="ltr" />
          </div>
          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">التاريخ *</label>
            <input id="pay-date" type="date" required class="ledger-input tabular-nums" value="${todayIsoDate()}" />
          </div>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">طريقة الدفع *</label>
            <select id="pay-method" class="ledger-select">
              <option value="cash">نقدي (يُؤثر في الخزنة)</option>
              <option value="bank">تحويل بنكي</option>
            </select>
          </div>
          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">رقم المرجع / الإيصال</label>
            <input id="pay-ref" type="text" class="ledger-input tabular-nums" />
          </div>
        </div>
        <div>
          <label class="block text-xs font-bold text-neutral-700 mb-1.5">البيان / ملاحظات</label>
          <input id="pay-notes" type="text" class="ledger-input" />
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" data-modal-close class="btn-secondary text-sm">إلغاء</button>
      <button type="submit" form="pay-form" id="pay-save-btn" class="btn-primary text-sm">${
        isSup ? "تسجيل السداد" : "تسجيل التحصيل"
      }</button>
    `,
    onMount: (panel) => {
      panel.querySelector("#pay-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const amountPiastres = parseEgpToPiastres(panel.querySelector("#pay-amount").value);
        if (amountPiastres === null || amountPiastres <= 0) {
          toast("أدخل مبلغًا صحيحًا أكبر من صفر.", "error");
          return;
        }
        const btn = panel.querySelector("#pay-save-btn");
        btn.disabled = true;
        try {
          await recordPartyPayment({
            partyType,
            partyId: party.id,
            amountPiastres,
            date: panel.querySelector("#pay-date").value,
            method: panel.querySelector("#pay-method").value,
            referenceNo: panel.querySelector("#pay-ref").value,
            notes: panel.querySelector("#pay-notes").value
          });
          toast(isSup ? "تم تسجيل السداد وتحديث رصيد المورد والخزنة." : "تم تسجيل التحصيل وتحديث رصيد العميل والخزنة.");
          closeModal();
        } catch (err) {
          toast(translateDbError(err), "error");
          btn.disabled = false;
        }
      });
    }
  });
}

/**
 * حساب ملخص حساب المورد أو العميل بالأعداد الصحيحة:
 * - الإجمالي: مجموع الفواتير/الإيصالات المسجلة.
 * - المدفوع: مجموع المدفوع الفوري داخل الفواتير + المدفوعات المنفصلة.
 * - المتبقي: الرصيد الفعلي المخزن في سجل الطرف (balancePiastres).
 */
function getPartyTotals(partyType, party) {
  const isSup = partyType === "supplier";
  const docs = isSup
    ? state.purchaseReceipts.filter((r) => r.supplierId === party.id)
    : state.salesInvoices.filter((i) => i.customerId === party.id);
  const pays = state.payments.filter((p) => p.partyType === partyType && p.partyId === party.id);

  const totalPiastres = docs.reduce(
    (sum, d) => sum + (Number(isSup ? d.subtotalPiastres : d.totalPiastres) || 0),
    0
  );
  const paidOnDocs = docs.reduce((sum, d) => sum + (Number(d.paidPiastres) || 0), 0);
  const paidSeparate = pays.reduce((sum, p) => sum + (Number(p.amountPiastres) || 0), 0);
  const paidPiastres = paidOnDocs + paidSeparate;
  const remainingPiastres = Math.trunc(Number(party.balancePiastres) || 0);

  return { totalPiastres, paidPiastres, remainingPiastres };
}

function openStatementModal(partyType, party) {
  const isSup = partyType === "supplier";
  const totals = getPartyTotals(partyType, party);
  const docs = isSup
    ? state.purchaseReceipts.filter((r) => r.supplierId === party.id)
    : state.salesInvoices.filter((i) => i.customerId === party.id);
  const pays = state.payments.filter((p) => p.partyType === partyType && p.partyId === party.id);

  const entries = [
    ...docs.map((d) => ({
      date: d.date,
      label: isSup ? `إيصال شراء ${d.invoiceNo}` : `فاتورة بيع ${d.invoiceNo}`,
      amountPiastres: isSup ? d.subtotalPiastres : d.totalPiastres,
      remainingPiastres: d.remainingPiastres,
      method: paymentMethodLabel(d.paymentMethod),
      kind: "doc"
    })),
    ...pays.map((p) => ({
      date: p.date,
      label: isSup ? `سداد للمورد ${p.referenceNo || ""}` : `تحصيل من العميل ${p.referenceNo || ""}`,
      amountPiastres: p.amountPiastres,
      remainingPiastres: null,
      method: paymentMethodLabel(p.method),
      kind: "pay"
    }))
  ].sort((a, b) => (b.date || "").localeCompare(a.date || ""));

  const bodyHtml = `
    <div class="space-y-4 text-sm">
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 border border-surface-line bg-surface-subtle p-3.5">
        <div>
          <div class="text-xs text-neutral-500">${isSup ? "المورد" : "العميل"}</div>
          <div class="font-bold">${esc(party.name)}</div>
          <div class="text-[11px] text-neutral-500 tabular-nums" dir="ltr">${esc(party.phone || "")}</div>
        </div>
        <div>
          <div class="text-xs text-neutral-500">الإجمالي</div>
          <div class="font-extrabold tabular-nums">${esc(formatPiastres(totals.totalPiastres))}</div>
        </div>
        <div>
          <div class="text-xs text-neutral-500">المدفوع</div>
          <div class="font-extrabold tabular-nums text-forest">${esc(formatPiastres(totals.paidPiastres))}</div>
        </div>
        <div>
          <div class="text-xs text-neutral-500">المتبقي</div>
          <div class="font-extrabold tabular-nums ${totals.remainingPiastres > 0 ? "text-red-800" : "text-forest"}">${esc(
    formatPiastres(totals.remainingPiastres)
  )}</div>
        </div>
      </div>

      ${
        entries.length === 0
          ? emptyState({ title: "لا توجد حركات مسجلة لهذا الحساب بعد" })
          : `
        <div class="ledger-table-wrap">
          <table class="ledger-table">
            <thead>
              <tr>
                <th>التاريخ</th>
                <th>البيان</th>
                <th>الطريقة</th>
                <th>المبلغ</th>
                <th>الآجل من المستند</th>
              </tr>
            </thead>
            <tbody>
              ${entries
                .map(
                  (en) => `
                <tr>
                  <td class="tabular-nums text-neutral-600">${esc(formatDateAr(en.date))}</td>
                  <td class="font-medium">${esc(en.label)}</td>
                  <td><span class="${en.kind === "pay" ? "badge-accent" : "badge-neutral"}">${esc(en.method)}</span></td>
                  <td class="tabular-nums font-bold ${en.kind === "pay" ? "text-forest" : ""}">${esc(
                    formatPiastres(en.amountPiastres)
                  )}</td>
                  <td class="tabular-nums">${en.remainingPiastres !== null ? esc(formatPiastres(en.remainingPiastres)) : "—"}</td>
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
  `;

  openModal({
    title: `كشف حساب: ${party.name}`,
    size: "max-w-3xl",
    bodyHtml,
    footerHtml: `
      <button type="button" data-modal-close class="btn-secondary text-sm">إغلاق</button>
      <button type="button" id="print-stmt-btn" class="btn-primary text-sm">${icons.printer("w-4 h-4")}<span>طباعة الكشف</span></button>
    `,
    onMount: (panel) => {
      panel.querySelector("#print-stmt-btn").addEventListener("click", () => {
        printHtml(`
          <div dir="rtl" style="font-family:Tajawal,sans-serif;padding:16px;">
            <h1 style="color:#113B2B;margin:0 0 8px 0;">كشف حساب ${isSup ? "مورد" : "عميل"}: ${esc(party.name)}</h1>
            ${bodyHtml}
          </div>
        `);
      });
    }
  });
}

function renderPartyScreen(container, partyType) {
  const isSup = partyType === "supplier";
  const list = isSup ? state.suppliers : state.customers;
  const searchVal = isSup ? supplierSearch : customerSearch;
  const q = searchVal.trim().toLowerCase();

  const filtered = list.filter((p) => {
    if (!q) return true;
    return `${p.name} ${p.phone} ${p.address}`.toLowerCase().includes(q);
  });

  const totalBalance = list.reduce((s, p) => s + (Number(p.balancePiastres) || 0), 0);
  const indebtedCount = list.filter((p) => (Number(p.balancePiastres) || 0) > 0).length;

  container.innerHTML = `
    <div class="space-y-5">
      <div class="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 pb-4 border-b border-surface-line">
        <div>
          <h1 class="text-2xl font-extrabold text-neutral-900">${isSup ? "الموردين" : "العملاء"}</h1>
          <p class="text-xs text-neutral-500 mt-1">${
            isSup
              ? "إدارة حسابات الموردين والأرصدة المستحقة وتسجيل المدفوعات"
              : "إدارة حسابات العملاء والأرصدة الآجلة وتسجيل التحصيلات"
          }</p>
        </div>
        <button type="button" id="party-add-btn" class="btn-primary text-sm">
          ${icons.plus("w-4 h-4")}<span>${isSup ? "إضافة مورد" : "إضافة عميل"}</span>
        </button>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-3 border border-surface-line divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-surface-line bg-white">
        <div class="p-4">
          <div class="text-xs font-bold text-neutral-500">${isSup ? "إجمالي عدد الموردين" : "إجمالي عدد العملاء"}</div>
          <div class="text-xl font-extrabold tabular-nums mt-1">${list.length}</div>
        </div>
        <div class="p-4">
          <div class="text-xs font-bold text-neutral-500">${isSup ? "موردون لهم أرصدة مستحقة" : "عملاء عليهم أرصدة مستحقة"}</div>
          <div class="text-xl font-extrabold tabular-nums mt-1">${indebtedCount}</div>
        </div>
        <div class="p-4">
          <div class="text-xs font-bold text-neutral-500">${isSup ? "إجمالي المستحق للموردين" : "إجمالي المستحق على العملاء"}</div>
          <div class="text-xl font-extrabold tabular-nums mt-1 ${totalBalance > 0 ? "text-red-800" : "text-forest"}">${esc(
    formatPiastres(totalBalance)
  )}</div>
        </div>
      </div>

      <div class="max-w-md relative">
        <input id="party-search" type="text" class="ledger-input pr-9" placeholder="ابحث بالاسم أو الهاتف أو العنوان..." value="${esc(
          searchVal
        )}" />
        <span class="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none">${icons.search("w-4 h-4")}</span>
      </div>

      ${
        filtered.length === 0
          ? emptyState({
              title: list.length === 0 ? (isSup ? "لا يوجد موردون مسجلون بعد" : "لا يوجد عملاء مسجلون بعد") : "لا توجد نتائج مطابقة",
              description: list.length === 0 ? "أضف أول سجل للبدء في متابعة التعاملات والأرصدة." : "",
              actionLabel: list.length === 0 ? (isSup ? "إضافة مورد" : "إضافة عميل") : "",
              actionId: "party-empty-add"
            })
          : `
        <div class="ledger-table-wrap">
          <table class="ledger-table">
            <thead>
              <tr>
                <th>الاسم</th>
                <th>الهاتف</th>
                <th>الإجمالي</th>
                <th>المدفوع</th>
                <th>المتبقي</th>
                <th>إجراءات</th>
              </tr>
            </thead>
            <tbody>
              ${filtered
                .map((p) => {
                  const t = getPartyTotals(partyType, p);
                  return `
                <tr>
                  <td>
                    <div class="font-bold text-neutral-900">${esc(p.name)}</div>
                    ${p.address ? `<div class="text-[11px] text-neutral-500">${esc(p.address)}</div>` : ""}
                  </td>
                  <td class="tabular-nums text-neutral-600" dir="ltr">${esc(p.phone || "—")}</td>
                  <td class="tabular-nums font-medium">${esc(formatPiastres(t.totalPiastres))}</td>
                  <td class="tabular-nums font-bold text-forest">${esc(formatPiastres(t.paidPiastres))}</td>
                  <td class="tabular-nums font-extrabold ${
                    t.remainingPiastres > 0 ? "text-red-800" : t.remainingPiastres < 0 ? "text-forest" : "text-neutral-700"
                  }">${esc(formatPiastres(t.remainingPiastres))}</td>
                  <td>
                    <div class="flex flex-wrap items-center gap-3 text-xs font-bold">
                      <button type="button" data-pay="${esc(p.id)}" class="text-accent hover:underline cursor-pointer">${
                    isSup ? "سداد" : "تحصيل"
                  }</button>
                      <button type="button" data-stmt="${esc(p.id)}" class="text-neutral-700 hover:underline cursor-pointer">كشف حساب</button>
                      <button type="button" data-edit="${esc(p.id)}" class="text-neutral-500 hover:text-neutral-900 cursor-pointer">تعديل</button>
                    </div>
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
    </div>
  `;

  container.querySelector("#party-add-btn")?.addEventListener("click", () => openPartyFormModal(partyType, null));
  container.querySelector("#party-empty-add")?.addEventListener("click", () => openPartyFormModal(partyType, null));

  const searchInput = container.querySelector("#party-search");
  searchInput?.addEventListener("input", () => {
    if (isSup) supplierSearch = searchInput.value;
    else customerSearch = searchInput.value;
    const pos = searchInput.selectionStart;
    renderPartyScreen(container, partyType);
    const next = container.querySelector("#party-search");
    if (next) {
      next.focus();
      next.setSelectionRange(pos, pos);
    }
  });

  container.querySelectorAll("[data-pay]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = list.find((x) => x.id === btn.getAttribute("data-pay"));
      if (p) openPaymentModal(partyType, p);
    });
  });

  container.querySelectorAll("[data-stmt]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = list.find((x) => x.id === btn.getAttribute("data-stmt"));
      if (p) openStatementModal(partyType, p);
    });
  });

  container.querySelectorAll("[data-edit]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = list.find((x) => x.id === btn.getAttribute("data-edit"));
      if (p) openPartyFormModal(partyType, p);
    });
  });
}

export function renderSuppliers(container) {
  renderPartyScreen(container, "supplier");
}

export function renderCustomers(container) {
  renderPartyScreen(container, "customer");
}
