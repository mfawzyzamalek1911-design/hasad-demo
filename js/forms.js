// ============================================================
// النوافذ المشتركة: إضافة/تعديل صنف، مورد/عميل، مخزن، ودفعة.
// بتستخدم من أكتر من شاشة، عشان مفيش كود مكرر.
// ============================================================

import {
  createItem, updateItem, createPartner, updatePartner, createWarehouse,
  updateWarehouse, addPayment, kiloPrice, suggestItemCode,
} from "./db.js?b=2026-12-29z";
import {
  openModal, toast, toastError, esc, money, kg, num, parseMoney, parseKg, todayISO
} from "./util.js?b=2026-12-29z";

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
    size: "product-dlg",
    body: `
      <div class="fields">
        <div class="field"><label class="lbl">كود الصنف <i>*</i></label>
          <div style="display:flex;gap:6px">
            <input class="input mono" id="if-code" value="${esc(item?.code || "")}" placeholder="1001">
            <button class="btn" id="if-gen" type="button" title="اقتراح كود" style="padding:0 9px">توليد</button>
          </div></div>
        <div class="field" style="grid-column:span 2"><label class="lbl">اسم الصنف <i>*</i></label>
          <input class="input" id="if-name" value="${esc(item?.name || "")}" placeholder="اسم الصنف"></div>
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
        <div class="field"><label class="lbl">الوحدة</label>
          <input class="input" value="شكارة" readonly></div>
        <div class="field"><label class="lbl">وزن الشكارة (كجم) <i>*</i></label>
          <input class="input mono" id="if-weight" inputmode="decimal" value="${item ? kg(item.sackWeightGrams) : ""}" placeholder="50"></div>
        <div class="field price-buy"><label class="lbl">سعر الشراء للشكارة (ج.م) <i>*</i></label>
          <input class="input mono" id="if-sackprice" inputmode="decimal" value="${item ? money(item.sackPricePiastres) : ""}" placeholder="2400"></div>
        <div class="field price-buy calc"><label class="lbl">سعر شراء الكيلو <span class="calc-tag">محسوب</span></label>
          <input class="input mono" id="if-kiloprice" value="—" readonly>
          <span class="hint">سعر الشكارة ÷ وزن الشكارة</span></div>
        <div class="field price-sell"><label class="lbl">سعر البيع للشكارة (ج.م) <i>*</i></label>
          <input class="input mono" id="if-saleprice" inputmode="decimal" value="${item && item.saleSackPricePiastres ? money(item.saleSackPricePiastres) : ""}" placeholder="2650"></div>
        <div class="field price-sell calc"><label class="lbl">سعر بيع الكيلو <span class="calc-tag">محسوب</span></label>
          <input class="input mono" id="if-salekiloprice" value="—" readonly>
          <span class="hint">هو السعر اللي بيظهر في شاشة البيع</span></div>
        <div class="field"><label class="lbl">الحد الأدنى (شكارة)</label>
          <input class="input mono" id="if-min" inputmode="numeric" value="${item ? num(item.minSacks) : "0"}"></div>
        <div class="field full tax-block"><label class="lbl">ضريبة القيمة المضافة</label>
          <label class="check">
            <input type="checkbox" id="if-vat" ${item ? (item.vat === false ? "" : "checked") : "checked"}>
            <span class="check-box"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>
            <span class="check-txt">الصنف عليه ضريبة قيمة مضافة</span>
          </label>
          <span class="hint">لو شلت العلامة، الصنف ده مبيدفعش ضريبة في البيع ولا الشراء ولا في التقارير.</span></div>
      </div>
      <p style="font-size:11.5px;color:var(--ink-3);line-height:1.8">
        سعر الكيلو = سعر الشكارة ÷ وزن الشكارة، والبرنامج بيحسبه لوحده (شراء وبيع).
        <b>سعر البيع مستقل عن سعر الشراء</b> — هو اللي بيظهر في شاشة البيع، وتقدر تعدّله في أي وقت من هنا.
      </p>`,
    footer: `<button class="btn" data-close>إلغاء</button>
             <button class="btn primary" id="if-save">${item ? "حفظ التعديل" : "إضافة الصنف"}</button>`
  });

  m.body.querySelector("#if-gen").onclick = () => {
    m.body.querySelector("#if-code").value = suggestItemCode(existingCodes);
  };

  const calc = () => {
    const w = parseKg(m.body.querySelector("#if-weight").value);
    const p = parseMoney(m.body.querySelector("#if-sackprice").value);
    const sp = parseMoney(m.body.querySelector("#if-saleprice").value);
    m.body.querySelector("#if-kiloprice").value = w && p ? money(kiloPrice(p, w)) : "—";
    m.body.querySelector("#if-salekiloprice").value = w && sp ? money(kiloPrice(sp, w)) : "—";
  };
  m.body.querySelector("#if-weight").addEventListener("input", calc);
  m.body.querySelector("#if-sackprice").addEventListener("input", calc);
  m.body.querySelector("#if-saleprice").addEventListener("input", calc);
  calc();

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
    const payload = {
      code, name, sackWeightGrams: weight,
      units: [], defaultUnit: "sack",
      sackPricePiastres: sackPrice, saleSackPricePiastres: salePrice,
      supplierId: supplierId || "", supplierName: supplier ? supplier.name : "",
      warehouseId, warehouseName: warehouse.name, minSacks,
      vat: !!m.body.querySelector("#if-vat").checked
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
    size: "narrow",
    body: `
      <div class="dlg-grid">
        <div class="field full"><label class="lbl">الاسم <i>*</i></label>
          <input class="input" id="p-name" value="${esc(partner?.name || "")}" placeholder="${isSup ? "اسم المورد" : "اسم العميل"}"></div>
        <div class="field f-ico"><label class="lbl">التليفون</label>
          <div class="fin">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h4l2 5-3 2a12 12 0 0 0 5 5l2-3 5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1z"/></svg>
            <input class="input mono" id="p-phone" value="${esc(partner?.phone || "")}" placeholder="01xxxxxxxxx" dir="ltr"></div></div>
        <div class="field f-ico"><label class="lbl">العنوان</label>
          <div class="fin">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-5.6 7-11a7 7 0 1 0-14 0c0 5.4 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/></svg>
            <input class="input" id="p-address" value="${esc(partner?.address || "")}" placeholder="العنوان بالتفصيل"></div></div>
        ${isSup ? `
        <div class="field f-ico"><label class="lbl">السجل التجاري</label>
          <div class="fin">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h9l4 4v14H6z"/><path d="M9 12h7M9 16h7"/></svg>
            <input class="input mono" id="p-cr" value="${esc(partner?.commercialRegister || "")}" placeholder="رقم السجل التجاري" dir="ltr"></div></div>
        <div class="field f-ico"><label class="lbl">البطاقة الضريبية</label>
          <div class="fin">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h4M7 14h7"/></svg>
            <input class="input mono" id="p-tax" value="${esc(partner?.taxCard || "")}" placeholder="رقم البطاقة الضريبية" dir="ltr"></div></div>` : ""}
        ${partner ? "" : `<div class="field full"><label class="lbl">رصيد افتتاحي (ج.م)</label>
          <input class="input mono" id="p-balance" inputmode="decimal" placeholder="0">
          <span class="hint">${isSup ? "اللي علينا له قبل ما نبدأ" : "اللي عليه لنا قبل ما نبدأ"} — سيبه فاضي لو مفيش.</span></div>`}
      </div>`,
    footer: `<button class="btn" data-close>إلغاء</button>
             <button class="btn primary" id="p-save">${partner ? "حفظ التعديل" : (isSup ? "إضافة المورد" : "إضافة العميل")}</button>`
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
        <input class="input" id="w-name" value="${esc(warehouse?.name || "")}" placeholder="المخزن الرئيسي"></div>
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
