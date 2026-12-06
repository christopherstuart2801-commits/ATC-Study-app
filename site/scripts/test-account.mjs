/* Sign-up checks and relying-party host rules. No network. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateJoin, originFrom, emailFor, suggestUsername, usernameCandidates, httpsAppUrl } from '../../supabase/functions/_shared/account.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');

assert.equal(emailFor('cs'), 'cs@users.vector.invalid');
assert.equal(suggestUsername('Ada', 'Ortiz'), 'ada.ortiz');
assert.deepEqual(usernameCandidates('Christopher', 'Stuart', 3), ['christopher.stuart', 'christopher.stuart2', 'christopher.stuart3']);
assert.equal(validateJoin({
  facilityId: 'knfg',
  firstName: 'Christopher',
  lastName: 'Stuart',
  contactEmail: 'chris@example.com',
  username: 'chris@example.com',
  password: 'long-enough'
}).fields.username, 'christopher.stuart');
const ok = validateJoin({
  facilityId: ' knfg ',
  firstName: ' Ada ',
  lastName: 'Ortiz',
  contactEmail: 'Ada@Example.com',
  username: '',
  password: 'long-enough'
});
assert.equal(ok.ok, true);
assert.equal(ok.fields.facilityId, 'KNFG');
assert.equal(ok.fields.displayName, 'Ada Ortiz');
assert.equal(ok.fields.username, 'ada.ortiz');
assert.equal(ok.fields.contactEmail, 'ada@example.com');
assert.equal(ok.fields.email, 'ada.ortiz@users.vector.invalid');
assert.equal(validateJoin({ facilityId: 'NO', firstName: 'Ada', lastName: 'Ortiz', contactEmail: 'ada@example.com', password: 'long-enough' }).ok, false);
assert.equal(validateJoin({ facilityId: 'KNFG', firstName: 'Ada', lastName: '', contactEmail: 'ada@example.com', password: 'long-enough' }).error, 'Enter your first and last name.');
assert.equal(validateJoin({ facilityId: 'KNFG', firstName: 'Ada', lastName: 'Ortiz', contactEmail: 'not-an-email', password: 'long-enough' }).ok, false);
assert.equal(validateJoin({ facilityId: 'KNFG', firstName: 'Ada', lastName: 'Ortiz', contactEmail: 'ada@example.com', username: '1234', password: 'long-enough' }).fields.username, 'ada.ortiz');
assert.equal(validateJoin({ facilityId: 'KNFG', firstName: 'Ada', lastName: 'Ortiz', contactEmail: 'ada@example.com', password: 'short' }).ok, false);
assert.equal(validateJoin({ facilityId: 'KNFG', firstName: 'Ada', lastName: 'Ortiz', contactEmail: ' Ada@Example.com ', password: 'long-enough' }).fields.contactEmail, 'ada@example.com');

const pages = originFrom('https://vector-atc.pages.dev/index.html');
const github = originFrom('https://christopherstuart2801-commits.github.io/');
const local = originFrom('http://localhost:8765/');
assert.equal(pages.rpID, 'vector-atc.pages.dev');
assert.equal(github.rpID, 'christopherstuart2801-commits.github.io');
assert.notEqual(pages.rpID, github.rpID);
assert.equal(local.rpID, 'localhost');
assert.equal(originFrom('http://vector-atc.pages.dev'), null);
assert.equal(originFrom('https://evil.example'), null);
assert.equal(originFrom('https://pages.dev'), null);
assert.equal(originFrom('https://signup-test.vector-atc.pages.dev').rpID, 'signup-test.vector-atc.pages.dev');
assert.equal(originFrom('https://other-preview.vector-atc.pages.dev').origin, 'https://other-preview.vector-atc.pages.dev');
assert.equal(originFrom('https://vectoratc.dev').rpID, 'vectoratc.dev');
assert.equal(originFrom('https://www.vectoratc.dev').rpID, 'www.vectoratc.dev');
assert.equal(originFrom('https://notvector-atc.pages.dev'), null);
assert.equal(originFrom('http://signup-test.vector-atc.pages.dev'), null);
assert.equal(originFrom('https://vector-atc.pages.dev.evil.example'), null);
assert.equal(httpsAppUrl(''), 'https://vectoratc.dev/');
assert.equal(httpsAppUrl(undefined), 'https://vectoratc.dev/');
assert.equal(httpsAppUrl('http://vectoratc.dev/'), 'https://vectoratc.dev/');
assert.equal(httpsAppUrl('not a url'), 'https://vectoratc.dev/');
assert.equal(httpsAppUrl('https://preview.vector-atc.pages.dev/'), 'https://preview.vector-atc.pages.dev/');

const joinSrc = fs.readFileSync(path.join(root, 'supabase/functions/join/index.ts'), 'utf8');
const passSrc = fs.readFileSync(path.join(root, 'supabase/functions/passkey/index.ts'), 'utf8');
assert.equal(joinSrc.includes('body.role'), false);
assert.equal(joinSrc.includes("role: 'student'"), true);
assert.equal(joinSrc.includes('consume_access_code'), false);
assert.equal(joinSrc.includes('signup_throttle'), true);
assert.equal(joinSrc.includes('email_confirmed_at'), true);
assert.equal(joinSrc.includes('first_name'), true);
assert.equal(joinSrc.includes('usernameCandidates'), true);
assert.equal(joinSrc.includes("Deno.env.get('VECTOR_APP_URL')"), true);
assert.equal(joinSrc.includes('httpsAppUrl('), true);
assert.equal(joinSrc.includes('That username is not available.'), false);
assert.equal(joinSrc.includes('stations === true'), true);
assert.equal(joinSrc.includes('body.role'), false);
assert.equal(joinSrc.includes('serviceClient'), true);
assert.equal(/sb_secret|service_role_key\s*=\s*['"]/i.test(joinSrc + passSrc), false);
assert.equal(passSrc.includes('@simplewebauthn/server@13.1.0'), true);
assert.equal(passSrc.includes('userVerification: \'required\''), true);
assert.equal(passSrc.includes('privateKey'), false);
assert.equal(passSrc.includes('generateLink'), true);
console.log('account checks passed');
