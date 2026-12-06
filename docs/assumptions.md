# Assumptions catalogue

Every rule or heuristic that could be wrong for some patent. Each has an ID, where it lives, what it assumes, how it is known to fail and how far it has been tested. Use it to decide what to examine or adjust when a new patent breaks something.

Keep it current: when a rule is added or changed, add or update its entry in the same change. Cite the ID in the CHANGELOG line.

**Tested on** means the corpus in `test/real/`: US8046721 (US, electronic), US5960411 (US, older), EP2202998B1 (EP, trilingual claims), WO2020026154A1 (PCT, no text layer). Only US8046721 has an expected-results file, and only for claim 1. Anything marked "1 patent" is unproven.

## Reading the PDF (`src/pdf.js`)

| ID | Assumption | Known weakness | Tested on |
|---|---|---|---|
| P1 | Granted US patents are two columns, with line numbers (5 to 65) in the gutter. A number within 14 units of the page middle is a line number and is dropped. | A real number in the gutter would be lost. Single-column documents are not detected as such. | 2 patents |
| P2 | A new paragraph starts where the first line is indented 6 to 25 units from the column's commonest margin, or after a gap over 1.7 line heights. | Claims use a hanging indent, so claim lines are joined before this rule applies. Unusual typography may split or merge paragraphs. | 2 patents |
| P3 | A gap wider than max(0.5, 6% of text height) between words is a space. | Tightly set or OCR text may glue or split words. | 2 patents |
| P4 | A word split across a line end is rejoined when the joined word (or an inflection of it) occurs in the same document. If both halves are words too, the document's dominant spelling decides (joined at least twice, and more than 5 times the pair). | A document that uses a spelling only once cannot be judged. Rare real compounds may be wrongly joined. | 1 patent |
| P5 | OCR text glues "of" to neighbours and "claim" to its number; both are split. | Only these two patterns are repaired. | 1 patent |
| P6 | Drawing sheets are pages carrying "Sheet N of M". | Patents without this header show no figures. | 2 patents |

## Sections, claims and front page (`src/segment.js`)

| ID | Assumption | Known weakness | Tested on |
|---|---|---|---|
| S1 | The claims start at "What is claimed is", "We claim" or "I claim", even in the middle of a paragraph. | Other phrasings (for example "The invention claimed is", or a bare "Claims" heading in EP) are not covered by this rule. | 1 patent |
| S2 | The title is the text after INID (54). | Missing or garbled INID codes fall back to the first short text, which is wrong for US5960411. | 2 patents |
| S3 | The document number of a granted US patent is the number labelled INID (10) or (11) "Patent No./Number", ahead of the prior publication (65). The kind code comes from the same number printed elsewhere on the front page. Otherwise the first patent-number-looking text in the first 12 paragraphs is used. | WO and EP only use the fallback. A front page with no text layer gives no number. | 3 patents |
| S4 | Claims in a document follow one language. | EP patents repeat the claims in German and French; the last claim then swallows them (EP2202998B1 claim 15). Not fixed. | 1 patent |

## Claims graph (`src/claims.js`)

| ID | Assumption | Known weakness | Tested on |
|---|---|---|---|
| C1 | "a", "an", "at least one", "one or more" and "a plurality of" introduce an element; "the" and "said" refer back to one. | Claims that introduce with a bare noun, "each of", "one of", numerals or no article. | 1 patent |
| C2 | "method", "process" and "use" as the claim's own category are scaffold, not elements. | "A process chamber" is a thing; the rule looks at the noun phrase's last word only. | 1 patent |
| C3 | A lexicon is learned from the patent itself. A word is a verb if it occurs with -ing or -ed, or after "to" or a modal. A word is a noun if it occurs after a, an, the or said. | Noisy: "to display" makes "display" verb-capable. Words seen once have little evidence. | 1 patent |
| C4 | A noun phrase ends at a clause word, an -ing or -ed verb, or a verb-only word, per the boundary rules in `nounPhrase`. A comma joins an adjective list. | Long nouns that end in -ing ("a sensing"), compound modifiers, nested lists. | 1 patent |
| C5 | A bare item after ";" or ":" is an element only if the noun phrase runs to the next punctuation ("memory;"). | An item with a trailing clause is skipped. | 1 patent |
| C6 | A reference matches an earlier element by its last words, ignoring hyphens and singular/plural. The longest leading part that resolves is used. Two different matches are flagged as ambiguous, not guessed. | The plural rule is crude (`singular`). A reference to an element introduced only in the description is "no antecedent". | 1 patent |
| C7 | A dependent claim inherits the elements and steps of its whole lineage. A re-introduced element raises an issue. | Multiple dependency ("any of claims 1 to 3") treats all as parents. | 1 patent |
| C8 | "Wherein", "whereby", "comprising:", "consisting of", "of claim N" and "; and" are drafting scaffold with no content. | Other drafting phrases are not scaffold and appear as free text. | 1 patent |
| C9 | An event is not an element: a word the document uses as a verb (for example "contacting") and the claims use bare before "with" or "between" ("continuous contact with"). Its words stay in the edge wording. | "for display with" would turn a real "display" into an event if it is a verb in the document. Only "with" and "between" are tested. | 1 patent |
| C10 | "X is a Y" (the bare word "is" followed by an element) makes Y a definition of X, not a new element. "is in a state" is a relation. | "is a" used to introduce a part ("the housing is a casing") is treated as a definition. | 1 patent |
| C11 | A step is the first non-"is" verb in a clause that has no subject, outside the preamble. Words before the verb ("means for", "instructions to") name what performs it. | Clauses with an explicit subject are relations, not steps. Apparatus claims written as "configured to" have no steps. | 1 patent |
| C12 | These words open a condition: if, when, whenever, while, until, unless, upon, once. The condition belongs to the step it sits in. | "while" can also mean "although"; nested conditions are not modelled. | 1 patent |
| C13 | "which", "that", "whom", "whose" and "where" near the start of a connector open a qualification of the element before it ("with which a user interacts"). | A "that" clause that is not a relative clause. | 1 patent |
| C14 | Edge attachment by grammar. A condition attaches to its step. A relative pronoun, "of", or a participle that opens the wording attaches to the element before. Other prepositions and finite verbs attach to the clause head (the step, else its subject). "and" plus a participle attaches to the same element as the participle before. | Several subjects in one clause. "of" attached to the nearest element can be wrong in long lists. | 1 patent |
| C15 | A step reference such as "the moving" is an -ing word after "the" with no matching element. It refers to the earlier step with that verb. | Gerund elements that really are things ("the housing" is not affected; "the casing" would be). | 1 patent |
| C16 | Anything the graph holds only as free text in an edge (words of no known grammatical function) is reported as "free". | A high free-text share means a rule is missing, not that the claim is wrong (EP2202998B1: 70%). | 3 patents |
| C17 | Bare plurals ("displaying visual cues") are not elements; they stay in edge wording. Decided with the user, to be handled contextually later, including forms like "multiple sites" and "each of the sites". | "the visual cues" later is reported as unresolved. | Open |
| C18 | The part of an independent claim before "comprising" is the preamble. | Preambles without "comprising" (for example "consisting of", "which includes"). | 1 patent |
| C19 | An implicit actor (such as a user who only appears in the description) is never added to the claims graph. | By design. | Design rule |

## Drawing a claim (`view` in `src/claims.js`, `src/claimview.js`)

| ID | Assumption | Known weakness | Tested on |
|---|---|---|---|
| V1 | A step is never a vertex. Its object, the first element it reaches, carries the step's later relations, and the step's wording labels the edge ("detecting a contact with … at"). | A step with no element reached is shown only as a note on another element. | 1 patent |
| V2 | A reference with no antecedent is still drawn, as a red dashed vertex, because the claim recites it. | Several unresolved references may be one missing element. | 1 patent |
| V3 | A dependent claim shows its parents' graph faded. | Large lineages are crowded. | 1 patent |
| V4 | The layout is seeded and has a fixed number of steps, so a claim always draws the same way. | Long labels can still overlap. | 1 patent |

## Process and publishing

| ID | Assumption | Known weakness |
|---|---|---|
| X1 | Patents in `test/real/` are published and may be public. The repository and review site are public. | A confidential PDF added there would be published on the next push. |
| X2 | The test patents are mostly US. Other jurisdictions (EP, WO, AU) have one example each. | Principles are not yet proven beyond one patent per kind. |
| X3 | The version shown in the app is `EXTRACTOR_VERSION`, kept equal to the version in `package.json`. | Both must be bumped together; a test checks this. |
| X4 | `?corpus=1` re-reads the test patents on every visit and ignores the browser's saved database. | Dropping a PDF while in this mode overwrites the saved set. |
