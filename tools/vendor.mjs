// Copies browser builds out of node_modules into vendor/ so the site is self-contained
// (GitHub Pages, offline, no CDN). Run after npm install: npm run vendor
import { copyFileSync, mkdirSync } from 'node:fs';
mkdirSync('vendor', { recursive: true });
const files = [
  ['node_modules/d3/dist/d3.min.js', 'vendor/d3.min.js'],
  ['node_modules/sql.js/dist/sql-wasm.js', 'vendor/sql-wasm.js'],
  ['node_modules/sql.js/dist/sql-wasm.wasm', 'vendor/sql-wasm.wasm'],
  ['node_modules/pdfjs-dist/build/pdf.min.mjs', 'vendor/pdf.min.mjs'],
  ['node_modules/pdfjs-dist/build/pdf.worker.min.mjs', 'vendor/pdf.worker.min.mjs'],
];
for (const [a, b] of files) { copyFileSync(a, b); console.log('vendored', b); }
