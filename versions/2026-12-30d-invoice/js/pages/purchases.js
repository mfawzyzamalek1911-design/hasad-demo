// ============================================================
// المشتريات — استلام فواتير من الموردين.
// كل فاتورة بتتسجل في transaction واحدة:
//   المخزون بيزيد + رصيد المورد بيزيد + الخزنة بتقل لو فيه دفعة + السيريالات بتتسجل.
// ============================================================

import {
  db, COL, collection, doc, getDoc, onSnapshot, getDocs, query, where, orderBy,
  receivePurchase, kiloPrice, cancelPurchase,
  itemUnits, itemUnit, itemDefaultUnit, qtyInUnit, unitPriceOf, sackPriceOf,
  parkInvoice, deleteParkedInvoice, getVatRate, lineVat
} from "../db.js?b=2026-12-30d";
import {
  openModal, toast, toastError, esc, money, kg, num, parseMoney, parseKg,
  emptyState, todayISO, fmtDate, fmtDateTime, cancelReasonDialog, confirmSummary, confirmBox
} from "../util.js?b=2026-12-30d";
import { partnerForm } from "../forms.js?b=2026-12-30d";
import { printDialog } from "../print.js?b=2026-12-30d";
import { nav, dots, bindMenus, I } from "../listui.js?b=2026-12-30d";

const PAY_LABEL = { credit: "آجل", cash: "نقدي", partial: "دفعة" };

export async function render(el, ctx) {
  // بيانات مساعدة
  let draftTries = 0;
  let vatRate = 0; // نسبة ضريبة القيمة المضافة من الإعدادات
  const store = { purchases: [], items: [], suppliers: [], warehouses: [], lines: [], draftId: null };
  const unsubs = [];
  let view = "list"; // list أو new
  let showCancelled = false;

  el.innerHTML = `<div id="purch-root"></div>`;
  const root = el.querySelector("#purch-root");

  // ----- اشتراكات مباشرة -----
  unsubs.push(onSnapshot(query(collection(db, COL.purchases), orderBy("createdAt", "desc")), (snap) => {
    store.purchases = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    if (view === "list") paintList();
  }));
  unsubs.push(onSnapshot(collection(db, COL.items), (snap) => {
    store.items = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.name.localeCompare(b.name, "ar"));
    if (view === "new") paintForm();
  }));
  unsubs.push(onSnapshot(collection(db, COL.suppliers), (snap) => {
    store.suppliers = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.name.localeCompare(b.name, "ar"));
    if (view === "new") paintForm();
  }));
  unsubs.push(onSnapshot(collection(db, COL.warehouses), (snap) => {
    store.warehouses = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.name.localeCompare(b.name, "ar"));
    if (view === "new") paintForm();
  }));

  // ============================ قائمة الفواتير ============================
  const flt = { q: "", status: "all", type: "all", from: "", to: "" };
  const sortState = { key: "date", dir: "desc" };
  const selected = new Set();

  const ICON = {
    plus: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    list: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>',
    doc: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6"/></svg>',
    clock: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    check: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>',
    wallet: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 012-2h12a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><path d="M16 12h3"/></svg>',
    tax: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M19 5L5 19"/><circle cx="7.5" cy="7.5" r="2.5"/><circle cx="16.5" cy="16.5" r="2.5"/></svg>',
    search: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
    cal: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 11h18"/></svg>',
    reset: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 12a9 9 0 1015.5-6.3"/><path d="M21 3v6h-6"/></svg>',
    print: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M6 17h12v4H6z"/></svg>',
    eye: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.6"/></svg>',
    csv: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 3v11"/><path d="M8 11l4 4 4-4"/><path d="M4 20h16"/></svg>',
    copy: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 012-2h8"/></svg>'
  };

  function stats() {
    const act = store.purchases.filter((p) => p.status !== "cancelled");
    const cancelled = store.purchases.length - act.length;
    const paid = act.filter((p) => p.netPiastres - p.paidPiastres <= 0).length;
    const dueList = act.filter((p) => p.netPiastres - p.paidPiastres > 0);
    return {
      total: act.length,
      cancelled,
      paid,
      due: dueList.length,
      dueSum: dueList.reduce((a, p) => a + (p.netPiastres - p.paidPiastres), 0),
      vat: act.reduce((a, p) => a + (p.vatPiastres || 0), 0)
    };
  }

  function filtered() {
    const q = flt.q.trim().toLowerCase();
    let out = store.purchases.filter((p) => {
      const rem = p.netPiastres - p.paidPiastres;
      const isCan = p.status === "cancelled";
      if (!showCancelled && isCan && flt.status !== "cancelled") return false;
      if (flt.status === "cancelled" && !isCan) return false;
      if (flt.status === "active" && isCan) return false;
      if (flt.status === "paid" && (isCan || rem > 0)) return false;
      if (flt.status === "due" && (isCan || rem <= 0)) return false;
      if (flt.type !== "all" && (p.paymentType || "credit") !== flt.type) return false;
      if (flt.from && String(p.date || "") < flt.from) return false;
      if (flt.to && String(p.date || "") > flt.to) return false;
      if (q) {
        const hay = [p.invoiceNo, p.supplierName, p.warehouseName, p.createdByName, p.note].join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const dir = sortState.dir === "asc" ? 1 : -1;
    out = out.slice().sort((a, b) => {
      let r = 0;
      if (sortState.key === "supplier") r = String(a.supplierName || "").localeCompare(String(b.supplierName || ""), "ar");
      else if (sortState.key === "net") r = (a.netPiastres || 0) - (b.netPiastres || 0);
      else if (sortState.key === "due") r = (a.netPiastres - a.paidPiastres) - (b.netPiastres - b.paidPiastres);
      else r = String(a.date || "").localeCompare(String(b.date || "")) || String(a.invoiceNo || "").localeCompare(String(b.invoiceNo || ""));
      return r * dir;
    });
    return out;
  }

  function statusOf(p) {
    if (p.status === "cancelled") return { cls: "bad", txt: "ملغي" };
    const rem = p.netPiastres - p.paidPiastres;
    if (rem <= 0) return { cls: "ok", txt: "مدفوعة" };
    if (p.paidPiastres > 0) return { cls: "warn", txt: "سداد جزئي" };
    return { cls: "mute", txt: "آجل" };
  }

  function kpi(cls, label, value, sub, icon) {
    return `<div class="pur-kpi ${cls}">
      <div class="kicon">${icon}</div>
      <div class="klabel">${label}</div>
      <div class="kval">${value}</div>
      <div class="ksub">${sub}</div>
    </div>`;
  }

  function paintList() {
    view = "list";
    const st = stats();
    root.innerHTML = `
      <div class="pur-head">
        <div class="pur-head-r">
          <div class="crumbs"><span>المشتريات</span><span>/</span><b>فواتير الاستلام</b></div>
          <h1>فواتير المشتريات</h1>
          <p class="pur-sub">كل فاتورة بتزيد المخزون ورصيد المورد، وبتتخصم من الخزنة لو فيه دفعة.</p>
        </div>
        <div class="pur-head-l">
          <button class="pur-btn pri" id="new-purchase">
            ${ICON.plus} استلام مشتريات
            ${st.due ? `<span class="pur-badge">${num(st.due)}</span>` : ""}
          </button>
          <button class="pur-btn out" id="chip-cancelled">
            ${ICON.list} ${showCancelled ? "إخفاء الملغى" : "عرض الملغى"}
          </button>
        </div>
      </div>

      <div class="pur-kpis">
        ${kpi("a", "إجمالي الفواتير", num(st.total), `${num(st.total)} فاتورة · ${num(st.cancelled)} ملغاة`, ICON.doc)}
        ${kpi("b", "عليها متبقي", num(st.due), "فاتورة محتاجة سداد", ICON.clock)}
        ${kpi("c", "مدفوعة", num(st.paid), "فاتورة مسددة بالكامل", ICON.check)}
        ${kpi("d", "إجمالي المتبقي", money(st.dueSum), "ج.م مستحقة للموردين", ICON.wallet)}
        ${kpi("e", "ضريبة القيمة المضافة", money(st.vat), "ج.م مسجلة على الفواتير", ICON.tax)}
      </div>

      <div id="pur-nav">${nav([
        { k: "all", label: "كل الفواتير", count: num(st.total) },
        { k: "active", label: "النشطة" },
        { k: "paid", label: "مدفوعة", count: num(st.paid) },
        { k: "due", label: "عليها متبقي", count: num(st.due) },
        { k: "cancelled", label: "ملغاة", count: num(st.cancelled) }
      ], flt.status)}</div>

      <div class="pur-filters">
        <label class="pur-f q"><span>بحث</span>
          <div class="pur-in">${ICON.search}<input id="f-q" placeholder="رقم الفاتورة، المورد، المخزن…" value="${esc(flt.q)}"></div>
        </label>
        <label class="pur-f"><span>الحالة</span>
          <select class="pur-sel" id="f-status">
            <option value="all">كل الحالات</option>
            <option value="active">النشطة</option>
            <option value="paid">مدفوعة</option>
            <option value="due">عليها متبقي</option>
            <option value="cancelled">ملغاة</option>
          </select>
        </label>
        <label class="pur-f"><span>النوع</span>
          <select class="pur-sel" id="f-type">
            <option value="all">كل الأنواع</option>
            <option value="cash">نقدي</option>
            <option value="credit">آجل</option>
            <option value="partial">دفعة</option>
          </select>
        </label>
        <label class="pur-f"><span>من</span>
          <div class="pur-in">${ICON.cal}<input type="date" id="f-from" value="${flt.from}"></div>
        </label>
        <label class="pur-f"><span>إلى</span>
          <div class="pur-in">${ICON.cal}<input type="date" id="f-to" value="${flt.to}"></div>
        </label>
        <button class="pur-reset" id="f-reset" title="إعادة ضبط الفلاتر">${ICON.reset}</button>
      </div>

      <div class="pur-card">
        <div class="pur-bar" id="pur-bar"></div>
        <div class="table-wrap">
          <table class="pur-table">
            <thead><tr>
              <th class="pur-ck" style="width:38px"><input type="checkbox" id="ck-all" title="تحديد الكل"></th>
              <th style="width:120px">الفاتورة</th>
              <th class="sortable" data-sort="date" style="width:120px">التاريخ <span class="pur-arrow" data-arrow="date">▾</span></th>
              <th class="sortable" data-sort="supplier">المورد <span class="pur-arrow" data-arrow="supplier">▾</span></th>
              <th class="sortable" data-sort="net" style="width:150px">الإجمالي <span class="pur-arrow" data-arrow="net">▾</span></th>
              <th style="width:110px">المدفوع</th>
              <th class="sortable" data-sort="due" style="width:110px">المتبقي <span class="pur-arrow" data-arrow="due">▾</span></th>
              <th style="width:90px">الحالة</th>
              <th style="width:110px">بواسطة</th>
              <th style="width:110px"></th>
            </tr></thead>
            <tbody id="pur-body"></tbody>
          </table>
        </div>
        <div class="pur-foot" id="pur-foot"></div>
      </div>`;

    root.querySelectorAll("[data-nav]").forEach((b) => {
      b.onclick = () => {
        flt.status = b.dataset.nav;
        if (b.dataset.nav === "cancelled") showCancelled = true;
        const s2 = root.querySelector("#f-status");
        if (s2) s2.value = flt.status;
        paintRows();
      };
    });

    const selStatus = root.querySelector("#f-status");
    const selType = root.querySelector("#f-type");
    if (selStatus) selStatus.value = flt.status;
    if (selType) selType.value = flt.type;

    const btn = root.querySelector("#new-purchase");
    if (btn) btn.onclick = startNew;
    const chip = root.querySelector("#chip-cancelled");
    if (chip) chip.onclick = () => { showCancelled = !showCancelled; paintList(); };

    const q = root.querySelector("#f-q");
    if (q) q.oninput = () => { flt.q = q.value; paintRows(); };
    if (selStatus) selStatus.onchange = () => { flt.status = selStatus.value; paintRows(); };
    if (selType) selType.onchange = () => { flt.type = selType.value; paintRows(); };
    const fFrom = root.querySelector("#f-from");
    const fTo = root.querySelector("#f-to");
    if (fFrom) fFrom.onchange = () => { flt.from = fFrom.value; paintRows(); };
    if (fTo) fTo.onchange = () => { flt.to = fTo.value; paintRows(); };
    const reset = root.querySelector("#f-reset");
    if (reset) reset.onclick = () => {
      flt.q = ""; flt.status = "all"; flt.type = "all"; flt.from = ""; flt.to = "";
      paintList();
    };
    root.querySelectorAll("th[data-sort]").forEach((th) => {
      th.onclick = () => {
        const k = th.dataset.sort;
        if (sortState.key === k) sortState.dir = sortState.dir === "asc" ? "desc" : "asc";
        else { sortState.key = k; sortState.dir = k === "date" ? "desc" : "asc"; }
        paintRows();
      };
    });

    paintRows();
  }

  function paintRows() {
    const rows = filtered();
    const body = root.querySelector("#pur-body");
    if (!body) return;
    const ids = new Set(rows.map((r) => r.id));
    [...selected].forEach((id) => { if (!ids.has(id)) selected.delete(id); });

    // أسهم الترتيب
    root.querySelectorAll("th[data-sort]").forEach((th) => {
      const a = th.querySelector(".pur-arrow");
      if (!a) return;
      const on = th.dataset.sort === sortState.key;
      a.classList.toggle("on", on);
      a.textContent = on ? (sortState.dir === "asc" ? "▲" : "▼") : "▾";
    });

    if (!rows.length) {
      body.innerHTML = `<tr><td colspan="10" style="padding:0">${emptyState(
        store.purchases.length ? "مفيش فواتير مطابقة للفلاتر" : "مفيش فواتير مشتريات لسه",
        store.purchases.length ? "غيّر الفلاتر أو اضغط زر إعادة الضبط." : "أول ما تستلم بضاعة من مورد، سجّل الفاتورة من زر فوق."
      )}</td></tr>`;
    } else {
      body.innerHTML = rows.map((p) => {
        const rem = p.netPiastres - p.paidPiastres;
        const stt = statusOf(p);
        const isSel = selected.has(p.id);
        const when = p.createdAt ? fmtDateTime(p.createdAt).split(" ").slice(1).join(" ") : "";
        return `<tr class="pur-row ${isSel ? "on" : ""} ${p.status === "cancelled" ? "can" : ""}" data-open="${p.id}">
          <td class="pur-ck"><input type="checkbox" data-ck="${p.id}" ${isSel ? "checked" : ""}></td>
          <td class="pur-doc"><b>${esc(p.invoiceNo)}</b><small>${esc(p.createdByName || "—")}</small></td>
          <td><div class="cell-when"><b>${fmtDate(p.date)}</b><small>${when || "—"}</small></div></td>
          <td class="pur-sup"><b>${esc(p.supplierName)}</b><small>${esc(p.warehouseName || "—")}</small></td>
          <td class="pur-amt"><b>${money(p.netPiastres)}</b><small>منها ض.ق.م ${money(p.vatPiastres || 0)}</small></td>
          <td class="pur-num paid">${money(p.paidPiastres)}</td>
          <td class="pur-num ${rem > 0 ? "red" : ""}">${money(rem)}</td>
          <td><span class="spill ${stt.cls}"><i></i>${esc(stt.txt)}</span></td>
          <td class="pur-by">${esc(PAY_LABEL[p.paymentType] || "آجل")}</td>
          <td><div class="pur-act">
            <button class="pur-ibtn" data-print-row="${p.id}" title="طباعة">${ICON.print}</button>
            <button class="pur-view" data-view="${p.id}">${ICON.eye} عرض</button>
            ${dots(p.id, [
              { act: "open", label: "عرض الفاتورة", icon: I.eye },
              { act: "print", label: "طباعة", icon: I.print },
              { act: "copy", label: "نسخ رقم الفاتورة", icon: I.copy },
              ...(p.status === "cancelled" ? [] : [{ act: "cancel", label: "إلغاء الفاتورة", icon: I.trash, danger: true }])
            ])}
          </div></td>
        </tr>`;
      }).join("");
    }

    // شريط التحديد
    const bar = root.querySelector("#pur-bar");
    if (bar) {
      if (selected.size) {
        bar.classList.add("on");
        bar.innerHTML = `<div class="pur-sel-info">${num(selected.size)} فاتورة محددة</div>
          <div class="pur-sel-acts">
            <button class="pur-btn pri sm" id="sel-csv">${ICON.csv} تصدير CSV</button>
            <button class="pur-btn out sm" id="sel-copy">${ICON.copy} نسخ الأرقام</button>
            <button class="pur-btn ghost sm" id="sel-clear">إلغاء التحديد</button>
          </div>`;
        bar.querySelector("#sel-csv").onclick = () => exportCsv(rows.filter((r) => selected.has(r.id)));
        bar.querySelector("#sel-copy").onclick = async () => {
          const txt = rows.filter((r) => selected.has(r.id)).map((r) => r.invoiceNo).join("\n");
          try { await navigator.clipboard.writeText(txt); toast("اتنسخت أرقام " + selected.size + " فاتورة"); }
          catch (e) { toast("المتصفح مش سامح بالنسخ", "err"); }
        };
        bar.querySelector("#sel-clear").onclick = () => { selected.clear(); paintRows(); };
      } else {
        bar.classList.remove("on");
        bar.innerHTML = "";
      }
    }

    // تذييل الجدول
    const foot = root.querySelector("#pur-foot");
    if (foot) {
      const totalNet = rows.reduce((a, p) => a + (p.netPiastres || 0), 0);
      const totalDue = rows.reduce((a, p) => a + Math.max(0, p.netPiastres - p.paidPiastres), 0);
      foot.innerHTML = `<span>عرض ${num(rows.length)} من ${num(store.purchases.length)} فاتورة</span>
        <span>إجمالي المعروض ${money(totalNet)} ج.م · المتبقي ${money(totalDue)} ج.م</span>`;
    }

    const ckAll = root.querySelector("#ck-all");
    if (ckAll) {
      ckAll.checked = rows.length > 0 && rows.every((r) => selected.has(r.id));
      ckAll.onchange = () => {
        if (ckAll.checked) rows.forEach((r) => selected.add(r.id));
        else rows.forEach((r) => selected.delete(r.id));
        paintRows();
      };
    }

    root.querySelectorAll("[data-nav]").forEach((b) => b.classList.toggle("on", b.dataset.nav === flt.status));
    bindMenus(body, (act, id) => {
      const pu = store.purchases.find((x) => x.id === id);
      if (!pu) return;
      if (act === "open") showPurchase(pu);
      if (act === "print") {
        getDocs(collection(db, COL.purchases, pu.id, "lines")).then((snap) => {
          printDialog({ kind: "purchase", invoice: pu, lines: snap.docs.map((d) => d.data()) });
        });
      }
      if (act === "copy") {
        navigator.clipboard.writeText(pu.invoiceNo)
          .then(() => toast("اتنسخ رقم الفاتورة " + pu.invoiceNo))
          .catch(() => toast("المتصفح مش سامح بالنسخ", "err"));
      }
      if (act === "cancel") {
        cancelReasonDialog("إلغاء فاتورة المشتريات " + pu.invoiceNo).then(async (reason) => {
          if (!reason) return;
          try {
            await cancelPurchase({ purchaseId: pu.id, reason }, ctx.profile);
            toast("اتلغت الفاتورة " + pu.invoiceNo, "ok");
          } catch (err) { toastError(err); }
        });
      }
    });

    body.querySelectorAll("[data-ck]").forEach((cb) => {
      cb.onclick = (e) => {
        e.stopPropagation();
        if (cb.checked) selected.add(cb.dataset.ck); else selected.delete(cb.dataset.ck);
        paintRows();
      };
    });
    body.querySelectorAll("[data-print-row]").forEach((b) => {
      b.onclick = async (e) => {
        e.stopPropagation();
        const pu = store.purchases.find((x) => x.id === b.dataset.printRow);
        if (!pu) return;
        const snap = await getDocs(collection(db, COL.purchases, pu.id, "lines"));
        printDialog({ kind: "purchase", invoice: pu, lines: snap.docs.map((d) => d.data()) });
      };
    });
    body.querySelectorAll("[data-view]").forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation();
        showPurchase(store.purchases.find((p) => p.id === b.dataset.view));
      };
    });
    body.querySelectorAll("[data-open]").forEach((tr) => {
      tr.onclick = (e) => {
        if (e.target.closest("button,input,select,a")) return;
        showPurchase(store.purchases.find((p) => p.id === tr.dataset.open));
      };
    });
  }

  // تصدير الفواتير المحددة كملف CSV يفتح في إكسل
  function exportCsv(list) {
    if (!list.length) return;
    const head = ["رقم الفاتورة", "التاريخ", "المورد", "المخزن", "الإجمالي", "المدفوع", "المتبقي", "الضريبة", "طريقة الدفع", "الحالة", "بواسطة"];
    const rows = list.map((p) => [
      p.invoiceNo, fmtDate(p.date), p.supplierName || "", p.warehouseName || "",
      money(p.netPiastres), money(p.paidPiastres), money(p.netPiastres - p.paidPiastres),
      money(p.vatPiastres || 0), PAY_LABEL[p.paymentType] || "آجل", statusOf(p).txt, p.createdByName || ""
    ]);
    const csv = [head, ...rows].map((r) => r.map((c) => '"' + String(c).replace(/"/g, '""') + '"').join(",")).join("\r\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "hasad-purchases-" + new Date().toISOString().slice(0, 10) + ".csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast("اتصدّر " + list.length + " فاتورة في ملف CSV");
  }

  // ============================ فاتورة جديدة ============================
  function startNew() {
    // المورد اختياري، فالمطلوب بس مخزن وصنف واحد على الأقل
    if (!store.warehouses.length || !store.items.length) {
      toast("لازم يكون عندك مخزن وصنف قبل استلام مشتريات. ابدأ من البيانات الأساسية.", "err");
      return;
    }
    view = "new";
    store.lines = [];
    paintForm();
  }

  function paintForm() {
    view = "new";
    getVatRate().then((r) => {
      if (r === vatRate) return;
      vatRate = r;
      if (view === "new" && root.querySelector("#lines-box")) { paintLines(); paintTotals(); }
    }).catch(() => {});
    // بنحافظ على اللي المستخدم كتبه لو حصل تحديث للبيانات
    const prev = readHeader();
    const supplierItems = store.items;

    root.innerHTML = `
      <div class="page-head">
        <div>
          <div class="crumbs"><span>المشتريات</span><span>/</span><b>استلام جديد</b></div>
          <h1>استلام مشتريات <span class="sub">بتزيد المخزون وتزيد رصيد المورد</span></h1>
        </div>
        <div class="head-actions">
          <button class="btn" id="cancel-new">رجوع</button>
          <button class="btn" id="park-purchase">تعليق</button>
          <button class="btn primary" id="save-purchase">ترحيل الفاتورة</button>
        </div>
      </div>

      <div class="card">
        <div class="card-body">
          <div class="fields">
            <div class="field"><label class="lbl">المورد <small>(اختياري)</small></label>
              <div style="display:flex;gap:6px">
                <select class="input" id="h-supplier">
                  <option value="">— بدون مورد —</option>
                  ${store.suppliers.map((s) => `<option value="${s.id}" ${prev.supplierId === s.id ? "selected" : ""}>${esc(s.name)}</option>`).join("")}
                </select>
                <button class="btn" id="h-new-supplier" type="button" title="إضافة مورد جديد" style="padding:0 10px">+ مورد</button>
              </div></div>
            <div class="field"><label class="lbl">المخزن <i>*</i></label>
              <select class="input" id="h-warehouse">
                <option value="">— اختر المخزن —</option>
                ${store.warehouses.map((w) => `<option value="${w.id}" ${prev.warehouseId === w.id ? "selected" : ""}>${esc(w.name)}</option>`).join("")}
              </select></div>
            <div class="field"><label class="lbl">التاريخ <i>*</i></label>
              <input class="input mono" id="h-date" type="date" value="${prev.date || todayISO()}"></div>
            <div class="field"><label class="lbl">طريقة الدفع</label>
              <select class="input" id="h-paytype">
                <option value="credit" ${prev.paymentType === "credit" ? "selected" : ""}>آجل (على حساب المورد)</option>
                <option value="cash" ${prev.paymentType === "cash" ? "selected" : ""}>نقدي (دفع كامل)</option>
                <option value="partial" ${prev.paymentType === "partial" ? "selected" : ""}>دفعة جزء من الفاتورة</option>
              </select></div>
            <div class="field"><label class="lbl">الخصم (ج.م)</label>
              <input class="input mono" id="h-discount" inputmode="decimal" value="${prev.discount || ""}" placeholder="0"></div>
            <div class="field" id="paid-field"><label class="lbl">المدفوع الآن (ج.م)</label>
              <input class="input mono" id="h-paid" inputmode="decimal" value="${prev.paid || ""}" placeholder="0"></div>
            <div class="field" style="grid-column:span 2"><label class="lbl">ملاحظات</label>
              <input class="input" id="h-note" value="${esc(prev.note || "")}" placeholder="مثلًا: بضاعة وصلت ناقصة شكارة"></div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <div class="card-title">السطور <span class="count" id="lines-count">${store.lines.length}</span></div>
          <div class="tools">
            <button class="mini" id="add-line">+ إضافة سطر</button>
          </div>
        </div>
        <div id="lines-box"></div>
      </div>

      <div class="card">
        <div class="totals" id="totals"></div>
      </div>`;

    root.querySelector("#cancel-new").onclick = () => { store.lines = []; paintList(); };
    root.querySelector("#add-line").onclick = () => addLine(supplierItems);
    root.querySelector("#h-supplier").onchange = () => paintLines();
    // إضافة مورد جديد من غير ما تسيب الفاتورة
    root.querySelector("#h-new-supplier").onclick = () => {
      partnerForm({
        ctx,
        kind: "suppliers",
        onSaved: () => {} // القايمة بتتحدث لوحدها من onSnapshot
      });
    };
    root.querySelector("#h-warehouse").onchange = () => paintLines();
    ["h-discount", "h-paid", "h-paytype"].forEach((id) => {
      const field = root.querySelector("#" + id);
      if (!field) return;
      field.addEventListener("input", () => {
        syncPaidWithType();
        paintTotals();
      });
    });
    root.querySelector("#save-purchase").onclick = save;
    // تعليق الفاتورة: بتتحفظ زي ما هي من غير أي أثر على المخزون أو رصيد المورد
    root.querySelector("#park-purchase").onclick = async () => {
      const h = readHeader();
      if (!store.lines.length) return toast("مفيش سطور تتحفظ. ضيف سطر الأول.", "err");
      const t = totals();
      const supplier = store.suppliers.find((x) => x.id === h.supplierId);
      const warehouse = store.warehouses.find((w) => w.id === h.warehouseId);
      try {
        await parkInvoice({
          kind: "purchase",
          header: {
            supplierId: h.supplierId || "",
            supplierName: supplier ? supplier.name : "بدون مورد",
            warehouseId: h.warehouseId || "",
            warehouseName: warehouse ? warehouse.name : "",
            date: h.date,
            paymentType: h.paymentType,
            discountPiastres: t.discount,
            taxPiastres: 0,
            paidPiastres: t.paid,
            vatRatePercent: vatRate,
            note: h.note
          },
          lines: store.lines,
          totals: { subtotal: t.subtotal, discount: t.discount, tax: t.tax, net: t.net, paid: t.paid },
          draftId: store.draftId
        }, ctx.profile);
        toast("تم تعليق الفاتورة — هتلاقيها في الفواتير المعلقة", "ok");
        store.lines = [];
        store.draftId = null;
        paintList();
      } catch (err) { toastError(err); }
    };
    syncPaidWithType();
    paintLines();
    applyPendingDraft();
  }

  // ---------- فتح فاتورة مشتريات معلقة ----------
  async function applyPendingDraft() {
    let id = null;
    try { id = sessionStorage.getItem("hasad-open-draft"); } catch (e) { id = null; }
    if (!id) return;
    // لو الأصناف لسه بتتحمّل، بنستنى لحظة ونحاول تاني
    if (!store.items.length && draftTries++ < 8) return setTimeout(applyPendingDraft, 600);
    draftTries = 0;
    try { sessionStorage.removeItem("hasad-open-draft"); } catch (e) {}
    try {
      const snap = await getDoc(doc(db, COL.drafts, id));
      if (!snap.exists()) return toast("الفاتورة المعلقة دي مش موجودة.", "err");
      const d = snap.data();
      if (d.kind !== "purchase") return;
      const h = d.header || {};
      const set = (sel, val) => { const el = root.querySelector("#" + sel); if (el) el.value = val; };
      if (h.supplierId) set("h-supplier", h.supplierId);
      if (h.warehouseId) set("h-warehouse", h.warehouseId);
      if (h.date) set("h-date", h.date);
      if (h.paymentType) set("h-paytype", h.paymentType);
      if (h.note) set("h-note", h.note);
      set("h-discount", h.discountPiastres ? (Number(h.discountPiastres) / 100).toFixed(2).replace(/\.00$/, "") : "");
      store.lines = mergeSameLines((d.lines || []).map((l) => {
        const it = store.items.find((i) => i.id === l.itemId) || {};
        return { ...l, sackWeightGrams: Number(l.sackWeightGrams || it.sackWeightGrams || 0), vat: l.vat !== false, vatPercent: vatRate };
      }));
      store.draftId = id;
      syncPaidWithType();
      if (h.paymentType === "partial") set("h-paid", (Number(h.paidPiastres || 0) / 100).toFixed(2).replace(/\.00$/, ""));
      paintLines();
      toast("الفاتورة المعلقة اتفتحت زي ما هي — راجعها وبعدين ترحيل أو تعليق تاني.", "ok");
    } catch (err) { toastError(err); }
  }

  function readHeader() {
    const g = (id) => root.querySelector("#" + id);
    if (!g("h-supplier")) return {};
    return {
      supplierId: g("h-supplier").value,
      warehouseId: g("h-warehouse").value,
      date: g("h-date").value,
      paymentType: g("h-paytype").value,
      discount: g("h-discount").value,
      paid: g("h-paid").value,
      note: g("h-note").value
    };
  }

  // لما الدفع يبقى "نقدي" بنحط المدفوع = الصافي أوتوماتيك
  function syncPaidWithType() {
    const type = root.querySelector("#h-paytype").value;
    const paid = root.querySelector("#h-paid");
    if (type === "cash") {
      const t = totals();
      paid.value = money(t.net);
      paid.setAttribute("readonly", "readonly");
    } else if (type === "credit") {
      paid.value = "";
      paid.setAttribute("readonly", "readonly");
    } else {
      paid.removeAttribute("readonly");
    }
    paintTotals();
  }

  // ---------- السطور ----------
  function addLine(items) {
    // الأصناف تتبع المخزن المختار: لو فيه مخزن مختار نعرض أصنافه بس،
    // ولو مفيش مخزن نعرض كل الأصناف. ولو المورد مختار وله أصناف في المخزن نضيّق عليه.
    const supplierId = root.querySelector("#h-supplier").value;
    const warehouseId = root.querySelector("#h-warehouse").value;
    let available = warehouseId ? items.filter((i) => i.warehouseId === warehouseId) : items;
    if (supplierId) {
      const ofSupplier = available.filter((i) => i.supplierId === supplierId);
      if (ofSupplier.length) available = ofSupplier;
    }
    if (!available.length) {
      toast(
        warehouseId
          ? "المخزن ده مفيهوش أصناف مسجلة. أضف صنف من شاشة المخزون الأول."
          : "مفيش أصناف مسجلة. أضف صنف من شاشة المخزون.",
        "err"
      );
      return;
    }
    const m = openModal({
      title: "إضافة سطر للفاتورة",
      body: `
        <div class="field"><label class="lbl">الصنف</label>
          <select class="input" id="l-item">
            ${available.map((i) => `<option value="${i.id}">${esc(i.code)} — ${esc(i.name)} (شكارة ${kg(i.sackWeightGrams)} كجم)</option>`).join("")}
          </select></div>
        <div class="fields">
          <div class="field"><label class="lbl">عدد الشكارة</label>
            <input class="input mono" id="l-qty" inputmode="decimal" value="1"></div>
          <div class="field"><label class="lbl">الوحدة</label>
            <select class="input" id="l-unit"></select></div>
          <div class="field"><label class="lbl">الوزن الإجمالي (كجم)</label>
            <input class="input mono" id="l-weight" inputmode="decimal"></div>
          <div class="field"><label class="lbl">سعر الوحدة (ج.م)</label>
            <input class="input mono" id="l-price" inputmode="decimal"></div>
        </div>
        <p class="hint" style="font-size:11.5px;color:var(--ink-3)">لو الوزن الفعلي مختلف عن وزن الشكارة المسجل، عدّله هنا.</p>`,
      footer: `<button class="btn" data-close>إلغاء</button>
               <button class="btn primary" id="l-add">إضافة</button>`
    });
    const itemSel = m.body.querySelector("#l-item");
    const qtyIn = m.body.querySelector("#l-qty");
    const wIn = m.body.querySelector("#l-weight");
    const pIn = m.body.querySelector("#l-price");

    const unitSel = m.body.querySelector("#l-unit");
    const fillUnits = () => {
      const it = available.find((x) => x.id === itemSel.value);
      if (!it) return;
      const keep = unitSel.value || itemDefaultUnit(it).key;
      unitSel.innerHTML = itemUnits(it).map((u) => `<option value="${u.key}" ${u.key === keep ? "selected" : ""}>${esc(u.name)}</option>`).join("");
    };
    const curItem = () => available.find((x) => x.id === itemSel.value);
    const curUnit = () => { const it = curItem(); return it ? itemUnit(it, unitSel.value) : null; };
    const fill = () => {
      const it = curItem();
      const u = curUnit();
      if (!it || !u) return;
      const q = Number(String(qtyIn.value).replace(/[,\s]/g, "") || 1);
      wIn.value = kg(Math.round(q * u.grams));
      pIn.value = money(unitPriceOf(u, it.sackPricePiastres, it));
    };
    itemSel.onchange = () => { unitSel.value = ""; fillUnits(); fill(); };
    unitSel.onchange = fill;
    qtyIn.oninput = fill;
    fillUnits();
    fill();

    m.foot.querySelector("#l-add").onclick = () => {
      const it = curItem();
      const u = curUnit();
      const qty = Number(String(qtyIn.value).replace(/[,\s]/g, ""));
      const weight = parseKg(wIn.value);
      const price = parseMoney(pIn.value);
      if (!u) return toast("اختر الوحدة.", "err");
      if (!qty || qty <= 0) return toast("عدد الشكارة لازم يكون رقم صحيح أكبر من صفر.", "err");
      if (!weight || weight <= 0) return toast("الوزن لازم يكون أكبر من صفر.", "err");
      if (!price || price <= 0) return toast("سعر الوحدة لازم يكون أكبر من صفر.", "err");
      // نفس الصنف بنفس الوحدة ونفس السعر ونفس علامة الضريبة → بنجمعه على السطر الموجود
      // بدل ما نفتح سطر جديد (لو السعر أو الضريبة مختلفين بنسيب سطر لوحده)
      const vatOn = it.vat !== false;
      const twin = store.lines.find((l) =>
        l.itemId === it.id &&
        (l.unit || "sack") === u.key &&
        Math.round(Number(l.unitPricePiastres || 0)) === Math.round(price) &&
        (l.vat !== false) === vatOn
      );
      if (twin) {
        twin.qtyUnits = Number(twin.qtyUnits || 0) + qty;
        twin.qtySacks = Number(twin.qtySacks || 0) + (it.sackWeightGrams ? weight / it.sackWeightGrams : qty);
        twin.weightGrams = Number(twin.weightGrams || 0) + weight;
        twin.serials = Array.isArray(twin.serials) ? twin.serials : [];
        twin.noSerials = twin.noSerials !== false;
        m.close();
        paintLines();
        toast(`${it.name} اتضاف على السطر الموجود — الإجمالي بقى ${num(twin.qtyUnits)} ${u.name}`, "ok");
        return;
      }
      store.lines.push({
        itemId: it.id,
        itemName: it.name,
        itemCode: it.code,
        sackWeightGrams: it.sackWeightGrams,
        unit: u.key,
        unitName: u.name,
        unitGrams: u.grams,
        qtyUnits: qty,
        qtySacks: it.sackWeightGrams ? weight / it.sackWeightGrams : qty,
        weightGrams: weight,
        sackPricePiastres: sackPriceOf(price, u, it),
        unitPricePiastres: price,
        vat: it.vat !== false, // الصنف المعفى مبيدفعش ضريبة
        vatPercent: vatRate,
        serials: [],
        noSerials: true // الافتراضي: من غير أرقام سيريال — الفاتورة بترحّل عادي
      });
      m.close();
      paintLines();
    };
  }

  function paintLines() {
    const box = root.querySelector("#lines-box");
    root.querySelector("#lines-count").textContent = store.lines.length;
    if (!store.lines.length) {
      box.innerHTML = `<div class="empty"><b>مفيش سطور</b>اضغط "إضافة سطر" واختار الصنف والكمية.</div>`;
      paintTotals();
      return;
    }
    box.innerHTML = `
      <div class="table-wrap"><table>
        <thead><tr>
          <th style="width:40px">#</th>
          <th>الصنف</th>
          <th style="width:90px">الكمية</th>
          <th style="width:110px">الوزن<small>كجم</small></th>
          <th style="width:110px">سعر الشكارة</th>
          <th style="width:100px">سعر الكيلو</th>
          <th style="width:120px">الإجمالي</th>
          ${vatRate > 0 ? '<th style="width:140px">ضريبة القيمة المضافة</th>' : ""}
          <th style="width:150px">السيريالات</th>
          <th style="width:60px"></th>
        </tr></thead>
        <tbody>
          ${store.lines.map((l, i) => {
            const kp = kiloPrice(l.sackPricePiastres, l.sackWeightGrams);
            const total = l.qtySacks * l.sackPricePiastres;
            const okSerials = l.noSerials || l.serials.length === l.qtySacks;
            const serLabel = (l.noSerials || !l.serials.length)
              ? "بدون سيريال"
              : `${l.serials.length} سيريال`;
            return `<tr class="${i % 2 ? "alt" : ""}">
              <td class="num" style="text-align:center">${i + 1}</td>
              <td class="item-name">${esc(l.itemName)}<div class="cell-sub">${esc(l.itemCode)}</div></td>
              <td class="num">${num(l.qtyUnits || l.qtySacks)} <small class="unit">${esc(l.unitName || "شيكارة")}</small></td>
              <td class="num">${kg(l.weightGrams)}</td>
              <td class="num">${money(l.sackPricePiastres)}</td>
              <td class="num">${money(kp)}</td>
              <td class="total-cell">${money(total)}</td>
              ${vatRate > 0 ? `<td class="num">
                <label class="il-vat" style="justify-content:flex-start">
                  <input type="checkbox" data-vat="${i}" ${l.vat !== false ? "checked" : ""}>
                  <b data-vatamt="${i}">${money(lineVatOf(l))}</b>
                </label></td>` : ""}
              <td>
                <button class="mini ${okSerials ? "on" : ""}" data-serials="${i}">
                  ${okSerials ? "✓ " : ""}${serLabel}
                </button>
              </td>
              <td><button class="mini" data-del="${i}">إزالة</button></td>
            </tr>`;
          }).join("")}
        </tbody>
      </table></div>`;

    box.querySelectorAll("[data-del]").forEach((b) => {
      b.onclick = () => {
        store.lines.splice(Number(b.dataset.del), 1);
        paintLines();
      };
    });
    // ضريبة السطر
    box.querySelectorAll("[data-vat]").forEach((chk) => {
      chk.onchange = () => {
        store.lines[Number(chk.dataset.vat)].vat = chk.checked;
        paintLines();
      };
    });
    box.querySelectorAll("[data-serials]").forEach((b) => {
      b.onclick = () => serialsDialog(Number(b.dataset.serials));
    });
    paintTotals();
  }

  // ============================================================
  // نافذة أرقام السيريال — ثلاث طرق:
  //   1) مدى أرقام: أول رقم + آخر رقم (أو عدد) والنظام يكمّل السلسلة ويعرضها قبل الحفظ
  //   2) واحد واحد: مربع لكل شكارة (للفواتير الصغيرة)
  //   3) بدون أرقام سيريال
  // قاعدة ثابتة: نفس الرقم مينفعش يتكرر في نفس الفاتورة ولا يكون مسجل قبل كده.
  // ============================================================

  // بنفصل الرقم لبادىة + أرقام، عشان نحافظ على الأصفار اللي في الأول (A01001)
  function splitSerial(text) {
    const s = String(text || "").trim().toUpperCase();
    const m = s.match(/^(.*?)(\d+)$/);
    if (!m) return null;
    return { prefix: m[1], digits: m[2], num: Number(m[2]), width: m[2].length };
  }
  function serialOf(prefix, n, width) {
    return prefix + String(n).padStart(width, "0");
  }

  function serialsDialog(index) {
    const line = store.lines[index];
    // أرقام السطور التانية في نفس الفاتورة (لازم مفيش تكرار)
    const otherSerials = new Set();
    store.lines.forEach((l, i) => {
      if (i !== index) (l.serials || []).forEach((x) => otherSerials.add(x));
    });

    // الإدخال اليدوي لكميات كبيرة مش عملي، فبنقول له يستخدم المدى
    const manualHtml = line.qtySacks > 100
      ? `<div class="empty" style="padding:18px"><b>الكمية كبيرة (${num(line.qtySacks)} شكارة)</b>
           استخدم "مدى أرقام" — كتابة ${num(line.qtySacks)} رقم بإيدك مش عملية.</div>`
      : Array.from({ length: line.qtySacks }, (_, i) => `
          <div class="field"><label class="lbl">شكارة ${i + 1}</label>
            <input class="input mono" data-serial="${i}" value="${esc(line.serials[i] || "")}" placeholder="مثال: A10245"></div>`).join("");

    const m = openModal({
      title: `أرقام سيريال الشكارة — ${line.itemName}`,
      wide: true,
      body: `
        <p class="hint" style="font-size:12px;color:var(--ink-3);line-height:1.8">
          عدد الشكارة في السطر ده: <b>${num(line.qtySacks)}</b> شكارة.
          أرقام السيريال اختيارية — لو مش محتاجها اقفل النافذة والفاتورة بترحّل عادي.
          ولو الأرقام ورا بعضها اكتب أول رقم وآخر رقم والنظام هيكمّل السلسلة لوحده.
        </p>
        <div class="tabs" style="padding:0 0 10px">
          <button class="tab on" data-sermode="range">مدى أرقام</button>
          <button class="tab" data-sermode="manual">واحد واحد</button>
          <button class="tab" data-sermode="none">بدون أرقام سيريال</button>
        </div>

        <div data-serbox="range">
          <div class="fields">
            <div class="field"><label class="lbl">بادئة الأرقام <small>(اختياري)</small></label>
              <input class="input mono" id="sr-prefix" placeholder="مثال: A"></div>
            <div class="field"><label class="lbl">أول رقم سيريال <i>*</i></label>
              <input class="input mono" id="sr-first" placeholder="مثال: A01001"></div>
          </div>
          <div class="fields">
            <div class="field"><label class="lbl">آخر رقم سيريال</label>
              <input class="input mono" id="sr-last" placeholder="مثال: A02000"></div>
            <div class="field"><label class="lbl">أو: عدد الشكارة</label>
              <input class="input mono" id="sr-count" inputmode="numeric" placeholder="${line.qtySacks}"></div>
          </div>
          <div id="sr-preview"></div>
        </div>

        <div data-serbox="manual" class="hidden">
          <div class="fields">${manualHtml}</div>
        </div>

        <div data-serbox="none" class="hidden">
          <p style="font-size:12.5px;line-height:1.9">
            السطر هيتسجل من غير أرقام سيريال. المخزون والوزن والأسعار بتتسجل عادي،
            بس مش هتقدر تبحث عن شكارة برقمها بعد كده.
          </p>
        </div>`,
      footer: `<button class="btn" data-close>إلغاء</button>
               <button class="btn primary" id="s-save">حفظ</button>`
    });

    const q = (sel) => m.body.querySelector(sel);
    const prefixIn = q("#sr-prefix");
    const firstIn = q("#sr-first");
    const lastIn = q("#sr-last");
    const countIn = q("#sr-count");
    const preview = q("#sr-preview");

    // بنبني المدى من المدخلات، وبنرجّع رسالة واضحة لو فيه مشكلة
    function buildRange() {
      if (!firstIn.value.trim()) return { error: "اكتب أول رقم سيريال." };
      const first = splitSerial(firstIn.value);
      if (!first) return { error: "أول رقم لازم ينتهي بأرقام — مثال: A01001 أو 1001." };
      const typedPrefix = prefixIn.value.trim().toUpperCase();
      const prefix = typedPrefix || first.prefix;
      if (typedPrefix && typedPrefix !== first.prefix) {
        return { error: `أول رقم مبدوء بـ "${first.prefix || "من غير بادئة"}" — يا تكتب "${first.prefix}" في خانة البادئة يا تفضيها.` };
      }
      let last;
      if (lastIn.value.trim()) {
        last = splitSerial(lastIn.value);
        if (!last) return { error: "آخر رقم لازم ينتهي بأرقام." };
        if (last.prefix !== prefix) {
          return { error: `آخر رقم مبدوء بـ "${last.prefix || "من غير بادئة"}" — لازم نفس البادئة "${prefix}".` };
        }
      } else if (countIn.value.trim()) {
        const n = Number(countIn.value);
        if (!Number.isInteger(n) || n <= 0) return { error: "عدد الشكارة لازم يكون رقم صحيح أكبر من صفر." };
        last = { num: first.num + n - 1, width: first.width };
      } else {
        return { error: "اكتب آخر رقم سيريال أو عدد الشكارة." };
      }
      if (last.num < first.num) return { error: "آخر رقم أصغر من أول رقم." };
      const width = Math.max(first.width, last.width);
      const list = [];
      for (let n = first.num; n <= last.num; n++) list.push(serialOf(prefix, n, width));
      return { list, count: list.length, prefix };
    }

    function paintPreview() {
      const r = buildRange();
      if (r.error) {
        preview.innerHTML = `<div class="sr-msg bad">${esc(r.error)}</div>`;
        return;
      }
      const need = line.qtySacks;
      const same = r.count === need;
      const dup = r.list.filter((x) => otherSerials.has(x));
      const sample = r.list.length <= 6
        ? r.list.join("، ")
        : [r.list[0], r.list[1], "…", r.list[r.list.length - 2], r.list[r.list.length - 1]].join("، ");
      preview.innerHTML = `
        <div class="sr-msg ${same && !dup.length ? "good" : "bad"}">
          المدى فيه <b>${num(r.count)}</b> رقم
          ${same ? "— مطابق لعدد الشكارة ✓" : `— والمطلوب ${num(need)} شكارة (فرق ${num(Math.abs(r.count - need))})`}
        </div>
        <div class="sr-sample">${esc(sample)}</div>
        ${dup.length ? `<div class="sr-msg bad">فيه ${num(dup.length)} رقم متكرر مع سطر تاني في نفس الفاتورة: ${esc(dup.slice(0, 5).join("، "))}</div>` : ""}`;
    }

    let serMode = "range";
    m.body.querySelectorAll("[data-sermode]").forEach((t) => {
      t.onclick = () => {
        m.body.querySelectorAll("[data-sermode]").forEach((x) => x.classList.remove("on"));
        t.classList.add("on");
        serMode = t.dataset.sermode;
        m.body.querySelectorAll("[data-serbox]").forEach((b) => {
          b.classList.toggle("hidden", b.dataset.serbox !== serMode);
        });
        if (serMode === "range") paintPreview();
      };
    });
    [prefixIn, firstIn, lastIn, countIn].forEach((el2) => { el2.oninput = paintPreview; });
    paintPreview();
    firstIn.focus();

    m.foot.querySelector("#s-save").onclick = () => {
      // الأرقام اختيارية ومبتوقفش الفاتورة: أي مشكلة بتظهر كتحذير وبيقدر يكمّل
      const apply = (vals, warn) => {
        const finish = () => {
          line.serials = vals;
          line.noSerials = vals.length === 0;
          m.close();
          paintLines();
          if (vals.length) toast(`اتسجل ${num(vals.length)} رقم سيريال.`, "ok");
        };
        if (!warn) return finish();
        confirmBox(warn + " — تحفظ زي ما هي؟", { okText: "حفظ" }).then((ok) => { if (ok) finish(); });
      };

      // 1) بدون أرقام
      if (serMode === "none") {
        line.serials = [];
        line.noSerials = true;
        m.close();
        paintLines();
        return;
      }
      // 2) واحد واحد
      if (serMode === "manual") {
        const boxes = [...m.body.querySelectorAll("[data-serial]")];
        if (!boxes.length) return toast(`الكمية ${num(line.qtySacks)} شكارة — استخدم "مدى أرقام".`, "err");
        const vals = boxes.map((b) => b.value.trim().toUpperCase()).filter(Boolean);
        const warnings = [];
        if (vals.length !== line.qtySacks) warnings.push(`عدد الأرقام ${num(vals.length)} والمطلوب ${num(line.qtySacks)} شكارة`);
        if (new Set(vals).size !== vals.length) warnings.push("فيه رقم متكرر في نفس السطر");
        const dup = vals.filter((x) => otherSerials.has(x));
        if (dup.length) warnings.push(`الرقم ${dup[0]} مستخدم في سطر تاني`);
        apply(vals, warnings.join("، "));
        return;
      }
      // 3) مدى أرقام
      const r = buildRange();
      if (r.error) return toast(r.error, "err");
      const warnings = [];
      if (r.count !== line.qtySacks) warnings.push(`المدى فيه ${num(r.count)} رقم والمطلوب ${num(line.qtySacks)} شكارة`);
      const dup = r.list.filter((x) => otherSerials.has(x));
      if (dup.length) warnings.push(`الرقم ${dup[0]} مستخدم في سطر تاني`);
      apply(r.list, warnings.join("، "));
    };
  }

  // ---------- الإجماليات ----------
  function totals() {
    const subtotal = store.lines.reduce((s, l) => s + l.qtySacks * l.sackPricePiastres, 0);
    const discount = parseMoney(root.querySelector("#h-discount").value) || 0;
    const tax = 0; // الضريبة بقت على السطور بس — مفيش ضريبة يدوية في الهيدر
    const vat = store.lines.reduce((a, l) => a + lineVatOf(l), 0);
    const net = subtotal - discount + vat;
    const type = root.querySelector("#h-paytype").value;
    let paid = 0;
    if (type === "cash") paid = net;
    else if (type === "partial") paid = Math.min(parseMoney(root.querySelector("#h-paid").value) || 0, net);
    return { subtotal, discount, tax, vat, net, paid, due: net - paid };
  }

  // دمج السطور المكررة لنفس الصنف بنفس الوحدة والسعر وعلامة الضريبة
  function mergeSameLines(lines) {
    const out = [];
    lines.forEach((l) => {
      const twin = out.find((x) =>
        x.itemId === l.itemId &&
        (x.unit || "sack") === (l.unit || "sack") &&
        Math.round(Number(x.unitPricePiastres || 0)) === Math.round(Number(l.unitPricePiastres || 0)) &&
        (x.vat !== false) === (l.vat !== false)
      );
      if (!twin) { out.push({ ...l }); return; }
      twin.qtyUnits = Number(twin.qtyUnits || 0) + Number(l.qtyUnits || 0);
      twin.qtySacks = Number(twin.qtySacks || 0) + Number(l.qtySacks || 0);
      twin.weightGrams = Number(twin.weightGrams || 0) + Number(l.weightGrams || 0);
      twin.serials = [...(twin.serials || []), ...(l.serials || [])];
      twin.noSerials = twin.noSerials !== false && l.noSerials !== false;
    });
    return out;
  }

  // ضريبة سطر مشتريات: من إجمالي السطر (شكارة × عدد)
  function lineVatOf(l) {
    return lineVat(l.qtySacks * l.sackPricePiastres, vatRate, l.vat !== false);
  }

  function paintTotals() {
    const box = root.querySelector("#totals");
    if (!box) return;
    const t = totals();
    const totalWeight = store.lines.reduce((s, l) => s + l.weightGrams, 0);
    const totalSacks = store.lines.reduce((s, l) => s + l.qtySacks, 0);
    box.innerHTML = `
      <div class="tot-row"><span class="k">عدد الشكارة</span><span class="v">${num(totalSacks)}</span></div>
      <div class="tot-row"><span class="k">إجمالي الوزن</span><span class="v">${kg(totalWeight)} كجم</span></div>
      <div class="tot-row sep"><span class="k">الإجمالي قبل الخصم</span><span class="v">${money(t.subtotal)}</span></div>
      <div class="tot-row"><span class="k">الخصم</span><span class="v">${money(t.discount)}</span></div>
      ${vatRate > 0 ? `<div class="tot-row"><span class="k">ضريبة القيمة المضافة ${num(vatRate)}%</span><span class="v">${money(t.vat)}</span></div>` : ""}
      <div class="tot-row net"><span class="k">صافي الفاتورة</span><span class="v">${money(t.net)}</span></div>
      <div class="tot-row" style="padding-top:10px"><span class="k">المدفوع الآن</span><span class="v">${money(t.paid)}</span></div>
      <div class="tot-row"><span class="k">الباقي على الحساب</span><span class="v" style="color:${t.due > 0 ? "var(--red)" : "var(--ink)"};font-weight:700">${money(t.due)}</span></div>`;
  }

  // ---------- الحفظ ----------
  async function save() {
    const h = readHeader();

    if (!h.warehouseId) return toast("اختر المخزن.", "err");
    if (!h.date) return toast("اختر التاريخ.", "err");
    if (!store.lines.length) return toast("أضف سطر واحد على الأقل.", "err");

    // مراجعة قبل الترحيل: ملخص كامل وتأكيد صريح
    const t = totals();
    const supplier0 = store.suppliers.find((s) => s.id === h.supplierId);
    const warehouse0 = store.warehouses.find((w) => w.id === h.warehouseId);
    const totalSacks = store.lines.reduce((s, l) => s + l.qtySacks, 0);
    const totalWeight = store.lines.reduce((s, l) => s + l.weightGrams, 0);
    // ملخص السيريالات: عدد الأرقام، أو "بدون سيريال" لو السطور كلها من غيرها
    const serialsSummary = () => {
      const withSer = store.lines.filter((l) => !l.noSerials && l.serials.length);
      if (!withSer.length) return "بدون أرقام سيريال";
      const count = withSer.reduce((a, l) => a + l.serials.length, 0);
      const none = store.lines.filter((l) => l.noSerials).length;
      return `${num(count)} رقم` + (none ? ` (و${num(none)} سطر بدون سيريال)` : "");
    };
    const okToPost = await confirmSummary({
      title: "مراجعة فاتورة المشتريات",
      intro: "راجع الأرقام دي قبل الترحيل. بعد الترحيل الفاتورة بتتسجل ومينفعش تتعدل — لو حصل غلط تتلغي وتتسجل من جديد.",
      rows: [
        { k: "المورد", v: supplier0 ? supplier0.name : "بدون مورد" },
        { k: "المخزن", v: warehouse0 ? warehouse0.name : "—" },
        { k: "التاريخ", v: fmtDate(h.date) },
        { k: "عدد الشكارة", v: num(totalSacks) },
        { k: "أرقام السيريال (اختياري)", v: serialsSummary() },
        { k: "إجمالي الوزن", v: kg(totalWeight) + " كجم" },
        { k: "الإجمالي قبل الخصم", v: money(t.subtotal) + " ج.م" },
        { k: "الخصم", v: money(t.discount) + " ج.م" },
        ...(t.vat ? [{ k: "ضريبة القيمة المضافة", v: money(t.vat) + " ج.م" }] : []),
        { k: "الصافي", v: money(t.net) + " ج.م" },
        { k: "المدفوع الآن", v: money(t.paid) + " ج.م" },
        { k: "الباقي على الحساب", v: money(t.due) + " ج.م" }
      ],
      note: "لما تضغط ترحيل الفاتورة، المخزون ورصيد المورد والخزنة هيتحدثوا كلهم مرة واحدة.",
      okText: "ترحيل الفاتورة"
    });
    if (!okToPost) return;

    const btn = root.querySelector("#save-purchase");
    btn.disabled = true;
    btn.textContent = "جاري الترحيل…";
    try {
      const supplier = store.suppliers.find((s) => s.id === h.supplierId);
      const warehouse = store.warehouses.find((w) => w.id === h.warehouseId);
      const res = await receivePurchase({
        header: {
          supplierId: h.supplierId || "",
          supplierName: supplier0 ? supplier0.name : "بدون مورد",
          warehouseId: h.warehouseId,
          warehouseName: warehouse.name,
          date: h.date,
          paymentType: h.paymentType,
          discountPiastres: t.discount,
          taxPiastres: 0, // مفيش ضريبة يدوية — الضريبة بقت ضريبة قيمة مضافة على السطور
          paidPiastres: t.paid,
          vatRatePercent: vatRate,
          note: h.note
        },
        lines: store.lines.map((l) => ({
          itemId: l.itemId,
          qtySacks: l.qtySacks,
          weightGrams: l.weightGrams,
          sackPricePiastres: l.sackPricePiastres,
          vatPiastres: lineVatOf(l),
          serials: l.serials,
          noSerials: !!l.noSerials
        })),
        user: ctx.profile
      });
      const wasDraft = store.draftId;
      store.lines = [];
      store.draftId = null;
      toast(`تم حفظ الفاتورة ${res.invoiceNo} — المخزون ورصيد المورد اتحدثوا`, "ok");
      paintList();
      if (wasDraft) deleteParkedInvoice(wasDraft).catch(() => {});
    } catch (err) {
      toastError(err);
      btn.disabled = false;
      btn.textContent = "ترحيل الفاتورة";
      openModal({
        title: "الفاتورة لم تُرحّل",
        body: `<p style="font-size:13px;line-height:1.9;color:var(--red);font-weight:700">حصل خطأ، والفاتورة مش متسجلة — المخزون ورصيد المورد زي ما هما.</p>
               <p style="font-size:12.5px;line-height:1.9">السبب: ${esc(err.message || err.code || "غير معروف")}</p>
               <p style="font-size:12px;color:var(--ink-3);line-height:1.9">السطور اللي كتبتها في الشاشة زي ما هي، جرب تاني لما النت يرجع.</p>`,
        footer: `<button class="btn primary" data-close>تمام</button>`
      });
    }
  }

  // ============================ تفاصيل فاتورة ============================
  async function showPurchase(p) {
    const snap = await getDocs(collection(db, COL.purchases, p.id, "lines"));
    const lines = snap.docs.map((d) => d.data());
    openModal({
      title: `فاتورة مشتريات ${p.invoiceNo}`,
      wide: true,
      body: `
        <dl class="dl">
          <div><dt>المورد</dt><dd>${esc(p.supplierName)}</dd></div>
          <div><dt>المخزن</dt><dd>${esc(p.warehouseName || "—")}</dd></div>
          <div><dt>التاريخ</dt><dd>${fmtDate(p.date)}</dd></div>
          <div><dt>طريقة الدفع</dt><dd>${PAY_LABEL[p.paymentType] || "آجل"}</dd></div>
          <div><dt>سجّلها</dt><dd>${esc(p.createdByName || "—")}</dd></div>
          <div><dt>وقت التسجيل</dt><dd>${fmtDateTime(p.createdAt)}</dd></div>
        </dl>
        <div class="table-wrap"><table class="doc-lines plines">
          <thead><tr><th>الصنف</th><th style="width:80px">الكمية</th><th style="width:100px">الوزن</th>
            <th style="width:100px">سعر الشكارة</th><th style="width:90px">سعر الكيلو</th><th style="width:110px">الإجمالي</th></tr></thead>
          <tbody>
            ${lines.map((l) => `<tr>
              <td class="item-name">${esc(l.itemName)}<div class="cell-sub nowrap">${esc(l.itemCode)} · ${(l.serials || []).length ? "سيريال: " + esc(l.serials.join("، ")) : (l.noSerials ? "بدون سيريال" : "سيريال: —")}</div>
                <div class="m-sub">${num(l.qtyUnits || l.qtySacks)} ${esc(l.unitName || "شيكارة")} · ${kg(l.weightGrams)} كجم · ${money(l.sackPricePiastres)} / شكارة · ${money(l.kiloPricePiastres)} / كيلو</div></td>
              <td class="num" data-l="${esc(l.unitName || "شيكارة")}">${num(l.qtyUnits || l.qtySacks)}</td>
              <td class="num" data-l="الوزن (كجم)">${kg(l.weightGrams)}</td>
              <td class="num" data-l="سعر الشكارة">${money(l.sackPricePiastres)}</td>
              <td class="num" data-l="سعر الكيلو">${money(l.kiloPricePiastres)}</td>
              <td class="total-cell" data-l="الإجمالي">${money(l.totalPiastres)}</td>
            </tr>`).join("")}
          </tbody>
        </table></div>
        <div class="kv"><span>الإجمالي قبل الخصم</span><b>${money(p.subtotalPiastres)}</b></div>
        <div class="kv"><span>الخصم</span><b>${money(p.discountPiastres)}</b></div>
        ${Number(p.vatPiastres || 0) > 0 ? `<div class="kv"><span>ضريبة القيمة المضافة${p.vatRatePercent ? " " + num(p.vatRatePercent) + "%" : ""}</span><b>${money(p.vatPiastres)}</b></div>` : ""}
        <div class="kv"><span>الصافي</span><b>${money(p.netPiastres)}</b></div>
        <div class="kv"><span>المدفوع</span><b>${money(p.paidPiastres)}</b></div>
        <div class="kv"><span>الباقي</span><b style="color:var(--red)">${money(p.netPiastres - p.paidPiastres)}</b></div>
        ${p.note ? `<div class="kv"><span>ملاحظات</span><b>${esc(p.note)}</b></div>` : ""}
        <div class="kv"><span>رحّلها</span><b>${esc(p.createdByName || "—")}${p.createdByEmail ? " — " + esc(p.createdByEmail) : ""}</b></div>
        ${p.status === "cancelled" ? `<div class="kv"><span>ملغية</span><b style="color:var(--red)">${esc(p.cancelledByName || "")} — ${esc(p.cancelReason || "")}</b></div>` : ""}`,
      footer: `${p.status === "cancelled" ? "" : '<button class="btn danger" id="cancel-pur">إلغاء الفاتورة</button>'}
               <button class="btn primary" id="print-pur">طباعة</button>
               <button class="btn" data-close>إغلاق</button>`
    });
    const prb = document.querySelector("#print-pur");
    if (prb) prb.onclick = () => printDialog({ kind: "purchase", invoice: p, lines });
    const cb = document.querySelector("#cancel-pur");
    if (cb) cb.onclick = async () => {
      const reason = await cancelReasonDialog("إلغاء فاتورة مشتريات " + p.invoiceNo);
      if (!reason) return;
      try {
        await cancelPurchase({ purchaseId: p.id, reason }, ctx.profile);
        toast("تم إلغاء الفاتورة وعكس أثرها", "ok");
        document.querySelectorAll(".modal-back").forEach((x) => x.remove());
        paintList();
      } catch (err) { toastError(err); }
    };
  }

  paintList();
  return () => unsubs.forEach((u) => u());
}
