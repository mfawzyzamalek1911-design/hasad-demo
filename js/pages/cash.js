// ============================================================
// الخزنة — الرصيد الحالي وكل حركة داخلة أو خارجة.
// الحركات بتتسجل أوتوماتيك مع المشتريات والبيع والدفعات،
// وفيه حركة يدوية (إيداع أو صرف) بملاحظة إجبارية.
// ============================================================

import { db, COL, collection, doc, onSnapshot, query, orderBy, limit, addCashMovement, cancelCashMovement } from "../db.js?b=2026-12-30c";
import {
  openModal, toast, toastError, esc, money, num, parseMoney, emptyState,
  todayISO, fmtDate, fmtDateTime, confirmSummary, cancelReasonDialog
} from "../util.js?b=2026-12-30c";

const KIND_LABEL = { purchase: "مشتريات", sale: "بيع", payment: "دفعة", manual: "يدوي" };

export async function render(el, ctx) {
  const store = { balance: 0, movements: [] };
  const unsubs = [];

  el.innerHTML = `
    <div class="page-head">
      <div>
        <div class="crumbs"><span>الخزنة</span><span>/</span><b>الحركة اليومية</b></div>
        <h1>الخزنة <span class="sub">كل قرش داخل أو خارج مسجّل هنا</span></h1>
      </div>
      <div class="head-actions">
        <button class="btn-dep" id="add-in"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M6 13l6 6 6-6"/></svg> إيداع</button>
        <button class="btn-wd" id="add-out"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M6 11l6-6 6 6"/></svg> صرف</button>
      </div>
    </div>
    <div class="cash-stats" id="stats"></div>
    <div class="card">
      <div class="card-head">
        <div class="card-title">حركة الخزنة <span class="count" id="mv-count">0</span></div>
        <div class="tools"><span class="muted" style="font-size:11.5px">آخر 200 حركة</span></div>
      </div>
      <div id="list-box"></div>
    </div>`;

  unsubs.push(onSnapshot(doc(db, COL.meta, "cashBox"), (snap) => {
    store.balance = snap.exists() ? Number(snap.data().balancePiastres || 0) : 0;
    paintStats();
  }));
  unsubs.push(onSnapshot(query(collection(db, COL.cash), orderBy("createdAt", "desc"), limit(200)), (snap) => {
    store.movements = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    paintList();
    paintStats();
  }));

  el.querySelector("#add-in").onclick = () => movementForm("in");
  el.querySelector("#add-out").onclick = () => movementForm("out");

  function paintStats() {
    const active = store.movements.filter((m) => m.status !== "cancelled");
    const today = todayISO();
    const month = today.slice(0, 7);
    const inToday = active.filter((m) => m.date === today && m.direction === "in").reduce((s, m) => s + Number(m.amountPiastres || 0), 0);
    const outToday = active.filter((m) => m.date === today && m.direction === "out").reduce((s, m) => s + Number(m.amountPiastres || 0), 0);
    const inMonth = active.filter((m) => (m.date || "").startsWith(month) && m.direction === "in").reduce((s, m) => s + Number(m.amountPiastres || 0), 0);
    const outMonth = active.filter((m) => (m.date || "").startsWith(month) && m.direction === "out").reduce((s, m) => s + Number(m.amountPiastres || 0), 0);

    el.querySelector("#stats").innerHTML = `
      <div class="cash-stat big">
        <div class="ci"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2.5" y="6" width="19" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.6"/></svg></div>
        <div><div class="k">رصيد الخزنة</div><div class="v">${money(store.balance)} <small style="font-size:12px;font-weight:600;color:var(--ink-3)">ج.م</small></div></div>
      </div>
      <div class="cash-stat in">
        <div class="ci"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M6 13l6 6 6-6"/></svg></div>
        <div><div class="k">وارد النهاردة</div><div class="v">${money(inToday)}</div><div class="sub">الشهر: ${money(inMonth)}</div></div>
      </div>
      <div class="cash-stat out">
        <div class="ci"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M6 11l6-6 6 6"/></svg></div>
        <div><div class="k">منصرف النهاردة</div><div class="v">${money(outToday)}</div><div class="sub">الشهر: ${money(outMonth)}</div></div>
      </div>
      <div class="cash-stat net">
        <div class="ci"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h10"/></svg></div>
        <div><div class="k">صافي حركة النهاردة</div><div class="v">${money(inToday - outToday)}</div></div>
      </div>`;
  }

  function paintList() {
    const box = el.querySelector("#list-box");
    el.querySelector("#mv-count").textContent = store.movements.length;
    if (!store.movements.length) {
      box.innerHTML = emptyState("مفيش حركات في الخزنة لسه", "أول فاتورة مشتريات أو بيع هتسجل حركة تلقائي.");
      return;
    }
    box.innerHTML = `
      <div class="table-wrap"><table>
        <thead><tr>
          <th style="width:120px">التاريخ</th>
          <th style="width:130px">النوع</th>
          <th>البيان</th>
          <th style="width:100px">المستند</th>
          <th style="width:150px">الوارد</th>
          <th style="width:150px">المنصرف</th>
          <th style="width:120px">بواسطة</th>
          <th style="width:80px"></th>
        </tr></thead>
        <tbody>
          ${store.movements.map((m) => {
            const isIn = m.direction === "in";
            const cancelled = m.status === "cancelled";
            const when = m.createdAt ? fmtDateTime(m.createdAt) : "";
            const time = when ? when.split(" ").slice(1).join(" ") : "";
            return `<tr>
            <td><div class="cell-when"><b>${fmtDate(m.date)}</b><small>${time || "—"}</small></div></td>
            <td><div class="mv-kind">
              <span class="mv-badge ${cancelled ? "cancelled" : isIn ? "in" : "out"}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  ${isIn ? '<path d="M12 5v14M6 13l6 6 6-6"/>' : '<path d="M12 19V5M6 11l6-6 6 6"/>'}
                </svg>
              </span>
              <span class="mv-lbl">${KIND_LABEL[m.kind] || m.kind}<small>${isIn ? "داخل" : "خارج"}</small></span>
            </div></td>
            <td>${esc(m.note || "—")}</td>
            <td class="code">${esc(m.refNo || "—")}</td>
            <td>${isIn ? `<span class="mv-amt in">${money(m.amountPiastres)}<small>وارد</small></span>` : '<span class="muted">—</span>'}</td>
            <td>${!isIn ? `<span class="mv-amt out">${money(m.amountPiastres)}<small>منصرف</small></span>` : '<span class="muted">—</span>'}</td>
            <td class="muted">${esc(m.createdByName || "—")}</td>
            <td>${m.kind === "manual" && !cancelled
              ? `<button class="mini" data-cancel="${m.id}">إلغاء</button>`
              : cancelled ? '<span class="pill bad">ملغي</span>' : ""}</td>
          </tr>`; }).join("")}
        </tbody>
      </table></div>`;

    box.querySelectorAll("[data-cancel]").forEach((b) => {
      b.onclick = async () => {
        const mv = store.movements.find((m) => m.id === b.dataset.cancel);
        const reason = await cancelReasonDialog("إلغاء حركة خزنة يدوية");
        if (!reason) return;
        try {
          await cancelCashMovement({ movementId: mv.id, reason }, ctx.profile);
          toast("تم إلغاء الحركة وعكس أثرها", "ok");
        } catch (err) { toastError(err); }
      };
    });
  }

  function movementForm(direction) {
    const isIn = direction === "in";
    const m = openModal({
      title: isIn ? "إيداع في الخزنة" : "صرف من الخزنة",
      body: `
        <div class="fields">
          <div class="field"><label class="lbl">المبلغ (ج.م) <i>*</i></label>
            <input class="input mono" id="c-amount" inputmode="decimal" placeholder="0"></div>
          <div class="field"><label class="lbl">التاريخ</label>
            <input class="input mono" id="c-date" type="date" value="${todayISO()}"></div>
        </div>
        <div class="field"><label class="lbl">السبب <i>*</i></label>
          <input class="input" id="c-note" placeholder="${isIn ? "مثلًا: رأس مال إضافي" : "مثلًا: مصاريف نقل"}"></div>`,
      footer: `<button class="btn" data-close>إلغاء</button>
               <button class="btn primary" id="c-save">حفظ</button>`
    });
    m.foot.querySelector("#c-save").onclick = async () => {
      const amount = parseMoney(m.body.querySelector("#c-amount").value);
      const date = m.body.querySelector("#c-date").value;
      const note = m.body.querySelector("#c-note").value.trim();
      if (!amount || amount <= 0) return toast("اكتب مبلغ أكبر من صفر.", "err");
      if (!note) return toast("اكتب سبب الحركة.", "err");
      const ok = await confirmSummary({
        title: isIn ? "مراجعة إيداع في الخزنة" : "مراجعة صرف من الخزنة",
        rows: [
          { k: "النوع", v: isIn ? "إيداع (داخل)" : "صرف (خارج)" },
          { k: "المبلغ", v: money(amount) + " ج.م" },
          { k: "التاريخ", v: fmtDate(date) },
          { k: "السبب", v: note }
        ],
        okText: "تأكيد الحركة"
      });
      if (!ok) return;
      try {
        await addCashMovement({ direction, amountPiastres: amount, date, note }, ctx.profile);
        toast("تم تسجيل الحركة", "ok");
        m.close();
      } catch (err) { toastError(err); }
    };
  }

  paintStats();
  return () => unsubs.forEach((u) => u());
}
