// ============================================================
// الفواتير المعلقة — فواتير مبيعات ومشتريات متوقفة زي ما هي.
// التعليق مبيلمسش المخزون ولا الخزنة ولا الأرصدة: بتتحفظ بتفاصيلها وبس،
// وتتنفّذ بعدين من هنا زي أي حفظ عادي.
// ============================================================

import {
  db, COL, collection, onSnapshot, orderBy, doc, getDoc
} from "../db.js?b=2026-12-30b";
import {
  esc, money, num, emptyState, toast, toastError, fmtDate, fmtDateTime,
  confirmSummary, confirmBox
} from "../util.js?b=2026-12-30b";
import { createSale, receivePurchase, deleteParkedInvoice, canSellRole, canBuyRole } from "../db.js?b=2026-12-30b";
import { head, kpi, kpiWrap, nav, dots, bindMenus, spill, exportCsv, I } from "../listui.js?b=2026-12-30b";

const KIND_LABEL = { sale: "فاتورة مبيعات", purchase: "فاتورة مشتريات" };

export async function render(el, ctx) {
  const canSell = canSellRole(ctx.profile);
  const canBuy = canBuyRole(ctx.profile);
  const store = { drafts: [], tab: canSell ? "sale" : "purchase", q: "" };
  const unsubs = [];

  el.innerHTML = `
    ${head({
      crumbs: ["العمليات", "الفواتير المعلقة"],
      title: "الفواتير المعلقة",
      sub: "فواتير متوقفة زي ما هي — تتنفّذ في أي وقت من غير ما تتكتب تاني.",
      actions: ""
    })}
    <div id="kstats"></div>
    <div id="p-nav"></div>
    <div class="pur-filters">
      <label class="pur-f q"><span>بحث</span><div class="pur-in">${I.search}<input id="pq" placeholder="ابحث بالعميل أو المورد أو المخزن…"></div></label>
      <button class="pur-reset" id="p-reset" title="إعادة ضبط البحث">${I.reset}</button>
    </div>
    <div class="pur-card">
      <div class="pur-bar" id="p-bar"></div>
      <div id="plist"></div>
      <div class="pur-foot" id="p-foot"></div>
    </div>`;

  const listBox = el.querySelector("#plist");
  const statsBox = el.querySelector("#kstats");

  const ofTab = (kind) => store.drafts.filter((d) => d.kind === kind);

  function paint() {
    const saleList = ofTab("sale");
    const purList = ofTab("purchase");
    const sum = (arr) => arr.reduce((a, d) => a + Number((d.totals && d.totals.net) || 0), 0);
    const oldestDays = () => {
      let oldest = 0;
      store.drafts.forEach((d) => {
        const t = d.parkedAt && d.parkedAt.toMillis ? d.parkedAt.toMillis() : 0;
        if (t && (!oldest || t < oldest)) oldest = t;
      });
      return oldest ? Math.max(0, Math.floor((Date.now() - oldest) / 86400000)) : 0;
    };
    statsBox.innerHTML = kpiWrap([
      kpi({ tone: "a", label: "فواتير مبيعات معلقة", value: num(saleList.length), sub: `بقيمة ${money(sum(saleList))} ج.م`, icon: I.doc }),
      kpi({ tone: "e", label: "فواتير مشتريات معلقة", value: num(purList.length), sub: `بقيمة ${money(sum(purList))} ج.م`, icon: I.wallet }),
      kpi({ tone: "b", label: "إجمالي المعلقة", value: num(store.drafts.length), sub: "مفيش أثر على المخزون أو الخزنة", icon: I.clock }),
      kpi({ tone: "c", label: "قيمة المعلقة", value: money(sum(saleList) + sum(purList)), sub: "ج.م متوقفة على التنفيذ", icon: I.wallet }),
      kpi({ tone: "d", label: "أقدم معلقة", value: num(oldestDays()) + " يوم", sub: "من تاريخ التعليق", icon: I.alert })
    ]);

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
      <div class="table-wrap"><table class="pur-table">
        <thead><tr>
          <th>${store.tab === "sale" ? "العميل" : "المورد"}</th>
          <th style="width:140px">المخزن</th>
          <th style="width:110px">تاريخ الفاتورة</th>
          <th style="width:90px">السطور</th>
          <th style="width:130px">الإجمالي</th>
          <th style="width:150px">وقت التعليق</th>
          <th style="width:110px"></th>
        </tr></thead>
        <tbody>
          ${rows.map((d) => {
            const h = d.header || {};
            const party = store.tab === "sale" ? (h.customerName || "عميل نقدي") : (h.supplierName || "بدون مورد");
            const pay = { cash: "نقدي", credit: "آجل", partial: "دفعة" }[h.paymentType] || "آجل";
            return `<tr class="pur-row" data-row="${d.id}">
              <td class="pur-sup"><b>${esc(party)}</b><small>${esc(KIND_LABEL[d.kind] || "")} · ${esc(pay)}</small></td>
              <td class="pur-by">${esc(h.warehouseName || "—")}</td>
              <td><div class="cell-when"><b>${fmtDate(h.date)}</b><small>${(() => { const v = d.parkedAt ? fmtDateTime(d.parkedAt) : ""; return v ? v.split(" ").slice(1).join(" ") : "—"; })()}</small></div></td>
              <td class="pur-num">${num((d.lines || []).length)}</td>
              <td class="pur-amt"><b>${money((d.totals && d.totals.net) || 0)}</b><small>ج.م</small></td>
              <td class="pur-doc"><b style="font-weight:600;font-size:11.5px">${fmtDateTime(d.parkedAt)}</b><small>${esc(d.parkedByName || "")}</small></td>
              <td><div class="pur-act">
                <button class="pur-view" data-exec="${d.id}">${I.check} تنفيذ</button>
                ${dots(d.id, [
                  { act: "open", label: "فتح في شاشتها", icon: I.eye },
                  { act: "exec", label: "تنفيذ الفاتورة", icon: I.check },
                  { act: "del", label: "حذف", icon: I.trash, danger: true }
                ])}
              </div></td>
            </tr>`;
          }).join("")}
        </tbody>
      </table></div>`;

    bindMenus(listBox, (act, id) => {
      const d = store.drafts.find((x) => x.id === id);
      if (!d) return;
      if (act === "open") openInScreen(d);
      if (act === "exec") executeDirect(d);
      if (act === "del") doDelete(d);
    });
    listBox.querySelectorAll("[data-row]").forEach((tr) => {
      tr.onclick = (e) => {
        if (e.target.closest("button,input,select,a")) return;
        openInScreen(store.drafts.find((x) => x.id === tr.dataset.row));
      };
    });
    const pfoot = el.querySelector("#p-foot");
    if (pfoot) {
      const total = rows.reduce((a, d) => a + Number((d.totals && d.totals.net) || 0), 0);
      pfoot.innerHTML = `<span>عرض ${num(rows.length)} من ${num(store.drafts.length)} فاتورة</span>
        <span>إجمالي المعروض ${money(total)} ج.م</span>`;
    }
    listBox.querySelectorAll("[data-exec]").forEach((b) => {
      b.onclick = () => executeDirect(store.drafts.find((d) => d.id === b.dataset.exec));
    });
    listBox.querySelectorAll("[data-del]").forEach((b) => {
      b.onclick = () => doDelete(store.drafts.find((x) => x.id === b.dataset.del));
    });
  }

  async function doDelete(d) {
    if (!d) return;
    const ok = await confirmBox(
      "الفاتورة هتتشال من القائمة نهائي. مفيش أي أثر على المخزون أو الخزنة لأنها ما اتنفذتش.",
      { title: "حذف فاتورة معلقة", okText: "حذف", danger: true }
    );
    if (!ok) return;
    try {
      await deleteParkedInvoice(d.id);
      toast("تم حذف الفاتورة المعلقة", "ok");
    } catch (err) { toastError(err); }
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

  const navBox = el.querySelector("#p-nav");
  navBox.innerHTML = nav([
    ...(canSell ? [{ k: "sale", label: "فواتير مبيعات" }] : []),
    ...(canBuy ? [{ k: "purchase", label: "فواتير مشتريات" }] : [])
  ], store.tab);
  navBox.querySelectorAll("[data-nav]").forEach((b) => {
    b.onclick = () => {
      store.tab = b.dataset.nav;
      navBox.querySelectorAll("[data-nav]").forEach((x) => x.classList.toggle("on", x === b));
      paint();
    };
  });
  el.querySelector("#pq").addEventListener("input", (e) => { store.q = e.target.value; paint(); });
  el.querySelector("#p-reset").onclick = () => { store.q = ""; el.querySelector("#pq").value = ""; paint(); };

  return () => unsubs.forEach((u) => u());
}
