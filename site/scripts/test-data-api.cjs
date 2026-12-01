#!/usr/bin/env node
/* Station data layer. The flag stays off in the committed config.
   These checks use a fake client. They do not call the hosted project. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function loadApi() {
  const sandbox = { console: console, URL: URL, Promise: Promise };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'offline', 'data-api.js'), 'utf8'), sandbox, { filename: 'data-api.js' });
  return sandbox;
}
const sandbox = loadApi();
const api = sandbox.VATC_DATA;

const configPath = path.join(__dirname, '..', 'data', 'vector-config.js');
const configText = fs.readFileSync(configPath, 'utf8');
assert.equal(configText.includes('useSupabase: false'), true);
assert.equal(/service_role|sb_secret|SUPABASE_SERVICE/i.test(configText), false);
assert.equal(configText.includes('sb_publishable_tmWYtw45y1ZNw0pvFNKswQ_JsP9o8Xm'), true);

sandbox.VATC_CONFIG = { useSupabase: false, supabaseUrl: 'https://example.test', supabasePublishableKey: 'publishable' };
assert.equal(api.enabled(), false);
assert.equal(api.emailFor('cs'), 'cs@users.vector.invalid');
assert.equal(api.emailFor('  Demo.Harris '), 'demo.harris@users.vector.invalid');
assert.equal(api.emailFor('1234'), '');
assert.equal(api.studyBlock(function (s) { return s; }), '');

function memory() {
  const bag = {};
  return {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(bag, k) ? bag[k] : null; },
    setItem: function (k, v) { bag[k] = String(v); },
    dump: function () { return JSON.stringify(bag); }
  };
}

function builder(result) {
  const b = {
    select: function () { return b; },
    eq: function () { return b; },
    insert: function () { return b; },
    upsert: function () { return b; },
    delete: function () { return b; },
    update: function () { return b; },
    then: function (resolve, reject) { return Promise.resolve(result).then(resolve, reject); }
  };
  return b;
}

const store = memory();
sandbox.__VATC_STORAGE = store;
const secret = 'not-a-real-secret';
let seen = null;
const fake = {
  auth: {
    signInWithPassword: async function (body) {
      seen = { email: body.email };
      assert.equal(Object.prototype.hasOwnProperty.call(body, 'password'), true);
      assert.equal(store.dump().includes(secret), false);
      return { data: { session: { user: { id: 'user-1' } } }, error: null };
    },
    getSession: async function () {
      return { data: { session: { user: { id: 'user-1' } } } };
    },
    signOut: async function () { return {}; }
  },
  from: function (table) {
    if (table === 'profiles') {
      return builder({
        data: [{
          id: 'user-1',
          username: 'cs',
          display_name: 'Cpl Stuart (Demo)',
          facility_id: 'KNFG',
          role: 'student',
          facilities: { item_prefix: 'NFG', name: 'MCAS Camp Pendleton' },
          facility_crews: { name: 'Crew 1' }
        }],
        error: null
      });
    }
    if (table === 'monthly_currency') {
      return builder({ data: [{ position_code: 'cd', month: '2026-11-01', hours: 14 }], error: null });
    }
    return builder({ data: [], error: null });
  }
};

(async function () {
  sandbox.VATC_CONFIG = {
    useSupabase: true,
    supabaseUrl: 'https://example.test',
    supabasePublishableKey: 'publishable'
  };
  assert.equal(api.enabled(), true);
  api._setClientForTest(fake);
  const err = await api.login('cs', secret);
  assert.equal(err, '');
  assert.equal(seen.email, 'cs@users.vector.invalid');
  assert.equal(store.dump().includes(secret), false);
  const who = api.base();
  assert.equal(who.username, 'cs');
  assert.equal(who.facility, 'NFG');
  assert.equal(who.stationId, 'KNFG');
  assert.equal(who.role, 'student');
  assert.equal(who.currency[0].month, '2026-11');
  assert.equal(who.currency[0].hours, 14);
  api.write('currency', [{ month: '2026-12', position: 'cd', hours: 2 }]);
  assert.equal(store.dump().includes(secret), false);
  assert.equal(store.dump().includes('2026-12'), true);
  const block = api.studyBlock(function (s) { return String(s).replace(/</g, ''); });
  assert.equal(block.includes('No station-built'), true);
  assert.equal(block.includes('Drafts are not listed'), true);
  console.log('data-api checks passed');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
