// Scoreboard + stage dumps. Usage: node tools/check.mjs [name-filter]
// Corpus: test/real/*.pdf (+ optional name.expected.json beside each) and the synthetic watering PDF.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { basename } from 'node:path';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { analysePdf } from '../src/pipeline.js';
import { EXTRACTOR_VERSION, normLabel } from '../src/extract.js';

const filter = process.argv[2] || '';
const RELS = new Set(['contains', 'connected_to', 'communicates', 'acts_on']);
mkdirSync('test/out', { recursive: true });
const corpus = [];
try {
  execFileSync('python3', ['test/make-pdf.py', 'test/out/watering.pdf'], { stdio: 'pipe' });
  corpus.push({ name: 'watering (synthetic)', slug: 'watering', pdf: 'test/out/watering.pdf', expected: 'test/watering.expected.json' });
} catch { console.log('synthetic watering SKIPPED: test/make-pdf.py failed (needs: pip install reportlab)'); }
if (existsSync('test/real')) for (const f of readdirSync('test/real').filter(f => /\.pdf$/i.test(f)).sort()) {
  const slug = basename(f, '.pdf'); corpus.push({ name: slug, slug, pdf: `test/real/${f}`, expected: `test/real/${slug}.expected.json` });
}
const pct = (a, b) => b ? Math.round(100 * a / b) : null;
const f1 = (p, r) => p == null || r == null || p + r === 0 ? null : Math.round(2 * p * r / (p + r));
const cell = v => v == null ? '  -' : String(v).padStart(3);
const rows = [];

for (const c of corpus.filter(c => c.name.includes(filter))) {
  const t0 = Date.now();
  let r;
  try { r = await analysePdf(pdfjs, readFileSync(c.pdf), basename(c.pdf)); } catch (e) { console.log(`${c.name}: FAILED ${e.message}`); rows.push({ name: c.name, fail: true }); continue; }
  const dir = `out/${c.slug}`; mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/1-paragraphs.txt`, r.rawParas.map((p, i) => `#${i}  ${p}`).join('\n\n'));
  writeFileSync(`${dir}/2-sections.json`, JSON.stringify({ biblio: r.biblio, claims: r.claims.map(({ text, ...x }) => ({ ...x, text: text.slice(0, 120) })), captions: [...r.captions], paragraphs: r.paragraphs.map(p => ({ i: p.ordinal, section: p.section, label: p.label, head: p.text.slice(0, 90) })) }, null, 1));
  writeFileSync(`${dir}/3-graph.json`, JSON.stringify(r.graph, null, 1));

  const comps = r.graph.nodes.filter(n => n.kind === 'component');
  const byKey = new Map(r.graph.nodes.map(n => [n.key, n]));
  const sections = {}; r.paragraphs.forEach(p => { sections[p.section] = (sections[p.section] || 0) + 1; });
  const row = { name: c.name, pages: r.pdf.pages.length, paras: r.rawParas.length, comps: comps.length, rel: r.graph.edges.filter(e => RELS.has(e.kind)).length,
    claims: r.claims.length, figs: r.graph.nodes.filter(n => n.kind === 'figure').length, warn: r.graph.issues.filter(i => i.severity === 'warn').length, ms: Date.now() - t0, sections };
  // heuristics that need no expected file
  const flags = [];
  if (!r.claims.length) flags.push('NO CLAIMS found');
  if (!sections.description) flags.push('no description section');
  if (comps.length < 5) flags.push('few components (<5)');
  if (r.paragraphs.length < 8) flags.push('very few paragraphs: layout stage?');
  if (r.paragraphs.some(p => p.text.length > 4000)) flags.push('paragraph > 4000 chars: paragraphs merged?');
  row.flags = flags;
  if (existsSync(c.expected)) {
    const ex = JSON.parse(readFileSync(c.expected, 'utf8'));
    if (ex.numerals) {
      const exp = Object.entries(ex.numerals);
      const got = new Map(comps.map(n => [n.numeral, n.label_norm]));
      const ok = n => { const g = got.get(n[0]); const e = normLabel(n[1]); return g && (g === e || g.endsWith(' ' + e) || e.endsWith(' ' + g)); };
      const tp = exp.filter(ok).length;
      row.numP = pct(tp, comps.length); row.numR = pct(tp, exp.length); row.numF = f1(row.numP, row.numR);
      row.missing = exp.filter(e => !ok(e)).map(([n, l]) => `${n} ${l}${got.has(n) ? ` (got "${got.get(n)}")` : ''}`);
      row.extra = comps.filter(n => !(n.numeral in ex.numerals)).map(n => `${n.numeral} ${n.label}`);
    }
    if (ex.edges) {
      const mine = new Set(r.graph.edges.filter(e => RELS.has(e.kind)).map(e => `${byKey.get(e.src).numeral}|${byKey.get(e.dst).numeral}|${e.kind}`));
      const exp = new Set(ex.edges.map(e => e.join('|')));
      const tp = [...exp].filter(k => mine.has(k)).length;
      row.edgeR = pct(tp, exp.size); row.edgeP = ex.edgesComplete ? pct([...mine].filter(k => exp.has(k)).length, mine.size) : null; row.edgeF = ex.edgesComplete ? f1(row.edgeP, row.edgeR) : row.edgeR; // recall only unless expected edges are marked complete
      row.missingEdges = [...exp].filter(k => !mine.has(k));
    }
    if (ex.claims != null) row.claimsOk = ex.claims === r.claims.length;
  }
  rows.push(row);
}

console.log(`\nextractor ${EXTRACTOR_VERSION}\n`);
console.log('patent'.padEnd(28) + 'pg  paras comps  rel claims figs warn |numF edgeF claims | flags');
for (const r of rows) {
  if (r.fail) { console.log(r.name.padEnd(28) + 'FAILED'); continue; }
  console.log(r.name.slice(0, 27).padEnd(28) + `${String(r.pages).padStart(2)} ${String(r.paras).padStart(6)} ${String(r.comps).padStart(5)} ${String(r.rel).padStart(4)} ${String(r.claims).padStart(6)} ${String(r.figs).padStart(4)} ${String(r.warn).padStart(4)} | ${cell(r.numF)}  ${cell(r.edgeF)}  ${r.claimsOk == null ? '  -' : r.claimsOk ? ' ok' : 'BAD'} | ${r.flags.join('; ')}`);
}
for (const r of rows.filter(r => r.missing?.length || r.missingEdges?.length)) {
  console.log(`\n${r.name}`);
  if (r.missing?.length) console.log('  numerals missed/wrong: ' + r.missing.slice(0, 12).join(' | '));
  if (r.extra?.length) console.log('  numerals not expected: ' + r.extra.slice(0, 12).join(' | '));
  if (r.missingEdges?.length) console.log('  edges missed: ' + r.missingEdges.slice(0, 12).join(' | '));
}
const scored = rows.filter(r => r.numF != null);
const avg = k => scored.length ? Math.round(scored.reduce((a, r) => a + (r[k] ?? 0), 0) / scored.length) : null;
console.log(`\nSCORE numerals ${avg('numF') ?? '-'}  edges ${avg('edgeF') ?? '-'}  (avg F1 over ${scored.length} scored patents; stage dumps in out/<patent>/)`);
writeFileSync('out/last-score.json', JSON.stringify({ version: EXTRACTOR_VERSION, numerals: avg('numF'), edges: avg('edgeF'), patents: rows.length }));
