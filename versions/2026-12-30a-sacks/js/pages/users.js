// ============================================================
// المستخدمين والصلاحيات — المدير بيضيف الموظف ببريده ويختار له دور
// من الأدوار اللي عملها. الموظف بيدخل بحساب Google بتاعه،
// وصلاحياته بتتنسخ على مستنده من الدور وقت التعيين.
// ============================================================

import {
  db, COL, collection, doc, onSnapshot, setDoc, updateDoc, deleteDoc,
  serverTimestamp, can, PERM_SECTIONS, PERM_ACTIONS, permsOf, roleTemplates
} from "../db.js?b=2026-12-30a";
import {
  esc, toast, toastError, emptyState, confirmBox, openModal, fmtDateTime, num
} from "../util.js?b=2026-12-30a";

const ADMIN_PERMS = ["users.view", "users.edit"];

export async function render(el, ctx) {
  if (!can(ctx.profile, "users", "view")) {
    el.innerHTML = `<div class="card"><div class="empty"><b>الصفحة دي مش من صلاحيتك</b>كلّم مدير النظام لو محتاج تضيف حد.</div></div>`;
    return () => {};
  }
  const canEdit = can(ctx.profile, "users", "edit") || can(ctx.profile, "users", "add");
  const unsubs = [];
  const store = { users: [], invites: [], roles: [] };
  const meId = ctx.profile.id || ctx.profile.uid || ctx.uid;

  el.innerHTML = `
    <div class="page-head">
      <div>
        <div class="crumbs"><span>الإدارة</span><span>/</span><b>المستخدمين</b></div>
        <h1>المستخدمين والصلاحيات <span class="sub">كل موظف بحسابه ودوره</span></h1>
      </div>
      <div class="head-actions">
        <button class="btn" id="go-roles">الأدوار</button>
        ${canEdit ? '<button class="btn primary" id="add-user">إضافة مستخدم</button>' : ""}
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
      <div class="card-head"><div class="card-title">إزاي بيشتغل</div></div>
      <div class="card-body" style="font-size:12.5px;line-height:2;color:var(--ink-2)">
        تضيف الموظف ببريده مرة واحدة وتختار له دور، ويدخل بحساب Google بتاعه — مش محتاج كلمة سر منك.
        الصلاحيات بتيجي من الدور، وأي تعديل في الدور بيتحدّث على الموظفين اللي عليه.
        لو حد خرج من الشغل، أوقف حسابه وهيبطل يدخل على طول.
      </div>
    </div>`;

  const usersBox = el.querySelector("#users-box");
  const invitesBox = el.querySelector("#invites-box");
  const goRoles = el.querySelector("#go-roles");
  if (goRoles) goRoles.onclick = () => ctx.navigate("roles");

  function roleById(id) { return store.roles.find((r) => r.id === id); }
  function roleNameOf(u) {
    const r = roleById(u.roleId);
    return r ? r.name : (u.roleName || u.role || "—");
  }
  function permSummary(perms) {
    const p = perms || {};
    const open = PERM_SECTIONS.filter((s) => p[s.key + ".view"] === true).map((s) => s.label);
    return open.length ? open.join(" · ") : "مفيش أي قسم";
  }

  function someoneStillManages(userId, newPerms) {
    const managers = store.users.filter((u) => {
      if (u.active === false) return false;
      const p = u.id === userId ? newPerms : (u.perms || permsOf(u));
      return ADMIN_PERMS.every((k) => p[k] === true);
    });
    const selfInList = store.users.some((u) => u.id === meId);
    return managers.length > 0 || !selfInList;
  }

  const initialsOf = (name) => {
    const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return "؟";
    const a = parts[0][0] || "";
    const b = parts.length > 1 ? parts[1][0] : "";
    return (a + b).toUpperCase();
  };

  function paintUsers() {
    el.querySelector("#u-count").textContent = store.users.length;
    if (!store.users.length) {
      usersBox.innerHTML = emptyState("مفيش مستخدمين لسه", "اضغط «إضافة مستخدم» واكتب بريد الموظف.");
      return;
    }
    usersBox.innerHTML = `
      <div class="table-wrap"><table class="itable">
        <thead><tr>
          <th>المستخدم</th><th style="width:180px">الدور</th><th>بيشوف</th>
          <th style="width:100px">الحالة</th><th style="width:130px">آخر دخول</th><th style="width:120px"></th>
        </tr></thead>
        <tbody>
          ${store.users.map((u, i) => {
            const isMe = u.id === meId;
            const p = u.perms || permsOf(u);
            return `<tr class="${i % 2 ? "alt" : ""}" style="${u.active === false ? "opacity:.6" : ""}">
              <td class="u-user">
                <span class="u-av">${esc(initialsOf(u.name))}</span>
                <span class="u-txt">
                  <b>${esc(u.name || "—")}${isMe ? ' <small class="code">(أنت)</small>' : ""}</b>
                  <small>${esc(u.email || "—")}</small>
                </span>
              </td>
              <td>
                ${canEdit && !isMe ? `<select class="input" data-role="${u.id}">
                  ${store.roles.map((r) => `<option value="${r.id}" ${u.roleId === r.id ? "selected" : ""}>${esc(r.name)}</option>`).join("")}
                  ${u.roleId ? "" : `<option value="" selected>${esc(roleNameOf(u))}</option>`}
                </select>` : `<span class="pill mute">${esc(roleNameOf(u))}</span>`}
              </td>
              <td class="muted" style="font-size:11px">${esc(permSummary(p))}</td>
              <td>${u.active === false ? '<span class="pill bad">موقوف</span>' : '<span class="pill ok">نشط</span>'}</td>
              <td class="muted" style="font-size:11px">${u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : "—"}</td>
              <td>${isMe
                ? '<span class="muted" style="font-size:11px">حسابك</span>'
                : canEdit ? `<button class="u-btn${u.active === false ? " on" : ""}" data-toggle="${u.id}" data-active="${u.active === false ? "1" : "0"}">
                  ${u.active === false
                    ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M20 6 9 17l-5-5"/></svg> تشغيل'
                    : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg> إيقاف'}
                </button>` : "—"}</td>
            </tr>`;
          }).join("")}
        </tbody>
      </table></div>`;

    usersBox.querySelectorAll("[data-role]").forEach((sel) => {
      sel.onchange = async () => {
        const u = store.users.find((x) => x.id === sel.dataset.role);
        const role = roleById(sel.value);
        if (!u || !role) return;
        const newPerms = { ...(role.perms || {}) };
        if (!someoneStillManages(u.id, newPerms)) {
          sel.value = u.roleId || "";
          return openModal({
            title: "التغيير ده هيقفل عليك إدارة المستخدمين",
            body: `<p style="font-size:13px;line-height:1.9">لو الموظف ده بقى على دور «${esc(role.name)}»، مفيش أي مستخدم نشط هيقدر يفتح صفحة المستخدمين أو يعدّل الأدوار.</p>
                   <p style="font-size:12.5px;line-height:1.9;color:var(--ink-2)">خلّي حد على الأقل (يفضل حسابك) على دور فيه <b>يشوف</b> و<b>يعدل</b> على «المستخدمين والأدوار».</p>`,
            footer: `<button class="btn primary" data-close>تمام</button>`
          });
        }
        try {
          await updateDoc(doc(db, COL.users, u.id), {
            roleId: role.id, roleName: role.name, perms: newPerms,
            role: newPerms["users.edit"] ? "admin" : "user",
            roleChangedAt: serverTimestamp()
          });
          toast(`${u.name || "الموظف"} بقى «${role.name}»`, "ok");
        } catch (err) { toastError(err); }
      };
    });

    usersBox.querySelectorAll("[data-toggle]").forEach((b) => {
      const id = b.dataset.toggle;
      const makingActive = b.dataset.active === "1";
      b.onclick = async () => {
        if (!makingActive) {
          if (!someoneStillManages(id, {})) {
            return openModal({
              title: "مش هينفع توقف الحساب ده",
              body: `<p style="font-size:13px;line-height:1.9">ده آخر مستخدم نشط يقدر يدير المستخدمين — لو وقفته مش هتقدر ترجّع أي صلاحية.</p>`,
              footer: `<button class="btn primary" data-close>تمام</button>`
            });
          }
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
    el.querySelector("#i-count").textContent = store.invites.length;
    if (!store.invites.length) {
      invitesBox.innerHTML = `<div class="empty-block">
        <div class="eb-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M4 8l8 5 8-5"/></svg></div>
        <b>مفيش دعوات مفتوحة</b>
        <p>أي حد تضيفه هنا هيظهر في القايمة دي لحد أول دخول.</p>
        ${canEdit ? `<button class="eb-link" id="eb-invite">إرسال دعوة</button>` : ""}
      </div>`;
      const eb = invitesBox.querySelector("#eb-invite");
      if (eb) eb.onclick = () => { const b = el.querySelector("#add-user"); if (b) b.click(); };
      return;
    }
    const invStatus = (v) => {
      const st = String(v.status || "").toLowerCase();
      if (st === "accepted" || v.acceptedAt) return { k: "ok", t: "مقبولة" };
      if (st === "expired" || (v.expiresAt && v.expiresAt.toDate && v.expiresAt.toDate() < new Date())) return { k: "warn", t: "منتهية" };
      if (st === "cancelled") return { k: "bad", t: "ملغية" };
      return { k: "info", t: "في الانتظار" };
    };
    invitesBox.innerHTML = `
      <div class="table-wrap"><table class="itable inv-table">
        <thead><tr><th>البريد</th><th>الاسم</th><th style="width:150px">الدور</th>
          <th style="width:120px">الحالة</th><th style="width:150px">تاريخ الدعوة</th><th style="width:110px"></th></tr></thead>
        <tbody>
          ${store.invites.map((v) => {
            const st = invStatus(v);
            return `<tr>
            <td class="inv-mail"><span class="inv-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M4 8l8 5 8-5"/></svg></span>
              <b>${esc(v.email || v.id)}</b></td>
            <td class="muted">${esc(v.name || "—")}</td>
            <td><span class="pill mute">${esc(v.roleName || "—")}</span></td>
            <td><span class="spill ${st.k}"><i></i>${st.t}</span></td>
            <td class="muted" style="font-size:11.5px">${v.invitedAt ? fmtDateTime(v.invitedAt) : "—"}</td>
            <td>${canEdit ? `<button class="u-btn" data-cancel-invite="${v.id}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg> إلغاء</button>` : "—"}</td>
          </tr>`; }).join("")}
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

  const addBtn = el.querySelector("#add-user");
  if (addBtn) addBtn.onclick = () => {
    if (!store.roles.length) return toast("اعمل دور الأول من صفحة الأدوار.", "err");
    const m = openModal({
      title: "إضافة مستخدم",
      body: `
        <div class="field" style="margin-bottom:9px"><label class="lbl">بريد الموظف (Gmail) <i>*</i></label>
          <input class="input" id="nu-email" placeholder="name@gmail.com" dir="ltr"></div>
        <div class="field" style="margin-bottom:9px"><label class="lbl">الاسم</label>
          <input class="input" id="nu-name" placeholder="اسم الموظف"></div>
        <div class="field"><label class="lbl">الدور</label>
          <div class="role-pick">
            ${store.roles.map((r, i) => `
              <label class="role-opt">
                <input type="radio" name="nu-role" value="${r.id}" ${i === 0 ? "checked" : ""}>
                <span class="role-in"><b>${esc(r.name)}</b><small>${esc(permSummary(r.perms))}</small></span>
              </label>`).join("")}
          </div></div>
        <p style="font-size:11.5px;color:var(--ink-3);line-height:1.9;margin-top:10px">
          الموظف بيدخل بحساب Google بنفس البريد ده. أول ما يدخل بيتفتح له حساب بصلاحيات الدور اللي اخترته.
        </p>`,
      footer: `<button class="btn" data-close>إلغاء</button>
               <button class="btn primary" id="nu-save">إضافة</button>`
    });
    m.foot.querySelector("#nu-save").onclick = async () => {
      const email = m.body.querySelector("#nu-email").value.trim().toLowerCase();
      const name = m.body.querySelector("#nu-name").value.trim();
      const picked = m.body.querySelector('input[name="nu-role"]:checked');
      const role = roleById(picked ? picked.value : "");
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return toast("اكتب بريد صحيح.", "err");
      if (!role) return toast("اختر الدور.", "err");
      const btn = m.foot.querySelector("#nu-save");
      btn.disabled = true;
      try {
        await setDoc(doc(db, COL.invites, email), {
          email, name,
          roleId: role.id, roleName: role.name, perms: { ...(role.perms || {}) },
          active: true,
          invitedAt: serverTimestamp(),
          invitedBy: meId || "",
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

  unsubs.push(onSnapshot(collection(db, COL.users), (snap) => {
    store.users = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), "ar"));
    paintUsers();
  }, (err) => {
    usersBox.innerHTML = emptyState("مش مسموح تقرأ قائمة المستخدمين", err.message || "");
  }));

  unsubs.push(onSnapshot(collection(db, COL.invites), (snap) => {
    store.invites = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    paintInvites();
  }, () => { invitesBox.innerHTML = emptyState("مفيش دعوات مفتوحة", ""); }));

  unsubs.push(onSnapshot(collection(db, COL.roles), (snap) => {
    store.roles = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    paintUsers();
  }, () => {}));

  return () => unsubs.forEach((u) => u());
}
