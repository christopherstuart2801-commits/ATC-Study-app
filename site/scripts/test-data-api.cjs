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
  sandbox.atob = atob;
  sandbox.btoa = btoa;
  sandbox.Uint8Array = Uint8Array;
  sandbox.ArrayBuffer = ArrayBuffer;
  sandbox.setTimeout = setTimeout;
  sandbox.clearTimeout = clearTimeout;
  sandbox.AbortController = AbortController;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'offline', 'data-api.js'), 'utf8'), sandbox, { filename: 'data-api.js' });
  return sandbox;
}
const sandbox = loadApi();
const api = sandbox.VATC_DATA;

const configPath = path.join(__dirname, '..', 'data', 'vector-config.js');
const configText = fs.readFileSync(configPath, 'utf8');
assert.equal(configText.includes('useSupabase: true'), true);
assert.equal(configText.includes("workerUrl: 'https://vector-build.vector-atc.workers.dev'"), true);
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
          email_confirmed_at: '2026-01-01T00:00:00Z',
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

  fake.auth.signInWithPassword = async function () {
    return { data: null, error: { message: 'Invalid login', status: 400, name: 'AuthApiError' } };
  };
  assert.equal(await api.login('cs', 'wrong-pass'), 'That username or password does not match.');
  assert.equal(api.unreachable(), false);

  fake.auth.signInWithPassword = async function () {
    return { data: null, error: { message: 'Failed to fetch', status: 0, name: 'AuthRetryableFetchError' } };
  };
  assert.equal(await api.login('cs', secret), api.downMessage());
  assert.equal(api.unreachable(), true);
  assert.equal(store.dump().includes(secret), false);

  sandbox.fetch = async function (url, opts) {
    assert.equal(String(url).endsWith('/auth/v1/health'), true);
    assert.equal(opts.headers.apikey, 'publishable');
    return { ok: true };
  };
  assert.equal(await api.probe(), true);
  assert.equal(api.reachable(), true);

  let joined = null;
  fake.auth.signInWithPassword = async function (body) {
    seen = { email: body.email };
    return { data: { session: { user: { id: 'user-1' } } }, error: null };
  };
  fake.functions = {
    invoke: async function (name, opts) {
      joined = { name: name, body: opts.body };
      assert.equal(Object.prototype.hasOwnProperty.call(opts.body, 'role'), false);
      assert.equal(Object.prototype.hasOwnProperty.call(opts.body, 'facility_id'), false);
      return { data: { ok: true, username: 'ada.ortiz2' }, error: null };
    }
  };
  const joinErr = await api.join({
    facilityId: 'KNFG',
    firstName: 'Ada',
    lastName: 'Ortiz',
    contactEmail: 'ada@example.com',
    username: 'cs',
    password: secret
  });
  assert.equal(joinErr, '');
  assert.equal(joined.name, 'join');
  assert.equal(joined.body.facilityId, 'KNFG');
  assert.equal(joined.body.firstName, 'Ada');
  assert.equal(Object.prototype.hasOwnProperty.call(joined.body, 'role'), false);
  assert.equal(seen.email, 'ada.ortiz2@users.vector.invalid');
  assert.equal(api.signedUpUsername(), 'ada.ortiz2');
  assert.equal(joined.body.preview, undefined);
  assert.equal(store.dump().includes(secret), false);
  assert.equal(JSON.stringify(joined).includes('service_role'), false);

  const calls = [];
  fake.functions.invoke = async function (name, opts) {
    calls.push(opts.body.action);
    if (opts.body.action === 'login-options') {
      return { data: { ok: true, challengeId: 7, options: { challenge: 'Y2hhbGxlbmdl', rpId: 'vector-atc.pages.dev', userVerification: 'required' } }, error: null };
    }
    assert.equal(opts.body.credential.id, opts.body.credential.rawId);
    assert.equal(opts.body.credential.type, 'public-key');
    return { data: { ok: true, token_hash: 'hash-token', type: 'magiclink' }, error: null };
  };
  fake.auth.verifyOtp = async function (body) {
    assert.equal(body.token_hash, 'hash-token');
    assert.equal(body.type, 'magiclink');
    return { data: { session: { user: { id: 'user-1' } } }, error: null };
  };
  sandbox.navigator = {
    credentials: {
      get: async function (opts) {
        assert.equal(opts.publicKey.userVerification, 'required');
        assert.equal(opts.publicKey.rpId, 'vector-atc.pages.dev');
        return {
          rawId: Uint8Array.from([1, 2, 3, 4]),
          type: 'public-key',
          response: {
            clientDataJSON: Uint8Array.from([5]),
            authenticatorData: Uint8Array.from([6]),
            signature: Uint8Array.from([7])
          }
        };
      }
    }
  };
  assert.equal(await api.signInWithPasskey(), '');
  assert.deepEqual(calls, ['login-options', 'login-verify']);

  fake.functions.invoke = async function () {
    return { data: null, error: { message: 'not found', status: 404, name: 'FunctionsHttpError' } };
  };
  assert.equal(await api.join({ facilityId: 'KNFG', displayName: 'Cpl Ada', username: 'ada', password: secret }), 'The station could not complete that request.');
  assert.equal(api.reachable(), true);
  assert.equal(api.unreachable(), false);
  console.log('data-api checks passed');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
