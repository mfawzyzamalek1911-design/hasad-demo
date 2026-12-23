// ============================================================
// قاعدة بيانات محلية للنسخة التجريبية
//
// النسخة دي بتشتغل من غير أي إنترنت ومن غير Firebase خالص.
// كل البيانات بتتخزن في localStorage بتاع المتصفح، وبتفضى بالكامل
// لما تدوس "إعادة ضبط البيانات". مفيش أي بيانات مبدئية.
//
// الملف ده بيقدّم نفس أسماء الدوال اللي كانت جاية من Firebase
// (collection, doc, getDoc, setDoc, onSnapshot, runTransaction ...)
// عشان باقي كود البرنامج يفضل زي ما هو بالحرف.
// ============================================================

// مفتاح جديد للنسخة الفاضية: أي بيانات محفوظة من النسخة القديمة
// (اللي كانت فيها بيانات وهمية) بتتشال تلقائيًا أول ما تفتح الصفحة،
// فالبرنامج بيبدأ فاضي عند كل الناس حتى اللي فتحوا النسخة القديمة.
const STORAGE_KEY = "hasad_demo_v2";
const LEGACY_STORAGE_KEYS = ["hasad_demo_v1"];

// ============================================================
// الطوابع الزمنية
// ============================================================
export class Timestamp {
  constructor(seconds, nanoseconds = 0) {
    this.seconds = seconds;
    this.nanoseconds = nanoseconds;
  }
  static now() {
    return Timestamp.fromMillis(Date.now());
  }
  static fromMillis(ms) {
    const seconds = Math.floor(ms / 1000);
    return new Timestamp(seconds, Math.round((ms - seconds * 1000) * 1e6));
  }
  toMillis() {
    return this.seconds * 1000 + Math.floor(this.nanoseconds / 1e6);
  }
  toDate() {
    return new Date(this.toMillis());
  }
}

const SERVER_TS = { __serverTimestamp: true };

export function serverTimestamp() {
  return SERVER_TS;
}

// ============================================================
// التخزين
// ============================================================
function emptyDb() {
  return { version: 1, collections: {} };
}

let cache = null;

function dropLegacyStorage() {
  LEGACY_STORAGE_KEYS.forEach((key) => {
    try {
      localStorage.removeItem(key);
    } catch (err) {
      console.warn(err);
    }
  });
}

function load() {
  if (cache) return cache;
  dropLegacyStorage();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.collections) {
        cache = parsed;
        return cache;
      }
    }
  } catch (err) {
    console.warn("تعذر قراءة البيانات المحفوظة، هنبدأ من جديد.", err);
  }
  cache = emptyDb();
  return cache;
}

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cache));
  } catch (err) {
    console.error("تعذر حفظ البيانات محليًا.", err);
    throw new Error("مساحة التخزين في المتصفح ممتلئة. امسح بيانات الموقع وحاول تاني.");
  }
}

function col(name) {
  const db = load();
  if (!db.collections[name]) db.collections[name] = {};
  return db.collections[name];
}

// تحويل القيم عند القراءة: الأرقام المخزنة كطوابع زمنية ترجع Timestamp
function hydrate(value) {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map(hydrate);
  if (typeof value === "object") {
    if (typeof value.__ts === "number") return Timestamp.fromMillis(value.__ts);
    const out = {};
    for (const k of Object.keys(value)) out[k] = hydrate(value[k]);
    return out;
  }
  return value;
}

// تحويل القيم عند الكتابة: Timestamp و serverTimestamp يتخزنوا كأرقام
function dehydrate(value) {
  if (value === null || value === undefined) return value;
  if (value === SERVER_TS) return { __ts: Date.now() };
  if (value instanceof Timestamp) return { __ts: value.toMillis() };
  if (Array.isArray(value)) return value.map(dehydrate);
  if (typeof value === "object") {
    if (typeof value.toMillis === "function") return { __ts: value.toMillis() };
    const out = {};
    for (const k of Object.keys(value)) out[k] = dehydrate(value[k]);
    return out;
  }
  return value;
}

function newId() {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let out = "";
  for (let i = 0; i < 20; i += 1) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

// ============================================================
// المراجع والاستعلامات (بنفس شكل Firestore)
// ============================================================
export const db = { __isLocalDb: true };

export function collection(_db, name) {
  return { __type: "collection", name };
}

export function doc(a, b, c) {
  if (a && a.__type === "collection") {
    return { __type: "doc", name: a.name, id: b || newId() };
  }
  return { __type: "doc", name: b, id: c || newId() };
}

export function query(colRef, ...constraints) {
  return { __type: "query", name: colRef.name, constraints };
}

export function where(field, op, value) {
  return { __type: "where", field, op, value };
}

export function orderBy(field, direction = "asc") {
  return { __type: "orderBy", field, direction };
}

export function limit(n) {
  return { __type: "limit", n };
}

function makeSnapshot(id, data) {
  return {
    id,
    exists() {
      return Boolean(data);
    },
    data() {
      return data ? hydrate(data) : undefined;
    }
  };
}

function docSnapshot(ref) {
  const store = col(ref.name);
  const raw = store[ref.id];
  return makeSnapshot(ref.id, raw ? JSON.parse(JSON.stringify(raw)) : null);
}

function sortValue(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "object") {
    if (typeof value.__ts === "number") return value.__ts;
    if (typeof value.toMillis === "function") return value.toMillis();
  }
  return value;
}

function compareValues(a, b) {
  const av = sortValue(a);
  const bv = sortValue(b);
  if (av === null && bv === null) return 0;
  if (av === null) return 1;
  if (bv === null) return -1;
  if (typeof av === "number" && typeof bv === "number") return av - bv;
  return String(av).localeCompare(String(bv), "ar");
}

function matchesWhere(raw, constraint) {
  const left = sortValue(raw ? raw[constraint.field] : undefined);
  const right = sortValue(constraint.value);
  switch (constraint.op) {
    case "==":
      return left === right;
    case "!=":
      return left !== right;
    case "<":
      return compareValues(left, right) < 0;
    case "<=":
      return compareValues(left, right) <= 0;
    case ">":
      return compareValues(left, right) > 0;
    case ">=":
      return compareValues(left, right) >= 0;
    case "in":
      return Array.isArray(right) && right.includes(left);
    case "array-contains":
      return Array.isArray(left) && left.includes(right);
    default:
      return true;
  }
}

function runQuery(target) {
  const name = target.name;
  const constraints = target.__type === "query" ? target.constraints : [];
  const store = col(name);
  let rows = Object.keys(store).map((id) => ({ id, raw: store[id] }));

  for (const c of constraints) {
    if (c.__type === "where") rows = rows.filter((r) => matchesWhere(r.raw, c));
  }
  const orders = constraints.filter((c) => c.__type === "orderBy");
  if (orders.length) {
    rows.sort((a, b) => {
      for (const o of orders) {
        const cmp = compareValues(a.raw[o.field], b.raw[o.field]);
        if (cmp !== 0) return o.direction === "desc" ? -cmp : cmp;
      }
      return 0;
    });
  }
  const lim = constraints.find((c) => c.__type === "limit");
  if (lim) rows = rows.slice(0, lim.n);

  return {
    docs: rows.map((r) => makeSnapshot(r.id, JSON.parse(JSON.stringify(r.raw)))),
    size: rows.length,
    empty: rows.length === 0,
    forEach(fn) {
      this.docs.forEach(fn);
    }
  };
}

export async function getDoc(ref) {
  return docSnapshot(ref);
}

export async function getDocs(target) {
  return runQuery(target);
}

// ============================================================
// الكتابة
// ============================================================
function writeDoc(ref, data) {
  const store = col(ref.name);
  store[ref.id] = dehydrate(data);
}

export async function setDoc(ref, data) {
  writeDoc(ref, data);
  save();
  notifyAll();
}

export async function addDoc(colRef, data) {
  const ref = doc(colRef, newId());
  writeDoc(ref, data);
  save();
  notifyAll();
  return ref;
}

export async function updateDoc(ref, partial) {
  const store = col(ref.name);
  const current = store[ref.id];
  if (!current) throw new Error("السجل غير موجود.");
  const next = { ...current };
  const patch = dehydrate(partial);
  for (const k of Object.keys(patch)) {
    if (patch[k] === undefined) delete next[k];
    else next[k] = patch[k];
  }
  store[ref.id] = next;
  save();
  notifyAll();
}

export async function deleteDoc(ref) {
  const store = col(ref.name);
  delete store[ref.id];
  save();
  notifyAll();
}

// ============================================================
// المعاملات (كل القراءات الأول، وبعدين كل الكتابات مرة واحدة)
// ============================================================
export async function runTransaction(_db, fn) {
  const writes = [];
  const tx = {
    get(ref) {
      return Promise.resolve(docSnapshot(ref));
    },
    set(ref, data) {
      writes.push({ type: "set", ref, data });
      return tx;
    },
    update(ref, partial) {
      writes.push({ type: "update", ref, partial });
      return tx;
    },
    delete(ref) {
      writes.push({ type: "delete", ref });
      return tx;
    }
  };

  const result = await fn(tx);

  for (const w of writes) {
    const store = col(w.ref.name);
    if (w.type === "set") {
      store[w.ref.id] = dehydrate(w.data);
    } else if (w.type === "update") {
      const current = store[w.ref.id] || {};
      const patch = dehydrate(w.partial);
      const next = { ...current };
      for (const k of Object.keys(patch)) {
        if (patch[k] === undefined) delete next[k];
        else next[k] = patch[k];
      }
      store[w.ref.id] = next;
    } else if (w.type === "delete") {
      delete store[w.ref.id];
    }
  }

  save();
  notifyAll();
  return result;
}

// ============================================================
// الاشتراك الحي (زي onSnapshot)
// ============================================================
const listeners = new Set();

export function onSnapshot(target, onNext, onError) {
  const entry = { target, onNext, onError };
  listeners.add(entry);
  // أول لقطة بتوصل فورًا زي Firestore
  setTimeout(() => {
    if (!listeners.has(entry)) return;
    try {
      if (target.__type === "doc") {
        onNext(docSnapshot(target));
      } else {
        onNext(runQuery(target));
      }
    } catch (err) {
      if (onError) onError(err);
    }
  }, 0);
  return () => listeners.delete(entry);
}

function notifyAll() {
  for (const entry of [...listeners]) {
    try {
      if (entry.target.__type === "doc") {
        entry.onNext(docSnapshot(entry.target));
      } else {
        entry.onNext(runQuery(entry.target));
      }
    } catch (err) {
      if (entry.onError) entry.onError(err);
      else console.error(err);
    }
  }
}

// ============================================================
// مستخدم ثابت للنسخة (مفيش تسجيل دخول ولا بريد حقيقي)
// ============================================================
export const DEMO_UID = "demo-owner";

export const auth = {
  currentUser: {
    uid: DEMO_UID,
    email: "",
    displayName: "مالك النشاط"
  }
};

export function onAuthStateChanged(_auth, cb) {
  const timer = setTimeout(() => cb(auth.currentUser), 0);
  return () => clearTimeout(timer);
}

export async function signOut() {
  return undefined;
}

// ============================================================
// أدوات النسخة التجريبية: تفريغ البيانات وإعادة البناء
// ============================================================
export function clearAllData() {
  cache = emptyDb();
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch (err) {
    console.warn(err);
  }
  notifyAll();
}

export function hasData() {
  const dbData = load();
  return Object.keys(dbData.collections).some((name) => Object.keys(dbData.collections[name]).length > 0);
}

export function rawDump() {
  return JSON.parse(JSON.stringify(load()));
}
