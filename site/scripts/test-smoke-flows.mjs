/* Playwright smoke for the main study screens. No network account and no secrets.
   Run with Chrome available and playwright-core installed:
   NODE_PATH=/tmp/pw/node_modules node site/scripts/test-smoke-flows.mjs
*/
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fails = [];
function ok(name, cond, extra) {
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' — ' + extra : ''));
  if (!cond) fails.push(name);
}
function typeOf(file) {
  if (file.endsWith('.html')) return 'text/html';
  if (file.endsWith('.js')) return 'text/javascript';
  if (file.endsWith('.json')) return 'application/json';
  if (file.endsWith('.webmanifest')) return 'application/manifest+json';
  if (file.endsWith('.png')) return 'image/png';
  if (file.endsWith('.pdf')) return 'application/pdf';
  return 'application/octet-stream';
}
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  let rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
  if (!rel || rel.endsWith('/')) rel += 'index.html';
  const file = path.resolve(site, rel);
  if (file !== site && !file.startsWith(site + path.sep)) { res.writeHead(403); res.end('bad'); return; }
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end('missing'); return; }
  res.writeHead(200, { 'Content-Type': typeOf(file), 'Cache-Control': 'no-cache' });
  res.end(fs.readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--disable-dev-shm-usage']
});
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const errors = [];
page.on('pageerror', (err) => errors.push(String(err)));
await page.goto('http://127.0.0.1:' + port + '/index.html', { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForSelector('.tab[data-t="home"]');
const home = await page.locator('h1').first().innerText();
ok('home wordmark is VECTOR', home.trim() === 'VECTOR', home);
const homeText = await page.locator('#vatc').innerText();
ok('home shows the next lesson and a position', /next lesson/i.test(homeText) && await page.locator('.pcpct').count() > 0, homeText.slice(0, 180).replace(/\n/g, ' | '));
await page.setViewportSize({ width: 844, height: 390 });
const side = await page.locator('.tabs').evaluate((el) => getComputedStyle(el).flexDirection);
ok('landscape uses a side nav', side === 'column', side);
await page.setViewportSize({ width: 390, height: 844 });
await page.locator('.tab[data-t="learn"]').click();
await page.waitForSelector('.rfc-topic, .explain');
await page.locator('[data-action="acad"]').first().click();
await page.waitForSelector('.aid');
ok('learn lesson shows an ACAD visual', /JO 7110\.65/.test(await page.locator('.aid').innerText()));
await page.locator('.tab[data-t="cards"]').click();
await page.waitForFunction(() => /Flashcards|ALL SETS|Study sets|Frequencies/.test(document.body.innerText));
ok('flashcards open', true);
await page.locator('.tab[data-t="ask"]').click();
await page.waitForSelector('#reflk, #askq');
ok('ask opens', true);
await page.locator('.tab[data-t="reference"]').click();
await page.waitForSelector('#reflk');
ok('reference opens', true);
await page.locator('[data-action="profile"]').click();
await page.waitForSelector('[data-action="proflogin"]');
const sign = await page.locator('body').innerText();
ok('sign-in has one primary action and a password field', /Sign in/.test(sign) && await page.locator('#prof-pass').count() === 1 && await page.locator('[data-action="showpass"]').count() === 1);
await page.locator('[data-action="showpass"]').click();
ok('show password reveals the field', await page.locator('#prof-pass').getAttribute('type') === 'text');
ok('no page errors', errors.length === 0, errors.join(' | '));
await browser.close();
server.close();
if (fails.length) {
  console.log('FAILED ' + fails.join(', '));
  process.exit(1);
}
console.log('smoke flows passed');
