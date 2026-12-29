// ============================================================
// الموردين والعملاء: الأرصدة، كشف الحساب، والدفعات.
// نفس الصفحة بتشتغل للاتنين — الفرق في اتجاه الرصيد.
//   مورد: الرصيد = اللي علينا له.
//   عميل: الرصيد = اللي عليه لنا.
// ============================================================

import {
  db, COL, collection, doc, onSnapshot, getDocs, query, where, orderBy,
  addPayment
} from "../db.js?b=2026-12-29z";
import {
  openModal, toast, toastError, esc, money, num, parseMoney, emptyState,
  todayISO, fmtDate, fmtDateTime, initials
} from "../util.js?b=2026-12-29z";
import { partnerForm } from "../forms.js?b=2026-12-29z";

export async function render(el, ctx, kind, opts = {}) {
  const isSup = kind === "suppliers";
  const title = isSup ? "الموردين" : "العملاء";
  const store = { list: [], payments: [] };
  const unsubs = [];

  el.innerHTML = `
    <div class="page-head">
      <div>
        <div class="crumbs"><span>${title}</span><span>/</span><b>الأرصدة وكشوف الحساب</b></div>
        <h1>${title} <span class="sub">${isSup ? "اللي علينا لكل مورد" : "اللي على كل عميل"}</span></h1>
      </div>
      <div class="head-actions">
        <button class="btn primary" id="add-partner">إضافة ${isSup ? "مورد" : "عميل"}</button>
      </div>
    </div>
    <div class="stats" id="stats"></div>
    <div class="card">
      <div class="filters">
        <div class="search">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <input id="q" placeholder="ابحث بالاسم أو التليفون…">
        </div>
      </div>
      <div id="list-box"></div>
    </div>`;

  el.querySelector("#add-partner").onclick = () => partnerForm({ ctx, kind, onSaved: () => paint() });

  unsubs.push(onSnapshot(query(collection(db, COL[kind]), orderBy("name")), (snap) => {
    store.list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    paint();
  }));

  el.querySelector("#q").addEventListener("input", paint);

  function paint() {
    const q = el.querySelector("#q").value.trim().toLowerCase();
    const total = store.list.reduce((s, p) => s + Number(p.balancePiastres || 0), 0);
    const debtors = store.list.filter((p) => Number(p.balancePiastres || 0) > 0).length;

    el.querySelector("#stats").innerHTML = `
      <div class="card stat"><div class="si g">
        <div style="font-weight:700;font-size:15px">${num(store.list.length)}</div></div>
        <div><div class="k">عدد ${title}</div><div class="v">${num(store.list.length)}</div></div></div>
      <div class="card stat"><div class="si ${total > 0 ? "y" : "b"}">
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 19V5h16v14z"/><path d="M8 12h8"/></svg></div>
        <div><div class="k">إجمالي الأرصدة</div><div class="v">${money(total)} <small>ج.م</small></div>
        <div class="trend" style="color:${total > 0 ? "#b57708" : "var(--accent-dk)"}">${isSup ? "مستحق للموردين" : "مستحق على العملاء"}</div></div></div>
      <div class="card stat"><div class="si p">
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="8" r="3.4"/><path d="M5 20c0-3.6 3-6 7-6s7 2.4 7 6"/></svg></div>
        <div><div class="k">${isSup ? "موردين" : "عملاء"} عليهم رصيد</div><div class="v">${num(debtors)}</div></div></div>`;

    let rows = store.list;
    if (q) rows = rows.filter((p) => ((p.name || "") + " " + (p.phone || "")).toLowerCase().includes(q));

    const box = el.querySelector("#list-box");
    if (!store.list.length) {
      box.innerHTML = emptyState(`مفيش ${title} مسجلين`, `أضف ${isSup ? "مورد" : "عميل"} من البيانات الأساسية.`);
      return;
    }
    if (!rows.length) {
      box.innerHTML = emptyState("مفيش نتايج مطابقة", "جرّب كلمة بحث تانية.");
      return;
    }
    // الموردين كروت (زي ما طلب: كارت لكل مورد)، والعملاء لسه جدول
    if (isSup) {
      box.innerHTML = `
        <div class="pgrid">
          ${rows.map((p) => {
            const bal = Number(p.balancePiastres || 0);
            const state = bal > 0 ? "due" : bal < 0 ? "credit" : "clear";
            const label = bal > 0 ? "مستحق للمورد" : bal < 0 ? "دفعة مقدمة" : "الحساب مسدد";
            return `<div class="pcard" data-row="${p.id}">
              <div class="pc-head">
                <div class="pc-av">${esc(initials(p.name))}</div>
                <div style="min-width:0;flex:1">
                  <div class="pc-name" title="${esc(p.name)}">${esc(p.name)}</div>
                  <div class="pc-phone">${esc(p.phone || "بدون تليفون")}</div>
                </div>
              </div>
              <div class="pc-bal ${state}">
                <span class="k">${label}</span>
                <span class="v">${money(Math.abs(bal))} <small style="font-size:10px;font-weight:500">ج.م</small></span>
              </div>
              <div class="pc-actions">
                <button class="mini" data-stmt="${p.id}">كشف حساب</button>
                <button class="mini" data-pay="${p.id}">سداد للمورد</button>
              </div>
            </div>`;
          }).join("")}
        </div>`;

      box.querySelectorAll("[data-row]").forEach((card) => {
        card.onclick = (e) => {
          if (e.target.closest("[data-pay]") || e.target.closest("[data-stmt]")) return;
          statement(store.list.find((x) => x.id === card.dataset.row));
        };
      });
      box.querySelectorAll("[data-stmt]").forEach((b) => {
        b.onclick = () => statement(store.list.find((x) => x.id === b.dataset.stmt));
      });
      box.querySelectorAll("[data-pay]").forEach((b) => {
        b.onclick = () => paymentForm(store.list.find((x) => x.id === b.dataset.pay));
      });
      return;
    }

    box.innerHTML = `
      <div class="table-wrap"><table>
        <thead><tr>
          <th>الاسم</th><th style="width:150px">التليفون</th>
          <th style="width:150px">الرصيد</th>
          <th style="width:330px">إجراءات</th>
        </tr></thead>
        <tbody>
          ${rows.map((p, i) => `<tr class="click ${i % 2 ? "alt" : ""}" data-row="${p.id}">
            <td class="item-name">${esc(p.name)}</td>
            <td class="code">${esc(p.phone || "—")}</td>
            <td class="num" style="font-weight:700;color:${Number(p.balancePiastres) > 0 ? "var(--red)" : "var(--ink)"}">${money(p.balancePiastres)}</td>
            <td style="white-space:nowrap">
              <button class="mini" data-stmt="${p.id}">كشف حساب</button>
              <button class="mini" data-pay="${p.id}">تحصيل من العميل</button>
            </td>
          </tr>`).join("")}
        </tbody>
      </table></div>`;

    box.querySelectorAll("[data-row]").forEach((tr) => {
      tr.onclick = (e) => {
        if (e.target.closest("[data-pay]")) return;
        statement(store.list.find((p) => p.id === tr.dataset.row));
      };
    });
    box.querySelectorAll("[data-stmt]").forEach((b) => {
      b.onclick = () => statement(store.list.find((p) => p.id === b.dataset.stmt));
    });
    box.querySelectorAll("[data-pay]").forEach((b) => {
      b.onclick = () => paymentForm(store.list.find((p) => p.id === b.dataset.pay));
    });
  }

  // ---------------- كشف حساب ----------------
  async function statement(p) {
    const m = openModal({
      title: `كشف حساب — ${p.name}`,
      wide: true,
      body: `<div class="empty"><b>جاري تحميل الحركات…</b></div>`,
      footer: `<button class="btn" data-close>إغلاق</button>`
    });
    try {
      // حركات البيع أو الشراء + الدفعات، وبعدين نرتبهم بالتاريخ ونحسب الرصيد الجاري
      const [invSnap, paySnap] = await Promise.all([
        getDocs(query(
          collection(db, COL[isSup ? "purchases" : "sales"]),
          where(isSup ? "supplierId" : "customerId", "==", p.id)
        )),
        getDocs(query(collection(db, COL.payments), where("partnerId", "==", p.id)))
      ]);

      const rows = [];
      invSnap.docs.forEach((d) => {
        const x = d.data();
        if (x.status === "cancelled") return; // الملغي مش داخل في الحساب
        rows.push({
          date: x.date,
          ref: x.invoiceNo,
          desc: isSup ? "فاتورة مشتريات" : "فاتورة بيع",
          debit: Number(x.netPiastres || 0),   // بيزوّد الرصيد
          credit: Number(x.paidPiastres || 0), // المدفوع وقت الفاتورة
          createdAt: x.createdAt
        });
      });
      paySnap.docs.forEach((d) => {
        const x = d.data();
        if (x.partnerType !== kind) return;
        rows.push({
          date: x.date,
          ref: "دفعة",
          desc: isSup ? "سداد للمورد" : "تحصيل من العميل",
          debit: 0,
          credit: Number(x.amountPiastres || 0),
          createdAt: x.createdAt
        });
      });

      // ترتيب: التاريخ ثم وقت التسجيل
      rows.sort((a, b) => {
        if (a.date !== b.date) return a.date < b.date ? -1 : 1;
        const at = a.createdAt && a.createdAt.toMillis ? a.createdAt.toMillis() : 0;
        const bt = b.createdAt && b.createdAt.toMillis ? b.createdAt.toMillis() : 0;
        return at - bt;
      });

      let running = 0;
      const body = rows.map((r) => {
        running += r.debit - r.credit;
        return `<tr>
          <td class="num" style="text-align:right;width:100px">${fmtDate(r.date)}</td>
          <td class="code" style="width:90px">${esc(r.ref)}</td>
          <td>${esc(r.desc)}</td>
          <td class="num" style="width:110px">${r.debit ? money(r.debit) : "—"}</td>
          <td class="num" style="width:110px">${r.credit ? money(r.credit) : "—"}</td>
          <td class="num" style="width:120px;font-weight:700">${money(running)}</td>
        </tr>`;
      }).join("");

      const totalDebit = rows.reduce((s, r) => s + r.debit, 0);
      const totalCredit = rows.reduce((s, r) => s + r.credit, 0);

      m.body.innerHTML = `
        <dl class="dl">
          <div><dt>${isSup ? "المورد" : "العميل"}</dt><dd>${esc(p.name)}</dd></div>
          <div><dt>التليفون</dt><dd class="code">${esc(p.phone || "—")}</dd></div>
          <div><dt>الرصيد الحالي</dt><dd style="font-weight:700;color:${Number(p.balancePiastres) > 0 ? "var(--red)" : "var(--ink)"}">${money(p.balancePiastres)} ج.م</dd></div>
        </dl>
        ${rows.length ? `
        <div class="table-wrap"><table>
          <thead><tr><th>التاريخ</th><th>المستند</th><th>البيان</th>
            <th>${isSup ? "مشتريات" : "مبيعات"}</th><th>مدفوع</th><th>الرصيد</th></tr></thead>
          <tbody>${body}</tbody>
        </table></div>
        <div class="kv"><span>إجمالي ${isSup ? "المشتريات" : "المبيعات"}</span><b>${money(totalDebit)}</b></div>
        <div class="kv"><span>إجمالي المدفوع</span><b>${money(totalCredit)}</b></div>
        <div class="kv"><span>الباقي</span><b style="color:var(--red)">${money(totalDebit - totalCredit)}</b></div>`
        : `<div class="empty"><b>مفيش حركات لسه</b>أول فاتورة أو دفعة هتظهر هنا.</div>`}`;
    } catch (err) {
      m.body.innerHTML = `<div class="empty"><b>حصل خطأ في تحميل الكشف</b>${esc(err.message || "")}</div>`;
    }
  }

  // ---------------- دفعة ----------------
  function paymentForm(p) {
    const m = openModal({
      title: (isSup ? "سداد لمورد — " : "تحصيل من عميل — ") + esc(p.name),
      body: `
        <div class="fields">
          <div class="field"><label class="lbl">المبلغ (ج.م) <i>*</i></label>
            <input class="input mono" id="p-amount" inputmode="decimal" placeholder="0"></div>
          <div class="field"><label class="lbl">التاريخ</label>
            <input class="input mono" id="p-date" type="date" value="${todayISO()}"></div>
        </div>
        <div class="field"><label class="lbl">ملاحظات</label>
          <input class="input" id="p-note" placeholder="مثلًا: دفعة تحت الحساب"></div>
        <p class="hint" style="font-size:11.5px;color:var(--ink-3);line-height:1.8">
          الرصيد الحالي: <b>${money(p.balancePiastres)} ج.م</b>.
          ${isSup ? "المبلغ هيتخصم من الخزنة." : "المبلغ هيزيد الخزنة."}
        </p>`,
      footer: `<button class="btn" data-close>إلغاء</button>
               <button class="btn primary" id="p-save">حفظ الدفعة</button>`
    });
    m.foot.querySelector("#p-save").onclick = async () => {
      const amount = parseMoney(m.body.querySelector("#p-amount").value);
      const date = m.body.querySelector("#p-date").value;
      const note = m.body.querySelector("#p-note").value;
      if (!amount || amount <= 0) return toast("اكتب مبلغ أكبر من صفر.", "err");
      if (!date) return toast("اختر التاريخ.", "err");
      const btn = m.foot.querySelector("#p-save");
      btn.disabled = true;
      try {
        await addPayment({
          partnerType: kind,
          partnerId: p.id,
          partnerName: p.name,
          amountPiastres: amount,
          date,
          note
        }, ctx.profile);
        toast("تم تسجيل الدفعة وتحديث الخزنة", "ok");
        m.close();
      } catch (err) {
        toastError(err);
        btn.disabled = false;
      }
    };
  }

  if (opts.openForm) setTimeout(() => partnerForm({ ctx, kind, onSaved: () => paint() }), 300);

  return () => unsubs.forEach((u) => u());
}
