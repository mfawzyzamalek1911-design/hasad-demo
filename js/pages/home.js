// ============================================================
// الرئيسية — لوحة تحكم: كروت أرقام بمقارنة الشهر الماضي، الأكثر مبيعاً،
// تحليل المبيعات والطلبات، توزيع طرق الدفع، وجدول آخر الأنشطة.
// كل رقم محسوب من البيانات المسجلة — مفيش أي بيانات وهمية.
// ============================================================

import {
  db, COL, collection, doc, onSnapshot, query, orderBy, limit,
  stockValueOf, avgCostOf, canSellRole, canBuyRole, can
} from "../db.js";
import { esc, money, kg, num, fmtDate, fmtDateTime, todayISO, openModal } from "../util.js";

const KIND_LABEL = { purchase: "مشتريات", sale: "بيع", payment: "دفعة", manual: "يدوية", cancel: "إلغاء", return: "مرتجع" };
const KIND_PILL = { purchase: "warn", sale: "ok", payment: "info", manual: "mute", cancel: "bad", return: "warn" };

function monthKey(iso) { return String(iso || "").slice(0, 7); }
function thisMonthKey(d = new Date()) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; }
function prevMonthKey(d = new Date()) {
  const m = new Date(d.getFullYear(), d.getMonth() - 1, 1);
  return `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, "0")}`;
}
function pct(now, before) {
  if (!before) return null;
  return Math.round(((now - before) / before) * 1000) / 10;
}

export async function render(el, ctx) {
  const store = {
    sales: [], purchases: [], items: [], stock: {}, suppliers: [], customers: [],
    movements: [], balance: 0, drafts: [], moves: [], returns: []
  };
  const unsubs = [];
  const canSell = canSellRole(ctx.profile);
  const canBuy = canBuyRole(ctx.profile);
  const canTreasury = can(ctx.profile, "cash", "view");
  let q = "";

  el.innerHTML = `
    <div class="page-head">
      <div>
        <div class="crumbs"><span>الرئيسية</span><span>/</span><b>لوحة التحكم</b></div>
        <h1 id="greeting">لوحة التحكم</h1>
      </div>
      <div class="head-actions">
        <button class="icon-btn" id="bell" title="تنبيهات">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>
          <span class="bell-dot" id="bell-dot" hidden></span>
        </button>
        <select class="sel" id="period" style="min-width:130px">
          <option value="1">هذا الشهر</option>
          <option value="3">آخر 3 شهور</option>
          <option value="6" selected>آخر 6 شهور</option>
        </select>
        ${canSell ? '<button class="btn primary" id="new-sale">فاتورة بيع جديدة</button>' : ""}
      </div>
    </div>

    <div class="kpis" id="kpis"></div>

    <div class="charts-row">
      <div class="card">
        <div class="card-head"><div class="card-title">الأكثر مبيعاً <span class="count" id="top-range">آخر 6 شهور</span></div></div>
        <div class="card-body" id="top-chart"></div>
      </div>
      <div class="card">
        <div class="card-head"><div class="card-title">تحليل المبيعات والطلبات</div></div>
        <div class="card-body" id="sales-analysis"></div>
      </div>
      <div class="card">
        <div class="card-head"><div class="card-title">توزيع المبيعات</div></div>
        <div class="card-body" id="pay-donut"></div>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <div class="card-title">آخر الأنشطة <span class="count" id="act-count">0</span></div>
        <div class="search" style="max-width:240px">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <input id="act-q" placeholder="ابحث في الأنشطة…">
        </div>
      </div>
      <div id="act-box"></div>
    </div>`;

  const bell = el.querySelector("#bell");
  if (bell) bell.onclick = () => bellPanel(ctx);
  const ns = el.querySelector("#new-sale");
  if (ns) ns.onclick = () => ctx.navigate("sales");
  const period = el.querySelector("#period");
  if (period) period.onchange = () => {
    const t = el.querySelector("#top-range");
    if (t) t.textContent = period.selectedOptions[0].textContent;
    paint();
  };
  const actQ = el.querySelector("#act-q");
  if (actQ) actQ.oninput = () => { q = actQ.value.trim().toLowerCase(); paintActivities(); };

  // ---------- الاشتراكات ----------
  const subs = [
    [collection(db, COL.items), (s) => (store.items = s.docs.map((d) => ({ id: d.id, ...d.data() })))],
    [collection(db, COL.stock), (s) => { store.stock = {}; s.docs.forEach((d) => (store.stock[d.id] = d.data())); }]
  ];
  if (canSell) subs.push([collection(db, COL.sales), (s) => (store.sales = s.docs.map((d) => ({ id: d.id, ...d.data() })))]);
  if (canSell) subs.push([collection(db, COL.customers), (s) => (store.customers = s.docs.map((d) => ({ id: d.id, ...d.data() })))]);
  if (canBuy) subs.push([collection(db, COL.purchases), (s) => (store.purchases = s.docs.map((d) => ({ id: d.id, ...d.data() })))]);
  if (canBuy) subs.push([collection(db, COL.suppliers), (s) => (store.suppliers = s.docs.map((d) => ({ id: d.id, ...d.data() })))]);
  subs.push([query(collection(db, COL.drafts)), (s) => (store.drafts = s.docs.map((d) => ({ id: d.id, ...d.data() })))]);
  subs.push([query(collection(db, COL.itemMoves), orderBy("date", "desc"), limit(600)), (s) => (store.moves = s.docs.map((d) => ({ id: d.id, ...d.data() })))]);
  if (canTreasury) subs.push([query(collection(db, COL.cash), orderBy("createdAt", "desc"), limit(40)), (s) => (store.movements = s.docs.map((d) => ({ id: d.id, ...d.data() })))]);
  subs.forEach(([ref, fn]) => unsubs.push(onSnapshot(ref, (snap) => { fn(snap); paint(); }, () => {})));
  if (canTreasury) unsubs.push(onSnapshot(doc(db, COL.meta, "cashBox"), (snap) => {
    store.balance = snap.exists() ? Number(snap.data().balancePiastres || 0) : 0;
    paint();
  }, () => {}));

  // ---------- الحسابات ----------
  const activeSales = () => store.sales.filter((s) => s.status !== "cancelled");
  const activePurchases = () => store.purchases.filter((p) => p.status !== "cancelled");

  function sumBetween(list, fromKey, toKey, field) {
    return list.filter((x) => { const k = monthKey(x.date); return k >= fromKey && k <= toKey; })
      .reduce((a, x) => a + Number(x[field] || 0), 0);
  }

  function lowStockRows() {
    return store.items.map((it) => {
      const w = Number((store.stock[it.id] || {}).weightGrams || 0);
      const sacks = it.sackWeightGrams ? w / it.sackWeightGrams : 0;
      return { ...it, w, sacks, low: sacks < Number(it.minSacks || 0) };
    }).filter((r) => r.low);
  }

  function chipHtml(value, fallback = "") {
    if (value === null || !isFinite(value)) {
      return fallback ? `<span class="chip-pct mute">${esc(fallback)}</span>` : "";
    }
    const up = value >= 0;
    return `<span class="chip-pct ${up ? "up" : "down"}">${up ? "▲" : "▼"} ${num(Math.abs(value))}%</span>`;
  }

  function paintKpis() {
    const now = thisMonthKey();
    const prev = prevMonthKey();
    const sNow = sumBetween(activeSales(), now, now, "netPiastres");
    const sPrev = sumBetween(activeSales(), prev, prev, "netPiastres");
    const pNow = sumBetween(activeSales(), now, now, "profitPiastres");
    const pPrev = sumBetween(activeSales(), prev, prev, "profitPiastres");
    const low = lowStockRows();
    const cards = [
      { icon: `<path d="M20.6 12.6 12 21.2l-9.2-9.2V4h8l9.8 8.6z"/><circle cx="7.5" cy="7.5" r="1.3"/>`,
        label: "إجمالي المبيعات", value: money(sNow) + " ج.م", chip: pct(sNow, sPrev), chipFallback: "أول شهر",
        sub: sPrev ? `مقارنة بـ ${money(sPrev)} الشهر اللي فات` : "مفيش بيانات شهر سابق للمقارنة", cls: "g" },
      { icon: `<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>`,
        label: "أرباح الشهر", value: money(pNow) + " ج.م", chip: pct(pNow, pPrev), chipFallback: "أول شهر",
        sub: pPrev ? `مقارنة بـ ${money(pPrev)} الشهر اللي فات` : "مفيش بيانات شهر سابق للمقارنة", cls: "y" },
      canTreasury
        ? { icon: `<rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/>`,
            label: "رصيد الخزنة", value: money(store.balance) + " ج.م", chip: null,
            sub: "الرصيد الحالي في الخزنة", cls: "b" }
        : { icon: `<path d="M4 19V5h16v14z"/><path d="M8 12h8"/>`,
            label: "فواتير غير مسددة", value: num(activeSales().filter((s) => Number(s.netPiastres || 0) > Number(s.paidPiastres || 0)).length),
            chip: null, sub: "على العملاء", cls: "b" },
      { icon: `<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 2.5 17.4A2 2 0 0 0 4.2 20h15.6a2 2 0 0 0 1.7-2.6L13.7 3.9a2 2 0 0 0-3.4 0z"/>`,
        label: "أصناف تحت الحد الأدنى", value: num(low.length), chip: null,
        sub: `من إجمالي ${num(store.items.length)} صنف`, cls: "p" }
    ];
    el.querySelector("#kpis").innerHTML = cards.map((c) => `
      <div class="card kpi">
        <div class="kpi-top">
          <span class="si ${c.cls}"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${c.icon}</svg></span>
          <span class="kpi-label">${esc(c.label)}</span>
          <span class="kpi-more">⋯</span>
        </div>
        <div class="kpi-value">${c.value}</div>
        <div class="kpi-foot">${chipHtml(c.chip, c.chipFallback)}<span class="kpi-sub">${esc(c.sub)}</span></div>
      </div>`).join("");
  }

  function paintTopChart() {
    const months = Number(el.querySelector("#period")?.value || 6);
    const cutoff = new Date();
    cutoff.setMonth(cutoff.getMonth() - months);
    const from = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, "0")}`;
    const outs = store.moves.filter((m) => m.type === "out" && String(m.date || "") >= from);
    const agg = {};
    outs.forEach((m) => {
      const k = m.itemId || m.itemName;
      const a = agg[k] || (agg[k] = { name: m.itemName || "", grams: 0, value: 0 });
      a.grams += Number(m.weightGrams || 0);
      a.value += Number(m.valuePiastres || 0);
    });
    const top = Object.values(agg).sort((a, b) => b.value - a.value).slice(0, 6);
    const box = el.querySelector("#top-chart");
    if (!top.length) {
      box.innerHTML = `<div class="empty" style="padding:28px">مفيش مبيعات في الفترة دي</div>`;
      return;
    }
    const max = Math.max(1, ...top.map((t) => t.value));
    box.innerHTML = `
      <div class="bar-chart">
        <div class="bc-cols">
          ${top.map((t) => `
            <div class="bc-col">
              <span class="bc-val">${money(t.value)}</span>
              <div class="bc-track"><span class="bc-bar" style="height:${Math.max(4, Math.round((t.value / max) * 100))}%"></span></div>
              <span class="bc-name" title="${esc(t.name)}">${esc(t.name)}</span>
            </div>`).join("")}
        </div>
      </div>`;
  }

  function paintSalesAnalysis() {
    const now = thisMonthKey();
    const prev = prevMonthKey();
    const inMonth = activeSales().filter((s) => monthKey(s.date) === now);
    const inPrev = activeSales().filter((s) => monthKey(s.date) === prev);
    const cancelled = store.sales.filter((s) => s.status === "cancelled" && monthKey(s.date) === now);
    const returned = inMonth.filter((s) => Number(s.returnedPiastres || 0) > 0);
    const completed = inMonth.filter((s) => Number(s.netPiastres || 0) <= Number(s.paidPiastres || 0) && !Number(s.returnedPiastres || 0));
    const open = inMonth.filter((s) => Number(s.netPiastres || 0) > Number(s.paidPiastres || 0));
    const total = inMonth.length;
    const rows = [
      { k: "مكتملة", v: completed.length, cls: "ok" },
      { k: "قيد التنفيذ", v: open.length, cls: "warn" },
      { k: "ملغاة", v: cancelled.length, cls: "bad" },
      { k: "مرتجعة", v: returned.length, cls: "mute" }
    ];
    const p = pct(total, inPrev.length);
    el.querySelector("#sales-analysis").innerHTML = `
      <div class="sa-top">
        <div><div class="sa-k">إجمالي الفواتير</div><div class="sa-v">${num(total)}</div></div>
        <div class="sa-chip">${chipHtml(p)} <span class="sa-sub">مقارنة بـ ${num(inPrev.length)} الشهر اللي فات</span></div>
      </div>
      ${rows.map((r) => `
        <div class="sa-row">
          <span class="sa-name">${esc(r.k)}</span>
          <span class="sa-bar"><i class="${r.cls}" style="width:${total ? Math.round((r.v / total) * 100) : 0}%"></i></span>
          <span class="sa-num">${num(r.v)}</span>
        </div>`).join("")}
      ${total ? "" : `<div class="empty" style="padding:16px">مفيش فواتير الشهر ده</div>`}`;
  }

  function paintDonut() {
    const now = thisMonthKey();
    const list = activeSales().filter((s) => monthKey(s.date) === now);
    const types = [
      { k: "cash", label: "نقدي", color: "var(--accent)" },
      { k: "partial", label: "دفعة", color: "var(--amber)" },
      { k: "credit", label: "آجل", color: "var(--info-ink)" }
    ].map((t) => ({ ...t, v: list.filter((s) => (s.paymentType || "cash") === t.k).reduce((a, s) => a + Number(s.netPiastres || 0), 0) }));
    const total = types.reduce((a, t) => a + t.v, 0);
    const box = el.querySelector("#pay-donut");
    if (!total) {
      box.innerHTML = `<div class="empty" style="padding:28px">مفيش مبيعات الشهر ده</div>`;
      return;
    }
    const R = 46, C = 2 * Math.PI * R;
    let offset = 0;
    const arcs = types.filter((t) => t.v > 0).map((t) => {
      const len = (t.v / total) * C;
      const el_ = `<circle cx="60" cy="60" r="${R}" fill="none" stroke="${t.color}" stroke-width="16"
        stroke-dasharray="${len.toFixed(1)} ${(C - len).toFixed(1)}" stroke-dashoffset="${(-offset).toFixed(1)}"
        transform="rotate(-90 60 60)" stroke-linecap="butt"/>`;
      offset += len;
      return el_;
    }).join("");
    box.innerHTML = `
      <div class="donut-wrap">
        <svg viewBox="0 0 120 120" class="donut">${arcs}
          <text x="60" y="64" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--ink)">${money(total)}</text>
        </svg>
        <div class="donut-legend">
          ${types.map((t) => `<div class="dl-row"><i style="background:${t.color}"></i><span>${esc(t.label)}</span><b>${total ? Math.round((t.v / total) * 100) : 0}%</b></div>`).join("")}
        </div>
      </div>`;
  }

  function activities() {
    const rows = [];
    activeSales().slice(-12).forEach((s) => rows.push({
      ts: s.createdAt && s.createdAt.toMillis ? s.createdAt.toMillis() : Date.parse(s.date || "") || 0,
      text: `فاتورة بيع ${s.invoiceNo || ""} — ${s.customerName || "عميل نقدي"}`,
      type: "بيع", pill: "ok", user: s.createdByName || "—",
      status: s.status === "cancelled" ? "ملغاة" : (Number(s.netPiastres || 0) > Number(s.paidPiastres || 0) ? "غير مسددة" : "مكتملة"),
      statusCls: s.status === "cancelled" ? "bad" : (Number(s.netPiastres || 0) > Number(s.paidPiastres || 0) ? "warn" : "ok")
    }));
    activePurchases().slice(-12).forEach((p) => rows.push({
      ts: p.createdAt && p.createdAt.toMillis ? p.createdAt.toMillis() : Date.parse(p.date || "") || 0,
      text: `فاتورة مشتريات ${p.invoiceNo || ""} — ${p.supplierName || "بدون مورد"}`,
      type: "مشتريات", pill: "warn", user: p.createdByName || "—",
      status: p.status === "cancelled" ? "ملغاة" : (Number(p.netPiastres || 0) > Number(p.paidPiastres || 0) ? "غير مسددة" : "مكتملة"),
      statusCls: p.status === "cancelled" ? "bad" : (Number(p.netPiastres || 0) > Number(p.paidPiastres || 0) ? "warn" : "ok")
    }));
    store.movements.slice(0, 12).forEach((m) => rows.push({
      ts: m.createdAt && m.createdAt.toMillis ? m.createdAt.toMillis() : Date.parse(m.date || "") || 0,
      text: m.note || (KIND_LABEL[m.kind] || m.kind),
      type: KIND_LABEL[m.kind] || m.kind || "حركة", pill: KIND_PILL[m.kind] || "mute",
      user: m.createdByName || "—",
      status: m.status === "cancelled" ? "ملغاة" : "مسجلة",
      statusCls: m.status === "cancelled" ? "bad" : "ok"
    }));
    return rows.sort((a, b) => b.ts - a.ts);
  }

  function paintActivities() {
    const box = el.querySelector("#act-box");
    let rows = activities();
    if (q) rows = rows.filter((r) => (r.text + r.type + r.user + r.status).toLowerCase().includes(q));
    rows = rows.slice(0, 10);
    el.querySelector("#act-count").textContent = rows.length;
    if (!rows.length) {
      box.innerHTML = `<div class="empty" style="padding:30px">مفيش أنشطة لسه — أول فاتورة هتظهر هنا</div>`;
      return;
    }
    box.innerHTML = `<div class="table-wrap"><table class="act-table">
      <thead><tr><th style="width:120px">الوقت</th><th>النشاط</th><th style="width:110px">النوع</th>
        <th style="width:140px">المستخدم</th><th style="width:120px">الحالة</th></tr></thead>
      <tbody>${rows.map((r) => `<tr>
        <td class="muted" style="font-size:11px">${r.ts ? fmtDateTime(new Date(r.ts)) : "—"}</td>
        <td class="item-name">${esc(r.text)}</td>
        <td><span class="pill ${r.pill}">${esc(r.type)}</span></td>
        <td class="muted" style="font-size:11.5px">${esc(r.user)}</td>
        <td><span class="pill ${r.statusCls}">${esc(r.status)}</span></td>
      </tr>`).join("")}</tbody></table></div>`;
  }

  function paint() {
    const h = new Date().getHours();
    const greet = h < 12 ? "صباح الخير" : "مساء الخير";
    const g = el.querySelector("#greeting");
    if (g) g.innerHTML = `${greet}، ${esc((ctx.profile.name || "").split(" ")[0] || "أهلاً")} <span class="sub">${fmtDate(todayISO())}</span>`;
    paintKpis();
    paintTopChart();
    paintSalesAnalysis();
    paintDonut();
    paintActivities();
    const dot = el.querySelector("#bell-dot");
    if (dot) dot.hidden = !(lowStockRows().length || store.drafts.length);
  }

  // ---------- جرس التنبيهات: أصناف تحت الحد + فواتير معلقة ----------
  function bellPanel() {
    const low = lowStockRows();
    const drafts = store.drafts;
    openModal({
      title: "التنبيهات",
      body: `
        <div class="bell-sec"><b>أصناف تحت الحد الأدنى (${num(low.length)})</b>
          ${low.length ? low.slice(0, 6).map((r) => `<div class="bell-row"><span>${esc(r.name)}</span><b>${r.sacks.toFixed(0)} شكارة</b></div>`).join("") : `<div class="muted" style="font-size:12px;padding:6px 0">كل الأصناف فوق الحد</div>`}
        </div>
        <div class="bell-sec"><b>فواتير معلقة (${num(drafts.length)})</b>
          ${drafts.length ? drafts.slice(0, 6).map((d) => `<div class="bell-row"><span>${esc(d.header?.customerName || d.header?.supplierName || "فاتورة")}</span><b>${money(d.totals?.net || 0)}</b></div>`).join("") : `<div class="muted" style="font-size:12px;padding:6px 0">مفيش فواتير معلقة</div>`}
        </div>`,
      footer: `<button class="btn" data-close>إغلاق</button>
               <button class="btn primary" id="bell-go">فتح الفواتير المعلقة</button>`
    }).foot.querySelector("#bell-go").onclick = () => {
      document.querySelectorAll(".modal-back").forEach((x) => x.remove());
      ctx.navigate("pending");
    };
  }

  paint();
  return () => unsubs.forEach((u) => u());
}
