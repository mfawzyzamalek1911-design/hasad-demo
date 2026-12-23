// ============================================================
// نقطة تشغيل البرنامج — النسخة التجريبية
//
// مفيش تسجيل دخول ولا Firebase: البرنامج بيدخل مباشرة بمستخدم
// تجريبي بصلاحية مدير، والبيانات بتتبني أول مرة تلقائيًا.
// ============================================================

import { auth, DEMO_UID } from "./localdb.js";
import { ADMIN_PERMISSIONS } from "./db.js";
import { state, onStoreChange, startSubscriptions, hasPermission } from "./store.js";
import { icons } from "./icons.js";
import { esc, toast, translateDbError } from "./ui.js";
import { ensureSeeded, resetDemoData } from "./seed.js";

import { renderHome } from "./views/home.js";
import { renderPurchases } from "./views/purchases.js";
import { renderStock } from "./views/stock.js";
import { renderSales } from "./views/sales.js";
import { renderSuppliers, renderCustomers } from "./views/parties.js";
import { renderCashbox } from "./views/cashbox.js";
import { renderReports } from "./views/reports.js";
import { renderSettings } from "./views/settings.js";

const NAV_ITEMS = [
  { id: "home", label: "الرئيسية", icon: icons.home },
  { id: "purchases", label: "المشتريات", icon: icons.purchases },
  { id: "stock", label: "المخزون", icon: icons.stock },
  { id: "sales", label: "البيع", icon: icons.sales },
  { id: "suppliers", label: "الموردين", icon: icons.suppliers },
  { id: "customers", label: "العملاء", icon: icons.customers },
  { id: "cashbox", label: "الخزنة", icon: icons.cashbox },
  { id: "reports", label: "التقارير", icon: icons.reports },
  { id: "settings", label: "الإعدادات", icon: icons.settings }
];

const RENDERERS = {
  home: renderHome,
  purchases: renderPurchases,
  stock: renderStock,
  sales: renderSales,
  suppliers: renderSuppliers,
  customers: renderCustomers,
  cashbox: renderCashbox,
  reports: renderReports,
  settings: renderSettings
};

let currentRoute = "home";
let shellMounted = false;
let renderTimer = null;

function routeFromHash() {
  const h = (window.location.hash || "").replace(/^#\/?/, "").trim();
  return RENDERERS[h] ? h : "home";
}

function navigate(route) {
  if (!RENDERERS[route]) route = "home";
  currentRoute = route;
  if (window.location.hash !== `#${route}`) {
    window.location.hash = `#${route}`;
  }
  updateNavActive();
  toggleDrawer(false);
  renderCurrentScreen();
}

function updateNavActive() {
  document.querySelectorAll("[data-sidebar-nav]").forEach((btn) => {
    const id = btn.getAttribute("data-sidebar-nav");
    btn.classList.toggle("active", id === currentRoute);
  });
}

function toggleDrawer(open) {
  document.getElementById("sidebar-panel")?.classList.toggle("open", open);
  document.getElementById("sidebar-overlay")?.classList.toggle("hidden", !open);
}

const ROUTE_PERMISSIONS = {
  purchases: "canCreatePurchases",
  sales: "canCreateSales",
  cashbox: "canManageCashbox",
  reports: "canViewReports"
};

function renderCurrentScreen() {
  const view = document.getElementById("main-view");
  if (!view) return;

  const nameEl = document.getElementById("sidebar-user-name");
  if (nameEl) nameEl.textContent = state.profile?.displayName || "مالك النشاط";
  const storeEl = document.getElementById("sidebar-store-name");
  if (storeEl) storeEl.textContent = state.storeInfo?.name || "حصاد";

  const requiredPerm = ROUTE_PERMISSIONS[currentRoute];
  if (requiredPerm && !hasPermission(requiredPerm)) {
    view.innerHTML = `
      <div class="border border-red-200 bg-red-50 p-6 text-center max-w-lg mx-auto mt-10">
        <h2 class="text-base font-bold text-red-900">ليست لديك صلاحية لفتح هذه الصفحة</h2>
      </div>
    `;
    return;
  }

  const fn = RENDERERS[currentRoute] || renderHome;
  fn(view, navigate);
}

function scheduleRender(slice) {
  if (currentRoute === "purchases" && ["users", "customers", "cashMovements", "cashBox"].includes(slice)) return;
  if (currentRoute === "sales" && ["users", "suppliers", "purchaseReceipts", "cashMovements"].includes(slice)) return;
  if (renderTimer) clearTimeout(renderTimer);
  renderTimer = setTimeout(() => {
    const activeTag = document.activeElement?.tagName;
    if (
      (currentRoute === "purchases" || currentRoute === "sales" || currentRoute === "stock") &&
      (activeTag === "INPUT" || activeTag === "TEXTAREA" || activeTag === "SELECT") &&
      slice !== "ready"
    ) {
      return;
    }
    renderCurrentScreen();
  }, 60);
}

function mountShell() {
  const app = document.getElementById("app");
  if (!app) return;
  shellMounted = true;

  app.innerHTML = `
    <div class="min-h-screen flex bg-white">
      <div id="sidebar-overlay" class="fixed inset-0 bg-black/40 z-30 hidden lg:hidden"></div>

      <aside id="sidebar-panel" class="sidebar-panel shrink-0 flex flex-col border-l border-forest-deep no-print">
        <div class="px-5 py-5 border-b border-white/15 flex items-center justify-between gap-2">
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-9 h-9 border border-white/30 bg-forest-muted flex items-center justify-center font-extrabold text-lg shrink-0">ح</div>
            <div class="min-w-0">
              <div id="sidebar-store-name" class="text-lg font-extrabold leading-tight truncate">${esc(
                state.storeInfo?.name || "حصاد"
              )}</div>
              <div class="text-[11px] text-white/70">المخزون والمبيعات</div>
            </div>
          </div>
          <button type="button" id="sidebar-close-btn" class="lg:hidden p-1 text-white/80 hover:text-white cursor-pointer" aria-label="إغلاق القائمة">
            ${icons.close("w-5 h-5")}
          </button>
        </div>

        <nav class="flex-1 py-3 overflow-y-auto" aria-label="القائمة الرئيسية">
          ${NAV_ITEMS.map(
            (item) => `
            <button type="button" data-sidebar-nav="${item.id}" class="nav-item ${item.id === currentRoute ? "active" : ""}">
              ${item.icon("w-5 h-5")}
              <span>${esc(item.label)}</span>
            </button>
          `
          ).join("")}
        </nav>

        <div class="p-4 border-t border-white/15 space-y-2.5">
          <div class="min-w-0">
            <div id="sidebar-user-name" class="text-sm font-bold text-white truncate">${esc(
              state.profile?.displayName || "مالك النشاط"
            )}</div>
            <div class="text-[11px] text-white/70">مدير النظام</div>
          </div>
        </div>
      </aside>

      <div class="flex-1 min-w-0 flex flex-col bg-white">
        <header class="lg:hidden flex items-center justify-between px-4 py-3 border-b border-surface-line bg-white sticky top-0 z-20 no-print">
          <div class="flex items-center gap-2.5">
            <button type="button" id="sidebar-open-btn" class="p-1.5 border border-surface-line text-forest cursor-pointer" aria-label="فتح القائمة">
              ${icons.menu("w-5 h-5")}
            </button>
            <span class="text-lg font-extrabold text-forest">حصاد</span>
          </div>
          <button type="button" id="mobile-quick-sale" class="btn-primary text-xs py-1.5 px-3">بيع جديد</button>
        </header>

        <main id="main-view" class="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto"></main>
      </div>
    </div>
  `;

  document.querySelectorAll("[data-sidebar-nav]").forEach((btn) => {
    btn.addEventListener("click", () => navigate(btn.getAttribute("data-sidebar-nav")));
  });
  document.getElementById("sidebar-open-btn")?.addEventListener("click", () => toggleDrawer(true));
  document.getElementById("sidebar-close-btn")?.addEventListener("click", () => toggleDrawer(false));
  document.getElementById("sidebar-overlay")?.addEventListener("click", () => toggleDrawer(false));
  document.getElementById("mobile-quick-sale")?.addEventListener("click", () => navigate("sales"));

  renderCurrentScreen();
}

// زر إعادة ضبط البيانات الموجود في شارة النسخة التجريبية
function wireDemoBadge() {
  const btn = document.getElementById("demo-reset");
  if (!btn) return;
  btn.addEventListener("click", async () => {
    const ok = window.confirm(
      "هيتم مسح أي بيانات اتعدلت في النسخة التجريبية وإرجاع البيانات النموذجية من جديد. تكمل؟"
    );
    if (!ok) return;
    btn.disabled = true;
    btn.textContent = "جارٍ الإرجاع…";
    try {
      await resetDemoData();
      toast("تمت إعادة ضبط البيانات التجريبية.");
      currentRoute = routeFromHash();
      renderCurrentScreen();
    } catch (err) {
      console.error(err);
      toast(translateDbError(err), "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "إعادة ضبط البيانات";
    }
  });
}

async function boot() {
  const app = document.getElementById("app");
  if (!app) return;

  wireDemoBadge();

  try {
    await ensureSeeded();
  } catch (err) {
    console.error("Seed error:", err);
    app.innerHTML = `<div class="p-8 text-center text-sm text-red-800">تعذر تجهيز البيانات التجريبية. امسح بيانات الموقع من المتصفح وحاول تاني.</div>`;
    return;
  }

  onStoreChange((slice) => {
    if (shellMounted) scheduleRender(slice);
  });

  window.addEventListener("hashchange", () => {
    if (!shellMounted) return;
    const next = routeFromHash();
    if (next !== currentRoute) {
      currentRoute = next;
      updateNavActive();
      renderCurrentScreen();
    }
  });

  currentRoute = routeFromHash();

  // الاشتراك بيبدأ الأول، وبعده بنثبّت المستخدم التجريبي (لأن بدء الاشتراك بيفرّغ الحالة)
  startSubscriptions(auth.currentUser);
  state.user = auth.currentUser;
  state.profile = {
    id: DEMO_UID,
    displayName: "مالك النشاط",
    email: auth.currentUser.email,
    role: "admin",
    active: true,
    permissions: { ...ADMIN_PERMISSIONS }
  };

  mountShell();
}

boot();
