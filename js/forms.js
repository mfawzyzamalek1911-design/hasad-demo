// ============================================================
// النوافذ المشتركة: إضافة/تعديل صنف، مورد/عميل، مخزن، ودفعة.
// بتستخدم من أكتر من شاشة، عشان مفيش كود مكرر.
// ============================================================

import {
  createItem, updateItem, createPartner, updatePartner, createWarehouse,
  updateWarehouse, addPayment, kiloPrice, suggestItemCode,
  itemUnits, itemUnit, itemDefaultUnit, unitPriceOf
} from "./db.js";
import {
  openModal, toast, toastError, esc, money, kg, num, parseMoney, parseKg, todayISO
} from "./util.js";

// ---------------- صنف ----------------
export function itemForm({ ctx, item = null, warehouses, suppliers, existingCodes = [], onSaved }) {
  // المورد اختياري — المطلوب مخزن بس
  if (!warehouses.length) {
    toast("لازم تضيف مخزن الأول من الإعدادات.", "err");
    return;
  }
  const m = openModal({
    title: item ? "تعديل صنف" : "إضافة صنف جديد",
    wide: true,
    body: `
      <div class="fields">
        <div class="field"><label class="lbl">كود الصنف <i>*</i></label>
          <div style="display:flex;gap:6px">
            <input class="input mono" id="if-code" value="${esc(item?.code || "")}" placeholder="WHT-171">
            <button class="btn" id="if-gen" type="button" title="اقتراح كود" style="padding:0 9px">توليد</button>
          </div></div>
        <div class="field" style="grid-column:span 2"><label class="lbl">اسم الصنف <i>*</i></label>
          <input class="input" id="if-name" value="${esc(item?.name || "")}" placeholder="قمح — جيزة 171"></div>
        <div class="field"><label class="lbl">المورد <small>(اختياري)</small></label>
          <select class="input" id="if-supplier">
            <option value="">— بدون مورد —</option>
            ${suppliers.map((s) => `<option value="${s.id}" ${item?.supplierId === s.id ? "selected" : ""}>${esc(s.name)}</option>`).join("")}
          </select></div>
        <div class="field"><label class="lbl">المخزن <i>*</i></label>
          <select class="input" id="if-warehouse">
            <option value="">— اختر —</option>
            ${warehouses.map((w) => `<option value="${w.id}" ${item?.warehouseId === w.id ? "selected" : ""}>${esc(w.name)}</option>`).join("")}
          </select></div>
        <div class="field"><label class="lbl">وزن الشيكارة (كجم) <i>*</i></label>
          <input class="input mono" id="if-weight" inputmode="decimal" value="${item ? kg(item.sackWeightGrams) : ""}" placeholder="50"></div>
        <div class="field"><label class="lbl">الوحدة الأساسية للعرض</label>
          <select class="input" id="if-defunit"></select></div>
        <div class="field"><label class="lbl">سعر الشراء للشكارة (ج.م) <i>*</i></label>
          <input class="input mono" id="if-sackprice" inputmode="decimal" value="${item ? money(item.sackPricePiastres) : ""}" placeholder="2400"></div>
        <div class="field"><label class="lbl">سعر شراء الكيلو (بيتحسب لوحده)</label>
          <input class="input mono" id="if-kiloprice" value="—" readonly></div>
        <div class="field accent"><label class="lbl">سعر البيع للشكارة (ج.م) <i>*</i></label>
          <input class="input mono" id="if-saleprice" inputmode="decimal" value="${item && item.saleSackPricePiastres ? money(item.saleSackPricePiastres) : ""}" placeholder="2650"></div>
        <div class="field accent"><label class="lbl">سعر بيع الكيلو (بيتحسب لوحده)</label>
          <input class="input mono" id="if-salekiloprice" value="—" readonly></div>
        <div class="field"><label class="lbl">الحد الأدنى (شكارة)</label>
          <input class="input mono" id="if-min" inputmode="numeric" value="${item ? num(item.minSacks) : "0"}"></div>
      </div>
      <div class="field" style="margin-top:12px">
        <label class="lbl">وحدات الصنف <small>(الشيكارة والكيلو موجودين دايمًا — زوّد أي وحدة تانية هنا)</small></label>
        <div id="if-units" style="display:flex;flex-direction:column;gap:6px"></div>
        <div style="display:flex;gap:6px;margin-top:8px">
          <input class="input" id="if-unit-name" placeholder="اسم الوحدة (مثلًا: طن)" style="flex:1">
          <input class="input mono" id="if-unit-kg" inputmode="decimal" placeholder="وزنها بالكجم" style="width:130px">
          <button class="btn" id="if-unit-add" type="button">إضافة وحدة</button>
        </div>
      </div>
      <p style="font-size:11.5px;color:var(--ink-3);line-height:1.8">
        سعر الكيلو = سعر الشيكارة ÷ وزن الشيكارة، والبرنامج بيحسبه لوحده (شراء وبيع).
        <b>سعر البيع مستقل عن سعر الشراء</b> — هو اللي بيظهر في شاشة البيع، وتقدر تعدّله في أي وقت من هنا.
      </p>`,
    footer: `<button class="btn" data-close>إلغاء</button>
             <button class="btn primary" id="if-save">${item ? "حفظ التعديل" : "إضافة الصنف"}</button>`
  });

  m.body.querySelector("#if-gen").onclick = () => {
    m.body.querySelector("#if-code").value = suggestItemCode(existingCodes);
  };

  // ---------- محرر الوحدات ----------
  // بنخزّن الوحدات الزيادة بس (الشيكارة والكيلو بيتحسبوا من وزن الشيكارة)
  let extraUnits = (item && Array.isArray(item.units) ? item.units : [])
    .filter((u) => u && u.key && u.key !== "sack" && u.key !== "kg" && Number(u.grams) > 0)
    .map((u) => ({ key: u.key, name: u.name || u.key, grams: Number(u.grams) }));

  const unitsBox = m.body.querySelector("#if-units");
  const defSel = m.body.querySelector("#if-defunit");
  let defTouched = false; // المستخدم غيّر الوحدة الأساسية بنفسه

  const unitList = () => {
    const w = parseKg(m.body.querySelector("#if-weight").value) || 0;
    const base = [];
    if (w > 0) base.push({ key: "sack", name: "شيكارة", grams: w });
    base.push({ key: "kg", name: "كجم", grams: 1000 });
    return base.concat(extraUnits);
  };

  const paintUnits = () => {
    const w = parseKg(m.body.querySelector("#if-weight").value) || 0;
    unitsBox.innerHTML = [
      `<div class="kv" style="padding:7px 10px;border:1px solid var(--line);border-radius:8px">
         <span>شيكارة</span><b>${w ? kg(w) + " كجم" : "حدد وزن الشيكارة"}</b></div>`,
      `<div class="kv" style="padding:7px 10px;border:1px solid var(--line);border-radius:8px">
         <span>كجم</span><b>1.00 كجم</b></div>`,
      ...extraUnits.map((u, i) => `<div class="kv" style="padding:7px 10px;border:1px solid var(--line);border-radius:8px">
         <span>${esc(u.name)}</span>
         <span style="display:flex;align-items:center;gap:10px">
           <b>${kg(u.grams)} كجم</b>
           <button class="mini" type="button" data-delunit="${i}">إزالة</button>
         </span></div>`)
    ].join("");
    unitsBox.querySelectorAll("[data-delunit]").forEach((b) => {
      b.onclick = () => { extraUnits.splice(Number(b.dataset.delunit), 1); paintUnits(); };
    });
    // قائمة الوحدة الأساسية (الشيكارة هي الافتراضي لحد ما المستخدم يختار غيرها)
    const list = unitList();
    const wanted = defTouched ? defSel.value : ((item && item.defaultUnit) || "sack");
    const keep = list.some((u) => u.key === wanted)
      ? wanted
      : (list.some((u) => u.key === "sack") ? "sack" : list[0].key);
    defSel.innerHTML = list.map((u) => `<option value="${u.key}">${esc(u.name)}</option>`).join("");
    defSel.value = keep;
    defSel.onchange = () => { defTouched = true; };
  };

  m.body.querySelector("#if-unit-add").onclick = () => {
    const nameIn = m.body.querySelector("#if-unit-name");
    const kgIn = m.body.querySelector("#if-unit-kg");
    const name = nameIn.value.trim();
    const grams = parseKg(kgIn.value);
    if (!name) return toast("اكتب اسم الوحدة.", "err");
    if (!grams || grams <= 0) return toast("اكتب وزن الوحدة بالكجم.", "err");
    const key = "u" + Date.now().toString(36).slice(-5);
    extraUnits.push({ key, name, grams });
    nameIn.value = ""; kgIn.value = "";
    paintUnits();
  };

  const calc = () => {
    const w = parseKg(m.body.querySelector("#if-weight").value);
    const p = parseMoney(m.body.querySelector("#if-sackprice").value);
    const sp = parseMoney(m.body.querySelector("#if-saleprice").value);
    m.body.querySelector("#if-kiloprice").value = w && p ? money(kiloPrice(p, w)) : "—";
    m.body.querySelector("#if-salekiloprice").value = w && sp ? money(kiloPrice(sp, w)) : "—";
  };
  m.body.querySelector("#if-weight").addEventListener("input", () => { calc(); paintUnits(); });
  m.body.querySelector("#if-sackprice").addEventListener("input", calc);
  m.body.querySelector("#if-saleprice").addEventListener("input", calc);
  calc();
  paintUnits();

  m.foot.querySelector("#if-save").onclick = async () => {
    const code = m.body.querySelector("#if-code").value.trim();
    const name = m.body.querySelector("#if-name").value.trim();
    const supplierId = m.body.querySelector("#if-supplier").value;
    const warehouseId = m.body.querySelector("#if-warehouse").value;
    const weight = parseKg(m.body.querySelector("#if-weight").value);
    const sackPrice = parseMoney(m.body.querySelector("#if-sackprice").value);
    const salePrice = parseMoney(m.body.querySelector("#if-saleprice").value);
    const minSacks = Number(m.body.querySelector("#if-min").value || 0);

    if (!code) return toast("اكتب كود الصنف.", "err");
    if (!name) return toast("اكتب اسم الصنف.", "err");
    if (!warehouseId) return toast("اختر المخزن.", "err");
    if (!weight || weight <= 0) return toast("وزن الشكارة لازم يكون أكبر من صفر.", "err");
    if (!sackPrice || sackPrice <= 0) return toast("سعر الشراء للشكارة لازم يكون أكبر من صفر.", "err");
    if (!salePrice || salePrice <= 0) return toast("اكتب سعر البيع للشكارة — ده السعر اللي بيتبيع بيه.", "err");

    // المورد اختياري: ممكن يكون شراء من حد مش مورد مسجل
    const supplier = suppliers.find((s) => s.id === supplierId);
    const warehouse = warehouses.find((w) => w.id === warehouseId);
    const units = extraUnits
      .filter((u) => u && u.name && Number(u.grams) > 0)
      .map((u) => ({ key: u.key, name: u.name, grams: Math.round(u.grams) }));
    const payload = {
      code, name, sackWeightGrams: weight,
      units, defaultUnit: m.body.querySelector("#if-defunit").value || "sack",
      sackPricePiastres: sackPrice, saleSackPricePiastres: salePrice,
      supplierId: supplierId || "", supplierName: supplier ? supplier.name : "",
      warehouseId, warehouseName: warehouse.name, minSacks
    };
    const btn = m.foot.querySelector("#if-save");
    btn.disabled = true;
    try {
      if (item) await updateItem(item.id, payload);
      else await createItem(payload, ctx.profile);
      toast(item ? "تم تعديل الصنف" : "تمت إضافة الصنف", "ok");
      m.close();
      if (onSaved) onSaved();
    } catch (err) {
      toastError(err);
      btn.disabled = false;
    }
  };
}

// ---------------- مورد / عميل ----------------
export function partnerForm({ ctx, kind, partner = null, onSaved }) {
  const isSup = kind === "suppliers";
  const m = openModal({
    title: partner ? `تعديل ${isSup ? "مورد" : "عميل"}` : `إضافة ${isSup ? "مورد" : "عميل"}`,
    body: `
      <div class="field"><label class="lbl">الاسم <i>*</i></label>
        <input class="input" id="p-name" value="${esc(partner?.name || "")}"></div>
      <div class="fields">
        <div class="field"><label class="lbl">التليفون</label>
          <input class="input mono" id="p-phone" value="${esc(partner?.phone || "")}"></div>
        <div class="field"><label class="lbl">العنوان</label>
          <input class="input" id="p-address" value="${esc(partner?.address || "")}"></div>
        ${isSup ? `
        <div class="field"><label class="lbl">السجل التجاري</label>
          <input class="input mono" id="p-cr" value="${esc(partner?.commercialRegister || "")}" placeholder="رقم السجل التجاري"></div>
        <div class="field"><label class="lbl">البطاقة الضريبية</label>
          <input class="input mono" id="p-tax" value="${esc(partner?.taxCard || "")}" placeholder="رقم البطاقة الضريبية"></div>` : ""}
      </div>
      ${partner ? "" : `<div class="field"><label class="lbl">رصيد افتتاحي (ج.م)</label>
        <input class="input mono" id="p-balance" inputmode="decimal" placeholder="0">
        <span class="hint">${isSup ? "اللي علينا له قبل ما نبدأ" : "اللي عليه لنا قبل ما نبدأ"} — سيبه فاضي لو مفيش.</span></div>`}`,
    footer: `<button class="btn" data-close>إلغاء</button>
             <button class="btn primary" id="p-save">حفظ</button>`
  });
  m.foot.querySelector("#p-save").onclick = async () => {
    const name = m.body.querySelector("#p-name").value.trim();
    const phone = m.body.querySelector("#p-phone").value.trim();
    const address = m.body.querySelector("#p-address").value.trim();
    const commercialRegister = m.body.querySelector("#p-cr") ? m.body.querySelector("#p-cr").value.trim() : "";
    const taxCard = m.body.querySelector("#p-tax") ? m.body.querySelector("#p-tax").value.trim() : "";
    if (!name) return toast("اكتب الاسم.", "err");
    const btn = m.foot.querySelector("#p-save");
    btn.disabled = true;
    try {
      if (partner) {
        await updatePartner(kind, partner.id, { name, phone, address, commercialRegister, taxCard });
      } else {
        const balStr = m.body.querySelector("#p-balance").value;
        const bal = balStr.trim() ? parseMoney(balStr) : 0;
        await createPartner(kind, { name, phone, address, commercialRegister, taxCard, openingBalancePiastres: bal || 0 }, ctx.profile);
      }
      toast("تم الحفظ", "ok");
      m.close();
      if (onSaved) onSaved();
    } catch (err) {
      toastError(err);
      btn.disabled = false;
    }
  };
}

// ---------------- مخزن ----------------
export function warehouseForm({ ctx, warehouse = null, onSaved }) {
  const m = openModal({
    title: warehouse ? "تعديل مخزن" : "إضافة مخزن",
    body: `
      <div class="field"><label class="lbl">اسم المخزن <i>*</i></label>
        <input class="input" id="w-name" value="${esc(warehouse?.name || "")}" placeholder="مخزن كفر الشيخ الرئيسي"></div>
      <div class="field"><label class="lbl">ملاحظات</label>
        <input class="input" id="w-note" value="${esc(warehouse?.note || "")}" placeholder="العنوان أو اسم المسؤول"></div>`,
    footer: `<button class="btn" data-close>إلغاء</button>
             <button class="btn primary" id="w-save">حفظ</button>`
  });
  m.foot.querySelector("#w-save").onclick = async () => {
    const name = m.body.querySelector("#w-name").value.trim();
    const note = m.body.querySelector("#w-note").value.trim();
    if (!name) return toast("اكتب اسم المخزن.", "err");
    try {
      if (warehouse) await updateWarehouse(warehouse.id, { name, note });
      else await createWarehouse({ name, note }, ctx.profile);
      toast("تم الحفظ", "ok");
      m.close();
      if (onSaved) onSaved();
    } catch (err) { toastError(err); }
  };
}

// ---------------- دفعة ----------------
export function paymentForm({ ctx, kind, partner, onSaved }) {
  const isSup = kind === "suppliers";
  const m = openModal({
    title: (isSup ? "سداد لمورد — " : "تحصيل من عميل — ") + partner.name,
    body: `
      <div class="fields">
        <div class="field"><label class="lbl">المبلغ (ج.م) <i>*</i></label>
          <input class="input mono" id="pay-amount" inputmode="decimal" placeholder="0"></div>
        <div class="field"><label class="lbl">التاريخ</label>
          <input class="input mono" id="pay-date" type="date" value="${todayISO()}"></div>
      </div>
      <div class="field"><label class="lbl">ملاحظات</label>
        <input class="input" id="pay-note" placeholder="مثلًا: دفعة تحت الحساب"></div>
      <p style="font-size:11.5px;color:var(--ink-3);line-height:1.8">
        الرصيد الحالي: <b>${money(partner.balancePiastres)} ج.م</b>. ${isSup ? "المبلغ هيتخصم من الخزنة." : "المبلغ هيزيد الخزنة."}
      </p>`,
    footer: `<button class="btn" data-close>إلغاء</button>
             <button class="btn primary" id="pay-save">حفظ الدفعة</button>`
  });
  m.foot.querySelector("#pay-save").onclick = async () => {
    const amount = parseMoney(m.body.querySelector("#pay-amount").value);
    const date = m.body.querySelector("#pay-date").value;
    const note = m.body.querySelector("#pay-note").value;
    if (!amount || amount <= 0) return toast("اكتب مبلغ أكبر من صفر.", "err");
    if (!date) return toast("اختر التاريخ.", "err");
    const btn = m.foot.querySelector("#pay-save");
    btn.disabled = true;
    try {
      await addPayment({ partnerType: kind, partnerId: partner.id, partnerName: partner.name, amountPiastres: amount, date, note }, ctx.profile);
      toast("تم تسجيل الدفعة وتحديث الخزنة", "ok");
      m.close();
      if (onSaved) onSaved();
    } catch (err) {
      toastError(err);
      btn.disabled = false;
    }
  };
}
