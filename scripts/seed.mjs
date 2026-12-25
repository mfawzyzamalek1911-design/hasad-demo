// ============================================================
// سكربت اختياري لإضافة بيانات تجريبية.
// بيشتغل بحسابك إنت (نفس صلاحياتك)، فمش بيكسر أي قاعدة أمان.
// الاستخدام:  npm install   ثم   npm run seed
// ============================================================

import readline from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { initializeApp } from "firebase/app";
import { getAuth, signInWithEmailAndPassword } from "firebase/auth";
import { getFirestore, collection, doc, getDoc, setDoc, serverTimestamp } from "firebase/firestore";
import { firebaseConfig } from "../js/config.js";

const rl = readline.createInterface({ input: stdin, output: stdout });

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

function kiloPrice(sackPrice, sackWeightGrams) {
  return Math.round((sackPrice * 1000) / sackWeightGrams);
}

async function main() {
  console.log("== حصاد — بيانات تجريبية ==\n");
  const email = (await rl.question("بريد حساب المدير: ")).trim();
  const pass = await rl.question("كلمة السر: ");

  console.log("جاري تسجيل الدخول…");
  const cred = await signInWithEmailAndPassword(auth, email, pass);
  const uid = cred.user.uid;

  const me = await getDoc(doc(db, "users", uid));
  if (!me.exists()) {
    console.error("الحساب ده مش مسجل في مجموعة users. راجع خطوة 3 في README.");
    process.exit(1);
  }
  console.log("تمام، داخل باسم:", me.data().name || email);

  const confirm = (await rl.question("هيتم إضافة مخزن وموردين وعميلين و3 أصناف. نكمل؟ (y/n) ")).trim();
  if (confirm.toLowerCase() !== "y") {
    console.log("تم الإلغاء.");
    process.exit(0);
  }

  const user = { uid, name: me.data().name || "" };

  // مخزن
  const wh = doc(collection(db, "warehouses"));
  await setDoc(wh, { name: "مخزن كفر الشيخ الرئيسي", note: "الدور الأرضي", createdAt: serverTimestamp(), createdBy: uid, createdByName: user.name });

  // موردين
  const sup1 = doc(collection(db, "suppliers"));
  await setDoc(sup1, { name: "شركة النيل للتقاوي والبذور", phone: "01000000001", address: "طنطا", balancePiastres: 0, createdAt: serverTimestamp(), createdBy: uid, createdByName: user.name });
  const sup2 = doc(collection(db, "suppliers"));
  await setDoc(sup2, { name: "مؤسسة الدلتا للأسمدة", phone: "01000000002", address: "المحلة", balancePiastres: 0, createdAt: serverTimestamp(), createdBy: uid, createdByName: user.name });

  // عملاء
  const cus1 = doc(collection(db, "customers"));
  await setDoc(cus1, { name: "مزارع النور", phone: "01100000001", address: "قلين", balancePiastres: 0, createdAt: serverTimestamp(), createdBy: uid, createdByName: user.name });
  const cus2 = doc(collection(db, "customers"));
  await setDoc(cus2, { name: "مزرعة السلام", phone: "01100000002", address: "دسوق", balancePiastres: 0, createdAt: serverTimestamp(), createdBy: uid, createdByName: user.name });

  // أصناف
  const items = [
    { code: "WHT-171", name: "قمح — جيزة 171", sackWeightGrams: 50000, sackPricePiastres: 240000, supplierId: sup1.id, supplierName: "شركة النيل للتقاوي والبذور", minSacks: 20 },
    { code: "BAR-123", name: "شعير — جيزة 123", sackWeightGrams: 50000, sackPricePiastres: 195000, supplierId: sup1.id, supplierName: "شركة النيل للتقاوي والبذور", minSacks: 10 },
    { code: "URE-46", name: "سماد يوريا 46%", sackWeightGrams: 25000, sackPricePiastres: 90000, supplierId: sup2.id, supplierName: "مؤسسة الدلتا للأسمدة", minSacks: 30 }
  ];
  for (const it of items) {
    const ref = doc(collection(db, "items"));
    await setDoc(ref, {
      ...it,
      unit: "شكارة",
      warehouseId: wh.id,
      warehouseName: "مخزن كفر الشيخ الرئيسي",
      kiloPricePiastres: kiloPrice(it.sackPricePiastres, it.sackWeightGrams),
      createdAt: serverTimestamp(),
      createdBy: uid,
      createdByName: user.name
    });
    await setDoc(doc(db, "stock", ref.id), { itemId: ref.id, warehouseId: wh.id, weightGrams: 0, updatedAt: serverTimestamp() });
    console.log("صنف:", it.name);
  }

  console.log("\nخلص. افتح التطبيق وسجّل دخول.");
  process.exit(0);
}

main().catch((e) => {
  console.error("حصل خطأ:", e.code || "", e.message || e);
  process.exit(1);
});
