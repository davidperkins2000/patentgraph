# Common commands

## npm

Run these in the project folder.

| Command | What it does |
|---|---|
| `npm install` | Installs dependencies (first time) |
| `npm run vendor` | Copies the browser libraries into `vendor/` (first time, or after upgrading them) |
| `npm test` | Runs the tests; should end `ALL PASSED` |
| `npm run dev` (same as `npm run serve`) | Starts the local review server at http://localhost:8080/?corpus=1 |
| `npm run check` | Scoreboard for all test patents, with stage dumps in `out/` |
| `npm run read -- US8046721` | Shows what was read as description, claims and figures |
| `npm run claims -- US8046721 1` | Claim graph diagnostic; the last number picks one claim |
| `npm run shoot -- US8046721` | Saves screenshots to `out/shots/` |
| `npm run manifest` | Updates `corpus.json` after you add or remove a test PDF |

## git

| Command | What it does |
|---|---|
| `git status` | Shows changed files |
| `git diff` | Shows changes not yet staged |
| `git log --oneline` | Shows commit history |
| `git pull` | Fetches and merges changes from GitHub |
| `git add -A` | Stages all changes |
| `git commit -m "message"` | Records the staged changes locally |
| `git push` | Sends commits to GitHub and redeploys the review site |

## To publish

Run these in order:

```
npm run manifest
npm test
git status
git add -A
git commit -m "what changed"
git push
```

The repository is public, so check `git status` for anything private before `git add -A`. This applies especially to PDFs in `test/real/`.

## pg.sh

`./pg.sh` resumes Claude Code with the dev server running in the background. `./pg.sh new`, `./pg.sh pick`, `./pg.sh status` and `./pg.sh stop` also work. If its server is already running, you don't need `npm run dev`.

## Review site

- Online: https://davidperkins2000.github.io/patentgraph/?corpus=1
- `?corpus=1` loads the test patents automatically and extracts them again on every visit. Without it, the page opens with whatever your browser has saved.
- If you drop a PDF while using `?corpus=1`, the page saves the test patents plus that file over your browser's saved set. Use "Save .sqlite" first if that set matters.
