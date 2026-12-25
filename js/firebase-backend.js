// ============================================================
// الاتصال بـ Firebase (وضع live)
// ============================================================

import { firebaseConfig, useEmulator, emulatorHost, emulatorFirestorePort, emulatorAuthPort } from "./config.js";

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import {
  getAuth, connectAuthEmulator, signInWithEmailAndPassword, signOut,
  onAuthStateChanged, setPersistence, browserLocalPersistence,
  createUserWithEmailAndPassword
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import {
  getFirestore, connectFirestoreEmulator, collection, doc, getDoc, getDocs,
  setDoc, updateDoc, deleteDoc, query, where, orderBy, limit, onSnapshot,
  serverTimestamp, runTransaction, writeBatch, Timestamp
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

if (useEmulator) {
  connectAuthEmulator(auth, `http://${emulatorHost}:${emulatorAuthPort}`, { disableWarnings: true });
  connectFirestoreEmulator(db, emulatorHost, emulatorFirestorePort);
}

export {
  collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, query,
  where, orderBy, limit, onSnapshot, serverTimestamp, runTransaction,
  writeBatch, Timestamp, signInWithEmailAndPassword, signOut,
  onAuthStateChanged, setPersistence, browserLocalPersistence,
  createUserWithEmailAndPassword
};
