// Dependency-free PDF writer for tabular reports (A4 landscape, built-in Helvetica).
// Limitation, stated plainly: the built-in fonts only cover Western (WinAnsi) characters. Anything else is printed as "?".
// Use the CSV export for names in other scripts.

export type PdfColumn = { key: string; label: string; align?: "left" | "right" };
export type PdfReport = {
  orgName: string; title: string; period: string; generatedAt: string;
  columns: PdfColumn[]; rows: Record<string, unknown>[];
  summary?: [string, string | number][]; footnote?: string;
};

const W: Record<string, number> = {};
{
  const t = "278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584".split(" ").map(Number);
  t.forEach((w, i) => { W[String.fromCharCode(32 + i)] = w; });
}
const BOLD_FACTOR = 1.06;
const SUBS: Record<string, string> = { "–": "-", "—": "-", "‘": "'", "’": "'", "“": '"', "”": '"', "…": "...", "→": "->", " ": " ", "•": "*" };

/** Text reduced to what WinAnsi can show. */
export function pdfSafe(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  let out = "";
  for (const ch of s.replace(/\r?\n/g, " ")) {
    const c = ch.codePointAt(0)!;
    if (SUBS[ch]) out += SUBS[ch];
    else if (c >= 32 && c <= 126) out += ch;
    else if (c >= 161 && c <= 255) out += ch;
    else out += "?";
  }
  return out;
}
export function textWidth(s: string, size: number, bold = false): number {
  let w = 0;
  for (const ch of s) w += W[ch] ?? 556;
  return (w / 1000) * size * (bold ? BOLD_FACTOR : 1);
}
/** Word-wrap to a width; long words are broken; at most maxLines lines (last one ends with "..."). */
export function wrap(text: string, width: number, size: number, maxLines: number, bold = false): string[] {
  const words = text.split(" ").filter((x) => x.length);
  const lines: string[] = []; let cur = "";
  const push = (l: string) => lines.push(l);
  for (let word of words) {
    while (textWidth(word, size, bold) > width) {
      let n = word.length; while (n > 1 && textWidth(word.slice(0, n), size, bold) > width) n--;
      if (cur) { push(cur); cur = ""; }
      push(word.slice(0, n)); word = word.slice(n);
    }
    const next = cur ? `${cur} ${word}` : word;
    if (textWidth(next, size, bold) <= width) cur = next; else { push(cur); cur = word; }
  }
  if (cur || !lines.length) push(cur);
  if (lines.length > maxLines) {
    const keep = lines.slice(0, maxLines);
    let last = keep[maxLines - 1];
    while (last.length > 1 && textWidth(last + "...", size, bold) > width) last = last.slice(0, -1);
    keep[maxLines - 1] = last + "...";
    return keep;
  }
  return lines;
}
const esc = (s: string) => s.replace(/[\\()]/g, (m) => "\\" + m);

export function buildPdf(r: PdfReport): Buffer {
  const PW = 841.89, PH = 595.28, M = 36, SIZE = 8, LEAD = 10, PAD = 3, MAXL = 4;
  const usable = PW - 2 * M;
  const cols = r.columns;
  // column widths: content-driven, capped, then scaled to the page
  const want = cols.map((c) => {
    let m = textWidth(pdfSafe(c.label), SIZE, true);
    for (const row of r.rows.slice(0, 200)) m = Math.max(m, Math.min(textWidth(pdfSafe(row[c.key]), SIZE), 170));
    return Math.max(34, m) + 2 * PAD;
  });
  const sum = want.reduce((a, b) => a + b, 0);
  const widths = want.map((w) => (w * usable) / sum);

  type Page = string[];
  const pages: Page[] = [[]];
  let y = PH - M;
  const cur = () => pages[pages.length - 1];
  const text = (x: number, yy: number, s: string, size: number, bold = false) =>
    cur().push(`BT /${bold ? "F2" : "F1"} ${size} Tf ${x.toFixed(2)} ${yy.toFixed(2)} Td (${esc(s)}) Tj ET`);
  const line = (x1: number, y1: number, x2: number, y2: number, g = 0.75) => cur().push(`${g} G 0.5 w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`);

  const header = (first: boolean) => {
    y = PH - M;
    text(M, y - 12, pdfSafe(r.orgName), 14, true); y -= 18;
    text(M, y - 10, pdfSafe(r.title), 11, true); y -= 15;
    text(M, y - 8, `Period: ${pdfSafe(r.period)}    Generated: ${pdfSafe(r.generatedAt)}`, 8); y -= 14;
    if (first && r.summary?.length) {
      for (let i = 0; i < r.summary.length; i += 4) {
        const part = r.summary.slice(i, i + 4);
        text(M, y - 8, part.map(([k, v]) => `${pdfSafe(k)}: ${pdfSafe(v)}`).join("     "), 8, false); y -= 12;
      }
      y -= 4;
    }
    drawHead();
  };
  const drawHead = () => {
    const hl = cols.map((c, i) => wrap(pdfSafe(c.label), widths[i] - 2 * PAD, SIZE, 2, true));
    const h = Math.max(...hl.map((l) => l.length)) * LEAD + 2 * PAD;
    cur().push(`0.93 g ${M} ${(y - h).toFixed(2)} ${usable.toFixed(2)} ${h.toFixed(2)} re f 0 g`);
    let x = M;
    cols.forEach((c, i) => { hl[i].forEach((l, k) => text(c.align === "right" ? x + widths[i] - PAD - textWidth(l, SIZE, true) : x + PAD, y - PAD - SIZE - k * LEAD + 1, l, SIZE, true)); x += widths[i]; });
    y -= h; line(M, y, M + usable, y, 0.4);
  };
  header(true);
  for (const row of r.rows) {
    const cells = cols.map((c, i) => wrap(pdfSafe(row[c.key]), widths[i] - 2 * PAD, SIZE, MAXL));
    const h = Math.max(...cells.map((l) => l.length)) * LEAD + 2 * PAD;
    if (y - h < M + 18) { pages.push([]); header(false); }
    let x = M;
    cols.forEach((c, i) => { cells[i].forEach((l, k) => text(c.align === "right" ? x + widths[i] - PAD - textWidth(l, SIZE) : x + PAD, y - PAD - SIZE - k * LEAD + 1, l, SIZE)); x += widths[i]; });
    y -= h; line(M, y, M + usable, y);
  }
  if (!r.rows.length) { text(M + PAD, y - 14, "No records match these filters.", 9); y -= 20; }
  if (r.footnote) { if (y < M + 30) { pages.push([]); header(false); } text(M, y - 14, pdfSafe(r.footnote), 8); }
  pages.forEach((p, i) => p.push(`BT /F1 8 Tf ${M} ${M - 14} Td (${esc(`Page ${i + 1} of ${pages.length}`)}) Tj ET`));

  // ---- assemble objects ----
  const objs: (string | Buffer)[] = [];
  const n = pages.length;
  objs[0] = "<< /Type /Catalog /Pages 2 0 R >>";
  objs[1] = `<< /Type /Pages /Kids [${pages.map((_, i) => `${6 + i * 2} 0 R`).join(" ")}] /Count ${n} >>`;
  objs[2] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  objs[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
  pages.forEach((p, i) => {
    const stream = Buffer.from(p.join("\n"), "latin1");
    objs[4 + i * 2] = Buffer.concat([Buffer.from(`<< /Length ${stream.length} >>\nstream\n`), stream, Buffer.from("\nendstream")]);
    objs[5 + i * 2] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${5 + i * 2} 0 R >>`;
  });
  // object numbers: catalog=1, pages=2, F1=3, F2=4, then content(5), page(6), content(7), page(8) ...
  const parts: Buffer[] = [Buffer.from("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n", "latin1")];
  const offsets: number[] = []; let pos = parts[0].length;
  objs.forEach((o, i) => {
    offsets.push(pos);
    const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), typeof o === "string" ? Buffer.from(o, "latin1") : o, Buffer.from("\nendobj\n")]);
    parts.push(b); pos += b.length;
  });
  let xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) xref += `${String(o).padStart(10, "0")} 00000 n \n`;
  xref += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${pos}\n%%EOF\n`;
  parts.push(Buffer.from(xref));
  return Buffer.concat(parts);
}
