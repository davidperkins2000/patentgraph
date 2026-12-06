# PATENTGRAPH — rules for Claude Code
David Perkins's standalone tool: ingest a patent PDF → extract its internal knowledge graph (components + reference numerals, figures, claims) → SQLite → D3. Unconnected to Equinox. David isn't a full-time dev.

## Output (token budget — obey)
- Terse. Fragments fine. No preamble, recap, apology.
- Never paste code, diffs or command output. Reply = version · what changed · what David should test.
- One plain-English line before anything destructive.
- Don't explore. Grep to the function, read only that range. Never `cat` a file.
- Small clear change: just do it. Big/ambiguous: 5-line plan, wait for go.
- Australian English.

## Models
- `opusplan`: plan mode = Opus (extraction design, schema changes); execution = Sonnet.
- Rule tweaks, bug fixes, UI polish: Sonnet, no plan mode.
- Same bug fails twice: stop, suggest `/model opus`.

## Architecture (one idea, borrowed from CodeGraph)
parse → **nodes + edges in SQLite** → query/visualise. Here the "code" is a patent.
```
src/pdf.js       PDF → paragraphs (pdf.js text items → lines → paragraphs; 2-column aware; strips headers/footers)
src/segment.js   paragraphs → sections, claims (+deps, type), figure captions, title/doc no.
src/extract.js   PURE. { paragraphs, claims, captions } → { nodes, edges, issues }. Rules only. Deterministic.
src/db.js        sql.js wrapper: openDb, ingestPatent, getGraph, listPatents, sharedTerms
src/pipeline.js  bytes → rows. Same path in browser and tests.
src/graph.js     D3: seeded deterministic layout, fit-to-view, edge-kind toggles
src/app.js       UI glue, IndexedDB persistence, .sqlite save/open
schema.sql       the contract. patents, paragraphs, nodes, edges, issues, patent_links(reserved), views patent_metrics/node_degree
```
- Static site, all client-side (pdf.js + sql.js WASM + d3 vendored into `vendor/`). Deploys to GitHub Pages. No server, no Apps Script (it can't run SQLite/WASM).
- Every table row carries `patent_id`. Cross-patent comparison = SQL on `nodes.label_norm` / `head` and `patent_metrics`. Keep it that way; one .sqlite holds many patents.
- Edge kinds: contains(whole→part) connected_to communicates acts_on shown_in claims depends_on cooccurs. `confidence` + `method` (rule|llm|manual) + `evidence` on every edge.
- Extraction is rules first. LLM pass (optional, later) may only ADD/adjust edges with method='llm', never replace rule output.
- Reference numerals: label = most-voted phrase before the numeral; conflicts become `issues`.

## Loop (improve extraction against real patents)
Corpus: `test/real/*.pdf` (committed and PUBLIC: published patents only; after adding one run `npm run manifest`) with optional `name.expected.json` beside each. Synthetic `watering` always runs.
1. `npm run check` — scoreboard (numerals F1, edges, claims, flags) + dumps to `out/<patent>/1-paragraphs.txt, 2-sections.json, 3-graph.json`. Read only the scoreboard and the worst patent's dumps.
2. Diagnose by STAGE, in order: (1) paragraphs garbled/merged/two-column mixed → fix `src/pdf.js`; (2) sections/claims wrong → `src/segment.js`; (3) numerals/labels/edges wrong → `src/extract.js`. Never patch a later stage to hide an earlier one.
3. ONE rule change per iteration. Rerun `npm run check`. Keep only if no patent's score drops and the worst one improves; else revert.
4. Add the failing case to an `*.expected.json` or `test/run.mjs` so it stays fixed.
5. Bump the version (`EXTRACTOR_VERSION` and `package.json` together; the app shows it as vX.Y.Z; every change that gets pushed bumps the patch number); append one line to `CHANGELOG.md`: version · change · score before→after.
5a. Update `docs/assumptions.md` whenever a rule or assumption is added or changed (ID, where, known weakness, what it was tested on); cite the ID in the CHANGELOG line.
6. Look at it: `npm run shoot [name]` → PNGs in `out/shots/` (graph, inspect, issues per patent); Read the Inspect PNG for the patent being fixed. David reviews live with `npm run dev` → http://localhost:8080/?corpus=1 (re-extracts the corpus on every file save, live-reloads).
7. Stop and report if two iterations in a row don't improve the score, or the next fix needs a design decision (then plan mode / Opus).
- No expected file for a patent: use the flags column + Inspect shots; don't invent expectations. David creates them in the browser (✗ wrong / + missing on Inspect and node panels → "Export expected" → drop the file beside the PDF).
- `npm test` = synthetic end-to-end assertions; keep green.
- First time: `npm install && npm run vendor`. `vendor/` is committed (Pages); `node_modules/` and `out/` are not.
- shoot needs Chrome: set `CHROME_PATH` if it isn't in the default macOS location.

## Not yet (roadmap, in order)
1. Real-patent hardening (two-column, INID front page, US/EP/WO/AU claim styles, "said X", "(a) … (b) …" claim steps).
2. Antecedent-basis check for claim terms; claim→term nodes for terms without numerals.
3. Compare view: side-by-side graphs, shared-term matrix, graph-edit distance.
4. patent_links: forward/backward citations and families (IP Australia / EPO OPS / Lens), one more node kind `patent`.
5. MCP server over the .sqlite so Claude Code can query graphs (like CodeGraph does for code).
6. Export: invention.yaml-style semantic model (links with David's patent-drafting workflow).
