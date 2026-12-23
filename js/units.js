/**
 * حسابات دقيقة بالأعداد الصحيحة فقط:
 * - المبالغ المالية تُخزن بالقروش الصحيحة (integer piastres) — 1 ج.م = 100 قرش.
 * - الأوزان تُخزن بالجرامات الصحيحة (integer grams) — 1 كجم = 1000 جرام.
 * - سعر الكيلو يُحسب دائمًا تلقائيًا من سعر الشيكارة ووزن الوحدة ولا يُدخل يدويًا أبدًا.
 */

const ARABIC_INDIC_MAP = {
  "٠": "0",
  "١": "1",
  "٢": "2",
  "٣": "3",
  "٤": "4",
  "٥": "5",
  "٦": "6",
  "٧": "7",
  "٨": "8",
  "٩": "9",
  "٫": ".",
  "،": ""
};

export function normalizeDigits(input) {
  if (input === null || input === undefined) return "";
  return String(input)
    .trim()
    .replace(/[٠-٩٫،]/g, (ch) => (ch in ARABIC_INDIC_MAP ? ARABIC_INDIC_MAP[ch] : ch))
    .replace(/,/g, "");
}

/**
 * تحويل قيمة نصية/رقمية بالجنيه المصري إلى قروش صحيحة بدون أخطاء الفاصلة العائمة.
 * يعيد null عند الإدخال غير الصالح.
 */
export function parseEgpToPiastres(raw) {
  const cleaned = normalizeDigits(raw);
  if (cleaned === "") return null;
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [intPart, decPart = ""] = cleaned.split(".");
  const piastres = Number(intPart) * 100 + Number(decPart.padEnd(2, "0"));
  if (!Number.isSafeInteger(piastres) || piastres < 0) return null;
  return piastres;
}

/**
 * تحويل وزن نصي بالكيلوجرام (حتى 3 خانات عشرية = جرام واحد) إلى جرامات صحيحة.
 * يعيد null عند الإدخال غير الصالح.
 */
export function parseKgToGrams(raw) {
  const cleaned = normalizeDigits(raw);
  if (cleaned === "") return null;
  if (!/^\d+(\.\d{1,3})?$/.test(cleaned)) return null;
  const [intPart, decPart = ""] = cleaned.split(".");
  const grams = Number(intPart) * 1000 + Number(decPart.padEnd(3, "0"));
  if (!Number.isSafeInteger(grams) || grams < 0) return null;
  return grams;
}

/**
 * تحويل عدد صحيح موجب/صفر من الشكاير.
 */
export function parseNonNegInt(raw) {
  const cleaned = normalizeDigits(raw);
  if (cleaned === "" || !/^\d+$/.test(cleaned)) return null;
  const num = Number(cleaned);
  if (!Number.isSafeInteger(num) || num < 0) return null;
  return num;
}

/**
 * حساب سعر الكيلو بالقروش الصحيحة من سعر الشيكارة (قروش) ووزن الشيكارة (جرام).
 */
export function computeKiloPricePiastres(sackPricePiastres, unitWeightGrams) {
  const price = Math.trunc(Number(sackPricePiastres) || 0);
  const weight = Math.trunc(Number(unitWeightGrams) || 0);
  if (price <= 0 || weight <= 0) return 0;
  return Math.round((price * 1000) / weight);
}

/**
 * حساب إجمالي قيمة وزن معين بالجرامات بالقروش الصحيحة بدقة نسبية من سعر الشيكارة ووزنها.
 */
export function computeWeightTotalPiastres(weightGrams, sackPricePiastres, unitWeightGrams) {
  const w = Math.trunc(Number(weightGrams) || 0);
  const p = Math.trunc(Number(sackPricePiastres) || 0);
  const u = Math.trunc(Number(unitWeightGrams) || 0);
  if (w <= 0 || p <= 0 || u <= 0) return 0;
  return Math.round((w * p) / u);
}

/**
 * حساب عدد الشكاير المعادل (للعرض فقط).
 */
export function computeSackCountDisplay(weightGrams, unitWeightGrams) {
  const w = Math.trunc(Number(weightGrams) || 0);
  const u = Math.trunc(Number(unitWeightGrams) || 0);
  if (u <= 0) return "0";
  if (w % u === 0) return String(w / u);
  return (w / u).toFixed(2).replace(/\.?0+$/, "");
}

/**
 * تنسيق مبلغ بالقروش الصحيحة إلى جنيه مصري واضح للعرض.
 */
export function formatPiastres(piastres, withCurrency = true) {
  const val = Math.trunc(Number(piastres) || 0);
  const neg = val < 0;
  const abs = Math.abs(val);
  const pounds = Math.floor(abs / 100);
  const p = abs % 100;
  const formattedPounds = pounds.toLocaleString("en-US");
  const str = `${neg ? "-" : ""}${formattedPounds}.${String(p).padStart(2, "0")}`;
  return withCurrency ? `${str} ج.م` : str;
}

/**
 * تحويل قروش صحيحة إلى نص مناسب لحقل إدخال الجنيه.
 */
export function piastresToInput(piastres) {
  const val = Math.trunc(Number(piastres) || 0);
  const pounds = Math.floor(val / 100);
  const p = val % 100;
  if (p === 0) return String(pounds);
  return `${pounds}.${String(p).padStart(2, "0").replace(/0+$/, "")}`;
}

/**
 * تنسيق وزن بالجرامات الصحيحة إلى كجم للعرض.
 */
export function formatGrams(grams, withUnit = true) {
  const val = Math.trunc(Number(grams) || 0);
  const neg = val < 0;
  const abs = Math.abs(val);
  const kg = Math.floor(abs / 1000);
  const rem = abs % 1000;
  const kgStr = kg.toLocaleString("en-US");
  let out = kgStr;
  if (rem > 0) {
    out = `${kgStr}.${String(rem).padStart(3, "0").replace(/0+$/, "")}`;
  }
  if (neg) out = `-${out}`;
  return withUnit ? `${out} كجم` : out;
}

/**
 * تحويل جرامات صحيحة إلى نص مناسب لحقل إدخال الكيلوجرام.
 */
export function gramsToKgInput(grams) {
  const val = Math.trunc(Number(grams) || 0);
  const kg = Math.floor(val / 1000);
  const rem = val % 1000;
  if (rem === 0) return String(kg);
  return `${kg}.${String(rem).padStart(3, "0").replace(/0+$/, "")}`;
}

/**
 * تاريخ اليوم بصيغة YYYY-MM-DD حسب التوقيت المحلي.
 */
export function todayIsoDate() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * تنسيق تاريخ YYYY-MM-DD إلى صيغة عربية واضحة.
 */
export function formatDateAr(isoDate) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate || "—";
  const [y, m, d] = isoDate.split("-");
  return `${d}/${m}/${y}`;
}

/**
 * تقسيم أرقام الشكاير التسلسلية عند إدخال أكثر من رقم مفصول بفاصلة أو سطر جديد.
 */
export function parseSerialList(raw) {
  if (!raw) return [];
  return String(raw)
    .split(/[\n,،;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function normalizeSerial(serial) {
  return normalizeDigits(serial).toLowerCase();
}
