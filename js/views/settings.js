import { state, isAdmin } from "../store.js";
import {
  saveWarehouse,
  deleteWarehouse,
  saveStoreInfo,
  saveInvoicePrefixes,
  updateOwnDisplayName,
  adminUpdateUser,
  DEFAULT_USER_PERMISSIONS,
  ADMIN_PERMISSIONS
} from "../db.js";
import { icons } from "../icons.js";
import { esc, openModal, closeModal, toast, emptyState, translateDbError } from "../ui.js";

let tab = "warehouses"; // 'warehouses' | 'store' | 'users'

const PERMISSION_LABELS = [
  { key: "canManageItems", label: "إدارة الأصناف والمخزون" },
  { key: "canCreatePurchases", label: "إضافة إيصالات الشراء" },
  { key: "canCreateSales", label: "إصدار فواتير البيع" },
  { key: "canManagePayments", label: "السداد والتحصيل للموردين والعملاء" },
  { key: "canManageCashbox", label: "تسجيل حركات الخزنة" },
  { key: "canViewReports", label: "عرض وتصدير التقارير" },
  { key: "canManageSettings", label: "إدارة المخازن وإعدادات النشاط" }
];

function openPermissionsModal(u) {
  const isTargetAdmin = u.role === "admin";
  const curPerms = isTargetAdmin
    ? { ...ADMIN_PERMISSIONS }
    : { ...DEFAULT_USER_PERMISSIONS, ...(u.permissions || {}) };

  openModal({
    title: `صلاحيات المستخدم: ${u.displayName}`,
    size: "max-w-lg",
    bodyHtml: `
      <form id="perm-form" class="space-y-4">
        <div class="text-xs text-neutral-600" dir="ltr">${esc(u.email)}</div>
        <div>
          <label class="block text-xs font-bold text-neutral-700 mb-1.5">الدور</label>
          <select id="perm-role" class="ledger-select">
            <option value="user" ${u.role !== "admin" ? "selected" : ""}>مستخدم</option>
            <option value="admin" ${u.role === "admin" ? "selected" : ""}>مدير (صلاحيات كاملة)</option>
          </select>
        </div>

        <label class="flex items-center gap-2 text-sm font-bold text-neutral-800 cursor-pointer">
          <input id="perm-active" type="checkbox" class="w-4 h-4 accent-[#1B6B46]" ${u.active ? "checked" : ""} />
          <span>الحساب نشط (مسموح له بالدخول)</span>
        </label>

        <div id="perm-checks" class="border border-surface-line divide-y divide-surface-line">
          ${PERMISSION_LABELS.map(
            (p) => `
            <label class="flex items-center justify-between px-3.5 py-2.5 text-sm cursor-pointer ${
              isTargetAdmin ? "bg-surface-subtle text-neutral-500" : "bg-white hover:bg-surface-subtle"
            }">
              <span>${esc(p.label)}</span>
              <input type="checkbox" data-perm-key="${p.key}" class="w-4 h-4 accent-[#1B6B46]" ${
              curPerms[p.key] ? "checked" : ""
            } ${isTargetAdmin ? "disabled" : ""} />
            </label>
          `
          ).join("")}
        </div>
        <p class="text-[11px] text-neutral-500">عند اختيار دور «مدير» يحصل المستخدم تلقائيًا على جميع الصلاحيات.</p>
      </form>
    `,
    footerHtml: `
      <button type="button" data-modal-close class="btn-secondary text-sm">إلغاء</button>
      <button type="submit" form="perm-form" id="perm-save-btn" class="btn-primary text-sm">حفظ الصلاحيات</button>
    `,
    onMount: (panel) => {
      const roleEl = panel.querySelector("#perm-role");
      const syncDisabled = () => {
        const isAdm = roleEl.value === "admin";
        panel.querySelectorAll("[data-perm-key]").forEach((cb) => {
          cb.disabled = isAdm;
          if (isAdm) cb.checked = true;
        });
      };
      roleEl.addEventListener("change", syncDisabled);

      panel.querySelector("#perm-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const btn = panel.querySelector("#perm-save-btn");
        btn.disabled = true;
        const permissions = {};
        panel.querySelectorAll("[data-perm-key]").forEach((cb) => {
          permissions[cb.getAttribute("data-perm-key")] = cb.checked;
        });
        try {
          await adminUpdateUser(u.id, {
            displayName: u.displayName,
            role: roleEl.value,
            active: panel.querySelector("#perm-active").checked,
            permissions
          });
          toast("تم حفظ صلاحيات المستخدم بنجاح.");
          closeModal();
        } catch (err) {
          toast(translateDbError(err), "error");
          btn.disabled = false;
        }
      });
    }
  });
}

function openWarehouseModal(wh = null) {
  const isEdit = Boolean(wh);
  openModal({
    title: isEdit ? `تعديل المخزن: ${wh.name}` : "إضافة مخزن جديد",
    size: "max-w-lg",
    bodyHtml: `
      <form id="wh-form" class="space-y-4">
        <div>
          <label class="block text-xs font-bold text-neutral-700 mb-1.5">اسم المخزن *</label>
          <input id="wh-name" type="text" required class="ledger-input" value="${esc(wh?.name || "")}" />
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">الموقع / العنوان</label>
            <input id="wh-loc" type="text" class="ledger-input" value="${esc(wh?.location || "")}" />
          </div>
          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">أمين المخزن</label>
            <input id="wh-mgr" type="text" class="ledger-input" value="${esc(wh?.manager || "")}" />
          </div>
        </div>
        <div>
          <label class="block text-xs font-bold text-neutral-700 mb-1.5">رقم الهاتف</label>
          <input id="wh-phone" type="text" class="ledger-input tabular-nums" dir="ltr" value="${esc(wh?.phone || "")}" />
        </div>
        <div>
          <label class="block text-xs font-bold text-neutral-700 mb-1.5">ملاحظات</label>
          <textarea id="wh-notes" rows="2" class="ledger-textarea">${esc(wh?.notes || "")}</textarea>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" data-modal-close class="btn-secondary text-sm">إلغاء</button>
      <button type="submit" form="wh-form" id="wh-save-btn" class="btn-primary text-sm">${
        isEdit ? "حفظ التعديلات" : "إضافة المخزن"
      }</button>
    `,
    onMount: (panel) => {
      panel.querySelector("#wh-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const btn = panel.querySelector("#wh-save-btn");
        btn.disabled = true;
        try {
          await saveWarehouse(wh?.id || null, {
            name: panel.querySelector("#wh-name").value,
            location: panel.querySelector("#wh-loc").value,
            manager: panel.querySelector("#wh-mgr").value,
            phone: panel.querySelector("#wh-phone").value,
            notes: panel.querySelector("#wh-notes").value
          });
          toast(isEdit ? "تم تحديث المخزن بنجاح." : "تم إضافة المخزن بنجاح.");
          closeModal();
        } catch (err) {
          toast(translateDbError(err), "error");
          btn.disabled = false;
        }
      });
    }
  });
}

export function renderSettings(container) {
  const admin = isAdmin();
  let contentHtml = "";

  if (tab === "warehouses") {
    contentHtml = `
      <div class="space-y-4">
        <div class="flex items-center justify-between">
          <h2 class="text-sm font-bold text-neutral-900">قائمة المخازن (${state.warehouses.length})</h2>
          <button type="button" id="set-add-wh" class="btn-primary text-sm">
            ${icons.plus("w-4 h-4")}<span>إضافة مخزن</span>
          </button>
        </div>
        ${
          state.warehouses.length === 0
            ? emptyState({
                title: "لا توجد مخازن مسجلة بعد",
                description: "أضف مخزنك الأول لتتمكن من تسجيل الأصناف والمشتريات والمبيعات.",
                actionLabel: "إضافة مخزن",
                actionId: "set-empty-wh"
              })
            : `
          <div class="ledger-table-wrap">
            <table class="ledger-table">
              <thead>
                <tr>
                  <th>اسم المخزن</th>
                  <th>الموقع</th>
                  <th>أمين المخزن</th>
                  <th>الهاتف</th>
                  <th>إجراءات</th>
                </tr>
              </thead>
              <tbody>
                ${state.warehouses
                  .map(
                    (w) => `
                  <tr>
                    <td class="font-bold text-neutral-900">${esc(w.name)}</td>
                    <td class="text-neutral-600">${esc(w.location || "—")}</td>
                    <td class="text-neutral-600">${esc(w.manager || "—")}</td>
                    <td class="tabular-nums text-neutral-600" dir="ltr">${esc(w.phone || "—")}</td>
                    <td>
                      <div class="flex items-center gap-3 text-xs font-bold">
                        <button type="button" data-edit-wh="${esc(w.id)}" class="text-accent hover:underline cursor-pointer">تعديل</button>
                        ${
                          admin
                            ? `<button type="button" data-del-wh="${esc(w.id)}" class="text-red-700 hover:underline cursor-pointer">حذف</button>`
                            : ""
                        }
                      </div>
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
    `;
  } else if (tab === "store") {
    contentHtml = `
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <form id="store-form" class="ledger-card p-5 space-y-4">
          <h2 class="text-sm font-extrabold text-neutral-900 pb-2 border-b border-surface-line">بيانات النشاط التجاري</h2>
          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">اسم النشاط *</label>
            <input id="st-name" type="text" required class="ledger-input" value="${esc(state.storeInfo.name || "حصاد")}" />
          </div>
          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">رقم الهاتف</label>
            <input id="st-phone" type="text" class="ledger-input tabular-nums" dir="ltr" value="${esc(state.storeInfo.phone || "")}" />
          </div>
          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">العنوان</label>
            <input id="st-addr" type="text" class="ledger-input" value="${esc(state.storeInfo.address || "")}" />
          </div>
          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">ملاحظات تُطبع على الفواتير</label>
            <textarea id="st-notes" rows="2" class="ledger-textarea">${esc(state.storeInfo.notes || "")}</textarea>
          </div>
          <button type="submit" id="st-save" class="btn-primary text-sm">حفظ بيانات النشاط</button>
        </form>

        <form id="prefix-form" class="ledger-card p-5 space-y-4 h-fit">
          <h2 class="text-sm font-extrabold text-neutral-900 pb-2 border-b border-surface-line">بادئات ترقيم الفواتير</h2>
          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">بادئة فواتير البيع</label>
            <input id="px-sales" type="text" required class="ledger-input tabular-nums" dir="ltr" value="${esc(
              state.counters.salesPrefix || "INV-"
            )}" />
          </div>
          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">بادئة إيصالات الشراء</label>
            <input id="px-pur" type="text" required class="ledger-input tabular-nums" dir="ltr" value="${esc(
              state.counters.purchasePrefix || "PUR-"
            )}" />
          </div>
          <p class="text-xs text-neutral-500 tabular-nums">
            آخر تسلسل بيع: ${state.counters.salesInvoiceSeq || 0} | آخر تسلسل شراء: ${state.counters.purchaseReceiptSeq || 0}
          </p>
          <button type="submit" id="px-save" class="btn-primary text-sm">حفظ البادئات</button>
        </form>
      </div>
    `;
  } else {
    contentHtml = `
      <div class="space-y-5">
        <form id="own-profile-form" class="ledger-card p-5 max-w-lg space-y-4">
          <h2 class="text-sm font-extrabold text-neutral-900 pb-2 border-b border-surface-line">حسابك الحالي</h2>
          <div class="text-xs text-neutral-600">
            البريد الإلكتروني: <span class="font-bold text-neutral-900" dir="ltr">${esc(
              state.profile?.email || state.user?.email || "—"
            )}</span>
          </div>
          <div class="text-xs text-neutral-600">
            الصلاحية: <span class="${admin ? "badge-accent" : "badge-neutral"}">${admin ? "مدير" : "مستخدم"}</span>
          </div>
          <div>
            <label class="block text-xs font-bold text-neutral-700 mb-1.5">الاسم المعروض</label>
            <input id="me-name" type="text" required class="ledger-input" value="${esc(state.profile?.displayName || "")}" />
          </div>
          <button type="submit" id="me-save" class="btn-primary text-sm">حفظ الاسم</button>
        </form>

        <div>
          <h2 class="text-sm font-bold text-neutral-900 mb-2">المستخدمون المسجلون</h2>
          ${
            !admin
              ? `<p class="text-xs text-neutral-500 mb-3">تعديل صلاحيات المستخدمين متاح لحساب المدير (admin) فقط.</p>`
              : ""
          }
          ${
            state.users.length === 0
              ? emptyState({ title: "لا يوجد مستخدمون مسجلون في السجل بعد" })
              : `
            <div class="ledger-table-wrap">
              <table class="ledger-table">
                <thead>
                  <tr>
                    <th>الاسم</th>
                    <th>البريد الإلكتروني</th>
                    <th>الصلاحية</th>
                    <th>الحالة</th>
                    ${admin ? "<th>إدارة</th>" : ""}
                  </tr>
                </thead>
                <tbody>
                  ${state.users
                    .map(
                      (u) => `
                    <tr>
                      <td class="font-bold">${esc(u.displayName)}</td>
                      <td class="tabular-nums text-neutral-600" dir="ltr">${esc(u.email)}</td>
                      <td><span class="${u.role === "admin" ? "badge-accent" : "badge-neutral"}">${
                        u.role === "admin" ? "مدير" : "مستخدم"
                      }</span></td>
                      <td><span class="${u.active ? "badge-accent" : "badge-danger"}">${u.active ? "نشط" : "معطل"}</span></td>
                      ${
                        admin
                          ? `
                        <td>
                          <div class="flex flex-wrap items-center gap-2 text-xs font-bold">
                            <button type="button" data-edit-perms="${esc(u.id)}" class="text-accent hover:underline cursor-pointer">
                              تعديل الصلاحيات
                            </button>
                          </div>
                        </td>
                      `
                          : ""
                      }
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
    `;
  }

  container.innerHTML = `
    <div class="space-y-5">
      <div class="pb-4 border-b border-surface-line">
        <h1 class="text-2xl font-extrabold text-neutral-900">الإعدادات</h1>
        <p class="text-xs text-neutral-500 mt-1">إدارة المخازن وبيانات النشاط وترقيم الفواتير والمستخدمين</p>
      </div>

      <div class="flex flex-wrap border-b border-surface-line gap-1">
        <button type="button" data-set-tab="warehouses" class="px-4 py-2.5 text-sm font-bold border-b-2 cursor-pointer ${
          tab === "warehouses" ? "border-accent text-forest" : "border-transparent text-neutral-500 hover:text-neutral-900"
        }">المخازن</button>
        <button type="button" data-set-tab="store" class="px-4 py-2.5 text-sm font-bold border-b-2 cursor-pointer ${
          tab === "store" ? "border-accent text-forest" : "border-transparent text-neutral-500 hover:text-neutral-900"
        }">بيانات النشاط والفواتير</button>
        <button type="button" data-set-tab="users" class="px-4 py-2.5 text-sm font-bold border-b-2 cursor-pointer ${
          tab === "users" ? "border-accent text-forest" : "border-transparent text-neutral-500 hover:text-neutral-900"
        }">المستخدمون والصلاحيات</button>
      </div>

      ${contentHtml}
    </div>
  `;

  container.querySelectorAll("[data-set-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      tab = btn.getAttribute("data-set-tab");
      renderSettings(container);
    });
  });

  if (tab === "warehouses") {
    container.querySelector("#set-add-wh")?.addEventListener("click", () => openWarehouseModal(null));
    container.querySelector("#set-empty-wh")?.addEventListener("click", () => openWarehouseModal(null));
    container.querySelectorAll("[data-edit-wh]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const w = state.warehouses.find((x) => x.id === btn.getAttribute("data-edit-wh"));
        if (w) openWarehouseModal(w);
      });
    });
    container.querySelectorAll("[data-del-wh]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-del-wh");
        if (!confirm("هل أنت متأكد من حذف هذا المخزن؟")) return;
        try {
          await deleteWarehouse(id);
          toast("تم حذف المخزن.");
        } catch (err) {
          toast(translateDbError(err), "error");
        }
      });
    });
  } else if (tab === "store") {
    container.querySelector("#store-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = container.querySelector("#st-save");
      btn.disabled = true;
      try {
        await saveStoreInfo({
          name: container.querySelector("#st-name").value,
          phone: container.querySelector("#st-phone").value,
          address: container.querySelector("#st-addr").value,
          notes: container.querySelector("#st-notes").value
        });
        toast("تم حفظ بيانات النشاط.");
      } catch (err) {
        toast(translateDbError(err), "error");
      } finally {
        btn.disabled = false;
      }
    });

    container.querySelector("#prefix-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = container.querySelector("#px-save");
      btn.disabled = true;
      try {
        await saveInvoicePrefixes({
          salesPrefix: container.querySelector("#px-sales").value,
          purchasePrefix: container.querySelector("#px-pur").value
        });
        toast("تم حفظ بادئات الترقيم.");
      } catch (err) {
        toast(translateDbError(err), "error");
      } finally {
        btn.disabled = false;
      }
    });
  } else {
    container.querySelector("#own-profile-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = container.querySelector("#me-save");
      btn.disabled = true;
      try {
        await updateOwnDisplayName(container.querySelector("#me-name").value);
        toast("تم تحديث الاسم المعروض.");
      } catch (err) {
        toast(translateDbError(err), "error");
      } finally {
        btn.disabled = false;
      }
    });

    container.querySelectorAll("[data-edit-perms]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const u = state.users.find((x) => x.id === btn.getAttribute("data-edit-perms"));
        if (u) openPermissionsModal(u);
      });
    });
  }
}
