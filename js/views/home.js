import { state, getWarehouseName } from "../store.js";
import { icons } from "../icons.js";
import { formatPiastres, formatGrams, todayIsoDate, formatDateAr, computeKiloPricePiastres } from "../units.js";
import { esc, emptyState, paymentMethodLabel, cashSourceLabel, movementTypeLabel } from "../ui.js";

export function renderHome(container, navigate) {
  const today = todayIsoDate();
  const todayInvoices = state.salesInvoices.filter((inv) => inv.date === today);
  const todaySalesPiastres = todayInvoices.reduce((acc, inv) => acc + (Number(inv.totalPiastres) || 0), 0);
  const invoiceCount = todayInvoices.length;

  // الأصناف منخفضة المخزون (يُحتسب الصنف منخفضًا إذا كان إجمالي رصيده أقل من أو يساوي حد الطلب الأدنى)
  const lowStockItems = state.items.filter((item) => {
    const stock = Math.trunc(Number(item.stockGrams) || 0);
    const min = Math.trunc(Number(item.minStockGrams) || 0);
    return stock <= min;
  });

  const cashBalance = Math.trunc(Number(state.cashBox.balancePiastres) || 0);
  const recentInvoices = state.salesInvoices.slice(0, 6);

  // دمج آخر الحركات المخزنية والمالية بترتيب زمني عكسي للعرض في الرئيسية
  const getMs = (ts) => (ts && typeof ts.toMillis === "function" ? ts.toMillis() : 0);
  const latestActivities = [
    ...state.stockMovements.slice(0, 8).map((m) => ({
      sortMs: getMs(m.createdAt),
      date: m.date,
      kind: movementTypeLabel(m.type),
      detail: `${m.itemName} — ${getWarehouseName(m.warehouseId)}${m.referenceNo ? ` (${m.referenceNo})` : ""}`,
      value: `${m.direction === "in" ? "+" : ""}${formatGrams(m.weightGramsDelta)}`,
      positive: m.direction === "in"
    })),
    ...state.cashMovements.slice(0, 8).map((c) => ({
      sortMs: getMs(c.createdAt),
      date: c.date,
      kind: cashSourceLabel(c.source),
      detail: c.description || c.category || "حركة خزنة",
      value: `${c.type === "in" ? "+" : "-"}${formatPiastres(c.amountPiastres)}`,
      positive: c.type === "in"
    }))
  ]
    .sort((a, b) => (b.date || "").localeCompare(a.date || "") || b.sortMs - a.sortMs)
    .slice(0, 8);

  const needsSetup = state.warehouses.length === 0 || state.items.length === 0;

  container.innerHTML = `
    <div class="space-y-6">
      <div class="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 pb-4 border-b border-surface-line">
        <div>
          <h1 class="text-2xl font-extrabold text-neutral-900">الرئيسية</h1>
          <p class="text-xs text-neutral-500 mt-1 tabular-nums">تاريخ اليوم: ${esc(formatDateAr(today))}</p>
        </div>
        <div class="flex flex-wrap gap-2">
          <button type="button" data-nav="sales" class="btn-primary text-sm">
            ${icons.sales("w-4 h-4")}
            <span>فاتورة بيع</span>
          </button>
          <button type="button" data-nav="purchases" class="btn-secondary text-sm">
            ${icons.purchases("w-4 h-4")}
            <span>إيصال شراء</span>
          </button>
        </div>
      </div>

      ${
        needsSetup
          ? `
        <div class="border border-accent-line bg-accent-soft p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div class="text-sm text-forest">
            <p class="font-bold">ابدأ بإعداد بياناتك الأساسية</p>
            <p class="text-xs mt-1 text-neutral-700">
              ${
                state.warehouses.length === 0
                  ? "أضف أول مخزن من الإعدادات، ثم أضف الموردين والأصناف لبدء تسجيل المشتريات والمبيعات."
                  : "أضف أول صنف في المخزون لبدء تسجيل فواتير الشراء والبيع."
              }
            </p>
          </div>
          <button type="button" data-nav="${state.warehouses.length === 0 ? "settings" : "stock"}" class="btn-primary text-sm shrink-0">
            ${state.warehouses.length === 0 ? "إضافة مخزن" : "إضافة صنف"}
          </button>
        </div>
      `
          : ""
      }

      <!-- KPI Grid -->
      <section class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 border border-surface-line divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-surface-line bg-white">
        <div class="p-5">
          <div class="flex items-center justify-between text-xs font-bold text-neutral-500">
            <span>مبيعات اليوم</span>
            <span class="text-accent">${icons.sales("w-4 h-4")}</span>
          </div>
          <div class="mt-3 text-2xl font-extrabold text-neutral-900 tabular-nums">${esc(formatPiastres(todaySalesPiastres))}</div>
        </div>

        <div class="p-5">
          <div class="flex items-center justify-between text-xs font-bold text-neutral-500">
            <span>عدد فواتير اليوم</span>
            <span class="text-accent">${icons.reports("w-4 h-4")}</span>
          </div>
          <div class="mt-3 text-2xl font-extrabold text-neutral-900 tabular-nums">${esc(String(invoiceCount))}</div>
        </div>

        <div class="p-5">
          <div class="flex items-center justify-between text-xs font-bold text-neutral-500">
            <span>أصناف منخفضة المخزون</span>
            <span class="${lowStockItems.length > 0 ? "text-red-700" : "text-accent"}">${icons.alert("w-4 h-4")}</span>
          </div>
          <div class="mt-3 text-2xl font-extrabold tabular-nums ${lowStockItems.length > 0 ? "text-red-800" : "text-neutral-900"}">${esc(
    String(lowStockItems.length)
  )}</div>
        </div>

        <div class="p-5">
          <div class="flex items-center justify-between text-xs font-bold text-neutral-500">
            <span>رصيد الخزنة</span>
            <span class="text-accent">${icons.cashbox("w-4 h-4")}</span>
          </div>
          <div class="mt-3 text-2xl font-extrabold tabular-nums ${cashBalance < 0 ? "text-red-800" : "text-forest"}">${esc(
    formatPiastres(cashBalance)
  )}</div>
        </div>
      </section>

      <!-- Quick Actions -->
      <section>
        <h2 class="text-sm font-bold text-neutral-800 mb-3">إجراءات سريعة</h2>
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <button type="button" data-nav="sales" class="ledger-card p-4 text-right hover:border-accent transition-colors cursor-pointer group">
            <span class="inline-flex text-accent mb-2">${icons.sales("w-5 h-5")}</span>
            <div class="text-sm font-bold text-neutral-900 group-hover:text-forest">بيع جديد</div>
            <div class="text-xs text-neutral-500 mt-0.5">إصدار فاتورة بالوزن أو السيريال</div>
          </button>

          <button type="button" data-nav="purchases" class="ledger-card p-4 text-right hover:border-accent transition-colors cursor-pointer group">
            <span class="inline-flex text-accent mb-2">${icons.purchases("w-5 h-5")}</span>
            <div class="text-sm font-bold text-neutral-900 group-hover:text-forest">إيصال شراء</div>
            <div class="text-xs text-neutral-500 mt-0.5">توريد شكاير للمخزن</div>
          </button>

          <button type="button" data-nav="stock" class="ledger-card p-4 text-right hover:border-accent transition-colors cursor-pointer group">
            <span class="inline-flex text-accent mb-2">${icons.stock("w-5 h-5")}</span>
            <div class="text-sm font-bold text-neutral-900 group-hover:text-forest">إدارة المخزون</div>
            <div class="text-xs text-neutral-500 mt-0.5">إضافة صنف ومتابعة الأرصدة</div>
          </button>

          <button type="button" data-nav="cashbox" class="ledger-card p-4 text-right hover:border-accent transition-colors cursor-pointer group">
            <span class="inline-flex text-accent mb-2">${icons.cashbox("w-5 h-5")}</span>
            <div class="text-sm font-bold text-neutral-900 group-hover:text-forest">حركة خزنة</div>
            <div class="text-xs text-neutral-500 mt-0.5">تسجيل وارد أو منصرف</div>
          </button>
        </div>
      </section>

      <!-- Two-column ledger overview -->
      <section class="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div class="xl:col-span-7">
          <div class="flex items-center justify-between mb-2.5">
            <h2 class="text-sm font-bold text-neutral-800">أحدث فواتير البيع</h2>
            <button type="button" data-nav="sales" class="text-xs font-bold text-accent hover:underline cursor-pointer">عرض الكل</button>
          </div>
          ${
            recentInvoices.length === 0
              ? emptyState({
                  title: "لا توجد فواتير بيع مسجلة حتى الآن",
                  description: "ستظهر الفواتير هنا تلقائيًا بعد إصدار أول فاتورة بيع."
                })
              : `
            <div class="ledger-table-wrap">
              <table class="ledger-table">
                <thead>
                  <tr>
                    <th>رقم الفاتورة</th>
                    <th>العميل</th>
                    <th>التاريخ</th>
                    <th>الدفع</th>
                    <th>الإجمالي</th>
                  </tr>
                </thead>
                <tbody>
                  ${recentInvoices
                    .map(
                      (inv) => `
                    <tr>
                      <td class="font-bold tabular-nums">${esc(inv.invoiceNo)}</td>
                      <td>${esc(inv.customerName)}</td>
                      <td class="tabular-nums text-neutral-600">${esc(formatDateAr(inv.date))}</td>
                      <td><span class="${inv.paymentMethod === "cash" ? "badge-accent" : "badge-neutral"}">${esc(
                        paymentMethodLabel(inv.paymentMethod)
                      )}</span></td>
                      <td class="font-bold tabular-nums">${esc(formatPiastres(inv.totalPiastres))}</td>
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

        <div class="xl:col-span-5">
          <div class="flex items-center justify-between mb-2.5">
            <h2 class="text-sm font-bold text-neutral-800">أصناف منخفضة المخزون</h2>
            <button type="button" data-nav="stock" class="text-xs font-bold text-accent hover:underline cursor-pointer">المخزون</button>
          </div>
          ${
            lowStockItems.length === 0
              ? emptyState({
                  title: state.items.length === 0 ? "لا توجد أصناف مسجلة بعد" : "لا توجد نواقص حالية",
                  description:
                    state.items.length === 0
                      ? "أضف الأصناف من صفحة المخزون لمراقبة حد الطلب الأدنى."
                      : "جميع الأصناف فوق الحد الأدنى المحدد لها."
                })
              : `
            <div class="ledger-table-wrap">
              <table class="ledger-table">
                <thead>
                  <tr>
                    <th>الصنف</th>
                    <th>المخزن</th>
                    <th>المتاح</th>
                    <th>سعر الكيلو</th>
                  </tr>
                </thead>
                <tbody>
                  ${lowStockItems
                    .slice(0, 6)
                    .map((item) => {
                      const kilo = computeKiloPricePiastres(item.sackPricePiastres, item.unitWeightGrams);
                      return `
                      <tr>
                        <td>
                          <div class="font-bold text-neutral-900">${esc(item.name)}</div>
                          <div class="text-xs text-neutral-500 tabular-nums">${esc(item.code)}</div>
                        </td>
                        <td class="text-xs text-neutral-600">${esc(getWarehouseName(item.warehouseId))}</td>
                        <td><span class="badge-danger tabular-nums">${esc(formatGrams(item.stockGrams))}</span></td>
                        <td class="tabular-nums font-medium">${esc(formatPiastres(kilo))}</td>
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
      </section>

      <!-- Latest Activity Feed -->
      <section>
        <div class="flex items-center justify-between mb-2.5">
          <h2 class="text-sm font-bold text-neutral-800">آخر الحركات</h2>
          <button type="button" data-nav="cashbox" class="text-xs font-bold text-accent hover:underline cursor-pointer">سجل الخزنة</button>
        </div>
        ${
          latestActivities.length === 0
            ? emptyState({
                title: "لا توجد حركات مسجلة حتى الآن",
                description: "ستظهر هنا أحدث حركات المخزون والخزنة بمجرد تسجيل أي عملية بيع أو شراء أو سداد."
              })
            : `
          <div class="ledger-table-wrap">
            <table class="ledger-table">
              <thead>
                <tr>
                  <th>التاريخ</th>
                  <th>النوع</th>
                  <th>التفاصيل</th>
                  <th>القيمة / الوزن</th>
                </tr>
              </thead>
              <tbody>
                ${latestActivities
                  .map(
                    (act) => `
                  <tr>
                    <td class="tabular-nums text-neutral-600">${esc(formatDateAr(act.date))}</td>
                    <td><span class="${act.positive ? "badge-accent" : "badge-neutral"}">${esc(act.kind)}</span></td>
                    <td class="text-neutral-800">${esc(act.detail)}</td>
                    <td class="tabular-nums font-bold ${act.positive ? "text-forest" : "text-red-800"}">${esc(act.value)}</td>
                  </tr>
                `
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        `
        }
      </section>
    </div>
  `;

  container.querySelectorAll("[data-nav]").forEach((btn) => {
    btn.addEventListener("click", () => navigate(btn.getAttribute("data-nav")));
  });
}
