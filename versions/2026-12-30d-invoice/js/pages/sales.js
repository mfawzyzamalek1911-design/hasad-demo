// ============================================================
// البيع — الشاشة زي الكتالوج: كروت الأصناف على اليمين،
// والفاتورة الحالية على الجنب. البحث بالاسم أو الكود أو رقم السيريال.
// ============================================================

import {
  db, COL, collection, doc, getDoc, getDocs, onSnapshot, query, orderBy,
  createSale, valueOfWeight, isAdmin, cancelSale,
  itemUnits, itemUnit, itemDefaultUnit, qtyInUnit, unitPriceOf, sackPriceOf,
  parkInvoice, deleteParkedInvoice, getVatRate, lineVat
} from "../db.js?b=2026-12-30d";
import {
  openModal, toast, toastError, esc, money, kg, num, parseMoney, parseKg,
  emptyState, todayISO, fmtDate, fmtDateTime, cancelReasonDialog, confirmSummary
} from "../util.js?b=2026-12-30d";
import { printDialog } from "../print.js?b=2026-12-30d";
import { head, btnPri, btnOut, kpi, kpiWrap, nav, filters, dots, bindMenus, spill, exportCsv, I } from "../listui.js?b=2026-12-30d";

const PAY_LABEL = { cash: "نقدي", credit: "آجل", partial: "دفعة" };

export async function render(el, ctx) {
  let draftTries = 0;
  let vatRate = 0; // نسبة ضريبة القيمة المضافة من الإعدادات
  const store = { sales: [], items: [], stock: {}, customers: [], warehouses: [], lines: [], draftId: null };
  const unsubs = [];
  let view = "new";        // new = فاتورة جديدة | list = آخر الفواتير
  let taxMode = "invoice"; // invoice = ضريبة على إجمالي الفاتورة | line = على كل صنف
  let showCancelled = false;
  let filterQ = "";
  let filterWh = "";

  el.innerHTML = `<div id="sales-root"></div>`;
  const root = el.querySelector("#sales-root");

  unsubs.push(onSnapshot(query(collection(db, COL.sales), orderBy("createdAt", "desc")), (snap) => {
    store.sales = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    if (view === "list") paintList();
  }));
  unsubs.push(onSnapshot(collection(db, COL.items), (snap) => {
    store.items = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.name.localeCompare(b.name, "ar"));
    if (view === "new") paintItems();
  }));
  unsubs.push(onSnapshot(collection(db, COL.stock), (snap) => {
    store.stock = {};
    snap.docs.forEach((d) => (store.stock[d.id] = d.data()));
    if (view === "new") paintItems();
  }));
  unsubs.push(onSnapshot(collection(db, COL.customers), (snap) => {
    store.customers = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.name.localeCompare(b.name, "ar"));
    if (view === "new") paintCustomerSelect();
  }));
  unsubs.push(onSnapshot(collection(db, COL.warehouses), (snap) => {
    store.warehouses = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    if (view === "new") paintWarehouseFilter();
  }));

  // ============================ الشاشة ============================
  function paintNew() {
    view = "new";
    getVatRate().then((r) => {
      if (r === vatRate) return;
      vatRate = r;
      if (view === "new" && root.querySelector("#inv-lines")) { paintLines(); paintTotals(); }
    }).catch(() => {});
    root.innerHTML = `
      <div class="page-head">
        <div>
          <div class="crumbs"><span>البيع</span><span>/</span><b>فاتورة بيع جديدة</b></div>
          <h1>البيع <span class="sub">فاتورة بيع جديدة — الوزن بيتخصم من المخزن</span></h1>
        </div>
        <div class="head-actions">
          <div class="chips">
            <button class="chip on" id="chip-new">ورقة مفتوحة</button>
            <button class="chip" id="chip-list">آخر الفواتير</button>
          </div>
          <button class="btn primary" id="reset-sale">فاتورة جديدة</button>
        </div>
      </div>

      <div class="card">
        <div class="filters">
          <div class="search">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
            <input id="q" placeholder="ابحث باسم الصنف أو بالكود أو برقم سيريال الشكارة…">
          </div>
          <select class="sel" id="f-warehouse"><option value="">كل المخازن</option></select>
          <input class="input mono" id="s-date" type="date" value="${todayISO()}" style="max-width:160px">
          <span class="muted" style="font-size:11.5px">الكاشير: ${esc(ctx.profile.name || "")}</span>
        </div>
      </div>

      <div class="sale-layout">
        <div class="card">
          <div class="card-head">
            <div class="card-title">الأصناف المتاحة <span class="count" id="items-count">0</span></div>
            <div class="tools"><button class="mini" id="refresh-items">تحديث</button></div>
          </div>
          <div class="items-grid" id="items-grid"></div>
        </div>

        <div class="invoice-panel">
          <div class="inv-card">
            <div class="inv-band">
              <span class="inv-band-t">الفاتورة الحالية</span>
              <div class="inv-band-acts">
                <button class="inv-band-ico" id="print-sale" title="طباعة">${I.print || "طباعة"}</button>
                <button class="inv-band-ico" id="clear-sale" title="تفريغ">تفريغ</button>
                <button class="inv-band-btn" id="reset-sale">+ فاتورة جديدة</button>
              </div>
            </div>

            <div class="inv-sec">
              <div class="inv-sec-t">العميل والدفع</div>
              <select class="input" id="h-customer"><option value="">عميل نقدي (بدون حساب)</option></select>
              <button class="inv-link" id="toggle-walkin">إضافة اسم للطباعة</button>
              <div class="field" id="walkin-field" style="margin-top:8px">
                <label class="lbl">اسم العميل النقدي</label>
                <input class="input" id="h-custname" value="عميل نقدي" placeholder="عميل نقدي">
                <span class="hint">الفاتورة بتتسجل على الاسم ده، وتلاقيه في شاشة العملاء بكشف حسابه.</span>
              </div>
              <div class="inv-grid2">
                <div class="field"><label class="lbl">طريقة الدفع</label>
                  <select class="input" id="h-paytype">
                    <option value="cash">نقدي</option>
                    <option value="credit">آجل</option>
                    <option value="partial">دفعة</option>
                  </select></div>
                <div class="field"><label class="lbl">المدفوع الآن</label>
                  <div class="pay-row">
                    <input class="input mono" id="h-paid" inputmode="decimal" placeholder="0" readonly>
                    <button class="pay-chip" id="pay-full">دفع كامل</button>
                  </div></div>
              </div>
              <div class="inv-due">المتبقي: <b id="due-val">0.00 ج.م</b></div>
            </div>

            <div class="inv-sec">
              <div class="inv-sec-t">الأصناف</div>
              <div class="inv-lines" id="inv-lines"></div>
              <button class="inv-add" id="add-hint">+ إضافة صنف</button>
            </div>

            <div class="inv-sec">
              <div class="inv-sec-t">ملخص الفاتورة والملاحظات</div>
              <div class="field"><label class="lbl">ملاحظات</label>
                <input class="input" id="h-note" placeholder="ملاحظة على الفاتورة…"></div>
              <div class="totals" id="totals"></div>
              <div class="tax-mode">
                <span class="tm-l">طريقة حساب الضريبة</span>
                <div class="tm-chips">
                  <button type="button" class="tm-chip ${taxMode === "invoice" ? "on" : ""}" data-tm="invoice">إجمالي الفاتورة</button>
                  <button type="button" class="tm-chip ${taxMode === "line" ? "on" : ""}" data-tm="line">على كل صنف</button>
                </div>
              </div>
              <div class="field"><label class="lbl">الخصم (ج.م)</label>
                <input class="input mono" id="h-discount" inputmode="decimal" placeholder="0"></div>
            </div>

            <div class="inv-foot">
              <button class="btn primary" id="save-sale">إتمام الفاتورة</button>
              <button class="btn" id="park-sale">حفظ مسودة</button>
            </div>
          </div>
        </div>
      </div>`;

    root.querySelector("#chip-new").onclick = () => { if (view !== "new") paintNew(); };
    root.querySelector("#chip-list").onclick = () => paintList();
    root.querySelector("#reset-sale").onclick = () => { store.lines = []; paintNew(); };
    const tmBtns = root.querySelectorAll(".tm-chip");
    tmBtns.forEach((b) => {
      b.onclick = () => {
        taxMode = b.dataset.tm;
        tmBtns.forEach((x) => x.classList.toggle("on", x === b));
        paintLines(); paintTotals();
      };
    });
    const addHint = root.querySelector("#add-hint");
    if (addHint) addHint.onclick = () => { const q = root.querySelector("#q"); if (q) { q.focus(); q.scrollIntoView({ block: "center", behavior: "smooth" }); } };
    const payFull = root.querySelector("#pay-full");
    if (payFull) payFull.onclick = () => {
      const t = totals();
      root.querySelector("#h-paytype").value = "partial";
      const paid = root.querySelector("#h-paid");
      paid.removeAttribute("readonly");
      paid.value = money(t.net);
      syncPaid(); paintTotals();
    };
    const tw = root.querySelector("#toggle-walkin");
    if (tw) tw.onclick = () => {
      const f = root.querySelector("#walkin-field");
      if (!f) return;
      f.style.display = (f.style.display === "none" || !f.style.display) ? "block" : "none";
    };
    root.querySelector("#clear-sale").onclick = () => { store.lines = []; store.draftId = null; paintLines(); };
    // تعليق الفاتورة: بتتحفظ زي ما هي من غير أي أثر على المخزون أو الخزنة
    root.querySelector("#park-sale").onclick = async () => {
      if (!store.lines.length) return toast("مفيش سطور تتحفظ. ضيف صنف الأول.", "err");
      const t = totals();
      const customerId = root.querySelector("#h-customer").value;
      const header = {
        customerId,
        customerName: customerId
          ? ((store.customers.find((c) => c.id === customerId) || {}).name || "")
          : (root.querySelector("#h-custname").value.trim() || "عميل نقدي"),
        paymentType: root.querySelector("#h-paytype").value,
        date: root.querySelector("#s-date").value,
        note: root.querySelector("#h-note").value.trim(),
        discountPiastres: t.discount,
        paidPiastres: t.paid,
        taxPiastres: 0,
        vatRatePercent: vatRate,
        warehouseId: "",
        warehouseName: root.querySelector("#f-warehouse").selectedOptions[0]
          ? root.querySelector("#f-warehouse").selectedOptions[0].textContent : ""
      };
      try {
        await parkInvoice({
          kind: "sale",
          header,
          lines: store.lines,
          totals: { subtotal: t.subtotal, discount: t.discount, net: t.net, paid: t.paid },
          draftId: store.draftId
        }, ctx.profile);
        toast("تم تعليق الفاتورة — هتلاقيها في الفواتير المعلقة", "ok");
        store.lines = [];
        store.draftId = null;
        paintLines();
      } catch (err) { toastError(err); }
    };
    // طباعة الفاتورة المفتوحة (مسودة) بنفس تنسيق الفاتورة المطبوعة
    root.querySelector("#print-sale").onclick = () => {
      if (!store.lines.length) return toast("الفاتورة فاضية.", "err");
      const t = totals();
      const customer = root.querySelector("#h-customer");
      printDialog({
        kind: "sale",
        invoice: {
          invoiceNo: "مسودة",
          date: root.querySelector("#s-date").value,
          customerName: customer && customer.selectedIndex > 0 ? customer.options[customer.selectedIndex].textContent : "عميل نقدي",
          paymentType: root.querySelector("#h-paytype").value,
          subtotalPiastres: t.subtotal, discountPiastres: t.discount,
          netPiastres: t.net, paidPiastres: t.paid,
          createdByName: ctx.profile.name || ""
        },
        lines: store.lines.map((l) => ({
          itemName: l.itemName, itemCode: l.itemCode, weightGrams: l.weightGrams,
          sackWeightGrams: l.sackWeightGrams, kiloPricePiastres: l.kiloPricePiastres,
          totalPiastres: valueOfWeight(l.weightGrams, l.kiloPricePiastres)
        }))
      });
    };
    root.querySelector("#save-sale").onclick = save;
    root.querySelector("#q").addEventListener("input", (e) => { filterQ = e.target.value.trim(); paintItems(); });
    root.querySelector("#q").addEventListener("keydown", (e) => { if (e.key === "Enter") lookupSerial(); });
    root.querySelector("#refresh-items").onclick = () => paintItems();
    ["h-discount", "h-paid", "h-paytype", "h-customer"].forEach((id) => {
      root.querySelector("#" + id).addEventListener("input", () => { syncPaid(); paintTotals(); });
    });
    paintWarehouseFilter();
    paintCustomerSelect();
    root.querySelector("#h-customer").addEventListener("change", () => {
      const hasCustomer = !!root.querySelector("#h-customer").value;
      root.querySelector("#walkin-field").style.display = hasCustomer ? "none" : "block";
    });
    syncPaid();
    paintItems();
    paintLines();
    applyPendingDraft();
  }

  // ---------- فتح فاتورة معلقة (من صفحة الفواتير المعلقة) ----------
  async function applyPendingDraft() {
    let id = null;
    try { id = sessionStorage.getItem("hasad-open-draft"); } catch (e) { id = null; }
    if (!id) return;
    // لو الأصناف لسه بتتحمّل، بنستنى لحظة ونحاول تاني
    if (!store.items.length && draftTries++ < 8) return setTimeout(applyPendingDraft, 600);
    draftTries = 0;
    try { sessionStorage.removeItem("hasad-open-draft"); } catch (e) {}
    try {
      const snap = await getDoc(doc(db, COL.drafts, id));
      if (!snap.exists()) return toast("الفاتورة المعلقة دي مش موجودة.", "err");
      const d = snap.data();
      if (d.kind !== "sale") return;
      const h = d.header || {};
      if (root.querySelector("#s-date") && h.date) root.querySelector("#s-date").value = h.date;
      const cust = root.querySelector("#h-customer");
      if (cust) { cust.value = h.customerId || ""; }
      if (root.querySelector("#walkin-field"))
        root.querySelector("#walkin-field").style.display = h.customerId ? "none" : "block";
      if (root.querySelector("#h-custname") && h.customerName)
        root.querySelector("#h-custname").value = h.customerName;
      if (root.querySelector("#h-paytype") && h.paymentType)
        root.querySelector("#h-paytype").value = h.paymentType;
      if (root.querySelector("#h-note")) root.querySelector("#h-note").value = h.note || "";
      if (root.querySelector("#h-discount"))
        root.querySelector("#h-discount").value = (Number(h.discountPiastres || 0) / 100).toFixed(2).replace(/\.00$/, "");
      store.lines = mergeSameLines((d.lines || []).map((l) => {
        const it = store.items.find((i) => i.id === l.itemId) || {};
        const st = store.stock[l.itemId] || { weightGrams: 0 };
        return {
          ...l,
          units: l.units || itemUnits(it),
          unit: l.unit || itemDefaultUnit(it).key,
          availableGrams: Number(st.weightGrams || 0),
          sackWeightGrams: Number(l.sackWeightGrams || it.sackWeightGrams || 0),
          vat: l.vat !== false,
          vatPercent: vatRate
        };
      }));
      store.draftId = id;
      syncPaid();
      if (h.paymentType === "partial" && root.querySelector("#h-paid"))
        root.querySelector("#h-paid").value = (Number(h.paidPiastres || 0) / 100).toFixed(2).replace(/\.00$/, "");
      paintLines();
      toast("الفاتورة المعلقة اتفتحت زي ما هي — راجعها وبعدين إتمام البيع أو تعليق تاني.", "ok");
    } catch (err) { toastError(err); }
  }

  function paintWarehouseFilter() {
    const sel = root.querySelector("#f-warehouse");
    if (!sel) return;
    const cur = sel.value;
    sel.innerHTML = `<option value="">كل المخازن</option>` +
      store.warehouses.map((w) => `<option value="${w.id}">${esc(w.name)}</option>`).join("");
    sel.value = cur;
    sel.onchange = () => { filterWh = sel.value; paintItems(); };
  }

  function paintCustomerSelect() {
    const sel = root.querySelector("#h-customer");
    if (!sel) return;
    const cur = sel.value;
    sel.innerHTML = `<option value="">عميل نقدي (بدون حساب)</option>` +
      store.customers.map((c) => `<option value="${c.id}">${esc(c.name)}${c.balancePiastres ? " — عليه " + money(c.balancePiastres) : ""}</option>`).join("");
    sel.value = cur;
  }

  // ---------- كروت الأصناف ----------
  function paintItems() {
    const grid = root.querySelector("#items-grid");
    if (!grid) return;
    let list = store.items;
    if (filterQ) {
      const q = filterQ.toLowerCase();
      list = list.filter((i) => (i.name + " " + i.code).toLowerCase().includes(q));
    }
    if (filterWh) list = list.filter((i) => i.warehouseId === filterWh);
    root.querySelector("#items-count").textContent = list.length;

    if (!store.items.length) {
      grid.innerHTML = `<div class="empty" style="grid-column:1/-1"><b>مفيش أصناف مسجلة</b>أضف صنف من شاشة المخزون.</div>`;
      return;
    }
    if (!list.length) {
      grid.innerHTML = `<div class="empty" style="grid-column:1/-1"><b>مفيش نتايج</b>جرّب اسم تاني، أو ابحث برقم السيريال.</div>`;
      return;
    }

    grid.innerHTML = list.map((it) => {
      const st = store.stock[it.id] || { weightGrams: 0 };
      const w = Number(st.weightGrams || 0);
      const sacks = it.sackWeightGrams ? w / it.sackWeightGrams : 0;
      const low = sacks < Number(it.minSacks || 0);
      const pct = Number(it.minSacks) ? Math.min(100, Math.round((sacks / Number(it.minSacks)) * 100)) : (w > 0 ? 100 : 0);
      // سعر البيع المسجل للصنف — مش سعر الشراء
      const saleKilo = Number(it.saleKiloPricePiastres || 0);
      const noSalePrice = !saleKilo;
      return `<div class="item-card ${low ? "low" : ""}">
        <div class="ih">
          <span class="code">${esc(it.code)}</span>
          <span class="pill ${noSalePrice ? "bad" : w <= 0 ? "bad" : low ? "warn" : "ok"}">${noSalePrice ? "محتاج سعر بيع" : w <= 0 ? "خلص" : low ? "تحت الحد" : "متاح"}</span>
        </div>
        <div>
          <div class="nm">${esc(it.name)}</div>
          <div class="sup">${esc(it.supplierName || "بدون مورد")} · ${esc(it.warehouseName || "")}</div>
        </div>
        ${noSalePrice
          ? `<div class="price" style="color:var(--red);font-size:12px;font-weight:700">مفيش سعر بيع مسجل</div>
             <div class="avail" style="font-size:10.5px;color:var(--ink-3)"><span>حدّده من شاشة المخزون</span></div>`
          : `<div class="price"><b>${money(Number(it.saleSackPricePiastres || 0))}</b><span>ج.م / شيكارة</span></div>`}
        <div class="avail"><span>المتاح</span><span><b>${sacks.toFixed(2)}</b> شيكارة</span></div>
        <div class="avail" style="font-size:10px;color:var(--ink-3)"><span></span><span>${kg(w)} كجم في المخزن</span></div>
        <div class="bar2"><i class="${low ? "low" : ""}" style="width:${pct}%"></i></div>
        <button class="add" data-add="${it.id}" ${w <= 0 ? "disabled" : ""}>+ إضافة للفاتورة</button>
      </div>`;
    }).join("");

    grid.querySelectorAll("[data-add]").forEach((b) => {
      b.onclick = () => addLine(store.items.find((i) => i.id === b.dataset.add));
    });
  }

  // ---------- بحث بالسيريال ----------
  async function lookupSerial() {
    const code = (root.querySelector("#q").value || "").trim().toUpperCase();
    if (!code) return;
    try {
      const snap = await getDoc(doc(db, COL.serials, code));
      if (!snap.exists()) {
        toast("مفيش شكارة بالرقم ده — اكتب اسم الصنف للبحث بالاسم.", "err");
        return;
      }
      const s = snap.data();
      const item = store.items.find((i) => i.id === s.itemId);
      if (!item) return toast("الصنف بتاع الشكارة دي مش موجود.", "err");
      const m = openModal({
        title: "الشكارة " + esc(s.code),
        body: `
          <dl class="dl">
            <div><dt>الصنف</dt><dd>${esc(s.itemName)}</dd></div>
            <div><dt>الكود</dt><dd class="code">${esc(s.itemCode || "")}</dd></div>
            <div><dt>المتبقي في الشكارة</dt><dd>${kg(s.remainingGrams)} كجم</dd></div>
            <div><dt>الحالة</dt><dd>${s.status === "in" ? "في المخزن" : "خلصت"}</dd></div>
            <div><dt>فاتورة الاستلام</dt><dd class="code">${esc(s.purchaseInvoiceNo || "—")}</dd></div>
          </dl>`,
        footer: s.status === "in"
          ? `<button class="btn" data-close>إغلاق</button>
             <button class="btn primary" id="s-add">إضافة ${kg(s.remainingGrams)} كجم للفاتورة</button>`
          : `<button class="btn" data-close>إغلاق</button>`
      });
      const b = m.foot.querySelector("#s-add");
      if (b) b.onclick = () => { m.close(); addLine(item, Number(s.remainingGrams)); };
    } catch (err) { toastError(err); }
  }

  // ---------- إضافة سطر ----------
  // الضغط على الصنف بيضيفه على طول للفاتورة (شكارة واحدة بسعر البيع)،
  // وبعدها يعدّل الكمية والوحدة والسعر جوه سطر الفاتورة نفسه.
  function addLine(item, presetGrams = null) {
    const st = store.stock[item.id] || { weightGrams: 0 };
    const available = Number(st.weightGrams || 0);
    if (available <= 0) return toast("الصنف ده رصيده صفر في المخزن.", "err");
    const saleKilo = Number(item.saleKiloPricePiastres || 0);
    if (!saleKilo) return toast("الصنف ده مفيهوش سعر بيع. حدّده من المخزن ← كارت الصنف ← تعديل السعر.", "err");
    const sackGrams = Number(item.sackWeightGrams || 0) || 1000;
    const grams = Math.min(available, presetGrams || sackGrams);

    // نفس الصنف بنفس الوحدة ونفس سعر البيع ونفس علامة الضريبة → بنجمعه على السطر الموجود
    // ولو السعر أو الضريبة مختلفين، بنفتح سطر جديد عشان ما نغيّرش سعر كتبه بنفسه
    const unitKey = itemDefaultUnit(item).key;
    const newSack = Number(item.saleSackPricePiastres || Math.round(saleKilo * sackGrams / 1000));
    const newUnitPrice = Math.round(unitPriceOf(itemDefaultUnit(item), newSack, item));
    const vatOn = item.vat !== false;
    const existing = store.lines.find((l) =>
      l.itemId === item.id &&
      (l.unit || "sack") === unitKey &&
      Math.round(unitPrice(l)) === newUnitPrice &&
      (l.vat !== false) === vatOn
    );
    if (existing) {
      existing.weightGrams = Math.min(existing.availableGrams, existing.weightGrams + grams);
    } else {
      store.lines.push({
        itemId: item.id, itemName: item.name, itemCode: item.code,
        weightGrams: grams,
        sackPricePiastres: Number(item.saleSackPricePiastres || Math.round(saleKilo * sackGrams / 1000)),
        kiloPricePiastres: saleKilo,
        availableGrams: available, sackWeightGrams: sackGrams,
        units: itemUnits(item),                 // وحدات الصنف (شيكارة، كجم، وأي وحدة زادها)
        unit: itemDefaultUnit(item).key,        // الوحدة اللي السطر بيتكتب بيها
        vat: item.vat !== false,                // الصنف المعفى مبيدفعش ضريبة
        vatPercent: vatRate
      });
    }
    // بنفضّي البحث بعد الإضافة عشان كروت الأصناف ترجع تبان
    const q = root.querySelector("#q");
    if (q) { q.value = ""; filterQ = ""; paintItems(); }
    paintLines();
  }

  // وحدة السطر الحالية (أي وحدة من وحدات الصنف، والشيكارة هي الأصل)
  function lineUnit(l) {
    const list = Array.isArray(l.units) && l.units.length ? l.units : itemUnits({ sackWeightGrams: l.sackWeightGrams });
    return list.find((u) => u.key === l.unit) || list[0];
  }
  const lineAsItem = (l) => ({ sackWeightGrams: l.sackWeightGrams });
  function lineUnits(l) {
    return Array.isArray(l.units) && l.units.length ? l.units : itemUnits({ sackWeightGrams: l.sackWeightGrams });
  }
  const unitName = (l) => (lineUnit(l) ? lineUnit(l).name : "شيكارة");
  // سعر الوحدة المعروضة في السطر (مشتق من سعر الشيكارة بنسبة الوزن)
  function unitPrice(l) {
    return unitPriceOf(lineUnit(l), Number(l.sackPricePiastres || 0), lineAsItem(l));
  }
  // إجمالي السطر = الكمية × سعر الوحدة
  function lineTotal(l) {
    return Math.round(qtyInUnit(l.weightGrams, lineUnit(l)) * unitPrice(l));
  }
  // دمج السطور المكررة لنفس الصنف بنفس الوحدة والسعر وعلامة الضريبة
  function mergeSameLines(lines) {
    const out = [];
    lines.forEach((l) => {
      const twin = out.find((x) =>
        x.itemId === l.itemId &&
        (x.unit || "sack") === (l.unit || "sack") &&
        Math.round(unitPrice(x)) === Math.round(unitPrice(l)) &&
        (x.vat !== false) === (l.vat !== false)
      );
      if (!twin) { out.push({ ...l }); return; }
      twin.weightGrams = Number(twin.weightGrams || 0) + Number(l.weightGrams || 0);
    });
    return out;
  }

  // ضريبة السطر: بتتحسب من إجمالي السطر لما السطر يكون عليه ضريبة
  function lineVatOf(l) {
    return lineVat(lineTotal(l), vatRate, l.vat !== false);
  }
  // ضريبة كل سطر حسب طريقة الحساب المختارة:
  // على إجمالي الفاتورة = ضريبة واحدة على (الإجمالي - الخصم) وتتوزّع على السطور بالنِسَب،
  // على كل صنف = ضريبة كل سطر لوحده حسب علامة الضريبة بتاعته.
  function vatAmounts() {
    if (!vatRate) return store.lines.map(() => 0);
    if (taxMode === "line") return store.lines.map((l) => lineVatOf(l));
    const subtotal = store.lines.reduce((a, l) => a + lineTotal(l), 0);
    const discEl = root.querySelector("#h-discount");
    const discount = discEl ? (parseMoney(discEl.value) || 0) : 0;
    const base = Math.max(0, subtotal - discount);
    const totalVat = Math.round(base * vatRate / 100);
    const per = store.lines.map((l) => lineTotal(l));
    const sum = per.reduce((a, b) => a + b, 0) || 1;
    const out = per.map((t) => Math.round(totalVat * t / sum));
    const diff = totalVat - out.reduce((a, b) => a + b, 0);
    if (out.length) out[out.length - 1] += diff;
    return out;
  }
  function vatOfLine(l) {
    const i = store.lines.indexOf(l);
    if (i < 0) return 0;
    return vatAmounts()[i] || 0;
  }
  // لما يتغيّر سعر الوحدة، بنرجّعه لسعر الشيكارة، والكيلو بيتحسب منها
  function setUnitPrice(l, value) {
    const v = Math.round(value);
    const sack = sackPriceOf(v, lineUnit(l), lineAsItem(l));
    l.sackPricePiastres = sack;
    l.kiloPricePiastres = l.sackWeightGrams ? Math.round(sack * 1000 / l.sackWeightGrams) : v;
  }

  // ---------- سطور الفاتورة ----------
  function paintLines() {
    const box = root.querySelector("#inv-lines");
    if (!box) return;
    if (!store.lines.length) {
      box.innerHTML = `<div class="empty" style="padding:18px;font-size:12px">الفاتورة فاضية — اضغط على أي صنف وهيتضاف هنا على طول.</div>`;
      paintTotals();
      return;
    }
    box.innerHTML = store.lines.map((l, i) => {
      const unit = l.unit || "sack";
      const shown = unit === "sack" ? (l.weightGrams / (l.sackWeightGrams || 1000)) : (l.weightGrams / 1000);
      return `<div class="inv-line" data-line="${i}">
        <div class="il-top">
          <span class="nm"><b class="nm-pill">${esc(l.itemName)}</b><small>${esc(l.itemCode)}</small></span>
          <button class="x" data-del="${i}" title="إزالة السطر">✕</button>
        </div>
        <div class="il-fields">
          <label class="ilf"><span class="ilf-l">الكمية</span>
            <input class="input mono il-qty" data-q="${i}" inputmode="decimal" value="${Number(shown).toFixed(2)}" aria-label="الكمية"></label>
          <div class="ilf"><span class="ilf-l">الوحدة</span>
            <div class="unit-sw">
              ${lineUnits(l).map((x) => `<button type="button" class="${unit === x.key ? "on" : ""}" data-u="${i}" data-unit="${x.key}">${esc(x.name)}</button>`).join("")}
            </div></div>
          <label class="ilf"><span class="ilf-l">السعر</span>
            <input class="input mono il-price" data-p="${i}" inputmode="decimal" value="${money(unitPrice(l))}" aria-label="سعر ${esc(unitName(l))}"></label>
          <div class="ilf ilf-total"><span class="ilf-l">الإجمالي</span>
            <b class="il-total" data-t="${i}">${money(lineTotal(l))}</b></div>
        </div>
        <div class="il-sub">
          <span>الشيكارة = ${kg(Number(l.sackWeightGrams || 0))} كجم • سعر الكيلو: ${money(Number(l.kiloPricePiastres || 0))} ج.م</span>
          <span>إجمالي الوزن ${kg(l.weightGrams)} كجم</span>
        </div>
        ${vatRate > 0 ? `<label class="il-vat">
          ${taxMode === "line"
            ? `<input type="checkbox" data-vat="${i}" ${l.vat !== false ? "checked" : ""}>`
            : `<input type="checkbox" checked disabled>`}
          <span>ضريبة القيمة المضافة ${num(vatRate)}%</span>
          <b data-vatamt="${i}">${money(vatOfLine(l))}</b>
        </label>` : ""}
      </div>`;
    }).join("");

    // تعديل الكمية على طول (من غير ما نعيد رسم السطر عشان المؤشر ما يتحركش)
    box.querySelectorAll("[data-q]").forEach((inp) => {
      inp.oninput = () => {
        const i = Number(inp.dataset.q);
        const l = store.lines[i];
        const v = Number(String(inp.value).replace(/[,\s]/g, ""));
        if (!isFinite(v) || v <= 0) return;
        const grams = Math.round(v * lineUnit(l).grams);
        l.weightGrams = Math.min(grams, l.availableGrams);
        refreshLine(i);
        paintTotals();
      };
      inp.onblur = () => { inp.value = displayQty(store.lines[Number(inp.dataset.q)]); };
    });
    // سعر الكيلو
    box.querySelectorAll("[data-p]").forEach((inp) => {
      inp.oninput = () => {
        const i = Number(inp.dataset.p);
        const v = parseMoney(inp.value);
        if (!v || v <= 0) return;
        setUnitPrice(store.lines[i], v);
        refreshLine(i);
        paintTotals();
      };
      inp.onblur = () => { inp.value = money(unitPrice(store.lines[Number(inp.dataset.p)])); };
    });
    // الوحدة
    box.querySelectorAll("[data-u]").forEach((b) => {
      b.onclick = () => {
        const i = Number(b.dataset.u);
        const l = store.lines[i];
        const next = b.dataset.unit;
        if (l.unit === next) return;
        l.unit = next;
        const row = box.querySelector(`[data-line="${i}"]`);
        row.querySelectorAll("[data-unit]").forEach((x) => x.classList.toggle("on", x.dataset.unit === next));
        row.querySelector("[data-q]").value = displayQty(l);
        const priceInp = row.querySelector(`[data-p="${i}"]`);
        if (priceInp) priceInp.value = money(unitPrice(l));
        refreshLine(i);
      };
    });
    // ضريبة السطر: تشغيل/إيقاف
    box.querySelectorAll("[data-vat]").forEach((chk) => {
      chk.onchange = () => {
        const i = Number(chk.dataset.vat);
        store.lines[i].vat = chk.checked;
        refreshLine(i);
        paintTotals();
      };
    });
    // إزالة السطر
    box.querySelectorAll("[data-del]").forEach((b) => {
      b.onclick = () => { store.lines.splice(Number(b.dataset.del), 1); paintLines(); };
    });

    paintTotals();
  }

  // عرض الكمية في الوحدة المختارة
  function displayQty(l) {
    const v = qtyInUnit(l.weightGrams, lineUnit(l));
    return Number(v).toFixed(2);
  }
  // تحديث إجمالي سطر واحد والسطر الفرعي من غير إعادة رسم
  function refreshLine(i) {
    const box = root.querySelector("#inv-lines");
    const l = store.lines[i];
    if (!box || !l) return;
    const row = box.querySelector(`[data-line="${i}"]`);
    if (!row) return;
    const tot = row.querySelector(`[data-t="${i}"]`);
    if (tot) tot.textContent = money(lineTotal(l));
    const sub = row.querySelector(".il-sub");
    if (sub) {
      sub.firstElementChild.textContent = "الشيكارة = " + kg(Number(l.sackWeightGrams || 0))
        + " كجم • سعر الكيلو: " + money(Number(l.kiloPricePiastres || 0)) + " ج.م";
      sub.lastElementChild.textContent = "إجمالي الوزن " + kg(l.weightGrams) + " كجم";
    }
    const vatAmt = row.querySelector(`[data-vatamt="${i}"]`);
    if (vatAmt) vatAmt.textContent = money(lineVatOf(l));
  }

  function totals() {
    const subtotal = store.lines.reduce((s, l) => s + lineTotal(l), 0);
    const discountEl = root.querySelector("#h-discount");
    const discount = discountEl ? parseMoney(discountEl.value) || 0 : 0;
    const vat = vatAmounts().reduce((a, b) => a + b, 0);
    const net = subtotal - discount + vat;
    const typeEl = root.querySelector("#h-paytype");
    const type = typeEl ? typeEl.value : "cash";
    let paid = 0;
    if (type === "cash") paid = net;
    else if (type === "partial") paid = Math.min(parseMoney(root.querySelector("#h-paid").value) || 0, net);
    return { subtotal, discount, vat, net, paid, due: net - paid };
  }

  function syncPaid() {
    const typeEl = root.querySelector("#h-paytype");
    const paid = root.querySelector("#h-paid");
    if (!typeEl || !paid) return;
    if (typeEl.value === "cash") { paid.value = money(totals().net); paid.setAttribute("readonly", "readonly"); }
    else if (typeEl.value === "credit") { paid.value = ""; paid.setAttribute("readonly", "readonly"); }
    else paid.removeAttribute("readonly");
  }

  function paintTotals() {
    const box = root.querySelector("#totals");
    if (!box) return;
    const t = totals();
    const totalWeight = store.lines.reduce((s, l) => s + l.weightGrams, 0);
    box.innerHTML = `
      <div class="tot-row"><span class="k">المجموع الفرعي</span><span class="v">${money(t.subtotal)}</span></div>
      <div class="tot-row"><span class="k">الخصم</span><span class="v">${money(t.discount)}</span></div>
      ${vatRate > 0 ? `<div class="tot-row"><span class="k">ضريبة القيمة المضافة ${num(vatRate)}%</span><span class="v">${money(t.vat)}</span></div>` : ""}
      <div class="tot-row net"><span class="k">الإجمالي النهائي</span><span class="v">${money(t.net)} ج.م</span></div>
      <div class="tot-row"><span class="k">المدفوع</span><span class="v">${money(t.paid)}</span></div>
      <div class="tot-row"><span class="k">الباقي على العميل</span><span class="v" style="color:${t.due > 0 ? "var(--red)" : "var(--ink)"};font-weight:700">${money(t.due)}</span></div>
      <div class="tot-note">
        الوزن المتبقي بعد البيع: <b>${kg(totalWeight)} كجم</b> من ${num(store.lines.length)} صنف
        ${store.lines.map((l) => {
          const rest = Math.max(0, (l.availableGrams - l.weightGrams)) / (l.sackWeightGrams || 1);
          return `<div class="tot-note-r"><span>${esc(l.itemName)}</span><b>${rest.toFixed(2)} شكارة</b></div>`;
        }).join("")}
      </div>`;
    const dueEl = root.querySelector("#due-val");
    if (dueEl) dueEl.textContent = money(t.due) + " ج.م";
  }

  async function save() {
    const date = root.querySelector("#s-date").value;
    const type = root.querySelector("#h-paytype").value;
    const customerId = root.querySelector("#h-customer").value;
    if (!date) return toast("اختر التاريخ.", "err");
    if (!store.lines.length) return toast("أضف صنف واحد على الأقل للفاتورة.", "err");
    if (type !== "cash" && !customerId) return toast("البيع الآجل لازم يكون على عميل مسجّل.", "err");

    // مراجعة قبل الإتمام
    const t0 = totals();
    const customer0 = store.customers.find((c) => c.id === customerId);
    const totalWeight0 = store.lines.reduce((s, l) => s + l.weightGrams, 0);
    const okToSell = await confirmSummary({
      title: "مراجعة فاتورة البيع",
      intro: "راجع الفاتورة قبل الإتمام. بعد الإتمام المخزون بيتخصم ومينفعش تتعدل — لو حصل غلط تتلغي وتتسجل من جديد.",
      rows: [
        { k: "العميل", v: customer0 ? customer0.name : (root.querySelector("#h-custname").value.trim() || "عميل نقدي") },
        { k: "التاريخ", v: fmtDate(date) },
        { k: "عدد الأصناف", v: num(store.lines.length) },
        { k: "إجمالي الوزن", v: kg(totalWeight0) + " كجم" },
        { k: "الإجمالي", v: money(t0.subtotal) + " ج.م" },
        ...(t0.vat ? [{ k: "ضريبة القيمة المضافة", v: money(t0.vat) + " ج.م" }] : []),
        { k: "الخصم", v: money(t0.discount) + " ج.م" },
        { k: "الصافي المطلوب", v: money(t0.net) + " ج.م" },
        { k: "المدفوع", v: money(t0.paid) + " ج.م" },
        { k: "الباقي على العميل", v: money(t0.due) + " ج.م" }
      ],
      okText: "إتمام البيع"
    });
    if (!okToSell) return;

    const btn = root.querySelector("#save-sale");
    btn.disabled = true;
    btn.textContent = "جاري الحفظ…";
    try {
      const t = totals();
      const customer = store.customers.find((c) => c.id === customerId);
      const res = await createSale({
        header: {
          customerId,
          customerName: customer
            ? customer.name
            : (root.querySelector("#h-custname").value.trim() || "عميل نقدي"),
          date, paymentType: type, discountPiastres: t.discount, paidPiastres: t.paid,
          vatRatePercent: vatRate,
          note: root.querySelector("#h-note").value
        },
        lines: store.lines.map((l) => ({
          itemId: l.itemId, weightGrams: l.weightGrams,
          kiloPricePiastres: l.kiloPricePiastres,
          totalPiastres: lineTotal(l), // الإجمالي محسوب من سعر الوحدة اللي كتبه
          vatPiastres: vatOfLine(l)
        })),
        user: ctx.profile
      });
      const wasDraft = store.draftId;
      store.lines = [];
      store.draftId = null;
      toast(`تم حفظ الفاتورة ${res.invoiceNo} — المخزون اتخصم`, "ok");
      paintNew();
      // الفاتورة اللي كانت معلقة واتنفذت بتتشال من الفواتير المعلقة
      if (wasDraft) deleteParkedInvoice(wasDraft).catch(() => {});
    } catch (err) {
      // فشل الحفظ لازم يبان بوضوح — الفاتورة لسه في الشاشة ومحصلش أي خصم
      toastError(err);
      btn.disabled = false;
      btn.textContent = "إتمام البيع";
      openModal({
        title: "الفاتورة لم تُحفظ",
        body: `<p style="font-size:13px;line-height:1.9;color:var(--red);font-weight:700">حصل خطأ، والفاتورة مش متسجلة — المخزون والخزنة زي ما هما.</p>
               <p style="font-size:12.5px;line-height:1.9">السبب: ${esc(err.message || err.code || "غير معروف")}</p>
               <p style="font-size:12px;color:var(--ink-3);line-height:1.9">لو النت مقطوع، رجّعه وجرب تاني. البيانات اللي في الشاشة زي ما هي، مش محتاج تعيدها.</p>`,
        footer: `<button class="btn primary" data-close>تمام</button>`
      });
    }
  }

  // ============================ آخر الفواتير ============================
  const sflt = { q: "", type: "all", from: "", to: "" };
  const ssort = { key: "date", dir: "desc" };
  const ssel = new Set();

  function sStats() {
    const act = store.sales.filter((x) => x.status !== "cancelled");
    const paid = act.filter((x) => x.netPiastres - x.paidPiastres <= 0).length;
    const due = act.filter((x) => x.netPiastres - x.paidPiastres > 0);
    return {
      total: act.length,
      cancelled: store.sales.length - act.length,
      paid,
      due: due.length,
      dueSum: due.reduce((a, x) => a + (x.netPiastres - x.paidPiastres), 0),
      net: act.reduce((a, x) => a + (x.netPiastres || 0), 0),
      profit: act.reduce((a, x) => a + (x.profitPiastres || 0), 0),
      returned: act.reduce((a, x) => a + (x.returnedPiastres || 0), 0)
    };
  }

  function sFiltered() {
    const q = sflt.q.trim().toLowerCase();
    let out = store.sales.filter((x) => {
      const isCan = x.status === "cancelled";
      if (!showCancelled && isCan) return false;
      if (sflt.type !== "all" && (x.paymentType || "cash") !== sflt.type) return false;
      if (sflt.from && String(x.date || "") < sflt.from) return false;
      if (sflt.to && String(x.date || "") > sflt.to) return false;
      if (q) {
        const hay = [x.invoiceNo, x.customerName, x.createdByName, x.note].join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const dir = ssort.dir === "asc" ? 1 : -1;
    return out.slice().sort((a, b) => {
      let r = 0;
      if (ssort.key === "net") r = (a.netPiastres || 0) - (b.netPiastres || 0);
      else if (ssort.key === "due") r = (a.netPiastres - a.paidPiastres) - (b.netPiastres - b.paidPiastres);
      else if (ssort.key === "customer") r = String(a.customerName || "").localeCompare(String(b.customerName || ""), "ar");
      else r = String(a.date || "").localeCompare(String(b.date || "")) || String(a.invoiceNo || "").localeCompare(String(b.invoiceNo || ""));
      return r * dir;
    });
  }

  function sStatus(x) {
    if (x.status === "cancelled") return { cls: "bad", txt: "ملغي" };
    const rem = x.netPiastres - x.paidPiastres;
    if (rem <= 0) return { cls: "ok", txt: "مدفوعة" };
    if (x.paidPiastres > 0) return { cls: "warn", txt: "سداد جزئي" };
    return { cls: "mute", txt: "آجل" };
  }

  function paintList() {
    view = "list";
    const admin = isAdmin(ctx.profile);
    const st = sStats();
    const rows = sFiltered();
    root.innerHTML = `
      ${head({
        crumbs: ["البيع", "آخر الفواتير"],
        title: "فواتير البيع",
        sub: "كل فاتورة بتخصم الوزن من المخزن وبتحدّث الخزنة ورصيد العميل.",
        actions: btnPri("new-sale", "فاتورة بيع جديدة", I.plus, st.due ? num(st.due) : "") + btnOut("chip-cancelled", showCancelled ? "إخفاء الملغى" : "عرض الملغى", I.list)
      })}
      ${kpiWrap([
        kpi({ tone: "a", label: "إجمالي الفواتير", value: num(st.total), sub: `${num(st.total)} فاتورة · ${num(st.cancelled)} ملغاة`, icon: I.doc }),
        kpi({ tone: "b", label: "عليها متبقي", value: num(st.due), sub: "فاتورة محتاجة تحصيل", icon: I.clock }),
        kpi({ tone: "c", label: "مدفوعة", value: num(st.paid), sub: "فاتورة مسددة بالكامل", icon: I.check }),
        kpi({ tone: "d", label: "إجمالي المتبقي", value: money(st.dueSum), sub: "ج.م مستحقة على العملاء", icon: I.wallet }),
        admin
          ? kpi({ tone: "e", label: "الربح التقديري", value: money(st.profit), sub: "ج.م على الفواتير النشطة", icon: I.tax })
          : kpi({ tone: "e", label: "المرتجع", value: money(st.returned), sub: "ج.م مرتجعة من الفواتير", icon: I.tax })
      ])}
      <div id="sal-nav">${nav([
        { k: "list", label: "آخر الفواتير", count: num(st.total) },
        { k: "new", label: "ورقة مفتوحة" }
      ], "list")}</div>
      <div class="pur-filters">
        <label class="pur-f q"><span>بحث</span><div class="pur-in">${I.search}<input id="sf-q" placeholder="رقم الفاتورة، العميل، الكاشير…" value="${esc(sflt.q)}"></div></label>
        <label class="pur-f"><span>الدفع</span>
          <select class="pur-sel" id="sf-type">
            <option value="all">كل الأنواع</option>
            <option value="cash">نقدي</option>
            <option value="credit">آجل</option>
            <option value="partial">دفعة</option>
          </select>
        </label>
        <label class="pur-f"><span>من</span><div class="pur-in">${I.cal}<input type="date" id="sf-from" value="${sflt.from}"></div></label>
        <label class="pur-f"><span>إلى</span><div class="pur-in">${I.cal}<input type="date" id="sf-to" value="${sflt.to}"></div></label>
        <button class="pur-reset" id="sf-reset" title="إعادة ضبط الفلاتر">${I.reset}</button>
      </div>
      <div class="pur-card">
        <div class="pur-bar" id="sal-bar"></div>
        <div class="table-wrap">
          <table class="pur-table">
            <thead><tr>
              <th class="pur-ck" style="width:38px"><input type="checkbox" id="sal-ckall" title="تحديد الكل"></th>
              <th style="width:120px">الفاتورة</th>
              <th class="sortable" data-sort="date" style="width:120px">التاريخ <span class="pur-arrow" data-arrow="date">▾</span></th>
              <th class="sortable" data-sort="customer">العميل <span class="pur-arrow" data-arrow="customer">▾</span></th>
              <th class="sortable" data-sort="net" style="width:140px">الصافي <span class="pur-arrow" data-arrow="net">▾</span></th>
              <th style="width:110px">المدفوع</th>
              <th class="sortable" data-sort="due" style="width:110px">الباقي <span class="pur-arrow" data-arrow="due">▾</span></th>
              <th style="width:110px">الحالة</th>
              ${admin ? '<th style="width:110px">ربح تقديري</th>' : ""}
              <th style="width:110px"></th>
            </tr></thead>
            <tbody id="sal-body"></tbody>
          </table>
        </div>
        <div class="pur-foot" id="sal-foot"></div>
      </div>`;

    const navBox = root.querySelector("#sal-nav");
    if (navBox) navBox.querySelectorAll("[data-nav]").forEach((b) => {
      b.onclick = () => { if (b.dataset.nav === "new") paintNew(); };
    });
    root.querySelector("#new-sale").onclick = () => paintNew();
    root.querySelector("#chip-cancelled").onclick = () => { showCancelled = !showCancelled; paintList(); };

    const q = root.querySelector("#sf-q");
    if (q) q.oninput = () => { sflt.q = q.value; paintSalesRows(); };
    const ty = root.querySelector("#sf-type");
    if (ty) { ty.value = sflt.type; ty.onchange = () => { sflt.type = ty.value; paintSalesRows(); }; }
    const ff = root.querySelector("#sf-from");
    const ft = root.querySelector("#sf-to");
    if (ff) ff.onchange = () => { sflt.from = ff.value; paintSalesRows(); };
    if (ft) ft.onchange = () => { sflt.to = ft.value; paintSalesRows(); };
    root.querySelector("#sf-reset").onclick = () => { sflt.q = ""; sflt.type = "all"; sflt.from = ""; sflt.to = ""; paintList(); };
    root.querySelectorAll("th[data-sort]").forEach((th) => {
      th.onclick = () => {
        const k = th.dataset.sort;
        if (ssort.key === k) ssort.dir = ssort.dir === "asc" ? "desc" : "asc";
        else { ssort.key = k; ssort.dir = k === "date" ? "desc" : "asc"; }
        paintSalesRows();
      };
    });

    paintSalesRows();
  }

  function paintSalesRows() {
    const admin = isAdmin(ctx.profile);
    const body = root.querySelector("#sal-body");
    if (!body) return;
    const rows = sFiltered();
    const ids = new Set(rows.map((x) => x.id));
    [...ssel].forEach((id) => { if (!ids.has(id)) ssel.delete(id); });

    root.querySelectorAll("th[data-sort]").forEach((th) => {
      const a = th.querySelector(".pur-arrow");
      if (!a) return;
      const on = th.dataset.sort === ssort.key;
      a.classList.toggle("on", on);
      a.textContent = on ? (ssort.dir === "asc" ? "▲" : "▼") : "▾";
    });

    if (!rows.length) {
      body.innerHTML = `<tr><td colspan="${admin ? 10 : 9}" style="padding:0">${emptyState(
        store.sales.length ? "مفيش فواتير مطابقة للفلاتر" : "مفيش فواتير بيع لسه",
        store.sales.length ? "غيّر الفلاتر أو اضغط إعادة الضبط." : "أول فاتورة هتظهر هنا أول ما تحفظها."
      )}</td></tr>`;
    } else {
      body.innerHTML = rows.map((x) => {
        const rem = x.netPiastres - x.paidPiastres;
        const stt = sStatus(x);
        const isSel = ssel.has(x.id);
        const when = x.createdAt ? fmtDateTime(x.createdAt).split(" ").slice(1).join(" ") : "";
        return `<tr class="pur-row ${isSel ? "on" : ""} ${x.status === "cancelled" ? "can" : ""}" data-open="${x.id}">
          <td class="pur-ck"><input type="checkbox" data-ck="${x.id}" ${isSel ? "checked" : ""}></td>
          <td class="pur-doc"><b>${esc(x.invoiceNo)}</b><small>${esc(x.createdByName || "—")}</small></td>
          <td><div class="cell-when"><b>${fmtDate(x.date)}</b><small>${when || "—"}</small></div></td>
          <td class="pur-sup"><b>${esc(x.customerName || "عميل نقدي")}</b><small>${esc(PAY_LABEL[x.paymentType] || "نقدي")}</small></td>
          <td class="pur-amt"><b>${money(x.netPiastres)}</b><small>منها ض.ق.م ${money(x.vatPiastres || 0)}</small></td>
          <td class="pur-num paid">${money(x.paidPiastres)}</td>
          <td class="pur-num ${rem > 0 ? "red" : ""}">${money(rem)}</td>
          <td><span class="spill ${stt.cls}"><i></i>${esc(stt.txt)}</span></td>
          ${admin ? `<td class="pur-num">${money(x.profitPiastres || 0)}</td>` : ""}
          <td><div class="pur-act">
            <button class="pur-ibtn" data-print-row="${x.id}" title="طباعة">${I.print}</button>
            <button class="pur-view" data-view="${x.id}">${I.eye} عرض</button>
            ${dots(x.id, [
              { act: "open", label: "عرض الفاتورة", icon: I.eye },
              { act: "print", label: "طباعة", icon: I.print },
              { act: "copy", label: "نسخ رقم الفاتورة", icon: I.copy }
            ])}
          </div></td>
        </tr>`;
      }).join("");
    }

    const bar = root.querySelector("#sal-bar");
    if (bar) {
      if (ssel.size) {
        bar.classList.add("on");
        bar.innerHTML = `<div class="pur-sel-info">${num(ssel.size)} فاتورة محددة</div>
          <div class="pur-sel-acts">
            <button class="pur-btn pri sm" id="sal-csv">${I.csv} تصدير CSV</button>
            <button class="pur-btn out sm" id="sal-copy">${I.copy} نسخ الأرقام</button>
            <button class="pur-btn ghost sm" id="sal-clear">إلغاء التحديد</button>
          </div>`;
        bar.querySelector("#sal-csv").onclick = () => exportCsv("hasad-sales",
          ["رقم الفاتورة", "التاريخ", "العميل", "الصافي", "المدفوع", "الباقي", "الضريبة", "الحالة", "الكاشير"],
          rows.filter((x) => ssel.has(x.id)).map((x) => [x.invoiceNo, fmtDate(x.date), x.customerName || "عميل نقدي",
            money(x.netPiastres), money(x.paidPiastres), money(x.netPiastres - x.paidPiastres),
            money(x.vatPiastres || 0), sStatus(x).txt, x.createdByName || ""]));
        bar.querySelector("#sal-copy").onclick = () => {
          navigator.clipboard.writeText(rows.filter((x) => ssel.has(x.id)).map((x) => x.invoiceNo).join("\n"))
            .then(() => toast("اتنسخت أرقام " + ssel.size + " فاتورة"))
            .catch(() => toast("المتصفح مش سامح بالنسخ", "err"));
        };
        bar.querySelector("#sal-clear").onclick = () => { ssel.clear(); paintSalesRows(); };
      } else { bar.classList.remove("on"); bar.innerHTML = ""; }
    }

    const foot = root.querySelector("#sal-foot");
    if (foot) {
      const net = rows.reduce((a, x) => a + (x.netPiastres || 0), 0);
      const due = rows.reduce((a, x) => a + Math.max(0, x.netPiastres - x.paidPiastres), 0);
      foot.innerHTML = `<span>عرض ${num(rows.length)} من ${num(store.sales.length)} فاتورة</span>
        <span>إجمالي المعروض ${money(net)} ج.م · الباقي ${money(due)} ج.م</span>`;
    }

    const ckAll = root.querySelector("#sal-ckall");
    if (ckAll) {
      ckAll.checked = rows.length > 0 && rows.every((x) => ssel.has(x.id));
      ckAll.onchange = () => {
        if (ckAll.checked) rows.forEach((x) => ssel.add(x.id));
        else rows.forEach((x) => ssel.delete(x.id));
        paintSalesRows();
      };
    }
    body.querySelectorAll("[data-ck]").forEach((cb) => {
      cb.onclick = (e) => {
        e.stopPropagation();
        if (cb.checked) ssel.add(cb.dataset.ck); else ssel.delete(cb.dataset.ck);
        paintSalesRows();
      };
    });
    bindMenus(body, (act, id) => {
      const x = store.sales.find((v) => v.id === id);
      if (!x) return;
      if (act === "open") showSale(x);
      if (act === "print") {
        getDocs(collection(db, COL.sales, x.id, "lines")).then((snap) => {
          printDialog({ kind: "sale", invoice: x, lines: snap.docs.map((d) => d.data()) });
        });
      }
      if (act === "copy") {
        navigator.clipboard.writeText(x.invoiceNo)
          .then(() => toast("اتنسخ رقم الفاتورة " + x.invoiceNo))
          .catch(() => toast("المتصفح مش سامح بالنسخ", "err"));
      }
    });
    body.querySelectorAll("[data-print-row]").forEach((b) => {
      b.onclick = async (e) => {
        e.stopPropagation();
        const x = store.sales.find((v) => v.id === b.dataset.printRow);
        if (!x) return;
        const snap = await getDocs(collection(db, COL.sales, x.id, "lines"));
        printDialog({ kind: "sale", invoice: x, lines: snap.docs.map((d) => d.data()) });
      };
    });
    body.querySelectorAll("[data-view]").forEach((b) => {
      b.onclick = (e) => { e.stopPropagation(); showSale(store.sales.find((v) => v.id === b.dataset.view)); };
    });
    body.querySelectorAll("[data-open]").forEach((tr) => {
      tr.onclick = (e) => {
        if (e.target.closest("button,input,select,a")) return;
        showSale(store.sales.find((v) => v.id === tr.dataset.open));
      };
    });
  }

  // سعر الشيكارة في سطر محفوظ: بياخده من السطر، وإلا من سعر الكيلو × وزن الشيكارة، وإلا الإجمالي ÷ عدد الشكاير
  function sackPriceOfLine(l) {
    const direct = Number(l.sackPricePiastres || 0);
    if (direct) return direct;
    const kilo = Number(l.kiloPricePiastres || 0);
    const sackW = Number(l.sackWeightGrams || 0);
    if (kilo && sackW) return Math.round(kilo * sackW / 1000);
    const w = Number(l.weightGrams || 0);
    const sacks = sackW ? w / sackW : 0;
    return sacks ? Math.round(Number(l.totalPiastres || 0) / sacks) : 0;
  }

  async function showSale(s) {
    const snap = await getDocs(collection(db, COL.sales, s.id, "lines"));
    const lines = snap.docs.map((d) => d.data());
    openModal({
      title: `فاتورة بيع ${s.invoiceNo}`,
      wide: true,
      body: `
        <dl class="dl">
          <div><dt>العميل</dt><dd>${esc(s.customerName || "عميل نقدي")}</dd></div>
          <div><dt>التاريخ</dt><dd>${fmtDate(s.date)}</dd></div>
          <div><dt>طريقة الدفع</dt><dd>${PAY_LABEL[s.paymentType] || "نقدي"}</dd></div>
          <div><dt>سجّلها</dt><dd>${esc(s.createdByName || "—")}</dd></div>
          <div><dt>وقت التسجيل</dt><dd>${fmtDateTime(s.createdAt)}</dd></div>
        </dl>
        <div class="table-wrap"><table class="doc-lines slines">
          <thead><tr><th>الصنف</th><th style="width:120px">الكمية (شيكارة)</th><th style="width:120px">سعر الشيكارة</th><th style="width:120px">الإجمالي</th></tr></thead>
          <tbody>${lines.map((l) => `<tr>
            <td class="item-name">${esc(l.itemName)}<div class="cell-sub nowrap">${esc(l.itemCode)}${(l.serialsUsed || []).length ? " · سيريال: " + esc(l.serialsUsed.join("، ")) : ""}${Number(l.returnedWeightGrams || 0) > 0 ? " · مرتجع " + kg(l.returnedWeightGrams) + " كجم" : ""}</div>
              <div class="m-sub">${kg(l.weightGrams)} كجم</div></td>
            <td class="num" data-l="الكمية (شيكارة)">${(Number(l.weightGrams || 0) / (Number(l.sackWeightGrams || 0) || 1)).toFixed(2)}</td>
            <td class="num" data-l="سعر الشيكارة">${money(sackPriceOfLine(l))}</td>
            <td class="total-cell" data-l="الإجمالي">${money(l.totalPiastres)}</td>
          </tr>`).join("")}</tbody>
        </table></div>
        <div class="kv"><span>الإجمالي</span><b>${money(s.subtotalPiastres)}</b></div>
        <div class="kv"><span>الخصم</span><b>${money(s.discountPiastres)}</b></div>
        ${Number(s.vatPiastres || 0) > 0 ? `<div class="kv"><span>ضريبة القيمة المضافة${s.vatRatePercent ? " " + num(s.vatRatePercent) + "%" : ""}</span><b>${money(s.vatPiastres)}</b></div>` : ""}
        <div class="kv"><span>الصافي</span><b>${money(s.netPiastres)}</b></div>
        <div class="kv"><span>المدفوع</span><b>${money(s.paidPiastres)}</b></div>
        <div class="kv"><span>الباقي</span><b style="color:var(--red)">${money(s.netPiastres - s.paidPiastres)}</b></div>
        ${s.note ? `<div class="kv"><span>ملاحظات</span><b>${esc(s.note)}</b></div>` : ""}
        <div class="kv"><span>سجّلها</span><b>${esc(s.createdByName || "—")}${s.createdByEmail ? " — " + esc(s.createdByEmail) : ""}</b></div>
        ${s.status === "cancelled" ? `<div class="kv"><span>ملغية</span><b style="color:var(--red)">${esc(s.cancelledByName || "")} — ${esc(s.cancelReason || "")}</b></div>` : ""}
        ${Number(s.returnedPiastres || 0) > 0 ? `<div class="kv"><span>مرتجع من الفاتورة</span><b style="color:var(--amber)">${money(s.returnedPiastres)} ج.م</b></div>` : ""}`,
      footer: `${s.status === "cancelled" ? "" : '<button class="btn" id="go-returns">مرتجع / إلغاء</button>'}
               <button class="btn primary" id="print-sale">طباعة</button>
               <button class="btn" data-close>إغلاق</button>`
    });
    const pb = document.querySelector("#print-sale");
    if (pb) pb.onclick = () => printDialog({ kind: "sale", invoice: s, lines });
    // المرتجع والإلغاء بقوا من صفحة المرتجعات بس
    const rb = document.querySelector("#go-returns");
    if (rb) rb.onclick = () => {
      try { sessionStorage.setItem("hasad-return-invoice", s.invoiceNo); } catch (e) { /* مش مهم */ }
      document.querySelectorAll(".modal-back").forEach((x) => x.remove());
      location.hash = "#/returns";
    };
  }

  paintNew();
  return () => unsubs.forEach((u) => u());
}
