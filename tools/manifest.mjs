// corpus.json: the list of test patents a static host (GitHub Pages) loads for ?corpus=1. `npm run manifest` after adding a PDF.
import { readdirSync, writeFileSync } from 'node:fs';

export const manifest = () => readdirSync('test/real').filter(f => /\.pdf$/i.test(f)).sort().map(f => ({ name: f, url: 'test/real/' + encodeURIComponent(f) }));
if (process.argv[1].endsWith('manifest.mjs')) { writeFileSync('corpus.json', JSON.stringify(manifest(), null, 2) + '\n'); console.log(`corpus.json: ${manifest().length} PDF(s)`); }
