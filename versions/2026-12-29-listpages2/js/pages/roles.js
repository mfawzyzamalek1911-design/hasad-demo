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
} from "../db.js";
import { esc, toast, toastError, emptyState, confirmBox, openModal, num } from "../util.js";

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
        <button class="btn" id="seed-roles">القوالب الجاهزة</button>
        ${canEdit ? '<button class="btn primary" id="add-role">إضافة دور</button>' : ""}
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
      <div class="table-wrap"><table class="itable">
        <thead><tr><th>الدور</th><th>الوصف</th><th style="width:140px">الصلاحيات المفتوحة</th>
          <th style="width:120px">المستخدمين</th><th style="width:200px">إجراءات</th></tr></thead>
        <tbody>
          ${store.roles.map((r, i) => {
            const n = permCount(r.perms);
            const total = PERM_SECTIONS.length * PERM_ACTIONS.length;
            const count = usersOfRole(r.id).length;
            return `<tr class="${i % 2 ? "alt" : ""}">
              <td class="item-name">${esc(r.name || "—")}${r.builtin ? ' <span class="pill mute">قالب</span>' : ""}</td>
              <td class="muted" style="font-size:12px">${esc(r.desc || "—")}</td>
              <td class="num">${num(n)} من ${num(total)}</td>
              <td class="num">${num(count)}</td>
              <td style="white-space:nowrap">
                ${canEdit ? `<button class="mini" data-edit="${r.id}">تعديل</button>
                <button class="mini" data-copy="${r.id}">نسخ</button>
                <button class="mini" data-del="${r.id}">حذف</button>` : "—"}
              </td>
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
        <div class="table-wrap"><table class="itable perm-matrix">
          <thead><tr>
            <th>القسم</th>
            ${PERM_ACTIONS.map((a) => `<th style="width:86px">${esc(a.label)}</th>`).join("")}
            <th style="width:86px">الكل</th>
          </tr></thead>
          <tbody>
            ${PERM_SECTIONS.map((s) => `<tr data-sec="${s.key}">
              <td class="item-name">${esc(s.label)}</td>
              ${PERM_ACTIONS.map((a) => `<td class="num">
                <input type="checkbox" data-perm="${s.key}.${a.key}" ${perms[s.key + "." + a.key] ? "checked" : ""}>
              </td>`).join("")}
              <td class="num"><button class="mini" data-all="${s.key}">الكل</button></td>
            </tr>`).join("")}
          </tbody>
        </table></div>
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
