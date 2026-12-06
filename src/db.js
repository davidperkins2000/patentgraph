// SQLite (sql.js) access. SQL module and schema text are injected so this runs in Node and the browser.
export function openDb(SQL, schemaSql, bytes) {
  const db = bytes ? new SQL.Database(bytes) : new SQL.Database();
  db.run(schemaSql);
  return db;
}

export function all(db, sql, params = []) {
  const st = db.prepare(sql); st.bind(params);
  const rows = [];
  while (st.step()) rows.push(st.getAsObject());
  st.free();
  return rows;
}

export function ingestPatent(db, { meta, paragraphs, graph, version }) {
  const dup = all(db, 'SELECT id FROM patents WHERE sha256=?', [meta.sha256])[0];
  if (dup) return { id: dup.id, duplicate: true };
  db.run('BEGIN');
  try {
    db.run('INSERT INTO patents (doc_no,title,filename,sha256,pages,n_chars,extractor_version,ingested_at,attrs) VALUES (?,?,?,?,?,?,?,?,?)',
      [meta.docNo || null, meta.title || meta.filename, meta.filename, meta.sha256, meta.pages, meta.nChars, version, new Date().toISOString(), JSON.stringify(meta.attrs || {})]);
    const pid = all(db, 'SELECT last_insert_rowid() AS id')[0].id;
    for (const p of paragraphs) db.run('INSERT INTO paragraphs (patent_id,ordinal,section,label,text) VALUES (?,?,?,?,?)', [pid, p.ordinal, p.section, p.label, p.text]);
    const ids = new Map();
    for (const n of graph.nodes) {
      db.run('INSERT INTO nodes (patent_id,key,kind,label,label_norm,head,numeral,mentions,first_para,attrs) VALUES (?,?,?,?,?,?,?,?,?,?)',
        [pid, n.key, n.kind, n.label, n.label_norm, n.head, n.numeral, n.mentions, n.first_para, JSON.stringify(n.attrs || {})]);
      ids.set(n.key, all(db, 'SELECT last_insert_rowid() AS id')[0].id);
    }
    for (const e of graph.edges) {
      if (!ids.has(e.src) || !ids.has(e.dst)) continue;
      db.run('INSERT OR IGNORE INTO edges (patent_id,src,dst,kind,weight,confidence,method,evidence) VALUES (?,?,?,?,?,?,?,?)',
        [pid, ids.get(e.src), ids.get(e.dst), e.kind, e.weight, e.confidence, e.method, JSON.stringify(e.evidence || [])]);
    }
    for (const i of graph.issues) db.run('INSERT INTO issues (patent_id,kind,severity,node_id,detail) VALUES (?,?,?,?,?)', [pid, i.kind, i.severity, ids.get(i.nodeKey) ?? null, i.detail]);
    db.run('COMMIT');
    return { id: pid, duplicate: false };
  } catch (err) { db.run('ROLLBACK'); throw err; }
}

// also fills in sheets for a patent stored before they existed
export function saveSheets(db, pid, sheets) {
  for (const s of sheets) db.run('INSERT OR REPLACE INTO sheets (patent_id,page,sheet,figs,image) VALUES (?,?,?,?,?)', [pid, s.page, s.sheet, JSON.stringify(s.figs), s.image ?? null]);
}
export const getSheets = (db, pid) => all(db, 'SELECT * FROM sheets WHERE patent_id=? ORDER BY page', [pid]).map(s => ({ ...s, figs: JSON.parse(s.figs || '[]') }));

export const listPatents = db => all(db, 'SELECT * FROM patent_metrics ORDER BY patent_id');

export function getGraph(db, pid) {
  const nodes = all(db, 'SELECT n.*, d.degree FROM nodes n JOIN node_degree d ON d.node_id=n.id WHERE n.patent_id=? ORDER BY n.key', [pid])
    .map(n => ({ ...n, attrs: JSON.parse(n.attrs || '{}') }));
  const edges = all(db, 'SELECT * FROM edges WHERE patent_id=? ORDER BY id', [pid]).map(e => ({ ...e, evidence: JSON.parse(e.evidence || '[]') }));
  return { nodes, edges };
}
export const getIssues = (db, pid) => all(db, 'SELECT i.*, n.key AS node_key, n.label AS node_label FROM issues i LEFT JOIN nodes n ON n.id=i.node_id WHERE i.patent_id=? ORDER BY i.severity, i.kind, i.id', [pid]);

// component terms shared by 2+ patents: the seed of cross-patent comparison
export const sharedTerms = db => all(db,
  `SELECT label_norm, COUNT(DISTINCT patent_id) AS patents, GROUP_CONCAT(DISTINCT patent_id) AS ids
   FROM nodes WHERE kind='component' AND label_norm IS NOT NULL
   GROUP BY label_norm HAVING patents > 1 ORDER BY patents DESC, label_norm LIMIT 200`);

export async function sha256Hex(buf) {
  const h = await globalThis.crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
}
