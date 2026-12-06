/* Password reset checks. No network and no secrets. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resetLetter } from '../../workers/src/welcome.js';
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const src = fs.readFileSync(path.join(root, 'supabase/functions/reset/index.ts'), 'utf8');
const page = fs.readFileSync(path.join(root, 'site/index.html'), 'utf8');

assert.equal(src.includes('token_hash'), true);
assert.equal(src.includes('updateUserById'), true);
assert.equal(src.includes("username === 'cs'"), true);
assert.equal(src.includes('email_confirmed_at'), true);
assert.equal(src.includes('used_at'), true);
assert.equal(src.includes('signup_throttle'), true);
assert.equal(src.includes('If that email has an account, a reset link is on its way.'), true);
assert.equal(/sb_secret|service_role_key\s*=\s*['"]/i.test(src), false);
assert.equal(src.includes('password_resets'), true);
assert.equal(src.includes('60 * 60 * 1000'), true);

const letter = resetLetter({
  firstName: 'Ada',
  username: 'ada.ortiz',
  resetUrl: 'https://vectoratc.dev/?reset=abcDEF_123'
});
assert.match(letter.text, /You sign in as ada\.ortiz/);
assert.match(letter.text, /reset=abcDEF_123/);
assert.equal(resetLetter({ username: 'ada.ortiz', resetUrl: 'http://vectoratc.dev/?reset=abc' }), null);

assert.match(page, /Forgot password\?/);
assert.match(page, /Set a new password/);
assert.match(page, /If that email has an account, a reset link is on its way/);
assert.match(page, /data-action="profreset"/);
assert.equal(page, fs.readFileSync(path.join(root, 'index.html'), 'utf8'));
console.log('reset checks passed');
