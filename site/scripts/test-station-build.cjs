#!/usr/bin/env node
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const site = path.join(__dirname, '..');
const sandbox = { console: console, Promise: Promise, CustomEvent: function () {} };
sandbox.globalThis = sandbox;
sandbox.self = sandbox;
sandbox.VATC_CONFIG = { useSupabase: false, workerUrl: '' };
sandbox.fetch = function () { throw new Error('upload should not run'); };
vm.runInNewContext(fs.readFileSync(path.join(site, 'offline', 'station-build.js'), 'utf8'), sandbox, { filename: 'station-build.js' });
const B = sandbox.VATC_BUILD;
const esc = function (s) { return String(s == null ? '' : s); };

let html = B.html(esc);
assert.equal(html.includes('unclassified, not Distribution C, not NATOPS'), true);
assert.equal(/data-action="bldupload"[^>]*disabled/.test(html), true);

B.action('bldattest', { checked: true });
html = B.html(esc);
assert.equal(/data-action="bldupload"[^>]*disabled/.test(html), false);

B.action('bldupload', {});
setTimeout(function () {
  html = B.html(esc);
  assert.equal(html.includes('Choose a file'), true);
  B.action('bldfile', { file: { name: 'notes.txt' } });
  B.action('bldupload', {});
  setTimeout(function () {
    html = B.html(esc);
    assert.equal(html.includes('The file was not stored'), true);
    assert.equal(html.includes('EDIPI'), false);
    console.log('station build checks passed');
  }, 0);
}, 0);
