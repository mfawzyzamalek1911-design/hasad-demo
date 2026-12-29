// ============================================================
// الإعدادات — المستخدم الحالي وقائمة المستخدمين (للمدير بس)
// وطريقة إضافة مستخدم جديد من شاشة المستخدمين.
// ============================================================

import { db, COL, collection, doc, onSnapshot, query, orderBy, isAdmin, getDocs, getDoc, setDoc, serverTimestamp } from "../db.js?b=2026-12-29z";
import { esc, emptyState, toast, toastError, confirmSummary } from "../util.js?b=2026-12-29z";
import { warehouseForm } from "../forms.js?b=2026-12-29z";

export async function render(el, ctx) {
  const admin = isAdmin(ctx.profile);
  const unsubs = [];

  const me = ctx.profile || {};
  const roleName = admin ? "مدير النظام" : "مستخدم";
  const ini = String(me.name || me.email || "؟").trim().split(/\s+/).slice(0, 2).map((w) => w[0] || "").join("");
  el.innerHTML = `
    <div class="page-head">
      <div>
        <div class="crumbs"><span>الإعدادات</span><span>/</span><b>المحل والمخازن</b></div>
        <h1>الإعدادات <span class="sub">بيانات المحل والمخازن والنسخة الاحتياطية</span></h1>
      </div>
    </div>

    <div class="card acc-card">
      <div class="acc-top">
        <div class="acc-av">${esc(ini)}</div>
        <div class="acc-id">
          <b>${esc(me.name || "—")}</b>
          <span class="acc-mail">${esc(me.email || "—")}</span>
        </div>
        <span class="pill ${admin ? "" : "mute"}">${roleName}</span>
      </div>
      <div class="acc-rows">
        <div class="acc-row"><span class="acc-k">الاسم</span><span class="acc-v">${esc(me.name || "—")}</span></div>
        <div class="acc-row"><span class="acc-k">البريد</span><span class="acc-v code">${esc(me.email || "—")}</span></div>
        <div class="acc-row"><span class="acc-k">الصلاحية</span><span class="acc-v">${admin ? "مدير النظام (كل الصفحات)" : "مستخدم (بدون الأرباح وإدارة المستخدمين)"}</span></div>
      </div>
    </div>

    <div class="card">
      <div class="card-head"><div class="card-title">المخازن <span class="count" id="wh-count">0</span></div>
        <button class="u-btn" id="add-wh">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg> إضافة مخزن</button></div>
      <div id="wh-box"></div>
    </div>

    <div class="card">
      <div class="card-head"><div class="card-title">بيانات المحل <span class="sub2">تظهر في الفاتورة المطبوعة</span></div></div>
      <div class="card-body">
        <div class="fields">
          <div class="field f-ico"><label class="lbl">اسم المحل</label>
            <div class="fin">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10h16M6 10V6h12v4M5 10v9h14v-9"/></svg>
              <input class="input" id="shop-name" placeholder="محل حصاد للمستلزمات الزراعية"></div></div>
          <div class="field f-ico"><label class="lbl">التليفون</label>
            <div class="fin">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h4l2 5-3 2a12 12 0 0 0 5 5l2-3 5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1z"/></svg>
              <input class="input mono" id="shop-phone" placeholder="01000000000" dir="ltr"></div></div>
          <div class="field f-ico" style="grid-column:span 2"><label class="lbl">العنوان</label>
            <div class="fin">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-5.6 7-11a7 7 0 1 0-14 0c0 5.4 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/></svg>
              <input class="input" id="shop-address" placeholder="العنوان بالتفصيل"></div></div>
          <div class="field f-ico"><label class="lbl">ضريبة القيمة المضافة (%)</label>
            <div class="fin">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M19 5 5 19"/><circle cx="7.5" cy="7.5" r="2.2"/><circle cx="16.5" cy="16.5" r="2.2"/></svg>
              <input class="input mono" id="vat-rate" inputmode="decimal" value="14" placeholder="14" dir="ltr"></div>
            <span class="hint">النسبة اللي بتتحسب على الأصناف اللي عليها ضريبة. الأساس 14% وتقدر تعدّلها.</span></div>
        </div>
        <div class="save-bar"><button class="btn primary" id="shop-save">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5L20 7"/></svg> حفظ بيانات المحل</button></div>
      </div>
    </div>

    <div class="card">
      <div class="card-head"><div class="card-title">بيانات الجهاز</div></div>
      <div class="card-body info-card">
        <span class="info-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8"/></svg></span>
        <p>البيانات اللي بتسجلها محفوظة على الجهاز ده. تصديرها شغال عادي، وتقدر تصفّرها وتبدأ من الأول في أي وقت.</p>
        <button class="btn danger" id="reset-trial">تصفير البيانات</button>
      </div>
    </div>

    ${admin ? `
    <div class="card">
      <div class="card-head"><div class="card-title">نسخة من البيانات (تصدير)</div></div>
      <div class="card-body info-card">
        <span class="info-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v11m0 0 4-4m-4 4-4-4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg></span>
        <p>بينزّل ملف JSON فيه كل حاجة في النظام: المخازن، الموردين، العملاء، الأصناف، الأرصدة، فواتير المشتريات والبيع بسطورها، السيريالات، الدفعات، حركة الخزنة، الجرد وحركات الأصناف.</p>
        <div class="info-acts"><button class="btn primary" id="export-btn">تصدير كل البيانات</button>
          <span id="export-status" class="info-note"></span></div>
      </div>
    </div>
    <div class="card">
      <div class="card-head"><div class="card-title">المستخدمين والصلاحيات</div></div>
      <div class="card-body info-card">
        <span class="info-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5"/><path d="M17 8h4M19 6v4"/></svg></span>
        <p>إضافة الموظفين وتغيير صلاحياتهم أو إيقاف حساب حد بقت من صفحة <b>المستخدمين</b>: تضيفه ببريده مرة واحدة، وتختار صلاحيته (مدير / كاشير / أمين مخزن).</p>
        <button class="btn primary" id="go-users">فتح صفحة المستخدمين</button>
      </div>
    </div>` : ""}`;

  const goUsers = el.querySelector("#go-users");
  if (goUsers) goUsers.onclick = () => ctx.navigate("users");
  el.querySelector("#add-wh").onclick = () => warehouseForm({ ctx, onSaved: () => {} });

  // تصفير البيانات المحفوظة على الجهاز
  const resetBtn = el.querySelector("#reset-trial");
  if (resetBtn) resetBtn.onclick = async () => {
    const ok = await confirmSummary({
      title: "تصفير البيانات",
      intro: "كل البيانات اللي على الجهاز ده هتتمسح وتبدأ من الأول. لو محتاجها، اعمل تصدير الأول.",
      rows: [{ k: "هيتم مسح", v: "المخازن، الموردين، العملاء، الأصناف، الفواتير، الخزنة، الجرد" }],
      okText: "تصفير"
    });
    if (!ok) return;
    const { resetTrialData } = await import("../localdb.js");
    resetTrialData();
    toast("تم تصفير البيانات", "ok");
    ctx.navigate("home");
  };

  // بيانات المحل: بتحمّل من meta/shop وبتتحفظ منها
  const shopName = el.querySelector("#shop-name");
  if (shopName) {
    getDoc(doc(db, COL.meta, "shop")).then((snap) => {
      const d = snap.exists() ? snap.data() : {};
      shopName.value = d.name || "";
      el.querySelector("#shop-phone").value = d.phone || "";
      el.querySelector("#shop-address").value = d.address || "";
      el.querySelector("#vat-rate").value = (d.vatRatePercent === null || d.vatRatePercent === undefined || d.vatRatePercent === "")
        ? "14" : String(d.vatRatePercent);
    }).catch(() => {});
    el.querySelector("#shop-save").onclick = async () => {
      try {
        await setDoc(doc(db, COL.meta, "shop"), {
          name: shopName.value.trim(),
          phone: el.querySelector("#shop-phone").value.trim(),
          address: el.querySelector("#shop-address").value.trim(),
          vatRatePercent: (() => {
            const v = Number(String(el.querySelector("#vat-rate").value).replace(/[,\s]/g, ""));
            return isFinite(v) && v >= 0 ? v : 14;
          })(),
          updatedAt: serverTimestamp()
        }, { merge: true });
        toast("تم حفظ بيانات المحل ونسبة الضريبة", "ok");
      } catch (err) { toastError(err); }
    };
  }

  // تصدير كل البيانات لملف JSON (لصاحب المشروع)
  const expBtn = el.querySelector("#export-btn");
  if (expBtn) expBtn.onclick = async () => {
    const ok = await confirmSummary({
      title: "تصدير نسخة من البيانات",
      intro: "هيتنزل ملف JSON على جهازك فيه كل بيانات النظام. خليه في مكان آمن — ده نسخة احتياطية كاملة.",
      rows: [{ k: "اللي هيتصدّر", v: "المخازن، الموردين، العملاء، الأصناف، المخزون، السيريالات، الفواتير بسطورها، الدفعات، الخزنة، الجرد" }],
      okText: "تصدير"
    });
    if (!ok) return;
    const status = el.querySelector("#export-status");
    expBtn.disabled = true;
    try {
      const data = { exportedAt: new Date().toISOString(), project: "hasad-inventory", collections: {} };
      const names = ["warehouses", "suppliers", "customers", "items", "stock", "serials", "payments", "cash", "stocktakes", "itemMoves", "meta"];
      for (const key of names) {
        if (status) status.textContent = "بنقرأ " + key + "…";
        const snap = await getDocs(collection(db, COL[key]));
        data.collections[key] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      }
      for (const inv of ["purchases", "sales"]) {
        if (status) status.textContent = "بنقرأ " + inv + "…";
        const snap = await getDocs(collection(db, COL[inv]));
        const out = [];
        for (const d of snap.docs) {
          const linesSnap = await getDocs(collection(db, COL[inv], d.id, "lines"));
          out.push({ id: d.id, ...d.data(), lines: linesSnap.docs.map((x) => ({ id: x.id, ...x.data() })) });
        }
        data.collections[inv] = out;
      }
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "hasad-backup-" + new Date().toISOString().slice(0, 10) + ".json";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(a.href);
      if (status) status.textContent = "تم التنزيل";
      toast("تم تصدير البيانات", "ok");
    } catch (err) {
      toastError(err);
      if (status) status.textContent = "";
    } finally {
      expBtn.disabled = false;
    }
  };

  unsubs.push(onSnapshot(query(collection(db, COL.warehouses), orderBy("name")), (snap) => {
    const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    el.querySelector("#wh-count").textContent = list.length;
    el.querySelector("#wh-box").innerHTML = list.length ? `
      <div class="wh-list">
        ${list.map((w) => `<div class="wh-row">
          <span class="wh-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10h16M6 10V6h12v4M5 10v9h14v-9"/><path d="M9 19v-5h6v5"/></svg></span>
          <div class="wh-txt"><b>${esc(w.name)}</b><small>${esc(w.note || "بدون ملاحظات")}</small></div>
          <span class="spill ok"><i></i>مفعّل</span>
          <button class="u-btn" data-wh="${w.id}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4l10-10-4-4L4 16v4z"/></svg> تعديل</button>
        </div>`).join("")}
      </div>` : emptyState("مفيش مخازن", "أضف مخزن أول واحد.");
    el.querySelectorAll("[data-wh]").forEach((b) => {
      b.onclick = () => warehouseForm({ ctx, warehouse: list.find((x) => x.id === b.dataset.wh), onSaved: () => {} });
    });
  }));

  return () => unsubs.forEach((u) => u());
}
