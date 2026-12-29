// ============================================================
// أدوات مشتركة لصفحات الجداول (فواتير/مخزون/مرتجعات/معلقة):
// رأس الصفحة، كروت الأرقام، شريط التنقّل، التابات، شيبس الحالة، منيو الصف.
// الشكل والكلاسات في theme-indigo.css — نفس اللغة التصميمية لكل الصفحات.
// ============================================================
import { esc } from "./util.js?b=2026-12-29y";

export const I = {
  plus: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  doc: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6"/></svg>',
  clock: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  check: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>',
  wallet: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 012-2h12a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><path d="M16 12h3"/></svg>',
  tax: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M19 5L5 19"/><circle cx="7.5" cy="7.5" r="2.5"/><circle cx="16.5" cy="16.5" r="2.5"/></svg>',
  box: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8l9-5 9 5-9 5-9-5z"/><path d="M3 8v8l9 5 9-5V8"/></svg>',
  scale: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 4v16M6 8l6-4 6 4"/><path d="M4 20h16"/></svg>',
  alert: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l9.5 17H2.5z"/><path d="M12 9v5M12 17h.01"/></svg>',
  search: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
  cal: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 11h18"/></svg>',
  reset: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 12a9 9 0 1015.5-6.3"/><path d="M21 3v6h-6"/></svg>',
  print: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M6 17h12v4H6z"/></svg>',
  eye: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.6"/></svg>',
  csv: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 3v11"/><path d="M8 11l4 4 4-4"/><path d="M4 20h16"/></svg>',
  copy: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 012-2h8"/></svg>',
  x: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  pencil: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4l10-10-4-4L4 16z"/></svg>',
  trash: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>'
};

// رأس الصفحة: العنوان والوصف يمين، الأزرار شمال
export function head({ crumbs = [], title = "", sub = "", actions = "" }) {
  const cr = crumbs.length
    ? `<div class="crumbs">${crumbs.map((c, i) => (i === crumbs.length - 1 ? `<b>${esc(c)}</b>` : `<span>${esc(c)}</span><span>/</span>`)).join("")}</div>`
    : "";
  return `<div class="pur-head">
    <div class="pur-head-r">${cr}<h1>${esc(title)}</h1>${sub ? `<p class="pur-sub">${esc(sub)}</p>` : ""}</div>
    <div class="pur-head-l">${actions}</div>
  </div>`;
}

export function btnPri(id, label, icon = "", badge = "") {
  return `<button class="pur-btn pri" id="${id}">${icon} ${esc(label)}${badge ? ` <span class="pur-badge">${badge}</span>` : ""}</button>`;
}
export function btnOut(id, label, icon = "") {
  return `<button class="pur-btn out" id="${id}">${icon} ${esc(label)}</button>`;
}

// كارت رقم: خط لون أعلى الكارت + أيقونة ملوّنة + رقم كبير + سطر صغير
export function kpi({ tone = "a", label = "", value = "", sub = "", icon = "" }) {
  return `<div class="pur-kpi ${tone}">
    <div class="kicon">${icon}</div>
    <div class="klabel">${esc(label)}</div>
    <div class="kval">${value}</div>
    <div class="ksub">${esc(sub)}</div>
  </div>`;
}
export function kpiWrap(cards) { return `<div class="pur-kpis">${cards.join("")}</div>`; }

// شريط تنقّل على شكل كبسولة — العنصر النشط مليان
export function nav(items, active) {
  return `<div class="pur-nav">${items.map((it) => `<button class="pur-nav-i ${it.k === active ? "on" : ""}" data-nav="${it.k}">${it.icon || ""} ${esc(it.label)}${it.count != null ? ` <span class="n">${it.count}</span>` : ""}</button>`).join("")}</div>`;
}

// تابات جوه الكارت بخط سفلي للتاب النشط
export function tabs(items, active) {
  return `<div class="pur-tabs">${items.map((it) => `<button class="pur-tab ${it.k === active ? "on" : ""}" data-tab="${it.k}">${esc(it.label)}${it.count != null ? ` <span class="n">${it.count}</span>` : ""}</button>`).join("")}</div>`;
}

// شيبس الحالة: كبسولة بحدود ونقطة لون + الاسم
export function spill(text, tone = "mute") {
  return `<span class="spill ${tone}"><i></i>${esc(text)}</span>`;
}

// فلاتر: بحث + قوائم + تاريخين + زر إعادة ضبط
export function filters({ q = "", qPlaceholder = "ابحث…", selects = [], from = "", to = "", showDates = true, showReset = true }) {
  const sels = selects.map((s) => `<label class="pur-f"><span>${esc(s.label)}</span>
    <select class="pur-sel" id="${s.id}">${s.options.map((o) => `<option value="${esc(o.v)}" ${String(o.v) === String(s.value) ? "selected" : ""}>${esc(o.t)}</option>`).join("")}</select></label>`).join("");
  return `<div class="pur-filters">
    <label class="pur-f q"><span>بحث</span><div class="pur-in">${I.search}<input id="${q && q.id ? q.id : "f-q"}" placeholder="${esc(qPlaceholder)}" value="${esc(q && q.value != null ? q.value : "")}"></div></label>
    ${sels}
    ${showDates ? `<label class="pur-f"><span>من</span><div class="pur-in">${I.cal}<input type="date" id="f-from" value="${esc(from)}"></div></label>
    <label class="pur-f"><span>إلى</span><div class="pur-in">${I.cal}<input type="date" id="f-to" value="${esc(to)}"></div></label>` : ""}
    ${showReset ? `<button class="pur-reset" id="f-reset" title="إعادة ضبط الفلاتر">${I.reset}</button>` : ""}
  </div>`;
}

// زر ثلاث نقط + منيو عائم للصف
export function dots(id, items) {
  return `<div class="pur-menu-wrap">
    <button class="pur-dots" data-menu="${esc(id)}" title="خيارات">⋯</button>
    <div class="pur-menu" data-menu-box="${esc(id)}">
      ${items.map((it) => `<button class="pur-mi ${it.danger ? "danger" : ""}" data-act="${it.act}" data-id="${esc(id)}">${it.icon || ""} ${esc(it.label)}</button>`).join("")}
    </div>
  </div>`;
}

// تشغيل منيو الصف: onAct(act, id)
export function bindMenus(root, onAct) {
  root.querySelectorAll("[data-menu]").forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      const box = root.querySelector(`[data-menu-box="${b.dataset.menu}"]`);
      const open = box && box.classList.contains("on");
      root.querySelectorAll(".pur-menu.on").forEach((m) => { m.classList.remove("on"); m.removeAttribute("style"); });
      if (!box || open) return;
      // المنيو بيتحدد على الشاشة (fixed) عشان ميتقصّش جوه الجدول
      const r = b.getBoundingClientRect();
      box.style.position = "fixed";
      if (r.right > window.innerWidth / 2) {
        box.style.right = Math.max(8, window.innerWidth - r.right) + "px";
        box.style.left = "auto";
      } else {
        box.style.left = Math.max(8, r.left) + "px";
        box.style.right = "auto";
      }
      box.style.top = r.bottom + 6 + "px";
      box.style.bottom = "auto";
      box.classList.add("on");
      const br = box.getBoundingClientRect();
      if (br.bottom > window.innerHeight - 8) {
        box.style.top = "auto";
        box.style.bottom = Math.max(8, window.innerHeight - r.top + 6) + "px";
      }
    };
  });
  root.querySelectorAll("[data-act]").forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      const box = b.closest(".pur-menu");
      if (box) box.classList.remove("on");
      onAct(b.dataset.act, b.dataset.id);
    };
  });
  if (!root.__menuDoc) {
    root.__menuDoc = true;
    document.addEventListener("click", () => {
      root.querySelectorAll(".pur-menu.on").forEach((m) => { m.classList.remove("on"); m.removeAttribute("style"); });
    });
    window.addEventListener("scroll", () => {
      root.querySelectorAll(".pur-menu.on").forEach((m) => { m.classList.remove("on"); m.removeAttribute("style"); });
    }, true);
  }
}

// تصدير أي قائمة كـCSV (بأرقام عربية زي ما هي في الشاشة)
export function exportCsv(filename, headRow, rows) {
  const csv = [headRow, ...rows].map((r) => r.map((c) => '"' + String(c == null ? "" : c).replace(/"/g, '""') + '"').join(",")).join("\r\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename + "-" + new Date().toISOString().slice(0, 10) + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// تذييل الجدول: عدد المعروض + إجمالي
export function foot(shown, total, extra = "") {
  return `<span>عرض ${shown} من ${total}</span><span>${extra}</span>`;
}
