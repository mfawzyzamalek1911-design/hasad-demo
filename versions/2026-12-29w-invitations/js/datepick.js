// ============================================================
// منتقي فترة زمنية: قائمة سريعة على الجانب + شهرين جانب بعض
// بيرجع ISO strings (من / إلى) عن طريق onPick
// ============================================================

const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو",
  "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
const WD = ["ح", "ن", "ث", "ر", "خ", "ج", "س"];

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parse = (s) => { const [y, m, d] = String(s).split("-").map(Number); return new Date(y, (m || 1) - 1, d || 1); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const same = (a, b) => a && b && iso(a) === iso(b);

const QUICK = [
  { k: "today", label: "اليوم", run: () => [new Date(), new Date()] },
  { k: "yest", label: "إمبارح", run: () => [addDays(new Date(), -1), addDays(new Date(), -1)] },
  { k: "7", label: "آخر 7 أيام", run: () => [addDays(new Date(), -6), new Date()] },
  { k: "30", label: "آخر 30 يوم", run: () => [addDays(new Date(), -29), new Date()] },
  { k: "month", label: "الشهر الحالي", run: () => { const n = new Date(); return [new Date(n.getFullYear(), n.getMonth(), 1), new Date(n.getFullYear(), n.getMonth() + 1, 0)]; } },
  { k: "lastmonth", label: "الشهر اللي فات", run: () => { const n = new Date(); return [new Date(n.getFullYear(), n.getMonth() - 1, 1), new Date(n.getFullYear(), n.getMonth(), 0)]; } },
  { k: "year", label: "السنة الحالية", run: () => [new Date(new Date().getFullYear(), 0, 1), new Date(new Date().getFullYear(), 11, 31)] }
];

export function openRangePicker({ from, to, anchor, onPick }) {
  document.querySelectorAll(".rng-pop").forEach((x) => x.remove());
  let start = from ? parse(from) : new Date();
  let end = to ? parse(to) : new Date();
  let base = new Date(start.getFullYear(), start.getMonth(), 1);
  let activeQuick = null;

  const pop = document.createElement("div");
  pop.className = "rng-pop";
  document.body.appendChild(pop);

  const place = () => {
    const r = anchor.getBoundingClientRect();
    const w = 620;
    let left = r.right - w;
    if (left < 12) left = 12;
    pop.style.top = Math.round(r.bottom + 8) + "px";
    pop.style.left = Math.round(left) + "px";
  };

  function monthGrid(firstOfMonth) {
    const y = firstOfMonth.getFullYear(), m = firstOfMonth.getMonth();
    const first = new Date(y, m, 1);
    const startPad = first.getDay(); // 0 = الأحد
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    let cells = "";
    for (let i = 0; i < startPad; i++) cells += `<span class="rng-day out"></span>`;
    for (let d = 1; d <= daysInMonth; d++) {
      const cur = new Date(y, m, d);
      const inRange = start && end && cur >= new Date(start.getFullYear(), start.getMonth(), start.getDate()) && cur <= new Date(end.getFullYear(), end.getMonth(), end.getDate());
      const edge = same(cur, start) || same(cur, end);
      cells += `<button class="rng-day${edge ? " edge" : ""}${inRange ? " in" : ""}" data-d="${iso(cur)}">${d}</button>`;
    }
    return `<div class="rng-cal">
      <div class="rng-cal-h">${MONTHS[m]} ${y}</div>
      <div class="rng-wd">${WD.map((w) => `<span>${w}</span>`).join("")}</div>
      <div class="rng-grid">${cells}</div>
    </div>`;
  }

  function paint() {
    const m2 = new Date(base.getFullYear(), base.getMonth() + 1, 1);
    pop.innerHTML = `
      <div class="rng-rail">
        ${QUICK.map((q) => `<button class="rng-q${activeQuick === q.k ? " on" : ""}" data-q="${q.k}">
          <span class="rng-tick">${activeQuick === q.k ? "✓" : ""}</span>${q.label}</button>`).join("")}
      </div>
      <div class="rng-main">
        <div class="rng-fields">
          <div class="rng-fld"><label>من</label><b>${start ? iso(start).split("-").reverse().join("/") : "—"}</b></div>
          <div class="rng-fld"><label>إلى</label><b>${end ? iso(end).split("-").reverse().join("/") : "—"}</b></div>
          <div class="rng-nav">
            <button data-nav="1" title="الشهر اللي بعده">‹</button>
            <button data-nav="-1" title="الشهر اللي قبله">›</button>
          </div>
        </div>
        <div class="rng-cals">${monthGrid(m2)}${monthGrid(base)}</div>
      </div>`;
    pop.querySelectorAll("[data-nav]").forEach((b) => {
      b.onclick = () => { base = new Date(base.getFullYear(), base.getMonth() + Number(b.dataset.nav), 1); paint(); };
    });
    pop.querySelectorAll("[data-q]").forEach((b) => {
      b.onclick = () => {
        const q = QUICK.find((x) => x.k === b.dataset.q);
        const [s, e] = q.run();
        start = s; end = e; activeQuick = q.k;
        base = new Date(s.getFullYear(), s.getMonth(), 1);
        commit();
      };
    });
    pop.querySelectorAll("[data-d]").forEach((b) => {
      b.onclick = () => {
        const d = parse(b.dataset.d);
        activeQuick = null;
        if (!start || (start && end) || d < start) { start = d; end = null; }
        else { end = d; }
        if (start && end) { commit(); return; }
        paint();
      };
    });
  }

  function commit() {
    onPick({ from: iso(start), to: iso(end || start) });
    close();
  }
  function close() {
    pop.remove();
    document.removeEventListener("mousedown", outside, true);
    document.removeEventListener("keydown", esc, true);
  }
  function outside(e) { if (!pop.contains(e.target) && !anchor.contains(e.target)) close(); }
  function esc(e) { if (e.key === "Escape") close(); }

  paint(); place();
  setTimeout(() => {
    document.addEventListener("mousedown", outside, true);
    document.addEventListener("keydown", esc, true);
  }, 0);
  return { close };
}
