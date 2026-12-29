// ============================================================
// المستخدمين والصلاحيات — المدير بيضيف الموظف ببريده وبيحدد صلاحيته.
// الموظف بيدخل بحساب Google بتاعه، وبيشوف اللي صلاحيته بتسمح بيه بس.
// الصلاحية بتتغيّر أو تتوقف في أي وقت من هنا.
// ============================================================

import {
  db, COL, collection, doc, onSnapshot, query, orderBy, setDoc, updateDoc,
  deleteDoc, serverTimestamp, isAdmin, ROLES, roleLabel
} from "../db.js";
import {
  esc, toast, toastError, emptyState, confirmBox, openModal, fmtDateTime
} from "../util.js";

export async function render(el, ctx) {
  const admin = isAdmin(ctx.profile);
  const unsubs = [];

  el.innerHTML = `
    <div class="page-head">
      <div>
        <div class="crumbs"><span>الإدارة</span><span>/</span><b>المستخدمين</b></div>
        <h1>المستخدمين والصلاحيات <span class="sub">كل موظف بحسابه وصلاحيته</span></h1>
      </div>
      <div class="head-actions">
        <button class="btn primary" id="add-user">إضافة مستخدم</button>
      </div>
    </div>

    <div class="card" style="margin-bottom:13px">
      <div class="card-head"><div class="card-title">المستخدمين <span class="count" id="u-count">0</span></div></div>
      <div id="users-box"><div class="empty">جاري التحميل…</div></div>
    </div>

    <div class="card" style="margin-bottom:13px">
      <div class="card-head"><div class="card-title">دعوات لسه ما دخلتش <span class="count" id="i-count">0</span></div></div>
      <div id="invites-box"></div>
    </div>

    <div class="card">
      <div class="card-head"><div class="card-title">الصلاحيات</div></div>
      <div class="card-body">
        <dl class="dl">
          ${ROLES.map((r) => `<div><dt>${esc(r.label)}</dt><dd style="font-size:12.5px;color:var(--ink-2)">${esc(r.desc)}</dd></div>`).join("")}
        </dl>
        <p style="font-size:11.5px;color:var(--ink-3);line-height:1.9;margin-top:8px">
          الموظف بيدخل بحساب Google بتاعه — مش محتاج كلمة سر منك.
          لو حد خرج من الشغل، أوقف حسابه من هنا وهيبطل يدخل على طول.
        </p>
      </div>
    </div>`;

  const usersBox = el.querySelector("#users-box");
  const invitesBox = el.querySelector("#invites-box");
  let users = [];
  let invites = [];

  function rolePill(role) {
    const cls = role === "admin" ? "ok" : role === "cashier" ? "warn" : role === "store" ? "info" : "mute";
    return `<span class="pill ${cls}">${esc(roleLabel(role))}</span>`;
  }

  function paintUsers() {
    el.querySelector("#u-count").textContent = users.length;
    if (!users.length) {
      usersBox.innerHTML = emptyState("مفيش مستخدمين لسه", "اضغط «إضافة مستخدم» واكتب بريد الموظف.");
      return;
    }
    usersBox.innerHTML = `
      <div class="table-wrap"><table class="itable">
        <thead><tr>
          <th>الاسم</th><th>البريد</th><th style="width:190px">الصلاحية</th>
          <th style="width:110px">الحالة</th><th style="width:150px">آخر دخول</th><th style="width:120px"></th>
        </tr></thead>
        <tbody>
          ${users.map((u, i) => `<tr class="${i % 2 ? "alt" : ""}" style="${u.active === false ? "opacity:.6" : ""}">
            <td class="item-name">${esc(u.name || "—")}${(u.id === ctx.profile.id || u.id === ctx.profile.uid || u.id === ctx.uid) ? ' <small class="code">(أنت)</small>' : ""}</td>
            <td class="code">${esc(u.email || "—")}</td>
            <td>
              <select class="input" data-role="${u.id}" ${(u.id === (ctx.profile.id || ctx.profile.uid || ctx.uid)) ? "disabled" : ""}>
                ${ROLES.map((r) => `<option value="${r.key}" ${u.role === r.key ? "selected" : ""}>${esc(r.label)}</option>`).join("")}
              </select>
            </td>
            <td>${u.active === false ? '<span class="pill bad">موقوف</span>' : '<span class="pill ok">نشط</span>'}</td>
            <td class="muted" style="font-size:11px">${u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : "—"}</td>
            <td>${(u.id === (ctx.profile.id || ctx.profile.uid || ctx.uid))
              ? '<span class="muted" style="font-size:11px">حسابك</span>'
              : `<button class="mini" data-toggle="${u.id}" data-active="${u.active === false ? "1" : "0"}">${u.active === false ? "تشغيل" : "إيقاف"}</button>`}</td>
          </tr>`).join("")}
        </tbody>
      </table></div>`;

    usersBox.querySelectorAll("[data-role]").forEach((sel) => {
      sel.onchange = async () => {
        const id = sel.dataset.role;
        const role = sel.value;
        try {
          await updateDoc(doc(db, COL.users, id), { role, roleChangedAt: serverTimestamp() });
          toast(`الصلاحية اتغيرت لـ ${roleLabel(role)}`, "ok");
        } catch (err) { toastError(err); }
      };
    });
    usersBox.querySelectorAll("[data-toggle]").forEach((b) => {
      const id = b.dataset.toggle;
      const makingActive = b.dataset.active === "1";
      b.onclick = async () => {
        if (!makingActive) {
          const ok = await confirmBox("الحساب هيتوقف ومش هيقدر يدخل النظام لحد ما تشغّله تاني.", {
            title: "إيقاف مستخدم", okText: "إيقاف", danger: true
          });
          if (!ok) return;
        }
        try {
          await updateDoc(doc(db, COL.users, id), { active: makingActive, statusChangedAt: serverTimestamp() });
          toast(makingActive ? "الحساب اتشغّل" : "الحساب اتوقف", "ok");
        } catch (err) { toastError(err); }
      };
    });
  }

  function paintInvites() {
    el.querySelector("#i-count").textContent = invites.length;
    if (!invites.length) {
      invitesBox.innerHTML = emptyState("مفيش دعوات مفتوحة", "أي حد تضيفه هنا هيظهر في القايمة دي لحد أول دخول.");
      return;
    }
    invitesBox.innerHTML = `
      <div class="table-wrap"><table class="itable">
        <thead><tr><th>البريد</th><th>الاسم</th><th style="width:170px">الصلاحية</th>
          <th style="width:150px">تاريخ الإضافة</th><th style="width:110px"></th></tr></thead>
        <tbody>
          ${invites.map((v, i) => `<tr class="${i % 2 ? "alt" : ""}">
            <td class="code">${esc(v.email || v.id)}</td>
            <td>${esc(v.name || "—")}</td>
            <td>${rolePill(v.role)}</td>
            <td class="muted" style="font-size:11px">${v.invitedAt ? fmtDateTime(v.invitedAt) : "—"}</td>
            <td><button class="mini" data-cancel-invite="${v.id}">إلغاء</button></td>
          </tr>`).join("")}
        </tbody>
      </table></div>`;
    invitesBox.querySelectorAll("[data-cancel-invite]").forEach((b) => {
      b.onclick = async () => {
        const ok = await confirmBox("الدعوة هتتشال، والبريد ده مش هيقدر يدخل.", {
          title: "إلغاء الدعوة", okText: "إلغاء الدعوة", danger: true
        });
        if (!ok) return;
        try {
          await deleteDoc(doc(db, COL.invites, b.dataset.cancelInvite));
          toast("الدعوة اتلغت", "ok");
        } catch (err) { toastError(err); }
      };
    });
  }

  el.querySelector("#add-user").onclick = () => {
    const m = openModal({
      title: "إضافة مستخدم",
      body: `
        <div class="field" style="margin-bottom:9px"><label class="lbl">بريد الموظف (Gmail) <i>*</i></label>
          <input class="input" id="nu-email" placeholder="name@gmail.com" dir="ltr"></div>
        <div class="field" style="margin-bottom:9px"><label class="lbl">الاسم</label>
          <input class="input" id="nu-name" placeholder="اسم الموظف"></div>
        <div class="field"><label class="lbl">الصلاحية</label>
          <div class="role-pick">
            ${ROLES.filter((r) => r.key !== "user").map((r, i) => `
              <label class="role-opt">
                <input type="radio" name="nu-role" value="${r.key}" ${i === 0 ? "checked" : ""}>
                <span class="role-in"><b>${esc(r.label)}</b><small>${esc(r.desc)}</small></span>
              </label>`).join("")}
          </div></div>
        <p style="font-size:11.5px;color:var(--ink-3);line-height:1.9;margin-top:10px">
          الموظف بيدخل بحساب Google بنفس البريد ده. أول ما يدخل بيتفتح له حساب بالصلاحية اللي اخترتها.
        </p>`,
      footer: `<button class="btn" data-close>إلغاء</button>
               <button class="btn primary" id="nu-save">إضافة</button>`
    });
    m.foot.querySelector("#nu-save").onclick = async () => {
      const email = m.body.querySelector("#nu-email").value.trim().toLowerCase();
      const name = m.body.querySelector("#nu-name").value.trim();
      const roleEl = m.body.querySelector('input[name="nu-role"]:checked');
      const role = roleEl ? roleEl.value : "cashier";
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return toast("اكتب بريد صحيح.", "err");
      const btn = m.foot.querySelector("#nu-save");
      btn.disabled = true;
      try {
        await setDoc(doc(db, COL.invites, email), {
          email, name, role, active: true,
          invitedAt: serverTimestamp(),
          invitedBy: ctx.profile.id || ctx.profile.uid || "",
          invitedByName: ctx.profile.name || ""
        });
        toast("تمت إضافة المستخدم — أول ما يدخل بحساب Google هيشتغل", "ok");
        m.close();
      } catch (err) {
        toastError(err);
        btn.disabled = false;
      }
    };
  };

  if (!admin) {
    usersBox.innerHTML = emptyState("الصفحة دي للمدير بس", "كلّم مدير النظام لو محتاج تضيف حد أو تغيّر صلاحية.");
    invitesBox.innerHTML = "";
    el.querySelector("#add-user").style.display = "none";
    return () => unsubs.forEach((u) => u());
  }

  unsubs.push(onSnapshot(query(collection(db, COL.users), orderBy("name")), (snap) => {
    users = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    paintUsers();
  }, (err) => {
    usersBox.innerHTML = emptyState("مش مسموح تقرأ قائمة المستخدمين", err.message || "");
  }));

  unsubs.push(onSnapshot(query(collection(db, COL.invites), orderBy("invitedAt", "desc")), (snap) => {
    invites = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    paintInvites();
  }, () => {
    invitesBox.innerHTML = emptyState("مفيش دعوات مفتوحة", "");
  }));

  return () => unsubs.forEach((u) => u());
}
