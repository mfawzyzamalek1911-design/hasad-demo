// ============================================================
// المخزون — رصيد كل صنف: الكمية بالشكارة، الوزن المتاح، سعر الكيلو، القيمة.
// الرصيد بيتغيّر بس من المشتريات والبيع، مش بيتعدل بإيد.
// ============================================================

import { db, COL, collection, onSnapshot, getDocs, query, where } from "../db.js?b=2026-12-30c";
import { esc, money, kg, num, emptyState, openModal, toast, toastError, parseKg, parseMoney, confirmBox, fmtDate, fmtDateTime } from "../util.js?b=2026-12-30c";

const timeOf = (ts) => { const v = ts ? fmtDateTime(ts) : ""; return v ? v.split(" ").slice(1).join(" ") : "—"; };
import {
  valueOfWeight as valOfWeight, adjustStock, resetWarehouseStock, updateItemSalePrice,
  kiloPrice, avgCostOf, stockValueOf,
  itemUnits, itemUnit, itemDefaultUnit, qtyInUnit, qtyLabel, unitPriceOf
} from "../db.js?b=2026-12-30c";
import { loadWarehouses, loadPartners } from "../lookups.js?b=2026-12-30c";
import { itemForm } from "../forms.js?b=2026-12-30c";
import { head, btnPri, btnOut, kpi, kpiWrap, nav, dots, bindMenus, spill, exportCsv, I } from "../listui.js?b=2026-12-30c";

export async function render(el, ctx) {
  const store = { items: [], stock: {}, warehouses: [] };
  const unsubs = [];

  el.innerHTML = `
    ${head({
      crumbs: ["المخزون", "أرصدة الأصناف"],
      title: "المخزون",
      sub: "الرصيد الفعلي لكل صنف في مخزنه — بيتغيّر من المشتريات والبيع بس.",
      actions: btnPri("add-item", "إضافة صنف", I.plus) + btnOut("stocktake", "جرد المخزون", I.check) + btnOut("refresh", "تحديث الأرصدة", I.reset)
    })}
    <div id="stats"></div>
    <div id="st-nav">${nav([
      { k: "", label: "كل الأصناف" },
      { k: "ok", label: "متاح" },
      { k: "low", label: "تحت الحد الأدنى" },
      { k: "zero", label: "خلص" }
    ], "")}</div>
    <div class="pur-filters">
      <label class="pur-f q"><span>بحث</span><div class="pur-in">${I.search}<input id="q" placeholder="ابحث باسم الصنف أو الكود…"></div></label>
      <label class="pur-f"><span>المخزن</span><select class="pur-sel" id="f-warehouse"><option value="">كل المخازن</option></select></label>
      <label class="pur-f"><span>الحالة</span>
        <select class="pur-sel" id="f-status">
          <option value="">كل الحالات</option>
          <option value="low">تحت الحد الأدنى</option>
          <option value="ok">متاح</option>
          <option value="zero">خلص</option>
        </select>
      </label>
      <button class="pur-reset" id="f-reset" title="إعادة ضبط الفلاتر">${I.reset}</button>
    </div>
    <div class="pur-card">
      <div class="pur-cardhead">
        <div class="pur-cardtitle">أرصدة الأصناف <span class="pur-count" id="st-count">0</span></div>
        <div class="pur-cardhint">اضغط على أي صف تفتح كارت الصنف</div>
      </div>
      <div class="pur-bar" id="st-bar"></div>
      <div id="table-box"></div>
      <div class="pur-foot" id="st-foot"></div>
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
  el.querySelector("#f-reset").onclick = () => {
    el.querySelector("#q").value = "";
    el.querySelector("#f-warehouse").value = "";
    el.querySelector("#f-status").value = "";
    el.querySelectorAll("#st-nav [data-nav]").forEach((b) => b.classList.toggle("on", b.dataset.nav === ""));
    paint();
  };
  el.querySelectorAll("#st-nav [data-nav]").forEach((b) => {
    b.onclick = () => {
      el.querySelector("#f-status").value = b.dataset.nav;
      el.querySelectorAll("#st-nav [data-nav]").forEach((x) => x.classList.toggle("on", x === b));
      paint();
    };
  });
  el.querySelector("#f-warehouse").addEventListener("change", paint);
  el.querySelector("#f-status").addEventListener("change", () => {
    const v = el.querySelector("#f-status").value;
    el.querySelectorAll("#st-nav [data-nav]").forEach((x) => x.classList.toggle("on", x.dataset.nav === v));
    paint();
  });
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

    el.querySelector("#stats").innerHTML = kpiWrap([
      kpi({ tone: "a", label: "عدد الأصناف", value: num(all.length), sub: `على ${num(store.warehouses.length)} مخزن`, icon: I.box }),
      kpi({ tone: "e", label: "إجمالي المخزون", value: kg(totalWeight) + " كجم", sub: `${num(Math.round(all.reduce((s2, r) => s2 + r.sacks, 0)))} شكارة`, icon: I.scale }),
      kpi({ tone: "c", label: "قيمة المخزون", value: money(totalValue), sub: "ج.م بمتوسط التكلفة", icon: I.wallet }),
      kpi({ tone: "b", label: "أصناف تحت الحد الأدنى", value: num(lowCount), sub: "محتاجة إعادة طلب", icon: I.alert }),
      kpi({ tone: "d", label: "أصناف خلصت", value: num(all.filter((r) => r.weightGrams <= 0).length), sub: "رصيدها صفر", icon: I.doc })
    ]);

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
    // جدول الأصناف — نفس لغة جداول الفواتير
    const sortKey = el.__stSort || "name";
    const sortDir = el.__stDir || "asc";
    rows = rows.slice().sort((a, b) => {
      let r = 0;
      if (sortKey === "qty") r = a.sacks - b.sacks;
      else if (sortKey === "value") r = a.value - b.value;
      else r = String(a.name || "").localeCompare(String(b.name || ""), "ar");
      return r * (sortDir === "asc" ? 1 : -1);
    });
    const arrow = (k) => `<span class="pur-arrow ${sortKey === k ? "on" : ""}">${sortKey === k ? (sortDir === "asc" ? "▲" : "▼") : "▾"}</span>`;
    const selSet = el.__stSel || (el.__stSel = new Set());
    const ids = new Set(rows.map((r) => r.id));
    [...selSet].forEach((id) => { if (!ids.has(id)) selSet.delete(id); });

    box.innerHTML = `
      <div class="table-wrap"><table class="pur-table">
        <thead><tr>
          <th class="pur-ck" style="width:38px"><input type="checkbox" id="st-ckall" title="تحديد الكل"></th>
          <th class="sortable" data-stsort="name">الصنف ${arrow("name")}</th>
          <th style="width:120px">المخزن</th>
          <th class="sortable" data-stsort="qty" style="width:130px">المخزون ${arrow("qty")}</th>
          <th style="width:150px">متوسط التكلفة</th>
          <th style="width:130px">سعر البيع</th>
          <th class="sortable" data-stsort="value" style="width:120px">قيمة المخزون ${arrow("value")}</th>
          <th style="width:110px">الحالة</th>
          <th style="width:150px"></th>
        </tr></thead>
        <tbody>
          ${rows.map((r) => {
            const avg = avgCostOf(r);
            const saleKilo = Number(r.saleKiloPricePiastres || 0);
            const tone = r.weightGrams <= 0 ? "bad" : r.low ? "warn" : "ok";
            const label = r.weightGrams <= 0 ? "خلص" : r.low ? `تحت الحد (${num(r.minSacks)})` : "متاح";
            const du = itemDefaultUnit(r);
            const sackU = itemUnit(r, "sack");
            const qty = qtyInUnit(r.weightGrams, du);
            const second = du.key === "kg"
              ? qtyInUnit(r.weightGrams, sackU).toFixed(2) + " شيكارة"
              : kg(r.weightGrams) + " كجم";
            const isSel = selSet.has(r.id);
            return `<tr class="pur-row ${isSel ? "on" : ""} ${r.low ? "lowrow" : ""}" data-row="${r.id}" title="اضغط تفتح كارت الصنف">
              <td class="pur-ck"><input type="checkbox" data-stck="${r.id}" ${isSel ? "checked" : ""}></td>
              <td class="pur-sup"><b>${esc(r.name)}</b><small>${esc(r.code)}</small></td>
              <td class="pur-by" title="${esc(r.warehouseName || "")}">${esc(r.warehouseName || "—")}</td>
              <td class="pur-amt"><b>${qty.toFixed(2)} ${esc(du.name)}</b><small>${second}</small></td>
              <td class="pur-amt"><b>${money(Math.round(avg * Number(r.sackWeightGrams || 0) / 1000))}</b><small>${money(avg)} / كيلو</small></td>
              <td class="pur-amt sell-cell">${saleKilo ? `<b>${money(unitPriceOf(du, Number(r.saleSackPricePiastres || 0), r))}</b><small>/ ${esc(du.name)}</small>` : '<span style="color:var(--red)">محتاج سعر</span>'}</td>
              <td class="pur-num">${money(r.value)}</td>
              <td><span class="spill ${tone}"><i></i>${esc(label)}</span></td>
              <td><div class="pur-act">
                <button class="pur-ibtn" data-price="${r.id}" title="تعديل السعر">${I.pencil}</button>
                <button class="pur-view" data-open-card="${r.id}">${I.eye} كارت</button>
                ${dots(r.id, [
                  { act: "card", label: "كارت الصنف", icon: I.eye },
                  { act: "price", label: "تعديل السعر", icon: I.pencil },
                  { act: "edit", label: "تعديل الصنف", icon: I.pencil }
                ])}
              </div></td>
            </tr>`;
          }).join("")}
        </tbody>
      </table></div>`;

    const cnt = el.querySelector("#st-count");
    if (cnt) cnt.textContent = num(rows.length);
    // شريط التحديد + التذييل
    const bar = el.querySelector("#st-bar");
    if (bar) {
      if (selSet.size) {
        bar.classList.add("on");
        bar.innerHTML = `<div class="pur-sel-info">${num(selSet.size)} صنف محدد</div>
          <div class="pur-sel-acts">
            <button class="pur-btn pri sm" id="st-csv">${I.csv} تصدير CSV</button>
            <button class="pur-btn out sm" id="st-copy">${I.copy} نسخ الأكواد</button>
            <button class="pur-btn ghost sm" id="st-clear">إلغاء التحديد</button>
          </div>`;
        bar.querySelector("#st-csv").onclick = () => exportCsv("hasad-stock",
          ["الصنف", "الكود", "المخزن", "المخزون", "شكارة", "متوسط التكلفة/كيلو", "سعر البيع/كيلو", "قيمة المخزون"],
          rows.filter((r) => selSet.has(r.id)).map((r) => [r.name, r.code, r.warehouseName || "",
            qtyInUnit(r.weightGrams, itemDefaultUnit(r)).toFixed(2) + " " + itemDefaultUnit(r).name,
            (r.sackWeightGrams ? (r.weightGrams / r.sackWeightGrams).toFixed(2) : "0"),
            money(avgCostOf(r)), money(Number(r.saleKiloPricePiastres || 0)), money(r.value)]));
        bar.querySelector("#st-copy").onclick = () => {
          navigator.clipboard.writeText(rows.filter((r) => selSet.has(r.id)).map((r) => r.code).join("\n"))
            .then(() => toast("اتنسخت أكواد " + selSet.size + " صنف"))
            .catch(() => toast("المتصفح مش سامح بالنسخ", "err"));
        };
        bar.querySelector("#st-clear").onclick = () => { selSet.clear(); paint(); };
      } else { bar.classList.remove("on"); bar.innerHTML = ""; }
    }
    const footBox = el.querySelector("#st-foot");
    if (footBox) {
      const v = rows.reduce((a, r) => a + r.value, 0);
      footBox.innerHTML = `<span>عرض ${num(rows.length)} من ${num(store.items.length)} صنف</span>
        <span>قيمة المعروض ${money(v)} ج.م</span>`;
    }
    const ckAll = box.querySelector("#st-ckall");
    if (ckAll) {
      ckAll.checked = rows.length > 0 && rows.every((r) => selSet.has(r.id));
      ckAll.onchange = () => {
        if (ckAll.checked) rows.forEach((r) => selSet.add(r.id));
        else rows.forEach((r) => selSet.delete(r.id));
        paint();
      };
    }
    box.querySelectorAll("[data-stck]").forEach((cb) => {
      cb.onclick = (e) => {
        e.stopPropagation();
        if (cb.checked) selSet.add(cb.dataset.stck); else selSet.delete(cb.dataset.stck);
        paint();
      };
    });
    box.querySelectorAll("[data-stsort]").forEach((th) => {
      th.onclick = () => {
        const k = th.dataset.stsort;
        if (el.__stSort === k) el.__stDir = el.__stDir === "asc" ? "desc" : "asc";
        else { el.__stSort = k; el.__stDir = k === "name" ? "asc" : "desc"; }
        paint();
      };
    });
    bindMenus(box, (act, id) => {
      const it = store.items.find((i) => i.id === id);
      if (!it) return;
      if (act === "card") itemCard(id);
      if (act === "price") priceDialog(it, () => paint());
      if (act === "edit") {
        Promise.all([loadWarehouses(), loadPartners("suppliers")]).then(([warehouses, suppliers]) => {
          itemForm({ ctx, item: it, warehouses, suppliers, existingCodes: store.items.map((i) => i.code), onSaved: () => paint() });
        });
      }
    });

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
            <td style="width:120px"><div class="cell-when"><b>${fmtDate(mv.date)}</b><small>${timeOf(mv.createdAt)}</small></div></td>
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
