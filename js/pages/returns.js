// ============================================================
// المرتجعات — مرتجع فاتورة بيع (كلي أو جزئي) أو إلغاؤها من مكان واحد.
// بنكتب رقم الفاتورة، الفاتورة تظهر، وبنحدد الكمية الراجعة لكل سطر.
// ============================================================

import { db, COL, collection, onSnapshot, getDocs, query, where, limit, orderBy, doc, getDoc } from "../db.js";
import {
  esc, money, kg, num, emptyState, toast, toastError, todayISO, fmtDate, fmtDateTime,
  confirmSummary, cancelReasonDialog, parseKg
} from "../util.js";
import { returnSale, cancelSale } from "../db.js";

export async function render(el, ctx) {
  const store = { invoice: null, lines: [], log: [] };
  const unsubs = [];

  el.innerHTML = `
    <div class="page-head">
      <div>
        <div class="crumbs"><span>البيع</span><span>/</span><b>المرتجعات</b></div>
        <h1>المرتجعات <span class="sub">رجوع بضاعة من فاتورة بيع أو إلغاؤها</span></h1>
      </div>
    </div>

    <div class="card" style="margin-bottom:14px">
      <div class="card-head"><div class="card-title">ابحث برقم الفاتورة</div></div>
      <div class="filters" style="padding-top:0">
        <div class="search">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <input id="ret-q" placeholder="مثال: S-0001">
        </div>
        <button class="btn primary" id="ret-find">بحث</button>
        <button class="btn" id="ret-clear">مسح</button>
      </div>
    </div>

    <div id="ret-invoice"></div>

    <div class="card" style="margin-top:14px">
      <div class="card-head"><div class="card-title">المرتجعات المسجلة <span class="count" id="ret-count">0</span></div></div>
      <div id="ret-log"></div>
    </div>`;

  const box = el.querySelector("#ret-invoice");
  const logBox = el.querySelector("#ret-log");

  // ---------- البحث عن الفاتورة ----------
  async function find() {
    const q = el.querySelector("#ret-q").value.trim().toUpperCase();
    if (!q) return toast("اكتب رقم الفاتورة.", "err");
    box.innerHTML = `<div class="card"><div class="empty"><b>بندوّر على الفاتورة…</b></div></div>`;
    try {
      const snap = await getDocs(query(collection(db, COL.sales), where("invoiceNo", "==", q), limit(1)));
      if (snap.empty) {
        store.invoice = null; store.lines = [];
        box.innerHTML = `<div class="card">${emptyState("مفيش فاتورة بالرقم ده", "راجع رقم الفاتورة من صفحة البيع.")}</div>`;
        return;
      }
      const saleDoc = snap.docs[0];
      const sale = { id: saleDoc.id, ...saleDoc.data() };
      const linesSnap = await getDocs(collection(db, COL.sales, sale.id, "lines"));
      store.invoice = sale;
      store.lines = linesSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      paintInvoice();
    } catch (err) {
      toastError(err);
      box.innerHTML = "";
    }
  }

  // ---------- عرض الفاتورة ----------
  function paintInvoice() {
    const s = store.invoice;
    if (!s) { box.innerHTML = ""; return; }
    const cancelled = s.status === "cancelled";
    const totalReturned = store.lines.reduce((a, l) => a + Number(l.returnedWeightGrams || 0), 0);
    const anyReturned = totalReturned > 0;

    box.innerHTML = `
      <div class="card">
        <div class="card-head">
          <div class="card-title">فاتورة ${esc(s.invoiceNo)} <span class="pill ${cancelled ? "bad" : "ok"}">${cancelled ? "ملغية" : "سارية"}</span></div>
          <div class="muted" style="font-size:11.5px">${fmtDate(s.date)} · ${esc(s.customerName || "—")}</div>
        </div>
        <div class="table-wrap"><table class="rlines">
          <thead><tr>
            <th>الصنف</th>
            <th style="width:96px">الكمية</th>
            <th style="width:110px">الوزن</th>
            <th style="width:110px">سعر الكيلو</th>
            <th style="width:120px">إجمالي السطر</th>
            <th style="width:120px">اترجع سابقًا</th>
            <th style="width:120px">كمية المرتجع</th>
          </tr></thead>
          <tbody>
            ${store.lines.map((l) => {
              const w = Number(l.weightGrams || 0);
              const rw = Number(l.returnedWeightGrams || 0);
              const left = w - rw;
              const sackW = Number(l.sackWeightGrams || 0) || 0;
              const leftSacks = sackW ? left / sackW : 0;
              return `<tr data-line="${l.id}">
                <td class="item-name">${esc(l.itemName)}<small class="code">${esc(l.itemCode || "")}</small></td>
                <td class="num">${sackW ? (w / sackW).toFixed(2) : "—"} <small class="unit">شكارة</small></td>
                <td class="num">${kg(w)} <small class="unit">كجم</small></td>
                <td class="num">${money(l.kiloPricePiastres)}</td>
                <td class="num">${money(l.totalPiastres)}</td>
                <td class="num">${rw ? kg(rw) + " كجم" : "—"}</td>
                <td class="num">
                  ${cancelled || left <= 0
                    ? `<span class="pill mute">${left <= 0 ? "مكتمل" : "—"}</span>`
                    : `<input class="input mono ret-qty" data-ret="${l.id}" inputmode="decimal" value="0" aria-label="كمية المرتجع بالشكارة" style="height:30px;text-align:center">
                       <small class="unit">من ${sackW ? leftSacks.toFixed(2) : kg(left)}</small>`}
                </td>
              </tr>`;
            }).join("")}
          </tbody>
        </table></div>

        ${cancelled ? `
          <div class="filters" style="padding-top:0">
            <div class="muted" style="font-size:12px">الفاتورة ملغية — ${esc(s.cancelReason || "")}</div>
          </div>` : `
          <div class="filters" style="padding-top:0">
            <div class="search" style="flex:1">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 12h16M12 4v16"/></svg>
              <input id="ret-reason" placeholder="سبب المرتجع أو الإلغاء (مطلوب)">
            </div>
            <button class="btn primary" id="ret-do">تنفيذ المرتجع</button>
            <button class="btn danger" id="ret-cancel">إلغاء الفاتورة بالكامل</button>
          </div>
          <div class="ret-preview" id="ret-preview"></div>`}
      </div>`;

    if (cancelled) return;

    const preview = box.querySelector("#ret-preview");
    const qtyInputs = [...box.querySelectorAll("[data-ret]")];

    // معاينة على طول: الكمية × سعر الكيلو
    function lineInfo(id) {
      const l = store.lines.find((x) => x.id === id);
      const sackW = Number(l.sackWeightGrams || 0) || 0;
      const left = Number(l.weightGrams || 0) - Number(l.returnedWeightGrams || 0);
      return { l, sackW, left };
    }
    function paintPreview() {
      let amount = 0;
      let weight = 0;
      for (const inp of qtyInputs) {
        const { l, sackW, left } = lineInfo(inp.dataset.ret);
        const q = Number(String(inp.value).replace(/[,\s]/g, "")) || 0;
        if (q <= 0) continue;
        const grams = Math.min(Math.round(q * sackW), left);
        weight += grams;
        amount += Math.round((grams * Number(l.kiloPricePiastres || 0)) / 1000);
      }
      preview.innerHTML = weight > 0
        ? `<div class="kv" style="padding:10px 16px;border-top:1px solid var(--line)">
             <span style="color:var(--ink-3)">المرتجع: ${kg(weight)} كجم</span>
             <b style="font-variant-numeric:tabular-nums">${money(amount)} ج.م</b>
           </div>`
        : `<div class="kv" style="padding:10px 16px;border-top:1px solid var(--line)">
             <span style="color:var(--ink-3)">اكتب الكمية الراجعة في السطور فوق</span><b></b>
           </div>`;
    }
    qtyInputs.forEach((inp) => { inp.oninput = paintPreview; });
    paintPreview();

    // ---------- تنفيذ المرتجع ----------
    box.querySelector("#ret-do").onclick = async () => {
      const reason = box.querySelector("#ret-reason").value.trim();
      if (!reason) return toast("اكتب سبب المرتجع.", "err");
      const items = [];
      let amount = 0, weight = 0;
      for (const inp of qtyInputs) {
        const { l, sackW, left } = lineInfo(inp.dataset.ret);
        const q = Number(String(inp.value).replace(/[,\s]/g, "")) || 0;
        if (q <= 0) continue;
        const grams = Math.min(Math.round(q * sackW), left);
        if (grams <= 0) continue;
        if (q * sackW > left + 1) return toast("كمية أكبر من المتبقي في " + l.itemName + ".", "err");
        items.push({ lineId: l.id, weightGrams: grams });
        weight += grams;
        amount += Math.round((grams * Number(l.kiloPricePiastres || 0)) / 1000);
      }
      if (!items.length) return toast("حدد كمية في سطر واحد على الأقل.", "err");

      const ok = await confirmSummary({
        title: "تأكيد المرتجع — فاتورة " + s.invoiceNo,
        intro: "البضاعة هترجع للمخزون، وقيمة المرتجع هتتخصم من حساب العميل (والباقي كاش من الخزنة).",
        rows: [
          { k: "الكمية الراجعة", v: kg(weight) + " كجم" },
          { k: "قيمة المرتجع", v: money(amount) + " ج.م" },
          { k: "السبب", v: reason }
        ],
        okText: "تنفيذ المرتجع"
      });
      if (!ok) return;
      try {
        const res = await returnSale({ saleId: s.id, items, reason, user: ctx.profile });
        toast("تم تسجيل المرتجع " + res.returnNo, "ok");
        await find();
      } catch (err) { toastError(err); }
    };

    // ---------- إلغاء الفاتورة ----------
    box.querySelector("#ret-cancel").onclick = async () => {
      const reason = await cancelReasonDialog("إلغاء فاتورة بيع " + s.invoiceNo);
      if (!reason) return;
      try {
        await cancelSale({ saleId: s.id, reason }, ctx.profile);
        toast("تم إلغاء الفاتورة وعكس أثرها", "ok");
        await find();
      } catch (err) { toastError(err); }
    };
  }

  // ---------- سجل المرتجعات ----------
  unsubs.push(onSnapshot(
    query(collection(db, COL.returns), orderBy("createdAt", "desc"), limit(50)),
    (snap) => {
      store.log = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      el.querySelector("#ret-count").textContent = store.log.length;
      if (!store.log.length) {
        logBox.innerHTML = emptyState("مفيش مرتجعات لسه", "أول مرتجع هيتسجل هنا بكل تفاصيله.");
        return;
      }
      logBox.innerHTML = `
        <div class="table-wrap"><table class="itable rlog">
          <thead><tr>
            <th style="width:90px">المرتجع</th>
            <th style="width:100px">التاريخ</th>
            <th style="width:100px">الفاتورة</th>
            <th>العميل</th>
            <th style="width:110px">الكمية</th>
            <th style="width:120px">القيمة</th>
            <th style="width:130px">من الرصيد / كاش</th>
            <th style="width:120px">بواسطة</th>
          </tr></thead>
          <tbody>
            ${store.log.map((r) => {
              const w = (r.lines || []).reduce((a, x) => a + Number(x.weightGrams || 0), 0);
              return `<tr>
                <td class="code">${esc(r.returnNo || "")}</td>
                <td class="num">${fmtDate(r.date)}</td>
                <td class="code">${esc(r.invoiceNo || "")}</td>
                <td class="item-name">${esc(r.customerName || "—")}</td>
                <td class="num">${kg(w)} <small class="unit">كجم</small></td>
                <td class="num">${money(r.totalPiastres)}</td>
                <td class="num">${money(r.balanceOffsetPiastres)} / ${money(r.cashRefundPiastres)}</td>
                <td class="muted">${esc(r.createdByName || "—")}</td>
              </tr>`;
            }).join("")}
          </tbody>
        </table></div>`;
    },
    (err) => { logBox.innerHTML = emptyState("مش قادر أجيب سجل المرتجعات", err.message || ""); }
  ));

  el.querySelector("#ret-find").onclick = find;
  el.querySelector("#ret-clear").onclick = () => {
    el.querySelector("#ret-q").value = "";
    store.invoice = null; store.lines = [];
    box.innerHTML = "";
  };
  el.querySelector("#ret-q").addEventListener("keydown", (e) => { if (e.key === "Enter") find(); });

  // لو جاي من فاتورة بيع، بنجيب رقمها ونبحث على طول
  try {
    const pre = sessionStorage.getItem("hasad-return-invoice");
    if (pre) {
      sessionStorage.removeItem("hasad-return-invoice");
      el.querySelector("#ret-q").value = pre;
      find();
    }
  } catch (e) { /* مش مهم */ }

  return () => unsubs.forEach((u) => u());
}
