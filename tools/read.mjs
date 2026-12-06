// "Has the patent been read?" Description vs Claims vs Figures. Usage: npm run read [name-filter]
// Prints a summary and writes the full listing to out/<patent>/read.md
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { basename } from 'node:path';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { analysePdf } from '../src/pipeline.js';
import { EXTRACTOR_VERSION } from '../src/extract.js';

const filter = process.argv[2] || '';
const files = readdirSync('test/real').filter(f => /\.pdf$/i.test(f) && f.includes(filter)).sort();
if (!files.length) console.log('No matching PDF in test/real/');
const BODY = ['field', 'background', 'summary', 'drawings', 'description'];
const chars = ps => ps.reduce((a, p) => a + p.text.length, 0);
const list = a => a.length ? a.join(', ') : 'none';

for (const f of files) {
  const r = await analysePdf(pdfjs, readFileSync(`test/real/${f}`), f);
  const { nodes, edges } = r.graph;
  const byKey = new Map(nodes.map(n => [n.key, n]));
  const comps = nodes.filter(n => n.kind === 'component').sort((a, b) => parseInt(a.numeral) - parseInt(b.numeral));
  const figs = nodes.filter(n => n.kind === 'figure');
  const name = n => `${n.label} (${n.numeral})`;
  const total = chars(r.paragraphs);
  const sections = [...new Set(r.paragraphs.map(p => p.section))].map(s => {
    const ps = r.paragraphs.filter(p => p.section === s);
    return { s, n: ps.length, c: chars(ps) };
  });
  const body = r.paragraphs.filter(p => BODY.includes(p.section));
  const inClaims = comps.filter(n => n.attrs?.in_claims);
  const descOnly = comps.filter(n => !n.attrs?.in_claims);
  const figComps = fig => edges.filter(e => e.kind === 'shown_in' && e.dst === fig.key).map(e => byKey.get(e.src));
  const mentioned = new Set(body.flatMap(p => [...p.text.matchAll(/\bFIGS?\.\s*(\d+[A-Z]?)/g)].map(m => m[1])));
  const noCaption = [...mentioned].filter(id => !r.captions.has(id));

  const sum = [
    `${f}  (extractor ${EXTRACTOR_VERSION}, ${r.pdf.pages.length} pages)`,
    '',
    'WHERE THE TEXT WENT',
    ...sections.map(x => `  ${x.s.padEnd(12)} ${String(x.n).padStart(4)} paragraphs  ${String(x.c).padStart(7)} chars  ${String(Math.round(100 * x.c / total)).padStart(3)}%`),
    '  ("other" = front page, drawing sheets and anything not placed in a section)',
    '',
    `DESCRIPTION  (field to detailed description) ${body.length} paragraphs, ${chars(body)} chars, ${comps.length} numbered components`,
    `CLAIMS       ${r.claims.length} claims, ${r.claims.filter(c => c.independent).length} independent: ${list(r.claims.filter(c => c.independent).map(c => `${c.n} (${c.ctype})`))}`,
    `             components also found in claims: ${inClaims.length}; description only: ${descOnly.length}`,
    `FIGURES      ${r.captions.size} with a caption: ${list([...r.captions.keys()])}`,
    `             mentioned in text but no caption: ${list(noCaption)}`,
    `             captioned but no component linked: ${list(figs.filter(n => !figComps(n).length).map(n => n.label.replace('FIG. ', '')))}`,
  ];
  if (!r.claims.length) sum.push('', '*** NO CLAIMS READ ***');

  const md = [
    '```', ...sum, '```',
    '', '## Description (as read)',
    ...body.map(p => `\n**#${p.ordinal} ${p.section}** ${p.text}`),
    '', '## Claims (as read)',
    ...r.claims.map(c => `\n**${c.n}.** _${c.independent ? 'independent' : 'depends on ' + c.deps.join(', ')}, ${c.ctype}_ ${c.text}`),
    '', '## Figures',
    ...figs.map(n => `\n**${n.label}** ${n.attrs.caption || '(no caption read)'}\n- components: ${list(figComps(n).map(name))}`),
    '', '## Components: description vs claims',
    '', '| numeral | label | mentions | in claims |', '|---|---|---|---|',
    ...comps.map(n => `| ${n.numeral} | ${n.label} | ${n.mentions} | ${n.attrs?.in_claims ? 'yes' : ''} |`),
  ];
  const dir = `out/${basename(f, '.pdf')}`;
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/read.md`, md.join('\n') + '\n');
  console.log('\n' + sum.join('\n') + `\n\nFull text as read: ${dir}/read.md`);
}
