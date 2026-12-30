// ============================================================
// الرئيسية — لوحة تحكم على شكل مرجع العميل (Invendor) بهوية حصاد.
// كل رقم محسوب من البيانات المسجلة — مفيش أي بيانات وهمية.
// ============================================================

import {
  db, COL, collection, doc, onSnapshot, query, orderBy, limit,
  stockValueOf, avgCostOf, canSellRole, canBuyRole, can
} from "../db.js?b=2026-12-30c";
import { esc, money, kg, num, fmtDate, fmtDateTime, todayISO, openModal } from "../util.js?b=2026-12-30c";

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
  let kindFilter = "";

  const profileName = (ctx.profile && (ctx.profile.name || ctx.profile.email)) || "المستخدم";
  const roleName = (ctx.profile && (ctx.profile.roleName || ctx.profile.role || "مدير النظام")) || "مدير النظام";

  el.innerHTML = `
    <div class="hm-top">
      <div class="hm-search">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
        <input id="hm-q" placeholder="ابحث في الأنشطة والفواتير…">
        <kbd>⌘K</kbd>
      </div>
      <div class="hm-top-side">
        <button class="hm-icon" id="bell" title="تنبيهات">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>
          <span class="bell-dot" id="bell-dot" hidden></span>
        </button>
        <div class="hm-user">
          <span class="hm-avatar">${esc(profileName.trim().charAt(0) || "ح")}</span>
          <span class="hm-user-txt"><b>${esc(profileName)}</b><small>${esc(roleName)}</small></span>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6"/></svg>
        </div>
      </div>
    </div>

    <div class="hm-head">
      <div>
        <h1 id="greeting">لوحة التحكم</h1>
        <div class="hm-sub" id="hm-sub"></div>
      </div>
      <div class="hm-head-actions">
        <select class="sel" id="period">
          <option value="1">هذا الشهر</option>
          <option value="3">آخر 3 شهور</option>
          <option value="6" selected>آخر 6 شهور</option>
        </select>
        ${canSell ? '<button class="btn primary" id="new-sale"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg> فاتورة جديدة</button>' : ""}
      </div>
    </div>

    <div class="kpis hm-kpis" id="kpis"></div>

    <div class="hm-grid">
      <section class="card hm-panel">
        <div class="hm-panel-head">
          <div class="card-title">الأكثر مبيعاً</div>
          <span class="count" id="top-range">آخر 6 شهور</span>
        </div>
        <div class="hm-panel-body" id="top-chart"></div>
      </section>
      <section class="card hm-panel">
        <div class="hm-panel-head">
          <div class="card-title">تحليل المبيعات والطلبات</div>
          <span class="count" id="sa-range">هذا الشهر</span>
        </div>
        <div class="hm-panel-body" id="sales-analysis"></div>
      </section>
      <section class="card hm-panel">
        <div class="hm-panel-head">
          <div class="card-title">أداء طرق الدفع</div>
        </div>
        <div class="hm-panel-body" id="pay-donut"></div>
      </section>
    </div>

    <section class="card hm-recent">
      <div class="hm-recent-head">
        <div class="card-title">آخر الأنشطة <span class="count" id="act-count">0</span></div>
        <div class="hm-recent-tools">
          <div class="search">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
            <input id="act-q" placeholder="ابحث في الأنشطة…">
          </div>
          <select class="sel hm-filter" id="act-filter">
            <option value="">كل التصنيفات</option>
            <option value="بيع">بيع</option>
            <option value="مشتريات">مشتريات</option>
            <option value="دفعة">دفعات</option>
            <option value="مرتجع">مرتجعات</option>
          </select>
        </div>
      </div>
      <div id="act-box"></div>
    </section>`;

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
  const hmQ = el.querySelector("#hm-q");
  if (hmQ) hmQ.oninput = () => {
    q = hmQ.value.trim().toLowerCase();
    if (actQ) actQ.value = hmQ.value;
    paintActivities();
  };
  const actFilter = el.querySelector("#act-filter");
  if (actFilter) actFilter.onchange = () => { kindFilter = actFilter.value; paintActivities(); };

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

  // ---------- كروت الأرقام ----------
  function paintKpis() {
    const now = thisMonthKey();
    const prev = prevMonthKey();
    const sNow = sumBetween(activeSales(), now, now, "netPiastres");
    const sPrev = sumBetween(activeSales(), prev, prev, "netPiastres");
    const openInvoices = activeSales().filter((s) => Number(s.netPiastres || 0) > Number(s.paidPiastres || 0));
    const low = lowStockRows();
    const growth = pct(sNow, sPrev);

    const cards = [
      { icon: `<path d="M20.6 12.6 12 21.2l-9.2-9.2V4h8l9.8 8.6z"/><circle cx="7.5" cy="7.5" r="1.3"/>`,
        label: "إجمالي المبيعات", value: money(sNow), unit: "ج.م", chip: pct(sNow, sPrev),
        sub: sPrev ? `مقارنة بـ ${money(sPrev)} ج.م الشهر الماضي` : "أول شهر فيه بيانات", cls: "a" },
      { icon: `<path d="M6 3h9l4 4v14H6z"/><path d="M9 12h7M9 16h5"/>`,
        label: "الطلبات النشطة", value: num(openInvoices.length), unit: "فاتورة", chip: null,
        sub: "فواتير لسه عليها باقي", cls: "b" },
      { icon: `<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 2.5 17.4A2 2 0 0 0 4.2 20h15.6a2 2 0 0 0 1.7-2.6L13.7 3.9a2 2 0 0 0-3.4 0z"/>`,
        label: "أصناف تحت الحد الأدنى", value: num(low.length), unit: "صنف", chip: null,
        sub: `من إجمالي ${num(store.items.length)} صنف`, cls: "c" },
      { icon: `<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>`,
        label: "نمو الإيرادات", value: growth === null ? "—" : num(Math.abs(growth)), unit: "%", chip: growth,
        sub: "مقارنة بالشهر الماضي", cls: "d" }
    ];

    el.querySelector("#kpis").innerHTML = cards.map((c) => `
      <div class="card kpi hm-kpi">
        <div class="hm-kpi-top">
          <span class="si ${c.cls}"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${c.icon}</svg></span>
          <span class="kpi-label">${esc(c.label)}</span>
        </div>
        <div class="kpi-value">${c.value} <small>${esc(c.unit)}</small></div>
        <div class="hm-kpi-foot">${chipHtml(c.chip, "أول شهر")}<span class="kpi-sub">${esc(c.sub)}</span></div>
      </div>`).join("");
  }

  // ---------- الأكثر مبيعاً: أعمدة مزدوجة (قيمة + كمية) ----------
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
    const top = Object.values(agg).sort((a, b) => b.value - a.value).slice(0, 5);
    const box = el.querySelector("#top-chart");
    if (!top.length) {
      box.innerHTML = `<div class="empty" style="padding:34px">مفيش مبيعات في الفترة دي</div>`;
      return;
    }
    const maxV = Math.max(1, ...top.map((t) => t.value));
    const maxG = Math.max(1, ...top.map((t) => t.grams));
    const ticks = [1, 0.75, 0.5, 0.25, 0].map((f) => money(Math.round((maxV * f) / 100) * 100));
    box.innerHTML = `
      <div class="hm-bars">
        <div class="hm-bars-axis">${ticks.map((t) => `<span>${t}</span>`).join("")}</div>
        <div class="hm-bars-plot">
          ${top.map((t) => `
            <div class="hm-bars-col" title="${esc(t.name)}">
              <div class="hm-bars-pair">
                <span class="hm-bar v" style="height:${Math.max(6, Math.round((t.value / maxV) * 100))}%"></span>
                <span class="hm-bar g" style="height:${Math.max(4, Math.round((t.grams / maxG) * 100))}%"></span>
              </div>
              <span class="hm-bars-name">${esc(t.name.length > 12 ? t.name.slice(0, 12) + "…" : t.name)}</span>
            </div>`).join("")}
        </div>
      </div>
      <div class="hm-legend">
        <span><i class="lg-v"></i>قيمة المبيعات</span>
        <span><i class="lg-g"></i>الكمية المبيعة</span>
      </div>`;
  }

  // ---------- تحليل المبيعات والطلبات ----------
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
    const totalValue = inMonth.reduce((a, s) => a + Number(s.netPiastres || 0), 0);
    const prevValue = inPrev.reduce((a, s) => a + Number(s.netPiastres || 0), 0);
    const amt = (list) => list.reduce((a, s) => a + Number(s.netPiastres || 0), 0);
    const rows = [
      { k: "مكتملة", v: completed.length, val: amt(completed), cls: "ok" },
      { k: "قيد التنفيذ", v: open.length, val: amt(open), cls: "warn" },
      { k: "ملغاة", v: cancelled.length, val: amt(cancelled), cls: "bad" },
      { k: "مرتجعة", v: returned.length, val: amt(returned), cls: "mute" }
    ];
    el.querySelector("#sales-analysis").innerHTML = `
      <div class="hm-sa-top">
        <div><div class="hm-sa-k">إجمالي المبيعات</div><div class="hm-sa-v">${money(totalValue)} <small>ج.م</small></div></div>
        <div class="hm-sa-chip">${chipHtml(pct(totalValue, prevValue), "أول شهر")}</div>
      </div>
      <div class="hm-sa-rows">
        ${rows.map((r) => `
          <div class="hm-sa-row">
            <div class="hm-sa-line">
              <span class="hm-sa-name">${esc(r.k)}</span>
              <span class="hm-sa-amt">${money(r.val)} ج.م</span>
            </div>
            <div class="hm-sa-bar"><i class="${r.cls}" style="width:${total ? Math.max(3, Math.round((r.v / total) * 100)) : 0}%"></i></div>
            <div class="hm-sa-meta">
              <span>${num(r.v)} فاتورة</span>
              <span class="chip-pct ${r.cls === "bad" ? "down" : r.cls === "mute" ? "mute" : "up"}">${total ? Math.round((r.v / total) * 100) : 0}%</span>
            </div>
          </div>`).join("")}
      </div>
      ${total ? "" : `<div class="empty" style="padding:14px">مفيش فواتير الشهر ده</div>`}`;
  }

  // ---------- أداء طرق الدفع ----------
  function paintDonut() {
    const now = thisMonthKey();
    const list = activeSales().filter((s) => monthKey(s.date) === now);
    const types = [
      { k: "cash", label: "نقدي", color: "var(--accent)" },
      { k: "partial", label: "دفعة", color: "var(--hm-lav-2)" },
      { k: "credit", label: "آجل", color: "var(--hm-lav)" }
    ].map((t) => ({ ...t, v: list.filter((s) => (s.paymentType || "cash") === t.k).reduce((a, s) => a + Number(s.netPiastres || 0), 0) }));
    const total = types.reduce((a, t) => a + t.v, 0);
    const box = el.querySelector("#pay-donut");
    if (!total) {
      box.innerHTML = `<div class="empty" style="padding:34px">مفيش مبيعات الشهر ده</div>`;
      return;
    }
    const R = 46, C = 2 * Math.PI * R;
    let offset = 0;
    const arcs = types.filter((t) => t.v > 0).map((t) => {
      const len = (t.v / total) * C;
      const arc = `<circle cx="60" cy="60" r="${R}" fill="none" stroke="${t.color}" stroke-width="15"
        stroke-dasharray="${len.toFixed(1)} ${(C - len).toFixed(1)}" stroke-dashoffset="${(-offset).toFixed(1)}"
        transform="rotate(-90 60 60)" stroke-linecap="butt"/>`;
      offset += len;
      return arc;
    }).join("");
    box.innerHTML = `
      <div class="hm-donut-wrap">
        <div class="hm-donut-box">
          <svg viewBox="0 0 120 120" class="donut">${arcs}
            <text x="60" y="58" text-anchor="middle" font-size="9" fill="var(--ink-3)">الإجمالي</text>
            <text x="60" y="72" text-anchor="middle" font-size="12" font-weight="700" fill="var(--ink)">${money(total)}</text>
          </svg>
        </div>
        <div class="hm-donut-legend">
          ${types.map((t) => `<div class="hm-dl-row"><i style="background:${t.color}"></i><span>${esc(t.label)}</span><b>${money(t.v)} ج.م</b></div>`).join("")}
        </div>
      </div>`;
  }

  // ---------- آخر الأنشطة ----------
  function activities() {
    const rows = [];
    activeSales().slice(-14).forEach((s) => rows.push({
      ts: s.createdAt && s.createdAt.toMillis ? s.createdAt.toMillis() : Date.parse(s.date || "") || 0,
      text: `فاتورة بيع ${s.invoiceNo || ""} — ${s.customerName || "عميل نقدي"}`,
      type: "بيع", pill: "ok", user: s.createdByName || "—",
      status: s.status === "cancelled" ? "ملغاة" : (Number(s.netPiastres || 0) > Number(s.paidPiastres || 0) ? "غير مسددة" : "مكتملة"),
      statusCls: s.status === "cancelled" ? "bad" : (Number(s.netPiastres || 0) > Number(s.paidPiastres || 0) ? "warn" : "ok")
    }));
    activePurchases().slice(-14).forEach((p) => rows.push({
      ts: p.createdAt && p.createdAt.toMillis ? p.createdAt.toMillis() : Date.parse(p.date || "") || 0,
      text: `فاتورة مشتريات ${p.invoiceNo || ""} — ${p.supplierName || "بدون مورد"}`,
      type: "مشتريات", pill: "warn", user: p.createdByName || "—",
      status: p.status === "cancelled" ? "ملغاة" : (Number(p.netPiastres || 0) > Number(p.paidPiastres || 0) ? "غير مسددة" : "مكتملة"),
      statusCls: p.status === "cancelled" ? "bad" : (Number(p.netPiastres || 0) > Number(p.paidPiastres || 0) ? "warn" : "ok")
    }));
    store.movements.slice(0, 14).forEach((m) => rows.push({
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
    if (kindFilter) rows = rows.filter((r) => r.type === kindFilter);
    rows = rows.slice(0, 8);
    el.querySelector("#act-count").textContent = rows.length;
    if (!rows.length) {
      box.innerHTML = `<div class="empty" style="padding:30px">مفيش أنشطة لسه — أول فاتورة هتظهر هنا</div>`;
      return;
    }
    box.innerHTML = `<div class="table-wrap"><table class="act-table hm-act">
      <thead><tr><th style="width:130px">الوقت</th><th>النشاط</th><th style="width:110px">التصنيف</th>
        <th style="width:150px">المستخدم</th><th style="width:120px">الحالة</th></tr></thead>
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
    const sub = el.querySelector("#hm-sub");
    if (sub) sub.textContent = `${greet}، ${(ctx.profile.name || "").split(" ")[0] || "أهلاً"} · ${fmtDate(todayISO())}`;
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
