# Invoice cart item box (held for later)

He asked for this on 30 Dec then pulled it back: "do only the kilo/sack fix now,
he will send the invoice layout he wants later". Do not apply until he sends that layout.

What it was:
- Each `.inv-line` becomes its own tinted box (accent-soft background, accent border,
  radius 13, padding 12, gap 10 between boxes) so added items stand apart when stacked.
- Item name 13.5px bold at the top with the code in a small chip, delete X as a small square.
- Fields move into a 2x2 labelled grid: الكمية | الوحدة, سعر <unit> | الإجمالي,
  each label small and muted above a 38px input, total bold in its own cell.
- Sub line: وزن الشيكارة X كجم · إجمالي الوزن Y كجم.
- The markup is the `il-fields` block that was swapped back to `il-edit` in
  js/pages/sales.js; the CSS block started with "سطر الفاتورة: صندوق واضح لكل صنف".
- Verified locally with two stacked lines (screenshot /downloads/pur/y-cart2.png)
  and with the unit switched to كجم.
