import { icons } from "./icons.js";

export function esc(value) {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function toast(message, type = "success") {
  const root = document.getElementById("toast-root");
  if (!root) return;

  const isErr = type === "error";
  const el = document.createElement("div");
  el.className = `pointer-events-auto border px-4 py-3 text-sm font-medium flex items-start gap-2.5 bg-white ${
    isErr ? "border-red-300 text-red-900" : "border-accent-line text-forest"
  }`;
  el.innerHTML = `
    <span class="${isErr ? "text-red-700" : "text-accent"} mt-0.5">${isErr ? icons.alert("w-4 h-4") : icons.check("w-4 h-4")}</span>
    <span class="flex-1 leading-snug">${esc(message)}</span>
  `;
  root.appendChild(el);

  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transition = "opacity 180ms ease";
    setTimeout(() => el.remove(), 200);
  }, isErr ? 5500 : 3200);
}

let activeModalClose = null;

export function closeModal() {
  const root = document.getElementById("modal-root");
  if (root) root.innerHTML = "";
  if (activeModalClose) {
    window.removeEventListener("keydown", activeModalClose);
    activeModalClose = null;
  }
}

export function openModal({ title, bodyHtml, footerHtml = "", size = "max-w-2xl", onMount = null }) {
  closeModal();
  const root = document.getElementById("modal-root");
  if (!root) return;

  root.innerHTML = `
    <div class="modal-backdrop" data-modal-backdrop>
      <div class="modal-panel ${size}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <div class="flex items-center justify-between px-5 py-3.5 border-b border-surface-line bg-surface-subtle">
          <h3 class="text-base font-bold text-neutral-900">${esc(title)}</h3>
          <button type="button" data-modal-close class="p-1 text-neutral-500 hover:text-neutral-900 cursor-pointer" aria-label="إغلاق">
            ${icons.close("w-5 h-5")}
          </button>
        </div>
        <div class="p-5 overflow-y-auto flex-1" data-modal-body>
          ${bodyHtml}
        </div>
        ${
          footerHtml
            ? `<div class="px-5 py-3.5 border-t border-surface-line bg-surface-subtle flex flex-wrap items-center justify-end gap-2">${footerHtml}</div>`
            : ""
        }
      </div>
    </div>
  `;

  root.querySelectorAll("[data-modal-close]").forEach((btn) => btn.addEventListener("click", closeModal));
  const backdrop = root.querySelector("[data-modal-backdrop]");
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) closeModal();
  });

  activeModalClose = (e) => {
    if (e.key === "Escape") closeModal();
  };
  window.addEventListener("keydown", activeModalClose);

  if (typeof onMount === "function") {
    onMount(root.querySelector(".modal-panel"));
  }
}

export function emptyState({ title, description = "", actionLabel = "", actionId = "" }) {
  return `
    <div class="border border-surface-line bg-surface-subtle py-10 px-6 text-center">
      <p class="text-sm font-bold text-neutral-800">${esc(title)}</p>
      ${description ? `<p class="text-xs text-neutral-500 mt-1.5 max-w-md mx-auto">${esc(description)}</p>` : ""}
      ${
        actionLabel && actionId
          ? `<button type="button" id="${esc(actionId)}" class="btn-primary mt-4 text-sm">${icons.plus("w-4 h-4")}<span>${esc(actionLabel)}</span></button>`
          : ""
      }
    </div>
  `;
}

export function paymentMethodLabel(method) {
  switch (method) {
    case "cash":
      return "نقدي";
    case "credit":
      return "آجل";
    case "partial":
      return "دفع جزئي";
    case "bank":
      return "تحويل بنكي";
    default:
      return method || "—";
  }
}

export function cashSourceLabel(source) {
  switch (source) {
    case "sale":
      return "فاتورة بيع";
    case "purchase":
      return "إيصال شراء";
    case "customer_payment":
      return "تحصيل من عميل";
    case "supplier_payment":
      return "سداد لمورد";
    case "manual_in":
      return "إيداع يدوي";
    case "manual_out":
      return "مصروف / سحب يدوي";
    default:
      return source || "—";
  }
}

export function movementTypeLabel(type) {
  switch (type) {
    case "purchase":
      return "شراء";
    case "sale":
      return "بيع";
    case "adjustment_in":
      return "تسوية إضافة";
    case "adjustment_out":
      return "تسوية خصم";
    default:
      return type || "—";
  }
}

export function printHtml(html) {
  const root = document.getElementById("print-root");
  if (!root) return;
  root.innerHTML = html;
  window.print();
}

export function exportCsv(filename, headers, rows) {
  const escapeCell = (val) => {
    const str = String(val ?? "");
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csvContent =
    "\uFEFF" +
    [headers.map(escapeCell).join(","), ...rows.map((r) => r.map(escapeCell).join(","))].join("\r\n");

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function translateAuthError(err) {
  const code = err?.code || "";
  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "البريد الإلكتروني أو كلمة المرور غير صحيحة.";
    case "auth/email-already-in-use":
      return "هذا البريد الإلكتروني مسجل بالفعل.";
    case "auth/weak-password":
      return "كلمة المرور ضعيفة؛ استخدم 6 أحرف على الأقل.";
    case "auth/invalid-email":
      return "صيغة البريد الإلكتروني غير صحيحة.";
    case "auth/too-many-requests":
      return "تم تجاوز عدد المحاولات المسموح؛ حاول لاحقًا.";
    case "auth/network-request-failed":
      return "تعذر الاتصال بالشبكة. تحقق من الإنترنت.";
    case "permission-denied":
      return "لا تملك صلاحية تنفيذ هذه العملية أو البيانات غير مطابقة للقواعد.";
    default:
      return err?.message || "حدث خطأ غير متوقع.";
  }
}

export function translateDbError(err) {
  if (!err) return "حدث خطأ غير متوقع.";
  if (err.code === "permission-denied") {
    return "تم رفض العملية من قواعد الأمان. تأكد من صلاحية حسابك وقواعد Firestore.";
  }
  if (err.code === "failed-precondition") {
    return "العملية تحتاج فهرس Firestore أو شرطًا غير متوفر.";
  }
  return err.message || "حدث خطأ أثناء حفظ البيانات.";
}
