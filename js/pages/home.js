// ============================================================
// الرئيسية — لوحة اليوم: أرقام النهاردة، مهام سريعة، آخر الحركات،
// الأصناف تحت الحد الأدنى، والمركز المالي.
// كل الأرقام محسوبة من الحركات المسجلة، مفيش أرقام مكتوبة.
// ============================================================

import {
  db, COL, collection, doc, onSnapshot, query, orderBy, limit, isAdmin, stockValueOf, avgCostOf,
  canSellRole, canBuyRole
} from "../db.js";
import { esc, money, kg, num, fmtDate, todayISO, openModal, toast } from "../util.js";
import { loadWarehouses, loadPartners } from "../lookups.js";
import { itemForm, paymentForm } from "../forms.js";

const KIND_LABEL = { purchase: "مشتريات", sale: "بيع", payment: "دفعة", manual: "يدوية" };

export async function render(el, ctx) {
  const store = {
    sales: [], purchases: [], items: [], stock: {}, suppliers: [], customers: [],
    movements: [], balance: 0
  };
  const unsubs = [];
  const today = todayISO();
  // كل دور بيشوف اللي من صلاحيته بس — وبيتقرأ من قاعدة البيانات اللي من صلاحيته بس
  const canSell = canSellRole(ctx.profile);
  const canBuy = canBuyRole(ctx.profile);
  const canTreasury = ctx.profile.role === "admin" || ctx.profile.role === "user";

  el.innerHTML = `
    <div class="page-head">
      <div>
        <div class="crumbs"><span>الرئيسية</span><span>/</span><b>لوحة اليوم</b></div>
        <h1 id="greeting">أهلاً</h1>
      </div>
      <div class="head-actions">
        ${canBuy ? '<button class="btn" id="go-purchase">استلام مشتريات</button>' : ""}
        ${canSell ? `<button class="btn primary" id="go-sale">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
          بيع جديد
        </button>` : ""}
      </div>
    </div>

    <div class="stats" id="stats"></div>

    <div class="card">
      <div class="card-head"><div class="card-title">مهام سريعة</div></div>
      <div class="quick-grid" id="quick"></div>
    </div>

    <div class="home-grid" id="main-grid">
      ${canTreasury ? `<div class="card">
        <div class="card-head">
          <div class="card-title">آخر الحركات <span class="count" id="mv-count">0</span></div>
          <button class="mini" id="all-cash">عرض الكل</button>
        </div>
        <div id="mv-box"></div>
      </div>` : ""}
      <div style="display:flex;flex-direction:column;gap:13px">
        <div class="card">
          <div class="card-head"><div class="card-title">أصناف تحت الحد الأدنى</div>
            <span class="count" id="low-count">0</span></div>
          <div id="low-box"></div>
        </div>
        <div class="card">
          <div class="card-head"><div class="card-title">المركز المالي</div></div>
          <div id="fin-box"></div>
        </div>
      </div>
    </div>`;

  const goSale = el.querySelector("#go-sale");
  if (goSale) goSale.onclick = () => ctx.navigate("sales");
  const goPur = el.querySelector("#go-purchase");
  if (goPur) goPur.onclick = () => ctx.navigate("purchases");
  const allCash = el.querySelector("#all-cash");
  if (allCash) allCash.onclick = () => ctx.navigate("cash");

  // الاشتراكات المباشرة
  const subs = [
    [collection(db, COL.items), (s) => (store.items = s.docs.map((d) => ({ id: d.id, ...d.data() })))],
    [collection(db, COL.stock), (s) => { store.stock = {}; s.docs.forEach((d) => (store.stock[d.id] = d.data())); }]
  ];
  if (canSell) subs.push([collection(db, COL.sales), (s) => (store.sales = s.docs.map((d) => ({ id: d.id, ...d.data() })))]);
  if (canBuy) subs.push([collection(db, COL.purchases), (s) => (store.purchases = s.docs.map((d) => ({ id: d.id, ...d.data() })))]);
  if (canBuy) subs.push([collection(db, COL.suppliers), (s) => (store.suppliers = s.docs.map((d) => ({ id: d.id, ...d.data() })))]);
  if (canSell) subs.push([collection(db, COL.customers), (s) => (store.customers = s.docs.map((d) => ({ id: d.id, ...d.data() })))]);
  if (canTreasury) subs.push([query(collection(db, COL.cash), orderBy("createdAt", "desc"), limit(8)), (s) => (store.movements = s.docs.map((d) => ({ id: d.id, ...d.data() })))]);
  subs.forEach(([ref, fn]) => unsubs.push(onSnapshot(ref, (snap) => { fn(snap); paint(); }, () => {})));
  if (canTreasury) unsubs.push(onSnapshot(doc(db, COL.meta, "cashBox"), (snap) => {
    store.balance = snap.exists() ? Number(snap.data().balancePiastres || 0) : 0;
    paint();
  }, () => {}));

  // ---------- مهام سريعة ----------
  function paintQuick() {
    el.querySelector("#quick").innerHTML = `
      <button class="quick" data-q="purchase">
        <span class="qi"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M6 2h12v20l-3-2-2 2-2-2-2 2-3-2z"/></svg></span>
        <b>استلام مشتريات</b><span>فاتورة شراء جديدة</span>
      </button>
      <button class="quick primary" data-q="sale">
        <span class="qi"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M20.6 12.6 12 21.2l-9.2-9.2V4h8l9.8 8.6z"/></svg></span>
        <b>بيع جديد</b><span>فاتورة بيع</span>
      </button>
      <button class="quick" data-q="item">
        <span class="qi"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M12 5v14M5 12h14"/></svg></span>
        <b>إضافة صنف</b><span>صنف جديد للمخزن</span>
      </button>
      <button class="quick" data-q="pay">
        <span class="qi"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/></svg></span>
        <b>تسجيل دفعة</b><span>لمورد أو عميل</span>
      </button>
      <button class="quick" data-q="stmt">
        <span class="qi"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 19V5h16v14z"/><path d="M8 12h8"/></svg></span>
        <b>كشف حساب</b><span>مورد أو عميل</span>
      </button>`;

    el.querySelector('[data-q="purchase"]').onclick = () => ctx.navigate("purchases");
    el.querySelector('[data-q="sale"]').onclick = () => ctx.navigate("sales");
    el.querySelector('[data-q="stmt"]').onclick = () => ctx.navigate("suppliers");
    el.querySelector('[data-q="item"]').onclick = async () => {
      const [warehouses, suppliers] = await Promise.all([loadWarehouses(), loadPartners("suppliers")]);
      itemForm({ ctx, warehouses, suppliers, onSaved: () => {} });
    };
    el.querySelector('[data-q="pay"]').onclick = async () => {
      const [suppliers, customers] = await Promise.all([loadPartners("suppliers"), loadPartners("customers")]);
      const m = openModal({
        title: "تسجيل دفعة — اختار الطرف",
        body: `
          <div class="field"><label class="lbl">موردين</label>
            <select class="input" id="pay-sup">
              <option value="">— اختر —</option>
              ${suppliers.map((s) => `<option value="${s.id}">${esc(s.name)} — ${money(s.balancePiastres)}</option>`).join("")}
            </select></div>
          <div class="field"><label class="lbl">عملاء</label>
            <select class="input" id="pay-cus">
              <option value="">— اختر —</option>
              ${customers.map((c) => `<option value="${c.id}">${esc(c.name)} — ${money(c.balancePiastres)}</option>`).join("")}
            </select></div>`,
        footer: `<button class="btn" data-close>إلغاء</button>
                 <button class="btn primary" id="pay-go">التالي</button>`
      });
      m.foot.querySelector("#pay-go").onclick = () => {
        const sup = m.body.querySelector("#pay-sup").value;
        const cus = m.body.querySelector("#pay-cus").value;
        if (sup) {
          m.close();
          paymentForm({ ctx, kind: "suppliers", partner: suppliers.find((x) => x.id === sup) });
        } else if (cus) {
          m.close();
          paymentForm({ ctx, kind: "customers", partner: customers.find((x) => x.id === cus) });
        } else {
          toast("اختار مورد أو عميل.", "err");
        }
      };
    };
  }

  function paint() {
    const h = new Date().getHours();
    const greet = h < 12 ? "صباح الخير" : h < 17 ? "مساء الخير" : "مساء الخير";
    const g = el.querySelector("#greeting");
    if (g) g.innerHTML = `${greet}، ${esc((ctx.profile.name || "").split(" ")[0] || "أهلاً")} <span class="sub">${fmtDate(today)}</span>`;

    const activeSales = store.sales.filter((s) => s.status !== "cancelled");
    const activePurchases = store.purchases.filter((p) => p.status !== "cancelled");
    const salesToday = activeSales.filter((s) => s.date === today);
    const salesTotal = salesToday.reduce((s, x) => s + Number(x.netPiastres || 0), 0);
    const unpaid = activeSales.filter((s) => Number(s.netPiastres || 0) > Number(s.paidPiastres || 0));
    const unpaidValue = unpaid.reduce((s, x) => s + (Number(x.netPiastres || 0) - Number(x.paidPiastres || 0)), 0);
    const rows = store.items.map((it) => {
      const w = Number((store.stock[it.id] || {}).weightGrams || 0);
      const sacks = it.sackWeightGrams ? w / it.sackWeightGrams : 0;
      return { ...it, w, sacks, low: sacks < Number(it.minSacks || 0) };
    });
    const lowItems = rows.filter((r) => r.low).sort((a, b) => a.sacks - b.sacks);
    const payables = store.suppliers.reduce((s, x) => s + Number(x.balancePiastres || 0), 0);
    const receivables = store.customers.reduce((s, x) => s + Number(x.balancePiastres || 0), 0);
    const stockValue = rows.reduce((s, r) => s + stockValueOf(r, r.w), 0); // بالتكلفة المتوسطة

    el.querySelector("#stats").innerHTML = `
      <div class="card stat"><div class="si g">
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M20.6 12.6 12 21.2l-9.2-9.2V4h8l9.8 8.6z"/></svg></div>
        <div><div class="k">مبيعات اليوم</div><div class="v">${money(salesTotal)} <small>ج.م</small></div>
        <div class="trend">${num(salesToday.length)} فاتورة</div></div></div>
      <div class="card stat"><div class="si b">
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 2h12v20l-3-2-2 2-2-2-2 2-3-2z"/><path d="M9 8h6M9 12h6"/></svg></div>
        <div><div class="k">فواتير غير مسددة</div><div class="v">${num(unpaid.length)}</div>
        <div class="trend">بقيمة ${money(unpaidValue)} ج.م</div></div></div>
      <div class="card stat"><div class="si y">
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 2.5 17.4A2 2 0 0 0 4.2 20h15.6a2 2 0 0 0 1.7-2.6L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg></div>
        <div><div class="k">أصناف تحت الحد الأدنى</div><div class="v">${num(lowItems.length)}</div>
        <div class="trend" style="color:var(--amber)">محتاجة إعادة طلب</div></div></div>
      ${canTreasury ? `<div class="card stat"><div class="si p">
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/></svg></div>
        <div><div class="k">رصيد الخزنة</div><div class="v">${money(store.balance)} <small>ج.م</small></div>
        <div class="trend">قيمة المخزون ${money(stockValue)}</div></div></div>` : ""}`;

    // آخر الحركات (للمدير بس)
    if (el.querySelector("#mv-count")) el.querySelector("#mv-count").textContent = store.movements.length;
    if (el.querySelector("#mv-box")) el.querySelector("#mv-box").innerHTML = store.movements.length ? store.movements.map((m) => {
      const d = m.createdAt && m.createdAt.toDate ? m.createdAt.toDate() : null;
      const time = d ? `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")} ${d.getHours() >= 12 ? "م" : "ص"}` : fmtDate(m.date);
      const inMoney = m.direction === "in";
      return `<div class="mv-row">
        <span class="t">${time}</span>
        <span class="pill mute">${KIND_LABEL[m.kind] || m.kind}</span>
        <span class="desc">${esc(m.note || "—")}</span>
        <span class="amt ${inMoney ? "in" : "out"}">${inMoney ? "+" : "-"}${money(m.amountPiastres)}</span>
      </div>`;
    }).join("") : `<div class="empty" style="padding:22px">مفيش حركات لسه</div>`;

    // الأصناف تحت الحد
    el.querySelector("#low-count").textContent = lowItems.length;
    el.querySelector("#low-box").innerHTML = lowItems.length ? lowItems.slice(0, 5).map((r) => {
      const pct = r.minSacks ? Math.min(100, Math.round((r.sacks / Number(r.minSacks)) * 100)) : 0;
      return `<div class="low-item">
        <div class="top"><span class="nm">${esc(r.name)}</span><span class="val">${r.sacks.toFixed(0)} شكارة</span></div>
        <div class="sup">${esc(r.supplierName || "")} · ${esc(r.warehouseName || "")}</div>
        <div class="bar2"><i style="width:${pct}%"></i></div>
        <div class="sub">الحد الأدنى ${num(r.minSacks)} شكارة · المتاح ${kg(r.w)} كجم</div>
      </div>`;
    }).join("") : `<div class="empty" style="padding:22px">كل الأصناف فوق الحد الأدنى</div>`;

    // المركز المالي
    el.querySelector("#fin-box").innerHTML = `
      <div class="fin-row"><span>مستحق للموردين</span><span class="v" style="color:var(--red)">${money(payables)}</span></div>
      <div class="fin-row"><span>مستحق من العملاء</span><span class="v" style="color:var(--accent-dk)">${money(receivables)}</span></div>
      <div class="fin-row total"><span>الصافي (لنا − علينا)</span><span class="v">${money(receivables - payables)}</span></div>
      <div class="fin-row"><span>رصيد الخزنة</span><span class="v">${money(store.balance)}</span></div>
      <div class="fin-row"><span>قيمة المخزون</span><span class="v">${money(stockValue)}</span></div>`;

    paintQuick();
  }

  paint();
  return () => unsubs.forEach((u) => u());
}
