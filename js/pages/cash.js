// ============================================================
// الخزنة — الرصيد الحالي وكل حركة داخلة أو خارجة.
// الحركات بتتسجل أوتوماتيك مع المشتريات والبيع والدفعات،
// وفيه حركة يدوية (إيداع أو صرف) بملاحظة إجبارية.
// ============================================================

import { db, COL, collection, doc, onSnapshot, query, orderBy, limit, addCashMovement, cancelCashMovement } from "../db.js";
import {
  openModal, toast, toastError, esc, money, num, parseMoney, emptyState,
  todayISO, fmtDate, fmtDateTime, confirmSummary, cancelReasonDialog
} from "../util.js";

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
        <button class="btn" id="add-in">إيداع</button>
        <button class="btn" id="add-out">صرف</button>
      </div>
    </div>
    <div class="stats" id="stats"></div>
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
      <div class="card stat"><div class="si g">
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/></svg></div>
        <div><div class="k">رصيد الخزنة</div><div class="v">${money(store.balance)} <small>ج.م</small></div></div></div>
      <div class="card stat"><div class="si b">
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 5v14M6 11l6 6 6-6"/></svg></div>
        <div><div class="k">وارد النهاردة</div><div class="v">${money(inToday)}</div>
        <div class="trend">الشهر: ${money(inMonth)}</div></div></div>
      <div class="card stat"><div class="si y">
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 19V5M6 13l6-6 6 6"/></svg></div>
        <div><div class="k">منصرف النهاردة</div><div class="v">${money(outToday)}</div>
        <div class="trend" style="color:var(--amber)">الشهر: ${money(outMonth)}</div></div></div>
      <div class="card stat"><div class="si p">
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 6h16M4 12h16M4 18h10"/></svg></div>
        <div><div class="k">صافي حركة النهاردة</div><div class="v">${money(inToday - outToday)}</div></div></div>`;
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
          <th style="width:110px">التاريخ</th>
          <th style="width:100px">النوع</th>
          <th>البيان</th>
          <th style="width:90px">المستند</th>
          <th style="width:120px">وارد</th>
          <th style="width:120px">منصرف</th>
          <th style="width:130px">بواسطة</th>
          <th style="width:90px"></th>
        </tr></thead>
        <tbody>
          ${store.movements.map((m, i) => `<tr class="${i % 2 ? "alt" : ""}">
            <td class="num" style="text-align:right">${fmtDate(m.date)}${m.status === "cancelled" ? ' <span class="pill bad">ملغي</span>' : ""}</td>
            <td><span class="pill ${m.kind === "manual" ? "info" : "mute"}">${KIND_LABEL[m.kind] || m.kind}</span></td>
            <td>${esc(m.note || "—")}</td>
            <td class="code">${esc(m.refNo || "—")}</td>
            <td class="num" style="color:var(--accent-dk);font-weight:700">${m.direction === "in" ? money(m.amountPiastres) : "—"}</td>
            <td class="num" style="color:var(--red);font-weight:700">${m.direction === "out" ? money(m.amountPiastres) : "—"}</td>
            <td class="muted">${esc(m.createdByName || "—")}</td>
            <td>${m.kind === "manual" && m.status !== "cancelled"
              ? `<button class="mini" data-cancel="${m.id}">إلغاء</button>`
              : m.status === "cancelled" ? '<span class="pill bad">ملغي</span>' : ""}</td>
          </tr>`).join("")}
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
