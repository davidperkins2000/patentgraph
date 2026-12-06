// Paragraphs -> sections, claims, figure captions, bibliographic bits.

const HEADINGS = [
  ['field', /^(technical\s+)?field(\s+of\s+the\s+(invention|disclosure|technology))?\.?$/i],
  ['background', /^(background|description\s+of\s+(the\s+)?related\s+art|related\s+art|prior\s+art)\b.*$/i],
  ['summary', /^(summary|brief\s+summary|disclosure\s+of\s+(the\s+)?invention)\b.*$/i],
  ['drawings', /^brief\s+description\s+of\s+(the\s+)?(drawings?|figures?)\.?$/i],
  ['description', /^(detailed\s+description|description\s+of\s+(the\s+)?(preferred\s+|illustrative\s+|exemplary\s+)?embodiments?|mode\s+for\s+carrying|best\s+mode)\b.*$/i],
  ['claims', /^(what\s+is\s+claimed(\s+is)?|(we|i)\s+claim|the\s+invention\s+claimed|claims?)\s*:?$/i],
  ['abstract', /^abstract(\s+of\s+the\s+disclosure)?\.?$/i],
];

export function segment(paragraphs) {
  const out = [];
  let section = 'other';
  let seenBody = false;
  // US granted patents run "What is claimed is: 1. A ..." on from the description's last line: split it out
  const split = paragraphs.flatMap(p => p.split(/\s*((?:What is claimed is|What is claimed|We claim|I claim)\s*:)\s*/i).filter(Boolean));
  for (const raw of split) {
    let text = raw;
    let label = null;
    const m = text.match(/^\[(\d{3,4})\]\s*/);
    if (m) { label = m[1]; text = text.slice(m[0].length); }
    const head = HEADINGS.find(([, re]) => text.length < 90 && re.test(text.replace(/[:.]$/, '')));
    if (head && !label) { section = head[0]; seenBody = true; continue; }
    if (section !== 'claims' && seenBody && /^1\s*[.)]\s+(A|An|The)\s/.test(text)) section = 'claims';
    out.push({ ordinal: out.length, section: seenBody ? section : 'other', label, text });
  }
  return out;
}

const CLAIM_START = /(?:^|\s)(\d{1,3})\s*[.)]\s+(?=(?:A|An|The|In|Apparatus|Method|System|Use)\b)/g;

// claims arrive as one or many paragraphs; split on "N. A ..." with monotonic numbering
export function parseClaims(paras) {
  const text = paras.filter(p => p.section === 'claims').map(p => p.text).join('\n');
  if (!text) return [];
  const starts = [];
  let expect = 1;
  for (const m of text.matchAll(CLAIM_START)) {
    if (Number(m[1]) === expect) { starts.push({ n: expect, idx: m.index + m[0].indexOf(m[1]), len: 0 }); expect++; }
  }
  const claims = [];
  starts.forEach((s, i) => {
    const end = i + 1 < starts.length ? starts[i + 1].idx : text.length;
    const body = text.slice(s.idx, end).replace(/^\d{1,3}\s*[.)]\s*/, '').replace(/\s+/g, ' ').trim();
    claims.push({ n: s.n, text: body, ...claimMeta(body) });
  });
  return claims;
}

export function claimMeta(body) {
  const head = body.slice(0, 260);
  const refs = [...head.matchAll(/\bclaims?\s+(\d{1,3})(?:\s*(?:-|to|or|and|,)\s*(?:claim\s+)?(\d{1,3}))*/gi)];
  const deps = [];
  for (const r of refs) {
    const nums = [...r[0].matchAll(/\d{1,3}/g)].map(x => Number(x[0]));
    nums.forEach(n => { if (!deps.includes(n)) deps.push(n); });
  }
  const pre = body.slice(0, 80).toLowerCase();
  let type = 'other';
  if (/^(a|an|the)?\s*(computer[- ]implemented\s+|improved\s+)?(method|process)\b/.test(pre)) type = 'method';
  else if (/^(a|an|the)?\s*(non-transitory\s+)?(computer|machine|processor)[- ]readable|storage (medium|device)|program product/.test(pre)) type = 'crm';
  else if (/^(a|an|the)?\s*[\w\- ]{0,30}?(system|network|platform)\b/.test(pre)) type = 'system';
  else if (/^(a|an|the)?\s*[\w\- ]{0,30}?(apparatus|device|assembly|machine|kit|mechanism|unit|controller|circuit|structure|vehicle|tool)\b/.test(pre)) type = 'apparatus';
  else if (/^(a|an|the)?\s*[\w\- ]{0,30}?(composition|compound|material|formulation)\b/.test(pre)) type = 'composition';
  return { deps, independent: deps.length === 0, ctype: type };
}

// "FIG. 1 is a block diagram ..." / "FIGS. 2A-2C illustrate ..."
export function expandFigRange(a, b) {
  const ma = a.match(/^(\d+)([A-Za-z]?)$/), mb = b && b.match(/^(\d+)([A-Za-z]?)$/);
  if (!mb) return [a];
  if (ma[2] === '' && mb[2] === '' && Number(mb[1]) - Number(ma[1]) < 30) {
    const r = []; for (let i = Number(ma[1]); i <= Number(mb[1]); i++) r.push(String(i)); return r;
  }
  if (ma[1] === mb[1] && ma[2] && mb[2]) {
    const r = []; for (let c = ma[2].toUpperCase().charCodeAt(0); c <= mb[2].toUpperCase().charCodeAt(0); c++) r.push(ma[1] + String.fromCharCode(c)); return r;
  }
  return [a, b];
}

export function parseFigureCaptions(paras) {
  const caps = new Map();
  const re = /FIGS?\.?\s*(\d+[A-Za-z]?)(?:\s*(?:-|–|to|through|and|,)\s*(?:FIG\.?\s*)?(\d+[A-Za-z]?))?\s*(?:\([^)]*\)\s*)?(?:is|are|shows?|illustrates?|depicts?|schematically|represents?|presents?|provides?)\s+([^.]{5,240})/gi;
  for (const p of paras.filter(p => p.section === 'drawings')) {
    for (const m of p.text.matchAll(re)) {
      for (const id of expandFigRange(m[1].toUpperCase(), m[2] && m[2].toUpperCase())) {
        if (!caps.has(id)) caps.set(id, m[3].trim());
      }
    }
  }
  return caps;
}

// a US grant names its own number at INID (10)/(11) "Patent No./Number"; that outranks its prior publication (65)
function grantNo(front) {
  const m = front.match(/(?:\(1[01]\)|\b1[01])\s*Patent\s+(?:No\.?|Number)\s*:?\s*(?:US\s*)?(\d{1,2},\d{3},\d{3})(?:\s*([ABE]\d?)\b)?/i);
  if (!m) return null;
  const digits = m[1].replace(/,/g, ''), kind = m[2] || front.match(new RegExp(`\\bUS0*${digits}([ABE]\\d?)\\b`))?.[1] || '';
  return 'US' + digits + kind;
}

export function parseBiblio(paras, filename = '') {
  const all = paras.slice(0, 12).map(p => p.text).join(' \n ');
  let title = null;
  const inid = all.match(/\(54\)\s*([^()]{5,200}?)(?=\s*\(\d{2}\)|$)/);
  if (inid) title = inid[1].trim();
  const doc = all.match(/\b(US|EP|WO|AU|GB|CN|JP|KR|CA|DE|FR)\s?(\d{1,4}[\/ ]?\d{3}[ ,]?\d{3}[ ,]?\d{0,3})\s?([A-C]\d?)?\b/);
  const docNo = grantNo(paras.slice(0, 40).map(p => p.text).join(' \n ')) || (doc ? (doc[1] + doc[2].replace(/[ ,\/]/g, '') + (doc[3] || '')) : null);
  return { title: title || paras.find(p => p.section === 'other' && p.text.length > 8 && p.text.length < 140)?.text || filename.replace(/\.pdf$/i, ''), docNo };
}
