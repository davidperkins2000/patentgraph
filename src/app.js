import { openDb, all, listPatents, getGraph, getIssues, getSheets, sharedTerms } from './db.js';
import { ingestPdf } from './pipeline.js';
import { renderGraph, renderToolbar } from './graph.js';
import { inspectText, EXTRACTOR_VERSION } from './extract.js';
import { claimGraph, view } from './claims.js';
import { renderClaim } from './claimview.js';

const $ = id => document.getElementById(id);
const state = { db: null, SQL: null, pdfjs: null, schema: '', current: null, kinds: null };

// ---- persistence: whole DB bytes in IndexedDB (survives refresh), plus explicit .sqlite save/open
const idb = () => new Promise((res, rej) => { const r = indexedDB.open('patentgraph', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const idbGet = async k => { const d = await idb(); return new Promise(res => { const q = d.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => res(null); }); };
const idbSet = async (k, v) => { const d = await idb(); return new Promise(res => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = res; }); };
const persist = () => idbSet('db', state.db.export());

// ---- review marks (✗ wrong / + missing), kept per PDF in localStorage; they become the expected.json
const patentRow = id => all(state.db, 'SELECT filename, sha256 FROM patents WHERE id=?', [id])[0];
const marksKey = id => 'pg-marks-' + patentRow(id)?.sha256;
const getMarks = id => { try { return { wrongNumerals: [], wrongEdges: [], addNumerals: {}, addEdges: [], ...JSON.parse(localStorage.getItem(marksKey(id)) || '{}') }; } catch { return { wrongNumerals: [], wrongEdges: [], addNumerals: {}, addEdges: [] }; } };
const saveMarks = (id, m) => localStorage.setItem(marksKey(id), JSON.stringify(m));
const REL = ['contains', 'connected_to', 'communicates', 'acts_on'];

// the version is the extractor's: one number, shown in the header and the tab title so the running build is obvious
$('ver').textContent = 'v' + EXTRACTOR_VERSION; document.title = `PatentGraph v${EXTRACTOR_VERSION}`;

const log = msg => { $('log').textContent = msg; };

async function boot() {
  state.schema = await (await fetch('schema.sql')).text();
  state.SQL = await window.initSqlJs({ locateFile: f => 'vendor/' + f });
  const q = new URLSearchParams(location.search);
  // corpus mode re-extracts everything on every load, so the view always reflects the current rules
  const bytes = q.has('fresh') || q.has('corpus') ? null : await idbGet('db');
  state.db = openDb(state.SQL, state.schema, bytes);
  state.pdfjs = await import('../vendor/pdf.min.mjs');
  state.pdfjs.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.mjs';
  refresh();
  if (q.has('corpus')) {
    // the dev server lists test/real live; a static host (GitHub Pages) serves the committed corpus.json
    const list = await (await fetch(location.hostname === 'localhost' ? '/__manifest' : 'corpus.json', { cache: 'no-store' })).json().catch(() => []);
    for (let i = 0; i < list.length; i++) {
      log(`Corpus ${i + 1}/${list.length}: ${list[i].name}`);
      try { const r = await ingestPdf({ db: state.db, pdfjs: state.pdfjs, data: await (await fetch(list[i].url)).arrayBuffer(), filename: list[i].name }); state.current ??= r.id; }
      catch (e) { console.error(list[i].name, e); }
      refresh(); await new Promise(r => setTimeout(r));
    }
    log(`Corpus loaded: ${list.length} PDF(s)`);
  }
  if (location.hostname === 'localhost') new EventSource('/__reload').onmessage = () => location.reload();
  window.__ready = true;
}

function refresh() {
  const ps = listPatents(state.db);
  const ul = $('patents'); ul.innerHTML = '';
  for (const p of ps) {
    const li = document.createElement('li');
    li.className = p.patent_id === state.current ? 'on' : '';
    li.innerHTML = `<b></b><small>${p.components} components · ${p.relations} relations · ${p.claims} claims${p.warnings ? ` · <span class="warn">${p.warnings} warn</span>` : ''}</small>`;
    li.querySelector('b').textContent = p.doc_no ? `${p.doc_no} — ${p.title}` : p.title;
    li.onclick = () => { state.current = p.patent_id; refresh(); };
    ul.append(li);
  }
  if (!state.current && ps.length) state.current = ps[0].patent_id;
  drawGraph(); drawClaims(); drawPatent(); drawInspect(); drawCompare(); drawIssues();
}

function drawGraph() {
  if (!state.current) { $('svg').innerHTML = ''; $('toolbar').innerHTML = ''; return; }
  if (!state.kinds) state.kinds = new Set(['contains', 'connected_to', 'communicates', 'acts_on']);
  const graph = getGraph(state.db, state.current);
  renderToolbar($('toolbar'), state, drawGraph);
  renderGraph($('svg'), graph, { state, onSelect: n => showDetail(n, graph) });
}

function showDetail(n, graph) {
  const byId = new Map(graph.nodes.map(x => [x.id, x]));
  const rel = graph.edges.filter(e => e.src === n.id || e.dst === n.id);
  const esc = s => String(s ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  let h = `<h3>${esc(n.label)} ${n.numeral ? `<span class="muted">(${esc(n.numeral)})</span>` : ''}</h3>`;
  h += `<p class="muted">${n.kind} · ${n.mentions || 0} mentions${n.attrs.in_claims ? ' · in claims' : n.kind === 'component' ? ' · description only' : ''}</p>`;
  if (n.attrs.aliases?.length) h += `<p>Also called: ${n.attrs.aliases.map(esc).join(', ')}</p>`;
  if (n.attrs.caption) h += `<p>${esc(n.attrs.caption)}</p>`;
  if (n.attrs.text) h += `<p>${esc(n.attrs.text)}</p>`;
  const marks = getMarks(state.current);
  if (n.kind === 'component') h += `<p><button class="x ${marks.wrongNumerals.includes(n.numeral) ? 'on' : ''}" data-wn="${n.numeral}">✗ this numeral/label is wrong</button></p>`;
  for (const e of rel) {
    const other = byId.get(e.src === n.id ? e.dst : e.src);
    if (!other || e.kind === 'cooccurs') continue;
    const dir = e.src === n.id ? '→' : '←';
    const ek = `${byId.get(e.src).numeral}|${byId.get(e.dst).numeral}|${e.kind}`;
    const bad = marks.wrongEdges.includes(ek);
    h += `<p class="${bad ? 'gone' : ''}"><b>${esc(e.kind.replace('_', ' '))}</b> ${dir} ${esc(other.label)}${other.numeral ? ' (' + esc(other.numeral) + ')' : ''} <span class="muted">×${e.weight}</span>${REL.includes(e.kind) ? ` <button class="x ${bad ? 'on' : ''}" data-we="${ek}">✗</button>` : ''}</p>`;
    for (const ev of e.evidence.slice(0, 1)) h += `<blockquote>${esc(ev.text)}</blockquote>`;
  }
  $('detail').innerHTML = h;
}

// one force graph per claim, built from the stored claim text
let claimNo = null;
function drawClaims() {
  const list = $('claimlist'); list.innerHTML = ''; $('claimsvg').innerHTML = ''; $('claimtext').textContent = '';
  if (!state.current) return;
  const claims = getGraph(state.db, state.current).nodes.filter(n => n.kind === 'claim')
    .map(n => ({ n: Number(n.key.slice(2)), text: n.attrs.text || '', deps: n.attrs.deps || [], independent: n.attrs.independent })).sort((a, b) => a.n - b.n);
  if (!claims.length) return;
  const cg = claimGraph(claims, all(state.db, 'SELECT text FROM paragraphs WHERE patent_id=? ORDER BY ordinal', [state.current]).map(p => p.text).join(' '));
  const show = c => {
    claimNo = c.n;
    [...list.children].forEach(li => li.classList.toggle('on', Number(li.dataset.n) === c.n));
    $('claimtext').textContent = `${c.n}. ${c.text}`;
    renderClaim($('claimsvg'), view(cg, c.n));
  };
  for (const c of claims) {
    const li = document.createElement('li'); li.dataset.n = c.n; li.className = c.independent ? '' : 'dep';
    li.textContent = `Claim ${c.n}${c.deps.length ? ' ← ' + c.deps.join(', ') : ''}`;
    li.onclick = () => show(c); list.append(li);
  }
  show(claims.find(c => c.n === claimNo) || claims[0]);
}

// reading view: description and claims side by side, each scrolling on its own
function drawPatent() {
  const el = $('tab-patent');
  if (!state.current) { el.innerHTML = ''; return; }
  const titles = { abstract: 'Abstract', field: 'Technical field', background: 'Background', summary: 'Summary', drawings: 'Brief description of the drawings', description: 'Detailed description' };
  let last = null;
  const desc = all(state.db, 'SELECT * FROM paragraphs WHERE patent_id=? ORDER BY ordinal', [state.current]).filter(p => titles[p.section]).map(p => {
    const head = p.section !== last ? `<h4>${titles[p.section]}</h4>` : '';
    last = p.section;
    return `${head}<p>${p.label ? `<span class="muted">[${p.label}]</span> ` : ''}${esc(p.text)}</p>`;
  }).join('');
  const claims = getGraph(state.db, state.current).nodes.filter(n => n.kind === 'claim').sort((a, b) => a.key.slice(2) - b.key.slice(2));
  const list = claims.map(c => `<div class="claim ${c.attrs.independent ? '' : 'dep'}"><b>${esc(c.key.slice(2))}.</b> ${esc(c.attrs.text).replace(/([:;])\s+/g, '$1<span class="el"></span>')}</div>`).join('');
  el.innerHTML = `<article><h3>Description</h3>${desc || '<p class="muted">No description read.</p>'}</article><article><h3>Claims (${claims.length})</h3>${list || '<p class="warn">No claims read.</p>'}</article>`;
  drawCarousel(el);
}

// drawing sheets along the bottom of the Patent tab; click one to enlarge
let sheetUrls = [], slides = [], slide = 0;
function drawCarousel(el) {
  sheetUrls.forEach(URL.revokeObjectURL); sheetUrls = [];
  const captions = new Map(getGraph(state.db, state.current).nodes.filter(n => n.kind === 'figure').map(n => [n.key.slice(2), n.attrs.caption]));
  slides = getSheets(state.db, state.current).filter(s => s.image).map(s => {
    const url = URL.createObjectURL(new Blob([s.image], { type: 'image/jpeg' })); sheetUrls.push(url);
    return { url, title: s.figs.length ? s.figs.map(f => 'FIG. ' + f).join(', ') : 'Sheet ' + s.sheet, caption: s.figs.filter(f => captions.get(f)).map(f => `FIG. ${f}: ${captions.get(f)}`) };
  });
  const box = document.createElement('div');
  box.id = 'figs';
  box.innerHTML = slides.length
    ? `<button data-scroll="-1" aria-label="Scroll left">‹</button><div id="strip">${slides.map((s, i) => `<figure data-i="${i}" title="${esc(s.caption.join('\n')).replace(/"/g, '&quot;')}"><img src="${s.url}" alt="${esc(s.title)}"><figcaption>${esc(s.title)}</figcaption></figure>`).join('')}</div><button data-scroll="1" aria-label="Scroll right">›</button>`
    : '<p class="muted">No drawing sheets stored. Drop the PDF in again to add them.</p>';
  el.append(box);
}

function showSlide(i) {
  slide = (i + slides.length) % slides.length;
  const s = slides[slide], box = $('lightbox');
  box.innerHTML = `<div class="top"><b>${esc(s.title)}</b><span class="muted">${slide + 1} / ${slides.length}</span><button data-close>Close</button></div><div class="stage"><button data-step="-1" aria-label="Previous">‹</button><img src="${s.url}" alt="${esc(s.title)}"><button data-step="1" aria-label="Next">›</button></div><div class="cap">${s.caption.map(c => `<p>${esc(c)}</p>`).join('')}</div>`;
  box.hidden = false;
}
$('tab-patent').addEventListener('click', e => {
  const arrow = e.target.closest('[data-scroll]'), fig = e.target.closest('figure');
  if (arrow) $('strip').scrollBy({ left: arrow.dataset.scroll * $('strip').clientWidth * 0.8, behavior: 'smooth' });
  if (fig) showSlide(Number(fig.dataset.i));
});
$('lightbox').addEventListener('click', e => {
  const step = e.target.closest('[data-step]');
  if (step) showSlide(slide + Number(step.dataset.step));
  else if (e.target.closest('[data-close]') || e.target === $('lightbox')) $('lightbox').hidden = true;
});
addEventListener('keydown', e => {
  if ($('lightbox').hidden) return;
  if (e.key === 'Escape') $('lightbox').hidden = true;
  if (e.key === 'ArrowLeft') showSlide(slide - 1);
  if (e.key === 'ArrowRight') showSlide(slide + 1);
});

function drawInspect() {
  const el = $('tab-inspect');
  if (!state.current) { el.innerHTML = ''; return; }
  const paras = all(state.db, 'SELECT * FROM paragraphs WHERE patent_id=? ORDER BY ordinal', [state.current]);
  const counts = {}; paras.forEach(p => counts[p.section] = (counts[p.section] || 0) + 1);
  const body = new Set(['summary', 'drawings', 'description']);
  let rejects = 0, hits = 0;
  const html = paras.map(p => {
    let inner;
    if (!body.has(p.section)) inner = esc(p.text);
    else inner = inspectText(p.text).map(s => {
      const marks = [...s.found.map(f => ({ a: f.labelStart, b: f.end, cls: 'hit', t: `${f.label} → ${f.numeral}`, f })), ...s.rejected.map(r => ({ a: r.start, b: r.end, cls: 'rej', t: r.reason }))].sort((x, y) => x.a - y.a);
      hits += s.found.length; rejects += s.rejected.length;
      let out = '', pos = 0;
      for (const m of marks) { if (m.a < pos) continue; out += esc(s.text.slice(pos, m.a)) + `<mark class="${m.cls}" title="${esc(m.t)}">${esc(s.text.slice(m.a, m.b))}${m.f ? ` <b>${esc(m.f.numeral)}</b>` : ''}</mark>`; pos = m.b; }
      return out + esc(s.text.slice(pos));
    }).join(' ');
    return `<div class="para"><span class="chip ${p.section}">${p.section}</span>${p.label ? `<span class="muted">[${p.label}]</span> ` : ''}${inner}</div>`;
  }).join('');
  el.innerHTML = `<div class="bar"><b>${paras.length}</b> paragraphs · ` + Object.entries(counts).map(([k, v]) => `<span class="chip ${k}">${k} ${v}</span>`).join('') +
    `· <mark class="hit">${hits} numerals kept</mark> <mark class="rej">${rejects} rejected (hover for why)</mark> <button id="btn-addnum">+ missing numeral</button> <button id="btn-addedge">+ missing edge</button></div>` + html;
  $('btn-addnum').onclick = () => { const v = prompt('Missing component: "12 controller"'); if (!v) return; const m = getMarks(state.current); const [n, ...l] = v.trim().split(/\s+/); m.addNumerals[n] = l.join(' '); saveMarks(state.current, m); log(`Added ${n} ${l.join(' ')} to expected`); };
  $('btn-addedge').onclick = () => { const v = prompt('Missing relation: "12 20 contains" (contains|connected_to|communicates|acts_on)'); if (!v) return; const m = getMarks(state.current); m.addEdges.push(v.trim().split(/\s+/)); saveMarks(state.current, m); log('Added edge to expected'); };
}

function exportExpected() {
  if (!state.current) return;
  const g = getGraph(state.db, state.current), m = getMarks(state.current), row = patentRow(state.current);
  const byId = new Map(g.nodes.map(n => [n.id, n]));
  const numerals = {};
  for (const n of g.nodes.filter(n => n.kind === 'component' && !m.wrongNumerals.includes(n.numeral))) numerals[n.numeral] = n.label;
  Object.assign(numerals, m.addNumerals);
  const edges = g.edges.filter(e => REL.includes(e.kind)).map(e => [byId.get(e.src).numeral, byId.get(e.dst).numeral, e.kind]).filter(e => !m.wrongEdges.includes(e.join('|')));
  m.addEdges.forEach(e => edges.push(e));
  const out = { claims: g.nodes.filter(n => n.kind === 'claim').length, edgesComplete: true, numerals, edges };
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' }));
  a.download = row.filename.replace(/\.pdf$/i, '') + '.expected.json'; a.click();
  log(`Saved ${a.download} — move it next to the PDF in test/real/`);
}

function drawCompare() {
  const ps = listPatents(state.db);
  const rows = ps.map(p => `<tr><td>${p.doc_no || ''}</td><td>${esc(p.title)}</td>${['components', 'figures', 'claims', 'relations', 'containment', 'warnings'].map(k => `<td class="n">${p[k]}</td>`).join('')}</tr>`).join('');
  const shared = sharedTerms(state.db);
  $('tab-compare').innerHTML = ps.length < 2
    ? '<p class="muted">Ingest two or more patents to compare them.</p>' + `<table><tr><th>Doc</th><th>Title</th><th>Components</th><th>Figures</th><th>Claims</th><th>Relations</th><th>Containment</th><th>Warnings</th></tr>${rows}</table>`
    : `<table><tr><th>Doc</th><th>Title</th><th>Components</th><th>Figures</th><th>Claims</th><th>Relations</th><th>Containment</th><th>Warnings</th></tr>${rows}</table>` +
      `<h3 style="margin:12px">Component terms in more than one patent</h3><table><tr><th>Term</th><th>Patents</th></tr>${shared.map(s => `<tr><td>${esc(s.label_norm)}</td><td class="n">${s.patents}</td></tr>`).join('')}</table>`;
}
function esc(s) { return String(s ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])); }

function drawIssues() {
  if (!state.current) { $('tab-issues').innerHTML = ''; return; }
  const is = getIssues(state.db, state.current);
  $('tab-issues').innerHTML = is.length ? `<table><tr><th></th><th>Kind</th><th>Detail</th></tr>${is.map(i => `<tr><td class="${i.severity === 'warn' ? 'warn' : 'muted'}">${i.severity}</td><td>${i.kind}</td><td>${esc(i.detail)}</td></tr>`).join('')}</table>` : '<p class="muted">No issues found.</p>';
}

async function ingestFiles(files) {
  const out = [];
  for (const f of files) {
    log(`Reading ${f.name} (${out.length + 1}/${files.length})…`);
    try {
      const r = await ingestPdf({ db: state.db, pdfjs: state.pdfjs, data: await f.arrayBuffer(), filename: f.name });
      state.current = r.id;
      out.push(`${f.name}: ${r.duplicate ? 'already ingested' : `${r.stats.nodes} nodes, ${r.stats.edges} edges, ${r.stats.claims} claims`}`);
    } catch (err) { out.push(`${f.name}: failed — ${err.message}`); console.error(err); }
    await new Promise(r => setTimeout(r)); // let the UI breathe between files
  }
  await persist(); refresh(); log(out.join('\n'));
}

// ---- wiring
$('file').onchange = e => ingestFiles([...e.target.files]);
const drop = $('drop');
['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', e => ingestFiles([...e.dataTransfer.files].filter(f => /\.pdf$/i.test(f.name))));
document.querySelectorAll('nav button').forEach(b => b.onclick = () => {
  document.querySelectorAll('nav button').forEach(x => x.classList.toggle('on', x === b));
  const wide = ['claims', 'patent'].includes(b.dataset.tab);
  $('detail').hidden = wide; document.querySelector('main').classList.toggle('reading', wide);
  for (const t of ['graph', 'claims', 'patent', 'inspect', 'compare', 'issues']) $('tab-' + t).hidden = t !== b.dataset.tab;
  if (b.dataset.tab === 'claims') drawClaims(); // text can only be measured once visible
});
$('detail').addEventListener('click', e => {
  const b = e.target.closest('button.x'); if (!b || !state.current) return;
  const m = getMarks(state.current); const toggle = (arr, v) => { const i = arr.indexOf(v); i >= 0 ? arr.splice(i, 1) : arr.push(v); };
  if (b.dataset.wn) toggle(m.wrongNumerals, b.dataset.wn); if (b.dataset.we) toggle(m.wrongEdges, b.dataset.we);
  saveMarks(state.current, m); b.classList.toggle('on'); b.closest('p')?.classList.toggle('gone', b.dataset.we && b.classList.contains('on'));
});
$('btn-expected').onclick = exportExpected;
$('btn-save').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([state.db.export()], { type: 'application/x-sqlite3' })); a.download = 'patentgraph.sqlite'; a.click(); };
$('btn-open').onclick = () => { const i = document.createElement('input'); i.type = 'file'; i.accept = '.sqlite,.db'; i.onchange = async () => { state.db = openDb(state.SQL, state.schema, new Uint8Array(await i.files[0].arrayBuffer())); state.current = null; await persist(); refresh(); }; i.click(); };
$('btn-clear').onclick = async () => { if (!confirm('Delete all patents stored in this browser?')) return; state.db = openDb(state.SQL, state.schema); state.current = null; await persist(); refresh(); };
boot().catch(e => { log('Startup failed: ' + e.message); console.error(e); });
