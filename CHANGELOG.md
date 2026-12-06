# Changelog

- 0.1.0: first extractor. Synthetic watering: numerals F1 100, edges recall 100. Real patents: not yet scored.
- 0.1.1: split inline "What is claimed is:" into a claims section; add `npm run read` report. US8046721 claims 0→15 (no expected file, F1 not scored).
- 0.1.2: pdf.js: drop gutter line numbers, split on first-line indent, keep paragraphs across columns, tighter word gap, repair glued "of"/"claimN"/lost hyphens. US8046721 independent claims 9→4, paras 118→271, warns 49→26, comps 93→80; synthetic F1 100→100.
- 0.1.3: Patent tab, description and claims in side-by-side scrolling panes. UI only; synthetic F1 100→100.
- 0.1.4: drawing sheets stored as images (new `sheets` table); carousel and enlarge view on the Patent tab. US8046721 15 sheets; synthetic F1 100→100.
- 0.1.5: pdf.js: a word split across lines joins even across a hanging indent; dominant spelling wins ("pre defined"→"predefined"), inflections count ("com prise"→"comprise"). US8046721 split words in claims 9→0; synthetic F1 100→100.
- 0.2.0: claims graph (src/claims.js, `npm run claims`): claim elements as nodes, "the/said" resolved to antecedents, dependent claims inherit; claim rebuilt from the graph and diffed. US8046721 claim words accounted 16% (old extractor)→66%; claim 1 nodes P 75 R 100; synthetic F1 100→100.
- 0.3.0 · claims graph: edges (words between elements, with verb/prepositions/free text), method steps (clause opening with a verb; "means for"/"instructions to" carriers), definitions ("X is a Y" → Y defines X, not a node), qualifications ("with which …"), conditions (if/when/while … on their step), step references ("the moving") · claim 1 nodes P 75→86 R 100; claim words held only as free text 6%; synthetic F1 100→100
- 0.3.1 · claims graph edge attachment by grammar: prepositions/finite verbs → clause head (step or subject), opening participle and "of" → element before, "and"+participle → same element, condition → its step, element after "the moving" → step object · claim 1: 4 misattached edges (5, 9, 17, 18 in 0.3.0) → 0; synthetic F1 100→100
- 0.4.0 · events are not nodes (verbal noun used bare before "with"/"between", e.g. "contact"); view(): a step's wording labels edges between structural elements, no step vertex; new Claims tab with a force graph per claim · US8046721 claim 1 nodes P 86→100 R 100; synthetic F1 100→100
- repo · git + GitHub Pages; corpus.json lists test/real for the static site · no extraction change
- 0.4.1 · doc number = granted number from INID (10)/(11) "Patent No./Number", ahead of the (65) prior publication · US8046721 US20090241072A1→US8046721B2, US5960411 US005960411A→US5960411A; synthetic F1 100→100
- 0.4.2 · version shown in the app header and tab title (vX.Y.Z, from EXTRACTOR_VERSION); test keeps package.json, extractor and changelog in step; docs/assumptions.md catalogues the rules and assumptions · no extraction change
