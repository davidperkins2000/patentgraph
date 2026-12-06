// Headless review: ingest the corpus in a real browser, screenshot each patent's views to out/shots/.
// Chrome path: CHROME_PATH env, else the usual macOS/Linux locations.
import puppeteer from 'puppeteer-core';
import { mkdirSync, existsSync } from 'node:fs';
import { startServer } from './dev.mjs';

const chrome = process.env.CHROME_PATH || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
if (!chrome) { console.error('Set CHROME_PATH to a Chrome/Chromium binary'); process.exit(1); }
const filter = process.argv[2] || '';
mkdirSync('out/shots', { recursive: true });
const server = await startServer(8091);
const browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox'], defaultViewport: { width: 1500, height: 900 } });
const page = await browser.newPage();
const errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => m.type() === 'error' && errors.push(m.text()));
await page.goto('http://localhost:8091/?corpus=1&fresh=1');
await page.waitForFunction('window.__ready === true', { timeout: 180000 });
const names = await page.$$eval('#patents li', lis => lis.map(l => l.querySelector('b').textContent));
const safe = s => s.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 40);
for (let i = 0; i < names.length; i++) {
  if (filter && !names[i].toLowerCase().includes(filter.toLowerCase())) continue;
  await page.evaluate(i => document.querySelectorAll('#patents li')[i].click(), i);
  for (const tab of ['graph', 'claims', 'patent', 'inspect', 'issues']) {
    await page.click(`nav button[data-tab=${tab}]`); await new Promise(r => setTimeout(r, 250));
    await page.screenshot({ path: `out/shots/${String(i + 1).padStart(2, '0')}-${safe(names[i])}-${tab}.png` });
  }
  await page.click('nav button[data-tab=patent]');
  if (await page.$('#strip figure')) {
    await page.click('#strip figure'); await new Promise(r => setTimeout(r, 250));
    await page.screenshot({ path: `out/shots/${String(i + 1).padStart(2, '0')}-${safe(names[i])}-figure.png` });
    await page.keyboard.press('Escape');
  }
  console.log('shot', names[i], await page.$$eval('#strip figure', f => f.length), 'sheets');
}
console.log(errors.length ? 'BROWSER ERRORS:\n' + [...new Set(errors)].join('\n') : 'no browser errors');
await browser.close(); server.close(); process.exit(0);
