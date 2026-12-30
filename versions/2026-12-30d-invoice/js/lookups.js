// ============================================================
// قراءة القوائم اللي بتتكرر في أكتر من صفحة (مخازن، موردين، عملاء).
// ============================================================

import { db, COL, collection, getDocs, query, orderBy } from "./db.js?b=2026-12-30d";

export async function loadWarehouses() {
  const snap = await getDocs(query(collection(db, COL.warehouses), orderBy("name")));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function loadPartners(kind) {
  const snap = await getDocs(query(collection(db, COL[kind]), orderBy("name")));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function loadItems() {
  const snap = await getDocs(query(collection(db, COL.items), orderBy("name")));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// خيارات <select> جاهزة
export function options(list, selectedId = "", placeholder = "— اختر —") {
  const opts = list.map(
    (x) => `<option value="${x.id}" ${x.id === selectedId ? "selected" : ""}>${x.name}</option>`
  );
  return `<option value="">${placeholder}</option>` + opts.join("");
}
