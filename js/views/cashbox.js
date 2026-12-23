import { state } from "../store.js";
import { recordManualCashMovement } from "../db.js";
import { icons } from "../icons.js";
import { formatPiastres, formatDateAr, parseEgpToPiastres, todayIsoDate } from "../units.js";
import { esc, openModal, closeModal, toast, emptyState, cashSourceLabel, translateDbError } from "../ui.js";

let typeFilter = "";
let dayFilter = todayIsoDate(); // يعرض الحركة اليومية افتراضيًا لليوم الحالي مع زر عرض الكل
let showAllDays = true;

function openCashModal(defaultType = "in") {
  const isInDefault = defaultType === "in";
  openModal({
    title: isInDefault ? "تسجيل وارد خزنة" : "تسجيل منصرف خزنة",
    size: "max-w-lg",
    bodyHtml: `
      <form id="cash-form" class="space-y-4">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">نوع الحركة *</label>
            <select id="cm-type" class="ledger-select">
              <option value="in" ${isInDefault ? "selected" : ""}>وارد (إضافة للخزنة)</option>
              <option value="out" ${!isInDefault ? "selected" : ""}>منصرف (سحب / مصروف)</option>
            </select>
          </div>
          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">المبلغ (ج.م) *</label>
            <input id="cm-amount" type="text" inputmode="decimal" required class="ledger-input tabular-nums" dir="ltr" />
          </div>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">التصنيف *</label>
            <select id="cm-cat" class="ledger-select">
              <option value="رأس مال / إيداع">رأس مال / إيداع</option>
              <option value="مصروفات تشغيل">مصروفات تشغيل</option>
              <option value="نقل ومشال">نقل ومشال</option>
              <option value="إيجار ومرافق">إيجار ومرافق</option>
              <option value="أجور وعمالة">أجور وعمالة</option>
              <option value="سحب شخصي">سحب شخصي</option>
              <option value="أخرى">أخرى</option>
            </select>
          </div>
          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">التاريخ *</label>
            <input id="cm-date" type="date" required class="ledger-input tabular-nums" value="${todayIsoDate()}" />
          </div>
        </div>
        <div>
          <label class="block text-xs font-bold text-neutral-700 mb-1.5">المرجع (اختياري)</label>
          <input id="cm-ref" type="text" class="ledger-input tabular-nums" />
        </div>
        <div>
          <label class="block text-xs font-bold text-neutral-700 mb-1.5">البيان</label>
          <input id="cm-desc" type="text" class="ledger-input" />
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" data-modal-close class="btn-secondary text-sm">إلغاء</button>
      <button type="submit" form="cash-form" id="cm-save-btn" class="btn-primary text-sm">حفظ الحركة</button>
    `,
    onMount: (panel) => {
      if (!isInDefault) panel.querySelector("#cm-cat").value = "مصروفات تشغيل";
      panel.querySelector("#cash-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const amountPiastres = parseEgpToPiastres(panel.querySelector("#cm-amount").value);
        if (amountPiastres === null || amountPiastres <= 0) {
          toast("أدخل مبلغًا صحيحًا أكبر من صفر.", "error");
          return;
        }
        const btn = panel.querySelector("#cm-save-btn");
        btn.disabled = true;
        try {
          await recordManualCashMovement({
            type: panel.querySelector("#cm-type").value,
            category: panel.querySelector("#cm-cat").value,
            amountPiastres,
            date: panel.querySelector("#cm-date").value,
            referenceNo: panel.querySelector("#cm-ref").value,
            description: panel.querySelector("#cm-desc").value
          });
          toast("تم تسجيل حركة الخزنة وتحديث الرصيد.");
          closeModal();
        } catch (err) {
          toast(translateDbError(err), "error");
          btn.disabled = false;
        }
      });
    }
  });
}

export function renderCashbox(container) {
  const cb = state.cashBox;
  const ms = (m) => (m.createdAt && typeof m.createdAt.toMillis === "function" ? m.createdAt.toMillis() : 0);

  const rows = state.cashMovements
    .filter((m) => {
      if (typeFilter && m.type !== typeFilter) return false;
      if (!showAllDays && dayFilter && m.date !== dayFilter) return false;
      return true;
    })
    // الأحدث تاريخًا فوق، ولو نفس اليوم الأحدث إدخالًا فوق
    .sort((a, b) => {
      const byDate = String(b.date || "").localeCompare(String(a.date || ""));
      if (byDate !== 0) return byDate;
      return ms(b) - ms(a);
    });

  // رصيد الخزنة بعد كل حركة — بنحسبه بترتيب التاريخ عشان يفضل متسلسل
  // حتى لو اتسجلت حركة بتاريخ قديم بعد حركات أحدث.
  const chronological = [...state.cashMovements].sort((a, b) => {
    const byDate = String(a.date || "").localeCompare(String(b.date || ""));
    if (byDate !== 0) return byDate;
    return ms(a) - ms(b);
  });
  const runningById = new Map();
  let running = 0;
  chronological.forEach((m) => {
    const amount = Math.trunc(Number(m.amountPiastres) || 0);
    running += m.type === "in" ? amount : -amount;
    runningById.set(m.id, running);
  });

  // ملخص اليوم المحدد (أو اليوم الحالي عند عرض الكل)
  const activeDay = dayFilter || todayIsoDate();
  const dayMovements = state.cashMovements.filter((m) => m.date === activeDay);
  const dayIn = dayMovements.filter((m) => m.type === "in").reduce((s, m) => s + (Number(m.amountPiastres) || 0), 0);
  const dayOut = dayMovements.filter((m) => m.type === "out").reduce((s, m) => s + (Number(m.amountPiastres) || 0), 0);
  const dayNet = dayIn - dayOut;

  container.innerHTML = `
    <div class="space-y-5">
      <div class="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 pb-4 border-b border-surface-line">
        <div>
          <h1 class="text-2xl font-extrabold text-neutral-900">الخزنة</h1>
          <p class="text-xs text-neutral-500 mt-1">حركة النقدية الواردة والمنصرفة مع الرصيد التراكمي بعد كل عملية</p>
        </div>
        <div class="flex flex-wrap gap-2">
          <button type="button" id="cb-add-in" class="btn-primary text-sm">
            ${icons.arrowDown("w-4 h-4")}<span>تسجيل وارد</span>
          </button>
          <button type="button" id="cb-add-out" class="btn-secondary text-sm">
            ${icons.arrowUp("w-4 h-4")}<span>تسجيل منصرف</span>
          </button>
        </div>
      </div>

      <section class="grid grid-cols-1 sm:grid-cols-3 border border-surface-line divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-surface-line bg-white">
        <div class="p-5">
          <div class="text-xs font-bold text-neutral-500">الرصيد الحالي</div>
          <div class="text-2xl font-extrabold tabular-nums mt-2 ${cb.balancePiastres < 0 ? "text-red-800" : "text-forest"}">${esc(
    formatPiastres(cb.balancePiastres)
  )}</div>
        </div>
        <div class="p-5">
          <div class="text-xs font-bold text-neutral-500">إجمالي الوارد</div>
          <div class="text-2xl font-extrabold tabular-nums mt-2 text-neutral-900">${esc(formatPiastres(cb.totalInPiastres))}</div>
        </div>
        <div class="p-5">
          <div class="text-xs font-bold text-neutral-500">إجمالي المنصرف</div>
          <div class="text-2xl font-extrabold tabular-nums mt-2 text-neutral-900">${esc(formatPiastres(cb.totalOutPiastres))}</div>
        </div>
      </section>

      <!-- ملخص الحركة اليومية -->
      <section class="ledger-strip p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div class="flex flex-wrap items-center gap-2 text-xs">
          <span class="font-bold text-neutral-800">الحركة اليومية ليوم:</span>
          <input id="cb-day-input" type="date" class="ledger-input bg-white py-1.5 text-xs tabular-nums w-36" value="${esc(activeDay)}" />
          <button type="button" id="cb-toggle-day" class="${!showAllDays ? "btn-primary" : "btn-secondary"} text-xs py-1.5 px-3">
            ${!showAllDays ? "عرض هذا اليوم فقط" : "تصفية بهذا اليوم"}
          </button>
          <button type="button" id="cb-show-all" class="${showAllDays ? "btn-primary" : "btn-secondary"} text-xs py-1.5 px-3">
            كل الأيام
          </button>
        </div>
        <div class="flex flex-wrap items-center gap-4 text-xs tabular-nums">
          <span>وارد اليوم: <strong class="text-forest">${esc(formatPiastres(dayIn))}</strong></span>
          <span>منصرف اليوم: <strong class="text-red-800">${esc(formatPiastres(dayOut))}</strong></span>
          <span>صافي اليوم: <strong class="${dayNet < 0 ? "text-red-800" : "text-forest"}">${esc(formatPiastres(dayNet))}</strong></span>
        </div>
      </section>

      <div class="flex items-center gap-2">
        <button type="button" data-cb-filter="" class="${typeFilter === "" ? "btn-primary" : "btn-secondary"} text-xs py-1.5 px-3">الكل (${
    rows.length
  })</button>
        <button type="button" data-cb-filter="in" class="${typeFilter === "in" ? "btn-primary" : "btn-secondary"} text-xs py-1.5 px-3">الوارد فقط</button>
        <button type="button" data-cb-filter="out" class="${typeFilter === "out" ? "btn-primary" : "btn-secondary"} text-xs py-1.5 px-3">المنصرف فقط</button>
      </div>

      ${
        rows.length === 0
          ? emptyState({
              title: "لا توجد حركات خزنة مسجلة حتى الآن",
              description: "سجّل أول حركة وارد أو منصرف أو أتمّ عملية بيع أو شراء نقدية."
            })
          : `
        <div class="ledger-table-wrap">
          <table class="ledger-table">
            <thead>
              <tr>
                <th>التاريخ</th>
                <th>النوع</th>
                <th>المصدر</th>
                <th>التصنيف</th>
                <th>البيان</th>
                <th>المبلغ</th>
                <th>الرصيد بعد الحركة</th>
              </tr>
            </thead>
            <tbody>
              ${rows
                .map(
                  (m) => `
                <tr>
                  <td class="tabular-nums text-neutral-600">${esc(formatDateAr(m.date))}</td>
                  <td><span class="${m.type === "in" ? "badge-accent" : "badge-danger"}">${
                    m.type === "in" ? "وارد" : "منصرف"
                  }</span></td>
                  <td class="text-neutral-700">${esc(cashSourceLabel(m.source))}</td>
                  <td>${esc(m.category)}</td>
                  <td class="text-neutral-700">${esc(m.description || m.referenceNo || "—")}</td>
                  <td class="tabular-nums font-bold ${m.type === "in" ? "text-forest" : "text-red-800"}">${
                    m.type === "in" ? "+" : "-"
                  }${esc(formatPiastres(m.amountPiastres))}</td>
                  <td class="tabular-nums font-extrabold">${esc(
                    formatPiastres(runningById.has(m.id) ? runningById.get(m.id) : m.balanceAfterPiastres)
                  )}</td>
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

  container.querySelector("#cb-add-in")?.addEventListener("click", () => openCashModal("in"));
  container.querySelector("#cb-add-out")?.addEventListener("click", () => openCashModal("out"));
  container.querySelector("#cb-day-input")?.addEventListener("change", (e) => {
    dayFilter = e.target.value;
    showAllDays = false;
    renderCashbox(container);
  });
  container.querySelector("#cb-toggle-day")?.addEventListener("click", () => {
    showAllDays = false;
    renderCashbox(container);
  });
  container.querySelector("#cb-show-all")?.addEventListener("click", () => {
    showAllDays = true;
    renderCashbox(container);
  });
  container.querySelectorAll("[data-cb-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      typeFilter = btn.getAttribute("data-cb-filter");
      renderCashbox(container);
    });
  });
}
