// ============================================================
// نقطة البداية: تسجيل الدخول، القائمة الجانبية، والتنقل بين الصفحات.
// ============================================================

import {
  db, COL, auth, signInWithEmailAndPassword, signOut, onAuthStateChanged,
  setPersistence, browserLocalPersistence, doc, getDoc, setDoc, updateDoc, serverTimestamp,
  createUserWithEmailAndPassword
} from "./db.js?b=2026-12-30a";
import { toast, toastError, esc, initials, decorateButtons } from "./util.js?b=2026-12-30a";
import { canSeePage, roleLabel, permsAll, ensureDefaultRoles, can } from "./db.js?b=2026-12-30a";

import * as home from "./pages/home.js?b=2026-12-30a";
import * as purchases from "./pages/purchases.js?b=2026-12-30a";
import * as stock from "./pages/stock.js?b=2026-12-30a";
import * as sales from "./pages/sales.js?b=2026-12-30a";
import * as returns from "./pages/returns.js?b=2026-12-30a";
import * as pending from "./pages/pending.js?b=2026-12-30a";
import * as partners from "./pages/partners.js?b=2026-12-30a";
import * as cash from "./pages/cash.js?b=2026-12-30a";
import * as reports from "./pages/reports.js?b=2026-12-30a";
import * as settings from "./pages/settings.js?b=2026-12-30a";
import * as users from "./pages/users.js?b=2026-12-30a";
import * as roles from "./pages/roles.js?b=2026-12-30a";

// كل صفحة في النظام: الاسم اللي في القائمة → العنوان + دالة الرسم
const PAGES = {
  home: { title: "الرئيسية", doc: "الرئيسية — نظرة سريعة", render: home.render },
  purchases: { title: "المشتريات", doc: "المشتريات — استلام فواتير", render: purchases.render },
  stock: { title: "المخزون", doc: "المخزون — أرصدة الأصناف", render: stock.render },
  sales: { title: "البيع", doc: "البيع — فواتير العملاء", render: sales.render },
  returns: { title: "المرتجعات", doc: "البيع — المرتجعات", render: returns.render },
  pending: { title: "الفواتير المعلقة", doc: "البيع — الفواتير المعلقة", render: pending.render },
  suppliers: { title: "الموردين الموجودين", doc: "الموردين — الأرصدة وكشوف الحساب", render: (el, ctx) => partners.render(el, ctx, "suppliers") },
  "supplier-new": { title: "إضافة مورد جديد", doc: "الموردين — إضافة مورد جديد", render: (el, ctx) => partners.render(el, ctx, "suppliers", { openForm: true }) },
  customers: { title: "العملاء", doc: "العملاء — الأرصدة وكشوف الحساب", render: (el, ctx) => partners.render(el, ctx, "customers") },
  cash: { title: "الخزنة", doc: "الخزنة — الوارد والمنصرف", render: cash.render },
  reports: { title: "التقارير", doc: "التقارير — مبيعات ومشتريات ومخزون", render: reports.render },
  users: { title: "المستخدمين", doc: "الإدارة — المستخدمين والصلاحيات", render: users.render },
  roles: { title: "الأدوار", doc: "الإدارة — الأدوار والصلاحيات", render: roles.render },
  settings: { title: "الإعدادات", doc: "الإعدادات — بيانات المحل والنسخ الاحتياطية", render: settings.render }
};

// حالة التطبيق
const state = {
  profile: null,
  currentPage: "home",
  cleanup: null // دالة تنظيف الصفحة الحالية (بإلغاء اشتراكات onSnapshot)
};

const $ = (sel) => document.querySelector(sel);

// ============================================================
// تسجيل الدخول
// ============================================================
function showLoginMessage(text, ok = false) {
  const box = $("#login-msg");
  if (!text) {
    box.classList.add("hidden");
    return;
  }
  box.textContent = text;
  box.classList.toggle("ok", ok);
  box.classList.remove("hidden");
}

$("#login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = $("#login-email").value.trim();
  const pass = $("#login-pass").value;
  const btn = $("#login-btn");
  showLoginMessage("");
  btn.disabled = true;
  btn.textContent = "جاري الدخول…";
  try {
    await setPersistence(auth, browserLocalPersistence); // يفضل مسجل دخول لو قفل المتصفح
    await signInWithEmailAndPassword(auth, email, pass);
  } catch (err) {
    const { arabicError } = await import("./util.js");
    showLoginMessage(arabicError(err));
  } finally {
    btn.disabled = false;
    btn.textContent = "دخول";
  }
});

// ---------- التبديل بين الدخول وإنشاء الحساب ----------
$("#to-signup").addEventListener("click", () => {
  $("#signup-form").classList.remove("hidden");
  $("#login-form").classList.add("hidden");
  $("#signup-link").classList.add("hidden");
  showLoginMessage("");
  $("#su-email").focus();
});
$("#to-login").addEventListener("click", () => {
  $("#signup-form").classList.add("hidden");
  $("#login-form").classList.remove("hidden");
  $("#signup-link").classList.remove("hidden");
  showSignupMessage("");
});

function showSignupMessage(text, ok = false) {
  const box = $("#signup-msg");
  if (!text) { box.classList.add("hidden"); return; }
  box.textContent = text;
  box.classList.toggle("ok", ok);
  box.classList.remove("hidden");
}

// إنشاء حساب المدير (أول مرة)
$("#signup-fields").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = $("#su-email").value.trim();
  const pass = $("#su-pass").value;
  const pass2 = $("#su-pass2").value;
  const btn = $("#su-btn");
  showSignupMessage("");
  if (!email) return showSignupMessage("اكتب البريد الإلكتروني.");
  if (pass.length < 6) return showSignupMessage("كلمة السر لازم تكون 6 حروف أو أرقام على الأقل.");
  if (pass !== pass2) return showSignupMessage("كلمة السر والتأكيد مش زي بعض.");
  btn.disabled = true;
  btn.textContent = "جاري إنشاء الحساب…";
  try {
    await setPersistence(auth, browserLocalPersistence);
    await createUserWithEmailAndPassword(auth, email, pass);
    // onAuthStateChanged هيكمل الشغل: بيشوف الإيميل ده صاحب المشروع ولا لأ
  } catch (err) {
    const { arabicError } = await import("./util.js");
    showSignupMessage(arabicError(err));
  } finally {
    btn.disabled = false;
    btn.textContent = "إنشاء الحساب والدخول";
  }
});

$("#logout-btn").addEventListener("click", async () => {
  await signOut(auth);
  location.hash = "";
});

// ============================================================
// الوضع الليلي: زر في الشريط العلوي + حفظ الاختيار
// (الاختيار الأول بيتحدد من إعداد الجهاز في index.html)
// ============================================================
const THEME_KEY = "hasad-theme";
const SUN = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4"/></svg>';
const MOON = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A8.5 8.5 0 1111.2 3a6.5 6.5 0 009.8 9.8z"/></svg>';

function applyThemeIcon() {
  const btn = document.getElementById("theme-btn");
  if (!btn) return;
  const dark = document.documentElement.getAttribute("data-theme") === "dark";
  btn.innerHTML = dark ? SUN : MOON;
  const label = dark ? "الوضع النهاري" : "الوضع الليلي";
  btn.setAttribute("aria-label", label);
  btn.setAttribute("title", label);
}

const themeBtn = document.getElementById("theme-btn");
if (themeBtn) {
  themeBtn.addEventListener("click", () => {
    const dark = document.documentElement.getAttribute("data-theme") === "dark";
    const next = dark ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* التخزين مش متاح */ }
    applyThemeIcon();
  });
}
applyThemeIcon();

// ============================================================
// مراقبة حالة الدخول
// ============================================================
onAuthStateChanged(auth, async (user) => {
  // ---------- تشغيل مباشر: من غير تسجيل دخول ----------
  if (user) {
    state.profile = { uid: user.uid, name: "المدير", email: "", role: "admin", active: true };
    $("#login-screen").classList.add("hidden");
    $("#app-screen").classList.remove("hidden");
    const lo = document.getElementById("logout-btn");
    if (lo) lo.style.display = "none";
    paintUser();
    navigate(location.hash.replace("#/", "") || "home");
    return;
  }

  if (!user) {
    // مفيش حد مسجل → شاشة الدخول
    stopPage();
    state.profile = null;
    $("#app-screen").classList.add("hidden");
    $("#login-screen").classList.remove("hidden");
    $("#login-pass").value = "";
    // نرجّع شاشة الدخول لشكلها الطبيعي (لو كان فاتح فورم إنشاء الحساب)
    const sf = document.getElementById("signup-form");
    if (sf) {
      sf.classList.add("hidden");
      document.getElementById("login-form").classList.remove("hidden");
      document.getElementById("signup-link").classList.remove("hidden");
      document.getElementById("signup-msg").classList.add("hidden");
    }
    return;
  }

  // مين ده؟ (1) مستند في users  (2) أو مالك المشروع من config/owner
  const who = await resolveProfile(user);
  if (!who.profile) {
    $("#app-screen").classList.add("hidden");
    $("#login-screen").classList.remove("hidden");
    showLoginMessage(
      who.error === "stopped"
        ? "حسابك موقوف. كلّم مدير النظام."
        : "الحساب ده مش مدير النظام. الإيميل ده مش إيميل صاحب المشروع، أو لسه متضافش كمستخدم في النظام."
    );
    await signOut(auth);
    return;
  }
  const profile = who.profile;

  // تمام — نفتح التطبيق
  state.profile = profile;
  $("#login-screen").classList.add("hidden");
  $("#app-screen").classList.remove("hidden");
  paintUser();
  ensureDefaultRoles(profile);
  navigate(location.hash.replace("#/", "") || "home");
});

// بتحدد مين المستخدم ده: مستند users أو مالك المشروع (config/owner)
async function resolveProfile(user) {
  try {
    const snap = await getDoc(doc(db, COL.users, user.uid));
    if (snap.exists()) {
      const p = { id: snap.id, ...snap.data() };
      if (p.active === false) return { error: "stopped" };
      // آخر دخول (مش بيوقف الدخول لو القواعد منعته)
      updateDoc(doc(db, COL.users, user.uid), { lastLoginAt: serverTimestamp() }).catch(() => {});
      return { profile: { ...p, email: p.email || user.email } };
    }
  } catch (err) {
    if (err.code !== "permission-denied") throw err;
  }
  // (2) دعوة بالبريد: المدير ضاف البريد ده من صفحة المستخدمين
  try {
    const email = (user.email || "").toLowerCase();
    if (email) {
      const inv = await getDoc(doc(db, COL.invites, email));
      if (inv.exists()) {
        const d = inv.data();
        if (d.active === false) return { error: "stopped" };
        // أول دخول: بنفتح له مستند users بصلاحيات الدور اللي اتعيّن له
        let perms = d.perms;
        let roleName = d.roleName || "";
        if ((!perms || !Object.keys(perms).length) && d.roleId) {
          try {
            const rs = await getDoc(doc(db, COL.roles, d.roleId));
            if (rs.exists()) { perms = rs.data().perms || {}; roleName = rs.data().name || roleName; }
          } catch (e) { /* القواعد ممكن تمنع — بنكمل بالمتاح */ }
        }
        const profile = {
          name: d.name || (user.displayName || user.email || "مستخدم"),
          email: user.email,
          roleId: d.roleId || "",
          roleName,
          perms: perms || {},
          role: (perms && perms["users.edit"]) ? "admin" : "user",
          active: true
        };
        try {
          await setDoc(doc(db, COL.users, user.uid), {
            ...profile,
            joinedAt: serverTimestamp(),
            lastLoginAt: serverTimestamp()
          }, { merge: true });
        } catch (e) {
          if (e.code !== "permission-denied") throw e;
        }
        return { profile: { id: user.uid, ...profile } };
      }
    }
  } catch (err) {
    if (err.code !== "permission-denied") throw err;
  }
  // (3) مالك المشروع من config/owner — وبنفتح له مستند users لو مش موجود
  try {
    const owner = await getDoc(doc(db, "config", "owner"));
    if (owner.exists() && (owner.data().email || "").toLowerCase() === (user.email || "").toLowerCase()) {
      const profile = {
        id: user.uid,
        name: owner.data().name || "المدير",
        email: user.email,
        role: "admin",
        roleName: "مدير",
        perms: permsAll(),
        active: true
      };
      try {
        await setDoc(doc(db, COL.users, user.uid), {
          name: profile.name, email: profile.email, role: "admin",
          roleName: "مدير", perms: permsAll(), active: true,
          joinedAt: serverTimestamp()
        }, { merge: true });
      } catch (e) {
        if (e.code !== "permission-denied") throw e;
      }
      return { profile };
    }
  } catch (err) {
    if (err.code !== "permission-denied") throw err;
  }
  return { error: "unknown" };
}

function paintUser() {
  const p = state.profile;
  const roleText = roleLabel(p);
  $("#sb-name").textContent = p.name || "مستخدم";
  $("#sb-role").textContent = roleText;
  $("#sb-avatar").textContent = initials(p.name || "م");
  $("#sb-user-label").textContent = (p.name || "") + " — " + roleText;
  // القائمة الجانبية بتظهر بس الصفحات اللي صلاحية المستخدم بتسمح بيها
  document.querySelectorAll(".nav-item").forEach((b) => {
    b.style.display = canSeePage(p, b.dataset.page) ? "" : "none";
  });
}

// ============================================================
// التنقل
// ============================================================
document.querySelectorAll(".nav-item").forEach((btn) => {
  btn.addEventListener("click", () => {
    navigate(btn.dataset.page);
    document.body.classList.remove("nav-open");
  });
});

$("#burger").addEventListener("click", () => document.body.classList.toggle("nav-open"));

window.addEventListener("hashchange", () => {
  const page = location.hash.replace("#/", "") || "home";
  if (page !== state.currentPage) navigate(page, true);
});

function stopPage() {
  if (typeof state.cleanup === "function") {
    try { state.cleanup(); } catch (e) { console.error(e); }
  }
  state.cleanup = null;
}

export async function navigate(page, fromHash = false) {
  if (!state.profile) return;
  // الصلاحية بتتحقق قبل الرسم: الصفحة اللي مش من صلاحيته بترجّعه للرئيسية
  if (PAGES[page] && !canSeePage(state.profile, page)) {
    toast("الصفحة دي مش من صلاحيتك.", "err");
    page = "home";
    if (fromHash) location.hash = "#/home";
  }
  const def = PAGES[page] || PAGES.home;
  state.currentPage = page;
  if (!fromHash) location.hash = "#/" + page;

  // القائمة الجانبية
  document.querySelectorAll(".nav-item").forEach((b) => {
    b.classList.toggle("active", b.dataset.page === page);
  });
  $("#tb-doc").textContent = def.doc;

  // رسم الصفحة
  stopPage();
  const container = $("#page");
  container.innerHTML = "";
  const ctx = {
    // بنضيف uid للبروفايل عشان الدوال اللي بتكتب createdBy تستخدمه
    profile: { ...state.profile, uid: auth.currentUser.uid },
    uid: auth.currentUser.uid,
    navigate,
    refresh: () => navigate(page, true)
  };
  try {
    const cleanup = await def.render(container, ctx);
    decorateButtons(container);
    if (typeof cleanup === "function") state.cleanup = cleanup;
  } catch (err) {
    console.error(err);
    container.innerHTML = `<div class="card"><div class="empty"><b>حصل خطأ في تحميل الصفحة</b>${esc(err.message || "")}</div></div>`;
  }
}

// ============================================================
// حالة الاتصال في شريط الحالة
// ============================================================
function paintConnection() {
  const on = navigator.onLine;
  $("#conn-dot").classList.toggle("off", !on);
  $("#conn-text").textContent = on ? "متصل" : "مفيش اتصال";
  const bar = document.getElementById("offline-bar");
  if (bar) bar.classList.toggle("hidden", on);
}
window.addEventListener("online", paintConnection);
window.addEventListener("offline", paintConnection);
paintConnection();

// أي خطأ غير متوقع في أي صفحة يظهر كتنبيه بدل ما يضيع
window.addEventListener("unhandledrejection", (e) => {
  console.error(e.reason);
  toast((e.reason && e.reason.message) || "حصل خطأ غير متوقع", "err");
});


/* ---------- صيغة التاريخ يوم/شهر/سنة في كل الشاشات ---------- */
const CAL_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 11h18"/></svg>';
const toArDate = (iso) => {
  const p = String(iso || "").split("-");
  return p.length === 3 && p[0].length === 4 ? `${p[2]}/${p[1]}/${p[0]}` : "";
};
const nativeValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
function decorateDate(inp) {
  if (inp.dataset.arDate) return;
  inp.dataset.arDate = "1";
  const wrap = document.createElement("span");
  wrap.className = "ar-date";
  inp.parentNode.insertBefore(wrap, inp);
  wrap.appendChild(inp);
  const txt = document.createElement("span");
  txt.className = "ar-date-txt";
  const ico = document.createElement("span");
  ico.className = "ar-date-ico";
  ico.innerHTML = CAL_SVG;
  wrap.appendChild(txt);
  wrap.appendChild(ico);
  const sync = () => {
    const v = nativeValue.get.call(inp);
    txt.textContent = v ? toArDate(v) : "يوم/شهر/سنة";
    txt.classList.toggle("ph", !v);
  };
  ["input", "change", "blur", "focus", "click"].forEach((e) => inp.addEventListener(e, sync));
  Object.defineProperty(inp, "value", {
    configurable: true,
    get() { return nativeValue.get.call(this); },
    set(v) { nativeValue.set.call(this, v); sync(); },
  });
  sync();
}
function decorateDates() {
  document.querySelectorAll('input[type="date"]:not([data-ar-date])').forEach(decorateDate);
}
let dateQ = false;
new MutationObserver(() => {
  if (dateQ) return;
  dateQ = true;
  requestAnimationFrame(() => { dateQ = false; decorateDates(); });
}).observe(document.body, { childList: true, subtree: true });
decorateDates();
