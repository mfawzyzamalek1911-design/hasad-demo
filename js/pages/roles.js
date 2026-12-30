// ============================================================
// الأدوار — المدير بيعمل أدوار بأسماء من عنده ويحدد لكل دور
// الأقسام اللي يشوفها و/أو يضيفها ويعدّلها ويحذفها.
// الصلاحيات بتتنسخ على مستند كل مستخدم، فالقواعد بتتحقق منها
// على مستند المستخدم نفسه (مش على اسم الدور).
// ============================================================

import {
  db, COL, collection, doc, onSnapshot, setDoc, updateDoc, deleteDoc,
  serverTimestamp, PERM_SECTIONS, PERM_ACTIONS, permsAll, roleTemplates,
  ensureDefaultRoles, can, isAdmin
} from "../db.js?b=2026-12-30b";
import { esc, toast, toastError, emptyState, confirmBox, openModal, num } from "../util.js?b=2026-12-30b";

const ADMIN_PERMS = ["users.view", "users.edit"];

export async function render(el, ctx) {
  if (!can(ctx.profile, "users", "view")) {
    el.innerHTML = `<div class="card"><div class="empty"><b>الصفحة دي مش من صلاحيتك</b>كلّم مدير النظام لو محتاج تدير الأدوار.</div></div>`;
    return () => {};
  }
  const canEdit = can(ctx.profile, "users", "edit") || can(ctx.profile, "users", "add");
  const unsubs = [];
  const store = { roles: [], users: [] };

  el.innerHTML = `
    <div class="page-head">
      <div>
        <div class="crumbs"><span>الإدارة</span><span>/</span><b>الأدوار</b></div>
        <h1>الأدوار والصلاحيات <span class="sub">كل دور بيحدد اللي صاحبه يشوفه ويعمله</span></h1>
      </div>
      <div class="head-actions">
        <button class="btn" id="seed-roles">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/></svg>
          القوالب الجاهزة</button>
        ${canEdit ? `<button class="btn primary" id="add-role">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
          إضافة دور</button>` : ""}
      </div>
    </div>
    <div class="card">
      <div class="card-head"><div class="card-title">الأدوار <span class="count" id="r-count">0</span></div></div>
      <div id="roles-box"><div class="empty">جاري التحميل…</div></div>
    </div>
    <div class="card">
      <div class="card-head"><div class="card-title">الأقسام والصلاحيات</div></div>
      <div class="card-body" style="font-size:12px;color:var(--ink-2);line-height:1.9">
        ${PERM_SECTIONS.map((s) => `<b>${esc(s.label)}</b>`).join(" · ")}
        <div style="margin-top:6px;color:var(--ink-3);font-size:11.5px">
          لكل قسم أربع صلاحيات: يشوف، يضيف، يعدل، يحذف. القائمة الجانبية والصفحات وقراءة/كتابة قاعدة البيانات كلهم بيتحكموا بالصلاحيات دي.
        </div>
      </div>
    </div>`;

  const box = el.querySelector("#roles-box");

  function usersOfRole(roleId) {
    return store.users.filter((u) => u.roleId === roleId);
  }

  function permCount(perms) {
    return Object.keys(perms || {}).filter((k) => perms[k] === true).length;
  }

  // هل بعد التعديل فيه حد نشط لسه يقدر يدير المستخدمين؟
  function someoneStillManages(editingRoleId, newPerms) {
    const meId = ctx.profile.id || ctx.profile.uid || ctx.uid;
    const managers = store.users.filter((u) => {
      if (u.active === false) return false;
      const p = u.roleId === editingRoleId ? newPerms : (u.perms || {});
      return ADMIN_PERMS.every((k) => p[k] === true);
    });
    // المدير الحالي مش في قايمة المستخدمين (زي المالك) → لسه موجود مهما اتغير الدور
    const selfInList = store.users.some((u) => u.id === meId);
    return managers.length > 0 || !selfInList;
  }

  function paint() {
    el.querySelector("#r-count").textContent = store.roles.length;
    if (!store.roles.length) {
      box.innerHTML = emptyState("مفيش أدوار لسه", "اضغط «القوالب الجاهزة» وتطلع لك أدوار مدير وكاشير وأمين مخزن تقدر تعدّلها.");
      return;
    }
    box.innerHTML = `
      <div class="table-wrap"><table class="itable role-table">
        <thead><tr><th>الدور</th><th style="width:150px">الصلاحيات المفتوحة</th>
          <th style="width:120px">المستخدمين</th><th style="width:250px">إجراءات</th></tr></thead>
        <tbody>
          ${store.roles.map((r) => {
            const n = permCount(r.perms);
            const total = PERM_SECTIONS.length * PERM_ACTIONS.length;
            const count = usersOfRole(r.id).length;
            return `<tr>
              <td><div class="role-cell">
                <span class="role-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><path d="M12 3l7 3v6c0 4.2-2.9 7.4-7 9-4.1-1.6-7-4.8-7-9V6l7-3z"/></svg></span>
                <span class="role-txt"><b>${esc(r.name || "—")}${r.builtin ? ' <span class="pill mute">قالب</span>' : ""}</b>
                  <small>${esc(r.desc || "—")}</small></span>
              </div></td>
              <td class="role-num"><b>${num(n)}</b><small>من ${num(total)}</small></td>
              <td class="role-num"><b>${num(count)}</b><small>${count === 1 ? "مستخدم" : "مستخدمين"}</small></td>
              <td><div class="role-acts">
                ${canEdit ? `<button class="u-btn" data-edit="${r.id}">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4l10-10-4-4L4 16v4z"/></svg> تعديل</button>
                  <button class="u-btn" data-copy="${r.id}">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/></svg> نسخ</button>
                  <button class="u-btn danger" data-del="${r.id}">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/></svg> حذف</button>` : "—"}
              </div></td>
            </tr>`;
          }).join("")}
        </tbody>
      </table></div>`;

    box.querySelectorAll("[data-edit]").forEach((b) => {
      b.onclick = () => roleDialog(store.roles.find((r) => r.id === b.dataset.edit));
    });
    box.querySelectorAll("[data-copy]").forEach((b) => {
      const r = store.roles.find((x) => x.id === b.dataset.copy);
      b.onclick = () => roleDialog(null, { name: r.name + " (نسخة)", desc: r.desc || "", perms: { ...(r.perms || {}) } });
    });
    box.querySelectorAll("[data-del]").forEach((b) => {
      const r = store.roles.find((x) => x.id === b.dataset.del);
      b.onclick = async () => {
        const assigned = usersOfRole(r.id).length;
        if (assigned) {
          return toast(`الدور ده مستخدم عند ${num(assigned)} موظف — غيّر دورهم الأول.`, "err");
        }
        const ok = await confirmBox(`الدور «${r.name}» هيتشال نهائي. مفيش حد مستخدم بيه دلوقتي.`, {
          title: "حذف دور", okText: "حذف", danger: true
        });
        if (!ok) return;
        try {
          await deleteDoc(doc(db, COL.roles, r.id));
          toast("الدور اتحذف", "ok");
        } catch (err) { toastError(err); }
      };
    });
  }

  // ---------- نافذة الدور والصلاحيات ----------
  function roleDialog(role, preset = null) {
    const isNew = !role;
    const base = role || preset || { name: "", desc: "", perms: {} };
    const perms = { ...(base.perms || {}) };
    const m = openModal({
      title: isNew ? "إضافة دور جديد" : "تعديل دور — " + (role.name || ""),
      wide: true,
      body: `
        <div class="fields" style="margin-bottom:10px">
          <div class="field"><label class="lbl">اسم الدور <i>*</i></label>
            <input class="input" id="rd-name" value="${esc(base.name || "")}" placeholder="نائب مدير"></div>
          <div class="field"><label class="lbl">وصف قصير</label>
            <input class="input" id="rd-desc" value="${esc(base.desc || "")}" placeholder="شوف الفواتير والتقارير بس"></div>
        </div>
        <div class="perm-cards">
          ${PERM_SECTIONS.map((s) => `<div class="perm-card">
            <div class="perm-head"><b>${esc(s.label)}</b>
              <button class="perm-all" data-all="${s.key}">الكل</button></div>
            <div class="perm-chips">
              ${PERM_ACTIONS.map((a) => `<label class="pchip p-${a.key}">
                <input type="checkbox" data-perm="${s.key}.${a.key}" ${perms[s.key + "." + a.key] ? "checked" : ""}>
                <span>${esc(a.label)}</span></label>`).join("")}
            </div>
          </div>`).join("")}
        </div>
        <p style="font-size:11.5px;color:var(--ink-3);line-height:1.9;margin-top:9px">
          لازم يفضل على الأقل مستخدم نشط واحد يقدر يدير المستخدمين، وإلا مش هتقدر تعدّل الأدوار أو تضيف موظفين تاني.
        </p>`,
      footer: `<button class="btn" data-close>إلغاء</button>
               <button class="btn primary" id="rd-save">${isNew ? "إضافة الدور" : "حفظ التعديل"}</button>`
    });

    m.body.querySelectorAll("[data-perm]").forEach((c) => {
      c.onchange = () => { perms[c.dataset.perm] = c.checked; };
    });
    m.body.querySelectorAll("[data-all]").forEach((b) => {
      b.onclick = () => {
        const sec = b.dataset.all;
        const boxes = [...m.body.querySelectorAll(`[data-perm^="${sec}."]`)];
        const allOn = boxes.every((x) => x.checked);
        boxes.forEach((x) => { x.checked = !allOn; perms[x.dataset.perm] = !allOn; });
      };
    });

    m.foot.querySelector("#rd-save").onclick = async () => {
      const name = m.body.querySelector("#rd-name").value.trim();
      const desc = m.body.querySelector("#rd-desc").value.trim();
      if (!name) return toast("اكتب اسم الدور.", "err");
      // حماية من قفل النظام: لازم يفضل حد يقدر يدير المستخدمين
      const roleId = role ? role.id : "new-role-" + Date.now();
      if (!someoneStillManages(roleId, perms)) {
        return openModal({
          title: "التغيير ده هيقفل عليك إدارة المستخدمين",
          body: `<p style="font-size:13px;line-height:1.9">لو حفظت كده، مفيش أي مستخدم نشط هيقدر يفتح صفحة المستخدمين أو يعدّل الأدوار — يعني مش هتقدر ترجّع الصلاحية لنفسك بعد كده.</p>
                 <p style="font-size:12.5px;line-height:1.9;color:var(--ink-2)">سبّب لمستخدم واحد على الأقل (يفضل حسابك) صلاحية <b>يشوف</b> و<b>يعدل</b> على «المستخدمين والأدوار»، وبعدها احفظ.</p>`,
          footer: `<button class="btn primary" data-close>تمام</button>`
        });
      }
      const btn = m.foot.querySelector("#rd-save");
      btn.disabled = true;
      try {
        if (isNew) {
          await setDoc(doc(collection(db, COL.roles)), {
            name, desc, perms, builtin: false, active: true,
            createdAt: serverTimestamp(),
            createdByName: ctx.profile.name || ""
          });
          toast("الدور اتضاف", "ok");
        } else {
          await updateDoc(doc(db, COL.roles, role.id), {
            name, desc, perms, updatedAt: serverTimestamp()
          });
          // بنحدّث صلاحيات الموظفين اللي على الدور ده على طول
          const assigned = store.users.filter((u) => u.roleId === role.id);
          for (const u of assigned) {
            await updateDoc(doc(db, COL.users, u.id), { roleName: name, perms });
          }
          toast(`الدور اتعدّل${assigned.length ? " وصلاحيات " + num(assigned.length) + " موظف اتحدثت" : ""}`, "ok");
        }
        m.close();
      } catch (err) {
        toastError(err);
        btn.disabled = false;
      }
    };
  }

  el.querySelector("#seed-roles").onclick = async () => {
    const t = roleTemplates();
    const have = store.roles.map((r) => r.name);
    const missing = t.filter((x) => !have.includes(x.name));
    if (!missing.length) return toast("القوالب الجاهزة موجودة بالفعل.", "ok");
    try {
      for (const x of missing) {
        await setDoc(doc(collection(db, COL.roles)), {
          name: x.name, desc: x.desc, perms: x.perms, builtin: true, active: true,
          createdAt: serverTimestamp()
        });
      }
      toast("القوالب الجاهزة اتضافت", "ok");
    } catch (err) { toastError(err); }
  };
  const addBtn = el.querySelector("#add-role");
  if (addBtn) addBtn.onclick = () => roleDialog(null, { name: "", desc: "", perms: {} });

  unsubs.push(onSnapshot(collection(db, COL.roles), (snap) => {
    store.roles = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (a.builtin === b.builtin ? String(a.name).localeCompare(String(b.name), "ar") : a.builtin ? -1 : 1));
    paint();
  }, (err) => {
    box.innerHTML = emptyState("مش مسموح تقرأ الأدوار", err.message || "");
  }));

  unsubs.push(onSnapshot(collection(db, COL.users), (snap) => {
    store.users = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    paint();
  }, () => {}));

  // أول مرة: بنعمل القوالب الجاهزة لو مفيش أدوار
  ensureDefaultRoles(ctx.profile);

  return () => unsubs.forEach((u) => u());
}
