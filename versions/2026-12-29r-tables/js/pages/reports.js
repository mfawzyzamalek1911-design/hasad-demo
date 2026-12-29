// ============================================================
// التقارير — مبيعات فترة، مشتريات فترة، مخزون حالي، أرصدة، وأرباح تقديرية.
// التقرير بيتقري من الفواتير المسجلة في الفترة المختارة.
// ============================================================

import {
  db, COL, collection, getDocs, query, where, onSnapshot, isAdmin, stockValueOf, avgCostOf,
  itemUnits, itemUnit, itemDefaultUnit, qtyInUnit
} from "../db.js";
import {
  esc, money, kg, num, fmtDate, fmtDateTime, todayISO, firstOfMonthISO, emptyState, toast, toastError
} from "../util.js";

const PAY_LABEL = { cash: "نقدي", credit: "آجل", partial: "دفعة" };

export async function render(el, ctx) {
  const admin = isAdmin(ctx.profile);
  let unsubs = [];
  const store = { items: [], stock: {}, suppliers: [], customers: [] };

  el.innerHTML = `
    <div class="page-head">
      <div>
        <div class="crumbs"><span>التقارير</span><span>/</span><b>تقرير الفترة</b></div>
        <h1>التقارير <span class="sub">اختار الفترة واطلع على الأرقام</span></h1>
      </div>
      <div class="head-actions">
        <button class="btn" id="print">طباعة</button>
        <button class="btn primary" id="run">عرض التقرير</button>
      </div>
    </div>
    <div class="card">
      <div class="card-body">
        <div class="fields">
          <div class="field"><label class="lbl">من تاريخ</label>
            <input class="input mono" id="r-from" type="date" value="${firstOfMonthISO()}"></div>
          <div class="field"><label class="lbl">إلى تاريخ</label>
            <input class="input mono" id="r-to" type="date" value="${todayISO()}"></div>
        </div>
      </div>
    </div>
    <div id="report-body"></div>`;

  el.querySelector("#run").onclick = run;
  el.querySelector("#print").onclick = () => window.print();

  // المخزون والأرصدة بيتحدثوا لحظيًا (مش مرتبطين بفترة)
  unsubs.push(onSnapshot(collection(db, COL.items), (s) => { store.items = s.docs.map((d) => ({ id: d.id, ...d.data() })); paintStatic(); }));
  unsubs.push(onSnapshot(collection(db, COL.stock), (s) => { store.stock = {}; s.docs.forEach((d) => (store.stock[d.id] = d.data())); paintStatic(); }));
  unsubs.push(onSnapshot(collection(db, COL.suppliers), (s) => { store.suppliers = s.docs.map((d) => ({ id: d.id, ...d.data() })); paintStatic(); }));
  unsubs.push(onSnapshot(collection(db, COL.customers), (s) => { store.customers = s.docs.map((d) => ({ id: d.id, ...d.data() })); paintStatic(); }));

  let sales = [];
  let purchases = [];

  async function run() {
    const from = el.querySelector("#r-from").value;
    const to = el.querySelector("#r-to").value;
    if (!from || !to) return toast("اختار تاريخ البداية والنهاية.", "err");
    if (from > to) return toast("تاريخ البداية لازم يكون قبل النهاية.", "err");
    try {
      const [sSnap, pSnap] = await Promise.all([
        getDocs(query(collection(db, COL.sales), where("date", ">=", from), where("date", "<=", to))),
        getDocs(query(collection(db, COL.purchases), where("date", ">=", from), where("date", "<=", to)))
      ]);
      sales = sSnap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((x) => x.status !== "cancelled");
      purchases = pSnap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((x) => x.status !== "cancelled");
      paint();
    } catch (err) {
      toastError(err);
    }
  }

  function sortByDate(a, b) {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return 0;
  }

  function paint() {
    const body = el.querySelector("#report-body");
    const s = [...sales].sort(sortByDate);
    const p = [...purchases].sort(sortByDate);

    const sNet = s.reduce((x, i) => x + Number(i.netPiastres || 0), 0);
    const sPaid = s.reduce((x, i) => x + Number(i.paidPiastres || 0), 0);
    const sProfit = s.reduce((x, i) => x + Number(i.profitPiastres || 0), 0);
    const pNet = p.reduce((x, i) => x + Number(i.netPiastres || 0), 0);
    const pPaid = p.reduce((x, i) => x + Number(i.paidPiastres || 0), 0);
    const sVat = s.reduce((x, i) => x + Number(i.vatPiastres || 0), 0);
    const pVat = p.reduce((x, i) => x + Number(i.vatPiastres || 0), 0);

    body.innerHTML = `
      <div class="stats" style="margin-bottom:13px">
        <div class="card stat"><div class="si g">
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M20.6 12.6 12 21.2l-9.2-9.2V4h8l9.8 8.6z"/></svg></div>
          <div><div class="k">مبيعات الفترة</div><div class="v">${money(sNet)} <small>ج.م</small></div>
          <div class="trend">${num(s.length)} فاتورة · محصّل ${money(sPaid)}${sVat ? " · ضريبة " + money(sVat) : ""}</div></div></div>
        <div class="card stat"><div class="si b">
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 2h12v20l-3-2-2 2-2-2-2 2-3-2z"/></svg></div>
          <div><div class="k">مشتريات الفترة</div><div class="v">${money(pNet)} <small>ج.م</small></div>
          <div class="trend">${num(p.length)} فاتورة · مدفوع ${money(pPaid)}${pVat ? " · ضريبة " + money(pVat) : ""}</div></div></div>
        ${admin ? `<div class="card stat"><div class="si y">
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg></div>
          <div><div class="k">أرباح تقديرية</div><div class="v">${money(sProfit)} <small>ج.م</small></div>
          <div class="trend">بيع − تكلفة وقت البيع</div></div></div>` : ""}
        <div class="card stat"><div class="si p">
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 19V5h16v14z"/><path d="M8 12h8"/></svg></div>
          <div><div class="k">مستحق على العملاء (الآن)</div><div class="v">${money(store.customers.reduce((x, c) => x + Number(c.balancePiastres || 0), 0))}</div>
          <div class="trend">مستحق للموردين: ${money(store.suppliers.reduce((x, c) => x + Number(c.balancePiastres || 0), 0))}</div></div></div>
      </div>

      <div class="card" style="margin-bottom:13px">
        <div class="card-head"><div class="card-title">مبيعات الفترة <span class="count">${s.length}</span></div></div>
        ${s.length ? `<div class="table-wrap"><table>
          <thead><tr><th style="width:90px">الفاتورة</th><th style="width:100px">التاريخ</th><th>العميل</th>
            <th style="width:110px">الصافي</th>${sVat ? '<th style="width:100px">الضريبة</th>' : ""}<th style="width:100px">المدفوع</th><th style="width:100px">الباقي</th>
            <th style="width:90px">الدفع</th>${admin ? '<th style="width:110px">ربح تقديري</th>' : ""}</tr></thead>
          <tbody>${s.map((x, i) => `<tr class="${i % 2 ? "alt" : ""}">
            <td class="code">${esc(x.invoiceNo)}</td>
            <td><div class="cell-when"><b>${fmtDate(x.date)}</b><small>${(() => { const v = x.createdAt ? fmtDateTime(x.createdAt) : ""; return v ? v.split(" ").slice(1).join(" ") : "—"; })()}</small></div></td>
            <td class="item-name">${esc(x.customerName || "عميل نقدي")}</td>
            <td class="total-cell">${money(x.netPiastres)}</td>
            ${sVat ? `<td class="num">${money(x.vatPiastres || 0)}</td>` : ""}
            <td class="num">${money(x.paidPiastres)}</td>
            <td class="num">${money(x.netPiastres - x.paidPiastres)}</td>
            <td><span class="pill mute">${PAY_LABEL[x.paymentType] || "نقدي"}</span></td>
            ${admin ? `<td class="num">${money(x.profitPiastres || 0)}</td>` : ""}
          </tr>`).join("")}</tbody>
        </table></div>` : emptyState("مفيش مبيعات في الفترة دي", "")}
      </div>

      <div class="card" style="margin-bottom:13px">
        <div class="card-head"><div class="card-title">مشتريات الفترة <span class="count">${p.length}</span></div></div>
        ${p.length ? `<div class="table-wrap"><table>
          <thead><tr><th style="width:90px">الفاتورة</th><th style="width:100px">التاريخ</th><th>المورد</th>
            <th>المخزن</th><th style="width:110px">الصافي</th>${pVat ? '<th style="width:100px">الضريبة</th>' : ""}<th style="width:100px">المدفوع</th><th style="width:100px">الباقي</th></tr></thead>
          <tbody>${p.map((x, i) => `<tr class="${i % 2 ? "alt" : ""}">
            <td class="code">${esc(x.invoiceNo)}</td>
            <td><div class="cell-when"><b>${fmtDate(x.date)}</b><small>${(() => { const v = x.createdAt ? fmtDateTime(x.createdAt) : ""; return v ? v.split(" ").slice(1).join(" ") : "—"; })()}</small></div></td>
            <td class="item-name">${esc(x.supplierName)}</td>
            <td class="muted">${esc(x.warehouseName || "—")}</td>
            <td class="total-cell">${money(x.netPiastres)}</td>
            ${pVat ? `<td class="num">${money(x.vatPiastres || 0)}</td>` : ""}
            <td class="num">${money(x.paidPiastres)}</td>
            <td class="num">${money(x.netPiastres - x.paidPiastres)}</td>
          </tr>`).join("")}</tbody>
        </table></div>` : emptyState("مفيش مشتريات في الفترة دي", "")}
      </div>

      <div id="static-box"></div>`;

    paintStatic();
  }

  // تقرير المخزون والأرصدة (بيتقري من البيانات الحالية)
  function paintStatic() {
    const box = el.querySelector("#static-box");
    if (!box) return;
    const rows = store.items.map((it) => {
      const w = Number((store.stock[it.id] || {}).weightGrams || 0);
      return { ...it, w, value: stockValueOf(it, w) }; // قيمة المخزون بالتكلفة المتوسطة
    });
    const totalValue = rows.reduce((s, r) => s + r.value, 0);

    box.innerHTML = `
      <div class="card" style="margin-bottom:13px">
        <div class="card-head"><div class="card-title">المخزون الحالي <span class="count">${rows.length}</span></div>
          <div class="tools"><b style="font-size:12.5px">القيمة: ${money(totalValue)} ج.م</b></div></div>
        ${rows.length ? `<div class="table-wrap"><table>
          <thead><tr><th style="width:100px">الكود</th><th>الصنف</th><th>المخزن</th>
            <th style="width:130px">الرصيد</th><th style="width:120px">متوسط التكلفة</th><th style="width:120px">القيمة</th></tr></thead>
          <tbody>${rows.map((r, i) => `<tr class="${i % 2 ? "alt" : ""}">
            <td class="code">${esc(r.code)}</td>
            <td class="item-name">${esc(r.name)}</td>
            <td class="muted">${esc(r.warehouseName || "—")}</td>
            <td class="num"><b>${qtyInUnit(r.w, itemDefaultUnit(r)).toFixed(2)}</b> <small class="unit">${esc(itemDefaultUnit(r).name)}</small><small class="kgsub">${kg(r.w)} كجم</small></td>
            <td class="num">${money(Math.round(avgCostOf(r) * Number(r.sackWeightGrams || 0) / 1000))} <small class="unit">/ شيكارة</small><small class="kgsub">${money(avgCostOf(r))} / كيلو</small></td>
            <td class="total-cell">${money(r.value)}</td>
          </tr>`).join("")}</tbody>
        </table></div>` : emptyState("مفيش أصناف", "")}
      </div>

      <div class="two-col">
        <div class="card">
          <div class="card-head"><div class="card-title">أرصدة الموردين</div></div>
          ${store.suppliers.length ? `<div class="table-wrap"><table><tbody>
            ${store.suppliers.map((x) => `<tr>
              <td class="item-name">${esc(x.name)}</td>
              <td class="num" style="width:120px">${money(x.balancePiastres)}</td></tr>`).join("")}
          </tbody></table></div>` : emptyState("مفيش موردين", "")}
        </div>
        <div class="card">
          <div class="card-head"><div class="card-title">أرصدة العملاء</div></div>
          ${store.customers.length ? `<div class="table-wrap"><table><tbody>
            ${store.customers.map((x) => `<tr>
              <td class="item-name">${esc(x.name)}</td>
              <td class="num" style="width:120px">${money(x.balancePiastres)}</td></tr>`).join("")}
          </tbody></table></div>` : emptyState("مفيش عملاء", "")}
        </div>
      </div>`;
  }

  run();
  return () => unsubs.forEach((u) => u());
}
