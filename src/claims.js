// Claims graph: claim text -> structural elements (nodes) and references back to them. PURE.
// Uses English grammar and claim-drafting conventions only: no word list taken from any one patent.
// The only per-patent knowledge is a lexicon learned from the same document (which words act as verbs or nouns).
// Principles:
//  1 completeness  every claim word is accounted for: node, reference, edge, definition, condition or drafting scaffold
//  2 fidelity      only what the claim recites; the description never adds to the claims graph
//  3 nodes         structural or tangible things, even if abstract; processes and operations never are
//  4 edges         the words between two elements relate them: verb, prepositions, direction, condition
//  5 identity      "a X" introduces, "the/said X" refers back to that same node; ambiguity is flagged, not guessed
//  6 definitions   "X is a Y" makes Y a definition of X, not a new element; "with which ..." qualifies it
//  7 dependency    a dependent claim inherits its parent's graph and only adds or narrows
//  8 order         order of recitation is recorded; it is not assumed to be the order of performance
//  9 provenance    every element points to its claim and exact span
// 10 conditions   "if/when/while ..." opens a condition on the step it belongs to
// 11 events        a verbal noun the claims use as a bare singular ("detecting contact with") names an event: edge wording, never a node
// A clause that opens with a verb and no subject is a method step; "the moving" refers back to that step.
// diagnose() rebuilds each claim from its graph alone and compares it with the original.

const CLOSED = new Set((
  'a an the said each every any all some no not one two several plurality this that these those its their it they such another other ' +
  'of to in on at by for from with without within into onto over under between among through via across along about above below upon after before during against toward towards around behind beyond near off out per than like ' +
  'and or nor but if when while whereby wherein whereupon where which who whom whose so then thus whether until unless because as ' +
  'is are was were be been being has have had does do did may can could should would will shall might must').split(' '));

// determiners: longest first. intro = introduces an element, ref = refers back to one
const DET = [
  ['intro', 'a plurality of'], ['intro', 'one or more'], ['intro', 'at least one'], ['intro', 'two or more'], ['intro', 'plurality of'], ['intro', 'a'], ['intro', 'an'],
  ['ref', 'the one or more'], ['ref', 'said one or more'], ['ref', 'the at least one'], ['ref', 'the plurality of'], ['ref', 'said plurality of'], ['ref', 'the'], ['ref', 'said'],
].map(([kind, s]) => ({ kind, w: s.split(' ') }));
const detAt = (toks, i) => DET.find(d => d.w.every((w, k) => toks[i + k]?.lw === w));

// statutory category of the claim itself: never an element (principle 3)
const CATEGORY = /^(?:method|process|use)$/;

// drafting conventions that structure a claim but carry no content
const SCAFFOLD = [
  /\b(?:of|according to|as claimed in|as defined in|as recited in|as set forth in|in accordance with)\s+(?:any\s+(?:one\s+)?of\s+)?claims?\s+\d+(?:\s*(?:-|to|or|and|,)\s*\d+)*/gi,
  /\b(?:further\s+)?(?:comprising|comprises|including|includes)\s*:/gi,
  /\bfurther\s+comprising\b/gi,
  /\b(?:wherein|whereby|characteri[sz]ed\s+in\s+that|consisting(?:\s+essentially)?\s+of)\b/gi,
  /;\s*and\b/gi,
];

export function tokenize(text) {
  return [...text.matchAll(/[A-Za-z][A-Za-z\-\/']*|\d+|[^\sA-Za-z\d]/g)].map(m => ({ w: m[0], lw: m[0].toLowerCase(), at: m.index, word: /^[A-Za-z\d]/.test(m[0]) }));
}

export const singular = w => /ies$/.test(w) && w.length > 4 ? w.slice(0, -3) + 'y' : /(?:ss|us|is)$/.test(w) ? w : /(?:ches|shes|xes)$/.test(w) ? w.slice(0, -2) : /s$/.test(w) && w.length > 3 ? w.slice(0, -1) : w;
const norm = words => words.map((w, i) => i === words.length - 1 ? singular(w) : w).join(' ');

// learned from the document itself: can a word act as a verb, can it end a noun phrase
export function lexicon(text) {
  const t = text.toLowerCase(), verb = new Set(), noun = new Set();
  for (const m of t.matchAll(/\b([a-z]{3,})(?:ing|ed)\b/g)) { verb.add(m[1]); verb.add(m[1] + 'e'); }
  for (const m of t.matchAll(/\b(?:to|may|can|will|shall|must|should|could|would)\s+([a-z]{3,})\b/g)) verb.add(m[1]);
  for (const m of t.matchAll(/\b(?:a|an|the|said)\s+([a-z][a-z\-]*)/g)) noun.add(singular(m[1]));
  const stem = w => [w, w.replace(/s$/, ''), w.replace(/es$/, '')];
  return { isVerb: w => stem(w).some(s => verb.has(s)), isNoun: w => noun.has(singular(w)) };
}

const content = x => x && x.word && !CLOSED.has(x.lw) && !/^\d/.test(x.w);

// a countable thing takes a determiner; a word the document inflects as a verb ("contacting") that the claims also
// use bare before "with"/"between" ("continuous contact with") names an event (principle 11)
export function events(claims, docText) {
  const doc = docText.toLowerCase(), out = new Set();
  const verbal = w => new RegExp(`\\b(?:${w}(?:ing|ed)|${w.replace(/e$/, '')}(?:ing|ed))\\b`).test(doc);
  for (const c of claims) {
    const t = tokenize(c.text);
    t.forEach((x, i) => {
      if (!content(x) || /(?:ing|ed|s)$/.test(x.lw) || !/^(?:with|between)$/.test(t[i + 1]?.lw) || !verbal(x.lw)) return;
      let j = i - 1; while (j >= 0 && content(t[j]) && !/ing$/.test(t[j].lw)) j--; // skip adjectives
      if (j >= 0 && !detAt(t, j) && !/^(?:a|an|the|said|of|more|one)$/.test(t[j].lw)) out.add(x.lw);
    });
  }
  return out;
}

// the words of a noun phrase starting at token j; stops where a clause or verb begins
function nounPhrase(toks, j, lex, role) {
  const out = [];
  for (; j < toks.length && !role[j]; j++) {
    const t = toks[j], next = toks[j + 1];
    if (t.w === ',' && out.length && content(next) && content(toks[j + 2]) && !/ing$/.test(next.lw)) { out.push(t); continue; } // "a graphical, interactive object"
    if (!content(t)) break;
    if (/ing$/.test(t.lw) && t.lw.length > 5 && (out.length || detAt(toks, j + 1) || (!content(next) && !lex.isNoun(t.lw)))) break; // "location corresponding to", "the moving the image"
    if (/ed$/.test(t.lw) && t.lw.length > 4 && !content(next) && !lex.isNoun(t.lw)) break; // "modules stored in"
    if (out.length && lex.isVerb(t.lw) && !lex.isNoun(t.lw)) break; // "a user interacts", "the cues comprise"
    out.push(t);
  }
  while (out.length && out.at(-1).w === ',') out.pop();
  return out;
}

function resolve(words, pool) {
  // hyphenation is spelling, not meaning: "touch sensitive display" = "touch-sensitive display"
  const flat = w => norm(w).replace(/-/g, ' '), key = flat(words);
  const hits = pool.filter(n => flat(n.words) === key || flat(n.words).endsWith(' ' + key));
  const exact = hits.filter(n => flat(n.words) === key);
  const use = exact.length ? exact : hits;
  if (!use.length) return { node: null, reason: 'no antecedent' };
  const labels = [...new Set(use.map(n => n.label_norm))];
  if (labels.length > 1) return { node: null, reason: 'ambiguous: ' + labels.join(' / ') };
  return { node: use.at(-1) };
}

// claims: [{ n, deps, text }]; docText: whole patent, for the lexicon
export function claimGraph(claims, docText = '') {
  const lex = lexicon(docText + ' ' + claims.map(c => c.text).join(' '));
  const byClaim = new Map(), nodes = [], refs = [], issues = [], ev = events(claims, docText);
  const lineage = n => { const c = claims.find(x => x.n === n); return c ? [...c.deps.flatMap(lineage), n] : []; };
  for (const c of claims) {
    const toks = tokenize(c.text), role = new Array(toks.length).fill(null), elems = [], own = [];
    for (const re of SCAFFOLD) for (const m of c.text.matchAll(re)) toks.forEach((t, i) => { if (t.at >= m.index && t.at < m.index + m[0].length) role[i] = 'scaffold'; });
    const scope = [...new Set(c.deps.flatMap(lineage))].flatMap(n => byClaim.get(n)?.own || []);
    for (let i = 0; i < toks.length; i++) {
      if (role[i]) continue;
      let d = detAt(toks, i);
      if (!d) {
        const prev = toks[i - 1];
        if (!((!prev || prev.w === ';' || prev.w === ':') && content(toks[i]))) continue;
        d = { kind: 'intro', w: [], bare: true };
      }
      const start = i + d.w.length;
      let np = nounPhrase(toks, start, lex, role);
      // a bare list item ("; memory;") is an element only if the whole item is the noun phrase: "; continuously moving" is not
      if (d.bare && !/^[;:,.]$/.test(toks[start + np.length]?.w ?? '.')) continue;
      // a reference is the longest leading part that has an antecedent: "the display results in" -> "the display"
      if (d.kind === 'ref' && np.length > 1) {
        const pool = [...scope, ...own], wordsOf = x => x.filter(t => t.word).map(t => t.lw);
        for (let k = np.length; k > 1; k--) if (resolve(wordsOf(np.slice(0, k)), pool).node) { np = np.slice(0, k); break; }
      }
      // "the moving" names an operation, not a thing: it refers back to a method step (resolved in pass 2)
      const ing = t => t && content(t) && /ing$/.test(t.lw) && t.lw.length > 5;
      if (d.kind === 'ref' && (!np.length ? ing(toks[start]) : ing(np[0]) && !resolve(np.filter(t => t.word).map(t => t.lw), [...scope, ...own]).node)) {
        const t = toks[start], e = { kind: 'stepref', claim: c.n, at: [toks[i].at, t.at + t.w.length], det: d.w.join(' '), words: [t.lw], tok: [i, start + 1] };
        elems.push(e); for (let k = i; k <= start; k++) role[k] = 'ref';
        i = start; continue;
      }
      if (!np.length) continue;
      // an event is not an element: leave its words, determiner included, to the edge (principle 11)
      if (ev.has(singular(np.at(-1).lw))) { i = start + np.length - 1; continue; }
      const end = start + np.length, words = np.filter(t => t.word).map(t => t.lw);
      const at = [toks[i].at, np.at(-1).at + np.at(-1).w.length], det = d.w.join(' '), tok = [i, end];
      if (CATEGORY.test(words.at(-1))) {
        for (let k = i; k < end; k++) role[k] = 'scaffold';
        if (/^(?:of|for)$/.test(toks[end]?.lw)) role[end] = 'scaffold';
      } else if (d.kind === 'intro') {
        const node = { id: `${c.n}.${own.length + 1}`, claim: c.n, label: np.map(t => t.w).join(' ').replace(/ ,/g, ','), label_norm: norm(words), words, at };
        if ([...scope, ...own].some(n => n.label_norm === node.label_norm)) issues.push({ claim: c.n, kind: 'reintroduced', detail: `"${det} ${node.label}" introduced again` });
        own.push(node); nodes.push(node);
        elems.push({ kind: 'node', at, det, node, tok });
        for (let k = i; k < end; k++) role[k] = 'node';
      } else {
        const r = resolve(words, [...scope, ...own]);
        const ref = { claim: c.n, at, det, words, node: r.node, reason: r.reason };
        refs.push(ref); elems.push({ kind: 'ref', ...ref, tok });
        for (let k = i; k < end; k++) role[k] = 'ref';
      }
      i = end - 1;
    }
    for (let i = 0; i < toks.length; i++) {
      if (role[i] !== 'scaffold') continue;
      let j = i; while (role[j + 1] === 'scaffold') j++;
      elems.push({ kind: 'scaffold', at: [toks[i].at, toks[j].at + toks[j].w.length], text: c.text.slice(toks[i].at, toks[j].at + toks[j].w.length) });
      i = j;
    }
    elems.sort((a, b) => a.at[0] - b.at[0]);
    byClaim.set(c.n, { own, elems, toks, role, steps: [], lineage: [...new Set(c.deps.flatMap(lineage))] });
  }
  const { steps, edges, conds } = relate(claims, byClaim, lineage, lex);
  return { nodes: nodes.filter(n => n.kind !== 'definition'), definitions: nodes.filter(n => n.kind === 'definition'), refs, issues, byClaim, steps, edges, conds };
}

// pass 2: the words between element mentions become edges, definitions and conditions (principles 4, 6, 10)
const MARKER = /^(?:if|when|whenever|while|until|unless|upon|once)$/;
const RELATIVE = /^(?:which|that|whom|whose|where)$/;
const COPULA = /^(?:is|are|be|being)$/;
const CLAUSE_END = /^[;:.]$/;
const OPENS_BODY = /\b(?:comprising|comprises|including|includes|consisting|characteri[sz]ed|wherein)\b/i;

// a connector's words sorted by grammatical function; rest = content words the graph holds only as free text
function classify(words, lex) {
  const out = { marker: null, relative: false, copula: false, verb: [], manner: [], preps: [], rest: [] };
  words.forEach((t, k) => {
    const w = t.lw;
    if (!out.marker && MARKER.test(w)) out.marker = w; // anywhere: an event before it leaves no element to split on
    else if (RELATIVE.test(w) && k <= 1) { out.relative = true; out.preps.push(w); }
    else if (COPULA.test(w)) { out.copula = true; out.verb.push(w); }
    else if (CLOSED.has(w)) out.preps.push(w);
    else if (/ly$/.test(w) && w.length > 4) out.manner.push(w);
    else if (lex.isVerb(w) || (/(?:ing|ed)$/.test(w) && w.length > 4)) out.verb.push(w);
    else out.rest.push(w);
  });
  return out;
}

function relate(claims, byClaim, lineage, lex) {
  const steps = [], edges = [], conds = [];
  const idOf = e => !e ? null : e.kind === 'node' || e.kind === 'def' ? e.node.id : e.kind === 'ref' ? e.node?.id ?? `?${e.words.join(' ')}` : e.step?.id ?? null;
  for (const c of claims) {
    const st = byClaim.get(c.n), { toks, role, elems } = st, starts = new Map();
    for (const e of elems) if (e.tok) starts.set(e.tok[0], e);
    const pool = () => [...new Set(c.deps.flatMap(lineage))].flatMap(n => byClaim.get(n)?.steps || []).concat(st.steps);
    let preamble = !c.deps.length && OPENS_BODY.test(c.text), cl, run = [];
    // head = what the clause is about: its step, else its subject (first element); undefined until known, null if free text
    const reset = () => { cl = { prev: null, head: undefined, part: null, step: null, cond: null, qual: null }; };
    reset();
    const flush = next => {
      while (run.length && !run[0].word) run.shift();
      while (run.length && !run.at(-1).word) run.pop();
      const words = run.filter(t => t.word), raw = run.length ? c.text.slice(run[0].at, run.at(-1).at + run.at(-1).w.length) : '';
      const at = run.length ? [run[0].at, run.at(-1).at + run.at(-1).w.length] : null;
      run = [];
      if (!words.length) return;
      const k = classify(words, lex);
      // principle 4, attachment by grammar, never by guessing nearness:
      //   condition marker   -> from the step it conditions; opens a clause with its own subject
      //   relative pronoun   -> from the element it follows; opens a clause with its own subject ("with which a user ...")
      //   participle         -> from the element it follows ("a location corresponding to", "modules stored in");
      //                         "and"/"or" + participle -> from the same element as the participle before ("... and configured for")
      //   finite verb, "is a", other prepositions -> from the clause head ("the moving ... results in", "detecting a contact ... at")
      //   "of"               -> from the element it follows ("movement of the contact")
      // a participle modifies the element before it only when it opens the connector: "in response to detecting" does not
      const opener = words.find(t => !/^(?:and|or)$/.test(t.lw));
      const participle = opener && k.verb.includes(opener.lw) && !COPULA.test(opener.lw) && /(?:ing|ed)$/.test(opener.lw);
      const head = () => cl.head ?? null;
      let src;
      if (k.marker) {
        cl.cond = { id: `${c.n}.c${conds.filter(x => x.claim === c.n).length + 1}`, claim: c.n, marker: k.marker, step: cl.step?.id ?? null, at };
        conds.push(cl.cond); if (cl.step) cl.step.conds.push(cl.cond.id);
        src = cl.step?.id ?? null;
        cl.prev = null; cl.part = null; cl.head = words.length === 1 ? undefined : null; // "while continuous contact ..." has a free-text subject
      } else if (k.relative) {
        src = idOf(cl.prev); if (cl.prev) cl.qual = src;
        cl.prev = null; cl.part = null; cl.head = words.length <= 2 ? undefined : null;
      } else if (participle && !(cl.step && !cl.prev)) {
        src = /^(?:and|or)$/.test(words[0].lw) && cl.part !== null ? cl.part : idOf(cl.prev); cl.part = src;
      } else if (words[0].lw === 'of') src = idOf(cl.prev);
      else src = head();
      const kind = k.relative ? 'qualification' : k.copula && words.every(t => COPULA.test(t.lw)) && next?.kind === 'node' ? 'definition' : k.verb.length ? 'operation' : 'relation';
      if (kind === 'definition') { next.kind = 'def'; next.node.kind = 'definition'; next.node.of = src; }
      // a clause that opens with a verb and no subject is a method step
      if (!preamble && !cl.prev && !cl.step && !k.marker && kind === 'operation' && k.verb.some(w => !COPULA.test(w))) {
        // the step's verb is the first verb of the clause, with the adverbs before it: "to continuously move" -> move;
        // words before it name what performs the step: "means for displaying", "instructions to display"
        const v = words.findIndex(t => k.verb.includes(t.lw) && !COPULA.test(t.lw));
        const before = words.slice(0, v).filter(t => !CLOSED.has(t.lw));
        cl.step = { id: `${c.n}.s${st.steps.length + 1}`, claim: c.n, order: st.steps.length + 1, verb: words[v].lw,
          manner: before.filter(t => k.manner.includes(t.lw)).map(t => t.lw), by: before.filter(t => !k.manner.includes(t.lw)).map(t => t.lw).join(' '), text: raw, conds: [], at };
        st.steps.push(cl.step); steps.push(cl.step);
        src = null; cl.head = cl.step.id; // the step's actor is implicit; the step heads its clause
      }
      const edge = { id: `${c.n}.e${edges.filter(x => x.claim === c.n).length + 1}`, claim: c.n, order: edges.filter(x => x.claim === c.n).length + 1, kind,
        src, dst: idOf(next), text: raw, ...k, step: cl.step?.id ?? null, cond: cl.cond?.id ?? null, qual: cl.qual, preamble, at };
      edges.push(edge); elems.push({ kind: 'edge', at, text: raw, edge });
    };
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i], e = starts.get(i);
      if (role[i] === 'scaffold' || (!role[i] && CLAUSE_END.test(t.w))) {
        flush(null); reset();
        if (role[i] === 'scaffold' && OPENS_BODY.test(t.w)) preamble = false;
        continue;
      }
      if (e) {
        if (e.kind === 'stepref') {
          const s = pool().filter(s => s.verb.split(' ').includes(e.words[0]) || s.text.toLowerCase().split(/\s+/).includes(e.words[0])).at(-1);
          e.step = s || null; e.reason = s ? null : 'no antecedent step';
        }
        // "the moving the unlock image": an element straight after a step reference is that step's object
        if (cl.prev?.kind === 'stepref' && !run.some(t => t.word)) {
          const at = [e.at[0], e.at[0]], n = edges.filter(x => x.claim === c.n).length + 1;
          const edge = { id: `${c.n}.e${n}`, claim: c.n, order: n, kind: 'object', src: idOf(cl.prev), dst: idOf(e), text: '', marker: null, relative: false, copula: false, verb: [], manner: [], preps: [], rest: [], step: cl.step?.id ?? null, cond: cl.cond?.id ?? null, qual: cl.qual, preamble, at };
          edges.push(edge); elems.push({ kind: 'edge', at, text: '', edge });
        } else flush(e);
        cl.prev = e; if (cl.head === undefined) cl.head = idOf(e);
        i = e.tok[1] - 1; continue;
      }
      if (!role[i]) run.push(t);
    }
    flush(null);
    elems.sort((a, b) => a.at[0] - b.at[0]);
  }
  return { steps, edges, conds };
}

// the claim as a drawable graph: only structural elements are vertices. A step is not one: its object (the first
// element it reaches) carries its relations, and the step's wording becomes their label ("detecting a contact with … at").
// A dependent claim shows its parents' graph, marked inherited (principle 7).
export function view(cg, n) {
  const all = new Map(cg.nodes.concat(cg.definitions).map(x => [x.id, x]));
  const nodes = new Map(), links = [], object = new Map(), lead = new Map();
  const add = (id, inherited) => {
    if (!nodes.has(id)) {
      const x = all.get(id);
      nodes.set(id, { id, label: x ? x.label : id.slice(1), kind: !x ? 'unresolved' : x.kind === 'definition' ? 'definition' : 'element', inherited, notes: [] });
    }
    if (!inherited) nodes.get(id).inherited = false;
    return nodes.get(id);
  };
  const isStep = id => /\.s\d+$/.test(id || '');
  for (const m of [...(cg.byClaim.get(n)?.lineage || []), n]) {
    const c = cg.byClaim.get(m); if (!c) continue;
    const inherited = m !== n;
    for (const x of c.own) add(x.id, inherited);
    for (const e of cg.edges.filter(e => e.claim === m)) {
      const cond = e.cond ? cg.conds.find(x => x.id === e.cond) : null;
      let src = e.src, dst = e.dst, text = e.text;
      const step = isStep(src) ? src : (!src && e.step && !object.has(e.step) ? e.step : null);
      if (isStep(dst)) { const target = dst; dst = object.get(dst) ?? null; text = `${text} ${cg.steps.find(s => s.id === target).verb}`; }
      if (step) {
        src = object.get(step) ?? null;
        if (!src && dst) { // the lead-in: reaches the step's object
          object.set(step, dst); lead.set(step, text); add(dst, inherited);
          continue;
        }
        const key = `${step}|${e.cond}`, said = lead.get(key) ?? lead.get(step);
        if (src && src === dst) { lead.set(key, [said, text].filter(Boolean).join(' … ')); continue; } // restates the object, within this clause
        if (src) text = [said, text].filter(Boolean).join(' … ');
      } else if (isStep(src)) src = object.get(src) ?? null;
      if (src && dst) { add(src, inherited); add(dst, inherited); links.push({ source: src, target: dst, label: text, order: links.length + 1, kind: e.kind, cond: cond?.marker ?? null, inherited, claim: m, step: e.step, condId: e.cond }); continue; }
      if (!text) continue;
      // wording with only one end: trails the link of the same clause, else it is a note on the element
      const last = links.filter(l => l.claim === m && l.step === e.step && l.condId === e.cond).at(-1), on = src || dst || object.get(e.step);
      if (!src && !dst && last) last.label += ` … ${text}`;
      else if (on) add(on, inherited).notes.push(text);
    }
    // a step that only reaches its object ("unlocking the device") stays visible as a note on it
    for (const s of c.steps) { const o = object.get(s.id); if (o && !links.some(l => l.label.startsWith(lead.get(s.id)))) nodes.get(o).notes.push(lead.get(s.id)); }
  }
  return { nodes: [...nodes.values()], links };
}

// text of a claim generated from its graph alone, in recitation order
export function rebuild(cg, n) {
  return (cg.byClaim.get(n)?.elems || []).map(e =>
    e.kind === 'node' || e.kind === 'def' ? `${e.det} ${e.node.label}` :
    e.kind === 'stepref' ? `${e.det} ${e.words[0]}` :
    e.kind === 'ref' ? `${e.det} ${(e.node ? e.node.words.slice(-e.words.length) : e.words).join(' ')}` :
    e.text).join(' … ').replace(/\s+/g, ' ').trim();
}

// compare a claim with its rebuild. opaque = share of claim words the graph holds only as free text (edge words of no known function)
export function diagnose(claim, cg) {
  const orig = tokenize(claim.text).filter(t => t.word), rebuilt = tokenize(rebuild(cg, claim.n)).filter(t => t.word);
  const a = orig.map(t => singular(t.lw)), b = rebuilt.map(t => singular(t.lw));
  const L = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const keptA = new Array(a.length).fill(false), keptB = new Array(b.length).fill(false);
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) { keptA[i] = keptB[j] = true; i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++;
  }
  // original claim with the words the graph failed to reproduce in ⟦ ⟧
  let marked = '', pos = 0;
  orig.forEach((t, i) => {
    marked += claim.text.slice(pos, t.at);
    if (!keptA[i] && (i === 0 || keptA[i - 1])) marked += '⟦';
    marked += t.w; pos = t.at + t.w.length;
    if (!keptA[i] && (i === orig.length - 1 || keptA[i + 1])) marked += '⟧';
  });
  marked += claim.text.slice(pos);
  const own = cg.byClaim.get(claim.n);
  return {
    words: a.length,
    accounted: a.length ? Math.round(100 * keptA.filter(Boolean).length / a.length) : 100,
    missing: orig.filter((_, i) => !keptA[i]).map(t => t.lw),
    added: rebuilt.filter((_, j) => !keptB[j]).map(t => t.lw),
    opaque: a.length ? Math.round(100 * own.elems.filter(e => e.kind === 'edge').reduce((s, e) => s + e.edge.rest.length, 0) / a.length) : 0,
    unresolved: own.elems.filter(e => (e.kind === 'ref' && !e.node) || (e.kind === 'stepref' && !e.step)).map(e => `${e.det} ${e.words.join(' ')} (${e.reason})`),
    nodes: own.own.filter(n => n.kind !== 'definition').map(n => n.label),
    definitions: own.own.filter(n => n.kind === 'definition').map(n => n.label),
    edges: own.elems.filter(e => e.kind === 'edge').map(e => e.edge),
    marked,
    rebuilt: rebuild(cg, claim.n),
  };
}
