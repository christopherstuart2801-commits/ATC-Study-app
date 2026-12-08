/* Inline page-window gesture math. No network and no PDF bytes. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

require(path.join(__dirname, '..', 'offline', 'pdf-read.js'));
const R = globalThis.VATC_PDFREAD;

assert.equal(R.pinchScale(1, 100, 250), 2.5);
assert.equal(R.pinchScale(2, 100, 1000), R.MAX_SCALE);
assert.equal(R.pinchScale(2, 80, 10), R.MIN_SCALE);
assert.equal(R.pinchScale(1.5, 0, 40), 1.5);

const pt = R.contentPoint(200, 100, -40, -20, 2);
assert.deepEqual(pt, { x: 120, y: 60 });
const back = R.placeAt(200, 100, pt.x, pt.y, 2);
assert.equal(back.x, -40);
assert.equal(back.y, -20);

const stretched = R.rubber(-5200, -5000, 0, 400);
assert.ok(stretched > -5200 && stretched < -5000);
assert.equal(R.rubber(-20, -5000, 0, 400), -20);

const heights = [100, 100, 80];
assert.equal(R.pageAt(10, heights, 8), 1);
assert.equal(R.pageAt(150, heights, 8), 2);
assert.equal(R.offsetForPage(1, heights, 8), 0);
assert.equal(R.offsetForPage(3, heights, 8), 100 + 8 + 100 + 8);
assert.equal(R.pageAt(R.offsetForPage(2, heights, 8) + 1, heights, 8), 2);

const px = R.canvasPixelScale(1000, 1400, 3);
assert.ok(px * 1000 <= 2048 + 1e-6);
assert.ok(px * 1400 <= 2048 + 1e-6);
assert.ok(px * 1000 * px * 1400 <= 2800000 + 1);

assert.equal(R.nextZoom(1), R.TAP_ZOOM);
assert.equal(R.nextZoom(2.5), 1);

const pageH = 1000;
const prevPage = [
  { str: '2-1-16', top: 40 },
  { str: 'GENERAL', top: 40 },
  { str: 'Some general rule text', top: 80 },
  { str: '2-1-25', top: 860 },
  { str: 'WHEELS DOWN CHECK', top: 860 },
  { str: '2-1-16 General', top: 960 }
];
const nextPage = [
  { str: '1.', top: 40 },
  { str: 'To aircraft conducting ASR, PAR', top: 40 },
  { str: 'see 2-1-25 wheels down check', top: 200 }
];
const heading = R.headingRel(prevPage, '2-1-25', 'Wheels Down Check', pageH);
assert.ok(heading && Math.abs(heading.rel - 0.86) < 0.01);
assert.equal(R.headingRel(nextPage, '2-1-25', 'Wheels Down Check', pageH), null);
const pageHeights = [1000, 1000];
const landed = R.landingY(1, heading.rel, pageHeights, 8, 12);
assert.ok(-landed > 840 && -landed < 860);
assert.ok(-landed < 960);
const pageTop = R.landingY(2, 0, pageHeights, 8, 12);
assert.equal(-pageTop, 1008);

const aspects = [1.3, 1.3];
const fit = R.worldFitH(400, aspects, 400 * 0.018);
const anchor = R.captureAnchor(-100, -400, 400, 800, 2, fit);
const fit2 = R.worldFitH(800, aspects, 800 * 0.018);
const pos = R.restoreAfterResize(anchor, 800, 400, 2, fit2);
const again = R.captureAnchor(pos.x, pos.y, 800, 400, 2, fit2);
assert.ok(Math.abs(again.xFrac - anchor.xFrac) < 1e-9);
assert.ok(Math.abs(again.docFracY - anchor.docFracY) < 1e-9);

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
assert.equal(html, fs.readFileSync(path.join(__dirname, '..', '..', 'index.html'), 'utf8'));
assert.equal(/Tap to open full screen|data-action="pdfopen"|function openPdfRead|pdfread-lock/.test(html), false);
assert.match(html, /learn-stage/);
assert.match(html, /offline\/pdf-read\.js/);
assert.match(html, /touch-action:none/);
assert.match(html, /overscroll-behavior:contain/);
assert.match(html, /pdfread-fit/);
assert.match(html, /PREV PAGE/);
assert.match(html, /NEXT PAGE/);
assert.match(html, /VATC_PDFREAD\.attach/);
assert.match(html, /function isPubReader/);
assert.match(html, /askReturn/);
assert.match(html, /asksecprev/);
assert.match(html, /leavePdfToAsk/);
const reader = fs.readFileSync(path.join(__dirname, '..', 'offline', 'pdf-read.js'), 'utf8');
assert.match(reader, /gesturestart/);
assert.equal(typeof R.attach, 'function');
assert.equal(typeof R.nudge, 'function');

console.log('pdf reader checks passed');
