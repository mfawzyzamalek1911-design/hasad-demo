// ============================================================
// مفتاح التشغيل: بيختار بين النسخة التجريبية (محلية) والنسخة الحقيقية (Firebase)
// بناءً على mode في js/config.js — مفيش أي حاجة تانية بتتغير.
// ============================================================

import { mode } from "./config.js";

const impl = mode === "trial" ? await import("./localdb.js") : await import("./firebase-backend.js");

export const app = impl.app;
export const auth = impl.auth;
export const db = impl.db;
export const collection = impl.collection;
export const doc = impl.doc;
export const getDoc = impl.getDoc;
export const getDocs = impl.getDocs;
export const setDoc = impl.setDoc;
export const updateDoc = impl.updateDoc;
export const deleteDoc = impl.deleteDoc;
export const query = impl.query;
export const where = impl.where;
export const orderBy = impl.orderBy;
export const limit = impl.limit;
export const onSnapshot = impl.onSnapshot;
export const serverTimestamp = impl.serverTimestamp;
export const runTransaction = impl.runTransaction;
export const writeBatch = impl.writeBatch;
export const Timestamp = impl.Timestamp;
export const signInWithEmailAndPassword = impl.signInWithEmailAndPassword;
export const signOut = impl.signOut;
export const onAuthStateChanged = impl.onAuthStateChanged;
export const setPersistence = impl.setPersistence;
export const browserLocalPersistence = impl.browserLocalPersistence;
export const createUserWithEmailAndPassword = impl.createUserWithEmailAndPassword;
