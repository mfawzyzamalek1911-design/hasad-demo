// ============================================================
// المرتجعات — قائمة بتابات وفلاتر + إنشاء مرتجع من فاتورة بيع أو مشتريات.
// المسار: مسودة ← في انتظار التأكيد ← مؤكد أو مرفوض.
// المؤكد بس هو اللي بيحرّك المخزون والخزنة ورصيد الطرف التاني.
// ============================================================

import {
  db, COL, collection, onSnapshot, getDocs, query, where, limit, orderBy, doc, getDoc,
  saveReturn, confirmReturn, rejectReturn, deleteReturn
} from "../db.js";
import {
  esc, money, kg, num, emptyState, toast, toastError, todayISO, fmtDate, fmtDateTime,
  confirmSummary, cancelReasonDialog, openModal
} from "../util.js";
import { printReturn } from "../print.js";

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
    <div class="page-head">
      <div>
        <div class="crumbs"><span>البيع</span><span>/</span><b>المرتجعات</b></div>
        <h1 id="ret-title">المرتجعات</h1>
        <div class="ret-head-sub" id="ret-sub">بيع ومشتريات</div>
      </div>
      <div class="head-actions" id="ret-head-actions"></div>
    </div>
    <div id="ret-view"></div>`;

  const view = el.querySelector("#ret-view");
  const headActions = el.querySelector("#ret-head-actions");

  // ================= القائمة =================
  function paintList() {
    setTitle("المرتجعات", "بيع ومشتريات");
    store.view = "list";
    store.doc = null;
    headActions.innerHTML = `<button class="btn primary" id="ret-new">+ إنشاء مرتجع</button>`;
    headActions.querySelector("#ret-new").onclick = () => paintNew();

    const counts = { all: store.returns.length, draft: 0, pending: 0, confirmed: 0, rejected: 0 };
    store.returns.forEach((r) => { counts[statusOf(r)] = (counts[statusOf(r)] || 0) + 1; });

    view.innerHTML = `
      <div class="ret-tabs">
        ${TABS.map((t) => `<button class="ret-tab ${store.tab === t.k ? "on" : ""}" data-tab="${t.k}">
          ${esc(t.label)} <span class="count">${num(counts[t.k] || 0)}</span></button>`).join("")}
      </div>

      <div class="card">
        <div class="card-head">
          <div class="card-title">قائمة المرتجعات <span class="count" id="ret-shown">0</span></div>
        </div>
        <div class="ret-filters">
          <div class="search">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
            <input id="ret-q" placeholder="ابحث برقم المرتجع أو الفاتورة أو الاسم…" value="${esc(store.q)}">
          </div>
          <label class="ret-date"><span>من</span><input class="input" type="date" id="ret-from" value="${esc(store.from)}"></label>
          <label class="ret-date"><span>إلى</span><input class="input" type="date" id="ret-to" value="${esc(store.to)}"></label>
          <select class="sel" id="ret-refund">
            <option value="all">كل أنواع الاسترداد</option>
            <option value="full" ${store.refund === "full" ? "selected" : ""}>كلي</option>
            <option value="partial" ${store.refund === "partial" ? "selected" : ""}>جزئي</option>
            <option value="none" ${store.refund === "none" ? "selected" : ""}>بدون استرداد</option>
          </select>
        </div>
        <div id="ret-table"></div>
      </div>`;

    view.querySelectorAll("[data-tab]").forEach((b) => {
      b.onclick = () => { store.tab = b.dataset.tab; paintList(); };
    });
    view.querySelector("#ret-q").oninput = (e) => { store.q = e.target.value.trim(); paintRows(); };
    view.querySelector("#ret-from").onchange = (e) => { store.from = e.target.value; paintRows(); };
    view.querySelector("#ret-to").onchange = (e) => { store.to = e.target.value; paintRows(); };
    view.querySelector("#ret-refund").onchange = (e) => { store.refund = e.target.value; paintRows(); };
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

  function paintRows() {
    const rows = filtered();
    const box = view.querySelector("#ret-table");
    view.querySelector("#ret-shown").textContent = rows.length;
    if (!rows.length) {
      box.innerHTML = emptyState(
        store.returns.length ? "مفيش مرتجعات بالفلتر ده" : "مفيش مرتجعات لسه",
        store.returns.length ? "جرّب تاب تاني أو وسّع مدى التاريخ." : "اضغط «إنشاء مرتجع» وابدأ برقم الفاتورة."
      );
      return;
    }
    box.innerHTML = `<div class="table-wrap"><table class="itable ret-table">
      <thead><tr>
        <th style="width:130px">رقم المرتجع</th>
        <th style="width:130px">الحالة</th>
        <th style="width:110px">التاريخ</th>
        <th style="width:120px">نوع الاسترداد</th>
        <th style="width:120px">مبلغ الاسترداد</th>
        <th style="width:170px">إجراءات</th>
      </tr></thead>
      <tbody>${rows.map((r) => {
        const st = statusOf(r);
        const isSale = kindOf(r) === "sale";
        return `<tr>
          <td>
            <div class="code">${esc(r.returnNo || "—")}</div>
            <small class="code" style="opacity:.7">${isSale ? "بيع" : "مشتريات"} · ${esc(r.invoiceNo || "")}</small>
          </td>
          <td><span class="pill ${STATUS_PILL[st] || "mute"}">${esc(STATUS_LABEL[st] || st)}</span></td>
          <td class="num">${fmtDate(r.date)}</td>
          <td><span class="pill ${refundOf(r) === "full" ? "ok" : refundOf(r) === "partial" ? "info" : "mute"}">${esc(REFUND_LABEL[refundOf(r)])}</span></td>
          <td class="num">${money(r.totalPiastres)} <small class="unit">ج.م</small></td>
          <td>
            <div class="ret-actions">
              <button class="mini" data-open="${r.id}">فتح</button>
              ${st === "draft" ? `<button class="mini" data-send="${r.id}">إرسال للتأكيد</button>` : ""}
              ${st === "pending" ? `<button class="mini" data-confirm="${r.id}">تأكيد</button>
                <button class="mini" data-reject="${r.id}">رفض</button>` : ""}
              ${st === "confirmed" ? `<button class="mini" data-print="${r.id}">طباعة</button>` : ""}
            </div>
          </td>
        </tr>`;
      }).join("")}</tbody></table></div>`;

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
