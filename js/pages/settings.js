// ============================================================
// الإعدادات — المستخدم الحالي وقائمة المستخدمين (للمدير بس)
// وطريقة إضافة مستخدم جديد من Firebase Console.
// ============================================================

import { db, COL, collection, doc, onSnapshot, query, orderBy, isAdmin, getDocs, getDoc, setDoc, serverTimestamp } from "../db.js";
import { esc, emptyState, toast, toastError, confirmSummary } from "../util.js";
import { mode } from "../config.js";
import { warehouseForm } from "../forms.js";

export async function render(el, ctx) {
  const admin = isAdmin(ctx.profile);
  const unsubs = [];

  el.innerHTML = `
    <div class="page-head">
      <div>
        <div class="crumbs"><span>الإعدادات</span><span>/</span><b>المستخدمين</b></div>
        <h1>الإعدادات <span class="sub">المستخدمين والصلاحيات</span></h1>
      </div>
    </div>
    <div class="card">
      <div class="card-head"><div class="card-title">حسابك</div></div>
      <div class="card-body">
        <dl class="dl">
          <div><dt>الاسم</dt><dd>${esc(ctx.profile.name || "—")}</dd></div>
          <div><dt>البريد</dt><dd class="code">${esc(ctx.profile.email || "—")}</dd></div>
          <div><dt>الصلاحية</dt><dd>${admin ? "مدير النظام (كل الصفحات)" : "مستخدم (بدون الأرباح وإدارة المستخدمين)"}</dd></div>
        </dl>
      </div>
    </div>
    <div class="card">
      <div class="card-head"><div class="card-title">المخازن <span class="count" id="wh-count">0</span></div>
        <button class="mini" id="add-wh">إضافة مخزن</button></div>
      <div id="wh-box"></div>
    </div>
    <div class="card">
      <div class="card-head"><div class="card-title">المستخدمين <span class="count" id="u-count">0</span></div></div>
      <div id="users-box"></div>
    </div>
    <div class="card">
      <div class="card-head"><div class="card-title">بيانات المحل (تظهر في الفاتورة المطبوعة)</div></div>
      <div class="card-body">
        <div class="fields">
          <div class="field"><label class="lbl">اسم المحل</label>
            <input class="input" id="shop-name" placeholder="محل حصاد للمستلزمات الزراعية"></div>
          <div class="field"><label class="lbl">التليفون</label>
            <input class="input mono" id="shop-phone" placeholder="01000000000"></div>
          <div class="field" style="grid-column:span 2"><label class="lbl">العنوان</label>
            <input class="input" id="shop-address" placeholder="كفر الشيخ — شارع الجيش"></div>
        </div>
        <div style="margin-top:10px"><button class="btn primary" id="shop-save">حفظ بيانات المحل</button></div>
      </div>
    </div>
    ${mode === "trial" ? `
    <div class="card">
      <div class="card-head"><div class="card-title">بيانات الجهاز</div></div>
      <div class="card-body" style="font-size:12.5px;line-height:2;color:var(--ink-2)">
        البيانات اللي بتسجلها محفوظة على الجهاز ده. تصديرها شغال عادي،
        وتقدر تصفّرها وتبدأ من الأول في أي وقت.
        <div style="margin-top:10px"><button class="btn danger" id="reset-trial">تصفير البيانات</button></div>
      </div>
    </div>` : ""}
    ${admin ? `
    <div class="card">
      <div class="card-head"><div class="card-title">نسخة من البيانات (تصدير)</div></div>
      <div class="card-body" style="font-size:12.5px;line-height:2;color:var(--ink-2)">
        بينزّل ملف JSON فيه كل حاجة في النظام: المخازن، الموردين، العملاء، الأصناف، الأرصدة،
        فواتير المشتريات والبيع بسطورها، السيريالات، الدفعات، حركة الخزنة، الجرد وحركات الأصناف.
        <div style="margin-top:10px"><button class="btn primary" id="export-btn">تصدير كل البيانات</button>
        <span id="export-status" style="font-size:11.5px;color:var(--ink-3);margin-right:8px"></span></div>
      </div>
    </div>` : ""}
    <div class="card">
      <div class="card-head"><div class="card-title">إضافة مستخدم جديد</div></div>
      <div class="card-body" style="font-size:12.5px;line-height:2;color:var(--ink-2)">
        <ol style="padding-inline-start:18px">
          <li>افتح Firebase Console → Authentication → Users → <b>Add user</b>، واكتب بريده وكلمة سر مؤقتة.</li>
          <li>انسخ <b>UID</b> بتاعه من نفس الصفحة.</li>
          <li>افتح Firestore → مجموعة <code>users</code> → أضف مستند باسم الـ UID، وفيه الحقول:
            <code>name</code> (الاسم)، <code>email</code>، <code>role</code> (<code>admin</code> أو <code>user</code>)، <code>active</code> = true.</li>
          <li>ادّيه البريد وكلمة السر، وأول ما يدخل غيّر كلمة السر من صفحة حسابه.</li>
        </ol>
        <p style="margin-top:6px">الحساب اللي مش موجود في مجموعة <code>users</code> مش هيقدر يدخل التطبيق خالص.</p>
      </div>
    </div>`;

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
    }).catch(() => {});
    el.querySelector("#shop-save").onclick = async () => {
      try {
        await setDoc(doc(db, COL.meta, "shop"), {
          name: shopName.value.trim(),
          phone: el.querySelector("#shop-phone").value.trim(),
          address: el.querySelector("#shop-address").value.trim(),
          updatedAt: serverTimestamp()
        }, { merge: true });
        toast("تم حفظ بيانات المحل", "ok");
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
      <div class="table-wrap"><table>
        <thead><tr><th>اسم المخزن</th><th>ملاحظات</th><th style="width:110px">إجراءات</th></tr></thead>
        <tbody>${list.map((w, i) => `<tr class="${i % 2 ? "alt" : ""}">
          <td class="item-name">${esc(w.name)}</td>
          <td class="muted">${esc(w.note || "—")}</td>
          <td><button class="mini" data-wh="${w.id}">تعديل</button></td>
        </tr>`).join("")}</tbody>
      </table></div>` : emptyState("مفيش مخازن", "أضف مخزن أول واحد.");
    el.querySelectorAll("[data-wh]").forEach((b) => {
      b.onclick = () => warehouseForm({ ctx, warehouse: list.find((x) => x.id === b.dataset.wh), onSaved: () => {} });
    });
  }));

  if (admin) {
    unsubs.push(onSnapshot(query(collection(db, COL.users), orderBy("name")), (snap) => {
      const users = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      el.querySelector("#u-count").textContent = users.length;
      el.querySelector("#users-box").innerHTML = users.length ? `
        <div class="table-wrap"><table>
          <thead><tr><th>الاسم</th><th>البريد</th><th style="width:130px">الصلاحية</th>
            <th style="width:110px">الحالة</th><th style="width:150px">UID</th></tr></thead>
          <tbody>
            ${users.map((u, i) => `<tr class="${i % 2 ? "alt" : ""}">
              <td class="item-name">${esc(u.name || "—")}</td>
              <td class="code">${esc(u.email || "—")}</td>
              <td><span class="pill ${u.role === "admin" ? "ok" : "mute"}">${u.role === "admin" ? "مدير" : "مستخدم"}</span></td>
              <td><span class="pill ${u.active === false ? "bad" : "info"}">${u.active === false ? "موقوف" : "نشط"}</span></td>
              <td class="code" style="font-size:10.5px">${esc(u.id)}</td>
            </tr>`).join("")}
          </tbody>
        </table></div>` : emptyState("مفيش مستخدمين", "");
    }, (err) => {
      el.querySelector("#users-box").innerHTML = emptyState("مش مسموح تقرأ قائمة المستخدمين", err.message || "");
    }));
  } else {
    el.querySelector("#users-box").innerHTML = emptyState("قائمة المستخدمين للمدير بس", "كلّم مدير النظام لو محتاج تضيف حد.");
  }

  return () => unsubs.forEach((u) => u());
}
