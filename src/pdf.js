// PDF -> plain text with paragraph breaks. Library-agnostic: pass in the pdfjs module
// (browser: vendor/pdf.min.mjs; Node tests: pdfjs-dist/legacy/build/pdf.mjs).

export async function readPdf(pdfjs, data) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(data), useSystemFonts: true, verbosity: 0 }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    const items = tc.items
      .filter(it => it.str && it.str.trim() !== '')
      .map(it => ({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width, h: it.height || Math.abs(it.transform[3]) }));
    pages.push({ n: i, width: vp.width, height: vp.height, items });
  }
  return { pages, doc };
}

// Drawing sheets: pages headed "Sheet N of M". One entry per sheet with the figure labels printed on it.
export function findSheets(pdf) {
  return pdf.pages.flatMap(p => {
    const text = p.items.map(i => i.str).join(' ');
    const m = text.match(/\bSheet\s*(\d+)\s*of\s*\d+/i);
    if (!m) return [];
    const figs = [...text.matchAll(/\bFIG(?:URE|\.)?\s*(\d+)\s?([A-Z](?![A-Za-z]))?/gi)].map(f => f[1] + (f[2] || '').toUpperCase());
    return [{ page: p.n, sheet: Number(m[1]), figs: [...new Set(figs)] }];
  });
}

// Browser only (needs a canvas): one drawing sheet -> JPEG bytes. Null elsewhere.
export async function renderSheet(pdf, n, width = 1100) {
  if (typeof document === 'undefined') return null;
  const page = await pdf.doc.getPage(n);
  const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(viewport.width), height: Math.round(viewport.height) });
  // intent 'print' renders without requestAnimationFrame, so a background tab doesn't stall ingest
  await page.render({ canvasContext: canvas.getContext('2d'), viewport, intent: 'print' }).promise;
  const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.8));
  return new Uint8Array(await blob.arrayBuffer());
}

// items -> lines (sorted top to bottom), handling two-column pages (granted US patents)
function pageLines(page) {
  const { items, width } = page;
  const mid = width / 2;
  // two-column if almost nothing straddles the centre gutter
  const straddle = items.filter(it => it.x < mid - 8 && it.x + it.w > mid + 8).length;
  const left = items.filter(it => it.x < mid).length;
  const right = items.length - left;
  const twoCol = items.length > 40 && straddle <= items.length * 0.03 && left > items.length * 0.25 && right > items.length * 0.25;
  // column line numbers (5, 10, … 65) printed in the gutter: drop before they join a line of text
  const gutterNum = it => /^\d?[05]$/.test(it.str.trim()) && Number(it.str) >= 5 && Number(it.str) <= 65 && Math.abs(it.x + it.w / 2 - mid) < 14;
  const body = twoCol ? items.filter(it => !gutterNum(it)) : items;
  const groups = twoCol ? [body.filter(it => it.x < mid), body.filter(it => it.x >= mid)] : [body];
  const lines = [];
  for (const [col, g] of groups.entries()) {
    const sorted = [...g].sort((a, b) => b.y - a.y || a.x - b.x);
    let cur = null;
    // left margin of this column = commonest line start, used to spot first-line indents
    const first = lines.length;
    for (const it of sorted) {
      if (cur && Math.abs(cur.y - it.y) <= Math.max(2, it.h * 0.35)) cur.items.push(it);
      else { cur = { y: it.y, h: it.h, col, items: [it] }; lines.push(cur); }
    }
    const starts = new Map();
    for (const l of lines.slice(first)) { const x = Math.round(Math.min(...l.items.map(i => i.x))); starts.set(x, (starts.get(x) || 0) + 1); }
    const [margin, n] = [...starts].sort((a, b) => b[1] - a[1])[0] || [0, 0];
    if (twoCol && n >= 8) for (const l of lines.slice(first)) { const d = Math.min(...l.items.map(i => i.x)) - margin; l.indent = d > 6 && d < 25; }
  }
  return lines.map(l => {
    l.items.sort((a, b) => a.x - b.x);
    let s = '';
    let prev = null;
    for (const it of l.items) {
      if (prev && it.x - (prev.x + prev.w) > Math.max(0.5, it.h * 0.06)) s += ' ';
      s += it.str;
      prev = it;
    }
    return { y: l.y, h: l.h, col: l.col, indent: l.indent, text: s.replace(/\s+/g, ' ').trim(), x: l.items[0].x };
  }).filter(l => l.text);
}

// Scanned patents have a poor OCR text layer: spaces lost around "of", hyphens lost at line ends.
// Repair only against words this same document spells correctly elsewhere (mid-line).
function vocabulary(lines) {
  const v = new Map();
  const add = k => v.set(k, (v.get(k) || 0) + 1);
  for (const l of lines) {
    const ws = l.text.split(' ').slice(1, -1).join(' ').toLowerCase().match(/[a-z]+/g) || [];
    ws.forEach((w, i) => { add(w); if (i) add(ws[i - 1] + ' ' + w); });
  }
  return (w, w2) => v.get(w2 === undefined ? w.toLowerCase() : `${w} ${w2}`.toLowerCase()) || 0;
}

const unglue = (text, seen) => text.replace(/[A-Za-z]+/g, w => {
  if (/^(off(s|ice\w*|er\w*|set\w*|end\w*)?|often|(there|here|where)of)$/i.test(w)) return w;
  let m = w.match(/^(of)([a-z]{2,})$/i);
  if (m && seen(m[2]) >= 3) return `${m[1]} ${m[2]}`;
  m = w.match(/^([A-Za-z]{4,}?)(of)(a|an|the)?$/);
  if (m && seen(m[1]) >= 3) return [m[1], m[2], m[3]].filter(Boolean).join(' ');
  return w;
}).replace(/\b(claims?)(?=\d)/gi, '$1 ');

// "applica" / "tion" on consecutive lines, hyphen lost by the OCR
function lostHyphen(buf, next, seen) {
  const a = buf.match(/[A-Za-z]+$/)?.[0], b = next.match(/^[a-z]+/)?.[0];
  if (!a || !b) return false;
  // the joined word, or an inflection of it ("comprise" via "comprises", "comprising")
  const w = (a + b).toLowerCase(), stem = w.replace(/e$/, '');
  const joined = seen(w) + seen(w + 's') + seen(w + 'd') + seen(w + 'ed') + seen(stem + 'ing');
  if (!joined) return false;
  if (!seen(a) || !seen(b)) return true;
  // both halves are words too ("pre" + "defined"): the document's dominant spelling wins
  return a.length >= 3 && b.length >= 4 && joined >= 2 && joined > 5 * seen(a, b);
}

export function layoutText(pdf) {
  const perPage = pdf.pages.map(p => ({ page: p, lines: pageLines(p) }));
  // drop running headers/footers: short lines repeated (digits normalised) on > 40% of pages
  const counts = new Map();
  for (const { lines } of perPage) {
    const seen = new Set(lines.map(l => l.text.replace(/\d+/g, '#').toLowerCase()));
    for (const k of seen) counts.set(k, (counts.get(k) || 0) + 1);
  }
  const minPages = Math.max(2, Math.ceil(pdf.pages.length * 0.4));
  const isRunning = t => t.length < 90 && (counts.get(t.replace(/\d+/g, '#').toLowerCase()) || 0) >= minPages;

  const seen = vocabulary(perPage.flatMap(p => p.lines));
  const out = [];
  for (const { lines } of perPage) {
    let prev = null;
    for (const l of lines) {
      if (isRunning(l.text)) continue;
      if (/^\d{1,3}$/.test(l.text) && prev === null) continue;       // bare page number
      if (/^\d{1,3}$/.test(l.text) && Number(l.text) % 5 === 0) continue; // column line numbers (5,10,15…)
      const gap = prev ? Math.abs(prev.y - l.y) : 0;
      const newPara = l.indent || (!prev || prev.col !== l.col ? false : gap > Math.max(prev.h, l.h) * 1.7);
      out.push({ text: l.text, para: newPara });
      prev = l;
    }
    if (out.length) out.push({ text: '', para: true }); // page boundary: paragraph may continue; resolved below
  }
  // join lines to paragraphs
  const paras = [];
  let buf = '';
  const flush = () => { if (buf.trim()) paras.push(buf.trim()); buf = ''; };
  for (const ln of out) {
    if (ln.text === '') continue;
    const startsMarker = /^\[\d{3,4}\]/.test(ln.text);
    const headingLike = /^[A-Z][A-Z0-9 ,&\-\/():.]{3,80}$/.test(ln.text) && !/\d{3}/.test(ln.text);
    // a word split across lines cannot span two paragraphs: hanging indents (claims) must not break it
    const split = lostHyphen(buf, ln.text, seen);
    if (!split && (startsMarker || ln.para || headingLike)) flush();
    if (buf.endsWith('-') && /^[a-z]/.test(ln.text)) buf = buf.slice(0, -1) + ln.text;
    else if (split) buf += ln.text;
    else buf += (buf ? ' ' : '') + ln.text;
    if (headingLike) flush();
  }
  flush();
  return paras.map(p => unglue(p, seen));
}
