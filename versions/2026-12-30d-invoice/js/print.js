// ============================================================
// طباعة الفواتير: صفحة A4 أو إيصال حراري 80 مم.
// الفاتورة بتطلع كدوكيومنت لوحده (مفيش قائمة جانبية ولا أزرار على الورق).
// ============================================================

import { db, COL, doc, getDoc } from "./db.js?b=2026-12-30d";
import { esc, money, kg, num, fmtDate, openModal, toast } from "./util.js?b=2026-12-30d";

const PAY_LABEL = { credit: "آجل", cash: "نقدي", partial: "دفعة" };

// بيانات المحل (الاسم والتليفون) — بتتسجل من الإعدادات في meta/shop
export async function getShop() {
  try {
    const snap = await getDoc(doc(db, COL.meta, "shop"));
    return snap.exists() ? snap.data() : {};
  } catch (e) {
    return {};
  }
}

function lineRows(lines) {
  return lines.map((l) => {
    const weight = Number(l.weightGrams || 0);
    const sackW = Number(l.sackWeightGrams || 0);
    const sacks = sackW ? weight / sackW : 0;
    const total = Number(l.totalPiastres || 0);
    // الفاتورة بالشيكارة: الكمية بالشيكارة والسعر للشيكارة
    const kilo = Number(l.kiloPricePiastres || 0);
    const sackPrice = Number(l.sackPricePiastres || 0)
      || (kilo && sackW ? Math.round(kilo * sackW / 1000) : 0)
      || (sacks ? Math.round(total / sacks) : 0);
    return `<tr>
      <td>${esc(l.itemName || "")}<div style="font-size:9.5px;color:#6b7c73">${esc(l.itemCode || "")}${weight ? " · " + kg(weight) + " كجم" : ""}</div></td>
      <td class="num">${sackW ? sacks.toFixed(2) : "—"}</td>
      <td class="num">${money(sackPrice)}</td>
      <td class="num">${money(total)}</td>
    </tr>`;
  }).join("");
}

function buildDoc({ kind, invoice, lines, shop, format }) {
  const isSale = kind === "sale";
  const shopName = (shop && shop.name) || "حصاد";
  const shopPhone = (shop && shop.phone) || "";
  const shopAddr = (shop && shop.address) || "";
  const party = isSale ? invoice.customerName : invoice.supplierName;
  const total = Number(isSale ? invoice.netPiastres : invoice.netPiastres) || 0;
  const discount = Number(invoice.discountPiastres || 0);
  const vat = Number(invoice.vatPiastres || 0);
  const vatRate = Number(invoice.vatRatePercent || 0);
  const subtotal = Number(invoice.subtotalPiastres || 0);
  const paid = Number(invoice.paidPiastres || 0);
  const due = Math.max(0, total - paid);

  return `<div class="pdoc ${format === "thermal" ? "thermal" : "a4"}">
    <div class="p-head">
      <div>
        <div class="shop">${esc(shopName)}</div>
        <div class="meta">${shopPhone ? "ت: " + esc(shopPhone) : ""}${shopAddr ? " — " + esc(shopAddr) : ""}</div>
      </div>
      <div class="kind">${isSale ? "فاتورة بيع" : "فاتورة مشتريات"}</div>
    </div>
    <dl class="p-info">
      <div><dt>رقم الفاتورة</dt><dd>${esc(invoice.invoiceNo || "")}</dd></div>
      <div><dt>التاريخ</dt><dd>${esc(fmtDate(invoice.date))}</dd></div>
      <div><dt>${isSale ? "العميل" : "المورد"}</dt><dd>${esc(party || "بدون مورد")}</dd></div>
      <div><dt>طريقة الدفع</dt><dd>${esc(PAY_LABEL[invoice.paymentType] || "آجل")}</dd></div>
    </dl>
    <table>
      <thead><tr>
        <th>الصنف</th><th style="width:95px">الكمية (شيكارة)</th>
        <th style="width:95px">سعر الشيكارة</th><th style="width:85px">الإجمالي</th>
      </tr></thead>
      <tbody>${lineRows(lines)}</tbody>
    </table>
    <div class="p-tot">
      <div class="row"><span>الإجمالي</span><b>${money(subtotal)}</b></div>
      <div class="row"><span>الخصم</span><b>${money(discount)}</b></div>
      ${vat > 0 ? `<div class="row"><span>ضريبة القيمة المضافة${vatRate ? " " + num(vatRate) + "%" : ""}</span><b>${money(vat)}</b></div>` : ""}
      <div class="net"><span>الصافي</span><span>${money(total)} ج.م</span></div>
      <div class="row" style="margin-top:6px"><span>المدفوع</span><b>${money(paid)}</b></div>
      <div class="row"><span>الباقي</span><b>${money(due)}</b></div>
    </div>
    <div class="p-foot">
      <span>الكاشير: ${esc(invoice.createdByName || "—")}</span>
      <span>${esc(shopPhone || "")}</span>
    </div>
  </div>`;
}

// بنطبع بتنسيق معين (a4 أو thermal)
export async function printInvoice({ kind, invoice, lines, format = "a4" }) {
  const shop = await getShop();
  let root = document.getElementById("print-root");
  if (!root) {
    root = document.createElement("div");
    root.id = "print-root";
    document.body.appendChild(root);
  }
  root.innerHTML = buildDoc({ kind, invoice, lines, shop, format });
  document.body.setAttribute("data-print", format);

  // مقاس الورق بيتغيّر حسب التنسيق
  const style = document.createElement("style");
  style.id = "print-page";
  style.textContent = format === "thermal"
    ? "@page{size:80mm auto;margin:4mm}"
    : "@page{size:A4;margin:12mm}";
  document.head.appendChild(style);

  const cleanup = () => {
    document.body.removeAttribute("data-print");
    root.innerHTML = "";
    const s = document.getElementById("print-page");
    if (s) s.remove();
    window.removeEventListener("afterprint", cleanup);
  };
  window.addEventListener("afterprint", cleanup);
  window.print();
  // احتياط: لو المتصفح مش بيطلق afterprint
  setTimeout(cleanup, 60000);
}

// نافذة اختيار التنسيق قبل الطباعة
export function printDialog({ kind, invoice, lines }) {
  const m = openModal({
    title: "طباعة الفاتورة " + (invoice.invoiceNo || ""),
    body: `
      <p style="font-size:12.5px;line-height:1.9;color:var(--ink-2)">
        اختار شكل الطباعة. الورقة بتطلع من غير قوائم ولا أزرار — الفاتورة بس.
      </p>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:4px">
        <button class="btn primary" id="pr-a4" style="height:64px;flex-direction:column;gap:4px">
          <b style="font-size:13px">صفحة A4</b><span style="font-size:10.5px;opacity:.85">فاتورة كاملة</span>
        </button>
        <button class="btn" id="pr-thermal" style="height:64px;flex-direction:column;gap:4px">
          <b style="font-size:13px">إيصال 80 مم</b><span style="font-size:10.5px;opacity:.85">طابعة كاشير</span>
        </button>
      </div>`,
    footer: `<button class="btn" data-close>إغلاق</button>`
  });
  m.body.querySelector("#pr-a4").onclick = () => { m.close(); printInvoice({ kind, invoice, lines, format: "a4" }); };
  m.body.querySelector("#pr-thermal").onclick = () => { m.close(); printInvoice({ kind, invoice, lines, format: "thermal" }); };
}

// ---------- طباعة مستند المرتجع ----------
export async function printReturn({ ret, format = "a4" }) {
  const shop = await getShop();
  const isSale = ret.kind !== "purchase";
  const shopName = (shop && shop.name) || "حصاد";
  const shopPhone = (shop && shop.phone) || "";
  const shopAddr = (shop && shop.address) || "";
  const lines = ret.lines || [];
  const totalW = lines.reduce((a, l) => a + Number(l.weightGrams || 0), 0);

  let root = document.getElementById("print-root");
  if (!root) {
    root = document.createElement("div");
    root.id = "print-root";
    document.body.appendChild(root);
  }
  root.innerHTML = `<div class="pdoc ${format === "thermal" ? "thermal" : "a4"}">
    <div class="p-head">
      <div>
        <div class="shop">${esc(shopName)}</div>
        <div class="meta">${shopPhone ? "ت: " + esc(shopPhone) : ""}${shopAddr ? " — " + esc(shopAddr) : ""}</div>
      </div>
      <div class="kind">${isSale ? "مرتجع بيع" : "مرتجع مشتريات"}</div>
    </div>
    <dl class="p-info">
      <div><dt>رقم المرتجع</dt><dd>${esc(ret.returnNo || "—")}</dd></div>
      <div><dt>التاريخ</dt><dd>${esc(fmtDate(ret.date))}</dd></div>
      <div><dt>${isSale ? "العميل" : "المورد"}</dt><dd>${esc(ret.partnerName || "—")}</dd></div>
      <div><dt>الفاتورة</dt><dd>${esc(ret.invoiceNo || "—")}</dd></div>
      ${ret.reference ? `<div><dt>رقم مرجعي</dt><dd>${esc(ret.reference)}</dd></div>` : ""}
    </dl>
    <table>
      <thead><tr>
        <th>الصنف</th><th style="width:80px">الكمية</th><th style="width:70px">كجم</th>
        <th style="width:70px">سعر الكيلو</th><th style="width:80px">القيمة</th>
      </tr></thead>
      <tbody>${lines.map((l) => {
        const w = Number(l.weightGrams || 0);
        const sackW = Number(l.sackWeightGrams || 0);
        return `<tr>
          <td>${esc(l.itemName || "")}<div style="font-size:9.5px;color:#6b7c73">${esc(l.itemCode || "")}</div></td>
          <td class="num">${sackW ? (w / sackW).toFixed(2) + " شيكارة" : "—"}</td>
          <td class="num">${kg(w)}</td>
          <td class="num">${money(l.kiloPricePiastres)}</td>
          <td class="num">${money(l.amountPiastres)}</td>
        </tr>`;
      }).join("")}</tbody>
    </table>
    <div class="p-tot">
      <div class="row"><span>إجمالي الكمية</span><b>${kg(totalW)} كجم</b></div>
      <div class="row"><span>${isSale ? "خصم من رصيد العميل" : "خصم من رصيد المورد"}</span><b>${money(ret.balanceOffsetPiastres || 0)}</b></div>
      <div class="row"><span>${isSale ? "رد كاش للعميل" : "تحصيل من المورد"}</span><b>${money(ret.cashRefundPiastres || 0)}</b></div>
      <div class="net"><span>قيمة المرتجع</span><span>${money(ret.totalPiastres || 0)} ج.م</span></div>
    </div>
    ${ret.reason ? `<div class="p-foot"><span>السبب: ${esc(ret.reason)}</span><span>${esc(ret.confirmedByName || ret.createdByName || "")}</span></div>` : ""}
  </div>`;

  document.body.setAttribute("data-print", format);
  const style = document.createElement("style");
  style.id = "print-page";
  style.textContent = format === "thermal" ? "@page{size:80mm auto;margin:4mm}" : "@page{size:A4;margin:12mm}";
  document.head.appendChild(style);
  const cleanup = () => {
    document.body.removeAttribute("data-print");
    root.innerHTML = "";
    const s = document.getElementById("print-page");
    if (s) s.remove();
    window.removeEventListener("afterprint", cleanup);
  };
  window.addEventListener("afterprint", cleanup);
  window.print();
  setTimeout(cleanup, 60000);
}
