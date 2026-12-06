# PatentGraph
Drop patent PDFs in the browser; each becomes a small knowledge graph (components with reference numerals, figures, claims) in one SQLite file, drawn with D3.

    npm install && npm run vendor   # once
    npm test                        # end-to-end on a synthetic PDF
    npm run dev                     # http://localhost:8080/?corpus=1 (loads test/real/*.pdf, live reload)
    npm run check                   # scoreboard over test/real + stage dumps in out/
    npm run shoot                   # headless screenshots to out/shots/

Review online: https://davidperkins2000.github.io/patentgraph/?corpus=1 (GitHub Pages, `main` root; every push redeploys).
After adding a PDF to `test/real/`, run `npm run manifest`. The repository and site are public: published patents only. `vendor/` must be committed.
Data stays in the browser (IndexedDB). "Save .sqlite" / "Open .sqlite" move it between machines.

Useful SQL (any SQLite client opens the saved file):

    SELECT * FROM patent_metrics;
    SELECT label_norm, COUNT(DISTINCT patent_id) n FROM nodes WHERE kind='component' GROUP BY 1 HAVING n>1 ORDER BY n DESC;
    SELECT s.label, e.kind, d.label FROM edges e JOIN nodes s ON s.id=e.src JOIN nodes d ON d.id=e.dst WHERE e.patent_id=1 AND e.kind='contains';
