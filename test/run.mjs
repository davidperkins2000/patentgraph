import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import initSqlJs from 'sql.js';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { openDb, all, getGraph, getIssues, listPatents, sharedTerms } from '../src/db.js';
import { ingestPdf } from '../src/pipeline.js';
import { layoutText, findSheets } from '../src/pdf.js';
import { manifest } from '../tools/manifest.mjs';
import { parseBiblio } from '../src/segment.js';
import { EXTRACTOR_VERSION } from '../src/extract.js';
import { claimGraph, diagnose, view } from '../src/claims.js';

mkdirSync('test/out', { recursive: true });
execFileSync('python3', ['test/make-pdf.py', 'test/out/watering.pdf']);
// OCR text layer repairs (US8046721): gutter line numbers, indented paragraphs, glued "of", lost hyphens
const item = (str, x, y) => ({ str, x, y, w: str.length * 4, h: 10 });
const col = x => Array.from({ length: 24 }, (_, i) => item(i === 3 ? 'the method claim4 and offunctions applica' : i === 4 ? 'tion of the functions in the application end' : 'the method of the functions in the application end', i === 12 ? x + 10 : x, 700 - i * 10));
const [fixed] = [layoutText({ pages: [{ width: 612, items: [...col(78), ...col(330), item('10', 301, 611), item('end', 200, 611)] }] })];
assert.equal(fixed.length, 3, 'indent starts a paragraph, column change does not');
assert.match(fixed[0], /claim 4 and of functions application of/, 'glued "of", "claim4" and lost hyphen repaired');
assert.ok(!/\b10\b/.test(fixed.join(' ')), 'gutter line number dropped');

const sheet = (n, ...strs) => ({ n, items: strs.map(str => ({ str })) });
assert.deepEqual(findSheets({ pages: [sheet(1, 'Abstract', 'FIG. 1'), sheet(4, 'Sheet 5 Of 15', 'Figure 5 A', 'Figure 5B', 'Figure 5B')] }), [{ page: 4, sheet: 5, figs: ['5A', '5B'] }], 'drawing sheets found by header');

// claims graph: grammar only. nodes introduced by "a", references resolved, inherited by dependent claims
const tc = [
  { n: 1, deps: [], text: 'An apparatus comprising: a housing; a sensor mounted in the housing; and a controller coupled to the sensor, wherein the widget is red.' },
  { n: 2, deps: [1], text: 'The apparatus of claim 1, wherein the sensors comprise a lens.' },
  { n: 3, deps: [], text: 'A method of cleaning a lens, comprising: wiping the lens with a cloth.' },
];
const cg = claimGraph(tc, 'The housing holds the sensor. A controller may sense.');
assert.deepEqual(cg.byClaim.get(1).own.map(n => n.label), ['apparatus', 'housing', 'sensor', 'controller'], 'claim 1 elements');
assert.deepEqual(cg.refs.filter(r => r.claim === 2).map(r => r.node?.id), ['1.1', '1.3'], 'dependent claim refers to inherited elements');
assert.deepEqual(cg.byClaim.get(3).own.map(n => n.label), ['lens', 'cloth'], 'method is the claim category, not an element');
const d1 = diagnose(tc[0], cg);
assert.deepEqual(d1.unresolved, ['the widget (no antecedent)'], 'missing antecedent flagged');
assert.ok(d1.edges.some(e => e.text === 'mounted in' && e.src === '1.3' && e.dst === '1.2'), 'words between elements become an edge');
assert.equal(d1.accounted, 100, 'rebuild from nodes, edges and scaffold reproduces the claim');
// edges, definitions, conditions: method steps are edges, "is a" is a definition, "if" a condition on its step
const tm = [{ n: 1, deps: [], text: 'A method of watering a plant, comprising: detecting a moisture level with a probe, wherein the probe is a metal rod with which a user tests soil; and opening a valve if the detecting shows the moisture level below a threshold.' }];
const cm = claimGraph(tm, 'the probe detected water');
assert.deepEqual(cm.steps.map(s => s.verb), ['detecting', 'opening'], 'clauses opening with a verb are steps');
assert.deepEqual(cm.definitions.map(n => [n.label, n.of]), [['metal rod', '1.3']], '"is a" defines, it does not add an element');
assert.ok(!cm.nodes.some(n => n.label === 'metal rod'), 'definition is not a node');
assert.ok(cm.edges.some(e => e.kind === 'qualification' && e.qual === '1.4'), '"with which" qualifies the definition');
assert.deepEqual(cm.conds.map(c => [c.marker, c.step]), [['if', '1.s2']], 'condition belongs to its step');
assert.deepEqual(diagnose(tm[0], cm).unresolved, [], '"the detecting" refers back to the step');
const ed = (t) => cm.edges.find(e => e.text === t);
assert.equal(ed('with').src, '1.s1', 'a preposition in a step attaches to the step, not the nearest element');
assert.equal(ed('shows').src, '1.s1', 'a finite verb attaches to its clause subject ("the detecting shows")');
assert.equal(ed('if').src, '1.s2', 'a condition hangs off the step it conditions');

// events and the drawable view: a bare verbal noun is edge wording; a step labels the edge between structural elements
const te = [{ n: 1, deps: [], text: 'A method of sensing, comprising: detecting a touch with a panel at a location; and holding the panel while continuous touch with the panel is sensed.' }];
const ce = claimGraph(te, 'The user is touching the panel.');
assert.deepEqual(ce.nodes.map(n => n.label), ['panel', 'location'], 'an event is not an element');
const ve = view(ce, 1), lab = id => ve.nodes.find(n => n.id === id).label;
assert.ok(ve.links.some(l => lab(l.source) === 'panel' && lab(l.target) === 'location' && l.label === 'detecting a touch with … at'), 'step wording labels the edge between its elements');

const tw = [{ n: 1, deps: [], text: 'A method of sensing, comprising: holding a panel against the touch while the panel is lit.' }, { n: 2, deps: [], text: 'A method comprising: detecting a touch with a panel.' }];
assert.equal(claimGraph([{ ...tw[0], text: tw[0].text }, tw[1]], 'touching').conds[0]?.marker, 'while', 'a condition survives when an event precedes it in the same wording');

// the published site loads the corpus from corpus.json
assert.deepEqual(JSON.parse(readFileSync('corpus.json', 'utf8')), manifest(), 'corpus.json is stale: run npm run manifest');

const front = ['(65) Prior Publication Data US 2009/0241072 A1 Sep. 24, 2009', '(10) Patent No.: US 8,046,721 B2'].map(text => ({ text, section: 'other' }));
assert.equal(parseBiblio(front).docNo, 'US8046721B2', 'a grant is named by its patent number, not its prior publication');

// one version number: package.json, the extractor (shown in the app title) and the changelog agree
assert.equal(JSON.parse(readFileSync('package.json', 'utf8')).version, EXTRACTOR_VERSION, 'package.json and EXTRACTOR_VERSION differ');
assert.ok(readFileSync('CHANGELOG.md', 'utf8').includes(EXTRACTOR_VERSION + ' ·'), `CHANGELOG has no line for ${EXTRACTOR_VERSION}`);

const SQL = await initSqlJs();
const db = openDb(SQL, readFileSync('schema.sql', 'utf8'));
const data = readFileSync('test/out/watering.pdf');
const r = await ingestPdf({ db, pdfjs, data, filename: 'watering.pdf' });
console.log('ingest', JSON.stringify(r));
const again = await ingestPdf({ db, pdfjs, data, filename: 'watering.pdf' });
assert.equal(again.duplicate, true, 're-ingest is a no-op');

const g = getGraph(db, r.id);
const by = k => g.nodes.find(n => n.key === k);
const edge = (a, b, kind) => g.edges.find(e => by(a) && by(b) && e.src === by(a).id && e.dst === by(b).id && e.kind === kind);
console.log('components:', g.nodes.filter(n => n.kind === 'component').map(n => `${n.numeral}=${n.label}`).join(' | '));
console.log('relations:'); for (const e of g.edges.filter(e => !['cooccurs','shown_in','claims'].includes(e.kind))) {
  const s = g.nodes.find(n => n.id === e.src), d = g.nodes.find(n => n.id === e.dst); console.log(`  ${s.key} ${s.label} -${e.kind}-> ${d.key} ${d.label}`); }
console.log('issues:'); for (const i of getIssues(db, r.id)) console.log(`  [${i.severity}] ${i.kind}: ${i.detail}`);

assert.equal(by('N:12').label, 'controller');
assert.ok(by('N:18') && by('N:18').label === 'moisture sensor');
assert.ok(edge('N:10', 'N:12', 'contains'), 'system contains controller');
assert.ok(edge('N:12', 'N:20', 'contains'), 'controller contains processor');
assert.ok(edge('N:12', 'N:24', 'contains'), 'list item: controller contains transceiver');
assert.ok(edge('N:24', 'N:26', 'communicates'), 'transceiver communicates with mobile device');
assert.ok(edge('N:12', 'N:16', 'connected_to'), 'controller coupled to pump');
assert.ok(edge('N:32', 'N:34', 'contains'), 'pot assembly includes pot') ;
assert.ok(edge('N:12', 'N:18', 'connected_to'), 'list inherits relation: coupled to pump AND sensor');
assert.ok(!edge('N:16', 'N:18', 'acts_on'), 'label words must not trigger relations');
assert.ok(!by('N:30') || by('N:30').label === 'hose');
assert.ok(!g.nodes.some(n => n.numeral === '5' || n.numeral === '2' || n.numeral === '30' && n.label.includes('%')), 'units/quantities are not numerals');
assert.ok(getIssues(db, r.id).some(i => i.kind === 'numeral_conflict' && /36/.test(i.detail)), 'numeral 36 conflict flagged');
assert.equal(g.nodes.filter(n => n.kind === 'claim').length, 4);
assert.ok(edge('C:2', 'C:1', 'depends_on'));
assert.ok(edge('C:1', 'N:12', 'claims'));
assert.ok(getIssues(db, r.id).some(i => i.kind === 'description_only' && /battery/.test(i.detail)), 'battery is description-only');
assert.ok(g.nodes.some(n => n.key === 'F:3A') && g.nodes.some(n => n.key === 'F:3B'), 'figure range expanded');
assert.ok(edge('N:34', 'F:2', 'shown_in') || edge('N:32', 'F:2', 'shown_in'));
console.log('metrics', JSON.stringify(listPatents(db)[0]));
writeFileSync('test/out/watering.sqlite', db.export());
console.log('ALL PASSED');
