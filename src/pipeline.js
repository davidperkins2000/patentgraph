// bytes of a PDF -> rows in the DB. Same code path in the browser and in tests.
import { readPdf, layoutText, findSheets, renderSheet } from './pdf.js';
import { segment, parseClaims, parseFigureCaptions, parseBiblio } from './segment.js';
import { extractGraph, EXTRACTOR_VERSION } from './extract.js';
import { claimGraph } from './claims.js';
import { ingestPatent, saveSheets, sha256Hex } from './db.js';

export function analyseText(rawParas, filename = '') {
  const paragraphs = segment(rawParas);
  const claims = parseClaims(paragraphs);
  const captions = parseFigureCaptions(paragraphs);
  const biblio = parseBiblio(paragraphs, filename);
  const graph = extractGraph({ paragraphs, claims, captions });
  const claimsGraph = claimGraph(claims, paragraphs.map(p => p.text).join(' '));
  return { paragraphs, claims, captions, biblio, graph, claimsGraph };
}

export async function analysePdf(pdfjs, data, filename = '') {
  const pdf = await readPdf(pdfjs, data);
  const rawParas = layoutText(pdf);
  return { pdf, rawParas, ...analyseText(rawParas, filename) };
}

export async function ingestPdf({ db, pdfjs, data, filename }) {
  const sha256 = await sha256Hex(data);
  const { pdf, rawParas, ...r } = await analysePdf(pdfjs, data, filename);
  const res = ingestPatent(db, {
    meta: { filename, sha256, pages: pdf.pages.length, nChars: rawParas.join('').length, title: r.biblio.title, docNo: r.biblio.docNo },
    paragraphs: r.paragraphs, graph: r.graph, version: EXTRACTOR_VERSION,
  });
  const sheets = findSheets(pdf);
  for (const s of sheets) s.image = await renderSheet(pdf, s.page);
  saveSheets(db, res.id, sheets);
  return { ...res, filename, stats: { paragraphs: r.paragraphs.length, claims: r.claims.length, nodes: r.graph.nodes.length, edges: r.graph.edges.length } };
}
