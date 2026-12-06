// Claims graph diagnostic: rebuild each claim from its graph and compare with the original.
// Usage: npm run claims [name-filter] [claim-no]. Full listing in out/<patent>/claims.md
// Optional expected nodes: test/real/<name>.claims.json  { "1": { "nodes": ["touch-sensitive display", ...] } }
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { basename } from 'node:path';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { analysePdf } from '../src/pipeline.js';
import { EXTRACTOR_VERSION } from '../src/extract.js';
import { diagnose, tokenize, singular } from '../src/claims.js';

const [filter = '', only] = process.argv.slice(2);
const files = readdirSync('test/real').filter(f => /\.pdf$/i.test(f) && f.includes(filter)).sort();
// readable form of graph ids: node label, step verb, or the implicit actor
const name = (cg, id) => !id ? '·' : /\.s\d+$/.test(id) ? `[${cg.steps.find(s => s.id === id)?.verb}]` : (cg.nodes.concat(cg.definitions).find(n => n.id === id)?.label ?? id);
const edgeLine = (cg, e) => `${e.order}. ${name(cg, e.src)} —${e.text}→ ${name(cg, e.dst)}  (${e.kind}${e.cond ? ', ' + cg.conds.find(c => c.id === e.cond).marker : ''}${e.qual ? ', qualifies ' + name(cg, e.qual) : ''}${e.preamble ? ', preamble' : ''}${e.rest.length ? ', free: ' + e.rest.join(' ') : ''})`;
const flow = (cg, n) => cg.steps.filter(s => s.claim === n).map(s => `${s.order}. ${s.by ? s.by + ': ' : ''}${[...s.manner, s.verb].join(' ')}${s.conds.length ? ' — ' + s.conds.map(id => cg.conds.find(c => c.id === id).marker).join(', ') : ''}`);
const normLabel = s => { const w = s.toLowerCase().replace(/,/g, '').split(/\s+/); w[w.length - 1] = singular(w.at(-1)); return w.join(' '); };

// baseline: words of the claim covered by the old extractor's claimed components (claim -> component edges)
function oldAccounted(claim, graph) {
  const comps = graph.edges.filter(e => e.kind === 'claims' && e.src === `C:${claim.n}`).map(e => graph.nodes.find(n => n.key === e.dst).label_norm.split(' '));
  const words = tokenize(claim.text).filter(t => t.word).map(t => singular(t.lw)), hit = new Array(words.length).fill(false);
  for (const c of comps) for (let i = 0; i + c.length <= words.length; i++) if (c.every((w, k) => words[i + k] === singular(w))) c.forEach((_, k) => hit[i + k] = true);
  return words.length ? Math.round(100 * hit.filter(Boolean).length / words.length) : 100;
}

for (const f of files) {
  const slug = basename(f, '.pdf');
  const r = await analysePdf(pdfjs, readFileSync(`test/real/${f}`), f);
  const exp = existsSync(`test/real/${slug}.claims.json`) ? JSON.parse(readFileSync(`test/real/${slug}.claims.json`, 'utf8')) : {};
  const rows = r.claims.map(c => ({ c, d: diagnose(c, r.claimsGraph), old: oldAccounted(c, r.graph) }));
  console.log(`\n${slug}  claims graph (extractor ${EXTRACTOR_VERSION})\n\nclaim  words  acct  old  added   free  unresolved  nodes  edges`);
  for (const { c, d, old } of rows) console.log(`${String(c.n).padStart(5)}  ${String(d.words).padStart(5)}  ${String(d.accounted).padStart(3)}%  ${String(old).padStart(2)}%  ${String(d.added.length).padStart(5)}  ${String(d.opaque).padStart(5)}%  ${String(d.unresolved.length).padStart(10)}  ${String(d.nodes.length).padStart(5)}  ${d.edges.length}`);
  const tot = rows.reduce((a, { d, old }) => (a.w += d.words, a.k += d.words * d.accounted / 100, a.o += d.words * old / 100, a.f += d.words * d.opaque / 100, a), { w: 0, k: 0, o: 0, f: 0 });
  console.log(`  all  ${String(tot.w).padStart(5)}  ${String(Math.round(100 * tot.k / tot.w)).padStart(3)}%  ${String(Math.round(100 * tot.o / tot.w)).padStart(2)}%         ${String(Math.round(100 * tot.f / tot.w)).padStart(3)}%`);
  for (const [n, e] of Object.entries(exp)) {
    const got = (rows.find(x => String(x.c.n) === n)?.d.nodes || []).map(normLabel), want = e.nodes.map(normLabel);
    const tp = want.filter(w => got.includes(w)).length;
    console.log(`\nclaim ${n} nodes vs expected: P ${Math.round(100 * tp / (got.length || 1))} R ${Math.round(100 * tp / want.length)}`);
    console.log(`  missed: ${want.filter(w => !got.includes(w)).join(' | ') || 'none'}`);
    console.log(`  extra:  ${got.filter(g => !want.includes(g)).join(' | ') || 'none'}`);
  }
  if (only) {
    const x = rows.find(x => String(x.c.n) === only);
    if (x) console.log(`\nclaim ${only}\n  nodes: ${x.d.nodes.join(' | ')}\n  definitions: ${x.d.definitions.join(' | ') || 'none'}\n  unresolved: ${x.d.unresolved.join(' | ') || 'none'}\n  steps:\n    ${flow(r.claimsGraph, x.c.n).join('\n    ') || 'none'}\n  edges:\n    ${x.d.edges.map(e => edgeLine(r.claimsGraph, e)).join('\n    ')}\n  not reproduced ⟦⟧:\n  ${x.d.marked}`);
  }
  const md = [`# ${slug} claims graph (extractor ${EXTRACTOR_VERSION})`, '', 'Words the graph failed to reproduce are in ⟦ ⟧.'];
  for (const { c, d } of rows) md.push('', `## Claim ${c.n}  (${d.accounted}% accounted, ${d.opaque}% free text, ${d.unresolved.length} unresolved)`, '', d.marked, '', `- nodes: ${d.nodes.join(' | ') || 'none'}`, `- definitions: ${d.definitions.join(' | ') || 'none'}`, `- unresolved: ${d.unresolved.join(' | ') || 'none'}`, `- steps: ${flow(r.claimsGraph, c.n).join(' · ') || 'none'}`, '- edges:', ...d.edges.map(e => '  - ' + edgeLine(r.claimsGraph, e)));
  mkdirSync(`out/${slug}`, { recursive: true });
  writeFileSync(`out/${slug}/claims.md`, md.join('\n') + '\n');
  console.log(`\nFull listing: out/${slug}/claims.md`);
}
