// ============================================================
// أدوات مساعدة عامة: تنسيق الأرقام والتواريخ، التنبيهات، النوافذ.
// كل المبالغ في النظام بالقرش (عدد صحيح)، وكل الأوزان بالجرام (عدد صحيح).
// ============================================================

// ---------- الأرقام ----------
// 1234567 قرش → "12,345.67"
export function money(piastres) {
  const n = Number(piastres || 0);
  return (n / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
// نفس الشيء لكن مع كلمة الجنيه
export function moneyEGP(piastres) {
  return money(piastres) + " ج.م";
}
// 11500 جرام → "11.50"
export function kg(grams) {
  const n = Number(grams || 0);
  return (n / 1000).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
export function num(n) {
  return Number(n || 0).toLocaleString("en-US");
}

// ---------- تحويل المدخلات ----------
// "1,234.5" → 123450 قرش. بيرجع null لو المدخل مش رقم.
export function parseMoney(str) {
  const clean = String(str ?? "").replace(/[,\s]/g, "");
  if (clean === "" || isNaN(Number(clean))) return null;
  return Math.round(Number(clean) * 100);
}
// "3.5" كجم → 3500 جرام
export function parseKg(str) {
  const clean = String(str ?? "").replace(/[,\s]/g, "");
  if (clean === "" || isNaN(Number(clean))) return null;
  return Math.round(Number(clean) * 1000);
}

// ---------- التواريخ ----------
// تاريخ اليوم بصيغة 2026-12-23 (بتوقيت جهاز المستخدم)
export function todayISO() {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}
// 2026-12-23 → 23/12/2026
export function fmtDate(iso) {
  if (!iso) return "—";
  const [y, m, d] = String(iso).split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}
// وقت التسجيل (Timestamp) → 23/12/2026 2:15 م
export function fmtDateTime(ts) {
  if (!ts) return "—";
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  let h = d.getHours();
  const ampm = h >= 12 ? "م" : "ص";
  h = h % 12 || 12;
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${fmtDate(iso)} ${h}:${mm} ${ampm}`;
}
export function firstOfMonthISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

// ---------- نصوص ----------
// تأمين النص قبل ما نحطه في HTML (مهم جدًا: أي نص جاي من المستخدم لازم يعدي هنا)
export function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
export function initials(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "؟";
  return (parts[0][0] || "") + (parts[1] ? parts[1][0] : "");
}
export function debounce(fn, ms = 250) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

// ---------- تنبيهات ----------
export function toast(message, type = "") {
  const root = document.getElementById("toasts");
  const box = document.createElement("div");
  box.className = "toast " + type;
  box.textContent = message;
  root.appendChild(box);
  setTimeout(() => box.remove(), 3600);
}
export function toastError(err) {
  console.error(err);
  window.__lastErr = (err && (err.code || "") + " " + (err.message || "")) || String(err);
  toast(arabicError(err), "err");
}

// ترجمة أشهر أخطاء التشغيل للعربي
export function arabicError(err) {
  const code = (err && err.code) || "";
  const map = {
    "auth/invalid-email": "البريد الإلكتروني غير صحيح.",
    "auth/user-not-found": "مفيش حساب بالبريد ده.",
    "auth/wrong-password": "كلمة السر غلط.",
    "auth/invalid-credential": "البريد أو كلمة السر غلط.",
    "auth/too-many-requests": "محاولات كثيرة، استنى شوية وجرب تاني.",
    "auth/network-request-failed": "مشكلة في الاتصال بالإنترنت.",
    "auth/email-already-in-use": "البريد ده معمول له حساب قبل كده. سجّل دخول بيه بدل ما تعمل حساب جديد.",
    "auth/weak-password": "كلمة السر ضعيفة — 6 حروف على الأقل.",
    "auth/missing-password": "اكتب كلمة السر.",
    "auth/operation-not-allowed": "تسجيل الدخول بالبريد مش مفعّل في النظام.",
    "permission-denied": "مش مسموح لك تعمل العملية دي. كلّم مدير النظام.",
    "unavailable": "الخدمة مش متاحة حاليًا، جرب تاني.",
    "failed-precondition": "العملية محتاجة بيانات إضافية — شوف رسالة الخطأ في الكونسول."
  };
  return map[code] || (err && err.message) || "حصل خطأ غير متوقع.";
}

// ---------- نوافذ ----------
// فتح نافذة (مودال). بترجع كائن فيه close().

// ---------- لغة الأزرار: أيقونة صغيرة + نص في كل زر ----------
const BTN_ICONS = {
  plus: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  check: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>',
  printer: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M6 17h12v4H6z"/></svg>',
  trash: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
  x: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  refresh: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 12a9 9 0 1015.5-6.3"/><path d="M21 3v6h-6"/></svg>',
  download: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 3v11"/><path d="M8 11l4 4 4-4"/><path d="M4 20h16"/></svg>',
  pencil: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L18 10l-4-4L4 16v4z"/><path d="M14 6l4 4"/></svg>',
  eye: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.6"/></svg>',
  send: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 3L11 14"/><path d="M21 3l-7 18-3-7-7-3z"/></svg>',
  cog: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/></svg>'
};
const BTN_RULES = [
  [/حفظ|تأكيد|تمام|موافق|تنفيذ|اعتماد/, "check"],
  [/إضافة|اضافة|جديد|جديدة|إنشاء|انشاء|استلام|مرتجع/, "plus"],
  [/طباعة|اطبع/, "printer"],
  [/حذف|إزالة|ازالة/, "trash"],
  [/إلغاء|الغاء|إغلاق|اغلاق|رجوع|مسح/, "x"],
  [/تحديث|جدد|تحديث الأرصدة/, "refresh"],
  [/تصدير|تنزيل|CSV/, "download"],
  [/تعديل/, "pencil"],
  [/فتح|عرض|كارت|تفاصيل/, "eye"],
  [/إرسال|ارسال/, "send"],
  [/إعدادات|ضبط/, "cog"]
];
export function decorateButtons(root) {
  const scope = root || document;
  scope.querySelectorAll(".btn,.mini,.chip,.pur-btn,.pur-view").forEach((b) => {
    if (b.dataset.iconDone) return;
    if (b.querySelector("svg")) { b.dataset.iconDone = "1"; return; }
    const label = (b.textContent || "").trim();
    if (!label) return;
    const hit = BTN_RULES.find(([re]) => re.test(label));
    if (hit) b.insertAdjacentHTML("afterbegin", BTN_ICONS[hit[1]]);
    b.dataset.iconDone = "1";
  });
}

export function openModal({ title, body, footer = "", wide = false, size = "", onClose = null }) {
  const root = document.getElementById("modal-root");
  const back = document.createElement("div");
  back.className = "modal-back";
  back.innerHTML = `
    <div class="modal ${wide ? "wide" : ""} ${size}" role="dialog" aria-modal="true">
      <div class="modal-head">
        <h3>${esc(title)}</h3>
        <button class="x" data-close aria-label="إغلاق">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
        </button>
      </div>
      <div class="modal-body">${body}</div>
      ${footer ? `<div class="modal-foot">${footer}</div>` : ""}
    </div>`;
  root.appendChild(back);
  decorateButtons(back);
  const close = () => {
    back.remove();
    if (onClose) onClose();
  };
  back.addEventListener("click", (e) => {
    if (e.target === back || e.target.closest("[data-close]")) close();
  });
  document.addEventListener("keydown", function onEsc(e) {
    if (e.key === "Escape") {
      close();
      document.removeEventListener("keydown", onEsc);
    }
  });
  return { close, root: back, body: back.querySelector(".modal-body"), foot: back.querySelector(".modal-foot") };
}

// نافذة تأكيد بترجع Promise<boolean>
export function confirmBox(message, { title = "تأكيد", okText = "تمام", danger = false } = {}) {
  return new Promise((resolve) => {
    const m = openModal({
      title,
      body: `<p style="font-size:13px;line-height:1.9">${esc(message)}</p>`,
      footer: `<button class="btn" data-close>إلغاء</button>
               <button class="btn ${danger ? "danger" : "primary"}" id="cf-ok">${esc(okText)}</button>`
    });
    m.foot.querySelector("#cf-ok").onclick = () => {
      m.close();
      resolve(true);
    };
    m.root.addEventListener("click", (e) => {
      if (e.target === m.root) resolve(false);
    });
    m.foot.querySelector("[data-close]").onclick = () => resolve(false);
    m.root.querySelector(".modal-head [data-close]").addEventListener("click", () => resolve(false));
  });
}

// حالة فراغ موحّدة
export function emptyState(title, sub = "", action = "") {
  return `<div class="empty"><b>${esc(title)}</b>${sub ? esc(sub) : ""}${action ? `<div style="margin-top:12px">${action}</div>` : ""}</div>`;
}

// رسالة تحميل
export function loading(text = "جاري التحميل…") {
  return `<div class="empty"><b>${esc(text)}</b></div>`;
}

// نافذة سبب الإلغاء — بترجع النص أو null لو المستخدم قفل
export function cancelReasonDialog(title = "إلغاء المستند") {
  return new Promise((resolve) => {
    const m = openModal({
      title,
      body: `
        <p style="font-size:12.5px;line-height:1.9;color:var(--ink-2)">
          المستند مش هيتمسح — هيفضل في السجل ومكتوب عليه ملغي، ومين لغاه وامتى وليه،
          وأثره على المخزون والخزنة والأرصدة هيتعكس. وتقدر ترجعه بعدين.
        </p>
        <div class="field"><label class="lbl">سبب الإلغاء <i>*</i></label>
          <input class="input" id="cx-reason" placeholder="مثلًا: الفاتورة اتسجلت بالغلط"></div>`,
      footer: `<button class="btn" data-close>رجوع</button>
               <button class="btn danger" id="cx-ok">إلغاء المستند</button>`
    });
    let done = false;
    m.foot.querySelector("#cx-ok").onclick = () => {
      const v = m.body.querySelector("#cx-reason").value.trim();
      if (!v) return toast("اكتب سبب الإلغاء.", "err");
      done = true;
      m.close();
      resolve(v);
    };
    m.root.addEventListener("click", (e) => {
      if (e.target === m.root && !done) resolve(null);
    });
    m.foot.querySelector("[data-close]").onclick = () => resolve(null);
  });
}

// نافذة مراجعة قبل الحفظ: بتعرض الملخص وتطلب تأكيد صريح
export function confirmSummary({ title, intro = "", rows = [], note = "", okText = "تأكيد وحفظ" }) {
  return new Promise((resolve) => {
    const m = openModal({
      title,
      body: `
        ${intro ? `<p style="font-size:12.5px;line-height:1.9;color:var(--ink-2)">${esc(intro)}</p>` : ""}
        <div style="border:1px solid var(--line);border-radius:9px;overflow:hidden">
          ${rows.map((r, i) => `<div class="kv" style="padding:9px 12px;${i % 2 ? "background:var(--surface-2);" : ""}">
            <span style="color:var(--ink-3)">${esc(r.k)}</span><b style="font-variant-numeric:tabular-nums">${esc(r.v)}</b>
          </div>`).join("")}
        </div>
        ${note ? `<p style="font-size:11.5px;color:var(--ink-3);line-height:1.9">${esc(note)}</p>` : ""}`,
      footer: `<button class="btn" id="cs-back">رجوع للتعديل</button>
               <button class="btn primary" id="cs-ok">${esc(okText)}</button>`
    });
    m.foot.querySelector("#cs-ok").onclick = () => { m.close(); resolve(true); };
    m.foot.querySelector("#cs-back").onclick = () => { m.close(); resolve(false); };
    m.root.addEventListener("click", (e) => { if (e.target === m.root) resolve(false); });
  });
}
