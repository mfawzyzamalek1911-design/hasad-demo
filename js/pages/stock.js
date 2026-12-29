// ============================================================
// المخزون — رصيد كل صنف: الكمية بالشكارة، الوزن المتاح، سعر الكيلو، القيمة.
// الرصيد بيتغيّر بس من المشتريات والبيع، مش بيتعدل بإيد.
// ============================================================

import { db, COL, collection, onSnapshot, getDocs, query, where } from "../db.js";
import { esc, money, kg, num, emptyState, openModal, toast, toastError, parseKg, parseMoney, confirmBox, fmtDate } from "../util.js";
import {
  valueOfWeight as valOfWeight, adjustStock, resetWarehouseStock, updateItemSalePrice,
  kiloPrice, avgCostOf, stockValueOf,
  itemUnits, itemUnit, itemDefaultUnit, qtyInUnit, qtyLabel, unitPriceOf
} from "../db.js";
import { loadWarehouses, loadPartners } from "../lookups.js";
import { itemForm } from "../forms.js";

export async function render(el, ctx) {
  const store = { items: [], stock: {}, warehouses: [] };
  const unsubs = [];

  el.innerHTML = `
    <div class="page-head">
      <div>
        <div class="crumbs"><span>المخزون</span><span>/</span><b>أرصدة الأصناف</b></div>
        <h1>المخزون <span class="sub">الرصيد الفعلي لكل صنف في مخزنه</span></h1>
      </div>
      <div class="head-actions">
        <button class="btn" id="refresh">تحديث الأرصدة</button>
        <button class="btn" id="stocktake">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M9 11l3 3 8-8"/><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9"/></svg>
          جرد المخزون
        </button>
        <button class="btn primary" id="add-item">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
          إضافة صنف
        </button>
      </div>
    </div>
    <div class="stats" id="stats"></div>
    <div class="card">
      <div class="filters">
        <div class="search">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <input id="q" placeholder="ابحث باسم الصنف أو الكود…">
        </div>
        <select class="sel" id="f-warehouse"><option value="">كل المخازن</option></select>
        <select class="sel" id="f-status">
          <option value="">كل الحالات</option>
          <option value="low">تحت الحد الأدنى</option>
          <option value="ok">متاح</option>
          <option value="zero">خلص</option>
        </select>
      </div>
      <div id="table-box"></div>
    </div>`;

  el.classList.add("stock-page");

  unsubs.push(onSnapshot(collection(db, COL.items), (snap) => {
    store.items = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.name.localeCompare(b.name, "ar"));
    paint();
  }));
  unsubs.push(onSnapshot(collection(db, COL.stock), (snap) => {
    store.stock = {};
    snap.docs.forEach((d) => (store.stock[d.id] = d.data()));
    paint();
  }));
  unsubs.push(onSnapshot(collection(db, COL.warehouses), (snap) => {
    store.warehouses = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.name.localeCompare(b.name, "ar"));
    const sel = el.querySelector("#f-warehouse");
    sel.innerHTML = `<option value="">كل المخازن</option>` +
      store.warehouses.map((w) => `<option value="${w.id}">${esc(w.name)}</option>`).join("");
    paint();
  }));

  el.querySelector("#q").addEventListener("input", paint);
  el.querySelector("#f-warehouse").addEventListener("change", paint);
  el.querySelector("#f-status").addEventListener("change", paint);
  el.querySelector("#refresh").onclick = () => paint();
  el.querySelector("#add-item").onclick = async () => {
    const [warehouses, suppliers] = await Promise.all([loadWarehouses(), loadPartners("suppliers")]);
    itemForm({ ctx, warehouses, suppliers, existingCodes: store.items.map((i) => i.code), onSaved: () => paint() });
  };

  function rowsData() {
    return store.items.map((it) => {
      const st = store.stock[it.id] || { weightGrams: 0 };
      const weight = Number(st.weightGrams || 0);
      const sacks = it.sackWeightGrams ? weight / it.sackWeightGrams : 0;
      const value = stockValueOf(it, weight); // قيمة المخزون بالتكلفة المتوسطة
      const low = sacks < Number(it.minSacks || 0);
      return { ...it, weightGrams: weight, sacks, value, low };
    });
  }

  function paint() {
    const q = el.querySelector("#q").value.trim().toLowerCase();
    const wh = el.querySelector("#f-warehouse").value;
    const status = el.querySelector("#f-status").value;

    let rows = rowsData();
    // الإحصائيات بتتحسب على الكل (مش على نتايج البحث)
    const all = rows;
    const totalWeight = all.reduce((s, r) => s + r.weightGrams, 0);
    const totalValue = all.reduce((s, r) => s + r.value, 0);
    const lowCount = all.filter((r) => r.low).length;

    el.querySelector("#stats").innerHTML = `
      <div class="card stat"><div class="si g">
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 8l9-5 9 5-9 5-9-5z"/><path d="M3 8v8l9 5 9-5V8"/></svg></div>
        <div><div class="k">عدد الأصناف</div><div class="v">${num(all.length)}</div>
        <div class="trend">على ${num(store.warehouses.length)} مخزن</div></div></div>
      <div class="card stat"><div class="si b">
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3v18M5 8h14M5 16h14"/></svg></div>
        <div><div class="k">إجمالي المخزون</div><div class="v">${kg(totalWeight)} <small>كجم</small></div>
        <div class="trend">${num(Math.round(all.reduce((s, r) => s + r.sacks, 0)))} شكارة</div></div></div>
      <div class="card stat"><div class="si p">
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 19V5h16v14z"/><path d="M8 12h8"/></svg></div>
        <div><div class="k">قيمة المخزون</div><div class="v">${money(totalValue)} <small>ج.م</small></div>
        <div class="trend">بسعر الكيلو المسجل</div></div></div>
      <div class="card stat"><div class="si y">
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 2.5 17.4A2 2 0 0 0 4.2 20h15.6a2 2 0 0 0 1.7-2.6L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg></div>
        <div><div class="k">أصناف تحت الحد الأدنى</div><div class="v">${num(lowCount)}</div>
        <div class="trend" style="color:var(--amber)">محتاجة إعادة طلب</div></div></div>`;

    // الفلترة
    if (q) rows = rows.filter((r) => (r.name + " " + r.code + " " + (r.supplierName || "")).toLowerCase().includes(q));
    if (wh) rows = rows.filter((r) => r.warehouseId === wh);
    if (status === "low") rows = rows.filter((r) => r.low);
    if (status === "ok") rows = rows.filter((r) => !r.low && r.weightGrams > 0);
    if (status === "zero") rows = rows.filter((r) => r.weightGrams <= 0);

    const box = el.querySelector("#table-box");
    if (!store.items.length) {
      box.innerHTML = emptyState("مفيش أصناف مسجلة", "أضف أصناف من صفحة البيانات الأساسية.");
      return;
    }
    if (!rows.length) {
      box.innerHTML = emptyState("مفيش نتايج مطابقة", "جرّب تغيّر البحث أو الفلتر.");
      return;
    }
    // جدول الأصناف بسطور متبادلة (سطر أخضر فاتح وسطر أبيض) — طلب العميل
    box.innerHTML = `
      <div class="table-wrap"><table class="itable">
        <thead><tr>
          <th>الصنف</th>
          <th style="width:120px">المخزن</th>
          <th style="width:100px">المخزون</th>
          <th style="width:104px">متوسط التكلفة <small>/ شيكارة</small></th>
          <th style="width:90px">سعر البيع <small>/ كيلو</small></th>
          <th style="width:98px">قيمة المخزون</th>
          <th style="width:104px">الحالة</th>
          <th style="width:248px">إجراءات</th>
        </tr></thead>
        <tbody>
          ${rows.map((r) => {
            const avg = avgCostOf(r);
            const saleKilo = Number(r.saleKiloPricePiastres || 0);
            const chip = r.weightGrams <= 0
              ? '<span class="pill bad">خلص</span>'
              : r.low
                ? `<span class="pill warn">تحت الحد (${num(r.minSacks)})</span>`
                : '<span class="pill ok">متاح</span>';
            const du = itemDefaultUnit(r);
            const sackU = itemUnit(r, "sack");
            const qty = qtyInUnit(r.weightGrams, du);
            const second = du.key === "kg"
              ? qtyInUnit(r.weightGrams, sackU).toFixed(2) + " شيكارة"
              : kg(r.weightGrams) + " كجم";
            return `<tr class="click ${r.low ? "lowrow" : ""}" data-row="${r.id}" title="اضغط تفتح كارت الصنف">
              <td class="item-name">${esc(r.name)}<small class="code">${esc(r.code)}</small><span class="m-pill">${chip}</span></td>
              <td class="wh" title="${esc(r.warehouseName || "")}">${esc(r.warehouseName || "—")}</td>
              <td class="num"><b class="sacks">${qty.toFixed(2)}</b> <small class="unit">${esc(du.name)}</small><small class="kgsub">${second}</small><small class="m-sale">بيع ${saleKilo ? money(saleKilo) : "—"} / كيلو</small></td>
              <td class="num">${money(Math.round(avg * Number(r.sackWeightGrams || 0) / 1000))} <small class="unit">/ شيكارة</small><small class="kgsub">${money(avg)} / كيلو</small></td>
              <td class="num">${saleKilo ? money(unitPriceOf(du, Number(r.saleSackPricePiastres || 0), r)) + ' <small class="unit">/ ' + esc(du.name) + '</small>' : '<span style="color:var(--red)">محتاج سعر</span>'}</td>
              <td class="num">${money(r.value)} <small class="unit">ج.م</small></td>
              <td>${chip}</td>
              <td class="acts">
                <button class="mini" data-price="${r.id}" title="تعديل السعر" aria-label="تعديل السعر">
                  <span class="lg">تعديل السعر</span>
                  <svg class="i" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M20.6 12.6 12 21.2l-9.2-9.2V4h8l9.8 8.6z"/><circle cx="7.5" cy="7.5" r="1.3"/></svg>
                </button>
                <button class="mini" data-edit="${r.id}" title="تعديل الصنف" aria-label="تعديل الصنف">
                  <span class="lg">تعديل الصنف</span>
                  <svg class="i" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L18 10l-4-4L4 16v4z"/><path d="M14 6l4 4"/></svg>
                </button>
                <button class="mini" data-open-card="${r.id}" title="كارت الصنف" aria-label="كارت الصنف">
                  <span class="lg">كارت الصنف</span>
                  <svg class="i" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="5" width="19" height="14" rx="2"/><circle cx="8" cy="12" r="2.2"/><path d="M13.5 10.5h5M13.5 14h4"/></svg>
                </button>
              </td>
            </tr>`;
          }).join("")}
        </tbody>
      </table></div>`;

    // الضغط على السطر نفسه يفتح كارت الصنف (غير الأزرار)
    box.querySelectorAll("[data-row]").forEach((tr) => {
      tr.onclick = (e) => {
        if (e.target.closest("[data-price]") || e.target.closest("[data-edit]") || e.target.closest("[data-open-card]")) return;
        itemCard(tr.dataset.row);
      };
    });
    box.querySelectorAll("[data-open-card]").forEach((b) => {
      b.onclick = () => itemCard(b.dataset.openCard);
    });
    box.querySelectorAll("[data-price]").forEach((b) => {
      b.onclick = () => {
        const it = store.items.find((i) => i.id === b.dataset.price);
        if (it) priceDialog(it, () => paint());
      };
    });
    box.querySelectorAll("[data-edit]").forEach((b) => {
      b.onclick = async () => {
        const it = store.items.find((i) => i.id === b.dataset.edit);
        if (!it) return;
        const [warehouses, suppliers] = await Promise.all([loadWarehouses(), loadPartners("suppliers")]);
        itemForm({ ctx, item: it, warehouses, suppliers, existingCodes: store.items.map((i) => i.code), onSaved: () => paint() });
      };
    });
  }

  el.querySelector("#stocktake").onclick = openStocktake;


  // نافذة سريعة لتعديل سعر البيع (من غير الفورم الكامل)
  function priceDialog(item, onDone = null) {
    const current = Number(item.saleSackPricePiastres || 0);
    const m = openModal({
      title: "تعديل سعر البيع — " + item.name,
      body: `
        <div class="fields">
          <div class="field accent"><label class="lbl">سعر البيع للشكارة (ج.م) <i>*</i></label>
            <input class="input mono" id="sp-sack" inputmode="decimal" value="${current ? money(current) : ""}" placeholder="2650"></div>
          <div class="field"><label class="lbl">سعر بيع الكيلو (بيتحسب لوحده)</label>
            <input class="input mono" id="sp-kilo" readonly value="${current ? money(kiloPrice(current, item.sackWeightGrams)) : "—"}"></div>
        </div>
        <p style="font-size:11.5px;color:var(--ink-3);line-height:1.8">
          وزن الشكارة: <b>${kg(item.sackWeightGrams)} كجم</b>.
          سعر الشراء (متوسط التكلفة): <b>${money(Number(item.avgCostKiloPiastres || item.kiloPricePiastres || 0))} ج.م / كيلو</b>.
          السعر ده هو اللي هيستخدم في فواتير البيع الجاية.
        </p>`,
      footer: `<button class="btn" data-close>إلغاء</button>
               <button class="btn primary" id="sp-save">حفظ السعر</button>`
    });
    const inp = m.body.querySelector("#sp-sack");
    const kiloOut = m.body.querySelector("#sp-kilo");
    inp.oninput = () => {
      const v = parseMoney(inp.value);
      kiloOut.value = v ? money(kiloPrice(v, item.sackWeightGrams)) : "—";
    };
    inp.focus();
    m.foot.querySelector("#sp-save").onclick = async () => {
      const v = parseMoney(inp.value);
      if (!v || v <= 0) return toast("اكتب سعر بيع أكبر من صفر.", "err");
      const btn = m.foot.querySelector("#sp-save");
      btn.disabled = true;
      try {
        await updateItemSalePrice(item.id, v, item.sackWeightGrams);
        toast("تم تعديل سعر البيع", "ok");
        m.close();
        if (onDone) onDone();
      } catch (err) {
        toastError(err);
        btn.disabled = false;
      }
    };
  }

  // ============================ كارت الصنف ============================
  async function itemCard(itemId) {
    const item = store.items.find((i) => i.id === itemId);
    if (!item) return;
    const avg = avgCostOf(item); // متوسط التكلفة للكيلو
    const units = itemUnits(item);
    const sackU = itemUnit(item, "sack");
    let cardUnitKey = itemDefaultUnit(item).key; // الكارت بيتعرض بالوحدة دي (شيكارة افتراضيًا)

    const m = openModal({
      title: "كارت الصنف — " + item.name,
      wide: true,
      body: `<div class="empty"><b>جاري تحميل الحركات…</b></div>`,
      footer: `<button class="btn" data-close>إغلاق</button>
               <button class="btn" id="edit-price">تعديل السعر</button>
               <button class="btn primary" id="edit-item">تعديل الصنف</button>`
    });
    m.foot.querySelector("#edit-price").onclick = () => {
      m.close();
      priceDialog(item, () => paint());
    };
    m.foot.querySelector("#edit-item").onclick = async () => {
      m.close();
      const [warehouses, suppliers] = await Promise.all([loadWarehouses(), loadPartners("suppliers")]);
      itemForm({
        ctx, item, warehouses, suppliers,
        existingCodes: store.items.map((i) => i.code),
        onSaved: () => paint()
      });
    };
    try {
      const snap = await getDocs(query(collection(db, COL.itemMoves), where("itemId", "==", itemId)));
      const moves = snap.docs.map((d) => d.data()).sort((a, b) => {
        if (a.date !== b.date) return a.date < b.date ? -1 : 1;
        const at = a.createdAt && a.createdAt.toMillis ? a.createdAt.toMillis() : 0;
        const bt = b.createdAt && b.createdAt.toMillis ? b.createdAt.toMillis() : 0;
        return at - bt;
      });
      const current = Number((store.stock[itemId] || {}).weightGrams || 0);

      const paintCard = () => {
        const u = itemUnit(item, cardUnitKey);
        const qty = qtyInUnit(current, u);
        const second = u.key === "kg"
          ? qtyInUnit(current, sackU).toFixed(2) + " شيكارة"
          : kg(current) + " كجم";
        const unitSale = unitPriceOf(u, Number(item.saleSackPricePiastres || 0), item);
        const unitCost = Math.round(Number(avg) * u.grams / 1000);
        const unitProfit = unitSale - unitCost;
        const unitLastBuy = unitPriceOf(u, Number(item.lastPurchaseSackPricePiastres || item.sackPricePiastres || 0), item);

        // حركات الصنف بالوحدة المختارة
        let running = 0;
        const rows = moves.map((mv) => {
          const isIn = mv.type === "in";
          const isAdj = mv.type === "adjust";
          const delta = isIn ? Number(mv.weightGrams) : isAdj ? (String(mv.note || "").includes("زيادة") ? Number(mv.weightGrams) : -Number(mv.weightGrams)) : -Number(mv.weightGrams);
          running += delta;
          const cell = (grams) => grams
            ? `<b>${qtyInUnit(grams, u).toFixed(2)}</b> <small class="unit">${esc(u.name)}</small><small class="kgsub">${kg(grams)} كجم</small>`
            : "—";
          return `<tr>
            <td class="num" style="text-align:right;width:100px">${fmtDate(mv.date)}</td>
            <td style="width:90px"><span class="pill ${isIn ? "ok" : isAdj ? "warn" : "mute"}">${isIn ? "داخل" : isAdj ? "تسوية" : "خارج"}</span></td>
            <td>${esc(mv.note || "")}</td>
            <td class="code" style="width:90px">${esc(mv.refNo || "—")}</td>
            <td class="num" style="width:110px">${isIn || (isAdj && delta > 0) ? cell(Number(mv.weightGrams)) : "—"}</td>
            <td class="num" style="width:110px">${!isIn && !(isAdj && delta > 0) ? cell(Number(mv.weightGrams)) : "—"}</td>
            <td class="num" style="width:120px">${cell(running)}</td>
          </tr>`;
        }).join("");

        m.body.innerHTML = `
          <div class="filters" style="padding:0 0 8px">
            <div class="muted" style="font-size:11.5px;flex:1">الكميات والأسعار بالوحدة المختارة — والكيلو تحت كل رقم</div>
            <select class="sel" id="card-unit" style="min-width:140px">
              ${units.map((x) => `<option value="${x.key}" ${x.key === u.key ? "selected" : ""}>${esc(x.name)}</option>`).join("")}
            </select>
          </div>
          <dl class="dl">
            <div><dt>الكود</dt><dd class="code">${esc(item.code)}</dd></div>
            <div><dt>المورد</dt><dd>${esc(item.supplierName || "—")}</dd></div>
            <div><dt>المخزن</dt><dd>${esc(item.warehouseName || "—")}</dd></div>
            <div><dt>متوسط التكلفة</dt><dd>${money(unitCost)} <span style="color:var(--ink-3);font-weight:400">/ ${esc(u.name)}</span>
              <div class="cell-sub">${money(avg)} / كيلو · ${kg(u.grams)} كجم للوحدة</div></dd></div>
            <div><dt>آخر سعر شراء</dt><dd>${Number(item.lastPurchaseSackPricePiastres || item.sackPricePiastres || 0)
              ? `${money(unitLastBuy)} ج.م / ${esc(u.name)}`
              : "—"}
              <div class="cell-sub">${item.lastPurchaseAt ? fmtDate(item.lastPurchaseAt) : ""}</div></dd></div>
            <div><dt>سعر البيع</dt><dd>${Number(item.saleSackPricePiastres || 0)
              ? `${money(unitSale)} ج.م / ${esc(u.name)} <span style="color:var(--ink-3);font-weight:400">(${money(item.saleKiloPricePiastres)} / كيلو)</span>`
              : '<span class="pill bad">محتاج سعر بيع</span>'}</dd></div>
            <div><dt>الربح للوحدة</dt><dd>${Number(item.saleSackPricePiastres || 0)
              ? `<b style="color:${unitProfit >= 0 ? "var(--accent-dk)" : "var(--red)"}">${money(unitProfit)} ج.م</b>
                 <span style="color:var(--ink-3);font-weight:400">(${money(Number(item.saleKiloPricePiastres) - avg)} / كيلو)</span>`
              : "—"}</dd></div>
            <div><dt>قيمة المخزون</dt><dd>${money(stockValueOf(item, current))} ج.م</dd></div>
            <div><dt>الرصيد الحالي</dt><dd style="font-weight:700">${qty.toFixed(2)} ${esc(u.name)} <span style="font-weight:400;color:var(--ink-3)">(${second})</span></dd></div>
          </dl>
          ${moves.length ? `
          <div class="table-wrap"><table>
            <thead><tr><th>التاريخ</th><th>النوع</th><th>البيان</th><th>المستند</th>
              <th>داخل</th><th>خارج</th><th>الرصيد</th></tr></thead>
            <tbody>${rows}</tbody>
          </table></div>` : `<div class="empty"><b>مفيش حركات للصنف ده لسه</b>أول استلام أو بيع هيظهر هنا.</div>`}`;

        const sel = m.body.querySelector("#card-unit");
        if (sel) sel.onchange = () => { cardUnitKey = sel.value; paintCard(); };
      };

      paintCard();
    } catch (err) {
      m.body.innerHTML = `<div class="empty"><b>حصل خطأ في تحميل الحركات</b>${esc(err.message || "")}</div>`;
    }
  }

  // ============================ الجرد ============================
  function openStocktake() {
    if (!store.items.length) return toast("مفيش أصناف تعمل عليها جرد.", "err");
    const m = openModal({
      title: "جرد المخزون",
      wide: true,
      size: "xl",
      body: `
        <div class="tabs" style="padding:0 0 8px">
          <button class="tab on" data-mode="count">جرد فعلي</button>
          <button class="tab" data-mode="expected">الكمية المتوقعة</button>
          <button class="tab" data-mode="reset">تصفير المخزن</button>
        </div>
        <div id="st-body"></div>`,
      footer: `<button class="btn" data-close>إغلاق</button>`
    });

    const body = m.body.querySelector("#st-body");

    // ============ جرد فعلي ============
    // الشكارة هي الوحدة الأساسية هنا (زي باقي النظام)، وكل سطر فيه سويتش للكجم
    // لو المستخدم بيوزن بدل ما يعدّ. في الحالتين الوزن بالجرام هو اللي بيتحفظ.
    const units = {}; // itemId → "sack" (افتراضي) | "kg"
    const parseDec = (str) => {
      const clean = String(str ?? "").replace(/[,\s]/g, "");
      if (clean === "" || isNaN(Number(clean))) return null;
      return Number(clean);
    };
    const sacksOf = (grams, sackWeight) => (sackWeight ? grams / sackWeight : 0);
    const fmtSacks = (n) => Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    const paintCount = () => {
      body.innerHTML = `
        <p style="font-size:12px;color:var(--ink-3);line-height:1.9;margin-bottom:10px">
          اعدّ الشكارة اللي في المخزن واكتب العدد — الشكارة هي الوحدة الأساسية.
          لو بتوزن بدل ما تعدّ، بدّل الوحدة لـ"كجم" من جنب الخانة. النظام هيعدّل الرصيد
          ليطابق اللي كتبته ويسجل الفرق في سجل الجرد. سيب الخانة فاضية لو الصنف زي ما هو.
        </p>
        <div class="table-wrap"><table>
          <thead><tr><th>الكود</th><th>الصنف</th><th>المخزن</th>
            <th style="width:150px">النظام</th>
            <th style="width:210px">الجرد الفعلي</th>
            <th style="width:170px">الفرق</th>
            <th style="width:110px">قيمة الفرق</th></tr></thead>
          <tbody>
            ${store.items.map((it) => {
              const w = Number((store.stock[it.id] || {}).weightGrams || 0);
              const sw = Number(it.sackWeightGrams) || 0;
              const unit = sw ? (units[it.id] || "sack") : "kg";
              return `<tr>
                <td class="code">${esc(it.code)}</td>
                <td class="item-name">${esc(it.name)}</td>
                <td class="muted">${esc(it.warehouseName || "—")}</td>
                <td class="num">
                  <div>${sw ? fmtSacks(sacksOf(w, sw)) + " شكارة" : "—"}</div>
                  <div class="cell-sub">${kg(w)} كجم</div>
                </td>
                <td>
                  <div class="st-count">
                    <input class="input mono" data-count="${it.id}" data-before="${w}" inputmode="decimal" placeholder="—" style="height:30px">
                    ${sw ? `<div class="unit-sw">
                      <button type="button" class="${unit === "sack" ? "on" : ""}" data-unit="${it.id}" data-u="sack">شكارة</button>
                      <button type="button" class="${unit === "kg" ? "on" : ""}" data-unit="${it.id}" data-u="kg">كجم</button>
                    </div>` : `<span class="cell-sub" style="white-space:nowrap">وزن الشكارة مش محدد</span>`}
                  </div>
                  <div class="cell-sub" data-conv="${it.id}"></div>
                </td>
                <td class="num" data-diff="${it.id}">—</td>
                <td class="num" data-val="${it.id}">—</td>
              </tr>`;
            }).join("")}
          </tbody>
        </table></div>
        <div style="margin-top:10px"><button class="btn primary" id="apply-count">تطبيق الجرد</button></div>`;

      // بنحسب الوزن بالجرام من اللي اتكتب، ونعرض الرقم بالوحدتين مع بعض
      const recalc = (itemId) => {
        const it = store.items.find((x) => x.id === itemId);
        const sw = Number(it.sackWeightGrams) || 0;
        const unit = sw ? (units[itemId] || "sack") : "kg";
        const before = Number((store.stock[itemId] || {}).weightGrams || 0);
        const inp = body.querySelector(`[data-count="${itemId}"]`);
        const conv = body.querySelector(`[data-conv="${itemId}"]`);
        const diffCell = body.querySelector(`[data-diff="${itemId}"]`);
        const valCell = body.querySelector(`[data-val="${itemId}"]`);
        const dec = parseDec(inp.value);
        if (dec === null) {
          conv.textContent = "";
          diffCell.innerHTML = "—";
          valCell.textContent = "—";
          return;
        }
        const grams = unit === "sack" ? Math.round(dec * sw) : Math.round(dec * 1000);
        conv.textContent = unit === "sack"
          ? `= ${kg(grams)} كجم`
          : (sw ? `= ${fmtSacks(sacksOf(grams, sw))} شكارة` : "");
        const diff = grams - before;
        const sign = diff > 0 ? "+" : diff < 0 ? "−" : "";
        const diffSacks = sw ? `${sign}${fmtSacks(Math.abs(sacksOf(diff, sw)))} شكارة` : "";
        const diffKg = `${sign}${kg(Math.abs(diff))} كجم`;
        diffCell.innerHTML = diff === 0
          ? `<div style="color:var(--ink-3)">مطابق</div>`
          : `<div>${unit === "sack" ? diffSacks : diffKg}</div>
             <div class="cell-sub">${unit === "sack" ? diffKg : diffSacks}</div>`;
        diffCell.style.color = diff === 0 ? "" : diff > 0 ? "var(--accent-dk)" : "var(--red)";
        const val = valOfWeight(Math.abs(diff), Number(it.kiloPricePiastres) || 0);
        valCell.textContent = diff === 0 ? "—" : sign + money(val);
        valCell.style.color = diff === 0 ? "" : diff > 0 ? "var(--accent-dk)" : "var(--red)";
      };

      body.querySelectorAll("[data-count]").forEach((inp) => {
        inp.oninput = () => recalc(inp.dataset.count);
      });

      // سويتش الوحدة: بنحوّل الرقم المكتوب للوحدة الجديدة عشان المعنى ما يتغيّرش
      body.querySelectorAll("[data-unit]").forEach((btn) => {
        btn.onclick = () => {
          const id = btn.dataset.unit;
          const next = btn.dataset.u;
          const it = store.items.find((x) => x.id === id);
          const sw = Number(it.sackWeightGrams) || 0;
          const cur = units[id] || "sack";
          if (cur === next) return;
          const inp = body.querySelector(`[data-count="${id}"]`);
          const dec = parseDec(inp.value);
          if (dec !== null && sw) {
            const grams = cur === "sack" ? dec * sw : dec * 1000;
            inp.value = next === "sack" ? fmtSacks(sacksOf(grams, sw)) : kg(grams);
          }
          units[id] = next;
          body.querySelectorAll(`[data-unit="${id}"]`).forEach((b2) => {
            b2.classList.toggle("on", b2.dataset.u === next);
          });
          recalc(id);
        };
      });

      body.querySelector("#apply-count").onclick = async () => {
        const changes = [];
        for (const it of store.items) {
          const inp = body.querySelector(`[data-count="${it.id}"]`);
          const dec = parseDec(inp.value);
          if (dec === null) continue;
          const sw = Number(it.sackWeightGrams) || 0;
          const unit = sw ? (units[it.id] || "sack") : "kg";
          const after = unit === "sack" ? Math.round(dec * sw) : Math.round(dec * 1000);
          const before = Number((store.stock[it.id] || {}).weightGrams || 0);
          if (after !== before) changes.push({ itemId: it.id, before, after, unit });
        }
        if (!changes.length) return toast("مفيش فروق — مفيش حاجة تتعدل.", "err");
        const ok = await confirmBox(`هيتم تعديل رصيد ${changes.length} صنف ليطابق الجرد. تكمل؟`, { okText: "تطبيق الجرد" });
        if (!ok) return;
        try {
          for (const c of changes) {
            await adjustStock({
              itemId: c.itemId,
              newWeightGrams: c.after,
              mode: "count",
              note: c.unit === "sack" ? "جرد فعلي (شكارة)" : "جرد فعلي (كجم)"
            }, ctx.profile);
          }
          toast("تم تطبيق الجرد وتسجيل الفروق", "ok");
          m.close();
          paint();
        } catch (err) { toastError(err); }
      };
    };

    const paintExpected = () => {
      const total = store.items.reduce((s, it) => s + Number((store.stock[it.id] || {}).weightGrams || 0), 0);
      body.innerHTML = `
        <p style="font-size:12px;color:var(--ink-3);line-height:1.9;margin-bottom:10px">
          دي الكمية اللي النظام حاسبها لوحده من فواتير الاستلام ناقص المبيعات — الرصيد الدفتري.
          استخدمها للمقارنة مع الجرد الفعلي.
        </p>
        <div class="table-wrap"><table>
          <thead><tr><th>الكود</th><th>الصنف</th><th>المخزن</th><th style="width:120px">الوزن (كجم)</th><th style="width:110px">شكارة</th></tr></thead>
          <tbody>
            ${store.items.map((it) => {
              const w = Number((store.stock[it.id] || {}).weightGrams || 0);
              const sacks = it.sackWeightGrams ? w / it.sackWeightGrams : 0;
              return `<tr><td class="code">${esc(it.code)}</td><td class="item-name">${esc(it.name)}</td>
                <td class="muted">${esc(it.warehouseName || "—")}</td>
                <td class="num">${kg(w)}</td><td class="num">${sacks.toFixed(2)}</td></tr>`;
            }).join("")}
          </tbody>
        </table></div>
        <div style="margin-top:10px;font-weight:700;font-size:13px">إجمالي المخزن: ${kg(total)} كجم</div>`;
    };

    const paintReset = () => {
      body.innerHTML = `
        <p style="font-size:12px;color:var(--red);line-height:1.9;margin-bottom:10px;font-weight:700">
          التصفير بيخلي كل أرصدة المخزن صفر ويسجل الحركة. مينفعش يترجع إلا بجرد جديد.
        </p>
        <div class="fields">
          <div class="field"><label class="lbl">المخزن</label>
            <select class="input" id="st-wh">
              <option value="">— اختر —</option>
              ${store.warehouses.map((w) => `<option value="${w.id}">${esc(w.name)}</option>`).join("")}
            </select></div>
          <div class="field"><label class="lbl">سبب التصفير</label>
            <input class="input" id="st-note" placeholder="مثلًا: بداية سنة جديدة"></div>
        </div>
        <div style="margin-top:10px"><button class="btn danger" id="apply-reset">تصفير أرصدة المخزن</button></div>`;
      body.querySelector("#apply-reset").onclick = async () => {
        const wh = body.querySelector("#st-wh").value;
        const note = body.querySelector("#st-note").value.trim();
        if (!wh) return toast("اختار المخزن.", "err");
        const ok = await confirmBox("هيتم تصفير كل أرصدة المخزن المختار. متأكد؟", { okText: "تصفير", danger: true });
        if (!ok) return;
        try {
          const res = await resetWarehouseStock({ warehouseId: wh, note }, ctx.profile);
          toast(`تم التصفير — ${res.items} صنف`, "ok");
          m.close();
          paint();
        } catch (err) { toastError(err); }
      };
    };

    m.body.querySelectorAll(".tab").forEach((t) => {
      t.onclick = () => {
        m.body.querySelectorAll(".tab").forEach((x) => x.classList.remove("on"));
        t.classList.add("on");
        if (t.dataset.mode === "count") paintCount();
        if (t.dataset.mode === "expected") paintExpected();
        if (t.dataset.mode === "reset") paintReset();
      };
    });
    paintCount();
  }

  paint();
  return () => { el.classList.remove("stock-page"); unsubs.forEach((u) => u()); };
}
