// ============================================================
// إعدادات المشروع — الملف الوحيد اللي بتعدّل فيه.
// ============================================================

// ====== مفتاح التشغيل ======
// "trial" = نسخة تجريبية: مفيش تسجيل دخول، والبيانات بتتخزن على الجهاز ده بس (المتصفح).
// "live"  = النسخة الحقيقية: تسجيل دخول + Firebase + قواعد الأمان.
// عشان تخلي البرنامج رسمي: بدّل الكلمة دي لـ "live" وخلاص.
export const mode = "trial";

// ============================================================
// مفاتيح Firebase (بتستخدم في وضع live بس)
// ============================================================
export const firebaseConfig = {
  apiKey: "AIzaSyCoYSlnEcxQfPTnLSYQ9UtyVlNMTpRuGwE",
  authDomain: "hasad-inventory.firebaseapp.com",
  projectId: "hasad-inventory",
  storageBucket: "hasad-inventory.firebasestorage.app",
  messagingSenderId: "698950071132",
  appId: "1:698950071132:web:1a7870d11128f763504799"
};

// للتجربة على المحاكي المحلي بس — سيبها false في الشغل الحقيقي
export const useEmulator = false;
export const emulatorHost = "127.0.0.1";
export const emulatorFirestorePort = 8081;
export const emulatorAuthPort = 9099;
