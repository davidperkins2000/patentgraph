// Rule-based extraction: segmented patent -> { nodes, edges, issues }.
// Pure functions, no I/O. Everything here is deterministic so graphs are comparable.
import { expandFigRange } from './segment.js';

export const EXTRACTOR_VERSION = '0.4.2';

const STOP = new Set(('the a an said this that these those its their his her our each every any all some one two three ' +
  'of to in on at by for from with without within into onto over under between among through via and or nor but if when while ' +
  'wherein whereby which who whom whose is are was were be been being has have had having does do did may can could should would will shall might must ' +
  'also further then thus such as than not no only both either other another same includes include including comprises comprise comprising ' +
  'contains contain containing couples coupled connects connected connecting configured receives receive receiving sends send sending ' +
  'transmits transmit transmitting provides provide providing uses use using used allows allow allowing causes cause causing generates generate ' +
  'about approximately substantially least most than up down per step steps claim claims fig figs figure figures paragraph section page column line lines no number numbers').split(' '));
const ORDINALS = new Set('first second third fourth fifth sixth seventh eighth ninth tenth primary secondary'.split(' '));
const UNIT = /^\s*(?:mm|cm|km|kg|mg|ml|hz|khz|mhz|ghz|ms|sec|seconds?|minutes?|hours?|days?|years?|%|percent|degrees?|°|volts?|amps?|watts?|nm|µm|um|bits?|bytes?|kb|mb|gb|times|fold|or\s+more|or\s+less|to\s+\d|-\d)/i;

const PROTECT = /\b(?:FIGS?|Figs?|e\.g|i\.e|etc|No|vs|cf|U\.S|approx)\./g;
export function sentences(text) {
  const t = text.replace(PROTECT, m => m.replace(/\./g, '\u0001'));
  return t.split(/(?<=[.!?])\s+(?=[A-Z(\[])/).map(s => s.replace(/\u0001/g, '.'));
}

export function normLabel(label) {
  const words = label.toLowerCase().split(' ').filter(w => !ORDINALS.has(w));
  return singular(words.join(' ')).trim();
}
function singular(s) {
  const w = s.split(' ');
  let last = w[w.length - 1] || '';
  if (/ies$/.test(last) && last.length > 4) last = last.slice(0, -3) + 'y';
  else if (/(ss|us|is)$/.test(last)) { /* keep */ }
  else if (/(ches|shes|xes|sses)$/.test(last)) last = last.slice(0, -2);
  else if (/s$/.test(last) && last.length > 3) last = last.slice(0, -1);
  w[w.length - 1] = last;
  return w.join(' ');
}

const NUM_RE = /(?<![\w.\-\/#$])\(?(\d{1,4}[a-z]?)\)?(?![\w\-\/%]|\.\d|,\d)/g;

// find "label NNN" occurrences in one sentence. A plural noun may govern a list ("sensors 12, 14 and 16").
export function findNumerals(sentence, rej = null) {
  const found = [];
  let lastLabel = null, lastEnd = -1;
  for (const m of sentence.matchAll(NUM_RE)) {
    const numeral = m[1];
    const start = m.index, end = m.index + m[0].length;
    if (/(?:\bFIGS?\.?|\bFigures?|\bclaims?)\s*(?:\d+[A-Za-z]?\s*(?:,|and|or|-|–|to|through)\s*)*\(?$/i.test(sentence.slice(0, start + (m[0].startsWith('(') ? 1 : 0)))) continue; // figure/claim numbers are not components
    if (UNIT.test(sentence.slice(end))) { rej?.push({ numeral, reason: 'followed by a unit/quantity word', start, end }); continue; }
    if (/^(19|20)\d\d$/.test(numeral) && !m[0].startsWith('(')) { rej?.push({ numeral, reason: 'looks like a year', start, end }); continue; }
    const before = sentence.slice(0, start);
    let label = backLabel(before);
    let labelStart = label ? Math.max(0, before.toLowerCase().lastIndexOf(label.split(' ')[0], before.length) ) : start;
    if (label) { const i = before.toLowerCase().lastIndexOf(label); if (i >= 0) labelStart = i; }
    if (!label && lastLabel && /^[\s,;]*(?:and|or)?\s*$/.test(sentence.slice(lastEnd, start))) { label = lastLabel; labelStart = start; } // list continuation
    if (!label) { rej?.push({ numeral, reason: 'no noun phrase before it', start, end }); continue; }
    found.push({ numeral, label, start, end, labelStart });
    lastLabel = label; lastEnd = end;
  }
  return found;
}

function backLabel(before) {
  const toks = before.replace(/\($/, '').trimEnd().split(/\s+/);
  const out = [];
  for (let i = toks.length - 1; i >= 0 && out.length < 4; i--) {
    let tk = toks[i];
    const endsPunct = /[,;:.)]$/.test(tk);
    if (endsPunct && out.length > 0) break;
    if (endsPunct && out.length === 0) break;
    const clean = tk.replace(/^[("'\[]+|[)"'\],;:.]+$/g, '');
    if (!clean || /\d/.test(clean) || STOP.has(clean.toLowerCase()) || !/^[A-Za-z][A-Za-z\-\/]*$/.test(clean)) break;
    out.unshift(clean.toLowerCase());
    if (/^[("\[]/.test(tk)) break;
  }
  while (out.length && (STOP.has(out[0]) || out[0].length < 2)) out.shift();
  return out.join(' ');
}

const REL = [
  ['contains', /\b(?:compris\w*|includ\w*|contain\w*|has|have|having|incorporat\w*|houses?|housing|consist\w* of|equipped with|provided with|formed? of)\b/, false],
  ['connected_to', /\b(?:coupl\w*|connect\w*|attach\w*|mount\w*|secur\w*|fasten\w*|adjacent|engag\w*|abut\w*|adjoin\w*|between)\b/, false],
  ['communicates', /\b(?:communicat\w*|transmit\w*|send\w*|receiv\w*|signals?|over|via)\b/, false],
  ['acts_on', /\b(?:control\w*|driv\w*|actuat\w*|operat\w*|process\w*|stor\w*|generat\w*|output\w*|detect\w*|sens\w*|measur\w*|monitor\w*|display\w*|activat\w*|regulat\w*|supplie?s?|configured to)\b/, false],
];
const PART_OF = /^[\s,]*(?:\)\s*)?(?:of|in|within|inside|on)\s+(?:the|a|an|said)\b/;

function relate(gap) {
  if (gap.length > 110) return null;
  const g = gap.toLowerCase();
  if (PART_OF.test(g) && !/\b(?:compris|includ|coupl|connect)/.test(g)) return { kind: 'contains', reverse: true, confidence: 0.7 };
  for (const [kind, re] of REL) {
    if (re.test(g)) {
      const passive = /\b\w+(?:ed|en)\s+by\b/.test(g);
      return { kind, reverse: passive, confidence: kind === 'contains' ? 0.8 : 0.7 };
    }
  }
  return null;
}

function snippet(sentence, max = 220) { return sentence.length > max ? sentence.slice(0, max - 1) + '…' : sentence; }

export function extractGraph({ paragraphs, claims, captions }) {
  const nodes = new Map();      // key -> node
  const edges = new Map();      // `${src}|${dst}|${kind}` -> edge
  const issues = [];
  const labelVotes = new Map(); // numeral -> Map(label -> count)
  const sectionCount = new Map();
  const body = paragraphs.filter(p => ['summary', 'drawings', 'description'].includes(p.section));

  const addNode = (key, kind, props = {}) => {
    if (!nodes.has(key)) nodes.set(key, { key, kind, label: null, label_norm: null, head: null, numeral: null, mentions: 0, first_para: null, attrs: {}, ...props });
    return nodes.get(key);
  };
  const addEdge = (src, dst, kind, confidence, evidence, method = 'rule') => {
    if (src === dst) return;
    const k = `${src}|${dst}|${kind}`;
    let e = edges.get(k);
    if (!e) { e = { src, dst, kind, weight: 0, confidence, method, evidence: [] }; edges.set(k, e); }
    e.weight += 1; e.confidence = Math.max(e.confidence, confidence);
    if (evidence && e.evidence.length < 3) e.evidence.push(evidence);
  };

  // pass 1: numerals -> label votes, per sentence structure kept for pass 2
  const sentRecords = [];
  for (const p of body) {
    let figContext = new Set();
    sentences(p.text).forEach((s, si) => {
      const figs = new Set();
      for (const m of s.matchAll(/FIGS?\.?\s*(\d+[A-Za-z]?)(?:\s*(?:-|–|to|through|and|,)\s*(?:FIG\.?\s*)?(\d+[A-Za-z]?))?/gi)) {
        expandFigRange(m[1].toUpperCase(), m[2] && m[2].toUpperCase()).forEach(f => figs.add(f));
      }
      if (figs.size) figContext = figs;
      const nums = p.section === 'drawings' ? [] : findNumerals(s);
      for (const n of nums) {
        if (!labelVotes.has(n.numeral)) labelVotes.set(n.numeral, new Map());
        const v = labelVotes.get(n.numeral); v.set(n.label, (v.get(n.label) || 0) + 1);
      }
      sentRecords.push({ p, s, nums, figs: new Set(figContext) });
    });
  }

  // canonical label per numeral: most votes; tie -> longest; keep all aliases
  const canon = new Map();
  for (const [numeral, votes] of labelVotes) {
    const ranked = [...votes.entries()].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length);
    canon.set(numeral, ranked[0][0]);
    if (ranked.length > 1) {
      const norms = new Set(ranked.map(([l]) => normLabel(l)));
      if (norms.size > 1 && ranked.some(([l, c]) => c >= 1)) {
        issues.push({ kind: 'numeral_conflict', severity: 'warn', nodeKey: `N:${numeral}`,
          detail: `Numeral ${numeral} is used for different things: ${ranked.map(([l, c]) => `"${l}" ×${c}`).join(', ')}` });
      }
    }
  }
  for (const [numeral, label] of canon) {
    const n = addNode(`N:${numeral}`, 'component', { label, label_norm: normLabel(label), head: normLabel(label).split(' ').pop(), numeral });
    n.attrs.aliases = [...labelVotes.get(numeral).keys()].filter(l => l !== label);
  }

  // figures
  for (const [id, cap] of captions) addNode(`F:${id}`, 'figure', { label: `FIG. ${id}`, label_norm: `fig ${id.toLowerCase()}`, head: 'figure', attrs: { caption: cap } });

  // pass 2: mentions, relations, figure membership
  for (const { p, s, nums, figs } of sentRecords) {
    for (const n of nums) {
      const node = nodes.get(`N:${n.numeral}`);
      node.mentions++;
      if (node.first_para === null) node.first_para = p.ordinal;
      for (const f of figs) {
        const fk = `F:${f}`;
        if (!nodes.has(fk)) addNode(fk, 'figure', { label: `FIG. ${f}`, label_norm: `fig ${f.toLowerCase()}`, head: 'figure', attrs: { caption: null } });
        addEdge(node.key, fk, 'shown_in', 0.6, { para: p.ordinal, text: snippet(s) });
      }
    }
    for (let i = 0; i + 1 < nums.length; i++) {
      const a = nums[i], b = nums[i + 1];
      if (a.numeral === b.numeral) continue;
      const gap = s.slice(a.end, b.labelStart);
      const rel = /,\s*(?:the|a|an|said|and|which|wherein|while|when)\b|[;:]/i.test(gap) ? null : relate(gap);
      const A = `N:${a.numeral}`, B = `N:${b.numeral}`;
      const ev = { para: p.ordinal, text: snippet(s) };
      if (rel) {
        const [src, dst] = rel.reverse ? [B, A] : [A, B];
        addEdge(src, dst, rel.kind, rel.confidence, ev);
        // "A comprises/is coupled to B, C and D": list items after B inherit the relation from A
        if (!rel.reverse) {
          for (let j = i + 2; j < nums.length; j++) {
            const g2 = s.slice(nums[j - 1].end, nums[j].labelStart);
            if (!/^[\s,]*(?:and|or)?\s*(?:the|a|an|said|one or more)?\s*$/i.test(g2)) break;
            addEdge(A, `N:${nums[j].numeral}`, rel.kind, rel.confidence - 0.05, ev);
          }
        }
      } else {
        addEdge(A, B, 'cooccurs', 0.3, ev);
      }
    }
  }

  // claims
  const compList = [...nodes.values()].filter(n => n.kind === 'component');
  const claimNos = new Set(claims.map(c => c.n));
  for (const c of claims) {
    const cn = addNode(`C:${c.n}`, 'claim', { label: `Claim ${c.n}`, label_norm: `claim ${c.n}`, head: 'claim', attrs: { ctype: c.ctype, independent: c.independent, deps: c.deps, text: c.text } });
    for (const d of c.deps) {
      if (!claimNos.has(d) || d >= c.n) issues.push({ kind: 'claim_ref', severity: 'warn', nodeKey: cn.key, detail: `Claim ${c.n} refers to claim ${d}${claimNos.has(d) ? ' (a later claim)' : ' (not found)'}` });
      else addEdge(cn.key, `C:${d}`, 'depends_on', 1, null);
    }
    const lower = ' ' + c.text.toLowerCase().replace(/[^a-z0-9\- ]/g, ' ').replace(/\s+/g, ' ') + ' ';
    const numsInClaim = new Set([...c.text.matchAll(NUM_RE)].map(m => m[1]));
    for (const comp of compList) {
      const hit = numsInClaim.has(comp.numeral) && lower.includes(` ${comp.label_norm.split(' ').pop()}`) ||
                  comp.label_norm.length > 2 && (lower.includes(` ${comp.label_norm} `) || lower.includes(` ${comp.label_norm}s `) || lower.includes(` ${comp.label} `));
      if (hit) { addEdge(cn.key, comp.key, 'claims', 0.8, { para: null, text: snippet(c.text, 160) }); comp.attrs.in_claims = true; }
    }
  }
  if (claims.length) for (const comp of compList) {
    if (!comp.attrs.in_claims) issues.push({ kind: 'description_only', severity: 'info', nodeKey: comp.key, detail: `"${comp.label}" (${comp.numeral}) appears in the description but no claim` });
  }

  // same label, several numerals (info only: legitimate for "sensors 12, 14")
  const byNorm = new Map();
  for (const c of compList) { if (!byNorm.has(c.label)) byNorm.set(c.label, []); byNorm.get(c.label).push(c.numeral); }
  for (const [label, ns] of byNorm) if (ns.length > 1 && !/^(first|second|third)/.test(label))
    issues.push({ kind: 'label_multi_numeral', severity: 'info', nodeKey: `N:${ns[0]}`, detail: `"${label}" carries several numerals: ${ns.join(', ')}` });

  return { nodes: [...nodes.values()], edges: [...edges.values()], issues };
}

// for the Inspect tab and tools/check: what the numeral finder sees in a block of text
export function inspectText(text) {
  return sentences(text).map(s => { const rejected = []; const found = findNumerals(s, rejected); return { text: s, found, rejected }; });
}
