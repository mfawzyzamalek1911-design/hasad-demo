import { db, collection, doc, query, orderBy, onSnapshot } from "./localdb.js";

/**
 * مخزن بيانات حي (Reactive Cache) متصل مباشرة بلقطات Firestore.
 * يبدأ فارغًا تمامًا ولا يحتوي على أي بيانات تجريبية.
 */
export const state = {
  user: null,
  profile: null,
  ready: false,
  warehouses: [],
  suppliers: [],
  customers: [],
  items: [],
  warehouseStock: [],
  sackSerials: [],
  purchaseReceipts: [],
  salesInvoices: [],
  stockMovements: [],
  payments: [],
  cashMovements: [],
  users: [],
  cashBox: { balancePiastres: 0, totalInPiastres: 0, totalOutPiastres: 0 },
  storeInfo: { name: "حصاد", phone: "", address: "", notes: "" },
  counters: { salesInvoiceSeq: 0, purchaseReceiptSeq: 0, salesPrefix: "INV-", purchasePrefix: "PUR-" }
};

let unsubscribers = [];
const listeners = new Set();

export function onStoreChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function notify(slice) {
  listeners.forEach((fn) => {
    try {
      fn(slice);
    } catch (e) {
      console.error("Store listener error:", e);
    }
  });
}

function subscribeCollection(name, key, orderField = "createdAt", direction = "desc") {
  const q = orderField
    ? query(collection(db, name), orderBy(orderField, direction))
    : collection(db, name);
  return onSnapshot(
    q,
    (snap) => {
      state[key] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      notify(key);
    },
    (err) => {
      console.error(`Snapshot error [${name}]:`, err);
    }
  );
}

function subscribeDoc(colName, docId, key, fallback) {
  return onSnapshot(
    doc(db, colName, docId),
    (snap) => {
      state[key] = snap.exists() ? { ...fallback, ...snap.data() } : { ...fallback };
      notify(key);
    },
    (err) => {
      console.error(`Doc snapshot error [${colName}/${docId}]:`, err);
    }
  );
}

export function startSubscriptions(user) {
  stopSubscriptions();
  state.user = user;

  unsubscribers = [
    subscribeCollection("warehouses", "warehouses", "name", "asc"),
    subscribeCollection("suppliers", "suppliers", "name", "asc"),
    subscribeCollection("customers", "customers", "name", "asc"),
    subscribeCollection("items", "items", "name", "asc"),
    subscribeCollection("warehouseStock", "warehouseStock", null),
    subscribeCollection("sackSerials", "sackSerials", "createdAt", "desc"),
    subscribeCollection("purchaseReceipts", "purchaseReceipts", "createdAt", "desc"),
    subscribeCollection("salesInvoices", "salesInvoices", "createdAt", "desc"),
    subscribeCollection("stockMovements", "stockMovements", "createdAt", "desc"),
    subscribeCollection("payments", "payments", "createdAt", "desc"),
    subscribeCollection("cashMovements", "cashMovements", "createdAt", "desc"),
    subscribeCollection("users", "users", "createdAt", "desc"),
    subscribeDoc("meta", "cashBox", "cashBox", {
      balancePiastres: 0,
      totalInPiastres: 0,
      totalOutPiastres: 0
    }),
    subscribeDoc("meta", "store", "storeInfo", {
      name: "حصاد",
      phone: "",
      address: "",
      notes: ""
    }),
    subscribeDoc("meta", "counters", "counters", {
      salesInvoiceSeq: 0,
      purchaseReceiptSeq: 0,
      salesPrefix: "INV-",
      purchasePrefix: "PUR-"
    })
  ];

  state.ready = true;
  notify("ready");
}

export function stopSubscriptions() {
  unsubscribers.forEach((unsub) => {
    try {
      unsub();
    } catch {
      // ignore
    }
  });
  unsubscribers = [];
  state.ready = false;
  state.user = null;
  state.profile = null;
  state.warehouses = [];
  state.suppliers = [];
  state.customers = [];
  state.items = [];
  state.warehouseStock = [];
  state.sackSerials = [];
  state.purchaseReceipts = [];
  state.salesInvoices = [];
  state.stockMovements = [];
  state.payments = [];
  state.cashMovements = [];
  state.users = [];
  state.cashBox = { balancePiastres: 0, totalInPiastres: 0, totalOutPiastres: 0 };
  state.storeInfo = { name: "حصاد", phone: "", address: "", notes: "" };
  state.counters = { salesInvoiceSeq: 0, purchaseReceiptSeq: 0, salesPrefix: "INV-", purchasePrefix: "PUR-" };
}

export function getWarehouseName(id) {
  return state.warehouses.find((w) => w.id === id)?.name || "—";
}

export function getSupplierName(id) {
  return state.suppliers.find((s) => s.id === id)?.name || "—";
}

export function getCustomerName(id) {
  if (!id) return "عميل نقدي";
  return state.customers.find((c) => c.id === id)?.name || "عميل نقدي";
}

export function getItemById(id) {
  return state.items.find((i) => i.id === id) || null;
}

export function getWarehouseStockGrams(warehouseId, itemId) {
  const key = `${warehouseId}__${itemId}`;
  const rec = state.warehouseStock.find((ws) => ws.id === key);
  return rec ? Math.trunc(Number(rec.weightGrams) || 0) : 0;
}

export function isAdmin() {
  return state.profile?.role === "admin";
}

export function hasPermission(permKey) {
  if (!state.profile) return false;
  if (state.profile.role === "admin") return true;
  if (!state.profile.permissions) return true;
  return state.profile.permissions[permKey] === true;
}
