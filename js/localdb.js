// ============================================================
// قاعدة بيانات محلية للنسخة التجريبية (وضع trial)
// بنفس أسماء دوال Firestore اللي التطبيق بيستخدمها،
// والبيانات بتتخزن في متصفح الجهاز نفسه (localStorage).
// ============================================================

const KEY = "hasad-trial-db-v1";
let memory = null;
const listeners = [];

function load() {
  if (memory) return memory;
  try { memory = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch (e) { memory = {}; }
  return memory;
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(memory)); } catch (e) { console.error("مش قادر أحفظ", e); }
}
function notify() {
  listeners.slice().forEach((l) => { try { l.cb(); } catch (e) { console.error(e); } });
}
function isIso(v) { return typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v); }
function revive(data) {
  if (!data) return data;
  const out = {};
  for (const k of Object.keys(data)) {
    const v = data[k];
    if (isIso(v)) {
      const d = new Date(v);
      out[k] = { toDate: () => d, toMillis: () => d.getTime(), __ms: d.getTime(), seconds: Math.floor(d.getTime() / 1000) };
    } else out[k] = v;
  }
  return out;
}
function prepare(data) {
  const out = {};
  for (const k of Object.keys(data)) {
    const v = data[k];
    if (v && v.__serverTimestamp) out[k] = new Date().toISOString();
    else if (v && typeof v.toDate === "function") out[k] = v.toDate().toISOString();
    else if (v instanceof Date) out[k] = v.toISOString();
    else if (v === undefined) out[k] = null;
    else out[k] = v;
  }
  return out;
}
function newId() { return "id-" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36); }

// بنحوّل أي مرجع أو نص لمسار مقسّم.
// ملاحظة مهمة: Firestore بيسمح تنادي doc(collection(db,"x")) من غير ما تمرّر db،
// فبناخد المقاطع من أي مرجع في الوسايط ونتجاهل كائن db نفسه.
function buildSegments(args) {
  const out = [];
  for (const a of args) {
    if (!a) continue;
    if (typeof a === "object" && Array.isArray(a.segments)) out.push(...a.segments);
    else if (typeof a === "string") out.push(...a.split("/"));
  }
  return out.filter(Boolean);
}
export function collection(_db, ...segs) {
  const flat = buildSegments([_db, ...segs]);
  return { kind: "col", segments: flat, path: flat.join("/") };
}
export function doc(_db, ...segs) {
  const args = [_db, ...segs];
  const flat = buildSegments(args);
  const hasColRef = args.some((a) => a && typeof a === "object" && a.kind === "col");
  const hasDocRef = args.some((a) => a && typeof a === "object" && a.kind === "doc");
  // مسار مستند كامل: إما مرجع مستند جاهز، أو عدد مقاطع زوجي (مجموعة/مستند)
  if (!hasColRef && (hasDocRef || flat.length % 2 === 0)) {
    return { kind: "doc", segments: flat, path: flat.join("/"), id: flat[flat.length - 1] };
  }
  // مجموعة → معرّف جديد
  const id = newId();
  return { kind: "doc", segments: [...flat, id], path: [...flat, id].join("/"), id };
}

export function where(field, op, value) { return { type: "where", field, op, value }; }
export function orderBy(field, dir = "asc") { return { type: "orderBy", field, dir }; }
export function limit(n) { return { type: "limit", n }; }
export function query(ref, ...constraints) { return { kind: "query", ref, constraints }; }

function cmp(a, b) {
  const av = a && a.__ms !== undefined ? a.__ms : a;
  const bv = b && b.__ms !== undefined ? b.__ms : b;
  if (av === bv) return 0;
  return av < bv ? -1 : 1;
}

function runQuery(q) {
  const data = load();
  const base = q.kind === "query" ? q.ref : q;
  const prefix = base.path + "/";
  const depth = base.segments.length + 1;
  let docs = Object.keys(data)
    .filter((k) => k.startsWith(prefix) && k.split("/").length === depth)
    .map((k) => ({ id: k.split("/").pop(), data: revive(data[k]) }));
  const cs = q.kind === "query" ? q.constraints : [];
  for (const c of cs) {
    if (c.type === "where") {
      docs = docs.filter((d) => {
        const v = d.data[c.field];
        if (c.op === "==") return v === c.value;
        if (c.op === ">=") return cmp(v, c.value) >= 0;
        if (c.op === "<=") return cmp(v, c.value) <= 0;
        if (c.op === ">") return cmp(v, c.value) > 0;
        if (c.op === "<") return cmp(v, c.value) < 0;
        return true;
      });
    }
    if (c.type === "orderBy") {
      docs.sort((a, b) => {
        const r = cmp(a.data[c.field], b.data[c.field]);
        return c.dir === "desc" ? -r : r;
      });
    }
    if (c.type === "limit") docs = docs.slice(0, c.n);
  }
  return docs.map((d) => ({ id: d.id, exists: () => true, data: () => d.data }));
}

export async function getDocs(refOrQuery) {
  const docs = runQuery(refOrQuery);
  return { docs, size: docs.length, empty: docs.length === 0, forEach: (f) => docs.forEach(f) };
}
export async function getDoc(ref) {
  const data = load();
  return data[ref.path]
    ? { id: ref.id, exists: () => true, data: () => revive(data[ref.path]) }
    : { id: ref.id, exists: () => false, data: () => undefined };
}
export async function setDoc(ref, data, opts = {}) {
  const db = load();
  db[ref.path] = opts.merge ? { ...(db[ref.path] || {}), ...prepare(data) } : prepare(data);
  save(); notify();
}
export async function updateDoc(ref, data) {
  const db = load();
  if (!db[ref.path]) throw new Error("المستند مش موجود.");
  db[ref.path] = { ...db[ref.path], ...prepare(data) };
  save(); notify();
}
export async function deleteDoc(ref) {
  const db = load();
  delete db[ref.path];
  save(); notify();
}

export function onSnapshot(refOrQuery, cb, errCb) {
  const base = refOrQuery.kind === "query" ? refOrQuery.ref : refOrQuery;
  const l = {
    path: base.path,
    cb: () => {
      try {
        if (refOrQuery.kind === "query" || base.kind === "col") cb({ docs: runQuery(refOrQuery) });
        else cb({ id: base.id, exists: () => !!load()[base.path], data: () => revive(load()[base.path]) });
      } catch (e) { if (errCb) errCb(e); else console.error(e); }
    }
  };
  listeners.push(l);
  setTimeout(l.cb, 0);
  return () => { const i = listeners.indexOf(l); if (i >= 0) listeners.splice(i, 1); };
}

export function serverTimestamp() { return { __serverTimestamp: true }; }
export const Timestamp = { now: () => ({ toDate: () => new Date(), toMillis: () => Date.now() }) };

export async function runTransaction(_db, fn) {
  const data = load();
  const writes = [];
  const tx = {
    async get(ref) {
      const raw = data[ref.path];
      return raw
        ? { id: ref.id, exists: () => true, data: () => revive(raw) }
        : { id: ref.id, exists: () => false, data: () => undefined };
    },
    set(ref, d, opts = {}) { writes.push({ type: "set", ref, data: d, opts }); },
    update(ref, d) { writes.push({ type: "update", ref, data: d }); },
    delete(ref) { writes.push({ type: "delete", ref }); }
  };
  const result = await fn(tx);
  for (const w of writes) {
    if (w.type === "set") {
      data[w.ref.path] = w.opts.merge ? { ...(data[w.ref.path] || {}), ...prepare(w.data) } : prepare(w.data);
    } else if (w.type === "update") {
      data[w.ref.path] = { ...(data[w.ref.path] || {}), ...prepare(w.data) };
    } else delete data[w.ref.path];
  }
  save(); notify();
  return result;
}

export function writeBatch(_db) {
  const ops = [];
  return {
    set(ref, d, opts = {}) { ops.push({ type: "set", ref, data: d, opts }); },
    update(ref, d) { ops.push({ type: "update", ref, data: d }); },
    delete(ref) { ops.push({ type: "delete", ref }); },
    async commit() {
      const data = load();
      for (const w of ops) {
        if (w.type === "set") {
          data[w.ref.path] = w.opts.merge ? { ...(data[w.ref.path] || {}), ...prepare(w.data) } : prepare(w.data);
        } else if (w.type === "update") {
          data[w.ref.path] = { ...(data[w.ref.path] || {}), ...prepare(w.data) };
        } else delete data[w.ref.path];
      }
      save(); notify();
    }
  };
}

// ---------- المصادقة في النسخة التجريبية ----------
const trialUser = { uid: "trial-user", email: "trial@local" };
export const app = null;
export const db = { trial: true };
export const auth = { currentUser: trialUser };
export const browserLocalPersistence = "local";
export function setPersistence() { return Promise.resolve(); }
export function onAuthStateChanged(_a, cb) { setTimeout(() => cb(trialUser), 0); return () => {}; }
export function signInWithEmailAndPassword() { return Promise.reject(new Error("تسجيل الدخول مش متاح في الوضع الحالي.")); }
export function createUserWithEmailAndPassword() { return Promise.reject(new Error("تسجيل الدخول مش متاح في الوضع الحالي.")); }
export function signOut() { return Promise.resolve(); }
export function resetTrialData() { memory = {}; save(); notify(); }
