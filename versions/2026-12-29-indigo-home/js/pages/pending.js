// ============================================================
// الفواتير المعلقة — فواتير مبيعات ومشتريات متوقفة زي ما هي.
// التعليق مبيلمسش المخزون ولا الخزنة ولا الأرصدة: بتتحفظ بتفاصيلها وبس،
// وتتنفّذ بعدين من هنا زي أي حفظ عادي.
// ============================================================

import {
  db, COL, collection, onSnapshot, orderBy, doc, getDoc
} from "../db.js";
import {
  esc, money, num, emptyState, toast, toastError, fmtDate, fmtDateTime,
  confirmSummary, confirmBox
} from "../util.js";
import { createSale, receivePurchase, deleteParkedInvoice, canSellRole, canBuyRole } from "../db.js";

const KIND_LABEL = { sale: "فاتورة مبيعات", purchase: "فاتورة مشتريات" };

export async function render(el, ctx) {
  const canSell = canSellRole(ctx.profile);
  const canBuy = canBuyRole(ctx.profile);
  const store = { drafts: [], tab: canSell ? "sale" : "purchase", q: "" };
  const unsubs = [];

  el.innerHTML = `
    <div class="page-head">
      <div>
        <div class="crumbs"><span>العمليات</span><span>/</span><b>الفواتير المعلقة</b></div>
        <h1>الفواتير المعلقة <span class="sub">فواتير متوقفة زي ما هي — تتنفّذ في أي وقت من غير ما تتكتب تاني</span></h1>
      </div>
    </div>
    <div class="stats" id="kstats"></div>
    <div class="card">
      <div class="filters">
        <div class="chips">
          ${canSell ? `<button class="chip ${store.tab === "sale" ? "on" : ""}" id="tab-sale">فواتير مبيعات</button>` : ""}
          ${canBuy ? `<button class="chip ${store.tab === "purchase" ? "on" : ""}" id="tab-purchase">فواتير مشتريات</button>` : ""}
        </div>
        <div class="search">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <input id="pq" placeholder="ابحث بالعميل أو المورد أو المخزن…">
        </div>
      </div>
      <div id="plist"></div>
    </div>`;

  const listBox = el.querySelector("#plist");
  const statsBox = el.querySelector("#kstats");

  const ofTab = (kind) => store.drafts.filter((d) => d.kind === kind);

  function paint() {
    const saleList = ofTab("sale");
    const purList = ofTab("purchase");
    const sum = (arr) => arr.reduce((a, d) => a + Number((d.totals && d.totals.net) || 0), 0);
    statsBox.innerHTML = `
      <div class="card stat"><div class="si g">
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M20.6 12.6 12 21.2l-9.2-9.2V4h8l9.8 8.6z"/><circle cx="7.5" cy="7.5" r="1.3"/></svg></div>
        <div><div class="k">فواتير مبيعات معلقة</div><div class="v">${num(saleList.length)}</div>
          <div class="trend">بقيمة ${money(sum(saleList))} ج.م</div></div></div>
      <div class="card stat"><div class="si b">
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 2h12v20l-3-2-2 2-2-2-2 2-3-2V2z"/><path d="M9 8h6M9 12h6"/></svg></div>
        <div><div class="k">فواتير مشتريات معلقة</div><div class="v">${num(purList.length)}</div>
          <div class="trend">بقيمة ${money(sum(purList))} ج.م</div></div></div>
      <div class="card stat"><div class="si p">
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 8v5l3 2"/><circle cx="12" cy="12" r="9"/></svg></div>
        <div><div class="k">إجمالي المعلقة</div><div class="v">${num(store.drafts.length)}</div>
          <div class="trend">مفيش أثر على المخزون أو الخزنة</div></div></div>`;

    const q = store.q.trim().toLowerCase();
    let rows = ofTab(store.tab);
    if (q) {
      rows = rows.filter((d) => {
        const h = d.header || {};
        const hay = [h.customerName, h.supplierName, h.warehouseName, d.parkedByName].join(" ").toLowerCase();
        return hay.includes(q);
      });
    }
    rows.sort((a, b) => {
      const at = a.parkedAt && a.parkedAt.toMillis ? a.parkedAt.toMillis() : 0;
      const bt = b.parkedAt && b.parkedAt.toMillis ? b.parkedAt.toMillis() : 0;
      return bt - at;
    });

    if (!rows.length) {
      listBox.innerHTML = emptyState(
        store.tab === "sale" ? "مفيش فواتير مبيعات معلقة" : "مفيش فواتير مشتريات معلقة",
        "لما توقف فاتورة من شاشة البيع أو المشتريات اضغط «تعليق» وهتلاقيها هنا."
      );
      return;
    }

    listBox.innerHTML = `
      <div class="table-wrap"><table class="itable">
        <thead><tr>
          <th>${store.tab === "sale" ? "العميل" : "المورد"}</th>
          <th style="width:140px">المخزن</th>
          <th style="width:96px">تاريخ الفاتورة</th>
          <th style="width:90px">السطور</th>
          <th style="width:120px">الإجمالي</th>
          <th style="width:150px">وقت التعليق</th>
          <th style="width:250px">إجراءات</th>
        </tr></thead>
        <tbody>
          ${rows.map((d) => {
            const h = d.header || {};
            const party = store.tab === "sale" ? (h.customerName || "عميل نقدي") : (h.supplierName || "بدون مورد");
            return `<tr data-row="${d.id}">
              <td class="item-name">${esc(party)}<small class="code">${esc(KIND_LABEL[d.kind] || "")}${h.paymentType ? " · " + esc({ cash: "نقدي", credit: "آجل", partial: "دفعة" }[h.paymentType] || h.paymentType) : ""}</small></td>
              <td class="wh">${esc(h.warehouseName || "—")}</td>
              <td class="num">${fmtDate(h.date)}</td>
              <td class="num">${num((d.lines || []).length)}</td>
              <td class="num"><b>${money((d.totals && d.totals.net) || 0)}</b></td>
              <td class="muted" style="font-size:11px">${fmtDateTime(d.parkedAt)}<br>${esc(d.parkedByName || "")}</td>
              <td style="white-space:nowrap">
                <button class="mini" data-open="${d.id}">فتح</button>
                <button class="mini" data-exec="${d.id}">تنفيذ</button>
                <button class="mini" data-del="${d.id}">حذف</button>
              </td>
            </tr>`;
          }).join("")}
        </tbody>
      </table></div>`;

    listBox.querySelectorAll("[data-open]").forEach((b) => {
      b.onclick = () => openInScreen(store.drafts.find((d) => d.id === b.dataset.open));
    });
    listBox.querySelectorAll("[data-exec]").forEach((b) => {
      b.onclick = () => executeDirect(store.drafts.find((d) => d.id === b.dataset.exec));
    });
    listBox.querySelectorAll("[data-del]").forEach((b) => {
      b.onclick = async () => {
        const d = store.drafts.find((x) => x.id === b.dataset.del);
        const ok = await confirmBox(
          "الفاتورة هتتشال من القائمة نهائي. مفيش أي أثر على المخزون أو الخزنة لأنها ما اتنفذتش.",
          { title: "حذف فاتورة معلقة", okText: "حذف", danger: true }
        );
        if (!ok) return;
        try {
          await deleteParkedInvoice(d.id);
          toast("تم حذف الفاتورة المعلقة", "ok");
        } catch (err) { toastError(err); }
      };
    });
  }

  // فتح الفاتورة في شاشتها (البضاعة والسطور زي ما هي) وبعد الحفظ المسودة بتتشال
  function openInScreen(d) {
    if (!d) return;
    try { sessionStorage.setItem("hasad-open-draft", d.id); } catch (e) { /* مش مهم */ }
    location.hash = d.kind === "sale" ? "#/sales" : "#/purchases";
  }

  // تنفيذ مباشر: نفس الحفظ العادي بالظبط، بمراجعة قبل التأكيد
  async function executeDirect(d) {
    if (!d) return;
    const h = d.header || {};
    const lines = (d.lines || []).map((l) => ({ ...l }));
    const isSale = d.kind === "sale";
    const ok = await confirmSummary({
      title: "تنفيذ " + (KIND_LABEL[d.kind] || "") + " معلقة",
      intro: isSale
        ? "هيتم تسجيل الفاتورة دلوقتي: المخزون هيتخصم، والخزنة ورصيد العميل هيتحدّثوا زي أي بيع عادي."
        : "هيتم ترحيل الفاتورة دلوقتي: المخزون هيزيد، والخزنة ورصيد المورد هيتحدّثوا زي أي استلام عادي.",
      rows: [
        { k: isSale ? "العميل" : "المورد", v: (isSale ? h.customerName : h.supplierName) || "—" },
        { k: "المخزن", v: h.warehouseName || "—" },
        { k: "التاريخ", v: fmtDate(h.date) },
        { k: "عدد السطور", v: num(lines.length) },
        { k: "الإجمالي", v: money((d.totals && d.totals.net) || 0) + " ج.م" },
        { k: "طريقة الدفع", v: { cash: "نقدي", credit: "آجل", partial: "دفعة" }[h.paymentType] || "آجل" }
      ],
      okText: "تنفيذ الفاتورة"
    });
    if (!ok) return;
    try {
      if (isSale) {
        await createSale({
          header: {
            customerId: h.customerId || "",
            customerName: h.customerName || "عميل نقدي",
            paymentType: h.paymentType || "cash",
            paidPiastres: Number((d.totals && d.totals.paid) || 0),
            discountPiastres: Number((d.totals && d.totals.discount) || 0),
            date: h.date,
            note: h.note || ""
          },
          lines,
          user: ctx.profile
        });
      } else {
        await receivePurchase({
          header: {
            supplierId: h.supplierId || "",
            supplierName: h.supplierName || "",
            warehouseId: h.warehouseId || "",
            warehouseName: h.warehouseName || "",
            date: h.date,
            paymentType: h.paymentType || "credit",
            paidPiastres: Number((d.totals && d.totals.paid) || 0),
            discountPiastres: Number((d.totals && d.totals.discount) || 0),
            taxPiastres: Number((d.totals && d.totals.tax) || 0),
            note: h.note || ""
          },
          lines,
          user: ctx.profile
        });
      }
      await deleteParkedInvoice(d.id);
      toast("تم تنفيذ الفاتورة المعلقة", "ok");
    } catch (err) { toastError(err); }
  }

  unsubs.push(onSnapshot(collection(db, COL.drafts), (snap) => {
    store.drafts = snap.docs.map((x) => ({ id: x.id, ...x.data() }));
    paint();
  }));

  el.querySelector("#tab-sale").onclick = () => {
    store.tab = "sale";
    el.querySelector("#tab-sale").classList.add("on");
    el.querySelector("#tab-purchase").classList.remove("on");
    paint();
  };
  el.querySelector("#tab-purchase").onclick = () => {
    store.tab = "purchase";
    el.querySelector("#tab-purchase").classList.add("on");
    el.querySelector("#tab-sale").classList.remove("on");
    paint();
  };
  el.querySelector("#pq").addEventListener("input", (e) => { store.q = e.target.value; paint(); });

  return () => unsubs.forEach((u) => u());
}
