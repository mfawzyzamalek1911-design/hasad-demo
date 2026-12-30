// ============================================================
// المرتجعات — قائمة بتابات وفلاتر + إنشاء مرتجع من فاتورة بيع أو مشتريات.
// المسار: مسودة ← في انتظار التأكيد ← مؤكد أو مرفوض.
// المؤكد بس هو اللي بيحرّك المخزون والخزنة ورصيد الطرف التاني.
// ============================================================

import {
  db, COL, collection, onSnapshot, getDocs, query, where, limit, orderBy, doc, getDoc,
  saveReturn, confirmReturn, rejectReturn, deleteReturn
} from "../db.js?b=2026-12-30d";
import {
  esc, money, kg, num, emptyState, toast, toastError, todayISO, fmtDate, fmtDateTime,
  confirmSummary, cancelReasonDialog, openModal
} from "../util.js?b=2026-12-30d";
import { printReturn } from "../print.js?b=2026-12-30d";
import { head, btnPri, kpi, kpiWrap, tabs, dots, bindMenus, exportCsv, I } from "../listui.js?b=2026-12-30d";

const STATUS_LABEL = { draft: "مسودة", pending: "في انتظار التأكيد", confirmed: "مؤكد", rejected: "مرفوض" };
const STATUS_PILL = { draft: "mute", pending: "warn", confirmed: "ok", rejected: "bad" };
const REFUND_LABEL = { full: "كلي", partial: "جزئي", none: "بدون استرداد" };
const TABS = [
  { k: "all", label: "الكل" },
  { k: "draft", label: "مسودة" },
  { k: "pending", label: "في انتظار التأكيد" },
  { k: "confirmed", label: "مؤكد" },
  { k: "rejected", label: "مرفوض" }
];

function statusOf(r) { return r.status || "confirmed"; }
function kindOf(r) { return r.kind === "purchase" ? "purchase" : "sale"; }
function refundOf(r) { return r.refundType || (Number(r.totalPiastres || 0) ? "partial" : "none"); }

export async function render(el, ctx) {
  const store = { returns: [], view: "list", tab: "all", q: "", from: "", to: "", refund: "all", doc: null, draft: null };
  const unsubs = [];

  el.innerHTML = `
    ${head({
      crumbs: ["البيع", "المرتجعات"],
      title: "المرتجعات",
      sub: "بيع ومشتريات — المؤكد بس هو اللي بيحرّك المخزون والخزنة.",
      actions: '<div id="ret-head-actions"></div>'
    })}
    <div id="ret-view"></div>`;

  const view = el.querySelector("#ret-view");
  const headActions = el.querySelector("#ret-head-actions");

  // ================= القائمة =================
  function paintList() {
    setTitle("المرتجعات", "بيع ومشتريات");
    store.view = "list";
    store.doc = null;
    headActions.innerHTML = btnPri("ret-new", "إنشاء مرتجع", I.plus);
    headActions.querySelector("#ret-new").onclick = () => paintNew();

    const counts = { all: store.returns.length, draft: 0, pending: 0, confirmed: 0, rejected: 0 };
    store.returns.forEach((r) => { counts[statusOf(r)] = (counts[statusOf(r)] || 0) + 1; });

    const sumAll = store.returns.reduce((a, r) => a + Number(r.totalPiastres || 0), 0);
    const sumConfirmed = store.returns.filter((r) => statusOf(r) === "confirmed").reduce((a, r) => a + Number(r.totalPiastres || 0), 0);
    view.innerHTML = `
      ${kpiWrap([
        kpi({ tone: "a", label: "إجمالي المرتجعات", value: num(store.returns.length), sub: `${num(counts.draft || 0)} مسودة · ${num(counts.pending || 0)} في الانتظار`, icon: I.doc }),
        kpi({ tone: "c", label: "مؤكدة", value: num(counts.confirmed || 0), sub: "مرتجع حرّك المخزون", icon: I.check }),
        kpi({ tone: "b", label: "في انتظار التأكيد", value: num(counts.pending || 0), sub: "مستنية موافقة", icon: I.clock }),
        kpi({ tone: "d", label: "مرفوضة", value: num(counts.rejected || 0), sub: "اترفضت بسبب", icon: I.alert }),
        kpi({ tone: "e", label: "قيمة المؤكد", value: money(sumConfirmed), sub: `ج.م من إجمالي ${money(sumAll)} ج.م`, icon: I.wallet })
      ])}
      <div class="pur-card">
        ${tabs(TABS.map((t) => ({ k: t.k, label: t.label, count: num(counts[t.k] || 0) })), store.tab)}
        <div class="pur-bar" id="ret-bar"></div>
        <div class="pur-filters" style="margin:0;border:0;border-radius:0;border-bottom:1px solid var(--line)">
          <div class="pur-f q"><span>بحث</span>
            <div class="ret-searchrow">
              <div class="pur-in">${I.search}<input id="ret-q" placeholder="رقم المرتجع أو الفاتورة أو الاسم…" value="${esc(store.q)}"></div>
              <button class="pur-btn pri" id="ret-search-btn">${I.search} بحث</button>
              <button class="pur-btn ghost" id="ret-clear-btn">${I.x} مسح</button>
            </div>
          </div>
          <label class="pur-f"><span>نوع الاسترداد</span>
            <select class="pur-sel" id="ret-refund">
              <option value="all">كل الأنواع</option>
              <option value="full" ${store.refund === "full" ? "selected" : ""}>كلي</option>
              <option value="partial" ${store.refund === "partial" ? "selected" : ""}>جزئي</option>
              <option value="none" ${store.refund === "none" ? "selected" : ""}>بدون استرداد</option>
            </select>
          </label>
          <label class="pur-f"><span>من</span><div class="pur-in">${I.cal}<input type="date" id="ret-from" value="${esc(store.from)}"></div></label>
          <label class="pur-f"><span>إلى</span><div class="pur-in">${I.cal}<input type="date" id="ret-to" value="${esc(store.to)}"></div></label>
          <button class="pur-reset" id="ret-reset" title="إعادة ضبط الفلاتر">${I.reset}</button>
        </div>
        <div id="ret-table"></div>
        <div class="pur-foot" id="ret-foot"></div>
      </div>`;

    view.querySelectorAll("[data-tab]").forEach((b) => {
      b.onclick = () => { store.tab = b.dataset.tab; paintList(); };
    });
    view.querySelector("#ret-q").oninput = (e) => { store.q = e.target.value.trim(); paintRows(); };
    view.querySelector("#ret-from").onchange = (e) => { store.from = e.target.value; paintRows(); };
    view.querySelector("#ret-to").onchange = (e) => { store.to = e.target.value; paintRows(); };
    view.querySelector("#ret-refund").onchange = (e) => { store.refund = e.target.value; paintRows(); };
    const rsearch = view.querySelector("#ret-search-btn");
    if (rsearch) rsearch.onclick = () => { store.q = view.querySelector("#ret-q").value.trim(); paintRows(); };
    const rclear = view.querySelector("#ret-clear-btn");
    if (rclear) rclear.onclick = () => {
      store.q = ""; const qi = view.querySelector("#ret-q"); if (qi) qi.value = ""; paintRows();
    };
    const rreset = view.querySelector("#ret-reset");
    if (rreset) rreset.onclick = () => { store.q = ""; store.refund = "all"; store.from = ""; store.to = ""; paintList(); };
    paintRows();
  }

  function filtered() {
    return store.returns.filter((r) => {
      if (store.tab !== "all" && statusOf(r) !== store.tab) return false;
      if (store.refund !== "all" && refundOf(r) !== store.refund) return false;
      if (store.from && String(r.date || "") < store.from) return false;
      if (store.to && String(r.date || "") > store.to) return false;
      if (store.q) {
        const hay = `${r.returnNo || ""} ${r.invoiceNo || ""} ${r.partnerName || ""} ${r.reference || ""}`.toLowerCase();
        if (!hay.includes(store.q.toLowerCase())) return false;
      }
      return true;
    });
  }

  const selSet = new Set();

  function paintRows() {
    const rows = filtered();
    const box = view.querySelector("#ret-table");
    const ids = new Set(rows.map((r) => r.id));
    [...selSet].forEach((id) => { if (!ids.has(id)) selSet.delete(id); });
    const shownEl = view.querySelector("#ret-shown");
    if (shownEl) shownEl.textContent = rows.length;
    if (!rows.length) {
      const filtered = store.returns.length > 0;
      box.innerHTML = `<div class="empty-block">
        <div class="eb-ico">${I.doc}</div>
        <b>${filtered ? "مفيش مرتجعات بالفلتر ده" : "مفيش مرتجعات مسجلة لسه"}</b>
        <p>${filtered ? "جرّب تاب تاني أو وسّع مدى التاريخ." : "أول مرتجع بيتسجل من فاتورة بيع أو مشتريات، والمؤكد بس هو اللي بيحرّك المخزون."}</p>
        ${filtered ? `<button class="eb-link" id="eb-reset">إعادة ضبط الفلاتر</button>` : `<button class="eb-link" id="eb-new">إنشاء مرتجع</button>`}
      </div>`;
      const eb = box.querySelector("#eb-new");
      if (eb) eb.onclick = () => paintNew();
      const er = box.querySelector("#eb-reset");
      if (er) er.onclick = () => { store.q = ""; store.refund = "all"; store.from = ""; store.to = ""; store.tab = "all"; paintList(); };
      return;
    }
    box.innerHTML = `<div class="table-wrap"><table class="pur-table">
      <thead><tr>
        <th class="pur-ck" style="width:38px"><input type="checkbox" id="ret-ckall" title="تحديد الكل"></th>
        <th style="width:150px">رقم المرتجع</th>
        <th style="width:140px">الحالة</th>
        <th style="width:110px">التاريخ</th>
        <th style="width:130px">نوع الاسترداد</th>
        <th style="width:140px">مبلغ الاسترداد</th>
        <th style="width:140px"></th>
      </tr></thead>
      <tbody>${rows.map((r) => {
        const st = statusOf(r);
        const isSale = kindOf(r) === "sale";
        const sel = selSet.has(r.id);
        return `<tr class="pur-row ${sel ? "on" : ""}" data-rrow="${r.id}">
          <td class="pur-ck"><input type="checkbox" data-rck="${r.id}" ${sel ? "checked" : ""}></td>
          <td class="pur-doc"><b>${esc(r.returnNo || "—")}</b><small>${isSale ? "بيع" : "مشتريات"} · ${esc(r.invoiceNo || "")}</small></td>
          <td><span class="spill ${STATUS_PILL[st] || "mute"}"><i></i>${esc(STATUS_LABEL[st] || st)}</span></td>
          <td><div class="cell-when"><b>${fmtDate(r.date)}</b><small>${(() => { const v = r.createdAt ? fmtDateTime(r.createdAt) : ""; return v ? v.split(" ").slice(1).join(" ") : "—"; })()}</small></div></td>
          <td><span class="spill ${refundOf(r) === "full" ? "ok" : refundOf(r) === "partial" ? "info" : "mute"}"><i></i>${esc(REFUND_LABEL[refundOf(r)])}</span></td>
          <td class="pur-amt"><b>${money(r.totalPiastres)}</b><small>${esc(r.partnerName || "—")}</small></td>
          <td><div class="pur-act">
            <button class="pur-view" data-open="${r.id}">${I.eye} فتح</button>
            ${dots(r.id, [
              { act: "open", label: "فتح المرتجع", icon: I.eye },
              ...(st === "draft" ? [{ act: "send", label: "إرسال للتأكيد", icon: I.check }] : []),
              ...(st === "pending" ? [{ act: "confirm", label: "تأكيد", icon: I.check }, { act: "reject", label: "رفض", icon: I.trash, danger: true }] : []),
              ...(st === "confirmed" ? [{ act: "print", label: "طباعة", icon: I.print }] : [])
            ])}
          </div></td>
        </tr>`;
      }).join("")}</tbody></table></div>`;

    // شريط التحديد + التذييل
    const bar = view.querySelector("#ret-bar");
    if (bar) {
      if (selSet.size) {
        bar.classList.add("on");
        bar.innerHTML = `<div class="pur-sel-info">${num(selSet.size)} مرتجع محدد</div>
          <div class="pur-sel-acts">
            <button class="pur-btn pri sm" id="ret-csv">${I.csv} تصدير CSV</button>
            <button class="pur-btn out sm" id="ret-copy">${I.copy} نسخ الأرقام</button>
            <button class="pur-btn ghost sm" id="ret-clear">إلغاء التحديد</button>
          </div>`;
        bar.querySelector("#ret-csv").onclick = () => exportCsv("hasad-returns",
          ["رقم المرتجع", "الفاتورة", "النوع", "الحالة", "التاريخ", "نوع الاسترداد", "المبلغ", "الطرف"],
          rows.filter((r) => selSet.has(r.id)).map((r) => [r.returnNo || "", r.invoiceNo || "",
            kindOf(r) === "sale" ? "بيع" : "مشتريات", STATUS_LABEL[statusOf(r)] || "", fmtDate(r.date),
            REFUND_LABEL[refundOf(r)], money(r.totalPiastres), r.partnerName || ""]));
        bar.querySelector("#ret-copy").onclick = () => {
          navigator.clipboard.writeText(rows.filter((r) => selSet.has(r.id)).map((r) => r.returnNo || "").join("\n"))
            .then(() => toast("اتنسخت أرقام " + selSet.size + " مرتجع"))
            .catch(() => toast("المتصفح مش سامح بالنسخ", "err"));
        };
        bar.querySelector("#ret-clear").onclick = () => { selSet.clear(); paintRows(); };
      } else { bar.classList.remove("on"); bar.innerHTML = ""; }
    }
    const footBox = view.querySelector("#ret-foot");
    if (footBox) {
      const total = rows.reduce((a, r) => a + Number(r.totalPiastres || 0), 0);
      footBox.innerHTML = `<span>عرض ${num(rows.length)} من ${num(store.returns.length)} مرتجع</span>
        <span>إجمالي المعروض ${money(total)} ج.م</span>`;
    }
    const ckAll = box.querySelector("#ret-ckall");
    if (ckAll) {
      ckAll.checked = rows.length > 0 && rows.every((r) => selSet.has(r.id));
      ckAll.onchange = () => {
        if (ckAll.checked) rows.forEach((r) => selSet.add(r.id));
        else rows.forEach((r) => selSet.delete(r.id));
        paintRows();
      };
    }
    box.querySelectorAll("[data-rck]").forEach((cb) => {
      cb.onclick = (e) => {
        e.stopPropagation();
        if (cb.checked) selSet.add(cb.dataset.rck); else selSet.delete(cb.dataset.rck);
        paintRows();
      };
    });
    box.querySelectorAll("[data-rrow]").forEach((tr) => {
      tr.onclick = (e) => {
        if (e.target.closest("button,input,select,a")) return;
        paintDoc(store.returns.find((r) => r.id === tr.dataset.rrow));
      };
    });
    bindMenus(box, (act, id) => {
      const r = store.returns.find((x) => x.id === id);
      if (!r) return;
      if (act === "open") paintDoc(r);
      if (act === "print") printReturn({ ret: r });
      if (act === "confirm") doConfirm(r);
      if (act === "reject") doReject(r);
      if (act === "send") {
        saveReturn({
          kind: kindOf(r), invoiceId: r.invoiceId, items: (r.lines || []).map((l) => ({ lineId: l.lineId, weightGrams: l.weightGrams })),
          reason: r.reason, reference: r.reference, status: "pending", user: ctx.profile, returnId: r.id
        }).then(() => toast("المرتجع اتبعت للتأكيد", "ok")).catch((err) => toastError(err));
      }
    });

    box.querySelectorAll("[data-open]").forEach((b) => {
      b.onclick = () => paintDoc(store.returns.find((r) => r.id === b.dataset.open));
    });
    box.querySelectorAll("[data-send]").forEach((b) => {
      b.onclick = async () => {
        try {
          const r = store.returns.find((x) => x.id === b.dataset.send);
          await saveReturn({
            kind: kindOf(r), invoiceId: r.invoiceId, items: (r.lines || []).map((l) => ({ lineId: l.lineId, weightGrams: l.weightGrams })),
            reason: r.reason, reference: r.reference, status: "pending", user: ctx.profile, returnId: r.id
          });
          toast("المرتجع اتبعت للتأكيد", "ok");
        } catch (err) { toastError(err); }
      };
    });
    box.querySelectorAll("[data-confirm]").forEach((b) => {
      b.onclick = () => doConfirm(store.returns.find((r) => r.id === b.dataset.confirm));
    });
    box.querySelectorAll("[data-reject]").forEach((b) => {
      b.onclick = () => doReject(store.returns.find((r) => r.id === b.dataset.reject));
    });
    box.querySelectorAll("[data-print]").forEach((b) => {
      b.onclick = () => printReturn({ ret: store.returns.find((r) => r.id === b.dataset.print) });
    });
  }

  // ================= تأكيد / رفض =================
  async function doConfirm(r) {
    const isSale = kindOf(r) === "sale";
    const w = (r.lines || []).reduce((a, l) => a + Number(l.weightGrams || 0), 0);
    const ok = await confirmSummary({
      title: "تأكيد المرتجع " + (r.returnNo || ""),
      intro: isSale
        ? "البضاعة هترجع للمخزون، وقيمة المرتجع هتتخصم من رصيد العميل، والباقي كاش من الخزنة."
        : "البضاعة هتخرج من المخزون، وقيمة المرتجع هتتخصم من رصيد المورد، والباقي تحصيل للخزنة.",
      rows: [
        { k: "الفاتورة", v: r.invoiceNo || "—" },
        { k: isSale ? "العميل" : "المورد", v: r.partnerName || "—" },
        { k: "الكمية", v: kg(w) + " كجم" },
        { k: "القيمة", v: money(r.totalPiastres) + " ج.م" }
      ],
      okText: "تأكيد المرتجع"
    });
    if (!ok) return;
    try {
      const res = await confirmReturn({ returnId: r.id, user: ctx.profile });
      toast("اتأكد المرتجع " + res.returnNo, "ok");
    } catch (err) { toastError(err); }
  }

  async function doReject(r) {
    const reason = await cancelReasonDialog("رفض المرتجع " + (r.returnNo || ""));
    if (!reason) return;
    try {
      await rejectReturn({ returnId: r.id, reason, user: ctx.profile });
      toast("المرتجع اترفض", "ok");
    } catch (err) { toastError(err); }
  }

  // ================= إنشاء مرتجع =================
  const setTitle = (t, sub) => {
    const h = el.querySelector("#ret-title"); if (h) h.textContent = t;
    const sb = el.querySelector("#ret-sub"); if (sb) sb.textContent = sub || "";
  };

  function paintNew() {
    setTitle("مرتجع بيع جديد", "من فاتورة بيع — مسودة أو للتأكيد");
    store.view = "new";
    store.draft = { kind: "sale", invoice: null, lines: [], invoiceNo: "", reference: "", reason: "" };
    headActions.innerHTML = `<button class="btn" id="ret-back">رجوع للقائمة</button>`;
    headActions.querySelector("#ret-back").onclick = () => paintList();

    view.innerHTML = `
      <div class="card" style="margin-bottom:13px">
        <div class="card-body">
          <div class="ret-new-top">
            <div class="ret-kind">
              <button class="ret-kind-btn on" data-kind="sale">مرتجع بيع</button>
              <button class="ret-kind-btn" data-kind="purchase">مرتجع مشتريات</button>
            </div>
            <div class="search" style="max-width:320px">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
              <input id="ret-inv" placeholder="رقم الفاتورة — مثال: S-0001">
            </div>
            <button class="btn primary" id="ret-find">بحث</button>
          </div>
        </div>
      </div>
      <div id="ret-doc"></div>`;

    view.querySelectorAll("[data-kind]").forEach((b) => {
      b.onclick = () => {
        setTitle(b.dataset.kind === "purchase" ? "مرتجع مشتريات جديد" : "مرتجع بيع جديد",
          b.dataset.kind === "purchase" ? "من فاتورة مشتريات — مسودة أو للتأكيد" : "من فاتورة بيع — مسودة أو للتأكيد");
        store.draft.kind = b.dataset.kind;
        view.querySelectorAll("[data-kind]").forEach((x) => x.classList.toggle("on", x === b));
        view.querySelector("#ret-inv").placeholder = store.draft.kind === "sale" ? "رقم الفاتورة — مثال: S-0001" : "رقم الفاتورة — مثال: P-0001";
        store.draft.invoice = null;
        view.querySelector("#ret-doc").innerHTML = "";
      };
    });
    view.querySelector("#ret-find").onclick = findInvoice;
    view.querySelector("#ret-inv").addEventListener("keydown", (e) => { if (e.key === "Enter") findInvoice(); });
  }

  async function findInvoice() {
    const no = view.querySelector("#ret-inv").value.trim().toUpperCase();
    const box = view.querySelector("#ret-doc");
    if (!no) return toast("اكتب رقم الفاتورة.", "err");
    box.innerHTML = `<div class="card"><div class="empty">بندوّر على الفاتورة…</div></div>`;
    try {
      const isSale = store.draft.kind === "sale";
      const snap = await getDocs(query(collection(db, isSale ? COL.sales : COL.purchases), where("invoiceNo", "==", no), limit(1)));
      if (snap.empty) {
        store.draft.invoice = null;
        box.innerHTML = `<div class="card">${emptyState("مفيش فاتورة بالرقم ده", isSale ? "راجع رقم الفاتورة من صفحة البيع." : "راجع رقم الفاتورة من صفحة المشتريات.")}</div>`;
        return;
      }
      const inv = { id: snap.docs[0].id, ...snap.docs[0].data() };
      const linesSnap = await getDocs(collection(db, isSale ? COL.sales : COL.purchases, inv.id, "lines"));
      store.draft.invoice = inv;
      store.draft.lines = linesSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const pRef = isSale ? inv.customerId : inv.supplierId;
      let bal = 0;
      if (pRef) {
        const pSnap = await getDoc(doc(db, isSale ? COL.customers : COL.suppliers, pRef));
        bal = pSnap.exists() ? Number(pSnap.data().balancePiastres || 0) : 0;
      }
      store.draft.partnerBalance = Math.max(0, bal);
      paintInvoiceDoc();
    } catch (err) {
      toastError(err);
      box.innerHTML = "";
    }
  }

  function paintInvoiceDoc() {
    const box = view.querySelector("#ret-doc");
    const d = store.draft;
    const inv = d.invoice;
    if (!inv) { box.innerHTML = ""; return; }
    const isSale = d.kind === "sale";
    const cancelled = inv.status === "cancelled";

    box.innerHTML = `
      <div class="card">
        <div class="card-head">
          <div class="card-title">فاتورة ${esc(inv.invoiceNo)}
            <span class="pill ${cancelled ? "bad" : "ok"}">${cancelled ? "ملغية" : "سارية"}</span>
            <span class="pill mute">${isSale ? "بيع" : "مشتريات"}</span>
          </div>
          <div class="muted" style="font-size:11.5px">${fmtDate(inv.date)} · ${esc(isSale ? inv.customerName || "عميل نقدي" : inv.supplierName || "بدون مورد")}</div>
        </div>
        ${cancelled ? `<div class="card-body"><div class="empty">الفاتورة ملغية — مينفعش يترجع عليها.</div></div>` : `
        <div class="table-wrap"><table class="rlines">
          <thead><tr>
            <th>الصنف</th>
            <th style="width:100px">الكمية</th>
            <th style="width:100px">المتاح للإرجاع</th>
            <th style="width:110px">سعر الكيلو</th>
            <th style="width:150px">الكمية الراجعة</th>
            <th style="width:110px">قيمة السطر</th>
          </tr></thead>
          <tbody>${d.lines.map((l) => {
            const w = Number(l.weightGrams || 0);
            const rw = Number(l.returnedWeightGrams || 0);
            const left = w - rw;
            const sackW = Number(l.sackWeightGrams || 0)
              || (Number(l.qtySacks || 0) ? Math.round(w / Number(l.qtySacks)) : 0);
            return `<tr data-line="${l.id}">
              <td class="item-name">${esc(l.itemName)}<small class="code">${esc(l.itemCode || "")}</small></td>
              <td class="num">${sackW ? (w / sackW).toFixed(2) : "—"} <small class="unit">شكارة</small></td>
              <td class="num">${left > 0 ? (sackW ? (left / sackW).toFixed(2) + " شكارة" : kg(left) + " كجم") : `<span class="pill mute">مكتمل</span>`}</td>
              <td class="num">${money(l.kiloPricePiastres)}</td>
              <td class="num">${left > 0
                ? `<span class="ret-qty-wrap"><input class="input mono ret-qty" data-ret="${l.id}" data-sack="${sackW}" data-left="${left}" data-kilo="${Number(l.kiloPricePiastres || 0)}" inputmode="decimal" value="0"><small class="unit">شكارة</small></span>`
                : `<span class="pill mute">—</span>`}</td>
              <td class="num line-amount" data-amt="${l.id}">0.00</td>
            </tr>`;
          }).join("")}</tbody>
        </table></div>
        <div class="ret-warn" id="ret-warn" style="display:none"></div>
        <div class="ret-doc-foot">
          <div class="ret-fields">
            <div class="field"><label class="lbl">${isSale ? "العميل" : "المورد"}</label>
              <input class="input" value="${esc(isSale ? inv.customerName || "عميل نقدي" : inv.supplierName || "بدون مورد")}" readonly></div>
            <div class="field"><label class="lbl">رقم مرجعي (اختياري)</label>
              <input class="input" id="ret-ref" placeholder="مثال: RMA-1024" value="${esc(d.reference || "")}"></div>
            <div class="field"><label class="lbl">تاريخ المرتجع</label>
              <input class="input" type="date" id="ret-date" value="${esc(todayISO())}"></div>
            <div class="field" style="grid-column:1/-1"><label class="lbl">سبب المرتجع <i>*</i></label>
              <input class="input" id="ret-reason" placeholder="مثال: بضاعة تالفة أو كمية زيادة" value="${esc(d.reason || "")}"></div>
          </div>
          <div class="ret-sum" id="ret-sum"></div>
        </div>
        <div class="ret-actions-bar">
          <button class="btn" id="ret-save-draft">حفظ كمسودة</button>
          <button class="btn primary" id="ret-save-pending">حفظ وإرسال للتأكيد</button>
          <button class="btn" id="ret-print-preview">طباعة</button>
        </div>`}`;

    if (cancelled) return;

    const inputs = [...box.querySelectorAll("[data-ret]")];
    const sumBox = box.querySelector("#ret-sum");

    const warnBox = box.querySelector("#ret-warn");
    function compute() {
      const picked = [];
      let weight = 0, amount = 0;
      const warns = [];
      for (const inp of inputs) {
        const sackW = Number(inp.dataset.sack || 0);
        const left = Number(inp.dataset.left || 0);
        const kilo = Number(inp.dataset.kilo || 0);
        let q = Number(String(inp.value).replace(/[,\s]/g, "")) || 0;
        const maxSacks = sackW ? left / sackW : 0;
        if (q > maxSacks) {
          q = Math.floor(maxSacks * 100) / 100;
          inp.value = String(q);
          const nmEl = inp.closest("tr") ? inp.closest("tr").querySelector(".item-name") : null;
          const nm = nmEl ? String((nmEl.childNodes[0] && nmEl.childNodes[0].nodeValue) || nmEl.textContent || "").trim() : "";
          warns.push(`أقصى كمية متاحة للإرجاع من «${nm}» هي ${q.toFixed(2)} شكارة — تم تعديل الكمية.`);
        }
        const grams = q > 0 ? Math.min(Math.round(q * sackW), left) : 0;
        const lineAmt = grams ? Math.round((grams * kilo) / 1000) : 0;
        const cell = box.querySelector(`[data-amt="${inp.dataset.ret}"]`);
        if (cell) cell.textContent = money(lineAmt);
        if (grams > 0) { picked.push({ lineId: inp.dataset.ret, weightGrams: grams }); weight += grams; amount += lineAmt; }
      }
      if (warnBox) {
        warnBox.innerHTML = warns.length ? `<b>تنبيه:</b> ${esc(warns.join(" "))}` : "";
        warnBox.style.display = warns.length ? "flex" : "none";
      }
      const offset = Math.min(Number(store.draft.partnerBalance || 0), amount);
      const cash = amount - offset;
      sumBox.innerHTML = `
        <div class="ret-sum-row"><span>الكمية الراجعة</span><b>${kg(weight)} كجم</b></div>
        <div class="ret-sum-row"><span>قيمة المرتجع</span><b>${money(amount)} ج.م</b></div>
        <div class="ret-sum-row"><span>${isSale ? "خصم من رصيد العميل" : "خصم من رصيد المورد"}</span><b>${money(offset)} ج.م</b></div>
        <div class="ret-sum-row net"><span>${isSale ? "الباقي رد كاش" : "الباقي تحصيل"}</span><b>${money(cash)} ج.م</b></div>`;
      return { picked, weight, amount };
    }
    inputs.forEach((i) => { i.oninput = compute; });
    compute();

    const readForm = () => {
      d.reference = box.querySelector("#ret-ref").value.trim();
      d.reason = box.querySelector("#ret-reason").value.trim();
      d.date = box.querySelector("#ret-date").value;
    };

    const save = async (status) => {
      readForm();
      if (!d.reason) return toast("اكتب سبب المرتجع.", "err");
      const { picked } = compute();
      if (!picked.length) return toast("حدد كمية في سطر واحد على الأقل.", "err");
      try {
        await saveReturn({
          kind: d.kind, invoiceId: inv.id, items: picked, reason: d.reason,
          reference: d.reference, status, user: ctx.profile
        });
        toast(status === "draft" ? "اتحفظ كمسودة" : "اتبعت للتأكيد", "ok");
        paintList();
      } catch (err) { toastError(err); }
    };
    box.querySelector("#ret-save-draft").onclick = () => save("draft");
    box.querySelector("#ret-save-pending").onclick = () => save("pending");
    box.querySelector("#ret-print-preview").onclick = () => {
      readForm();
      const { picked, weight, amount } = compute();
      if (!picked.length) return toast("حدد كمية الأول عشان تطبع.", "err");
      printReturn({
        ret: {
          kind: d.kind, invoiceNo: inv.invoiceNo, partnerName: isSale ? inv.customerName : inv.supplierName,
          reference: d.reference, date: d.date || todayISO(), reason: d.reason, returnNo: "—",
          totalPiastres: amount, balanceOffsetPiastres: amount, cashRefundPiastres: 0,
          lines: picked.map((p) => {
            const l = d.lines.find((x) => x.id === p.lineId);
            return { ...l, weightGrams: p.weightGrams, amountPiastres: Math.round((p.weightGrams * Number(l.kiloPricePiastres || 0)) / 1000) };
          })
        }
      });
    };
  }

  // ================= عرض مستند مرتجع =================
  function paintDoc(r) {
    if (!r) return;
    store.view = "doc";
    store.doc = r;
    const st = statusOf(r);
    const isSale = kindOf(r) === "sale";
    setTitle(isSale ? "مرتجع بيع" : "مرتجع مشتريات", (r.returnNo || "مسودة") + (r.partnerName ? " — " + r.partnerName : ""));
    const w = (r.lines || []).reduce((a, l) => a + Number(l.weightGrams || 0), 0);
    headActions.innerHTML = `<button class="btn" id="ret-back">رجوع للقائمة</button>`;
    headActions.querySelector("#ret-back").onclick = () => paintList();

    view.innerHTML = `
      <div class="card">
        <div class="card-head">
          <div class="card-title">مرتجع ${esc(r.returnNo || "بدون رقم")}
            <span class="pill ${STATUS_PILL[st]}">${esc(STATUS_LABEL[st])}</span>
            <span class="pill mute">${isSale ? "بيع" : "مشتريات"}</span>
          </div>
          <div class="muted" style="font-size:11.5px">${fmtDate(r.date)} · فاتورة ${esc(r.invoiceNo || "—")}</div>
        </div>
        <div class="stepper">
          ${[["draft", "مسودة"], ["pending", "في انتظار التأكيد"], ["confirmed", "مؤكد"]].map(([k, label], i, arr) => {
            const order = arr.findIndex(([kk]) => kk === st);
            const done = st === "rejected" ? (k === "draft") : i <= order;
            const active = st !== "rejected" && i === order;
            return `<div class="step ${done ? "done" : ""} ${active ? "on" : ""}">
              <i>${done ? "✓" : i + 1}</i><span>${esc(label)}</span>
            </div>${i < arr.length - 1 ? '<div class="step-line"></div>' : ""}`;
          }).join("")}
          ${st === "rejected" ? '<div class="step-line"></div><div class="step on bad"><i>✕</i><span>مرفوض</span></div>' : ""}
        </div>
        <div class="ret-doc-meta">
          <div><span>${isSale ? "العميل" : "المورد"}</span><b>${esc(r.partnerName || "—")}</b></div>
          <div><span>رقم مرجعي</span><b>${esc(r.reference || "—")}</b></div>
          <div><span>نوع الاسترداد</span><b>${esc(REFUND_LABEL[refundOf(r)])}</b></div>
          <div><span>الكمية</span><b>${kg(w)} كجم</b></div>
        </div>
        <div class="table-wrap"><table class="rlines">
          <thead><tr><th>الصنف</th><th style="width:110px">الكمية</th><th style="width:100px">كجم</th>
            <th style="width:110px">سعر الكيلو</th><th style="width:120px">القيمة</th></tr></thead>
          <tbody>${(r.lines || []).map((l) => {
            const lw = Number(l.weightGrams || 0);
            const sackW = Number(l.sackWeightGrams || 0);
            return `<tr>
              <td class="item-name">${esc(l.itemName)}<small class="code">${esc(l.itemCode || "")}</small></td>
              <td class="num">${sackW ? (lw / sackW).toFixed(2) : "—"} <small class="unit">شكارة</small></td>
              <td class="num">${kg(lw)}</td>
              <td class="num">${money(l.kiloPricePiastres)}</td>
              <td class="num">${money(l.amountPiastres)}</td>
            </tr>`;
          }).join("")}</tbody>
        </table></div>
        <div class="ret-warn" id="ret-warn" style="display:none"></div>
        <div class="ret-doc-foot">
          <div class="ret-fields">
            <div class="field"><label class="lbl">السبب</label><input class="input" value="${esc(r.reason || "—")}" readonly></div>
            ${r.rejectReason ? `<div class="field"><label class="lbl">سبب الرفض</label><input class="input" value="${esc(r.rejectReason)}" readonly></div>` : ""}
            <div class="field"><label class="lbl">بواسطة</label><input class="input" value="${esc(r.confirmedByName || r.createdByName || "—")}" readonly></div>
            <div class="field"><label class="lbl">آخر تحديث</label><input class="input" value="${r.updatedAt && r.updatedAt.toDate ? fmtDateTime(r.updatedAt.toDate()) : r.confirmedAt && r.confirmedAt.toDate ? fmtDateTime(r.confirmedAt.toDate()) : "—"}" readonly></div>
          </div>
          <div class="ret-sum">
            <div class="ret-sum-row"><span>${isSale ? "خصم من رصيد العميل" : "خصم من رصيد المورد"}</span><b>${money(r.balanceOffsetPiastres || 0)} ج.م</b></div>
            <div class="ret-sum-row"><span>${isSale ? "رد كاش للعميل" : "تحصيل من المورد"}</span><b>${money(r.cashRefundPiastres || 0)} ج.م</b></div>
            <div class="ret-sum-row net"><span>قيمة المرتجع</span><b>${money(r.totalPiastres || 0)} ج.م</b></div>
          </div>
        </div>
        <div class="ret-actions-bar">
          ${st === "draft" ? `<button class="btn primary" id="d-send">إرسال للتأكيد</button><button class="btn danger" id="d-del">حذف المسودة</button>` : ""}
          ${st === "pending" ? `<button class="btn primary" id="d-confirm">تأكيد</button><button class="btn" id="d-reject">رفض</button>` : ""}
          <button class="btn" id="d-print">طباعة</button>
        </div>
      </div>`;

    const q = (s) => view.querySelector(s);
    if (q("#d-send")) q("#d-send").onclick = async () => {
      try {
        await saveReturn({
          kind: kindOf(r), invoiceId: r.invoiceId,
          items: (r.lines || []).map((l) => ({ lineId: l.lineId, weightGrams: l.weightGrams })),
          reason: r.reason, reference: r.reference, status: "pending", user: ctx.profile, returnId: r.id
        });
        toast("اتبعت للتأكيد", "ok");
      } catch (err) { toastError(err); }
    };
    if (q("#d-del")) q("#d-del").onclick = async () => {
      const ok = await confirmSummary({ title: "حذف المسودة", intro: "المسودة هتتمسح خلاص.", rows: [], okText: "حذف" });
      if (!ok) return;
      try { await deleteReturn({ returnId: r.id }); toast("اتمسحت المسودة", "ok"); paintList(); } catch (err) { toastError(err); }
    };
    if (q("#d-confirm")) q("#d-confirm").onclick = () => doConfirm(r);
    if (q("#d-reject")) q("#d-reject").onclick = () => doReject(r);
    q("#d-print").onclick = () => printReturn({ ret: r });
  }

  // ================= الاشتراك في المرتجعات =================
  unsubs.push(onSnapshot(
    query(collection(db, COL.returns), orderBy("createdAt", "desc"), limit(200)),
    (snap) => {
      store.returns = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      if (store.view === "list") paintList();
    },
    (err) => { view.innerHTML = emptyState("مش قادر أجيب المرتجعات", err.message || ""); }
  ));

  paintList();
  return () => unsubs.forEach((u) => u());
}
