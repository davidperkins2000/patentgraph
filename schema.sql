-- PatentGraph schema v1. One SQLite file holds many patents; every row carries patent_id,
-- so comparison across patents is plain SQL (GROUP BY label_norm, JOIN on patent_id).
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS patents (
  id INTEGER PRIMARY KEY,
  doc_no TEXT,                 -- e.g. US8046721B2 (best effort, editable)
  title TEXT,
  filename TEXT,
  sha256 TEXT UNIQUE,          -- re-ingest of the same PDF is a no-op
  pages INTEGER,
  n_chars INTEGER,
  extractor_version TEXT,
  ingested_at TEXT,
  attrs TEXT                   -- JSON: anything else
);

CREATE TABLE IF NOT EXISTS paragraphs (
  id INTEGER PRIMARY KEY,
  patent_id INTEGER NOT NULL REFERENCES patents(id) ON DELETE CASCADE,
  ordinal INTEGER NOT NULL,
  section TEXT NOT NULL,       -- field|background|summary|drawings|description|claims|abstract|other
  label TEXT,                  -- "0012" if the source had [0012]
  text TEXT NOT NULL
);

-- nodes = the things in the patent. kind: component | figure | claim
CREATE TABLE IF NOT EXISTS nodes (
  id INTEGER PRIMARY KEY,
  patent_id INTEGER NOT NULL REFERENCES patents(id) ON DELETE CASCADE,
  key TEXT NOT NULL,           -- N:102 | F:1A | C:3  (stable within a patent)
  kind TEXT NOT NULL,
  label TEXT,                  -- display label ("touch screen")
  label_norm TEXT,             -- lowercased, ordinal-stripped, singular: join key across patents
  head TEXT,                   -- last word of label_norm ("screen"): coarse cross-patent join key
  numeral TEXT,                -- "102" for components
  mentions INTEGER DEFAULT 0,
  first_para INTEGER,
  attrs TEXT,                  -- JSON: aliases, in_claims, claim type, figure caption, ...
  UNIQUE (patent_id, key)
);

-- edges = relationships. kind: contains | connected_to | communicates | acts_on | shown_in
--                              | claims | depends_on | cooccurs
-- contains: src is the whole, dst the part. depends_on: src claim depends on dst claim.
CREATE TABLE IF NOT EXISTS edges (
  id INTEGER PRIMARY KEY,
  patent_id INTEGER NOT NULL REFERENCES patents(id) ON DELETE CASCADE,
  src INTEGER NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
  dst INTEGER NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  weight REAL DEFAULT 1,       -- how many times seen
  confidence REAL DEFAULT 0.5, -- 0..1, rule-based for now
  method TEXT DEFAULT 'rule',  -- rule | llm | manual
  evidence TEXT,               -- JSON: up to 3 {para, text}
  UNIQUE (patent_id, src, dst, kind)
);

-- things a drafter would want to look at
CREATE TABLE IF NOT EXISTS issues (
  id INTEGER PRIMARY KEY,
  patent_id INTEGER NOT NULL REFERENCES patents(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,          -- numeral_conflict | label_multi_numeral | description_only | claim_ref
  severity TEXT NOT NULL,      -- warn | info
  node_id INTEGER REFERENCES nodes(id) ON DELETE CASCADE,
  detail TEXT
);

-- drawing sheets as images. figs: JSON array of figure ids printed on the sheet. image: JPEG (NULL if ingested without a browser)
CREATE TABLE IF NOT EXISTS sheets (
  patent_id INTEGER NOT NULL REFERENCES patents(id) ON DELETE CASCADE,
  page INTEGER NOT NULL,
  sheet INTEGER,
  figs TEXT,
  image BLOB,
  PRIMARY KEY (patent_id, page)
);

-- reserved for later: forward/backward citations, families, priority
CREATE TABLE IF NOT EXISTS patent_links (
  src_patent_id INTEGER NOT NULL REFERENCES patents(id) ON DELETE CASCADE,
  dst_doc_no TEXT NOT NULL,
  kind TEXT NOT NULL,          -- cites | cited_by | family | priority
  PRIMARY KEY (src_patent_id, dst_doc_no, kind)
);

CREATE INDEX IF NOT EXISTS idx_nodes_patent ON nodes(patent_id, kind);
CREATE INDEX IF NOT EXISTS idx_nodes_norm ON nodes(label_norm);
CREATE INDEX IF NOT EXISTS idx_nodes_head ON nodes(head);
CREATE INDEX IF NOT EXISTS idx_edges_patent ON edges(patent_id, kind);
CREATE INDEX IF NOT EXISTS idx_edges_src ON edges(src);
CREATE INDEX IF NOT EXISTS idx_edges_dst ON edges(dst);

-- one comparable row per patent
CREATE VIEW IF NOT EXISTS patent_metrics AS
SELECT p.id AS patent_id, p.doc_no, p.title,
  (SELECT COUNT(*) FROM nodes n WHERE n.patent_id=p.id AND n.kind='component') AS components,
  (SELECT COUNT(*) FROM nodes n WHERE n.patent_id=p.id AND n.kind='figure')    AS figures,
  (SELECT COUNT(*) FROM nodes n WHERE n.patent_id=p.id AND n.kind='claim')     AS claims,
  (SELECT COUNT(*) FROM edges e WHERE e.patent_id=p.id AND e.kind IN ('contains','connected_to','communicates','acts_on')) AS relations,
  (SELECT COUNT(*) FROM edges e WHERE e.patent_id=p.id AND e.kind='contains')  AS containment,
  (SELECT COUNT(*) FROM issues i WHERE i.patent_id=p.id AND i.severity='warn') AS warnings
FROM patents p;

-- degree per component (relations only), for sizing nodes and comparing hubs
CREATE VIEW IF NOT EXISTS node_degree AS
SELECT n.id AS node_id, n.patent_id, n.key, n.label, n.kind,
  (SELECT COUNT(*) FROM edges e WHERE (e.src=n.id OR e.dst=n.id)
     AND e.kind IN ('contains','connected_to','communicates','acts_on')) AS degree
FROM nodes n;
